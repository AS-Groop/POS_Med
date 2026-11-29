/**
 * GS1 DataMatrix (markirovka kodi) tahlili.
 *
 * Dori qadog'idagi "Asl Belgisi" kodi GS1 tuzilmasida keladi:
 *   01 + GTIN(14)  21 + seriya raqami  <GS>  91 + tekshiruv kaliti  <GS>  92 + kripto-dum
 * Ayrim ishlab chiqaruvchilar 17 (yaroqlilik muddati) va 10 (seriya/partiya) ni ham qo'shadi.
 *
 * Kodning "shaxsi" (identity) = GTIN + seriya raqami. Kripto-dum faqat haqiqiylikni
 * tekshirish uchun; chekka va EHFga kod TO'LIQ holda (skanerdan qanday o'qilgan bo'lsa)
 * uzatiladi, shuning uchun asl satr o'zgartirilmasdan saqlanadi.
 */

const GS = '\u001d';

/** Uzunligi qat'iy belgilangan AI lar (qiymat uzunligi). */
const FIXED_LENGTH: Record<string, number> = {
  '00': 18,
  '01': 14,
  '02': 14,
  '11': 6,
  '12': 6,
  '13': 6,
  '15': 6,
  '16': 6,
  '17': 6,
  '20': 2,
};

/** O'zgaruvchan uzunlikdagi, biz taniydigan AI lar va maksimal uzunligi. */
const VARIABLE_MAX: Record<string, number> = {
  '10': 20,
  '21': 20,
  '91': 90,
  '92': 90,
  '93': 90,
  '240': 30,
};

export interface ParsedMarkingCode {
  /** Skanerdan o'qilgan asl satr (simvologiya prefiksi olib tashlangan). */
  raw: string;
  gtin: string;
  serial: string;
  /** GTIN + seriya: bazada yagona kalit sifatida ishlatiladi. */
  identity: string;
  /** AI 10: ishlab chiqaruvchi seriyasi (partiya), bo'lsa. */
  batch?: string;
  /** AI 17: yaroqlilik muddati, ISO sana (yyyy-MM-dd), bo'lsa. */
  expiry?: string;
  /** AI 11: ishlab chiqarilgan sana, bo'lsa. */
  manufactured?: string;
  verificationKey?: string;
  cryptoTail?: string;
  /** Barcha o'qilgan AI lar. */
  elements: Record<string, string>;
}

export class Gs1ParseError extends Error {}

/** GTIN-8/12/13/14 nazorat raqamini tekshiradi. */
export function isValidGtin(code: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  let total = 0;
  digits.reverse().forEach((d, i) => {
    total += d * (i % 2 === 0 ? 3 : 1);
  });
  return (10 - (total % 10)) % 10 === check;
}

/** Shtrix-kodni 14 xonali GTIN ga keltiradi (chapdan nol bilan to'ldiradi). */
export function normalizeGtin(code: string): string {
  const digits = code.trim();
  if (!/^\d{8,14}$/.test(digits)) throw new Gs1ParseError(`Shtrix-kod noto'g'ri: "${code}"`);
  return digits.padStart(14, '0');
}

