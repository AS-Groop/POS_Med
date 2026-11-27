/** EHF (Didox) orqali kirim: hujjatlarni yuklash, tovar kartochkalariga bog'lash, kirim qoralamasi. */
import { isValidGtin, tryParseMarkingCode } from '@pos-med/domain';
import { z } from 'zod';
import { type Queryable, json } from '../db.ts';
import { DidoxProvider, EdoProviderError } from '../edo/didox.ts';
import { type EdoInvoice, type EdoProvider, matchKeys, parseInvoice } from '../edo/provider.ts';
import { ApiError, type App, assertBranch, audit, badRequest, conflict, notFound, parse, requireUser, zDate, zUuid } from '../http.ts';
import { decryptSecret, encryptSecret } from '../security.ts';
import { createDraft } from './documents.ts';

async function storeDocument(q: Queryable, orgId: string, provider: string, invoice: EdoInvoice, raw: unknown, status: string | null): Promise<string> {
  if (!invoice.externalId) throw badRequest('EDO_NO_ID', 'Hujjat identifikatori topilmadi');
  const row = (
    await q.query<{ id: string }>(
      `insert into edo_documents (org_id, provider, external_id, doc_type, number, doc_date, seller_tin, seller_name, total, status, raw)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
       on conflict (org_id, provider, external_id) do update set status = excluded.status, raw = excluded.raw, fetched_at = now()
       returning id`,
      [orgId, provider, invoice.externalId, invoice.docType, invoice.number, invoice.date, invoice.sellerTin, invoice.sellerName, invoice.total, status, json(raw)],
    )
  ).rows[0]!;
  return row.id;
}

/** Har bir qator uchun tovarni topadi: avval eslab qolingan bog'lanish, keyin shtrix-kod, keyin MXIK+qadoq. */
async function matchLines(q: Queryable, invoice: EdoInvoice) {
  const out = [];
  for (const line of invoice.lines) {
    const keys = matchKeys(line);
    let productId: string | null = null;
    let matchedBy: string | null = null;
    const link = (await q.query<{ product_id: string; match_key: string }>('select product_id, match_key from edo_product_links where match_key in (select jsonb_array_elements_text($1::jsonb)) limit 1', [json(keys)])).rows[0];
    if (link) {
      productId = link.product_id;
      matchedBy = 'link';
    }
    if (!productId && line.barcode && isValidGtin(line.barcode)) {
      const row = (await q.query<{ product_id: string }>('select product_id from product_barcodes where gtin = $1 and active', [line.barcode])).rows[0];
      if (row) {
        productId = row.product_id;
        matchedBy = 'barcode';
      }
    }
    if (!productId && line.mxikCode) {
      const rows = (await q.query<{ id: string }>('select id from products where mxik_code = $1 and ($2::text is null or package_code = $2) and active limit 2', [line.mxikCode, line.packageCode])).rows;
      // MXIK bitta tovarga aniq mos kelsagina avtomatik bog'lanadi.
      if (rows.length === 1) {
        productId = rows[0]!.id;
        matchedBy = 'mxik';
      }
    }
    const product = productId
      ? (await q.query('select id, trade_name as "tradeName", pack_size as "packSize", rx, marked from products where id = $1', [productId])).rows[0] ?? null
      : null;
    out.push({ ...line, productId: product ? productId : null, matchedBy: product ? matchedBy : null, product });
  }
  return out;
}

