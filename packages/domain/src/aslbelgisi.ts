/**
 * Asl Belgisi (milliy markirovka tizimi) bilan ishlashning sof qoidalari: kassa ham, tugun ham shu kodni ishlatadi.
 *
 * Manbalar (batafsil — docs/ASL-BELGISI.md):
 *  - Open API v1.45.0 (2026-09-14): §9.1 ommaviy ma'lumot, §9.3 egalik va quti ichidagi kodlar, §9.4 kripto-tekshiruv.
 *  - Sotuv tavsiyalari v5.0: sotilgan kod Asl Belgisiga fiskal chekdagi `label` rekviziti orqali boradi;
 *    dorilar uchun tavsiya etilgan `label` — identifikatsiya kodi: 01 + GTIN(14) + 21 + seriya(13) = 31 belgi.
 *
 * Bu yerda tarmoq yo'q: faqat kodni to'g'ri shaklga keltirish va API javobini "sotsa bo'ladimi" degan xulosaga aylantirish.
 */
import { cleanScan, tryParseMarkingCode } from './gs1.ts';

const GS = '\u001d';

/** Tekshiruv natijasi bilan nima qilinadi: sotuv/kirimni to'xtatish, faqat ogohlantirish yoki tekshirmaslik. */
export type AslMode = 'block' | 'warn' | 'off';

/** Kod holati (§13.15). */
export type AslCodeStatus = 'RECEIVED' | 'APPLIED' | 'INTRODUCED' | 'WITHDRAWN' | 'WRITTEN_OFF';

/**
 * API javobidan olingan, bir xil ko'rinishga keltirilgan kod ma'lumoti. Maydon `null` — u haqda ma'lumot olinmagan
 * (masalan egalik so'ralmagan yoki ommaviy ma'lumot olinmagan).
 */
export interface AslCodeInfo {
  /** So'ralgan identifikatsiya kodi (01+GTIN+21+seriya) yoki quti kodi. */
  code: string;
  /** Kod Asl Belgisida ro'yxatda bormi (§9.3 `missingCodes` ga tushmagan). */
  found: boolean;
  /** Joriy egasi biz (dorixona STIRi)mi. §9.3 `forbiddenCodes` → false. */
  ownedByUs: boolean | null;
  status: string | null;
  extendedStatus: string | null;
  /** UNIT, GROUP, SET, BOX_LV_1, BOX_LV_2, ACC. */
  packageType: string | null;
  /** Quti (agregat) ichidagi kodlar (§9.3 `children`). */
  children: string[];
  gtin: string | null;
  /** Yaroqlilik muddati, Toshkent sanasi (yyyy-MM-dd), §9.1 `expirationDate` dan. */
  expirationDate: string | null;
  /** Ishlab chiqaruvchi seriyasi (partiya), §9.1 `productSeries`. */
  productSeries: string | null;
  /** Kripto-tekshiruv (§9.4): true — haqiqiy, false — haqiqiy emas, null — tekshirilmagan. */
  verified: boolean | null;
}

export type AslIssueCode =
  | 'ASL_NOT_FOUND'
  | 'ASL_OTHER_OWNER'
  | 'ASL_WAIT_SHIPMENT'
  | 'ASL_NOT_INTRODUCED'
  | 'ASL_WITHDRAWN'
  | 'ASL_WRITTEN_OFF'
  | 'ASL_NOT_VERIFIED'
  | 'ASL_NOT_UNIT'
  | 'ASL_EXPIRED'
  | 'ASL_EXPIRY_MISMATCH'
  | 'ASL_SERIES_MISMATCH';

export interface AslIssue {
  code: AslIssueCode;
  /** negative — kod bilan muammo (sozlamaga qarab to'xtatadi); info — faqat ma'lumot uchun, hech narsani to'xtatmaydi. */
  severity: 'negative' | 'info';
  message: string;
}

/** ok — muammo yo'q; negative — kamida bitta salbiy belgi; unknown — tekshirib bo'lmadi (internet, kalit yo'q). */
export type AslVerdict = 'ok' | 'negative' | 'unknown';

export interface AslEvaluation {
  verdict: Exclude<AslVerdict, 'unknown'>;
  issues: AslIssue[];
}

