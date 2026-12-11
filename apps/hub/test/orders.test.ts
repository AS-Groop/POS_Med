/**
 * Distribyutorlarga buyurtma: dorixona tuguni → markaziy server → Telegram bot (soxta Telegram API) → javob → tugun.
 *
 * Soxta Telegram Bot API rasmiy hujjatdagi metodlar (getMe, sendMessage, sendDocument, editMessageText, answerCallbackQuery,
 * setWebhook) javob shakliga ko'ra yozilgan. Haqiqiy bot bilan moslik bu testda isbotlanmaydi (docs/BUYURTMA.md, sinov ro'yxati).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { type Hub, buildHub, migrateHub } from '../src/app.ts';
import { loadHubCatalog } from '../src/catalog.ts';
import { readSpreadsheet, writeXlsx } from '../src/xlsx.ts';

const ORG_TIN = '301234567';
const BOT_TOKEN = '123456789:AAEhBP0av18f8m4yPsoKbFbaqOrWRvHMw0x';
const clock = Date.parse('2026-12-01T05:00:00Z');

/** GTIN-14 nazorat raqami bilan. */
function gtin(body13: string): string {
  const digits = body13.split('').map(Number);
  const sum = digits.reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return body13 + String((10 - (sum % 10)) % 10);
}
const G_PARA = gtin('0478000000001');
const G_ANAL = gtin('0478000000002');
const MX_PARA = '03004002001000000';
const MX_ANAL = '03004002002000000';
const MX_NOSHPA = '03004002003000000';
const MX_OLD = '03004002004000000';

/* ------------------------------------------------------------------ soxta Telegram */

const tg = {
  calls: [] as { method: string; body: any }[],
  nextId: 100,
  failNext: '' as string,
  reset() {
    this.calls.length = 0;
  },
};
const telegramFetch: typeof fetch = async (input, init) => {
  const url = String(input);
  const m = url.match(/^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/);
  const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { status: 200 });
  if (!m) return new Response('{}', { status: 404 });
  if (m[1] !== BOT_TOKEN) return new Response(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' }), { status: 401 });
  const method = m[2]!;
  const body = init?.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `<file ${(v as File).name} ${(v as File).size}>`])) : JSON.parse(String(init?.body ?? '{}'));
  tg.calls.push({ method, body });
  if (tg.failNext === method) {
    tg.failNext = '';
    return new Response(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }), { status: 403 });
  }
  if (method === 'getMe') return ok({ id: 123456789, is_bot: true, username: 'posmed_buyurtma_bot' });
  if (method === 'sendMessage' || method === 'sendDocument') return ok({ message_id: tg.nextId++ });
  return ok(true);
};

/* ------------------------------------------------------------------ muhit */

let hubDb: Db;
let nodeDb: Db;
let hub: Hub;
let node: App;
let opToken = '';
let ownerToken = '';
let pharmToken = '';
const ids: Record<string, string> = {};

const hubFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const res = await hub.http.inject({ method: (init?.method ?? 'GET') as 'POST', url: url.pathname + url.search, payload: init?.body as string, headers: init?.headers as Record<string, string> });
  return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
};
async function call(app: { http: Hub['http'] }, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.http.inject({ method: method as 'GET', url, payload: body as object, headers });
  let parsed: any;
  try {
    parsed = JSON.parse(res.body);
  } catch {
    parsed = res.body;
  }
  return { status: res.statusCode, body: parsed, raw: res.rawPayload };
}
const h = (method: string, url: string, body?: unknown) => call(hub, method, url, body, { authorization: `Bearer ${opToken}` });
const H = async (method: string, url: string, body?: unknown) => {
  const r = await h(method, url, body);
  if (r.status >= 300) throw new Error(`HUB ${method} ${url} → ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const n = (method: string, url: string, body?: unknown, token = ownerToken) => call(node, method, url, body, { authorization: `Bearer ${token}` });
const N = async (method: string, url: string, body?: unknown, token = ownerToken) => {
  const r = await n(method, url, body, token);
  if (r.status >= 300) throw new Error(`NODE ${method} ${url} → ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
/** Telegram'dan kelgandek yangilanish (polling o'rniga to'g'ridan-to'g'ri). */
const update = (u: object) => hub.telegram.handleUpdate({ update_id: 1, ...u } as never);

function catalogDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'hub-catalog-'));
  const row = (mxik: string, name: string, maker: string, g: string, extra: object = {}) => ({ mxik, name, maker, form: 'tabletka', inn: '', gtin: g, pack: 20, rx: '', annulled: false, regName: '', regInn: '', regMaker: '', ...extra });
  const rows = [
    row(MX_PARA, 'Paratsetamol', 'Nika Pharm', G_PARA),
    row(MX_ANAL, 'Analgin', 'Borisov', G_ANAL),
    row(MX_NOSHPA, 'No-shpa', 'Sanofi', ''),
    row(MX_OLD, 'Eskidori', 'Eski Farm', '', { annulled: true }),
  ];
  writeFileSync(join(dir, 'drug-catalog.jsonl.gz'), gzipSync(rows.map((r) => JSON.stringify(r)).join('\n') + '\n'));
  writeFileSync(join(dir, 'drug-catalog.meta.json'), JSON.stringify({ version: 'test-1', rows: rows.length }));
  return dir;
}

