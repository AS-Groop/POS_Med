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
 *   TLS_CERT_FILE, TLS_KEY_FILE — HTTPS uchun sertifikat va maxfiy kalit (PEM). Berilsa tugun faqat HTTPS da ishlaydi
 *                     (kassalar `https://...` manzil bilan ulanadi; o'z-o'zidan imzolangan sertifikatda kassa kompyuteriga
 *                     NODE_EXTRA_CA_CERTS beriladi — docs/RUNBOOK.md).
 *   NODE_KEY_PROTECTION — maxfiy kalitlarni saqlash: auto (standart: Windowsda DPAPI) | dpapi | dpapi-machine | file.
 *   SESSION_IDLE_MINUTES, TOKEN_TTL_SECONDS — panel sessiyasi: harakatsizlik (standart va eng ko'pi 30 daqiqa) va umumiy
 *                     muddat (eng ko'pi 8 soat). Faqat kamaytirish mumkin.
 *   HUB_ALLOW_HTTP  — `1` bo'lsa markaziy serverga https siz ulanishga ruxsat (faqat sinov uchun).
 *
 * HOLAT: qoralama. O'rnatuvchi (Windows xizmati) va avtoyangilanish hali yo'q; PGlite rejimi
 * bitta ulanishli — kichik dorixona uchun sinov sifatida, ishchi yuk ostida tekshirilmagan.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sessionConfigFromEnv } from '@pos-med/db/sessions';
import { PANEL_IDLE_MINUTES } from '@pos-med/domain';
import { keyProtectionFromEnv, loadProtectedSecret } from '@pos-med/domain/node';
import { buildApp, parseEimzoApiKeys } from './app.ts';
import { createPgDb, createPgliteDb, migrate } from './db.ts';
import { loadDrugCatalog } from './drug-catalog.ts';
import type { LicenseMode } from './license.ts';
import { servePanel } from './static.ts';

const dataDir = resolve(process.env.NODE_DATA_DIR ?? 'node-data');
mkdirSync(dataDir, { recursive: true });

// Tugunning maxfiy kalitlari birinchi ishga tushishda yaratiladi va faqat shu kompyuterda saqlanadi:
// Windowsda DPAPI bilan himoyalangan `secrets.dpapi` faylida (eski ochiq `secrets.json` xavfsiz ko'chiriladi).
const stored = loadProtectedSecret({
  plainFile: join(dataDir, 'secrets.json'),
  protectedFile: join(dataDir, 'secrets.dpapi'),
  create: () => JSON.stringify({ jwtSecret: randomBytes(48).toString('base64url'), secretsKey: randomBytes(32).toString('hex') }),
  protection: keyProtectionFromEnv(process.env.NODE_KEY_PROTECTION),
});
if (stored.migrated) console.log("Tugun kalitlari Windows DPAPI himoyasiga o'tkazildi (secrets.dpapi)");
const secrets = JSON.parse(stored.value) as { jwtSecret: string; secretsKey: string };

const tlsCert = process.env.TLS_CERT_FILE;
const tlsKey = process.env.TLS_KEY_FILE;
if (Boolean(tlsCert) !== Boolean(tlsKey)) throw new Error('HTTPS uchun TLS_CERT_FILE va TLS_KEY_FILE ikkalasi ham berilishi kerak');
const https = tlsCert && tlsKey ? { cert: readFileSync(tlsCert), key: readFileSync(tlsKey) } : undefined;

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
const app = await buildApp(db, {
  ...secrets,
  ...sessionConfigFromEnv(process.env, PANEL_IDLE_MINUTES),
  corsOrigins: [],
  logger: process.env.LOG === 'on',
  licenseMode: mode,
  https,
  requireHubHttps: process.env.HUB_ALLOW_HTTP !== '1',
  eimzoApiKeys: parseEimzoApiKeys(process.env.EIMZO_API_KEYS),
});
const panel = await servePanel(app.http);

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
await app.http.listen({ port, host });
const stopUplink = app.uplink.start(60_000);

console.log(`Dorixona tuguni ishga tushdi: ${https ? 'https' : 'http'}://127.0.0.1:${port}  (baza: ${process.env.DATABASE_URL ? 'PostgreSQL' : 'PGlite'}, litsenziya: ${mode})`);
if (!https) console.log("DIQQAT: HTTPS sozlanmagan (TLS_CERT_FILE/TLS_KEY_FILE). Lokal tarmoqda parol va kassa tokeni shifrlanmagan holda yuradi.");
if (!panel) console.log('Boshqaruv paneli yig\'ilmagan: pnpm --filter @pos-med/web build');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    stopUplink();
    await app.http.close();
    await db.close();
    process.exit(0);
  });
}
