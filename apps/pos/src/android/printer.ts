/**
 * Android'da chek printeri. Kodlash kompyuterdagi bilan AYNAN bitta (`../core/escpos.ts`); bu yerda faqat tanlov va
 * baytlarni Java qobig'iga topshirish. Qobiq (KassaPrinter.java) uch xil printerni biladi:
 *   bt:<MAC>          — telefon sozlamalarida JUFTLANGAN Bluetooth printer (SPP)
 *   usb:<vid>:<pid>   — OTG/USB orqali ulangan printer (USB printer sinfi)
 *   tcp:<ip>:<port>   — ichki tarmoqdagi printer (odatda 9100-port)
 * Android'da "o'zi topish" yo'q: kassir «Printer sozlamalari» da bittasini belgilaydi, cheklar faqat shundan chiqadi.
 */
import { BAND_PAUSE_MS, type TextRenderer, columnsFor, encodeReceipt } from '../core/escpos.ts';
import type { PrintResult, PrinterStatus } from '../core/printer.ts';
import { type PrinterDevice, type PrinterSettings, type PrinterSettingsPatch, checkPrinterChoice, paperDots, parseTcpId } from '../core/printing.ts';
import type { LocalPrinter } from '../core/routes.ts';
import type { KassaNative } from './native.ts';

const waiting = new Map<number, (error: string) => void>();
let nextId = 1;

/** Java chop etishni tugatgach `__kassaPrint(id)` ni chaqiradi; natija `printTake` dan olinadi (bo'sh satr — muvaffaqiyat). */
export function installPrintCallback(native: () => KassaNative): void {
  (globalThis as { __kassaPrint?: (id: number) => void }).__kassaPrint = (id) => {
    const error = native().printTake(id);
    const done = waiting.get(id);
    waiting.delete(id);
    done?.(error);
  };
}

interface NativeList { devices?: PrinterDevice[]; note?: string }

export class AndroidPrinter implements LocalPrinter {
  private printerId = 'none';
  private printerName = '';
  private paper: 58 | 80 = 58;
  private auto = true;
  private lastError: string | null = null;
  /** Oxirgi ro'yxatdagi izoh (masalan "Bluetooth o'chiq") — interfeysga xato sifatida ko'rsatiladi. */
  private note: string | null = null;

  constructor(private readonly native: () => KassaNative) {}

  /** Eski qobiq (printer imkoniyatisiz yig'ilgan) bilan ham yadro ishlayveradi. */
  private get supported(): boolean {
    return typeof this.native().printers === 'function';
  }

  get autoPrint(): boolean {
    return this.auto && this.printerId !== 'none';
  }

  get columns(): number {
    return columnsFor(paperDots(this.paper), 'A');
  }

  async list(): Promise<PrinterDevice[]> {
    if (!this.supported) throw new Error("Ilovaning bu yig'masida chop etish yo'q — ilovani yangilang");
    const raw = JSON.parse(this.native().printers()) as NativeList;
    const devices = (raw.devices ?? []).filter((d) => typeof d.id === 'string' && typeof d.name === 'string');
    this.note = raw.note ?? null;
    const tcp = parseTcpId(this.printerId);
    if (tcp) devices.push({ id: this.printerId, name: this.printerName || `Tarmoq printeri ${tcp.host}`, kind: 'network', detail: `${tcp.host}:${tcp.port}`, receipt: true });
    else if (this.printerId !== 'none' && !devices.some((d) => d.id === this.printerId)) {
      devices.push({ id: this.printerId, name: this.printerName || this.printerId, kind: this.printerId.startsWith('bt:') ? 'bluetooth' : 'usb', detail: 'Hozir ulanmagan' });
    }
    if (this.note && devices.length === 0) throw new Error(this.note);
    return devices;
  }

  settings(): PrinterSettings {
    return { printerId: this.printerId, printerName: this.printerId === 'none' ? 'Tanlanmagan' : this.printerName || this.printerId, paper: this.paper, autoPrint: this.auto };
  }

  async configure(patch: PrinterSettingsPatch, checked = true): Promise<PrinterSettings> {
    if (patch.printerId !== undefined && patch.printerId !== this.printerId) {
      let devices: PrinterDevice[] = [];
      if (checked) {
        try {
          devices = await this.list();
        } catch {
          devices = [];
        }
        const problem = checkPrinterChoice(patch.printerId, devices, false);
        if (problem) throw new Error(problem);
      } else if (!/^(none|bt:|usb:|tcp:)/.test(patch.printerId)) {
        // Kompyuterdan ko'chirilgan yoki buzilgan yozuv: bu qurilmada bunday printer bo'lmaydi.
        throw new Error("Saqlangan printer bu qurilmaga mos emas");
      }
      this.printerId = patch.printerId;
      this.printerName = patch.printerName?.trim() || devices.find((d) => d.id === patch.printerId)?.name || '';
      this.lastError = null;
    } else if (patch.printerName?.trim()) {
      this.printerName = patch.printerName.trim();
    }
    if (patch.paper !== undefined) this.paper = patch.paper;
    if (patch.autoPrint !== undefined) this.auto = patch.autoPrint;
    return this.settings();
  }

  async status(): Promise<PrinterStatus> {
    const chosen = this.printerId !== 'none';
    return { configured: chosen && this.supported, autoPrint: this.autoPrint, description: chosen ? this.printerName || this.printerId : 'Chek printeri tanlanmagan', lastError: this.lastError };
  }

  /** Kirill matnni telefonning o'z shrifti bilan rasmga chizadi (Canvas). */
  private readonly render: TextRenderer = async (body, widthDots, cols) => {
    const reply = this.native().renderText(body, widthDots, cols);
    const m = /^(\d+) (\d+) (\S+)$/.exec(reply);
    if (!m) return null;
    return { widthBytes: Number(m[1]), height: Number(m[2]), bits: Buffer.from(m[3]!, 'base64') };
  };

  async print(text: string): Promise<PrintResult> {
    if (this.printerId === 'none') return { ok: false, error: "Chek printeri tanlanmagan: «Kassa → Printer sozlamalari» da printerni belgilang" };
    if (!this.supported) return { ok: false, error: "Ilovaning bu yig'masida chop etish yo'q — ilovani yangilang" };
    try {
      const parts = await encodeReceipt(text, { font: 'A', mode: 'auto', widthDots: paperDots(this.paper), render: this.render });
      const id = nextId++;
      const error = await new Promise<string>((resolve) => {
        waiting.set(id, resolve);
        // Butun chek BITTA ulanishda ketadi (Bluetooth har safar qayta ulanmasin); bo'laklar orasidagi tanaffusni qobiq qiladi.
        this.native().printStart(id, this.printerId, JSON.stringify(parts.map((p) => p.toString('base64'))), BAND_PAUSE_MS);
      });
      if (error) throw new Error(error);
      this.lastError = null;
      return { ok: true };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return { ok: false, error: this.lastError };
    }
  }
}
