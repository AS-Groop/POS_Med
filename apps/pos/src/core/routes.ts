/**
 * Lokal API yo'llari: kassir interfeysi yadroga nima so'ray oladi. Transportga bog'liq emas — kompyuterda Fastify (`http.ts`),
 * Android ilovasida WebView ko'prigi (`../android/core.ts`) AYNAN shu yo'llarni ishlatadi.
 */
import { SaleError } from '@pos-med/domain';
import { z } from 'zod';
import { type Cart, type PosEngine, PosError } from './engine.ts';
import type { PrintResult, PrinterStatus } from './printer.ts';
import { PRINTER_META, type PrinterDevice, type PrinterSettings, type PrinterSettingsPatch, readPrinterSettings } from './printing.ts';
import { RECEIPT_WIDTH_58, type ReceiptProductInfo, renderReceipt, renderShiftReport } from './receipt.ts';
import type { Store } from './store.ts';

/** Kassir kirmasdan (yoki ekran qulflanganda) ham ishlaydigan yo'llar; qolgan hammasi kassirni talab qiladi. */
export const WITHOUT_CASHIER = new Set(['/api/bootstrap', '/api/status', '/api/activate', '/api/sync', '/api/login', '/api/logout', '/api/activity']);

const zMoney = z.number().int().nonnegative().max(9e15);
const zPrescription = z.object({ kind: z.enum(['electronic', 'paper']), number: z.string().trim().min(1).max(80), verified: z.boolean().default(false), doctor: z.string().max(200).optional() });
const zCart = z.object({
  lines: z.array(z.object({ productId: z.string().uuid(), batchId: z.string().uuid().optional(), units: z.number().int().positive(), discount: zMoney.optional(), markingCodes: z.array(z.string().max(400)).max(500).optional(), prescription: zPrescription.nullable().optional() })).max(500),
  receiptDiscount: zMoney.optional(),
});
const zPayment = z.object({ method: z.enum(['cash', 'card', 'qr']), amount: zMoney.positive(), cardType: z.enum(['personal', 'corporate', 'social']).optional(), rrn: z.string().trim().max(40).optional(), socialCardMasked: z.string().max(20).optional() });
const zCorrection = z.object({ reason: z.enum(['no_register', 'violation']), basis: z.string().trim().min(3).max(200), settledOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

export interface LocalRequest { body?: unknown; query?: unknown; params?: unknown }
type Handler = (req: LocalRequest) => Promise<unknown>;
export interface LocalRouter {
  get(path: string, handler: Handler): unknown;
  post(path: string, handler: Handler): unknown;
}
/** Chek printerining yo'llarga kerakli qismi: kompyuterda `ReceiptPrinter`, Android'da `AndroidPrinter`. */
export interface LocalPrinter {
  readonly autoPrint: boolean;
  readonly columns: number;
  print(text: string): Promise<PrintResult>;
  status(): Promise<PrinterStatus>;
  /** Kassir tanlashi mumkin bo'lgan barcha printerlar. */
  list(): Promise<PrinterDevice[]>;
  settings(): PrinterSettings;
  /** `checked: false` — bazadan o'qilgan qiymat (ro'yxat bo'yicha qayta tekshirilmaydi). Noto'g'ri tanlovda xato tashlaydi. */
  configure(patch: PrinterSettingsPatch, checked?: boolean): Promise<PrinterSettings>;
}

/**
 * Kassa ishga tushganda saqlangan printer tanlovini qo'llaydi (muhit o'zgaruvchilaridan ustun). Yozuv buzilgan yoki printer turi
 * bu qurilmada yo'q bo'lsa, kassa to'xtamaydi — boshlang'ich holat qoladi va kassir printerni qayta tanlaydi.
 */
export async function restorePrinterSettings(printer: LocalPrinter, store: Store): Promise<void> {
  const saved = readPrinterSettings(store.getMeta(PRINTER_META));
  if (!saved) return;
  try {
    await printer.configure(saved, false);
  } catch (err) {
    console.error("Saqlangan printer sozlamasini qo'llab bo'lmadi:", err instanceof Error ? err.message : err);
  }
}
export interface LocalRouteOptions {
  engine: PosEngine;
  store: Store;
  printer?: LocalPrinter;
  /** Interfeysga qaysi printer turlari borligini aytish uchun. */
  platform?: 'windows' | 'android';
  saveScannerDiag?: (line: string) => void;
}

/** Xatoning interfeysga qaytadigan ko'rinishi: HTTP holati va `{ error }`. */
export function localError(err: Error & { statusCode?: number }): { status: number; body: { error: { code: string; message: string; details?: unknown } } } {
  const out = (status: number, code: string, message: string, details?: unknown) => ({ status, body: { error: details === undefined ? { code, message } : { code, message, details } } });
  if (err instanceof PosError) return out(err.code === 'UNAUTHENTICATED' ? 401 : 422, err.code, err.message, err.details);
  if (err instanceof SaleError) return out(422, err.code, err.message);
  if (err instanceof z.ZodError) return out(400, 'VALIDATION', `${err.issues[0]?.path.join('.')}: ${err.issues[0]?.message}`);
  if (err.statusCode && err.statusCode < 500) return out(err.statusCode, 'BAD_REQUEST', err.message);
  console.error(err);
  return out(500, 'INTERNAL', 'Ichki xato');
}

export function registerLocalRoutes(app: LocalRouter, options: LocalRouteOptions): void {
  const { engine, store } = options;

  app.get('/api/status', async () => engine.status());
  app.post('/api/activate', async (req) => {
    const body = z.object({ serverUrl: z.string().url(), code: z.string().trim().min(8).max(8) }).parse(req.body);
    await engine.activate(body.serverUrl, body.code.toUpperCase());
    return engine.status();
  });
  app.post('/api/sync', async () => engine.sync());
  // Tugun manzilini almashtirish (kabel → Wi-Fi, tugun ko'chgan): kassir kirgan bo'lishi shart; yangi manzil token bilan tekshiriladi.
  app.post('/api/server', async (req) => {
    await engine.changeServer(z.object({ serverUrl: z.string().trim().min(8).max(200) }).parse(req.body).serverUrl);
    return engine.status();
  });
  app.post('/api/login', async (req) => {
    const body = z.object({ login: z.string().min(1).max(60), password: z.string().min(1).max(200) }).parse(req.body);
    return engine.login(body.login, body.password);
  });
  app.post('/api/logout', async () => {
    engine.logout();
    return { ok: true };
  });

  // Interfeys kassir harakatini (klaviatura, sichqoncha, sensor) bildiradi — harakatsizlik qulfi shunga qarab hisoblanadi.
  app.post('/api/activity', async () => {
    engine.activity();
    return { ok: true };
  });

  // 943-son qaror, 1-ilova 29-band: kassa har kuni ish boshlanishidan oldin texnik holati, sana va vaqt to'g'riligi
  // bo'yicha tekshiriladi — kassir smena ochishda kassa vaqtini ko'rib tasdiqlaydi (`timeConfirmed`).
  app.post('/api/shift/open', async (req) => {
    const body = z.object({ openingCash: zMoney, timeConfirmed: z.literal(true, { message: "kassa sanasi va vaqti to'g'riligini tasdiqlang" }) }).parse(req.body);
    return engine.openShiftWithFiscal(body.openingCash);
  });
  app.post('/api/shift/close', async (req) => {
    const report = await engine.closeShiftWithZ(z.object({ countedCash: zMoney }).parse(req.body).countedCash);
    void engine.sync();
    // Yakuniy hisobot ham chek kabi avtomatik chiqadi; chop etish xatosi smenani yopishni bekor qilmaydi.
    return { ...report, print: await autoPrint(renderShiftReport(report, engine.config!, columns())) };
  });
  app.get('/api/shift/report', async (req) => engine.shiftReport(z.object({ shiftId: z.string().uuid().optional() }).parse(req.query).shiftId));
  app.post('/api/shift/report/print', async (req) => {
    const body = z.object({ shiftId: z.string().uuid().optional() }).parse(req.body ?? {});
    return printText(renderShiftReport(engine.shiftReport(body.shiftId), engine.config!, columns()));
  });
  app.get('/api/shifts', async () => ({ items: engine.listShifts() }));
  app.get('/api/cash', async (req) => ({ items: engine.cashOps(z.object({ shiftId: z.string().uuid().optional() }).parse(req.query).shiftId) }));
  app.post('/api/cash', async (req) => {
    const body = z.object({ direction: z.enum(['in', 'out']), amount: zMoney.positive(), reason: z.string().trim().min(1).max(300) }).parse(req.body);
    engine.cashOperation(body.direction, body.amount, body.reason);
    return { ok: true };
  });

  app.post('/api/defectura', async (req) => engine.recordDefectura(z.object({
    productId: z.string().uuid().nullable().optional(), mxikCode: z.string().regex(/^\d{17}$/).nullable().optional(), name: z.string().trim().min(1).max(300),
  }).parse(req.body)));
  app.get('/api/search', async (req) => ({ items: engine.search(z.object({ q: z.string().max(100) }).parse(req.query).q) }));
  app.get('/api/reference', async (req) => ({ items: await engine.referenceSearch(z.object({ q: z.string().max(100) }).parse(req.query).q) }));
  app.get('/api/catalog', async (req) => {
    const q = z.object({ offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(60) }).parse(req.query);
    return engine.catalog(q.offset, q.limit);
  });
  app.get('/api/analogs/:id', async (req) => ({ items: engine.analogs(z.object({ id: z.string().uuid() }).parse(req.params).id) }));
  // Markirovka kodi skanerlanganda Asl Belgisi tekshiruvi ham shu so'rovda (qisqa kutish bilan) bajariladi.
  app.post('/api/scan', async (req) => {
    const result = await engine.scanWithHint(z.object({ input: z.string().min(1).max(500) }).parse(req.body).input);
    if (result.kind !== 'marking' || !result.code) return { ...result, asl: null };
    const check = await engine.aslCheck([result.code.raw]);
    const r = check.results[0];
    return { ...result, asl: check.enabled ? { verdict: r?.verdict ?? 'unknown', message: r?.message ?? '', error: check.error ?? null, mode: engine.aslPolicy().sale } : null };
  });
  app.post('/api/asl-check', async (req) => engine.aslCheck(z.object({ codes: z.array(z.string().min(1).max(400)).min(1).max(200) }).parse(req.body).codes));
  app.post('/api/quote', async (req) => engine.quote(zCart.parse(req.body) as Cart));
  app.post('/api/checkout', async (req) => {
    const body = z.object({ cart: zCart, payments: z.array(zPayment).min(1).max(5), correction: zCorrection.nullable().optional() }).parse(req.body);
    const sale = await engine.checkout(body.cart as Cart, body.payments, { correction: body.correction ?? null });
    void engine.sync();
    const text = receiptText(sale.id);
    return { sale, receiptText: text, print: await autoPrint(text) };
  });

  app.get('/api/sales', async (req) => {
    const q = z
      .object({ scope: z.enum(['shift', 'all']).default('all'), type: z.enum(['sale', 'refund']).optional(), number: z.coerce.number().int().positive().optional(), offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(100) })
      .parse(req.query);
    return engine.listSales(q);
  });
  app.get('/api/sales/:id', async (req) => {
    const id = z.object({ id: z.string().uuid() }).parse(req.params).id;
    return { ...engine.saleDetails(id), receiptText: receiptText(id) };
  });
  app.get('/api/sales/by-number/:number', async (req) => {
    const sale = engine.findSaleByNumber(z.object({ number: z.coerce.number().int().positive() }).parse(req.params).number);
    return { sale, refundable: sale.type === 'sale' ? engine.refundable(sale.id) : [], receiptText: receiptText(sale.id) };
  });
  app.post('/api/refund', async (req) => {
    const body = z
      .object({
        saleId: z.string().uuid(), items: z.array(z.object({ lineId: z.string().uuid(), units: z.number().int().positive() })).min(1), method: z.enum(['cash', 'card', 'qr']),
        cardType: z.enum(['personal', 'corporate', 'social']).optional(), rrn: z.string().trim().max(40).optional(), buyerName: z.string().trim().max(150),
      })
      .parse(req.body);
    const sale = await engine.refund(body.saleId, body.items, body.method, body.cardType, { rrn: body.rrn, buyerName: body.buyerName });
    void engine.sync();
    const text = receiptText(sale.id);
    return { sale, receiptText: text, print: await autoPrint(text) };
  });

  // Skaner sinovi: skaner yuborgan xom tugma hodisalari faylga yoziladi — notanish skaner modelini masofadan tahlil qilish uchun.
  // Bu yerga faqat sinov oynasida ataylab o'qitilgan kod tushadi (parol yoki boshqa kiritmalar emas).
  app.post('/api/diagnostics/scanner', async (req) => {
    const zEvent = z.object({ t: z.number(), type: z.enum(['keydown', 'keyup']), key: z.string().max(20), code: z.string().max(30), shift: z.boolean(), ctrl: z.boolean(), alt: z.boolean() });
    const body = z.object({ events: z.array(zEvent).max(3000), decoded: z.string().max(600).nullable(), userAgent: z.string().max(300).optional() }).parse(req.body);
    options.saveScannerDiag?.(JSON.stringify({ at: new Date().toISOString(), ...body }));
    return { ok: true, saved: Boolean(options.saveScannerDiag) };
  });

  // Chek printeri: holati, sinov cheki va chekni qayta chop etish.
  app.get('/api/printer', async () => (options.printer ? options.printer.status() : { configured: false, autoPrint: false, description: 'Chek printeri sozlanmagan', lastError: null }));
  // Printer sozlamalari bo'limi: barcha mavjud printerlar va kassir belgilagani. Cheklar faqat belgilangan printerdan chiqadi.
  app.get('/api/printers', async () => {
    const printer = requirePrinter();
    let items: PrinterDevice[] = [];
    let error: string | null = null;
    try {
      items = await printer.list();
    } catch (err) {
      error = err instanceof Error ? err.message : 'Printerlar ro\'yxatini olib bo\'lmadi';
    }
    return { items, error, settings: printer.settings(), status: await printer.status(), platform: options.platform ?? 'windows' };
  });
  app.post('/api/printer/settings', async (req) => {
    const printer = requirePrinter();
    const body = z
      .object({ printerId: z.string().trim().min(1).max(400).optional(), printerName: z.string().trim().max(200).optional(), paper: z.union([z.literal(58), z.literal(80)]).optional(), autoPrint: z.boolean().optional() })
      .parse(req.body);
    let settings: PrinterSettings;
    try {
      settings = await printer.configure(body as PrinterSettingsPatch);
    } catch (err) {
      throw new PosError('BAD_PRINTER', err instanceof Error ? err.message : 'Printerni tanlab bo\'lmadi');
    }
    store.setMeta(PRINTER_META, JSON.stringify(settings));
    return { settings, status: await printer.status() };
  });
  app.post('/api/printer/test', async () => printText(testReceiptText()));
  app.post('/api/print', async (req) => {
    const body = z.object({ saleId: z.string().uuid() }).parse(req.body);
    engine.getSale(body.saleId); // yo'q bo'lsa xato beradi
    return printText(receiptText(body.saleId));
  });

  app.get('/api/held', async () => ({ items: engine.listHeld() }));
  app.post('/api/held', async (req) => {
    const body = z.object({ cart: zCart, label: z.string().max(100).default('') }).parse(req.body);
    return engine.hold(body.cart as Cart, body.label);
  });
  app.post('/api/held/:id/resume', async (req) => engine.resumeHeld(z.object({ id: z.string().uuid() }).parse(req.params).id));

  function requirePrinter(): LocalPrinter {
    if (!options.printer) throw new PosError('NO_PRINTER', 'Bu kassada chop etish qo\'llab-quvvatlanmaydi');
    return options.printer;
  }

  async function printText(text: string): Promise<PrintResult> {
    if (!options.printer) return { ok: false, error: 'Chek printeri sozlanmagan' };
    return options.printer.print(text);
  }

  /** Chek urilgandan keyin avtomatik chop etish. Xato sotuvni bekor qilmaydi — natija interfeysga qaytadi. */
  async function autoPrint(text: string): Promise<PrintResult | null> {
    if (!options.printer?.autoPrint) return null;
    return options.printer.print(text);
  }

  /** Chek qatori kengligi: printer sozlamasidan (58 mm — 32, 80 mm — 48 belgi). */
  function columns(): number {
    return options.printer?.columns ?? RECEIPT_WIDTH_58;
  }

  function testReceiptText(): string {
    const c = engine.config;
    const w = columns();
    const mid = (t: string) => ' '.repeat(Math.max(0, Math.floor((w - t.length) / 2))) + t;
    return [
      '*'.repeat(w),
      mid('PRINTER SINOV CHEKI'),
      mid('FISKAL CHEK EMAS'),
      '*'.repeat(w),
      ...(c ? [c.orgName, `${c.branchName} - ${c.registerName}`] : ['Kassa hali faollashtirilmagan']),
      `Vaqt: ${new Date().toLocaleString('sv-SE')}`,
      '1234567890'.repeat(Math.ceil(w / 10)).slice(0, w),
      "O'zbekcha: o'g'il, ko'z, sho'rva",
      '-'.repeat(w),
      "Yuqoridagi raqamlar bitta qatorga sig'sa va harflar kamida 2 mm bo'lsa, printer tayyor.",
    ].join('\n');
  }

  function receiptText(saleId: string): string {
    const sale = engine.getSale(saleId);
    const config = engine.config!;
    const products = new Map<string, ReceiptProductInfo>();
    for (const l of sale.lines) {
      const p = store.get<{ trade_name: string; unit_name: string; mxik_code: string | null; package_code: string | null }>('select trade_name, unit_name, mxik_code, package_code from products where id = ?', l.productId);
      // Fiskal so'rovdagi bilan bir xil shtrix-kod (engine.barcodeOf: faol, tartib bo'yicha birinchisi).
      const barcode = store.get<{ gtin: string }>('select gtin from barcodes where product_id = ? and active = 1 order by gtin limit 1', l.productId)?.gtin ?? null;
      if (p) products.set(l.productId, { name: p.trade_name, unitName: p.unit_name, mxikCode: p.mxik_code, barcode, packageCode: p.package_code });
    }
    const cashier = store.get<{ full_name: string }>('select full_name from cashiers where id = ?', sale.cashierId)?.full_name ?? '';
    const originalNumber = sale.originalSaleId ? (store.get<{ number: number }>('select number from sales where id = ?', sale.originalSaleId)?.number ?? null) : null;
    return renderReceipt(sale, config, cashier, products, { width: columns(), originalNumber });
  }
}
