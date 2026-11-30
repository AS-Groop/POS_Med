/**
 * Didox integratsiyasi: dorixona tuguni → markaziy server (hamkorlik tokeni shu yerda) → soxta Didox.
 *
 * Soxta Didox rasmiy hujjatdagi (api-docs.didox.uz, 2026-11-30) yo'llar, sarlavhalar va javob namunalariga ko'ra yozilgan.
 * Bu test HAQIQIY Didox bilan moslikni isbotlamaydi: u bizning zanjirimiz to'g'ri ishlashini, tokenlar to'g'ri joyda
 * turishini va xatolar to'g'ri ko'rsatilishini tekshiradi. Haqiqiy tekshiruv tartibi — docs/DIDOX.md.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { type Hub, buildHub, migrateHub } from '../src/app.ts';

const PARTNER_TOKEN = 'partner-token-0000-test';
const ORG_TIN = '301234567';
const PERSON_PINFL = '31234567890123';
const clock = Date.parse('2026-11-30T05:00:00Z');

/* ------------------------------------------------------------------ soxta Didox */

interface FakeDoc { id: string; doctype: string; status: number; updated: number; json: unknown; partnerTin: string; name: string }
const product = (over: Record<string, unknown> = {}) => ({
  OrdNo: 1, Serial: 'SER-1', BaseSumma: '80000.00', ProfitRate: '25.00', DispenseType: 2, Name: 'Paratsetamol 500 mg №20',
  CatalogCode: '03004002001000000', CatalogName: 'Paratsetamol', Marks: null, Barcode: '', PackageCode: '1500001', PackageName: 'qadoq',
  Count: 10, Summa: '10000.00', DeliverySum: '100000.00', VatRate: '12', VatSum: '12000.00', DeliverySumWithVat: '112000.00', WithoutVat: false, Origin: 2,
  ...over,
});
const invoiceJson = (no: string) => ({
  Version: 1, HasMarking: false, FacturaType: 0, ProductList: { HasMedical: true, Tin: '305555555', HasVat: true, Products: [product()] },
  FacturaId: `SOLIQ-${no}`, FacturaDoc: { FacturaNo: no, FacturaDate: '2026-11-29' }, ContractDoc: { ContractNo: 'D-1', ContractDate: '2026-01-10' },
  SellerTin: '305555555', Seller: { Name: '"GRAND PHARM" MCHJ' }, BuyerTin: ORG_TIN, Buyer: { Name: 'Shifo Farm' },
});

const didox = {
  calls: [] as { method: string; path: string; headers: Record<string, string>; body: any }[],
  tokens: new Map<string, { tin: string; person: boolean }>(),
  docs: new Map<string, FakeDoc>(),
  expireAll() {
    this.tokens.clear();
  },
};
const D1 = '11EFBD20AB80D1B080B2C6808E0C7050';
const D2 = '11EFBD20AB80D1B080B2C6808E0C7051';
const D3 = '11EFBD20AB80D1B080B2C6808E0C7052';
didox.docs.set(D1, { id: D1, doctype: '008', status: 2, updated: 1_000, json: invoiceJson('SF-1'), partnerTin: '305555555', name: 'SF-1' });
didox.docs.set(D2, { id: D2, doctype: '002', status: 2, updated: 1_000, json: invoiceJson('SF-2'), partnerTin: '305555555', name: 'SF-2' });
didox.docs.set(D3, { id: D3, doctype: '041', status: 2, updated: 1_000, json: {}, partnerTin: '305555555', name: 'TTN-1' });

