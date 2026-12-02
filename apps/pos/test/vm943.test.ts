/**
 * VM 943-son qarori (23.11.2019; VM 23, VM 393, PF-191 tahrirlari) bo'yicha kassa talablari — docs/VM-943.md jadvalidagi
 * "Bajarildi" bandlarining kassa darajasidagi sinovlari. Kassa haqiqiy tugun ilovasi (PGlite) bilan ishlaydi.
 */
import { randomBytes } from 'node:crypto';
import type { FiscalOutcome } from '@pos-med/domain';
import { type FiscalModule, type FiscalModuleState, type FiscalReceiptRequest, type FiscalZReport, TestFiscalModule, validateFiscalRequest } from '@pos-med/fiscal';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { PosEngine } from '../src/core/engine.ts';
import { QR_MIN_DOTS, encodeEscPosQr, qrLayout, splitQrSegments } from '../src/core/printer.ts';
import { QR_MARK, RECEIPT_WIDTH_58, renderReceipt, renderShiftReport } from '../src/core/receipt.ts';
import { Store } from '../src/core/store.ts';

const SERVER = 'http://server.test';
const GS = '\u001d';
const GTIN = '04601234567893';
const code = (serial: string) => `01${GTIN}21${serial}${GS}91EE06${GS}92dGVzdA==`;
let db: Db;
let server: App;
let adminToken = '';
const clock = Date.parse('2026-11-27T04:00:00Z'); // 09:00 Toshkent
const ids: Record<string, string> = {};

const serverFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const res = await server.http.inject({ method: (init?.method ?? 'GET') as 'GET', url: url.pathname + url.search, payload: init?.body as string | undefined, headers: init?.headers as Record<string, string> });
  return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
};

async function admin<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await server.http.inject({ method: method as 'GET', url, payload: body as object, headers: adminToken ? { authorization: `Bearer ${adminToken}` } : {} });
  if (res.statusCode >= 300) throw new Error(`${method} ${url} → ${res.statusCode}: ${res.body}`);
  return JSON.parse(res.body) as T;
}

/**
 * Haqiqiy fiskal modul O'RNIDA sinov uchun soxta modul — faqat shu test faylida. Uning "fiskal belgisi" haqiqiy emas;
 * kassaning fiskal rejimdagi xatti-harakatini (bog'lash, Z-hisobot, QR) tekshirish uchun kerak.
 */
class StubFiscalModule implements FiscalModule {
  serial = 'FM-STUB-0001';
  readonly received: FiscalReceiptRequest[] = [];
  zCount = 0;
  async state(): Promise<FiscalModuleState> {
    return { ready: true, mode: 'fiscal', moduleSerial: this.serial, pendingCount: 0, lastSentAt: null };
  }
  async registerReceipt(request: FiscalReceiptRequest): Promise<FiscalOutcome> {
    const errors = validateFiscalRequest(request);
    if (errors.length) throw new Error(errors.join('; '));
    this.received.push(request);
    return { mode: 'fiscal', status: 'registered', fiscalSign: `SIGN${request.number}`, receiptSeq: String(request.number), moduleSerial: this.serial, qrUrl: `https://ofd.example.test/check?n=${request.number}`, registeredAt: request.issuedAt };
  }
  async closeShift(_shiftId: string, at: string): Promise<FiscalZReport> {
    this.zCount += 1;
    return { moduleSerial: this.serial, number: String(this.zCount), openedAt: at, closedAt: at, receiptCount: this.received.length };
  }
}

async function activatedEngine(fiscal: FiscalModule = new TestFiscalModule()) {
  const store = new Store({ path: ':memory:', integrityKey: randomBytes(32) });
  const engine = new PosEngine({ store, fiscal, now: () => new Date(clock), fetchImpl: serverFetch });
  const registerId = (await admin('POST', '/registers', { branchId: ids.branch, name: `Kassa ${Math.random().toString(36).slice(2, 6)}`, saleLocationId: ids.sale, quarantineLocationId: ids.quarantine })).id as string;
  await engine.activate(SERVER, (await admin('POST', `/registers/${registerId}/activation-code`)).code);
  engine.login('kassir1', 'kassir-1');
  engine.openShift(0);
  return { store, engine, registerId };
}

