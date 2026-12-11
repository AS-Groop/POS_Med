/** Xavfsizlik sarlavhalari, CORS va birinchi sozlash (XAVFSIZLIK.md X4, X6, X11) — tugun, markaz va kassa lokal API. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { corsOriginsFromEnv } from '@pos-med/http';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildHub, hubConfigFromEnv, migrateHub } from '../../hub/src/app.ts';
import { serveUi } from '../../hub/src/static.ts';
import { buildLocalApi } from '../../pos/src/core/http.ts';
import { buildApp, configFromEnv } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';
import { servePanel } from '../src/static.ts';

const SECRETS = { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'a'.repeat(64) };
const CONFIG = { ...SECRETS, tokenTtlSeconds: 3600, corsOrigins: [] };
const NODE_SETUP = { orgName: 'Shifo', tin: '301234567', branchName: 'F', branchAddress: 'Toshkent', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' };
const HUB_SETUP = { login: 'egasi', fullName: 'Administrator', password: 'Parol-12345' };

let ui = '';
const dbs: Db[] = [];
const apps: Record<'tugun' | 'markaz' | 'kassa', FastifyInstance> = {} as never;

async function nodeApp(): Promise<FastifyInstance> {
  const db = await createPgliteDb();
  dbs.push(db);
  await migrate(db);
  return (await buildApp(db, CONFIG)).http;
}
async function hubApp(setupToken?: string): Promise<FastifyInstance> {
  const db = await createPgliteDb();
  dbs.push(db);
  await migrateHub(db);
  return (await buildHub(db, { ...CONFIG, setupToken })).http;
}

beforeAll(async () => {
  ui = mkdtempSync(join(tmpdir(), 'posmed-ui-'));
  writeFileSync(join(ui, 'index.html'), '<!doctype html><title>POS Med</title>');
  apps.tugun = await nodeApp();
  await servePanel(apps.tugun, ui);
  apps.markaz = await hubApp();
  await serveUi(apps.markaz, ui);
  apps.kassa = await buildLocalApi({ engine: { hasCashier: () => false } as never, store: {} as never, port: 4310, uiDir: ui });
});
afterAll(async () => {
  for (const app of Object.values(apps)) await app.close();
  for (const db of dbs) await db.close();
  rmSync(ui, { recursive: true, force: true });
});

describe.each(['tugun', 'markaz', 'kassa'] as const)('sarlavhalar: %s', (name) => {
  const get = (url: string, headers: Record<string, string> = {}, remoteAddress = '127.0.0.1') =>
    apps[name].inject({ method: 'GET', url, remoteAddress, headers: { host: '127.0.0.1:4310', ...headers } });

  it('sahifa, API, xato va topilmagan yo\'l javoblarida bor', async () => {
    for (const url of ['/', '/api/auth/me', '/api/yoq-yol', '/yoq-fayl.js']) {
      const { headers } = await get(url);
      const csp = String(headers['content-security-policy']);
      expect(csp, url).toContain("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'");
      expect(csp).toContain("frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
      expect(headers).toMatchObject({ 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
      expect(headers['x-powered-by']).toBeUndefined();
      expect(headers.server).toBeUndefined();
      // E-IMZO ga faqat boshqaruv paneli ulanadi.
      expect(csp.includes('127.0.0.1:64443')).toBe(name === 'tugun');
    }
    expect((await get('/')).statusCode).toBe(200);
    expect((await get('/api/auth/me')).headers['cache-control']).toBe('no-store');
  });

  it('xato javobida stack, yo\'l yoki SQL yo\'q; CORS yopiq', async () => {
    const res = await get('/api/auth/me', { origin: 'https://begona.example' });
    expect(res.statusCode).toBe(401);
    expect(Object.keys(res.json().error)).toEqual(expect.arrayContaining(['code', 'message']));
    expect(res.body).not.toMatch(/node_modules|\.ts|at .*\(/);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('HTTPS (HSTS)', () => {
  it.each(['tugun', 'markaz'] as const)('%s: faqat HTTPS da; proksi sarlavhasiga faqat lokal proksidan ishoniladi', async (name) => {
    const hsts = async (remoteAddress: string, proto?: string) =>
      (await apps[name].inject({ method: 'GET', url: '/health', remoteAddress, headers: proto ? { 'x-forwarded-proto': proto } : {} })).headers['strict-transport-security'];
    expect(await hsts('127.0.0.1')).toBeUndefined();
    expect(await hsts('127.0.0.1', 'https')).toMatch(/max-age=31536000/);
    expect(await hsts('203.0.113.9', 'https')).toBeUndefined();
  });
});

describe('ochiqlik', () => {
  it('/health versiyani aytmaydi', async () => {
    for (const name of ['tugun', 'markaz'] as const) {
      expect(Object.keys((await apps[name].inject({ method: 'GET', url: '/health' })).json()).sort()).toEqual(['ok', 'time']);
    }
  });

  it('CORS_ORIGINS: faqat aniq https:// manba, aks holda server ishga tushmaydi', () => {
    expect(corsOriginsFromEnv(undefined)).toEqual([]);
    expect(corsOriginsFromEnv('')).toEqual([]);
    expect(corsOriginsFromEnv('https://panel.example.uz, https://b.example.uz:8443')).toEqual(['https://panel.example.uz', 'https://b.example.uz:8443']);
    for (const bad of ['*', 'http://panel.example.uz', 'https://*.example.uz', 'https://panel.example.uz/', 'null', 'true', 'https://a.uz,*']) {
      expect(() => corsOriginsFromEnv(bad), bad).toThrow(/CORS_ORIGINS/);
    }
    const env = { JWT_SECRET: SECRETS.jwtSecret, SECRETS_KEY: SECRETS.secretsKey, CORS_ORIGINS: '*' };
    expect(() => configFromEnv(env)).toThrow(/CORS_ORIGINS/);
    expect(() => hubConfigFromEnv(env)).toThrow(/CORS_ORIGINS/);
    expect(hubConfigFromEnv({ ...env, CORS_ORIGINS: '', HUB_SETUP_TOKEN: 'kalit' })).toMatchObject({ corsOrigins: [], setupToken: 'kalit' });
  });
});

describe('birinchi sozlash', () => {
  const setup = async (http: FastifyInstance, payload: object, remoteAddress: string, headers: Record<string, string> = {}) =>
    (await http.inject({ method: 'POST', url: '/setup', payload, remoteAddress, headers })).statusCode;

  it.each([['tugun', NODE_SETUP], ['markaz', HUB_SETUP]] as const)('%s: kalitsiz faqat shu kompyuterdan', async (name, payload) => {
    const http = apps[name];
    expect(await setup(http, payload, '192.168.1.20')).toBe(403);
    expect(await setup(http, payload, '127.0.0.1', { 'x-forwarded-for': '203.0.113.9' })).toBe(403); // teskari proksi orqali
    expect(await setup(http, payload, '::1')).toBe(200);
    expect(await setup(http, payload, '127.0.0.1')).toBe(403); // ikkinchi marta yopiq
  });

  it('kalit berilgan bo\'lsa u lokal so\'rovdan ham talab qilinadi', async () => {
    const hub = await hubApp('sozlash-kaliti');
    expect(await setup(hub, HUB_SETUP, '127.0.0.1')).toBe(403);
    expect(await setup(hub, HUB_SETUP, '203.0.113.9', { 'x-setup-token': 'xato' })).toBe(403);
    expect(await setup(hub, HUB_SETUP, '203.0.113.9', { 'x-setup-token': 'sozlash-kaliti' })).toBe(200);
    await hub.close();
    process.env.SETUP_TOKEN = 'sozlash-kaliti';
    try {
      const node = await nodeApp();
      expect(await setup(node, NODE_SETUP, '127.0.0.1')).toBe(403);
      expect(await setup(node, NODE_SETUP, '192.168.1.20', { 'x-setup-token': 'sozlash-kaliti' })).toBe(200);
      await node.close();
    } finally {
      delete process.env.SETUP_TOKEN;
    }
  });
});
