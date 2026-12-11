/**
 * Namoyish serveri: PostgreSQL o'rnatmasdan ishga tushadi (jarayon ichidagi PGlite),
 * ma'lumotlar `apps/server/data/` papkasida saqlanadi, birinchi ishga tushishda
 * namoyish ma'lumotlari yuklanadi. ISHCHI muhit uchun EMAS — u yerda `pnpm start` va DATABASE_URL.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SESSION_MAX_HOURS } from '@pos-med/domain';
import { buildApp, parseEimzoApiKeys } from './app.ts';
import { createPgliteDb, migrate } from './db.ts';
import { loadDrugCatalog } from './drug-catalog.ts';
import { DEMO, seedDemo } from './seed.ts';
import { servePanel } from './static.ts';

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
mkdirSync(dataDir, { recursive: true });

// Maxfiy kalitlar birinchi ishga tushishda yaratiladi va git'ga tushmaydigan papkada saqlanadi.
const secretsFile = join(dataDir, 'demo-secrets.json');
if (!existsSync(secretsFile)) {
  writeFileSync(secretsFile, JSON.stringify({ jwtSecret: randomBytes(48).toString('base64url'), secretsKey: randomBytes(32).toString('hex') }));
}
const secrets = JSON.parse(readFileSync(secretsFile, 'utf8')) as { jwtSecret: string; secretsKey: string };

const db = await createPgliteDb(join(dataDir, 'pglite'));
await migrate(db);
// Dorilar ma'lumotnomasi (umumiy jadval): fayl versiyasi o'zgargan bo'lsagina qayta yuklanadi.
const drugCatalog = await loadDrugCatalog(db);
if (drugCatalog.status === 'loaded') console.log(`Dorilar ma'lumotnomasi yuklandi: ${drugCatalog.rows} ta MXIK (${drugCatalog.version})`);
if (drugCatalog.status === 'missing') console.log("Dorilar ma'lumotnomasi fayli topilmadi (apps/server/reference): ma'lumotnoma bo'sh");
// Litsenziya nazorati 'auto': tugun markaziy serverga ulangandagina qo'llanadi (namoyishni ulanmasdan ham ko'rish mumkin).
const app = await buildApp(db, { ...secrets, tokenTtlSeconds: SESSION_MAX_HOURS * 3600, corsOrigins: [/^http:\/\/(127\.0\.0\.1|localhost):\d+$/], logger: false, licenseMode: 'auto', eimzoApiKeys: parseEimzoApiKeys(process.env.EIMZO_API_KEYS) });
const panelServed = await servePanel(app.http);
const { seeded } = await seedDemo(app);

const port = Number(process.env.PORT ?? 3000);
// Standart — faqat shu kompyuter. Android kassani Wi-Fi orqali sinash uchun HOST=0.0.0.0 (docs/ANDROID.md); namoyish parollari ochiq.
await app.http.listen({ port, host: process.env.HOST ?? '127.0.0.1' });
const stopUplink = app.uplink.start(30_000);

// Faollashtirilmagan kassalar uchun kod chiqariladi (kassa dasturida bir marta kiritiladi).
const pending = (await db.query<{ id: string; org_id: string; name: string }>('select id, org_id, name from registers where token_hash is null and active')).rows;
const login = await app.http.inject({ method: 'POST', url: '/auth/login', payload: DEMO.owner });
const token = login.statusCode === 200 ? (JSON.parse(login.body) as { token: string }).token : null;

console.log(`\nNamoyish serveri: http://127.0.0.1:${port}  ${seeded ? '(namoyish ma\'lumotlari yuklandi)' : ''}`);
console.log(panelServed ? `Boshqaruv paneli shu manzilda ochiladi.` : `Boshqaruv paneli yig'ilmagan: pnpm --filter @pos-med/web build (yoki pnpm dev:web).`);
console.log(`Kirish ma'lumotlari: apps/server/src/seed.ts faylidagi DEMO konstantasida.`);
if (token) {
  for (const reg of pending) {
    const res = await app.http.inject({ method: 'POST', url: `/registers/${reg.id}/activation-code`, headers: { authorization: `Bearer ${token}` } });
    if (res.statusCode === 200) console.log(`"${reg.name}" uchun faollashtirish kodi: ${(JSON.parse(res.body) as { code: string }).code}  (30 daqiqa amal qiladi)`);
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    stopUplink();
    await app.http.close();
    await db.close();
    process.exit(0);
  });
}
