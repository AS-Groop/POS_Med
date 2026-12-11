/**
 * Yig'ilgan interfeyslarni statik berish (@fastify/static): tugun paneli, operator paneli va kassa.
 * Faqat papkadagi mavjud fayllar beriladi; papkadan tashqariga chiqish va katalog ro'yxati yo'q (XAVFSIZLIK.md X6).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveUi } from '../../hub/src/static.ts';
import { buildLocalApi } from '../../pos/src/core/http.ts';
import { servePanel } from '../src/static.ts';

let root = '';
let dist = '';
const apps: Record<string, FastifyInstance> = {};
const get = (name: string, url: string) => apps[name]!.inject({ method: 'GET', url, headers: { host: '127.0.0.1:4310' } });

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'posmed-static-'));
  dist = join(root, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>UI</title>');
  writeFileSync(join(dist, 'assets', 'app.js'), 'export {};');
  writeFileSync(join(root, 'maxfiy.txt'), 'MAXFIY');
  apps.tugun = Fastify();
  apps.tugun.get('/health', async () => ({ ok: true }));
  expect(await servePanel(apps.tugun, dist)).toBe(true);
  apps.markaz = Fastify();
  expect(await serveUi(apps.markaz, dist)).toBe(true);
  // Statik fayllar kassa yadrosiga tegmaydi, shuning uchun soxta yadro yetarli.
  apps.kassa = await buildLocalApi({ engine: {} as never, store: {} as never, uiDir: dist, port: 4310 });
});
afterAll(async () => {
  for (const app of Object.values(apps)) await app.close();
  rmSync(root, { recursive: true, force: true });
});

describe('statik fayllar', () => {
  it.each(['tugun', 'markaz', 'kassa'])('%s: sahifa va fayllar beriladi', async (name) => {
    const index = await get(name, '/');
    expect(index.statusCode).toBe(200);
    expect(index.headers['content-type']).toContain('text/html');
    expect(index.body).toContain('<title>UI</title>');
    const js = await get(name, '/assets/app.js');
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toContain('javascript');
  });

  it.each(['tugun', 'markaz', 'kassa'])('%s: papkadan tashqari fayl va katalog ro\'yxati berilmaydi', async (name) => {
    for (const url of ['/../maxfiy.txt', '/%2e%2e/maxfiy.txt', '/..%2fmaxfiy.txt', '/..%5cmaxfiy.txt', '/assets/..%2f..%2fmaxfiy.txt']) {
      expect((await get(name, url)).body, url).not.toContain('MAXFIY');
    }
    expect((await get(name, '/assets/')).body).not.toContain('app.js');
  });

  it('API yo\'llari statik fayllar bilan to\'qnashmaydi', async () => {
    expect((await get('tugun', '/health')).json()).toEqual({ ok: true });
    expect((await get('tugun', '/yoq')).statusCode).toBe(404);
    expect((await get('kassa', '/api/yoq')).statusCode).toBe(401); // sessiyasiz
    expect((await get('kassa', '/savat')).body).toContain('<title>UI</title>'); // SPA yo'li
  });
});
