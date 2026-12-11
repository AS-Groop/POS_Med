/** Kirish, tashkilot, filiallar, joylar, foydalanuvchilar, kassalar. */
import { ROLES, type Role, registerSerial, validatePassword } from '@pos-med/domain';
import { hashPassword, verifyPassword } from '@pos-med/domain/node';
import { z } from 'zod';
import { type Queryable, json } from '../db.ts';
import {
  ApiError,
  type App,
  type UserCtx,
  audit,
  badRequest,
  notFound,
  parse,
  requireUser,
  zText,
  zUuid,
} from '../http.ts';
import { randomActivationCode, randomToken, sha256, signToken } from '../security.ts';
import { loadSettings, resolveSettings, settingsPatchSchema } from '../settings.ts';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const ACTIVATION_TTL_MINUTES = 30;

const zLogin = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Login 3-40 ta lotin harfi, raqam yoki . _ -');
const zTin = z.string().regex(/^(\d{9}|\d{14})$/, 'STIR 9 yoki JShShIR 14 raqam');

export function registerAdminRoutes({ http, db, config, license, sessions }: App): void {
  /** Foydalanuvchining barcha sessiyalari yopiladi; amalni bajarayotgan odamning joriy sessiyasi qoladi (o'ziniki bo'lsa). */
  async function revokeUserSessions(q: Queryable, ctx: UserCtx, userId: string, reason: string): Promise<void> {
    const count = await sessions.revokeAll(q, userId, ctx.sessionId);
    if (count > 0) await audit(q, ctx, 'revoke_sessions', 'user', userId, { reason, count });
  }

  /* ------------------------------------------------------------ birinchi sozlash */

  // Tizimda hali birorta tashkilot bo'lmaganda birinchi tashkilot va egasini yaratadi.
  // Keyingi tashkilotlar uchun SETUP_TOKEN talab qilinadi (SaaS operatori ulaydi).
  http.post('/setup', async (req) => {
    const body = parse(
      z.object({
        orgName: zText,
        tin: zTin,
        vatPayer: z.boolean().default(true),
        branchName: zText,
        branchAddress: zText,
        ownerLogin: zLogin,
        ownerName: zText,
        ownerPassword: z.string().min(8).max(200),
      }),
      req.body,
    );
    const pwError = validatePassword(body.ownerPassword, 'owner');
    if (pwError) throw badRequest('WEAK_PASSWORD', pwError);
    const existing = (await db.query<{ n: number }>('select count(*)::int as n from organizations')).rows[0]!.n;
    const setupToken = process.env.SETUP_TOKEN;
    if (existing > 0 && (!setupToken || req.headers['x-setup-token'] !== setupToken)) {
      throw new ApiError(403, 'SETUP_CLOSED', 'Tizim allaqachon sozlangan');
    }
    return db.tx(async (q) => {
      const org = (await q.query<{ id: string }>('insert into organizations (name, tin, vat_payer) values ($1, $2, $3) returning id', [body.orgName, body.tin, body.vatPayer])).rows[0]!;
      const branch = (await q.query<{ id: string }>('insert into branches (org_id, name, address) values ($1, $2, $3) returning id', [org.id, body.branchName, body.branchAddress])).rows[0]!;
      for (const [name, kind] of [['Savdo zali', 'sale'], ['Zaxira ombor', 'storage'], ['Karantin', 'quarantine']] as const) {
        await q.query('insert into locations (org_id, branch_id, name, kind) values ($1, $2, $3, $4)', [org.id, branch.id, name, kind]);
      }
      const user = (
        await q.query<{ id: string }>(
          "insert into users (org_id, login, full_name, password_hash, role) values ($1, $2, $3, $4, 'owner') returning id",
          [org.id, body.ownerLogin, body.ownerName, hashPassword(body.ownerPassword)],
        )
      ).rows[0]!;
      return { orgId: org.id, branchId: branch.id, userId: user.id };
    });
  });

  /* ------------------------------------------------------------ kirish */

  http.post('/auth/login', async (req) => {
    const body = parse(z.object({ login: zLogin, password: z.string().min(1).max(200) }), req.body);
    const user = (
      await db.query<{
        id: string; org_id: string; role: Role; branch_id: string | null; full_name: string;
        password_hash: string; active: boolean; failed_logins: number; locked_until: Date | null;
      }>('select id, org_id, role, branch_id, full_name, password_hash, active, failed_logins, locked_until from users where login = $1', [body.login])
    ).rows[0];
    const invalid = new ApiError(401, 'INVALID_CREDENTIALS', 'Login yoki parol noto\'g\'ri');
    if (!user || !user.active) {
      // Vaqt bo'yicha farq login mavjudligini oshkor qilmasligi uchun baribir xesh hisoblanadi.
      verifyPassword(body.password, 'scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
      throw invalid;
    }
    if (user.locked_until && user.locked_until.getTime() > Date.now()) {
      throw new ApiError(423, 'LOCKED', `Juda ko'p xato urinish. ${LOCK_MINUTES} daqiqadan keyin qayta urinib ko'ring`);
    }
    if (!verifyPassword(body.password, user.password_hash)) {
      const failed = user.failed_logins + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await db.query(
        `update users set failed_logins = $2,
           locked_until = case when $3::boolean then now() + make_interval(mins => $4::int) else null end
         where id = $1`,
        [user.id, lock ? 0 : failed, lock, LOCK_MINUTES],
      );
      throw invalid;
    }
    await db.query('update users set failed_logins = 0, locked_until = null where id = $1', [user.id]);
    await db.tenant(user.org_id, (q) => audit(q, { orgId: user.org_id, userId: user.id }, 'login', 'user', user.id));
    const sid = await sessions.create(db, user.id, { ip: req.ip, userAgent: req.headers['user-agent'] }, user.org_id);
    const token = signToken({ sub: user.id, org: user.org_id, role: user.role, branch: user.branch_id, sid }, config.jwtSecret, sessions.limits.maxSeconds);
    return { token, user: { id: user.id, fullName: user.full_name, role: user.role, branchId: user.branch_id, orgId: user.org_id } };
  });

  // «Chiqish»: sessiya serverda bekor bo'ladi, token nusxasi qolgan bo'lsa ham ishlamaydi.
  http.post('/auth/logout', async (req) => {
    const ctx = requireUser(req);
    return db.tenant(ctx.orgId, async (q) => {
      await sessions.revoke(q, ctx.sessionId);
      await audit(q, ctx, 'logout', 'user', ctx.userId);
      return { ok: true };
    });
  });

  http.get('/auth/me', async (req) => {
    const ctx = requireUser(req);
    // Litsenziya holati tranzaksiyadan OLDIN o'qiladi (PGlite bitta ulanishli).
    const licenseStatus = await license.status();
    return db.tenant(ctx.orgId, async (q) => {
      const user = (await q.query('select id, login, full_name as "fullName", role, branch_id as "branchId" from users where id = $1', [ctx.userId])).rows[0];
      const org = (await q.query<{ id: string; name: string; tin: string; vatPayer: boolean; settings: unknown }>('select id, name, tin, vat_payer as "vatPayer", settings from organizations where id = $1', [ctx.orgId])).rows[0]!;
      return { user, org: { ...org, settings: resolveSettings(org.settings) }, license: licenseStatus };
    });
  });

  http.post('/auth/change-password', async (req) => {
    const ctx = requireUser(req);
    const body = parse(z.object({ current: z.string(), next: z.string().max(200) }), req.body);
    const error = validatePassword(body.next, ctx.role);
    if (error) throw badRequest('WEAK_PASSWORD', error);
    return db.tenant(ctx.orgId, async (q) => {
      const row = (await q.query<{ password_hash: string }>('select password_hash from users where id = $1', [ctx.userId])).rows[0]!;
      if (!verifyPassword(body.current, row.password_hash)) throw badRequest('INVALID_CREDENTIALS', 'Joriy parol noto\'g\'ri');
      await q.query('update users set password_hash = $2 where id = $1', [ctx.userId, hashPassword(body.next)]);
      await audit(q, ctx, 'change_password', 'user', ctx.userId);
      // Parolni o'zgartirgan odam ishini davom ettiradi, boshqa joylardagi sessiyalar yopiladi.
      await revokeUserSessions(q, ctx, ctx.userId, 'password');
      return { ok: true };
    });
  });

  /* ------------------------------------------------------------ tashkilot */

  http.patch('/org/settings', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const patch = parse(settingsPatchSchema, req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const current = await loadSettings(q, ctx.orgId);
      const next = {
        pricing: { ...current.pricing, ...patch.pricing },
        salePolicy: { ...current.salePolicy, ...patch.salePolicy },
        offline: { ...current.offline, ...patch.offline },
        receipt: { ...current.receipt, ...patch.receipt },
        security: { ...current.security, ...patch.security },
        aslBelgisi: { ...current.aslBelgisi, ...patch.aslBelgisi },
      };
      await q.query('update organizations set settings = $2::jsonb where id = $1', [ctx.orgId, json(next)]);
      await audit(q, ctx, 'update_settings', 'organization', ctx.orgId, { patch });
      return next;
    });
  });

  http.get('/branches', async (req) => {
    const ctx = requireUser(req);
    return db.tenant(ctx.orgId, async (q) => {
      const branches = (await q.query('select id, name, address, active from branches order by name')).rows;
      const locations = (await q.query('select id, branch_id as "branchId", name, kind, active from locations order by name')).rows;
      return { branches, locations };
    });
  });

  http.post('/branches', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const body = parse(z.object({ name: zText, address: zText }), req.body);
    const branchCount = await db.tenant(ctx.orgId, async (q) => (await q.query<{ n: number }>('select count(*)::int as n from branches where active')).rows[0]!.n);
    await license.assertLimit('branches', branchCount);
    return db.tenant(ctx.orgId, async (q) => {
      const branch = (await q.query<{ id: string }>('insert into branches (org_id, name, address) values ($1, $2, $3) returning id', [ctx.orgId, body.name, body.address])).rows[0]!;
      for (const [name, kind] of [['Savdo zali', 'sale'], ['Zaxira ombor', 'storage'], ['Karantin', 'quarantine']] as const) {
        await q.query('insert into locations (org_id, branch_id, name, kind) values ($1, $2, $3, $4)', [ctx.orgId, branch.id, name, kind]);
      }
      await audit(q, ctx, 'create', 'branch', branch.id, body);
      return { id: branch.id };
    });
  });

  http.post('/locations', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const body = parse(z.object({ branchId: zUuid, name: zText, kind: z.enum(['sale', 'storage', 'quarantine', 'fridge']) }), req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const row = (await q.query<{ id: string }>('insert into locations (org_id, branch_id, name, kind) values ($1, $2, $3, $4) returning id', [ctx.orgId, body.branchId, body.name, body.kind])).rows[0]!;
      await audit(q, ctx, 'create', 'location', row.id, body);
      return { id: row.id };
    });
  });

  /* ------------------------------------------------------------ foydalanuvchilar */

  http.get('/users', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    return db.tenant(ctx.orgId, async (q) => ({
      items: (await q.query('select id, login, full_name as "fullName", role, branch_id as "branchId", active from users order by full_name')).rows,
    }));
  });

  http.post('/users', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const body = parse(
      z.object({ login: zLogin, fullName: zText, password: z.string().max(200), role: z.enum(ROLES), branchId: zUuid.nullable().default(null) }),
      req.body,
    );
    const error = validatePassword(body.password, body.role);
    if (error) throw badRequest('WEAK_PASSWORD', error);
    return db.tenant(ctx.orgId, async (q) => {
      const row = (
        await q.query<{ id: string }>(
          'insert into users (org_id, login, full_name, password_hash, role, branch_id) values ($1, $2, $3, $4, $5, $6) returning id',
          [ctx.orgId, body.login, body.fullName, hashPassword(body.password), body.role, body.branchId],
        )
      ).rows[0]!;
      await audit(q, ctx, 'create', 'user', row.id, { login: body.login, role: body.role, branchId: body.branchId });
      return { id: row.id };
    });
  });

  http.patch('/users/:id', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(
      z.object({ fullName: zText, role: z.enum(ROLES), branchId: zUuid.nullable(), active: z.boolean(), password: z.string().max(200) }).partial(),
      req.body,
    );
    return db.tenant(ctx.orgId, async (q) => {
      const user = (await q.query<{ role: Role; branch_id: string | null }>('select role, branch_id from users where id = $1', [id])).rows[0];
      if (!user) throw notFound('Foydalanuvchi');
      if (id === ctx.userId && (body.active === false || (body.role && body.role !== 'owner'))) {
        throw badRequest('SELF_LOCKOUT', 'O\'zingizni o\'chira yoki rolingizni pasaytira olmaysiz');
      }
      if (body.password !== undefined) {
        const error = validatePassword(body.password, body.role ?? user.role);
        if (error) throw badRequest('WEAK_PASSWORD', error);
      }
      await q.query(
        `update users set full_name = coalesce($2, full_name), role = coalesce($3, role),
           branch_id = case when $4::boolean then $5::uuid else branch_id end,
           active = coalesce($6, active), password_hash = coalesce($7, password_hash)
         where id = $1`,
        [id, body.fullName ?? null, body.role ?? null, body.branchId !== undefined, body.branchId ?? null, body.active ?? null, body.password ? hashPassword(body.password) : null],
      );
      const { password: _omit, ...logged } = body;
      await audit(q, ctx, 'update', 'user', id, { ...logged, passwordChanged: body.password !== undefined });
      const reason =
        body.password !== undefined ? 'password'
        : body.active === false ? 'disabled'
        : body.role && body.role !== user.role ? 'role'
        : body.branchId !== undefined && body.branchId !== user.branch_id ? 'branch'
        : null;
      if (reason) await revokeUserSessions(q, ctx, id, reason);
      return { ok: true };
    });
  });

  /* ------------------------------------------------------------ kassalar */

  http.get('/registers', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select id, branch_id as "branchId", name, sale_location_id as "saleLocationId",
                  quarantine_location_id as "quarantineLocationId", activated_at as "activatedAt",
                  last_seen_at as "lastSeenAt", app_version as "appVersion", active
           from registers order by name`,
        )
      ).rows.map((r) => ({ ...r, serial: registerSerial(String(r.id)) })),
    }));
  });

  http.post('/registers', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const body = parse(z.object({ branchId: zUuid, name: zText, saleLocationId: zUuid, quarantineLocationId: zUuid }), req.body);
    const registerCount = await db.tenant(ctx.orgId, async (q) => (await q.query<{ n: number }>('select count(*)::int as n from registers where active')).rows[0]!.n);
    await license.assertLimit('registers', registerCount);
    return db.tenant(ctx.orgId, async (q) => {
      const locations = (await q.query<{ id: string; branch_id: string; kind: string }>('select id, branch_id, kind from locations where id in ($1, $2)', [body.saleLocationId, body.quarantineLocationId])).rows;
      const sale = locations.find((l) => l.id === body.saleLocationId);
      const quarantine = locations.find((l) => l.id === body.quarantineLocationId);
      if (!sale || !quarantine || sale.branch_id !== body.branchId || quarantine.branch_id !== body.branchId) {
        throw badRequest('BAD_LOCATION', 'Joylar shu filialga tegishli bo\'lishi kerak');
      }
      if (quarantine.kind !== 'quarantine') throw badRequest('BAD_LOCATION', 'Qaytarish joyi "karantin" turida bo\'lishi kerak');
      const row = (
        await q.query<{ id: string }>(
          'insert into registers (org_id, branch_id, name, sale_location_id, quarantine_location_id) values ($1, $2, $3, $4, $5) returning id',
          [ctx.orgId, body.branchId, body.name, body.saleLocationId, body.quarantineLocationId],
        )
      ).rows[0]!;
      await audit(q, ctx, 'create', 'register', row.id, body);
      return { id: row.id };
    });
  });

  // Bir martalik faollashtirish kodi: kassa kompyuterida kiritiladi. Avvalgi token bekor bo'ladi.
  http.post('/registers/:id/activation-code', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const code = randomActivationCode();
    return db.tenant(ctx.orgId, async (q) => {
      const r = await q.query(
        `update registers set activation_hash = $2, activation_expires_at = now() + make_interval(mins => $3), token_hash = null where id = $1`,
        [id, sha256(code), ACTIVATION_TTL_MINUTES],
      );
      if (r.rowCount === 0) throw notFound('Kassa');
      await audit(q, ctx, 'issue_activation_code', 'register', id);
      return { code, expiresInMinutes: ACTIVATION_TTL_MINUTES };
    });
  });

  http.patch('/registers/:id', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ name: zText, active: z.boolean() }).partial(), req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const r = await q.query('update registers set name = coalesce($2, name), active = coalesce($3, active) where id = $1', [id, body.name ?? null, body.active ?? null]);
      if (r.rowCount === 0) throw notFound('Kassa');
      await audit(q, ctx, 'update', 'register', id, body);
      return { ok: true };
    });
  });

  // Kassa dasturi faollashtirish kodini doimiy tokenga almashtiradi (ochiq endpoint).
  http.post('/pos/activate', async (req) => {
    const body = parse(z.object({ code: z.string().trim().toUpperCase().length(8), appVersion: z.string().max(40).optional() }), req.body);
    const token = randomToken();
    const row = (
      await db.query<{ id: string; org_id: string }>(
        `update registers set token_hash = $2, activation_hash = null, activation_expires_at = null,
                activated_at = now(), app_version = $3
         where activation_hash = $1 and activation_expires_at > now() and active
         returning id, org_id`,
        [sha256(body.code), sha256(token), body.appVersion ?? null],
      )
    ).rows[0];
    if (!row) throw new ApiError(401, 'BAD_ACTIVATION_CODE', 'Faollashtirish kodi noto\'g\'ri yoki muddati o\'tgan');
    await db.tenant(row.org_id, (q) => audit(q, { orgId: row.org_id, registerId: row.id }, 'activate', 'register', row.id));
    return { token, registerId: row.id };
  });

  /* ------------------------------------------------------------ nazorat */

  http.get('/alerts', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    const query = parse(z.object({ open: z.enum(['true', 'false']).default('true') }), req.query);
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select id, branch_id as "branchId", kind, severity, message, data, created_at as "createdAt", resolved_at as "resolvedAt"
           from alerts where ($1::boolean is false or resolved_at is null) and ($2::uuid is null or branch_id = $2 or branch_id is null)
           order by created_at desc limit 200`,
          [query.open === 'true', ctx.branchId],
        )
      ).rows,
    }));
  });

  http.post('/alerts/:id/resolve', async (req) => {
    const ctx = requireUser(req, 'stock.move');
    const { id } = parse(z.object({ id: z.coerce.number().int() }), req.params);
    return db.tenant(ctx.orgId, async (q) => {
      await q.query('update alerts set resolved_at = now(), resolved_by = $2 where id = $1 and resolved_at is null', [id, ctx.userId]);
      return { ok: true };
    });
  });

  http.get('/audit', async (req) => {
    const ctx = requireUser(req, 'audit.read');
    const query = parse(z.object({ entity: z.string().max(50).optional(), entityId: z.string().max(80).optional(), limit: z.coerce.number().int().min(1).max(500).default(100) }), req.query);
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select a.id, a.at, a.action, a.entity, a.entity_id as "entityId", a.data, u.full_name as "userName", r.name as "registerName"
           from audit_log a left join users u on u.id = a.user_id left join registers r on r.id = a.register_id
           where ($1::text is null or a.entity = $1) and ($2::text is null or a.entity_id = $2)
           order by a.id desc limit $3`,
          [query.entity ?? null, query.entityId ?? null, query.limit],
        )
      ).rows,
    }));
  });
}
