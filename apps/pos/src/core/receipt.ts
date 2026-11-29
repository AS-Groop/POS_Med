/**
 * Chekning matn ko'rinishi (termoprinter, 55 mm dan keng qog'oz, 42 belgi).
 * Rekvizitlar davlat tilida. Sinov rejimida chek ochiq-oydin "FISKAL CHEK EMAS" deb
 * belgilanadi va unda fiskal belgi ham, QR-kod ham bo'lmaydi.
 */
import { type PosSale, type RegisterConfig, PRODUCT_NAME, PRODUCT_VERSION, formatSom, formatUnits, registerSerial } from '@pos-med/domain';

const WIDTH = 42;
const line = (ch = '-') => ch.repeat(WIDTH);
const center = (text: string) => ' '.repeat(Math.max(0, Math.floor((WIDTH - text.length) / 2))) + text;
const pair = (left: string, right: string) => {
  const space = WIDTH - left.length - right.length;
  return space >= 1 ? left + ' '.repeat(space) + right : `${left}\n${' '.repeat(Math.max(0, WIDTH - right.length))}${right}`;
};

const PAYMENT_LABEL = { cash: 'Naqd', card: 'Bank kartasi', qr: 'QR-kod orqali' } as const;
const CARD_LABEL = { personal: 'shaxsiy', corporate: 'korporativ', social: 'ijtimoiy' } as const;

/** Smena hisobotining chop etiladigan ko'rinishi uchun ma'lumot (engine.shiftReport natijasi). */
export interface ShiftReportData {
  openedAt: string; closedAt: string | null; cashierName: string; openingCash: number;
  saleCount: number; saleTotal: number; refundCount: number; refundTotal: number;
  cash: number; card: number; qr: number; vat: number; discount: number; nonFiscalCount: number;
  cashIn: number; cashOut: number; expectedCash: number; countedCash: number | null; difference: number | null;
}

const stamp = (iso: string) => iso.slice(0, 19).replace('T', ' ');

/**
 * Smena hisoboti (42 belgi). Bu kassaning ICHKI hisoboti: fiskal modulning Z-hisoboti emas va uning o'rnini
 * bosmaydi — shuning uchun har doim ochiq-oydin shunday deb belgilanadi (fiskal hujjatni taqlid qilmaslik qoidasi).
 */
export function renderShiftReport(r: ShiftReportData, config: RegisterConfig): string {
  const closed = r.closedAt !== null;
  const out: string[] = [];
  out.push(line('*'), center(closed ? 'SMENA YAKUNI HISOBOTI' : 'SMENA ORALIQ HISOBOTI (X)'), center('ICHKI HISOBOT - FISKAL HUJJAT EMAS'), line('*'));
  out.push(center(config.orgName), center(config.branchName), `STIR: ${config.orgTin}`);
  out.push(pair('Kassa:', config.registerName), pair('Seriya raqami:', registerSerial(config.registerId)), pair('Kassir:', r.cashierName));
  out.push(pair('Smena ochilgan:', stamp(r.openedAt)));
  out.push(closed ? pair('Smena yopilgan:', stamp(r.closedAt!)) : pair('Holati:', 'ochiq'), line());
  out.push(pair(`Sotuv cheklari (${r.saleCount} ta):`, formatSom(r.saleTotal)));
  out.push(pair(`Qaytarish cheklari (${r.refundCount} ta):`, formatSom(r.refundTotal)));
  out.push(pair('Sof savdo:', formatSom(r.saleTotal - r.refundTotal)));
  out.push(pair('Chegirmalar:', formatSom(r.discount)), pair('Shu jumladan QQS:', formatSom(r.vat)), line());
  out.push(pair('Naqd:', formatSom(r.cash)), pair('Bank kartasi:', formatSom(r.card)), pair('QR-kod orqali:', formatSom(r.qr)), line());
  out.push(pair("Boshlang'ich naqd pul:", formatSom(r.openingCash)));
  out.push(pair('Kassaga kiritilgan:', formatSom(r.cashIn)), pair('Kassadan chiqarilgan:', formatSom(r.cashOut)));
  out.push(pair("Kassada bo'lishi kerak:", formatSom(r.expectedCash)));
  if (r.countedCash !== null && r.difference !== null) {
    out.push(pair('Sanalgan:', formatSom(r.countedCash)));
    out.push(pair(r.difference === 0 ? 'Farq:' : r.difference > 0 ? 'Ortiqcha:' : 'Kamomad:', formatSom(Math.abs(r.difference))));
  }
  out.push(line());
  if (r.nonFiscalCount > 0) out.push(`Sinov rejimidagi (fiskal emas) cheklar: ${r.nonFiscalCount}`);
  if (closed) out.push('', 'Kassir imzosi: ____________________', '', 'Mudir imzosi:  ____________________');
  return out.join('\n');
}

