/** Qoldiq harakati va markirovka kodlari bilan ishlash uchun umumiy funksiyalar. */
import { type MarkingStatus, tryParseMarkingCode } from '@pos-med/domain';
import { type Queryable, json } from './db.ts';
import { conflict } from './http.ts';

export type MovementKind =
  | 'receipt'
  | 'receipt_cancel'
  | 'transfer_out'
  | 'transfer_in'
  | 'write_off'
  | 'supplier_return'
  | 'inventory_surplus'
  | 'inventory_shortage'
  | 'sale'
  | 'sale_refund';

export interface Movement {
  orgId: string;
  branchId: string;
  locationId: string;
  batchId: string;
  productId: string;
  delta: number;
  kind: MovementKind;
  documentId?: string | null;
  saleId?: string | null;
  userId?: string | null;
  occurredAt?: string | null;
  /** Kassa sotuvi va inventarizatsiya uchun: manfiy qoldiq xato emas, ogohlantirish. */
  allowNegative?: boolean;
}

/**
 * Harakatni jurnalga yozadi va qoldiqni shu tranzaksiyada yangilaydi.
 * Yangi qoldiqni qaytaradi. Manfiy bo'lsa (va ruxsat berilmagan bo'lsa) xato tashlaydi.
 */
export async function applyMovement(q: Queryable, m: Movement): Promise<number> {
  if (m.delta === 0) throw new Error('Nol harakat');
  await q.query(
    `insert into stock_movements (org_id, branch_id, location_id, batch_id, product_id, units_delta, kind, document_id, sale_id, created_by, occurred_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, coalesce($11::timestamptz, now()))`,
    [m.orgId, m.branchId, m.locationId, m.batchId, m.productId, m.delta, m.kind, m.documentId ?? null, m.saleId ?? null, m.userId ?? null, m.occurredAt ?? null],
  );
  const row = (
    await q.query<{ units: number }>(
      `insert into stock_balances (org_id, location_id, batch_id, product_id, units) values ($1,$2,$3,$4,$5)
       on conflict (location_id, batch_id) do update set units = stock_balances.units + excluded.units
       returning units`,
      [m.orgId, m.locationId, m.batchId, m.productId, m.delta],
    )
  ).rows[0]!;
  if (row.units < 0 && !m.allowNegative) {
    throw conflict('INSUFFICIENT_STOCK', 'Qoldiq yetarli emas', { batchId: m.batchId, locationId: m.locationId, wouldBe: row.units });
  }
  return row.units;
}

export interface CodeRow {
  identity: string;
  code: string;
  batch_id: string;
  location_id: string | null;
  status: Exclude<MarkingStatus, 'unknown'>;
  units_left: number;
}

/** Asl kod satrlarini identifikatorga (GTIN+seriya) o'giradi; tanib bo'lmaganlarini alohida qaytaradi. */
export function identitiesOf(codes: readonly string[]): { identities: string[]; invalid: string[]; byIdentity: Map<string, string> } {
  const byIdentity = new Map<string, string>();
  const invalid: string[] = [];
  for (const raw of codes) {
    const parsed = tryParseMarkingCode(raw);
    if (!parsed) invalid.push(raw);
    else byIdentity.set(parsed.identity, parsed.raw);
  }
  return { identities: [...byIdentity.keys()], invalid, byIdentity };
}

export async function loadCodes(q: Queryable, identities: readonly string[]): Promise<Map<string, CodeRow>> {
  if (identities.length === 0) return new Map();
  const rows = (
    await q.query<CodeRow>(
      `select identity, code, batch_id, location_id, status, units_left from marking_codes
       where identity in (select jsonb_array_elements_text($1::jsonb)) for update`,
      [json(identities)],
    )
  ).rows;
  return new Map(rows.map((r) => [r.identity, r]));
}

/**
 * Kodlardan `units` baza birlikni "iste'mol qiladi" (sotuv, hisobdan chiqarish, qaytarish).
 * To'liq sarflangan kod `finalStatus` ga o'tadi, qisman sarflangani `opened` bo'lib qoladi.
 * Qoplanmagan miqdorni qaytaradi (0 — hammasi qoplandi).
 */
export async function consumeCodes(
  q: Queryable,
  rows: readonly CodeRow[],
  units: number,
  finalStatus: 'sold' | 'written_off' | 'supplier_returned',
  saleId: string | null,
): Promise<number> {
  let left = units;
  for (const row of rows) {
    if (left <= 0) break;
    const take = Math.min(left, row.units_left);
    if (take <= 0) continue;
    const remaining = row.units_left - take;
    await q.query(
      `update marking_codes set units_left = $2, status = $3, sale_id = coalesce($4, sale_id),
              location_id = case when $2 = 0 then null else location_id end
       where identity = $1`,
      [row.identity, remaining, remaining === 0 ? finalStatus : 'opened', saleId],
    );
    left -= take;
  }
  return left;
}
