import { describe, expect, it } from 'vitest';
import {
  type AslCodeInfo,
  DEFAULT_SALE_POLICY,
  checkSaleLine,
  evaluateAslCode,
  fiscalLabel,
  fullMarkingCode,
  identificationCode,
  isAggregateCode,
  tashkentDate,
  validateFiscalLabel,
} from '../src/index.ts';

const GS = '\u001d';
const GTIN = '04601234567893';
const SERIAL = 'ABC1234567890';
const IC = `01${GTIN}21${SERIAL}`;
const CRYPTO = 'A'.repeat(44);
const FULL = `${IC}${GS}91EE06${GS}92${CRYPTO}`;

const info = (patch: Partial<AslCodeInfo> = {}): AslCodeInfo => ({
  code: IC, found: true, ownedByUs: true, status: 'INTRODUCED', extendedStatus: null, packageType: 'UNIT', children: [],
  gtin: GTIN, expirationDate: null, productSeries: null, verified: null, ...patch,
});

describe('Asl Belgisi: kod shakllari', () => {
  it('chek uchun label — 31 belgilik identifikatsiya kodi (GS siz kelgan skaner satridan ham)', () => {
    expect(identificationCode(FULL)).toBe(IC);
    expect(fiscalLabel(FULL)).toHaveLength(31);
    // Skaner GS ni yo'qotgan: qat'iy uzunliklar bo'yicha tiklanadi.
    expect(fiscalLabel(`${IC}91EE0692${CRYPTO}`)).toBe(IC);
    // 17 (muddat) qo'shilgan kod: label da faqat 01 + 21.
    expect(fiscalLabel(`01${GTIN}17280131${'21'}${SERIAL}${GS}91EE06${GS}92${CRYPTO}`)).toBe(IC);
    expect(fiscalLabel('salom')).toBeNull();
  });

  it('label tekshiruvi (sotuv tavsiyalari §3)', () => {
    expect(validateFiscalLabel(IC, { pharma: true })).toBeNull();
    expect(validateFiscalLabel(FULL, { pharma: true })).toBeNull(); // 83 belgi + 2 GS
    expect(validateFiscalLabel(`01${GTIN}21ABC`, { pharma: true })).toMatch(/31 yoki 83/);
    expect(validateFiscalLabel(`01${GTIN}21АБВ1234567890`)).toMatch(/lotin/);
    expect(validateFiscalLabel('4601234567893')).toMatch(/01 \+ GTIN/);
  });

  it('to\'liq kod (§9.4) faqat kripto-dum bo\'lsa; quti kodlari', () => {
    expect(fullMarkingCode(`${IC}91EE0692${CRYPTO}`)).toBe(FULL);
    expect(fullMarkingCode(IC)).toBeNull();
    expect(isAggregateCode('00046012345678900017')).toBe(true);
    expect(isAggregateCode('0000030779729216122550004')).toBe(true);
    expect(isAggregateCode(IC)).toBe(false);
    expect(isAggregateCode('4601234567893')).toBe(false);
  });

  it('Toshkent sanasi', () => {
    expect(tashkentDate('2026-02-28T18:59:00Z')).toBe('2026-02-28');
    expect(tashkentDate('2026-02-28T19:30:00Z')).toBe('2026-03-01');
    expect(tashkentDate('2026-02-28')).toBe('2026-02-28');
    expect(tashkentDate(null)).toBeNull();
  });
});