export interface ReceiptProductInfo {
  name: string;
  unitName: string;
  mxikCode: string | null;
  barcode: string | null;
}

export function renderReceipt(sale: PosSale, config: RegisterConfig, cashierName: string, products: Map<string, ReceiptProductInfo>): string {
  const out: string[] = [];
  const test = sale.fiscal.mode === 'test';
  if (test) out.push(line('*'), center('SINOV REJIMI'), center('FISKAL CHEK EMAS'), line('*'));
  out.push(center(config.orgName), center(config.branchName), center(config.branchAddress), `STIR: ${config.orgTin}`);
  out.push(pair(sale.type === 'sale' ? 'SOTUV CHEKI' : 'QAYTARISH CHEKI', `№ ${sale.number}`));
  out.push(pair('Sana:', sale.createdAt.slice(0, 19).replace('T', ' ')));
  out.push(pair('Kassa:', config.registerName), pair('Kassa seriya raqami:', registerSerial(config.registerId)), pair('Kassir:', cashierName), line());

  sale.lines.forEach((l, i) => {
    const p = products.get(l.productId);
    out.push(`${i + 1}. ${p?.name ?? l.productId}`);
    if (p?.mxikCode) out.push(`   MXIK: ${p.mxikCode}`);
    if (p?.barcode) out.push(`   Shtrix-kod: ${p.barcode}`);
    out.push(pair(`   ${formatUnits(l.units, l.packSize, p?.unitName)} x ${formatSom(l.packPrice)}`, formatSom(l.gross)));
    if (l.discount > 0) out.push(pair('   Chegirma:', `-${formatSom(l.discount)}`));
    out.push(pair(l.vatRateBp === 0 ? '   QQSsiz' : `   QQS ${l.vatRateBp / 100}%:`, l.vatRateBp === 0 ? '' : formatSom(l.vat)));
    for (const code of l.markingCodes) out.push(`   MK: ${code.replace(/\u001d/g, ' ').slice(0, 34)}`);
  });

  out.push(line(), pair('JAMI:', formatSom(sale.total)));
  if (sale.discountTotal > 0) out.push(pair('Chegirma jami:', formatSom(sale.discountTotal)));
  out.push(pair('Shu jumladan QQS:', formatSom(sale.vatTotal)));
  for (const p of sale.payments) {
    out.push(pair(`${PAYMENT_LABEL[p.method]}${p.cardType ? ` (${CARD_LABEL[p.cardType]})` : ''}:`, formatSom(p.amount)));
    if (p.rrn) out.push(pair('   RRN:', p.rrn));
  }
  if (sale.change > 0) out.push(pair('Qaytim:', formatSom(sale.change)));
  out.push(line());

  if (sale.fiscal.mode === 'fiscal') {
    out.push(pair('Fiskal modul:', sale.fiscal.moduleSerial), pair('Chek raqami:', sale.fiscal.receiptSeq), pair('Fiskal belgi:', sale.fiscal.fiscalSign));
    out.push(`[QR] ${sale.fiscal.qrUrl}`);
  } else {
    out.push(center('Fiskal modul ulanmagan.'), center('Bu hujjat fiskal chek hisoblanmaydi.'), line('*'));
  }
  out.push(center(`${PRODUCT_NAME} ${PRODUCT_VERSION}`));
  return out.join('\n');
}
