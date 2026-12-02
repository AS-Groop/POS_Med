/**
 * Asl Belgisi Open API mijozi (dorixona tugunida ishlaydi, kassaga kalit tushmaydi).
 *
 * HOLATI: QORALAMA. So'rov va javob maydonlari Open API v1.45.0 (2026-09-14) hujjatidagi tavsif va misollar bo'yicha
 * yozilgan (docs/ASL-BELGISI.md). API kaliti va sinov muhiti hali yo'q — haqiqiy tizimda SINALMAGAN.
 * Sinov muhitida birinchi navbatda tekshiriladiganlar docs/ASL-BELGISI.md 13-bo'limida.
 *
 * Avtorizatsiya: `Authorization: Bearer <biznes foydalanuvchi API kaliti>` (§2.1). Kalit xato matnlarida yashiriladi.
 */
import { type AslCodeInfo, ASL_LIMITS, chunk, tashkentDate } from '@pos-med/domain';

export const ASL_ENVIRONMENTS = {
  prod: 'https://xtrace.aslbelgisi.uz',
  stage: 'https://xtrace.stage.aslbelgisi.uz',
} as const;
export type AslEnv = keyof typeof ASL_ENVIRONMENTS;

export interface AslClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  /** Bitta so'rov uchun kutish (ms). */
  timeoutMs?: number;
}

export class AslApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Operator xato identifikatori (`errorId`) — Yordam markaziga murojaatda beriladi. */
    public readonly errorId: string | null = null,
  ) {
    super(message);
  }
}

/** §1.6: xato tanasi massiv ko'rinishida; kontekstda kalit qaytishi mumkin — u yashiriladi. */
function describeError(status: number, body: unknown, apiKey: string): AslApiError {
  const first = (Array.isArray(body) ? body[0] : body) as { code?: string; errorId?: string; context?: { description?: string; specificError?: string } } | undefined;
  const detail = first?.context?.specificError ?? first?.context?.description ?? first?.code ?? '';
  const hide = (text: string) => (apiKey ? text.replaceAll(apiKey, '***') : text);
  const base =
    status === 401 ? 'Asl Belgisi API kaliti yaroqsiz yoki muddati o\'tgan: shaxsiy kabinetda yangisini yarating'
    : status === 403 ? 'Asl Belgisi foydalanuvchisida bu amal uchun rol yo\'q (masalan «Observer Marking Codes»)'
    : status === 429 ? 'Asl Belgisi so\'rovlar chegarasidan oshdi: birozdan keyin urinib ko\'ring'
    : status === 422 ? 'Asl Belgisi so\'rovni qabul qilmadi'
    : status >= 500 ? 'Asl Belgisi xizmati vaqtincha ishlamayapti'
    : `Asl Belgisi xatosi: HTTP ${status}`;
  return new AslApiError(status, hide(detail ? `${base} (${detail})` : base), first?.errorId ?? null);
}

/** §9.3 javobidagi bitta natija. */
interface OwnerCheckResult {
  code: string;
  packageType?: string;
  status?: string;
  extendedStatus?: string;
  productGroupId?: number;
  children?: string[];
}

