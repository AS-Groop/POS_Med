/**
 * Chekning matn ko'rinishi (termoprinter). Rekvizitlar 943-son qaror, 1-ilova 7-band bo'yicha, davlat tilida.
 *
 * O'lcham (7-band): qog'oz kengligi kamida 55 mm, harf balandligi kamida 2 mm. Shuning uchun chek printerning A shriftiga
 * (12×24 nuqta, 203 dpi da katta harf ≈ 2,1–2,6 mm) mo'ljallangan: 58 mm qog'ozda 32 belgi, 80 mm da 48 belgi
 * (`RECEIPT_WIDTH_58` / `RECEIPT_WIDTH_80`). B shrift (9×17) harfi 2 mm dan past — ishlatilmaydi.
 *
 * Sinov rejimida chek ochiq-oydin "FISKAL CHEK EMAS" deb belgilanadi va unda fiskal belgi ham, QR-kod ham bo'lmaydi.
 * Fiskal chekda QR-kod `[QR] <havola>` qatori bilan beriladi — printer uni kamida 30×30 mm QR qilib chizadi (printer.ts).
 */
import {
  CORRECTION_REASON_UZ,
  PAYMENT_FORM_UZ,
  type PosSale,
  type RegisterConfig,
  PRODUCT_NAME,
  PRODUCT_VERSION,
  formatSom,
  formatUnits,
  paymentForm,
  registerSerial,
} from '@pos-med/domain';

/** 58 mm qog'oz, A shrift: 384 nuqta / 12 = 32 belgi. */
export const RECEIPT_WIDTH_58 = 32;
/** 80 mm qog'oz, A shrift: 576 nuqta / 12 = 48 belgi. */
export const RECEIPT_WIDTH_80 = 48;
/** Chekdagi QR-kod qatori belgisi: printer shu qatordan keyingi havolani QR qilib chizadi. */
export const QR_MARK = '[QR] ';

class Layout {
  constructor(readonly width: number) {}
  line(ch = '-') {
    return ch.repeat(this.width);
  }
  center(text: string) {
    return this.wrap(text).map((t) => ' '.repeat(Math.max(0, Math.floor((this.width - t.length) / 2))) + t).join('\n');
  }
  pair(left: string, right: string) {
    const space = this.width - left.length - right.length;
    if (space >= 1) return left + ' '.repeat(space) + right;
    return [...this.wrap(left), ...this.wrap(right).map((r) => ' '.repeat(Math.max(0, this.width - r.length)) + r)].join('\n');
  }
  /** Uzun matnni so'zlar bo'yicha qatorlarga bo'ladi (`indent` — davomi qatorlar uchun chekinish). */
  wrap(text: string, indent = '') {
    const out: string[] = [];
    let cur = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const candidate = cur ? `${cur} ${word}` : word;
      if (candidate.length <= this.width) cur = candidate;
      else {
        if (cur) out.push(cur);
        let w = (out.length ? indent : '') + word;
        while (w.length > this.width) {
          out.push(w.slice(0, this.width));
          w = indent + w.slice(this.width);
        }
        cur = w;
      }
    }
    if (cur || out.length === 0) out.push(cur);
    return out;
  }
}

const PAYMENT_LABEL = { cash: 'Naqd', card: 'Bank kartasi', qr: "QR-kodli to'lov" } as const;
const CARD_LABEL = { personal: 'shaxsiy', corporate: 'korporativ', social: 'ijtimoiy' } as const;

/** Smena hisobotining chop etiladigan ko'rinishi uchun ma'lumot (engine.shiftReport natijasi). */
export interface ShiftReportData {
  openedAt: string; closedAt: string | null; cashierName: string; openingCash: number;
  saleCount: number; saleTotal: number; refundCount: number; refundTotal: number;
  cash: number; card: number; qr: number; vat: number; discount: number; nonFiscalCount: number;
  cashIn: number; cashOut: number; expectedCash: number; countedCash: number | null; difference: number | null;
  /** Fiskal modul qaytargan Z-hisobot rekvizitlari (bo'lsa). */
  zReport?: { moduleSerial: string; number: string; receiptCount: number; fiscalSign?: string } | null;
  correctionCount?: number;
}

const stamp = (iso: string) => iso.slice(0, 19).replace('T', ' ');

/**
 * Smena hisoboti. Bu kassaning ICHKI hisoboti: fiskal modulning Z-hisoboti emas va uning o'rnini bosmaydi — shuning
 * uchun har doim ochiq-oydin shunday deb belgilanadi (fiskal hujjatni taqlid qilmaslik qoidasi). Fiskal modul Z-hisobot
 * qaytargan bo'lsa, uning raqami va modul seriyasi alohida qatorda ko'rsatiladi (modul ma'lumoti, kassa yaratmaydi).
 */
