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
 *   tcp:<ip>:<port> — tarmoq printeri (odatda 9100-port), faqat ichki tarmoq manzili.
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
 * Bular — boshlang'ich qiymatlar. Kassir «Kassa → Printer sozlamalari» da printerni, qog'oz kengligini va avtomatik chop
 * etishni o'zi belgilaydi; tanlov kassa bazasida saqlanadi (`PRINTER_META`) va muhit o'zgaruvchilaridan USTUN turadi.
 * Belgilangan printer ishlamasa, chek boshqa printerga yuborilmaydi (printing.ts).
 *
 * Chop etish xatosi sotuvni bekor qilmaydi (chek urilgan — dori berilgan): kassirga ogohlantirish ko'rsatiladi,
 * chekni keyin "Chop etish" tugmasi bilan qayta chiqarish mumkin.
 */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BAND_PAUSE_MS, type PrintMode, type RasterMethod, type TextRenderer, columnsFor, encodeReceipt } from './escpos.ts';
import { type PrinterDevice, type PrinterSettings, type PrinterSettingsPatch, checkPrinterChoice, paperDots, parseTcpId } from './printing.ts';

export * from './escpos.ts';


export type PrinterTarget =
  | { kind: 'auto' }
  | { kind: 'none' }
  | { kind: 'usb'; path: string }
  | { kind: 'queue'; name: string }
  | { kind: 'tcp'; host: string; port: number }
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
  if (kind === 'tcp') {
    const tcp = parseTcpId(v);
    if (tcp) return { kind: 'tcp', ...tcp };
  }
  throw new Error(`Printer sozlamasi noto'g'ri: "${v}" (auto | none | usb:<yo'l> | queue:<nom> | tcp:<ichki manzil>:<port> | file:<fayl>)`);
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

type FixedTarget = Exclude<PrinterTarget, { kind: 'auto' }>;

/** Printer identifikatori (printing.ts) ↔ ichki nishon. */
export function targetId(t: PrinterTarget): string {
  if (t.kind === 'auto' || t.kind === 'none') return t.kind;
  if (t.kind === 'usb') return `usb:${t.path}`;
  if (t.kind === 'queue') return `queue:${t.name}`;
  if (t.kind === 'tcp') return `tcp:${t.host}:${t.port}`;
  return `file:${t.path}`;
}

/** Windows navbati chek printeri emasligi deyarli aniq bo'lgan holatlar (PDF, faks, XPS...). */
const NOT_RECEIPT = /pdf|xps|onenote|fax|microsoft print|send to/i;

export class ReceiptPrinter {
  private readonly font: 'A' | 'B';
  private readonly mode: PrintMode;
  private readonly raster: RasterMethod;
  private readonly platform: NodeJS.Platform;
  private target: PrinterTarget;
  private widthDots: number;
  private auto: boolean;
  /** Tanlangan printerning kassirga ko'rinadigan nomi (ro'yxatdan tanlanganda saqlanadi). */
  private selectedName: string | null = null;
  private resolved: { target: FixedTarget; label: string } | null = null;
  private lastError: string | null = null;
  private helper: WindowsRawHelper | null = null;

