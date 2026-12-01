/**
 * Jadval fayllarini o'qish va yozish — tashqi kutubxonasiz (prays-list va buyurtma fayli uchun yetarli qism).
 *
 * O'qiladi: .xlsx (Office Open XML: ZIP ichidagi XML), .csv (UTF-8 yoki Windows-1251, ajratuvchi «;», «,» yoki tab).
 * Eski .xls (ikkilik BIFF) O'QILMAYDI — Excel'da «.xlsx» qilib saqlash so'raladi.
 * Yoziladi: .xlsx (bitta varaq, matn va sonlar) — buyurtmani distribyutorga fayl qilib yuborish uchun.
 *
 * Xavfsizlik: fayl hajmi, ochilgan hajm (ZIP-bomba), qator va ustunlar soni cheklangan; formulalar HISOBLANMAYDI
 * (faqat Excel saqlagan oxirgi qiymat olinadi); makros va tashqi havolalar e'tiborsiz qoldiriladi.
 */
import { crc32, inflateRawSync } from 'node:zlib';

export class SpreadsheetError extends Error {}

export const SHEET_LIMITS = {
  fileBytes: 10 * 1024 * 1024,
  entryBytes: 80 * 1024 * 1024,
  rows: 50_000,
  cols: 60,
  cellChars: 500,
};

/* ------------------------------------------------------------------ ZIP */

interface ZipEntry { name: string; method: number; compressedSize: number; size: number; offset: number }