export interface AslEvaluationContext {
  /** sale — kassada sotishdan oldin; receipt — kirimda qabul qilishdan oldin. */
  context: 'sale' | 'receipt';
  todayIso: string;
  /** Kirim qatoridagi yaroqlilik muddati va seriya (solishtirish uchun). */
  expectedExpiry?: string | null;
  expectedSeries?: string | null;
}

/** Tashkilot sozlamasidagi Asl Belgisi qoidalari (standart qiymatlar — DEFAULT_ASL_POLICY). */
export interface AslPolicy {
  /** Kassada salbiy natija: to'xtatish / ogohlantirish / tekshirmaslik. */
  sale: AslMode;
  /** Kirimda salbiy natija: o'tkazishni to'xtatish / ogohlantirish / tekshirmaslik. */
  receipt: AslMode;
  /** Kassa tugun javobini shuncha kutadi, keyin ichki tekshiruv bilan davom etadi (ms). */
  saleTimeoutMs: number;
  /** Tekshiruv natijasi shuncha daqiqa yangi hisoblanadi (qayta so'ralmaydi). */
  cacheMinutes: number;
  /** Kodning kripto-dumini ham tekshirish (§9.4, "Observer «Marking Codes»" roli kerak). */
  verifyCrypto: boolean;
}

export const DEFAULT_ASL_POLICY: AslPolicy = {
  // Qonunda (PQ-190) salbiy natija sotuvni to'xtatadi, lekin integratsiya hali haqiqiy tizimda sinalmagan:
  // standart — ogohlantirish, dorixona tayyor bo'lgach sozlamada `block` ga o'tkazadi (Aziz qarori kutilmoqda, DECISIONS.md).
  sale: 'warn',
  receipt: 'warn',
  saleTimeoutMs: 2000,
  cacheMinutes: 30,
  verifyCrypto: false,
};

/** Bitta so'rovdagi kodlar chegarasi (§1.4). */
export const ASL_LIMITS = { codesPerRequest: 1000, ownerCheckPerRequest: 100, minCodeLength: 20 } as const;

/**
 * Identifikatsiya kodi: 01 + GTIN + 21 + seriya (kripto-dumsiz). §9.2/§9.3 so'rovlari va chekdagi tavsiya etilgan `label` shu.
 * Kod o'qilmasa null.
 */
export function identificationCode(raw: string): string | null {
  const parsed = tryParseMarkingCode(raw);
  return parsed ? `01${parsed.gtin}21${parsed.serial}` : null;
}

/** Fiskal chekdagi `label` qiymati (A varianti, tavsiya etilgan shakl). Chekdagi har bir qadoq uchun bittadan. */
export function fiscalLabel(raw: string): string | null {
  return identificationCode(raw);
}

/**
 * `label` qiymatini OFD ga yuborishdan oldin tekshiradi (sotuv tavsiyalari §3). Xato matni yoki null.
 * Dorilar (seriya 13 belgi) uchun to'g'ri uzunlik: 31 (tavsiya) yoki GS larsiz hisoblaganda 83 (to'liq kod).
 */
export function validateFiscalLabel(label: string, options: { pharma?: boolean } = {}): string | null {
  if (/[^\x21-\x7e\u001d]/.test(label)) return 'Kodda lotin bo\'lmagan yoki bo\'sh joy belgisi bor';
  if (!/^01\d{14}21/.test(label)) return 'Kod 01 + GTIN(14) + 21 bilan boshlanishi kerak';
  const length = label.replaceAll(GS, '').length;
  if (length < 21) return 'Kod juda qisqa (kamida 21 belgi)';
  if (options.pharma && length !== 31 && length !== 83) return `Dori kodi uzunligi 31 yoki 83 bo'lishi kerak (hozir ${length})`;
  return null;
}

/**
 * Kripto-tekshiruv (§9.4) uchun to'liq kod: barcha GS ajratuvchilar o'z joyida. Kodda kripto-dum (91/92 yoki 93) bo'lmasa null —
 * masalan, quti ichidan API orqali olingan kodlarda faqat identifikatsiya qismi bo'ladi.
 */
export function fullMarkingCode(raw: string): string | null {
  const text = cleanScan(raw);
  const parsed = tryParseMarkingCode(text);
  if (!parsed) return null;
  if (!(parsed.elements['91'] && parsed.elements['92']) && !parsed.elements['93']) return null;
  return text;
}

