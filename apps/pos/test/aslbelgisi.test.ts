/**
 * Kassa + tugun + soxta Asl Belgisi: sotuvdan oldin kod tekshiruvi, salbiy natija qoidalari, oflaynda ichki tekshiruv,
 * chek uchun `label` (31 belgi). Soxta API javoblari hujjat misollaridan — haqiqiy tizimda sinalmagan.
 */
import { randomBytes } from 'node:crypto';
import { TestFiscalModule } from '@pos-med/fiscal';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { createFakeAsl } from '../../server/test/fake-asl.ts';
import { PosEngine } from '../src/core/engine.ts';
import { Store } from '../src/core/store.ts';

const GS = '\u001d';
const GTIN = '04601234567893';
const TIN = '301234567';
const KEY = 'c09d906f-3333-4ae5-4444-61c0934bcd59';
const ic = (serial: string) => `01${GTIN}21${serial}`;
// Skaner GS ni yubormagan holat (haqiqiy skanerdagidek): kod uzluksiz satr.
const scanned = (serial: string) => `${ic(serial)}91EE0692${'B'.repeat(44)}`;
const SERIALS = ['GOOD000000001', 'SOLD000000001', 'SUPP000000001', 'OFFL000000001'];

const asl = createFakeAsl({ apiKey: KEY, tin: TIN });
let db: Db;
let server: App;
let adminToken = '';
let online = true;
const ids: Record<string, string> = {};
let store: Store;
let engine: PosEngine;
const fiscal = new TestFiscalModule();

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
const cart = (serial: string) => ({ lines: [{ productId: ids.rx!, units: 10, markingCodes: [scanned(serial)] }] });

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  server = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'd'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, aslFetch: asl.fetchImpl, now: () => new Date('2026-11-28T06:00:00Z') });
  const setup = await admin('POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: TIN, branchName: 'Chilonzor', branchAddress: 'Toshkent sh., Chilonzor 5', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' });
  adminToken = (await admin('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).token;
  for (const l of (await admin('GET', '/branches')).locations) ids[l.kind] = l.id;
  ids.rx = (await admin('POST', '/products', { tradeName: 'Amoksiklav 625 mg', mxikCode: '03004001001000000', packageCode: '1500001', unitName: 'tabletka', packSize: 10, divisible: true, marked: true, barcodes: [GTIN] })).id;
  const partner = (await admin('POST', '/partners', { name: 'Grand Pharm', tin: '305555555' })).id;
  // Kirim Asl Belgisi ulanmasdan oldin qilingan: ichki bazada barcha kodlar "omborda".
  const doc = await admin('POST', '/documents', {
    kind: 'receipt', branchId: setup.branchId, docDate: '2026-11-28', locationId: ids.sale, partnerId: partner,
    lines: [{ productId: ids.rx, series: 'A1', expiryDate: '2028-01-31', units: SERIALS.length * 10, purchasePrice: 47_000_00, retailPrice: 53_000_00, codes: SERIALS.map(scanned) }],
  });
  await admin('POST', `/documents/${doc.id}/post`);
  await admin('POST', '/users', { login: 'kassir1', fullName: 'Toshmatova Dilnoza', password: 'kassir-1', role: 'pharmacist', branchId: setup.branchId });
  ids.register = (await admin('POST', '/registers', { branchId: setup.branchId, name: 'Kassa 1', saleLocationId: ids.sale, quarantineLocationId: ids.quarantine })).id;

  asl.codes.set(ic('GOOD000000001'), { owner: TIN, status: 'INTRODUCED' });
  asl.codes.set(ic('SOLD000000001'), { owner: TIN, status: 'WITHDRAWN' });
  asl.codes.set(ic('SUPP000000001'), { owner: '305555555', status: 'INTRODUCED' });
  asl.codes.set(ic('OFFL000000001'), { owner: '305555555', status: 'INTRODUCED' });

  store = new Store({ path: ':memory:', integrityKey: randomBytes(32) });
  engine = new PosEngine({ store, fiscal, fetchImpl: serverFetch, now: () => new Date('2026-11-28T06:00:00Z') });
  const { code } = await admin('POST', `/registers/${ids.register}/activation-code`);
  await engine.activate('http://server.test', code);
  engine.login('kassir1', 'kassir-1');
  engine.openShift(0);
});
afterAll(async () => {
  store.close();
  await server.http.close();
  await db.close();
});

