import { sessionConfigFromEnv } from '@pos-med/db/sessions';
import { PANEL_IDLE_MINUTES } from '@pos-med/domain';
import { corsOriginsFromEnv } from '@pos-med/http';
import type { Db } from './db.ts';
import { type App, type AppConfig, buildHttp, panelSessions } from './http.ts';
import { LicenseService } from './license.ts';
import { registerNodeRoutes } from './modules/node.ts';
import { Uplink } from './uplink.ts';
import { registerAdminRoutes } from './modules/admin.ts';
import { registerCatalogRoutes } from './modules/catalog.ts';
import { registerDashboardRoutes } from './modules/dashboard.ts';
import { registerDocumentRoutes } from './modules/documents.ts';
import { registerEdoRoutes } from './modules/edo.ts';
import { registerMarkirovkaRoutes } from './modules/markirovka.ts';
import { registerOrderRoutes } from './modules/orders.ts';
import { registerPosRoutes } from './modules/pos.ts';
import { registerWarehouseRoutes } from './modules/warehouse.ts';

export async function buildApp(db: Db, config: AppConfig): Promise<App> {
  const license = new LicenseService(db, config.licenseMode ?? 'off', config.now);
  const uplink = new Uplink({ db, license, secretsKey: config.secretsKey, fetchImpl: config.hubFetch, now: config.now, requireHttps: config.requireHubHttps });
  const sessions = panelSessions(config);
  const { http, guard } = await buildHttp(db, config, license, sessions);
  const app: App = { db, config, http, license, uplink, sessions, guard };
  registerNodeRoutes(app);
  registerAdminRoutes(app);
  registerCatalogRoutes(app);
  registerDocumentRoutes(app);
  registerWarehouseRoutes(app);
  registerDashboardRoutes(app);
  registerPosRoutes(app);
  registerEdoRoutes(app);
  registerMarkirovkaRoutes(app);
  registerOrderRoutes(app);
  return app;
}

/** Muhit o'zgaruvchilaridan sozlamalarni o'qiydi. Maxfiy qiymatlar uchun standart yo'q. */
export function configFromEnv(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const jwtSecret = env.JWT_SECRET;
  const secretsKey = env.SECRETS_KEY;
  if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET kamida 32 belgi bo\'lishi kerak');
  if (!secretsKey || !/^[0-9a-f]{64}$/i.test(secretsKey)) throw new Error('SECRETS_KEY 64 ta hex belgi bo\'lishi kerak');
  return {
    jwtSecret,
    secretsKey,
    ...sessionConfigFromEnv(env, PANEL_IDLE_MINUTES),
    corsOrigins: corsOriginsFromEnv(env.CORS_ORIGINS),
    logger: env.LOG !== 'off',
    licenseMode: env.LICENSE_MODE === 'off' || env.LICENSE_MODE === 'auto' ? env.LICENSE_MODE : 'enforce',
    eimzoApiKeys: parseEimzoApiKeys(env.EIMZO_API_KEYS),
  };
}

/** `domen=kalit;domen=kalit` → [[domen, kalit], ...]. Noto'g'ri yozuvlar e'tiborsiz qoldiriladi. */
export function parseEimzoApiKeys(value: string | undefined): [string, string][] {
  if (!value) return [];
  return value
    .split(/[;\n]/)
    .map((pair) => pair.trim().split('='))
    .filter((p): p is [string, string] => p.length === 2 && /^[A-Za-z0-9.-]+$/.test(p[0]!.trim()) && /^[0-9A-Fa-f]{64,256}$/.test(p[1]!.trim()))
    .map(([d, k]) => [d.trim().toLowerCase(), k.trim().toUpperCase()]);
}
