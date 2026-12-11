/**
 * Rollar (XAVFSIZLIK.md X3): har bir yo'l haqiqiy so'rov bilan sinaladi. Yangi yo'l avtomatik tushadi —
 * huquqsiz qoldirilsa yoki docs/XAVFSIZLIK-ROLLAR.md yangilanmasa shu yerda to'xtaydi.
 */
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';
import { OPEN_ROUTES, type RouteAccess, type Target, accessMatrix, renderMatrix } from './access-matrix.ts';

const matrix = {} as Record<Target, RouteAccess[]>;
const name = (r: RouteAccess) => `${r.method} ${r.url}`;
const isWrite = (r: RouteAccess) => r.method !== 'GET';
const own = ['POST /auth/logout', 'POST /auth/change-password'];
const allowed = (target: Target, role: string, filter: (r: RouteAccess) => boolean) => matrix[target].filter((r) => filter(r) && r.roles[role] === 'yes').map(name);

beforeAll(async () => {
  matrix.tugun = await accessMatrix('tugun');
  matrix.markaz = await accessMatrix('markaz');
});

describe('rollar jadvali', () => {
  it.each(['tugun', 'markaz'] as const)("%s: ochiq ro'yxatdan boshqa har bir yo'l tokensiz 401", (target) => {
    expect(matrix[target].length).toBeGreaterThan(50);
    const open = matrix[target].filter((r) => r.anonymous !== 401).map(name);
    expect(open.sort()).toEqual(Object.keys(OPEN_ROUTES[target]).sort());
  });

  it("tugun: «faqat ko'ruvchi» hech narsani o'zgartira olmaydi", () => {
    // `/asl/inspect` — o'qish: kod URL da qolmasligi uchun so'rov tanasida yuboriladi.
    expect(allowed('tugun', 'viewer', isWrite).sort()).toEqual([...own, 'POST /asl/inspect'].sort());
  });

  it("tugun: tashkilotni boshqarish (`org.manage`) faqat egasida", () => {
    const ownerOnly = matrix.tugun.filter((r) => r.roles.owner === 'yes' && r.roles.manager === 'no');
    expect(ownerOnly.map(name)).toEqual(expect.arrayContaining([
      'GET /users', 'POST /users', 'PATCH /users/:id', 'GET /registers', 'POST /registers', 'PATCH /registers/:id', 'POST /registers/:id/activation-code',
      'PATCH /org/settings', 'POST /branches', 'POST /locations', 'POST /node/enroll', 'POST /node/sync', 'PUT /asl/connection', 'DELETE /asl/connection',
    ]));
    for (const r of ownerOnly) expect(r.roles, name(r)).toMatchObject({ pharmacist: 'no', storekeeper: 'no', accountant: 'no', viewer: 'no' });
  });

  it("markaz: qo'llab-quvvatlash hisob-kitob va administrator amallarini bajara olmaydi", () => {
    const row = (route: string) => matrix.markaz.find((r) => name(r) === route)!.roles;
    for (const route of ['POST /plans', 'PUT /plans/:id', 'POST /tenants', 'PATCH /tenants/:id', 'POST /tenants/:id/payments']) {
      expect(row(route), route).toEqual({ admin: 'yes', billing: 'yes', support: 'no' });
    }
    for (const route of ['GET /operators', 'POST /operators', 'PATCH /operators/:id', 'GET /audit', 'PUT /didox/settings', 'PUT /telegram/settings']) {
      expect(row(route), route).toEqual({ admin: 'yes', billing: 'no', support: 'no' });
    }
  });

  it('docs/XAVFSIZLIK-ROLLAR.md haqiqiy holatga mos (yangilash: npx tsx scripts/rollar-jadvali.mts)', () => {
    const doc = readFileSync(new URL('../../../docs/XAVFSIZLIK-ROLLAR.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(doc).toBe(renderMatrix(matrix));
  });
});

describe('filial chegarasi', () => {
  let db: Db;
  let http: FastifyInstance;
  let owner = '';
  let clerk = '';
  const id: Record<string, string> = {};
  const call = async (token: string, method: string, url: string, body?: object) => {
    const res = await http.inject({ method: method as 'GET', url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.statusCode, body: res.json() as any };
  };
  const login = async (login: string, password: string) => (await call('', 'POST', '/auth/login', { login, password })).body.token as string;

  beforeAll(async () => {
    db = await createPgliteDb();
    await migrate(db);
    http = (await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'a'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: [] })).http;
    id.a = (await call('', 'POST', '/setup', { orgName: 'Shifo', tin: '301234567', branchName: 'A', branchAddress: 'Toshkent', ownerLogin: 'egasi', ownerName: 'Vali', ownerPassword: 'Parol-12345' })).body.branchId;
    owner = await login('egasi', 'Parol-12345');
    id.b = (await call(owner, 'POST', '/branches', { name: 'B', address: 'Samarqand' })).body.id;
    for (const l of (await call(owner, 'GET', '/branches')).body.locations) id[`${l.branchId === id.a ? 'a' : 'b'}_${l.kind}`] = l.id;
    await call(owner, 'POST', '/users', { login: 'ombor-a', fullName: 'A omborchisi', password: 'Maxsus-7788', role: 'storekeeper', branchId: id.a });
    clerk = await login('ombor-a', 'Maxsus-7788');
    id.product = (await call(owner, 'POST', '/products', { tradeName: 'Paratsetamol', mxikCode: '03004002001000000', packageCode: '1500002', packSize: 1, barcodes: ['4780000000014'] })).body.id;
    id.partner = (await call(owner, 'POST', '/partners', { name: 'Grand Pharm', tin: '305555555' })).body.id;
  });
  afterAll(async () => {
    await http.close();
    await db.close();
  });
  const receipt = (branch: 'a' | 'b') => ({
    kind: 'receipt', branchId: id[branch], docDate: '2026-11-27', locationId: id[`${branch}_sale`], partnerId: id.partner,
    lines: [{ productId: id.product, series: 'S1', expiryDate: '2028-06-01', units: 10, purchasePrice: 3_200_00, retailPrice: 3_500_00 }],
  });

  it("boshqa filial hujjatini ko'rib, tahrirlab, o'tkazib yoki o'z filialiga olib bo'lmaydi", async () => {
    const doc = (await call(owner, 'POST', '/documents', receipt('b'))).body.id;
    expect((await call(clerk, 'GET', `/documents/${doc}`)).status).toBe(403);
    expect((await call(clerk, 'PUT', `/documents/${doc}`, receipt('a'))).status).toBe(403);
    expect((await call(clerk, 'POST', `/documents/${doc}/asl-check`)).status).toBe(403);
    expect((await call(clerk, 'POST', `/documents/${doc}/cancel`)).status).toBe(403);
    expect((await call(clerk, 'POST', `/documents/${doc}/post`)).status).toBe(403);
    expect((await call(owner, 'POST', `/documents/${doc}/post`)).status).toBe(200);
    const batch = (await call(owner, 'GET', '/stock')).body.items[0].batchId;
    expect((await call(owner, 'GET', `/batches/${batch}/movements`)).body.items).toHaveLength(1);
    expect((await call(clerk, 'GET', `/batches/${batch}/movements`)).body.items).toHaveLength(0);
  });

  it("boshqa filial ogohlantirishi yopilmaydi; omborchi savdo raqamlarini ko'rmaydi", async () => {
    const org = (await db.query<{ id: string }>('select id from organizations')).rows[0]!.id;
    const alert = (await db.query<{ id: number }>("insert into alerts (org_id, branch_id, kind, severity, message) values ($1, $2, 'NEGATIVE_STOCK', 'critical', 'sinov') returning id", [org, id.b])).rows[0]!.id;
    const open = async () => (await db.query<{ open: boolean }>('select resolved_at is null as open from alerts where id = $1', [alert])).rows[0]!.open;
    await call(clerk, 'POST', `/alerts/${alert}/resolve`);
    expect(await open()).toBe(true);
    await call(owner, 'POST', `/alerts/${alert}/resolve`);
    expect(await open()).toBe(false);
    expect((await call(clerk, 'GET', '/dashboard')).body.today).toBeNull();
    expect((await call(owner, 'GET', '/dashboard')).body.today).toMatchObject({ sales: 0 });
  });
});
