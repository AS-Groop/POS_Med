/**
 * FISKAL MODUL CHEGARASI
 * ======================
 * Bu paket kassaning fiskal qismi uchun YAGONA kirish nuqtasi. Qolgan dastur fiskal
 * modul bilan faqat `FiscalModule` interfeysi orqali gaplashadi.
 *
 * Nega alohida va kichik:
 *  - Fiskal modul (USB-token, smart-karta yoki virtual modul) bilan almashinuv
 *    protokoli operator ("Yangi texnologiyalar" markazi) tomonidan faqat shartnoma
 *    tuzilgandan keyin beriladi. Hozir u bizda YO'Q.
 *  - Fiskal ma'lumot yoki uni yuborish tartibi o'zgarsa, operator va Kiberxavfsizlik
 *    markazidan qayta xulosa olish kerak. Shuning uchun bu qism kam o'zgaradigan,
 *    qolgan dasturdan mustaqil modul bo'lishi shart.
 *
 * MUHIM: bu paketda haqiqiy fiskal chek chiqaradigan kod YO'Q va soxta fiskal belgi
 * hech qachon yaratilmaydi. Ikkita amalga oshirish bor:
 *  - `UnconfiguredFiscalModule` — ishchi rejim uchun standart: har qanday chekni rad etadi.
 *  - `TestFiscalModule` — faqat ishlab chiqish va namoyish uchun: `mode: 'test'` qaytaradi,
 *    chek esa "FISKAL CHEK EMAS" deb belgilanadi.
 *
 * Haqiqiy integratsiya (reyestrdagi hamkor kassa drayveri yoki operator protokoli)
 * paydo bo'lganda shu interfeysning uchinchi amalga oshirilishi yoziladi; kassaning
 * qolgan kodi o'zgarmaydi.
 */
import { type BasisPoints, type CardType, type FiscalOutcome, type PaymentMethod, type ReceiptType, type Tiyin, validateFiscalLabel } from '@pos-med/domain';

/** Chekning operator talab qiladigan rekvizitlari (943-son qaror; ofd.uz sxemasi). */
export interface FiscalReceiptRequest {
  /** Takroriy yuborishda nusxa yaratilmasligi uchun noyob identifikator. */
  idempotencyKey: string;
  type: ReceiptType;
  /** Kassadagi tartib raqami. */
  number: number;
  /** Hisob-kitob vaqti, ISO 8601, UTC+05:00. */
  issuedAt: string;
  seller: { name: string; tin: string; address: string; vatPayer: boolean };
  cashier: { id: string; fullName: string };
  /** Virtual kassa seriya raqami (`registerSerial`) va dastur versiyasi — chek rekviziti. Eski chek qayta urilganda bo'lmasligi mumkin. */
  register?: { serial: string; appVersion: string };
  /** Komitent (vositachi) STIR yoki JShShIR, bo'lsa. */
  commitentTin?: string;
  items: FiscalReceiptItem[];
  payments: FiscalPayment[];
  total: Tiyin;
  vatTotal: Tiyin;
  /** Qaytarish chekida: asl chek ma'lumotlari. */
  refundOf?: { fiscalSign: string; receiptSeq: string; issuedAt: string };
}

export interface FiscalReceiptItem {
  name: string;
  /** MXIK (IKPU) kodi, 17 raqam. */
  mxikCode: string;
  /** Qadoq kodi (tasnif.soliq.uz). */
  packageCode: string;
  barcode: string | null;
  /** Markirovka kodlari (to'liq, skanerdan o'qilganidek). */
  markingCodes: string[];
  /**
   * Chekning `label` rekviziti uchun identifikatsiya kodlari (01+GTIN+21+seriya, dorilarda 31 belgi) — Asl Belgisi sotuv
   * tavsiyalari v5.0, A varianti; `fiscalLabel()` bilan hosil qilinadi. Sotuv Asl Belgisiga FAQAT shu orqali yetadi.
   * A variantida bitta qadoq = bitta chek qatori: haqiqiy modul (OFD protokoli kelgach) qatorni shu kodlar bo'yicha bo'ladi.
   */
  markingLabels: string[];
  unitName: string;
  /** Miqdor: baza birlikda va qadoq hajmi (kasr qadoqni ifodalash uchun). */
  units: number;
  packSize: number;
  /** Bitta qadoq narxi. */
  packPrice: Tiyin;
  discount: Tiyin;
  total: Tiyin;
  vatRateBp: BasisPoints;
  vat: Tiyin;
}

