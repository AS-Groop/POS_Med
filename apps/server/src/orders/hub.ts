/**
 * Markaziy server bilan buyurtma aloqasi (dorixona tuguni tomoni).
 *
 * Prays-listlar va distribyutorlar markazda; tugun markazga o'z tokeni bilan `POST /api/node/orders/:op` yuboradi.
 * Bu tarmoq so'rovi: baza tranzaksiyasi ICHIDA chaqirilmaydi (8-qoida, PGlite bitta ulanishli).
 */
import type { LicenseService } from '../license.ts';
import { decryptSecret } from '../security.ts';

export class HubOrdersError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly details?: unknown) {
    super(message);
  }
}

export interface HubOffer {
  priceItemId: string; distributorId: string; distributorName: string; code: string | null; name: string; manufacturer: string | null;
  gtin: string | null; mxikCode: string | null; price: number; vatBp: number | null; stock: number | null; expiry: string | null; priceDate: string; annulled: boolean | null;
}
export interface HubDistributor {
  id: string; name: string; tin: string; phone: string | null; minOrderAmount: number; responseMinutes: number; priceDate: string | null; priceRows: number | null; reachable: boolean;
}

export class HubOrders {
  constructor(private readonly o: { license: LicenseService; secretsKey: string; fetchImpl?: typeof fetch; timeoutMs?: number }) {}

  async call<T>(op: string, body: Record<string, unknown>): Promise<T> {
    const state = await this.o.license.state();
    const tokenEnc = await this.o.license.get('node_token_enc');
    if (!state.hubUrl || !tokenEnc) throw new HubOrdersError(409, 'HUB_NOT_CONNECTED', 'Dorixona markaziy serverga ulanmagan: buyurtma bo\'limi markaz orqali ishlaydi (Sozlamalar → Obuna va ulanish)');
    let response: Response;
    try {
      response = await (this.o.fetchImpl ?? fetch)(`${state.hubUrl}/api/node/orders/${op}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Node ${decryptSecret(tokenEnc, this.o.secretsKey)}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 30_000),
      });
    } catch {
      throw new HubOrdersError(503, 'HUB_UNREACHABLE', 'Markaziy server bilan aloqa yo\'q: internetni tekshiring. Buyurtmani qoralama sifatida saqlab, keyin yuborishingiz mumkin');
    }
    const data = (await response.json().catch(() => ({}))) as T & { error?: { code?: string; message?: string; details?: unknown } };
    if (!response.ok) throw new HubOrdersError(response.status, data.error?.code ?? 'HUB_ERROR', data.error?.message ?? `Markaziy server xatosi: HTTP ${response.status}`, data.error?.details);
    return data;
  }
}
