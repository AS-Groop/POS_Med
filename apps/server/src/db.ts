/**
 * Ma'lumotlar bazasi qatlami.
 *
 * Ikki drayver bitta interfeys ortida:
 *  - `pg` — ishchi PostgreSQL;
 *  - PGlite — jarayon ichidagi haqiqiy PostgreSQL (WASM): testlar va `pnpm demo` uchun,
 *    alohida server o'rnatishni talab qilmaydi.
 *
 * Tashkilot ma'lumotiga HAR QANDAY murojaat `db.tenant(orgId, fn)` ichida bo'ladi:
 * u tranzaksiya ochadi, rolni `pos_app` ga tushiradi va `app.org_id` ni o'rnatadi,
 * shundan keyin RLS boshqa tashkilot qatorlarini ko'rsatmaydi.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface Db extends Queryable {
  /** Tashkilot kontekstisiz tranzaksiya (kirish, kassa tokenini tekshirish, migratsiya). */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Tashkilot kontekstidagi tranzaksiya: RLS amal qiladi. */
  tenant<T>(orgId: string, fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function enterTenant(q: Queryable, orgId: string): Promise<void> {
  if (!UUID_RE.test(orgId)) throw new Error('org_id noto\'g\'ri');
  await q.query('set local role pos_app');
  await q.query("select set_config('app.org_id', $1, true)", [orgId]);
}

/* ------------------------------------------------------------------ pg */

export async function createPgDb(connectionString: string): Promise<Db> {
  const pg = (await import('pg')).default;
  // bigint (tiyin) va date ni JS uchun qulay ko'rinishga keltiramiz.
  pg.types.setTypeParser(20, (v: string) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n)) throw new Error(`bigint xavfsiz diapazondan tashqarida: ${v}`);
    return n;
  });
  pg.types.setTypeParser(1082, (v: string) => v);
  const pool = new pg.Pool({ connectionString, max: 20 });

  const wrap = (client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> }): Queryable => ({
    async query<T>(sql: string, params?: unknown[]) {
      const r = await client.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
    },
  });

  async function tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const result = await fn(wrap(client));
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  return {
    ...wrap(pool),
    tx,
    tenant: (orgId, fn) =>
      tx(async (q) => {
        await enterTenant(q, orgId);
        return fn(q);
      }),
    close: () => pool.end(),
  };
}

/* ------------------------------------------------------------------ PGlite */

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite, types } = await import('@electric-sql/pglite');
  const pglite = await PGlite.create({
    dataDir,
    parsers: {
      [types.INT8]: (v: string) => Number(v),
      [types.DATE]: (v: string) => v,
    },
  });

  const wrap = (client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }> }): Queryable => ({
    async query<T>(sql: string, params?: unknown[]) {
      const r = await client.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.affectedRows || r.rows.length };
    },
  });

  // PGlite bitta ulanishli: tranzaksiyalar ketma-ket bajariladi.
  const tx = <T>(fn: (q: Queryable) => Promise<T>): Promise<T> =>
    pglite.transaction(async (t) => fn(wrap(t as never))) as Promise<T>;

  return {
    ...wrap(pglite as never),
    tx,
    tenant: (orgId, fn) =>
      tx(async (q) => {
        await enterTenant(q, orgId);
        return fn(q);
      }),
    close: () => pglite.close(),
  };
}

/* ------------------------------------------------------------------ migratsiya */

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export async function migrate(db: Db): Promise<string[]> {
  await db.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const applied = new Set((await db.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name));
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    await db.tx(async (q) => {
      await execScript(q, sql);
      await q.query('insert into schema_migrations (name) values ($1)', [file]);
    });
    ran.push(file);
  }
  return ran;
}

/**
 * Ko'p buyruqli SQL skriptni bajaradi. Kengaytirilgan protokol bitta so'rovda bitta
 * buyruqni qabul qiladi, shuning uchun skript `;` bo'yicha bo'linadi ($$...$$ bloklari
 * va satr/izohlar ichidagi `;` hisobga olinadi).
 */
export async function execScript(q: Queryable, script: string): Promise<void> {
  for (const statement of splitSql(script)) await q.query(statement);
}

export function splitSql(script: string): string[] {
  const out: string[] = [];
  let current = '';
  let i = 0;
  while (i < script.length) {
    const two = script.slice(i, i + 2);
    if (two === '--') {
      const end = script.indexOf('\n', i);
      i = end === -1 ? script.length : end;
      continue;
    }
    if (two === '$$') {
      const end = script.indexOf('$$', i + 2);
      if (end === -1) throw new Error('Yopilmagan $$ bloki');
      current += script.slice(i, end + 2);
      i = end + 2;
      continue;
    }
    const ch = script[i]!;
    if (ch === "'") {
      let j = i + 1;
      while (j < script.length) {
        if (script[j] === "'" && script[j + 1] === "'") j += 2;
        else if (script[j] === "'") break;
        else j += 1;
      }
      current += script.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === ';') {
      if (current.trim()) out.push(current.trim());
      current = '';
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/** JSON parametr: har ikki drayverda bir xil ishlashi uchun doim matn sifatida uzatiladi. */
export const json = (value: unknown): string => JSON.stringify(value);
