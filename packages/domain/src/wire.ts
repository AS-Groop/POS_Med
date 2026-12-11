/**
 * Kassa ↔ server almashinuv formatlari (yagona manba).
 * Server kelgan ma'lumotni zod bilan tekshiradi; bu yerda faqat TypeScript turlari.
 */
import type { BasisPoints, Tiyin } from './money.ts';
import type { PricingRules } from './pricing.ts';
import type { OfflinePolicy } from './offline.ts';
import type { MarkingStatus, Payment, Prescription, ReceiptType, SalePolicy } from './sale.ts';
import type { Role } from './roles.ts';
import type { LicenseStage } from './license.ts';
import type { SecurityPolicy } from './security.ts';
import type { AslIssue, AslPolicy, AslVerdict } from './aslbelgisi.ts';

/** Kassa → tugun: sotuvdan oldin kodlarni Asl Belgisida tekshirish (POST /pos/asl-check). */
export interface PosAslCheckRequest {
  codes: string[];
}
export interface PosAslCheckResult {
  /** GTIN + seriya (marking_codes kaliti). */
  identity: string;
  verdict: AslVerdict;
  issues: AslIssue[];
  checkedAt: string | null;
  /** api — hozir so'raldi; cache — yaqinda tekshirilgan; none — tekshirib bo'lmadi. */
  source: 'api' | 'cache' | 'none';
}
export interface PosAslCheckResponse {
  /** false — tugunda Asl Belgisi ulanmagan (kalit yo'q) yoki tekshiruv o'chirilgan. */
  enabled: boolean;
  results: PosAslCheckResult[];
  /** Tekshirib bo'lmagan bo'lsa sababi (internet, kalit muddati...). */
  error?: string;
}

export type ControlledKind = 'none' | 'narcotic' | 'psychotropic' | 'potent';
export type StorageCondition = 'room' | 'cool' | 'fridge' | 'freezer';

export interface SyncProduct {
  id: string;
  tradeName: string;
  inn: string | null;
  form: string | null;
  dosage: string | null;
  manufacturer: string | null;
  mxikCode: string | null;
  packageCode: string | null;
  unitName: string;
  packSize: number;
  divisible: boolean;
  vatRateBp: BasisPoints;
  rx: boolean;
  marked: boolean;
  controlled: ControlledKind;
  storage: StorageCondition;
  referentPrice: Tiyin | null;
  active: boolean;
}
export interface SyncBarcode { id: string; productId: string; gtin: string; active: boolean }
export interface SyncBatch {
  id: string;
  productId: string;
  series: string;
  expiryDate: string;
  basePrice: Tiyin | null;
  purchasePrice: Tiyin;
  retailPrice: Tiyin;
  blocked: boolean;
  receivedAt: string;
}
export interface SyncBalance { batchId: string; locationId: string; units: number }
export interface SyncMarkingCode {
  identity: string;
  code: string;
  batchId: string;
  status: MarkingStatus;
  unitsLeft: number;
}
export interface SyncCashier { id: string; login: string; fullName: string; role: Role; passwordHash: string; active: boolean }

export interface RegisterConfig {
  registerId: string;
  registerName: string;
  orgId: string;
  orgName: string;
  orgTin: string;
  vatPayer: boolean;
  branchId: string;
  branchName: string;
  branchAddress: string;
  /** Kassa sotadigan joy (vitrina). */
  saleLocationId: string;
  /** Qaytarilgan tovar tushadigan karantin joyi. */
  quarantineLocationId: string;
  pricing: PricingRules;
  salePolicy: SalePolicy;
  offline: OfflinePolicy;
  /** Kassir harakatsizligi (ekran qulfi). Eski tugun yubormaydi — kassa standart qiymatni oladi (`resolveSecurityPolicy`). */
  security?: SecurityPolicy;
  /**
   * Asl Belgisi tekshiruvi. `enabled` — tugunda API kaliti kiritilgan. Eski tugundan kelgan sozlamada bo'lmasligi mumkin,
   * shuning uchun kassa uni `DEFAULT_ASL_POLICY` bilan to'ldiradi.
   */
  asl?: AslPolicy & { enabled: boolean };
  /**
   * Obuna holati. null — litsenziya nazorati o'chirilgan (ishlab chiqish). Kassa tugun bilan aloqasiz
   * qolsa ham `salesBlockedAt` vaqti kelganda sotuvni o'zi to'xtatadi.
   */
  license: { stage: LicenseStage; warning: boolean; paidUntil: string | null; salesBlockedAt: string | null; message: string } | null;
}

export interface SyncPullResponse {
  cursor: string;
  serverTime: string;
  config: RegisterConfig;
  products: SyncProduct[];
  barcodes: SyncBarcode[];
  batches: SyncBatch[];
  balances: SyncBalance[];
  markingCodes: SyncMarkingCode[];
  cashiers: SyncCashier[];
  /**
   * Dorilar ma'lumotnomasida guvohnomasi bekor qilingan MXIK kodlari — har sinxronda TO'LIQ ro'yxat (kichik: o'nlab qator).
   * Eski tugun yubormaydi: u holda kassa o'zidagi ro'yxatni o'zgartirmaydi.
   */
  annulledMxik?: string[];
  /**
   * Shu filialning savdo joyidan BOSHQA joylaridagi (zaxira ombor, sovutgich) qoldiq — har sinxronda TO'LIQ ro'yxat.
   * Kassa bu qoldiqni sota olmaydi; faqat kassirga "tovar bor, lekin savdo zalida emas — ko'chirish kerak" deb aytish uchun.
   * Eski tugun yubormaydi: u holda kassa o'zidagi ro'yxatni o'zgartirmaydi.
   */
  elsewhere?: { productId: string; locationName: string; units: number }[];
}

