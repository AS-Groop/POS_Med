/**
 * Markaziy server (operator tomoni).
 *
 * Vazifalari:
 *  1) dorixonalar (mijozlar), tariflar va to'lovlarni yuritish;
 *  2) har bir dorixona tuguniga imzolangan litsenziya berish (obuna muddati va modullar);
 *  3) tugunlar holatini kuzatish (aloqa, versiya, kassalar, navbat, ogohlantirishlar);
 *  4) dorixona ma'lumotining nusxasini saqlash (zaxira va qo'llab-quvvatlash uchun).
 *
 * Dorixonaning ish ma'lumoti bu yerda YURITILMAYDI: u dorixona tugunida. Shu tufayli markaziy server
 * yoki internet ishlamay qolsa ham dorixona sotishda va ombor yuritishda davom etadi.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import { type Db, type Queryable, json, migrate } from '@pos-med/db';
import { decryptSecret, encryptSecret, randomActivationCode, randomToken, secretEquals, sha256, signToken, verifyToken } from '@pos-med/db/security';
import { SessionStore, sessionConfigFromEnv } from '@pos-med/db/sessions';
import { TRUST_PROXY, TooManyAttempts, attemptGuards, corsOriginsFromEnv, isLocalRequest, loginFailurePause, securityHeaders } from '@pos-med/http';
import { LOGIN_FAILED_MESSAGE, OPERATOR_IDLE_MINUTES, SESSION_MAX_HOURS, LICENSE_MODULES, type LicensePayload, addDays, addMonths, evaluateLicense, licenseAllows, licenseDenialMessage, validatePassword } from '@pos-med/domain';
import { canonicalJson, DUMMY_PASSWORD_HASH, generateLicenseKeyPair, hashPassword, signLicense, verifyPassword } from '@pos-med/domain/node';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { registerDidoxRoutes } from './didox.ts';
import { registerOrderRoutes } from './orders.ts';
import { TelegramGateway } from './telegram.ts';

export const HUB_VERSION = '0.1.0';
const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
export const migrateHub = (db: Db): Promise<string[]> => migrate(db, MIGRATIONS_DIR);

export interface HubConfig {
  jwtSecret: string;
  secretsKey: string;
  /** Sessiyaning umumiy muddati; `SESSION_MAX_HOURS` dan oshmaydi. */
  tokenTtlSeconds: number;
  /** Harakatsizlik chegarasi; standart va eng katta qiymat — `OPERATOR_IDLE_MINUTES`. */
  sessionIdleSeconds?: number;
  corsOrigins: (string | RegExp)[] | true;
  /** Birinchi sozlash kaliti (`HUB_SETUP_TOKEN`). Berilmasa `/setup` faqat shu kompyuterning o'zidan ishlaydi. */
  setupToken?: string;
  logger?: boolean;
  now?: () => Date;
  /** HTTPS: sertifikat va maxfiy kalit (PEM). Berilmasa HTTP — u holda markaz teskari proksi (HTTPS) ortida ishlashi shart. */
  https?: { cert: Buffer; key: Buffer };
  /** Testlarda Didox API ga so'rovlarni soxta serverga yo'naltirish uchun. */
  didoxFetch?: typeof fetch;
  /** Didox sozlanmagan bo'lsa ichki namoyish Didox'i ishlatilsinmi (faqat `pnpm demo:hub`). */
  didoxDemoFallback?: boolean;
  /** Testlarda Telegram Bot API ga so'rovlarni soxta serverga yo'naltirish uchun. */
  telegramFetch?: typeof fetch;
  /** Markazning tashqi HTTPS manzili (Telegram webhook uchun), masalan https://hub.example.uz */
  publicUrl?: string;
  /** Har bir ro'yxatga olingan yo'l haqida xabar: rollar jadvali va testi (docs/XAVFSIZLIK-ROLLAR.md) yangi yo'lni o'zi topishi uchun. */
  onRoute?: (method: string, url: string) => void;
}

export interface Hub {
  db: Db;
  http: FastifyInstance;
  publicKey: string;
  /** Telegram bot: fon ishlari `telegram.start()` bilan (main.ts / demo.ts), testlarda chaqirilmaydi. */
  telegram: TelegramGateway;
}

export type OperatorRole = 'admin' | 'billing' | 'support';
interface OperatorCtx { id: string; role: OperatorRole; fullName: string; sessionId: string }
interface NodeCtx { id: string; tenantId: string; name: string }

class HubError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly details?: unknown) {
    super(message);
  }
}
const notFound = (what: string) => new HubError(404, 'NOT_FOUND', `${what} topilmadi`);

const zUuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'UUID kutilgan');
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Sana yyyy-MM-dd');
const zText = z.string().trim().min(1).max(500);
const zLogin = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Login 3-40 ta lotin harfi, raqam yoki . _ -');

function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new HubError(400, 'VALIDATION', `${first?.path.join('.') || 'so\'rov'}: ${first?.message}`);
  }
  return result.data;
}

declare module 'fastify' {
  interface FastifyRequest {
    operator?: OperatorCtx;
    node?: NodeCtx;
  }
}

/** Tugun shu vaqtdan ko'p jim tursa "oflayn" deb ko'rsatiladi. */
const ONLINE_WINDOW_MS = 5 * 60_000;
const ENROLL_TTL_MINUTES = 60;
/** Nusxa olinadigan jadvallar. Boshqa nom bilan kelgan ma'lumot qabul qilinmaydi. */
export const REPLICA_TABLES = [
  'organizations', 'branches', 'locations', 'users', 'registers', 'products', 'product_barcodes', 'partners', 'documents',
  'batches', 'stock_balances', 'stock_movements', 'marking_codes', 'price_history', 'shifts', 'cash_operations', 'sales', 'alerts', 'audit_log',
] as const;

