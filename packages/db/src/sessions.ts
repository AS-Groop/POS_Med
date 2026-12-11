/**
 * Server tomonidagi sessiyalar (docs/XAVFSIZLIK.md X1, X2): tugun paneli (`user_sessions`) va markaz (`operator_sessions`) uchun umumiy.
 *
 * JWT faqat sessiya identifikatorini (`sid`) tashiydi; sessiya amal qilishini har so'rovda baza hal qiladi: bekor qilinmagan,
 * umumiy muddati o'tmagan va harakatsizlik chegarasidan oshmagan. Vaqt — baza soati (`now()`).
 */
import { SESSION_MAX_HOURS, cappedSetting } from '@pos-med/domain';
import type { Queryable } from './index.ts';

/** Jadval va ustun nomlari faqat shu ikki qotirilgan to'plamdan (SQL ga tashqi matn qo'shilmaydi). */
const TABLES = {
  user: { table: 'user_sessions', owner: 'user_id', owners: 'users' },
  operator: { table: 'operator_sessions', owner: 'operator_id', owners: 'operators' },
} as const;

/** Oxirgi harakat vaqti har so'rovda emas, shuncha soniyada bir yangilanadi. */
export const SESSION_TOUCH_SECONDS = 60;
/** Tugagan sessiyalar shuncha kundan keyin o'chiriladi. */
const KEEP_DAYS = 30;

export interface SessionLimits {
  /** Harakatsizlik chegarasi, soniya. */
  idleSeconds: number;
  /** Umumiy muddat, soniya. */
  maxSeconds: number;
}

/**
 * Muddatlar muhit o'zgaruvchilaridan: `SESSION_IDLE_MINUTES` va `TOKEN_TTL_SECONDS`. Ikkalasi ham faqat kamaytiradi —
 * kattaroq qiymat chegaraga (`idleMaxMinutes`, `SESSION_MAX_HOURS`) tushiriladi.
 */
export function sessionConfigFromEnv(env: NodeJS.ProcessEnv, idleMaxMinutes: number): { tokenTtlSeconds: number; sessionIdleSeconds: number } {
  return {
    tokenTtlSeconds: cappedSetting('TOKEN_TTL_SECONDS', env.TOKEN_TTL_SECONDS, SESSION_MAX_HOURS * 3600),
    sessionIdleSeconds: cappedSetting('SESSION_IDLE_MINUTES', env.SESSION_IDLE_MINUTES, idleMaxMinutes) * 60,
  };
}

export interface SessionClient {
  ip?: string;
  userAgent?: string;
}

export class SessionStore {
  private readonly t: (typeof TABLES)[keyof typeof TABLES];
  constructor(kind: keyof typeof TABLES, public readonly limits: SessionLimits) {
    this.t = TABLES[kind];
  }

  /** Yangi sessiya; `orgId` faqat tugunda (RLS ustuni). Yo'l-yo'lakay eski yozuvlar tozalanadi. */
  async create(q: Queryable, ownerId: string, client: SessionClient, orgId?: string): Promise<string> {
    const { table, owner } = this.t;
    await q.query(`delete from ${table} where expires_at < now() - make_interval(days => $1::int)`, [KEEP_DAYS]);
    const params: unknown[] = [ownerId, this.limits.maxSeconds, client.ip?.slice(0, 64) ?? null, client.userAgent?.slice(0, 200) ?? null];
    if (orgId) params.push(orgId);
    const row = (
      await q.query<{ id: string }>(
        `insert into ${table} (${owner}, expires_at, ip, user_agent${orgId ? ', org_id' : ''})
         values ($1, now() + make_interval(secs => $2::int), $3, $4${orgId ? ', $5' : ''}) returning id`,
        params,
      )
    ).rows[0]!;
    return row.id;
  }

  /**
   * Sessiya amal qilsa va egasi faol bo'lsa true. `background` — panelning o'zi davriy yuboradigan so'rov: u foydalanuvchi
   * harakati emas, shuning uchun sessiyani uzaytirmaydi (aks holda ochiq qolgan sahifa hech qachon tugamasdi).
   */
  async check(q: Queryable, sid: string, ownerId: string, background = false): Promise<boolean> {
    const { table, owner, owners } = this.t;
    const row = (
      await q.query<{ stale: boolean }>(
        `select s.last_seen_at < now() - make_interval(secs => $3::int) as stale
         from ${table} s join ${owners} o on o.id = s.${owner}
         where s.id = $1 and s.${owner} = $2 and o.active and s.revoked_at is null and s.expires_at > now()
           and s.last_seen_at > now() - make_interval(secs => $4::int)`,
        [sid, ownerId, SESSION_TOUCH_SECONDS, this.limits.idleSeconds],
      )
    ).rows[0];
    if (!row) return false;
    if (row.stale && !background) await q.query(`update ${table} set last_seen_at = now() where id = $1 and revoked_at is null`, [sid]);
    return true;
  }

  async revoke(q: Queryable, sid: string): Promise<void> {
    await q.query(`update ${this.t.table} set revoked_at = now() where id = $1 and revoked_at is null`, [sid]);
  }

  /** Egasining barcha (xohlasa joriysidan boshqa) ochiq sessiyalarini bekor qiladi; nechta bekor bo'lganini qaytaradi. */
  async revokeAll(q: Queryable, ownerId: string, exceptSid?: string): Promise<number> {
    const { table, owner } = this.t;
    const r = await q.query(
      `update ${table} set revoked_at = now()
       where ${owner} = $1 and revoked_at is null and expires_at > now() and ($2::uuid is null or id <> $2::uuid) returning id`,
      [ownerId, exceptSid ?? null],
    );
    return r.rows.length;
  }
}
