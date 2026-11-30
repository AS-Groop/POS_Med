/**
 * Didox mijozi (dorixona tuguni tomoni) — MARKAZIY SERVER ORQALI.
 *
 * Hamkorlik tokeni dorixonada YO'Q: u faqat markaziy serverda (apps/hub/src/didox.ts). Tugun markazga o'z tugun
 * tokeni bilan `POST /api/node/didox/:op` so'rovini yuboradi; markaz hamkorlik tokenini qo'shib Didox'ga uzatadi.
 * Dorixona foydalanuvchisining Didox tokeni (`user-key`, 360 daqiqa) tugunda shifrlangan holda saqlanadi va har
 * so'rovda markazga uzatiladi; markaz uni saqlamaydi.
 *
 * Imzo (E-IMZO) faqat foydalanuvchi brauzerida qo'yiladi: tugun va markaz faqat tayyor imzoni uzatadi.
 *
 * HOLATI: rasmiy hujjat (api-docs.didox.uz) bo'yicha, soxta Didox bilan sinalgan; haqiqiy Didox bilan SINALMAGAN.
 */
import { decryptSecret } from '../security.ts';
import type { LicenseService } from '../license.ts';
import type { EdoDocumentSummary, EdoListFilter, EdoProvider } from './provider.ts';

export class EdoProviderError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface HubDidoxOptions {
  license: LicenseService;
  secretsKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** Ro'yxat qatoridan (GET /v2/documents) ichki ko'rinish. */
export function summaryFromListRow(row: Record<string, unknown>): EdoDocumentSummary & { updatedUnix: number | null } {
  return {
    externalId: String(row.doc_id ?? ''),
    docType: String(row.doctype ?? ''),
    number: row.name != null ? String(row.name) : null,
    date: row.doc_date != null ? String(row.doc_date).slice(0, 10) : null,
    sellerTin: row.partnerTin != null ? String(row.partnerTin) : null,
    sellerName: row.partnerCompany != null ? String(row.partnerCompany) : null,
    status: row.doc_status != null ? String(row.doc_status) : null,
    updatedUnix: typeof row.updated_unix === 'number' ? row.updated_unix : row.updated_unix != null && /^\d+$/.test(String(row.updated_unix)) ? Number(row.updated_unix) : null,
  };
}

/** Markaz orqali Didox. Har bir metod — markazdagi bitta ruxsat etilgan amal. */
export class HubDidox {
  readonly name = 'didox';
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly o: HubDidoxOptions) {
    this.fetchImpl = o.fetchImpl ?? fetch;
  }

  /** Markaziy serverga ulanganmi (Didox'ga kirish uchun shart). */
  async hubConnected(): Promise<boolean> {
    const state = await this.o.license.state();
    return Boolean(state.hubUrl && (await this.o.license.get('node_token_enc')));
  }

  async call<T = unknown>(op: string, body: Record<string, unknown>): Promise<T> {
    return (await this.callFull<T>(op, body)).data;
  }

