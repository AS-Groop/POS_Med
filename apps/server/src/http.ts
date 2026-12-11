/** HTTP qatlami: ilova yig'ilishi, autentifikatsiya, xatolar, umumiy yordamchilar. */
import cors from '@fastify/cors';
import { SessionStore } from '@pos-med/db/sessions';
import { type AttemptGuard, EIMZO_ORIGINS, TRUST_PROXY, TooManyAttempts, attemptGuards, securityHeaders } from '@pos-med/http';
import { PANEL_IDLE_MINUTES, type Permission, type Role, SESSION_MAX_HOURS, can } from '@pos-med/domain';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type Db, type Queryable, json } from './db.ts';
import { LicenseDenied, type LicenseMode, type LicenseService } from './license.ts';
import type { Uplink } from './uplink.ts';
import { sha256, verifyToken } from './security.ts';

export interface AppConfig {
  jwtSecret: string;
  /** 64 hex belgi: tashqi tokenlarni shifrlash kaliti. */
  secretsKey: string;
  /** Sessiyaning umumiy muddati; `SESSION_MAX_HOURS` dan oshmaydi. */
  tokenTtlSeconds: number;
  /** Harakatsizlik chegarasi; standart va eng katta qiymat — `PANEL_IDLE_MINUTES`. */
  sessionIdleSeconds?: number;
  corsOrigins: (string | RegExp)[] | true;
  logger?: boolean;
  /** Obuna nazorati rejimi (license.ts ga qarang). Standart: off. */
  licenseMode?: LicenseMode;
  /** Testlarda vaqtni boshqarish uchun. */
  now?: () => Date;
  /** Testlarda markaziy serverga so'rovlarni yo'naltirish uchun. */
  hubFetch?: typeof fetch;
  /** Testlarda Asl Belgisi API ga so'rovlarni soxta serverga yo'naltirish uchun. */
  aslFetch?: typeof fetch;
  /** HTTPS: sertifikat va maxfiy kalit (PEM). Berilmasa HTTP (namoyish, testlar yoki teskari proksi ortida). */
  https?: { cert: Buffer; key: Buffer };
  /** Markaziy server manzili faqat https:// bo'lsin (ishchi rejim, `node-main.ts`). */
  requireHubHttps?: boolean;
  /**
   * E-IMZO API kalitlari (domen, kalit): panel localhost/127.0.0.1 dan boshqa manzilda (masalan, lokal tarmoqdagi IP yoki
   * nom bilan) ochilsa, E-IMZO o'sha domen uchun kalit talab qiladi. `EIMZO_API_KEYS="domen=kalit;domen=kalit"`.
   */
  eimzoApiKeys?: [string, string][];
  /** Har bir ro'yxatga olingan yo'l haqida xabar: rollar jadvali va testi (docs/XAVFSIZLIK-ROLLAR.md) yangi yo'lni o'zi topishi uchun. */
  onRoute?: (method: string, url: string) => void;
}

export interface UserCtx {
  kind: 'user';
  userId: string;
  orgId: string;
  role: Role;
  /** null — barcha filiallar. */
  branchId: string | null;
  /** Joriy sessiya (`user_sessions`). */
  sessionId: string;
}

export interface RegisterCtx {
  kind: 'register';
  registerId: string;
  orgId: string;
  branchId: string;
  saleLocationId: string;
  quarantineLocationId: string;
  name: string;
}

export interface App {
  db: Db;
  config: AppConfig;
  http: FastifyInstance;
  license: LicenseService;
  uplink: Uplink;
  sessions: SessionStore;
  /** Kirish va ulash yo'llari uchun IP bo'yicha urinishlar cheklovi (har chaqiriqda alohida hisoblagich). */
  guard: () => AttemptGuard;
}

export const panelSessions = (config: AppConfig): SessionStore =>
  new SessionStore('user', {
    maxSeconds: Math.min(config.tokenTtlSeconds, SESSION_MAX_HOURS * 3600),
    idleSeconds: Math.min(config.sessionIdleSeconds ?? Infinity, PANEL_IDLE_MINUTES * 60),
  });

