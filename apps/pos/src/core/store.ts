/**
 * Kassaning lokal bazasi (SQLite, Node'ning o'rnatilgan `node:sqlite` moduli orqali —
 * tashqi native kutubxona kerak emas).
 *
 * Yaxlitlik himoyasi (operator talabi: "bazaga tashqi dastur orqali o'zgartirish kiritilganda
 * avtomatik bloklanadi"):
 *  - har bir pul hodisasi (smena, chek, kassa amali) `journal` jadvaliga HMAC zanjiri bilan yoziladi;
 *  - kalit bazaning ICHIDA saqlanmaydi (qurilma kaliti alohida beriladi);
 *  - zanjirning oxirgi holati bazadan tashqaridagi faylga ham yoziladi, shunda oxirgi
 *    yozuvlarni o'chirib "orqaga qaytarish" ham aniqlanadi.
 * CHEKLOV (qoralama): baza fayli hali shifrlanmagan (SQLCipher yo'q). Kalit faylini o'qiy
 * oladigan hujumchi zanjirni qayta hisoblashi mumkin. Haqiqiy himoya fiskal modul va
 * OS himoyasidagi kalit bilan birga beriladi.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { canonicalJson, hmacHex } from '@pos-med/domain/node';

const SCHEMA = `
create table if not exists meta (key text primary key, value text not null);

create table if not exists products (
  id text primary key, trade_name text not null, inn text, form text, dosage text, manufacturer text,
  mxik_code text, package_code text, unit_name text not null, pack_size integer not null, divisible integer not null,
  vat_rate_bp integer not null, rx integer not null, marked integer not null, controlled text not null,
  storage text not null, referent_price integer, active integer not null,
  search text not null
);
create index if not exists products_search on products (search);
create table if not exists barcodes (gtin text primary key, product_id text not null, active integer not null);
create table if not exists batches (
  id text primary key, product_id text not null, series text not null, expiry_date text not null,
  base_price integer, purchase_price integer not null, retail_price integer not null,
  blocked integer not null, received_at text not null,
  server_units integer not null default 0
);
create index if not exists batches_product on batches (product_id, expiry_date);
create table if not exists marking_codes (
  identity text primary key, code text not null, batch_id text not null, status text not null, units_left integer not null
);
create table if not exists cashiers (
  id text primary key, login text not null unique, full_name text not null, role text not null,
  password_hash text not null, active integer not null
);

create table if not exists shifts (
  id text primary key, cashier_id text not null, opened_at text not null, opening_cash integer not null,
  closed_at text, counted_cash integer, expected_cash integer
);
create table if not exists sales (
  id text primary key, number integer not null unique, type text not null, shift_id text not null,
  cashier_id text not null, created_at text not null, total integer not null,
  -- pending: fiskal modulga yuborilmoqda; done: yakunlangan; void: fiskal rad etgan (sotuv bo'lmagan)
  state text not null, payload text not null, original_sale_id text, synced integer not null default 0
);
create index if not exists sales_shift on sales (shift_id);
create table if not exists sale_lines (
  id text primary key, sale_id text not null, product_id text not null, batch_id text not null,
  units integer not null, total integer not null, original_line_id text
);
create index if not exists sale_lines_sale on sale_lines (sale_id);
create index if not exists sale_lines_batch on sale_lines (batch_id);
create index if not exists sale_lines_original on sale_lines (original_line_id);
create table if not exists sale_line_codes (sale_id text not null, line_id text not null, identity text not null, units integer not null);
create index if not exists sale_line_codes_identity on sale_line_codes (identity);
create table if not exists cash_ops (
  id text primary key, shift_id text not null, cashier_id text not null, at text not null,
  direction text not null, amount integer not null, reason text not null
);
create table if not exists outbox (
  seq integer primary key autoincrement, event_id text not null unique, payload text not null,
  status text not null default 'pending', attempts integer not null default 0, last_error text
);
-- Asl Belgisi tekshiruvining oxirgi aniq natijasi (kesh, pul hodisasi emas): savat hisobi tarmoqqa chiqmasdan shundan o'qiydi.
create table if not exists asl_checks (identity text primary key, verdict text not null, message text not null, checked_at text not null);
-- Guvohnomasi bekor qilingan dorilar (MXIK): har sinxronda tugundan to'liq ro'yxat keladi.
create table if not exists reg_annulled (mxik_code text primary key);
-- Savdo joyidan boshqa joydagi qoldiq (zaxira ombor...): sotilmaydi, faqat kassirga "ko'chirish kerak" deyish uchun.
create table if not exists stock_elsewhere (product_id text not null, location_name text not null, units integer not null);
create index if not exists stock_elsewhere_product on stock_elsewhere (product_id);
create table if not exists held (id text primary key, created_at text not null, label text not null, cart text not null);

create table if not exists journal (
  seq integer primary key autoincrement, at text not null, kind text not null, ref text not null,
  payload_hash text not null, prev_hash text not null, hash text not null
);
`;

export interface JournalHead {
  seq: number;
  hash: string;
}

export interface StoreOptions {
  /** Baza fayli yo'li yoki ':memory:'. */
  path: string;
  /** Qurilma kaliti: bazadan tashqarida saqlanadi. */
  integrityKey: Buffer;
  /** Zanjir oxirini bazadan tashqarida saqlash (fayl yo'li). Testlarda bo'sh qoldiriladi. */
  headFile?: string;
}