  constructor(
    target: PrinterTarget,
    opts: { autoPrint?: boolean; font?: 'A' | 'B'; platform?: NodeJS.Platform; mode?: PrintMode; widthDots?: number; raster?: RasterMethod } = {},
  ) {
    this.target = target;
    this.raster = opts.raster ?? 'gsv0';
    this.mode = opts.mode ?? 'auto';
    this.widthDots = opts.widthDots ?? 384;
    this.auto = opts.autoPrint ?? true;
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

  get autoPrint(): boolean {
    return this.auto;
  }

  /** Chek qatori kengligi (belgi): A shriftda 58 mm — 32, 80 mm — 48. Chek matni shu kenglikda tayyorlanadi. */
  get columns(): number {
    return columnsFor(this.widthDots, this.font);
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

  /* ---------------------------------------------------------------- tanlash (printer sozlamalari bo'limi) */

  /**
   * Kassir tanlashi mumkin bo'lgan barcha printerlar: USB chek printerlari (drayversiz), Windowsda o'rnatilgan printerlar
   * va — tanlangan bo'lsa — tarmoq printeri. Hozir tanlangan printer ulanmagan bo'lsa ham ro'yxatda qoladi (kassir nima
   * tanlanganini ko'rishi kerak).
   */
  async list(): Promise<PrinterDevice[]> {
    const found = await this.detect();
    const devices: PrinterDevice[] = [
      ...found.usb.map((u): PrinterDevice => ({ id: `usb:${u.path}`, name: u.name, kind: 'usb', detail: 'USB chek printeri (drayversiz)', receipt: true })),
      ...found.queues.map((q): PrinterDevice => ({
        id: `queue:${q.name}`, name: q.name, kind: 'windows', detail: [q.driver, q.port].filter(Boolean).join(' · '),
        ...(NOT_RECEIPT.test(`${q.name} ${q.driver}`) || /^(PORTPROMPT:|nul:?|FILE:)$/i.test(q.port) ? { receipt: false } : {}),
      })),
    ];
    const id = targetId(this.target);
    if (this.target.kind === 'tcp') devices.push({ id, name: this.selectedName ?? `Tarmoq printeri ${this.target.host}`, kind: 'network', detail: `${this.target.host}:${this.target.port}`, receipt: true });
    else if ((this.target.kind === 'usb' || this.target.kind === 'queue') && !devices.some((d) => d.id === id)) {
      devices.push({ id, name: this.selectedName ?? describeTarget(this.target), kind: this.target.kind === 'usb' ? 'usb' : 'windows', detail: 'Hozir ulanmagan' });
    }
    return devices;
  }

  settings(): PrinterSettings {
    return { printerId: targetId(this.target), printerName: this.selectedName ?? (this.target.kind === 'auto' ? 'Avtomatik' : describeTarget(this.target)), paper: this.widthDots === 576 ? 80 : 58, autoPrint: this.auto };
  }

  /**
   * Sozlamani o'zgartiradi. `checked: false` — bazadan o'qilgan (avval tekshirilgan) qiymat: ro'yxat so'ralmaydi, printer hozir
   * ulanmagan bo'lsa ham tanlov saqlanib qoladi. Interfeysdan kelgan tanlov esa ro'yxat bo'yicha tekshiriladi.
   */
  async configure(patch: PrinterSettingsPatch, checked = true): Promise<PrinterSettings> {
    if (patch.printerId !== undefined && patch.printerId !== targetId(this.target)) {
      const devices = checked ? await this.list() : [];
      if (checked) {
        const problem = checkPrinterChoice(patch.printerId, devices, true);
        if (problem) throw new PrinterChoiceError(problem);
      }
      const next = parsePrinterSetting(patch.printerId);
      if (next.kind === 'file' && checked) throw new PrinterChoiceError("Bu printer turini ekrandan tanlab bo'lmaydi");
      this.target = next;
      this.resolved = next.kind === 'auto' ? null : { target: next, label: describeTarget(next) };
      this.selectedName = patch.printerName?.trim() || devices.find((d) => d.id === patch.printerId)?.name || null;
      this.lastError = null;
    } else if (patch.printerName !== undefined && patch.printerName.trim()) {
      this.selectedName = patch.printerName.trim();
    }
    if (patch.paper !== undefined) this.widthDots = paperDots(patch.paper);
    if (patch.autoPrint !== undefined) this.auto = patch.autoPrint;
    return this.settings();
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
      const label = this.target.kind === 'auto' ? r?.label : (this.selectedName ?? r?.label);
      return { configured: Boolean(r) && this.target.kind !== 'none', autoPrint: this.auto, description: label ?? 'Chek printeri topilmadi', lastError: this.lastError };
    } catch (err) {
      return { configured: false, autoPrint: this.auto, description: 'Chek printeri topilmadi', lastError: err instanceof Error ? err.message : String(err) };
    }
  }

  async print(text: string): Promise<PrintResult> {
    if (this.target.kind === 'none') return { ok: false, error: 'Chek printeri tanlanmagan (chop etish o\'chirilgan)' };
    try {
      const data = await encodeReceipt(text, { font: this.font, mode: this.mode, widthDots: this.widthDots, raster: this.raster, ...(this.platform === 'win32' ? { render: this.render } : {}) });
      const r = await this.ensureResolved();
      if (!r) {
        throw new Error('Chek printeri topilmadi: USB kabel va printer quvvatini tekshiring');
      }
      try {
        await this.send(r.target, data);
      } catch (err) {
        // Belgilangan printer ishlamasa chek BOSHQA printerga yuborilmaydi (printing.ts). Faqat hech narsa belgilanmagan
        // (auto) holatda bir marta qayta qidiriladi: USB qayta ulanganda qurilma yo'li o'zgarishi mumkin.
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

  /** Kirill matnni Windows shrifti bilan rasmga chizadi (print-raw.ps1, RENDER). */
  private readonly render: TextRenderer = async (body, widthDots, cols) => {
    const reply = await this.winHelper().request(`RENDER ${widthDots} ${cols} ${Buffer.from(body, 'utf8').toString('base64')}`);
    const m = /^OK (\d+) (\d+) (\S+)$/.exec(reply);
    if (!m) throw new Error(reply.replace(/^ERR\s*/, '') || 'rasm chizilmadi');
    return { widthBytes: Number(m[1]), height: Number(m[2]), bits: Buffer.from(m[3]!, 'base64') };
  };

  private async send(target: FixedTarget, parts: Buffer[]): Promise<void> {
    if (target.kind === 'none') throw new Error('Chek printeri o\'chirilgan');
    if (target.kind === 'file') {
      appendFileSync(target.path, Buffer.concat(parts));
      return;
    }
    if (target.kind === 'tcp') return sendTcp(target.host, target.port, parts);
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

/** Interfeysdan kelgan printer tanlovi qabul qilinmadi (yo'llar buni 422 qilib qaytaradi). */
export class PrinterChoiceError extends Error {}

/** Tarmoq printeri (odatda 9100-port, "RAW/JetDirect"): baytlar to'g'ridan-to'g'ri TCP orqali yuboriladi. */
function sendTcp(host: string, port: number, parts: Buffer[]): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const socket = connect({ host, port });
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      socket.destroy();
      if (err) reject(new Error(`Tarmoq printeri ${host}:${port} — ${err.message}`));
      else resolve();
    };
    socket.setTimeout(8000, () => finish(new Error('javob bermadi (manzil va tarmoqni tekshiring)')));
    // Tizim xatosi (ECONNREFUSED, EHOSTUNREACH...) kassirga tushunarsiz — nima tekshirish kerakligi aytiladi.
    socket.once('error', () => finish(new Error("ulanib bo'lmadi (printer yoqilganini, manzil va portni tekshiring)")));
    socket.once('connect', async () => {
      try {
        for (const [i, chunk] of parts.entries()) {
          if (i > 0) await new Promise((r) => setTimeout(r, BAND_PAUSE_MS));
          await new Promise<void>((ok, bad) => socket.write(chunk, (e) => (e ? bad(e) : ok())));
        }
        socket.end(() => finish());
      } catch (e) {
        finish(e as Error);
      }
    });
  });
}

function describeTarget(t: FixedTarget): string {
  if (t.kind === 'none') return 'Chop etish o\'chirilgan';
  if (t.kind === 'usb') return `USB printer (${t.path.split('#')[1] ?? t.path})`;
  if (t.kind === 'queue') return `Windows printeri: ${t.name}`;
  if (t.kind === 'tcp') return `Tarmoq printeri ${t.host}:${t.port}`;
  return `Fayl: ${t.path}`;
}
