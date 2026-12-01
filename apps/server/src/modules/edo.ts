/**
 * EHF (Didox) orqali kirim: Didox'ga kirish (E-IMZO yoki parol), kiruvchi hujjatlarni olish, tovar kartochkalariga
 * bog'lash, kirim qoralamasi, hujjatni Didox'da qabul qilish yoki rad etish.
 *
 * Didox'ga faqat markaziy server orqali murojaat qilinadi (hamkorlik tokeni markazda, `edo/didox.ts`).
 * Imzo (E-IMZO) foydalanuvchi brauzerida qo'yiladi; bu yerga tayyor imzo keladi.
 * Tarmoq so'rovlari baza tranzaksiyasidan TASHQARIDA (litsenziya holati ham tranzaksiya ichida so'ralmaydi — 8-qoida).
 */
import { isValidGtin, tryParseMarkingCode } from '@pos-med/domain';
import { z } from 'zod';
import { type Queryable, json } from '../db.ts';
import { DIDOX_AWAITING_US, DIDOX_STATUS_UZ, EdoProviderError, HubDidox, base64ToSign, summaryFromListRow } from '../edo/didox.ts';
import { type EdoInvoice, matchKeys, parseInvoice } from '../edo/provider.ts';
import { ApiError, type App, assertBranch, audit, badRequest, conflict, notFound, parse, requireUser, zDate, zUuid } from '../http.ts';
import { decryptSecret, encryptSecret } from '../security.ts';
import { createDraft } from './documents.ts';

/**
 * E-IMZO ning ochiq API kalitlari — E-IMZO o'zining API sahifasida (https://127.0.0.1:64443/apidoc.html, v6.4.7)
 * shu kalitlarni beradi: panel shu kompyuterda (localhost / 127.0.0.1) ochilganda ishlaydi. Boshqa manzil uchun
 * kalit E-IMZO ishlab chiquvchisidan olinadi va `EIMZO_API_KEYS` ga yoziladi (docs/DIDOX.md).
 */
export const EIMZO_PUBLIC_KEYS: [string, string][] = [
  ['localhost', '96D0C1491615C82B9A54D9989779DF825B690748224C2B04F500F370D51827CE2644D8D4A82C18184D73AB8530BB8ED537269603F61DB0D03D2104ABF789970B'],
  ['127.0.0.1', 'A7BCFA5D490B351BE0754130DF03A068F855DB4333D43921125B9CF2670EF6A40370C646B90401955E1F7BC9CDBF59CE0B2C5467D820BE189C845D0B79CFC96F'],
];

/** Didox foydalanuvchi tokeni 360 daqiqa amal qiladi; soat farqi uchun biroz oldinroq eskirgan deb hisoblanadi. */
const SESSION_MINUTES = 350;
/** Kirim sifatida olinadigan hujjat turlari: 002 — hisob-faktura, 008 — farm hisob-faktura. */
const INVOICE_TYPES = ['002', '008'];

async function storeDocument(q: Queryable, orgId: string, provider: string, invoice: EdoInvoice, raw: unknown, status: string | null, remoteUpdated: number | null = null): Promise<string> {
  if (!invoice.externalId) throw badRequest('EDO_NO_ID', 'Hujjat identifikatori topilmadi');
  const row = (
    await q.query<{ id: string }>(
      `insert into edo_documents (org_id, provider, external_id, doc_type, number, doc_date, seller_tin, seller_name, total, status, raw, remote_updated)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12)
       on conflict (org_id, provider, external_id) do update set status = excluded.status, raw = excluded.raw, fetched_at = now(),
         remote_updated = excluded.remote_updated, number = excluded.number, doc_date = excluded.doc_date, total = excluded.total,
         seller_tin = excluded.seller_tin, seller_name = excluded.seller_name
       returning id`,
      [orgId, provider, invoice.externalId, invoice.docType, invoice.number, invoice.date, invoice.sellerTin, invoice.sellerName, invoice.total, status, json(raw), remoteUpdated],
    )
  ).rows[0]!;
  return row.id;
}