interface TenantRow {
  id: string; name: string; tin: string; status: 'active' | 'suspended' | 'closed'; status_reason: string | null; paid_until: string;
  grace_days: number; restrict_days: number; offline_limit_days: number; plan_code: string; plan_name: string; modules: string[];
  max_registers: number; max_branches: number;
}

const TENANT_SELECT = `
  select t.id, t.name, t.tin, t.status, t.status_reason, t.paid_until, t.grace_days, t.restrict_days, t.offline_limit_days,
         p.code as plan_code, p.name as plan_name, p.modules, p.max_registers, p.max_branches
  from tenants t join plans p on p.id = t.plan_id`;

function licenseContent(tenant: TenantRow, nodeId: string): Omit<LicensePayload, 'licenseId' | 'issuedAt'> {
  return {
    v: 1, tenantId: tenant.id, nodeId, tenantName: tenant.name, tin: tenant.tin, plan: tenant.plan_code,
    modules: tenant.modules.filter((m): m is (typeof LICENSE_MODULES)[number] => (LICENSE_MODULES as readonly string[]).includes(m)),
    maxRegisters: tenant.max_registers, maxBranches: tenant.max_branches, paidUntil: tenant.paid_until,
    graceDays: tenant.grace_days, restrictDays: tenant.restrict_days, offlineLimitDays: tenant.offline_limit_days,
    revoked: tenant.status !== 'active',
    ...(tenant.status !== 'active' ? { revokeReason: tenant.status_reason ?? (tenant.status === 'closed' ? 'Shartnoma yopilgan' : 'Operator tomonidan to\'xtatilgan') } : {}),
  };
}

