/** Kirish urinishlari (XAVFSIZLIK.md X5): bir xil javob, hisob bloki, IP bo'yicha cheklov, oddiy parollar — tugun va markaz. */
import { LOGIN_FAILED_MESSAGE, validatePassword } from '@pos-med/domain';
import { ATTEMPTS_PER_HOUR, ATTEMPTS_PER_MINUTE } from '@pos-med/http';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildHub, migrateHub } from '../../hub/src/app.ts';
import { COMMON_PASSWORDS } from '../../../packages/domain/src/common-passwords.ts';
import { buildApp } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';

const ADMIN = { login: 'egasi', password: 'Parol-12345' };
const USER = { login: 'xodim1', password: 'Maxsus-7788' };
const OFF = { login: 'ketgan1', password: 'Maxsus-9911' };
const TARGETS = {
  tugun: { table: 'users', audit: 'audit_log', accounts: '/users', role: 'pharmacist' },
  markaz: { table: 'operators', audit: 'hub_audit', accounts: '/operators', role: 'support' },
} as const;

describe('parol talabi', () => {
  it("login qatnashgan, ko'p uchraydigan va qisqa parol rad etiladi", () => {
    expect(validatePassword('Karimov-2026', 'pharmacist', 'karimov')).toMatch(/login/);
    expect(validatePassword('karimov', 'pharmacist', 'Karimov')).toMatch(/login/);
    expect(validatePassword('Dorixona123', 'owner', 'egasi')).toMatch(/ko'p ishlatiladi/);
    expect(validatePassword('1Q2W3E4R5T', 'operator', 'aziz')).toMatch(/ko'p ishlatiladi/);
    expect(validatePassword('Nok-olma7', 'operator', 'aziz')).toMatch(/10 belgi/);
    expect(validatePassword('Nok-olma7', 'owner', 'egasi')).toBeNull();
    expect(validatePassword('nok-77', 'pharmacist', 'kassir1')).toBeNull();
  });
  it("ro'yxat kichik harfda va ma'noli uzunlikda", () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThanOrEqual(200);
    for (const p of COMMON_PASSWORDS) expect(p.length >= 6 && p === p.toLowerCase(), p).toBe(true);
  });
});

describe.each(['tugun', 'markaz'] as const)('kirish urinishlari: %s', (name) => {
  const t = TARGETS[name];
  let db: Db;
  let http: FastifyInstance;
  let token = '';
  let ip = 0;
  const post = async (url: string, payload: object, opts: { from?: string; headers?: Record<string, string> } = {}) => {
    const res = await http.inject({ method: 'POST', url, payload, headers: opts.headers ?? {}, remoteAddress: opts.from ?? (url === '/setup' ? '127.0.0.1' : `10.1.0.${++ip}`) });
    return { status: res.statusCode, body: res.json() as any, raw: res.body, headers: res.headers };
  };
  const auth = () => ({ authorization: `Bearer ${token}` });

  beforeAll(async () => {
    db = await createPgliteDb();
    const config = { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'a'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: [] };
    if (name === 'tugun') {
      await migrate(db);
      http = (await buildApp(db, config)).http;
      await post('/setup', { orgName: 'Shifo', tin: '301234567', branchName: 'F', branchAddress: 'Toshkent', ownerLogin: ADMIN.login, ownerName: 'Aliyev Vali', ownerPassword: ADMIN.password });
    } else {
      await migrateHub(db);
      http = (await buildHub(db, config)).http;
      await post('/setup', { ...ADMIN, fullName: 'Administrator' });
    }
    token = (await post('/auth/login', ADMIN)).body.token;
    for (const u of [USER, OFF]) expect((await post(t.accounts, { ...u, fullName: 'Xodim', role: t.role }, { headers: auth() })).status).toBe(200);
    await db.query(`update ${t.table} set active = false where login = $1`, [OFF.login]);
  });
  afterAll(async () => {
    vi.useRealTimers();
    await http.close();
    await db.close();
  });

  it("login yo'q, o'chirilgan, bloklangan yoki parol xato — javob aynan bir xil, vaqti ham yaqin", async () => {
    const answers: { raw: string; status: number; ms: number }[] = [];
    const attempt = async (body: object) => {
      const at = performance.now();
      const { raw, status } = await post('/auth/login', body);
      answers.push({ raw, status, ms: performance.now() - at });
    };
    await attempt({ login: 'bunday-yoq', password: 'nimadir-1' });
    await attempt(OFF);
    for (let i = 0; i < 5; i++) await attempt({ login: USER.login, password: 'xato-parol' });
    await attempt(USER); // parol to'g'ri, lekin hisob bloklangan
    expect(new Set(answers.map((a) => `${a.status} ${a.raw}`)).size).toBe(1);
    expect(answers[0]).toMatchObject({ status: 401 });
    expect(JSON.parse(answers[0]!.raw)).toEqual({ error: { code: 'INVALID_CREDENTIALS', message: LOGIN_FAILED_MESSAGE } });
    for (const a of answers) expect(a.ms).toBeGreaterThanOrEqual(290);
    const locks = (await db.query<{ n: number }>(`select count(*)::int as n from ${t.audit} where action = 'login_locked'`)).rows[0]!.n;
    expect(locks).toBe(1);
  });

  it('blok 15 daqiqadan keyin ochiladi; bir vaqtdagi urinishlar ham to\'liq sanaladi', async () => {
    const until = (await db.query<{ m: number }>(`select extract(epoch from locked_until - now())::int / 60 as m from ${t.table} where login = $1`, [USER.login])).rows[0]!.m;
    expect(until).toBeGreaterThanOrEqual(13);
    expect(until).toBeLessThanOrEqual(15);
    await db.query(`update ${t.table} set locked_until = now() - interval '1 second' where login = $1`, [USER.login]);
    expect((await post('/auth/login', USER)).status).toBe(200);
    await Promise.all(Array.from({ length: 5 }, () => post('/auth/login', { login: USER.login, password: 'xato-parol' })));
    expect((await post('/auth/login', USER)).status).toBe(401);
    await db.query(`update ${t.table} set locked_until = null, failed_logins = 0 where login = $1`, [USER.login]);
  });

  it("bitta IP dan daqiqasiga 10 ta urinish; boshqa IP va tashqaridan yozilgan X-Forwarded-For ta'sir qilmaydi", async () => {
    const from = '203.0.113.5';
    for (let i = 0; i < ATTEMPTS_PER_MINUTE; i++) expect((await post('/auth/login', {}, { from })).status).toBe(400);
    const stop = await post('/auth/login', USER, { from });
    expect(stop.status).toBe(429);
    expect(stop.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(stop.headers['retry-after'])).toBeGreaterThan(0);
    expect((await post('/auth/login', USER, { from, headers: { 'x-forwarded-for': '198.51.100.9' } })).status).toBe(429);
    expect((await post('/api/auth/login', USER, { from })).status).toBe(429);
    expect((await post('/auth/login', USER, { from: '203.0.113.6' })).status).toBe(200);
    // Teskari proksi (127.0.0.1) ortida esa har bir mijoz alohida sanaladi.
    const proxied = (client: string) => post('/auth/login', {}, { from: '127.0.0.1', headers: { 'x-forwarded-for': client } });
    for (let i = 0; i < ATTEMPTS_PER_MINUTE; i++) await proxied('198.51.100.1');
    expect((await proxied('198.51.100.1')).status).toBe(429);
    expect((await proxied('198.51.100.2')).status).toBe(400);
  });

  it('sekin urinishlar ham soatiga 50 tadan oshmaydi', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const from = '203.0.113.50';
    for (let i = 0; i < ATTEMPTS_PER_HOUR; i++) {
      if (i % 5 === 0) vi.setSystemTime(Date.now() + 61_000);
      expect((await post('/auth/login', {}, { from })).status, `urinish ${i + 1}`).toBe(400);
    }
    vi.setSystemTime(Date.now() + 61_000);
    expect((await post('/auth/login', {}, { from })).status).toBe(429);
    vi.setSystemTime(Date.now() + 3_600_000);
    expect((await post('/auth/login', {}, { from })).status).toBe(400);
    vi.useRealTimers();
  });

  it('ulash va sozlash yo\'llari ham cheklangan, kassa va tugun almashinuvi cheklanmagan', async () => {
    const guarded = name === 'tugun' ? ['/setup', '/pos/activate', '/auth/change-password'] : ['/setup', '/node/enroll'];
    for (const url of guarded) {
      const from = `203.0.113.${100 + guarded.indexOf(url)}`;
      for (let i = 0; i < ATTEMPTS_PER_MINUTE; i++) expect((await post(url, {}, { from })).status, url).toBeLessThan(429);
      expect((await post(url, {}, { from })).status, url).toBe(429);
    }
    const open = name === 'tugun' ? '/pos/push' : '/node/heartbeat';
    for (let i = 0; i < ATTEMPTS_PER_HOUR + 10; i++) expect((await post(open, {}, { from: '203.0.113.200' })).status).toBe(401);
  });

  it("login qatnashgan yoki ko'p uchraydigan parol bilan hisob ochilmaydi va parol almashtirilmaydi", async () => {
    const id = (await db.query<{ id: string }>(`select id from ${t.table} where login = $1`, [USER.login])).rows[0]!.id;
    for (const password of ['Yangi1-parol', 'qwerty123456']) {
      const r = await post(t.accounts, { login: 'yangi1', fullName: 'Yangi', password, role: t.role }, { headers: auth() });
      expect([r.status, r.body.error.code]).toEqual([400, 'WEAK_PASSWORD']);
    }
    const patch = await http.inject({ method: 'PATCH', url: `${t.accounts}/${id}`, payload: { password: 'Xodim1-xodim1' }, headers: auth() });
    expect([patch.statusCode, patch.json().error.code]).toEqual([400, 'WEAK_PASSWORD']);
    expect((await post('/auth/login', USER)).status).toBe(200);
  });
});
