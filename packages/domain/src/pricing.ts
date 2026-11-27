/**
 * Narx belgilash qoidalari.
 *
 * Tadqiqot xulosasi (2025-yil 1-apreldan): ustama cheklovi faqat RETSEPT bo'yicha
 * beriladigan dorilarga qo'llanadi — ulgurji 15% gacha, chakana 20% gacha
 * (vositachilar sonidan qat'i nazar, BAZA narxdan). Retsept dorisining narxi
 * referent (chegaraviy) narxdan ham oshmasligi kerak.
 *
 * Qonunchilik tez o'zgaradi, shuning uchun raqamlar kodga "qotirilmagan":
 * ular PricingRules orqali beriladi va serverda tashkilot sozlamasida saqlanadi.
 *
 * TEKSHIRISH KERAK (huquqshunos / regulyator bilan):
 *  - ustama QQSsiz baza narxdan hisoblanadi deb qabul qilingan;
 *  - referent narx QQS bilan yoki QQSsiz e'lon qilinishi (referentIncludesVat).
 */
import { type BasisPoints, BP_DENOMINATOR, type Tiyin, mulDivRound } from './money.ts';

export interface PricingRules {
  /** Retsept dorilariga chakana ustama chegarasi (bp). */
  rxRetailMarkupCapBp: BasisPoints;
  /** Retsept dorilariga ulgurji ustama chegarasi (bp) — ma'lumot uchun. */
  rxWholesaleMarkupCapBp: BasisPoints;
  /** Referent narx QQSni o'z ichiga oladimi. */
  referentIncludesVat: boolean;
  /** Tannarxdan past sotishga ruxsat (odatda yo'q; muddati yaqin tovar uchun mudir ochadi). */
  allowBelowCost: boolean;
}

export const DEFAULT_PRICING_RULES: PricingRules = {
  rxRetailMarkupCapBp: 2000,
  rxWholesaleMarkupCapBp: 1500,
  referentIncludesVat: true,
  allowBelowCost: false,
};

export interface PriceContext {
  /** Retsept bo'yicha beriladigan dorimi. */
  rx: boolean;
  /** Baza narx: bitta QADOQ uchun, QQSsiz (EHFdagi BaseSumma). Noma'lum bo'lsa null. */
  basePrice: Tiyin | null;
  /** Kirim narxi: bitta qadoq uchun, QQS bilan. */
  purchasePrice: Tiyin;
  vatRateBp: BasisPoints;
  /** Referent narx bitta qadoq uchun (bor bo'lsa). */
  referentPrice: Tiyin | null;
}

export interface PriceLimits {
  /** Ustama chegarasidan kelib chiqqan eng yuqori chakana narx (QQS bilan). */
  maxByMarkup: Tiyin | null;
  /** Referent narxdan kelib chiqqan eng yuqori chakana narx (QQS bilan). */
  maxByReferent: Tiyin | null;
  /** Amaldagi chegara: ikkalasining kichigi; cheklov yo'q bo'lsa null. */
  max: Tiyin | null;
}

export type PriceViolationCode =
  | 'MARKUP_CAP'
  | 'REFERENT_PRICE'
  | 'BELOW_COST'
  | 'BASE_PRICE_MISSING'
  | 'NOT_POSITIVE';

export interface PriceViolation {
  code: PriceViolationCode;
  /** true bo'lsa narxni saqlash taqiqlanadi; false bo'lsa ogohlantirish. */
  blocking: boolean;
  message: string;
  limit?: Tiyin;
}

export function addVat(net: Tiyin, vatRateBp: BasisPoints): Tiyin {
  return mulDivRound(net, BP_DENOMINATOR + vatRateBp, BP_DENOMINATOR);
}

/** QQS ichida bo'lgan summadan QQS miqdorini ajratadi. */
export function vatIncluded(gross: Tiyin, vatRateBp: BasisPoints): Tiyin {
  if (vatRateBp === 0) return 0;
  return mulDivRound(gross, vatRateBp, BP_DENOMINATOR + vatRateBp);
}

function floorMulDiv(a: number, b: number, c: number): number {
  return Number((BigInt(a) * BigInt(b)) / BigInt(c));
}