export class AslBelgisiClient {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: AslClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const url = new URL(path, this.options.baseUrl);
    // 429 da bir marta qisqa kutib qayta urinamiz (§1.4: soniyasiga 100, keyin 10 so'rovga tushiriladi).
    for (let attempt = 0; ; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method,
          headers: {
            authorization: `Bearer ${this.options.apiKey}`,
            accept: 'application/json',
            ...(body !== undefined ? { 'content-type': 'application/json;charset=UTF-8' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000),
        });
      } catch (err) {
        const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        throw new AslApiError(0, timeout ? 'Asl Belgisi javob bermadi (kutish vaqti tugadi)' : 'Asl Belgisiga ulanib bo\'lmadi (internetni tekshiring)');
      }
      if (response.status === 429 && attempt === 0) {
        const wait = Math.min(Number(response.headers.get('retry-after') ?? 1) * 1000 || 1000, 3000);
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      const text = await response.text();
      let data: unknown = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      // §1.5: 307 — §9.2 da biznes huquqi yo'q kodlar uchun ommaviy metodga yo'naltirish. Biz uni xato deb qaraymiz.
      if (!response.ok) throw describeError(response.status, data, this.options.apiKey);
      return data;
    }
  }

  /** §2.1.4: kalit shu STIRga tegishlimi va qachon tugaydi. Kuniga 100 so'rov. */
  async checkKey(tin: string): Promise<{ isTinCorrect: boolean; expiresOn: string | null }> {
    const data = (await this.request('GET', `/public/api/v1/party/parties/${encodeURIComponent(tin)}/api-keys/check`)) as { isTinCorrect?: boolean; expiresOn?: string } | null;
    return { isTinCorrect: data?.isTinCorrect === true, expiresOn: data?.expiresOn ?? null };
  }

  /** §2.1.5: kalitni yangilash. "API key manager" roli kerak; yangi kalit faqat shu javobda ko'rinadi. */
  async refreshKey(tin: string): Promise<{ apiKey: string; expiresOn: string | null }> {
    const data = (await this.request('POST', `/public/api/v1/party/parties/${encodeURIComponent(tin)}/api-keys/refresh`, { apiKey: this.options.apiKey })) as { apiKey?: string; expiresOn?: string } | null;
    if (!data?.apiKey) throw new AslApiError(502, 'Asl Belgisi yangi kalitni qaytarmadi');
    return { apiKey: data.apiKey, expiresOn: data.expiresOn ?? null };
  }

  /**
   * §9.3: egalik va holat (+ quti ichidagi kodlar). So'rovda identifikatsiya kodlari; 100 tadan bo'lib yuboriladi.
   * Natija har bir so'ralgan kod uchun: topilmagan → found=false, boshqa egada → ownedByUs=false.
   */
  async ownerCheck(codes: string[], ownerTin: string): Promise<Map<string, AslCodeInfo>> {
    const out = new Map<string, AslCodeInfo>();
    for (const part of chunk([...new Set(codes)], ASL_LIMITS.ownerCheckPerRequest)) {
      const data = (await this.request('POST', '/public/api/cod/nested-codes/owner-check', { codes: part, ownerTin })) as {
        results?: OwnerCheckResult[]; forbiddenCodes?: string[]; missingCodes?: string[];
      } | null;
      for (const r of data?.results ?? []) {
        out.set(r.code, {
          code: r.code, found: true, ownedByUs: true, status: r.status ?? null, extendedStatus: r.extendedStatus ?? null,
          packageType: r.packageType ?? null, children: Array.isArray(r.children) ? r.children : [],
          gtin: null, expirationDate: null, productSeries: null, verified: null,
        });
      }
      for (const code of data?.forbiddenCodes ?? []) out.set(code, emptyInfo(code, { found: true, ownedByUs: false }));
      for (const code of data?.missingCodes ?? []) out.set(code, emptyInfo(code, { found: false, ownedByUs: null }));
      // Javobda umuman tilga olinmagan kod — yo'q deb hisoblanmaydi, faqat ma'lumot olinmagan.
    }
    return out;
  }

  /**
   * §9.1: ommaviy ma'lumot (holat, muddat, seriya, GTIN). Ro'yxatda yo'q yoki muomaladan chiqqan kod javobga KIRMAYDI.
   * 1000 tadan bo'lib yuboriladi.
   */
  async publicCodes(codes: string[]): Promise<Map<string, AslCodeInfo>> {
    const out = new Map<string, AslCodeInfo>();
    for (const part of chunk([...new Set(codes)], ASL_LIMITS.codesPerRequest)) {
      const data = (await this.request('POST', '/public/api/cod/public/codes', { codes: part, addCodeHistory: false })) as Record<string, unknown>[] | null;
      for (const r of Array.isArray(data) ? data : []) {
        const code = String(r.code ?? '');
        if (!code) continue;
        out.set(code, {
          code, found: true, ownedByUs: null,
          status: (r.status as string) ?? null, extendedStatus: (r.extendedStatus as string) ?? null, packageType: (r.packageType as string) ?? null,
          children: [], gtin: (r.gtin as string) ?? null, expirationDate: tashkentDate(r.expirationDate as string | undefined),
          productSeries: (r.productSeries as string) ?? null, verified: null,
        });
      }
    }
    return out;
  }

  /** §9.4: to'liq kod (GS bilan) haqiqiyligi. Tana — satrlar massivi (hujjat misoli bo'yicha). */
  async verify(fullCodes: string[]): Promise<Map<string, boolean>> {
    const out = new Map<string, boolean>();
    for (const part of chunk([...new Set(fullCodes)], ASL_LIMITS.codesPerRequest)) {
      const data = (await this.request('POST', '/public/api/v1/code-verification/verify', part)) as { code?: string; verified?: boolean }[] | null;
      for (const r of Array.isArray(data) ? data : []) if (r.code) out.set(r.code, r.verified === true);
    }
    return out;
  }

  /**
   * Diagnostika (panelning «Kodni sinash» oynasi): bitta kod bo'yicha API javoblarini ISHLOVSIZ qaytaradi — §9.3 egalik,
   * §9.1 ommaviy ma'lumot (hodisalar tarixi bilan), §9.2 batafsil (faqat egasi bo'lsak), §9.4 haqiqiylik (to'liq kod bo'lsa).
   * Har bir so'rov alohida: bittasining xatosi qolganlarini to'xtatmaydi.
   */
  async inspectRaw(code: string, ownerTin: string, fullCode: string | null): Promise<Record<string, { ok: boolean; data?: unknown; error?: string; status?: number }>> {
    const call = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
      try {
        return { ok: true, data: await this.request(method, path, body) };
      } catch (err) {
        if (err instanceof AslApiError) return { ok: false, error: err.message, status: err.status };
        throw err;
      }
    };
    return {
      ownerCheck: await call('POST', '/public/api/cod/nested-codes/owner-check', { codes: [code], ownerTin }),
      publicInfo: await call('POST', '/public/api/cod/public/codes', { codes: [code], addCodeHistory: true }),
      privateInfo: await call('POST', '/public/api/cod/private/codes', { codes: [code], addCodeHistory: true, addChildCodes: false }),
      ...(fullCode ? { verify: await call('POST', '/public/api/v1/code-verification/verify', [fullCode]) } : {}),
    };
  }

  /** §10.2: GTIN bo'yicha tovar tavsifi (nomi, tovar guruhi, holati). Yo'l hujjatda ikki xil yozilgan — `search-by-gtin` olindi. */
  async productsByGtin(gtin: string): Promise<{ id: string; gtin: string; name: string | null; productGroup: string | null; status: string | null; tnved: string | null }[]> {
    const data = (await this.request('GET', `/public/api/v1/product-registry/product/search-by-gtin?gtin=${encodeURIComponent(gtin)}&limit=10`)) as { products?: Record<string, any>[] } | null;
    return (data?.products ?? []).map((p) => ({
      id: String(p.id ?? ''),
      gtin: String(p.gtin ?? gtin),
      name: p.productName?.uz ?? p.productName?.ru ?? p.productName?.en ?? null,
      productGroup: p.pg?.value ?? null,
      status: p.status?.value ?? p.status?.code ?? null,
      tnved: p.tnved ?? null,
    }));
  }

  /**
   * «Kodni sinash» uchun: §10.2 qidiruvining birinchi natijasi va §10.3 to'liq kartochka (atributlar bilan) — ISHLOVSIZ.
   * Kartochka ID si avval §9.1 dagi `productId` dan, bo'lmasa §10.2 natijasidan olinadi. Har biri alohida: xato boshqasini to'xtatmaydi.
   */
  async productCardRaw(gtin: string | null, productId: string | null): Promise<{ search: { ok: boolean; data?: unknown; error?: string }; card: { ok: boolean; data?: unknown; error?: string } | null }> {
    const call = async (path: string) => {
      try {
        return { ok: true, data: await this.request('GET', path) };
      } catch (err) {
        if (err instanceof AslApiError) return { ok: false, error: err.message };
        throw err;
      }
    };
    const search = gtin
      ? await call(`/public/api/v1/product-registry/product/search-by-gtin?gtin=${encodeURIComponent(gtin)}&limit=10`)
      : { ok: false, error: "GTIN yo'q" };
    const found = search.ok ? ((search.data as { products?: { id?: string }[] } | null)?.products ?? [])[0] : undefined;
    const id = productId ?? (found?.id ? String(found.id) : null);
    const card = id ? await call(`/public/api/v1/product-registry/product/${encodeURIComponent(id)}`) : null;
    return { search: search.ok ? { ok: true, data: found ?? null } : search, card };
  }

  /**
   * §10.4: kartochkaga biriktirilgan fayl (mahsulot fotosurati). ID — `FILE_LIST` turidagi atribut qiymatidagi fayl nomi.
   * Hujjat ID ni aniq ko'rsatmaydi: avval nom kengaytmasi bilan, 404 bo'lsa kengaytmasiz so'raladi. Faqat rasm qaytariladi.
   */
  async productFile(fileName: string): Promise<{ contentType: string; bytes: Buffer }> {
    const ids = [fileName, fileName.replace(/\.[a-z0-9]{2,5}$/i, '')].filter((v, i, a) => a.indexOf(v) === i);
    let last: AslApiError | null = null;
    for (const id of ids) {
      let response: Response;
      try {
        response = await this.fetchImpl(new URL(`/public/api/v1/product-registry/file/${encodeURIComponent(id)}`, this.options.baseUrl), {
          headers: { authorization: `Bearer ${this.options.apiKey}`, accept: 'image/*' },
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000),
        });
      } catch {
        throw new AslApiError(0, "Asl Belgisidan rasmni olib bo'lmadi (internetni tekshiring)");
      }
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        let data: unknown = null;
        try { data = text ? JSON.parse(text) : null; } catch { data = null; }
        last = describeError(response.status, data, this.options.apiKey);
        if (response.status === 404 || response.status === 400) continue;
        throw last;
      }
      const contentType = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      const bytes = Buffer.from(await response.arrayBuffer());
      // Faqat rasm: boshqa turdagi javob brauzerga uzatilmaydi.
      const sniffed = contentType.startsWith('image/') ? contentType : sniffImage(bytes);
      if (!sniffed) throw new AslApiError(502, "Asl Belgisi rasm o'rniga boshqa turdagi fayl qaytardi");
      return { contentType: sniffed, bytes };
    }
    throw last ?? new AslApiError(404, 'Rasm topilmadi');
  }

  /** §12.1: ishtirokchi (masalan yetkazib beruvchi) Asl Belgisida ro'yxatdanmi va qaysi tovar guruhlari ulangan. */
  async partyStatus(tin: string): Promise<{ registered: boolean; name: string | null; productGroups: string[] }> {
    const data = (await this.request('GET', `/public/api/v1/party/parties/${encodeURIComponent(tin)}/status`)) as { tin?: string; name?: Record<string, string>; productGroups?: string[] } | null;
    return { registered: Boolean(data?.tin), name: data?.name?.uz ?? data?.name?.ru ?? null, productGroups: data?.productGroups ?? [] };
  }
}

