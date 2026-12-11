/** Server sessiyalari (XAVFSIZLIK.md X1, X2): chiqish, parol/rol o'zgarishi, o'chirish, harakatsizlik — tugun va markaz uchun bir xil. */
import { PANEL_IDLE_MINUTES, SESSION_MAX_HOURS, cappedSetting } from '@pos-med/domain';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildHub, migrateHub } from '../../hub/src/app.ts';
import { buildApp } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';
import { signToken } from '../src/security.ts';

const SECRET = 'test-secret-test-secret-test-secret-1234';
const ADMIN = { login: 'egasi', password: 'Parol-12345' };

/** Ikki server bir xil shartnoma bilan sinaladi; farqi — yo'l, jadval va rol nomlari. */
const TARGETS = {
  tugun: { table: 'user_sessions', audit: 'audit_log', accounts: '/users', role: 'pharmacist', otherRole: 'viewer', idleMinutes: 30 },
  markaz: { table: 'operator_sessions', audit: 'hub_audit', accounts: '/operators', role: 'support', otherRole: 'billing', idleMinutes: 15 },
} as const;

describe.each(['tugun', 'markaz'] as const)('sessiyalar: %s', (name) => {
  const t = TARGETS[name];
  let db: Db;
  let http: FastifyInstance;
  let admin = '';
  let userId = '';
  const USER = { login: 'xodim1', password: 'Maxsus-7788' };

  // Har bir so'rov alohida manzildan: kirish urinishlari IP bo'yicha cheklangan (login-limits.test.ts).
  let requests = 0;
  const call = async (method: string, url: string, token?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await http.inject({ method: method as 'GET', url, payload: body as object, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, remoteAddress: url === '/setup' ? '127.0.0.1' : `10.0.0.${++requests}` });
    return { status: res.statusCode, body: res.json() as any };
  };
  const login = async (who: { login: string; password: string }) => {
    const r = await call('POST', '/auth/login', undefined, { login: who.login, password: who.password });
    expect(r.status).toBe(200);
    return r.body.token as string;
  };
  const me = async (token: string, headers?: Record<string, string>) => (await call('GET', '/auth/me', token, undefined, headers)).status;
  const sid = (token: string) => (JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { sid: string }).sid;
  const age = (token: string, minutes: number) => db.query(`update ${t.table} set last_seen_at = now() - make_interval(mins => $2::int) where id = $1`, [sid(token), minutes]);
  const actions = async () => (await db.query<{ action: string }>(`select action from ${t.audit} order by id`)).rows.map((r) => r.action);

  beforeAll(async () => {
    db = await createPgliteDb();
    const config = { jwtSecret: SECRET, secretsKey: 'a'.repeat(64), tokenTtlSeconds: 365 * 86_400, corsOrigins: [] };
    if (name === 'tugun') {
      await migrate(db);
      http = (await buildApp(db, config)).http;
      await call('POST', '/setup', undefined, { orgName: 'Shifo', tin: '301234567', branchName: 'F', branchAddress: 'Toshkent', ownerLogin: ADMIN.login, ownerName: 'Aliyev Vali', ownerPassword: ADMIN.password });
    } else {
      await migrateHub(db);
      http = (await buildHub(db, config)).http;
      await call('POST', '/setup', undefined, { login: ADMIN.login, fullName: 'Administrator', password: ADMIN.password });
    }
    admin = await login(ADMIN);
    const created = await call('POST', t.accounts, admin, { ...USER, fullName: 'Xodim', role: t.role });
    expect(created.status).toBe(200);
    userId = created.body.id;
  });
  afterAll(async () => {
    await http.close();
    await db.close();
  });

  it('chiqish sessiyani serverda bekor qiladi, boshqa sessiyalar qoladi', async () => {
    const a = await login(USER);
    const b = await login(USER);
    expect(await me(a)).toBe(200);
    expect((await call('POST', '/auth/logout', a)).status).toBe(200);
    expect(await me(a)).toBe(401);
    expect((await call('POST', '/auth/logout', a)).status).toBe(401);
    expect(await me(b)).toBe(200);
    expect(await actions()).toContain('logout');
  });

  it('sessiyasiz yoki begona sessiyali token (imzosi to\'g\'ri) qabul qilinmaydi', async () => {
    const good = await login(USER);
    const claims = JSON.parse(Buffer.from(good.split('.')[1]!, 'base64url').toString());
    expect(await me(signToken({ ...claims, sid: undefined as never }, SECRET, 3600))).toBe(401);
    expect(await me(signToken({ ...claims, sid: '00000000-0000-0000-0000-000000000000' }, SECRET, 3600))).toBe(401);
    expect(await me(signToken({ ...claims, sid: sid(admin) }, SECRET, 3600))).toBe(401);
    expect(await me(signToken(claims, SECRET, 3600))).toBe(200);
  });

  it('parol almashsa, rol o\'zgarsa yoki hisob o\'chirilsa — barcha sessiyalar yopiladi', async () => {
    for (const change of [{ password: 'Yangi-99887' }, { role: t.otherRole }, { active: false }]) {
      await db.query(`update ${name === 'tugun' ? 'users' : 'operators'} set active = true where id = $1`, [userId]);
      const who = 'password' in change ? USER : { login: USER.login, password: 'Yangi-99887' };
      const tokens = [await login(who), await login(who)];
      expect((await call('PATCH', `${t.accounts}/${userId}`, admin, { fullName: 'Xodim' })).status).toBe(200);
      expect(await me(tokens[0]!)).toBe(200); // ism o'zgarishi sessiyaga tegmaydi
      expect((await call('PATCH', `${t.accounts}/${userId}`, admin, change)).status).toBe(200);
      for (const token of tokens) expect(await me(token), JSON.stringify(change)).toBe(401);
    }
    // Hisob qayta yoqilsa ham eski sessiya tirilmaydi.
    const row = await db.query<{ n: number }>(`select count(*)::int as n from ${t.table} where revoked_at is null and id <> $1 and expires_at > now()`, [sid(admin)]);
    expect(row.rows[0]!.n).toBe(0);
    expect(await actions()).toContain('revoke_sessions');
    expect(await me(admin)).toBe(200);
  });

  it('harakatsizlikda tugaydi; fon so\'rovi sessiyani uzaytirmaydi', async () => {
    const token = await login(ADMIN);
    await age(token, t.idleMinutes - 2);
    expect(await me(token, { 'x-background': '1' })).toBe(200);
    const seen = async () => (await db.query<{ m: number }>(`select floor(extract(epoch from now() - last_seen_at) / 60)::int as m from ${t.table} where id = $1`, [sid(token)])).rows[0]!.m;
    expect(await seen()).toBe(t.idleMinutes - 2);
    expect(await me(token)).toBe(200);
    expect(await seen()).toBe(0);
    await age(token, t.idleMinutes + 1);
    expect(await me(token)).toBe(401);
    expect(await me(token)).toBe(401);
  });

  it(`umumiy muddat ${SESSION_MAX_HOURS} soatdan oshmaydi (sozlamada kattaroq berilsa ham)`, async () => {
    const token = await login(ADMIN);
    const exp = (JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { exp: number }).exp;
    expect(exp - Date.now() / 1000).toBeLessThanOrEqual(SESSION_MAX_HOURS * 3600);
    await db.query(`update ${t.table} set expires_at = now() - interval '1 second' where id = $1`, [sid(token)]);
    expect(await me(token)).toBe(401);
  });

  if (name === 'tugun') {
    it('o\'z parolini o\'zgartirganda joriy sessiya qoladi, boshqalari yopiladi', async () => {
      const here = await login(ADMIN);
      const there = await login(ADMIN);
      expect((await call('POST', '/auth/change-password', here, { current: ADMIN.password, next: 'Boshqa-54321' })).status).toBe(200);
      expect(await me(here)).toBe(200);
      expect(await me(there)).toBe(401);
    });
  }
});

it('muddat sozlamasi faqat kamaytiradi', () => {
  expect(cappedSetting('X', undefined, PANEL_IDLE_MINUTES)).toBe(30);
  expect(cappedSetting('X', '10', 30)).toBe(10);
  expect(cappedSetting('X', '600', 30)).toBe(30);
  for (const bad of ['0', '-5', 'abc', '1.5']) expect(() => cappedSetting('X', bad, 30)).toThrow();
});