export interface FiscalPayment {
  method: PaymentMethod;
  amount: Tiyin;
  cardType?: CardType;
  rrn?: string;
  socialCardMasked?: string;
}

/**
 * Modul tayyor emasligining sababi (texnik talab: "fiskal modul nosoz holatga kelganda yoki uning xotirasi to'lganda
 * avtomatik bloklash"). Haqiqiy modul o'z xatosini shu kodlardan biriga aylantiradi.
 */
export type FiscalFaultCode = 'NOT_CONFIGURED' | 'MODULE_MISSING' | 'MODULE_FAULT' | 'MODULE_FULL';

export type FiscalModuleState =
  | {
      ready: true;
      mode: 'fiscal';
      moduleSerial: string;
      /** Modul navbatidagi (operatorga hali yetmagan) cheklar soni. */
      pendingCount: number;
      lastSentAt: string | null;
      /** Navbatdagi eng eski yuborilmagan chek vaqti (ISO): 24 soatlik oflayn chegarasi shundan hisoblanadi. */
      oldestPendingAt?: string | null;
      /** Modul xotirasida yana nechta chek sig'adi (modul aytsa). 0 — xotira to'lgan. */
      capacityLeft?: number | null;
    }
  | { ready: true; mode: 'test'; notice: string }
  | { ready: false; reason: string; code?: FiscalFaultCode };

export interface FiscalModule {
  /** Modul holati: tayyormi, navbatda nechta chek bor. */
  state(): Promise<FiscalModuleState>;
  /**
   * Chekni ro'yxatdan o'tkazadi. Muvaffaqiyatsiz bo'lsa `FiscalError` tashlaydi —
   * bu holda kassa sotuvni YAKUNLAMAYDI.
   */
  registerReceipt(request: FiscalReceiptRequest): Promise<FiscalOutcome>;
  /** Smena ochish/yopish — modul talab qilsa. */
  openShift?(shiftId: string, at: string): Promise<void>;
  closeShift?(shiftId: string, at: string): Promise<void>;
}

export class FiscalError extends Error {
  constructor(
    public readonly code:
      | 'NOT_CONFIGURED'
      | 'MODULE_MISSING'
      | 'MODULE_FULL'
      | 'OFFLINE_LIMIT'
      | 'REJECTED'
      | 'INVALID_REQUEST',
    message: string,
  ) {
    super(message);
  }
}

export const TEST_MODE_NOTICE = 'SINOV REJIMI — FISKAL CHEK EMAS';

/** Kassa sotuvini to'xtatadigan fiskal holat. Kodlar kassa xatosi sifatida ham ishlatiladi. */
export interface FiscalLock {
  code: 'FISCAL_NOT_READY' | 'FISCAL_FAULT' | 'FISCAL_MEMORY_FULL' | 'FISCAL_OFFLINE_LIMIT';
  message: string;
}

/**
 * Fiskal modul holatidan kassa bloki (bo'lsa). Texnik talablar:
 *  - modul yo'q yoki sozlanmagan — chek urilmaydi ("fiskal modulsiz foydalanish imkoni cheklangan");
 *  - modul nosoz yoki xotirasi to'lgan — avtomatik blok;
 *  - modul cheklarni operatorga `offlineLimitHours` soatdan ortiq yubora olmayapti — avtomatik blok (24 soat oflayn).
 * Sinov moduli hech qachon bloklamaydi (u fiskal emas va buni chekda ochiq aytadi).
 */
export function fiscalLock(state: FiscalModuleState, nowMs: number, offlineLimitHours = 24): FiscalLock | null {
  if (!state.ready) {
    if (state.code === 'MODULE_FULL') return { code: 'FISCAL_MEMORY_FULL', message: `Fiskal modul xotirasi to'lgan: ${state.reason}` };
    if (state.code === 'MODULE_FAULT' || state.code === 'MODULE_MISSING') return { code: 'FISCAL_FAULT', message: `Fiskal modul ishlamayapti: ${state.reason}` };
    return { code: 'FISCAL_NOT_READY', message: state.reason };
  }
  if (state.mode !== 'fiscal') return null;
  if (state.capacityLeft !== undefined && state.capacityLeft !== null && state.capacityLeft <= 0) {
    return { code: 'FISCAL_MEMORY_FULL', message: "Fiskal modul xotirasi to'lgan: cheklar operatorga yuborilmaguncha yangi chek urib bo'lmaydi." };
  }
  if (state.pendingCount > 0 && state.oldestPendingAt) {
    const oldest = Date.parse(state.oldestPendingAt);
    if (Number.isFinite(oldest) && nowMs - oldest >= offlineLimitHours * 3_600_000) {
      return { code: 'FISCAL_OFFLINE_LIMIT', message: `Fiskal modul ${offlineLimitHours} soatdan beri cheklarni operatorga yubora olmayapti. Internetni tekshiring.` };
    }
  }
  return null;
}

