/** Yig'ilgan veb-interfeysni (operator paneli) shu serverning o'zidan beradi. */
import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

export async function serveUi(http: FastifyInstance, uiDir: string): Promise<boolean> {
  if (!existsSync(uiDir)) return false;
  await http.register(fastifyStatic, { root: uiDir, wildcard: false });
  http.get('/', (_req, reply) => reply.sendFile('index.html'));
  return true;
}