export class Store {
  readonly db: DatabaseSync;
  private readonly key: Buffer;
  private readonly headFile: string | undefined;
  private memoryHead: JournalHead | null = null;

  constructor(options: StoreOptions) {
    if (options.path !== ':memory:') mkdirSync(dirname(options.path), { recursive: true });
    this.db = new DatabaseSync(options.path);
    this.db.exec('pragma journal_mode = wal; pragma synchronous = full; pragma foreign_keys = on;');
    this.db.exec(SCHEMA);
    this.key = options.integrityKey;
    this.headFile = options.headFile;
  }

  close(): void {
    this.db.close();
  }

  all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }
  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }
  run(sql: string, ...params: SQLInputValue[]): { changes: number } {
    const r = this.db.prepare(sql).run(...params);
    return { changes: Number(r.changes) };
  }

  /** Atomar tranzaksiya: xato bo'lsa hammasi bekor qilinadi. */
  tx<T>(fn: () => T): T {
    this.db.exec('begin immediate');
    try {
      const result = fn();
      this.db.exec('commit');
      return result;
    } catch (err) {
      this.db.exec('rollback');
      throw err;
    }
  }

  getMeta(key: string): string | null {
    return this.get<{ value: string }>('select value from meta where key = ?', key)?.value ?? null;
  }
  setMeta(key: string, value: string): void {
    this.run('insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value', key, value);
  }

  /* ---------------------------------------------------------------- jurnal */

  private linkHash(prev: string, at: string, kind: string, ref: string, payloadHash: string): string {
    return hmacHex(this.key, [prev, at, kind, ref, payloadHash].join('|'));
  }

  payloadHash(payload: unknown): string {
    return hmacHex(this.key, canonicalJson(payload));
  }

  /** Jurnalga yozuv qo'shadi. Tranzaksiya ichida chaqirilishi kerak. */
  appendJournal(kind: string, ref: string, payload: unknown, at: string): void {
    const last = this.get<{ hash: string }>('select hash from journal order by seq desc limit 1');
    const prev = last?.hash ?? 'genesis';
    const payloadHash = this.payloadHash(payload);
    this.run('insert into journal (at, kind, ref, payload_hash, prev_hash, hash) values (?,?,?,?,?,?)', at, kind, ref, payloadHash, prev, this.linkHash(prev, at, kind, ref, payloadHash));
  }

  /** Tranzaksiya yakunlangach zanjir oxirini bazadan tashqariga yozadi. */
  persistHead(): void {
    const last = this.get<{ seq: number; hash: string }>('select seq, hash from journal order by seq desc limit 1');
    if (!last) return;
    this.memoryHead = last;
    if (this.headFile) writeFileSync(this.headFile, JSON.stringify(last));
  }

  private readHead(): JournalHead | null {
    if (this.headFile && existsSync(this.headFile)) {
      try {
        return JSON.parse(readFileSync(this.headFile, 'utf8')) as JournalHead;
      } catch {
        return { seq: -1, hash: 'buzilgan' };
      }
    }
    return this.memoryHead;
  }

  /**
   * Yaxlitlikni tekshiradi. Muammo topilsa sababini qaytaradi, aks holda null.
   *  1) zanjir uzilmaganmi; 2) tashqi faylda saqlangan oxirgi holat mos keladimi;
   *  3) har bir chek, smena va kassa amali jurnaldagi oxirgi yozuviga mos keladimi.
   */
  verifyIntegrity(): string | null {
    const rows = this.all<{ seq: number; at: string; kind: string; ref: string; payload_hash: string; prev_hash: string; hash: string }>('select * from journal order by seq');
    let prev = 'genesis';
    const latest = new Map<string, string>();
    for (const row of rows) {
      if (row.prev_hash !== prev || row.hash !== this.linkHash(prev, row.at, row.kind, row.ref, row.payload_hash)) {
        return `Jurnal zanjiri ${row.seq}-yozuvda buzilgan`;
      }
      prev = row.hash;
      latest.set(`${row.kind.split(':')[0]}|${row.ref}`, row.payload_hash);
    }
    const head = this.readHead();
    const last = rows.at(-1);
    if (head && (!last || last.seq < head.seq || (last.seq === head.seq && last.hash !== head.hash))) {
      return 'Jurnalning oxirgi yozuvlari o\'chirilgan yoki almashtirilgan';
    }
    const check = (entity: string, id: string, payload: unknown): string | null => {
      const expected = latest.get(`${entity}|${id}`);
      if (!expected) return `${entity} ${id} jurnalda yo'q`;
      if (expected !== this.payloadHash(payload)) return `${entity} ${id} ma'lumoti o'zgartirilgan`;
      latest.delete(`${entity}|${id}`);
      return null;
    };
    for (const s of this.all<{ id: string; state: string; payload: string }>('select id, state, payload from sales')) {
      const error = check('sale', s.id, { state: s.state, payload: JSON.parse(s.payload) });
      if (error) return error;
    }
    for (const s of this.all<Record<string, unknown> & { id: string }>('select * from shifts')) {
      const error = check('shift', s.id, s);
      if (error) return error;
    }
    for (const c of this.all<Record<string, unknown> & { id: string }>('select * from cash_ops')) {
      const error = check('cash', c.id, c);
      if (error) return error;
    }
    if (latest.size > 0) return 'Jurnalda bor yozuv bazadan o\'chirilgan';
    return null;
  }
}
