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
  /**
   * Tranzaksiyaning unikal raqami (943-son qaror, 1-ilova 7-band rekviziti): karta to'lovida bank terminali RRN i,
   * QR to'lovda to'lov tizimining to'lov identifikatori (UzQR `pay_id` va h.k.). Naqd bo'lmagan to'lovda majburiy.
   */
  rrn?: string;
  /** Ijtimoiy karta raqamining birinchi va oxirgi 4 raqami. */
  socialCardMasked?: string;
}

export interface Prescription {
  /**
   * 943-son qaror, 2-ilova 6-band (PF-191, 10.09.2026): retsept bilan beriladigan dori FAQAT elektron retsept bilan sotiladi.
   * `paper` — eski yozuvlar bilan moslik uchun qoldirilgan; kassada retsept dorisi uchun qabul qilinmaydi.
   */
  kind: 'electronic' | 'paper';
  /** Elektron retsept raqami (retsept ID) — chekda majburiy aks etadi. */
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

/**
 * To'lov shakli — chek rekviziti (943-son qaror, 1-ilova 7-band, VM 393 tahriri, 22.10.2026 dan):
 * "naqd, bank kartalari, QR-kodli to'lov yoki aralash". Bir nechta turli usul bo'lsa — aralash.
 */
export type PaymentForm = 'cash' | 'card' | 'qr' | 'mixed';

export const PAYMENT_FORM_UZ: Record<PaymentForm, string> = {
  cash: 'Naqd',
  card: 'Bank kartalari',
  qr: "QR-kodli to'lov",
  mixed: 'Aralash',
};

export function paymentForm(payments: readonly Pick<Payment, 'method' | 'amount'>[]): PaymentForm {
  const methods = [...new Set(payments.filter((p) => p.amount > 0).map((p) => p.method))];
  if (methods.length === 1) return methods[0]!;
  return methods.length === 0 ? 'cash' : 'mixed';
}

/** Tranzaksiya raqami: bo'sh joysiz, 1–40 belgi (harf, raqam, `-`, `_`, `/`, `.`). */
export function isValidTransactionId(value: string | undefined): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9._/-]{1,40}$/.test(value.trim());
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
    // Chek rekviziti: tranzaksiyaning unikal raqami (943-son qaror, 1-ilova 7-band). Qaror bo'yicha majburiy, lekin Aziz qarori
    // (2026-12-02) bilan terminal/UzQR integratsiyasigacha VAQTINCHA ixtiyoriy: kiritilsa formati tekshiriladi va chekka chiqadi.
    if (p.method !== 'cash' && p.rrn !== undefined && p.rrn !== '' && !isValidTransactionId(p.rrn)) {
      throw new SaleError('TRANSACTION_ID_INVALID', "Tranzaksiya raqami noto'g'ri: bo'sh joysiz, 40 belgigacha (harf, raqam, - _ / .)");
    }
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
  /**
   * Retsept dorisini elektron retsept ID siz sotish: `require` — taqiqlanadi (standart; 943-son qaror, 2-ilova 6-band, PF-191
   * talabiga FAQAT shu mos), `warn` — faqat ogohlantirish, `off` — tekshirilmaydi. Tanlov panelda qaytarildi (Aziz qarori,
   * 2026-12-02); `warn`/`off` qarorga mos emasligi panelda yozilgan.
   */
  rxPolicy: RxPolicy;
  /**
   * Markirovka kodi kirim qilinmagan (tugun bazasida topilmagan) bo'lsa sotuvni to'xtatish. Kodning O'ZI majburiy va bu
   * sozlamaga bog'liq emas (943-son qaror: kod bo'lmasa chek shakllantirilmaydi).
   */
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
  // 943-son qaror (PF-191): retsept dorisi faqat elektron retsept ID bilan — kassada doim majburiy (2026-12-02).
  rxPolicy: 'require',
  requireMarkingCodes: true,
  maxDiscountBp: 1000,
  expiryWarnDays: 30,
  // Aziz qarori (2026-11-29): guvohnomasi bekor qilingan dori kassada sotilmaydi.
  annulledRegPolicy: 'block',
};

