/**
 * Distribyutorlarga buyurtma: umumiy qoidalar (markaz, tugun va panel bir xil kodni ishlatadi).
 *
 * Prays-list markaziy serverda (har bir distribyutorning kunlik narxlari), buyurtma dorixona tugunida tuziladi va
 * markaz orqali distribyutorga (Telegram bot) yetkaziladi. Batafsil: docs/BUYURTMA.md.
 *
 * Pul — tiyinda butun son, miqdor — qadoqda butun son (3-qoida). Excel'dan kelgan matn shu yerda aniq butun songa o'giriladi.
 */
import type { Tiyin } from './money.ts';

/* ------------------------------------------------------------------ holatlar */

export const ORDER_STATUSES = ['draft', 'sent', 'delivered', 'accepted', 'rejected', 'shipped', 'received', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_UZ: Record<OrderStatus, string> = {
  draft: 'Qoralama',
  sent: 'Yuborildi',
  delivered: 'Distribyutorga yetdi',
  accepted: 'Qabul qilindi',
  rejected: 'Rad etildi',
  shipped: 'Jo\'natildi',
  received: 'Qabul qilib olindi',
  cancelled: 'Bekor qilindi',
};

/** Buyurtma yakunlangan (boshqa o'zgarmaydi). */
export const ORDER_FINAL: readonly OrderStatus[] = ['rejected', 'received', 'cancelled'];
/** Javob kutilayotgan holatlar: javob muddati (`response_minutes`) o'tsa «kechikmoqda» deb ko'rsatiladi (holat o'zgarmaydi). */
export const ORDER_AWAITING: readonly OrderStatus[] = ['sent', 'delivered'];
/** Dorixona bekor qila oladigan holatlar: distribyutor hali javob bermagan. */
export const ORDER_CANCELLABLE: readonly OrderStatus[] = ['draft', 'sent', 'delivered'];

/** Distribyutor (menejer) javobi bilan ruxsat etilgan o'tishlar. */
const DISTRIBUTOR_TRANSITIONS: Record<string, readonly OrderStatus[]> = {
  accept: ['sent', 'delivered'],
  reject: ['sent', 'delivered', 'accepted'],
  ship: ['accepted'],
};
export type DistributorAction = 'accept' | 'reject' | 'ship';
export const DISTRIBUTOR_ACTION_RESULT: Record<DistributorAction, OrderStatus> = { accept: 'accepted', reject: 'rejected', ship: 'shipped' };

export function distributorActionAllowed(action: DistributorAction, from: OrderStatus): boolean {
  return DISTRIBUTOR_TRANSITIONS[action]?.includes(from) ?? false;
}

/* ------------------------------------------------------------------ Excel matnini o'qish */

export class PriceParseError extends Error {}

/**
 * Narx matni → tiyin. Excel va 1C eksportidagi har xil yozuvlar: «12 500,50», «12,500.50», «12500.5», «12499.999999999998»
 * (Excel ichidagi ikkilik kasr qoldig'i), «12 500 so'm». Ikki xonadan ko'p kasr yarmidan yuqoriga yaxlitlanadi — BigInt bilan,
 * suzuvchi nuqtasiz. Manfiy, bo'sh yoki son bo'lmagan qiymat — xato.
 */
export function priceTextToTiyin(value: string | number): Tiyin {
  let text = String(value).trim().replace(/[\s '’]/g, '').replace(/(so['’ʻ]?m|sum|сум|uzs)$/i, '');
  if (!text) throw new PriceParseError('Narx bo\'sh');
  let exponent = 0;
  const exp = text.match(/^(.*)[eE]([+-]?\d{1,3})$/);
  if (exp) {
    text = exp[1]!;
    exponent = Number(exp[2]);
  }
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // Oxirgi ajratuvchi — kasr, qolgani — minglik.
    text = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (lastComma >= 0) {
    const parts = text.split(',');
    // «12,500» yoki «1,250,000» — minglik; «12,5» / «12,50» — kasr.
    text = parts.length > 2 || (parts.length === 2 && parts[1]!.length === 3) ? parts.join('') : text.replace(',', '.');
  } else if ((text.match(/\./g) ?? []).length > 1) {
    text = text.replace(/\./g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(text)) throw new PriceParseError(`Narx noto'g'ri: «${String(value).slice(0, 40)}»`);
  let [whole = '0', frac = ''] = text.split('.');
  // Daraja ko'rsatkichini kasr nuqtasini surish bilan qo'llaymiz.
  if (exponent > 0) {
    const shift = frac.padEnd(exponent, '0');
    whole += shift.slice(0, exponent);
    frac = shift.slice(exponent);
  } else if (exponent < 0) {
    const padded = whole.padStart(-exponent + 1, '0');
    frac = padded.slice(padded.length + exponent) + frac;
    whole = padded.slice(0, padded.length + exponent);
  }
  // tiyin = whole*100 + frac[0..2], keyin 3-xona bo'yicha yaxlitlash.
  const digits = BigInt(whole || '0') * 100n + BigInt((frac + '00').slice(0, 2));
  const rounded = (frac[2] ?? '0') >= '5' ? digits + 1n : digits;
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) throw new PriceParseError('Narx juda katta');
  return Number(rounded);
}