/** So'rovning operator talablariga dastlabki mosligini tekshiradi (har qanday modul uchun umumiy). */
export function validateFiscalRequest(req: FiscalReceiptRequest): string[] {
  const errors: string[] = [];
  if (!/^\d{9}$|^\d{14}$/.test(req.seller.tin)) errors.push("Sotuvchi STIR/JShShIR noto'g'ri");
  if (!req.seller.address.trim()) errors.push("Hisob-kitob manzili ko'rsatilmagan");
  if (req.items.length === 0) errors.push("Chekda tovar yo'q");
  for (const [i, item] of req.items.entries()) {
    if (!/^\d{17}$/.test(item.mxikCode)) errors.push(`${i + 1}-qator: MXIK kodi 17 raqam bo'lishi kerak ("${item.name}")`);
    if (!item.packageCode) errors.push(`${i + 1}-qator: qadoq kodi yo'q ("${item.name}")`);
    if (item.total < 0 || item.units <= 0) errors.push(`${i + 1}-qator: miqdor yoki summa noto'g'ri`);
    if (item.markingLabels.length !== item.markingCodes.length) errors.push(`${i + 1}-qator: markirovka kodlari chek uchun o'qilmadi ("${item.name}")`);
    for (const label of item.markingLabels) {
      const problem = validateFiscalLabel(label);
      if (problem) errors.push(`${i + 1}-qator: markirovka kodi (label) noto'g'ri — ${problem}`);
    }
  }
  const paid = req.payments.reduce((a, p) => a + p.amount, 0);
  if (paid !== req.total) errors.push("To'lovlar yig'indisi chek summasiga teng emas");
  for (const p of req.payments) {
    if (p.method === 'card' && !p.cardType) errors.push("Karta to'lovida karta turi ko'rsatilmagan");
  }
  if (req.type === 'refund' && !req.refundOf) errors.push("Qaytarish chekida asl chek ma'lumoti yo'q");
  return errors;
}

/** Ishchi rejimdagi standart holat: fiskal integratsiya yo'q, sotuv mumkin emas. */
export class UnconfiguredFiscalModule implements FiscalModule {
  async state(): Promise<FiscalModuleState> {
    return { ready: false, code: 'NOT_CONFIGURED', reason: 'Fiskal modul ulanmagan. Operator bilan integratsiya sozlanmaguncha chek urib bo\'lmaydi.' };
  }
  async registerReceipt(): Promise<FiscalOutcome> {
    throw new FiscalError('NOT_CONFIGURED', "Fiskal modul ulanmagan: chek ro'yxatdan o'tkazilmadi");
  }
}

/**
 * Sinov moduli. Fiskal belgi, QR yoki operatorga yuborishni TAQLID QILMAYDI:
 * faqat so'rovni tekshiradi va chek fiskal emasligini ochiq bildiradi.
 */
export class TestFiscalModule implements FiscalModule {
  readonly received: FiscalReceiptRequest[] = [];
  private readonly seen = new Set<string>();

  async state(): Promise<FiscalModuleState> {
    return { ready: true, mode: 'test', notice: TEST_MODE_NOTICE };
  }

  async registerReceipt(request: FiscalReceiptRequest): Promise<FiscalOutcome> {
    const errors = validateFiscalRequest(request);
    if (errors.length) throw new FiscalError('INVALID_REQUEST', errors.join('; '));
    if (!this.seen.has(request.idempotencyKey)) {
      this.seen.add(request.idempotencyKey);
      this.received.push(request);
    }
    return { mode: 'test', status: 'not_fiscal', notice: TEST_MODE_NOTICE };
  }
}

export type FiscalMode = 'unconfigured' | 'test';

export function createFiscalModule(mode: FiscalMode): FiscalModule {
  return mode === 'test' ? new TestFiscalModule() : new UnconfiguredFiscalModule();
}
