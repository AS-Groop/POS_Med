/** Ishchi server: PostgreSQL (DATABASE_URL) bilan ishga tushadi. */
import { buildApp, configFromEnv } from './app.ts';
import { createPgDb, migrate } from './db.ts';
import { loadDrugCatalog } from './drug-catalog.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL ko\'rsatilmagan (.env.example ga qarang)');

const db = await createPgDb(databaseUrl);
const ran = await migrate(db);
if (ran.length) console.log(`Migratsiyalar qo'llandi: ${ran.join(', ')}`);
// Dorilar ma'lumotnomasi (umumiy jadval): fayl versiyasi o'zgargan bo'lsagina qayta yuklanadi.
const drugCatalog = await loadDrugCatalog(db);
if (drugCatalog.status === 'loaded') console.log(`Dorilar ma'lumotnomasi yuklandi: ${drugCatalog.rows} ta MXIK (${drugCatalog.version})`);
if (drugCatalog.status === 'missing') console.log("Dorilar ma'lumotnomasi fayli topilmadi (apps/server/reference): ma'lumotnoma bo'sh");

const app = await buildApp(db, configFromEnv());
const port = Number(process.env.PORT ?? 3000);
await app.http.listen({ port, host: process.env.HOST ?? '127.0.0.1' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.http.close();
    await db.close();
    process.exit(0);
  });
}
