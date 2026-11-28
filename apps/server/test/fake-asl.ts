/**
 * Soxta Asl Belgisi Open API (testlar uchun). Javob shakllari Open API v1.45.0 hujjatidagi misollardan olingan
 * (§2.1.4, §9.1, §9.3, §9.4, §10.2, §12.1). Haqiqiy tizim javobi bilan solishtirilmagan — docs/ASL-BELGISI.md.
 */
export interface FakeCode {
  owner: string;
  status: 'RECEIVED' | 'APPLIED' | 'INTRODUCED' | 'WITHDRAWN' | 'WRITTEN_OFF';
  extendedStatus?: string;
  packageType?: string;
  expirationDate?: string;
  productSeries?: string;
  children?: string[];
  /** §9.4 natijasi. */
  authentic?: boolean;
}

export function createFakeAsl(options: { apiKey: string; tin: string; expiresOn?: string }) {
  const codes = new Map<string, FakeCode>();
  const calls: { path: string; body: unknown }[] = [];
  const state = { online: true, delayMs: 0, status: 200 };

  const fetchImpl: typeof fetch = async (input, init) => {
    if (!state.online) throw new TypeError('fetch failed');
    if (state.delayMs) {
      const signal = init?.signal;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, state.delayMs);
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
        });
      });
    }
    const url = new URL(String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path: url.pathname, body });
    const headers = new Headers(init?.headers);
    const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    if (state.status !== 200) return reply(state.status, [{ code: 'error', errorId: 'e-1', service: 'fake', context: { description: 'xato' } }]);
    if (headers.get('authorization') !== `Bearer ${options.apiKey}`) {
      return reply(401, [{ code: 'access-denied', errorId: 'e-401', service: 'cod-reader', context: { description: 'Provided token isn\'t active', Authorization: headers.get('authorization') } }]);
    }

    const keyCheck = /^\/public\/api\/v1\/party\/parties\/(\d+)\/api-keys\/check$/.exec(url.pathname);
    if (keyCheck) return reply(200, keyCheck[1] === options.tin ? { isTinCorrect: true, expiresOn: options.expiresOn ?? '2027-02-01T23:59:59Z' } : { isTinCorrect: false });

    if (url.pathname === '/public/api/cod/nested-codes/owner-check') {
      const { codes: asked, ownerTin } = body as { codes: string[]; ownerTin: string };
      const results = [];
      const forbiddenCodes = [];
      const missingCodes = [];
      for (const c of asked) {
        const info = codes.get(c);
        if (!info) missingCodes.push(c);
        else if (info.owner !== ownerTin) forbiddenCodes.push(c);
        else results.push({ code: c, packageType: info.packageType ?? 'UNIT', status: info.status, ...(info.extendedStatus ? { extendedStatus: info.extendedStatus } : {}), issuerShortInfo: { issuerTin: '307797292', issuerName: { uz: 'Ishlab chiqaruvchi' } }, productGroupId: 7, children: info.children ?? [] });
      }
      return reply(200, { results, forbiddenCodes, missingCodes });
    }

    if (url.pathname === '/public/api/cod/public/codes') {
      const { codes: asked } = body as { codes: string[] };
      return reply(
        200,
        asked
          .filter((c) => codes.has(c) && codes.get(c)!.status !== 'WITHDRAWN')
          .map((c) => {
            const info = codes.get(c)!;
            return { code: c, packageType: info.packageType ?? 'UNIT', status: info.status, isHadExtendedCode: false, issuerShortInfo: { issuerTin: '307797292', issuerName: {} }, gtin: c.slice(2, 16), expirationDate: info.expirationDate, productSeries: info.productSeries, codeHistory: [] };
          }),
      );
    }

    if (url.pathname === '/public/api/v1/code-verification/verify') {
      return reply(200, (body as string[]).map((full) => {
        const ic = full.split('\u001d')[0]!;
        const info = codes.get(ic);
        return { code: full, verified: Boolean(info && info.authentic !== false), productGroup: info ? 7 : null };
      }));
    }

    if (url.pathname === '/public/api/v1/product-registry/product/search-by-gtin') {
      const gtin = url.searchParams.get('gtin');
      return reply(200, { hasNextPage: false, products: [{ id: 'p-1', gtin, tnved: '3004900002', productName: { uz: 'Amoksiklav 625 mg', ru: 'Амоксиклав' }, pg: { value: 'pharma', name: {} }, status: { value: 'PUBLISHED', name: {} } }] });
    }

    const party = /^\/public\/api\/v1\/party\/parties\/(\d+)\/status$/.exec(url.pathname);
    if (party) return reply(200, party[1] === '305555555' ? { tin: party[1], name: { uz: 'Grand Pharm MChJ' }, productGroups: ['pharma', 'medicals'] } : {});

    return reply(404, [{ code: 'not-found', errorId: 'e-404', service: 'fake' }]);
  };

  return { codes, calls, state, fetchImpl };
}
