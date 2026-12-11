import { describe, expect, it } from 'vitest';
import {
  allocate,
  allocateFefo,
  can,
  cashSuggestions,
  checkSaleLine,
  computePriceLimits,
  computeReceipt,
  DEFAULT_OFFLINE_POLICY,
  DEFAULT_SALE_POLICY,
  evaluateOffline,
  expiryStatus,
  formatSom,
  formatUnits,
  isValidGtin,
  isValidMxik,
  lineGross,
  gtinFromScan,
  looksLikeMarkingCode,
  mulDivRound,
  parseMarkingCode,
  tryParseMarkingCode,
  refundAmount,
  settlePayments,
  paymentForm,
  PAYMENT_FORM_UZ,
  isValidPrescriptionId,
  MAX_OFFLINE_HOURS,
  somToTiyin,
  suggestRetailPrice,
  validateRetailPrice,
  vatIncluded,
  type LineCheckInput,
} from '../src/index.ts';

const GS = '\u001d';
// Haqiqiy nazorat raqamli GTIN: 0460123456789 + nazorat raqami.
const GTIN = '04601234567893';

describe('money', () => {
  it('yarmidan yuqoriga yaxlitlaydi, manfiyda simmetrik', () => {
    expect(mulDivRound(5, 1, 2)).toBe(3);
    expect(mulDivRound(-5, 1, 2)).toBe(-3);
    expect(mulDivRound(1, 1, 3)).toBe(0);
    expect(mulDivRound(9_000_000_000_00, 1200, 11200)).toBe(96428571429);
  });
  it("so'm satrini tiyinga o'giradi va qaytaradi", () => {
    expect(somToTiyin('12 500,50')).toBe(1250050);
    expect(somToTiyin('0.5')).toBe(50);
    expect(() => somToTiyin('12.345')).toThrow();
    expect(formatSom(1250050)).toBe('12 500,50');
    expect(formatSom(-100, { trimZeroTiyin: true })).toBe('-1');
  });
  it('taqsimlashda yig\'indi saqlanadi', () => {
    const parts = allocate(1000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(parts).toEqual([334, 333, 333]);
  });
});

describe('gs1', () => {
  it('GTIN nazorat raqami', () => {
    expect(isValidGtin(GTIN)).toBe(true);
    expect(isValidGtin('04601234567890')).toBe(false);
    expect(isValidMxik('10305008002000000')).toBe(true);
    expect(isValidMxik('123')).toBe(false);
  });
  it('GS ajratuvchisiz kelgan kod (klaviatura rejimidagi skaner) ham tahlil qilinadi', () => {
    // Haqiqiy qadoqdan, haqiqiy skaner bilan o'qilgan (2026-11-28): ajratuvchilar yo'q.
    const scanned = '010460327601310921UW536O1UKO44D91UZF092MmVnVViHGww+Ly4iqwWRYboLi1iJPUgIlXkokCzMNIg=';
    const code = parseMarkingCode(scanned);
    expect(code).toMatchObject({ gtin: '04603276013109', serial: 'UW536O1UKO44D', verificationKey: 'UZF0', cryptoTail: 'MmVnVViHGww+Ly4iqwWRYboLi1iJPUgIlXkokCzMNIg=' });
    // GS bilan va GS siz o'qilgan bir xil kod bitta "shaxs"ga va bir xil asl satrga keladi.
    const withGs = `010460327601310921UW536O1UKO44D${GS}91UZF0${GS}92MmVnVViHGww+Ly4iqwWRYboLi1iJPUgIlXkokCzMNIg=`;
    expect(parseMarkingCode(withGs).identity).toBe(code.identity);
    expect(code.raw).toBe(withGs);
    expect(parseMarkingCode('010460327601310921UW536O1UKO44D93AbC1')).toMatchObject({ serial: 'UW536O1UKO44D' });
    // Tuzilmaga tushmaydigan uzluksiz satr taxmin qilinmaydi.
    expect(tryParseMarkingCode('010460327601310921UW536O1UKO44D91UZF092qisqa')).toBeNull();
  });
  it('dori markirovka kodini tahlil qiladi', () => {
    const raw = `]d201${GTIN}21ABC1234567890${GS}91EE06${GS}92dGVzdGNyeXB0b3RhaWw=`;
    const code = parseMarkingCode(raw);
    expect(code.gtin).toBe(GTIN);
    expect(code.serial).toBe('ABC1234567890');
    expect(code.identity).toBe(`${GTIN}ABC1234567890`);
    expect(code.verificationKey).toBe('EE06');
    expect(code.raw.startsWith('01')).toBe(true);
    expect(looksLikeMarkingCode(raw)).toBe(true);
    expect(looksLikeMarkingCode('4601234567893')).toBe(false);
  });
  it('muddat va seriyani o\'qiydi, kun 00 bo\'lsa oy oxiri', () => {
    const code = parseMarkingCode(`01${GTIN}17270200` + `10SER-77${GS}21XYZ`);
    expect(code.expiry).toBe('2027-02-28');
    expect(code.batch).toBe('SER-77');
    expect(code.serial).toBe('XYZ');
    expect(looksLikeMarkingCode(`01${GTIN}17270200` + '21XYZ')).toBe(true);
    expect(looksLikeMarkingCode(`01${GTIN}`)).toBe(false);
  });
  it('qidiruvga skanerlangan markirovka kodidan GTIN olinadi', () => {
    // Haqiqiy skaner satri (GS siz, F8 brauzerda belgi bermaydi).
    expect(gtinFromScan('010460327601310921UW536O1UKO44D91UZF092MmVnVViHGww+Ly4iqwWRYboLi1iJPUgIlXkokCzMNIg=')).toBe('04603276013109');
    expect(gtinFromScan(`01${GTIN}21ABC1234567890${GS}91EE06${GS}92dGVzdA==\r\n`)).toBe(GTIN);
    // Tuzilmaga tushmasa ham boshidagi GTIN olinadi; nazorat raqami noto'g'ri bo'lsa yo'q.
    expect(gtinFromScan(`01${GTIN}21UW536O1UKO44D91UZF092qisqa`)).toBe(GTIN);
    expect(gtinFromScan('0104601234567890' + '21ABCDEFG')).toBeNull();
    // Oddiy shtrix-kod va matn qidiruvi o'zgarmaydi.
    expect(gtinFromScan('4601234567893')).toBeNull();
    expect(gtinFromScan('paratsetamol')).toBeNull();
  });
  it('buzilgan kodni rad etadi', () => {
    expect(() => parseMarkingCode('0104601234567890' + '21A')).toThrow(/nazorat/);
    expect(() => parseMarkingCode(`01${GTIN}`)).toThrow(/seriya/);
    expect(() => parseMarkingCode('hello')).toThrow();
  });
});

describe('pricing', () => {
  const rx = { rx: true, basePrice: 10_000_00, purchasePrice: 11_500_00, vatRateBp: 1200, referentPrice: null };
  it('retsept dorisiga 20% ustama chegarasi (QQS bilan)', () => {
    const limits = computePriceLimits(rx);
    expect(limits.maxByMarkup).toBe(13_440_00); // 10 000 × 1.2 × 1.12
    expect(validateRetailPrice(13_440_00, rx)).toEqual([]);
    expect(validateRetailPrice(13_440_01, rx)[0]?.code).toBe('MARKUP_CAP');
  });
  it('referent narx kichikroq bo\'lsa u ustun', () => {
    const ctx = { ...rx, referentPrice: 12_000_00 };
    expect(computePriceLimits(ctx).max).toBe(12_000_00);
    expect(validateRetailPrice(12_500_00, ctx).map((v) => v.code)).toContain('REFERENT_PRICE');
  });
  it('retseptsiz dori erkin narxda, lekin tannarxdan past emas', () => {
    const otc = { ...rx, rx: false };
    expect(computePriceLimits(otc).max).toBeNull();
    expect(validateRetailPrice(50_000_00, otc)).toEqual([]);
    expect(validateRetailPrice(11_000_00, otc)[0]).toMatchObject({ code: 'BELOW_COST', blocking: true });
  });
  it('taklif narxi chegaradan oshmaydi', () => {
    expect(suggestRetailPrice(rx, 5000, 100_00)).toBe(13_400_00);
    expect(suggestRetailPrice({ ...rx, rx: false }, 2500, 100_00)).toBe(14_400_00);
  });
  it('QQSni ichidan ajratadi', () => {
    expect(vatIncluded(112_00, 1200)).toBe(12_00);
    expect(vatIncluded(100_00, 0)).toBe(0);
  });
});

describe('stock', () => {
  const today = '2026-11-27';
  const batches = [
    { batchId: 'b-late', expiryDate: '2028-01-01', units: 50 },
    { batchId: 'b-soon', expiryDate: '2027-01-15', units: 7 },
    { batchId: 'b-expired', expiryDate: '2026-11-26', units: 100 },
    { batchId: 'b-blocked', expiryDate: '2026-12-01', units: 100, blocked: true },
  ];
  it('FEFO: muddati yaqin partiya birinchi, o\'tgan va bloklangan chetda', () => {
    const r = allocateFefo(batches, 10, today);
    expect(r.allocations).toEqual([
      { batchId: 'b-soon', units: 7, expiryDate: '2027-01-15' },
      { batchId: 'b-late', units: 3, expiryDate: '2028-01-01' },
    ]);
    expect(r.shortage).toBe(0);
  });
  it('skanerlangan kod partiyasi ustun; yetishmovchilik qaytariladi', () => {
    expect(allocateFefo(batches, 5, today, 'b-late').allocations[0]?.batchId).toBe('b-late');
    expect(allocateFefo(batches, 100, today).shortage).toBe(43);
  });
  it('muddat holati va miqdor ko\'rinishi', () => {
    expect(expiryStatus('2026-11-27', today)).toBe('critical');
    expect(expiryStatus('2026-11-26', today)).toBe('expired');
    expect(expiryStatus('2027-02-01', today)).toBe('warning');
    expect(formatUnits(25, 10, 'tabletka')).toBe('2 qadoq 5 tabletka');
    expect(formatUnits(3, 1)).toBe('3 qadoq');
  });
});

describe('receipt', () => {
  const line = { productId: 'p', batchId: 'b', packSize: 10, vatRateBp: 1200 };
  it('qisman sotuvda narx bo\'linadi', () => {
    expect(lineGross(25_000_00, 3, 10)).toBe(7_500_00);
    expect(lineGross(10_00, 1, 3)).toBe(3_33);
  });
  it('chek chegirmasi qatorlarga taqsimlanadi, QQS chegirmadan keyin', () => {
    const r = computeReceipt(
      [
        { ...line, units: 10, packPrice: 30_000_00 },
        { ...line, units: 5, packPrice: 20_000_00, vatRateBp: 0 },
      ],
      4_000_00,
    );
    expect(r.subtotal).toBe(40_000_00);
    expect(r.total).toBe(36_000_00);
    expect(r.lines.map((l) => l.discount)).toEqual([3_000_00, 1_000_00]);
    expect(r.lines[0]!.vat).toBe(vatIncluded(27_000_00, 1200));
    expect(r.vatTotal).toBe(r.lines[0]!.vat);
    expect(r.lines.reduce((a, l) => a + l.total, 0)).toBe(r.total);
  });
  it('to\'lov: qaytim faqat naqddan, karta turi majburiy', () => {
    expect(settlePayments(36_000_00, [{ method: 'cash', amount: 50_000_00 }])).toMatchObject({ change: 14_000_00, cashKept: 36_000_00 });
    expect(
      settlePayments(36_000_00, [
        { method: 'card', amount: 30_000_00, cardType: 'personal', rrn: '612345678901' },
        { method: 'cash', amount: 10_000_00 },
      ]).change,
    ).toBe(4_000_00);
    expect(() => settlePayments(100, [{ method: 'card', amount: 100 }])).toThrow(/Karta turi/);
    expect(() => settlePayments(100, [{ method: 'qr', amount: 200, rrn: 'QR-1' }])).toThrow(/oshib/);
    expect(() => settlePayments(100, [{ method: 'cash', amount: 50 }])).toThrow(/yetarli emas/);
  });
  it('943-son qaror: tranzaksiya raqami (vaqtincha ixtiyoriy, kiritilsa formati); to\'lov shakli', () => {
    // Aziz qarori 2026-12-02: terminal/UzQR integratsiyasigacha raqamsiz ham chek uriladi.
    expect(settlePayments(100, [{ method: 'card', amount: 100, cardType: 'personal' }]).change).toBe(0);
    expect(settlePayments(100, [{ method: 'qr', amount: 100 }]).change).toBe(0);
    expect(() => settlePayments(100, [{ method: 'qr', amount: 100, rrn: 'bo sh joy' }])).toThrow(/Tranzaksiya raqami/);
    expect(settlePayments(100, [{ method: 'qr', amount: 100, rrn: 'UZQR-2026/12.02_1' }]).change).toBe(0);
    expect(paymentForm([{ method: 'cash', amount: 5 }])).toBe('cash');
    expect(paymentForm([{ method: 'card', amount: 5 }])).toBe('card');
    expect(paymentForm([{ method: 'qr', amount: 5 }])).toBe('qr');
    expect(paymentForm([{ method: 'card', amount: 5 }, { method: 'cash', amount: 1 }])).toBe('mixed');
    expect(paymentForm([{ method: 'card', amount: 5 }, { method: 'cash', amount: 0 }])).toBe('card');
    expect(PAYMENT_FORM_UZ).toEqual({ cash: 'Naqd', card: 'Bank kartalari', qr: "QR-kodli to'lov", mixed: 'Aralash' });
  });
  it('qisman qaytarishlar yig\'indisi asl summaga teng', () => {
    const a = refundAmount(10_00, 3, 1, 0, 0);
    const b = refundAmount(10_00, 3, 1, 1, a);
    const c = refundAmount(10_00, 3, 1, 2, a + b);
    expect(a + b + c).toBe(10_00);
    expect(() => refundAmount(10_00, 3, 2, 2, 0)).toThrow();
  });
});

describe('sale checks', () => {
  const base: LineCheckInput = {
    line: { productId: 'p', batchId: 'b', units: 10, packSize: 10, packPrice: 13_000_00, vatRateBp: 1200, markingCodes: ['c1'], prescription: { kind: 'electronic', number: 'ER-2026-000123', verified: false } },
    product: { rx: true, marked: true, divisible: true, packSize: 10, mxikCode: '03004001001000000', packageCode: '1500009', barcode: '4780000000017' },
    batch: {
      expiryDate: '2027-06-01',
      blocked: false,
      unitsAvailable: 100,
      price: { rx: true, basePrice: 10_000_00, purchasePrice: 11_500_00, vatRateBp: 1200, referentPrice: null },
    },
    codes: [{ code: 'c1', status: 'in_stock', unitsLeft: 10 }],
    todayIso: '2026-11-27',
  };
  const codes = (input: LineCheckInput) => checkSaleLine(input).filter((i) => i.blocking).map((i) => i.code);

  it('to\'g\'ri qator o\'tadi', () => expect(codes(base)).toEqual([]));
  it('muddati o\'tgan va bloklangan seriya', () => {
    expect(codes({ ...base, batch: { ...base.batch, expiryDate: '2026-11-01' } })).toContain('EXPIRED');
    expect(codes({ ...base, batch: { ...base.batch, blocked: true } })).toContain('SERIES_BLOCKED');
  });
  it('markirovka: kodsiz, sotilgan kod, yetarli bo\'lmagan kodlar', () => {
    expect(codes({ ...base, line: { ...base.line, markingCodes: [] }, codes: [] })).toContain('MARKING_REQUIRED');
    expect(codes({ ...base, codes: [{ code: 'c1', status: 'sold', unitsLeft: 0 }] })).toContain('MARKING_NOT_SELLABLE');
    expect(codes({ ...base, line: { ...base.line, units: 20 } })).toContain('MARKING_NOT_ENOUGH');
  });
  it('ochilgan qadoqdan qisman sotuv', () => {
    const partial = { ...base, line: { ...base.line, units: 3 }, codes: [{ code: 'c1', status: 'opened' as const, unitsLeft: 4 }] };
    expect(codes(partial)).toEqual([]);
    expect(codes({ ...partial, product: { ...base.product, divisible: false } })).toContain('NOT_DIVISIBLE');
  });
  it('retsept, narx chegarasi, chegirma, qoldiq', () => {
    // 943-son qaror (PF-191): retsept dorisi faqat elektron retsept ID bilan — standart sozlamada to'siq; `warn`/`off` tashkilot tanlovi.
    const noRx = { ...base, line: { ...base.line, prescription: null } };
    const rxIssue = (rxPolicy: 'require' | 'warn' | 'off') => checkSaleLine(noRx, { ...DEFAULT_SALE_POLICY, rxPolicy }).find((i) => i.code === 'RX_PRESCRIPTION_REQUIRED');
    expect(DEFAULT_SALE_POLICY.rxPolicy).toBe('require');
    // Guvohnomasi bekor qilingan dori: standart — sotilmaydi; sozlama bilan ogohlantirish yoki o'chirish.
    const annulled = { ...noRx, product: { ...noRx.product, regAnnulled: true } };
    const regIssue = (annulledRegPolicy?: 'block' | 'warn' | 'off') => checkSaleLine(annulled, { ...DEFAULT_SALE_POLICY, annulledRegPolicy }).find((i) => i.code === 'REG_ANNULLED');
    expect(checkSaleLine(annulled).find((i) => i.code === 'REG_ANNULLED')).toMatchObject({ blocking: true });
    expect(regIssue(undefined)).toMatchObject({ blocking: true });
    expect(regIssue('warn')).toMatchObject({ blocking: false });
    expect(regIssue('off')).toBeUndefined();
    expect(checkSaleLine(noRx).find((i) => i.code === 'REG_ANNULLED')).toBeUndefined();
    expect(checkSaleLine(noRx).find((i) => i.code === 'RX_PRESCRIPTION_REQUIRED')).toMatchObject({ blocking: true });
    expect(rxIssue('require')).toMatchObject({ blocking: true });
    expect(rxIssue('warn')).toMatchObject({ blocking: false });
    expect(rxIssue('off')).toBeUndefined();
    // Qog'oz retsept va bo'sh/yaroqsiz ID qabul qilinmaydi.
    expect(codes({ ...base, line: { ...base.line, prescription: { kind: 'paper', number: 'ER-2026-000123', verified: false } } })).toContain('RX_PRESCRIPTION_REQUIRED');
    expect(codes({ ...base, line: { ...base.line, prescription: { kind: 'electronic', number: ' ', verified: false } } })).toContain('RX_PRESCRIPTION_REQUIRED');
    expect(isValidPrescriptionId('ER-2026-000123')).toBe(true);
    expect(isValidPrescriptionId('1')).toBe(false);
    // Retseptsiz dori uchun retsept so'ralmaydi.
    expect(codes({ ...noRx, product: { ...noRx.product, rx: false } })).toEqual([]);
    expect(codes({ ...base, line: { ...base.line, packPrice: 14_000_00 } })).toContain('PRICE_OVER_LIMIT');
    expect(codes({ ...base, line: { ...base.line, discount: 2_000_00 } })).toContain('DISCOUNT_OVER_LIMIT');
    expect(codes({ ...base, batch: { ...base.batch, unitsAvailable: 5 } })).toContain('INSUFFICIENT_STOCK');
  });
});

describe('943-son qaror: chek shakllanmaydigan holatlar', () => {
  const base: LineCheckInput = {
    line: { productId: 'p', batchId: 'b', units: 10, packSize: 10, packPrice: 5_000_00, vatRateBp: 1200, markingCodes: ['c1'] },
    product: { rx: false, marked: true, divisible: true, packSize: 10, mxikCode: '03004001001000000', packageCode: '1500009', barcode: '4780000000017' },
    batch: { expiryDate: '2027-06-01', blocked: false, unitsAvailable: 100, price: { rx: false, basePrice: null, purchasePrice: 4_000_00, vatRateBp: 1200, referentPrice: null } },
    codes: [{ code: 'c1', status: 'in_stock', unitsLeft: 10 }],
    todayIso: '2026-12-02',
  };
  const codes = (input: LineCheckInput, policy = DEFAULT_SALE_POLICY) => checkSaleLine(input, policy).filter((i) => i.blocking).map((i) => i.code);
  it('asos qator o\'tadi', () => expect(codes(base)).toEqual([]));
  it('markirovka kodisiz chek yo\'q — sozlama o\'chirilgan bo\'lsa ham', () => {
    const noCode = { ...base, line: { ...base.line, markingCodes: [] }, codes: [] };
    expect(codes(noCode)).toContain('MARKING_REQUIRED');
    expect(codes(noCode, { ...DEFAULT_SALE_POLICY, requireMarkingCodes: false })).toContain('MARKING_REQUIRED');
  });
  it('bitta qatorda bir xil kod ikki marta', () => {
    expect(codes({ ...base, line: { ...base.line, markingCodes: ['c1', 'c1'] } })).toContain('MARKING_DUPLICATE');
  });
  it('yaroqlilik muddati: ko\'rsatilmagan, o\'tgan; DataMatrix (AI 17) dagi muddat o\'tgan', () => {
    expect(codes({ ...base, batch: { ...base.batch, expiryDate: '' } })).toContain('EXPIRY_MISSING');
    expect(codes({ ...base, batch: { ...base.batch, expiryDate: '2026-12-01' } })).toContain('EXPIRED');
    expect(codes({ ...base, codes: [{ code: 'c1', status: 'in_stock', unitsLeft: 10, expiry: '2026-11-30' }] })).toContain('MARKING_EXPIRED');
    expect(codes({ ...base, codes: [{ code: 'c1', status: 'in_stock', unitsLeft: 10, expiry: '2026-12-02' }] })).toEqual([]);
  });
  it('MXIK kodi, MXIK o\'lchov birligi va shtrix-kod — chekning majburiy rekvizitlari', () => {
    expect(codes({ ...base, product: { ...base.product, mxikCode: null } })).toContain('MXIK_REQUIRED');
    expect(codes({ ...base, product: { ...base.product, mxikCode: '123' } })).toContain('MXIK_REQUIRED');
    expect(codes({ ...base, product: { ...base.product, packageCode: '' } })).toContain('MXIK_REQUIRED');
    expect(codes({ ...base, product: { ...base.product, barcode: null } })).toContain('BARCODE_REQUIRED');
  });
});

describe('offline policy', () => {
  const H = 3_600_000;
  const t0 = Date.parse('2026-11-27T08:00:00+05:00');
  it('48 soatdan keyin bloklanadi (943-son qaror), oldin ogohlantiradi', () => {
    expect(evaluateOffline({ now: t0, lastOnlineAt: t0, connected: true, highWaterMark: t0 }).status).toBe('online');
    const mid = evaluateOffline({ now: t0 + 10 * H, lastOnlineAt: t0, connected: false, highWaterMark: t0 + 10 * H });
    expect(mid).toMatchObject({ status: 'offline', warning: false, remainingMs: 38 * H });
    expect(evaluateOffline({ now: t0 + 45 * H, lastOnlineAt: t0, connected: false, highWaterMark: null })).toMatchObject({ warning: true });
    expect(evaluateOffline({ now: t0 + 48 * H, lastOnlineAt: t0, connected: false, highWaterMark: null })).toEqual({ status: 'locked', reason: 'OFFLINE_LIMIT' });
    expect(DEFAULT_OFFLINE_POLICY.limitHours).toBe(48);
    expect(MAX_OFFLINE_HOURS).toBe(48);
    // Tashkilot muddatni qisqartira oladi, lekin 48 dan oshira olmaydi.
    expect(evaluateOffline({ now: t0 + 24 * H, lastOnlineAt: t0, connected: false, highWaterMark: null }, { ...DEFAULT_OFFLINE_POLICY, limitHours: 24 })).toEqual({ status: 'locked', reason: 'OFFLINE_LIMIT' });
    expect(evaluateOffline({ now: t0 + 48 * H, lastOnlineAt: t0, connected: false, highWaterMark: null }, { ...DEFAULT_OFFLINE_POLICY, limitHours: 72 })).toEqual({ status: 'locked', reason: 'OFFLINE_LIMIT' });
  });
  it('soat orqaga surilsa va hech sinxronlanmagan bo\'lsa bloklanadi', () => {
    expect(evaluateOffline({ now: t0, lastOnlineAt: t0, connected: false, highWaterMark: t0 + 2 * H })).toEqual({ status: 'locked', reason: 'CLOCK_ROLLBACK' });
    expect(evaluateOffline({ now: t0, lastOnlineAt: null, connected: false, highWaterMark: null })).toEqual({ status: 'locked', reason: 'NEVER_SYNCED' });
  });
});

describe('roles', () => {
  it('huquqlar jadvali', () => {
    expect(can('pharmacist', 'pos.sell')).toBe(true);
    expect(can('pharmacist', 'price.write')).toBe(false);
    expect(can('manager', 'org.manage')).toBe(false);
    expect(can('owner', 'org.manage')).toBe(true);
  });
});

describe('naqd to\'lov uchun tez summalar', () => {
  it('faqat chek summasidan katta, takrorsiz va o\'sish tartibida', () => {
    expect(cashSuggestions(43_100_00)).toEqual([45_000_00, 50_000_00, 60_000_00]);
    expect(cashSuggestions(50_000_00)).toEqual([60_000_00, 100_000_00, 200_000_00]);
    expect(cashSuggestions(1_628_57)).toEqual([5_000_00, 10_000_00, 20_000_00]);
    expect(cashSuggestions(0)).toEqual([]);
  });
});