/** «GRAND PHARM» prays-listi: odatdagi 1C eksporti ko'rinishida (sarlavhadan oldin sarlavha matni, bo'lim qatori). */
function grandPriceXlsx(paraPrice: number | string = 12500.5): Buffer {
  return writeXlsx([
    ['"GRAND PHARM" MChJ prays-listi', null, null, null, null, null],
    ['01.12.2026 holatiga'],
    [],
    ['Код', 'Наименование', 'Производитель', 'Штрих-код', 'Цена', 'Срок годности', 'Остаток'],
    ['ANALJEZIKLAR'],
    ['A-001', 'Paratsetamol 500mg №20', 'Nika Pharm', G_PARA, paraPrice, '31.03.2028', '1 200'],
    ['A-002', 'Анальгин 500мг №10', 'Borisov', G_ANAL, '8 900,00', '12.2027', 40],
    ['A-003', 'Но-шпа 40мг №24', 'Sanofi', '', 45_000, '', '>100'],
    ['A-004', 'Noma\'lum dori', 'X', '', 'kelishilgan', '', ''],
  ]);
}

beforeAll(async () => {
  hubDb = await createPgliteDb();
  await migrateHub(hubDb);
  await loadHubCatalog(hubDb, catalogDir());
  hub = await buildHub(hubDb, { jwtSecret: 'hub-secret-hub-secret-hub-secret-123456', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, now: () => new Date(clock), telegramFetch, publicUrl: 'https://hub.example.uz' });
  nodeDb = await createPgliteDb();
  await migrate(nodeDb);
  node = await buildApp(nodeDb, { jwtSecret: 'node-secret-node-secret-node-secret-1234', secretsKey: 'd'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, licenseMode: 'enforce', now: () => new Date(clock), hubFetch });

  await call(hub, 'POST', '/setup', { login: 'admin', fullName: 'Aziz', password: 'Operator-parol-1' });
  opToken = (await call(hub, 'POST', '/auth/login', { login: 'admin', password: 'Operator-parol-1' })).body.token;
  ids.plan = (await H('POST', '/plans', { code: 'standart', name: 'Standart', priceMonth: 100, modules: ['orders'], maxRegisters: 1, maxBranches: 1 })).id;
  const tenant = await H('POST', '/tenants', { name: 'Shifo Farm MChJ', tin: ORG_TIN, planId: ids.plan, trialDays: 14 });
  ids.tenant = tenant.id;
  await call(node, 'POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: ORG_TIN, branchName: 'Markaz', branchAddress: 'Toshkent, Chilonzor 5', ownerLogin: 'egasi', ownerName: 'Vali', ownerPassword: 'Parol-12345' });
  ownerToken = (await call(node, 'POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).body.token;
  const { code } = await H('POST', `/nodes/${tenant.nodeId}/enroll-code`);
  await N('POST', '/node/enroll', { hubUrl: 'http://hub.test', code });
  await N('POST', '/users', { login: 'kassir', fullName: 'Kassir', role: 'pharmacist', password: 'Kassir-12345' });
  pharmToken = (await call(node, 'POST', '/auth/login', { login: 'kassir', password: 'Kassir-12345' })).body.token;
  const { locations } = await N('GET', '/branches');
  for (const l of locations) ids[l.kind] = l.id;
  ids.branch = locations[0].branchId;
  ids.productPara = (await N('POST', '/products', { tradeName: 'Paratsetamol 500', packSize: 20, mxikCode: MX_PARA, minStockUnits: 200 })).id;
  ids.productAnal = (await N('POST', '/products', { tradeName: 'Analgin', packSize: 10, minStockUnits: 0, barcodes: [G_ANAL] })).id;
});
afterAll(async () => {
  await hub.http.close();
  await node.http.close();
  await hubDb.close();
  await nodeDb.close();
});

describe('Jadval fayli (kutubxonasiz .xlsx / .csv)', () => {
  it('.xlsx yozib o\'qiladi: matn, kirill, son', () => {
    const rows = readSpreadsheet(writeXlsx([['Наименование', 'Цена'], ['Анальгин «A&B» <test>', 8900.5], [null, 3]]));
    expect(rows).toEqual([['Наименование', 'Цена'], ['Анальгин «A&B» <test>', '8900.5'], ['', '3']]);
  });

  it('CSV: Windows-1251 va «;» ajratuvchi, qo\'shtirnoq ichidagi ajratuvchi', () => {
    const cp1251 = Buffer.from([0xcd, 0xe0, 0xe8, 0xec, 0xe5, 0xed, 0xee, 0xe2, 0xe0, 0xed, 0xe8, 0xe5, 0x3b, 0xd6, 0xe5, 0xed, 0xe0, 0x0d, 0x0a]); // Наименование;Цена
    const text = Buffer.concat([cp1251, Buffer.from('"Paratsetamol; 500";12 500,50\r\n', 'latin1')]);
    expect(readSpreadsheet(text)).toEqual([['Наименование', 'Цена'], ['Paratsetamol; 500', '12 500,50']]);
  });

  it('eski .xls va boshqa ikkilik fayllar — tushunarli xato', () => {
    expect(() => readSpreadsheet(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]))).toThrow(/\.xls/);
    expect(() => readSpreadsheet(Buffer.from([0x50, 0x4b, 3, 4, 0, 0]))).toThrow();
  });
});

describe('Prays-list: yuklash va ma\'lumotnomaga bog\'lash', () => {
  it('distribyutor yaratiladi; prays ustunlari avtomatik taklif qilinadi', async () => {
    ids.grand = (await H('POST', '/distributors', { name: '"GRAND PHARM" MChJ', tin: '305555555', phone: '+998901234567', minOrderAmount: 100_000_00 })).id;
    const p = await H('POST', `/distributors/${ids.grand}/price-lists/preview`, { fileBase64: b64(grandPriceXlsx()) });
    expect(p.mapping).toEqual({ headerRow: 3, columns: { code: 0, name: 1, manufacturer: 2, gtin: 3, price: 4, expiry: 5, stock: 6 } });
    expect(p.sample[0]).toMatchObject({ code: 'A-001', name: 'Paratsetamol 500mg №20', price: 1_250_050, gtin: G_PARA, expiry: '2028-03-31', stock: 1200 });
    expect(p.sample[1]).toMatchObject({ price: 890_000, expiry: '2027-12-31', stock: 40 });
    expect(p.sample[2]).toMatchObject({ stock: 100, gtin: null });
    expect(p.sampleErrors).toEqual([{ row: 9, message: expect.stringContaining('Narx noto\'g\'ri') }]);
  });

  it('import: shtrix-kod bo\'yicha bog\'lanadi; bog\'lanmagan qatorni operator bog\'laydi va u eslab qolinadi', async () => {
    const preview = await H('POST', `/distributors/${ids.grand}/price-lists/preview`, { fileBase64: b64(grandPriceXlsx()) });
    const r = await H('POST', `/distributors/${ids.grand}/price-lists`, { fileBase64: b64(grandPriceXlsx()), fileName: 'grand.xlsx', mapping: preview.mapping });
    expect(r).toMatchObject({ rows: 3, matched: 2, skipped: 1 });
    const unmatched = await H('GET', `/price-lists/${r.id}/items?filter=unmatched`);
    expect(unmatched.items.map((i: any) => i.name)).toEqual(['Но-шпа 40мг №24']);
    const cand = await H('GET', `/price-items/${unmatched.items[0].id}/candidates`);
    expect(cand.items[0].mxikCode).toBe(MX_NOSHPA); // kirill nom lotin ma'lumotnomada topiladi
    await H('POST', `/price-items/${unmatched.items[0].id}/link`, { mxikCode: MX_NOSHPA });
    // Ertangi prays: o'sha kod avtomatik bog'lanadi; eski prays tarixga o'tadi.
    const r2 = await H('POST', `/distributors/${ids.grand}/price-lists`, { fileBase64: b64(grandPriceXlsx(12000)), fileName: 'grand-2.xlsx', mapping: preview.mapping });
    expect(r2).toMatchObject({ rows: 3, matched: 3 });
    const d = await H('GET', `/distributors/${ids.grand}`);
    expect(d.priceLists.map((p: any) => p.current)).toEqual([true, false]);
    expect(d.distributor.priceMapping).toEqual(preview.mapping);
  });

  it('ikkinchi distribyutor (faqat o\'z mijozlariga ko\'rinadi) va CSV prays', async () => {
    ids.oson = (await H('POST', '/distributors', { name: 'Oson Farm', tin: '306666666', visibility: 'clients' })).id;
    const csv = Buffer.from(`Nomi;Narx;Shtrix-kod\nParatsetamol 500 mg N20;11 900;${G_PARA}\nEskidori 5mg;5000;\n`, 'utf8');
    const p = await H('POST', `/distributors/${ids.oson}/price-lists/preview`, { fileBase64: b64(csv) });
    const r = await H('POST', `/distributors/${ids.oson}/price-lists`, { fileBase64: b64(csv), fileName: 'oson.csv', mapping: p.mapping });
    expect(r).toMatchObject({ rows: 2, matched: 1 });
    const items = (await H('GET', `/price-lists/${r.id}/items?filter=unmatched`)).items;
    await H('POST', `/price-items/${items[0].id}/link`, { mxikCode: MX_OLD });
  });
});

describe('Dorixona: narxlarni taqqoslash va buyurtma', () => {
  it('tarifda «orders» moduli bo\'lmasa — yopiq (tugunda ham, markazda ham)', async () => {
    await H('PUT', `/plans/${ids.plan}`, { code: 'standart', name: 'Standart', priceMonth: 100, modules: [], maxRegisters: 1, maxBranches: 1, active: true });
    const r = await call(hub, 'POST', '/node/orders/distributors', {}, { authorization: 'Node xato' });
    expect(r.status).toBe(401);
    const denied = await n('GET', '/orders/distributors');
    expect(denied.status).toBe(402);
    await H('PUT', `/plans/${ids.plan}`, { code: 'standart', name: 'Standart', priceMonth: 100, modules: ['orders'], maxRegisters: 1, maxBranches: 1, active: true });
  });

  it('kassir (provizor) buyurtma bo\'limiga kira olmaydi', async () => {
    expect((await n('GET', '/orders', undefined, pharmToken)).status).toBe(403);
  });

  it('distribyutorlar: «faqat mijozlar» rejimidagisi ko\'rinmaydi, mijoz qilinsa ko\'rinadi', async () => {
    let list = await N('GET', '/orders/distributors');
    expect(list.items.map((d: any) => d.name)).toEqual(['"GRAND PHARM" MChJ']);
    await H('PUT', `/distributors/${ids.oson}/clients`, { tenantIds: [ids.tenant] });
    list = await N('GET', '/orders/distributors');
    expect(list.items.map((d: any) => d.name)).toEqual(['"GRAND PHARM" MChJ', 'Oson Farm']);
    expect(list.items[0]).toMatchObject({ minOrderAmount: 100_000_00, reachable: false, priceRows: 3 });
  });

  it('tovarlar bo\'yicha takliflar: MXIK va shtrix-kod orqali, kartochkaga bog\'langan', async () => {
    const r = await N('POST', '/orders/offers', { productIds: [ids.productPara, ids.productAnal] });
    const para = r.items.filter((o: any) => o.productId === ids.productPara).map((o: any) => [o.distributorName, o.price]);
    expect(para).toEqual([['Oson Farm', 1_190_000], ['"GRAND PHARM" MChJ', 1_200_000]]);
    expect(r.items.find((o: any) => o.productId === ids.productAnal)).toMatchObject({ distributorName: '"GRAND PHARM" MChJ', price: 890_000, stock: 40 });
    const s = await N('POST', '/orders/offers', { q: 'но-шпа' });
    expect(s.items).toHaveLength(1);
    expect(s.items[0]).toMatchObject({ mxikCode: MX_NOSHPA, productId: null, price: 4_500_000 });
  });

  it("barcha prayslar: bitta dori — bitta qator (eng arzon/qimmat), dorixonada yo'qlari ham; nom va skaner bilan qidiruv", async () => {
    const all = await N('POST', '/orders/catalog', { branchId: ids.branch });
    const para = all.groups.find((g: any) => g.mxikCode === MX_PARA);
    expect(para).toMatchObject({ offers: 2, minPrice: 1_190_000, maxPrice: 1_200_000, productId: ids.productPara, product: { tradeName: 'Paratsetamol 500', stockUnits: 0 } });
    expect(para.items.map((o: any) => o.distributorName)).toEqual(['Oson Farm', '"GRAND PHARM" MChJ']);
    // Dorixonada kartochkasi yo'q dori ham ko'rinadi.
    expect(all.groups.find((g: any) => g.mxikCode === MX_NOSHPA)).toMatchObject({ productId: null, product: null });
    expect(all.total).toBe(all.groups.length);
    // Skaner: markirovka kodi (DataMatrix) yoki shtrix-kod — GTIN bo'yicha.
    const scan = await N('POST', '/orders/catalog', { branchId: ids.branch, q: `01${G_ANAL}21ABC123` });
    expect(scan).toMatchObject({ scannedGtin: G_ANAL, total: 1 });
    expect(scan.groups[0].items[0]).toMatchObject({ distributorName: '"GRAND PHARM" MChJ', productId: ids.productAnal });
    expect((await N('POST', '/orders/catalog', { branchId: ids.branch, q: G_ANAL.slice(1) })).total).toBe(1);
    expect((await N('POST', '/orders/catalog', { branchId: ids.branch, q: 'но-шпа' })).groups.map((g: any) => g.name)).toEqual(['Но-шпа 40мг №24']);
  });

  it('buyurtma taklifi: minimal qoldiq va yo\'ldagi buyurtma hisobga olinadi', async () => {
    const r = await N('GET', `/orders/needs?branchId=${ids.branch}`);
    expect(r.items.find((i: any) => i.productId === ids.productPara)).toMatchObject({ stockUnits: 0, minStockUnits: 200, suggestedPacks: 10 });
  });

  it('qoralama → yuborish: minimal summa, bekor qilingan guvohnoma tekshiriladi; Telegram bog\'lanmagan bo\'lsa ham buyurtma saqlanadi', async () => {
    const offers = (await N('POST', '/orders/offers', { productIds: [ids.productPara, ids.productAnal] })).items;
    const grandPara = offers.find((o: any) => o.distributorId === ids.grand && o.productId === ids.productPara);
    const line = (o: any, qty: number) => ({ priceItemId: o.priceItemId, productId: o.productId, mxikCode: o.mxikCode, gtin: o.gtin, code: o.code, name: o.name, manufacturer: o.manufacturer, qty, price: o.price, expiry: o.expiry });
    const small = await N('POST', '/orders', { branchId: ids.branch, distributorId: ids.grand, distributorName: '"GRAND PHARM" MChJ', distributorTin: '305555555', lines: [line(grandPara, 2)] });
    const denied = await n('POST', `/orders/${small.id}/send`);
    expect(denied.status).toBe(422);
    expect(denied.body.error.code).toBe('MIN_ORDER');
    expect((await N('GET', `/orders/${small.id}`)).order).toMatchObject({ status: 'draft', sendError: expect.stringContaining('minimal') });

    await N('PUT', `/orders/${small.id}`, { comment: 'Ertaga ertalab olib keling', lines: [line(grandPara, 10)] });
    const sent = await N('POST', `/orders/${small.id}/send`);
    expect(sent).toMatchObject({ ok: true, status: 'sent', reachable: false });
    ids.order1 = small.id;
    // Takroriy yuborish — markazda bitta buyurtma.
    expect((await hubDb.query('select count(*)::int as n from orders')).rows[0]).toEqual({ n: 1 });

    // Bekor qilingan guvohnomali dori (markaz ma'lumotnomasi bo'yicha) buyurtma qilinmaydi.
    const old = (await N('POST', '/orders/offers', { q: 'eskidori' })).items[0];
    expect(old.annulled).toBe(true);
    const bad = await N('POST', '/orders', { branchId: ids.branch, distributorId: ids.oson, distributorName: 'Oson Farm', lines: [line(old, 1)] });
    const r = await n('POST', `/orders/${bad.id}/send`);
    expect(r.body.error.code).toBe('REG_ANNULLED');
  });

  it("defektura: kassada «So'raldi» tugmasi → buyurtma taklifida (kartochkali va kartochkasiz)", async () => {
    const reg = (await N('POST', '/registers', { branchId: ids.branch, name: 'Kassa 1', saleLocationId: ids.sale, quarantineLocationId: ids.quarantine })).id;
    const { code } = await N('POST', `/registers/${reg}/activation-code`);
    const token = (await call(node, 'POST', '/pos/activate', { code })).body.token;
    const ev = (o: object) => ({ kind: 'defectura', id: crypto.randomUUID(), at: new Date(clock - 3_600_000).toISOString(), cashierId: crypto.randomUUID(), productId: null, mxikCode: null, ...o });
    const pushed = await call(node, 'POST', '/pos/push', { events: [ev({ productId: ids.productAnal, name: 'Analgin' }), ev({ productId: ids.productAnal, name: 'Analgin' }), ev({ name: 'Vitamin B12 ampula' }), ev({ productId: crypto.randomUUID(), name: 'Begona' })] }, { authorization: `Register ${token}` });
    expect(pushed.body.results.map((r: any) => r.status)).toEqual(['accepted', 'accepted', 'accepted', 'accepted']);
    const r = await N('GET', `/orders/needs?branchId=${ids.branch}`);
    expect(r.items.find((i: any) => i.productId === ids.productAnal)).toMatchObject({ askedCount: 2, suggestedPacks: 2 });
    // Boshqa tashkilot (yoki yo'q) kartochka id si qabul qilinmaydi — nom bilan qoladi.
    expect(r.requested.map((x: any) => [x.name, x.count]).sort()).toEqual([['Begona', 1], ['Vitamin B12 ampula', 1]]);
  });

  it('prays yangilansa eski narxdagi qoralama yuborilmaydi', async () => {
    const offer = (await N('POST', '/orders/offers', { productIds: [ids.productAnal] })).items[0];
    const draft = await N('POST', '/orders', { branchId: ids.branch, distributorId: ids.grand, distributorName: 'GRAND', lines: [{ priceItemId: offer.priceItemId, productId: ids.productAnal, name: offer.name, qty: 20, price: offer.price }] });
    const preview = await H('POST', `/distributors/${ids.grand}/price-lists/preview`, { fileBase64: b64(grandPriceXlsx(12000)) });
    await H('POST', `/distributors/${ids.grand}/price-lists`, { fileBase64: b64(grandPriceXlsx(12000)), mapping: preview.mapping });
    const r = await n('POST', `/orders/${draft.id}/send`);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('PRICE_LIST_CHANGED');
    await N('DELETE', `/orders/${draft.id}`);
  });
});

describe('Telegram bot (namoyish rejimi): butun zanjir tokensiz', () => {
  it('xodim bir martalik havola bilan bog\'lanadi; eski buyurtmani operator qayta yuboradi', async () => {
    ids.contact = (await H('POST', `/distributors/${ids.grand}/contacts`, { fullName: 'Sardor Menejer', phone: '+998901112233' })).id;
    const link = await H('POST', `/contacts/${ids.contact}/link-code`);
    expect(link).toMatchObject({ demo: true, url: null });
    expect(JSON.stringify(await H('GET', '/audit'))).not.toContain(link.code);
    const started = await H('POST', '/telegram/demo/message', { text: `/start ${link.code}`, name: 'Sardor' });
    // Havola bir martalik.
    await H('POST', '/telegram/demo/message', { text: `/start ${link.code}` });
    const feed = (await H('GET', '/telegram/messages')).items;
    expect(feed.find((m: any) => m.chatId === String(started.chatId) && m.kind === 'reply').text).toContain('Ulandi');
    expect(feed[0].text).toContain('eskirgan yoki noto\'g\'ri');
    expect(JSON.stringify(feed)).not.toContain(link.code);

    await H('POST', `/orders/${(await hubDb.query<{ id: string }>('select id from orders')).rows[0]!.id}/resend`);
    const order = (await H('GET', '/telegram/messages')).items.find((m: any) => m.kind === 'order');
    expect(order).toMatchObject({ status: 'sent', demo: true, contactName: 'Sardor Menejer' });
    expect(order.text).toContain('Buyurtma № B-00001');
    expect(order.text).toContain('Shifo Farm MChJ');
    expect(order.buttons[0].map((b: any) => b.text)).toEqual(['✅ Qabul qilish', '❌ Rad etish']);
    ids.demoMsg = order.id;
  });

  it('menejer «Qabul qilish» ni bosadi → tugunda holat yangilanadi; izoh dorixonaga yetadi', async () => {
    const order = (await H('GET', '/telegram/messages')).items.find((m: any) => m.id === ids.demoMsg);
    await H('POST', '/telegram/demo/press', { messageId: ids.demoMsg, data: order.buttons[0][0].data });
    const after = (await H('GET', '/telegram/messages')).items.find((m: any) => m.id === ids.demoMsg);
    expect(after.text).toContain('Qabul qilindi: Sardor Menejer');
    expect(after.buttons[0].map((b: any) => b.text)).toEqual(['🚚 Jo\'natildi', '❌ Rad etish']);
    // Eskirgan tugmani qayta bosib bo'lmaydi.
    expect((await h('POST', '/telegram/demo/press', { messageId: ids.demoMsg, data: order.buttons[0][0].data })).status).toBe(409);
    await H('POST', '/telegram/demo/message', { replyTo: ids.demoMsg, text: 'Soat 10:00 da yetkazamiz' });

    expect(await N('POST', '/orders/refresh')).toEqual({ updated: 1 });
    const o = (await N('GET', `/orders/${ids.order1}`)).order;
    expect(o).toMatchObject({ status: 'accepted', responseComment: 'Soat 10:00 da yetkazamiz', respondedBy: 'Sardor Menejer' });
    // Qabul qilingan buyurtmani dorixona o'zi bekor qila olmaydi.
    expect((await n('POST', `/orders/${ids.order1}/cancel`, {})).body.error.code).toBe('ORDER_STATE');
  });

  it('kelgan tovar: buyurtmadan kirim qoralamasi; kirim o\'tkazilgach markazga «qabul qilib olindi»', async () => {
    const draft = await N('POST', `/orders/${ids.order1}/create-receipt`, { locationId: ids.storage ?? ids.sale, docDate: '2026-12-01' });
    const doc = await N('GET', `/documents/${draft.id}`);
    expect(doc.lines[0]).toMatchObject({ productId: ids.productPara, units: 200, purchasePrice: 1_200_000, expiryDate: '2028-03-31' });
    expect((await n('POST', `/orders/${ids.order1}/create-receipt`, { locationId: ids.sale, docDate: '2026-12-01' })).body.error.code).toBe('ORDER_ALREADY_RECEIVED');
    await N('PUT', `/documents/${draft.id}`, { ...doc, kind: 'receipt', branchId: ids.branch, partnerId: doc.partnerId, lines: doc.lines.map((l: any) => ({ productId: l.productId, units: l.units, series: 'S-1', expiryDate: '2028-03-31', purchasePrice: l.purchasePrice, retailPrice: 1_400_000 })) }).catch(() => undefined);
    await nodeDb.query("update documents set status = 'posted' where id = $1", [draft.id]); // o'tkazish oqimi documents testlarida
    await N('POST', '/orders/refresh');
    expect((await N('GET', `/orders/${ids.order1}`)).order.status).toBe('received');
    const hubOrder = (await hubDb.query<{ status: string }>('select status from orders')).rows[0]!;
    expect(hubOrder.status).toBe('received');
  });

  it('boshqa chatdan tugma bosilsa yoki begona buyurtmaga javob yozilsa — rad etiladi', async () => {
    const orderId = (await hubDb.query<{ id: string }>('select id from orders')).rows[0]!.id;
    await update({ callback_query: { id: 'x', from: { id: 777, first_name: 'Begona' }, data: `o:reject:${orderId}`, message: { message_id: 1, chat: { id: 777 } } } });
    const last = (await H('GET', '/telegram/messages')).items.find((m: any) => m.kind === 'callback');
    expect(last.text).toContain('javob bera olmaysiz');
    expect((await hubDb.query<{ status: string }>('select status from orders')).rows[0]!.status).toBe('received');
  });
});

describe('Telegram bot (ishchi rejim, soxta Bot API)', () => {
  it('token tekshiriladi, saqlanadi va hech qayerda qaytarilmaydi; webhook sir bilan', async () => {
    const bad = await h('PUT', '/telegram/settings', { mode: 'live', botToken: '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', delivery: 'polling' });
    expect(bad.status).toBe(422);
    tg.reset();
    await H('PUT', '/telegram/settings', { mode: 'live', botToken: BOT_TOKEN, delivery: 'webhook' });
    expect(tg.calls.map((c) => c.method)).toEqual(['getMe', 'setWebhook']);
    expect(tg.calls[1]!.body).toMatchObject({ url: 'https://hub.example.uz/api/telegram/webhook' });
    const secret = tg.calls[1]!.body.secret_token as string;
    expect(secret.length).toBeGreaterThan(20);
    const s = await H('GET', '/telegram/settings');
    expect(s).toMatchObject({ mode: 'live', botUsername: 'posmed_buyurtma_bot', tokenStored: true });
    expect(JSON.stringify(s) + JSON.stringify(await H('GET', '/audit'))).not.toContain(BOT_TOKEN.split(':')[1]);

    // Webhook: sirsiz — 403, sir bilan — qabul.
    expect((await call(hub, 'POST', '/telegram/webhook', { update_id: 5, message: { message_id: 1, chat: { id: 1 }, text: 'salom' } })).status).toBe(403);
    expect((await call(hub, 'POST', '/telegram/webhook', { update_id: 5, message: { message_id: 1, chat: { id: 1 }, text: 'salom' } }, { 'x-telegram-bot-api-secret-token': 'x'.repeat(secret.length) })).status).toBe(403);
    tg.reset();
    expect((await call(hub, 'POST', '/telegram/webhook', { update_id: 6, message: { message_id: 1, chat: { id: 4242 }, text: '/start' } }, { 'x-telegram-bot-api-secret-token': secret })).status).toBe(200);
    await hub.telegram.processOutbox();
    expect(tg.calls[0]).toMatchObject({ method: 'sendMessage', body: { chat_id: '4242' } });
    // Namoyish amallari ishchi rejimda yopiq.
    expect((await h('POST', '/telegram/demo/message', { text: 'x' })).status).toBe(409);
  });

  it('yangi buyurtma: xabar tugmalar bilan + .xlsx fayl; «Rad etish» → sabab so\'raladi; bot bloklangan bo\'lsa qayta urinilmaydi', async () => {
    const link = await H('POST', `/contacts/${ids.contact}/link-code`);
    expect(link.url).toBe(`https://t.me/posmed_buyurtma_bot?start=${link.code}`);
    await update({ message: { message_id: 1, chat: { id: 5005, type: 'private' }, from: { id: 5005, first_name: 'Sardor' }, text: `/start ${link.code}` } });
    await hub.telegram.processOutbox();

    const offer = (await N('POST', '/orders/offers', { productIds: [ids.productAnal] })).items.find((o: any) => o.distributorId === ids.grand);
    const o = await N('POST', '/orders', { branchId: ids.branch, distributorId: ids.grand, distributorName: 'GRAND', distributorTin: '305555555', lines: [{ priceItemId: offer.priceItemId, productId: ids.productAnal, name: offer.name, qty: 120, price: offer.price }] });
    tg.reset();
    const sent = await N('POST', `/orders/${o.id}/send`);
    expect(sent).toMatchObject({ status: 'delivered', reachable: true });
    expect(tg.calls.map((c) => c.method)).toEqual(['sendMessage', 'sendDocument']);
    expect(tg.calls[0]!.body).toMatchObject({ chat_id: '5005', parse_mode: 'HTML' });
    expect(tg.calls[0]!.body.reply_markup.inline_keyboard[0]).toHaveLength(2);
    expect(tg.calls[1]!.body.document).toMatch(/^<file buyurtma-B-00003\.xlsx \d+>$/);
    const hubOrderId = (await hubDb.query<{ id: string }>("select id from orders where status = 'delivered'")).rows[0]!.id;

    tg.reset();
    await update({ callback_query: { id: 'cb1', from: { id: 5005, first_name: 'Sardor' }, data: `o:reject:${hubOrderId}`, message: { message_id: 100, chat: { id: 5005 } } } });
    await hub.telegram.processOutbox();
    expect(tg.calls.map((c) => c.method).sort()).toEqual(['answerCallbackQuery', 'editMessageText', 'sendMessage']);
    expect(tg.calls.find((c) => c.method === 'editMessageText')!.body).toMatchObject({ chat_id: '5005', reply_markup: { inline_keyboard: [] } });
    const ask = tg.calls.find((c) => c.method === 'sendMessage')!.body;
    expect(ask.reply_markup).toEqual({ force_reply: true, selective: true });
    await update({ message: { message_id: 9, chat: { id: 5005 }, from: { id: 5005 }, text: 'Omborda qolmagan', reply_to_message: { message_id: tg.nextId - 1 } } });
    await N('POST', '/orders/refresh');
    expect((await N('GET', `/orders/${o.id}`)).order).toMatchObject({ status: 'rejected', responseComment: 'Omborda qolmagan' });

    // Bot bloklangan: xabar «failed», qayta urinilmaydi; operator ko'radi.
    const o2 = await N('POST', '/orders', { branchId: ids.branch, distributorId: ids.grand, distributorName: 'GRAND', lines: [{ priceItemId: offer.priceItemId, productId: ids.productAnal, name: offer.name, qty: 120, price: offer.price }] });
    tg.failNext = 'sendMessage';
    expect(await N('POST', `/orders/${o2.id}/send`)).toMatchObject({ status: 'sent' });
    const list = await H('GET', '/orders');
    expect(list.items[0]).toMatchObject({ number: 'B-00004', status: 'sent', failedMessages: 1 });
    // Bekor qilish (javob kelmagan) — mumkin.
    expect(await N('POST', `/orders/${o2.id}/cancel`, { reason: 'Boshqa joydan oldik' })).toEqual({ ok: true });
    expect((await H('GET', `/orders/${list.items[0].id}`)).events.map((e: any) => e.status)).toEqual(['sent', 'cancelled']);
  });

  it('buyurtma fayli operator panelidan yuklanadi va qayta o\'qiladi', async () => {
    const id = (await hubDb.query<{ id: string }>("select id from orders where status = 'rejected'")).rows[0]!.id;
    const res = await hub.http.inject({ method: 'GET', url: `/orders/${id}/file`, headers: { authorization: `Bearer ${opToken}` } });
    expect(res.statusCode).toBe(200);
    const rows = readSpreadsheet(res.rawPayload);
    expect(rows[4]).toEqual(['№', 'Kod', 'Nomi', 'Ishlab chiqaruvchi', 'Shtrix-kod', 'Miqdor', 'Narx (so\'m)', 'Summa (so\'m)']);
    expect(rows[5]).toEqual(['1', 'A-002', 'Анальгин 500мг №10', 'Borisov', G_ANAL, '120', '8900', '1068000']);
  });
});

describe('Namoyish ma\'lumotlari (pnpm demo:hub)', () => {
  it('distribyutorlar, prays-listlar, ulangan xodimlar va turli holatdagi buyurtmalar yaratiladi', async () => {
    const { seedHubDemo } = await import('../src/seed.ts');
    const db = await createPgliteDb();
    await migrateHub(db);
    const demo = await buildHub(db, { jwtSecret: 'demo-secret-demo-secret-demo-secret-123', secretsKey: 'e'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true });
    try {
      const { token } = await seedHubDemo(demo, db);
      const get = async (url: string) => JSON.parse((await demo.http.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } })).body);
      const dists = (await get('/distributors')).items;
      expect(dists).toHaveLength(5);
      expect(dists.filter((d: any) => d.priceRows > 0)).toHaveLength(5);
      expect(dists.find((d: any) => d.tin === '300000005')).toMatchObject({ linkedContacts: 0 });
      expect(dists.find((d: any) => d.tin === '300000002').priceMatched).toBeLessThan(dists.find((d: any) => d.tin === '300000002').priceRows);
      const statuses = (await get('/orders')).items.map((o: any) => o.status).sort();
      expect(statuses).toEqual(['accepted', 'delivered', 'rejected', 'shipped']);
      expect((await get('/telegram/settings')).mode).toBe('demo');
      // Eski namoyish bazasi: distribyutorlar o'chirilgandek holatda qayta ishga tushirish — qo'shimcha yaratilmaydi (bir martalik).
      await seedHubDemo(demo, db);
      expect((await get('/distributors')).items).toHaveLength(5);
    } finally {
      await demo.http.close();
      await db.close();
    }
  });
});