export async function buildHub(db: Db, config: HubConfig): Promise<Hub> {
  const now = config.now ?? (() => new Date());
  const today = () => new Date(now().getTime() + 5 * 3_600_000).toISOString().slice(0, 10);

  // Litsenziya imzosi kaliti: birinchi ishga tushishda yaratiladi, maxfiy qismi shifrlangan holda saqlanadi.
  let publicKey = (await db.query<{ value: string }>("select value from hub_meta where key = 'license_public_key'")).rows[0]?.value;
  let privateKey: string;
  if (!publicKey) {
    const pair = generateLicenseKeyPair();
    publicKey = pair.publicKey;
    privateKey = pair.privateKey;
    await db.tx(async (q) => {
      await q.query("insert into hub_meta (key, value) values ('license_public_key', $1), ('license_private_key_enc', $2)", [pair.publicKey, encryptSecret(pair.privateKey, config.secretsKey)]);
    });
  } else {
    privateKey = decryptSecret((await db.query<{ value: string }>("select value from hub_meta where key = 'license_private_key_enc'")).rows[0]!.value, config.secretsKey);
  }

  const sessions = new SessionStore('operator', {
    maxSeconds: Math.min(config.tokenTtlSeconds, SESSION_MAX_HOURS * 3600),
    idleSeconds: Math.min(config.sessionIdleSeconds ?? Infinity, OPERATOR_IDLE_MINUTES * 60),
  });

  const http = Fastify({
    ...(config.https ? { https: config.https } : {}),
    logger: config.logger ?? false,
    trustProxy: TRUST_PROXY,
    bodyLimit: 30 * 1024 * 1024,
    // Operator paneli API ga /api prefiksi bilan murojaat qiladi.
    rewriteUrl: (req) => (req.url?.startsWith('/api/') ? req.url.slice(4) : (req.url ?? '/')),
  });
  if (config.onRoute) http.addHook('onRoute', (r) => [r.method].flat().forEach((m) => config.onRoute!(m, r.url)));
  securityHeaders(http);
  await http.register(cors, { origin: config.corsOrigins });
  const guard = await attemptGuards(http);

  http.addHook('onRequest', async (req) => {
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (!token) return;
    if (scheme === 'Bearer') {
      const claims = verifyToken(token, config.jwtSecret);
      if (!claims?.sid || claims.org !== 'hub') return;
      if (!(await sessions.check(db, claims.sid, claims.sub, req.headers['x-background'] === '1'))) return;
      const row = (await db.query<{ id: string; role: OperatorRole; full_name: string }>('select id, role, full_name from operators where id = $1 and active', [claims.sub])).rows[0];
      if (row) req.operator = { id: row.id, role: row.role, fullName: row.full_name, sessionId: claims.sid };
    } else if (scheme === 'Node') {
      const row = (
        await db.query<{ id: string; tenant_id: string; name: string }>('select id, tenant_id, name from nodes where token_hash = $1 and active', [sha256(token)])
      ).rows[0];
      if (row) req.node = { id: row.id, tenantId: row.tenant_id, name: row.name };
    }
  });

  http.setErrorHandler((err: Error & { statusCode?: number; code?: string }, _req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof TooManyAttempts) return reply.status(err.statusCode).header('retry-after', err.retryAfterSeconds).send({ error: { code: err.code, message: err.message } });
    if (err instanceof HubError) return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err.code === '23505') return reply.status(409).send({ error: { code: 'DUPLICATE', message: 'Bunday yozuv allaqachon mavjud' } });
    if (err.code === '23503') return reply.status(409).send({ error: { code: 'REFERENCE', message: 'Bog\'langan yozuv topilmadi yoki ishlatilmoqda' } });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: { code: 'BAD_REQUEST', message: err.message } });
    http.log.error(err);
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Ichki xato' } });
  });

  const op = (req: FastifyRequest, ...roles: OperatorRole[]): OperatorCtx => {
    if (!req.operator) throw new HubError(401, 'UNAUTHENTICATED', 'Tizimga kiring');
    if (roles.length && req.operator.role !== 'admin' && !roles.includes(req.operator.role)) throw new HubError(403, 'FORBIDDEN', 'Bu amal uchun huquqingiz yo\'q');
    return req.operator;
  };
  const node = (req: FastifyRequest): NodeCtx => {
    if (!req.node) throw new HubError(401, 'UNAUTHENTICATED', 'Tugun tokeni noto\'g\'ri yoki tugun o\'chirilgan');
    return req.node;
  };
  const audit = (q: Queryable, operatorId: string | null, action: string, entity: string, entityId: string | null, data: unknown = {}, nodeId: string | null = null) =>
    q.query('insert into hub_audit (operator_id, node_id, action, entity, entity_id, data) values ($1,$2,$3,$4,$5,$6::jsonb)', [operatorId, nodeId, action, entity, entityId, json(data)]);

  /** Tugun uchun joriy litsenziya: mazmuni o'zgarmagan bo'lsa avvalgisi qaytariladi. */
  async function issueLicense(q: Queryable, tenant: TenantRow, nodeId: string): Promise<{ token: string; payload: LicensePayload }> {
    const content = licenseContent(tenant, nodeId);
    const fingerprint = sha256(canonicalJson(content));
    const last = (await q.query<{ token: string; payload: LicensePayload; fingerprint: string }>('select token, payload, fingerprint from licenses where node_id = $1 order by issued_at desc limit 1', [nodeId])).rows[0];
    if (last && last.fingerprint === fingerprint) return { token: last.token, payload: last.payload };
    const id = (await q.query<{ id: string }>('select gen_random_uuid() as id')).rows[0]!.id;
    const payload: LicensePayload = { ...content, licenseId: id, issuedAt: now().toISOString() };
    const token = signLicense(payload, privateKey);
    await q.query('insert into licenses (id, tenant_id, node_id, payload, token, fingerprint) values ($1,$2,$3,$4::jsonb,$5,$6)', [id, tenant.id, nodeId, json(payload), token, fingerprint]);
    return { token, payload };
  }

  const loadTenant = async (q: Queryable, id: string): Promise<TenantRow> => {
    const row = (await q.query<TenantRow>(`${TENANT_SELECT} where t.id = $1`, [id])).rows[0];
    if (!row) throw notFound('Dorixona');
    return row;
  };
  /** Operator ko'radigan obuna holati (tugun vaqtidan qat'i nazar, hozirgi sanaga). */
  const stageOf = (tenant: TenantRow) => {
    const ms = now().getTime();
    return evaluateLicense({ ...licenseContent(tenant, ''), licenseId: '', issuedAt: '' }, { now: ms, lastHubContactAt: ms, highWater: null });
  };
  const online = (lastSeenAt: Date | null) => Boolean(lastSeenAt && now().getTime() - lastSeenAt.getTime() <= ONLINE_WINDOW_MS);

  http.get('/health', async () => ({ ok: true, time: now().toISOString() }));

  /* ============================================================ operatorlar */

  const checkPassword = (password: string, login: string) => {
    const error = validatePassword(password, 'operator', login);
    if (error) throw new HubError(400, 'WEAK_PASSWORD', error);
  };

  http.post('/setup', { onRequest: guard() }, async (req) => {
    const body = parse(z.object({ login: zLogin, fullName: zText, password: z.string().max(200) }), req.body);
    checkPassword(body.password, body.login);
    const count = (await db.query<{ n: number }>('select count(*)::int as n from operators')).rows[0]!.n;
    if (count > 0) throw new HubError(403, 'SETUP_CLOSED', 'Tizim allaqachon sozlangan');
    // Internetga ochilgan bo'sh markazni begona odam egallab olmasin (X11).
    if (config.setupToken ? !secretEquals(req.headers['x-setup-token'], config.setupToken) : !isLocalRequest(req)) {
      throw new HubError(403, 'SETUP_CLOSED', "Birinchi sozlash faqat server turgan kompyuterning o'zidan yoki sozlash kaliti (HUB_SETUP_TOKEN) bilan bajariladi");
    }
    const row = (await db.query<{ id: string }>("insert into operators (login, full_name, password_hash, role) values ($1,$2,$3,'admin') returning id", [body.login, body.fullName, hashPassword(body.password)])).rows[0]!;
    return { id: row.id };
  });

  // Login yo'q, hisob o'chirilgan, vaqtincha bloklangan yoki parol xato — javob va vaqti bir xil (X5).
  http.post('/auth/login', { onRequest: guard() }, async (req) => {
    const started = performance.now();
    const body = parse(z.object({ login: zLogin, password: z.string().min(1).max(200) }), req.body);
    const user = (await db.query<{ id: string; role: OperatorRole; full_name: string; password_hash: string; locked: boolean }>('select id, role, full_name, password_hash, coalesce(locked_until > now(), false) as locked from operators where login = $1 and active', [body.login])).rows[0];
    const passwordOk = verifyPassword(body.password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!user || user.locked || !passwordOk) {
      if (user && !user.locked) {
        // Hisoblash bitta so'rovda: bir vaqtda yuborilgan urinishlar ham to'liq sanaladi.
        const row = (await db.query<{ locked: boolean }>(
          `update operators set failed_logins = (failed_logins + 1) % 5, locked_until = case when failed_logins + 1 >= 5 then now() + interval '15 minutes' end
           where id = $1 returning locked_until is not null as locked`, [user.id])).rows[0];
        // Kirayotgan odamga blok aytilmaydi, shuning uchun administrator uni jurnaldan ko'radi.
        if (row?.locked) await audit(db, null, 'login_locked', 'operator', user.id, { minutes: 15 });
      }
      await loginFailurePause(started);
      throw new HubError(401, 'INVALID_CREDENTIALS', LOGIN_FAILED_MESSAGE);
    }
    await db.query('update operators set failed_logins = 0, locked_until = null where id = $1', [user.id]);
    await audit(db, user.id, 'login', 'operator', user.id);
    const sid = await sessions.create(db, user.id, { ip: req.ip, userAgent: req.headers['user-agent'] });
    return { token: signToken({ sub: user.id, org: 'hub', role: user.role, branch: null, sid }, config.jwtSecret, sessions.limits.maxSeconds), operator: { id: user.id, fullName: user.full_name, role: user.role } };
  });

  // «Chiqish»: sessiya serverda bekor bo'ladi, token nusxasi qolgan bo'lsa ham ishlamaydi.
  http.post('/auth/logout', async (req) => {
    const me = op(req);
    await sessions.revoke(db, me.sessionId);
    await audit(db, me.id, 'logout', 'operator', me.id);
    return { ok: true };
  });

  http.get('/auth/me', async (req) => {
    const { sessionId: _sid, ...operator } = op(req);
    return { operator, publicKey, version: HUB_VERSION };
  });

  http.get('/operators', async (req) => {
    op(req, 'admin');
    return { items: (await db.query('select id, login, full_name as "fullName", role, active from operators order by full_name')).rows };
  });
  http.post('/operators', async (req) => {
    const me = op(req, 'admin');
    if (me.role !== 'admin') throw new HubError(403, 'FORBIDDEN', 'Faqat administrator');
    const body = parse(z.object({ login: zLogin, fullName: zText, password: z.string().max(200), role: z.enum(['admin', 'billing', 'support']) }), req.body);
    checkPassword(body.password, body.login);
    const row = (await db.query<{ id: string }>('insert into operators (login, full_name, password_hash, role) values ($1,$2,$3,$4) returning id', [body.login, body.fullName, hashPassword(body.password), body.role])).rows[0]!;
    await audit(db, me.id, 'create', 'operator', row.id, { login: body.login, role: body.role });
    return { id: row.id };
  });
  http.patch('/operators/:id', async (req) => {
    const me = op(req, 'admin');
    if (me.role !== 'admin') throw new HubError(403, 'FORBIDDEN', 'Faqat administrator');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ fullName: zText, role: z.enum(['admin', 'billing', 'support']), active: z.boolean(), password: z.string().max(200) }).partial(), req.body);
    if (id === me.id && (body.active === false || (body.role && body.role !== 'admin'))) throw new HubError(400, 'SELF_LOCKOUT', 'O\'zingizni o\'chira yoki rolingizni pasaytira olmaysiz');
    const before = (await db.query<{ login: string; role: OperatorRole }>('select login, role from operators where id = $1', [id])).rows[0];
    if (!before) throw notFound('Operator');
    if (body.password !== undefined) checkPassword(body.password, before.login);
    // O'zgarish va sessiyalarni yopish bitta tranzaksiyada: parol almashib, eski sessiya ochiq qolmaydi.
    await db.tx(async (q) => {
      await q.query('update operators set full_name = coalesce($2, full_name), role = coalesce($3, role), active = coalesce($4, active), password_hash = coalesce($5, password_hash) where id = $1', [id, body.fullName ?? null, body.role ?? null, body.active ?? null, body.password ? hashPassword(body.password) : null]);
      await audit(q, me.id, 'update', 'operator', id, { ...body, password: undefined, passwordChanged: body.password !== undefined });
      const reason = body.password !== undefined ? 'password' : body.active === false ? 'disabled' : body.role && body.role !== before.role ? 'role' : null;
      if (!reason) return;
      const count = await sessions.revokeAll(q, id, me.sessionId);
      if (count > 0) await audit(q, me.id, 'revoke_sessions', 'operator', id, { reason, count });
    });
    return { ok: true };
  });

  /* ============================================================ tariflar */

  const planSchema = z.object({
    code: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,30}$/),
    name: zText,
    priceMonth: z.number().int().min(0).max(9e12),
    modules: z.array(z.enum(LICENSE_MODULES)).default([]),
    maxRegisters: z.number().int().min(1).max(500),
    maxBranches: z.number().int().min(1).max(500),
    active: z.boolean().default(true),
  });
  http.get('/plans', async (req) => {
    op(req);
    return { items: (await db.query('select id, code, name, price_month as "priceMonth", modules, max_registers as "maxRegisters", max_branches as "maxBranches", active, (select count(*)::int from tenants t where t.plan_id = plans.id) as "tenantCount" from plans order by price_month')).rows };
  });
  http.post('/plans', async (req) => {
    const me = op(req, 'billing');
    const b = parse(planSchema, req.body);
    const row = (await db.query<{ id: string }>('insert into plans (code, name, price_month, modules, max_registers, max_branches, active) values ($1,$2,$3,$4::jsonb,$5,$6,$7) returning id', [b.code, b.name, b.priceMonth, json(b.modules), b.maxRegisters, b.maxBranches, b.active])).rows[0]!;
    await audit(db, me.id, 'create', 'plan', row.id, b);
    return { id: row.id };
  });
  http.put('/plans/:id', async (req) => {
    const me = op(req, 'billing');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(planSchema, req.body);
    const r = await db.query('update plans set code=$2, name=$3, price_month=$4, modules=$5::jsonb, max_registers=$6, max_branches=$7, active=$8 where id = $1', [id, b.code, b.name, b.priceMonth, json(b.modules), b.maxRegisters, b.maxBranches, b.active]);
    if (r.rowCount === 0) throw notFound('Tarif');
    // Tarif o'zgarishi shu tarifdagi barcha dorixonalarning litsenziyasiga keyingi aloqada ta'sir qiladi.
    await audit(db, me.id, 'update', 'plan', id, b);
    return { ok: true };
  });

  /* ============================================================ dorixonalar */

  const tenantSchema = z.object({
    name: zText,
    tin: z.string().regex(/^(\d{9}|\d{14})$/, 'STIR 9 yoki JShShIR 14 raqam'),
    contactName: z.string().trim().max(200).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(300).nullable().optional(),
    planId: zUuid,
    note: z.string().trim().max(1000).nullable().optional(),
  });

  async function tenantSummaries(where = '', params: unknown[] = []) {
    const tenants = (await db.query<TenantRow & { contact_name: string | null; phone: string | null; created_at: Date }>(`${TENANT_SELECT.replace('p.max_branches', 'p.max_branches, t.contact_name, t.phone, t.created_at')} ${where} order by lower(t.name)`, params)).rows;
    const nodes = (await db.query<{ id: string; tenant_id: string; name: string; last_seen_at: Date | null; app_version: string | null; enrolled_at: Date | null; telemetry: Record<string, any>; active: boolean }>('select id, tenant_id, name, last_seen_at, app_version, enrolled_at, telemetry, active from nodes')).rows;
    return tenants.map((t) => {
      const status = stageOf(t);
      const own = nodes.filter((n) => n.tenant_id === t.id && n.active);
      const lastSeen = own.map((n) => n.last_seen_at?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);
      return {
        id: t.id, name: t.name, tin: t.tin, contactName: t.contact_name, phone: t.phone, status: t.status, planCode: t.plan_code, planName: t.plan_name,
        paidUntil: t.paid_until, stage: status.stage, daysLeft: status.daysLeft, salesBlockedAt: status.salesBlockedAt,
        nodeCount: own.length, enrolledCount: own.filter((n) => n.enrolled_at).length, onlineCount: own.filter((n) => online(n.last_seen_at)).length,
        lastSeenAt: lastSeen ? new Date(lastSeen).toISOString() : null,
        appVersion: own.find((n) => n.app_version)?.app_version ?? null,
        criticalAlerts: own.reduce((a, n) => a + Number(n.telemetry?.alerts?.critical ?? 0), 0),
        todaySales: own.reduce((a, n) => a + Number(n.telemetry?.today?.total ?? 0), 0),
        pendingReplica: own.reduce((a, n) => a + Number(n.telemetry?.replicaLag ?? 0), 0),
      };
    });
  }

  http.get('/overview', async (req) => {
    op(req);
    const items = await tenantSummaries();
    const active = items.filter((t) => t.status === 'active');
    return {
      tenants: items.length,
      byStage: { active: active.filter((t) => t.stage === 'active').length, grace: active.filter((t) => t.stage === 'grace').length, restricted: active.filter((t) => t.stage === 'restricted').length, suspended: items.filter((t) => t.stage === 'suspended').length },
      expiringSoon: active.filter((t) => t.stage === 'active' && (t.daysLeft ?? 99) <= 7).length,
      nodes: { total: items.reduce((a, t) => a + t.nodeCount, 0), online: items.reduce((a, t) => a + t.onlineCount, 0), neverEnrolled: items.reduce((a, t) => a + (t.nodeCount - t.enrolledCount), 0) },
      criticalAlerts: items.reduce((a, t) => a + t.criticalAlerts, 0),
      todaySales: items.reduce((a, t) => a + t.todaySales, 0),
      // E'tibor talab qiladiganlar: muddati yaqin/o'tgan, oflayn yoki kritik ogohlantirishli dorixonalar.
      attention: items.filter((t) => t.stage !== 'active' || (t.daysLeft ?? 99) <= 7 || (t.enrolledCount > 0 && t.onlineCount < t.enrolledCount) || t.criticalAlerts > 0),
    };
  });

  http.get('/tenants', async (req) => {
    op(req);
    return { items: await tenantSummaries() };
  });

  http.post('/tenants', async (req) => {
    const me = op(req, 'billing');
    const b = parse(tenantSchema.extend({ trialDays: z.number().int().min(0).max(90).default(14) }), req.body);
    return db.tx(async (q) => {
      // Yangi dorixona sinov muddati bilan boshlanadi; birinchi tugun ham shu yerda yaratiladi.
      const row = (await q.query<{ id: string }>('insert into tenants (name, tin, contact_name, phone, address, plan_id, paid_until, note) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id', [b.name, b.tin, b.contactName ?? null, b.phone ?? null, b.address ?? null, b.planId, addDays(today(), b.trialDays), b.note ?? null])).rows[0]!;
      const n = (await q.query<{ id: string }>("insert into nodes (tenant_id, name) values ($1, 'Asosiy tugun') returning id", [row.id])).rows[0]!;
      await audit(q, me.id, 'create', 'tenant', row.id, b);
      return { id: row.id, nodeId: n.id };
    });
  });

  http.get('/tenants/:id', async (req) => {
    op(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const tenant = (await db.query<any>(`select t.id, t.name, t.tin, t.contact_name as "contactName", t.phone, t.address, t.plan_id as "planId", t.status, t.status_reason as "statusReason", t.paid_until as "paidUntil", t.grace_days as "graceDays", t.restrict_days as "restrictDays", t.offline_limit_days as "offlineLimitDays", t.note, t.created_at as "createdAt" from tenants t where t.id = $1`, [id])).rows[0];
    if (!tenant) throw notFound('Dorixona');
    const status = stageOf(await loadTenant(db, id));
    const nodes = (await db.query<any>('select id, name, enrolled_at as "enrolledAt", last_seen_at as "lastSeenAt", app_version as "appVersion", telemetry, active, (enroll_hash is not null and enroll_expires_at > now()) as "enrollPending" from nodes where tenant_id = $1 order by created_at', [id])).rows.map((n) => ({ ...n, online: online(n.lastSeenAt) }));
    const payments = (await db.query('select p.id, p.amount, p.paid_at as "paidAt", p.months, p.period_from as "periodFrom", p.period_to as "periodTo", p.method, p.reference, p.note, o.full_name as "operatorName" from payments p join operators o on o.id = p.operator_id where p.tenant_id = $1 order by p.created_at desc limit 100', [id])).rows;
    const licenses = (await db.query('select l.id, l.issued_at as "issuedAt", l.payload, n.name as "nodeName" from licenses l join nodes n on n.id = l.node_id where l.tenant_id = $1 order by l.issued_at desc limit 20', [id])).rows;
    return { tenant, license: status, nodes, payments, licenses };
  });

  http.patch('/tenants/:id', async (req) => {
    const me = op(req, 'billing');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(
      tenantSchema.partial().extend({
        status: z.enum(['active', 'suspended', 'closed']).optional(),
        statusReason: z.string().trim().max(300).nullable().optional(),
        paidUntil: zDate.optional(),
        graceDays: z.number().int().min(0).max(90).optional(),
        restrictDays: z.number().int().min(0).max(90).optional(),
        offlineLimitDays: z.number().int().min(1).max(365).optional(),
      }),
      req.body,
    );
    if (b.status && b.status !== 'active' && !b.statusReason) throw new HubError(400, 'REASON_REQUIRED', 'Obunani to\'xtatish sababini kiriting');
    // Muddatni to'lovsiz qo'lda o'zgartirish — faqat administrator (odatda u to'lov orqali uzayadi).
    if (b.paidUntil && me.role !== 'admin') throw new HubError(403, 'FORBIDDEN', 'Muddatni qo\'lda o\'zgartirish faqat administratorga ruxsat etilgan');
    const r = await db.query(
      `update tenants set name = coalesce($2, name), tin = coalesce($3, tin), contact_name = coalesce($4, contact_name), phone = coalesce($5, phone),
         address = coalesce($6, address), plan_id = coalesce($7, plan_id), note = coalesce($8, note), status = coalesce($9, status),
         status_reason = case when $9::text is null then status_reason when $9 = 'active' then null else $10 end,
         paid_until = coalesce($11::date, paid_until), grace_days = coalesce($12, grace_days), restrict_days = coalesce($13, restrict_days),
         offline_limit_days = coalesce($14, offline_limit_days), updated_at = now()
       where id = $1`,
      [id, b.name ?? null, b.tin ?? null, b.contactName ?? null, b.phone ?? null, b.address ?? null, b.planId ?? null, b.note ?? null, b.status ?? null, b.statusReason ?? null, b.paidUntil ?? null, b.graceDays ?? null, b.restrictDays ?? null, b.offlineLimitDays ?? null],
    );
    if (r.rowCount === 0) throw notFound('Dorixona');
    await audit(db, me.id, 'update', 'tenant', id, b);
    return { ok: true, license: stageOf(await loadTenant(db, id)) };
  });

  // To'lovni qayd qiladi va obuna muddatini uzaytiradi. Muddat o'tib ketgan bo'lsa, yangi davr bugundan boshlanadi.
  http.post('/tenants/:id/payments', async (req) => {
    const me = op(req, 'billing');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(
      z.object({ amount: z.number().int().min(0).max(9e13), months: z.number().int().min(1).max(36), paidAt: zDate.optional(), method: z.enum(['bank', 'cash', 'card', 'other']), reference: z.string().trim().max(100).nullable().optional(), note: z.string().trim().max(500).nullable().optional() }),
      req.body,
    );
    return db.tx(async (q) => {
      const tenant = (await q.query<{ paid_until: string }>('select paid_until from tenants where id = $1 for update', [id])).rows[0];
      if (!tenant) throw notFound('Dorixona');
      const from = tenant.paid_until >= today() ? addDays(tenant.paid_until, 1) : today();
      const to = addDays(addMonths(from, b.months), -1);
      const row = (await q.query<{ id: string }>('insert into payments (tenant_id, amount, paid_at, months, period_from, period_to, method, reference, note, operator_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id', [id, b.amount, b.paidAt ?? today(), b.months, from, to, b.method, b.reference ?? null, b.note ?? null, me.id])).rows[0]!;
      await q.query('update tenants set paid_until = $2, updated_at = now() where id = $1', [id, to]);
      await audit(q, me.id, 'payment', 'tenant', id, { paymentId: row.id, amount: b.amount, months: b.months, periodFrom: from, periodTo: to });
      return { id: row.id, periodFrom: from, paidUntil: to };
    });
  });

  /* ============================================================ tugunlar */

  http.post('/tenants/:id/nodes', async (req) => {
    const me = op(req, 'support', 'billing');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(z.object({ name: zText }), req.body);
    await loadTenant(db, id);
    const row = (await db.query<{ id: string }>('insert into nodes (tenant_id, name) values ($1, $2) returning id', [id, b.name])).rows[0]!;
    await audit(db, me.id, 'create', 'node', row.id, { tenantId: id, name: b.name }, row.id);
    return { id: row.id };
  });

  // Bir martalik ulash kodi: dorixonadagi panelda kiritiladi. Tugunning avvalgi tokeni bekor bo'ladi.
  http.post('/nodes/:id/enroll-code', async (req) => {
    const me = op(req, 'support', 'billing');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const code = randomActivationCode();
    const r = await db.query(`update nodes set enroll_hash = $2, enroll_expires_at = now() + make_interval(mins => $3::int), token_hash = null where id = $1 and active`, [id, sha256(code), ENROLL_TTL_MINUTES]);
    if (r.rowCount === 0) throw notFound('Tugun');
    await audit(db, me.id, 'issue_enroll_code', 'node', id, {}, id);
    return { code, expiresInMinutes: ENROLL_TTL_MINUTES };
  });

  http.patch('/nodes/:id', async (req) => {
    const me = op(req, 'support', 'billing');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(z.object({ name: zText, active: z.boolean() }).partial(), req.body);
    const r = await db.query('update nodes set name = coalesce($2, name), active = coalesce($3, active) where id = $1', [id, b.name ?? null, b.active ?? null]);
    if (r.rowCount === 0) throw notFound('Tugun');
    await audit(db, me.id, 'update', 'node', id, b, id);
    return { ok: true };
  });

  http.get('/nodes/:id/telemetry', async (req) => {
    op(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return { items: (await db.query('select at, data from telemetry_log where node_id = $1 order by at desc limit 200', [id])).rows };
  });

  /* ============================================================ dorixona ma'lumoti nusxasi */

  http.get('/tenants/:id/data', async (req) => {
    op(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return {
      tables: (await db.query('select r.table_name as "table", count(*)::int as rows, max(r.received_at) as "lastReceivedAt" from replica_rows r join nodes n on n.id = r.node_id where n.tenant_id = $1 group by r.table_name order by r.table_name', [id])).rows,
    };
  });

  // Dorixonaning ish ma'lumotini ko'rish: sabab majburiy va har bir ko'rish jurnalga yoziladi.
  http.get('/tenants/:id/data/:table', async (req) => {
    const me = op(req, 'support');
    const { id, table } = parse(z.object({ id: zUuid, table: z.enum(REPLICA_TABLES) }), req.params);
    const query = parse(z.object({ reason: z.string().trim().min(5, 'Sababni kiriting (kamida 5 belgi)').max(300), q: z.string().trim().max(100).optional(), limit: z.coerce.number().int().min(1).max(500).default(100), offset: z.coerce.number().int().min(0).default(0) }), req.query);
    const rows = (await db.query<{ pk: string; data: unknown; received_at: Date }>(
      `select r.pk, r.data, r.received_at from replica_rows r join nodes n on n.id = r.node_id
       where n.tenant_id = $1 and r.table_name = $2 and ($3::text is null or r.data::text ilike $3)
       order by r.received_at desc, r.pk limit $4 offset $5`,
      [id, table, query.q ? `%${query.q}%` : null, query.limit, query.offset],
    )).rows;
    await audit(db, me.id, 'view_data', 'tenant', id, { table, reason: query.reason, q: query.q ?? null, rows: rows.length });
    return { items: rows.map((r) => ({ pk: r.pk, receivedAt: r.received_at, data: r.data })) };
  });

  http.get('/audit', async (req) => {
    op(req, 'admin');
    const query = parse(z.object({ entity: z.string().max(40).optional(), entityId: z.string().max(80).optional(), limit: z.coerce.number().int().min(1).max(500).default(200) }), req.query);
    return {
      items: (await db.query(
        `select a.id, a.at, a.action, a.entity, a.entity_id as "entityId", a.data, o.full_name as "operatorName", n.name as "nodeName"
         from hub_audit a left join operators o on o.id = a.operator_id left join nodes n on n.id = a.node_id
         where ($1::text is null or a.entity = $1) and ($2::text is null or a.entity_id = $2) order by a.id desc limit $3`,
        [query.entity ?? null, query.entityId ?? null, query.limit],
      )).rows,
    };
  });

  /* ============================================================ tugunlar uchun API */

  // Ulash kodini doimiy tokenga almashtiradi va birinchi litsenziyani beradi (ochiq endpoint).
  http.post('/node/enroll', { onRequest: guard() }, async (req) => {
    const b = parse(z.object({ code: z.string().trim().toUpperCase().length(8), appVersion: z.string().max(40).optional(), tin: z.string().max(14).optional() }), req.body);
    const token = randomToken();
    return db.tx(async (q) => {
      const row = (await q.query<{ id: string; tenant_id: string }>(
        `update nodes set token_hash = $2, enroll_hash = null, enroll_expires_at = null, enrolled_at = now(), last_seen_at = now(), app_version = $3
         where enroll_hash = $1 and enroll_expires_at > now() and active returning id, tenant_id`,
        [sha256(b.code), sha256(token), b.appVersion ?? null],
      )).rows[0];
      if (!row) throw new HubError(401, 'BAD_ENROLL_CODE', 'Ulash kodi noto\'g\'ri yoki muddati o\'tgan');
      const tenant = await loadTenant(q, row.tenant_id);
      // Tugundagi tashkilot STIR i shartnomadagi bilan bir xil bo'lishi kerak: litsenziya boshqa dorixonaga o'tib ketmasin.
      if (b.tin && b.tin !== tenant.tin) throw new HubError(409, 'TIN_MISMATCH', `Bu kod boshqa tashkilot uchun berilgan (STIR ${tenant.tin})`);
      const license = await issueLicense(q, tenant, row.id);
      await audit(q, null, 'enroll', 'node', row.id, { appVersion: b.appVersion ?? null }, row.id);
      return { token, nodeId: row.id, tenantId: tenant.id, tenantName: tenant.name, licenseToken: license.token, publicKey, serverTime: now().toISOString() };
    });
  });

  // Yurak urishi: tugun holatini yuboradi, javobda joriy litsenziyani oladi.
  http.post('/node/heartbeat', async (req) => {
    const ctx = node(req);
    const b = parse(z.object({ appVersion: z.string().max(40).optional(), telemetry: z.record(z.string(), z.unknown()).default({}) }), req.body);
    return db.tx(async (q) => {
      await q.query('update nodes set last_seen_at = now(), app_version = coalesce($2, app_version), telemetry = $3::jsonb where id = $1', [ctx.id, b.appVersion ?? null, json(b.telemetry)]);
      await q.query('insert into telemetry_log (node_id, data) values ($1, $2::jsonb)', [ctx.id, json(b.telemetry)]);
      // Tarix cheksiz o'smasligi uchun 30 kundan eski yozuvlar o'chiriladi.
      await q.query("delete from telemetry_log where node_id = $1 and at < now() - interval '30 days'", [ctx.id]);
      const license = await issueLicense(q, await loadTenant(q, ctx.tenantId), ctx.id);
      return { licenseToken: license.token, serverTime: now().toISOString() };
    });
  });

  // Ma'lumot nusxasi: tugun o'zgargan qatorlarni yuboradi (takror yuborish zararsiz — kalit bo'yicha ustidan yoziladi).
  http.post('/node/replicate', async (req) => {
    const ctx = node(req);
    const b = parse(
      z.object({ batches: z.array(z.object({ table: z.enum(REPLICA_TABLES), rows: z.array(z.object({ pk: z.string().min(1).max(300), data: z.record(z.string(), z.unknown()) })).max(2000) })).max(50) }),
      req.body,
    );
    let stored = 0;
    await db.tx(async (q) => {
      for (const batch of b.batches) {
        for (const row of batch.rows) {
          await q.query(
            `insert into replica_rows (node_id, table_name, pk, data) values ($1,$2,$3,$4::jsonb)
             on conflict (node_id, table_name, pk) do update set data = excluded.data, received_at = now()`,
            [ctx.id, batch.table, row.pk, json(row.data)],
          );
          stored += 1;
        }
      }
      await q.query('update nodes set last_seen_at = now() where id = $1', [ctx.id]);
    });
    return { stored };
  });

  /* ============================================================ Didox shlyuzi (didox.ts) */

  registerDidoxRoutes({
    http, db, secretsKey: config.secretsKey, fetchImpl: config.didoxFetch ?? fetch, now, op, node, audit, demoFallback: config.didoxDemoFallback ?? false,
    makeError: (status, code, message) => new HubError(status, code, message),
    tenantAccess: async (tenantId) => {
      const tenant = await loadTenant(db, tenantId);
      const status = stageOf(tenant);
      return { tin: tenant.tin, edoAllowed: licenseAllows(status, 'edo'), message: licenseDenialMessage(status, 'edo') };
    },
  });

  /* ============================================================ Distribyutorlarga buyurtma va Telegram bot (orders.ts, telegram.ts) */

  const telegram = new TelegramGateway({ db, secretsKey: config.secretsKey, fetchImpl: config.telegramFetch ?? fetch, now, publicUrl: config.publicUrl, log: (m) => http.log.warn(m) });
  telegram.registerRoutes(http, op, (status, code, message) => new HubError(status, code, message), audit);
  registerOrderRoutes({
    http, db, telegram, now, op, node, audit,
    makeError: (status, code, message, details) => new HubError(status, code, message, details),
    tenantAccess: async (tenantId) => {
      const tenant = await loadTenant(db, tenantId);
      const status = stageOf(tenant);
      return { name: tenant.name, tin: tenant.tin, allowed: licenseAllows(status, 'orders'), message: licenseDenialMessage(status, 'orders') };
    },
  });

  return { db, http, publicKey, telegram };
}

export function hubConfigFromEnv(env: NodeJS.ProcessEnv = process.env): HubConfig {
  const jwtSecret = env.JWT_SECRET;
  const secretsKey = env.SECRETS_KEY;
  if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET kamida 32 belgi bo\'lishi kerak');
  if (!secretsKey || !/^[0-9a-f]{64}$/i.test(secretsKey)) throw new Error('SECRETS_KEY 64 ta hex belgi bo\'lishi kerak');
  return {
    jwtSecret, secretsKey, ...sessionConfigFromEnv(env, OPERATOR_IDLE_MINUTES), corsOrigins: corsOriginsFromEnv(env.CORS_ORIGINS), logger: env.LOG !== 'off',
    ...(env.HUB_SETUP_TOKEN ? { setupToken: env.HUB_SETUP_TOKEN } : {}),
    ...(env.HUB_PUBLIC_URL ? { publicUrl: env.HUB_PUBLIC_URL.replace(/\/+$/, '') } : {}),
  };
}
