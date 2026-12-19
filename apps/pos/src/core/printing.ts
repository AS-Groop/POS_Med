/**
 * Chek printerini tanlash: kompyuter (printer.ts) va Android (../android/printer.ts) uchun umumiy turlar va tekshiruvlar.
 *
 * Qoida (Aziz talabi, 2026-12-19): kassada printer sozlash bo'limi bor; u yerda barcha mavjud printerlar ko'rinadi,
 * kassir bittasini belgilaydi va cheklar FAQAT shu printerdan chiqadi. Belgilangan printer ishlamasa, chek boshqa
 * printerga o'zicha ketmaydi — xato ko'rsatiladi (chek ofis printeriga yoki begona qurilmaga chiqib ketmasligi kerak).
 *
 * Printer identifikatori (`printerId`) — satr:
 *   auto                 — faqat kompyuterda: ulangan USB chek printerini o'zi topadi (hech narsa belgilanmagan holat)
 *   none                 — chop etilmaydi
 *   usb:<qurilma>        — USB printer (Windowsda qurilma yo'li; Android'da `usb:<vid>:<pid>`)
 *   queue:<nom>          — Windowsda o'rnatilgan printer (RAW)
 *   bt:<MAC>             — Android: juftlangan Bluetooth printer
 *   tcp:<manzil>:<port>  — tarmoq printeri (odatda 9100-port), faqat ichki tarmoqdagi manzil
 */

export type PrinterKind = 'usb' | 'windows' | 'bluetooth' | 'network';

export interface PrinterDevice {
  id: string;
  name: string;
  kind: PrinterKind;
  /** Qo'shimcha ma'lumot: drayver, port, MAC, manzil. */
  detail?: string;
  /** `false` — chek printeri emasligi deyarli aniq (PDF, faks, ofis printeri navbati): ro'yxatda ogohlantirish bilan ko'rsatiladi. */
  receipt?: boolean;
}

export interface PrinterSettings {
  printerId: string;
  /** Kassirga ko'rsatiladigan nom (tanlangan paytdagi). */
  printerName: string;
  /** Qog'oz kengligi, mm. */
  paper: 58 | 80;
  /** Chek urilganda o'zi chiqsinmi. */
  autoPrint: boolean;
}

export type PrinterSettingsPatch = Partial<PrinterSettings>;

/** Kassa bazasidagi (meta) sozlama kaliti. Xavfsizlikka ta'sir qilmaydi — muhrlanmaydi. */
export const PRINTER_META = 'printer_settings';

export const paperDots = (paper: 58 | 80): number => (paper === 80 ? 576 : 384);

/** Ichki tarmoq manzili (printer internetda bo'lmaydi; tashqi manzilga bayt yuborilmaydi). */
export function isLanHost(host: string): boolean {
  if (host === 'localhost') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return false;
  const [a, b] = [p[0]!, p[1]!];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}

/** `tcp:192.168.1.50:9100` → manzil va port; noto'g'ri yoki ichki tarmoqdan tashqari bo'lsa null. */
export function parseTcpId(id: string): { host: string; port: number } | null {
  const m = /^tcp:([A-Za-z0-9.-]{1,60}):(\d{1,5})$/.exec(id);
  if (!m) return null;
  const port = Number(m[2]);
  if (port < 1 || port > 65535 || !isLanHost(m[1]!)) return null;
  return { host: m[1]!, port };
}

/**
 * Interfeysdan kelgan tanlovni tekshiradi: faqat ro'yxatdagi printer, ichki tarmoqdagi `tcp:` manzil, `none` yoki
 * (ruxsat bo'lsa) `auto`. `file:` kabi boshqa ko'rinishlar interfeysdan qabul qilinmaydi (faqat muhit o'zgaruvchisi orqali).
 */
export function checkPrinterChoice(id: string, devices: PrinterDevice[], allowAuto: boolean): string | null {
  if (id === 'none') return null;
  if (id === 'auto') return allowAuto ? null : "Bu qurilmada printer o'zi tanlanmaydi — ro'yxatdan belgilang";
  if (id.startsWith('tcp:')) return parseTcpId(id) ? null : "Tarmoq printeri manzili noto'g'ri: ichki tarmoqdagi IP manzil va port kerak (masalan 192.168.1.50, port 9100)";
  return devices.some((d) => d.id === id) ? null : "Bu printer hozir ro'yxatda yo'q: ulanganini tekshirib, ro'yxatni yangilang";
}

/** Bazadan o'qilgan sozlamani xavfsiz tahlil qiladi (buzilgan yozuv kassani to'xtatmasin). */
export function readPrinterSettings(raw: string | null): PrinterSettingsPatch | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const out: PrinterSettingsPatch = {};
    if (typeof v.printerId === 'string' && v.printerId.length <= 400) out.printerId = v.printerId;
    if (typeof v.printerName === 'string') out.printerName = v.printerName.slice(0, 200);
    if (v.paper === 58 || v.paper === 80) out.paper = v.paper;
    if (typeof v.autoPrint === 'boolean') out.autoPrint = v.autoPrint;
    return out;
  } catch {
    return null;
  }
}

export const KIND_LABEL: Record<PrinterKind, string> = { usb: 'USB', windows: 'Windows printeri', bluetooth: 'Bluetooth', network: 'Tarmoq' };
