/**
 * Tashkilot sozlamalari. Qonunchilikka bog'liq raqamlar (ustama chegarasi, oflayn muddat,
 * retsept siyosati) shu yerda saqlanadi va kodni o'zgartirmasdan yangilanadi.
 */
import {
  type AslPolicy,
  CASHIER_IDLE_MAX,
  CASHIER_IDLE_MIN,
  DEFAULT_ASL_POLICY,
  DEFAULT_OFFLINE_POLICY,
  DEFAULT_PRICING_RULES,
  DEFAULT_SALE_POLICY,
  MAX_OFFLINE_HOURS,
  type OfflinePolicy,
  type PricingRules,
  type SalePolicy,
  type SecurityPolicy,
  resolveSecurityPolicy,
} from '@pos-med/domain';
import { z } from 'zod';
import type { Queryable } from './db.ts';

export interface ReceiptPolicy {
  /** Markirovkalangan tovar kirimida har bir qadoq kodi majburiymi. */
  requireMarkingCodes: boolean;
  /** Yaroqlilik muddati shuncha kundan kam qolgan tovarni kirim qilishda ogohlantirish. */
  minDaysToExpiry: number;
  /** Narx taklifi uchun standart ustama (bp). */
  defaultMarkupBp: number;
  /** Chakana narxni yaxlitlash qadami (tiyin). */
  priceRoundTo: number;
}

export interface OrgSettings {
  pricing: PricingRules;
  salePolicy: SalePolicy;
  offline: OfflinePolicy;
  receipt: ReceiptPolicy;
  /** Kassir harakatsizligi (docs/XAVFSIZLIK.md X2). */
  security: SecurityPolicy;
  /** Asl Belgisi tekshiruvi qoidalari (docs/ASL-BELGISI.md). */
  aslBelgisi: AslPolicy;
}

export const DEFAULT_RECEIPT_POLICY: ReceiptPolicy = {
  requireMarkingCodes: true,
  minDaysToExpiry: 90,
  defaultMarkupBp: 2000,
  priceRoundTo: 100_00,
};

export const settingsPatchSchema = z
  .object({
    pricing: z
      .object({
        rxRetailMarkupCapBp: z.number().int().min(0).max(10000),
        rxWholesaleMarkupCapBp: z.number().int().min(0).max(10000),
        referentIncludesVat: z.boolean(),
        allowBelowCost: z.boolean(),
      })
      .partial(),
    salePolicy: z
      .object({
        rxPolicy: z.enum(['require', 'warn', 'off']),
        requireMarkingCodes: z.boolean(),
        maxDiscountBp: z.number().int().min(0).max(10000),
        expiryWarnDays: z.number().int().min(0).max(365),
        annulledRegPolicy: z.enum(['block', 'warn', 'off']),
      })
      .partial(),
    offline: z
      .object({
        // 943-son qaror, 2-ilova 6-band: 48 soat oflayndan keyin bloklash — undan katta qiymat qabul qilinmaydi.
        limitHours: z.number().int().min(1).max(MAX_OFFLINE_HOURS),
        warnBeforeHours: z.number().int().min(0).max(72),
        clockSkewToleranceMinutes: z.number().int().min(0).max(120),
      })
      .partial(),
    receipt: z
      .object({
        requireMarkingCodes: z.boolean(),
        minDaysToExpiry: z.number().int().min(0).max(3650),
        defaultMarkupBp: z.number().int().min(0).max(100000),
        priceRoundTo: z.number().int().min(1).max(1_000_00),
      })
      .partial(),
    security: z.object({ cashierIdleMinutes: z.number().int().min(CASHIER_IDLE_MIN).max(CASHIER_IDLE_MAX) }).partial(),
    aslBelgisi: z
      .object({
        sale: z.enum(['block', 'warn', 'off']),
        receipt: z.enum(['block', 'warn', 'off']),
        saleTimeoutMs: z.number().int().min(300).max(10_000),
        cacheMinutes: z.number().int().min(0).max(24 * 60),
        verifyCrypto: z.boolean(),
      })
      .partial(),
  })
  .partial();

export function resolveSettings(raw: unknown): OrgSettings {
  const s = (raw ?? {}) as Partial<Record<keyof OrgSettings, object>>;
  return {
    pricing: { ...DEFAULT_PRICING_RULES, ...s.pricing },
    salePolicy: { ...DEFAULT_SALE_POLICY, ...s.salePolicy },
    offline: ((o) => ({ ...o, limitHours: Math.min(o.limitHours, MAX_OFFLINE_HOURS) }))({ ...DEFAULT_OFFLINE_POLICY, ...s.offline } as OfflinePolicy),
    receipt: { ...DEFAULT_RECEIPT_POLICY, ...s.receipt },
    security: resolveSecurityPolicy(s.security as Partial<SecurityPolicy> | undefined),
    aslBelgisi: { ...DEFAULT_ASL_POLICY, ...s.aslBelgisi },
  };
}

export async function loadSettings(q: Queryable, orgId: string): Promise<OrgSettings> {
  const row = (await q.query<{ settings: unknown }>('select settings from organizations where id = $1', [orgId])).rows[0];
  return resolveSettings(row?.settings);
}