const enc = (s: string) => Buffer.from(s).toString('base64');
const reply = (status: number, body: unknown) => new Response(typeof body === 'string' ? JSON.stringify(body) : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const didoxFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  const method = init?.method ?? 'GET';
  didox.calls.push({ method, path: url.pathname + url.search, headers, body });
  if (url.origin !== 'https://testapi3.didox.uz') return reply(404, 'Not found');
  if (headers['partner-authorization'] !== PARTNER_TOKEN) return reply(401, 'Unauthorized. Invalid partner token');
  const p = url.pathname;
  let m: RegExpMatchArray | null;

  if (p === '/v1/dsvs/timestamp' && method === 'POST') return reply(200, { timeStampTokenB64: enc(`TS:${body.pkcs7}`), success: true, isAttachedPkcs7: true });
  if ((m = p.match(/^\/v1\/auth\/(\d+)\/token\/(ru|uz)$/))) {
    if (body.signature !== enc(`TS:${enc(`SIG:${enc(m[1]!)}`)}`)) return reply(401, 'Unauthorized. Invalid signature');
    const token = `user-${m[1]}-${didox.tokens.size}`;
    didox.tokens.set(token, { tin: m[1]!, person: m[1]!.length === 14 });
    return reply(200, { token, related_companies: null, related_branches: null });
  }
  if ((m = p.match(/^\/v1\/auth\/(\d+)\/password\/(ru|uz)$/))) {
    if (body.password !== 'didox-parol') return reply(422, 'Incorrect login');
    const token = `user-${m[1]}-${didox.tokens.size}`;
    didox.tokens.set(token, { tin: m[1]!, person: m[1]!.length === 14 });
    return reply(200, { token });
  }
  const user = didox.tokens.get(headers['user-key'] ?? '');
  if (!user) return reply(401, headers['user-key'] ? 'Unauthorized. Invalid user key' : 'Unauthorized. No user key passed');
  if ((m = p.match(/^\/v1\/auth\/company\/(\d+)\/login\/(ru|uz)$/))) {
    if (!user.person) return reply(401, 'Failed to login in company. Reason: not a person');
    const token = `company-${m[1]}-${didox.tokens.size}`;
    didox.tokens.set(token, { tin: m[1]!, person: false });
    return reply(200, { token });
  }
  if (user.person) return reply(403, 'Kompaniyaga kirilmagan');

  if (p === '/v2/documents') {
    const types = (url.searchParams.get('doctype') ?? '').split(',');
    if (url.searchParams.get('owner') !== '0' || !url.searchParams.get('page') || !url.searchParams.get('limit')) return reply(422, 'bad params');
    const data = [...didox.docs.values()].filter((d) => !types[0] || types.includes(d.doctype) || d.doctype === '041').map((d) => ({
      doc_id: d.id, name: d.name, doc_date: '2026-11-29', doc_status: d.status, doctype: d.doctype, owner: 0, partnerTin: d.partnerTin, partnerCompany: '"GRAND PHARM" MCHJ', updated_unix: d.updated,
    }));
    return reply(200, { data, total: data.length, next_page_url: null });
  }
  if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})$/)) && method === 'GET') {
    const d = didox.docs.get(m[1]!);
    if (!d) return reply(404, 'Not found');
    return reply(200, { data: { json: d.json, document: { doc_id: d.id, doc_status: d.status }, toSign: enc(`SELLER:${d.id}`), relatedDocuments: [] } });
  }
  if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})\/documentBase64$/))) return reply(200, { data: Buffer.from(`DOC-${m[1]}`).toString('base64') });
  if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})\/tosign$/))) return reply(200, { data: { action: body.action, Notes: body.comment, DocumentId: m[1] } });
  if (p === '/v1/dsvs/signature/join') return reply(200, { pkcs7B64: enc(`JOIN:${body.signature1}+${body.signature2}`) });
  if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})\/sign$/))) {
    const d = didox.docs.get(m[1]!)!;
    if (body.signature !== enc(`JOIN:${enc(`SELLER:${d.id}`)}+${enc(`TS:${enc(`SIG:${enc(`DOC-${d.id}`)}`)}`)}`)) return reply(422, 'Invalid signature');
    d.status = 3;
    d.updated += 1;
    return reply(200, { data: true });
  }
  if ((m = p.match(/^\/v1\/documents\/([0-9A-F]{32})\/reject$/))) {
    const d = didox.docs.get(m[1]!)!;
    d.status = 4;
    d.updated += 1;
    return reply(200, { data: true });
  }
  if ((m = p.match(/^\/v1\/documents\/view\/([0-9A-F]{32})\/pdf\/(ru|uz)$/))) return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200, headers: { 'content-type': 'application/pdf' } });
  return reply(404, 'Not found');
};

/** Brauzerdagi E-IMZO o'rnida: "imzo" — kirish ma'lumotining belgili ko'rinishi. */
const fakeSign = (data64: string) => ({ pkcs7: enc(`SIG:${data64}`), signatureHex: 'ab'.repeat(32) });

/* ------------------------------------------------------------------ muhit */