const otc = () => ({ lines: [{ productId: ids.otc!, units: 1 }] });
const cash = [{ method: 'cash' as const, amount: 4_500_00 }];
const products = () => new Map([
  [ids.otc!, { name: 'Paratsetamol 500 mg', unitName: 'dona', mxikCode: '03004002001000000', packageCode: '1500002', barcode: '4780000000014' }],
  [ids.rx!, { name: 'Amoksiklav 625 mg', unitName: 'tabletka', mxikCode: '03004001001000000', packageCode: '1500001', barcode: GTIN }],
]);

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  server = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'd'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, now: () => new Date(clock) });
  const setup = await admin('POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: '301234567', branchName: 'Chilonzor filiali', branchAddress: 'Toshkent sh., Chilonzor 5', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' });
  adminToken = (await admin('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).token;
  for (const l of (await admin('GET', '/branches')).locations) ids[l.kind] = l.id;
  ids.branch = setup.branchId;
  ids.otc = (await admin('POST', '/products', { tradeName: 'Paratsetamol 500 mg', inn: 'Paratsetamol', mxikCode: '03004002001000000', packageCode: '1500002', packSize: 1, barcodes: ['4780000000014'] })).id;
  ids.rx = (await admin('POST', '/products', { tradeName: 'Amoksiklav 625 mg', mxikCode: '03004001001000000', packageCode: '1500001', unitName: 'tabletka', packSize: 10, rx: true, marked: true, barcodes: [GTIN] })).id;
  ids.nobarcode = (await admin('POST', '/products', { tradeName: 'Shtrix-kodsiz', mxikCode: '03004002002000000', packageCode: '1500003', packSize: 1 })).id;
  const partner = (await admin('POST', '/partners', { name: 'Grand Pharm', tin: '305555555' })).id;
  const doc = await admin('POST', '/documents', {
    kind: 'receipt', branchId: ids.branch, docDate: '2026-11-27', locationId: ids.sale, partnerId: partner,
    lines: [
      { productId: ids.otc, series: 'NEW', expiryDate: '2028-06-01', units: 200, purchasePrice: 3_200_00, retailPrice: 4_500_00 },
      { productId: ids.rx, series: 'A1', expiryDate: '2028-01-31', units: 30, purchasePrice: 47_000_00, retailPrice: 53_000_00, codes: [code('SER0000000001'), code('SER0000000002'), code('SER0000000003')] },
      { productId: ids.nobarcode, series: 'X', expiryDate: '2028-06-01', units: 5, purchasePrice: 1_000_00, retailPrice: 2_000_00 },
    ],
  });
  await admin('POST', `/documents/${doc.id}/post`);
  await admin('POST', '/users', { login: 'kassir1', fullName: 'Toshmatova Dilnoza', password: 'kassir-1', role: 'pharmacist', branchId: ids.branch });
});
afterAll(async () => {
  await server.http.close();
  await db.close();
});

