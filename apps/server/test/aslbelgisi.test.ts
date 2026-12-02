/**
 * Tugun ↔ Asl Belgisi (soxta API bilan): kalitni ulash, kirimda tekshirish, quti kodini yoyish, kassa tekshiruvi.
 * Soxta API javoblari hujjat misollaridan (fake-asl.ts) — haqiqiy tizim bilan solishtirilmagan.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';
import type { App } from '../src/http.ts';
import { createFakeAsl } from './fake-asl.ts';

const GS = '\u001d';
const GTIN = '04601234567893';
const TIN = '301234567';
const KEY = 'c09d906f-1111-4ae5-2222-61c0934bcd59';
const ic = (serial: string) => `01${GTIN}21${serial}`;
const full = (serial: string) => `${ic(serial)}${GS}91EE06${GS}92${'A'.repeat(44)}`;
const SSCC = '00046012345678900017';

const asl = createFakeAsl({ apiKey: KEY, tin: TIN });
let db: Db;
let app: App;
let token = '';
let registerAuth = '';
let clock = Date.parse('2026-11-28T05:00:00Z');
const s: Record<string, string> = {};

async function call<T = any>(method: string, url: string, body?: unknown, auth = `Bearer ${token}`): Promise<{ status: number; body: T }> {
  const res = await app.http.inject({ method: method as 'GET', url, payload: body as object, headers: { authorization: auth } });
  return { status: res.statusCode, body: res.body ? (JSON.parse(res.body) as T) : (undefined as T) };
}
async function ok<T = any>(method: string, url: string, body?: unknown, auth?: string): Promise<T> {
  const res = await call<T>(method, url, body, auth);
  if (res.status >= 300) throw new Error(`${method} ${url} → ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body;
}
const receiptLine = (serials: string[], extra: object = {}) => ({
  productId: s.product, series: 'S-2026', expiryDate: '2028-01-31', units: serials.length * 10,
  basePrice: 40_000_00, purchasePrice: 47_000_00, retailPrice: 53_000_00, codes: serials.map(full), ...extra,
});
const draft = async (serials: string[]) =>
  (await ok('POST', '/documents', { kind: 'receipt', branchId: s.branch, docDate: '2026-11-28', locationId: s.sale, partnerId: s.partner, lines: [receiptLine(serials)] })).id as string;

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  app = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, aslFetch: asl.fetchImpl, now: () => new Date(clock) });
  const setup = await ok('POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: TIN, branchName: 'Chilonzor', branchAddress: 'Toshkent', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' }, '');
  s.branch = setup.branchId;
  token = (await ok('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' }, '')).token;
  for (const l of (await ok('GET', '/branches')).locations) s[l.kind] = l.id;
  s.product = (await ok('POST', '/products', { tradeName: 'Amoksiklav 625 mg', mxikCode: '03004001001000000', packageCode: '1500001', unitName: 'tabletka', packSize: 10, divisible: true, rx: true, marked: true, barcodes: [GTIN] })).id;
  s.partner = (await ok('POST', '/partners', { name: 'Grand Pharm', tin: '305555555' })).id;

  // Asl Belgisidagi holat: bizniki (muomalada), yetkazib beruvchida qolgan, sotilgan, qabulni kutayotgan, quti.
  asl.codes.set(ic('OWN0000000001'), {
    owner: TIN, status: 'INTRODUCED', expirationDate: '2028-01-31T18:59:00Z', productSeries: 'S-2026',
    history: [{
      eventBusinessDate: '2026-11-20T07:47:54Z', eventDate: '2026-11-20T07:50:26.049Z', eventType: 'OWNER_CHANGE', eventSourceId: 'e-1', codeStateChanged: true,
      documentType: 'ORIGINAL_INVOICE', externalDocId: 'EHF-77', senderTin: '305555555', senderName: { uz: 'Grand Pharm MChJ' }, receiverTin: TIN,
      eventDescription: { eventOwnerChangeShortResponse: { receiverTin: TIN, receiverName: { uz: 'Shifo Farm MChJ' } } },
    }],
  });
  asl.codes.set(ic('OWN0000000002'), { owner: TIN, status: 'INTRODUCED', expirationDate: '2028-03-31T18:59:00Z', productSeries: 'BOSHQA' });
  asl.codes.set(ic('SUP0000000001'), { owner: '305555555', status: 'INTRODUCED' });
  asl.codes.set(ic('OLD0000000001'), { owner: TIN, status: 'WITHDRAWN' });
  asl.codes.set(ic('WAIT000000001'), { owner: TIN, status: 'INTRODUCED', extendedStatus: 'WAIT_SHIPMENT' });
  asl.codes.set(SSCC, { owner: TIN, status: 'INTRODUCED', packageType: 'BOX_LV_1', children: [ic('BOX0000000001'), ic('BOX0000000002')] });
  for (const serial of ['BOX0000000001', 'BOX0000000002', 'POS0000000001']) asl.codes.set(ic(serial), { owner: TIN, status: 'INTRODUCED' });
});
afterAll(async () => {
  await app.http.close();
  await db.close();
});

describe('Asl Belgisi', () => {
  it('ulanmagan holatda: kirim odatdagidek, tekshiruv aniq xabar beradi', async () => {
    expect((await ok('GET', '/asl/connection')).configured).toBe(false);
    const id = await draft(['NEW0000000001']);
    const res = await call('POST', `/documents/${id}/asl-check`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ASL_NOT_CONNECTED');
    await ok('POST', `/documents/${id}/post`);
  });

  it('API kalit: noto\'g\'ri kalit saqlanadi, lekin xato ko\'rsatiladi va kalit hech qayerda qaytmaydi', async () => {
    const bad = await ok('PUT', '/asl/connection', { env: 'stage', apiKey: 'yaroqsiz-kalit-0000000000' });
    expect(bad.configured).toBe(true);
    expect(bad.lastCheckOk).toBe(false);
    expect(bad.lastError).toMatch(/yaroqsiz/);
    expect(JSON.stringify(bad)).not.toContain('yaroqsiz-kalit');

    const good = await ok('PUT', '/asl/connection', { env: 'stage', apiKey: KEY });
    expect(good).toMatchObject({ configured: true, env: 'stage', baseUrl: 'https://xtrace.stage.aslbelgisi.uz', lastCheckOk: true, lastError: null });
    expect(good.keyExpiresOn).toBe('2027-02-01T23:59:59.000Z');
    expect(good.keyDaysLeft).toBeGreaterThan(60);
    expect(JSON.stringify(good)).not.toContain(KEY);
    // Boshqa tashkilot kaliti: STIR mos emasligi aniq aytiladi; "Asl Belgisidagi STIR" bilan tuzatiladi.
    const other = await ok('PUT', '/asl/connection', { env: 'stage', tin: '309999999' });
    expect(other).toMatchObject({ lastCheckOk: false, tin: '309999999', partyTin: '309999999', orgTin: TIN });
    expect(other.lastError).toMatch(/309999999 ga tegishli emas/);
    expect((await ok('PUT', '/asl/connection', { env: 'stage', tin: null })).lastCheckOk).toBe(true);
    // Kabinetdan "Bearer " va qo'shtirnoq bilan nusxa olingan kalit ham qabul qilinadi.
    expect((await ok('PUT', '/asl/connection', { env: 'stage', apiKey: ` "Bearer ${KEY}" ` })).lastCheckOk).toBe(true);
    // Kalitni qayta kiritmasdan muhitni saqlash mumkin.
    expect((await ok('PUT', '/asl/connection', { env: 'stage' })).lastCheckOk).toBe(true);
  });

  it('kirim: egalik, holat, muddat va seriya tekshiriladi; "ogohlantirish" rejimida o\'tkaziladi va ogohlantirish yoziladi', async () => {
    const id = await draft(['OWN0000000001', 'OWN0000000002', 'SUP0000000001', 'NOT0000000001', 'WAIT000000001']);
    const check = await ok('POST', `/documents/${id}/asl-check`);
    expect(check.summary).toEqual({ ok: 2, negative: 3, unknown: 0 });
    const [line] = check.lines;
    const by = (serial: string) => line.results.find((r: any) => r.code === full(serial));
    expect(by('OWN0000000001')).toMatchObject({ verdict: 'ok', issues: [] });
    // Muddat va seriya farqi — faqat ma'lumot, to'xtatmaydi.
    expect(by('OWN0000000002').verdict).toBe('ok');
    expect(by('OWN0000000002').issues.map((i: any) => i.code).sort()).toEqual(['ASL_EXPIRY_MISMATCH', 'ASL_SERIES_MISMATCH']);
    expect(by('SUP0000000001').issues[0].code).toBe('ASL_OTHER_OWNER');
    expect(by('NOT0000000001').issues[0].code).toBe('ASL_NOT_FOUND');
    expect(by('WAIT000000001').issues[0].code).toBe('ASL_WAIT_SHIPMENT');
    // So'rovda identifikatsiya kodi (kripto-dumsiz) va dorixona STIRi ketadi.
    const ownerCall = asl.calls.find((c) => c.path.endsWith('/owner-check'))!;
    expect(ownerCall.body).toMatchObject({ ownerTin: TIN });
    expect((ownerCall.body as any).codes).toContain(ic('OWN0000000001'));

    await ok('POST', `/documents/${id}/post`);
    const alerts = await ok('GET', '/alerts');
    expect(alerts.items.some((a: any) => a.kind === 'ASL_RECEIPT_NEGATIVE' && /3 ta kod/.test(a.message))).toBe(true);
  });

  it('kirim: "to\'xtatish" rejimida salbiy kod bilan o\'tkazilmaydi; tekshirilmagan kod to\'xtatilmaydi', async () => {
    await ok('PATCH', '/org/settings', { aslBelgisi: { receipt: 'block' } });
    const bad = await draft(['SUP0000000002']);
    asl.codes.set(ic('SUP0000000002'), { owner: '305555555', status: 'INTRODUCED' });
    await ok('POST', `/documents/${bad}/asl-check`);
    const res = await call('POST', `/documents/${bad}/post`);
    expect(res.status).toBe(422);
    expect(res.body.error.details.errors.some((e: any) => e.code === 'ASL_NEGATIVE')).toBe(true);

    // Yetkazib beruvchi EHF ni yubordi, dorixona qabul qildi → kod bizga o'tdi → qayta tekshirib o'tkaziladi.
    asl.codes.get(ic('SUP0000000002'))!.owner = TIN;
    await ok('POST', `/documents/${bad}/asl-check`);
    await ok('POST', `/documents/${bad}/post`);

    // Internet yo'q: tekshiruv bajarilmaydi, lekin kirim to'xtamaydi (natija — noma'lum).
    asl.state.online = false;
    const offline = await draft(['OFF0000000001']);
    const check = await ok('POST', `/documents/${offline}/asl-check`);
    expect(check.summary.unknown).toBe(1);
    expect(check.error).toMatch(/ulanib bo'lmadi/);
    await ok('POST', `/documents/${offline}/post`);
    asl.state.online = true;
    await ok('PATCH', '/org/settings', { aslBelgisi: { receipt: 'warn' } });
  });

  it('quti kodidan ichidagi qadoq kodlari olinadi', async () => {
    const res = await ok('POST', '/asl/expand', { code: SSCC });
    expect(res.codes).toEqual([ic('BOX0000000001'), ic('BOX0000000002')]);
    // Identifikatsiya kodi (kripto-dumsiz) ham kirim uchun yetarli.
    const { id } = await ok('POST', '/documents', { kind: 'receipt', branchId: s.branch, docDate: '2026-11-28', locationId: s.sale, partnerId: s.partner, lines: [{ ...receiptLine([]), units: 20, codes: res.codes }] });
    expect((await ok('POST', `/documents/${id}/asl-check`)).summary).toEqual({ ok: 2, negative: 0, unknown: 0 });
    await ok('POST', `/documents/${id}/post`);
    expect((await call('POST', '/asl/expand', { code: '00046012345678900099' })).body.missing).toEqual(['00046012345678900099']);
  });

  it('GTIN bo\'yicha tovar tavsifi va kontragent holati', async () => {
    const product = await ok('GET', `/asl/product?gtin=${GTIN}`);
    expect(product.items[0]).toMatchObject({ gtin: GTIN, name: 'Amoksiklav 625 mg', productGroup: 'pharma', status: 'PUBLISHED' });
    expect(await ok('GET', '/asl/party/305555555')).toMatchObject({ registered: true, productGroups: ['pharma', 'medicals'] });
    expect((await ok('GET', '/asl/party/309999999')).registered).toBe(false);
  });

  it('kassa: tugun orqali tekshiruv, kesh, oflayn va kutish vaqti', async () => {
    s.register = (await ok('POST', '/registers', { branchId: s.branch, name: 'Kassa 1', saleLocationId: s.sale, quarantineLocationId: s.quarantine })).id;
    const { code } = await ok('POST', `/registers/${s.register}/activation-code`);
    registerAuth = `Register ${(await ok('POST', '/pos/activate', { code }, '')).token}`;
    const sync = await ok('GET', '/pos/sync', undefined, registerAuth);
    expect(sync.config.asl).toMatchObject({ enabled: true, sale: 'warn', saleTimeoutMs: 2000 });

    const res = await ok('POST', '/pos/asl-check', { codes: [full('POS0000000001'), full('OLD0000000001'), full('SUP0000000001')] }, registerAuth);
    expect(res.enabled).toBe(true);
    expect(res.results.map((r: any) => r.verdict)).toEqual(['ok', 'negative', 'negative']);
    expect(res.results[1].issues[0].code).toBe('ASL_WITHDRAWN');
    expect(res.results[2].issues[0].code).toBe('ASL_OTHER_OWNER');
    expect(res.results[0].source).toBe('api');

    // Yaqinda tekshirilgan kod qayta so'ralmaydi (internet bo'lmasa ham natija bor).
    asl.state.online = false;
    const cached = await ok('POST', '/pos/asl-check', { codes: [full('POS0000000001'), full('NEW0000000099')] }, registerAuth);
    expect(cached.results[0]).toMatchObject({ verdict: 'ok', source: 'cache' });
    expect(cached.results[1]).toMatchObject({ verdict: 'unknown', source: 'none' });
    expect(cached.error).toBeTruthy();
    asl.state.online = true;

    // Asl Belgisi sekin: tugun belgilangan vaqtdan ortiq kutmaydi.
    await ok('PATCH', '/org/settings', { aslBelgisi: { saleTimeoutMs: 300 } });
    asl.state.delayMs = 2000;
    const started = Date.now();
    const slow = await ok('POST', '/pos/asl-check', { codes: [full('SLOW000000001')] }, registerAuth);
    expect(Date.now() - started).toBeLessThan(1500);
    expect(slow.results[0].verdict).toBe('unknown');
    expect(slow.error).toMatch(/kutish vaqti/);
    asl.state.delayMs = 0;

    // Kassada tekshiruv o'chirilgan bo'lsa tugun Asl Belgisiga chiqmaydi.
    await ok('PATCH', '/org/settings', { aslBelgisi: { sale: 'off' } });
    expect((await ok('POST', '/pos/asl-check', { codes: [full('POS0000000001')] }, registerAuth)).enabled).toBe(false);
    await ok('PATCH', '/org/settings', { aslBelgisi: { sale: 'warn', saleTimeoutMs: 2000 } });
  });

  it('«Kodni sinash»: koddan o\'qilgani, bizning baza, Asl Belgisi xulosasi va ishlovsiz javoblar', async () => {
    // GS siz skanerlangan (haqiqiy skanerdagidek) kod.
    const scanned = full('OWN0000000001').replaceAll(GS, '');
    // Dorilar ma'lumotnomasidagi yozuv (odatda ishga tushishda fayldan yuklanadi).
    await db.query(
      `insert into drug_catalog (mxik_code, name, maker, form, gtin, unit_name, pack_size, reg_number, reg_maker, reg_country, rx, reg_valid_until, search)
       values ('03004001001000000', 'Amoksiklav', 'Lek d.d.', '625 mg, tabletka, №14', $1, 'tabletka', 14, 'DV/X 01234/05/21', 'Lek d.d.', 'Sloveniya', 'rx', '2028-05-01', 'amoksiklav')`,
      [GTIN],
    );
    const res = await ok('POST', '/asl/inspect', { code: scanned });
    expect(res.local.reference).toMatchObject({ name: 'Amoksiklav', maker: 'Lek d.d.', packSize: 14, regCountry: 'Sloveniya', rx: 'rx', matchedBy: 'gtin' });
    expect(res.decoded).toMatchObject({ recognized: true, gtin: GTIN, serial: 'OWN0000000001', fiscalLabel: ic('OWN0000000001'), hasCrypto: true });
    expect(res.local.product.name).toBe('Amoksiklav 625 mg');
    expect(res.local.marking.status).toBe('in_stock');
    expect(res.evaluation.verdict).toBe('ok');
    expect(res.evaluation.info).toMatchObject({ status: 'INTRODUCED', ownedByUs: true, expirationDate: '2028-01-31' });
    expect(res.product.name).toBe('Amoksiklav 625 mg');
    expect(res.raw.ownerCheck.ok).toBe(true);
    expect(res.raw.publicInfo.data[0].code).toBe(ic('OWN0000000001'));
    expect(res.raw.verify.data[0].verified).toBe(true);
    // Barcha olinadigan ma'lumot bitta tuzilmada: kod (§9.1 + §9.2), tarix, to'liq kartochka (§10.3 atributlari bilan).
    expect(res.details.code).toMatchObject({
      issuer: { tin: '307797292', name: '"PHARM ISHLAB CHIQARUVCHI" MCHJ' }, owner: { tin: TIN, name: 'Shifo Farm MChJ' },
      productionDate: '2026-01-05T00:00:00Z', productSeries: 'S-2026', manufacturerCountry: 'SI', productId: 'p-1',
      categoryId: 'category_pharma_medicines', customsDeclaration: { number: '26001/11012026/0001234' }, parentCode: '00046012345678900099',
    });
    expect(res.details.history).toHaveLength(1);
    expect(res.details.history[0]).toMatchObject({ eventType: 'OWNER_CHANGE', documentType: 'ORIGINAL_INVOICE', sender: { tin: '305555555', name: 'Grand Pharm MChJ' }, receiver: { tin: TIN, name: 'Shifo Farm MChJ' }, details: { receiverTin: `${TIN} (Shifo Farm MChJ)` } });
    expect(res.details.card).toMatchObject({
      id: 'p-1', name: 'Amoksiklav 625 mg', nameRu: 'Амоксиклав', productGroup: { code: 'pharma' }, category: { name: 'Dori vositalari' },
      tnved: { code: '3004900002' }, status: { code: 'PUBLISHED', name: 'Nashr etilgan' },
      // Kartochka egasining nomi §10.2 da bo'sh kelgan — §12.1 dan to'ldirildi.
      applicant: { tin: '307797292', name: '"PHARM ISHLAB CHIQARUVCHI" MCHJ' },
    });
    expect(res.details.card.attributes).toEqual([
      { code: 'manufacturer', name: 'Ishlab chiqaruvchi', value: 'Lek d.d.', unit: null },
      { code: 'quantity_in_pack', name: 'Qadoqdagi soni', value: '14', unit: 'dona' },
      { code: 'dosage_form', name: 'Dori shakli', value: 'tabletka', unit: null },
      { code: 'product_photo', name: 'Mahsulot fotosurati', value: '1 ta fayl', unit: null, files: ['6d816783-e1d6-4682-81b7-d8844678885e.png'] },
    ]);
    // §10.4: rasm tugun orqali; turi fayl boshidan aniqlanadi; noto'g'ri nom rad etiladi.
    const photo = await app.http.inject({ method: 'GET', url: '/asl/product-file/6d816783-e1d6-4682-81b7-d8844678885e.png', headers: { authorization: `Bearer ${token}` } });
    expect(photo.statusCode).toBe(200);
    expect(photo.headers['content-type']).toBe('image/png');
    expect(photo.rawPayload[0]).toBe(0x89);
    expect((await call('GET', '/asl/product-file/..%2Fsecret')).status).toBe(400);
    expect((await call('GET', '/asl/product-file/00000000-0000-0000-0000-000000000000.png')).status).toBe(404);
    expect(res.raw.productCard.ok).toBe(true);
    // Javoblarning birortasida kalit yo'q.
    expect(JSON.stringify(res)).not.toContain(KEY);

    const other = await ok('POST', '/asl/inspect', { code: full('SUP0000000001') });
    expect(other.evaluation.issues[0].code).toBe('ASL_OTHER_OWNER');
    expect(other.local.marking.status).toBe('in_stock'); // "ogohlantirish" rejimida kirim qilingan edi
    // Boshqa egadagi kod: §9.2 berilmaydi, lekin §9.1 (emitent, sanalar) va kartochka baribir ko'rinadi.
    expect(other.details.code.owner).toBeNull();
    expect(other.details.code.issuer.tin).toBe('307797292');
    expect(other.details.card.name).toBe('Amoksiklav 625 mg');
    expect((await ok('POST', '/asl/inspect', { code: 'salom dunyo' })).decoded.recognized).toBe(false);
  });

  it('kalitni o\'chirish: kassa va kirim ichki tekshiruvga qaytadi', async () => {
    clock += 3600_000;
    const off = await ok('DELETE', '/asl/connection');
    expect(off.configured).toBe(false);
    // Ulanmagan holatda ham «Kodni sinash» koddan o'qilganini va dorilar ma'lumotnomasini ko'rsatadi.
    const offline = await ok('POST', '/asl/inspect', { code: full('OWN0000000001') });
    expect(offline.connected).toBe(false);
    expect(offline.details).toBeNull();
    expect(offline.local.reference.name).toBe('Amoksiklav');
    expect((await ok('POST', '/pos/asl-check', { codes: [full('POS0000000001')] }, registerAuth)).enabled).toBe(false);
    expect((await ok('GET', '/pos/sync', undefined, registerAuth)).config.asl.enabled).toBe(false);
  });
});