let hubDb: Db;
let nodeDb: Db;
let hub: Hub;
let node: App;
let opToken = '';
let ownerToken = '';
let clerkToken = '';
const ids: Record<string, string> = {};

const hubFetch: typeof fetch = async (input, init) => {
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
  return { status: res.statusCode, body: parsed };
}
const H = async (method: string, url: string, body?: unknown) => {
  const r = await call(hub, method, url, body, `Bearer ${opToken}`);
  if (r.status >= 300) throw new Error(`HUB ${method} ${url} → ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const n = (method: string, url: string, body?: unknown, token = ownerToken) => call(node, method, url, body, `Bearer ${token}`);
const N = async (method: string, url: string, body?: unknown, token = ownerToken) => {
  const r = await n(method, url, body, token);
  if (r.status >= 300) throw new Error(`NODE ${method} ${url} → ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const b64 = (s: string) => Buffer.from(s).toString('base64');

beforeAll(async () => {
  hubDb = await createPgliteDb();
  await migrateHub(hubDb);
  hub = await buildHub(hubDb, { jwtSecret: 'hub-secret-hub-secret-hub-secret-123456', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, now: () => new Date(clock), didoxFetch });
  nodeDb = await createPgliteDb();
  await migrate(nodeDb);
  node = await buildApp(nodeDb, { jwtSecret: 'node-secret-node-secret-node-secret-1234', secretsKey: 'd'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, licenseMode: 'enforce', now: () => new Date(clock), hubFetch, eimzoApiKeys: [['apteka.lan', 'AB'.repeat(64)]] });

  await call(hub, 'POST', '/setup', { login: 'admin', fullName: 'Aziz', password: 'Operator-parol-1' });
  opToken = (await call(hub, 'POST', '/auth/login', { login: 'admin', password: 'Operator-parol-1' })).body.token;
  const plan = (await H('POST', '/plans', { code: 'standart', name: 'Standart', priceMonth: 100, modules: ['edo'], maxRegisters: 1, maxBranches: 1 })).id;
  const tenant = await H('POST', '/tenants', { name: 'Shifo Farm MChJ', tin: ORG_TIN, planId: plan, trialDays: 14 });
  ids.tenant = tenant.id;
  await call(node, 'POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: ORG_TIN, branchName: 'Markaz', branchAddress: 'Toshkent', ownerLogin: 'egasi', ownerName: 'Vali', ownerPassword: 'Parol-12345' });
  ownerToken = (await call(node, 'POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).body.token;
  const { code } = await H('POST', `/nodes/${tenant.nodeId}/enroll-code`);
  await N('POST', '/node/enroll', { hubUrl: 'http://hub.test', code });
  await N('POST', '/users', { login: 'omborchi', fullName: 'Omborchi', role: 'storekeeper', password: 'Ombor-123456' });
  clerkToken = (await call(node, 'POST', '/auth/login', { login: 'omborchi', password: 'Ombor-123456' })).body.token;
  const { locations } = await N('GET', '/branches');
  for (const l of locations) ids[l.kind] = l.id;
  ids.branch = locations[0].branchId;
  ids.product = (await N('POST', '/products', { tradeName: 'Paratsetamol 500', packSize: 20, mxikCode: '03004002001000000', packageCode: '1500001' })).id;
});
afterAll(async () => {
  await hub.http.close();
  await node.http.close();
  await hubDb.close();
  await nodeDb.close();
});

describe('Didox: tugun → markaziy server → Didox', () => {
  it('markazda token sozlanmaguncha aniq xabar; panel hamkorlik tokenini so\'ramaydi', async () => {
    const conn = await N('GET', '/edo/connection');
    expect(conn).toMatchObject({ hubConnected: true, loggedIn: false });
    expect(conn).not.toHaveProperty('baseUrl');
    expect(conn.eimzoApiKeys.map((k: string[]) => k[0])).toEqual(['localhost', '127.0.0.1', 'apteka.lan']);
    const r = await n('POST', '/edo/login', { method: 'eimzo', tin: ORG_TIN, ...fakeSign(b64(ORG_TIN)) });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('DIDOX_NOT_CONFIGURED');
    expect(didox.calls).toHaveLength(0);
    // Eski yo'l: tugunda hamkorlik tokenini saqlash endi yo'q.
    expect((await n('PUT', '/edo/connection', { provider: 'didox', baseUrl: 'https://testapi3.didox.uz', partnerToken: 'x'.repeat(20) })).status).toBe(404);
  });

  it('operator tokenni kiritadi: u qayta ko\'rsatilmaydi va jurnalga yozilmaydi', async () => {
    await H('PUT', '/didox/settings', { environment: 'test', partnerToken: PARTNER_TOKEN });
    const s = await H('GET', '/didox/settings');
    expect(s).toMatchObject({ environment: 'test', baseUrl: 'https://testapi3.didox.uz', configured: true });
    expect(JSON.stringify(s)).not.toContain(PARTNER_TOKEN);
    expect(JSON.stringify(await H('GET', '/audit'))).not.toContain(PARTNER_TOKEN);
    // Muhitni almashtirish tokenni o'chirmaydi.
    await H('PUT', '/didox/settings', { environment: 'test' });
    expect((await H('GET', '/didox/settings')).configured).toBe(true);
  });

  it('boshqa tashkilot kaliti bilan kirib bo\'lmaydi; noto\'g\'ri imzo — tushunarli xato', async () => {
    const other = await n('POST', '/edo/login', { method: 'eimzo', tin: '309999999', ...fakeSign(b64('309999999')) });
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('TIN_MISMATCH');
    const bad = await n('POST', '/edo/login', { method: 'eimzo', tin: ORG_TIN, ...fakeSign(b64('boshqa')) });
    expect(bad.status).toBe(422); // 401 emas: panel o'z seansini yopib yubormasin
    expect(bad.body.error.code).toBe('DIDOX_LOGIN_FAILED');
    const wrongPass = await n('POST', '/edo/login', { method: 'password', tin: ORG_TIN, password: 'xato' });
    expect(wrongPass.status).toBe(422);
  });

  it('jismoniy shaxs kaliti (JShShIR) bilan kirish → faqat shu dorixona kompaniyasi tokeni', async () => {
    didox.calls.length = 0;
    const r = await N('POST', '/edo/login', { method: 'eimzo', tin: PERSON_PINFL, ...fakeSign(b64(PERSON_PINFL)) });
    expect(r).toMatchObject({ ok: true, tin: ORG_TIN, viaPerson: true });
    expect(didox.calls.map((c) => c.path)).toEqual(['/v1/dsvs/timestamp', `/v1/auth/${PERSON_PINFL}/token/uz`, `/v1/auth/company/${ORG_TIN}/login/uz`]);
    // Hamkorlik tokeni har so'rovda markazdan qo'shiladi.
    expect(didox.calls.every((c) => c.headers['partner-authorization'] === PARTNER_TOKEN)).toBe(true);
    const conn = await N('GET', '/edo/connection');
    expect(conn).toMatchObject({ loggedIn: true, loginTin: ORG_TIN, loginMethod: 'eimzo', loggedInBy: 'Vali' });
    expect(Date.parse(conn.expiresAt) - clock).toBe(350 * 60_000);
  });

  it('kiruvchi hisob-fakturalar olinadi (002 va 008), TTN o\'tkazib yuboriladi, o\'zgarmagani qayta yuklanmaydi', async () => {
    didox.calls.length = 0;
    const first = await N('POST', '/edo/fetch', { from: '2026-11-01', to: '2026-11-30' }, clerkToken);
    expect(first).toEqual({ listed: 3, fetched: 2, unchanged: 0, otherTypes: 1, environment: 'test' });
    const list = didox.calls.find((c) => c.path.startsWith('/v2/documents'))!;
    expect(list.path).toContain('owner=0');
    expect(list.path).toContain('doctype=002%2C008');
    expect(list.headers['user-key']).toMatch(/^company-/);
    const again = await N('POST', '/edo/fetch', { from: '2026-11-01', to: '2026-11-30' }, clerkToken);
    expect(again).toMatchObject({ fetched: 0, unchanged: 2 });

    const { items } = await N('GET', '/edo/documents');
    expect(items.map((d: any) => [d.externalId, d.number, d.status, d.docType]).sort()).toEqual([[D1, 'SF-1', '2', '008'], [D2, 'SF-2', '2', '002']]);
    ids.d1 = items.find((d: any) => d.externalId === D1).id;
    ids.d2 = items.find((d: any) => d.externalId === D2).id;
    const view = await N('GET', `/edo/documents/${ids.d1}`);
    // Didox identifikatori ustuvor (hujjat ichidagi FacturaId emas).
    expect(view).toMatchObject({ externalId: D1, provider: 'didox', didoxStatus: '2', didoxStatusLabel: 'Sizning imzongizni kutmoqda', awaitingOurSignature: true, total: 11_200_000 });
    expect(view.lines[0]).toMatchObject({ matchedBy: 'mxik', packs: 10, purchasePrice: 1_120_000 });
  });

  it('qabul qilish: avval kirim, keyin imzo; imzo zanjiri hujjat tartibida', async () => {
    // Omborchida imzo huquqi yo'q.
    expect((await n('POST', `/edo/documents/${ids.d1}/accept/prepare`, {}, clerkToken)).status).toBe(403);
    const early = await n('POST', `/edo/documents/${ids.d1}/accept/prepare`, {});
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('EDO_RECEIPT_REQUIRED');

    const draft = await N('POST', `/edo/documents/${ids.d1}/create-receipt`, { branchId: ids.branch, locationId: ids.storage, docDate: '2026-11-30' });
    const doc = await N('GET', `/documents/${draft.id}`);
    await N('PUT', `/documents/${draft.id}`, {
      kind: 'receipt', branchId: ids.branch, docDate: '2026-11-30', locationId: ids.storage, partnerId: doc.partnerId, supplierDocNo: doc.supplierDocNo, supplierDocDate: doc.supplierDocDate,
      lines: doc.lines.map((l: any) => ({ productId: l.productId, series: l.series, expiryDate: '2028-06-30', units: l.units, basePrice: l.basePrice, purchasePrice: l.purchasePrice, retailPrice: 70_000, codes: [] })),
    });
    await N('POST', `/documents/${draft.id}/post`);

    const { data64 } = await N('POST', `/edo/documents/${ids.d1}/accept/prepare`, {});
    expect(data64).toBe(b64(`DOC-${D1}`));
    didox.calls.length = 0;
    const done = await N('POST', `/edo/documents/${ids.d1}/accept`, fakeSign(data64));
    expect(done).toEqual({ ok: true, status: '3' });
    expect(didox.calls.map((c) => `${c.method} ${c.path.split('?')[0]}`)).toEqual([
      'POST /v1/dsvs/timestamp', `GET /v1/documents/${D1}`, 'POST /v1/dsvs/signature/join', `POST /v1/documents/${D1}/sign`, `GET /v1/documents/${D1}`,
    ]);
    const view = await N('GET', `/edo/documents/${ids.d1}`);
    expect(view).toMatchObject({ didoxStatus: '3', action: 'accepted', actionBy: 'Vali', awaitingOurSignature: false });
    // Qayta imzolab bo'lmaydi.
    expect((await n('POST', `/edo/documents/${ids.d1}/accept/prepare`, {})).status).toBe(409);
  });

  it('rad etish: sabab bilan, imzolanadigan obyekt base64 qilinadi', async () => {
    expect((await n('POST', `/edo/documents/${ids.d2}/reject/prepare`, { comment: '' })).status).toBe(400);
    const { data64 } = await N('POST', `/edo/documents/${ids.d2}/reject/prepare`, { comment: 'Narx kelishilganidan yuqori' });
    expect(JSON.parse(Buffer.from(data64, 'base64').toString('utf8'))).toEqual({ action: 'reject', Notes: 'Narx kelishilganidan yuqori', DocumentId: D2 });
    const done = await N('POST', `/edo/documents/${ids.d2}/reject`, { comment: 'Narx kelishilganidan yuqori', ...fakeSign(data64) });
    expect(done.status).toBe('4');
    const rejectCall = didox.calls.find((c) => c.path === `/v1/documents/${D2}/reject`)!;
    expect(rejectCall.body).toEqual({ signature: enc(`TS:${enc(`SIG:${data64}`)}`), comment: 'Narx kelishilganidan yuqori' });
    expect((await N('GET', `/edo/documents/${ids.d2}`)).actionComment).toBe('Narx kelishilganidan yuqori');
  });

  it('PDF ko\'rinish; fayldan yuklangan hujjat Didox amallariga tushmaydi', async () => {
    const pdf = await N('GET', `/edo/documents/${ids.d1}/pdf`);
    expect(Buffer.from(pdf.base64, 'base64').toString('latin1')).toBe('%PDF');
    const imported = await N('POST', '/edo/import-json', { raw: invoiceJson('FILE-1') });
    const r = await n('POST', `/edo/documents/${imported.id}/accept/prepare`, {});
    expect(r.body.error.code).toBe('EDO_NOT_DIDOX');
  });

  it('Didox seansi tugasa — qayta kirish so\'raladi va eski token o\'chiriladi', async () => {
    didox.expireAll();
    const r = await n('POST', '/edo/fetch', { from: '2026-11-01', to: '2026-11-30' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('EDO_LOGIN_REQUIRED');
    expect((await N('GET', '/edo/connection')).loggedIn).toBe(false);
    // Parol bilan kirish ham ishlaydi; parol hech qayerda saqlanmaydi.
    await N('POST', '/edo/login', { method: 'password', tin: ORG_TIN, password: 'didox-parol' });
    expect((await N('GET', '/edo/connection')).loginMethod).toBe('password');
    await N('POST', '/edo/logout');
    expect((await N('GET', '/edo/connection')).loggedIn).toBe(false);
  });

  it('maxfiy ma\'lumot: tugunda hamkorlik tokeni yo\'q, markaz jurnalida user-key va parol yo\'q; foydalanish hisoblanadi', async () => {
    const nodeDump = JSON.stringify((await nodeDb.query('select * from edo_connections')).rows) + JSON.stringify((await nodeDb.query('select * from audit_log')).rows);
    expect(nodeDump).not.toContain(PARTNER_TOKEN);
    expect(nodeDump).not.toContain('didox-parol');
    expect(nodeDump).not.toMatch(/company-\d+-\d+/); // seans tokeni faqat shifrlangan
    const hubDump = JSON.stringify((await hubDb.query('select * from hub_audit')).rows) + JSON.stringify((await hubDb.query('select * from didox_usage')).rows);
    expect(hubDump).not.toMatch(/(user|company)-\d+-\d+/);
    expect(hubDump).not.toContain('didox-parol');
    expect(hubDump).not.toContain(enc('SIG:').slice(0, 5));
    const actions = (await hubDb.query<{ action: string }>("select action from hub_audit where entity = 'didox' order by id")).rows.map((r) => r.action);
    expect(actions).toContain('didox_login');
    expect(actions).toContain('didox_sign');
    expect(actions).toContain('didox_reject');
    const s = await H('GET', '/didox/settings');
    expect(s.usage).toHaveLength(1);
    expect(s.usage[0]).toMatchObject({ tenantId: ids.tenant, month: '2026-11' });
    expect(s.usage[0].requests).toBeGreaterThan(10);
    expect(s.usage[0].errors).toBeGreaterThan(0);
  });

  it('obuna to\'xtatilsa markaz ham Didox so\'rovini o\'tkazmaydi; hamkorlik tokeni noto\'g\'ri bo\'lsa — operator xatosi', async () => {
    await H('PUT', '/didox/settings', { environment: 'test', partnerToken: 'yaroqsiz-token-123' });
    const r = await n('POST', '/edo/login', { method: 'password', tin: ORG_TIN, password: 'didox-parol' });
    expect(r.status).toBe(502);
    expect(r.body.error.code).toBe('DIDOX_PARTNER');
    await H('PUT', '/didox/settings', { environment: 'test', partnerToken: PARTNER_TOKEN });

    await H('PATCH', `/tenants/${ids.tenant}`, { status: 'suspended', statusReason: 'Sinov' });
    // Tugun litsenziyasi hali eski (yurak urishi bo'lmagan) — tekshiruvni markaz ushlaydi.
    const blocked = await n('POST', '/edo/login', { method: 'password', tin: ORG_TIN, password: 'didox-parol' });
    expect(blocked.status).toBe(402);
    await H('PATCH', `/tenants/${ids.tenant}`, { status: 'active' });
    expect((await n('POST', '/edo/login', { method: 'password', tin: ORG_TIN, password: 'didox-parol' })).status).toBe(200);
  });
});

describe('Didox namoyish rejimi (markaz ichidagi soxta Didox)', () => {
  it('token kerak emas, tashqariga so\'rov ketmaydi; butun oqim ishlaydi va hujjatlar «demo» deb belgilanadi', async () => {
    await H('PUT', '/didox/settings', { environment: 'demo' });
    const s = await H('GET', '/didox/settings');
    expect(s).toMatchObject({ environment: 'demo', demo: true, configured: true, tokenStored: true });
    didox.calls.length = 0;

    // Haqiqiy kalitning imzosi kelsa ham tekshirilmaydi; shaxsiy kalit → dorixona kompaniyasi.
    const login = await N('POST', '/edo/login', { method: 'eimzo', tin: PERSON_PINFL, ...fakeSign(b64(PERSON_PINFL)) });
    expect(login).toMatchObject({ tin: ORG_TIN, environment: 'demo' });
    expect((await N('GET', '/edo/connection')).environment).toBe('demo');
    const fetched = await N('POST', '/edo/fetch', { from: '2026-01-01', to: '2030-12-31' });
    expect(fetched).toMatchObject({ fetched: 5, otherTypes: 1, environment: 'demo' });

    const demoDocs = (await N('GET', '/edo/documents')).items.filter((d: any) => d.environment === 'demo');
    expect(demoDocs.map((d: any) => d.number).sort()).toEqual(['NAMOYISH-001', 'NAMOYISH-002', 'NAMOYISH-003', 'NAMOYISH-004', 'NAMOYISH-005']);
    const byNo = (no: string) => demoDocs.find((d: any) => d.number === no).id;
    const view = await N('GET', `/edo/documents/${byNo('NAMOYISH-001')}`);
    expect(view).toMatchObject({ environment: 'demo', awaitingOurSignature: true });
    expect(view.lines).toHaveLength(3);

    // Tovarsiz hujjat (xizmat) — kirimsiz qabul qilinadi.
    const service = byNo('NAMOYISH-005');
    const { data64 } = await N('POST', `/edo/documents/${service}/accept/prepare`, { withoutReceipt: true });
    expect(JSON.parse(Buffer.from(data64, 'base64').toString('utf8')).FacturaDoc.FacturaNo).toBe('NAMOYISH-005');
    expect((await N('POST', `/edo/documents/${service}/accept`, { ...fakeSign(data64), withoutReceipt: true })).status).toBe('3');

    const prep = await N('POST', `/edo/documents/${byNo('NAMOYISH-002')}/reject/prepare`, { comment: 'Namoyish: narx xato' });
    expect((await N('POST', `/edo/documents/${byNo('NAMOYISH-002')}/reject`, { comment: 'Namoyish: narx xato', ...fakeSign(prep.data64) })).status).toBe('4');

    const pdf = await N('GET', `/edo/documents/${byNo('NAMOYISH-003')}/pdf`);
    expect(Buffer.from(pdf.base64, 'base64').toString('latin1')).toContain('NAMOYISH - HAQIQIY HUJJAT EMAS');

    // Haqiqiy (soxta test) Didox'ga birorta ham so'rov ketmadi.
    expect(didox.calls).toHaveLength(0);

    // Haqiqiy muhitga qaytish: saqlangan token joyida, namoyish seansi yaroqsiz → qayta kirish so'raladi.
    await H('PUT', '/didox/settings', { environment: 'test' });
    expect((await H('GET', '/didox/settings')).configured).toBe(true);
    const r = await n('POST', '/edo/fetch', { from: '2026-11-01', to: '2026-11-30' });
    expect(r.body.error.code).toBe('EDO_LOGIN_REQUIRED');
  });

  it('namoyish markazi (pnpm demo:hub) sozlanmagan bo\'lsa o\'zi namoyish rejimida; oddiy markaz — yo\'q', async () => {
    const db2 = await createPgliteDb();
    await migrateHub(db2);
    const demoHub = await buildHub(db2, { jwtSecret: 'hub-secret-hub-secret-hub-secret-123456', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, didoxDemoFallback: true });
    await call(demoHub, 'POST', '/setup', { login: 'admin', fullName: 'Aziz', password: 'Operator-parol-1' });
    const token = (await call(demoHub, 'POST', '/auth/login', { login: 'admin', password: 'Operator-parol-1' })).body.token;
    expect((await call(demoHub, 'GET', '/didox/settings', undefined, `Bearer ${token}`)).body).toMatchObject({ environment: 'demo', demo: true, configured: true });
    await demoHub.http.close();
    await db2.close();
  });
});
