/** Kassir interfeysi uchun lokal API mijozi va turlar. */
import { ANDROID, bridgeFetch } from './android.ts';
import type { DrugCatalogItem, OfflineState, Payment, PosSale, Prescription, RegisterConfig, SaleIssue } from '@pos-med/domain';

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let onUnauthenticated: () => void = () => undefined;
/** Kassir sessiyasi yopilgan (harakatsizlik) — holat darhol qayta so'raladi va qulf ekrani chiqadi. */
export const setUnauthenticatedHandler = (fn: () => void) => (onUnauthenticated = fn);

export async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    if (ANDROID) response = await bridgeFetch(`/api${path}`, { method, body: body !== undefined ? JSON.stringify(body) : undefined });
    else response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('CORE_DOWN', 'Kassa yadrosi javob bermayapti. Dasturni qayta ishga tushiring.');
  }
  const data = (await response.json().catch(() => ({}))) as { error?: { code: string; message: string } };
  if (data.error?.code === 'UNAUTHENTICATED') onUnauthenticated();
  if (!response.ok) throw new ApiError(data.error?.code ?? 'ERROR', data.error?.message ?? `Xato: HTTP ${response.status}`);
  return data as T;
}

export interface Status {
  appVersion: string;
  /** Tugun (server) manzili; faollashtirilmagan bo'lsa null. */
  serverUrl?: string | null;
  /** Virtual kassa seriya raqami (faollashtirilgandan keyin). */
  registerSerial: string | null;
  /** Kompyuter soati server vaqtidan sezilarli farq qilsa — ogohlantirish matni. */
  clockNotice: string | null;
  activated: boolean;
  config: RegisterConfig | null;
  cashier: { id: string; fullName: string; role: string } | null;
  /** Harakatsizlik sababli qulflangan: kassir parolini qayta kiritadi, savat va smena saqlanadi. */
  idleLocked: { login: string; fullName: string } | null;
  shift: { id: string; opened_at: string; opening_cash: number } | null;
  offline: OfflineState;
  lock: { code: string; message: string } | null;
  license: { stage: string; warning: boolean; paidUntil: string | null; message: string } | null;
  fiscal: { ready: true; mode: 'fiscal' | 'test'; notice?: string } | { ready: false; reason: string };
  pendingEvents: number;
  rejectedEvents: number;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  time: string;
  /** Bank terminali va QR to'lov ulanishi (943-son qaror): null — ulanmagan, tranzaksiya raqami qo'lda kiritiladi. */
  payments?: { card: string | null; qr: string | null; notice: string | null };
}

/** Tuzatuvchi chek asosi (943-son qaror, 1-ilova 38¹-band). */
export interface SaleCorrection { reason: 'no_register' | 'violation'; basis: string; settledOn: string }

export interface ProductView {
  id: string;
  tradeName: string;
  inn: string | null;
  form: string | null;
  dosage: string | null;
  manufacturer: string | null;
  unitName: string;
  packSize: number;
  divisible: boolean;
  rx: boolean;
  marked: boolean;
  controlled: string;
  available: number;
  price: number | null;
  batches: { id: string; series: string; expiryDate: string; retailPrice: number; available: number; blocked: boolean; expired: boolean }[];
  /** Savdo joyidan boshqa joydagi qoldiq (sotilmaydi — ko'chirish kerak). */
  elsewhere?: { locationName: string; units: number }[];
}

export interface ScanResult {
  kind: 'marking' | 'barcode';
  product: ProductView;
  code: { raw: string; identity: string; status: string; unitsLeft: number; batchId: string | null; expiry: string | null } | null;
  /** Asl Belgisi tekshiruvi (tugunda kalit kiritilgan bo'lsa). unknown — javob olinmadi, ichki tekshiruv bilan davom etiladi. */
  asl?: { verdict: 'ok' | 'negative' | 'unknown'; message: string; error: string | null; mode: 'block' | 'warn' | 'off' } | null;
}

export interface CartLine {
  productId: string;
  batchId?: string;
  units: number;
  discount?: number;
  markingCodes?: string[];
  prescription?: Prescription | null;
}

export interface QuotedLine {
  productId: string;
  productName: string;
  unitName: string;
  packSize: number;
  divisible: boolean;
  rx: boolean;
  marked: boolean;
  batchId: string;
  series: string;
  expiryDate: string;
  units: number;
  packPrice: number;
  gross: number;
  discount: number;
  total: number;
  vat: number;
  markingCodes: string[];
  prescription: Prescription | null;
  issues: SaleIssue[];
  cartIndex: number;
}

export interface Quote {
  lines: QuotedLine[];
  subtotal: number;
  discountTotal: number;
  total: number;
  vatTotal: number;
  blocking: boolean;
}

export interface ShiftReport {
  shiftId: string;
  openedAt: string;
  openingCash: number;
  saleCount: number;
  saleTotal: number;
  refundCount: number;
  refundTotal: number;
  cash: number;
  card: number;
  qr: number;
  vat: number;
  discount: number;
  nonFiscalCount: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  cashierName: string;
  closedAt: string | null;
  countedCash: number | null;
  difference: number | null;
}

export interface CashOp {
  id: string;
  at: string;
  direction: 'in' | 'out';
  amount: number;
  reason: string;
  cashierName: string;
}

export interface SaleSummary {
  id: string;
  number: number;
  type: 'sale' | 'refund';
  createdAt: string;
  total: number;
  lineCount: number;
  methods: ('cash' | 'card' | 'qr')[];
  cashierName: string;
  fiscalMode: 'fiscal' | 'test';
  synced: boolean;
  refundedTotal: number;
  originalNumber: number | null;
}

export interface SalesPage {
  total: number;
  saleTotal: number;
  refundTotal: number;
  items: SaleSummary[];
}

export interface SaleDetails {
  sale: PosSale;
  cashierName: string;
  refunds: { id: string; number: number; createdAt: string; total: number }[];
  refundable: RefundableLine[];
  canRefund: boolean;
  originalNumber: number | null;
  receiptText: string;
}

/** Chek printeri (yadrodagi `core/printing.ts` bilan bir xil shakl). */
export interface PrinterDevice { id: string; name: string; kind: 'usb' | 'windows' | 'bluetooth' | 'network'; detail?: string; receipt?: boolean }
export interface PrinterSettings { printerId: string; printerName: string; paper: 58 | 80; autoPrint: boolean }
export interface PrinterStatus { configured: boolean; autoPrint: boolean; description: string; lastError: string | null }
export interface PrintersPage { items: PrinterDevice[]; error: string | null; settings: PrinterSettings; status: PrinterStatus; platform: 'windows' | 'android' }

export interface CatalogPage {
  total: number;
  items: ProductView[];
}

export interface RefundableLine {
  lineId: string;
  productName: string;
  unitName: string;
  packSize: number;
  units: number;
  refundedUnits: number;
  total: number;
}

export type { Payment, PosSale, Prescription };

/** Dorilar ma'lumotnomasi qatori (tugundan, kassa qidiruviga qo'shimcha sifatida). */
export type ReferenceItem = Pick<DrugCatalogItem, 'mxikCode' | 'name' | 'maker' | 'form' | 'inn' | 'regInn' | 'regMaker' | 'rx' | 'annulled'>;
