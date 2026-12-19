/**
 * ESC/POS kodlash: chek matni → printer baytlari. Sof kod (faqat `Buffer`) — kompyuterda ham (printer.ts), Android'da ham
 * (../android/printer.ts) AYNAN shu ishlatiladi; baytlarni printerga yetkazish esa har platformaning o'z ishi.
 */

/** `auto` — kirill bo'lsa rasm, bo'lmasa tez matn; `text` — doim matn (kirill lotinga o'giriladi); `image` — doim rasm. */
export type PrintMode = 'auto' | 'text' | 'image';
/** 30 mm 203 dpi (8 nuqta/mm) printerda — QR-kodning eng kichik tomoni (943-son qaror, 1-ilova 7-band: kamida 30×30 mm). */
export const QR_MIN_DOTS = 240;
/** Chekdagi QR qatori belgisi (receipt.ts dagi `QR_MARK` bilan bir xil). */
const QR_MARK = '[QR] ';
/** Rasm bo'laklari orasidagi tanaffus: printer bir bo'lakni (24 nuqta qatori, ~3 mm) bosib ulgurishi uchun. */
export const BAND_PAUSE_MS = 40;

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

/** Matnni bir bitli rasmga chizuvchi (platformaga xos: Windowsda GDI, Android'da Canvas). `null` — chizib bo'lmadi. */
export type TextRenderer = (text: string, widthDots: number, cols: number) => Promise<{ widthBytes: number; height: number; bits: Buffer } | null>;

export interface ReceiptEncodeOptions {
  font: 'A' | 'B';
  mode: PrintMode;
  /** Qog'oz kengligi, nuqta: 58 mm — 384, 80 mm — 576. */
  widthDots: number;
  raster?: RasterMethod;
  render?: TextRenderer;
}

/** Chek qatori kengligi (belgi): A shriftda 58 mm — 32, 80 mm — 48. */
export const columnsFor = (widthDots: number, font: 'A' | 'B' = 'A'): number => Math.floor(widthDots / (font === 'A' ? 12 : 9));

/**
 * Butun chekni baytlarga aylantiradi — natija BO'LAKLAR (har biri printerga alohida yoziladi, orasida `BAND_PAUSE_MS`).
 * Matnda kirill (yoki ASCII da yo'q boshqa belgi) bo'lsa va chizuvchi berilgan bo'lsa, chek rasmga chizilib yuboriladi —
 * printerning kod sahifasiga bog'liq emas. Rasm chizib bo'lmasa, lotinga o'girilgan matn chop etiladi: chek baribir chiqishi kerak.
 * Fiskal chekdagi QR qatori printerning o'z QR buyrug'i bilan kamida 30×30 mm qilib chiziladi.
 */
export async function encodeReceipt(text: string, o: ReceiptEncodeOptions): Promise<Buffer[]> {
  const segments = splitQrSegments(text);
  const image = o.mode === 'image' || (o.mode === 'auto' && needsImage(text));
  const out: Buffer[] = [];
  for (const [i, seg] of segments.entries()) {
    const last = i === segments.length - 1;
    if (seg.kind === 'qr') {
      out.push(encodeEscPosQr(seg.data, o.widthDots));
      if (last) out.push(Buffer.from([ESC, 0x64, 4, GS, 0x56, 0x01]));
      continue;
    }
    const end = { feedLines: last ? 4 : 0, cut: last };
    let parts: Buffer[] | null = null;
    if (image && o.render) {
      try {
        const cols = columnsFor(o.widthDots, o.font);
        const img = await o.render(wrapLines(softAscii(seg.text), cols), o.widthDots, cols);
        if (img) parts = encodeEscPosRaster(img.bits, img.widthBytes, img.height, { method: o.raster ?? 'gsv0', ...end });
      } catch (err) {
        console.error("Chekni rasm qilib bo'lmadi, lotin matnda chop etiladi:", err instanceof Error ? err.message : err);
      }
    }
    out.push(...(parts ?? [encodeEscPos(seg.text, { font: o.font, ...end })]));
  }
  return out;
}
