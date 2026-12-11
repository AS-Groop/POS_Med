/** Yadro yo'llari (`core/routes.ts`) uchun kichik yo'naltiruvchi: Android'da Fastify o'rnida. */
import { type LocalRequest, type LocalRouter, WITHOUT_CASHIER, localError } from '../core/routes.ts';

type Handler = (req: LocalRequest) => Promise<unknown>;
interface Route { method: string; parts: string[]; handler: Handler }

export class BridgeRouter implements LocalRouter {
  private readonly routes: Route[] = [];
  constructor(private readonly hasCashier: () => boolean) {}

  get(path: string, handler: Handler) {
    this.routes.push({ method: 'GET', parts: path.split('/'), handler });
  }
  post(path: string, handler: Handler) {
    this.routes.push({ method: 'POST', parts: path.split('/'), handler });
  }

  async handle(method: string, url: string, body: string | null): Promise<{ status: number; body: unknown }> {
    try {
      const [path = '', query = ''] = url.split('?');
      if (!WITHOUT_CASHIER.has(path) && !this.hasCashier()) return { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'Kassaga kiring' } } };
      const parts = path.split('/').map(decodeURIComponent);
      // Aniq yo'l parametrlisidan ustun (`/sales/by-number/1` — `/sales/:id` emas; uzunligi ham har xil).
      const found = this.routes
        .filter((r) => r.method === method && r.parts.length === parts.length && r.parts.every((p, i) => p.startsWith(':') || p === parts[i]))
        .sort((a, b) => a.parts.filter((p) => p.startsWith(':')).length - b.parts.filter((p) => p.startsWith(':')).length)[0];
      if (!found) return { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Topilmadi' } } };
      const params = Object.fromEntries(found.parts.flatMap((p, i) => (p.startsWith(':') ? [[p.slice(1), parts[i]]] : [])));
      const result = await found.handler({ params, query: Object.fromEntries(new URLSearchParams(query)), body: body === null ? undefined : JSON.parse(body) });
      return { status: 200, body: result };
    } catch (err) {
      return localError(err as Error);
    }
  }
}