export type SaleIssueCode =
  | 'EXPIRED'
  | 'EXPIRY_MISSING'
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
  | 'MARKING_EXPIRED'
  | 'RX_PRESCRIPTION_REQUIRED'
  | 'MXIK_REQUIRED'
  | 'BARCODE_REQUIRED'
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
  /**
   * `regAnnulled` — tovar MXIK kodi dorilar ma'lumotnomasida "guvohnoma bekor qilingan" deb belgilangan.
   * `mxikCode`, `packageCode`, `barcode` — chekning majburiy rekvizitlari (943-son qaror, 1-ilova 3, 7-band). Berilmasa
   * (eski chaqiruv) tekshirilmaydi; kassa ularni doim beradi.
   */
  product: {
    rx: boolean; marked: boolean; divisible: boolean; packSize: number; regAnnulled?: boolean;
    mxikCode?: string | null; packageCode?: string | null; barcode?: string | null;
  };
  batch: {
    expiryDate: string;
    blocked: boolean;
    /** Lokal ko'rinadigan qoldiq (baza birlik). */
    unitsAvailable: number;
    price: PriceContext;
  };
  /** Qatordagi har bir kod uchun: holati va qolgan birliklar (ochilgan qadoq uchun). */
  /** `asl` — Asl Belgisi tekshiruvi natijasi (kassa keshidan), bo'lsa. Tekshirilmagan kod ichki tekshiruv bilan o'tadi. */
  /** `expiry` — DataMatrix ichidagi yaroqlilik muddati (AI 17), kodda bo'lsa (YYYY-MM-DD). */
  codes: { code: string; status: MarkingStatus; unitsLeft: number; asl?: { verdict: AslVerdict; message: string }; expiry?: string | null }[];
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

  // 943-son qaror, 1-ilova 6-band: yaroqlilik muddati ko'rsatilmagan yoki o'tgan tovar sotilmaydi (chek chop etilmaydi).
  if (!isIsoDate(batch.expiryDate)) {
    block('EXPIRY_MISSING', "Partiyada yaroqlilik muddati ko'rsatilmagan: sotib bo'lmaydi");
  } else {
    const daysLeft = daysBetween(todayIso, batch.expiryDate);
    if (daysLeft < 0) block('EXPIRED', "Yaroqlilik muddati o'tgan partiya sotilmaydi");
    else if (daysLeft <= policy.expiryWarnDays) warn('EXPIRING_SOON', `Yaroqlilik muddati ${daysLeft} kundan keyin tugaydi`);
  }

  // Chekning majburiy rekvizitlari: MXIK kodi va o'lchov birligi (qadoq kodi), shtrix-kod (943-son qaror, 1-ilova 3, 7-band;
  // 2-ilova 8-band: majburiy rekvizitsiz chek bilan foydalanish taqiqlanadi).
  if (product.mxikCode !== undefined && !/^\d{17}$/.test(product.mxikCode ?? '')) block('MXIK_REQUIRED', "Tovar kartochkasida MXIK kodi yo'q yoki noto'g'ri: boshqaruv panelida to'ldiring");
  else if (product.packageCode !== undefined && !product.packageCode) block('MXIK_REQUIRED', "Tovar kartochkasida MXIK bo'yicha o'lchov birligi (qadoq kodi) yo'q: boshqaruv panelida to'ldiring");
  if (product.barcode !== undefined && !product.barcode) block('BARCODE_REQUIRED', "Tovar kartochkasida shtrix-kod yo'q: chekda majburiy rekvizit, boshqaruv panelida qo'shing");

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
    // 943-son qaror, 2-ilova 6-band: bitta chekda ikkita bir xil markirovka kodi bo'lmasligi.
    if (new Set(given).size !== given.length) block('MARKING_DUPLICATE', 'Bir xil markirovka kodi chekda ikki marta: takror skanerlangan kodni olib tashlang');
    // 943-son qaror, 1-ilova 6-band: 2D skaner kodidan o'qilgan yaroqlilik muddati o'tgan bo'lsa — chek chop etilmaydi.
    for (const c of codes) {
      if (c.expiry && isIsoDate(c.expiry) && daysBetween(todayIso, c.expiry) < 0) block('MARKING_EXPIRED', `Markirovka kodidagi yaroqlilik muddati o'tgan (${c.expiry}): sotib bo'lmaydi`);
    }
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
      // 943-son qaror, 2-ilova 6-band: markirovka kodi aks ettirilmasa chek shakllantirilmaydi — sozlanmaydi.
      block('MARKING_REQUIRED', 'Markirovkalangan tovar: qadoqdagi DataMatrix kodni skanerlang');
    } else if (coverable < line.units) {
      block('MARKING_NOT_ENOUGH', 'Skanerlangan kodlar miqdorni qoplamaydi: har bir qadoq kodini skanerlang');
    }
  }

  // 943-son qaror, 2-ilova 6-band (PF-191, 10.09.2026): retsept dorisi faqat elektron retsept bilan; chekda retsept ID
  // majburiy. Tashkilot sozlamasi (`rxPolicy`): `require` (standart, qarorga mos) — to'siq, `warn` — ogohlantirish, `off` — tekshirilmaydi.
  if (product.rx && policy.rxPolicy !== 'off') {
    const rx = line.prescription;
    const report = policy.rxPolicy === 'require' ? block : warn;
    if (!rx || !isValidPrescriptionId(rx.number)) report('RX_PRESCRIPTION_REQUIRED', "Retsept bo'yicha beriladigan dori: elektron retsept raqamini (retsept ID) kiriting");
    else if (rx.kind !== 'electronic') report('RX_PRESCRIPTION_REQUIRED', "Retsept dorisi faqat elektron retsept bilan sotiladi: qog'oz retsept qabul qilinmaydi");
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

function isIsoDate(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
}

/** Elektron retsept raqami (retsept ID): 3–80 belgi, harf/raqam va `-`, `/`, `_`, `.`. */
export function isValidPrescriptionId(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}._/-]{2,79}$/u.test(value.trim());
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
