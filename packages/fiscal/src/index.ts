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
import {
  type BasisPoints,
  type CardType,
  type FiscalOutcome,
  type PaymentForm,
  type PaymentMethod,
  type ReceiptType,
  type SaleCorrection,
  type Tiyin,
  MAX_OFFLINE_HOURS,
  isValidPrescriptionId,
  isValidTransactionId,
  paymentForm,
  tryParseMarkingCode,
  validateFiscalLabel,
} from '@pos-med/domain';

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
  /** To'lov shakli: naqd, bank kartalari, QR-kodli to'lov yoki aralash (1-ilova 7-band, VM 393). */
  paymentForm: PaymentForm;
  total: Tiyin;
  vatTotal: Tiyin;
  /** Qaytarish chekida: asl chek ma'lumotlari. */
  refundOf?: { fiscalSign: string; receiptSeq: string; issuedAt: string };
  /** Tuzatuvchi chek (1-ilova 38¹-band): asosi va asl hisob-kitob sanasi. */
  correction?: SaleCorrection;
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
  /** Retsept bilan beriladigan dori — elektron retsept ID chekda majburiy (2-ilova 6-band, PF-191). */
  rx: boolean;
  /** Elektron retsept raqami (retsept ID). */
  prescriptionId: string | null;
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
      /** Navbatdagi eng eski yuborilmagan chek vaqti (ISO): 48 soatlik oflayn chegarasi shundan hisoblanadi. */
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
  /** Smena ochish — modul talab qilsa. */
  openShift?(shiftId: string, at: string): Promise<void>;
  /**
   * Smena yopish: Z-hisobot fiskal modul xotirasida shakllanadi (2-ilova 5-bob, 11-band). Modul Z-hisobot rekvizitlarini
   * qaytaradi; kassa ularni smena yozuviga saqlaydi va hisobotga chiqaradi. Kassa Z-hisobotni O'ZI yaratmaydi.
   */
  closeShift?(shiftId: string, at: string): Promise<FiscalZReport | void>;
}

/** Fiskal modul qaytargan Z-hisobot rekvizitlari (haqiqiy modul protokoli kelgach to'ldiriladi). */
export interface FiscalZReport {
  moduleSerial: string;
  /** Z-hisobot raqami (modulda). */
  number: string;
  openedAt: string;
  closedAt: string;
  receiptCount: number;
  /** Modul imzosi / fiskal belgisi, bo'lsa. */
  fiscalSign?: string;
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
  code: 'FISCAL_NOT_READY' | 'FISCAL_FAULT' | 'FISCAL_MEMORY_FULL' | 'FISCAL_OFFLINE_LIMIT' | 'FISCAL_MODULE_MISMATCH';
  message: string;
}

/**
 * Fiskal modul holatidan kassa bloki (bo'lsa). Texnik talablar:
 *  - modul yo'q yoki sozlanmagan — chek urilmaydi ("fiskal modulsiz foydalanish imkoni cheklangan");
 *  - modul nosoz yoki xotirasi to'lgan — avtomatik blok;
 *  - modul cheklarni operatorga `offlineLimitHours` soatdan ortiq yubora olmayapti — avtomatik blok (943-son qaror:
 *    48 soat oflayn; birinchi oflayn chek 48 soat ichida operatorga yetishi shart). 48 dan katta qiymat 48 ga tushiriladi.
 * Sinov moduli hech qachon bloklamaydi (u fiskal emas va buni chekda ochiq aytadi).
 */
