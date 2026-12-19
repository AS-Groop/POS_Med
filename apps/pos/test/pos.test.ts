/**
 * Kassa yadrosi haqiqiy server (PGlite ustida) bilan birga sinaladi: kassaning tarmoq
 * so'rovlari to'g'ridan-to'g'ri server ilovasiga yo'naltiriladi.
 */
import { randomBytes } from 'node:crypto';
import { TestFiscalModule, UnconfiguredFiscalModule } from '@pos-med/fiscal';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { PosEngine, normalizeSearch } from '../src/core/engine.ts';
import { renderReceipt, renderShiftReport } from '../src/core/receipt.ts';
import { Store } from '../src/core/store.ts';

const GS = '\u001d';
const GTIN = '04601234567893';
const code = (serial: string) => `01${GTIN}21${serial}${GS}91EE06${GS}92dGVzdA==`;
const SERVER = 'http://server.test';

let db: Db;
let server: App;
let adminToken = '';
let online = true;
let clock = Date.parse('2026-11-27T04:00:00Z'); // 09:00 Toshkent
const ids: Record<string, string> = {};

const serverFetch: typeof fetch = async (input, init) => {
  if (!online) throw new TypeError('fetch failed');
  const url = new URL(String(input));
  const res = await server.http.inject({ method: (init?.method ?? 'GET') as 'GET', url: url.pathname + url.search, payload: init?.body as string | undefined, headers: init?.headers as Record<string, string> });
  return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
};

async function admin<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await server.http.inject({ method: method as 'GET', url, payload: body as object, headers: adminToken ? { authorization: `Bearer ${adminToken}` } : {} });
  if (res.statusCode >= 300) throw new Error(`${method} ${url} → ${res.statusCode}: ${res.body}`);
  return JSON.parse(res.body) as T;
}

function makeEngine(store: Store, fiscal = new TestFiscalModule()) {
  return { engine: new PosEngine({ store, fiscal, now: () => new Date(clock), fetchImpl: serverFetch }), fiscal };
}

let store: Store;
let engine: PosEngine;
/** Vaqt o'tadi; harakatsizlik qulfi (15 daqiqa) ishlagani uchun kassir qayta kiradi. */
const later = (ms: number, e = engine) => {
  clock += ms;
  expect(e.hasCashier()).toBe(false);
  e.login('kassir1', 'kassir-1');
};
let fiscal: TestFiscalModule;
const key = randomBytes(32);

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  server = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'b'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, now: () => new Date(clock) });
  const setup = await admin('POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: '301234567', branchName: 'Chilonzor filiali', branchAddress: 'Toshkent sh., Chilonzor 5', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' });
  adminToken = (await admin('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).token;
  const { locations } = await admin('GET', '/branches');
  for (const l of locations) ids[l.kind] = l.id;
  ids.branch = setup.branchId;
  ids.rx = (await admin('POST', '/products', { tradeName: 'Амоксиклав 625 мг', inn: 'Amoksitsillin', mxikCode: '03004001001000000', packageCode: '1500001', unitName: 'tabletka', packSize: 10, divisible: true, rx: true, marked: true, barcodes: [GTIN] })).id;
  ids.otc = (await admin('POST', '/products', { tradeName: 'Paratsetamol 500 mg', inn: 'Paratsetamol', mxikCode: '03004002001000000', packageCode: '1500002', packSize: 1, barcodes: ['4780000000014'] })).id;
  ids.analog = (await admin('POST', '/products', { tradeName: 'Panadol 500 mg', inn: 'Paratsetamol', mxikCode: '03004002002000000', packageCode: '1500003', packSize: 1, barcodes: ['4780000000021'] })).id;
  const partner = (await admin('POST', '/partners', { name: 'Grand Pharm', tin: '305555555' })).id;
  const doc = await admin('POST', '/documents', {
    kind: 'receipt', branchId: ids.branch, docDate: '2026-11-27', locationId: ids.sale, partnerId: partner,
    lines: [
      { productId: ids.rx, series: 'A1', expiryDate: '2028-01-31', units: 20, basePrice: 40_000_00, purchasePrice: 47_000_00, retailPrice: 53_000_00, codes: [code('SER0000000001'), code('SER0000000002')] },
      { productId: ids.otc, series: 'OLD', expiryDate: '2027-03-01', units: 5, purchasePrice: 3_000_00, retailPrice: 4_000_00 },
      { productId: ids.otc, series: 'NEW', expiryDate: '2028-06-01', units: 50, purchasePrice: 3_200_00, retailPrice: 4_500_00 },
      { productId: ids.analog, series: 'P1', expiryDate: '2028-06-01', units: 10, purchasePrice: 9_000_00, retailPrice: 12_000_00 },
    ],
  });
  await admin('POST', `/documents/${doc.id}/post`);
  await admin('POST', '/users', { login: 'kassir1', fullName: 'Toshmatova Dilnoza', password: 'kassir-1', role: 'pharmacist', branchId: ids.branch });
  ids.register = (await admin('POST', '/registers', { branchId: ids.branch, name: 'Kassa 1', saleLocationId: ids.sale, quarantineLocationId: ids.quarantine })).id;

  store = new Store({ path: ':memory:', integrityKey: key });
  ({ engine, fiscal } = makeEngine(store));
});
afterAll(async () => {
  store.close();
  await server.http.close();
  await db.close();
});

