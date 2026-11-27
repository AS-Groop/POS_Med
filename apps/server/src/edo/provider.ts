/**
 * EHF (elektron hisob-faktura) provayderi abstraksiyasi.
 *
 * Didox — birinchi amalga oshirish; boshqa operator yoki bevosita rouming keyin shu
 * interfeys ortiga qo'shiladi. Qo'lda kirim har doim to'liq huquqli yo'l bo'lib qoladi:
 * EHF integratsiyasi ixtiyoriy modul.
 *
 * Imzolash (E-IMZO) bu yerda YO'Q va bo'lmaydi: E-IMZO faqat foydalanuvchi kompyuterida
 * (wss://127.0.0.1:64443) ishlaydi, server tomonda imzolab bo'lmaydi. Hujjatni qabul qilish
 * (imzo) va omborga kirim qilish — alohida amallar: tovar fakt bo'yicha qabul qilinmaguncha
 * EHF imzolanmasligi kerak.
 */
import type { Tiyin } from '@pos-med/domain';

export interface EdoInvoiceLine {
  ordNo: number;
  name: string;
  mxikCode: string | null;
  packageCode: string | null;
  packageName: string | null;
  barcode: string | null;
  series: string | null;
  /** Baza narx, 1 qadoq, QQSsiz. */
  basePrice: Tiyin | null;
  /** Ustama foizi (bp), hujjatda ko'rsatilgan bo'lsa. */
  profitRateBp: number | null;
  /** true — retsept bilan (DispenseType = 1). */
  rx: boolean | null;
  /** Qadoqlar soni (EHFda 6 xonagacha kasr bo'lishi mumkin; kirimda butun qadoq kutiladi). */
  packs: number;
  /** 1 qadoq narxi QQS bilan. */
  purchasePrice: Tiyin;
  vatRateBp: number;
  /** Qator summasi QQS bilan. */
  totalWithVat: Tiyin;
  marks: string[];
  origin: string | null;
}

export interface EdoInvoice {
  externalId: string;
  docType: string;
  number: string | null;
  date: string | null;
  sellerTin: string | null;
  sellerName: string | null;
  buyerTin: string | null;
  total: Tiyin;
  lines: EdoInvoiceLine[];
  /** Tahlil paytida topilgan muammolar (foydalanuvchiga ko'rsatiladi). */
  warnings: string[];
}

export interface EdoListFilter {
  /** yyyy-MM-dd */
  from: string;
  to: string;
  docType?: string;
}

export interface EdoDocumentSummary {
  externalId: string;
  docType: string;
  number: string | null;
  date: string | null;
  sellerTin: string | null;
  sellerName: string | null;
  status: string | null;
}

export interface EdoProvider {
  readonly name: string;
  listIncoming(filter: EdoListFilter): Promise<EdoDocumentSummary[]>;
  /** Hujjatning to'liq JSON mazmuni (xom holda saqlanadi, keyin parseInvoice bilan tahlil qilinadi). */
  getDocument(externalId: string): Promise<unknown>;
}

/* ------------------------------------------------------------------ tahlil */

/** Kalit nomlarini registrga bog'liq bo'lmagan holda o'qiydi (operatorlar turlicha yozadi). */
function pick(obj: unknown, ...names: string[]): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const record = obj as Record<string, unknown>;
  const lower = new Map(Object.keys(record).map((k) => [k.toLowerCase(), k]));
  for (const name of names) {
    const key = lower.get(name.toLowerCase());
    if (key !== undefined && record[key] !== undefined && record[key] !== null) return record[key];
  }
  return undefined;
}

const text = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};

/** O'nli son (satr yoki son) → `scale` xonali butun son, yarmidan yuqoriga yaxlitlanadi. */
export function decimalToScaled(value: unknown, scale: number): number | null {
  const s = text(value)?.replace(',', '.').replace(/\s/g, '');
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  const negative = s.startsWith('-');
  const [whole = '0', frac = ''] = s.replace('-', '').split('.');
  const padded = (frac + '0'.repeat(scale + 1)).slice(0, scale + 1);
  let n = BigInt(whole) * 10n ** BigInt(scale) + BigInt(padded.slice(0, scale) || '0');
  if (Number(padded[scale]) >= 5) n += 1n;
  const result = Number(negative ? -n : n);
  return Number.isSafeInteger(result) ? result : null;
}

function collectMarks(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(collectMarks);
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (typeof value === 'object') {
    // Standart tuzilma: { ProductType, KIZ: [...], NomUpak: [...], IdentTransUpak: [...] }.
    // Chakana qadoq kodlari KIZ ichida; transport qadoqlari (IdentTransUpak) kirim uchun ishlatilmaydi.
    const kiz = pick(value, 'KIZ', 'kiz', 'codes', 'marks');
    return collectMarks(kiz);
  }
  return [];
}

