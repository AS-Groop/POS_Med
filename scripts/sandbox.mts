/**
 * Ajratilgan sinov muhiti: namoyish tuguni (xotiradagi PGlite, namoyish ma'lumotlari bilan) alohida portda.
 * Asosiy namoyish ma'lumotlariga (apps/server/data, apps/pos/data) TEGMAYDI — interfeys o'zgarishlarini
 * ishlab turgan namoyishni to'xtatmasdan tekshirish uchun.
 *
 *   1) pnpm exec tsx scripts/sandbox.mts            # tugun: http://127.0.0.1:3019, faollashtirish kodini chiqaradi
 *   2) (apps/pos ichida, boshqa terminalda; PowerShell)
 *      $env:POS_DATA_DIR="$env:TEMP\posmed-sandbox"; $env:POS_PORT='4319'; $env:POS_PRINTER="file:$env:TEMP\posmed-sandbox-chek.bin"
 *      pnpm exec tsx src/core/main.ts --fiscal=test
 *   3) http://127.0.0.1:4319 ni oching: server manzili http://127.0.0.1:3019, kod — 1-qadam chiqishida.
 *
 * Kassir login/paroli: apps/server/src/seed.ts dagi DEMO.
 */
import { buildApp } from '../apps/server/src/app.ts';
import { createPgliteDb, migrate } from '../apps/server/src/db.ts';
import { loadDrugCatalog } from '../apps/server/src/drug-catalog.ts';
import { DEMO, seedDemo } from '../apps/server/src/seed.ts';

const port = Number(process.env.PORT ?? 3019);
const db = await createPgliteDb();
await migrate(db);
const app = await buildApp(db, { jwtSecret: 'sandbox-secret-sandbox-secret-sandbox-1234', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 12 * 3600, corsOrigins: true, logger: false, licenseMode: 'auto' });
await seedDemo(app);
await loadDrugCatalog(db); // dorilar ma'lumotnomasi (qidiruv va skaner izohi uchun)
await app.http.listen({ port, host: '127.0.0.1' });

const login = await app.http.inject({ method: 'POST', url: '/auth/login', payload: DEMO.owner });
const token = (JSON.parse(login.body) as { token: string }).token;
const pending = (await db.query<{ id: string; name: string }>('select id, name from registers where token_hash is null and active')).rows;
console.log(`Sinov tuguni: http://127.0.0.1:${port}`);
for (const reg of pending) {
  const res = await app.http.inject({ method: 'POST', url: `/registers/${reg.id}/activation-code`, headers: { authorization: `Bearer ${token}` } });
  if (res.statusCode === 200) console.log(`KOD ${reg.name}: ${(JSON.parse(res.body) as { code: string }).code}`);
}
