/**
 * Obuna litsenziyasi.
 *
 * Markaziy server (operator) har bir dorixona tuguniga imzolangan litsenziya beradi:
 * "shu sanagacha to'langan, shu modullar yoqilgan". Tugun uni oflayn holatda ham
 * tekshira oladi (ochiq kalit bilan), shuning uchun internet uzilishi ishni to'xtatmaydi.
 *
 * Cheklash BOSQICHMA-BOSQICH: dorixona birdaniga to'xtab qolmasligi kerak.
 *   active      — to'langan muddat ichida (oxirgi kunlarda ogohlantirish);
 *   grace       — muddat tugagan, imtiyozli davr: hamma narsa ishlaydi;
 *   restricted  — qo'shimcha modullar yopiladi (EHF, hisobotlar, yangi kirim); sotuv davom etadi;
 *   suspended   — sotuv va o'zgartirishlar to'xtaydi.
 * Har qanday bosqichda dorixona o'z ma'lumotini ko'ra oladi va yuklab ola oladi: ma'lumot egasi — dorixona.
 */

/** Tarif bilan yoqiladigan qo'shimcha modullar. Kassa va ombor asosi har doim bor. */
export const LICENSE_MODULES = ['edo', 'reports', 'multi_branch', 'orders'] as const;
export type LicenseModule = (typeof LICENSE_MODULES)[number];

export const LICENSE_MODULE_LABELS_UZ: Record<LicenseModule, string> = {
  edo: 'EHF (Didox) orqali kirim',
  reports: 'Hisobotlar',
  multi_branch: 'Bir nechta filial',
  orders: 'Distribyutorlarga buyurtma',
};

export interface LicensePayload {
  v: 1;
  licenseId: string;
  tenantId: string;
  nodeId: string;
  tenantName: string;
  tin: string;
  plan: string;
  modules: LicenseModule[];
  maxRegisters: number;
  maxBranches: number;
  issuedAt: string;
  /** To'langan oxirgi kun (shu kun ham kiradi), yyyy-MM-dd, Toshkent vaqti. */
  paidUntil: string;
  /** Muddat tugagach hamma narsa ishlaydigan kunlar. */
  graceDays: number;
  /** Imtiyozli davrdan keyin sotuv to'xtaguncha cheklangan rejim kunlari. */
  restrictDays: number;
  /** Markaziy server bilan shuncha kun aloqa bo'lmasa, tugun cheklangan rejimga o'tadi. */
  offlineLimitDays: number;
  /** Operator obunani qo'lda to'xtatgan. */
  revoked: boolean;
  revokeReason?: string;
}

export type LicenseStage = 'active' | 'grace' | 'restricted' | 'suspended';
export type LicenseReason = 'OK' | 'EXPIRED' | 'REVOKED' | 'NO_LICENSE' | 'HUB_UNREACHABLE';

export interface LicenseStatus {
  stage: LicenseStage;
  reason: LicenseReason;
  /** To'langan muddat tugashiga oz qoldi yoki muddat o'tgan: foydalanuvchiga ko'rsatiladi. */
  warning: boolean;
  /** To'langan muddat oxirigacha qolgan kunlar (manfiy — o'tib ketgan). */
  daysLeft: number | null;
  paidUntil: string | null;
  /** Sotuv to'xtaydigan vaqt (ISO); allaqachon to'xtagan bo'lsa o'tmishdagi vaqt; cheklov yo'q bo'lsa null. */
  salesBlockedAt: string | null;
  plan: string | null;
  modules: LicenseModule[];
  maxRegisters: number;
  maxBranches: number;
  message: string;
}

/** Litsenziyaga bog'liq imkoniyatlar. `read` va `export` hech qachon yopilmaydi. */
export type LicenseCapability = 'sell' | 'write' | 'receive' | 'edo' | 'reports' | 'orders' | 'read' | 'export';

export const LICENSE_WARN_DAYS = 7;
const DAY = 86_400_000;

/** To'langan oxirgi kunning oxiri (Toshkent vaqti, UTC+05:00), ms. */
export function paidUntilMs(paidUntil: string): number {
  const ms = Date.parse(`${paidUntil}T23:59:59.999+05:00`);
  if (Number.isNaN(ms)) throw new Error(`Sana noto'g'ri: ${paidUntil}`);
  return ms;
}

export interface LicenseClock {
  /** Hozirgi vaqt, ms. */
  now: number;
  /** Markaziy server bilan oxirgi muvaffaqiyatli aloqa, ms. */
  lastHubContactAt: number | null;
  /** Tugun ko'rgan eng katta vaqt: soatni orqaga surib muddatni cho'zishga qarshi. */
  highWater: number | null;
}

