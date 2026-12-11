/** `node:sqlite` → Android'ning o'z SQLite bazasi (Java ko'prigi orqali, sinxron). Tranzaksiya ham shu yo'ldan boshqariladi. */
import { native } from '../native.ts';

export type SQLInputValue = null | number | bigint | string | Uint8Array;

function call<T>(op: 'all' | 'run' | 'exec', sql: string, params: SQLInputValue[] = []): T {
  for (const p of params) {
    if (p !== null && typeof p !== 'string' && !(typeof p === 'number' && Number.isSafeInteger(p))) throw new TypeError(`SQL parametri turi noto'g'ri: ${typeof p}`);
  }
  const out = JSON.parse(native().db(op, sql, JSON.stringify(params))) as { ok?: T; error?: string };
  if (out.error !== undefined) throw new Error(out.error);
  return out.ok as T;
}

/** Android bir chaqiruvda faqat bitta buyruqni bajaradi: skript izohlardan tozalanib, buyruqlarga bo'linadi. */
export function splitSql(script: string): string[] {
  return script.replace(/--[^\n]*/g, '').split(';').map((s) => s.trim()).filter(Boolean);
}

export class DatabaseSync {
  // Baza faylini Java ochadi (ilovaning yopiq papkasida); yo'l bu yerda ishlatilmaydi.
  constructor(_path: string) {}
  exec(sql: string): void {
    for (const one of splitSql(sql)) call('exec', one);
  }
  prepare(sql: string) {
    return {
      all: (...params: SQLInputValue[]): unknown[] => call<unknown[]>('all', sql, params),
      get: (...params: SQLInputValue[]): unknown => call<unknown[]>('all', sql, params)[0],
      run: (...params: SQLInputValue[]): { changes: number } => ({ changes: call<number>('run', sql, params) }),
      iterate: (...params: SQLInputValue[]): Iterable<unknown> => call<unknown[]>('all', sql, params),
    };
  }
  close(): void {}
}