describe('Asl Belgisi: javobni baholash', () => {
  const sale = { context: 'sale' as const, todayIso: '2026-11-28' };
  const codes = (e: ReturnType<typeof evaluateAslCode>) => e.issues.map((i) => i.code);

  it('muomaladagi o\'z kodimiz — ok', () => {
    expect(evaluateAslCode(info(), sale)).toEqual({ verdict: 'ok', issues: [] });
  });

  it('salbiy holatlar', () => {
    expect(codes(evaluateAslCode(info({ found: false }), sale))).toEqual(['ASL_NOT_FOUND']);
    expect(codes(evaluateAslCode(info({ status: 'WITHDRAWN' }), sale))).toEqual(['ASL_WITHDRAWN']);
    expect(codes(evaluateAslCode(info({ status: 'WRITTEN_OFF' }), sale))).toEqual(['ASL_WRITTEN_OFF']);
    expect(codes(evaluateAslCode(info({ status: 'APPLIED' }), sale))).toEqual(['ASL_NOT_INTRODUCED']);
    expect(codes(evaluateAslCode(info({ ownedByUs: false, status: null }), sale))).toEqual(['ASL_OTHER_OWNER']);
    expect(codes(evaluateAslCode(info({ extendedStatus: 'WAIT_SHIPMENT' }), sale))).toEqual(['ASL_WAIT_SHIPMENT']);
    expect(codes(evaluateAslCode(info({ verified: false }), sale))).toEqual(['ASL_NOT_VERIFIED']);
    expect(codes(evaluateAslCode(info({ packageType: 'BOX_LV_1' }), sale))).toEqual(['ASL_NOT_UNIT']);
    expect(codes(evaluateAslCode(info({ expirationDate: '2026-11-27' }), sale))).toEqual(['ASL_EXPIRED']);
    expect(evaluateAslCode(info({ status: 'WITHDRAWN' }), sale).verdict).toBe('negative');
  });

  it('kirimda: quti kodi salbiy emas; muddat/seriya farqi faqat ma\'lumot', () => {
    const r = evaluateAslCode(info({ packageType: 'BOX_LV_1', expirationDate: '2028-03-31', productSeries: 'S 2026' }), {
      context: 'receipt', todayIso: '2026-11-28', expectedExpiry: '2028-01-31', expectedSeries: 's2026',
    });
    expect(r.verdict).toBe('ok');
    expect(codes(r)).toEqual(['ASL_EXPIRY_MISMATCH']);
    expect(evaluateAslCode(info({ ownedByUs: false }), { context: 'receipt', todayIso: '2026-11-28' }).issues[0]!.message).toMatch(/STIR/);
  });
});

describe('Asl Belgisi: kassa savati', () => {
  const base = {
    line: { productId: 'p', batchId: 'b', units: 10, packSize: 10, packPrice: 10_000_00, vatRateBp: 1200, markingCodes: [FULL], prescription: null },
    product: { rx: false, marked: true, divisible: true, packSize: 10 },
    batch: { expiryDate: '2028-01-31', blocked: false, unitsAvailable: 100, price: { rx: false, basePrice: null, purchasePrice: 8_000_00, vatRateBp: 1200, referentPrice: null } },
    todayIso: '2026-11-28',
  };
  const negative = { code: FULL, status: 'in_stock' as const, unitsLeft: 10, asl: { verdict: 'negative' as const, message: 'Kod muomaladan chiqarilgan' } };

  it('salbiy javob: sozlamaga qarab to\'xtatadi yoki ogohlantiradi', () => {
    const block = checkSaleLine({ ...base, codes: [negative], aslMode: 'block' }, DEFAULT_SALE_POLICY);
    expect(block).toEqual([{ code: 'MARKING_ASL', blocking: true, message: 'Asl Belgisi: Kod muomaladan chiqarilgan' }]);
    expect(checkSaleLine({ ...base, codes: [negative], aslMode: 'warn' }, DEFAULT_SALE_POLICY)[0]!.blocking).toBe(false);
    expect(checkSaleLine({ ...base, codes: [negative], aslMode: 'off' }, DEFAULT_SALE_POLICY)).toEqual([]);
  });

  it('javob kelmagan (oflayn) kod faqat ichki tekshiruvdan o\'tadi', () => {
    expect(checkSaleLine({ ...base, codes: [{ code: FULL, status: 'in_stock', unitsLeft: 10 }], aslMode: 'block' }, DEFAULT_SALE_POLICY)).toEqual([]);
  });
});