/** Mijozga ko'rsatiladigan, kutilgan xato. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new ApiError(404, 'NOT_FOUND', `${what} topilmadi`);
export const badRequest = (code: string, message: string, details?: unknown) => new ApiError(400, code, message, details);
export const conflict = (code: string, message: string, details?: unknown) => new ApiError(409, code, message, details);

export const zUuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'UUID kutilgan');
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Sana yyyy-MM-dd formatida bo\'lishi kerak');
export const zMoney = z.number().int().nonnegative().max(9e15);
export const zText = z.string().trim().min(1).max(500);

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new ApiError(400, 'VALIDATION', `${first?.path.join('.') || 'so\'rov'}: ${first?.message}`, result.error.issues);
  }
  return result.data;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: UserCtx;
    register?: RegisterCtx;
  }
}

export function requireUser(req: FastifyRequest, permission?: Permission): UserCtx {
  const user = req.user;
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Tizimga kiring');
  if (permission && !can(user.role, permission)) {
    throw new ApiError(403, 'FORBIDDEN', 'Bu amal uchun huquqingiz yo\'q');
  }
  return user;
}

export function requireRegister(req: FastifyRequest): RegisterCtx {
  if (!req.register) throw new ApiError(401, 'UNAUTHENTICATED', 'Kassa tokeni noto\'g\'ri yoki kassa o\'chirilgan');
  return req.register;
}

/** Filial bilan cheklangan foydalanuvchi boshqa filial ma'lumotiga tegmasligini tekshiradi. */
export function assertBranch(user: UserCtx, branchId: string): void {
  if (user.branchId && user.branchId !== branchId) {
    throw new ApiError(403, 'FORBIDDEN', 'Bu filial sizga biriktirilmagan');
  }
}

export async function audit(
  q: Queryable,
  ctx: { orgId: string; userId?: string; registerId?: string },
  action: string,
  entity: string,
  entityId: string | null,
  data: unknown = {},
): Promise<void> {
  await q.query(
    'insert into audit_log (org_id, user_id, register_id, action, entity, entity_id, data) values ($1, $2, $3, $4, $5, $6, $7::jsonb)',
    [ctx.orgId, ctx.userId ?? null, ctx.registerId ?? null, action, entity, entityId, json(data)],
  );
}

export async function raiseAlert(
  q: Queryable,
  orgId: string,
  branchId: string | null,
  kind: string,
  severity: 'info' | 'warning' | 'critical',
  message: string,
  data: unknown = {},
): Promise<void> {
  await q.query(
    'insert into alerts (org_id, branch_id, kind, severity, message, data) values ($1, $2, $3, $4, $5, $6::jsonb)',
    [orgId, branchId, kind, severity, message, json(data)],
  );
}

/** Litsenziya nazoratidan tashqaridagi yo'llar: kirish, sozlash, tugun boshqaruvi, kassa almashinuvi, eksport. */
const LICENSE_FREE = ['/auth/', '/setup', '/node/', '/pos/', '/export/', '/health'];

