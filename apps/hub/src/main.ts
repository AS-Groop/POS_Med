/**
 * Markaziy serverning ishchi rejimi: PostgreSQL (DATABASE_URL).
 * HTTPS: TLS_CERT_FILE va TLS_KEY_FILE (PEM) berilsa server o'zi HTTPS da ishlaydi; berilmasa faqat 127.0.0.1 da tinglaydi
 * va internetga teskari proksi (nginx/Caddy, HTTPS) orqali chiqariladi — tugunlar markazga faqat https:// orqali ulanadi.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPgDb } from '@pos-med/db';
import { buildHub, hubConfigFromEnv, migrateHub } from './app.ts';
import { loadHubCatalog } from './catalog.ts';
import { serveUi } from './static.ts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL ko\'rsatilmagan');

const db = await createPgDb(databaseUrl);
const ran = await migrateHub(db);
if (ran.length) console.log(`Migratsiyalar qo'llandi: ${ran.join(', ')}`);

const tlsCert = process.env.TLS_CERT_FILE;
const tlsKey = process.env.TLS_KEY_FILE;
if (Boolean(tlsCert) !== Boolean(tlsKey)) throw new Error('HTTPS uchun TLS_CERT_FILE va TLS_KEY_FILE ikkalasi ham berilishi kerak');
const https = tlsCert && tlsKey ? { cert: readFileSync(tlsCert), key: readFileSync(tlsKey) } : undefined;
const host = process.env.HOST ?? '127.0.0.1';
if (!https && !['127.0.0.1', 'localhost', '::1'].includes(host)) {
  console.warn("DIQQAT: markaz HTTPS siz tashqi manzilda tinglayapti. Ishchi muhitda TLS_CERT_FILE/TLS_KEY_FILE bering yoki teskari proksi ishlating.");
}

const catalog = await loadHubCatalog(db);
if (catalog.status === 'loaded') console.log(`Dorilar ma'lumotnomasi yuklandi: ${catalog.rows} ta MXIK`);
const hub = await buildHub(db, { ...hubConfigFromEnv(), https });
// Telegram bot: chiquvchi navbat va (webhook bo'lmasa) long-polling.
hub.telegram.start();
await serveUi(hub.http, join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'operator', 'dist'));
const port = Number(process.env.PORT ?? 3100);
await hub.http.listen({ port, host });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    hub.telegram.stop();
    await hub.http.close();
    await db.close();
    process.exit(0);
  });
}
