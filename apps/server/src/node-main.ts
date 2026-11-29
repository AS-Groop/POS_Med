/**
 * DORIXONA TUGUNI — dorixonaning o'zida ishlaydigan lokal server.
 *
 * Bitta jarayon: ombor va kassa API si + boshqaruv paneli (brauzer shu manzilni ochadi) + markaziy
 * server bilan fon aloqasi. Internet uzilsa ham panel va kassalar ishlayveradi; aloqa tiklangach
 * holat va ma'lumot nusxasi markazga yuboriladi, litsenziya yangilanadi.
 *
 * Muhit o'zgaruvchilari:
 *   NODE_DATA_DIR   — ma'lumotlar papkasi (standart: ./node-data). Baza, kalitlar shu yerda.
 *   DATABASE_URL    — berilsa PostgreSQL ishlatiladi (tavsiya etiladi); berilmasa o'rnatilgan PGlite.
 *   PORT, HOST      — standart 3000 va 0.0.0.0 (lokal tarmoqdagi kassalar ulanishi uchun).
 *   LICENSE_MODE    — enforce (standart) | auto | off.
 *
 * HOLAT: qoralama. O'rnatuvchi (Windows xizmati), HTTPS va avtoyangilanish hali yo'q; PGlite rejimi
 * bitta ulanishli — kichik dorixona uchun sinov sifatida, ishchi yuk ostida tekshirilmagan.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildApp } from './app.ts';
import { createPgDb, createPgliteDb, migrate } from './db.ts';
import { loadDrugCatalog } from './drug-catalog.ts';
import type { LicenseMode } from './license.ts';
import { servePanel } from './static.ts';

const dataDir = resolve(process.env.NODE_DATA_DIR ?? 'node-data');
mkdirSync(dataDir, { recursive: true });

// Tugunning maxfiy kalitlari birinchi ishga tushishda yaratiladi va faqat shu kompyuterda saqlanadi.
const secretsFile = join(dataDir, 'secrets.json');
if (!existsSync(secretsFile)) {
  writeFileSync(secretsFile, JSON.stringify({ jwtSecret: randomBytes(48).toString('base64url'), secretsKey: randomBytes(32).toString('hex') }), { mode: 0o600 });
}
const secrets = JSON.parse(readFileSync(secretsFile, 'utf8')) as { jwtSecret: string; secretsKey: string };

const db = process.env.DATABASE_URL ? await createPgDb(process.env.DATABASE_URL) : await createPgliteDb(join(dataDir, 'pglite'));
const ran = await migrate(db);
if (ran.length) console.log(`Migratsiyalar qo'llandi: ${ran.join(', ')}`);
// Dorilar ma'lumotnomasi (umumiy jadval): fayl versiyasi o'zgargan bo'lsagina qayta yuklanadi.
const drugCatalog = await loadDrugCatalog(db);
if (drugCatalog.status === 'loaded') console.log(`Dorilar ma'lumotnomasi yuklandi: ${drugCatalog.rows} ta MXIK (${drugCatalog.version})`);
if (drugCatalog.status === 'missing') console.log("Dorilar ma'lumotnomasi fayli topilmadi (apps/server/reference): ma'lumotnoma bo'sh");

const mode = (process.env.LICENSE_MODE ?? 'enforce') as LicenseMode;
if (!['enforce', 'auto', 'off'].includes(mode)) throw new Error(`LICENSE_MODE noto'g'ri: ${mode}`);

// Panel shu serverdan beriladi, shuning uchun boshqa manbalardan (CORS) murojaat kerak emas.
const app = await buildApp(db, { ...secrets, tokenTtlSeconds: 12 * 3600, corsOrigins: [], logger: process.env.LOG === 'on', licenseMode: mode });
const panel = await servePanel(app.http);

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
await app.http.listen({ port, host });
const stopUplink = app.uplink.start(60_000);

console.log(`Dorixona tuguni ishga tushdi: http://127.0.0.1:${port}  (baza: ${process.env.DATABASE_URL ? 'PostgreSQL' : 'PGlite'}, litsenziya: ${mode})`);
if (!panel) console.log('Boshqaruv paneli yig\'ilmagan: pnpm --filter @pos-med/web build');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    stopUplink();
    await app.http.close();
    await db.close();
    process.exit(0);
  });
}
