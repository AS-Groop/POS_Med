/**
 * Lokal API: kassir interfeysi yadro bilan shu orqali gaplashadi.
 *
 * Faqat 127.0.0.1 da tinglaydi. Himoya:
 *  - Host sarlavhasi tekshiriladi (DNS rebinding ga qarshi);
 *  - har bir so'rov sessiya cookie sini talab qiladi (HttpOnly, SameSite=Strict), u faqat
 *    shu manzildan ochilgan sahifaga beriladi — boshqa sayt brauzer orqali kassaga buyruq bera olmaydi.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import { type ReceiptType, SaleError } from '@pos-med/domain';
import { securityHeaders } from '@pos-med/http';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Cart, type PosEngine, PosError } from './engine.ts';
import type { PrintResult, ReceiptPrinter } from './printer.ts';
import { RECEIPT_WIDTH_58, type ReceiptProductInfo, renderReceipt, renderShiftReport } from './receipt.ts';
import type { Store } from './store.ts';

const COOKIE = 'pos_session';
/** Kassir kirmasdan (yoki ekran qulflanganda) ham ishlaydigan yo'llar; qolgan hammasi kassirni talab qiladi. */
const WITHOUT_CASHIER = new Set(['/api/bootstrap', '/api/status', '/api/activate', '/api/sync', '/api/login', '/api/logout', '/api/activity']);

const zMoney = z.number().int().nonnegative().max(9e15);
const zPrescription = z.object({ kind: z.enum(['electronic', 'paper']), number: z.string().trim().min(1).max(80), verified: z.boolean().default(false), doctor: z.string().max(200).optional() });
const zCart = z.object({
  lines: z.array(z.object({ productId: z.string().uuid(), batchId: z.string().uuid().optional(), units: z.number().int().positive(), discount: zMoney.optional(), markingCodes: z.array(z.string().max(400)).max(500).optional(), prescription: zPrescription.nullable().optional() })).max(500),
  receiptDiscount: zMoney.optional(),
});
const zPayment = z.object({ method: z.enum(['cash', 'card', 'qr']), amount: zMoney.positive(), cardType: z.enum(['personal', 'corporate', 'social']).optional(), rrn: z.string().trim().max(40).optional(), socialCardMasked: z.string().max(20).optional() });
const zCorrection = z.object({ reason: z.enum(['no_register', 'violation']), basis: z.string().trim().min(3).max(200), settledOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

export interface LocalApiOptions {
  engine: PosEngine;
  store: Store;
  /** Yig'ilgan interfeys papkasi (bo'lsa shu serverdan beriladi). */
  uiDir?: string;
  port: number;
  /** Chek printeri; berilmasa chek faqat ekranda ko'rsatiladi. */
  printer?: ReceiptPrinter;
  /** "Skaner sinovi" oynasi yozadigan diagnostika fayli (JSONL); berilmasa yozilmaydi. */
  scannerDiagFile?: string;
}

export async function buildLocalApi(options: LocalApiOptions): Promise<FastifyInstance> {
  const { engine, store } = options;
  const app = Fastify({ logger: false });
  securityHeaders(app);
  const sessionToken = randomBytes(32).toString('base64url');
  const allowedHosts = new Set([`127.0.0.1:${options.port}`, `localhost:${options.port}`, '127.0.0.1:5174', 'localhost:5174']);

  const hasSession = (cookieHeader: string | undefined): boolean => {
    const value = cookieHeader?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!value) return false;
    const a = Buffer.from(value);
    const b = Buffer.from(sessionToken);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  app.addHook('onRequest', async (req, reply) => {
    if (!allowedHosts.has(req.headers.host ?? '')) return reply.status(403).send({ error: { code: 'BAD_HOST', message: 'Ruxsat etilmagan manzil' } });
    if (!req.url.startsWith('/api/')) return;
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return reply.status(403).send({ error: { code: 'CROSS_SITE', message: 'Boshqa saytdan so\'rov rad etildi' } });
    if (req.url === '/api/bootstrap') return;
    if (!hasSession(req.headers.cookie)) return reply.status(401).send({ error: { code: 'NO_SESSION', message: 'Sessiya yo\'q: sahifani qayta oching' } });
    if (!WITHOUT_CASHIER.has(req.url.split('?')[0]!) && !engine.hasCashier()) return reply.status(401).send({ error: { code: 'UNAUTHENTICATED', message: 'Kassaga kiring' } });
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof PosError) return reply.status(err.code === 'UNAUTHENTICATED' ? 401 : 422).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err instanceof SaleError) return reply.status(422).send({ error: { code: err.code, message: err.message } });
    if (err instanceof z.ZodError) return reply.status(400).send({ error: { code: 'VALIDATION', message: `${err.issues[0]?.path.join('.')}: ${err.issues[0]?.message}` } });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: { code: 'BAD_REQUEST', message: err.message } });
    console.error(err);
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Ichki xato' } });
  });

  // Sahifa ochilganda sessiya cookie sini beradi.
  app.get('/api/bootstrap', async (_req, reply) => {
    reply.header('set-cookie', `${COOKIE}=${sessionToken}; Path=/; HttpOnly; SameSite=Strict`);
    return engine.status();
  });

  app.get('/api/status', async () => engine.status());
  app.post('/api/activate', async (req) => {
    const body = z.object({ serverUrl: z.string().url(), code: z.string().trim().min(8).max(8) }).parse(req.body);
    await engine.activate(body.serverUrl, body.code.toUpperCase());
    return engine.status();
  });
  app.post('/api/sync', async () => engine.sync());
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
    if (options.scannerDiagFile) appendFileSync(options.scannerDiagFile, `${JSON.stringify({ at: new Date().toISOString(), ...body })}\n`);
    return { ok: true, saved: Boolean(options.scannerDiagFile) };
  });

  // Chek printeri: holati, sinov cheki va chekni qayta chop etish.
  app.get('/api/printer', async () => (options.printer ? options.printer.status() : { configured: false, autoPrint: false, description: 'Chek printeri sozlanmagan', lastError: null }));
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

  if (options.uiDir && existsSync(options.uiDir)) {
    await app.register(fastifyStatic, { root: options.uiDir });
    app.setNotFoundHandler((req, reply) => (req.url.startsWith('/api/') ? reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Topilmadi' } }) : reply.sendFile('index.html')));
  }
  return app;
}