/** Didox hujjat javobidan (GET /v1/documents/{id}) holat va yetkazib beruvchi imzosi. Maydon nomlari haqiqiy javobda tekshirilmagan. */
export function documentMeta(raw: unknown): { status: string | null; toSign: string | null } {
  const data = (raw && typeof raw === 'object' ? ((raw as Record<string, unknown>).data ?? raw) : {}) as Record<string, unknown>;
  const doc = (data.document ?? {}) as Record<string, unknown>;
  const status = doc.doc_status ?? doc.status ?? doc.docStatus;
  const toSign = data.toSign;
  return { status: status === undefined || status === null ? null : String(status), toSign: typeof toSign === 'string' && toSign ? toSign : null };
}

/** Har bir qator uchun tovarni topadi: avval eslab qolingan bog'lanish, keyin shtrix-kod, keyin MXIK+qadoq. */
export async function matchLines(q: Queryable, invoice: EdoInvoice) {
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

export function registerEdoRoutes({ http, db, config, license }: App): void {
  const didox = new HubDidox({ license, secretsKey: config.secretsKey, fetchImpl: config.hubFetch });
  const now = () => config.now?.() ?? new Date();

  /** Didox xatosini panel uchun xatoga aylantiradi. 401 qaytarilmaydi — panel uni o'z seansining tugashi deb tushunadi. */
  const providerError = async (orgId: string, err: unknown): Promise<never> => {
    if (err instanceof EdoProviderError) {
      if (err.code === 'DIDOX_SESSION') {
        await db.tenant(orgId, (q) => q.query('update edo_connections set user_token_enc = null, user_token_expires_at = null where org_id = $1', [orgId]));
        throw conflict('EDO_LOGIN_REQUIRED', 'Didox seansi tugagan: qayta kiring');
      }
      const status = err.status === 401 ? 422 : err.status >= 500 ? (err.status === 503 ? 503 : 502) : err.status;
      throw new ApiError(status, err.code, err.message);
    }
    throw err;
  };

  /** Joriy Didox seansi (user-key). Yo'q yoki eskirgan bo'lsa — qayta kirish so'raladi. */
  const session = async (orgId: string): Promise<string> => {
    const row = await db.tenant(orgId, async (q) => (await q.query<{ user_token_enc: string | null; user_token_expires_at: Date | null }>('select user_token_enc, user_token_expires_at from edo_connections where org_id = $1', [orgId])).rows[0]);
    if (!row?.user_token_enc || !row.user_token_expires_at || row.user_token_expires_at.getTime() <= now().getTime()) {
      throw conflict('EDO_LOGIN_REQUIRED', 'Didox\'ga kiring (E-IMZO kaliti yoki parol bilan)');
    }
    return decryptSecret(row.user_token_enc, config.secretsKey);
  };

  const loadDidoxDoc = async (orgId: string, id: string) => {
    const row = await db.tenant(orgId, async (q) => (await q.query<{ provider: string; external_id: string; status: string | null; action: string | null; receipt_document_id: string | null; receipt_status: string | null }>(
      `select e.provider, e.external_id, e.status, e.action, e.receipt_document_id, d.status as receipt_status
       from edo_documents e left join documents d on d.id = e.receipt_document_id where e.id = $1`, [id])).rows[0]);
    if (!row) throw notFound('EHF hujjati');
    if (row.provider !== 'didox') throw conflict('EDO_NOT_DIDOX', 'Bu hujjat fayldan yuklangan: uni Didox kabinetida imzolang');
    return row;
  };

  /** Qabul qilish shartlari: hujjat bizning imzomizni kutyapti va tovar fakt bo'yicha kirim qilingan. */
  const assertAcceptable = (row: { status: string | null; receipt_status: string | null }, withoutReceipt: boolean) => {
    if (row.status !== DIDOX_AWAITING_US) throw conflict('EDO_NOT_AWAITING', `Hujjat imzo kutmayapti (holati: ${DIDOX_STATUS_UZ[row.status ?? ''] ?? row.status ?? 'noma\'lum'}). Holatni yangilang`);
    if (!withoutReceipt && row.receipt_status !== 'posted') {
      throw conflict('EDO_RECEIPT_REQUIRED', 'Avval tovarni fakt bo\'yicha qabul qiling: kirim hujjatini o\'tkazing, keyin EHF ni imzolang. Tovarsiz hujjat (xizmat) bo\'lsa — «Tovarsiz hujjat» belgisini qo\'ying');
    }
  };

  const zSignature = { pkcs7: z.string().min(16).max(4_000_000), signatureHex: z.string().regex(/^[0-9a-fA-F]{32,4096}$/) };
  const zTin = z.string().regex(/^(\d{9}|\d{14})$/, 'STIR 9 yoki JShShIR 14 raqam');

  http.get('/edo/connection', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const hubConnected = await didox.hubConnected();
    const row = await db.tenant(ctx.orgId, async (q) => (await q.query<{ user_token_enc: string | null; user_token_expires_at: Date | null; login_tin: string | null; login_method: string | null; logged_in_at: Date | null; full_name: string | null; environment: string | null }>(
      `select c.user_token_enc, c.user_token_expires_at, c.login_tin, c.login_method, c.logged_in_at, u.full_name, c.environment
       from edo_connections c left join users u on u.id = c.logged_in_by where c.org_id = $1`, [ctx.orgId])).rows[0]);
    const active = Boolean(row?.user_token_enc && row.user_token_expires_at && row.user_token_expires_at.getTime() > now().getTime());
    return {
      provider: 'didox',
      hubConnected,
      loggedIn: active,
      connected: active,
      loginTin: row?.login_tin ?? null,
      loginMethod: row?.login_method ?? null,
      loggedInAt: row?.logged_in_at ?? null,
      loggedInBy: row?.full_name ?? null,
      expiresAt: active ? row?.user_token_expires_at ?? null : null,
      /** 'demo' — markazdagi namoyish Didox'i: hujjatlar soxta, hech narsa Didox'ga yuborilmaydi. */
      environment: active ? row?.environment ?? null : null,
      eimzoApiKeys: [...EIMZO_PUBLIC_KEYS, ...(config.eimzoApiKeys ?? [])],
    };
  });

  // Didox'ga kirish. E-IMZO: brauzer STIR (yoki JShShIR) ni base64 da imzolaydi, bu yerda vaqt belgisi qo'shiladi va
  // markaz orqali token olinadi. Parol: Didox'da ro'yxatdan o'tishda qo'yilgan parol (hech qayerda saqlanmaydi).
  http.post('/edo/login', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const body = parse(
      z.discriminatedUnion('method', [
        z.object({ method: z.literal('eimzo'), tin: zTin, ...zSignature }),
        z.object({ method: z.literal('password'), tin: zTin, password: z.string().min(1).max(200) }),
      ]),
      req.body,
    );
    let result: { token: string; tin: string; viaPerson: boolean; environment: string | null };
    try {
      if (body.method === 'eimzo') {
        const ts = await didox.timestamp(body.pkcs7, body.signatureHex);
        result = await didox.login({ method: 'eimzo', tin: body.tin, signature: ts.timeStampTokenB64 });
      } else {
        result = await didox.login({ method: 'password', tin: body.tin, password: body.password });
      }
    } catch (err) {
      return providerError(ctx.orgId, err);
    }
    const expiresAt = new Date(now().getTime() + SESSION_MINUTES * 60_000);
    await db.tenant(ctx.orgId, async (q) => {
      await q.query(
        `insert into edo_connections (org_id, provider, user_token_enc, user_token_expires_at, login_tin, login_method, logged_in_by, logged_in_at, environment)
         values ($1, 'didox', $2, $3, $4, $5, $6, $7, $8)
         on conflict (org_id) do update set provider = 'didox', user_token_enc = excluded.user_token_enc, user_token_expires_at = excluded.user_token_expires_at,
           login_tin = excluded.login_tin, login_method = excluded.login_method, logged_in_by = excluded.logged_in_by, logged_in_at = excluded.logged_in_at,
           environment = excluded.environment, updated_at = now()`,
        [ctx.orgId, encryptSecret(result.token, config.secretsKey), expiresAt, result.tin, body.method, ctx.userId, now(), result.environment],
      );
      await audit(q, ctx, 'login', 'edo_connection', ctx.orgId, { method: body.method, tin: result.tin, viaPerson: result.viaPerson, environment: result.environment });
    });
    return { ok: true, tin: result.tin, viaPerson: result.viaPerson, expiresAt, environment: result.environment };
  });

  http.post('/edo/logout', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    await db.tenant(ctx.orgId, async (q) => {
      await q.query('update edo_connections set user_token_enc = null, user_token_expires_at = null, updated_at = now() where org_id = $1', [ctx.orgId]);
      await audit(q, ctx, 'logout', 'edo_connection', ctx.orgId);
    });
    return { ok: true };
  });

  // Kiruvchi hisob-fakturalarni Didox'dan oladi. O'zgarmagan hujjat (updated_unix va holat bir xil) qayta yuklanmaydi.
  http.post('/edo/fetch', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const body = parse(z.object({ from: zDate, to: zDate }), req.body);
    if (body.from > body.to) throw badRequest('EDO_DATES', 'Boshlanish sanasi tugash sanasidan keyin');
    const userKey = await session(ctx.orgId);
    const environment = await db.tenant(ctx.orgId, async (q) => (await q.query<{ environment: string | null }>('select environment from edo_connections where org_id = $1', [ctx.orgId])).rows[0]?.environment ?? null);
    const result = { listed: 0, fetched: 0, unchanged: 0, otherTypes: 0, environment };
    try {
      for (let page = 1; page <= 50; page += 1) {
        const { rows } = await didox.listPage(userKey, { page, limit: 100, doctype: INVOICE_TYPES.join(','), dateFromCreated: body.from, dateToCreated: body.to });
        for (const row of rows) {
          const summary = summaryFromListRow(row);
          if (!summary.externalId) continue;
          result.listed += 1;
          if (!INVOICE_TYPES.includes(summary.docType)) {
            result.otherTypes += 1;
            continue;
          }
          const existing = await db.tenant(ctx.orgId, async (q) => (await q.query<{ remote_updated: string | null; status: string | null }>("select remote_updated::text as remote_updated, status from edo_documents where provider = 'didox' and external_id = $1", [summary.externalId])).rows[0]);
          if (existing && summary.updatedUnix !== null && existing.remote_updated === String(summary.updatedUnix) && existing.status === summary.status) {
            result.unchanged += 1;
            continue;
          }
          const raw = await didox.getDocument(userKey, summary.externalId);
          const invoice = parseInvoice(raw, summary.externalId);
          // Didox identifikatori ustuvor: hujjat ichidagi FacturaId — soliq tizimidagi boshqa raqam.
          invoice.externalId = summary.externalId;
          invoice.docType = summary.docType;
          invoice.number ??= summary.number;
          invoice.date ??= summary.date;
          invoice.sellerTin ??= summary.sellerTin;
          invoice.sellerName ??= summary.sellerName;
          await db.tenant(ctx.orgId, async (q) => {
            const docId = await storeDocument(q, ctx.orgId, 'didox', invoice, raw, summary.status, summary.updatedUnix);
            await q.query('update edo_documents set environment = $2 where id = $1', [docId, environment]);
          });
          result.fetched += 1;
        }
        if (rows.length < 100) break;
      }
    } catch (err) {
      return providerError(ctx.orgId, err);
    }
    return result;
  });

  // Bitta hujjatning holatini va mazmunini Didox'dan qayta oladi.
  http.post('/edo/documents/:id/refresh', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const row = await loadDidoxDoc(ctx.orgId, id);
    const userKey = await session(ctx.orgId);
    let raw: unknown;
    try {
      raw = await didox.getDocument(userKey, row.external_id);
    } catch (err) {
      return providerError(ctx.orgId, err);
    }
    const meta = documentMeta(raw);
    await db.tenant(ctx.orgId, (q) => q.query('update edo_documents set raw = $2::jsonb, status = coalesce($3, status), fetched_at = now() where id = $1', [id, json(raw), meta.status]));
    return { status: meta.status ?? row.status };
  });

  // Hujjatning Didox'dagi bosma shakli (PDF, base64).
  http.get('/edo/documents/:id/pdf', async (req) => {
    const ctx = requireUser(req, 'edo.use');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const row = await loadDidoxDoc(ctx.orgId, id);
    const userKey = await session(ctx.orgId);
    try {
      return await didox.pdf(userKey, row.external_id);
    } catch (err) {
      return providerError(ctx.orgId, err);
    }
  });

  // Qabul qilish, 1-qadam: brauzerda imzolanadigan ma'lumot (hujjat base64). Imzo E-IMZO da qo'yiladi.
  http.post('/edo/documents/:id/accept/prepare', async (req) => {
    const ctx = requireUser(req, 'edo.sign');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ withoutReceipt: z.boolean().default(false) }), req.body ?? {});
    const row = await loadDidoxDoc(ctx.orgId, id);
    assertAcceptable(row, body.withoutReceipt);
    const userKey = await session(ctx.orgId);
    let data64: string | null;
    try {
      data64 = base64ToSign(await didox.documentBase64(userKey, row.external_id));
    } catch (err) {
      return providerError(ctx.orgId, err);
    }
    if (!data64) throw new ApiError(502, 'DIDOX_BAD_RESPONSE', 'Didox imzolanadigan hujjatni bermadi');
    return { data64 };
  });

  // Qabul qilish, 2-qadam: imzoga vaqt belgisi → yetkazib beruvchi imzosi (toSign) bilan birlashtirish → Didox'ga yuborish.
  http.post('/edo/documents/:id/accept', async (req) => {
    const ctx = requireUser(req, 'edo.sign');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ ...zSignature, withoutReceipt: z.boolean().default(false) }), req.body);
    const row = await loadDidoxDoc(ctx.orgId, id);
    assertAcceptable(row, body.withoutReceipt);
    const userKey = await session(ctx.orgId);
    let status: string;
    try {
      const ts = await didox.timestamp(body.pkcs7, body.signatureHex);
      const current = documentMeta(await didox.getDocument(userKey, row.external_id));
      if (!current.toSign) throw new ApiError(502, 'DIDOX_BAD_RESPONSE', 'Didox hujjatida yetkazib beruvchi imzosi (toSign) yo\'q');
      const joined = (await didox.joinSignatures(userKey, current.toSign, ts.timeStampTokenB64)) as Record<string, unknown> | string | null;
      const signature = typeof joined === 'string' ? joined : typeof joined?.pkcs7B64 === 'string' ? joined.pkcs7B64 : null;
      if (!signature) throw new ApiError(502, 'DIDOX_BAD_RESPONSE', 'Didox imzolarni birlashtirmadi');
      await didox.sign(userKey, row.external_id, signature);
      status = documentMeta(await didox.getDocument(userKey, row.external_id).catch(() => null)).status ?? '3';
    } catch (err) {
      return providerError(ctx.orgId, err);
    }
    await db.tenant(ctx.orgId, async (q) => {
      await q.query("update edo_documents set status = $2, action = 'accepted', action_at = now(), action_by = $3, action_comment = $4 where id = $1", [id, status, ctx.userId, body.withoutReceipt ? 'tovarsiz hujjat' : null]);
      await audit(q, ctx, 'accept', 'edo_document', id, { externalId: row.external_id, withoutReceipt: body.withoutReceipt });
    });
    return { ok: true, status };
  });

  // Rad etish, 1-qadam: Didox imzolanadigan ma'lumotni beradi (izoh shu bosqichda beriladi va 2-qadamda aynan takrorlanadi).
  http.post('/edo/documents/:id/reject/prepare', async (req) => {
    const ctx = requireUser(req, 'edo.sign');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ comment: z.string().trim().min(3, 'Rad etish sababini yozing').max(500) }), req.body);
    const row = await loadDidoxDoc(ctx.orgId, id);
    if (row.status !== DIDOX_AWAITING_US) throw conflict('EDO_NOT_AWAITING', 'Hujjat imzo kutmayapti: rad etib bo\'lmaydi. Holatni yangilang');
    const userKey = await session(ctx.orgId);
    let data64: string | null;
    try {
      data64 = base64ToSign(await didox.toSign(userKey, row.external_id, 'reject', body.comment));
    } catch (err) {
      return providerError(ctx.orgId, err);
    }
    if (!data64) throw new ApiError(502, 'DIDOX_BAD_RESPONSE', 'Didox rad etish uchun imzolanadigan ma\'lumotni bermadi');
    return { data64 };
  });

  http.post('/edo/documents/:id/reject', async (req) => {
    const ctx = requireUser(req, 'edo.sign');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ comment: z.string().trim().min(3).max(500), ...zSignature }), req.body);
    const row = await loadDidoxDoc(ctx.orgId, id);
    if (row.status !== DIDOX_AWAITING_US) throw conflict('EDO_NOT_AWAITING', 'Hujjat imzo kutmayapti: rad etib bo\'lmaydi. Holatni yangilang');
    const userKey = await session(ctx.orgId);
    let status: string;
    try {
      const ts = await didox.timestamp(body.pkcs7, body.signatureHex);
      await didox.reject(userKey, row.external_id, ts.timeStampTokenB64, body.comment);
      status = documentMeta(await didox.getDocument(userKey, row.external_id).catch(() => null)).status ?? '4';
    } catch (err) {
      return providerError(ctx.orgId, err);
    }
    await db.tenant(ctx.orgId, async (q) => {
      await q.query("update edo_documents set status = $2, action = 'rejected', action_at = now(), action_by = $3, action_comment = $4 where id = $1", [id, status, ctx.userId, body.comment]);
      await audit(q, ctx, 'reject', 'edo_document', id, { externalId: row.external_id, comment: body.comment });
    });
    return { ok: true, status };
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
                  e.receipt_document_id as "receiptDocumentId", d.number as "receiptNumber", d.status as "receiptStatus",
                  e.action, e.action_at as "actionAt", e.environment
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
      const row = (await q.query<{ raw: unknown; external_id: string; receipt_document_id: string | null; provider: string; status: string | null; doc_type: string; action: string | null; action_at: Date | null; action_comment: string | null; receipt_status: string | null; action_by_name: string | null; environment: string | null }>(
        `select e.raw, e.external_id, e.receipt_document_id, e.provider, e.status, e.doc_type, e.action, e.action_at, e.action_comment, d.status as receipt_status, u.full_name as action_by_name, e.environment
         from edo_documents e left join documents d on d.id = e.receipt_document_id left join users u on u.id = e.action_by where e.id = $1`, [id])).rows[0];
      if (!row) throw notFound('EHF hujjati');
      const invoice = parseInvoice(row.raw, row.external_id);
      if (row.provider === 'didox') {
        invoice.externalId = row.external_id;
        invoice.docType = row.doc_type;
      }
      return {
        id, receiptDocumentId: row.receipt_document_id, receiptStatus: row.receipt_status, ...invoice,
        provider: row.provider, didoxStatus: row.status, didoxStatusLabel: row.provider === 'didox' ? (DIDOX_STATUS_UZ[row.status ?? ''] ?? row.status) : null,
        awaitingOurSignature: row.provider === 'didox' && row.status === DIDOX_AWAITING_US,
        action: row.action, actionAt: row.action_at, actionComment: row.action_comment, actionBy: row.action_by_name, environment: row.environment,
        lines: await matchLines(q, invoice),
      };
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
