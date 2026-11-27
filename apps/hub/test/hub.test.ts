/**
 * Markaziy server va dorixona tuguni birga sinaladi: tugunning markazga so'rovlari to'g'ridan-to'g'ri
 * markaziy server ilovasiga yo'naltiriladi; "internet" va vaqt test tomonidan boshqariladi.
 */
import { randomUUID } from 'node:crypto';
import { type PosEvent, type SyncPullResponse, computeReceipt } from '@pos-med/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { type Hub, buildHub, migrateHub } from '../src/app.ts';

const DAY = 86_400_000;
let clock = Date.parse('2026-11-27T05:00:00Z');
let internet = true;
let hubDb: Db;
let nodeDb: Db;
let hub: Hub;
let node: App;
let opToken = '';
let supportToken = '';
let ownerToken = '';
const ids: Record<string, string> = {};

const hubFetch: typeof fetch = async (input, init) => {
  if (!internet) throw new TypeError('fetch failed');
  const url = new URL(String(input));
  const res = await hub.http.inject({ method: (init?.method ?? 'GET') as 'POST', url: url.pathname + url.search, payload: init?.body as string, headers: init?.headers as Record<string, string> });
  return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
};

async function call(app: { http: Hub['http'] }, method: string, url: string, body?: unknown, auth?: string) {
  const res = await app.http.inject({ method: method as 'GET', url, payload: body as object, headers: auth ? { authorization: auth } : {} });
  let parsed: any;
  try {
    parsed = JSON.parse(res.body);
  } catch {
    parsed = res.body;
  }
  return { status: res.statusCode, body: parsed, headers: res.headers };
}
const H = async (method: string, url: string, body?: unknown, token = opToken) => {
  const r = await call(hub, method, url, body, `Bearer ${token}`);
  if (r.status >= 300) throw new Error(`HUB ${method} ${url} → ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const N = async (method: string, url: string, body?: unknown) => {
  const r = await call(node, method, url, body, `Bearer ${ownerToken}`);
  if (r.status >= 300) throw new Error(`NODE ${method} ${url} → ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const nodeStatus = async (method: string, url: string, body?: unknown) => (await call(node, method, url, body, `Bearer ${ownerToken}`)).status;

beforeAll(async () => {
  hubDb = await createPgliteDb();
  await migrateHub(hubDb);
  hub = await buildHub(hubDb, { jwtSecret: 'hub-secret-hub-secret-hub-secret-123456', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, now: () => new Date(clock) });
  nodeDb = await createPgliteDb();
  await migrate(nodeDb);
  node = await buildApp(nodeDb, { jwtSecret: 'node-secret-node-secret-node-secret-1234', secretsKey: 'd'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, licenseMode: 'enforce', now: () => new Date(clock), hubFetch });
});
afterAll(async () => {
  await hub.http.close();
  await node.http.close();
  await hubDb.close();
  await nodeDb.close();
});

describe('markaziy server va tugun', () => {
  it('operator, tarif va dorixona yaratish', async () => {
    await call(hub, 'POST', '/setup', { login: 'admin', fullName: 'Aziz', password: 'Operator-parol-1' });
    expect((await call(hub, 'POST', '/setup', { login: 'x1x', fullName: 'X', password: 'Operator-parol-2' })).status).toBe(403);
    opToken = (await call(hub, 'POST', '/auth/login', { login: 'admin', password: 'Operator-parol-1' })).body.token;
    await H('POST', '/operators', { login: 'yordam', fullName: 'Qo\'llab-quvvatlash', password: 'Yordamchi-parol-1', role: 'support' });
    supportToken = (await call(hub, 'POST', '/auth/login', { login: 'yordam', password: 'Yordamchi-parol-1' })).body.token;

    ids.plan = (await H('POST', '/plans', { code: 'standart', name: 'Standart', priceMonth: 600_000_00, modules: ['edo'], maxRegisters: 1, maxBranches: 1 })).id;
    const tenant = await H('POST', '/tenants', { name: 'Shifo Farm MChJ', tin: '301234567', planId: ids.plan, trialDays: 14 });
    ids.tenant = tenant.id;
    ids.node = tenant.nodeId;
    const detail = await H('GET', `/tenants/${ids.tenant}`);
    expect(detail.license).toMatchObject({ stage: 'active', daysLeft: 15, modules: ['edo'] });
    expect(detail.tenant.paidUntil).toBe('2026-12-11');
    // Qo'llab-quvvatlash xodimi to'lov qayd qila olmaydi.
    expect((await call(hub, 'POST', `/tenants/${ids.tenant}/payments`, { amount: 1, months: 1, method: 'cash' }, `Bearer ${supportToken}`)).status).toBe(403);
  });

  it('ulanmagan tugun faqat ko\'rish rejimida; ulangach to\'liq ishlaydi', async () => {
    await call(node, 'POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: '301234567', branchName: 'Markaz', branchAddress: 'Toshkent', ownerLogin: 'egasi', ownerName: 'Vali', ownerPassword: 'Parol-12345' });
    ownerToken = (await call(node, 'POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).body.token;
    expect((await N('GET', '/auth/me')).license).toMatchObject({ stage: 'suspended', reason: 'NO_LICENSE' });
    expect(await nodeStatus('GET', '/products')).toBe(200);
    expect(await nodeStatus('POST', '/products', { tradeName: 'X' })).toBe(402);

    expect(await nodeStatus('POST', '/node/enroll', { hubUrl: 'http://hub.test', code: 'AAAAAAAA' })).toBe(502);
    const { code } = await H('POST', `/nodes/${ids.node}/enroll-code`, undefined, supportToken);
    internet = false;
    expect(await nodeStatus('POST', '/node/enroll', { hubUrl: 'http://hub.test', code })).toBe(502);
    internet = true;
    const enrolled = await N('POST', '/node/enroll', { hubUrl: 'http://hub.test/', code });
    expect(enrolled).toMatchObject({ tenantName: 'Shifo Farm MChJ', license: { stage: 'active', plan: 'standart' } });
    expect(await nodeStatus('POST', '/node/enroll', { hubUrl: 'http://hub.test', code })).toBe(502); // kod bir martalik

    const { locations } = await N('GET', '/branches');
    for (const l of locations) ids[l.kind] = l.id;
    ids.branch = locations[0].branchId;
    ids.product = (await N('POST', '/products', { tradeName: 'Paratsetamol 500', packSize: 1, mxikCode: '03004002001000000', packageCode: '1' })).id;
    ids.partner = (await N('POST', '/partners', { name: 'Grand Pharm', tin: '305555555' })).id;
    const doc = await N('POST', '/documents', { kind: 'receipt', branchId: ids.branch, docDate: '2026-11-27', locationId: ids.sale, partnerId: ids.partner, lines: [{ productId: ids.product, series: 'S1', expiryDate: '2028-01-01', units: 100, purchasePrice: 3_000_00, retailPrice: 4_000_00 }] });
    await N('POST', `/documents/${doc.id}/post`);
  });

  it('tarif chegaralari: kassa va filial soni, modul', async () => {
    ids.register = (await N('POST', '/registers', { branchId: ids.branch, name: 'Kassa 1', saleLocationId: ids.sale, quarantineLocationId: ids.quarantine })).id;
    const second = await call(node, 'POST', '/registers', { branchId: ids.branch, name: 'Kassa 2', saleLocationId: ids.sale, quarantineLocationId: ids.quarantine }, `Bearer ${ownerToken}`);
    expect(second.status).toBe(402);
    expect(second.body.error.message).toMatch(/kassalar soni 1/);
    expect(await nodeStatus('POST', '/branches', { name: 'Ikkinchi', address: 'Samarqand' })).toBe(402);
    // Tarifda EHF bor, hisobotlar yo'q.
    expect(await nodeStatus('GET', '/edo/documents')).toBe(200);
    expect(await nodeStatus('GET', '/reports/low-stock')).toBe(402);
  });

  let registerAuth = '';
  let saleNumber = 0;
  const sale = (): PosEvent => {
    const line = { productId: ids.product!, batchId: ids.batch!, units: 1, packSize: 1, packPrice: 4_000_00, vatRateBp: 1200 };
    const t = computeReceipt([line]);
    saleNumber += 1;
    const id = randomUUID();
    return { kind: 'sale', id, sale: { id, type: 'sale', shiftId: ids.shift!, cashierId: ids.cashier!, number: saleNumber, createdAt: new Date(clock).toISOString().replace('Z', '+00:00'), lines: [{ id: randomUUID(), ...line, ...t.lines[0]!, markingCodes: [], prescription: null, originalLineId: null }], payments: [{ method: 'cash', amount: t.total }], subtotal: t.subtotal, discountTotal: 0, total: t.total, vatTotal: t.vatTotal, change: 0, originalSaleId: null, fiscal: { mode: 'test', status: 'not_fiscal', notice: 'SINOV' }, offline: false } };
  };

  it('kuzatuv: holat va ma\'lumot nusxasi markazga yetib boradi', async () => {
    const { code } = await N('POST', `/registers/${ids.register}/activation-code`);
    registerAuth = `Register ${(await call(node, 'POST', '/pos/activate', { code })).body.token}`;
    const sync = (await call(node, 'GET', '/pos/sync', undefined, registerAuth)).body as SyncPullResponse;
    expect(sync.config.license).toMatchObject({ stage: 'active', paidUntil: '2026-12-11' });
    ids.batch = sync.batches[0]!.id;
    ids.cashier = sync.cashiers[0]!.id;
    ids.shift = randomUUID();
    await call(node, 'POST', '/pos/push', { events: [{ kind: 'shift_opened', id: randomUUID(), shiftId: ids.shift, cashierId: ids.cashier, at: new Date(clock).toISOString().replace('Z', '+00:00'), openingCash: 0 }, sale()] }, registerAuth);

    // Ulanish paytida fon sikli boshlangan bo'lishi mumkin: avval u tugashini kutamiz.
    expect((await node.uplink.runOnce()).ok).toBe(true);
    expect((await node.uplink.runOnce()).ok).toBe(true);
    expect((await node.uplink.runOnce()).replicated).toBe(0); // o'zgarish yo'q — qayta yuborilmaydi

    const detail = await H('GET', `/tenants/${ids.tenant}`);
    expect(detail.nodes[0]).toMatchObject({ online: true, appVersion: '0.1.0' });
    expect(detail.nodes[0].telemetry).toMatchObject({ counts: { registers: 1, products: 1 }, alerts: { critical: 0 }, licenseStage: 'active' });
    expect(detail.nodes[0].telemetry.registers[0]).toMatchObject({ name: 'Kassa 1', activated: true });

    const tables = (await H('GET', `/tenants/${ids.tenant}/data`)).tables.map((t: any) => t.table);
    expect(tables).toEqual(expect.arrayContaining(['products', 'batches', 'stock_balances', 'documents', 'sales', 'users', 'audit_log']));
    // Ma'lumotni ko'rish uchun sabab majburiy va ko'rish jurnalga yoziladi.
    expect((await call(hub, 'GET', `/tenants/${ids.tenant}/data/users`, undefined, `Bearer ${supportToken}`)).status).toBe(400);
    const users = await H('GET', `/tenants/${ids.tenant}/data/users?reason=${encodeURIComponent('Mijoz murojaati №15')}`, undefined, supportToken);
    expect(users.items[0].data.login).toBe('egasi');
    expect(JSON.stringify(users.items)).not.toMatch(/password_hash|scrypt/); // parol xeshlari yuborilmaydi
    const docs = await H('GET', `/tenants/${ids.tenant}/data/documents?reason=tekshiruv`);
    expect(docs.items[0].data).toMatchObject({ status: 'posted', kind: 'receipt' });
    expect(docs.items[0].data.lines).toHaveLength(1);
    const audit = (await H('GET', '/audit?entity=tenant')).items.filter((a: any) => a.action === 'view_data');
    expect(audit).toHaveLength(2);
    expect(audit.some((a: any) => a.data.reason === 'Mijoz murojaati №15' && a.operatorName === 'Qo\'llab-quvvatlash')).toBe(true);

    // O'zgargan qator qayta yuboriladi.
    await N('PATCH', `/batches/${ids.batch}/price`, { retailPrice: 4_200_00 });
    expect((await node.uplink.runOnce()).replicated).toBeGreaterThan(0);
    const batches = await H('GET', `/tenants/${ids.tenant}/data/batches?reason=tekshiruv`);
    expect(batches.items[0].data.retail_price).toBe(4_200_00);
  });

  it('internet uzilganda tugun ishlayveradi; muddat tugagach bosqichma-bosqich cheklanadi', async () => {
    internet = false;
    expect((await node.uplink.runOnce()).ok).toBe(false);
    clock += 10 * DAY; // 7-dekabr: to'langan muddat ichida, oflayn
    expect((await N('GET', '/auth/me')).license).toMatchObject({ stage: 'active', warning: true });
    expect(await nodeStatus('POST', '/partners', { name: 'Yangi', tin: '306666666' })).toBe(200);

    clock += 6 * DAY; // 13-dekabr: imtiyozli davr
    expect((await N('GET', '/auth/me')).license.stage).toBe('grace');
    const receipt = { kind: 'receipt', branchId: ids.branch, docDate: '2026-12-13', locationId: ids.sale, partnerId: ids.partner, lines: [] };
    expect(await nodeStatus('POST', '/documents', receipt)).toBe(200);

    clock += 5 * DAY; // 18-dekabr: cheklangan — yangi kirim va EHF yopiq, qolgani ishlaydi
    expect((await N('GET', '/auth/me')).license.stage).toBe('restricted');
    expect(await nodeStatus('POST', '/documents', receipt)).toBe(402);
    expect(await nodeStatus('POST', '/edo/import-json', { raw: {} })).toBe(402);
    expect(await nodeStatus('POST', '/documents', { kind: 'write_off', branchId: ids.branch, docDate: '2026-12-18', locationId: ids.sale, reason: 'x', lines: [] })).toBe(200);
    const restricted = (await call(node, 'GET', '/pos/sync', undefined, registerAuth)).body as SyncPullResponse;
    expect(restricted.config.license).toMatchObject({ stage: 'restricted' });

    clock += 10 * DAY; // 28-dekabr: to'xtatilgan
    const me = await N('GET', '/auth/me');
    expect(me.license).toMatchObject({ stage: 'suspended', reason: 'EXPIRED' });
    expect(await nodeStatus('POST', '/partners', { name: 'Yana', tin: '307777777' })).toBe(402);
    // Ko'rish va yuklab olish har doim ochiq.
    expect(await nodeStatus('GET', '/stock')).toBe(200);
    const csv = await call(node, 'GET', '/export/stock.csv', undefined, `Bearer ${ownerToken}`);
    expect(csv.status).toBe(200);
    expect(String(csv.body)).toContain('Paratsetamol 500;S1;2028-01-01');
    expect((await call(node, 'GET', '/export/products.csv', undefined, `Bearer ${ownerToken}`)).status).toBe(200);
    // Kassadan kelgan chek baribir qabul qilinadi (u allaqachon urilgan).
    const push = await call(node, 'POST', '/pos/push', { events: [sale()] }, registerAuth);
    expect(push.body.results[0].status).toBe('accepted');
  });

  it('to\'lov qayd qilingach litsenziya keyingi aloqada yangilanadi', async () => {
    expect((await H('GET', '/overview')).attention.map((t: any) => t.stage)).toEqual(['suspended']);
    const payment = await H('POST', `/tenants/${ids.tenant}/payments`, { amount: 600_000_00, months: 1, method: 'bank', reference: 'P-1' });
    expect(payment).toMatchObject({ periodFrom: '2026-12-28', paidUntil: '2027-01-27' }); // muddat o'tgan: yangi davr bugundan
    expect((await N('GET', '/auth/me')).license.stage).toBe('suspended'); // tugun hali bilmaydi
    internet = true;
    const sync = await N('POST', '/node/sync');
    expect(sync).toMatchObject({ ok: true, license: { stage: 'active', paidUntil: '2027-01-27' } });
    expect(await nodeStatus('POST', '/partners', { name: 'Yana', tin: '307777777' })).toBe(200);
    // Muddat ichida to'lansa, davr joriy muddat oxiridan davom etadi.
    expect((await H('POST', `/tenants/${ids.tenant}/payments`, { amount: 1_200_000_00, months: 2, method: 'bank' })).paidUntil).toBe('2027-03-27');
  });

  it('operator obunani qo\'lda to\'xtatadi va tiklaydi', async () => {
    expect((await call(hub, 'PATCH', `/tenants/${ids.tenant}`, { status: 'suspended' }, `Bearer ${opToken}`)).status).toBe(400); // sabab majburiy
    await H('PATCH', `/tenants/${ids.tenant}`, { status: 'suspended', statusReason: 'Shartnoma buzilgan' });
    expect((await N('POST', '/node/sync')).license).toMatchObject({ stage: 'suspended', reason: 'REVOKED' });
    expect((await N('GET', '/auth/me')).license.message).toContain('Shartnoma buzilgan');
    await H('PATCH', `/tenants/${ids.tenant}`, { status: 'active' });
    expect((await N('POST', '/node/sync')).license.stage).toBe('active');
  });

  it('qalbaki litsenziya va boshqa tashkilot kodi qabul qilinmaydi', async () => {
    const good = await node.license.get('license_token');
    const forged = Buffer.from(JSON.stringify({ v: 1, paidUntil: '2099-01-01', modules: ['edo', 'reports'], revoked: false })).toString('base64url') + '.' + good!.split('.')[1];
    await node.license.set({ license_token: forged });
    expect((await N('GET', '/auth/me')).license).toMatchObject({ stage: 'suspended', reason: 'NO_LICENSE' });
    await node.license.set({ license_token: good });
    expect((await N('GET', '/auth/me')).license.stage).toBe('active');

    // Boshqa dorixonaga berilgan kod bu tugunga (boshqa STIR) to'g'ri kelmaydi.
    const other = await H('POST', '/tenants', { name: 'Boshqa Dorixona', tin: '309999999', planId: ids.plan });
    const { code } = await H('POST', `/nodes/${other.nodeId}/enroll-code`);
    const res = await call(node, 'POST', '/node/enroll', { hubUrl: 'http://hub.test', code }, `Bearer ${ownerToken}`);
    expect(res.status).toBe(502);
    expect(res.body.error.message).toMatch(/boshqa tashkilot/);
    const list = (await H('GET', '/tenants')).items;
    expect(list.find((t: any) => t.tin === '309999999')).toMatchObject({ enrolledCount: 0, stage: 'active' });
    expect((await H('GET', '/overview')).nodes).toMatchObject({ total: 2, neverEnrolled: 1 });
  });
});
