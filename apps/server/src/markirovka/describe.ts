/**
 * «Kodni sinash» oynasi uchun: Asl Belgisi javoblarini (§9.1 ommaviy, §9.2 batafsil, §9.3 egalik, §10.2/§10.3 tovar kartochkasi)
 * odam o'qiydigan bitta tuzilmaga yig'adi. Sof funksiyalar — tarmoqqa chiqmaydi.
 *
 * Maydon nomlari Open API v1.45.0 hujjatidagi tavsif va misollardan (docs/ASL-BELGISI.md). Haqiqiy javobda biror maydon
 * bo'lmasa — shunchaki ko'rsatilmaydi; noma'lum maydonlar yo'qolmaydi, ular ishlovsiz javobda (`raw`) turadi.
 */

/** Lokallashtirilgan nom (`{ uz, ru, en }`) → bitta satr: o'zbekcha, bo'lmasa ruscha, inglizcha, birinchisi. */
export function loc(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    for (const k of ['uz', 'ru', 'en']) if (typeof o[k] === 'string' && (o[k] as string).trim()) return (o[k] as string).trim();
    for (const v of Object.values(o)) if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

export interface AslParty { tin: string | null; name: string | null }
export interface AslNamed { code: string | null; name: string | null }

export interface AslCodeDetails {
  /** Kodning o'zi haqida (§9.1 + §9.2 birlashtirilgan; §9.2 bo'lsa u ustun). */
  code: {
    template: string | null;
    issuer: AslParty | null;
    contractor: AslParty | null;
    owner: AslParty | null;
    emissionType: string | null;
    emissionDate: string | null;
    issueDate: string | null;
    validationDate: string | null;
    utilisationDate: string | null;
    productionDate: string | null;
    expirationDate: string | null;
    productSeries: string | null;
    manufacturerCountry: string | null;
    productId: string | null;
    productGroupId: number | null;
    categoryId: string | null;
    originalReleaseMethod: string | null;
    withdrawalDate: string | null;
    withdrawalReason: string | null;
    partialQuantity: number | null;
    returnDate: string | null;
    returnReason: string | null;
    customsDeclaration: { date: string | null; number: string | null; authorityCode: string | null } | null;
    parentCode: string | null;
    actuallyPacked: number | null;
    emptyPackage: boolean | null;
    isHadExtendedCode: boolean | null;
    /** Quti/guruh ichidagi iste'mol qadoqlari soni kategoriya bo'yicha. */
    aggregateCategories: { categoryId: string; unitsNumber: number }[];
    aggregateProductGroups: { productGroupId: number; unitsNumber: number }[];
  } | null;
  /** Kod tarixi (faqat so'rov yuborgan ishtirokchi qilgan hodisalar — §9.1/§9.2 cheklovi). Eng yangisi birinchi. */
  history: {
    date: string | null;
    businessDate: string | null;
    eventType: string | null;
    documentType: string | null;
    externalDocId: string | null;
    sender: AslParty | null;
    receiver: AslParty | null;
    status: string | null;
    extendedStatus: string | null;
    stateChanged: boolean | null;
    /** Hodisaning o'ziga xos maydonlari (sabab, narx, qolgan miqdor, ota kod...) — kalit: hujjatdagi nom. */
    details: Record<string, string>;
  }[];
  /** Asl Belgisidagi tovar kartochkasi (§10.2 qidiruv + §10.3 to'liq kartochka). */
  card: {
    id: string | null;
    gtin: string | null;
    name: string | null;
    nameRu: string | null;
    applicant: AslParty | null;
    productGroup: AslNamed | null;
    category: AslNamed | null;
    tnved: AslNamed | null;
    packageType: AslNamed | null;
    status: AslNamed | null;
    scope: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    languagesComplete: string[];
    /** Kartochka atributlari (ishlab chiqaruvchi, qadoqdagi soni, doza... — tovar guruhiga qarab har xil). */
    attributes: { code: string; name: string; value: string; unit: string | null; files?: string[] }[];
  } | null;
}

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const first = <T>(...values: (T | null | undefined)[]): T | null => {
  for (const v of values) if (v !== null && v !== undefined) return v;
  return null;
};
function party(tin: unknown, name: unknown): AslParty | null {
  const t = str(tin);
  const n = loc(name);
  return t || n ? { tin: t, name: n } : null;
}
function named(v: unknown): AslNamed | null {
  if (typeof v === 'string') return { code: v, name: null };
  if (!isObj(v)) return null;
  const code = str(v.code) ?? str(v.value);
  const name = loc(v.name);
  return code || name ? { code, name } : null;
}

/** Atribut qiymatini satrga: matn, son, ha/yo'q, lokallashtirilgan nom, massiv. */
export function formatValue(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? 'ha' : 'yo\'q';
  if (typeof v === 'string' || typeof v === 'number') return String(v).trim() || null;
  if (Array.isArray(v)) {
    const parts = v.map(formatValue).filter((x): x is string => Boolean(x));
    return parts.length ? parts.join(', ') : null;
  }
  if (isObj(v)) {
    const n = loc(v.name);
    if (n) return n;
    const direct = loc(v);
    if (direct) return direct;
    const val = formatValue(v.value);
    if (val) return val;
    return JSON.stringify(v);
  }
  return null;
}

/** §9.1 javobidan shu kodga tegishli yozuv (javob — massiv). */
function pickPublic(data: unknown, code: string): Obj | null {
  const list = Array.isArray(data) ? data : [];
  return (list.find((r) => isObj(r) && r.code === code) ?? list.find(isObj) ?? null) as Obj | null;
}
/** §9.2 javobidan shu kodga tegishli yozuv (`results[].codeData.code`). */
function pickPrivate(data: unknown, code: string): Obj | null {
  const list = isObj(data) && Array.isArray(data.results) ? data.results : Array.isArray(data) ? data : [];
  return (list.find((r: unknown) => isObj(r) && isObj(r.codeData) && r.codeData.code === code) ?? list.find(isObj) ?? null) as Obj | null;
}
function pickOwnerCheck(data: unknown, code: string): Obj | null {
  const list = isObj(data) && Array.isArray(data.results) ? data.results : [];
  return (list.find((r: unknown) => isObj(r) && r.code === code) ?? null) as Obj | null;
}

/** Hodisa tavsifidagi (`eventDescription.event...ShortResponse`) maydonlarni tekis ro'yxatga: nom → qiymat. */
function flattenEvent(desc: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(desc)) return out;
  for (const inner of Object.values(desc)) {
    if (!isObj(inner)) continue;
    for (const [key, value] of Object.entries(inner)) {
      if (key === 'valuesBeforeCorrection' && isObj(value)) {
        for (const [k2, v2] of Object.entries(value)) {
          const f = formatValue(v2);
          if (f) out[`${k2}Before`] = f;
        }
        continue;
      }
      if (key === 'addedApplicationIdentifier' && Array.isArray(value)) {
        const f = value.filter(isObj).map((a) => `(${a.aiCode ?? '?'}) ${a.aiValue ?? ''}`.trim()).join(', ');
        if (f) out[key] = f;
        continue;
      }
      if (key === 'customsDeclaration' && isObj(value)) {
        const f = [str(value.number), str(value.date), str(value.authorityCode)].filter(Boolean).join(' · ');
        if (f) out[key] = f;
        continue;
      }
      // Nomlar alohida kalitda (`receiverName`) — STIR bilan birga ko'rsatiladi.
      if (key.endsWith('Name')) continue;
      const tinName = key.endsWith('Tin') ? loc((inner as Obj)[`${key.slice(0, -3)}Name`]) : null;
      const f = formatValue(value);
      if (f) out[key] = tinName ? `${f} (${tinName})` : f;
    }
  }
  return out;
}

