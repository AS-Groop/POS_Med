/**
 * Didox shlyuzi (markaziy server tomoni).
 *
 * Hamkorlik tokeni (`Partner-Authorization`) faqat shu yerda turadi: Didox kirishni IP manzilga bog'laydi va token
 * bizning (integratorning) sirimiz. Dorixona tuguni Didox'ga to'g'ridan-to'g'ri murojaat qilmaydi — `POST /node/didox/:op`
 * orqali so'raydi, markaz hamkorlik tokenini qo'shib Didox'ga uzatadi.
 *
 * Xavfsizlik qoidalari:
 *  - umumiy proksi EMAS: faqat ro'yxatdagi amallar, har birining yo'li va parametrlari shu yerda qotirilgan;
 *  - foydalanuvchi tokeni (`user-key`), parol, imzo va hujjat mazmuni saqlanmaydi va jurnalga yozilmaydi
 *    (faqat amal nomi, hujjat identifikatori va natija);
 *  - kirish faqat shartnomadagi STIR nomidan: boshqa tashkilot tokeni bu tugunga berilmaydi;
 *  - obuna (EHF moduli) va tugun holati markazda ham tekshiriladi;
 *  - tugun bo'yicha so'rovlar chegarasi (umumiy oylik Didox chegarasini bitta dorixona tugatib qo'ymasin).
 *
 * HOLATI: rasmiy hujjat (api-docs.didox.uz, 2026-11-30) bo'yicha yozilgan, soxta Didox bilan sinalgan.
 * Haqiqiy Didox bilan SINALMAGAN — hamkorlik tokeni yo'q. Tekshirish kerak bo'lgan joylar `docs/DIDOX.md` da.
 */
import type { Db, Queryable } from '@pos-med/db';
import { decryptSecret, encryptSecret } from '@pos-med/db/security';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { createDemoDidox } from './didox-demo.ts';

export const DIDOX_ENVIRONMENTS = {
  /** Namoyish: markaz ichidagi soxta Didox (didox-demo.ts). Tashqariga hech narsa yuborilmaydi, token kerak emas. */
  demo: 'https://namoyish.didox.invalid',
  test: 'https://testapi3.didox.uz',
  prod: 'https://api-partners.didox.uz',
} as const;
export type DidoxEnvironment = keyof typeof DIDOX_ENVIRONMENTS;

/** Hujjat identifikatori Didox'da 32 ta hex belgi. */
const zDocId = z.string().regex(/^[0-9A-Fa-f]{32}$/, 'Didox hujjat identifikatori 32 ta belgi');
const zUserKey = z.string().trim().min(8).max(200);
const zB64 = z.string().regex(/^[A-Za-z0-9+/=\r\n_-]+$/, 'base64 kutilgan').min(16).max(4_000_000);
const zTin = z.string().regex(/^(\d{9}|\d{14})$/, 'STIR 9 yoki JShShIR 14 raqam');
const zIsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export class DidoxGatewayError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface DidoxCall {
  method: 'GET' | 'POST';
  path: string;
  query?: Record<string, string | undefined>;
  body?: unknown;
  userKey?: string;
  /** Javob ikkilik (PDF): base64 qilib qaytariladi. */
  binary?: boolean;
  /** Bu amalda 401 foydalanuvchi seansi emas, balki noto'g'ri imzo/parol degani. */
  loginCall?: boolean;
}

/** Didox javobidagi xato matni (qisqartirilgan, maxfiy ma'lumotsiz). */
function didoxMessage(text: string): string {
  let message = text;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed === 'string') message = parsed;
    else if (parsed && typeof parsed === 'object') {
      const o = parsed as Record<string, unknown>;
      message = String(o.message ?? o.error ?? o.errors ?? JSON.stringify(parsed));
    }
  } catch {
    // matn holida qoladi
  }
  return message.replace(/\s+/g, ' ').trim().slice(0, 300);
}

