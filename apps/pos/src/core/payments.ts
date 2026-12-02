/**
 * NAQD BO'LMAGAN TO'LOVNI QABUL QILISH — ULANISH NUQTASI
 * =====================================================
 * 943-son qaror (VM 393, 20.07.2026 tahriri):
 *  - 1-ilova 6-band: reyestrdagi kassa bank kartalaridan to'lov qabul qilish tizimlariga majburiy ulanadi;
 *  - 2-ilova 6-band: "barcha bank kartalari va QR-kodlar orqali to'lovni to'g'ridan-to'g'ri shu qurilma orqali qabul
 *    qilish imkoniyati" va "banklarda generatsiya qilingan yagona QR-kodni shakllantirish axborot tizimi hamda elektron
 *    to'lov tizimlariga majburiy ulanish".
 *
 * HOZIRGI HOLAT (2026-12-02): haqiqiy drayver YO'Q.
 *  - Bank terminali (PIN-pad): O'zbekistonda ochiq protokol yo'q, integratsiya hujjati bank/Humo/Uzcard bilan shartnoma
 *    asosida beriladi (loyiha fayllari: pin-pad/PIN-PAD-INTEGRATSIYA.md).
 *  - Yagona QR (UzQR): API kaliti uzqr.uz kabinetida E-IMZO bilan yaratiladi, spetsifikatsiya bank/operator orqali
 *    (qr-tolov/QR-TOLOV-TADQIQOT.md).
 * Shuning uchun kassir to'lovni terminalda/QR orqali alohida o'tkazadi va terminal chekidagi tranzaksiya raqamini (RRN yoki
 * QR to'lov identifikatori) kassaga qo'lda kiritadi — u chekda majburiy rekvizit (`settlePayments` tekshiradi).
 *
 * Drayver yozilganda: shu interfeyslarning amalga oshirilishi `PosEngine` ga (`cardTerminal`, `qrProvider`) beriladi.
 * To'lov avval terminal/provayderda tasdiqlanadi, natijadagi `transactionId` va karta turi `Payment` ga yoziladi, keyin
 * chek odatdagidek `checkout()` bilan uriladi. Bu yerda to'lov natijasi TAQLID QILINMAYDI (soxta "tasdiqlandi" yo'q).
 */
import type { CardType, Tiyin } from '@pos-med/domain';

/** Terminal yoki QR provayderidan tasdiqlangan to'lov. */
export interface ApprovedPayment {
  /** Tranzaksiyaning unikal raqami: karta — RRN, QR — to'lov identifikatori (UzQR `pay_id`). Chek rekviziti. */
  transactionId: string;
  /** Karta turi (shaxsiy / korporativ / ijtimoiy) — terminal aytsa. */
  cardType?: CardType;
  /** Maskalangan karta raqami (birinchi 6 va oxirgi 4), bo'lsa. */
  maskedPan?: string;
  /** Avtorizatsiya kodi, bo'lsa. */
  authCode?: string;
}

export class PaymentDeclined extends Error {
  constructor(message: string) {
    super(message);
  }
}

/** Bank kartasi terminali (PIN-pad). */
export interface CardTerminal {
  /** Kassirga ko'rsatiladigan nom: "Ingenico Lane/3600 (Humo)". */
  readonly name: string;
  /** Summani terminalga yuboradi va karta to'lovini kutadi. Rad etilsa `PaymentDeclined`. */
  sale(amount: Tiyin, receiptRef: string): Promise<ApprovedPayment>;
  /** Qaytarish (asl tranzaksiya bo'yicha). */
  refund(amount: Tiyin, originalTransactionId: string, receiptRef: string): Promise<ApprovedPayment>;
  /** Oxirgi tranzaksiyani bekor qilish (chek urilmay qolsa). */
  cancel(transactionId: string): Promise<void>;
}

/** QR-kod orqali to'lov (yagona UzQR va boshqa elektron to'lov tizimlari). */
export interface QrPaymentProvider {
  readonly name: string;
  /** Dinamik QR yaratadi (summa ichida): `qrPayload` kassa ekranida ko'rsatiladi. */
  createInvoice(amount: Tiyin, receiptRef: string): Promise<{ invoiceId: string; qrPayload: string; expiresAt: string }>;
  /** To'lov holati: kutilmoqda / to'landi / bekor qilindi. */
  status(invoiceId: string): Promise<{ state: 'pending' } | { state: 'paid'; payment: ApprovedPayment } | { state: 'failed'; reason: string }>;
  cancel(invoiceId: string): Promise<void>;
  refund(amount: Tiyin, transactionId: string): Promise<ApprovedPayment>;
}

export interface PaymentConnections {
  /** Ulangan terminal nomi; null — ulanmagan (tranzaksiya raqami qo'lda kiritiladi). */
  card: string | null;
  qr: string | null;
  /** Kassirga ko'rsatiladigan izoh. */
  notice: string | null;
}

export function paymentConnections(card: CardTerminal | null, qr: QrPaymentProvider | null): PaymentConnections {
  const missing = [!card && 'bank terminali', !qr && "QR to'lov tizimi"].filter(Boolean);
  return {
    card: card?.name ?? null,
    qr: qr?.name ?? null,
    notice: missing.length ? `${capitalize(missing.join(' va '))} kassaga ulanmagan: to'lovni terminalda o'tkazing va tranzaksiya raqamini qo'lda kiriting` : null,
  };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