describe('kassa: Asl Belgisi', () => {
  it('tugunda kalit yo\'q — tekshiruv o\'chiq, kassa avvalgidek ishlaydi', async () => {
    expect(engine.aslPolicy().enabled).toBe(false);
    expect((await engine.aslCheck([scanned('SOLD000000001')])).enabled).toBe(false);
    expect(asl.calls).toHaveLength(0);
  });

  it('kalit kiritilgach: yaxshi kod o\'tadi, salbiy kod ogohlantiradi (standart rejim)', async () => {
    await admin('PUT', '/asl/connection', { env: 'stage', apiKey: KEY });
    await engine.sync();
    expect(engine.aslPolicy()).toMatchObject({ enabled: true, sale: 'warn' });

    const good = await engine.aslCheck([scanned('GOOD000000001')]);
    expect(good.results[0]).toMatchObject({ verdict: 'ok' });
    expect(engine.quote(cart('GOOD000000001')).lines[0]!.issues.filter((i) => i.code === 'MARKING_ASL')).toEqual([]);

    const sold = await engine.aslCheck([scanned('SOLD000000001')]);
    expect(sold.results[0]).toMatchObject({ verdict: 'negative', message: 'Kod muomaladan chiqarilgan (avval sotilgan)' });
    const quote = engine.quote(cart('SOLD000000001'));
    expect(quote.lines[0]!.issues.find((i) => i.code === 'MARKING_ASL')).toMatchObject({ blocking: false });
    expect(quote.blocking).toBe(false);

    // Ogohlantirish rejimida sotiladi; tugun buni qayd qiladi.
    const sale = await engine.checkout(cart('SOLD000000001'), [{ method: 'cash', amount: 53_000_00 }]);
    // Chekning label rekviziti: 31 belgilik identifikatsiya kodi, GS siz kelgan skaner satridan.
    expect(fiscal.received.at(-1)!.items[0]!.markingLabels).toEqual([ic('SOLD000000001')]);
    expect(sale.lines[0]!.markingCodes[0]).toContain(GS);
    await engine.sync();
    const alerts = (await admin('GET', '/alerts')).items;
    expect(alerts.some((a: any) => a.kind === 'ASL_SOLD_NEGATIVE' && /muomaladan chiqarilgan/.test(a.message))).toBe(true);
  });

  it('"to\'xtatish" rejimida salbiy kod sotilmaydi', async () => {
    await admin('PATCH', '/org/settings', { aslBelgisi: { sale: 'block' } });
    await engine.sync();
    await engine.aslCheck([scanned('SUPP000000001')]);
    const quote = engine.quote(cart('SUPP000000001'));
    expect(quote.blocking).toBe(true);
    expect(quote.lines[0]!.issues.find((i) => i.code === 'MARKING_ASL')!.message).toMatch(/boshqa tashkilot nomida/);
    await expect(engine.checkout(cart('SUPP000000001'), [{ method: 'cash', amount: 53_000_00 }])).rejects.toThrow(/Asl Belgisi/);
  });

  it('internet/tugun yo\'q: Asl Belgisi javobi kelmagan kod ichki tekshiruv bilan sotiladi', async () => {
    asl.state.online = false; // tugunning interneti yo'q
    const r1 = await engine.aslCheck([scanned('OFFL000000001')]);
    expect(r1.results[0]!.verdict).toBe('unknown');
    online = false; // kassa tugunni ham ko'rmaydi
    const r2 = await engine.aslCheck([scanned('OFFL000000001')]);
    expect(r2).toMatchObject({ enabled: true, results: [] });
    expect(r2.error).toMatch(/ichki tekshiruv/);
    const quote = engine.quote(cart('OFFL000000001'));
    expect(quote.blocking).toBe(false);
    const sale = await engine.checkout(cart('OFFL000000001'), [{ method: 'cash', amount: 53_000_00 }]);
    expect(sale.total).toBe(53_000_00);
    expect((await engine.status()).pendingEvents).toBeGreaterThan(0);
    online = true;
    asl.state.online = true;
    expect((await engine.sync()).ok).toBe(true);
  });
});
