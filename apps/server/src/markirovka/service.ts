/**
 * Asl Belgisi tekshiruvini tugun ichida tashkil qilish: kalitni o'qish, keshdan foydalanish, API ga so'rov, natijani saqlash.
 *
 * Tamoyillar:
 *  - Tarmoq so'rovi hech qachon baza tranzaksiyasi ICHIDA bo'lmaydi (PGlite bitta ulanishli; tashqi tizim sekinlashsa
 *    baza band bo'lmasin) — avval tranzaksiyada o'qiymiz, keyin API, keyin alohida tranzaksiyada yozamiz.
 *  - API javob bermasa natija `unknown`: kassa va kirim ichki tekshiruv bilan davom etadi (CLAUDE.md 8-qoida).
 *  - Faqat aniq salbiy javob sozlamaga qarab to'xtatadi yoki ogohlantiradi.
 */
import {
  type AslCodeInfo,
  type AslIssue,
  type AslVerdict,
  evaluateAslCode,
  fullMarkingCode,
  identificationCode,
  isAggregateCode,
  tryParseMarkingCode,
} from '@pos-med/domain';
import { type Db, type Queryable, json } from '../db.ts';
import type { AppConfig } from '../http.ts';
import { decryptSecret } from '../security.ts';
import { type OrgSettings, loadSettings } from '../settings.ts';
import { AslApiError, AslBelgisiClient, mergeAslInfo } from './aslbelgisi.ts';

export interface AslContext {
  client: AslBelgisiClient;
  tin: string;
  settings: OrgSettings;
}

export interface AslCheckOutcome {
  /** Kassa so'ragan asl kod (skanerdan). */
  raw: string;
  identity: string;
  verdict: AslVerdict;
  issues: AslIssue[];
  info: AslCodeInfo | null;
  checkedAt: string | null;
  source: 'api' | 'cache' | 'none';
}

/** Kod kaliti: markirovka kodi uchun GTIN+seriya (marking_codes bilan bir xil), quti kodi uchun kodning o'zi. */
export function aslIdentity(raw: string): { identity: string; code: string } | null {
  if (isAggregateCode(raw)) {
    const code = raw.trim().replace(/^\(00\)/, '00');
    return { identity: code, code };
  }
  const parsed = tryParseMarkingCode(raw);
  if (!parsed) return null;
  return { identity: parsed.identity, code: identificationCode(raw)! };
}

/** Tashkilotning Asl Belgisi ulanishi (kalit kiritilgan bo'lsa). Tranzaksiya ichida chaqiriladi, tarmoqqa chiqmaydi. */
export async function loadAslContext(q: Queryable, orgId: string, config: AppConfig, timeoutMs?: number): Promise<AslContext | null> {
  const row = (await q.query<{ base_url: string; api_key_enc: string | null; party_tin: string | null }>('select base_url, api_key_enc, party_tin from asl_connections where org_id = $1', [orgId])).rows[0];
  if (!row?.api_key_enc) return null;
  const org = (await q.query<{ tin: string }>('select tin from organizations where id = $1', [orgId])).rows[0]!;
  const settings = await loadSettings(q, orgId);
  return {
    client: new AslBelgisiClient({ baseUrl: row.base_url, apiKey: decryptSecret(row.api_key_enc, config.secretsKey), fetchImpl: config.aslFetch, timeoutMs }),
    // Odatda tashkilot STIRi; sozlamada boshqa STIR ko'rsatilgan bo'lsa — o'sha (kalit egasi).
    tin: row.party_tin ?? org.tin,
    settings,
  };
}

export interface StoredAslCheck {
  identity: string;
  verdict: 'ok' | 'negative';
  issues: AslIssue[];
  checkedAt: Date;
}

/** Keshdagi natijalar (tarmoqsiz). Kirimni o'tkazish va kassa sotuvini qayd qilish shundan foydalanadi. */
export async function loadAslChecks(q: Queryable, identities: string[]): Promise<Map<string, StoredAslCheck>> {
  if (identities.length === 0) return new Map();
  const rows = (
    await q.query<{ identity: string; verdict: 'ok' | 'negative'; issues: AslIssue[]; checked_at: Date }>(
      'select identity, verdict, issues, checked_at from asl_code_checks where identity in (select jsonb_array_elements_text($1::jsonb))',
      [json([...new Set(identities)])],
    )
  ).rows;
  return new Map(rows.map((r) => [r.identity, { identity: r.identity, verdict: r.verdict, issues: r.issues, checkedAt: new Date(r.checked_at) }]));
}

export interface CheckCodesOptions {
  context: 'sale' | 'receipt' | 'manual';
  todayIso: string;
  /** Kirim qatori ma'lumoti: koddagi muddat/seriyani solishtirish uchun (kalit — identity). */
  expected?: Map<string, { expiry: string | null; series: string | null }>;
  /** true — keshga qaramasdan qayta so'rash (kirimda "Tekshirish" tugmasi). */
  force?: boolean;
  /** Kassa uchun: tugun Asl Belgisini shuncha kutadi. */
  timeoutMs?: number;
}

