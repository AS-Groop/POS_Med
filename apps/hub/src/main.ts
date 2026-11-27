/** Markaziy serverning ishchi rejimi: PostgreSQL (DATABASE_URL). */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPgDb } from '@pos-med/db';
import { buildHub, hubConfigFromEnv, migrateHub } from './app.ts';
import { serveUi } from './static.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL ko\'rsatilmagan');

const db = await createPgDb(databaseUrl);
const ran = await migrateHub(db);
if (ran.length) console.log(`Migratsiyalar qo'llandi: ${ran.join(', ')}`);

const hub = await buildHub(db, hubConfigFromEnv());
await serveUi(hub.http, join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'operator', 'dist'));
const port = Number(process.env.PORT ?? 3100);
await hub.http.listen({ port, host: process.env.HOST ?? '127.0.0.1' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await hub.http.close();
    await db.close();
    process.exit(0);
  });
}
