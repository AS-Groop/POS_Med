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
  /**
   * Mavjud chek printerlari: `{"devices":[{id,name,kind,detail}],"note":"..."}`. `id` — `bt:<MAC>` (juftlangan Bluetooth) yoki
   * `usb:<vid>:<pid>` (USB printer sinfi). `note` — kassirga izoh (Bluetooth o'chiq, ruxsat so'raldi...).
   */
  printers(): string;
  /**
   * Chekni bitta ulanishda yuboradi: `chunksJson` — base64 bo'laklar massivi, orasida `pauseMs` tanaffus. Tugagach Java
   * `__kassaPrint(id)` ni chaqiradi; natija `printTake(id)`: bo'sh satr — yuborildi, aks holda xato matni.
   */
  printStart(id: number, printerId: string, chunksJson: string, pauseMs: number): void;
  printTake(id: number): string;
  /** Matnni bir bitli rasmga chizadi (har belgi o'z katagida): `"<qator baytlari> <balandlik> <base64>"`, chizib bo'lmasa bo'sh satr. */
  renderText(text: string, widthDots: number, cols: number): string;
}

declare global {
  // eslint-disable-next-line no-var
  var KassaNative: KassaNative;
}
export const native = (): KassaNative => globalThis.KassaNative;
