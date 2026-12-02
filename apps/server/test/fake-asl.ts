/**
 * Soxta Asl Belgisi Open API (testlar uchun). Javob shakllari Open API v1.45.0 hujjatidagi misollardan olingan
 * (§2.1.4, §9.1, §9.2, §9.3, §9.4, §10.2, §10.3, §12.1). Haqiqiy tizim javobi bilan solishtirilmagan — docs/ASL-BELGISI.md.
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
  /** §9.1/§9.2 `codeHistory` (hujjat misoli shaklida). */
  history?: unknown[];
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
            return {
              code: c, packageType: info.packageType ?? 'UNIT', status: info.status, isHadExtendedCode: false,
              issuerShortInfo: { issuerTin: '307797292', issuerName: { uz: '"PHARM ISHLAB CHIQARUVCHI" MCHJ', ru: 'ООО "PHARM"' } },
              template: 'GS1_AISTR_ASYM_SHORT', productId: 'p-1', productGroupId: 7, categoryId: 'category_pharma_medicines',
              emissionDate: '2026-01-10T07:11:49.329Z', issueDate: '2026-01-12T07:12:15.133Z', productionDate: '2026-01-05T00:00:00Z',
              gtin: c.slice(2, 16), expirationDate: info.expirationDate, productSeries: info.productSeries,
              codeHistory: (body as { addCodeHistory?: boolean }).addCodeHistory ? info.history ?? [] : [],
            };
          }),
      );
    }

    // §9.2: faqat joriy egasi uchun; boshqa egadagi kod — 403 o'rniga `forbiddenCodes` (hujjat: yoki 307).
    if (url.pathname === '/public/api/cod/private/codes') {
      const { codes: asked } = body as { codes: string[] };
      const results = [];
      const forbiddenCodes = [];
      for (const c of asked) {
        const info = codes.get(c);
        if (!info) continue;
        if (info.owner !== options.tin) { forbiddenCodes.push(c); continue; }
        results.push({
          codeData: { code: c, status: info.status, template: 'GS1_AISTR_ASYM_SHORT', ...(info.extendedStatus ? { extendedStatus: info.extendedStatus } : {}) },
          productData: { productId: 'p-1', gtin: c.slice(2, 16), productGroupId: 7, categoryId: 'category_pharma_medicines', productionDate: '2026-01-05T00:00:00Z', expirationDate: info.expirationDate, productSeries: info.productSeries, manufacturerCountry: 'SI' },
          packageData: { packageType: info.packageType ?? 'UNIT', emptyPackage: false, parentCode: '00046012345678900099', actuallyPacked: 0, aggregateProductGroups: [], aggregateCategories: [] },
          markingData: { emissionDate: '2026-01-10T07:11:49.329Z', issueDate: '2026-01-12T07:12:15.133Z', issuerInfo: { issuerTin: '307797292', issuerName: { uz: '"PHARM ISHLAB CHIQARUVCHI" MCHJ' } }, emissionType: 'IMPORT' },
          turnoverData: { originalReleaseMethod: 'IMPORT', ownerInfo: { ownerTin: info.owner, ownerName: { uz: 'Shifo Farm MChJ' } }, customsDeclaration: { date: '2026-01-11', number: '26001/11012026/0001234', authorityCode: '26001' } },
          codeHistory: info.history ?? [],
        });
      }
      return reply(200, { results, forbiddenCodes });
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
      return reply(200, { hasNextPage: false, products: [{ id: 'p-1', gtin, tnved: '3004900002', productName: { uz: 'Amoksiklav 625 mg', ru: 'Амоксиклав' }, inn: '307797292', participantName: {}, pg: { value: 'pharma', name: { uz: 'Dori vositalari va tibbiy buyumlar' } }, productCategory: { value: 'category_pharma_medicines', name: { uz: 'Dori vositalari' } }, packageType: { value: 'unit', name: { uz: "Iste'mol qadog'i" } }, status: { value: 'PUBLISHED', name: { uz: 'Nashr etilgan' } }, languagesComplete: { uz: true, ru: true, en: false } }] });
    }

    // §10.3: to'liq kartochka (atributlar bilan). Atribut kodlari hujjatda ro'yxat qilinmagan — namunaviy.
    if (url.pathname === '/public/api/v1/product-registry/product/p-1') {
      return reply(200, {
        id: 'p-1', gtin: '04601234567893', inn: '307797292',
        tnved: { code: '3004900002', name: { uz: 'Dori vositalari, chakana savdo uchun qadoqlangan' } },
        productGroup: { code: 'pharma', name: { uz: 'Dori vositalari va tibbiy buyumlar' } },
        productCategory: { code: 'category_pharma_medicines', name: { uz: 'Dori vositalari' } },
        packageType: { code: 'UNIT', name: { uz: "Iste'mol qadog'i" } },
        status: { code: 'PUBLISHED', name: { uz: 'Nashr etilgan' } },
        scope: 'PUBLIC', createdAt: '2025-12-01T10:00:00Z',
        attributes: [
          { meta: { code: 'manufacturer', name: { uz: 'Ishlab chiqaruvchi' }, type: 'string' }, value: 'Lek d.d.' },
          { meta: { code: 'quantity_in_pack', name: { uz: 'Qadoqdagi soni' }, type: 'number' }, value: 14, unit: { code: 'pcs', name: { uz: 'dona' } } },
          { meta: { code: 'dosage_form', name: { uz: 'Dori shakli' }, type: 'enum' }, value: { code: 'tab', name: { uz: 'tabletka' } } },
          // Haqiqiy tizimda (2026-12-02) «Mahsulot fotosurati» qiymati shunday JSON ko'rinishida keldi.
          { meta: { code: 'product_photo', name: { uz: 'Mahsulot fotosurati' }, type: 'FILE_LIST' }, value: '{"files":[{"fileName":"6d816783-e1d6-4682-81b7-d8844678885e.png","hashType":"SHA3_256","signature":"ae79"}]}' },
        ],
      });
    }

    const party = /^\/public\/api\/v1\/party\/parties\/(\d+)\/status$/.exec(url.pathname);
    // §10.4: fayl ID si kengaytmasiz (biz avval kengaytma bilan so'raymiz — 404, keyin kengaytmasiz).
    if (url.pathname === '/public/api/v1/product-registry/file/6d816783-e1d6-4682-81b7-d8844678885e') {
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
    }

    const PARTIES: Record<string, string> = { '305555555': 'Grand Pharm MChJ', '307797292': '"PHARM ISHLAB CHIQARUVCHI" MCHJ' };
    if (party) return reply(200, PARTIES[party[1]!] ? { tin: party[1], name: { uz: PARTIES[party[1]!] }, productGroups: ['pharma', 'medicals'] } : {});

    return reply(404, [{ code: 'not-found', errorId: 'e-404', service: 'fake' }]);
  };

  return { codes, calls, state, fetchImpl };
}
