/**
 * Chek printeri (termoprinter, ESC/POS).
 *
 * Chek matni (receipt.ts, 42 belgi) ESC/POS baytlariga aylantiriladi va printerga XOM holda yuboriladi —
 * brauzerning `window.print()` oynasi ishlatilmaydi (u standart A4 printerga ketadi va kassirdan tasdiq so'raydi).
 *
 * Ulanish turlari (`POS_PRINTER` muhit o'zgaruvchisi):
 *   auto            — standart. Windowsda ulangan USB chek printerini (usbprint.sys) o'zi topadi;
 *                     drayver ham, administrator huquqi ham kerak emas. Boshqa tizimda — printer yo'q.
 *   none            — chop etilmaydi (chek faqat ekranda).
 *   usb:<yo'l>      — aniq USB qurilma yo'li (\\?\USB#VID_...#{28d78fad-...}).
 *   queue:<nom>     — o'rnatilgan Windows printeri (masalan "Generic / Text Only"), RAW turida.
 *   file:<fayl>     — baytlarni faylga qo'shib boradi (sinov va nosozlikni tekshirish uchun).
 *
 * `POS_PRINTER_FONT` — `A` (standart, 12×24 nuqta: 58 mm da 32 belgi, 80 mm da 48 belgi). 943-son qaror, 1-ilova 7-band:
 *                      harf balandligi kamida 2 mm — A shrift shunga mos. `B` (9×17, harfi ≈ 1,6 mm) talabga MOS EMAS,
 *                      faqat sinov uchun qoldirilgan va ishga tushishda ogohlantiradi.
 * `POS_PRINTER_MODE` — `auto` (standart): chekda kirill bo'lsa u Windows shrifti bilan rasmga chizilib (GS v 0) chop etiladi,
 *                      lotin chek esa tez matn rejimida; `text` — doim matn (kirill lotinga o'giriladi); `image` — doim rasm.
 * `POS_PRINTER_PAPER`— `58` (standart, 384 nuqta) yoki `80` (576 nuqta): rasm rejimidagi qog'oz kengligi.
 * `POS_AUTO_PRINT`   — `1` (standart): chek urilganda o'zi chiqadi; `0` — faqat "Chop etish" tugmasi bilan.
 *
 * Chop etish xatosi sotuvni bekor qilmaydi (chek urilgan — dori berilgan): kassirga ogohlantirish ko'rsatiladi,
 * chekni keyin "Chop etish" tugmasi bilan qayta chiqarish mumkin.
 */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `auto` — kirill bo'lsa rasm, bo'lmasa tez matn; `text` — doim matn (kirill lotinga o'giriladi); `image` — doim rasm. */
export type PrintMode = 'auto' | 'text' | 'image';
/** Rasm bo'laklari orasidagi tanaffus: printer bir bo'lakni (24 nuqta qatori, ~3 mm) bosib ulgurishi uchun. */
const BAND_PAUSE_MS = 40;
/** 30 mm 203 dpi (8 nuqta/mm) printerda — QR-kodning eng kichik tomoni (943-son qaror, 1-ilova 7-band: kamida 30×30 mm). */
export const QR_MIN_DOTS = 240;
/** Chekdagi QR qatori belgisi (receipt.ts dagi `QR_MARK` bilan bir xil). */
const QR_MARK = '[QR] ';

export type PrinterTarget =
  | { kind: 'auto' }
  | { kind: 'none' }
  | { kind: 'usb'; path: string }
  | { kind: 'queue'; name: string }
  | { kind: 'file'; path: string };

export interface PrinterStatus {
  /** Sozlama bo'yicha printer bormi (auto rejimida — topildimi). */
  configured: boolean;
  autoPrint: boolean;
  /** Kassirga ko'rsatiladigan qisqa tavsif: "POS58 USB Printer (USB)". */
  description: string;
  lastError: string | null;
}

export interface PrintResult {
  ok: boolean;
  error?: string;
}

export function parsePrinterSetting(value: string | undefined): PrinterTarget {
  const v = (value ?? 'auto').trim();
  if (v === '' || v === 'auto') return { kind: 'auto' };
  if (v === 'none' || v === '0' || v === 'off') return { kind: 'none' };
  const colon = v.indexOf(':');
  const kind = colon > 0 ? v.slice(0, colon) : '';
  const rest = v.slice(colon + 1);
  if (kind === 'usb' && rest) return { kind: 'usb', path: rest };
  if (kind === 'queue' && rest) return { kind: 'queue', name: rest };
  if (kind === 'file' && rest) return { kind: 'file', path: rest };
  throw new Error(`POS_PRINTER noto'g'ri: "${v}" (auto | none | usb:<yo'l> | queue:<nom> | file:<fayl>)`);
}

/* ================================================================ ESC/POS kodlash */

const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: "'", ы: 'i', ь: '', э: 'e', ю: 'yu',
  я: 'ya', ў: "o'", қ: 'q', ғ: "g'", ҳ: 'h',
};