/* ---------------- Kassadan serverga yuboriladigan hodisalar ---------------- */

export interface PosSaleLine {
  id: string;
  productId: string;
  batchId: string;
  units: number;
  packSize: number;
  packPrice: Tiyin;
  vatRateBp: BasisPoints;
  gross: Tiyin;
  discount: Tiyin;
  total: Tiyin;
  vat: Tiyin;
  markingCodes: string[];
  prescription: Prescription | null;
  /** Qaytarishda: asl chek qatori. */
  originalLineId: string | null;
}

/**
 * Fiskal natija. `mode: 'test'` — fiskal modul ulanmagan sinov rejimi:
 * bunday chek FISKAL CHEK EMAS va hech qayerda fiskal sifatida ko'rsatilmaydi.
 */
export type FiscalOutcome =
  | { mode: 'fiscal'; status: 'registered' | 'queued'; fiscalSign: string; receiptSeq: string; moduleSerial: string; qrUrl: string; registeredAt: string }
  | { mode: 'test'; status: 'not_fiscal'; notice: string };

export interface PosSale {
  id: string;
  type: ReceiptType;
  shiftId: string;
  cashierId: string;
  /** Kassadagi tartib raqami (smena ichida emas, kassa bo'yicha uzluksiz). */
  number: number;
  createdAt: string;
  lines: PosSaleLine[];
  payments: Payment[];
  subtotal: Tiyin;
  discountTotal: Tiyin;
  total: Tiyin;
  vatTotal: Tiyin;
  change: Tiyin;
  originalSaleId: string | null;
  fiscal: FiscalOutcome;
  /** Oflayn holatda urilganmi (server keyin qayta tekshiradi). */
  offline: boolean;
  /** Tuzatuvchi chek bo'lsa — uning asosi (943-son qaror, 1-ilova 38¹-band). Faqat `type: 'sale'` bilan. */
  correction?: SaleCorrection | null;
  /** Qaytarish chekida: pulni olgan xaridorning F.I.O. (943-son qaror, 1-ilova 37-band — yozma ariza asosida). */
  refundBuyer?: string | null;
}

/**
 * Tuzatuvchi kassa cheki (943-son qaror, 1-ilova 38¹-band, VM 23 tahriri): avval kassasiz hisob-kitob qilingan
 * (masalan, kassa nosozligida maxsus kvitansiya daftari bo'yicha — 33-band) yoki kassa qoidalar buzilgan holda
 * ishlatilgan bo'lsa shakllantiriladi. Tovar va to'lov oddiy sotuv kabi hisoblanadi (qoldiqdan chiqadi).
 */
export interface SaleCorrection {
  /** `no_register` — hisob-kitob kassasiz qilingan; `violation` — kassa qoidalar buzilgan holda ishlatilgan. */
  reason: 'no_register' | 'violation';
  /** Asos: hujjat nomi va raqami (masalan, "Kvitansiya daftari № 3, kvitansiya № 15"). */
  basis: string;
  /** Asl hisob-kitob sanasi (YYYY-MM-DD). */
  settledOn: string;
}

export const CORRECTION_REASON_UZ: Record<SaleCorrection['reason'], string> = {
  no_register: 'Kassasiz qilingan hisob-kitob',
  violation: "Kassa qoidalar buzilgan holda ishlatilgan",
};

export type PosEvent =
  | { kind: 'shift_opened'; id: string; shiftId: string; cashierId: string; at: string; openingCash: Tiyin }
  | { kind: 'shift_closed'; id: string; shiftId: string; cashierId: string; at: string; countedCash: Tiyin; expectedCash: Tiyin }
  | { kind: 'cash_operation'; id: string; shiftId: string; cashierId: string; at: string; direction: 'in' | 'out'; amount: Tiyin; reason: string }
  | { kind: 'sale'; id: string; sale: PosSale }
  /**
   * Kassa xavfsizlik hodisasi: lokal baza buzilgani (TAMPERED), ketma-ket xato parol tufayli kirish yopilgani (LOGIN_LOCKED).
   * Tugunda `POS_SECURITY` ogohlantirishi yaratiladi. Eski tugun bu turni bilmaydi va POS_EVENT_REJECTED bilan qayd qiladi.
   */
  | { kind: 'security'; id: string; at: string; code: string; message: string }
  /**
   * Defektura: xaridor so'radi, lekin dori yo'q (qoldiq tugagan yoki dorixonada umuman yo'q). Pul hodisasi emas — faqat buyurtma
   * taklifi uchun ma'lumot (docs/BUYURTMA.md). Tovar kartochkasi bo'lsa `productId`, ma'lumotnomadan bo'lsa `mxikCode`, aks holda faqat nom.
   * Eski tugun bu turni bilmaydi va POS_EVENT_REJECTED bilan qayd qiladi.
   */
  | { kind: 'defectura'; id: string; at: string; cashierId: string; productId: string | null; mxikCode: string | null; name: string };

export interface PosPushRequest { events: PosEvent[] }
export interface PosPushResult {
  /**
   * accepted/duplicate — navbatdan olib tashlanadi; retry — keyinroq qayta yuboriladi;
   * rejected — server hodisani to'liq holda ogohlantirishga yozib qo'ygan, kassa qayta yubormaydi.
   */
  results: { id: string; status: 'accepted' | 'duplicate' | 'rejected' | 'retry'; alerts?: string[]; error?: string }[];
  serverTime: string;
}