export function renderShiftReport(r: ShiftReportData, config: RegisterConfig, width = RECEIPT_WIDTH_58): string {
  const L = new Layout(width);
  const closed = r.closedAt !== null;
  const out: string[] = [];
  out.push(L.line('*'), L.center(closed ? 'SMENA YAKUNI HISOBOTI' : 'SMENA ORALIQ HISOBOTI (X)'), ...(width >= 34 ? [L.center('ICHKI HISOBOT - FISKAL HUJJAT EMAS')] : [L.center('ICHKI HISOBOT'), L.center('FISKAL HUJJAT EMAS')]), L.line('*'));
  out.push(L.center(config.orgName), L.center(config.branchName), `STIR: ${config.orgTin}`);
  out.push(L.pair('Kassa:', config.registerName), L.pair('Seriya raqami:', registerSerial(config.registerId)), L.pair('Kassir:', r.cashierName));
  out.push(L.pair('Smena ochilgan:', stamp(r.openedAt)));
  out.push(closed ? L.pair('Smena yopilgan:', stamp(r.closedAt!)) : L.pair('Holati:', 'ochiq'), L.line());
  out.push(L.pair(`Sotuv cheklari (${r.saleCount} ta):`, formatSom(r.saleTotal)));
  if (r.correctionCount) out.push(L.pair('  shu jumladan tuzatuvchi:', `${r.correctionCount} ta`));
  out.push(L.pair(`Qaytarish cheklari (${r.refundCount} ta):`, formatSom(r.refundTotal)));
  out.push(L.pair('Sof savdo:', formatSom(r.saleTotal - r.refundTotal)));
  out.push(L.pair('Chegirmalar:', formatSom(r.discount)), L.pair('Shu jumladan QQS:', formatSom(r.vat)), L.line());
  out.push(L.pair('Naqd:', formatSom(r.cash)), L.pair('Bank kartalari:', formatSom(r.card)), L.pair("QR-kodli to'lov:", formatSom(r.qr)), L.line());
  out.push(L.pair("Boshlang'ich naqd pul:", formatSom(r.openingCash)));
  out.push(L.pair('Kassaga kiritilgan:', formatSom(r.cashIn)), L.pair('Kassadan chiqarilgan:', formatSom(r.cashOut)));
  out.push(L.pair("Kassada bo'lishi kerak:", formatSom(r.expectedCash)));
  if (r.countedCash !== null && r.difference !== null) {
    out.push(L.pair('Sanalgan:', formatSom(r.countedCash)));
    out.push(L.pair(r.difference === 0 ? 'Farq:' : r.difference > 0 ? 'Ortiqcha:' : 'Kamomad:', formatSom(Math.abs(r.difference))));
  }
  out.push(L.line());
  if (r.zReport) {
    out.push(L.pair('Fiskal modul:', r.zReport.moduleSerial), L.pair('Z-hisobot raqami:', r.zReport.number), L.pair('Moduldagi cheklar:', String(r.zReport.receiptCount)));
    if (r.zReport.fiscalSign) out.push(L.pair('Fiskal belgi:', r.zReport.fiscalSign));
    out.push(L.line());
  }
  if (r.nonFiscalCount > 0) out.push(...L.wrap(`Sinov rejimidagi (fiskal emas) cheklar: ${r.nonFiscalCount}`));
  if (closed) out.push('', 'Kassir imzosi: ______________', '', 'Mudir imzosi:  ______________');
  return out.join('\n');
}

export interface ReceiptProductInfo {
  name: string;
  unitName: string;
  mxikCode: string | null;
  barcode: string | null;
  /** MXIK bo'yicha o'lchov birligi (qadoq) kodi — tasnif.soliq.uz. */
  packageCode?: string | null;
}

export interface ReceiptOptions {
  /** Qator kengligi, belgi (standart — 58 mm qog'oz). */
  width?: number;
  /** Qaytarish chekida asl sotuv chekining raqami. */
  originalNumber?: number | null;
}

/**
 * Kassa cheki. Rekvizitlar tartibi va nomlari — 943-son qaror, 1-ilova 7-band (raqamlar izohda):
 * nom (4), STIR (5), manzil (6), chek raqami (2), seriya raqami (3), tovar nomi (10), markirovka (11), MXIK o'lchov birligi
 * (12), shtrix-kod (13), miqdor (14), narx (15), QQS stavkasi va summasi (16, 17), to'lov shakli (18), jami (19), jami QQS
 * (20), sana va vaqt (21), to'lov turi (22), karta turi (1), ijtimoiy karta (8), tranzaksiya raqami (9), fiskal modul
 * raqami (23), fiskal belgi (24), QR-kod (25). Komitent STIRi (7) — dorixonada komission savdo yo'q, chekda chiqmaydi.
 */