const stockOf = async (productId: string, locationId = ids.sale) =>
  (await admin('GET', `/stock?locationId=${locationId}&productId=${productId}`)).items.reduce((a: number, s: any) => a + s.units, 0);

describe('kassa yadrosi', () => {
  it('faollashtirilmaguncha bloklangan; faollashtirish to\'liq sinxron qiladi', async () => {
    expect(engine.lockReason()?.code).toBe('NOT_ACTIVATED');
    await expect(engine.activate(SERVER, 'XXXXXXXX')).rejects.toThrow(/noto'g'ri|muddati/);
    const { code: activation } = await admin('POST', `/registers/${ids.register}/activation-code`);
    await engine.activate(SERVER, activation);
    const status = await engine.status();
    expect(status).toMatchObject({ activated: true, lock: null, offline: { status: 'online' }, fiscal: { mode: 'test' } });
    expect(status.config?.orgTin).toBe('301234567');
  });

  it('kassir oflayn parol bilan kiradi, smena ochadi', async () => {
    expect(() => engine.login('kassir1', 'xato')).toThrow(/noto'g'ri/);
    expect(() => engine.openShift(0)).toThrow(/kirmagan/);
    expect(engine.login('KASSIR1', 'kassir-1').fullName).toBe('Toshmatova Dilnoza');
    engine.openShift(200_000_00);
    expect(() => engine.openShift(0)).toThrow(/ochiq/);
  });

  it('qidiruv: kirill/lotin, analoglar, skaner', async () => {
    expect(normalizeSearch('Амоксиклав 625')).toBe('amoksiklav 625');
    expect(engine.search('amoksi').map((p) => p.tradeName)).toEqual(['Амоксиклав 625 мг']);
    expect(engine.search('амокс 625')).toHaveLength(1);
    expect(engine.search('парацет').find((p) => p.id === ids.otc)).toMatchObject({ available: 55, price: 4_000_00 }); // FEFO: muddati yaqin partiya narxi
    expect(engine.analogs(ids.otc!).map((p) => p.tradeName)).toEqual(['Panadol 500 mg']);
    expect(engine.scan('4780000000014')).toMatchObject({ kind: 'barcode', product: { id: ids.otc } });
    const scanned = engine.scan(`]d2${code('SER0000000001')}`);
    expect(scanned).toMatchObject({ kind: 'marking', product: { id: ids.rx }, code: { status: 'in_stock', unitsLeft: 10 } });
    expect(() => engine.scan('abc')).toThrow(/tanilmadi/);
  });

  it('noma\'lum shtrix-kod: dori ma\'lumotnomada bo\'lsa kassir nomini ko\'radi, aloqa bo\'lmasa oddiy xabar', async () => {
    const UNKNOWN = '04607001234562'; // nazorat raqami to'g'ri, kartochkasi yo'q
    await db.query(
      `insert into drug_catalog (mxik_code, name, maker, form, gtin, search) values ('03004999999999001', 'Sinovdori', 'Sinov Farm', 'Tabletkalar 10 mg №20', $1, 'sinovdori sinov farm')`,
      [UNKNOWN],
    );
    // Kartochkasi bor tovar avvalgidek topiladi.
    await expect(engine.scanWithHint('4780000000014')).resolves.toMatchObject({ kind: 'barcode', product: { id: ids.otc } });
    await expect(engine.scanWithHint(UNKNOWN.slice(1))).rejects.toThrow(/ma'lumotnomada bor: Sinovdori, Tabletkalar 10 mg №20 \(Sinov Farm\)/);
    // Markirovka kodi ichidagi GTIN bo'yicha ham.
    await expect(engine.scanWithHint(`01${UNKNOWN}21SER0000000099${GS}91EE06${GS}92dGVzdA==`)).rejects.toThrow(/ma'lumotnomada bor: Sinovdori/);
    // Ma'lumotnomada ham yo'q: oddiy xabar.
    await expect(engine.scanWithHint('4607001234579')).rejects.toThrow(/tovar topilmadi/);
    // Tugun bilan aloqa yo'q: kassa kutib qolmaydi, oddiy xabar.
    online = false;
    try {
      await expect(engine.scanWithHint(UNKNOWN)).rejects.toThrow(/tovar topilmadi\. Boshqaruv panelida/);
    } finally {
      online = true;
    }
    await expect(engine.scanWithHint('abc')).rejects.toThrow(/tanilmadi/);

    // Qidiruvga qo'shimcha: ma'lumotnomada bor, kartochkasi yo'q dori (lotin/kirill farqsiz); kartochkasi borlar chiqmaydi.
    await db.query(`insert into drug_catalog (mxik_code, name, search) values ('03004002001000000', 'Парацетамол', 'paratsetamol')`);
    expect((await engine.referenceSearch('Синовдори')).map((i) => i.name)).toEqual(['Sinovdori']);
    expect((await engine.referenceSearch('sinov farm')).map((i) => i.mxikCode)).toEqual(['03004999999999001']);
    expect(await engine.referenceSearch('paratsetamol')).toEqual([]); // shu MXIK bilan kartochka bor
    expect(await engine.referenceSearch('s')).toEqual([]);
    online = false;
    try {
      expect(await engine.referenceSearch('sinovdori')).toEqual([]);
    } finally {
      online = true;
    }
    await db.query(`delete from drug_catalog where mxik_code = '03004002001000000'`);
  });

  it('guvohnomasi bekor qilingan dori: kassa sotuvni to\'xtatadi; sozlama bilan ogohlantirish; ro\'yxatdan chiqsa yana sotiladi', async () => {
    const cart = { lines: [{ productId: ids.otc!, units: 1 }] };
    const regIssue = () => engine.quote(cart).lines[0]!.issues.find((i) => i.code === 'REG_ANNULLED');
    expect(regIssue()).toBeUndefined();

    // Ma'lumotnomada shu MXIK "bekor qilingan" deb belgilanadi; kassa buni keyingi sinxronda biladi.
    await db.query(
      `insert into drug_catalog (mxik_code, name, reg_number, reg_check, annulled, search) values ('03004002001000000', 'Paratsetamol', 'DV/X 00002/01/20', 'ok', true, 'paratsetamol')`,
    );
    expect(regIssue()).toBeUndefined();
    await engine.sync();
    expect(regIssue()).toMatchObject({ blocking: true });
    expect(engine.quote(cart).blocking).toBe(true);
    await expect(engine.checkout(cart, [{ method: 'cash', amount: 10_000_00 }])).rejects.toThrow(/guvohnomasi bekor qilingan/);
    // Boshqa dorilarga ta'sir qilmaydi.
    expect(engine.quote({ lines: [{ productId: ids.rx!, units: 10 }] }).lines[0]!.issues.some((i) => i.code === 'REG_ANNULLED')).toBe(false);

    // Tashkilot sozlamasi: faqat ogohlantirish.
    await admin('PATCH', '/org/settings', { salePolicy: { annulledRegPolicy: 'warn' } });
    await engine.sync();
    expect(regIssue()).toMatchObject({ blocking: false });
    expect(engine.quote(cart).blocking).toBe(false);
    await admin('PATCH', '/org/settings', { salePolicy: { annulledRegPolicy: 'block' } });
    await engine.sync();
    expect(regIssue()).toMatchObject({ blocking: true });

    // Ma'lumotnoma yangilanib, dori ro'yxatdan chiqsa — to'siq olinadi.
    await db.query(`delete from drug_catalog where mxik_code = '03004002001000000'`);
    await engine.sync();
    expect(regIssue()).toBeUndefined();
  });

  it("defektura: kassir «So'raldi» ni bosadi → imzoli navbat orqali tugunga yetadi", async () => {
    expect(() => engine.recordDefectura({ name: '  ' })).toThrow(/nomini/);
    engine.recordDefectura({ productId: ids.otc!, name: 'Paratsetamol' });
    engine.recordDefectura({ mxikCode: '03004999999999001', name: "Ma'lumotnomadagi dori" });
    await engine.sync();
    const rows = (await db.query<{ name: string; product_id: string | null; mxik_code: string | null }>('select name, product_id, mxik_code from defectura order by name')).rows;
    expect(rows).toEqual([
      { name: "Ma'lumotnomadagi dori", product_id: null, mxik_code: '03004999999999001' },
      { name: 'Paratsetamol', product_id: ids.otc!, mxik_code: null },
    ]);
  });

  it('savat hisobi: FEFO bo\'linishi va tekshiruvlar', async () => {
    const quote = engine.quote({ lines: [{ productId: ids.otc!, units: 7 }] });
    expect(quote.lines.map((l) => [l.series, l.units, l.total])).toEqual([['OLD', 5, 20_000_00], ['NEW', 2, 9_000_00]]);
    expect(quote.blocking).toBe(false);

    const noCode = engine.quote({ lines: [{ productId: ids.rx!, units: 10 }] });
    // 943-son qaror: markirovka kodisiz va elektron retseptsiz retsept dorisi sotilmaydi (ikkalasi ham to'siq).
    expect(noCode.lines[0]!.issues.filter((i) => i.blocking).map((i) => i.code).sort()).toEqual(['MARKING_REQUIRED', 'RX_PRESCRIPTION_REQUIRED']);
    // Qog'oz retsept endi qabul qilinmaydi.
    const paper = engine.quote({ lines: [{ productId: ids.rx!, units: 10, prescription: { kind: 'paper', number: 'R-15', verified: false } }] });
    expect(paper.lines[0]!.issues.find((i) => i.code === 'RX_PRESCRIPTION_REQUIRED')).toMatchObject({ blocking: true });
    await expect(engine.checkout({ lines: [{ productId: ids.rx!, units: 10 }] }, [{ method: 'cash', amount: 53_000_00 }])).rejects.toThrow(/DataMatrix|retsept/i);
    expect(engine.quote({ lines: [{ productId: ids.otc!, units: 1, discount: 2_000_00 }] }).blocking).toBe(true); // 10% dan ortiq chegirma
    expect(engine.quote({ lines: [{ productId: ids.otc!, units: 500 }] }).blocking).toBe(true);
  });

  it('sotuv: aralash to\'lov, qisman qadoq, serverga yetkazish', async () => {
    const cart = {
      lines: [
        { productId: ids.rx!, units: 13, markingCodes: [code('SER0000000001'), code('SER0000000002')], prescription: { kind: 'electronic' as const, number: 'ERX-2026-000015', verified: false } },
        { productId: ids.otc!, units: 6 },
      ],
    };
    const total = 53_000_00 + 15_900_00 + 20_000_00 + 4_500_00;
    await expect(engine.checkout(cart, [{ method: 'card', amount: total }])).rejects.toThrow(/Karta turi/);
    // Tranzaksiya raqami vaqtincha ixtiyoriy (Aziz qarori 2026-12-02), lekin kiritilsa formati tekshiriladi.
    await expect(engine.checkout(cart, [{ method: 'card', amount: total, cardType: 'personal', rrn: 'bo sh joy' }])).rejects.toThrow(/Tranzaksiya raqami/);
    const sale = await engine.checkout(cart, [{ method: 'card', amount: 50_000_00, cardType: 'personal', rrn: '123456789012' }, { method: 'cash', amount: 50_000_00 }]);
    expect(sale).toMatchObject({ number: 1, total, change: 100_000_00 - total, fiscal: { mode: 'test', status: 'not_fiscal' }, offline: false });
    expect(sale.lines).toHaveLength(3);
    // Fiskal modulga to'liq rekvizitlar berilgan, to'lovlar yig'indisi chek summasiga teng.
    const request = fiscal.received.at(-1)!;
    expect(request.items[0]).toMatchObject({ mxikCode: '03004001001000000', packageCode: '1500001', barcode: GTIN });
    expect(request.payments.reduce((a, p) => a + p.amount, 0)).toBe(total);
    expect(request.seller).toMatchObject({ tin: '301234567', address: 'Toshkent sh., Chilonzor 5' });

    // Lokal qoldiq darhol kamaygan; ochilgan qadoqdan yana sotish mumkin, sotilgan kod esa yo'q.
    expect(engine.search('amoksi')[0]!.available).toBe(7);
    expect(engine.scan(code('SER0000000001')).code).toMatchObject({ status: 'sold' });
    expect(engine.scan(code('SER0000000002')).code).toMatchObject({ status: 'opened', unitsLeft: 7 });
    const again = engine.quote({ lines: [{ productId: ids.rx!, units: 10, markingCodes: [code('SER0000000001')], prescription: { kind: 'paper', number: '1', verified: false } }] });
    expect(again.lines[0]!.issues.map((i) => i.code)).toContain('MARKING_NOT_SELLABLE');

    expect((await engine.sync()).ok).toBe(true);
    expect(await stockOf(ids.rx!)).toBe(7);
    expect(await stockOf(ids.otc!)).toBe(49);
    expect((await engine.status()).pendingEvents).toBe(0);
    expect(engine.search('amoksi')[0]!.available).toBe(7); // server qoldig'i kelgach ikki marta ayirilmaydi
    const alerts = (await admin('GET', '/alerts')).items.filter((a: any) => a.kind !== 'SHORT_EXPIRY_RECEIVED');
    expect(alerts).toEqual([]);

    const text = renderReceipt(sale, engine.config!, 'Toshmatova Dilnoza', new Map([[ids.rx!, { name: 'Амоксиклав 625 мг', unitName: 'tabletka', mxikCode: '03004001001000000', barcode: GTIN }]]));
    expect(text).toContain('FISKAL CHEK EMAS');
    expect(text).toContain('STIR: 301234567');
    expect(text).toContain('1 qadoq 3 tabletka');
    expect(text).not.toContain('Fiskal belgi');
  });

  it('oflayn: sotadi, navbatda saqlaydi, 48 soatdan keyin bloklanadi, aloqa tiklangach yuboradi', async () => {
    online = false;
    expect((await engine.sync()).ok).toBe(false);
    later(2 * 3_600_000);
    const sale = await engine.checkout({ lines: [{ productId: ids.otc!, units: 3 }] }, [{ method: 'cash', amount: 13_500_00 }]);
    expect(sale.offline).toBe(true);
    expect((await engine.status())).toMatchObject({ pendingEvents: 1, offline: { status: 'offline', warning: false } });
    expect(engine.search('paratsetamol 500').find((p) => p.id === ids.otc)!.available).toBe(46);

    later(43 * 3_600_000); // 45 soat oflayn: ogohlantirish
    expect(engine.offlineState()).toMatchObject({ status: 'offline', warning: true });
    later(3 * 3_600_000 + 1); // 48 soatdan o'tdi (943-son qaror)
    expect(engine.lockReason()?.code).toBe('OFFLINE_LIMIT');
    await expect(engine.checkout({ lines: [{ productId: ids.otc!, units: 1 }] }, [{ method: 'cash', amount: 4_500_00 }])).rejects.toMatchObject({ code: 'LOCKED' });

    // Soatni orqaga surib chegarani aylanib o'tib bo'lmaydi.
    clock -= 10 * 3_600_000;
    expect(engine.lockReason()?.code).toBe('CLOCK_ROLLBACK');
    clock += 10 * 3_600_000;

    online = true;
    expect(await engine.sync()).toMatchObject({ ok: true, pushed: 1 });
    expect(engine.lockReason()).toBeNull();
    expect(await stockOf(ids.otc!)).toBe(46);
    await engine.checkout({ lines: [{ productId: ids.otc!, units: 1 }] }, [{ method: 'qr', amount: 4_500_00, rrn: 'QR-20261129-0001' }]);
  });

  it('qaytarish: qisman, kod bilan, karantinga', async () => {
    const original = engine.findSaleByNumber(1);
    const lines = engine.refundable(original.id);
    const rxLine = lines.find((l) => l.productName.startsWith('Амоксиклав'))!;
    await expect(engine.refund(original.id, [{ lineId: rxLine.lineId, units: 99 }], 'cash', undefined, { buyerName: 'Karimov Anvar' })).rejects.toThrow(/oshib ketdi/);
    // Qaytarishda xaridor F.I.O. majburiy (943-son qaror, 37-band).
    await expect(engine.refund(original.id, [{ lineId: rxLine.lineId, units: 10 }], 'cash')).rejects.toThrow(/F\.?I\.?O|xaridor/i);
    const refund = await engine.refund(original.id, [{ lineId: rxLine.lineId, units: 10 }], 'cash', undefined, { buyerName: 'Karimov Anvar' });
    expect(refund.refundBuyer).toBe('Karimov Anvar');
    expect(refund).toMatchObject({ type: 'refund', total: 53_000_00, originalSaleId: original.id });
    expect(refund.lines[0]!.markingCodes).toHaveLength(1);
    expect(engine.refundable(original.id).find((l) => l.lineId === rxLine.lineId)).toMatchObject({ refundedUnits: 10 });
    await expect(engine.refund(original.id, [{ lineId: rxLine.lineId, units: 4 }], 'cash', undefined, { buyerName: 'Karimov Anvar' })).rejects.toThrow(/oshib ketdi/);
    // Qaytgan kod qayta sotuvga chiqmaydi.
    expect(engine.scan(code('SER0000000001')).code?.status).toBe('returned');

    expect(await engine.sync()).toMatchObject({ ok: true });
    expect(await stockOf(ids.rx!, ids.quarantine)).toBe(10);
    expect(await stockOf(ids.rx!)).toBe(7);
    const critical = (await admin('GET', '/alerts')).items.filter((a: any) => a.severity === 'critical');
    expect(critical).toEqual([]);
  });

  it('kechiktirilgan chek, kassa amallari, smena hisoboti', async () => {
    // Server manzilini almashtirish (kabel → Wi-Fi): qayta faollashtirishsiz; yangi manzil token bilan sinxron o'tsa saqlanadi.
    expect((await engine.status()).serverUrl).toBe(SERVER);
    await expect(engine.changeServer('192.168.1.10:3000')).rejects.toMatchObject({ code: 'BAD_SERVER_URL' });
    await expect(engine.changeServer('http://8.8.8.8:3000')).rejects.toMatchObject({ code: 'BAD_SERVER_URL' }); // internetda faqat https
    await expect(engine.changeServer('ftp://192.168.1.10')).rejects.toMatchObject({ code: 'BAD_SERVER_URL' });
    online = false; // yangi manzilda server javob bermaydi → avvalgi manzil qoladi
    await expect(engine.changeServer('http://192.168.1.10:3000')).rejects.toMatchObject({ code: 'SERVER_UNREACHABLE' });
    expect(engine.serverUrl).toBe(SERVER);
    online = true;
    await engine.changeServer('http://192.168.1.10:3000/');
    expect(engine.serverUrl).toBe('http://192.168.1.10:3000');
    expect((await engine.sync()).ok).toBe(true);
    expect(store.verifyIntegrity()).toBeNull(); // manzil — muhrlangan sozlama: Store orqali o'zgargani uchun buzilish emas
    store.setMeta('server_url', SERVER); // sinovdagi manzil (http://server.test) ekrandan qabul qilinmaydi — to'g'ridan-to'g'ri qaytariladi

    const held = engine.hold({ lines: [{ productId: ids.otc!, units: 2 }] }, 'Kutayotgan xaridor');
    expect(engine.listHeld()).toHaveLength(1);
    expect(engine.resumeHeld(held.id).lines[0]!.units).toBe(2);
    expect(engine.listHeld()).toHaveLength(0);

    engine.cashOperation('out', 100_000_00, 'Inkassatsiya');
    expect(() => engine.cashOperation('out', 900_000_000_00, 'Ko\'p')).toThrow(/naqd pul yo'q/);
    const report = engine.shiftReport();
    const firstTotal = 93_400_00;
    // naqd: 1-chek (50 000 berildi, qaytim ayirildi) + oflayn chek − qaytarish
    expect(report).toMatchObject({ saleCount: 3, refundCount: 1, card: 50_000_00, qr: 4_500_00, nonFiscalCount: 4, cashOut: 100_000_00 });
    expect(report.cash).toBe(firstTotal - 50_000_00 + 13_500_00 - 53_000_00);
    expect(report.expectedCash).toBe(200_000_00 + report.cash - 100_000_00);

    // Kassa amallari tarixi va joriy smena hisobotining chop etiladigan ko'rinishi.
    expect(engine.cashOps()).toMatchObject([{ direction: 'out', amount: 100_000_00, reason: 'Inkassatsiya', cashierName: 'Toshmatova Dilnoza' }]);
    expect(report).toMatchObject({ closedAt: null, countedCash: null, difference: null });
    const xText = renderShiftReport(report, engine.config!);
    expect(xText).toContain('SMENA ORALIQ HISOBOTI (X)');
    // 58 mm (32 belgi, A shrift): belgi ikki qatorga bo'linadi, so'zlar uzilmaydi; 80 mm da bitta qator.
    expect(xText).toContain('ICHKI HISOBOT');
    expect(xText).toContain('FISKAL HUJJAT EMAS');
    expect(xText.split('\n').every((l) => l.length <= 32)).toBe(true);
    expect(renderShiftReport(report, engine.config!, 48)).toContain('ICHKI HISOBOT - FISKAL HUJJAT EMAS');

    // Cheklar jurnali: joriy smena, tur bo'yicha, raqam bo'yicha; qaytarilgan summa asl chekda ko'rinadi.
    const journal = engine.listSales({ scope: 'shift' });
    expect(journal).toMatchObject({ total: 4, saleTotal: report.saleTotal, refundTotal: report.refundTotal });
    expect(journal.items.map((x) => x.number)).toEqual([...journal.items.map((x) => x.number)].sort((a, b) => b - a));
    const refundRow = engine.listSales({ type: 'refund' }).items[0]!;
    expect(refundRow).toMatchObject({ type: 'refund', total: 53_000_00, methods: ['cash'] });
    const original = engine.listSales({ number: refundRow.originalNumber! }).items[0]!;
    expect(original).toMatchObject({ type: 'sale', refundedTotal: 53_000_00 });
    const details = engine.saleDetails(original.id);
    expect(details.refunds).toMatchObject([{ number: refundRow.number, total: 53_000_00 }]);
    expect(details.canRefund).toBe(true);
    expect(engine.saleDetails(refundRow.id)).toMatchObject({ originalNumber: original.number, refundable: [], canRefund: false });

    // Dorilar ro'yxati: sotuvga yaroqli qoldig'i borlar birinchi, sahifalab.
    const catalog = engine.catalog(0, 2);
    expect(catalog.total).toBe(3);
    expect(catalog.items).toHaveLength(2);
    const all = engine.catalog(0, 60).items;
    expect(all.map((x) => x.available > 0)).toEqual([...all.map((x) => x.available > 0)].sort((a, b) => Number(b) - Number(a)));
    expect(engine.catalog(2, 2).items).toHaveLength(1);

    const closed = engine.closeShift(report.expectedCash - 1_000_00);
    expect(closed.difference).toBe(-1_000_00);
    expect(closed.closedAt).not.toBeNull();
    const zText = renderShiftReport(closed, engine.config!);
    expect(zText).toContain('SMENA YAKUNI HISOBOTI');
    expect(zText).toContain('Kamomad:');
    expect(zText).toContain('FISKAL HUJJAT EMAS');
    expect(engine.listShifts()[0]).toMatchObject({ shiftId: closed.shiftId, countedCash: report.expectedCash - 1_000_00, difference: -1_000_00 });
    expect(() => engine.listSales({ scope: 'shift' })).toThrow(/Smena ochilmagan/);
    expect(engine.listSales({ scope: 'all' }).total).toBe(4);
    await engine.sync();
    expect((await admin('GET', '/alerts')).items.some((a: any) => a.kind === 'CASH_DISCREPANCY')).toBe(true);
    await expect(engine.checkout({ lines: [{ productId: ids.otc!, units: 1 }] }, [{ method: 'cash', amount: 4_500_00 }])).rejects.toMatchObject({ code: 'NO_SHIFT' });
  });

  it('obuna to\'xtatilganda yoki sotuv to\'xtash vaqti kelganda kassa sotmaydi', async () => {
    const original = store.getMeta('config')!;
    const withLicense = (license: object) => store.setMeta('config', JSON.stringify({ ...JSON.parse(original), license }));
    const { engine: e } = makeEngine(store);
    e.login('kassir1', 'kassir-1');
    e.openShift(0);
    const cart = { lines: [{ productId: ids.otc!, units: 1 }] };
    const pay = [{ method: 'cash' as const, amount: 4_500_00 }];

    withLicense({ stage: 'restricted', warning: true, paidUntil: '2026-11-01', salesBlockedAt: new Date(clock + 3_600_000).toISOString(), message: 'Obuna to\'lanmagan' });
    expect(e.lockReason()).toBeNull(); // cheklangan bosqichda sotuv davom etadi
    await e.checkout(cart, pay);

    // Kassa tugunga ulana olmayapti, lekin sotuv to'xtash vaqti keldi: o'zi to'xtaydi.
    later(2 * 3_600_000, e);
    expect(e.lockReason()?.code).toBe('SUBSCRIPTION');
    await expect(e.checkout(cart, pay)).rejects.toMatchObject({ code: 'SUBSCRIPTION' });
    expect((await e.status()).license).toMatchObject({ stage: 'restricted' });

    withLicense({ stage: 'suspended', warning: true, paidUntil: null, salesBlockedAt: null, message: 'Obuna to\'xtatilgan: shartnoma bekor qilingan' });
    expect(e.lockReason()?.message).toContain('shartnoma bekor qilingan');

    store.setMeta('config', original);
    expect(e.lockReason()).toBeNull();
    e.closeShift(e.shiftReport().expectedCash);
  });

  it('fiskal modul ulanmagan bo\'lsa chek urilmaydi', async () => {
    const { engine: strict } = makeEngine(store, new UnconfiguredFiscalModule() as never);
    strict.login('kassir1', 'kassir-1');
    strict.openShift(0);
    const before = strict.recentSales().length;
    await expect(strict.checkout({ lines: [{ productId: ids.otc!, units: 1 }] }, [{ method: 'cash', amount: 4_500_00 }])).rejects.toMatchObject({ code: 'FISCAL_NOT_READY' });
    expect(strict.recentSales()).toHaveLength(before);
    expect((await strict.status()).fiscal).toMatchObject({ ready: false });
  });

  it('tovar faqat zaxira omborda bo\'lsa: kassa sotmaydi, lekin qayerda turganini aytadi', async () => {
    // Haqiqiy holat (2026-11-29): Furatsilin kirimi "Zaxira ombor"ga qilingan, kassada esa "qoldiq yo'q" va "kod kirim qilinmagan" chiqqan.
    const FURA_GTIN = '04603276013109';
    const furaCode = `01${FURA_GTIN}21UW536O1UKO44D${GS}91UZF0${GS}92MmVnVViHGww+Ly4iqwWRYboLi1iJPUgIlXkokCzMNIg=`;
    const fura = (await admin('POST', '/products', { tradeName: 'Фурацилин', mxikCode: '03004232001008002', packageCode: '1500009', unitName: 'qadoq', packSize: 1, marked: true, barcodes: [FURA_GTIN] })).id;
    const partner = (await admin('GET', '/partners')).items[0].id;
    const doc = await admin('POST', '/documents', {
      kind: 'receipt', branchId: ids.branch, docDate: '2026-11-27', locationId: ids.storage, partnerId: partner,
      lines: [{ productId: fura, series: 'E1026', expiryDate: '2028-08-29', units: 1, purchasePrice: 8_600_00, retailPrice: 10_000_00, codes: [furaCode] }],
    });
    await admin('POST', `/documents/${doc.id}/post`);

    const register2 = (await admin('POST', '/registers', { branchId: ids.branch, name: 'Kassa 2', saleLocationId: ids.sale, quarantineLocationId: ids.quarantine })).id;
    const store2 = new Store({ path: ':memory:', integrityKey: randomBytes(32) });
    const { engine: e2 } = makeEngine(store2);
    await e2.activate(SERVER, (await admin('POST', `/registers/${register2}/activation-code`)).code);

    // Shtrix-kod bo'yicha tovar topiladi: sotuvga qoldiq yo'q, lekin zaxira omborda 1 qadoq borligi ko'rinadi.
    const byBarcode = e2.scan('4603276013109');
    expect(byBarcode.product).toMatchObject({ tradeName: 'Фурацилин', available: 0, batches: [] });
    expect(byBarcode.product.elsewhere).toHaveLength(1);
    expect(byBarcode.product.elsewhere[0]).toMatchObject({ units: 1 });
    const place = byBarcode.product.elsewhere[0]!.locationName;
    // Markirovka kodi kassaga kelmagan (partiya savdo joyida emas) — holati "unknown", lekin sabab ko'rinib turadi.
    const byCode = e2.scan(furaCode.replaceAll(GS, ''));
    expect(byCode.code).toMatchObject({ status: 'unknown' });
    expect(byCode.product.elsewhere).toHaveLength(1);
    // Savatga qo'shib bo'lmaydi; xabar nima qilish kerakligini aytadi.
    expect(() => e2.quote({ lines: [{ productId: fura, units: 1 }] })).toThrow(new RegExp(`savdo zalida yo'q.*${place}.*Ko'chirish`));
    // Qoldig'i hech qayerda yo'q tovarda xabar avvalgidek.
    const nowhere = (await admin('POST', '/products', { tradeName: 'Hech qayerda yo\'q', mxikCode: '03004002003000000', packageCode: '1500010', packSize: 1 })).id;
    await e2.sync();
    expect(() => e2.quote({ lines: [{ productId: nowhere, units: 1 }] })).toThrow(/Hech qayerda yo'q: qoldiq yo'q$/);

    // Savdo zaliga ko'chirilgach kassa sotadi va "boshqa joyda" yozuvi yo'qoladi.
    const move = await admin('POST', '/documents', { kind: 'transfer', branchId: ids.branch, docDate: '2026-11-27', locationId: ids.storage, toLocationId: ids.sale, lines: [{ productId: fura, batchId: (await admin('GET', `/stock?locationId=${ids.storage}&productId=${fura}`)).items[0].batchId, units: 1, codes: [furaCode] }] });
    await admin('POST', `/documents/${move.id}/post`);
    await e2.sync();
    const after = e2.scan(furaCode.replaceAll(GS, ''));
    expect(after.code).toMatchObject({ status: 'in_stock' });
    expect(after.product).toMatchObject({ available: 1, elsewhere: [] });
    store2.close();
  });

  it('bazaga tashqaridan o\'zgartirish kiritilsa kassa bloklanadi', async () => {
    expect(store.verifyIntegrity()).toBeNull();
    // Chek summasini bevosita bazada o'zgartirish.
    const row = store.get<{ id: string; payload: string }>("select id, payload from sales where state = 'done' order by number limit 1")!;
    const forged = JSON.parse(row.payload);
    forged.total = 1;
    store.run('update sales set payload = ? where id = ?', JSON.stringify(forged), row.id);
    expect(store.verifyIntegrity()).toMatch(/o'zgartirilgan/);
    const { engine: reopened } = makeEngine(store);
    expect(reopened.lockReason()?.code).toBe('TAMPERED');
    // Buzilgan kassaga kassir ham kira olmaydi; sotuv ham yopiq.
    expect(() => reopened.login('kassir1', 'kassir-1')).toThrow(/yaxlitligi buzilgan/);
    expect(() => reopened.openShift(0)).toThrow(/Kassir tizimga kirmagan|yaxlitligi buzilgan/);

    // Chekni o'chirish va oxirgi yozuvlarni qirqish ham aniqlanadi.
    const other = new Store({ path: ':memory:', integrityKey: key });
    other.tx(() => other.appendJournal('cash:op', 'x1', { a: 1 }, '2026-01-01'));
    other.persistHead();
    expect(other.verifyIntegrity()).toMatch(/o'chirilgan/);
    other.run('delete from journal');
    expect(other.verifyIntegrity()).toMatch(/o'chirilgan yoki almashtirilgan/);
    other.close();
  });
});