/**
 * Matnni printer albatta chiqaradigan ASCII ga o'giradi. Arzon termoprinterlarning kod sahifalari har xil
 * (CP437/CP866/GB18030...), shuning uchun kirill lotinga o'giriladi, tutuq belgilari oddiy apostrofga,
 * qolgan noma'lum belgilar "?" ga almashtiriladi. Chek rekvizitlari baribir lotin yozuvida.
 */
export function toPrinterAscii(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    const code = ch.codePointAt(0)!;
    if (ch === '\n' || (code >= 0x20 && code < 0x7f)) out += ch;
    else if ('‘’ʻʼ`´'.includes(ch)) out += "'";
    else if ('“”«»'.includes(ch)) out += '"';
    else if ('–—−'.includes(ch)) out += '-';
    else if ('   \t'.includes(ch)) out += ' ';
    else if (ch === '№') out += 'No';
    else if (ch === '…') out += '...';
    else if (ch === '×') out += 'x';
    else if (ch === '\r' || ch === '\u001d') continue;
    else {
      const lower = ch.toLowerCase();
      const t = CYRILLIC[lower];
      if (t !== undefined) out += ch === lower ? t : t.charAt(0).toUpperCase() + t.slice(1);
      else out += '?';
    }
  }
  return out;
}

const ESC = 0x1b;
const GS = 0x1d;

/** Chek matnini ESC/POS baytlariga aylantiradi: boshlash, shrift, matn, qog'oz surish, kesish. */
export function encodeEscPos(text: string, opts: { font?: 'A' | 'B'; feedLines?: number; cut?: boolean } = {}): Buffer {
  const body = toPrinterAscii(text).replace(/\n*$/, '\n');
  return Buffer.concat([
    Buffer.from([ESC, 0x40]), // printerni boshlang'ich holatga keltirish
    Buffer.from([ESC, 0x74, 0x00]), // kod sahifasi: CP437 (ASCII qismi hamma printerda bir xil)
    Buffer.from([ESC, 0x4d, opts.font === 'B' ? 0x01 : 0x00]), // shrift: A (standart) — harf ≥ 2 mm
    Buffer.from([ESC, 0x32]), // standart qator oralig'i
    Buffer.from(body, 'latin1'),
    Buffer.from([ESC, 0x64, Math.max(0, Math.min(255, opts.feedLines ?? 4))]), // kesgichgacha qog'oz surish
    ...(opts.cut === false ? [] : [Buffer.from([GS, 0x56, 0x01])]), // qisman kesish (kesgichi yo'q printer e'tiborsiz qoldiradi)
  ]);
}

/** QR (model 2, xatoni tuzatish darajasi M) bayt rejimida har bir versiya sig'imi, bayt. */
const QR_BYTE_CAPACITY_M = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666, 711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989, 2099, 2213, 2331];

