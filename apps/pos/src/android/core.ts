/**
 * Android ilovasida kassa yadrosi. Ko'rinmaydigan alohida sahifada ishlaydi; hisob-kitob, baza, navbat va yaxlitlik himoyasi —
 * kompyuterdagi bilan AYNAN bitta kod (`../core`), faqat `node:` modullari shu papkadagi almashtirgichlardan olinadi
 * (vite.android.config.ts). Interfeys sahifasi yadroga faqat Java ko'prigi orqali so'rov yuboradi (docs/ANDROID.md).
 */
import { type FiscalMode, createFiscalModule } from '@pos-med/fiscal';
import { PosEngine } from '../core/engine.ts';
import { registerLocalRoutes, restorePrinterSettings } from '../core/routes.ts';
import { Store } from '../core/store.ts';
import { native } from './native.ts';
import { installHttpCallback, nativeFetch } from './net.ts';
import { AndroidPrinter, installPrintCallback } from './printer.ts';
import { BridgeRouter } from './router.ts';

/** Yig'ishda qotiriladi: oddiy yig'ish — `unconfigured` (chek urib bo'lmaydi), sinov yig'ishi — `test`. */
declare const __KASSA_FISCAL__: FiscalMode;

type Api = (id: number, method: string, url: string, body: string | null) => void;
const scope = globalThis as unknown as { __kassaApi: Api; __kassaResume: () => void };

const send = (id: number, status: number, body: unknown) => native().reply(id, status, JSON.stringify(body ?? null));

try {
  installHttpCallback();
  installPrintCallback(native);
  const store = new Store({ path: 'kassa/pos.sqlite', integrityKey: Buffer.from(native().deviceKey(), 'hex') as never, headFile: 'kassa/journal.head' });
  const engine = new PosEngine({ store, fiscal: createFiscalModule(__KASSA_FISCAL__), fetchImpl: nativeFetch });
  const router = new BridgeRouter(() => engine.hasCashier());
  router.get('/api/bootstrap', () => engine.status());
  const printer = new AndroidPrinter(native);
  registerLocalRoutes(router, { engine, store, printer, platform: 'android' });
  // Tugallanmagan chek bo'lsa, avval u hal qilinadi — interfeys so'rovlari shuni kutadi. Saqlangan printer tanlovi ham shu yerda qo'llanadi.
  const ready = restorePrinterSettings(printer, store).then(() => engine.recoverPending());
  scope.__kassaApi = (id, method, url, body) => void ready.then(() => router.handle(method, url, body)).then((r) => send(id, r.status, r.body), (err: Error) => send(id, 500, { error: { code: 'INTERNAL', message: err.message } }));
  scope.__kassaResume = () => void engine.sync();
  void ready.then(() => engine.sync());
  setInterval(() => void engine.sync(), 30_000);
} catch (err) {
  const message = `Kassa yadrosi ishga tushmadi: ${err instanceof Error ? err.message : String(err)}`;
  console.error(message);
  scope.__kassaApi = (id) => send(id, 500, { error: { code: 'CORE_FAILED', message } });
  scope.__kassaResume = () => undefined;
}