/** Miqdor (qoldiq) matni → butun son. «1 200», «1200.0», «>100» (→ 100). Bo'sh → null. */
export function quantityText(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/[\s ]/g, '').replace(/^[<>~≈]+/, '').replace(/,/g, '.');
  if (!text) return null;
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Math.floor(Number(text));
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * Sana: «2027-03-31», «31.03.2027», «31/03/27», «03.2027» (oy oxiri), Excel seriya raqami (46112).
 * Tushunarsiz bo'lsa null (muddat ixtiyoriy maydon).
 */
export function dateText(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  const iso = (y: number, m: number, d: number): string | null => {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || y < 2000 || y > 2100) return null;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (d < 1 || d > last) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  let m: RegExpMatchArray | null;
  if ((m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  if ((m = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/))) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
  if ((m = text.match(/^(\d{1,2})[./-](\d{4})$/))) {
    const y = Number(m[2]);
    const mo = Number(m[1]);
    return mo >= 1 && mo <= 12 ? iso(y, mo, new Date(Date.UTC(y, mo, 0)).getUTCDate()) : null;
  }
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    // Excel seriya raqami: 1899-12-30 dan beri kunlar.
    const days = Math.floor(Number(text));
    if (days < 36526 || days > 73050) return null;
    return new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10);
  }
  return null;
}

/* ------------------------------------------------------------------ ustunlarni aniqlash */

export const PRICE_COLUMNS = ['name', 'price', 'code', 'manufacturer', 'gtin', 'mxik', 'stock', 'expiry', 'vat'] as const;
export type PriceColumn = (typeof PRICE_COLUMNS)[number];
export const PRICE_COLUMN_UZ: Record<PriceColumn, string> = {
  name: 'Nomi',
  price: 'Narxi',
  code: 'Distribyutor kodi',
  manufacturer: 'Ishlab chiqaruvchi',
  gtin: 'Shtrix-kod',
  mxik: 'MXIK',
  stock: 'Qoldiq',
  expiry: 'Yaroqlilik muddati',
  vat: 'QQS (%)',
};
/** Ustun raqamlari (0 dan), sarlavha qatori raqami (0 dan). */
export interface PriceMapping {
  headerRow: number;
  columns: Partial<Record<PriceColumn, number>>;
}

const HEADER_HINTS: Record<PriceColumn, RegExp> = {
  name: /(наименов|название|товар|препарат|nomi|nomlanish|mahsulot|name)/,
  price: /(цена|narx|price|стоимость|отпуск)/,
  code: /(^код$|^код товара|артикул|^kod$|^kodi$|tovar kodi|^code$|sku)/,
  manufacturer: /(производ|изготов|ishlab|завод|фирма|manufact|страна)/,
  gtin: /(штрих|ш\/к|barcode|shtrix|gtin|ean)/,
  mxik: /(мхик|ikpu|икпу|mxik|ikpu)/,
  stock: /(остат|кол-?во|количеств|qoldiq|nalichi|наличи|stock|qty)/,
  expiry: /(срок|годн|muddat|expir|годен)/,
  vat: /(ндс|qqs|vat)/,
};

/** Tekshirish tartibi: aniqroq sarlavhalar avval («Код товара» — kod, nom emas). */
const MATCH_ORDER: readonly PriceColumn[] = ['code', 'gtin', 'mxik', 'expiry', 'stock', 'vat', 'manufacturer', 'price', 'name'];