/**
 * QR o'lchami: ma'lumot uzunligidan versiya (modullar soni) aniqlanadi va modul kattaligi (nuqta) shunday tanlanadiki,
 * QR tomoni kamida `QR_MIN_DOTS` (30 mm) bo'lsin va qog'oz kengligiga sig'sin. `ok: false` — 30 mm ga yetkazib bo'lmaydi.
 */
export function qrLayout(data: string, widthDots = 384): { version: number; modules: number; moduleDots: number; sizeDots: number; sizeMm: number; ok: boolean } {
  const bytes = Buffer.byteLength(data, 'utf8');
  const index = QR_BYTE_CAPACITY_M.findIndex((c) => c >= bytes);
  if (index < 0) throw new Error("QR uchun ma'lumot juda uzun");
  const version = index + 1;
  const modules = 17 + 4 * version;
  const fit = Math.floor(widthDots / modules);
  const moduleDots = Math.max(1, Math.min(16, fit, Math.ceil(QR_MIN_DOTS / modules)));
  const sizeDots = modules * moduleDots;
  return { version, modules, moduleDots, sizeDots, sizeMm: sizeDots / 8, ok: sizeDots >= QR_MIN_DOTS };
}

/** Printerning o'z QR buyrug'i (GS ( k, model 2, daraja M), markazda. Modul kattaligi `qrLayout` dan. */
export function encodeEscPosQr(data: string, widthDots = 384): Buffer {
  const layout = qrLayout(data, widthDots);
  if (!layout.ok) throw new Error(`QR-kod ${layout.sizeMm} mm dan katta chiqmaydi (kamida 30 mm kerak)`);
  const payload = Buffer.from(data, 'utf8');
  const len = payload.length + 3;
  return Buffer.concat([
    Buffer.from([ESC, 0x61, 0x01]), // markazga
    Buffer.from([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]), // model 2
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, layout.moduleDots]), // modul kattaligi
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]), // xatoni tuzatish: M
    Buffer.from([GS, 0x28, 0x6b, len & 0xff, len >> 8, 0x31, 0x50, 0x30]), payload, // ma'lumotni saqlash
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]), // chop etish
    Buffer.from([0x0a, ESC, 0x61, 0x00]), // chapga qaytarish
  ]);
}

/** Chek matnini oddiy matn va QR bo'laklariga ajratadi (`[QR] <havola>` qatori). */
export function splitQrSegments(text: string): ({ kind: 'text'; text: string } | { kind: 'qr'; data: string })[] {
  const out: ({ kind: 'text'; text: string } | { kind: 'qr'; data: string })[] = [];
  let buf: string[] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith(QR_MARK) && line.length > QR_MARK.length) {
      if (buf.length) out.push({ kind: 'text', text: buf.join('\n') });
      buf = [];
      out.push({ kind: 'qr', data: line.slice(QR_MARK.length).trim() });
    } else buf.push(line);
  }
  if (buf.length) out.push({ kind: 'text', text: buf.join('\n') });
  return out;
}

/** Matnda printerning ASCII shriftida yo'q belgi (kirill va h.k.) bormi — bo'lsa chek rasm qilib chop etiladi. */
export function needsImage(text: string): boolean {
  // "№", tirnoq va shunga o'xshash belgilar uchun rasm shart emas: matn rejimida ularning ASCII muqobili chiqadi.
  return /[^\n\x20-\x7e]/.test(softAscii(text).replace(/[\u2116\u2026\u00d7\u201c\u201d\u00ab\u00bb]/g, ''));
}

/** ASCII muqobili aniq bo'lgan tinish belgilarini almashtiradi; harflarga tegmaydi. */
function softAscii(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[‘’ʻʼ´]/g, "'")
    .replace(/[–—−]/g, '-')
    .replace(/[   \t]/g, ' ')
    .replace(/[\r\u001d]/g, '');
}

