/**
 * Markaziy serverning NAMOYISH rejimi: PostgreSQL shart emas (PGlite), ma'lumot `apps/hub/data/` da.
 * Birinchi ishga tushishda namoyish operatorlari, tariflar va turli holatdagi dorixonalar yaratiladi (seed.ts).
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPgliteDb } from '@pos-med/db';
import { buildHub, migrateHub } from './app.ts';
import { loadHubCatalog } from './catalog.ts';
import { HUB_DEMO, seedHubDemo } from './seed.ts';
import { serveUi } from './static.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', 'data');
mkdirSync(dataDir, { recursive: true });
const secretsFile = join(dataDir, 'demo-secrets.json');
if (!existsSync(secretsFile)) writeFileSync(secretsFile, JSON.stringify({ jwtSecret: randomBytes(48).toString('base64url'), secretsKey: randomBytes(32).toString('hex') }));
const secrets = JSON.parse(readFileSync(secretsFile, 'utf8')) as { jwtSecret: string; secretsKey: string };

const db = await createPgliteDb(join(dataDir, 'pglite'));
await migrateHub(db);
await loadHubCatalog(db);
const hub = await buildHub(db, { ...secrets, tokenTtlSeconds: 8 * 3600, corsOrigins: [/^http:\/\/(127\.0\.0\.1|localhost):\d+$/], logger: false, didoxDemoFallback: true });
const uiServed = await serveUi(hub.http, join(here, '..', '..', 'operator', 'dist'));
const { seeded, token } = await seedHubDemo(hub, db);
hub.telegram.start();

const port = Number(process.env.PORT ?? 3100);
await hub.http.listen({ port, host: '127.0.0.1' });
console.log(`\nMarkaziy server (namoyish): http://127.0.0.1:${port}  ${seeded ? '(namoyish ma\'lumotlari yuklandi)' : ''}`);
console.log(uiServed ? 'Operator paneli shu manzilda ochiladi.' : 'Operator paneli yig\'ilmagan: pnpm --filter @pos-med/operator build');
console.log('Operator kirish ma\'lumotlari: apps/hub/src/seed.ts dagi HUB_DEMO konstantasida.');

// Namoyish tuguni (pnpm demo:server) hali ulanmagan bo'lsa, uning uchun ulash kodi chiqariladi
// (dorixona panelida: Sozlamalar → Obuna va ulanish).
const pending = (await db.query<{ id: string }>('select n.id from nodes n join tenants t on t.id = n.tenant_id where t.tin = $1 and n.token_hash is null and n.active', [HUB_DEMO.tenant.tin])).rows[0];
if (pending) {
  const res = await hub.http.inject({ method: 'POST', url: `/nodes/${pending.id}/enroll-code`, headers: { authorization: `Bearer ${token}` } });
  const body = JSON.parse(res.body) as { code: string; expiresInMinutes: number };
  console.log(`"${HUB_DEMO.tenant.name}" tugunini ulash kodi: ${body.code}  (${body.expiresInMinutes} daqiqa amal qiladi)`);
}

// Sun'iy "onlayn" tugunlar namoyish davomida onlayn ko'rinib turishi uchun aloqa vaqti yangilab turiladi.
const keepAlive = () => db.query("update nodes set last_seen_at = now() where telemetry->>'demoLive' = 'true'").catch(() => undefined);
await keepAlive();
const keepAliveTimer = setInterval(keepAlive, 60_000);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    clearInterval(keepAliveTimer);
    hub.telegram.stop();
    await hub.http.close();
    await db.close();
    process.exit(0);
  });
}