/**
 * Kodlarni tekshiradi. Ulanish yo'q bo'lsa `enabled: false`. Tarmoq xatosida barcha yangi so'ralgan kodlar `unknown`,
 * keshdagilar esa keshdan qaytadi.
 */
export async function checkCodes(
  db: Db,
  config: AppConfig,
  orgId: string,
  rawCodes: string[],
  options: CheckCodesOptions,
): Promise<{ enabled: boolean; outcomes: AslCheckOutcome[]; error?: string }> {
  const prepared = rawCodes.map((raw) => ({ raw, key: aslIdentity(raw) }));
  const valid = prepared.filter((p): p is { raw: string; key: { identity: string; code: string } } => p.key !== null);
  const ctx = await db.tenant(orgId, (q) => loadAslContext(q, orgId, config, options.timeoutMs));
  if (!ctx) {
    return { enabled: false, outcomes: prepared.map(({ raw, key }) => ({ raw, identity: key?.identity ?? raw, verdict: 'unknown', issues: [], info: null, checkedAt: null, source: 'none' })) };
  }

  const policy = ctx.settings.aslBelgisi;
  const cached = await db.tenant(orgId, (q) => loadAslChecks(q, valid.map((v) => v.key.identity)));
  const freshMs = policy.cacheMinutes * 60_000;
  const now = (config.now ?? (() => new Date()))().getTime();
  const isFresh = (identity: string) => {
    const c = cached.get(identity);
    return !options.force && c !== undefined && now - c.checkedAt.getTime() < freshMs;
  };
  const toAsk = valid.filter((v) => !isFresh(v.key.identity));

  const results = new Map<string, { info: AslCodeInfo; verdict: 'ok' | 'negative'; issues: AslIssue[] }>();
  let error: string | undefined;
  if (toAsk.length > 0) {
    try {
      const codes = [...new Set(toAsk.map((v) => v.key.code))];
      const owner = await ctx.client.ownerCheck(codes, ctx.tin);
      // Kassada tezlik muhim: muddat va seriya kirimda solishtiriladi, sotuvda partiya muddati ichki tekshiruvda bor.
      const pub = options.context === 'sale' ? new Map<string, AslCodeInfo>() : await ctx.client.publicCodes(codes);
      let verified = new Map<string, boolean>();
      if (policy.verifyCrypto) {
        const full = toAsk.map((v) => fullMarkingCode(v.raw)).filter((x): x is string => x !== null);
        if (full.length) verified = await ctx.client.verify(full);
      }
      for (const v of toAsk) {
        const full = fullMarkingCode(v.raw);
        const info = mergeAslInfo(v.key.code, owner.get(v.key.code), pub.get(v.key.code), full ? (verified.get(full) ?? null) : null);
        if (!info) continue;
        const expected = options.expected?.get(v.key.identity);
        const evaluation = evaluateAslCode(info, {
          context: options.context === 'sale' ? 'sale' : 'receipt',
          todayIso: options.todayIso,
          expectedExpiry: expected?.expiry ?? null,
          expectedSeries: expected?.series ?? null,
        });
        results.set(v.key.identity, { info, ...evaluation });
      }
    } catch (err) {
      if (!(err instanceof AslApiError)) throw err;
      error = err.message;
    }
    if (results.size > 0) {
      await db.tenant(orgId, async (q) => {
        for (const [identity, r] of results) {
          await q.query(
            `insert into asl_code_checks (org_id, identity, code, context, verdict, issues, info, checked_at)
             values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb, $8)
             on conflict (org_id, identity) do update set code = excluded.code, context = excluded.context, verdict = excluded.verdict,
               issues = excluded.issues, info = excluded.info, checked_at = excluded.checked_at`,
            [orgId, identity, r.info.code, options.context, r.verdict, json(r.issues), json(r.info), new Date(now)],
          );
        }
      });
    }
  }

  const outcomes: AslCheckOutcome[] = prepared.map(({ raw, key }) => {
    if (!key) return { raw, identity: raw, verdict: 'unknown', issues: [], info: null, checkedAt: null, source: 'none' };
    const fresh = results.get(key.identity);
    if (fresh) return { raw, identity: key.identity, verdict: fresh.verdict, issues: fresh.issues, info: fresh.info, checkedAt: new Date(now).toISOString(), source: 'api' };
    const c = cached.get(key.identity);
    // Yangi so'rov muvaffaqiyatsiz bo'lsa ham eski natija foydali: u qachon olingani bilan qaytariladi.
    if (c && (isFresh(key.identity) || error)) return { raw, identity: key.identity, verdict: c.verdict, issues: c.issues, info: null, checkedAt: c.checkedAt.toISOString(), source: 'cache' };
    return { raw, identity: key.identity, verdict: 'unknown', issues: [], info: null, checkedAt: null, source: 'none' };
  });
  return { enabled: true, outcomes, ...(error ? { error } : {}) };
}

/** Salbiy natijaning qisqa matni (kassa va ogohlantirishlar uchun). */
export function aslSummary(issues: AslIssue[]): string {
  return issues.filter((i) => i.severity === 'negative').map((i) => i.message).join('; ') || 'salbiy natija';
}