export function fiscalLock(state: FiscalModuleState, nowMs: number, offlineLimitHours: number = MAX_OFFLINE_HOURS): FiscalLock | null {
  offlineLimitHours = Math.min(offlineLimitHours, MAX_OFFLINE_HOURS);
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

/**
 * Bitta fiskal modul — bitta virtual kassa (2-ilova 6-band). Kassa birinchi ko'rgan modul seriyasini o'ziga bog'laydi
 * (`boundSerial`); boshqa seriyali modul paydo bo'lsa — blok. Modul almashtirilsa kassa TXKM orqali qayta faollashtiriladi.
 */
export function fiscalBindingLock(state: FiscalModuleState, boundSerial: string | null): FiscalLock | null {
  if (!state.ready || state.mode !== 'fiscal' || !boundSerial || state.moduleSerial === boundSerial) return null;
  return {
    code: 'FISCAL_MODULE_MISMATCH',
    message: `Kassaga boshqa fiskal modul ulangan (${state.moduleSerial}; kassaga bog'langan: ${boundSerial}). Bitta modul faqat bitta kassada ishlaydi: asl modulni qayta ulang yoki texnik xizmat ko'rsatish markaziga murojaat qiling.`,
  };
}

/**
 * So'rovning operator talablariga dastlabki mosligini tekshiradi (har qanday modul uchun umumiy). 943-son qaror,
 * 1-ilova 7-band (chek rekvizitlari) va 2-ilova 6, 8-bandlar: majburiy rekvizit bo'lmasa chek shakllantirilmaydi.
 */
export function validateFiscalRequest(req: FiscalReceiptRequest): string[] {
  const errors: string[] = [];
  if (!req.seller.name.trim()) errors.push("Tadbirkorlik subyekti nomi ko'rsatilmagan");
  if (!/^\d{9}$|^\d{14}$/.test(req.seller.tin)) errors.push("Sotuvchi STIR/JShShIR noto'g'ri");
  if (!req.seller.address.trim()) errors.push("Hisob-kitob manzili ko'rsatilmagan");
  if (!req.register?.serial || !req.register.appVersion) errors.push("Virtual kassa seriya raqami yoki dastur versiyasi yo'q");
  if (!Number.isSafeInteger(req.number) || req.number <= 0) errors.push("Chekning tartib raqami noto'g'ri");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:00$/.test(req.issuedAt)) errors.push("To'lov sanasi va vaqti UTC+05:00 bo'yicha emas");
  if (req.items.length === 0) errors.push("Chekda tovar yo'q");
  const identities = new Set<string>();
  for (const [i, item] of req.items.entries()) {
    if (!item.name.trim()) errors.push(`${i + 1}-qator: tovar nomi yo'q`);
    if (!/^\d{17}$/.test(item.mxikCode)) errors.push(`${i + 1}-qator: MXIK kodi 17 raqam bo'lishi kerak ("${item.name}")`);
    if (!item.packageCode) errors.push(`${i + 1}-qator: MXIK bo'yicha o'lchov birligi (qadoq kodi) yo'q ("${item.name}")`);
    if (!item.barcode) errors.push(`${i + 1}-qator: shtrix-kod yo'q ("${item.name}")`);
    // Retsept ID bo'lmasligi kassa siyosatiga bog'liq (`rxPolicy`; standart — kassa to'xtatadi). Bu yerda faqat berilgan ID formati.
    if (item.prescriptionId !== null && !isValidPrescriptionId(item.prescriptionId)) errors.push(`${i + 1}-qator: retsept raqami (retsept ID) noto'g'ri ("${item.name}")`);
    for (const code of item.markingCodes) {
      const identity = tryParseMarkingCode(code)?.identity ?? code;
      if (identities.has(identity)) errors.push(`${i + 1}-qator: chekda bir xil markirovka kodi ikki marta ("${item.name}")`);
      identities.add(identity);
    }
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
    // Tranzaksiya raqami vaqtincha ixtiyoriy (Aziz qarori 2026-12-02, terminal integratsiyasigacha): berilgan bo'lsa formati.
    if (p.method !== 'cash' && p.rrn !== undefined && p.rrn !== '' && !isValidTransactionId(p.rrn)) errors.push("Tranzaksiya raqami noto'g'ri");
  }
  if (req.payments.length && req.paymentForm !== paymentForm(req.payments)) errors.push("To'lov shakli to'lovlarga mos emas");
  if (req.type === 'refund' && !req.refundOf) errors.push("Qaytarish chekida asl chek ma'lumoti yo'q");
  if (req.correction && req.type !== 'sale') errors.push('Tuzatuvchi chek faqat sotuv turida');
  if (req.correction && (!req.correction.basis.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(req.correction.settledOn))) errors.push("Tuzatuvchi chek asosi yoki asl sana ko'rsatilmagan");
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
