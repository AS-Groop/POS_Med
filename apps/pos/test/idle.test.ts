/** Kassir harakatsizligi (XAVFSIZLIK.md X2): muddat o'tgach sessiya yopiladi, smena qoladi; lokal API kassirsiz ma'lumot bermaydi. */
import { randomBytes } from 'node:crypto';
import { DEFAULT_SECURITY_POLICY, resolveSecurityPolicy } from '@pos-med/domain';
import { TestFiscalModule } from '@pos-med/fiscal';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { PosEngine } from '../src/core/engine.ts';
import { buildLocalApi } from '../src/core/http.ts';
import { Store } from '../src/core/store.ts';

const MIN = 60_000;
let db: Db;
let server: App;
let store: Store;
let engine: PosEngine;
let local: FastifyInstance;
let token = '';
let clock = Date.parse('2026-11-27T04:00:00Z');
let serverSkew = 0;

const serverFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const res = await server.http.inject({ method: (init?.method ?? 'GET') as 'GET', url: url.pathname + url.search, payload: init?.body as string | undefined, headers: init?.headers as Record<string, string> });
  return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
};
async function admin<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await server.http.inject({ method: method as 'GET', url, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (res.statusCode >= 300) throw new Error(`${method} ${url} → ${res.statusCode}: ${res.body}`);
  return JSON.parse(res.body) as T;
}
const setIdle = async (cashierIdleMinutes: number) => {
  await admin('PATCH', '/org/settings', { security: { cashierIdleMinutes } });
  expect((await engine.sync()).ok).toBe(true);
};
const login = () => engine.login('kassir1', 'kassir-1');

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  server = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: [], now: () => new Date(clock + serverSkew) });
  const setup = await admin('POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: '301234567', branchName: 'F', branchAddress: 'Toshkent', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' });
  token = (await admin('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).token;
  const ids: Record<string, string> = {};
  for (const l of (await admin('GET', '/branches')).locations) ids[l.kind] = l.id;
  await admin('POST', '/users', { login: 'kassir1', fullName: 'Toshmatova Dilnoza', password: 'kassir-1', role: 'pharmacist', branchId: setup.branchId });
  const register = (await admin('POST', '/registers', { branchId: setup.branchId, name: 'Kassa 1', saleLocationId: ids.sale, quarantineLocationId: ids.quarantine })).id;
  store = new Store({ path: ':memory:', integrityKey: randomBytes(32) });
  engine = new PosEngine({ store, fiscal: new TestFiscalModule(), now: () => new Date(clock), fetchImpl: serverFetch });
  await engine.activate('http://server.test', (await admin('POST', `/registers/${register}/activation-code`)).code);
  local = await buildLocalApi({ engine, store, port: 4310 });
  login();
  await engine.openShiftWithFiscal(0);
});
afterAll(async () => {
  await local.close();
  store.close();
  await server.http.close();
  await db.close();
});
beforeEach(() => void login());

describe('kassir harakatsizligi', () => {
  it('15 daqiqa harakatsizlikdan keyin kassir chiqariladi, smena ochiq qoladi, qayta kirish davom ettiradi', async () => {
    clock += 14 * MIN;
    expect((await engine.status()).cashier).toMatchObject({ fullName: 'Toshmatova Dilnoza' });
    clock += 1 * MIN;
    const locked = await engine.status();
    expect(locked).toMatchObject({ cashier: null, idleLocked: { login: 'kassir1', fullName: 'Toshmatova Dilnoza' } });
    expect(locked.shift).not.toBeNull();
    expect(() => engine.cashOperation('in', 1000, 'sinov')).toThrow(/qulflangan/);
    login();
    expect(await engine.status()).toMatchObject({ cashier: { fullName: 'Toshmatova Dilnoza' }, idleLocked: null });
    engine.cashOperation('in', 1000, 'sinov');
  });

  it('harakat va amallar muddatni uzaytiradi, holat so\'rovi uzaytirmaydi, yopilgan sessiya harakatdan tirilmaydi', async () => {
    for (let i = 0; i < 4; i++) {
      clock += 10 * MIN;
      if (i % 2) engine.activity();
      else engine.cashOperation('in', 1000, 'sinov');
    }
    expect(engine.hasCashier()).toBe(true);
    for (let i = 0; i < 2; i++) {
      clock += 8 * MIN;
      await engine.status();
    }
    expect(engine.hasCashier()).toBe(false);
    engine.activity();
    expect(engine.hasCashier()).toBe(false);
  });

  it('«Chiqish» qulf emas: keyingi kirish oddiy oynadan', async () => {
    engine.logout();
    expect(await engine.status()).toMatchObject({ cashier: null, idleLocked: null });
  });

  it('muddat tashkilot sozlamasidan (5–60 daqiqa)', async () => {
    await setIdle(5);
    login();
    clock += 5 * MIN;
    expect(engine.hasCashier()).toBe(false);
    await expect(admin('PATCH', '/org/settings', { security: { cashierIdleMinutes: 61 } })).rejects.toThrow(/400/);
    await expect(admin('PATCH', '/org/settings', { security: { cashierIdleMinutes: 0 } })).rejects.toThrow(/400/);
    await setIdle(15);
  });

  it('server vaqti bilan soat tuzatilishi harakatsizlik hisoblanmaydi', async () => {
    serverSkew = 2 * 60 * MIN;
    expect((await engine.sync()).ok).toBe(true);
    expect(engine.hasCashier()).toBe(true);
    clock += 15 * MIN;
    expect(engine.hasCashier()).toBe(false);
  });

  it('sozlamada qiymat bo\'lmasa yoki buzilgan bo\'lsa qulf o\'chib qolmaydi', () => {
    expect(resolveSecurityPolicy(undefined)).toEqual(DEFAULT_SECURITY_POLICY);
    expect(resolveSecurityPolicy({ cashierIdleMinutes: Number.NaN })).toEqual(DEFAULT_SECURITY_POLICY);
    expect(resolveSecurityPolicy({ cashierIdleMinutes: 100_000 }).cashierIdleMinutes).toBe(60);
    expect(resolveSecurityPolicy({ cashierIdleMinutes: 0 }).cashierIdleMinutes).toBe(5);
  });

  it('lokal API: kassirsiz faqat holat, kirish va sinxron; cheklar va tovarlar berilmaydi', async () => {
    const host = { host: '127.0.0.1:4310' };
    const cookie = String((await local.inject({ method: 'GET', url: '/api/bootstrap', headers: host })).headers['set-cookie']).split(';')[0]!;
    const status = async (method: string, url: string) => (await local.inject({ method: method as 'GET', url, headers: { ...host, cookie } })).statusCode;
    const closed = [['GET', '/api/sales'], ['GET', '/api/catalog'], ['GET', '/api/search?q=para'], ['GET', '/api/shift/report'], ['GET', '/api/held'], ['GET', '/api/cash'], ['POST', '/api/printer/test']] as const;
    expect(await status('GET', '/api/sales')).toBe(200);
    clock += 15 * MIN;
    for (const [m, u] of closed) expect(await status(m, u), u).toBe(401);
    expect(await status('GET', '/api/status')).toBe(200);
    expect(await status('POST', '/api/activity')).toBe(200);
    expect(await status('GET', '/api/sales')).toBe(401);
  });
});
