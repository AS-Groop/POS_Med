/**
 * Kassa yadrosini ishga tushiradi (desktop qobig'i ham, ishlab chiqish rejimi ham shu faylni ishlatadi).
 *
 * Muhit o'zgaruvchilari:
 *   POS_DATA_DIR     — lokal ma'lumotlar papkasi (standart: ./data)
 *   POS_PORT         — lokal API porti (standart: 4310)
 *   POS_FISCAL_MODE  — `unconfigured` (standart: chek urib bo'lmaydi) yoki `test`
 *                      (sinov: cheklar "FISKAL CHEK EMAS" deb belgilanadi);
 *                      buyruq satrida `--fiscal=test` ham shu vazifani bajaradi
 *   POS_PRINTER      — chek printeri: `auto` (standart, USB printerni o'zi topadi), `none`,
 *                      `usb:<yo'l>`, `queue:<Windows printer nomi>`, `file:<fayl>` (batafsil: printer.ts)
 *   POS_PRINTER_FONT — `B` (standart, 58 mm) yoki `A` (80 mm)
 *   POS_PRINTER_MODE — `auto` (standart: kirill bor chek rasm qilib chop etiladi), `text`, `image`
 *   POS_PRINTER_PAPER — `58` (standart) yoki `80` (rasm rejimidagi qog'oz kengligi)
 *   POS_AUTO_PRINT   — `1` (standart: chek urilganda o'zi chiqadi) yoki `0`
 *   POS_KEY_PROTECTION — qurilma kalitini saqlash: `auto` (standart: Windowsda DPAPI), `dpapi`, `dpapi-machine`, `file`
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyProtectionFromEnv, loadProtectedSecret } from '@pos-med/domain/node';
import { type FiscalMode, createFiscalModule } from '@pos-med/fiscal';
import { PosEngine } from './engine.ts';
import { buildLocalApi } from './http.ts';
import { ReceiptPrinter } from './printer.ts';
import { restorePrinterSettings } from './routes.ts';
import { Store } from './store.ts';

const dataDir = resolve(process.env.POS_DATA_DIR ?? 'data');
const port = Number(process.env.POS_PORT ?? 4310);
const fiscalArg = process.argv.find((a) => a.startsWith('--fiscal='))?.slice('--fiscal='.length);
const fiscalMode = (fiscalArg ?? process.env.POS_FISCAL_MODE ?? 'unconfigured') as FiscalMode;
if (fiscalMode !== 'unconfigured' && fiscalMode !== 'test') throw new Error(`POS_FISCAL_MODE noto'g'ri: ${fiscalMode}`);

mkdirSync(dataDir, { recursive: true });
// Qurilma kaliti (jurnal imzosi va token shifri shundan): Windowsda DPAPI bilan himoyalangan `device.key.dpapi` faylida.
// Eski ochiq `device.key` birinchi ishga tushishda xavfsiz ko'chiriladi (keystore.ts). Rejim: POS_KEY_PROTECTION.
const deviceKey = loadProtectedSecret({
  plainFile: join(dataDir, 'device.key'),
  protectedFile: join(dataDir, 'device.key.dpapi'),
  create: () => randomBytes(32).toString('hex'),
  protection: keyProtectionFromEnv(process.env.POS_KEY_PROTECTION),
});
if (deviceKey.migrated) console.log("Qurilma kaliti Windows DPAPI himoyasiga o'tkazildi (device.key.dpapi)");
const integrityKey = Buffer.from(deviceKey.value, 'hex');

const store = new Store({ path: join(dataDir, 'pos.sqlite'), integrityKey, headFile: join(dataDir, 'journal.head') });
const engine = new PosEngine({ store, fiscal: createFiscalModule(fiscalMode) });

const uiDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const printer = ReceiptPrinter.fromEnv();
await restorePrinterSettings(printer, store); // kassir «Printer sozlamalari» da belgilagan printer
const api = await buildLocalApi({ engine, store, uiDir, port, printer, scannerDiagFile: join(dataDir, 'scanner-diag.jsonl') });
await api.listen({ port, host: '127.0.0.1' });
console.log(`Kassa yadrosi: http://127.0.0.1:${port}  (fiskal rejim: ${fiscalMode})`);

// Printerni oldindan topib qo'yamiz: birinchi chek kutib qolmasin.
void printer.status().then((s) => console.log(`Chek printeri: ${s.description}${s.lastError ? ` — ${s.lastError}` : ''}${s.configured && !s.autoPrint ? " (avtomatik chop etish o'chiq)" : ''}`));

await engine.recoverPending();
void engine.sync();
const timer = setInterval(() => void engine.sync(), 30_000);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    clearInterval(timer);
    await api.close();
    printer.close();
    store.close();
    process.exit(0);
  });
}