/**
 * Birinchi 30 qatordan sarlavhani topadi va ustunlarni taxmin qiladi: «Наименование», «Цена», «Срок годности»...
 * Topilmasa null — operator qo'lda belgilaydi. Taxmin har doim operatorga ko'rsatiladi, ko'r-ko'rona ishlatilmaydi.
 */
export function guessPriceMapping(rows: readonly (readonly string[])[]): PriceMapping | null {
  let best: PriceMapping | null = null;
  let bestScore = 0;
  rows.slice(0, 30).forEach((row, r) => {
    const columns: Partial<Record<PriceColumn, number>> = {};
    row.forEach((cell, c) => {
      const text = cell.toLowerCase().trim();
      if (!text || text.length > 60) return;
      for (const col of MATCH_ORDER) {
        if (columns[col] === undefined && HEADER_HINTS[col].test(text)) {
          // «Цена с НДС» narx ustuni; «НДС» alohida bo'lsa QQS. Narx birinchi uchragani olinadi.
          if (col === 'vat' && HEADER_HINTS.price.test(text)) continue;
          columns[col] = c;
          break;
        }
      }
    });
    const score = Object.keys(columns).length + (columns.name !== undefined ? 2 : 0) + (columns.price !== undefined ? 2 : 0);
    if (columns.name !== undefined && columns.price !== undefined && score > bestScore) {
      best = { headerRow: r, columns };
      bestScore = score;
    }
  });
  return best;
}

/* ------------------------------------------------------------------ buyurtma taklifi */

export interface SuggestInput {
  /** Hozirgi qoldiq (baza birlikda). */
  stockUnits: number;
  /** Oxirgi `days` kun ichida sotilgan (baza birlikda). */
  soldUnits: number;
  days: number;
  /** Necha kunga yetadigan zaxira kerak. */
  coverDays: number;
  /** Kartochkadagi minimal qoldiq (baza birlikda). */
  minStockUnits: number;
  /** Yo'ldagi (yuborilgan, hali kirim qilinmagan) buyurtmalar (baza birlikda). */
  onOrderUnits: number;
  packSize: number;
}

/**
 * Buyurtma qilinadigan miqdor — butun QADOQDA: max(sotuv tezligi × kunlar, minimal qoldiq) − qoldiq − yo'ldagi.
 * Sotuv tezligi butun sonlarda hisoblanadi (yuqoriga yaxlitlanadi). Kerak bo'lmasa 0.
 */
export function suggestPacks(i: SuggestInput): number {
  if (i.days <= 0 || i.packSize <= 0) return 0;
  const demand = Math.ceil((Math.max(0, i.soldUnits) * Math.max(0, i.coverDays)) / i.days);
  const target = Math.max(demand, Math.max(0, i.minStockUnits));
  const need = target - Math.max(0, i.stockUnits) - Math.max(0, i.onOrderUnits);
  return need > 0 ? Math.ceil(need / i.packSize) : 0;
}

/* ------------------------------------------------------------------ savatni bo'lish */

export interface Offer {
  priceItemId: string;
  distributorId: string;
  price: Tiyin;
  /** Distribyutordagi qoldiq (qadoq); noma'lum bo'lsa null. */
  stock: number | null;
  expiry: string | null;
}

/**
 * Har bir qator uchun eng arzon taklifni tanlaydi (qoldig'i yetmaydigan va yaroqlilik muddati `minExpiry` dan oldin
 * tugaydiganlar chetlatiladi; narx teng bo'lsa — muddati uzoqrog'i). Natija distribyutor bo'yicha guruhlanadi.
 */
export function pickCheapest<L extends { key: string; packs: number }>(
  lines: readonly L[],
  offers: (line: L) => readonly Offer[],
  minExpiry: string | null = null,
): { byDistributor: Map<string, { line: L; offer: Offer }[]>; missing: L[] } {
  const byDistributor = new Map<string, { line: L; offer: Offer }[]>();
  const missing: L[] = [];
  for (const line of lines) {
    const usable = offers(line)
      .filter((o) => (o.stock === null || o.stock >= line.packs) && (!minExpiry || !o.expiry || o.expiry >= minExpiry))
      .sort((a, b) => a.price - b.price || (b.expiry ?? '9999').localeCompare(a.expiry ?? '9999'));
    const best = usable[0];
    if (!best) {
      missing.push(line);
      continue;
    }
    const list = byDistributor.get(best.distributorId) ?? [];
    list.push({ line, offer: best });
    byDistributor.set(best.distributorId, list);
  }
  return { byDistributor, missing };
}