function yymmddToIso(value: string): string {
  if (!/^\d{6}$/.test(value)) throw new Gs1ParseError(`Sana noto'g'ri: "${value}"`);
  const yy = Number(value.slice(0, 2));
  const mm = Number(value.slice(2, 4));
  let dd = Number(value.slice(4, 6));
  // GS1 qoidasi: 00-49 → 20xx, 50-99 → 19xx (dori uchun amalda doim 20xx).
  const year = yy <= 49 ? 2000 + yy : 1900 + yy;
  if (mm < 1 || mm > 12) throw new Gs1ParseError(`Oy noto'g'ri: "${value}"`);
  // Kun "00" bo'lsa, oyning oxirgi kuni tushuniladi.
  const lastDay = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  if (dd === 0) dd = lastDay;
  if (dd > lastDay) throw new Gs1ParseError(`Kun noto'g'ri: "${value}"`);
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/**
 * Skanerdan kelgan satrni tozalaydi: simvologiya identifikatori (]d2, ]C1, ]Q3),
 * boshidagi FNC1 va klaviatura rejimidagi skanerlar GS o'rniga yuboradigan
 * belgilarni yagona ko'rinishga keltiradi.
 */
export function cleanScan(input: string): string {
  let text = input.replace(/[\r\n]+$/g, '');
  text = text.replace(/^\](d2|C1|Q3|e0)/, '');
  // Ba'zi skanerlar GS ni ko'rinadigan belgi bilan almashtiradi.
  text = text.replace(/\\x1d|\\u001d|<GS>|␝/gi, GS);
  while (text.startsWith(GS)) text = text.slice(1);
  return restoreSeparators(text);
}

/**
 * Klaviatura rejimidagi ko'p skanerlar GS ajratuvchisini umuman yubormaydi (yoki brauzer uni belgi sifatida
 * qabul qilmaydi) — kod bitta uzluksiz satr bo'lib keladi va o'zgaruvchan uzunlikdagi maydonlar chegarasi yo'qoladi.
 * Dori markirovkasining tuzilmasi esa qat'iy: 01 + GTIN(14), 21 + seriya(13), keyin 91 + kalit(4) va 92 + kripto-dum(44)
 * (qisqa ko'rinishi: 93 + kalit(4)). Satr aynan shu uzunliklarga tushsa, ajratuvchilar o'z joyiga qaytariladi.
 * Haqiqiy skanerdan olingan namuna (2026-11-28): 01046032760131092 1UW536O1UKO44D 91UZF0 92… — GS siz kelgan.
 */
function restoreSeparators(text: string): string {
  if (text.includes(GS) || text.startsWith('(')) return text;
  const full = /^(01\d{14}21[\x21-\x7e]{13})(91[\x21-\x7e]{4})(92[\x21-\x7e]{44})$/.exec(text);
  if (full) return `${full[1]}${GS}${full[2]}${GS}${full[3]}`;
  const short = /^(01\d{14}21[\x21-\x7e]{13})(93[\x21-\x7e]{4})$/.exec(text);
  if (short) return `${short[1]}${GS}${short[2]}`;
  return text;
}

/** Satr GS1 markirovka kodiga o'xshaydimi (oddiy shtrix-kod emasmi). */
export function looksLikeMarkingCode(input: string): boolean {
  const text = cleanScan(input);
  // GTIN dan keyin istalgan AI kelishi mumkin (21, 17, 10...). Oddiy shtrix-kod 14 raqamdan
  // uzun bo'lmaydi, shuning uchun "01 + 14 raqam + yana nimadir" markirovka kodi demakdir.
  return /^01\d{14}.{3,}/.test(text) || /^\(01\)\d{14}\(\d{2,3}\)/.test(text);
}