export function registerEdoRoutes({ http, db, config }: App, providerFactory?: (options: { baseUrl: string; partnerToken: string; userToken: string }) => EdoProvider): void {
  const makeProvider = providerFactory ?? ((o) => new DidoxProvider(o));

  http.get('/edo/connection', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    return db.tenant(ctx.orgId, async (q) => {
      const row = (await q.query<{ provider: string; base_url: string; user_token_expires_at: Date | null; partner_token_enc: string | null; user_token_enc: string | null }>('select provider, base_url, user_token_expires_at, partner_token_enc, user_token_enc from edo_connections where org_id = $1', [ctx.orgId])).rows[0];
      if (!row) return { connected: false };
      return {
        connected: Boolean(row.partner_token_enc && row.user_token_enc),
        provider: row.provider,
        baseUrl: row.base_url,
        userTokenExpiresAt: row.user_token_expires_at,
        userTokenExpired: row.user_token_expires_at ? row.user_token_expires_at.getTime() < Date.now() : false,
      };
    });
  });

  // Tokenlar faqat shifrlangan holda saqlanadi va hech qachon qaytarib berilmaydi.
  // Foydalanuvchi tokeni (user-key) mijoz tomonda E-IMZO yoki parol orqali olinadi va shu yerga uzatiladi.
  http.put('/edo/connection', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const body = parse(
      z.object({
        provider: z.literal('didox'),
        baseUrl: z.string().url().refine((u) => u.startsWith('https://'), 'Faqat https'),
        partnerToken: z.string().min(8).max(500).optional(),
        userToken: z.string().min(8).max(500).optional(),
        userTokenTtlMinutes: z.number().int().min(1).max(1440).default(360),
      }),
      req.body,
    );
    return db.tenant(ctx.orgId, async (q) => {
      await q.query(
        `insert into edo_connections (org_id, provider, base_url, partner_token_enc, user_token_enc, user_token_expires_at)
         values ($1,$2,$3,$4,$5, case when $5::text is null then null else now() + make_interval(mins => $6::int) end)
         on conflict (org_id) do update set provider = excluded.provider, base_url = excluded.base_url,
           partner_token_enc = coalesce(excluded.partner_token_enc, edo_connections.partner_token_enc),
           user_token_enc = coalesce(excluded.user_token_enc, edo_connections.user_token_enc),
           user_token_expires_at = coalesce(excluded.user_token_expires_at, edo_connections.user_token_expires_at),
           updated_at = now()`,
        [
          ctx.orgId, body.provider, body.baseUrl,
          body.partnerToken ? encryptSecret(body.partnerToken, config.secretsKey) : null,
          body.userToken ? encryptSecret(body.userToken, config.secretsKey) : null,
          body.userTokenTtlMinutes,
        ],
      );
      await audit(q, ctx, 'update', 'edo_connection', ctx.orgId, { provider: body.provider, baseUrl: body.baseUrl, partnerTokenSet: Boolean(body.partnerToken), userTokenSet: Boolean(body.userToken) });
      return { ok: true };
    });
  });

  // Provayderdan kiruvchi hujjatlarni tortadi va bazaga saqlaydi.
  http.post('/edo/fetch', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const body = parse(z.object({ from: zDate, to: zDate, docType: z.string().regex(/^\d{3}$/).default('008') }), req.body);
    const conn = await db.tenant(ctx.orgId, async (q) => (await q.query<{ base_url: string; partner_token_enc: string | null; user_token_enc: string | null }>('select base_url, partner_token_enc, user_token_enc from edo_connections where org_id = $1', [ctx.orgId])).rows[0]);
    if (!conn?.partner_token_enc || !conn.user_token_enc) throw conflict('EDO_NOT_CONNECTED', 'EHF operatori ulanmagan. Hujjatni qo\'lda kiriting yoki JSON faylini import qiling');
    const provider = makeProvider({ baseUrl: conn.base_url, partnerToken: decryptSecret(conn.partner_token_enc, config.secretsKey), userToken: decryptSecret(conn.user_token_enc, config.secretsKey) });
    try {
      const list = await provider.listIncoming(body);
      let stored = 0;
      for (const summary of list) {
        // Tarmoq so'rovi tranzaksiyadan TASHQARIDA: tashqi tizim sekinlashsa baza ulanishi band qilinmaydi.
        const raw = await provider.getDocument(summary.externalId);
        const invoice = parseInvoice(raw, summary.externalId);
        invoice.externalId ||= summary.externalId;
        invoice.docType = summary.docType;
        invoice.number ??= summary.number;
        invoice.date ??= summary.date;
        invoice.sellerTin ??= summary.sellerTin;
        invoice.sellerName ??= summary.sellerName;
        await db.tenant(ctx.orgId, (q) => storeDocument(q, ctx.orgId, provider.name, invoice, raw, summary.status));
        stored += 1;
      }
      return { fetched: stored };
    } catch (err) {
      if (err instanceof EdoProviderError) throw new ApiError(502, 'EDO_PROVIDER', err.message);
      throw err;
    }
  });

  // Provayder ulanmagan holatda ham ishlaydi: hujjat JSON fayli qo'lda yuklanadi.
  http.post('/edo/import-json', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const body = parse(z.object({ raw: z.unknown(), provider: z.string().max(30).default('file') }), req.body);
    const invoice = parseInvoice(body.raw);
    if (invoice.lines.length === 0) throw badRequest('EDO_EMPTY', invoice.warnings[0] ?? 'Hujjatdan tovar qatorlari o\'qilmadi');
    return db.tenant(ctx.orgId, async (q) => {
      const id = await storeDocument(q, ctx.orgId, body.provider, invoice, body.raw, 'imported');
      await audit(q, ctx, 'import', 'edo_document', id, { number: invoice.number, lines: invoice.lines.length });
      return { id, warnings: invoice.warnings };
    });
  });

  http.get('/edo/documents', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select e.id, e.provider, e.external_id as "externalId", e.doc_type as "docType", e.number, e.doc_date as "docDate",
                  e.seller_tin as "sellerTin", e.seller_name as "sellerName", e.total, e.status, e.fetched_at as "fetchedAt",
                  e.receipt_document_id as "receiptDocumentId", d.number as "receiptNumber", d.status as "receiptStatus"
           from edo_documents e left join documents d on d.id = e.receipt_document_id
           order by e.doc_date desc nulls last, e.fetched_at desc limit 300`,
        )
      ).rows,
    }));
  });

  http.get('/edo/documents/:id', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return db.tenant(ctx.orgId, async (q) => {
      const row = (await q.query<{ raw: unknown; external_id: string; receipt_document_id: string | null }>('select raw, external_id, receipt_document_id from edo_documents where id = $1', [id])).rows[0];
      if (!row) throw notFound('EHF hujjati');
      const invoice = parseInvoice(row.raw, row.external_id);
      return { id, receiptDocumentId: row.receipt_document_id, ...invoice, lines: await matchLines(q, invoice) };
    });
  });

  // Qatorni tovar kartochkasiga qo'lda bog'lash; bog'lanish keyingi hujjatlar uchun eslab qolinadi.
  http.post('/edo/links', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const body = parse(
      z.object({ productId: zUuid, barcode: z.string().nullable().optional(), mxikCode: z.string().nullable().optional(), packageCode: z.string().nullable().optional(), name: z.string().min(1).max(500) }),
      req.body,
    );
    return db.tenant(ctx.orgId, async (q) => {
      const exists = (await q.query('select 1 from products where id = $1', [body.productId])).rows.length > 0;
      if (!exists) throw notFound('Tovar');
      const key = matchKeys({ barcode: body.barcode ?? null, mxikCode: body.mxikCode ?? null, packageCode: body.packageCode ?? null, name: body.name })[0]!;
      await q.query(
        'insert into edo_product_links (org_id, match_key, product_id) values ($1,$2,$3) on conflict (org_id, match_key) do update set product_id = excluded.product_id',
        [ctx.orgId, key, body.productId],
      );
      await audit(q, ctx, 'link', 'edo_product_link', key, { productId: body.productId });
      return { matchKey: key };
    });
  });

  // EHFdan kirim QORALAMASI yaratadi. Yaroqlilik muddati EHFda yo'q: u markirovka kodidan
  // (AI 17) olinadi, bo'lmasa qoralamada bo'sh qoladi va o'tkazishdan oldin qo'lda kiritiladi.
  http.post('/edo/documents/:id/create-receipt', async (req) => {
    const ctx = requireUser(req, 'stock.receive');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ branchId: zUuid, locationId: zUuid, docDate: zDate }), req.body);
    assertBranch(ctx, body.branchId);
    return db.tenant(ctx.orgId, async (q) => {
      const row = (await q.query<{ raw: unknown; external_id: string; receipt_document_id: string | null }>('select raw, external_id, receipt_document_id from edo_documents where id = $1 for update', [id])).rows[0];
      if (!row) throw notFound('EHF hujjati');
      if (row.receipt_document_id) {
        const status = (await q.query<{ status: string }>('select status from documents where id = $1', [row.receipt_document_id])).rows[0]?.status;
        if (status && status !== 'cancelled') throw conflict('EDO_ALREADY_RECEIVED', 'Bu EHF bo\'yicha kirim hujjati allaqachon yaratilgan');
      }
      const invoice = parseInvoice(row.raw, row.external_id);
      const lines = await matchLines(q, invoice);
      const unmatched = lines.filter((l) => !l.productId);
      if (unmatched.length) throw badRequest('EDO_UNMATCHED', `${unmatched.length} ta qator tovar kartochkasiga bog'lanmagan`, { unmatched: unmatched.map((l) => l.name) });

      let partnerId: string | null = null;
      if (invoice.sellerTin && /^(\d{9}|\d{14})$/.test(invoice.sellerTin)) {
        partnerId = (
          await q.query<{ id: string }>(
            `insert into partners (org_id, name, tin) values ($1,$2,$3)
             on conflict (org_id, tin) do update set name = partners.name returning id`,
            [ctx.orgId, invoice.sellerName ?? invoice.sellerTin, invoice.sellerTin],
          )
        ).rows[0]!.id;
      }

      const draft = await createDraft(
        q,
        ctx,
        {
          kind: 'receipt', branchId: body.branchId, docDate: body.docDate, locationId: body.locationId, partnerId,
          supplierDocNo: invoice.number, supplierDocDate: invoice.date, note: null,
          lines: lines.map((l) => {
            const product = l.product as { packSize: number };
            const expiry = l.marks.map((m) => tryParseMarkingCode(m)?.expiry).find(Boolean) ?? null;
            return {
              productId: l.productId!, series: l.series, expiryDate: expiry,
              units: Math.round(l.packs * product.packSize),
              basePrice: l.basePrice, purchasePrice: l.purchasePrice, retailPrice: null, codes: l.marks,
            };
          }),
        },
        { source: 'edo', edoDocumentId: id },
      );
      await q.query('update edo_documents set receipt_document_id = $2 where id = $1', [id, draft.id]);
      return { ...draft, warnings: invoice.warnings };
    });
  });
}