/** Fayl boshidagi belgi bo'yicha rasm turi (sarlavha bo'lmasa). */
function sniffImage(b: Buffer): string | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length > 6 && b.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return null;
}

function emptyInfo(code: string, patch: Pick<AslCodeInfo, 'found' | 'ownedByUs'>): AslCodeInfo {
  return { code, status: null, extendedStatus: null, packageType: null, children: [], gtin: null, expirationDate: null, productSeries: null, verified: null, ...patch };
}

/** Egalik (§9.3) va ommaviy ma'lumot (§9.1) natijalarini bitta ko'rinishga birlashtiradi. */
export function mergeAslInfo(code: string, owner: AslCodeInfo | undefined, pub: AslCodeInfo | undefined, verified: boolean | null): AslCodeInfo | null {
  if (!owner && !pub) return null;
  const base = owner ?? emptyInfo(code, { found: true, ownedByUs: null });
  return {
    ...base,
    // §9.3 da boshqa egadagi kod uchun holat berilmaydi — §9.1 dan olamiz.
    status: base.status ?? pub?.status ?? null,
    extendedStatus: base.extendedStatus ?? pub?.extendedStatus ?? null,
    packageType: base.packageType ?? pub?.packageType ?? null,
    gtin: pub?.gtin ?? base.gtin,
    expirationDate: pub?.expirationDate ?? base.expirationDate,
    productSeries: pub?.productSeries ?? base.productSeries,
    verified,
  };
}
