/**
 * Oflayn ish siyosati.
 *
 * Operatorning texnik talablarida: virtual kassa 24 soat oflayn ishlagach
 * avtomatik bloklanadi. Manbalarda 48 soat degan qiymat ham uchraydi, shuning
 * uchun chegara sozlanadigan va 24 soatdan boshlanadi.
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

export const DEFAULT_OFFLINE_POLICY: OfflinePolicy = {
  limitHours: 24,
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
  const limitMs = policy.limitHours * 3_600_000;
  const remainingMs = lastOnlineAt + limitMs - now;
  if (remainingMs <= 0) return { status: 'locked', reason: 'OFFLINE_LIMIT' };
  return { status: 'offline', remainingMs, warning: remainingMs <= policy.warnBeforeHours * 3_600_000 };
}

export const OFFLINE_LOCK_MESSAGES_UZ: Record<OfflineLockReason, string> = {
  OFFLINE_LIMIT: "Kassa belgilangan muddatdan ortiq oflayn ishladi. Sotuvni davom ettirish uchun internetga ulaning.",
  CLOCK_ROLLBACK: "Kompyuter vaqti orqaga surilgan. Vaqtni to'g'rilang va internetga ulaning.",
  NEVER_SYNCED: "Kassa hali server bilan bir marta ham sinxronlanmagan.",
};
