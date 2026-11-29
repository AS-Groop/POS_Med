/**
 * Tugun xavfsizligi: markaziy server bilan faqat HTTPS orqali, kassa xavfsizlik hodisasi ogohlantirishga aylanadi.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';
import type { App } from '../src/http.ts';
import { hubUrlProblem } from '../src/uplink.ts';

let db: Db;
let app: App;
let token = '';

async function call(method: string, url: string, body?: unknown) {
  const res = await app.http.inject({ method: method as 'GET', url, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.json() as any };
}

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  app = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'e'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, requireHubHttps: true });
  await call('POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: '301234567', branchName: 'Markaz', branchAddress: 'Toshkent', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' });
  token = (await call('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).body.token;
});
afterAll(async () => {
  await app.http.close();
  await db.close();
});

describe('tugun xavfsizligi', () => {
  it('markaziy server manzili: faqat https (shu kompyuter bundan mustasno)', () => {
    expect(hubUrlProblem('https://hub.posmed.uz')).toBeNull();
    expect(hubUrlProblem('http://127.0.0.1:3100')).toBeNull();
    expect(hubUrlProblem('http://localhost:3100')).toBeNull();
    expect(hubUrlProblem('http://hub.posmed.uz')).toMatch(/https/);
    expect(hubUrlProblem('ftp://x')).toMatch(/https/);
  });

  it('ishchi rejimda https siz markazga ulanish rad etiladi', async () => {
    const res = await call('POST', '/node/enroll', { hubUrl: 'http://hub.posmed.uz', code: 'AAAAAAAA' });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(res.body)).toMatch(/https/);
  });

  it('kassir paroli kamida 6 belgi, rahbarniki kamida 8 belgi', async () => {
    const branchId = (await call('GET', '/branches')).body.branches?.[0]?.id ?? null;
    expect((await call('POST', '/users', { login: 'qisqa', fullName: 'Qisqa Parol', password: '12345', role: 'pharmacist', branchId })).status).toBe(400);
    expect((await call('POST', '/users', { login: 'rahbar2', fullName: 'Rahbar', password: '1234567', role: 'manager', branchId: null })).status).toBe(400);
    expect((await call('POST', '/users', { login: 'yaxshi', fullName: 'Yaxshi Parol', password: 'kassa-77', role: 'pharmacist', branchId })).status).toBeLessThan(300);
  });
});