function mapHistory(list: unknown): AslCodeDetails['history'] {
  if (!Array.isArray(list)) return [];
  const rows = list.filter(isObj).map((e) => ({
    date: str(e.eventDate),
    businessDate: str(e.eventBusinessDate),
    eventType: str(e.eventType),
    documentType: str(e.documentType),
    externalDocId: str(e.externalDocId),
    sender: party(e.senderTin, e.senderName),
    receiver: party(e.receiverTin, e.receiverName),
    status: str(e.eventChangedCodeStatus),
    extendedStatus: str(e.eventChangedCodeExtStatus),
    stateChanged: bool(e.codeStateChanged),
    details: flattenEvent(e.eventDescription),
  }));
  // Eng yangisi tepada.
  return rows.sort((a, b) => (b.date ?? b.businessDate ?? '').localeCompare(a.date ?? a.businessDate ?? ''));
}

function mapAggregate(list: unknown, key: 'categoryId' | 'productGroupId', conv: (v: unknown) => string | number | null): any[] {
  if (!Array.isArray(list)) return [];
  return list.filter(isObj).map((r) => ({ [key]: conv(r[key]), unitsNumber: num(r.unitsNumber) ?? 0 })).filter((r) => r[key] !== null);
}

/**
 * Kod ma'lumotlari: §9.2 (bo'lsa — egasi, sotilgan sana, bojxona...) + §9.1 (emitent, sanalar, tarix) + §9.3 (qadoq turi).
 * `raw` — `AslBelgisiClient.inspectRaw` natijasi.
 */
