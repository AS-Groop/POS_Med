/**
 * Markaziy serverning NAMOYISH rejimi: PostgreSQL shart emas (PGlite), ma'lumot `apps/hub/data/` da.
 * Birinchi ishga tushishda namoyish operatori, tariflar va bitta dorixona yaratiladi.
 * Kirish ma'lumotlari faqat namoyish uchun: pastdagi HUB_DEMO konstantasi.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPgliteDb } from '@pos-med/db';
import { buildHub, migrateHub } from './app.ts';
import { serveUi } from './static.ts';

export const HUB_DEMO = {
  operator: { login: 'operator', password: 'Operator-2026' },
  /** Namoyish tugunidagi (pnpm demo:server) tashkilot bilan bir xil STIR. */
  tenant: { name: 'Namuna Dorixona MChJ', tin: '300000001' },
} as const;

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', 'data');
mkdirSync(dataDir, { recursive: true });
const secretsFile = join(dataDir, 'demo-secrets.json');
if (!existsSync(secretsFile)) writeFileSync(secretsFile, JSON.stringify({ jwtSecret: randomBytes(48).toString('base64url'), secretsKey: randomBytes(32).toString('hex') }));
const secrets = JSON.parse(readFileSync(secretsFile, 'utf8')) as { jwtSecret: string; secretsKey: string };

const db = await createPgliteDb(join(dataDir, 'pglite'));
await migrateHub(db);
const hub = await buildHub(db, { ...secrets, tokenTtlSeconds: 8 * 3600, corsOrigins: [/^http:\/\/(127\.0\.0\.1|localhost):\d+$/], logger: false });
const uiServed = await serveUi(hub.http, join(here, '..', '..', 'operator', 'dist'));

const call = async <T = any>(method: string, url: string, body?: unknown, token?: string): Promise<T> => {
  const res = await hub.http.inject({ method: method as 'GET', url, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (res.statusCode >= 300) throw new Error(`${method} ${url} → ${res.body}`);
  return JSON.parse(res.body) as T;
};

const fresh = (await db.query<{ n: number }>('select count(*)::int as n from operators')).rows[0]!.n === 0;
if (fresh) await call('POST', '/setup', { login: HUB_DEMO.operator.login, fullName: 'Namoyish Operatori', password: HUB_DEMO.operator.password });
const token = (await call('POST', '/auth/login', HUB_DEMO.operator)).token as string;
if (fresh) {
  await call('POST', '/plans', { code: 'boshlangich', name: 'Boshlang\'ich', priceMonth: 300_000_00, modules: [], maxRegisters: 1, maxBranches: 1 }, token);
  const standard = await call('POST', '/plans', { code: 'standart', name: 'Standart', priceMonth: 600_000_00, modules: ['edo', 'reports'], maxRegisters: 3, maxBranches: 1 }, token);
  await call('POST', '/plans', { code: 'tarmoq', name: 'Tarmoq', priceMonth: 1_500_000_00, modules: ['edo', 'reports', 'multi_branch'], maxRegisters: 20, maxBranches: 10 }, token);
  await call('POST', '/tenants', { ...HUB_DEMO.tenant, contactName: 'Namoyish Egasi', phone: '+998 90 000 00 00', address: 'Toshkent sh.', planId: standard.id, trialDays: 14 }, token);
}

const port = Number(process.env.PORT ?? 3100);
await hub.http.listen({ port, host: '127.0.0.1' });
console.log(`\nMarkaziy server (namoyish): http://127.0.0.1:${port}  ${uiServed ? '— operator paneli shu manzilda' : '— operator paneli yig\'ilmagan: pnpm --filter @pos-med/operator build'}`);
console.log('Operator kirish ma\'lumotlari: apps/hub/src/demo.ts dagi HUB_DEMO konstantasida.');

// Hali ulanmagan tugunlar uchun ulash kodi chiqariladi (dorixona panelida: Sozlamalar → Obuna va ulanish).
const pending = (await db.query<{ id: string; name: string; tenant: string }>('select n.id, n.name, t.name as tenant from nodes n join tenants t on t.id = n.tenant_id where n.token_hash is null and n.active')).rows;
for (const n of pending) {
  const res = await call('POST', `/nodes/${n.id}/enroll-code`, undefined, token);
  console.log(`"${n.tenant}" tugunini ulash kodi: ${res.code}  (${res.expiresInMinutes} daqiqa amal qiladi)`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await hub.http.close();
    await db.close();
    process.exit(0);
  });
}
