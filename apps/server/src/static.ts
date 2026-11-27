/**
 * Yig'ilgan boshqaruv panelini (apps/web/dist) shu serverning o'zidan beradi.
 * Dorixonada panel alohida veb-serverni va internetni talab qilmaydi: brauzer lokal tugunga ulanadi.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

const DEFAULT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');

export async function servePanel(http: FastifyInstance, dir: string = DEFAULT_DIR): Promise<boolean> {
  if (!existsSync(join(dir, 'index.html'))) return false;
  // wildcard: false — faqat mavjud fayllar uchun yo'l ochiladi, API yo'llari bilan to'qnashmaydi.
  await http.register(fastifyStatic, { root: dir, wildcard: false, index: 'index.html' });
  return true;
}
