/**
 * Oflayn ish siyosati.
 *
 * 943-son qaror, 2-ilova 6-band (VM 23, 23.01.2026 tahriri): virtual kassa "48 соат оффлайн режимида ишлагандан сўнг
 * автоматик блоклаш тизимига ўтиш"; 1-ilova 31-band: birinchi oflayn chek 48 soat ichida operatorga uzatilishi shart.
 * Standart chegara — 48 soat; tashkilot uni kamaytirishi mumkin, lekin 48 dan oshirib bo'lmaydi (`MAX_OFFLINE_HOURS`).
 *
 * Soat orqaga surilishi (kompyuter vaqtini o'zgartirib chegarani aylanib o'tish)
 * ham hisobga olinadi: "hozir" dastur ko'rgan eng katta vaqtdan sezilarli kichik
 * bo'lsa, kassa bloklanadi.
 */

export interface OfflinePolicy {
  /** Bloklashgacha ruxsat etilgan oflayn soatlar. */
  limitHours: number;
  /** Shuncha soat qolganda ogohlantirish boshlanadi. */
  warnBeforeHours: number;
  /** Soat orqaga surilishiga chidamlilik (daqiqa). */
  clockSkewToleranceMinutes: number;
}

/** Qaror bo'yicha eng katta oflayn muddat (soat). Sozlamada bundan katta qiymat qabul qilinmaydi. */
export const MAX_OFFLINE_HOURS = 48;

export const DEFAULT_OFFLINE_POLICY: OfflinePolicy = {
  limitHours: MAX_OFFLINE_HOURS,
  warnBeforeHours: 4,
  clockSkewToleranceMinutes: 10,
};

export type OfflineLockReason = 'OFFLINE_LIMIT' | 'CLOCK_ROLLBACK' | 'NEVER_SYNCED';

export type OfflineState =
  | { status: 'online' }
  | { status: 'offline'; remainingMs: number; warning: boolean }
  | { status: 'locked'; reason: OfflineLockReason };

export interface OfflineInput {
  /** Hozirgi vaqt (ms). */
  now: number;
  /** Tashqi tizim bilan oxirgi muvaffaqiyatli aloqa (ms); hech bo'lmagan bo'lsa null. */
  lastOnlineAt: number | null;
  /** Hozir aloqa bormi. */
  connected: boolean;
  /** Dastur ko'rgan eng katta vaqt (ms) — soat orqaga surilganini aniqlash uchun. */
  highWaterMark: number | null;
}

export function evaluateOffline(
  input: OfflineInput,
  policy: OfflinePolicy = DEFAULT_OFFLINE_POLICY,
): OfflineState {
  const { now, lastOnlineAt, connected, highWaterMark } = input;
  if (highWaterMark !== null && now < highWaterMark - policy.clockSkewToleranceMinutes * 60_000) {
    return { status: 'locked', reason: 'CLOCK_ROLLBACK' };
  }
  if (connected) return { status: 'online' };
  if (lastOnlineAt === null) return { status: 'locked', reason: 'NEVER_SYNCED' };
  // Eski sozlamada 48 dan katta qiymat qolgan bo'lsa ham qaror chegarasidan oshmaydi.
  const limitMs = Math.min(policy.limitHours, MAX_OFFLINE_HOURS) * 3_600_000;
  const remainingMs = lastOnlineAt + limitMs - now;
  if (remainingMs <= 0) return { status: 'locked', reason: 'OFFLINE_LIMIT' };
  return { status: 'offline', remainingMs, warning: remainingMs <= policy.warnBeforeHours * 3_600_000 };
}

export const OFFLINE_LOCK_MESSAGES_UZ: Record<OfflineLockReason, string> = {
  OFFLINE_LIMIT: "Kassa belgilangan muddatdan (ko'pi bilan 48 soat) ortiq oflayn ishladi. Sotuvni davom ettirish uchun internetga ulaning.",
  CLOCK_ROLLBACK: "Kompyuter vaqti orqaga surilgan. Vaqtni to'g'rilang va internetga ulaning.",
  NEVER_SYNCED: "Kassa hali server bilan bir marta ham sinxronlanmagan.",
};
