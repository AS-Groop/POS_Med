/**
 * Asl Belgisi (markirovka) yo'llari.
 *
 *  GET    /asl/connection            — ulanish holati (kalitning o'zi hech qachon qaytarilmaydi)
 *  PUT    /asl/connection            — muhit va API kalitini saqlash, kalitni darhol tekshirish
 *  DELETE /asl/connection            — kalitni o'chirish
 *  POST   /asl/connection/check      — kalitni qayta tekshirish (§2.1.4)
 *  POST   /asl/codes/check           — ixtiyoriy kodlarni tekshirish (panel)
 *  POST   /asl/expand                — quti (SSCC/agregat) kodidan ichidagi qadoq kodlarini olish (§9.3)
 *  GET    /asl/product?gtin=         — GTIN bo'yicha Asl Belgisidagi tovar tavsifi (§10.2)
 *  GET    /asl/product-file/:id      — kartochkadagi mahsulot fotosurati (§10.4), rasm sifatida
 *  GET    /asl/party/:tin            — kontragent Asl Belgisida ro'yxatdanmi (§12.1)
 *  POST   /documents/:id/asl-check   — kirim qoralamasidagi barcha kodlarni tekshirish (egalik, holat, muddat, seriya)
 *  POST   /pos/asl-check             — kassa: sotuvdan oldin kodlarni tekshirish (qisqa kutish, kesh)
 *
 * HOLATI: QORALAMA — haqiqiy Asl Belgisi bilan sinalmagan (API kaliti va sinov muhiti yo'q). docs/ASL-BELGISI.md.
 */
import { type PosAslCheckResponse, fiscalLabel, fullMarkingCode, isAggregateCode, tashkentDate, tryParseMarkingCode } from '@pos-med/domain';
import { z } from 'zod';
import { DRUG_CATALOG_COLUMNS } from '../drug-catalog.ts';
import { type App, ApiError, assertBranch, audit, badRequest, conflict, notFound, parse, requireRegister, requireUser, zUuid } from '../http.ts';
import { ASL_ENVIRONMENTS, AslApiError } from '../markirovka/aslbelgisi.ts';
import { describeCard, describeCode, fillPartyNames, tinsWithoutName } from '../markirovka/describe.ts';
import { aslIdentity, checkCodes, loadAslContext } from '../markirovka/service.ts';
import { encryptSecret } from '../security.ts';
import { loadSettings } from '../settings.ts';

const zCodes = z.array(z.string().trim().min(1).max(400)).min(1).max(1000);