describe('Buyurtma / EHF / kirim solishtiruvi', () => {
  it('distribyutor EHF i bog\'lanadi: miqdor farqi va buyurtmadan tashqari dori ko\'rinadi', async () => {
    await H('PUT', `/plans/${ids.plan}`, { code: 'standart', name: 'Standart', priceMonth: 100, modules: ['orders', 'edo'], maxRegisters: 1, maxBranches: 1, active: true });
    await N('POST', '/node/sync');
    let cmp = await N('GET', `/orders/${ids.order1}/compare`);
    expect(cmp.rows).toEqual([expect.objectContaining({ name: 'Paratsetamol 500', ordered: { qty: 10, price: 1_200_000 }, received: { qty: 10, price: 1_200_000 }, issues: [] })]);
    expect(cmp.candidates).toEqual([]);
    const raw = {
      FacturaId: 'ord-1', FacturaDoc: { FacturaNo: 'HF-77', FacturaDate: new Date().toISOString().slice(0, 10) }, SellerTin: '305555555', Seller: { Name: 'GRAND PHARM' }, BuyerTin: ORG_TIN,
      ProductList: { Products: [
        { OrdNo: 1, Name: 'Paratsetamol 500mg №20', CatalogCode: MX_PARA, Count: '8', DeliverySumWithVat: '100000.00', VatRate: '12' },
        { OrdNo: 2, Name: 'Bonus dori', CatalogCode: '03004002009000000', Count: '1', DeliverySumWithVat: '1000.00', VatRate: '12' },
      ] },
    };
    const imported = await n('POST', '/edo/import-json', { raw });
    expect(imported.status).toBe(200);
    cmp = await N('GET', `/orders/${ids.order1}/compare`);
    expect(cmp.candidates.map((c: any) => c.number)).toEqual(['HF-77']);
    await N('POST', `/orders/${ids.order1}/link-edo`, { edoDocumentId: imported.body.id });
    cmp = await N('GET', `/orders/${ids.order1}/compare`);
    const para = cmp.rows.find((r: any) => r.name === 'Paratsetamol 500');
    expect(para).toMatchObject({ edo: { qty: 8, price: 1_250_000 }, issues: ['edo_qty'] });
    expect(cmp.rows.find((r: any) => r.name === 'Bonus dori')).toMatchObject({ ordered: null, received: null, edo: { qty: 1 } });
    // Boshqa buyurtmaga ikkinchi marta bog'lab bo'lmaydi; boshqa tashkilot id si — topilmaydi.
    expect((await n('POST', `/orders/${ids.order1}/link-edo`, { edoDocumentId: crypto.randomUUID() })).status).toBe(404);
  });
});
