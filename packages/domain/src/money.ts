/**
 * Pul va miqdorlar.
 *
 * Barcha summalar TIYINda (1 so'm = 100 tiyin) butun son sifatida saqlanadi.
 * Suzuvchi nuqta pul hisobida hech qachon ishlatilmaydi: EHF operatori summani
 * 2 xonagacha, miqdorni 6 xonagacha aniqlikda talab qiladi va soliq hisobi
 * tiyingacha mos kelishi kerak.
 *
 * Foiz va stavkalar "bazis punkt"da (bp): 1% = 100 bp, 12% QQS = 1200 bp.
 */

/** Tiyindagi summa (butun son). */
export type Tiyin = number;
/** Bazis punktdagi stavka: 12% = 1200. */
export type BasisPoints = number;

export const TIYIN_PER_SOM = 100;
export const BP_DENOMINATOR = 10_000;

export class MoneyError extends Error {}

function assertInt(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${name} butun son bo'lishi kerak, berildi: ${value}`);
  }
}

/**
 * (a * b) / c ni "yarmidan yuqoriga" yaxlitlash bilan hisoblaydi.
 * Oraliq ko'paytma katta bo'lishi mumkinligi uchun BigInt ishlatiladi.
 * Manfiy qiymatlar nolga nisbatan simmetrik yaxlitlanadi (qaytarish cheklari
 * sotuv cheki bilan tiyingacha mos kelishi uchun).
 */
export function mulDivRound(a: number, b: number, c: number): number {
  assertInt(a, 'a');
  assertInt(b, 'b');
  assertInt(c, 'c');
  if (c === 0) throw new MoneyError("Nolga bo'lish");
  const num = BigInt(a) * BigInt(b);
  const den = BigInt(c);
  const negative = num < 0n !== den < 0n && num !== 0n;
  const absNum = num < 0n ? -num : num;
  const absDen = den < 0n ? -den : den;
  const q = (absNum * 2n + absDen) / (absDen * 2n);
  const result = Number(negative ? -q : q);
  assertInt(result, 'natija');
  return result;
}

/** Summaning berilgan foizi (bp), yarmidan yuqoriga yaxlitlanadi. */
export function percentOf(amount: Tiyin, rate: BasisPoints): Tiyin {
  return mulDivRound(amount, rate, BP_DENOMINATOR);
}

/** So'm (o'nli kasr bilan satr yoki son) → tiyin. "12 500,50" kabi yozuvlarni ham qabul qiladi. */
export function somToTiyin(value: string | number): Tiyin {
  const text = String(value).replace(/[\s ']/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) {
    throw new MoneyError(`Summa noto'g'ri formatda: "${value}"`);
  }
  const negative = text.startsWith('-');
  const [whole = '0', frac = ''] = text.replace('-', '').split('.');
  const tiyin = Number(whole) * TIYIN_PER_SOM + Number(frac.padEnd(2, '0'));
  assertInt(tiyin, 'summa');
  return negative ? -tiyin : tiyin;
}

/** Tiyin → "12 500,50" ko'rinishidagi satr (valyuta belgisisiz). */
export function formatSom(amount: Tiyin, opts: { trimZeroTiyin?: boolean } = {}): string {
  assertInt(amount, 'summa');
  const negative = amount < 0;
  const abs = Math.abs(amount);
  const whole = Math.floor(abs / TIYIN_PER_SOM);
  const frac = abs % TIYIN_PER_SOM;
  const wholeText = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fracText = opts.trimZeroTiyin && frac === 0 ? '' : `,${String(frac).padStart(2, '0')}`;
  return `${negative ? '-' : ''}${wholeText}${fracText}`;
}

/** Tiyin → EHF/API uchun "12500.50" ko'rinishidagi o'nli satr. */
export function tiyinToDecimalString(amount: Tiyin): string {
  assertInt(amount, 'summa');
  const negative = amount < 0;
  const abs = Math.abs(amount);
  return `${negative ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function sum(values: readonly Tiyin[]): Tiyin {
  let total = 0;
  for (const v of values) total += v;
  assertInt(total, 'yig\'indi');
  return total;
}

/**
 * Summani og'irliklar bo'yicha taqsimlaydi; qoldiq tiyinlar eng katta qoldiq
 * usuli bilan tarqatiladi, shunda bo'laklar yig'indisi doim asl summaga teng.
 * Chek darajasidagi chegirmani qatorlarga bo'lishda ishlatiladi.
 */
export function allocate(total: Tiyin, weights: readonly number[]): Tiyin[] {
  assertInt(total, 'summa');
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (weightSum <= 0) throw new MoneyError("Og'irliklar yig'indisi musbat bo'lishi kerak");
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const parts = weights.map((w) => {
    const exact = BigInt(abs) * BigInt(w);
    const base = Number(exact / BigInt(weightSum));
    const rem = Number(exact % BigInt(weightSum));
    return { base, rem };
  });
  let left = abs - parts.reduce((a, p) => a + p.base, 0);
  const order = parts.map((p, i) => ({ i, rem: p.rem })).sort((x, y) => y.rem - x.rem || x.i - y.i);
  for (const { i } of order) {
    if (left <= 0) break;
    parts[i]!.base += 1;
    left -= 1;
  }
  return parts.map((p) => sign * p.base);
}

/** O'zbekiston qog'oz pullari (so'm) — to'lov oynasidagi tez tugmalar uchun. */
const BANKNOTES = [5_000, 10_000, 20_000, 50_000, 100_000, 200_000];

/** Xaridor berishi ehtimol bo'lgan naqd summalar: chek summasidan katta, eng yaqin qog'oz pulga yaxlitlangan (faqat taklif). */
export function cashSuggestions(total: Tiyin, limit = 3): Tiyin[] {
  if (total <= 0) return [];
  const rounded = BANKNOTES.map((n) => Math.ceil(total / (n * TIYIN_PER_SOM)) * n * TIYIN_PER_SOM).filter((v) => v > total);
  return [...new Set(rounded)].sort((a, b) => a - b).slice(0, limit);
}
