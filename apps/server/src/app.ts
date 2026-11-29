import type { Db } from './db.ts';
import type { EdoProvider } from './edo/provider.ts';
import { type App, type AppConfig, buildHttp } from './http.ts';
import { LicenseService } from './license.ts';
import { registerNodeRoutes } from './modules/node.ts';
import { Uplink } from './uplink.ts';
import { registerAdminRoutes } from './modules/admin.ts';
import { registerCatalogRoutes } from './modules/catalog.ts';
import { registerDocumentRoutes } from './modules/documents.ts';
import { registerEdoRoutes } from './modules/edo.ts';
import { registerMarkirovkaRoutes } from './modules/markirovka.ts';
import { registerPosRoutes } from './modules/pos.ts';
import { registerWarehouseRoutes } from './modules/warehouse.ts';

export interface BuildOptions {
  /** Testlarda soxta EHF provayderini berish uchun. */
  edoProviderFactory?: (options: { baseUrl: string; partnerToken: string; userToken: string }) => EdoProvider;
}

export async function buildApp(db: Db, config: AppConfig, options: BuildOptions = {}): Promise<App> {
  const license = new LicenseService(db, config.licenseMode ?? 'off', config.now);
  const uplink = new Uplink({ db, license, secretsKey: config.secretsKey, fetchImpl: config.hubFetch, now: config.now, requireHttps: config.requireHubHttps });
  const http = await buildHttp(db, config, license);
  const app: App = { db, config, http, license, uplink };
  registerNodeRoutes(app);
  registerAdminRoutes(app);
  registerCatalogRoutes(app);
  registerDocumentRoutes(app);
  registerWarehouseRoutes(app);
  registerPosRoutes(app);
  registerEdoRoutes(app, options.edoProviderFactory);
  registerMarkirovkaRoutes(app);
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
    tokenTtlSeconds: Number(env.TOKEN_TTL_SECONDS ?? 12 * 3600),
    corsOrigins: env.CORS_ORIGINS ? env.CORS_ORIGINS.split(',').map((s) => s.trim()) : [],
    logger: env.LOG !== 'off',
    licenseMode: env.LICENSE_MODE === 'off' || env.LICENSE_MODE === 'auto' ? env.LICENSE_MODE : 'enforce',
  };
}
