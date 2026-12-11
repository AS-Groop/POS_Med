/**
 * Xavfsizlik qoidalari (virtual kassaga qo'yiladigan texnik talablar — `docs/XAVFSIZLIK.md`).
 *
 * Bu yerda faqat sof qoidalar: dastur versiyasi, kassaning seriya raqami, kassir kirishini bloklash,
 * kassa soatini server vaqtiga moslash. Kassa (oflayn) ham, tugun ham AYNAN shu funksiyalarni ishlatadi.
 */

/** Dasturiy mahsulot nomi va versiyasi (talab: "dasturiy mahsulot versiya raqamiga ega bo'lishi"). */
export const PRODUCT_NAME = 'POS_Med';
export const PRODUCT_VERSION = '0.1.0';

/**
 * Virtual kassaning seriya raqami: kassa identifikatoridan (UUID) hosil qilinadi, shuning uchun hech qayerda alohida
 * saqlanmaydi va o'zgarmaydi. Ko'rinishi: `PM-XXXX-XXXX-XXXX` (12 ta katta harfli o'n oltilik belgi, 48 bit).
 * Chekda, kassa holatida va panelda shu raqam ko'rsatiladi. Davlat reyestriga kiritilgach operator boshqa
 * format talab qilsa, faqat shu funksiya o'zgaradi.
 */
export function registerSerial(registerId: string): string {
  const hex = registerId.replace(/-/g, '').toUpperCase();
  if (!/^[0-9A-F]{12,}$/.test(hex)) throw new Error(`Kassa identifikatori noto'g'ri: ${registerId}`);
  return `PM-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

/* ------------------------------------------------------------------ kirishni bloklash */

/** Ketma-ket xato parol urinishlari chegarasi va blok muddati (tugun paneli ham shu qiymatlarni ishlatadi). */
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 15;

export interface LoginGuardState {
  /** Ketma-ket xato urinishlar soni (muvaffaqiyatli kirishda nolga tushadi). */
  failures: number;
  /** Shu vaqtgacha (ms) kirish yopiq; null — yopiq emas. */
  lockedUntil: number | null;
}

export const LOGIN_GUARD_EMPTY: LoginGuardState = { failures: 0, lockedUntil: null };

/** Kirish hozir yopiqmi; yopiq bo'lsa qancha daqiqa qolgani. */
export function loginLocked(state: LoginGuardState, now: number): { locked: false } | { locked: true; minutesLeft: number } {
  if (state.lockedUntil === null || now >= state.lockedUntil) return { locked: false };
  return { locked: true, minutesLeft: Math.max(1, Math.ceil((state.lockedUntil - now) / 60_000)) };
}

/** Xato urinishdan keyingi holat: chegaraga yetsa kirish `LOGIN_LOCK_MINUTES` daqiqaga yopiladi. */
export function loginFailed(state: LoginGuardState, now: number): { state: LoginGuardState; lockedNow: boolean } {
  const base = state.lockedUntil !== null && now >= state.lockedUntil ? LOGIN_GUARD_EMPTY : state;
  const failures = base.failures + 1;
  if (failures >= LOGIN_MAX_FAILURES) return { state: { failures: 0, lockedUntil: now + LOGIN_LOCK_MINUTES * 60_000 }, lockedNow: true };
  return { state: { failures, lockedUntil: null }, lockedNow: false };
}

/* ------------------------------------------------------------------ sessiya muddatlari (docs/XAVFSIZLIK.md X2) */

/** Panel (dorixona tuguni) va operator paneli: shuncha daqiqa harakatsizlikdan keyin sessiya serverda tugaydi. */
export const PANEL_IDLE_MINUTES = 30;
export const OPERATOR_IDLE_MINUTES = 15;
/**
 * Kassa: kassir shuncha daqiqa hech narsa qilmasa, sessiyasi yopiladi va ekran qulflanadi (savat va smena ochiq qoladi).
 * Tashkilot sozlamasi (`security.cashierIdleMinutes`), chegaralari shu yerda.
 */
export const CASHIER_IDLE_MIN = 5;
export const CASHIER_IDLE_MAX = 60;
export interface SecurityPolicy {
  cashierIdleMinutes: number;
}
export const DEFAULT_SECURITY_POLICY: SecurityPolicy = { cashierIdleMinutes: 15 };

/** Chegaradan tashqaridagi yoki noto'g'ri qiymat (eski tugun, buzilgan sozlama) qulfni o'chirib qo'ymaydi. */
export function resolveSecurityPolicy(raw: Partial<SecurityPolicy> | null | undefined): SecurityPolicy {
  const minutes = raw?.cashierIdleMinutes;
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return DEFAULT_SECURITY_POLICY;
  return { cashierIdleMinutes: Math.min(CASHIER_IDLE_MAX, Math.max(CASHIER_IDLE_MIN, Math.round(minutes))) };
}

/** Har qanday sessiyaning umumiy chegarasi (harakat bo'lsa ham). */
export const SESSION_MAX_HOURS = 8;

/**
 * Muddatni sozlash: qiymat faqat KAMAYTIRILISHI mumkin, chegaradan katta qiymat chegaraga tushiriladi.
 * Noto'g'ri qiymat jimgina e'tiborsiz qoldirilmaydi — xato.
 */
export function cappedSetting(name: string, value: string | number | undefined, max: number): number {
  if (value === undefined || value === '') return max;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} musbat butun son bo'lishi kerak: ${value}`);
  return Math.min(n, max);
}

/* ------------------------------------------------------------------ vaqt */

/**
 * Talab: "vaqt va sanani operator serveridan olish imkoniyati". Kassa har muvaffaqiyatli aloqada server vaqtini oladi va
 * o'z soati bilan farqini (ms) saqlaydi; chek vaqti, oflayn muddat va boshqa hisoblar `kompyuter soati + farq` bo'yicha
 * yuritiladi. Kichik farq (tarmoq kechikishi) e'tiborga olinmaydi, shunda vaqt har sinxronda "sakrab" turmaydi.
 */
export const CLOCK_SYNC_THRESHOLD_MS = 5_000;

/** Server vaqti va so'rov paytidagi lokal vaqtdan yangi farqni hisoblaydi. Server vaqti noto'g'ri bo'lsa — eski farq. */
export function clockOffset(serverTimeIso: string | undefined, localMs: number, previousOffset: number): number {
  if (!serverTimeIso) return previousOffset;
  const server = Date.parse(serverTimeIso);
  if (!Number.isFinite(server)) return previousOffset;
  const offset = server - localMs;
  return Math.abs(offset) < CLOCK_SYNC_THRESHOLD_MS ? 0 : offset;
}

/** Kassada ko'rsatiladigan xabar: kompyuter soati serverdan sezilarli farq qilsa. */
export function clockOffsetNotice(offsetMs: number): string | null {
  if (Math.abs(offsetMs) < 60_000) return null;
  const minutes = Math.round(Math.abs(offsetMs) / 60_000);
  const text = minutes >= 120 ? `${Math.round(minutes / 60)} soat` : `${minutes} daqiqa`;
  return `Kompyuter soati server vaqtidan ${text} ${offsetMs > 0 ? 'orqada' : 'oldinda'}. Kassa server vaqti bilan ishlayapti; kompyuter soatini to'g'rilang.`;
}

/** Kirish xatosi: login yo'q, parol xato yoki hisob bloklangan — hammasida bir xil matn (login bor-yo'qligi oshkor bo'lmaydi). */
export const LOGIN_FAILED_MESSAGE = "Login yoki parol noto'g'ri yoki hisob vaqtincha bloklangan";