export function computePriceLimits(ctx: PriceContext, rules: PricingRules = DEFAULT_PRICING_RULES): PriceLimits {
  if (!ctx.rx) return { maxByMarkup: null, maxByReferent: null, max: null };
  let maxByMarkup: Tiyin | null = null;
  if (ctx.basePrice !== null) {
    // Pastga yaxlitlanadi: chegaradan bir tiyin ham oshmasligi kerak.
    const net = floorMulDiv(ctx.basePrice, BP_DENOMINATOR + rules.rxRetailMarkupCapBp, BP_DENOMINATOR);
    maxByMarkup = floorMulDiv(net, BP_DENOMINATOR + ctx.vatRateBp, BP_DENOMINATOR);
  }
  let maxByReferent: Tiyin | null = null;
  if (ctx.referentPrice !== null) {
    maxByReferent = rules.referentIncludesVat
      ? ctx.referentPrice
      : floorMulDiv(ctx.referentPrice, BP_DENOMINATOR + ctx.vatRateBp, BP_DENOMINATOR);
  }
  const candidates = [maxByMarkup, maxByReferent].filter((v): v is number => v !== null);
  return { maxByMarkup, maxByReferent, max: candidates.length ? Math.min(...candidates) : null };
}

/** Chakana narxni (bitta qadoq, QQS bilan) qoidalarga tekshiradi. */
export function validateRetailPrice(
  retailPrice: Tiyin,
  ctx: PriceContext,
  rules: PricingRules = DEFAULT_PRICING_RULES,
): PriceViolation[] {
  const out: PriceViolation[] = [];
  if (!Number.isSafeInteger(retailPrice) || retailPrice <= 0) {
    out.push({ code: 'NOT_POSITIVE', blocking: true, message: "Narx musbat bo'lishi kerak" });
    return out;
  }
  const limits = computePriceLimits(ctx, rules);
  if (ctx.rx && ctx.basePrice === null) {
    out.push({
      code: 'BASE_PRICE_MISSING',
      blocking: false,
      message: "Retsept dorisi uchun baza narx kiritilmagan: ustama chegarasini tekshirib bo'lmadi",
    });
  }
  if (limits.maxByMarkup !== null && retailPrice > limits.maxByMarkup) {
    out.push({
      code: 'MARKUP_CAP',
      blocking: true,
      limit: limits.maxByMarkup,
      message: `Retsept dorisiga chakana ustama ${rules.rxRetailMarkupCapBp / 100}% dan oshmasligi kerak`,
    });
  }
  if (limits.maxByReferent !== null && retailPrice > limits.maxByReferent) {
    out.push({
      code: 'REFERENT_PRICE',
      blocking: true,
      limit: limits.maxByReferent,
      message: 'Narx referent (chegaraviy) narxdan yuqori',
    });
  }
  if (retailPrice < ctx.purchasePrice) {
    out.push({
      code: 'BELOW_COST',
      blocking: !rules.allowBelowCost,
      limit: ctx.purchasePrice,
      message: 'Narx kirim narxidan past',
    });
  }
  return out;
}

/**
 * Kirim narxidan ustama bilan chakana narx taklif qiladi.
 * roundTo — yaxlitlash qadami tiyinda (masalan 10000 = 100 so'm). Chegara bo'lsa
 * natija undan oshmaydi (chegaraga pastga qarab yaxlitlanadi).
 */
export function suggestRetailPrice(
  ctx: PriceContext,
  markupBp: BasisPoints,
  roundTo: Tiyin = 100,
  rules: PricingRules = DEFAULT_PRICING_RULES,
): Tiyin {
  const raw = mulDivRound(ctx.purchasePrice, BP_DENOMINATOR + markupBp, BP_DENOMINATOR);
  const step = Math.max(1, roundTo);
  let price = Math.ceil(raw / step) * step;
  const { max } = computePriceLimits(ctx, rules);
  if (max !== null && price > max) price = Math.floor(max / step) * step || max;
  return price;
}

/** Haqiqiy ustama foizi (bp): baza narx (QQSsiz) ga nisbatan, chakana narxdan QQS ajratilgach. */
export function effectiveMarkupBp(retailPrice: Tiyin, basePrice: Tiyin, vatRateBp: BasisPoints): BasisPoints {
  if (basePrice <= 0) return 0;
  const net = retailPrice - vatIncluded(retailPrice, vatRateBp);
  return mulDivRound(net - basePrice, BP_DENOMINATOR, basePrice);
}