export async function buildHttp(db: Db, config: AppConfig, license: LicenseService, sessions: SessionStore): Promise<Pick<App, 'http' | 'guard'>> {
  const http = Fastify({
    ...(config.https ? { https: config.https } : {}),
    logger: config.logger ?? false,
    trustProxy: TRUST_PROXY,
    bodyLimit: 20 * 1024 * 1024,
    // Veb-panel va kassa API ga /api prefiksi bilan ham murojaat qila oladi (panel shu serverdan berilganda).
    rewriteUrl: (req) => (req.url?.startsWith('/api/') ? req.url.slice(4) : (req.url ?? '/')),
  });
  if (config.onRoute) http.addHook('onRoute', (r) => [r.method].flat().forEach((m) => config.onRoute!(m, r.url)));
  securityHeaders(http, { connect: EIMZO_ORIGINS });
  await http.register(cors, { origin: config.corsOrigins });
  const guard = await attemptGuards(http);

  http.addHook('onRequest', async (req) => {
    const header = req.headers.authorization;
    if (!header) return;
    const [scheme, token] = header.split(' ');
    if (!token) return;
    if (scheme === 'Bearer') {
      const claims = verifyToken(token, config.jwtSecret);
      if (!claims?.sid) return;
      // Token imzosi yetarli emas: sessiya serverda ochiq bo'lishi kerak («Chiqish», parol o'zgarishi va harakatsizlik uni yopadi).
      if (!(await sessions.check(db, claims.sid, claims.sub, req.headers['x-background'] === '1'))) return;
      // Rol va filial tokendan emas, bazadan olinadi.
      const row = (
        await db.query<{ org_id: string; role: Role; branch_id: string | null }>(
          'select org_id, role, branch_id from users where id = $1 and active',
          [claims.sub],
        )
      ).rows[0];
      if (row) req.user = { kind: 'user', userId: claims.sub, orgId: row.org_id, role: row.role, branchId: row.branch_id, sessionId: claims.sid };
    } else if (scheme === 'Register') {
      const row = (
        await db.query<{ id: string; org_id: string; branch_id: string; sale_location_id: string; quarantine_location_id: string; name: string }>(
          'select id, org_id, branch_id, sale_location_id, quarantine_location_id, name from registers where token_hash = $1 and active',
          [sha256(token)],
        )
      ).rows[0];
      if (row) {
        req.register = {
          kind: 'register',
          registerId: row.id,
          orgId: row.org_id,
          branchId: row.branch_id,
          saleLocationId: row.sale_location_id,
          quarantineLocationId: row.quarantine_location_id,
          name: row.name,
        };
      }
    }
  });

  // Obuna nazorati. Ko'rish (GET) hech qachon yopilmaydi; kassadan kelgan cheklar har doim qabul qilinadi
  // (chek urilgan — dori berilgan); o'zgartirishlar obuna to'xtatilganda yopiladi.
  http.addHook('preHandler', async (req) => {
    if (license.mode === 'off') return;
    const path = req.url.split('?')[0]!;
    if (LICENSE_FREE.some((p) => path.startsWith(p))) return;
    const read = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    if (path.startsWith('/reports')) return license.assert('reports');
    if (read) return;
    if (path.startsWith('/orders')) {
      // Buyurtma holatini yangilash — o'qish (hech qachon yopilmaydi); bekor qilish — oddiy yozish; kirim — `receive`;
      // narx so'rash, qoralama va yuborish — tarifdagi `orders` moduli (docs/BUYURTMA.md).
      if (path === '/orders/refresh') return;
      if (path.endsWith('/cancel')) return license.assert('write');
      if (path.endsWith('/create-receipt')) return license.assert('receive');
      return license.assert('orders');
    }
    await license.assert(path.startsWith('/edo') ? 'edo' : 'write');
  });

  http.setErrorHandler((err: Error & { statusCode?: number; code?: string }, _req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof LicenseDenied) {
      return reply.status(402).send({ error: { code: 'SUBSCRIPTION', message: err.message, details: { stage: err.status.stage, paidUntil: err.status.paidUntil } } });
    }
    if (err instanceof TooManyAttempts) {
      return reply.status(err.statusCode).header('retry-after', err.retryAfterSeconds).send({ error: { code: err.code, message: err.message } });
    }
    if (err instanceof ApiError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    const pgCode = err.code;
    if (pgCode === '23505') {
      return reply.status(409).send({ error: { code: 'DUPLICATE', message: 'Bunday yozuv allaqachon mavjud' } });
    }
    if (pgCode === '23503') {
      return reply.status(409).send({ error: { code: 'REFERENCE', message: 'Bog\'langan yozuv topilmadi yoki ishlatilmoqda' } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: 'BAD_REQUEST', message: err.message } });
    }
    http.log.error(err);
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Ichki xato' } });
  });

  http.get('/health', async () => ({ ok: true, time: new Date().toISOString() }));
  return { http, guard };
}