export function evaluateLicense(payload: LicensePayload | null, clock: LicenseClock): LicenseStatus {
  const base = { modules: [] as LicenseModule[], maxRegisters: 0, maxBranches: 0, plan: null, paidUntil: null, daysLeft: null };
  // Soat orqaga surilgan bo'lsa ham, hisob tugun ko'rgan eng katta vaqtdan yuritiladi.
  const now = Math.max(clock.now, clock.highWater ?? 0);
  if (!payload) {
    return { ...base, stage: 'suspended', reason: 'NO_LICENSE', warning: true, salesBlockedAt: new Date(0).toISOString(), message: 'Litsenziya yo\'q: dastur markaziy serverga ulanmagan.' };
  }
  const info = { modules: payload.modules, maxRegisters: payload.maxRegisters, maxBranches: payload.maxBranches, plan: payload.plan, paidUntil: payload.paidUntil };
  if (payload.revoked) {
    return { ...info, stage: 'suspended', reason: 'REVOKED', warning: true, daysLeft: null, salesBlockedAt: new Date(0).toISOString(), message: `Obuna to'xtatilgan${payload.revokeReason ? `: ${payload.revokeReason}` : ''}. Xizmat ko'rsatuvchi bilan bog'laning.` };
  }
  const paidEnd = paidUntilMs(payload.paidUntil);
  const graceEnd = paidEnd + payload.graceDays * DAY;
  const restrictEnd = graceEnd + payload.restrictDays * DAY;
  const daysLeft = Math.ceil((paidEnd - now) / DAY);
  const salesBlockedAt = new Date(restrictEnd).toISOString();

  let stage: LicenseStage = now <= paidEnd ? 'active' : now <= graceEnd ? 'grace' : now <= restrictEnd ? 'restricted' : 'suspended';
  let reason: LicenseReason = stage === 'active' ? 'OK' : 'EXPIRED';
  let message =
    stage === 'active'
      ? daysLeft <= LICENSE_WARN_DAYS
        ? `Obuna muddati ${daysLeft} kundan keyin tugaydi (${payload.paidUntil}).`
        : `Obuna ${payload.paidUntil} gacha amal qiladi.`
      : stage === 'grace'
        ? `Obuna muddati ${payload.paidUntil} da tugagan. Imtiyozli davr: to'lovni amalga oshiring, aks holda ayrim bo'limlar yopiladi.`
        : stage === 'restricted'
          ? 'Obuna to\'lanmagan: EHF, hisobotlar va yangi kirim yopilgan. Sotuv vaqtincha davom etadi.'
          : 'Obuna to\'lanmagan: sotuv va o\'zgartirishlar to\'xtatilgan. Ma\'lumotlarni ko\'rish va yuklab olish ochiq.';

  // Markaziy server bilan uzoq aloqa bo'lmasa, to'langan bo'lsa ham cheklangan rejim:
  // obuna bekor qilingan yoki to'lov qaytarilgan bo'lishi mumkin.
  if ((stage === 'active' || stage === 'grace') && clock.lastHubContactAt !== null && now - clock.lastHubContactAt > payload.offlineLimitDays * DAY) {
    stage = 'restricted';
    reason = 'HUB_UNREACHABLE';
    message = `Markaziy server bilan ${payload.offlineLimitDays} kundan ortiq aloqa bo'lmadi: ayrim bo'limlar yopilgan. Internetga ulaning.`;
  }
  return { ...info, stage, reason, warning: stage !== 'active' || daysLeft <= LICENSE_WARN_DAYS, daysLeft, salesBlockedAt, message };
}

export function licenseAllows(status: LicenseStatus, capability: LicenseCapability): boolean {
  const full = status.stage === 'active' || status.stage === 'grace';
  switch (capability) {
    case 'read':
    case 'export':
      return true;
    case 'sell':
    case 'write':
      return status.stage !== 'suspended';
    case 'receive':
      return full;
    case 'edo':
      return full && status.modules.includes('edo');
    case 'reports':
      return full && status.modules.includes('reports');
    case 'orders':
      return full && status.modules.includes('orders');
  }
}

/** Imkoniyat yopiq bo'lsa foydalanuvchiga ko'rsatiladigan sabab. */
export function licenseDenialMessage(status: LicenseStatus, capability: LicenseCapability): string {
  const full = status.stage === 'active' || status.stage === 'grace';
  if (full && (capability === 'edo' || capability === 'reports' || capability === 'orders')) {
    return `Bu bo'lim tarifingizga kirmaydi (${LICENSE_MODULE_LABELS_UZ[capability]}).`;
  }
  return status.message;
}

/** Kalendar oylarini qo'shadi (31-yanvar + 1 oy = 28/29-fevral). */
export function addMonths(dateIso: string, months: number): string {
  const [y, m, d] = dateIso.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function addDays(dateIso: string, days: number): string {
  return new Date(Date.parse(`${dateIso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}
