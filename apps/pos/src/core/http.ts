/**
 * Lokal API: kassir interfeysi yadro bilan shu orqali gaplashadi.
 *
 * Faqat 127.0.0.1 da tinglaydi. Himoya:
 *  - Host sarlavhasi tekshiriladi (DNS rebinding ga qarshi);
 *  - har bir so'rov sessiya cookie sini talab qiladi (HttpOnly, SameSite=Strict), u faqat
 *    shu manzildan ochilgan sahifaga beriladi — boshqa sayt brauzer orqali kassaga buyruq bera olmaydi.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import { securityHeaders } from '@pos-med/http';
import Fastify, { type FastifyInstance } from 'fastify';
import type { PosEngine } from './engine.ts';
import type { ReceiptPrinter } from './printer.ts';
import { type LocalRouter, WITHOUT_CASHIER, localError, registerLocalRoutes } from './routes.ts';
import type { Store } from './store.ts';

const COOKIE = 'pos_session';

export interface LocalApiOptions {
  engine: PosEngine;
  store: Store;
  /** Yig'ilgan interfeys papkasi (bo'lsa shu serverdan beriladi). */
  uiDir?: string;
  port: number;
  /** Chek printeri; berilmasa chek faqat ekranda ko'rsatiladi. */
  printer?: ReceiptPrinter;
  /** "Skaner sinovi" oynasi yozadigan diagnostika fayli (JSONL); berilmasa yozilmaydi. */
  scannerDiagFile?: string;
}

export async function buildLocalApi(options: LocalApiOptions): Promise<FastifyInstance> {
  const { engine, store } = options;
  const app = Fastify({ logger: false });
  securityHeaders(app);
  const sessionToken = randomBytes(32).toString('base64url');
  const allowedHosts = new Set([`127.0.0.1:${options.port}`, `localhost:${options.port}`, '127.0.0.1:5174', 'localhost:5174']);

  const hasSession = (cookieHeader: string | undefined): boolean => {
    const value = cookieHeader?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!value) return false;
    const a = Buffer.from(value);
    const b = Buffer.from(sessionToken);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  app.addHook('onRequest', async (req, reply) => {
    if (!allowedHosts.has(req.headers.host ?? '')) return reply.status(403).send({ error: { code: 'BAD_HOST', message: 'Ruxsat etilmagan manzil' } });
    if (!req.url.startsWith('/api/')) return;
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return reply.status(403).send({ error: { code: 'CROSS_SITE', message: 'Boshqa saytdan so\'rov rad etildi' } });
    if (req.url === '/api/bootstrap') return;
    if (!hasSession(req.headers.cookie)) return reply.status(401).send({ error: { code: 'NO_SESSION', message: 'Sessiya yo\'q: sahifani qayta oching' } });
    if (!WITHOUT_CASHIER.has(req.url.split('?')[0]!) && !engine.hasCashier()) return reply.status(401).send({ error: { code: 'UNAUTHENTICATED', message: 'Kassaga kiring' } });
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const { status, body } = localError(err);
    return reply.status(status).send(body);
  });

  // Sahifa ochilganda sessiya cookie sini beradi.
  app.get('/api/bootstrap', async (_req, reply) => {
    reply.header('set-cookie', `${COOKIE}=${sessionToken}; Path=/; HttpOnly; SameSite=Strict`);
    return engine.status();
  });

  registerLocalRoutes(app as unknown as LocalRouter, {
    engine, store, printer: options.printer, platform: 'windows',
    saveScannerDiag: options.scannerDiagFile ? (line) => appendFileSync(options.scannerDiagFile!, `${line}\n`) : undefined,
  });

  if (options.uiDir && existsSync(options.uiDir)) {
    await app.register(fastifyStatic, { root: options.uiDir });
    app.setNotFoundHandler((req, reply) => (req.url.startsWith('/api/') ? reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Topilmadi' } }) : reply.sendFile('index.html')));
  }
  return app;
}
