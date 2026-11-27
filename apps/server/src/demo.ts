/**
 * Namoyish serveri: PostgreSQL o'rnatmasdan ishga tushadi (jarayon ichidagi PGlite),
 * ma'lumotlar `apps/server/data/` papkasida saqlanadi, birinchi ishga tushishda
 * namoyish ma'lumotlari yuklanadi. ISHCHI muhit uchun EMAS — u yerda `pnpm start` va DATABASE_URL.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { createPgliteDb, migrate } from './db.ts';
import { DEMO, seedDemo } from './seed.ts';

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
const app = await buildApp(db, { ...secrets, tokenTtlSeconds: 12 * 3600, corsOrigins: [/^http:\/\/(127\.0\.0\.1|localhost):\d+$/] as never, logger: false });
const { seeded } = await seedDemo(app);

const port = Number(process.env.PORT ?? 3000);
await app.http.listen({ port, host: '127.0.0.1' });

// Faollashtirilmagan kassalar uchun kod chiqariladi (kassa dasturida bir marta kiritiladi).
const pending = (await db.query<{ id: string; org_id: string; name: string }>('select id, org_id, name from registers where token_hash is null and active')).rows;
const login = await app.http.inject({ method: 'POST', url: '/auth/login', payload: DEMO.owner });
const token = login.statusCode === 200 ? (JSON.parse(login.body) as { token: string }).token : null;

console.log(`\nNamoyish serveri: http://127.0.0.1:${port}  ${seeded ? '(namoyish ma\'lumotlari yuklandi)' : ''}`);
console.log(`Boshqaruv paneli uchun kirish ma'lumotlari: apps/server/src/seed.ts faylidagi DEMO konstantasida.`);
if (token) {
  for (const reg of pending) {
    const res = await app.http.inject({ method: 'POST', url: `/registers/${reg.id}/activation-code`, headers: { authorization: `Bearer ${token}` } });
    if (res.statusCode === 200) console.log(`"${reg.name}" uchun faollashtirish kodi: ${(JSON.parse(res.body) as { code: string }).code}  (30 daqiqa amal qiladi)`);
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.http.close();
    await db.close();
    process.exit(0);
  });
}