export function describeCode(code: string, raw: Record<string, { ok: boolean; data?: unknown }> | null): Pick<AslCodeDetails, 'code' | 'history'> {
  const pub = raw?.publicInfo?.ok ? pickPublic(raw.publicInfo.data, code) : null;
  const priv = raw?.privateInfo?.ok ? pickPrivate(raw.privateInfo.data, code) : null;
  const own = raw?.ownerCheck?.ok ? pickOwnerCheck(raw.ownerCheck.data, code) : null;
  if (!pub && !priv && !own) return { code: null, history: [] };
  const cd: Obj = isObj(priv?.codeData) ? priv!.codeData : {};
  const pd: Obj = isObj(priv?.productData) ? priv!.productData : {};
  const pk: Obj = isObj(priv?.packageData) ? priv!.packageData : {};
  const md: Obj = isObj(priv?.markingData) ? priv!.markingData : {};
  const td: Obj = isObj(priv?.turnoverData) ? priv!.turnoverData : {};
  const p: Obj = pub ?? {};
  const issuerInfo: Obj = isObj(md.issuerInfo) ? md.issuerInfo : isObj(p.issuerShortInfo) ? p.issuerShortInfo : isObj(own?.issuerShortInfo) ? own!.issuerShortInfo : {};
  const contractor: Obj = isObj(md.contractorInfo) ? md.contractorInfo : {};
  const owner: Obj = isObj(td.ownerInfo) ? td.ownerInfo : {};
  const customs: Obj | null = isObj(td.customsDeclaration) ? td.customsDeclaration : null;
  const aggCats = mapAggregate(pk.aggregateCategories ?? p.aggregateCategories, 'categoryId', str);
  const aggGroups = mapAggregate(pk.aggregateProductGroups ?? p.aggregateProductGroups, 'productGroupId', num);
  return {
    code: {
      template: first(str(cd.template), str(p.template)),
      issuer: party(issuerInfo.issuerTin, issuerInfo.issuerName),
      contractor: party(contractor.contractorTin, contractor.contractorName),
      owner: party(owner.ownerTin, owner.ownerName),
      emissionType: str(md.emissionType),
      emissionDate: first(str(md.emissionDate), str(p.emissionDate)),
      issueDate: first(str(md.issueDate), str(p.issueDate)),
      validationDate: str(md.validationDate),
      utilisationDate: str(md.utilisationDate),
      productionDate: first(str(pd.productionDate), str(p.productionDate)),
      expirationDate: first(str(pd.expirationDate), str(p.expirationDate)),
      productSeries: first(str(pd.productSeries), str(p.productSeries)),
      manufacturerCountry: first(str(pd.manufacturerCountry), str(td.manufacturerCountry)),
      productId: first(str(pd.productId), str(p.productId)),
      productGroupId: first(num(pd.productGroupId), num(p.productGroupId), num(own?.productGroupId)),
      categoryId: first(str(pd.categoryId), str(p.categoryId)),
      originalReleaseMethod: str(td.originalReleaseMethod),
      withdrawalDate: str(td.withdrawalDate),
      withdrawalReason: str(td.withdrawalReason),
      partialQuantity: num(td.partialQuantity),
      returnDate: str(td.returnDate),
      returnReason: str(td.returnReason),
      customsDeclaration: customs ? { date: str(customs.date), number: str(customs.number), authorityCode: str(customs.authorityCode) } : null,
      parentCode: str(pk.parentCode),
      actuallyPacked: num(pk.actuallyPacked),
      emptyPackage: bool(pk.emptyPackage),
      isHadExtendedCode: bool(p.isHadExtendedCode),
      aggregateCategories: aggCats,
      aggregateProductGroups: aggGroups,
    },
    history: mapHistory(Array.isArray(priv?.codeHistory) && priv!.codeHistory.length ? priv!.codeHistory : p.codeHistory),
  };
}

