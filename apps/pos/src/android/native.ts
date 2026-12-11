/**
 * Android qobig'i (apps/pos/android, Java) yadroga beradigan imkoniyatlar. `KassaNative` obyekti faqat yadro sahifasiga
 * ulanadi; interfeys sahifasida u yo'q. Hamma chaqiruv sinxron, tarmoqdan tashqari: javob tayyor bo'lgach Java
 * `__kassaHttp(id)` ni chaqiradi va javob `httpTake(id)` bilan olinadi.
 */
export interface KassaNative {
  /** Bitta SQL: `all` — qatorlar, `run` — o'zgargan qatorlar soni, `exec` — natijasiz. Javob: `{"ok":...}` yoki `{"error":"..."}`. */
  db(op: 'all' | 'run' | 'exec', sql: string, paramsJson: string): string;
  fileExists(name: string): boolean;
  fileRead(name: string): string | null;
  /** Atomar yozish (vaqtinchalik fayl + fsync + almashtirish). */
  fileWrite(name: string, text: string): void;
  /** Qurilma kaliti (64 hex). Diskda Android Keystore kaliti bilan shifrlangan turadi. */
  deviceKey(): string;
  http(id: number, method: string, url: string, headersJson: string, body: string | null): void;
  httpTake(id: number): string;
  reply(id: number, status: number, json: string): void;
}

declare global {
  // eslint-disable-next-line no-var
  var KassaNative: KassaNative;
}
export const native = (): KassaNative => globalThis.KassaNative;