/**
 * Farm hisob-faktura (008) yoki oddiy hisob-faktura (002) JSON ini ichki ko'rinishga keltiradi.
 *
 * DIQQAT (qoralama): maydon nomlari tadqiqot xulosasidagi tuzilmaga (CatalogCode, PackageCode,
 * Barcode, Serial, BaseSumma, ProfitRate, DispenseType, Count, Summa, VatRate, VatSum, Marks)
 * tayanadi. Haqiqiy Didox javobi bilan hali solishtirilmagan — hamkorlik tokeni olingach
 * test muhitida (testapi3.didox.uz) tekshirish shart.
 */
export function parseInvoice(raw: unknown, fallbackId?: string): EdoInvoice {
  const warnings: string[] = [];
  const root = (pick(raw, 'data') as unknown) ?? raw;
  const body = (pick(root, 'json', 'document') as unknown) ?? root;

  const facturaDoc = pick(body, 'FacturaDoc', 'facturadoc');
  const seller = pick(body, 'Seller', 'seller');
  const productList = pick(body, 'ProductList', 'productlist');
  const products = (pick(productList, 'Products', 'products') as unknown[]) ?? [];
  if (!Array.isArray(products) || products.length === 0) warnings.push('Hujjatda tovar qatorlari topilmadi');

  const lines: EdoInvoiceLine[] = [];
  for (const [index, p] of (Array.isArray(products) ? products : []).entries()) {
    const name = text(pick(p, 'Name', 'CatalogName')) ?? `Qator ${index + 1}`;
    const countScaled = decimalToScaled(pick(p, 'Count'), 6);
    const withVat = decimalToScaled(pick(p, 'DeliverySumWithVat'), 2);
    const deliverySum = decimalToScaled(pick(p, 'DeliverySum'), 2);
    const vatSum = decimalToScaled(pick(p, 'VatSum'), 2) ?? 0;
    const unitPrice = decimalToScaled(pick(p, 'Summa'), 2);
    const vatRateRaw = decimalToScaled(pick(p, 'VatRate'), 2);
    const vatRateBp = vatRateRaw ?? 0; // "12" → 1200 bp

    if (countScaled === null || countScaled <= 0) {
      warnings.push(`${name}: miqdor o'qilmadi`);
      continue;
    }
    const packs = countScaled / 1_000_000;
    if (!Number.isInteger(packs)) warnings.push(`${name}: miqdor butun qadoq emas (${packs})`);

    const totalWithVat = withVat ?? (deliverySum !== null ? deliverySum + vatSum : unitPrice !== null ? Math.round(unitPrice * packs) + vatSum : null);
    if (totalWithVat === null) {
      warnings.push(`${name}: summa o'qilmadi`);
      continue;
    }
    const dispense = text(pick(p, 'DispenseType'));
    const mxik = text(pick(p, 'CatalogCode'));
    if (mxik && !/^\d{17}$/.test(mxik)) warnings.push(`${name}: MXIK kodi 17 raqam emas (${mxik})`);
    const barcode = text(pick(p, 'Barcode'));

    lines.push({
      ordNo: Number(pick(p, 'OrdNo')) || index + 1,
      name,
      mxikCode: mxik,
      packageCode: text(pick(p, 'PackageCode')),
      packageName: text(pick(p, 'PackageName')),
      barcode: barcode && /^\d{8,14}$/.test(barcode) ? barcode.padStart(14, '0') : null,
      series: text(pick(p, 'Serial')),
      basePrice: decimalToScaled(pick(p, 'BaseSumma'), 2),
      profitRateBp: decimalToScaled(pick(p, 'ProfitRate'), 2),
      rx: dispense === '1' ? true : dispense === '2' ? false : null,
      packs,
      purchasePrice: Math.round(totalWithVat / packs),
      vatRateBp,
      totalWithVat,
      marks: [...new Set(collectMarks(pick(p, 'Marks')))],
      origin: text(pick(p, 'Origin')),
    });
  }

  return {
    externalId: text(pick(body, 'FacturaId', 'facturaid', 'doc_id', 'id')) ?? text(pick(root, 'doc_id', 'id')) ?? fallbackId ?? '',
    docType: text(pick(root, 'doctype', 'doc_type')) ?? '008',
    number: text(pick(facturaDoc, 'FacturaNo')),
    date: text(pick(facturaDoc, 'FacturaDate'))?.slice(0, 10) ?? null,
    sellerTin: text(pick(body, 'SellerTin')),
    sellerName: text(pick(seller, 'Name')),
    buyerTin: text(pick(body, 'BuyerTin')),
    total: lines.reduce((a, l) => a + l.totalWithVat, 0),
    lines,
    warnings,
  };
}

/** Qatorni tovar kartochkasiga bog'lash kalitlari, ustuvorlik tartibida. */
export function matchKeys(line: Pick<EdoInvoiceLine, 'barcode' | 'mxikCode' | 'packageCode' | 'name'>): string[] {
  const keys: string[] = [];
  if (line.barcode) keys.push(`gtin:${line.barcode}`);
  if (line.mxikCode) keys.push(`mxik:${line.mxikCode}|pkg:${line.packageCode ?? ''}`);
  keys.push(`name:${line.name.toLowerCase().replace(/\s+/g, ' ')}`);
  return keys;
}