/** Tovar kartochkasi: §10.2 qidiruv natijasi (qisqa) va §10.3 to'liq kartochka (atributlar bilan). Ikkalasi ham ixtiyoriy. */
export function describeCard(search: unknown, full: unknown): AslCodeDetails['card'] {
  const s: Obj = isObj(search) ? search : {};
  const f: Obj = isObj(full) ? full : {};
  if (!Object.keys(s).length && !Object.keys(f).length) return null;
  const nameObj = isObj(s.productName) ? s.productName : isObj(f.productName) ? f.productName : null;
  const attributes: NonNullable<AslCodeDetails['card']>['attributes'] = [];
  const rawAttrs = Array.isArray(f.attributes) ? f.attributes : isObj(f.attributes) ? [f.attributes] : [];
  for (const a of rawAttrs) {
    if (!isObj(a)) continue;
    const meta: Obj = isObj(a.meta) ? a.meta : {};
    // FILE_LIST (masalan «Mahsulot fotosurati»): qiymat `{"files":[{"fileName":"<uuid>.png",...}]}` — obyekt yoki JSON satr.
    // Fayl nomlari §10.4 bilan rasmni olish uchun alohida beriladi (panel rasmni ko'rsatadi).
    const files = fileNames(a.value);
    if (files.length || String(meta.type ?? '').toUpperCase() === 'FILE_LIST') {
      if (!files.length) continue;
      attributes.push({ code: str(meta.code) ?? '', name: loc(meta.name) ?? str(meta.code) ?? '—', value: `${files.length} ta fayl`, unit: null, files });
      continue;
    }
    const value = formatValue(a.value);
    if (!value) continue;
    attributes.push({ code: str(meta.code) ?? '', name: loc(meta.name) ?? str(meta.code) ?? '—', value, unit: isObj(a.unit) ? loc(a.unit.name) ?? str(a.unit.code) : null });
  }
  const langs = isObj(s.languagesComplete) ? Object.entries(s.languagesComplete).filter(([, v]) => v === true).map(([k]) => k) : [];
  return {
    id: first(str(f.id), str(s.id)),
    gtin: first(str(f.gtin), str(s.gtin)),
    name: first(loc(nameObj), loc(f.name)),
    nameRu: nameObj && typeof nameObj.ru === 'string' && nameObj.ru !== loc(nameObj) ? nameObj.ru : null,
    applicant: party(first(str(f.inn), str(s.inn)), s.participantName ?? f.participantName),
    productGroup: named(f.productGroup) ?? named(s.pg),
    category: named(f.productCategory) ?? named(s.productCategory),
    tnved: named(f.tnved) ?? named(s.tnved),
    packageType: named(f.packageType) ?? named(s.packageType),
    status: named(f.status) ?? named(s.status),
    scope: str(f.scope),
    createdAt: str(f.createdAt),
    updatedAt: str(f.updatedAt),
    languagesComplete: langs,
    attributes,
  };
}

/** FILE_LIST atribut qiymatidan fayl nomlari (§10.4 uchun). Nom faqat xavfsiz belgilardan bo'lsa olinadi. */
export function fileNames(value: unknown): string[] {
  let v: unknown = value;
  if (typeof v === 'string' && v.trim().startsWith('{')) {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  const list: unknown[] = isObj(v) && Array.isArray(v.files) ? v.files : [];
  return list
    .map((f) => (isObj(f) ? str(f.fileName) ?? str(f.id) : str(f)))
    .filter((n): n is string => Boolean(n && /^[0-9A-Za-z-]{8,64}(\.[A-Za-z0-9]{2,5})?$/.test(n)));
}

/** Nomi noma'lum STIRlar (emitent, egasi, tarixdagi tomonlar, kartochka egasi) — §12.1 bilan nomini aniqlash uchun. */
export function tinsWithoutName(d: Pick<AslCodeDetails, 'code' | 'history' | 'card'>): string[] {
  const out = new Set<string>();
  const add = (p: AslParty | null | undefined) => { if (p?.tin && !p.name) out.add(p.tin); };
  add(d.code?.issuer); add(d.code?.owner); add(d.code?.contractor); add(d.card?.applicant);
  for (const h of d.history) { add(h.sender); add(h.receiver); }
  return [...out];
}

/** §12.1 dan topilgan nomlarni barcha joyga qo'yadi. */
export function fillPartyNames(d: Pick<AslCodeDetails, 'code' | 'history' | 'card'>, names: Map<string, string>): void {
  const fill = (p: AslParty | null | undefined) => { if (p?.tin && !p.name) p.name = names.get(p.tin) ?? null; };
  fill(d.code?.issuer); fill(d.code?.owner); fill(d.code?.contractor); fill(d.card?.applicant);
  for (const h of d.history) { fill(h.sender); fill(h.receiver); }
}