export function renderReceipt(sale: PosSale, config: RegisterConfig, cashierName: string, products: Map<string, ReceiptProductInfo>, opts: ReceiptOptions = {}): string {
  const L = new Layout(opts.width ?? RECEIPT_WIDTH_58);
  const out: string[] = [];
  const test = sale.fiscal.mode === 'test';
  if (test) out.push(L.line('*'), L.center('SINOV REJIMI'), L.center('FISKAL CHEK EMAS'), L.line('*'));
  out.push(L.center(config.orgName), L.center(config.branchName), L.center(config.branchAddress), `STIR: ${config.orgTin}`);
  const title = sale.type === 'refund' ? 'QAYTARISH CHEKI' : sale.correction ? 'TUZATUVCHI CHEK' : 'SOTUV CHEKI';
  out.push(L.pair(title, `№ ${sale.number}`));
  out.push(L.pair("To'lov turi:", sale.type === 'refund' ? 'Qaytarish' : 'Sotuv'));
  out.push(L.pair('Sana:', stamp(sale.createdAt)));
  out.push(L.pair('Kassa:', config.registerName), L.pair('Seriya raqami:', registerSerial(config.registerId)), L.pair('Kassir:', cashierName));
  if (sale.type === 'refund' && opts.originalNumber) out.push(L.pair('Asl chek:', `№ ${opts.originalNumber}`));
  if (sale.type === 'refund' && sale.refundBuyer) out.push(...L.wrap(`Xaridor: ${sale.refundBuyer}`, '  '));
  if (sale.correction) {
    out.push(...L.wrap(`Tuzatish sababi: ${CORRECTION_REASON_UZ[sale.correction.reason]}`, '  '));
    out.push(...L.wrap(`Asos: ${sale.correction.basis}`, '  '), L.pair('Hisob-kitob sanasi:', sale.correction.settledOn));
  }
  out.push(L.line());

  sale.lines.forEach((l, i) => {
    const p = products.get(l.productId);
    out.push(...L.wrap(`${i + 1}. ${p?.name ?? l.productId}`, '   '));
    if (p?.mxikCode) out.push(L.pair('   MXIK:', p.mxikCode));
    if (p?.packageCode) out.push(L.pair("   O'lchov birligi (MXIK):", p.packageCode));
    if (p?.barcode) out.push(L.pair('   Shtrix-kod:', p.barcode));
    out.push(L.pair(`   ${formatUnits(l.units, l.packSize, p?.unitName)} x`, formatSom(l.packPrice)));
    out.push(L.pair('   Summa:', formatSom(l.gross)));
    if (l.discount > 0) out.push(L.pair('   Chegirma:', `-${formatSom(l.discount)}`));
    out.push(l.vatRateBp === 0 ? L.pair('   QQS:', 'QQSsiz') : L.pair(`   QQS ${l.vatRateBp / 100}%:`, formatSom(l.vat)));
    if (l.prescription?.number) out.push(L.pair('   Retsept ID:', l.prescription.number));
    for (const code of l.markingCodes) out.push(...L.wrap(`   MK: ${code.replace(/\u001d/g, ' ')}`, '   '));
  });

  out.push(L.line(), L.pair('JAMI:', formatSom(sale.total)));
  if (sale.discountTotal > 0) out.push(L.pair('Chegirma jami:', formatSom(sale.discountTotal)));
  out.push(L.pair('Shu jumladan QQS:', formatSom(sale.vatTotal)));
  out.push(L.pair("To'lov shakli:", PAYMENT_FORM_UZ[paymentForm(sale.payments)]));
  for (const p of sale.payments) {
    out.push(L.pair(`${PAYMENT_LABEL[p.method]}${p.cardType ? ` (${CARD_LABEL[p.cardType]})` : ''}:`, formatSom(p.amount)));
    if (p.rrn) out.push(L.pair('   Tranzaksiya raqami:', p.rrn));
    if (p.socialCardMasked) out.push(L.pair('   Ijtimoiy karta:', p.socialCardMasked));
  }
  if (sale.change > 0) out.push(L.pair('Qaytim:', formatSom(sale.change)));
  out.push(L.line());

  if (sale.fiscal.mode === 'fiscal') {
    out.push(L.pair('Fiskal modul:', sale.fiscal.moduleSerial), L.pair('Fiskal chek raqami:', sale.fiscal.receiptSeq), L.pair('Fiskal belgi:', sale.fiscal.fiscalSign));
    out.push(`${QR_MARK}${sale.fiscal.qrUrl}`);
  } else {
    out.push(L.center('Fiskal modul ulanmagan.'), L.center('Bu hujjat fiskal chek hisoblanmaydi.'), L.line('*'));
  }
  out.push(L.center(`${PRODUCT_NAME} ${PRODUCT_VERSION}`));
  return out.join('\n');
}
