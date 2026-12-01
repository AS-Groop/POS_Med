/**
 * Ajratilgan sinov muhiti: «Distribyutorlarga buyurtma» butun zanjiri (markaz + tugun), hammasi xotirada.
 * Ishlab turgan namoyishga (3000 / 3100 / 4310 va apps/hub|server|pos/data) TEGMAYDI.
 *
 *   1) Interfeyslarni vaqtinchalik papkaga yig'ish (asosiy dist ga tegmaslik uchun):
 *        pnpm --filter @pos-med/web exec vite build --outDir "$env:TEMP\posmed-sbx-web" --emptyOutDir
 *        pnpm --filter @pos-med/operator exec vite build --outDir "$env:TEMP\posmed-sbx-op" --emptyOutDir
 *   2) pnpm exec tsx scripts/sandbox-orders.mts
 *      Markaz (operator paneli): http://127.0.0.1:3119  · Tugun (boshqaruv paneli): http://127.0.0.1:3029
 *
 * Kirish: markaz — apps/hub/src/seed.ts dagi HUB_DEMO.operator; tugun — apps/server/src/seed.ts dagi DEMO.owner.
 * Telegram — namoyish rejimi: buyurtma xabarlari operator panelidagi «Telegram bot» bo'limida, tugmalar o'sha yerda bosiladi.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHub, migrateHub } from '../apps/hub/src/app.ts';
import { loadHubCatalog } from '../apps/hub/src/catalog.ts';
import { HUB_DEMO, seedHubDemo } from '../apps/hub/src/seed.ts';
import { serveUi } from '../apps/hub/src/static.ts';
import { buildApp } from '../apps/server/src/app.ts';
import { createPgliteDb, migrate } from '../apps/server/src/db.ts';
import { loadDrugCatalog } from '../apps/server/src/drug-catalog.ts';
import { DEMO, seedDemo } from '../apps/server/src/seed.ts';
import { servePanel } from '../apps/server/src/static.ts';

const HUB_PORT = Number(process.env.HUB_PORT ?? 3119);
const NODE_PORT = Number(process.env.NODE_PORT ?? 3029);
const tmp = process.env.TEMP ?? tmpdir();

const hubDb = await createPgliteDb();
await migrateHub(hubDb);
await loadHubCatalog(hubDb);
const hub = await buildHub(hubDb, { jwtSecret: 'sbx-hub-secret-sbx-hub-secret-sbx-hub-1', secretsKey: 'a'.repeat(64), tokenTtlSeconds: 12 * 3600, corsOrigins: true, logger: false, didoxDemoFallback: true });
await serveUi(hub.http, join(tmp, 'posmed-sbx-op'));
const { token: opToken } = await seedHubDemo(hub, hubDb);
hub.telegram.start();
await hub.http.listen({ port: HUB_PORT, host: '127.0.0.1' });

const nodeDb = await createPgliteDb();
await migrate(nodeDb);
const node = await buildApp(nodeDb, { jwtSecret: 'sbx-node-secret-sbx-node-secret-sbx-12', secretsKey: 'b'.repeat(64), tokenTtlSeconds: 12 * 3600, corsOrigins: true, logger: false, licenseMode: 'auto' });
await servePanel(node.http, join(tmp, 'posmed-sbx-web'));
await seedDemo(node);
await loadDrugCatalog(nodeDb);
await node.http.listen({ port: NODE_PORT, host: '127.0.0.1' });

// Namoyish dorixonasining tugunini sinov markaziga ulash.
const pending = (await hubDb.query<{ id: string }>('select n.id from nodes n join tenants t on t.id = n.tenant_id where t.tin = $1 and n.token_hash is null', [HUB_DEMO.tenant.tin])).rows[0]!;
const code = JSON.parse((await hub.http.inject({ method: 'POST', url: `/nodes/${pending.id}/enroll-code`, headers: { authorization: `Bearer ${opToken}` } })).body).code as string;
const owner = JSON.parse((await node.http.inject({ method: 'POST', url: '/auth/login', payload: DEMO.owner })).body).token as string;
const enrolled = await node.http.inject({ method: 'POST', url: '/node/enroll', payload: { hubUrl: `http://127.0.0.1:${HUB_PORT}`, code }, headers: { authorization: `Bearer ${owner}` } });
console.log(`Markaz: http://127.0.0.1:${HUB_PORT} · Tugun: http://127.0.0.1:${NODE_PORT} · ulanish: ${enrolled.statusCode === 200 ? 'tayyor' : enrolled.body}`);
