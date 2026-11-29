/**
 * Chek hisobi va sotuv tekshiruvlari. Kassa (oflayn) ham, server (qabul qilishda
 * qayta tekshirish) ham AYNAN shu kodni ishlatadi, shunda summalar tiyingacha mos keladi.
 */
import { type BasisPoints, type Tiyin, allocate, mulDivRound, sum } from './money.ts';
import { type PriceContext, type PricingRules, DEFAULT_PRICING_RULES, computePriceLimits, vatIncluded } from './pricing.ts';
import type { AslMode, AslVerdict } from './aslbelgisi.ts';
import { daysBetween } from './stock.ts';

export type ReceiptType = 'sale' | 'refund';
export type PaymentMethod = 'cash' | 'card' | 'qr';
/** 2025-yil 1-iyuldan kassir karta turini tanlaydi va u operatorga yuboriladi. */
export type CardType = 'personal' | 'corporate' | 'social';

export interface Payment {
  method: PaymentMethod;
  amount: Tiyin;
  cardType?: CardType;
  /** Bank tranzaksiyasining noyob raqami (RRN). */
  rrn?: string;
  /** Ijtimoiy karta raqamining birinchi va oxirgi 4 raqami. */
  socialCardMasked?: string;
}

export interface Prescription {
  kind: 'electronic' | 'paper';
  /** Retsept raqami yoki elektron retsept identifikatori. */
  number: string;
  /** Elektron retsept platformada tekshirilganmi (integratsiya paydo bo'lgach). */
  verified: boolean;
  doctor?: string;
}

export interface ReceiptLineInput {
  productId: string;
  batchId: string;
  /** Baza birlikdagi miqdor. */
  units: number;
  /** Qadoqdagi baza birliklar soni. */
  packSize: number;
  /** Bitta qadoq narxi, QQS bilan. */
  packPrice: Tiyin;
  vatRateBp: BasisPoints;
  /** Qator bo'yicha qo'lda chegirma (tiyin). */
  discount?: Tiyin;
  /** Skanerlangan markirovka kodlari (asl satr). */
  markingCodes?: string[];
  prescription?: Prescription | null;
}

export interface ReceiptLineTotals {
  /** Chegirmasiz summa. */
  gross: Tiyin;
  /** Qator chegirmasi + chek chegirmasidan ulush. */
  discount: Tiyin;
  /** To'lanadigan summa (QQS ichida). */
  total: Tiyin;
  vat: Tiyin;
}

export interface ReceiptTotals {
  lines: ReceiptLineTotals[];
  subtotal: Tiyin;
  discountTotal: Tiyin;
  total: Tiyin;
  vatTotal: Tiyin;
  vatByRate: Record<string, Tiyin>;
}