  /** Javob va markazdagi Didox muhiti ('demo' | 'test' | 'prod'). */
  async callFull<T = unknown>(op: string, body: Record<string, unknown>): Promise<{ data: T; environment: string | null }> {
    const state = await this.o.license.state();
    const tokenEnc = await this.o.license.get('node_token_enc');
    if (!state.hubUrl || !tokenEnc) throw new EdoProviderError(409, 'HUB_NOT_CONNECTED', 'Tugun markaziy serverga ulanmagan: Didox faqat markaziy server orqali ishlaydi');
    let response: Response;
    try {
      response = await this.fetchImpl(`${state.hubUrl}/api/node/didox/${op}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Node ${decryptSecret(tokenEnc, this.o.secretsKey)}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 40_000),
      });
    } catch {
      throw new EdoProviderError(503, 'HUB_UNREACHABLE', 'Markaziy server bilan aloqa yo\'q: internetni tekshiring. Qo\'lda kirim va JSON yuklash ishlayveradi');
    }
    const data = (await response.json().catch(() => ({}))) as { data?: T; environment?: string; error?: { code?: string; message?: string } };
    if (!response.ok) throw new EdoProviderError(response.status, data.error?.code ?? 'DIDOX_ERROR', data.error?.message ?? `Markaziy server xatosi: HTTP ${response.status}`);
    return { data: data.data as T, environment: data.environment ?? null };
  }

  timestamp(pkcs7: string, signatureHex: string): Promise<{ timeStampTokenB64: string }> {
    return this.call('timestamp', { pkcs7, signatureHex });
  }

  async login(body: { method: 'eimzo'; tin: string; signature: string } | { method: 'password'; tin: string; password: string }): Promise<{ token: string; tin: string; viaPerson: boolean; environment: string | null }> {
    const r = await this.callFull<{ token: string; tin: string; viaPerson: boolean }>('login', body);
    return { ...r.data, environment: r.environment };
  }

  /** Kiruvchi hujjatlar ro'yxatining bitta sahifasi. */
  async listPage(userKey: string, query: Record<string, unknown>): Promise<{ rows: Record<string, unknown>[]; total: number | null }> {
    const data = (await this.call<{ data?: unknown[]; total?: number }>('list', { userKey, query })) ?? {};
    return { rows: (Array.isArray(data.data) ? data.data : []) as Record<string, unknown>[], total: typeof data.total === 'number' ? data.total : null };
  }

  getDocument(userKey: string, id: string): Promise<unknown> {
    return this.call('get', { userKey, id });
  }

  documentBase64(userKey: string, id: string): Promise<unknown> {
    return this.call('documentBase64', { userKey, id });
  }

  toSign(userKey: string, id: string, action: 'accept' | 'reject', comment?: string): Promise<{ data?: unknown } | null> {
    return this.call('toSign', { userKey, id, action, ...(comment ? { comment } : {}) });
  }

  joinSignatures(userKey: string, signature1: string, signature2: string): Promise<unknown> {
    return this.call('joinSignatures', { userKey, signature1, signature2 });
  }

  sign(userKey: string, id: string, signature: string): Promise<unknown> {
    return this.call('sign', { userKey, id, signature });
  }

  reject(userKey: string, id: string, signature: string, comment: string): Promise<unknown> {
    return this.call('reject', { userKey, id, signature, comment });
  }

  pdf(userKey: string, id: string): Promise<{ base64: string; contentType: string | null }> {
    return this.call('pdf', { userKey, id });
  }

  /** EdoProvider bilan moslik (boshqa operatorlar keyin shu shaklda qo'shiladi). */
  asProvider(userKey: string): EdoProvider {
    return {
      name: this.name,
      listIncoming: async (filter: EdoListFilter) => {
        const out: EdoDocumentSummary[] = [];
        for (let page = 1; page <= 50; page += 1) {
          const { rows } = await this.listPage(userKey, { page, limit: 100, doctype: filter.docType, dateFromCreated: filter.from, dateToCreated: filter.to });
          out.push(...rows.map(summaryFromListRow).filter((r) => r.externalId));
          if (rows.length < 100) break;
        }
        return out;
      },
      getDocument: (id: string) => this.getDocument(userKey, id),
    };
  }
}

/** Didox hujjat holatlari (GET /v2/documents, `doc_status`). Kiruvchi hujjat nuqtai nazaridan. */
export const DIDOX_STATUS_UZ: Record<string, string> = {
  '0': 'Qoralama',
  '1': 'Kontragent imzosini kutmoqda',
  '2': 'Sizning imzongizni kutmoqda',
  '3': 'Imzolangan',
  '4': 'Rad etilgan',
  '5': 'O\'chirilgan',
  '6': 'Agent imzosini kutmoqda',
  '8': 'Agent imzolagan',
  '40': 'Haqiqiy emas',
  '60': 'Ishonchli shaxs imzosini kutmoqda',
};

/** Qabul qilish yoki rad etish mumkin bo'lgan holat. */
export const DIDOX_AWAITING_US = '2';

/**
 * `documentBase64` / `toSign` javobidan imzolanadigan base64 satrni ajratadi.
 * Javob shakli hujjatda to'liq ko'rsatilmagan: satr, `{data: satr}` yoki `{data: obyekt}` bo'lishi mumkin.
 * Obyekt bo'lsa — uning JSON matni base64 qilinadi (hujjat: «Подписать объект из поля data»).
 */
export function base64ToSign(value: unknown): string | null {
  const inner = value && typeof value === 'object' && !Array.isArray(value) && 'data' in (value as Record<string, unknown>) ? (value as Record<string, unknown>).data : value;
  if (typeof inner === 'string' && inner.trim()) return inner.trim();
  if (inner && typeof inner === 'object') return Buffer.from(JSON.stringify(inner), 'utf8').toString('base64');
  return null;
}