export function registerMarkirovkaRoutes({ http, db, config }: App): void {
  const now = () => (config.now ?? (() => new Date()))();
  const today = () => tashkentDate(now().toISOString())!;

  const connectionStatus = async (orgId: string) =>
    db.tenant(orgId, async (q) => {
      const row = (
        await q.query<{ env: string; base_url: string; api_key_enc: string | null; party_tin: string | null; key_expires_on: Date | null; last_check_at: Date | null; last_check_ok: boolean | null; last_error: string | null }>(
          'select env, base_url, api_key_enc, party_tin, key_expires_on, last_check_at, last_check_ok, last_error from asl_connections where org_id = $1',
          [orgId],
        )
      ).rows[0];
      const settings = await loadSettings(q, orgId);
      const orgTin = (await q.query<{ tin: string }>('select tin from organizations where id = $1', [orgId])).rows[0]!.tin;
      // tin — Asl Belgisiga yuboriladigan STIR; partyTin — tashkilot STIRidan farqli, qo'lda kiritilgani (bo'lmasa null).
      const partyTin = row?.party_tin ?? null;
      const tin = partyTin ?? orgTin;
      if (!row?.api_key_enc) return { configured: false, tin, orgTin, partyTin, policy: settings.aslBelgisi, env: row?.env ?? 'stage' };
      const expires = row.key_expires_on ? new Date(row.key_expires_on) : null;
      return {
        configured: true,
        tin,
        orgTin,
        partyTin,
        env: row.env,
        baseUrl: row.base_url,
        keyExpiresOn: expires?.toISOString() ?? null,
        // Kalit 90 kungacha amal qiladi; tugashiga oz qolganini panel ko'rsatadi.
        keyDaysLeft: expires ? Math.floor((expires.getTime() - now().getTime()) / 86_400_000) : null,
        lastCheckAt: row.last_check_at,
        lastCheckOk: row.last_check_ok,
        lastError: row.last_error,
        policy: settings.aslBelgisi,
      };
    });

  /** Kalitni Asl Belgisida tekshiradi (tarmoq — tranzaksiyadan tashqarida) va natijani saqlaydi. */
  const verifyKey = async (orgId: string) => {
    const ctx = await db.tenant(orgId, (q) => loadAslContext(q, orgId, config, 15_000));
    if (!ctx) throw conflict('ASL_NOT_CONNECTED', 'Asl Belgisi API kaliti kiritilmagan');
    let ok = false;
    let expiresOn: string | null = null;
    let error: string | null = null;
    try {
      const result = await ctx.client.checkKey(ctx.tin);
      ok = result.isTinCorrect;
      expiresOn = result.expiresOn;
      if (!ok) error = `Kalit STIR ${ctx.tin} ga tegishli emas: u boshqa tashkilot kabinetida yaratilgan. Kalit qaysi tashkilotniki bo'lsa, «Asl Belgisidagi STIR» maydoniga o'sha STIRni yozing`;
    } catch (err) {
      if (!(err instanceof AslApiError)) throw err;
      error = err.message;
    }
    await db.tenant(orgId, (q) =>
      q.query(
        `update asl_connections set last_check_at = now(), last_check_ok = $2, last_error = $3,
           key_expires_on = coalesce($4::timestamptz, key_expires_on), updated_at = now() where org_id = $1`,
        [orgId, ok, error, expiresOn],
      ),
    );
  };

  http.get('/asl/connection', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    return connectionStatus(ctx.orgId);
  });

  http.put('/asl/connection', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const body = parse(
      z.object({
        env: z.enum(['stage', 'prod']),
        // Kalit — LK da ko'rsatilgan qiymat (UUID ko'rinishida); kalit ID si emas.
        // Kabinetdan nusxa olinganda "Bearer " yoki qo'shtirnoq qo'shilib qolishi mumkin — olib tashlanadi.
        apiKey: z.preprocess(
          (v) => (typeof v === 'string' ? v.trim().replace(/^["']+|["']+$/g, '').trim().replace(/^bearer\s+/i, '').trim() : v),
          z.string().min(16, 'Kalit juda qisqa: kalit ID si emas, kalitning o\'zini kiriting').max(500).regex(/^[\x21-\x7e]+$/, 'Kalitda faqat lotin belgilari bo\'ladi'),
        ).optional(),
        // Asl Belgisidagi STIR (tashkilot STIRidan farq qilsa). null — tashkilot STIRiga qaytarish.
        tin: z.string().trim().regex(/^(\d{9}|\d{14})$/, 'STIR 9 yoki JShShIR 14 raqam').nullable().optional(),
      }),
      req.body,
    );
    await db.tenant(ctx.orgId, async (q) => {
      const exists = (await q.query('select 1 from asl_connections where org_id = $1', [ctx.orgId])).rows.length > 0;
      if (!exists && !body.apiKey) throw badRequest('ASL_KEY_REQUIRED', 'API kalitini kiriting');
      await q.query(
        `insert into asl_connections (org_id, env, base_url, api_key_enc, party_tin) values ($1,$2,$3,$4,$5)
         on conflict (org_id) do update set env = excluded.env, base_url = excluded.base_url,
           party_tin = case when $6::boolean then excluded.party_tin else asl_connections.party_tin end,
           api_key_enc = coalesce(excluded.api_key_enc, asl_connections.api_key_enc),
           key_expires_on = case when excluded.api_key_enc is null then asl_connections.key_expires_on else null end,
           last_check_at = null, last_check_ok = null, last_error = null, updated_at = now()`,
        [ctx.orgId, body.env, ASL_ENVIRONMENTS[body.env], body.apiKey ? encryptSecret(body.apiKey, config.secretsKey) : null, body.tin ?? null, body.tin !== undefined],
      );
      await audit(q, ctx, 'update', 'asl_connection', ctx.orgId, { env: body.env, apiKeySet: Boolean(body.apiKey), tin: body.tin });
    });
    await verifyKey(ctx.orgId);
    return connectionStatus(ctx.orgId);
  });

  http.delete('/asl/connection', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    await db.tenant(ctx.orgId, async (q) => {
      await q.query('update asl_connections set api_key_enc = null, key_expires_on = null, last_check_ok = null, last_error = null, updated_at = now() where org_id = $1', [ctx.orgId]);
      await audit(q, ctx, 'delete', 'asl_connection', ctx.orgId);
    });
    return connectionStatus(ctx.orgId);
  });

  http.post('/asl/connection/check', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    await verifyKey(ctx.orgId);
    return connectionStatus(ctx.orgId);
  });

  http.post('/asl/codes/check', async (req) => {
    const ctx = requireUser(req, 'stock.receive');
    const body = parse(z.object({ codes: zCodes }), req.body);
    const result = await checkCodes(db, config, ctx.orgId, body.codes, { context: 'manual', todayIso: today(), force: true });
    if (!result.enabled) throw conflict('ASL_NOT_CONNECTED', 'Asl Belgisi ulanmagan: Sozlamalar → Asl Belgisi bo\'limida API kalitini kiriting');
    return result;
  });

  // Quti kodini yoyish. Ichma-ich qutilar (BOX_LV_2 ichida BOX_LV_1) ham ochiladi; natija — faqat qadoq kodlari.
  http.post('/asl/expand', async (req) => {
    const ctx = requireUser(req, 'stock.receive');
    const body = parse(z.object({ code: z.string().trim().min(18).max(100) }), req.body);
    const key = aslIdentity(body.code);
    if (!key) throw badRequest('ASL_BAD_CODE', 'Kod tanilmadi');
    const asl = await db.tenant(ctx.orgId, (q) => loadAslContext(q, ctx.orgId, config));
    if (!asl) throw conflict('ASL_NOT_CONNECTED', 'Asl Belgisi ulanmagan: quti kodini ochish uchun API kaliti kerak');
    const units: string[] = [];
    const forbidden: string[] = [];
    const missing: string[] = [];
    let level = [key.code];
    try {
      for (let depth = 0; depth < 4 && level.length > 0; depth += 1) {
        const info = await asl.client.ownerCheck(level, asl.tin);
        const next: string[] = [];
        for (const code of level) {
          const r = info.get(code);
          if (!r || !r.found) missing.push(code);
          else if (r.ownedByUs === false) forbidden.push(code);
          else if (r.children.length === 0 && r.packageType === 'UNIT') units.push(code);
          else for (const child of r.children) (isAggregateCode(child) ? next : units).push(child);
        }
        level = next;
        if (units.length > 10_000) break;
      }
    } catch (err) {
      if (err instanceof AslApiError) throw new ApiError(502, 'ASL_API', err.message);
      throw err;
    }
    return { code: key.code, codes: [...new Set(units)], forbidden, missing };
  });

  http.get('/asl/product', async (req) => {
    const ctx = requireUser(req, 'catalog.read');
    const { gtin } = parse(z.object({ gtin: z.string().regex(/^\d{8,14}$/, 'GTIN 8–14 raqam') }), req.query);
    const asl = await db.tenant(ctx.orgId, (q) => loadAslContext(q, ctx.orgId, config));
    if (!asl) throw conflict('ASL_NOT_CONNECTED', 'Asl Belgisi ulanmagan');
    try {
      return { items: await asl.client.productsByGtin(gtin.padStart(14, '0')) };
    } catch (err) {
      if (err instanceof AslApiError) throw new ApiError(502, 'ASL_API', err.message);
      throw err;
    }
  });

  // §10.4: kartochkadagi mahsulot fotosurati. Panel uni tokenli so'rov bilan olib ko'rsatadi; kalit brauzerga tushmaydi.
  http.get('/asl/product-file/:id', async (req, reply) => {
    const ctx = requireUser(req, 'stock.read');
    const { id } = parse(z.object({ id: z.string().regex(/^[0-9A-Za-z-]{8,64}(\.[A-Za-z0-9]{2,5})?$/, "Fayl nomi noto'g'ri") }), req.params);
    const asl = await db.tenant(ctx.orgId, (q) => loadAslContext(q, ctx.orgId, config));
    if (!asl) throw conflict('ASL_NOT_CONNECTED', 'Asl Belgisi ulanmagan');
    try {
      const file = await asl.client.productFile(id);
      reply.header('content-type', file.contentType);
      reply.header('cache-control', 'private, max-age=86400');
      return file.bytes;
    } catch (err) {
      if (err instanceof AslApiError) throw new ApiError(err.status === 404 ? 404 : 502, 'ASL_API', err.message);
      throw err;
    }
  });

  // «Kodni sinash» (panel → Sozlamalar → Asl Belgisi): bitta kod bo'yicha hamma narsa — koddan o'qilgani, bizning bazamiz,
  // Asl Belgisi xulosasi va API ning ishlovsiz javoblari. Hech narsa yaratmaydi; xulosa keshga yoziladi (keyingi kirim/sotuv uchun).
  http.post('/asl/inspect', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    const body = parse(z.object({ code: z.string().trim().min(8).max(400) }), req.body);
    const raw = body.code;
    const key = aslIdentity(raw);
    const parsed = tryParseMarkingCode(raw);
    const local = await db.tenant(ctx.orgId, async (q) => {
      const gtin = parsed?.gtin ?? null;
      const product = gtin
        ? (await q.query<{ id: string; trade_name: string; marked: boolean; mxik_code: string | null }>('select p.id, p.trade_name, p.marked, p.mxik_code from product_barcodes b join products p on p.id = b.product_id where b.gtin = $1 and b.active limit 1', [gtin])).rows[0] ?? null
        : null;
      const marking = key
        ? (await q.query<{ status: string; units_left: number; series: string; expiry_date: string; location: string | null }>(
            `select m.status, m.units_left, b.series, b.expiry_date, l.name as location
             from marking_codes m join batches b on b.id = m.batch_id left join locations l on l.id = m.location_id where m.identity = $1`,
            [key.identity],
          )).rows[0] ?? null
        : null;
      // Dorilar ma'lumotnomasi (Milliy katalog + Davlat reyestri): avval shtrix-kod, bo'lmasa kartochkadagi MXIK bo'yicha.
      const reference =
        (gtin ? (await q.query(`select ${DRUG_CATALOG_COLUMNS} from drug_catalog c where c.gtin = $1`, [gtin])).rows[0] : undefined)
        ?? (product?.mxik_code ? (await q.query(`select ${DRUG_CATALOG_COLUMNS} from drug_catalog c where c.mxik_code = $1`, [product.mxik_code])).rows[0] : undefined)
        ?? null;
      return {
        product: product ? { id: product.id, name: product.trade_name, marked: product.marked, mxikCode: product.mxik_code } : null,
        marking,
        reference: reference ? { ...reference, matchedBy: gtin && reference.gtin === gtin ? 'gtin' : 'mxik' } : null,
      };
    });
    const decoded = {
      recognized: Boolean(parsed) || Boolean(key),
      aggregate: key ? isAggregateCode(raw) : false,
      gtin: parsed?.gtin ?? null,
      serial: parsed?.serial ?? null,
      identificationCode: key?.code ?? null,
      fiscalLabel: parsed ? fiscalLabel(raw) : null,
      expiry: parsed?.expiry ?? null,
      batch: parsed?.batch ?? null,
      hasCrypto: Boolean(fullMarkingCode(raw)),
    };
    const asl = await db.tenant(ctx.orgId, (q) => loadAslContext(q, ctx.orgId, config));
    if (!key || !asl) return { decoded, local, connected: Boolean(asl), evaluation: null, product: null, details: null, raw: null };

    const result = await checkCodes(db, config, ctx.orgId, [raw], { context: 'manual', todayIso: today(), force: true, expected: local.marking ? new Map([[key.identity, { expiry: local.marking.expiry_date, series: local.marking.series }]]) : undefined });
    const outcome = result.outcomes[0]!;
    const rawResponses: Record<string, { ok: boolean; data?: unknown; error?: string; status?: number }> = await asl.client.inspectRaw(key.code, asl.tin, fullMarkingCode(raw));
    // Kod tafsiloti (§9.1 + §9.2 + §9.3) va tovar kartochkasi (§10.2 + §10.3, ID §9.1 dagi productId dan).
    const described = describeCode(key.code, rawResponses);
    const pubRow = rawResponses.publicInfo?.ok && Array.isArray(rawResponses.publicInfo.data) ? (rawResponses.publicInfo.data[0] as { gtin?: string } | undefined) : undefined;
    const cardRaw = await asl.client.productCardRaw(decoded.gtin ?? pubRow?.gtin ?? null, described.code?.productId ?? null);
    rawResponses.productSearch = cardRaw.search;
    if (cardRaw.card) rawResponses.productCard = cardRaw.card;
    const card = describeCard(cardRaw.search.ok ? cardRaw.search.data : null, cardRaw.card?.ok ? cardRaw.card.data : null);
    const details = { ...described, card };
    // Nomi kelmagan STIRlar (masalan kartochka egasi, tarixdagi tomonlar) — §12.1 bilan, ko'pi bilan 4 ta so'rov.
    // O'z tashkilotimiz nomi bazadan (Asl Belgisidagi STIR qo'lda kiritilgan bo'lsa ham shu tashkilot).
    const orgName = (await db.tenant(ctx.orgId, (q) => q.query<{ name: string }>('select name from organizations where id = $1', [ctx.orgId]))).rows[0]?.name;
    if (orgName) fillPartyNames(details, new Map([[asl.tin, orgName]]));
    const unnamed = tinsWithoutName(details).slice(0, 4);
    if (unnamed.length) {
      const names = new Map<string, string>();
      for (const tin of unnamed) {
        const p = await asl.client.partyStatus(tin).catch(() => null);
        if (p?.name) names.set(tin, p.name);
      }
      fillPartyNames(details, names);
    }
    // Avvalgi qisqa ko'rinish (moslik uchun): kartochka nomi, tovar guruhi, holati.
    const product: unknown = card
      ? { id: card.id, gtin: card.gtin, name: card.name, productGroup: card.productGroup?.code ?? null, status: card.status?.code ?? null, tnved: card.tnved?.code ?? null }
      : cardRaw.search.ok ? null : { error: cardRaw.search.error };
    // Sinash oynasida kripto-tekshiruv sozlamadan qat'i nazar bajariladi — natijasini xulosaga ham qo'shamiz.
    const verifyRows = rawResponses.verify?.ok && Array.isArray(rawResponses.verify.data) ? (rawResponses.verify.data as { verified?: boolean }[]) : [];
    if (outcome.info && verifyRows[0] && outcome.info.verified === null) outcome.info.verified = verifyRows[0].verified === true;
    await db.tenant(ctx.orgId, (q) => audit(q, ctx, 'asl_inspect', 'marking_code', key.identity, { verdict: outcome.verdict }));
    return {
      decoded,
      local,
      connected: true,
      tin: asl.tin,
      evaluation: { verdict: outcome.verdict, issues: outcome.issues, info: outcome.info, error: result.error ?? null },
      product,
      details,
      raw: rawResponses,
    };
  });

  http.get('/asl/party/:tin', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    const { tin } = parse(z.object({ tin: z.string().regex(/^(\d{9}|\d{14})$/, 'STIR 9 yoki JShShIR 14 raqam') }), req.params);
    const asl = await db.tenant(ctx.orgId, (q) => loadAslContext(q, ctx.orgId, config));
    if (!asl) throw conflict('ASL_NOT_CONNECTED', 'Asl Belgisi ulanmagan');
    try {
      return await asl.client.partyStatus(tin);
    } catch (err) {
      if (err instanceof AslApiError) throw new ApiError(502, 'ASL_API', err.message);
      throw err;
    }
  });

  // Kirim qoralamasi: barcha kodlar Asl Belgisida tekshiriladi va natija keshga yoziladi. "O'tkazish" shu keshga qaraydi.
  http.post('/documents/:id/asl-check', async (req) => {
    const ctx = requireUser(req, 'stock.receive');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const lines = await db.tenant(ctx.orgId, async (q) => {
      const doc = (await q.query<{ kind: string; status: string; branch_id: string }>('select kind, status, branch_id from documents where id = $1', [id])).rows[0];
      if (!doc) throw notFound('Hujjat');
      assertBranch(ctx, doc.branch_id);
      if (doc.kind !== 'receipt') throw badRequest('ASL_RECEIPT_ONLY', 'Asl Belgisi tekshiruvi kirim hujjati uchun');
      return (
        await q.query<{ line_no: number; trade_name: string; series: string | null; expiry_date: string | null; codes: string[] }>(
          `select l.line_no, p.trade_name, l.series, l.expiry_date, l.codes
           from document_lines l join products p on p.id = l.product_id where l.document_id = $1 order by l.line_no`,
          [id],
        )
      ).rows;
    });
    const all = lines.flatMap((l) => l.codes);
    if (all.length === 0) throw badRequest('ASL_NO_CODES', 'Hujjatda markirovka kodlari yo\'q');
    const expected = new Map<string, { expiry: string | null; series: string | null }>();
    for (const l of lines) for (const c of l.codes) {
      const key = aslIdentity(c);
      if (key) expected.set(key.identity, { expiry: l.expiry_date, series: l.series });
    }
    const result = await checkCodes(db, config, ctx.orgId, all, { context: 'receipt', todayIso: today(), expected, force: true });
    if (!result.enabled) throw conflict('ASL_NOT_CONNECTED', 'Asl Belgisi ulanmagan: Sozlamalar → Asl Belgisi bo\'limida API kalitini kiriting');
    const byRaw = new Map(result.outcomes.map((o) => [o.raw, o]));
    const out = lines
      .filter((l) => l.codes.length > 0)
      .map((l) => ({
        lineNo: l.line_no,
        productName: l.trade_name,
        results: l.codes.map((c) => {
          const o = byRaw.get(c)!;
          return { code: c, identity: o.identity, verdict: o.verdict, issues: o.issues, status: o.info?.status ?? null, checkedAt: o.checkedAt };
        }),
      }));
    const flat = out.flatMap((l) => l.results);
    await db.tenant(ctx.orgId, (q) => audit(q, ctx, 'asl_check', 'document', id, { codes: flat.length, negative: flat.filter((r) => r.verdict === 'negative').length, error: result.error ?? null }));
    return {
      lines: out,
      summary: { ok: flat.filter((r) => r.verdict === 'ok').length, negative: flat.filter((r) => r.verdict === 'negative').length, unknown: flat.filter((r) => r.verdict === 'unknown').length },
      policy: (await db.tenant(ctx.orgId, (q) => loadSettings(q, ctx.orgId))).aslBelgisi.receipt,
      ...(result.error ? { error: result.error } : {}),
    };
  });

  // Kassa: javobni kutish vaqti qisqa. Tugun ham Asl Belgisini shu muddatdan oshirmasdan kutadi; javob bo'lmasa — unknown.
  http.post('/pos/asl-check', async (req): Promise<PosAslCheckResponse> => {
    const reg = requireRegister(req);
    const body = parse(z.object({ codes: z.array(z.string().min(1).max(400)).min(1).max(200) }), req.body);
    const settings = await db.tenant(reg.orgId, (q) => loadSettings(q, reg.orgId));
    if (settings.aslBelgisi.sale === 'off') return { enabled: false, results: [] };
    const result = await checkCodes(db, config, reg.orgId, body.codes, { context: 'sale', todayIso: today(), timeoutMs: settings.aslBelgisi.saleTimeoutMs });
    return {
      enabled: result.enabled,
      results: result.outcomes.map((o) => ({ identity: o.identity, verdict: o.verdict, issues: o.issues, checkedAt: o.checkedAt, source: o.source })),
      ...(result.error ? { error: result.error } : {}),
    };
  });
}