function zipEntries(buf: Buffer): Map<string, ZipEntry> {
  // End of central directory: oxirgi 64 KB ichida.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new SpreadsheetError('Fayl buzilgan: ZIP tuzilmasi topilmadi');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count > 2000) throw new SpreadsheetError('Fayl ichida juda ko\'p qism bor');
  const out = new Map<string, ZipEntry>();
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new SpreadsheetError('Fayl buzilgan: ZIP katalogi noto\'g\'ri');
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    out.set(name, { name, method, compressedSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function zipRead(buf: Buffer, entry: ZipEntry): Buffer {
  if (entry.size > SHEET_LIMITS.entryBytes) throw new SpreadsheetError('Fayl ochilganda juda katta (cheklov 80 MB)');
  const p = entry.offset;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== 0x04034b50) throw new SpreadsheetError('Fayl buzilgan: ZIP yozuvi noto\'g\'ri');
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method !== 8) throw new SpreadsheetError('Fayl siqish usuli qo\'llab-quvvatlanmaydi');
  try {
    // maxOutputLength — e'lon qilingan hajmga ishonmasdan ZIP-bombaga qarshi.
    return inflateRawSync(data, { maxOutputLength: SHEET_LIMITS.entryBytes });
  } catch {
    throw new SpreadsheetError('Fayl buzilgan yoki ochilganda juda katta');
  }
}

/* ------------------------------------------------------------------ XML yordamchilari */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[e] ?? '';
  });
}
/** <si> yoki <is> ichidagi barcha <t> matnlari (boy matn bo'laklari bilan). */
const textRuns = (xml: string): string => unescapeXml([...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(''));
const attr = (tag: string, name: string): string | null => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null;

/** "BC12" → 54 (0 dan). */
function columnIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? '';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const clip = (s: string) => (s.length > SHEET_LIMITS.cellChars ? s.slice(0, SHEET_LIMITS.cellChars) : s).trim();

function readXlsx(buf: Buffer): string[][] {
  const entries = zipEntries(buf);
  const get = (name: string) => {
    const e = entries.get(name);
    return e ? zipRead(buf, e).toString('utf8') : null;
  };
  const workbook = get('xl/workbook.xml');
  if (!workbook) throw new SpreadsheetError('Bu Excel (.xlsx) fayli emas');
  // Birinchi varaq (yashirin bo'lmagan).
  const sheets = [...workbook.matchAll(/<(?:\w+:)?sheet\s[^>]*\/?>/g)].map((m) => m[0]).filter((t) => attr(t, 'state') !== 'hidden');
  const rid = sheets[0] ? attr(sheets[0], 'r:id') : null;
  let target = 'xl/worksheets/sheet1.xml';
  const rels = get('xl/_rels/workbook.xml.rels');
  if (rid && rels) {
    const rel = [...rels.matchAll(/<Relationship\s[^>]*\/?>/g)].map((m) => m[0]).find((t) => attr(t, 'Id') === rid);
    const t = rel ? attr(rel, 'Target') : null;
    if (t) target = t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`;
  }
  const sheet = get(target);
  if (!sheet) throw new SpreadsheetError('Excel faylida varaq topilmadi');
  const sharedXml = get('xl/sharedStrings.xml');
  const shared = sharedXml ? [...sharedXml.matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textRuns(m[1]!)) : [];

  const rows: string[][] = [];
  for (const rowMatch of sheet.matchAll(/<(?:\w+:)?row\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    if (rows.length >= SHEET_LIMITS.rows) throw new SpreadsheetError(`Faylda ${SHEET_LIMITS.rows} dan ortiq qator bor`);
    const rIdx = Number(attr(rowMatch[1]!, 'r') ?? rows.length + 1) - 1;
    const row: string[] = [];
    let next = 0;
    for (const c of rowMatch[2]!.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = attr(c[1]!, 'r');
      const col = ref ? columnIndex(ref) : next;
      next = col + 1;
      if (col >= SHEET_LIMITS.cols || col < 0) continue;
      const type = attr(c[1]!, 't');
      const inner = c[2] ?? '';
      let value = '';
      if (type === 'inlineStr') value = textRuns(inner);
      else {
        const v = inner.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
        if (v !== undefined) value = type === 's' ? (shared[Number(v)] ?? '') : unescapeXml(v);
      }
      row[col] = clip(value);
    }
    if (rIdx >= 0 && rIdx < SHEET_LIMITS.rows * 2) {
      while (rows.length < rIdx) rows.push([]);
      rows.push(Array.from(row, (v) => v ?? ''));
    }
  }
  return rows;
}

/* ------------------------------------------------------------------ CSV */

function decodeText(buf: Buffer): string {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  // UTF-8 xato belgisi ko'p bo'lsa — Windows-1251 (1C va eski Excel CSV eksporti).
  const bad = (utf8.match(/�/g) ?? []).length;
  return bad > 3 ? new TextDecoder('windows-1251').decode(buf) : utf8;
}

function readCsv(text: string): string[][] {
  const firstLines = text.split(/\r?\n/, 5).join('\n');
  const delim = [';', '\t', ','].map((d) => ({ d, n: firstLines.split(d).length })).sort((a, b) => b.n - a.n)[0]!.d;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(clip(cell));
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(clip(cell));
      rows.push(row.slice(0, SHEET_LIMITS.cols));
      if (rows.length > SHEET_LIMITS.rows) throw new SpreadsheetError(`Faylda ${SHEET_LIMITS.rows} dan ortiq qator bor`);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(clip(cell));
    rows.push(row.slice(0, SHEET_LIMITS.cols));
  }
  return rows;
}

/** Fayl mazmuni bo'yicha (kengaytmaga ishonmasdan) jadvalni o'qiydi. */
export function readSpreadsheet(buf: Buffer): string[][] {
  if (buf.length === 0) throw new SpreadsheetError('Fayl bo\'sh');
  if (buf.length > SHEET_LIMITS.fileBytes) throw new SpreadsheetError('Fayl juda katta (cheklov 10 MB)');
  if (buf[0] === 0x50 && buf[1] === 0x4b) return readXlsx(buf);
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) {
    throw new SpreadsheetError('Eski Excel formati (.xls) o\'qilmaydi: faylni Excel\'da «.xlsx» yoki «CSV» qilib saqlang');
  }
  if (buf.subarray(0, 8).includes(0)) throw new SpreadsheetError('Fayl turi tanilmadi: .xlsx yoki .csv kerak');
  return readCsv(decodeText(buf));
}

/* ------------------------------------------------------------------ .xlsx yozish */

const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

function zipStore(files: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 nomlar
    local.writeUInt16LE(0, 8); // saqlash (siqishsiz)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(f.data.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, f.data);
    centrals.push(central, name);
    offset += 30 + name.length + f.data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/** Bitta varaqli .xlsx: satrlar matn, sonlar son bo'lib yoziladi. Ustun kengliklari berilishi mumkin. */
export function writeXlsx(rows: (string | number | null)[][], opts: { sheetName?: string; widths?: number[] } = {}): Buffer {
  const sheetName = escapeXml((opts.sheetName ?? 'Buyurtma').slice(0, 31));
  const cols = opts.widths?.length ? `<cols>${opts.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const body = rows
    .map((row, r) => `<row r="${r + 1}">${row
      .map((v, c) => {
        if (v === null || v === '') return '';
        const ref = `${colName(c)}${r + 1}`;
        return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(v))}</t></is></c>`;
      })
      .join('')}</row>`)
    .join('');
  const x = (s: string) => Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`, 'utf8');
  return zipStore([
    { name: '[Content_Types].xml', data: x('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>') },
    { name: '_rels/.rels', data: x('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    { name: 'xl/workbook.xml', data: x(`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: x('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>') },
    { name: 'xl/worksheets/sheet1.xml', data: x(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${body}</sheetData></worksheet>`) },
  ]);
}