export class SaleError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Qator summasi: qadoq narxi × birliklar / qadoq hajmi (qisman sotuvda narx avtomatik bo'linadi). */
export function lineGross(packPrice: Tiyin, units: number, packSize: number): Tiyin {
  if (!Number.isSafeInteger(units) || units <= 0) throw new SaleError('BAD_QTY', "Miqdor musbat butun son bo'lishi kerak");
  if (!Number.isSafeInteger(packSize) || packSize < 1) throw new SaleError('BAD_PACK', "Qadoq hajmi noto'g'ri");
  return mulDivRound(packPrice, units, packSize);
}

/**
 * Chek summalarini hisoblaydi. Chek darajasidagi chegirma qatorlarga summasiga
 * mutanosib taqsimlanadi; QQS chegirmadan KEYINGI summadan hisoblanadi
 * (talab: chegirmali chekda QQS matematik jihatdan to'g'ri bo'lishi kerak).
 */
export function computeReceipt(lines: readonly ReceiptLineInput[], receiptDiscount: Tiyin = 0): ReceiptTotals {
  if (lines.length === 0) throw new SaleError('EMPTY', "Chek bo'sh");
  const gross = lines.map((l) => lineGross(l.packPrice, l.units, l.packSize));
  const ownDiscount = lines.map((l, i) => {
    const d = l.discount ?? 0;
    if (!Number.isSafeInteger(d) || d < 0 || d > gross[i]!) {
      throw new SaleError('BAD_DISCOUNT', "Qator chegirmasi noto'g'ri");
    }
    return d;
  });
  const afterOwn = gross.map((g, i) => g - ownDiscount[i]!);
  const base = sum(afterOwn);
  if (!Number.isSafeInteger(receiptDiscount) || receiptDiscount < 0 || receiptDiscount > base) {
    throw new SaleError('BAD_DISCOUNT', "Chek chegirmasi noto'g'ri");
  }
  const shared = receiptDiscount > 0 ? allocate(receiptDiscount, afterOwn) : afterOwn.map(() => 0);
  const vatByRate: Record<string, Tiyin> = {};
  const outLines = lines.map((l, i) => {
    const discount = ownDiscount[i]! + shared[i]!;
    const total = gross[i]! - discount;
    const vat = vatIncluded(total, l.vatRateBp);
    const key = String(l.vatRateBp);
    vatByRate[key] = (vatByRate[key] ?? 0) + vat;
    return { gross: gross[i]!, discount, total, vat };
  });
  return {
    lines: outLines,
    subtotal: sum(gross),
    discountTotal: sum(outLines.map((l) => l.discount)),
    total: sum(outLines.map((l) => l.total)),
    vatTotal: sum(outLines.map((l) => l.vat)),
    vatByRate,
  };
}

export interface Settlement {
  /** Naqd bo'lmagan to'lovlar yig'indisi. */
  nonCash: Tiyin;
  /** Xaridor bergan naqd pul. */
  cashReceived: Tiyin;
  /** Qaytim. */
  change: Tiyin;
  /** Kassada qoladigan naqd pul (cashReceived - change). */
  cashKept: Tiyin;
}

/**
 * To'lovlarni chek summasi bilan solishtiradi.
 * Qoidalar: naqd bo'lmagan to'lov chek summasidan oshmaydi; qaytim faqat naqddan;
 * karta to'lovida karta turi majburiy.
 */
export function settlePayments(total: Tiyin, payments: readonly Payment[]): Settlement {
  if (payments.length === 0) throw new SaleError('NO_PAYMENT', "To'lov kiritilmagan");
  let nonCash = 0;
  let cash = 0;
  for (const p of payments) {
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw new SaleError('BAD_PAYMENT', "To'lov summasi noto'g'ri");
    if (p.method === 'card' && !p.cardType) throw new SaleError('CARD_TYPE_REQUIRED', 'Karta turini tanlang (shaxsiy, korporativ yoki ijtimoiy)');
    if (p.method === 'cash') cash += p.amount;
    else nonCash += p.amount;
  }
  if (nonCash > total) throw new SaleError('NONCASH_OVERPAY', "Naqd bo'lmagan to'lov chek summasidan oshib ketdi");
  if (nonCash + cash < total) throw new SaleError('UNDERPAID', "To'lov yetarli emas");
  const change = nonCash + cash - total;
  return { nonCash, cashReceived: cash, change, cashKept: cash - change };
}

/* ------------------------------------------------------------------ */
/* Sotuvdan oldingi tekshiruvlar                                        */
/* ------------------------------------------------------------------ */

/**
 * Markirovka kodi holati: omborda, qadoq ochilgan (qisman sotilgan), sotilgan,
 * xaridordan qaytgan (karantinda), hisobdan chiqarilgan, yetkazib beruvchiga qaytarilgan.
 */
export type MarkingStatus =
  | 'in_stock'
  | 'opened'
  | 'sold'
  | 'returned'
  | 'written_off'
  | 'supplier_returned'
  | 'unknown';

export type RxPolicy = 'require' | 'warn' | 'off';
/** Ro'yxatdan o'tkazish guvohnomasi bekor qilingan dori: sotuvni to'xtatish / ogohlantirish / tekshirmaslik. */
export type AnnulledRegPolicy = 'block' | 'warn' | 'off';

export interface SalePolicy {
  /** Retsept dorisini retsept ma'lumotisiz sotish: taqiqlash / ogohlantirish / tekshirmaslik. */
  rxPolicy: RxPolicy;
  /** Markirovkalangan tovarni kodsiz sotishni taqiqlash. */
  requireMarkingCodes: boolean;
  /** Kassir bera oladigan eng katta chegirma (bp). */
  maxDiscountBp: BasisPoints;
  /** Muddati shuncha kundan kam qolgan partiya haqida ogohlantirish. */
  expiryWarnDays: number;
  /**
   * Davlat reyestrida guvohnomasi bekor qilingan dori (dorilar ma'lumotnomasi bo'yicha, MXIK orqali).
   * Eski tugun sozlamasida bo'lmasligi mumkin — u holda standart (`block`).
   */
  annulledRegPolicy?: AnnulledRegPolicy;
}

export const DEFAULT_SALE_POLICY: SalePolicy = {
  // Standart — faqat ogohlantirish (Aziz qarori, 2026-11-28): kassir retsept ma'lumotini xohlasa kiritadi, sotuv to'xtamaydi.
  // Qat'iy rejim kerak bo'lgan dorixona uni sozlamalarda `require` ga o'tkazadi.
  rxPolicy: 'warn',
  requireMarkingCodes: true,
  maxDiscountBp: 1000,
  expiryWarnDays: 30,
  // Aziz qarori (2026-11-29): guvohnomasi bekor qilingan dori kassada sotilmaydi.
  annulledRegPolicy: 'block',
};

export type SaleIssueCode =
  | 'EXPIRED'
  | 'EXPIRING_SOON'
  | 'SERIES_BLOCKED'
  | 'INSUFFICIENT_STOCK'
  | 'NOT_DIVISIBLE'
  | 'MARKING_REQUIRED'
  | 'MARKING_NOT_ENOUGH'
  | 'MARKING_DUPLICATE'
  | 'MARKING_NOT_SELLABLE'
  | 'MARKING_UNKNOWN'
  | 'MARKING_ASL'
  | 'RX_PRESCRIPTION_REQUIRED'
  | 'REG_ANNULLED'
  | 'PRICE_OVER_LIMIT'
  | 'DISCOUNT_OVER_LIMIT';

export interface SaleIssue {
  code: SaleIssueCode;
  blocking: boolean;
  message: string;
}

export interface LineCheckInput {
  line: ReceiptLineInput;
  /** `regAnnulled` — tovar MXIK kodi dorilar ma'lumotnomasida "guvohnoma bekor qilingan" deb belgilangan. */
  product: { rx: boolean; marked: boolean; divisible: boolean; packSize: number; regAnnulled?: boolean };
  batch: {
    expiryDate: string;
    blocked: boolean;
    /** Lokal ko'rinadigan qoldiq (baza birlik). */
    unitsAvailable: number;
    price: PriceContext;
  };
  /** Qatordagi har bir kod uchun: holati va qolgan birliklar (ochilgan qadoq uchun). */
  /** `asl` — Asl Belgisi tekshiruvi natijasi (kassa keshidan), bo'lsa. Tekshirilmagan kod ichki tekshiruv bilan o'tadi. */
  codes: { code: string; status: MarkingStatus; unitsLeft: number; asl?: { verdict: AslVerdict; message: string } }[];
  todayIso: string;
  /** Asl Belgisi salbiy natijasi bilan nima qilinadi (tashkilot sozlamasi). Berilmasa — tekshirilmaydi. */
  aslMode?: AslMode;
}

export function checkSaleLine(
  input: LineCheckInput,
  policy: SalePolicy = DEFAULT_SALE_POLICY,
  pricing: PricingRules = DEFAULT_PRICING_RULES,
): SaleIssue[] {
  const { line, product, batch, codes, todayIso } = input;
  const issues: SaleIssue[] = [];
  const block = (code: SaleIssueCode, message: string) => issues.push({ code, blocking: true, message });
  const warn = (code: SaleIssueCode, message: string) => issues.push({ code, blocking: false, message });

  const daysLeft = daysBetween(todayIso, batch.expiryDate);
  if (daysLeft < 0) block('EXPIRED', "Yaroqlilik muddati o'tgan partiya sotilmaydi");
  else if (daysLeft <= policy.expiryWarnDays) warn('EXPIRING_SOON', `Yaroqlilik muddati ${daysLeft} kundan keyin tugaydi`);

  if (batch.blocked) block('SERIES_BLOCKED', 'Seriya bloklangan (chaqirib olingan yoki karantinda)');

  if (product.regAnnulled) {
    const mode = policy.annulledRegPolicy ?? DEFAULT_SALE_POLICY.annulledRegPolicy;
    const message = "Davlat reyestrida bu dorining ro'yxatdan o'tkazish guvohnomasi bekor qilingan";
    if (mode === 'block') block('REG_ANNULLED', `${message}: sotib bo'lmaydi`);
    else if (mode === 'warn') warn('REG_ANNULLED', message);
  }

  if (line.units > batch.unitsAvailable) {
    // Bir nechta kassa bitta partiyadan sotishi mumkin: lokal qoldiq aniq emas,
    // lekin o'z ko'rgan qoldig'idan ortig'ini sotishga yo'l qo'yilmaydi.
    block('INSUFFICIENT_STOCK', `Qoldiq yetarli emas (mavjud: ${batch.unitsAvailable})`);
  }

  if (!product.divisible && line.units % product.packSize !== 0) {
    block('NOT_DIVISIBLE', "Bu tovar qadoqni bo'lib sotilmaydi");
  }

  if (product.marked) {
    const given = line.markingCodes ?? [];
    if (new Set(given).size !== given.length) block('MARKING_DUPLICATE', 'Bir xil markirovka kodi ikki marta kiritilgan');
    for (const c of codes) {
      if (c.status === 'unknown') {
        (policy.requireMarkingCodes ? block : warn)('MARKING_UNKNOWN', 'Markirovka kodi kirim qilinmagan (bazada topilmadi)');
      } else if (c.status !== 'in_stock' && c.status !== 'opened') {
        block('MARKING_NOT_SELLABLE', 'Markirovka kodi avval sotilgan yoki muomaladan chiqarilgan');
      }
    }
    // Asl Belgisi: faqat aniq salbiy javob hisobga olinadi. Javob kelmagan (oflayn) kod to'xtatilmaydi — 8-qoida.
    if (input.aslMode && input.aslMode !== 'off') {
      for (const c of codes) {
        if (c.asl?.verdict === 'negative') (input.aslMode === 'block' ? block : warn)('MARKING_ASL', `Asl Belgisi: ${c.asl.message}`);
      }
    }
    const coverable = codes
      .filter((c) => c.status === 'in_stock' || c.status === 'opened')
      .reduce((a, c) => a + c.unitsLeft, 0);
    if (given.length === 0) {
      (policy.requireMarkingCodes ? block : warn)('MARKING_REQUIRED', 'Markirovkalangan tovar: qadoqdagi DataMatrix kodni skanerlang');
    } else if (coverable < line.units) {
      block('MARKING_NOT_ENOUGH', 'Skanerlangan kodlar miqdorni qoplamaydi: har bir qadoq kodini skanerlang');
    }
  }

  if (product.rx && !line.prescription) {
    if (policy.rxPolicy === 'require') block('RX_PRESCRIPTION_REQUIRED', "Retsept bo'yicha beriladigan dori: retsept ma'lumotini kiriting");
    else if (policy.rxPolicy === 'warn') warn('RX_PRESCRIPTION_REQUIRED', "Retsept bo'yicha beriladigan dori — retsept ma'lumoti kiritilmagan");
  }

  const limits = computePriceLimits(batch.price, pricing);
  if (limits.max !== null && line.packPrice > limits.max) {
    block('PRICE_OVER_LIMIT', 'Narx ruxsat etilgan chegaradan (ustama yoki referent narx) yuqori');
  }

  const gross = lineGross(line.packPrice, line.units, line.packSize);
  const maxDiscount = mulDivRound(gross, policy.maxDiscountBp, 10_000);
  if ((line.discount ?? 0) > maxDiscount) {
    block('DISCOUNT_OVER_LIMIT', `Chegirma ${policy.maxDiscountBp / 100}% dan oshmasligi kerak`);
  }
  return issues;
}

/** Qaytarish: asl chekdagi qatordan qaytariladigan summa (mutanosib, tiyingacha aniq). */
export function refundAmount(originalTotal: Tiyin, originalUnits: number, refundUnits: number, alreadyRefundedUnits: number, alreadyRefundedAmount: Tiyin): Tiyin {
  if (refundUnits <= 0 || refundUnits + alreadyRefundedUnits > originalUnits) {
    throw new SaleError('BAD_REFUND_QTY', 'Qaytariladigan miqdor asl chekdagidan oshib ketdi');
  }
  // Oxirgi bo'lak qoldiqni oladi: qisman qaytarishlar yig'indisi asl summaga teng bo'ladi.
  if (refundUnits + alreadyRefundedUnits === originalUnits) return originalTotal - alreadyRefundedAmount;
  return mulDivRound(originalTotal, refundUnits, originalUnits);
}