export interface SplitResult<L> {
  byDistributor: Map<string, { line: L; offer: Offer }[]>;
  missing: L[];
  /** Minimal summaga yetmay qolgan distribyutorlar (qatorlarini boshqasiga o'tkazib bo'lmadi). */
  belowMin: { distributorId: string; total: number; min: number }[];
  /** Minimal summa sababli boshqa distribyutorga o'tkazilgan qatorlar soni va qo'shimcha xarajat (tiyin). */
  moved: number;
  extraCost: number;
}

/**
 * Savatni distribyutorlarga bo'lish — minimal buyurtma summasini hisobga olib.
 * 1) Har qator eng arzon mos taklifga (`pickCheapest` qoidalari bilan).
 * 2) Minimal summaga yetmagan distribyutor (eng kichik summalisidan boshlab): uning barcha qatorlari boshqa, allaqachon
 *    talabga javob beradigan (yoki minimal summasi yo'q) distribyutorlardagi keyingi eng arzon taklifga o'tkaziladi —
 *    faqat HAMMASI o'tkazilsa (yarim buyurtma qoldirilmaydi). Bo'lmasa u `belowMin` da qoladi va odam hal qiladi.
 * Ko'rib chiqish tartibi va natija aniq (bir xil kirishda bir xil natija).
 */
export function splitByMinOrder<L extends { key: string; packs: number }>(
  lines: readonly L[],
  offers: (line: L) => readonly Offer[],
  minOrder: (distributorId: string) => number,
  minExpiry: string | null = null,
): SplitResult<L> {
  const usable = (line: L) =>
    offers(line)
      .filter((o) => (o.stock === null || o.stock >= line.packs) && (!minExpiry || !o.expiry || o.expiry >= minExpiry))
      .slice()
      .sort((a, b) => a.price - b.price || (b.expiry ?? '9999').localeCompare(a.expiry ?? '9999') || a.distributorId.localeCompare(b.distributorId));
  const first = pickCheapest(lines, offers, minExpiry);
  const groups = new Map([...first.byDistributor].map(([k, v]) => [k, [...v]]));
  const total = (id: string) => (groups.get(id) ?? []).reduce((s, x) => s + x.offer.price * x.line.packs, 0);
  const ok = (id: string) => total(id) >= minOrder(id);
  let moved = 0;
  let extraCost = 0;
  const settled = new Set<string>();
  for (;;) {
    const weak = [...groups.keys()].filter((id) => !settled.has(id) && !ok(id)).sort((a, b) => total(a) - total(b) || a.localeCompare(b));
    const target = weak[0];
    if (!target) break;
    const plan: { item: { line: L; offer: Offer }; to: Offer }[] = [];
    for (const item of groups.get(target)!) {
      const alt = usable(item.line).find((o) => o.distributorId !== target && groups.has(o.distributorId) && ok(o.distributorId));
      const altNoMin = usable(item.line).find((o) => o.distributorId !== target && minOrder(o.distributorId) <= 0);
      const to = [alt, altNoMin].filter((x): x is Offer => Boolean(x)).sort((a, b) => a.price - b.price)[0];
      if (!to) break;
      plan.push({ item, to });
    }
    if (plan.length !== groups.get(target)!.length) {
      settled.add(target);
      continue;
    }
    groups.delete(target);
    for (const { item, to } of plan) {
      const list = groups.get(to.distributorId) ?? [];
      list.push({ line: item.line, offer: to });
      groups.set(to.distributorId, list);
      moved += 1;
      extraCost += (to.price - item.offer.price) * item.line.packs;
    }
  }
  const belowMin = [...groups.keys()].filter((id) => !ok(id)).map((id) => ({ distributorId: id, total: total(id), min: minOrder(id) }));
  return { byDistributor: groups, missing: first.missing, belowMin, moved, extraCost };
}

/* ------------------------------------------------------------------ buyurtma / EHF / kelgan tovar solishtiruvi */