export async function didoxRequest(fetchImpl: typeof fetch, baseUrl: string, partnerToken: string, call: DidoxCall, timeoutMs = 25_000): Promise<unknown> {
  const url = new URL(call.path, baseUrl);
  for (const [k, v] of Object.entries(call.query ?? {})) if (v !== undefined && v !== '') url.searchParams.set(k, v);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: call.method,
      headers: {
        'Partner-Authorization': partnerToken,
        ...(call.userKey ? { 'user-key': call.userKey } : {}),
        Accept: call.binary ? 'application/pdf, */*' : 'application/json',
        'Accept-Language': 'uz',
        ...(call.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(call.body !== undefined ? { body: JSON.stringify(call.body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new DidoxGatewayError(503, 'DIDOX_UNAVAILABLE', 'Didox serveriga ulanib bo\'lmadi. Birozdan keyin qayta urinib ko\'ring');
  }
  if (response.ok) {
    if (call.binary) return { base64: Buffer.from(await response.arrayBuffer()).toString('base64'), contentType: response.headers.get('content-type') };
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  const message = didoxMessage(await response.text().catch(() => ''));
  if (response.status === 401) {
    // Hamkorlik tokeni muammosi — operatorniki, dorixona qayta kirib tuzata olmaydi.
    if (/partner/i.test(message)) throw new DidoxGatewayError(502, 'DIDOX_PARTNER', 'Markaziy serverdagi Didox hamkorlik tokeni qabul qilinmadi. Xizmat ko\'rsatuvchiga murojaat qiling');
    if (call.loginCall) throw new DidoxGatewayError(401, 'DIDOX_LOGIN_FAILED', `Didox kirishni rad etdi: ${message || 'imzo yoki parol noto\'g\'ri'}`);
    throw new DidoxGatewayError(401, 'DIDOX_SESSION', 'Didox seansi tugagan yoki yaroqsiz: qayta kiring');
  }
  if (response.status === 403) throw new DidoxGatewayError(403, 'DIDOX_FORBIDDEN', `Didox bu amalga ruxsat bermadi: ${message}`);
  if (response.status === 404) throw new DidoxGatewayError(404, 'DIDOX_NOT_FOUND', 'Didox\'da hujjat topilmadi');
  if (response.status === 423) throw new DidoxGatewayError(423, 'DIDOX_LOCKED', message || 'Didox hisobi bloklangan');
  if (response.status === 429) throw new DidoxGatewayError(429, 'DIDOX_RATE_LIMIT', message || 'Didox so\'rovlar chegarasi: birozdan keyin urinib ko\'ring');
  if (response.status === 422 || response.status === 400) throw new DidoxGatewayError(422, 'DIDOX_REJECTED', message || 'Didox so\'rovni rad etdi');
  throw new DidoxGatewayError(502, 'DIDOX_ERROR', `Didox xatosi: HTTP ${response.status}${message ? ` — ${message}` : ''}`);
}

/* ------------------------------------------------------------------ amallar */

export interface DidoxOpContext {
  tenantTin: string;
  request: (call: DidoxCall) => Promise<unknown>;
}

/** Didox kirish javobidan token. */
function tokenOf(data: unknown): string {
  const token = data && typeof data === 'object' ? (data as Record<string, unknown>).token : undefined;
  if (typeof token !== 'string' || token.length < 8) throw new DidoxGatewayError(502, 'DIDOX_BAD_RESPONSE', 'Didox kirish javobida token yo\'q');
  return token;
}

const listQuery = z.object({
  page: z.number().int().min(1).max(1000).default(1),
  limit: z.number().int().min(1).max(100).default(100),
  doctype: z.string().regex(/^\d{3}(,\d{3})*$/).max(40).optional(),
  status: z.string().regex(/^\d{1,3}(,\d{1,3})*$/).max(60).optional(),
  partner: zTin.optional(),
  dateFromCreated: zIsoDate.optional(),
  dateToCreated: zIsoDate.optional(),
  dateFromUpdated: zIsoDate.optional(),
  dateToUpdated: zIsoDate.optional(),
  docDateFromCreated: zIsoDate.optional(),
  docDateToCreated: zIsoDate.optional(),
});

/**
 * Tugun so'rashi mumkin bo'lgan amallar. Har birida yo'l va parametrlar qotirilgan; kiruvchi hujjatlar (`owner=0`)
 * bilan ishlanadi — chiquvchi hujjat yaratish va jo'natish bu shlyuzda yo'q.
 */
export const DIDOX_OPS = {
  /** E-IMZO imzosiga vaqt belgisi (timestamp) qo'shish: kirish va har bir imzodan oldin. */
  timestamp: {
    schema: z.object({ pkcs7: zB64, signatureHex: z.string().regex(/^[0-9a-fA-F]{32,4096}$/) }),
    run: async (c: DidoxOpContext, b: { pkcs7: string; signatureHex: string }) => {
      const data = (await c.request({ method: 'POST', path: '/v1/dsvs/timestamp', body: { pkcs7: b.pkcs7, signatureHex: b.signatureHex } })) as Record<string, unknown> | null;
      const token = data?.timeStampTokenB64;
      if (typeof token !== 'string' || !token) throw new DidoxGatewayError(502, 'DIDOX_BAD_RESPONSE', 'Didox imzoga vaqt belgisini qo\'ymadi');
      return { timeStampTokenB64: token };
    },
  },

  /**
   * Kirish: E-IMZO imzosi (STIR/JShShIR base64 da imzolangan, vaqt belgisi bilan) yoki parol.
   * Faqat shartnomadagi tashkilot nomidan: jismoniy shaxs kaliti (JShShIR) bilan kirilsa, darhol shu tashkilotga
   * "kompaniyaga kirish" qilinadi va dorixonaga faqat kompaniya tokeni beriladi.
   */
  login: {
    schema: z.discriminatedUnion('method', [
      z.object({ method: z.literal('eimzo'), tin: zTin, signature: zB64 }),
      z.object({ method: z.literal('password'), tin: zTin, password: z.string().min(1).max(200) }),
    ]),
    run: async (c: DidoxOpContext, b: { method: 'eimzo'; tin: string; signature: string } | { method: 'password'; tin: string; password: string }) => {
      const person = b.tin !== c.tenantTin;
      if (person && b.tin.length !== 14) {
        throw new DidoxGatewayError(403, 'TIN_MISMATCH', `Bu kalit boshqa tashkilotniki (STIR ${b.tin}). Dorixona shartnomasi STIR ${c.tenantTin} bo'yicha`);
      }
      const first = tokenOf(
        b.method === 'eimzo'
          ? await c.request({ method: 'POST', path: `/v1/auth/${b.tin}/token/uz`, body: { signature: b.signature }, loginCall: true })
          : await c.request({ method: 'POST', path: `/v1/auth/${b.tin}/password/uz`, body: { password: b.password }, loginCall: true }),
      );
      if (!person) return { token: first, tin: c.tenantTin, viaPerson: false };
      const company = tokenOf(await c.request({ method: 'POST', path: `/v1/auth/company/${c.tenantTin}/login/uz`, userKey: first, body: {}, loginCall: true }));
      return { token: company, tin: c.tenantTin, viaPerson: true };
    },
  },

  list: {
    schema: z.object({ userKey: zUserKey, query: listQuery }),
    run: (c: DidoxOpContext, b: { userKey: string; query: z.infer<typeof listQuery> }) =>
      c.request({
        method: 'GET',
        path: '/v2/documents',
        userKey: b.userKey,
        query: Object.fromEntries(Object.entries({ ...b.query, owner: '0' }).map(([k, v]) => [k, v === undefined ? undefined : String(v)])),
      }),
  },

  get: {
    schema: z.object({ userKey: zUserKey, id: zDocId }),
    run: (c: DidoxOpContext, b: { userKey: string; id: string }) => c.request({ method: 'GET', path: `/v1/documents/${b.id}`, query: { owner: '0' }, userKey: b.userKey }),
  },

  /** Kiruvchi hujjatni qabul qilish uchun imzolanadigan ma'lumot (E-IMZO 6.3.5+). */
  documentBase64: {
    schema: z.object({ userKey: zUserKey, id: zDocId }),
    run: (c: DidoxOpContext, b: { userKey: string; id: string }) => c.request({ method: 'GET', path: `/v1/documents/${b.id}/documentBase64`, userKey: b.userKey }),
  },

  toSign: {
    schema: z.object({ userKey: zUserKey, id: zDocId, action: z.enum(['accept', 'reject']), comment: z.string().trim().max(500).optional() }),
    run: (c: DidoxOpContext, b: { userKey: string; id: string; action: string; comment?: string }) =>
      c.request({ method: 'POST', path: `/v1/documents/${b.id}/tosign`, userKey: b.userKey, body: { action: b.action, ...(b.comment ? { comment: b.comment } : {}) } }),
  },

  /** Kiruvchi hujjat: yetkazib beruvchi imzosi (toSign) va bizning imzo birlashtiriladi. */
  joinSignatures: {
    schema: z.object({ userKey: zUserKey, signature1: zB64, signature2: zB64 }),
    run: (c: DidoxOpContext, b: { userKey: string; signature1: string; signature2: string }) =>
      c.request({ method: 'POST', path: '/v1/dsvs/signature/join', userKey: b.userKey, body: { signature1: b.signature1, signature2: b.signature2 } }),
  },

  sign: {
    schema: z.object({ userKey: zUserKey, id: zDocId, signature: zB64 }),
    run: (c: DidoxOpContext, b: { userKey: string; id: string; signature: string }) =>
      c.request({ method: 'POST', path: `/v1/documents/${b.id}/sign`, userKey: b.userKey, body: { signature: b.signature } }),
  },

  reject: {
    schema: z.object({ userKey: zUserKey, id: zDocId, signature: zB64, comment: z.string().trim().min(3).max(500) }),
    run: (c: DidoxOpContext, b: { userKey: string; id: string; signature: string; comment: string }) =>
      c.request({ method: 'POST', path: `/v1/documents/${b.id}/reject`, userKey: b.userKey, body: { signature: b.signature, comment: b.comment } }),
  },

  /** Hujjatning bosma shakli (PDF, base64). */
  pdf: {
    schema: z.object({ userKey: zUserKey, id: zDocId }),
    run: (c: DidoxOpContext, b: { userKey: string; id: string }) => c.request({ method: 'GET', path: `/v1/documents/view/${b.id}/pdf/uz`, userKey: b.userKey, binary: true }),
  },
} as const;
export type DidoxOp = keyof typeof DIDOX_OPS;
export const DIDOX_OP_NAMES = Object.keys(DIDOX_OPS) as DidoxOp[];

/* ------------------------------------------------------------------ marshrutlar */

export interface DidoxRoutesDeps {
  http: FastifyInstance;
  db: Db;
  secretsKey: string;
  fetchImpl: typeof fetch;
  now: () => Date;
  /** Operator: rollar bo'sh bo'lsa istalgan operator. */
  op: (req: FastifyRequest, ...roles: ('admin' | 'billing' | 'support')[]) => { id: string; role: string };
  node: (req: FastifyRequest) => { id: string; tenantId: string };
  audit: (q: Queryable, operatorId: string | null, action: string, entity: string, entityId: string | null, data?: unknown, nodeId?: string | null) => Promise<unknown>;
  /** Dorixona STIR i va EHF moduli ochiqmi (obuna holati bo'yicha). */
  tenantAccess: (tenantId: string) => Promise<{ tin: string; edoAllowed: boolean; message: string }>;
  makeError: (status: number, code: string, message: string) => Error;
  /** Bitta tugundan daqiqasiga so'rovlar chegarasi. */
  perNodePerMinute?: number;
  /** Sozlama hali saqlanmagan bo'lsa namoyish rejimi (faqat `pnpm demo:hub`). Ishchi markazda false — aks holda dorixonalarga soxta hujjat boradi. */
  demoFallback?: boolean;
}

export function registerDidoxRoutes(d: DidoxRoutesDeps): void {
  const { http, db } = d;
  const month = () => new Date(d.now().getTime() + 5 * 3_600_000).toISOString().slice(0, 7);

  const demoFetch = createDemoDidox();

  async function settings(): Promise<{ environment: DidoxEnvironment; baseUrl: string; partnerToken: string | null; updatedAt: Date | null; updatedBy: string | null; tokenStored: boolean } | null> {
    const row = (await db.query<{ environment: DidoxEnvironment; partner_token_enc: string | null; updated_at: Date; updated_by: string | null }>('select environment, partner_token_enc, updated_at, updated_by from didox_settings')).rows[0];
    if (!row) return d.demoFallback ? { environment: 'demo', baseUrl: DIDOX_ENVIRONMENTS.demo, partnerToken: 'namoyish', updatedAt: null, updatedBy: null, tokenStored: false } : null;
    return {
      environment: row.environment,
      baseUrl: DIDOX_ENVIRONMENTS[row.environment],
      // Namoyishda token ishlatilmaydi (saqlangani o'chirilmaydi — haqiqiy muhitga qaytganda kerak bo'ladi).
      partnerToken: row.environment === 'demo' ? 'namoyish' : row.partner_token_enc ? decryptSecret(row.partner_token_enc, d.secretsKey) : null,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by,
      tokenStored: Boolean(row.partner_token_enc),
    };
  }

  /* -------- operator */

  http.get('/didox/settings', async (req) => {
    d.op(req);
    const s = await settings();
    const usage = (await db.query(
      `select u.tenant_id as "tenantId", t.name as "tenantName", t.tin, u.month, u.requests, u.errors, u.last_at as "lastAt", u.last_error as "lastError"
       from didox_usage u join tenants t on t.id = u.tenant_id where u.month = $1 order by u.requests desc`,
      [month()],
    )).rows;
    return {
      environment: s?.environment ?? null,
      baseUrl: s?.baseUrl ?? null,
      configured: Boolean(s?.partnerToken),
      demo: s?.environment === 'demo',
      tokenStored: s?.tokenStored ?? false,
      updatedAt: s?.updatedAt ?? null,
      month: month(),
      totalRequests: usage.reduce((a, u) => a + Number((u as { requests: number }).requests), 0),
      usage,
      environments: DIDOX_ENVIRONMENTS,
    };
  });

  // Token faqat yoziladi, hech qachon o'qib berilmaydi. `partnerToken: null` — o'chirish.
  http.put('/didox/settings', async (req) => {
    const me = d.op(req, 'admin');
    if (me.role !== 'admin') throw d.makeError(403, 'FORBIDDEN', 'Faqat administrator');
    const body = z.object({ environment: z.enum(['demo', 'test', 'prod']), partnerToken: z.string().trim().min(8).max(500).nullable().optional() }).safeParse(req.body);
    if (!body.success) throw d.makeError(400, 'VALIDATION', `${body.error.issues[0]?.path.join('.') || 'so\'rov'}: ${body.error.issues[0]?.message}`);
    const b = body.data;
    await db.tx(async (q) => {
      const enc = b.partnerToken ? encryptSecret(b.partnerToken, d.secretsKey) : null;
      await q.query(
        `insert into didox_settings (id, environment, partner_token_enc, updated_by, updated_at) values (true, $1, $2, $3, now())
         on conflict (id) do update set environment = excluded.environment,
           partner_token_enc = case when $4::boolean then excluded.partner_token_enc else didox_settings.partner_token_enc end,
           updated_by = excluded.updated_by, updated_at = now()`,
        [b.environment, enc, me.id, b.partnerToken !== undefined],
      );
      await d.audit(q, me.id, 'update', 'didox_settings', null, { environment: b.environment, partnerTokenChanged: b.partnerToken !== undefined, partnerTokenCleared: b.partnerToken === null });
    });
    return { ok: true };
  });

  /* -------- tugunlar */

  const limit = d.perNodePerMinute ?? 120;
  const windows = new Map<string, { start: number; count: number }>();
  const rateCheck = (nodeId: string) => {
    const t = d.now().getTime();
    const w = windows.get(nodeId);
    if (!w || t - w.start >= 60_000) {
      windows.set(nodeId, { start: t, count: 1 });
      return;
    }
    w.count += 1;
    if (w.count > limit) throw d.makeError(429, 'DIDOX_NODE_RATE', 'Didox so\'rovlari juda ko\'p: bir daqiqadan keyin qayta urinib ko\'ring');
  };

  const countUsage = async (tenantId: string, error: string | null) => {
    await db.query(
      `insert into didox_usage (tenant_id, month, requests, errors, last_at, last_error) values ($1, $2, 1, $3, now(), $4)
       on conflict (tenant_id, month) do update set requests = didox_usage.requests + 1, errors = didox_usage.errors + excluded.errors,
         last_at = now(), last_error = coalesce(excluded.last_error, didox_usage.last_error)`,
      [tenantId, month(), error ? 1 : 0, error],
    );
  };

  /** Jurnalga yoziladigan amallar (o'qish amallari har safar yozilmaydi — faqat hisoblagich). */
  const AUDITED: DidoxOp[] = ['login', 'sign', 'reject'];

  http.post('/node/didox/:op', async (req) => {
    const ctx = d.node(req);
    const opName = (req.params as { op?: string }).op as DidoxOp;
    const def = DIDOX_OPS[opName];
    if (!def || !Object.hasOwn(DIDOX_OPS, opName)) throw d.makeError(404, 'NOT_FOUND', 'Bunday Didox amali yo\'q');
    const parsed = def.schema.safeParse(req.body);
    if (!parsed.success) throw d.makeError(400, 'VALIDATION', `${parsed.error.issues[0]?.path.join('.') || 'so\'rov'}: ${parsed.error.issues[0]?.message}`);

    const access = await d.tenantAccess(ctx.tenantId);
    if (!access.edoAllowed) throw d.makeError(402, 'LICENSE', access.message);
    const s = await settings();
    if (!s?.partnerToken) throw d.makeError(503, 'DIDOX_NOT_CONFIGURED', 'Markaziy serverda Didox ulanishi hali sozlanmagan. Xizmat ko\'rsatuvchiga murojaat qiling');
    rateCheck(ctx.id);

    const opContext: DidoxOpContext = { tenantTin: access.tin, request: (call) => didoxRequest(s.environment === 'demo' ? demoFetch : d.fetchImpl, s.baseUrl, s.partnerToken!, call) };
    const docId = (parsed.data as { id?: string }).id ?? null;
    try {
      const data = await (def.run as (c: DidoxOpContext, b: unknown) => Promise<unknown>)(opContext, parsed.data);
      await countUsage(ctx.tenantId, null);
      if (AUDITED.includes(opName)) await d.audit(db, null, `didox_${opName}`, 'didox', docId, { ok: true, ...(opName === 'login' ? { method: (parsed.data as { method: string }).method, viaPerson: (data as { viaPerson?: boolean }).viaPerson } : {}) }, ctx.id);
      return { data, environment: s.environment };
    } catch (err) {
      if (err instanceof DidoxGatewayError) {
        await countUsage(ctx.tenantId, `${opName}: ${err.code}`);
        if (AUDITED.includes(opName)) await d.audit(db, null, `didox_${opName}`, 'didox', docId, { ok: false, code: err.code }, ctx.id);
        throw d.makeError(err.status, err.code, err.message);
      }
      throw err;
    }
  });
}