describe('943-son qaror: chek rekvizitlari va sotuv qoidalari', () => {
  it('majburiy rekvizitsiz tovar sotilmaydi: shtrix-kod yo\'q — to\'siq', async () => {
    const { engine, store } = await activatedEngine();
    const q = engine.quote({ lines: [{ productId: ids.nobarcode!, units: 1 }] });
    expect(q.lines[0]!.issues.find((i) => i.code === 'BARCODE_REQUIRED')).toMatchObject({ blocking: true });
    await expect(engine.checkout({ lines: [{ productId: ids.nobarcode!, units: 1 }] }, [{ method: 'cash', amount: 2_000_00 }])).rejects.toThrow(/shtrix-kod/);
    store.close();
  });

  it('retsept dorisi faqat elektron retsept ID bilan; bitta markirovka kodi ikki qatorda bo\'lmaydi', async () => {
    const { engine, store } = await activatedEngine();
    const rx = (extra: object) => ({ productId: ids.rx!, units: 10, markingCodes: [code('SER0000000001')], ...extra });
    expect(engine.quote({ lines: [rx({})] }).lines[0]!.issues.find((i) => i.code === 'RX_PRESCRIPTION_REQUIRED')).toMatchObject({ blocking: true });
    // Noto'g'ri ID (bo'sh joy, juda qisqa) qabul qilinmaydi.
    expect(engine.quote({ lines: [rx({ prescription: { kind: 'electronic', number: '1', verified: false } })] }).blocking).toBe(true);
    const ok = engine.quote({ lines: [rx({ prescription: { kind: 'electronic', number: 'ERX-2026-000777', verified: false } })] });
    expect(ok.blocking).toBe(false);
    // Bir kod ikki qatorda — takror.
    const dup = engine.quote({ lines: [rx({ prescription: { kind: 'electronic', number: 'ERX-2026-000777', verified: false } }), rx({ prescription: { kind: 'electronic', number: 'ERX-2026-000777', verified: false } })] });
    expect(dup.lines.flatMap((l) => l.issues).some((i) => i.code === 'MARKING_DUPLICATE' && i.blocking)).toBe(true);
    store.close();
  });

  it('chekda: to\'lov shakli, tranzaksiya raqami, retsept ID, MXIK birligi; 58 mm da 32 belgidan oshmaydi', async () => {
    const fiscal = new TestFiscalModule();
    const { engine, store } = await activatedEngine(fiscal);
    const cart = { lines: [{ productId: ids.rx!, units: 10, markingCodes: [code('SER0000000002')], prescription: { kind: 'electronic' as const, number: 'ERX-2026-000888', verified: false } }, { productId: ids.otc!, units: 1 }] };
    const total = 53_000_00 + 4_500_00;
    // Tranzaksiya raqami vaqtincha ixtiyoriy (Aziz qarori 2026-12-02); kiritilsa formati tekshiriladi.
    await expect(engine.checkout(cart, [{ method: 'card', amount: total, cardType: 'personal', rrn: 'bo sh joy' }])).rejects.toThrow(/Tranzaksiya raqami/);
    const sale = await engine.checkout(cart, [{ method: 'card', amount: 50_000_00, cardType: 'personal', rrn: '612345678901' }, { method: 'cash', amount: 7_500_00 }]);
    const request = fiscal.received.at(-1)!;
    expect(request.paymentForm).toBe('mixed');
    expect(request.items[0]).toMatchObject({ rx: true, prescriptionId: 'ERX-2026-000888', packageCode: '1500001', barcode: GTIN });
    expect(validateFiscalRequest(request)).toEqual([]);

    const text = renderReceipt(sale, engine.config!, 'Toshmatova Dilnoza', products());
    for (const s of ['FISKAL CHEK EMAS', "To'lov shakli", 'Aralash', '612345678901', 'ERX-2026-000888', '1500001', '03004001001000000', GTIN]) expect(text).toContain(s);
    expect(text.split('\n').every((l) => l.length <= RECEIPT_WIDTH_58)).toBe(true);
    // Sinov chekida fiskal belgi ham, QR ham yo'q.
    expect(text).not.toContain(QR_MARK);
    store.close();
  });

  it('fiskal so\'rov tekshiruvi: rekvizitsiz yoki noto\'g\'ri so\'rov rad etiladi', async () => {
    const fiscal = new TestFiscalModule();
    const { engine, store } = await activatedEngine(fiscal);
    await engine.checkout(otc(), cash);
    const good = fiscal.received.at(-1)!;
    expect(validateFiscalRequest(good)).toEqual([]);
    const broken = (patch: (r: FiscalReceiptRequest) => void) => {
      const r = structuredClone(good);
      patch(r);
      return validateFiscalRequest(r).join(' | ');
    };
    expect(broken((r) => { r.items[0]!.barcode = null; })).not.toBe('');
    expect(broken((r) => { r.items[0]!.packageCode = ''; })).not.toBe('');
    expect(broken((r) => { r.paymentForm = 'card'; })).not.toBe('');
    expect(broken((r) => { r.payments = [{ ...r.payments[0]!, method: 'card', cardType: 'personal', rrn: 'bo sh joy' } as never]; r.paymentForm = 'card'; })).not.toBe('');
    expect(broken((r) => { r.issuedAt = '2026-11-27T04:00:00Z'; })).not.toBe('');
    // Retsept ID bo'lmasligi kassa siyosatiga bog'liq (standart — kassa to'xtatadi); modulga faqat yaroqli ID o'tadi.
    expect(broken((r) => { r.items[0]!.rx = true; r.items[0]!.prescriptionId = ' x'; })).not.toBe('');
    store.close();
  });

  it('tuzatuvchi chek: asos, sana va sabab bilan; chekda va smena hisobotida ko\'rinadi', async () => {
    const fiscal = new TestFiscalModule();
    const { engine, store } = await activatedEngine(fiscal);
    await expect(engine.checkout(otc(), cash, { correction: { reason: 'no_register', basis: '', settledOn: '2026-11-25' } })).rejects.toThrow(/asos/i);
    await expect(engine.checkout(otc(), cash, { correction: { reason: 'no_register', basis: 'Kvitansiya №12', settledOn: '2026-12-30' } })).rejects.toThrow(/kelajakda/);
    const sale = await engine.checkout(otc(), cash, { correction: { reason: 'no_register', basis: 'Kvitansiya daftari №3, kvitansiya №12', settledOn: '2026-11-25' } });
    expect(sale.correction).toMatchObject({ reason: 'no_register', settledOn: '2026-11-25' });
    expect(fiscal.received.at(-1)!.correction).toMatchObject({ reason: 'no_register' });
    const text = renderReceipt(sale, engine.config!, 'Toshmatova Dilnoza', products());
    expect(text).toContain('TUZATUVCHI CHEK');
    expect(text).toContain('2026-11-25');
    expect(engine.shiftReport().correctionCount).toBe(1);
    // Tugunga ham yetadi.
    await engine.sync();
    const row = (await db.query<{ correction: { reason: string } | null }>('select correction from sales where id = $1', [sale.id])).rows[0];
    expect(row?.correction).toMatchObject({ reason: 'no_register' });
    store.close();
  });
});