export interface CompareSide { key: string; name: string; qty: number; price: number }
export type CompareIssue = 'short' | 'over' | 'not_ordered' | 'not_received' | 'price_up' | 'price_down' | 'edo_qty' | 'not_in_edo';
export const COMPARE_ISSUE_UZ: Record<CompareIssue, string> = {
  short: 'Kam keldi',
  over: 'Ortiqcha keldi',
  not_ordered: 'Buyurtmada yo\'q',
  not_received: 'Kelmadi',
  price_up: 'Narx oshgan',
  price_down: 'Narx tushgan',
  edo_qty: 'EHF dagi miqdor kirimdan farq qiladi',
  not_in_edo: 'EHF da yo\'q',
};
export interface CompareRow {
  key: string; name: string;
  ordered: { qty: number; price: number } | null;
  edo: { qty: number; price: number } | null;
  received: { qty: number; price: number } | null;
  issues: CompareIssue[];
  /** Buyurtma narxiga nisbatan farq (tiyin, + — dorixona ko'p to'laydi): (haqiqiy narx − buyurtma narxi) × kelgan miqdor. */
  priceDiff: number;
}

const sumSide = (rows: readonly CompareSide[] | null) => {
  if (!rows) return null;
  const m = new Map<string, { name: string; qty: number; amount: number }>();
  for (const r of rows) {
    const cur = m.get(r.key) ?? { name: r.name, qty: 0, amount: 0 };
    cur.qty += r.qty;
    cur.amount += r.price * r.qty;
    m.set(r.key, cur);
  }
  return m;
};

/**
 * Uch tomonlama solishtirish: buyurtma (narx muzlatilgan) ↔ EHF (distribyutor hujjati) ↔ kirim (haqiqatda kelgan).
 * Miqdor — qadoqda, narx — bir qadoq uchun (o'rtacha, butun tiyinga yaxlitlangan). EHF yoki kirim yo'q bo'lsa (`null`) ular solishtirilmaydi.
 * Natija da'vo uchun asos: kam kelgan, buyurtmadan tashqari, narxi oshgan qatorlar.
 */
export function compareOrder(ordered: readonly CompareSide[], edo: readonly CompareSide[] | null, received: readonly CompareSide[] | null): { rows: CompareRow[]; problems: number; priceDiff: number } {
  const o = sumSide(ordered)!;
  const e = sumSide(edo);
  const r = sumSide(received);
  const keys = [...new Set([...o.keys(), ...(e?.keys() ?? []), ...(r?.keys() ?? [])])];
  const side = (m: Map<string, { name: string; qty: number; amount: number }> | null, k: string) => {
    const v = m?.get(k);
    return v ? { qty: v.qty, price: v.qty ? Math.round(v.amount / v.qty) : 0 } : null;
  };
  const rows = keys.map((key): CompareRow => {
    const ordered_ = side(o, key);
    const edo_ = side(e, key);
    const received_ = side(r, key);
    const issues: CompareIssue[] = [];
    if (r) {
      if (!ordered_ && received_) issues.push('not_ordered');
      else if (ordered_ && !received_) issues.push('not_received');
      else if (ordered_ && received_ && received_.qty < ordered_.qty) issues.push('short');
      else if (ordered_ && received_ && received_.qty > ordered_.qty) issues.push('over');
    }
    if (e && r && received_ && !edo_) issues.push('not_in_edo');
    if (e && r && edo_ && received_ && edo_.qty !== received_.qty) issues.push('edo_qty');
    const actual = received_?.price ?? edo_?.price ?? null;
    if (ordered_ && actual !== null && actual > ordered_.price) issues.push('price_up');
    if (ordered_ && actual !== null && actual < ordered_.price) issues.push('price_down');
    const qty = received_?.qty ?? edo_?.qty ?? 0;
    const priceDiff = ordered_ && actual !== null ? (actual - ordered_.price) * qty : 0;
    const name = o.get(key)?.name ?? e?.get(key)?.name ?? r?.get(key)?.name ?? key;
    return { key, name, ordered: ordered_, edo: edo_, received: received_, issues, priceDiff };
  });
  return { rows, problems: rows.filter((x) => x.issues.some((i) => i !== 'price_down')).length, priceDiff: rows.reduce((s, x) => s + x.priceDiff, 0) };
}
