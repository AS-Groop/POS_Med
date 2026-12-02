import { randomUUID } from 'node:crypto';
import { type PosEvent, type PosSale, type ReceiptLineInput, type SyncPullResponse, computeReceipt } from '@pos-med/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Db, createPgliteDb, migrate } from '../src/db.ts';
import type { App } from '../src/http.ts';

const GS = '\u001d';
const GTIN_RX = '04601234567893';
const GTIN_OTC = '04780000000014';
const code = (gtin: string, serial: string, expiry?: string) => `01${gtin}${expiry ? `17${expiry}` : ''}21${serial}${GS}91EE06${GS}92dGVzdA==`;

let db: Db;
let app: App;
let token = '';
const state: Record<string, string> = {};

async function call<T = any>(method: string, url: string, body?: unknown, auth: string = `Bearer ${token}`, headers: Record<string, string> = {}): Promise<{ status: number; body: T }> {
  const res = await app.http.inject({ method: method as 'GET', url, payload: body as object, headers: { authorization: auth, ...headers } });
  return { status: res.statusCode, body: res.body ? (JSON.parse(res.body) as T) : (undefined as T) };
}
async function ok<T = any>(method: string, url: string, body?: unknown, auth?: string): Promise<T> {
  const res = await call<T>(method, url, body, auth);
  if (res.status >= 300) throw new Error(`${method} ${url} → ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body;
}

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  app = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'a'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true });
});
afterAll(async () => {
  await app.http.close();
  await db.close();
});

describe('server', () => {
  it('birinchi sozlash va kirish', async () => {
    const setup = await ok('POST', '/setup', {
      orgName: 'Shifo Farm MChJ', tin: '301234567', branchName: 'Chilonzor filiali', branchAddress: 'Toshkent sh., Chilonzor 5',
      ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345',
    });
    state.orgId = setup.orgId;
    state.branchId = setup.branchId;
    expect((await call('POST', '/setup', {})).status).toBe(400);

    expect((await call('POST', '/auth/login', { login: 'egasi', password: 'xato' })).status).toBe(401);
    const login = await ok('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' });
    token = login.token;
    const me = await ok('GET', '/auth/me');
    expect(me.org.settings.offline.limitHours).toBe(48); // 943-son qaror
    expect(me.org.settings.pricing.rxRetailMarkupCapBp).toBe(2000);

    const { locations } = await ok('GET', '/branches');
    for (const l of locations) state[`loc_${l.kind}`] = l.id;
    expect(Object.keys(state).filter((k) => k.startsWith('loc_')).length).toBe(3);
    expect((await call('GET', '/products', undefined, 'Bearer yaroqsiz')).status).toBe(401);
  });

  it('tovar va kontragent ma\'lumotnomasi', async () => {
    state.rx = (
      await ok('POST', '/products', {
        tradeName: 'Amoksiklav 625 mg', inn: 'Amoksitsillin + klavulan kislotasi', form: 'tabletka', dosage: '625 mg',
        mxikCode: '03004001001000000', packageCode: '1500001', unitName: 'tabletka', packSize: 10, divisible: true,
        vatRateBp: 1200, rx: true, marked: true, barcodes: [GTIN_RX.slice(1)],
      })
    ).id;
    state.otc = (await ok('POST', '/products', { tradeName: 'Vitamin C 500', packSize: 1, vatRateBp: 1200, barcodes: [GTIN_OTC], minStockUnits: 5, mxikCode: '03004002001000000', packageCode: '1500002' })).id;
    expect((await call('POST', '/products', { tradeName: 'X', barcodes: ['4601234567890'] })).status).toBe(400);
    expect((await call('POST', '/products', { tradeName: 'Y', barcodes: [GTIN_RX] })).status).toBe(400);
    const found = await ok('GET', `/products?q=${GTIN_RX.slice(1)}`);
    expect(found.items).toHaveLength(1);
    expect(found.items[0].barcodes).toEqual([GTIN_RX]);
    // Qidiruvga markirovka kodi skanerlansa undagi GTIN bo'yicha topiladi (GS siz kelgan satr ham).
    const scanned = await ok('GET', `/products?q=${encodeURIComponent(code(GTIN_RX, 'QIDIRUV0000001').replaceAll(GS, ''))}`);
    expect(scanned.items.map((p: { id: string }) => p.id)).toEqual([state.rx]);
    // Birlik tanlovi: dorixonada ishlatilgan birliklar (standart 'dona' — Vitamin C da birlik berilmagan).
    expect((await ok('GET', '/products/unit-names')).items).toEqual(['dona', 'tabletka']);
    state.partner = (await ok('POST', '/partners', { name: 'Grand Pharm Trade', tin: '305555555' })).id;
  });

  it('kirim: narx chegarasi va markirovka tekshiruvi, keyin o\'tkazish', async () => {
    const line = {
      productId: state.rx, series: 'A2401', expiryDate: '2028-02-29', units: 30, basePrice: 40_000_00, purchasePrice: 47_000_00,
      retailPrice: 60_000_00, codes: [code(GTIN_RX, 'S000000000001'), code(GTIN_RX, 'S000000000002')],
    };
    const doc = { kind: 'receipt', branchId: state.branchId, docDate: '2026-11-27', locationId: state.loc_sale, partnerId: state.partner, supplierDocNo: 'HF-77', lines: [line, { productId: state.otc, series: 'V1', expiryDate: '2027-01-10', units: 20, purchasePrice: 8_000_00, retailPrice: 10_000_00 }] };
    const created = await ok('POST', '/documents', doc);
    state.receipt = created.id;
    expect(created.number).toBe('K-2026-000001');

    const failed = await call('POST', `/documents/${created.id}/post`);
    expect(failed.status).toBe(422);
    const codes = failed.body.error.details.errors.map((e: { code: string }) => e.code);
    expect(codes).toContain('MARKUP_CAP'); // 40 000 × 1.2 × 1.12 = 53 760 dan yuqori
    expect(codes).toContain('MARKING_COUNT'); // 3 qadoq, 2 kod
    expect((await ok('GET', '/stock')).items).toHaveLength(0);

    line.retailPrice = 53_700_00;
    line.codes.push(code(GTIN_RX, 'S000000000003'));
    await ok('PUT', `/documents/${created.id}`, doc);
    await ok('POST', `/documents/${created.id}/post`);
    expect((await call('POST', `/documents/${created.id}/post`)).status).toBe(409);

    const stock = (await ok('GET', '/stock')).items;
    expect(stock.map((s: any) => [s.productName, s.units, s.codesInStock])).toEqual([['Amoksiklav 625 mg', 30, 3], ['Vitamin C 500', 20, 0]]);
    state.batchRx = stock[0].batchId;
    state.batchOtc = stock[1].batchId;
    // Qisqa muddatli tovar haqida ogohlantirish yaratilgan.
    expect((await ok('GET', '/alerts')).items.some((a: any) => a.kind === 'SHORT_EXPIRY_RECEIVED')).toBe(true);
  });

  it('narxni o\'zgartirish chegaraga bo\'ysunadi', async () => {
    expect((await call('PATCH', `/batches/${state.batchRx}/price`, { retailPrice: 53_761_00 })).status).toBe(400);
    await ok('PATCH', `/batches/${state.batchRx}/price`, { retailPrice: 53_000_00, reason: 'Aksiya' });
    expect((await call('PATCH', `/batches/${state.batchOtc}/price`, { retailPrice: 7_000_00 })).status).toBe(400);
  });

  it('boshqa tashkilot ma\'lumotni ko\'rmaydi (RLS)', async () => {
    process.env.SETUP_TOKEN = 'operator-token';
    const res = await call('POST', '/setup', { orgName: 'Boshqa Dorixona', tin: '309999999', branchName: 'Markaz', branchAddress: 'Samarqand', ownerLogin: 'boshqa', ownerName: 'Karimov', ownerPassword: 'Parol-67890' }, '', { 'x-setup-token': 'operator-token' });
    expect(res.status).toBe(200);
    const other = (await ok('POST', '/auth/login', { login: 'boshqa', password: 'Parol-67890' })).token;
    expect((await ok('GET', '/products', undefined, `Bearer ${other}`)).items).toHaveLength(0);
    expect((await call('GET', `/products/${state.rx}`, undefined, `Bearer ${other}`)).status).toBe(404);
    expect((await call('PATCH', `/batches/${state.batchRx}/price`, { retailPrice: 50_000_00 }, `Bearer ${other}`)).status).toBe(404);
    // RLS ilova kodidan mustaqil ishlaydi: tashkilot kontekstida bevosita so'rov ham ko'rmaydi.
    const leaked = await db.tenant(res.body.orgId, (q) => q.query('select id from products'));
    expect(leaked.rows).toHaveLength(0);
  });

  let registerAuth = '';
  let shiftId = '';
  let saleNumber = 0;
  function saleEvent(lines: (ReceiptLineInput & { originalLineId?: string })[], extra: Partial<PosSale> = {}): PosEvent & { kind: 'sale' } {
    const totals = computeReceipt(lines);
    saleNumber += 1;
    const sale: PosSale = {
      id: randomUUID(), type: 'sale', shiftId, cashierId: state.cashier!, number: saleNumber, createdAt: '2026-11-27T10:00:00+05:00',
      lines: lines.map((l, i) => ({
        id: randomUUID(), productId: l.productId, batchId: l.batchId, units: l.units, packSize: l.packSize, packPrice: l.packPrice, vatRateBp: l.vatRateBp,
        ...totals.lines[i]!, markingCodes: l.markingCodes ?? [], prescription: l.prescription ?? null, originalLineId: l.originalLineId ?? null,
      })),
      payments: [{ method: 'cash', amount: totals.total }],
      subtotal: totals.subtotal, discountTotal: totals.discountTotal, total: totals.total, vatTotal: totals.vatTotal, change: 0,
      originalSaleId: null, fiscal: { mode: 'test', status: 'not_fiscal', notice: 'SINOV' }, offline: false, ...extra,
    };
    return { kind: 'sale', id: sale.id, sale };
  }

  it('kassani faollashtirish va to\'liq sinxron', async () => {
    state.cashier = (await ok('POST', '/users', { login: 'kassir1', fullName: 'Toshmatova Dilnoza', password: 'kassir-1', role: 'pharmacist', branchId: state.branchId })).id;
    expect((await call('POST', '/users', { login: 'kassir2', fullName: 'X Y', password: '123', role: 'pharmacist' })).status).toBe(400);
    state.register = (await ok('POST', '/registers', { branchId: state.branchId, name: 'Kassa 1', saleLocationId: state.loc_sale, quarantineLocationId: state.loc_quarantine })).id;
    const { code: activation } = await ok('POST', `/registers/${state.register}/activation-code`);
    const activated = await ok('POST', '/pos/activate', { code: activation }, '');
    registerAuth = `Register ${activated.token}`;
    expect((await call('POST', '/pos/activate', { code: activation }, '')).status).toBe(401); // kod bir martalik
    expect((await call('GET', '/pos/sync', undefined, 'Register yaroqsiz')).status).toBe(401);

    const sync = await ok<SyncPullResponse>('GET', '/pos/sync', undefined, registerAuth);
    state.cursor = sync.cursor;
    expect(sync.config).toMatchObject({ orgTin: '301234567', registerName: 'Kassa 1', offline: { limitHours: 48 } });
    expect(sync.products).toHaveLength(2);
    expect(sync.batches).toHaveLength(2);
    expect(sync.balances.map((b) => b.units).sort()).toEqual([20, 30]);
    expect(sync.markingCodes).toHaveLength(3);
    expect(sync.cashiers.map((c) => c.login).sort()).toEqual(['egasi', 'kassir1']);
    expect(sync.batches.find((b) => b.id === state.batchRx)?.retailPrice).toBe(53_000_00);
  });

  it('sotuvni qabul qilish: qoldiq, kodlar, idempotentlik, takroriy sotuv ogohlantirishi', async () => {
    shiftId = randomUUID();
    const rxLine = { productId: state.rx!, batchId: state.batchRx!, packSize: 10, packPrice: 53_000_00, vatRateBp: 1200 };
    const sale = saleEvent([
      // 1 to'liq qadoq + ikkinchi qadoqdan 3 tabletka
      { ...rxLine, units: 13, markingCodes: [code(GTIN_RX, 'S000000000001'), code(GTIN_RX, 'S000000000002')], prescription: { kind: 'electronic', number: 'R-15', verified: false } },
      { productId: state.otc!, batchId: state.batchOtc!, packSize: 1, packPrice: 10_000_00, vatRateBp: 1200, units: 2 },
    ]);
    state.saleId = sale.sale.id;
    state.saleLineId = sale.sale.lines[0]!.id;
    const events: PosEvent[] = [{ kind: 'shift_opened', id: randomUUID(), shiftId, cashierId: state.cashier!, at: '2026-11-27T09:00:00+05:00', openingCash: 100_000_00 }, sale];
    const push = await ok('POST', '/pos/push', { events }, registerAuth);
    expect(push.results.map((r: any) => r.status)).toEqual(['accepted', 'accepted']);
    expect(push.results[1].alerts).toEqual([]);

    const again = await ok('POST', '/pos/push', { events }, registerAuth);
    expect(again.results.map((r: any) => r.status)).toEqual(['duplicate', 'duplicate']);

    const stock = (await ok('GET', '/stock')).items;
    expect(stock.map((s: any) => [s.units, s.codesInStock])).toEqual([[17, 2], [18, 0]]);
    const codes = await db.tenant(state.orgId!, (q) => q.query<{ status: string; units_left: number }>('select status, units_left from marking_codes order by identity'));
    expect(codes.rows).toEqual([{ status: 'sold', units_left: 0 }, { status: 'opened', units_left: 7 }, { status: 'in_stock', units_left: 10 }]);

    // Boshqa kassa oflayn holatda o'sha kodni sotgan: server qayd qiladi va ogohlantiradi.
    const dup = saleEvent([{ ...rxLine, units: 10, markingCodes: [code(GTIN_RX, 'S000000000001')], prescription: { kind: 'electronic', number: 'R-16', verified: false } }], { offline: true });
    const res = await ok('POST', '/pos/push', { events: [dup] }, registerAuth);
    expect(res.results[0].status).toBe('accepted');
    expect(res.results[0].alerts).toEqual(expect.arrayContaining(['MARKING_DOUBLE_SALE', 'MARKING_MISSING']));

    // Buzilgan summa: qabul qilinadi, lekin kritik ogohlantirish.
    const bad = saleEvent([{ productId: state.otc!, batchId: state.batchOtc!, packSize: 1, packPrice: 10_000_00, vatRateBp: 1200, units: 1 }]);
    bad.sale.total -= 500;
    expect((await ok('POST', '/pos/push', { events: [bad] }, registerAuth)).results[0].alerts).toContain('TOTAL_MISMATCH');
    // Noto'g'ri format rad etiladi.
    expect((await ok('POST', '/pos/push', { events: [{ kind: 'sale', id: randomUUID() }] }, registerAuth)).results[0].status).toBe('rejected');
  });

  it('qo\'shimcha sinxron faqat o\'zgarganini qaytaradi', async () => {
    const sync = await ok<SyncPullResponse>('GET', `/pos/sync?cursor=${state.cursor}`, undefined, registerAuth);
    expect(sync.products).toHaveLength(0);
    expect(sync.balances.find((b) => b.batchId === state.batchRx)?.units).toBe(7);
    expect(sync.markingCodes.length).toBeGreaterThanOrEqual(2);
    const idle = await ok<SyncPullResponse>('GET', `/pos/sync?cursor=${sync.cursor}`, undefined, registerAuth);
    expect(idle.balances).toHaveLength(0);
    // Noma'lum epoxa → to'liq sinxron.
    expect((await ok<SyncPullResponse>('GET', '/pos/sync?cursor=eski:5', undefined, registerAuth)).products).toHaveLength(2);
  });

  it('qaytarish karantinga tushadi', async () => {
    const refund = saleEvent(
      [{ productId: state.rx!, batchId: state.batchRx!, packSize: 10, packPrice: 53_000_00, vatRateBp: 1200, units: 10, markingCodes: [code(GTIN_RX, 'S000000000001')], originalLineId: state.saleLineId }],
      { type: 'refund', originalSaleId: state.saleId! },
    );
    const res = await ok('POST', '/pos/push', { events: [refund] }, registerAuth);
    expect(res.results[0]).toMatchObject({ status: 'accepted' });
    const quarantine = (await ok('GET', `/stock?locationId=${state.loc_quarantine}`)).items;
    expect(quarantine).toHaveLength(1);
    expect(quarantine[0]).toMatchObject({ units: 10, locationKind: 'quarantine' });
    const row = await db.tenant(state.orgId!, (q) => q.query<{ status: string }>("select status from marking_codes where identity like '%S000000000001'"));
    expect(row.rows[0]?.status).toBe('returned');
  });

  it('ko\'chirish, hisobdan chiqarish, inventarizatsiya', async () => {
    const base = { branchId: state.branchId, docDate: '2026-11-27' };
    // Qoldiqdan ko'p ko'chirib bo'lmaydi.
    const tooMuch = await ok('POST', '/documents', { ...base, kind: 'transfer', locationId: state.loc_sale, toLocationId: state.loc_storage, lines: [{ productId: state.otc, batchId: state.batchOtc, units: 500 }] });
    expect((await call('POST', `/documents/${tooMuch.id}/post`)).status).toBe(409);
    await ok('POST', `/documents/${tooMuch.id}/cancel`);

    const transfer = await ok('POST', '/documents', { ...base, kind: 'transfer', locationId: state.loc_sale, toLocationId: state.loc_storage, lines: [{ productId: state.otc, batchId: state.batchOtc, units: 5 }] });
    await ok('POST', `/documents/${transfer.id}/post`);

    // Karantindagi qaytgan qadoqni hisobdan chiqarish (kod bilan).
    const writeOff = await ok('POST', '/documents', { ...base, kind: 'write_off', locationId: state.loc_quarantine, reason: 'Xaridordan qaytgan, sotuvga yaroqsiz', lines: [{ productId: state.rx, batchId: state.batchRx, units: 10, codes: [code(GTIN_RX, 'S000000000001')] }] });
    await ok('POST', `/documents/${writeOff.id}/post`);
    expect((await ok('GET', `/stock?locationId=${state.loc_quarantine}`)).items).toHaveLength(0);

    const inv = await ok('POST', '/inventory/start', { ...base, locationId: state.loc_sale });
    const invDoc = await ok('GET', `/documents/${inv.id}`);
    const otcLine = invDoc.lines.find((l: any) => l.productId === state.otc);
    expect(otcLine.bookUnits).toBe(12); // 20 − 2 − 1 − 5
    await ok('PUT', `/documents/${inv.id}`, {
      kind: 'inventory', ...base, locationId: state.loc_sale,
      lines: invDoc.lines.map((l: any) => ({ productId: l.productId, batchId: l.batchId, bookUnits: l.bookUnits, units: l.productId === state.otc ? 11 : l.units })),
    });
    await ok('POST', `/documents/${inv.id}/post`);
    const sale = (await ok('GET', `/stock?locationId=${state.loc_sale}&productId=${state.otc}`)).items;
    expect(sale[0].units).toBe(11);

    const movements = (await ok('GET', `/batches/${state.batchOtc}/movements`)).items.map((m: any) => m.kind);
    expect(movements).toEqual(expect.arrayContaining(['receipt', 'sale', 'transfer_out', 'transfer_in', 'inventory_shortage']));
    // O'tkazilgan kirimni tovarga tegilgach bekor qilib bo'lmaydi.
    expect((await call('POST', `/documents/${state.receipt}/cancel`)).status).toBe(409);
  });

  it('seriyani bloklash kassaga yetib boradi', async () => {
    const before = await ok<SyncPullResponse>('GET', '/pos/sync', undefined, registerAuth);
    await ok('POST', '/recalls', { productId: state.rx, series: 'A2401', blocked: true, reason: 'Regulyator xati №15' });
    const after = await ok<SyncPullResponse>('GET', `/pos/sync?cursor=${before.cursor}`, undefined, registerAuth);
    expect(after.batches.find((b) => b.id === state.batchRx)?.blocked).toBe(true);
  });

  it('EHF JSON importi → kirim qoralamasi', async () => {
    const raw = {
      FacturaId: 'abc123', FacturaDoc: { FacturaNo: 'HF-901', FacturaDate: '2026-11-26' }, SellerTin: '305555555', Seller: { Name: 'Grand Pharm Trade' }, BuyerTin: '301234567',
      ProductList: {
        Products: [
          { OrdNo: 1, Name: 'Amoksiklav tab. 625mg №10', CatalogCode: '03004001001000000', PackageCode: '1500001', Barcode: GTIN_RX.slice(1), Serial: 'B2502', BaseSumma: '41000.00', ProfitRate: '12', DispenseType: 1, Count: '2', Summa: '42857.14', DeliverySum: '85714.28', VatRate: '12', VatSum: '10285.72', DeliverySumWithVat: '96000.00', Marks: { ProductType: 2, KIZ: [code(GTIN_RX, 'N000000000001', '280131'), code(GTIN_RX, 'N000000000002', '280131')] } },
          { OrdNo: 2, Name: 'Noma\'lum malham', CatalogCode: '03004009001000000', PackageCode: '1', Count: '5', DeliverySumWithVat: '50000.00', VatRate: '12' },
        ],
      },
    };
    const imported = await ok('POST', '/edo/import-json', { raw });
    const view = await ok('GET', `/edo/documents/${imported.id}`);
    expect(view.lines.map((l: any) => l.matchedBy)).toEqual(['barcode', null]);
    expect(view.lines[0]).toMatchObject({ purchasePrice: 48_000_00, basePrice: 41_000_00, rx: true, packs: 2 });
    const target = { branchId: state.branchId, locationId: state.loc_storage, docDate: '2026-11-27' };
    expect((await call('POST', `/edo/documents/${imported.id}/create-receipt`, target)).status).toBe(400);

    await ok('POST', '/edo/links', { productId: state.otc, mxikCode: '03004009001000000', packageCode: '1', name: 'Noma\'lum malham' });
    const draft = await ok('POST', `/edo/documents/${imported.id}/create-receipt`, target);
    const doc = await ok('GET', `/documents/${draft.id}`);
    expect(doc).toMatchObject({ source: 'edo', status: 'draft', supplierDocNo: 'HF-901', partnerId: state.partner });
    // Yaroqlilik muddati EHFda yo'q: markirovka kodidan olindi; kodsiz qatorda bo'sh.
    expect(doc.lines.map((l: any) => [l.units, l.expiryDate, l.codes.length])).toEqual([[20, '2028-01-31', 2], [5, null, 0]]);
    expect((await call('POST', `/edo/documents/${imported.id}/create-receipt`, target)).status).toBe(409);
    expect((await call('POST', '/edo/fetch', { from: '2026-11-01', to: '2026-11-27' })).status).toBe(409);
  });

  it('hisobotlar va audit', async () => {
    const summary = await ok('GET', '/reports/sales-summary?from=2026-11-27&to=2026-11-27');
    expect(summary.byDay[0]).toMatchObject({ saleCount: 3, refundCount: 1, nonFiscalCount: 4 });
    expect((await ok('GET', '/reports/low-stock')).items).toHaveLength(0);
    const dash = await ok('GET', '/dashboard');
    expect(dash.alerts.critical).toBeGreaterThan(0);
    const audit = (await ok('GET', '/audit?entity=document')).items;
    expect(audit.some((a: any) => a.action === 'post')).toBe(true);
    // Kassir boshqaruv amallarini bajara olmaydi.
    const cashierToken = (await ok('POST', '/auth/login', { login: 'kassir1', password: 'kassir-1' })).token;
    expect((await call('POST', '/users', {}, `Bearer ${cashierToken}`)).status).toBe(403);
    expect((await call('PATCH', `/batches/${state.batchOtc}/price`, { retailPrice: 12_000_00 }, `Bearer ${cashierToken}`)).status).toBe(403);
  });

  it('shtrix-kodni bir tovardan olib boshqasiga berish mumkin', async () => {
    // Faol biriktirish band; olib tashlangan kod bo'sh — uni boshqa tovarga berish mumkin.
    const SPARE = '04603276013109';
    const base = { packSize: 1, vatRateBp: 1200, mxikCode: '03004002001000000', packageCode: '1500002' };
    const first = (await ok('POST', '/products', { ...base, tradeName: 'Kod egasi 1', barcodes: [SPARE] })).id;
    const second = (await ok('POST', '/products', { ...base, tradeName: 'Kod egasi 2' })).id;
    const takenRes = await call('PUT', `/products/${second}`, { ...base, tradeName: 'Kod egasi 2', barcodes: [SPARE] });
    expect(takenRes.status).toBe(400);
    expect(JSON.stringify(takenRes.body)).toContain('Kod egasi 1');
    await ok('PUT', `/products/${first}`, { ...base, tradeName: 'Kod egasi 1', barcodes: [] });
    await ok('PUT', `/products/${second}`, { ...base, tradeName: 'Kod egasi 2', barcodes: [SPARE] });
    expect((await ok('GET', `/products/${second}`)).barcodes).toEqual([SPARE]);
    expect((await ok('GET', `/products/${first}`)).barcodes).toEqual([]);
    expect((await ok('GET', `/products?q=${SPARE}`)).items.map((p: any) => p.tradeName)).toEqual(['Kod egasi 2']);
  });
});