/** GS1 DataMatrix satrini tahlil qiladi. Tanib bo'lmasa Gs1ParseError tashlaydi. */
export function parseMarkingCode(input: string): ParsedMarkingCode {
  let text = cleanScan(input);
  if (!text) throw new Gs1ParseError("Bo'sh kod");

  // Qavsli (odam o'qiydigan) ko'rinish: (01)...(21)...
  if (text.startsWith('(')) {
    text = text.replace(/\((\d{2,3})\)/g, (_m, ai: string, offset: number) =>
      offset === 0 || FIXED_LENGTH[ai] !== undefined ? ai : `${GS}${ai}`,
    );
    // Qat'iy uzunlikdagi AI dan keyingi ortiqcha GS zarar qilmaydi, lekin
    // qat'iy AI oldidan qo'yilmagan GS o'zgaruvchan maydonni buzadi: yuqoridagi
    // almashtirish shu holatni hisobga oladi.
  }

  const elements: Record<string, string> = {};
  let pos = 0;
  while (pos < text.length) {
    if (text[pos] === GS) {
      pos += 1;
      continue;
    }
    const ai2 = text.slice(pos, pos + 2);
    const ai3 = text.slice(pos, pos + 3);
    let ai: string;
    if (FIXED_LENGTH[ai2] !== undefined || VARIABLE_MAX[ai2] !== undefined) ai = ai2;
    else if (VARIABLE_MAX[ai3] !== undefined) ai = ai3;
    else throw new Gs1ParseError(`Noma'lum AI: "${ai2}" (${pos}-pozitsiya)`);
    pos += ai.length;

    const fixed = FIXED_LENGTH[ai];
    let value: string;
    if (fixed !== undefined) {
      value = text.slice(pos, pos + fixed);
      if (value.length !== fixed || value.includes(GS)) {
        throw new Gs1ParseError(`AI ${ai} qiymati to'liq emas`);
      }
      pos += fixed;
    } else {
      const end = text.indexOf(GS, pos);
      value = end === -1 ? text.slice(pos) : text.slice(pos, end);
      pos = end === -1 ? text.length : end + 1;
      const max = VARIABLE_MAX[ai]!;
      if (value.length === 0 || value.length > max) {
        throw new Gs1ParseError(`AI ${ai} qiymati uzunligi noto'g'ri`);
      }
    }
    if (elements[ai] !== undefined) throw new Gs1ParseError(`AI ${ai} takrorlangan`);
    elements[ai] = value;
  }

  const gtin = elements['01'];
  const serial = elements['21'];
  if (!gtin) throw new Gs1ParseError('Kodda GTIN (01) yo\'q');
  if (!serial) throw new Gs1ParseError('Kodda seriya raqami (21) yo\'q');
  if (!isValidGtin(gtin)) throw new Gs1ParseError(`GTIN nazorat raqami noto'g'ri: ${gtin}`);

  const result: ParsedMarkingCode = {
    raw: cleanScan(input),
    gtin,
    serial,
    identity: `${gtin}${serial}`,
    elements,
  };
  if (elements['10']) result.batch = elements['10'];
  if (elements['17']) result.expiry = yymmddToIso(elements['17']);
  if (elements['11']) result.manufactured = yymmddToIso(elements['11']);
  if (elements['91']) result.verificationKey = elements['91'];
  if (elements['92']) result.cryptoTail = elements['92'];
  return result;
}

/**
 * Qidiruv maydoniga skanerlangan satrdan GTIN ni oladi: markirovka kodi (DataMatrix) bo'lsa undagi GTIN,
 * aks holda null (oddiy shtrix-kod va matn qidiruvi o'zgarishsiz qoladi). Kod to'liq tahlil qilinmasa ham
 * (masalan, GS ajratuvchisi yo'qolgan, kripto-dum boshqacha) boshidagi "01 + 14 raqam" nazorat raqami to'g'ri bo'lsa olinadi.
 */
export function gtinFromScan(input: string): string | null {
  const text = cleanScan(input.trim());
  if (!looksLikeMarkingCode(text)) return null;
  const parsed = tryParseMarkingCode(text);
  if (parsed) return parsed.gtin;
  const m = /^\(?01\)?(\d{14})/.exec(text);
  return m && isValidGtin(m[1]!) ? m[1]! : null;
}

/** Xatoni tashlamaydigan variant: tanib bo'lmasa null. */
export function tryParseMarkingCode(input: string): ParsedMarkingCode | null {
  try {
    return parseMarkingCode(input);
  } catch {
    return null;
  }
}

/** MXIK (IKPU) kodi: 17 ta raqam. */
export function isValidMxik(code: string): boolean {
  return /^\d{17}$/.test(code);
}

/** STIR (INN): yuridik shaxs 9 raqam; JShShIR (PINFL): 14 raqam. */
export function isValidTin(code: string): boolean {
  return /^\d{9}$/.test(code);
}
export function isValidPinfl(code: string): boolean {
  return /^\d{14}$/.test(code);
}
