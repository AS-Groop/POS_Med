/**
 * Didox provayderi.
 *
 * HOLATI: QORALAMA. Tuzilishi Didox API hujjatlari bo'yicha tadqiqot xulosasiga tayanadi:
 *  - ikki darajali avtorizatsiya: `Partner-Authorization` (hamkorlik tokeni) va `user-key`
 *    (dorixona foydalanuvchisi tokeni, 360 daqiqa amal qiladi);
 *  - muhitlar: test `https://testapi3.didox.uz`, ishchi `https://api-partners.didox.uz`;
 *  - GET /v2/documents — ro'yxat (owner, doctype, sana oralig'i; sahifada 100 tagacha);
 *  - GET /v1/documents/{id} — hujjat mazmuni.
 * Hamkorlik tokeni hali yo'q, shuning uchun haqiqiy Didox bilan SINALMAGAN.
 *
 * 2026-11-30 da rasmiy hujjat (api-docs.didox.uz, «03. Логин», «06. Документы») bilan solishtirildi:
 *  - so'rov parametrlari (page, limit — majburiy; owner=0 — kiruvchi; doctype; dateFromCreated/dateToCreated)
 *    va ro'yxat javobi maydonlari (doc_id, name, doc_date, doc_status, doctype, partnerTin, partnerCompany) mos;
 *  - hujjat mazmuni `data.json` ichida keladi; kiruvchi hujjat uchun `?owner=0` beriladi;
 *  - hamkorlik tokeni BARCHA metodlar uchun, shu jumladan kirish va o'qish uchun majburiy deb yozilgan.
 * Batafsil: docs/DIDOX.md.
 */
import type { EdoDocumentSummary, EdoListFilter, EdoProvider } from './provider.ts';

export interface DidoxOptions {
  baseUrl: string;
  partnerToken: string;
  userToken: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class EdoProviderError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class DidoxProvider implements EdoProvider {
  readonly name = 'didox';
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: DidoxOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async get(path: string, params: Record<string, string> = {}): Promise<unknown> {
    const url = new URL(path, this.options.baseUrl);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const response = await this.fetchImpl(url, {
      headers: {
        'user-key': this.options.userToken,
        'Partner-Authorization': this.options.partnerToken,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
    });
    if (response.status === 401 || response.status === 403) {
      throw new EdoProviderError(response.status, 'Didox tokeni yaroqsiz yoki muddati o\'tgan: qayta kiring');
    }
    if (response.status === 429) throw new EdoProviderError(429, 'Didox so\'rovlar chegarasi: birozdan keyin urinib ko\'ring');
    if (!response.ok) throw new EdoProviderError(response.status, `Didox xatosi: HTTP ${response.status}`);
    return response.json();
  }

  async listIncoming(filter: EdoListFilter): Promise<EdoDocumentSummary[]> {
    const out: EdoDocumentSummary[] = [];
    for (let page = 1; page <= 50; page += 1) {
      const data = (await this.get('/v2/documents', {
        owner: '0', // kiruvchi
        doctype: filter.docType ?? '008',
        dateFromCreated: filter.from,
        dateToCreated: filter.to,
        page: String(page),
        limit: '100',
      })) as { data?: unknown[] };
      const rows = Array.isArray(data?.data) ? data.data : [];
      for (const row of rows as Record<string, unknown>[]) {
        out.push({
          externalId: String(row.doc_id ?? row.id ?? ''),
          docType: String(row.doctype ?? filter.docType ?? '008'),
          number: row.name != null ? String(row.name) : row.doc_number != null ? String(row.doc_number) : null,
          date: row.doc_date != null ? String(row.doc_date).slice(0, 10) : null,
          sellerTin: row.partnerTin != null ? String(row.partnerTin) : null,
          sellerName: row.partnerCompany != null ? String(row.partnerCompany) : null,
          status: row.doc_status != null ? String(row.doc_status) : null,
        });
      }
      if (rows.length < 100) break;
    }
    return out.filter((d) => d.externalId);
  }

  getDocument(externalId: string): Promise<unknown> {
    return this.get(`/v1/documents/${encodeURIComponent(externalId)}`, { owner: '0' });
  }
}