/** Uzun qatorlarni `cols` belgidan bo'lib chiqadi (rasm rejimida printer o'zi ko'chirmaydi). */
export function wrapLines(text: string, cols: number): string {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const chars = [...line];
    if (chars.length <= cols) out.push(line);
    else for (let i = 0; i < chars.length; i += cols) out.push(chars.slice(i, i + cols).join(''));
  }
  return out.join('\n');
}

/** Rasmni printerga yuborish usuli: `gsv0` — rastr (GS v 0); `escstar` — eski ustunli usul (ESC * 33). */
export type RasterMethod = 'gsv0' | 'escstar';

/** Bitta bo'lakdagi nuqta qatorlari soni. 24 — termoprinter boshining bir o'tishi; ESC * uchun majburiy. */
const BAND_ROWS = 24;

/**
 * Bir bitli rasmni ESC/POS buyruqlariga aylantiradi. Natija — BO'LAKLAR ro'yxati: arzon printerlarning qabul
 * buferi kichik (bir necha KB) va USB orqali katta rasm bir yo'la yuborilsa baytlar yo'qolib, rasmning qolgani
 * matn (xitoycha belgilar) bo'lib bosiladi. Shuning uchun har bir 24 qatorli bo'lak alohida yoziladi va orasida
 * printerga bosib ulgurishi uchun qisqa tanaffus qilinadi (ReceiptPrinter.send).
 */
export function encodeEscPosRaster(bits: Buffer, widthBytes: number, height: number, opts: { feedLines?: number; cut?: boolean; method?: RasterMethod } = {}): Buffer[] {
  if (bits.length !== widthBytes * height) throw new Error("Rasm o'lchami noto'g'ri");
  const method = opts.method ?? 'gsv0';
  const parts: Buffer[] = [Buffer.from(method === 'escstar' ? [ESC, 0x40, ESC, 0x33, BAND_ROWS] : [ESC, 0x40])];
  for (let y = 0; y < height; y += BAND_ROWS) {
    if (method === 'gsv0') {
      const rows = Math.min(BAND_ROWS, height - y);
      parts.push(Buffer.concat([Buffer.from([GS, 0x76, 0x30, 0x00, widthBytes & 0xff, widthBytes >> 8, rows & 0xff, rows >> 8]), bits.subarray(y * widthBytes, (y + rows) * widthBytes)]));
    } else {
      // ESC * 33: 24 nuqtali ikki zichlikdagi ustunlar — har ustunga 3 bayt (yuqoridan pastga), keyin qator o'tkazish.
      const width = widthBytes * 8;
      const data = Buffer.alloc(width * 3);
      for (let x = 0; x < width; x++) {
        for (let k = 0; k < BAND_ROWS && y + k < height; k++) {
          if (bits[(y + k) * widthBytes + (x >> 3)]! & (0x80 >> (x & 7))) data[x * 3 + (k >> 3)]! |= 0x80 >> (k & 7);
        }
      }
      parts.push(Buffer.concat([Buffer.from([ESC, 0x2a, 33, width & 0xff, width >> 8]), data, Buffer.from([0x0a])]));
    }
  }
  const tail = [...(method === 'escstar' ? [ESC, 0x32] : []), ESC, 0x64, Math.max(0, Math.min(255, opts.feedLines ?? 4))];
  if (opts.cut !== false) tail.push(GS, 0x56, 0x01);
  parts.push(Buffer.from(tail));
  return parts;
}

/* ================================================================ Windows yordamchisi */

/**
 * print-raw.ps1 ni bitta doimiy jarayon sifatida ushlab turadi: C# qismi bir marta kompilyatsiya qilinadi,
 * keyingi har bir chek bir necha millisekundda ketadi. Jarayon o'lib qolsa, keyingi so'rovda qayta ishga tushadi.
 */