/** Transport quti (SSCC: 00 + 18 raqam) yoki import agregat kodi (25 raqam, 0000 bilan): ichidagi kodlarni API dan olish mumkin. */
export function isAggregateCode(input: string): boolean {
  return /^00\d{18}(\d{5})?$/.test(cleanScan(input).replace(/^\(00\)/, '00'));
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** ISO vaqtni Toshkent sanasiga (UTC+05:00) aylantiradi: "2026-02-28T18:59:00Z" → "2026-02-28" (23:59 Toshkentda). */
export function tashkentDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + 5 * 3600_000).toISOString().slice(0, 10);
}

/** Asl Belgisi javobini xulosaga aylantiradi. Kassa va kirim uchun bitta qoida, xabar matnlari kontekstga mos. */
export function evaluateAslCode(info: AslCodeInfo, ctx: AslEvaluationContext): AslEvaluation {
  const issues: AslIssue[] = [];
  const negative = (code: AslIssueCode, message: string) => issues.push({ code, severity: 'negative', message });
  const note = (code: AslIssueCode, message: string) => issues.push({ code, severity: 'info', message });
  const sale = ctx.context === 'sale';

  if (!info.found) {
    // §9.1: ro'yxatda yo'q kod javobga kirmaydi; §9.3: missingCodes.
    negative('ASL_NOT_FOUND', 'Asl Belgisida bunday kod yo\'q (soxta yoki noto\'g\'ri o\'qilgan bo\'lishi mumkin)');
    return { verdict: 'negative', issues };
  }
  if (info.verified === false) negative('ASL_NOT_VERIFIED', 'Kodning himoya qismi (kripto-dum) Asl Belgisi tekshiruvidan o\'tmadi');

  switch (info.status) {
    case 'WITHDRAWN':
      negative('ASL_WITHDRAWN', 'Kod muomaladan chiqarilgan (avval sotilgan)');
      break;
    case 'WRITTEN_OFF':
      negative('ASL_WRITTEN_OFF', 'Kod hisobdan chiqarilgan');
      break;
    case 'RECEIVED':
    case 'APPLIED':
      negative('ASL_NOT_INTRODUCED', 'Tovar hali muomalaga kiritilmagan (ishlab chiqaruvchi yoki importyor bosqichida)');
      break;
    default:
      break;
  }

  if (info.extendedStatus === 'WAIT_SHIPMENT') {
    negative('ASL_WAIT_SHIPMENT', sale ? 'Kod hali qabul qilinmagan: yetkazib beruvchi hujjati (EHF) tasdiqlanmagan' : 'Kod qabulni kutmoqda: EHF ni Didox da tasdiqlang');
  } else if (info.ownedByUs === false) {
    negative('ASL_OTHER_OWNER', sale ? 'Kod Asl Belgisida boshqa tashkilot nomida: dorixonaga o\'tkazilmagan' : 'Kod hali sizning STIRingizga o\'tmagan: yetkazib beruvchi EHF ni yubordimi va u qabul qilindimi?');
  }

  if (sale && info.packageType && info.packageType !== 'UNIT') {
    negative('ASL_NOT_UNIT', 'Bu quti (guruh yoki transport) kodi: sotuvda har bir qadoq kodi skanerlanadi');
  }

  if (info.expirationDate) {
    if (info.expirationDate < ctx.todayIso.slice(0, 10)) negative('ASL_EXPIRED', `Asl Belgisi bo'yicha yaroqlilik muddati o'tgan (${info.expirationDate})`);
    if (ctx.expectedExpiry && info.expirationDate !== ctx.expectedExpiry.slice(0, 10)) {
      note('ASL_EXPIRY_MISMATCH', `Asl Belgisidagi muddat (${info.expirationDate}) qatordagidan (${ctx.expectedExpiry.slice(0, 10)}) farq qiladi`);
    }
  }
  if (info.productSeries && ctx.expectedSeries && normalizeSeries(info.productSeries) !== normalizeSeries(ctx.expectedSeries)) {
    note('ASL_SERIES_MISMATCH', `Asl Belgisidagi seriya (${info.productSeries}) qatordagidan (${ctx.expectedSeries}) farq qiladi`);
  }

  return { verdict: issues.some((i) => i.severity === 'negative') ? 'negative' : 'ok', issues };
}

function normalizeSeries(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '');
}
