/**
 * Kassa yadrosini ishga tushiradi (desktop qobig'i ham, ishlab chiqish rejimi ham shu faylni ishlatadi).
 *
 * Muhit o'zgaruvchilari:
 *   POS_DATA_DIR     — lokal ma'lumotlar papkasi (standart: ./data)
 *   POS_PORT         — lokal API porti (standart: 4310)
 *   POS_FISCAL_MODE  — `unconfigured` (standart: chek urib bo'lmaydi) yoki `test`
 *                      (sinov: cheklar "FISKAL CHEK EMAS" deb belgilanadi);
 *                      buyruq satrida `--fiscal=test` ham shu vazifani bajaradi
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type FiscalMode, createFiscalModule } from '@pos-med/fiscal';
import { PosEngine } from './engine.ts';
import { buildLocalApi } from './http.ts';
import { Store } from './store.ts';

const dataDir = resolve(process.env.POS_DATA_DIR ?? 'data');
const port = Number(process.env.POS_PORT ?? 4310);
const fiscalArg = process.argv.find((a) => a.startsWith('--fiscal='))?.slice('--fiscal='.length);
const fiscalMode = (fiscalArg ?? process.env.POS_FISCAL_MODE ?? 'unconfigured') as FiscalMode;
if (fiscalMode !== 'unconfigured' && fiscalMode !== 'test') throw new Error(`POS_FISCAL_MODE noto'g'ri: ${fiscalMode}`);

mkdirSync(dataDir, { recursive: true });
// QORALAMA: qurilma kaliti oddiy faylda. Desktop qobig'ida u OS himoyasiga (Windows DPAPI) o'tkaziladi.
const keyFile = join(dataDir, 'device.key');
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600 });
const integrityKey = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'hex');

const store = new Store({ path: join(dataDir, 'pos.sqlite'), integrityKey, headFile: join(dataDir, 'journal.head') });
const engine = new PosEngine({ store, fiscal: createFiscalModule(fiscalMode) });

const uiDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const api = await buildLocalApi({ engine, store, uiDir, port });
await api.listen({ port, host: '127.0.0.1' });
console.log(`Kassa yadrosi: http://127.0.0.1:${port}  (fiskal rejim: ${fiscalMode})`);

await engine.recoverPending();
void engine.sync();
const timer = setInterval(() => void engine.sync(), 30_000);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    clearInterval(timer);
    await api.close();
    store.close();
    process.exit(0);
  });
}