class WindowsRawHelper {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private waiting: { resolve: (line: string) => void; reject: (err: Error) => void }[] = [];
  private chain: Promise<unknown> = Promise.resolve();

  private start(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child;
    const script = join(dirname(fileURLToPath(import.meta.url)), 'print-raw.ps1');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true, stdio: 'pipe' });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      let nl: number;
      while ((nl = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, nl).replace(/\r$/, '');
        this.buffer = this.buffer.slice(nl + 1);
        this.waiting.shift()?.resolve(line);
      }
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c: string) => { stderr += c; });
    const fail = (why: string) => {
      if (this.child === child) this.child = null;
      this.buffer = '';
      const err = new Error(`Printer yordamchisi to'xtadi: ${why}${stderr ? ` — ${stderr.trim().slice(0, 300)}` : ''}`);
      for (const w of this.waiting.splice(0)) w.reject(err);
    };
    child.on('exit', (code) => fail(`chiqish kodi ${code}`));
    child.on('error', (e) => fail(e.message));
    this.child = child;
    return child;
  }

  /** Buyruqlar navbat bilan bajariladi (ikki chek bir-biriga aralashmaydi). */
  request(line: string, timeoutMs = 20_000): Promise<string> {
    const run = () =>
      new Promise<string>((resolve, reject) => {
        const child = this.start();
        const timer = setTimeout(() => {
          reject(new Error('Printer javob bermadi (vaqt tugadi)'));
          child.kill();
        }, timeoutMs);
        this.waiting.push({
          resolve: (l) => { clearTimeout(timer); resolve(l); },
          reject: (e) => { clearTimeout(timer); reject(e); },
        });
        child.stdin.write(`${line}\n`);
      });
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }

  close(): void {
    this.child?.stdin.end();
    this.child?.kill();
    this.child = null;
  }
}

/* ================================================================ printer */

export interface DetectedPrinters {
  usb: { path: string; name: string }[];
  queues: { name: string; driver: string; port: string }[];
}

export class ReceiptPrinter {
  readonly autoPrint: boolean;
  private readonly font: 'A' | 'B';
  private readonly mode: PrintMode;
  private readonly widthDots: number;
  private readonly raster: RasterMethod;
  private resolved: { target: Exclude<PrinterTarget, { kind: 'auto' }>; label: string } | null = null;
  private lastError: string | null = null;
  private helper: WindowsRawHelper | null = null;
  private readonly platform: NodeJS.Platform;

  constructor(
    private readonly target: PrinterTarget,
    opts: { autoPrint?: boolean; font?: 'A' | 'B'; platform?: NodeJS.Platform; mode?: PrintMode; widthDots?: number; raster?: RasterMethod } = {},
  ) {
    this.raster = opts.raster ?? 'gsv0';
    this.mode = opts.mode ?? 'auto';
    this.widthDots = opts.widthDots ?? 384;
    this.autoPrint = opts.autoPrint ?? true;
    this.font = opts.font ?? 'A';
    this.platform = opts.platform ?? process.platform;
    if (target.kind !== 'auto') this.resolved = { target, label: describeTarget(target) };
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): ReceiptPrinter {
    const font = (env.POS_PRINTER_FONT ?? 'A').toUpperCase();
    if (font !== 'A' && font !== 'B') throw new Error(`POS_PRINTER_FONT noto'g'ri: ${font} (A yoki B)`);
    if (font === 'B') console.warn("POS_PRINTER_FONT=B: harf balandligi 2 mm dan past — 943-son qaror talabiga mos emas, faqat sinov uchun.");
    const mode = (env.POS_PRINTER_MODE ?? 'auto').toLowerCase();
    if (mode !== 'auto' && mode !== 'text' && mode !== 'image') throw new Error(`POS_PRINTER_MODE noto'g'ri: ${mode} (auto | text | image)`);
    const paper = env.POS_PRINTER_PAPER ?? '58';
    if (paper !== '58' && paper !== '80') throw new Error(`POS_PRINTER_PAPER noto'g'ri: ${paper} (58 yoki 80)`);
    const raster = (env.POS_PRINTER_RASTER ?? 'gsv0').toLowerCase();
    if (raster !== 'gsv0' && raster !== 'escstar') throw new Error(`POS_PRINTER_RASTER noto'g'ri: ${raster} (gsv0 | escstar)`);
    return new ReceiptPrinter(parsePrinterSetting(env.POS_PRINTER), { autoPrint: env.POS_AUTO_PRINT !== '0', font, mode, raster, widthDots: paper === '80' ? 576 : 384 });
  }