describe('943-son qaror: fiskal modul', () => {
  it('bitta kassa — bitta fiskal modul: birinchi modul bog\'lanadi, boshqasi ulanganda kassa sotmaydi', async () => {
    const fiscal = new StubFiscalModule();
    const { engine, store } = await activatedEngine(fiscal);
    expect((await engine.status()).fiscalModuleSerial).toBeNull();
    const sale = await engine.checkout(otc(), cash);
    expect((await engine.status()).fiscalModuleSerial).toBe('FM-STUB-0001');
    // Fiskal chekda QR qatori bor, printer uni o'z QR buyrug'i bilan chiqaradi.
    const text = renderReceipt(sale, engine.config!, 'Toshmatova Dilnoza', products());
    expect(text).toContain(`${QR_MARK}https://ofd.example.test/check?n=${sale.number}`);
    expect(splitQrSegments(text).some((s) => s.kind === 'qr')).toBe(true);

    fiscal.serial = 'FM-OTHER-0002';
    expect((await engine.status()).lock).toMatchObject({ code: 'FISCAL_MODULE_MISMATCH' });
    await expect(engine.checkout(otc(), cash)).rejects.toMatchObject({ code: 'FISCAL_MODULE_MISMATCH' });
    fiscal.serial = 'FM-STUB-0001';
    expect((await engine.status()).lock).toBeNull();
    // Bog'langan seriya imzoli sozlamada: tashqaridan o'zgartirilsa kassa bloklanadi.
    store.run("update meta set value = 'FM-OTHER-0002' where key = 'fiscal_module'");
    expect(engine.lockReason()?.code).toBe('TAMPERED');
    store.close();
  });

  it('smena yopilganda Z-hisobot fiskal modulda shakllanadi va saqlanadi; ichki hisobot fiskal emas deb belgilanadi', async () => {
    const fiscal = new StubFiscalModule();
    const { engine, store } = await activatedEngine(fiscal);
    await engine.checkout(otc(), cash);
    const closed = await engine.closeShiftWithZ(engine.shiftReport().expectedCash);
    expect(fiscal.zCount).toBe(1);
    expect(closed.zReport).toMatchObject({ moduleSerial: 'FM-STUB-0001', number: '1' });
    const zText = renderShiftReport(closed, engine.config!);
    expect(zText).toContain('FISKAL HUJJAT EMAS');
    expect(zText).toContain('FM-STUB-0001');
    expect(store.verifyIntegrity()).toBeNull();
    // Z-hisobot yozuvi jurnal bilan himoyalangan.
    store.run("update z_reports set payload = replace(payload, 'FM-STUB-0001', 'FM-FAKE')");
    expect(store.verifyIntegrity()).not.toBeNull();
    store.close();
  });

  it('modul Z-hisobotni rad etsa smena ochiq qoladi', async () => {
    const fiscal = new StubFiscalModule();
    fiscal.closeShift = async () => { throw new Error('modul javob bermadi'); };
    const { engine, store } = await activatedEngine(fiscal);
    await expect(engine.closeShiftWithZ(0)).rejects.toMatchObject({ code: 'FISCAL_Z_FAILED' });
    expect(engine.shiftReport().closedAt).toBeNull();
    store.close();
  });
});

describe('943-son qaror: chek bosmasi', () => {
  it('QR-kod kamida 30×30 mm (203 dpi da 240 nuqta), printerning o\'z buyrug\'i bilan', () => {
    expect(QR_MIN_DOTS).toBe(240);
    for (const url of ['https://ofd.soliq.uz/check?t=EP000000000001&r=1&c=20261127090000&s=123456789012', 'x'.repeat(200)]) {
      const l = qrLayout(url, 384);
      expect(l.ok).toBe(true);
      expect(l.sizeMm).toBeGreaterThanOrEqual(30);
      expect(l.sizeDots).toBeLessThanOrEqual(384);
    }
    const bytes = encodeEscPosQr('https://ofd.soliq.uz/check?t=1');
    expect(bytes.includes(Buffer.from([0x1d, 0x28, 0x6b]))).toBe(true);
    expect(() => qrLayout('x'.repeat(5000))).toThrow();
  });
});
