/**
 * Partiyaviy hisob: FEFO (muddati birinchi tugaydigan birinchi chiqadi).
 *
 * Miqdorlar BAZA BIRLIKDA (eng kichik sotiladigan birlik: tabletka, ampula, blister)
 * butun son sifatida yuritiladi. Qadoq = packSize ta baza birlik. Shu tufayli
 * qadoqni bo'lib sotishda kasr sonlar umuman paydo bo'lmaydi.
 */

export interface BatchStock {
  batchId: string;
  /** ISO sana (yyyy-MM-dd). */
  expiryDate: string;
  /** Mavjud qoldiq, baza birlikda. */
  units: number;
  /** Seriya bloklangan (chaqirib olingan, karantin). */
  blocked?: boolean;
  /** Kirim sanasi: muddati bir xil partiyalar orasida eskisi birinchi chiqadi. */
  receivedAt?: string;
}

export interface Allocation {
  batchId: string;
  units: number;
  expiryDate: string;
}

export interface AllocationResult {
  allocations: Allocation[];
  /** Yetmay qolgan miqdor (0 bo'lsa to'liq ta'minlangan). */
  shortage: number;
}

/** ISO sanalar orasidagi kunlar farqi (b - a). */
export function daysBetween(aIso: string, bIso: string): number {
  const a = Date.parse(`${aIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${bIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) throw new Error(`Sana noto'g'ri: ${aIso} / ${bIso}`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Partiyaning sotuvga yaroqliligi. Yaroqlilik muddati kuni HAM sotish mumkin
 * (muddat shu kun oxirigacha), ertasidan boshlab taqiqlanadi.
 */
export function isSellable(batch: Pick<BatchStock, 'expiryDate' | 'blocked'>, todayIso: string): boolean {
  if (batch.blocked) return false;
  return daysBetween(todayIso, batch.expiryDate) >= 0;
}

export type ExpiryStatus = 'expired' | 'critical' | 'warning' | 'ok';

/** Muddat holati: o'tgan, 30 kungacha (critical), 90 kungacha (warning), yaxshi. */
export function expiryStatus(
  expiryDate: string,
  todayIso: string,
  criticalDays = 30,
  warningDays = 90,
): ExpiryStatus {
  const left = daysBetween(todayIso, expiryDate);
  if (left < 0) return 'expired';
  if (left <= criticalDays) return 'critical';
  if (left <= warningDays) return 'warning';
  return 'ok';
}

/**
 * FEFO bo'yicha partiyalardan miqdor ajratadi.
 * preferredBatchId berilsa (masalan skanerlangan markirovka kodining partiyasi),
 * avval o'sha partiyadan olinadi.
 */
export function allocateFefo(
  batches: readonly BatchStock[],
  requestedUnits: number,
  todayIso: string,
  preferredBatchId?: string,
): AllocationResult {
  if (!Number.isSafeInteger(requestedUnits) || requestedUnits <= 0) {
    throw new Error("So'ralgan miqdor musbat butun son bo'lishi kerak");
  }
  const usable = batches
    .filter((b) => b.units > 0 && isSellable(b, todayIso))
    .slice()
    .sort((x, y) => {
      if (preferredBatchId) {
        if (x.batchId === preferredBatchId && y.batchId !== preferredBatchId) return -1;
        if (y.batchId === preferredBatchId && x.batchId !== preferredBatchId) return 1;
      }
      return (
        x.expiryDate.localeCompare(y.expiryDate) ||
        (x.receivedAt ?? '').localeCompare(y.receivedAt ?? '') ||
        x.batchId.localeCompare(y.batchId)
      );
    });
  const allocations: Allocation[] = [];
  let left = requestedUnits;
  for (const b of usable) {
    if (left === 0) break;
    const take = Math.min(left, b.units);
    allocations.push({ batchId: b.batchId, units: take, expiryDate: b.expiryDate });
    left -= take;
  }
  return { allocations, shortage: left };
}

/** Baza birlikdagi miqdorni "3 qadoq + 4 dona" ko'rinishiga ajratadi. */
export function splitUnits(units: number, packSize: number): { packs: number; loose: number } {
  if (packSize < 1) throw new Error("Qadoq hajmi 1 dan kichik bo'lmaydi");
  const sign = units < 0 ? -1 : 1;
  const abs = Math.abs(units);
  return { packs: sign * Math.floor(abs / packSize), loose: sign * (abs % packSize) };
}

export function formatUnits(units: number, packSize: number, unitName = 'dona'): string {
  if (packSize === 1) return `${units} qadoq`;
  const { packs, loose } = splitUnits(units, packSize);
  if (loose === 0) return `${packs} qadoq`;
  if (packs === 0) return `${loose} ${unitName}`;
  return `${packs} qadoq ${Math.abs(loose)} ${unitName}`;
}