  /** Chek qatori kengligi (belgi): A shriftda 58 mm — 32, 80 mm — 48. Chek matni shu kenglikda tayyorlanadi. */
  get columns(): number {
    return Math.floor(this.widthDots / (this.font === 'A' ? 12 : 9));
  }

  private winHelper(): WindowsRawHelper {
    if (this.platform !== 'win32') throw new Error('USB va Windows printer rejimi faqat Windowsda ishlaydi');
    this.helper ??= new WindowsRawHelper();
    return this.helper;
  }

  /** Ulangan printerlar ro'yxati (faqat Windows). */
  async detect(): Promise<DetectedPrinters> {
    if (this.platform !== 'win32') return { usb: [], queues: [] };
    const line = await this.winHelper().request('LIST', 60_000);
    if (line.startsWith('ERR')) throw new Error(line.slice(4));
    const parsed = JSON.parse(line) as Partial<DetectedPrinters>;
    // ConvertTo-Json bitta elementli massivni ba'zan obyekt qilib yuboradi.
    const arr = <T>(x: T[] | T | undefined): T[] => (Array.isArray(x) ? x : x ? [x] : []);
    return { usb: arr(parsed.usb), queues: arr(parsed.queues) };
  }

  /** auto rejimida printerni qidiradi; topilmasa null. */
  private async ensureResolved(force = false): Promise<typeof this.resolved> {
    if (this.target.kind !== 'auto') return this.resolved;
    if (this.resolved && !force) return this.resolved;
    this.resolved = null;
    if (this.platform !== 'win32') return null;
    const found = await this.detect();
    const usb = found.usb[0];
    if (usb) this.resolved = { target: { kind: 'usb', path: usb.path }, label: `${usb.name} (USB)` };
    return this.resolved;
  }

  async status(): Promise<PrinterStatus> {
    try {
      const r = await this.ensureResolved();
      return { configured: Boolean(r) && this.target.kind !== 'none', autoPrint: this.autoPrint, description: r?.label ?? 'Chek printeri topilmadi', lastError: this.lastError };
    } catch (err) {
      return { configured: false, autoPrint: this.autoPrint, description: 'Chek printeri topilmadi', lastError: err instanceof Error ? err.message : String(err) };
    }
  }

  async print(text: string): Promise<PrintResult> {
    if (this.target.kind === 'none') return { ok: false, error: 'Chek printeri o\'chirilgan (POS_PRINTER=none)' };
    try {
      const data = await this.encode(text);
      const r = await this.ensureResolved();
      if (!r) {
        throw new Error('Chek printeri topilmadi: USB kabel va printer quvvatini tekshiring');
      }
      try {
        await this.send(r.target, data);
      } catch (err) {
        // USB qayta ulanganda qurilma yo'li o'zgarishi mumkin: auto rejimida bir marta qayta qidiriladi.
        if (this.target.kind !== 'auto') throw err;
        const again = await this.ensureResolved(true);
        if (!again) throw err;
        await this.send(again.target, data);
      }
      this.lastError = null;
      return { ok: true };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return { ok: false, error: this.lastError };
    }
  }

  /**
   * Chekni baytlarga aylantiradi. Matnda kirill (yoki ASCII da yo'q boshqa belgi) bo'lsa, chek Windows shrifti bilan
   * rasmga chizilib yuboriladi — printerning kod sahifasiga bog'liq emas. Rasm chizib bo'lmasa (Windows emas,
   * yordamchi xatosi), lotinga o'girilgan matn chop etiladi: chek baribir chiqishi kerak.
   */
  private async encode(text: string): Promise<Buffer[]> {
    // Fiskal chekdagi QR qatori printerning o'z QR buyrug'i bilan kamida 30×30 mm qilib chiziladi; qolgan qism — matn/rasm.
    const segments = splitQrSegments(text);
    const image = this.mode === 'image' || (this.mode === 'auto' && needsImage(text));
    const out: Buffer[] = [];
    for (const [i, seg] of segments.entries()) {
      const last = i === segments.length - 1;
      if (seg.kind === 'qr') {
        out.push(encodeEscPosQr(seg.data, this.widthDots));
        if (last) out.push(Buffer.from([ESC, 0x64, 4, GS, 0x56, 0x01]));
        continue;
      }
      out.push(...(await this.encodeText(seg.text, image, last)));
    }
    return out;
  }

  private async encodeText(text: string, image: boolean, last: boolean): Promise<Buffer[]> {
    const tail = { feedLines: last ? 4 : 0, cut: last };
    if (image && this.platform === 'win32') {
      try {
        const cols = this.columns;
        const body = wrapLines(softAscii(text), cols);
        const reply = await this.winHelper().request(`RENDER ${this.widthDots} ${cols} ${Buffer.from(body, 'utf8').toString('base64')}`);
        const m = /^OK (\d+) (\d+) (\S+)$/.exec(reply);
        if (!m) throw new Error(reply.replace(/^ERR\s*/, '') || 'rasm chizilmadi');
        return encodeEscPosRaster(Buffer.from(m[3]!, 'base64'), Number(m[1]), Number(m[2]), { method: this.raster, ...tail });
      } catch (err) {
        console.error("Chekni rasm qilib bo'lmadi, lotin matnda chop etiladi:", err instanceof Error ? err.message : err);
      }
    }
    return [encodeEscPos(text, { font: this.font, ...tail })];
  }

  private async send(target: Exclude<PrinterTarget, { kind: 'auto' }>, parts: Buffer[]): Promise<void> {
    if (target.kind === 'none') throw new Error('Chek printeri o\'chirilgan');
    if (target.kind === 'file') {
      appendFileSync(target.path, Buffer.concat(parts));
      return;
    }
    // Windows navbati (spooler) oqimni o'zi boshqaradi — bitta hujjat qilib yuboriladi. USB ga to'g'ridan-to'g'ri
    // yozishda esa rasm bo'laklari alohida-alohida, orasida tanaffus bilan ketadi (printer buferi to'lib ketmasin).
    const chunks = target.kind === 'queue' ? [Buffer.concat(parts)] : parts;
    for (const [i, chunk] of chunks.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, BAND_PAUSE_MS));
      const b64 = chunk.toString('base64');
      const line = target.kind === 'usb'
        ? `USB ${target.path} ${b64}`
        : `QUEUE ${Buffer.from(target.name, 'utf8').toString('base64')} ${b64}`;
      const reply = await this.winHelper().request(line);
      if (reply !== 'OK') throw new Error(`Chek printeri: ${reply.replace(/^ERR\s*/, '') || 'noma\'lum xato'}`);
    }
  }

  close(): void {
    this.helper?.close();
  }
}

function describeTarget(t: Exclude<PrinterTarget, { kind: 'auto' }>): string {
  if (t.kind === 'none') return 'Chop etish o\'chirilgan';
  if (t.kind === 'usb') return `USB printer (${t.path.split('#')[1] ?? t.path})`;
  if (t.kind === 'queue') return `Windows printeri: ${t.name}`;
  return `Fayl: ${t.path}`;
}
