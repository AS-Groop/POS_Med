/**
 * Ombor hujjatlari: kirim, ko'chirish, hisobdan chiqarish, yetkazib beruvchiga qaytarish,
 * inventarizatsiya. Hayot sikli: qoralama → o'tkazilgan → (bekor qilingan).
 * Qoldiq FAQAT o'tkazish paytida, bitta tranzaksiyada o'zgaradi.
 */
import {
  type Permission,
  can,
  daysBetween,
  tryParseMarkingCode,
  validateRetailPrice,
} from '@pos-med/domain';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type Queryable, json } from '../db.ts';
import {
  ApiError,
  type App,
  type UserCtx,
  assertBranch,
  audit,
  badRequest,
  conflict,
  notFound,
  parse,
  raiseAlert,
  requireUser,
  zDate,
  zMoney,
  zUuid,
} from '../http.ts';
import { type OrgSettings, loadSettings } from '../settings.ts';
import { aslSummary, loadAslChecks } from '../markirovka/service.ts';
import { applyMovement, consumeCodes, identitiesOf, loadCodes } from '../stock.ts';

export const DOC_KINDS = ['receipt', 'transfer', 'write_off', 'supplier_return', 'inventory'] as const;
export type DocKind = (typeof DOC_KINDS)[number];

const KIND_PERMISSION: Record<DocKind, Permission> = {
  receipt: 'stock.receive',
  transfer: 'stock.move',
  write_off: 'stock.move',
  supplier_return: 'stock.move',
  inventory: 'stock.inventory',
};
const KIND_PREFIX: Record<DocKind, string> = { receipt: 'K', transfer: 'T', write_off: 'H', supplier_return: 'Q', inventory: 'I' };

const lineSchema = z.object({
  productId: zUuid,
  batchId: zUuid.nullable().optional(),
  series: z.string().trim().max(60).nullable().optional(),
  expiryDate: zDate.nullable().optional(),
  manufactureDate: zDate.nullable().optional(),
  units: z.number().int().min(0).max(10_000_000),
  bookUnits: z.number().int().nullable().optional(),
  basePrice: zMoney.nullable().optional(),
  purchasePrice: zMoney.nullable().optional(),
  retailPrice: zMoney.nullable().optional(),
  certificateNo: z.string().trim().max(100).nullable().optional(),
  codes: z.array(z.string().min(1).max(400)).max(20000).default([]),
  note: z.string().trim().max(500).nullable().optional(),
});
export type DocLineInput = z.infer<typeof lineSchema>;

const docSchema = z.object({
  kind: z.enum(DOC_KINDS),
  branchId: zUuid,
  docDate: zDate,
  locationId: zUuid,
  toLocationId: zUuid.nullable().optional(),
  partnerId: zUuid.nullable().optional(),
  supplierDocNo: z.string().trim().max(60).nullable().optional(),
  supplierDocDate: zDate.nullable().optional(),
  reason: z.string().trim().max(300).nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(lineSchema).max(2000).default([]),
});
export type DocInput = z.infer<typeof docSchema>;

interface DocRow {
  id: string;
  branch_id: string;
  kind: DocKind;
  status: 'draft' | 'posted' | 'cancelled';
  number: string;
  doc_date: string;
  location_id: string;
  to_location_id: string | null;
  partner_id: string | null;
  reason: string | null;
  edo_document_id: string | null;
}

interface LineRow {
  id: string;
  line_no: number;
  product_id: string;
  batch_id: string | null;
  series: string | null;
  expiry_date: string | null;
  manufacture_date: string | null;
  units: number;
  book_units: number | null;
  base_price: number | null;
  purchase_price: number | null;
  retail_price: number | null;
  certificate_no: string | null;
  codes: string[];
}

interface ProductRow {
  id: string;
  trade_name: string;
  pack_size: number;
  vat_rate_bp: number;
  rx: boolean;
  marked: boolean;
  referent_price: number | null;
}

interface PostingError {
  line: number | null;
  code: string;
  message: string;
}

async function nextNumber(q: Queryable, orgId: string, kind: DocKind, docDate: string): Promise<string> {
  const year = Number(docDate.slice(0, 4));
  const row = (
    await q.query<{ last: number }>(
      `insert into doc_counters (org_id, kind, year, last) values ($1, $2, $3, 1)
       on conflict (org_id, kind, year) do update set last = doc_counters.last + 1 returning last`,
      [orgId, kind, year],
    )
  ).rows[0]!;
  return `${KIND_PREFIX[kind]}-${year}-${String(row.last).padStart(6, '0')}`;
}

async function assertLocations(q: Queryable, doc: DocInput): Promise<void> {
  const ids = [doc.locationId, ...(doc.toLocationId ? [doc.toLocationId] : [])];
  const rows = (await q.query<{ id: string; branch_id: string }>('select id, branch_id from locations where id in (select jsonb_array_elements_text($1::jsonb)::uuid) and active', [json(ids)])).rows;
  const main = rows.find((r) => r.id === doc.locationId);
  if (!main || main.branch_id !== doc.branchId) throw badRequest('BAD_LOCATION', 'Joy shu filialga tegishli emas');
  if (doc.kind === 'transfer') {
    if (!doc.toLocationId) throw badRequest('BAD_LOCATION', 'Ko\'chirish uchun qabul qiluvchi joy kerak');
    if (doc.toLocationId === doc.locationId) throw badRequest('BAD_LOCATION', 'Joylar bir xil bo\'lmasligi kerak');
    if (!rows.find((r) => r.id === doc.toLocationId)) throw badRequest('BAD_LOCATION', 'Qabul qiluvchi joy topilmadi');
  }
}

async function writeLines(q: Queryable, orgId: string, documentId: string, lines: DocLineInput[]): Promise<void> {
  await q.query('delete from document_lines where document_id = $1', [documentId]);
  let no = 0;
  for (const l of lines) {
    no += 1;
    await q.query(
      `insert into document_lines (org_id, document_id, line_no, product_id, batch_id, series, expiry_date, manufacture_date,
                                   units, book_units, base_price, purchase_price, retail_price, certificate_no, codes, note)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16)`,
      [
        orgId, documentId, no, l.productId, l.batchId ?? null, l.series ?? null, l.expiryDate ?? null, l.manufactureDate ?? null,
        l.units, l.bookUnits ?? null, l.basePrice ?? null, l.purchasePrice ?? null, l.retailPrice ?? null, l.certificateNo ?? null,
        json([...new Set(l.codes)]), l.note ?? null,
      ],
    );
  }
}

/** Qoralama hujjat yaratadi (EHF importi ham shu funksiyadan foydalanadi). */
export async function createDraft(q: Queryable, ctx: UserCtx, doc: DocInput, extra: { source?: 'manual' | 'edo' | 'import'; edoDocumentId?: string } = {}): Promise<{ id: string; number: string }> {
  await assertLocations(q, doc);
  const number = await nextNumber(q, ctx.orgId, doc.kind, doc.docDate);
  const row = (
    await q.query<{ id: string }>(
      `insert into documents (org_id, branch_id, kind, number, doc_date, location_id, to_location_id, partner_id,
                              supplier_doc_no, supplier_doc_date, reason, note, source, edo_document_id, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
      [
        ctx.orgId, doc.branchId, doc.kind, number, doc.docDate, doc.locationId, doc.toLocationId ?? null, doc.partnerId ?? null,
        doc.supplierDocNo ?? null, doc.supplierDocDate ?? null, doc.reason ?? null, doc.note ?? null,
        extra.source ?? 'manual', extra.edoDocumentId ?? null, ctx.userId,
      ],
    )
  ).rows[0]!;
  await writeLines(q, ctx.orgId, row.id, doc.lines);
  await audit(q, ctx, 'create', 'document', row.id, { kind: doc.kind, number, lines: doc.lines.length });
  return { id: row.id, number };
}

/* ------------------------------------------------------------------ o'tkazish */

async function postReceipt(q: Queryable, ctx: UserCtx, doc: DocRow, lines: LineRow[], products: Map<string, ProductRow>, settings: OrgSettings, errors: PostingError[]): Promise<void> {
  if (!doc.partner_id) errors.push({ line: null, code: 'PARTNER_REQUIRED', message: 'Yetkazib beruvchi ko\'rsatilmagan' });
  const seenCodes = new Set<string>();
  const prepared: { line: LineRow; product: ProductRow; codes: Map<string, string> }[] = [];

  for (const line of lines) {
    const product = products.get(line.product_id)!;
    const err = (code: string, message: string) => errors.push({ line: line.line_no, code, message: `${product.trade_name}: ${message}` });
    if (line.units <= 0) err('BAD_QTY', 'miqdor kiritilmagan');
    if (line.units % product.pack_size !== 0) err('WHOLE_PACKS', 'kirim butun qadoqlarda qilinadi');
    if (!line.series) err('SERIES_REQUIRED', 'seriya kiritilmagan');
    // EHFda yaroqlilik muddati maydoni yo'q: uni kirimda albatta kiritish kerak.
    if (!line.expiry_date) err('EXPIRY_REQUIRED', 'yaroqlilik muddati kiritilmagan');
    else if (daysBetween(doc.doc_date, line.expiry_date) < 0) err('EXPIRED', 'yaroqlilik muddati o\'tgan tovar kirim qilinmaydi');
    if (line.purchase_price === null) err('PURCHASE_PRICE_REQUIRED', 'kirim narxi kiritilmagan');
    if (line.retail_price === null) err('RETAIL_PRICE_REQUIRED', 'sotuv narxi belgilanmagan');
    if (line.purchase_price !== null && line.retail_price !== null) {
      const violations = validateRetailPrice(
        line.retail_price,
        { rx: product.rx, basePrice: line.base_price, purchasePrice: line.purchase_price, vatRateBp: product.vat_rate_bp, referentPrice: product.referent_price },
        settings.pricing,
      );
      for (const v of violations) {
        const overridable = v.code === 'BELOW_COST' && can(ctx.role, 'price.override');
        if (v.blocking && !overridable) err(v.code, v.message);
      }
    }

    const { invalid, byIdentity } = identitiesOf(line.codes);
    if (invalid.length) err('BAD_MARKING_CODE', `${invalid.length} ta markirovka kodi o'qilmadi`);
    if (product.marked) {
      const packs = line.units / product.pack_size;
      if (settings.receipt.requireMarkingCodes && byIdentity.size !== packs) {
        err('MARKING_COUNT', `markirovka kodlari soni (${byIdentity.size}) qadoqlar soniga (${packs}) teng emas`);
      } else if (byIdentity.size > packs) {
        err('MARKING_COUNT', 'markirovka kodlari qadoqlar sonidan ko\'p');
      }
      const gtins = new Set((await q.query<{ gtin: string }>('select gtin from product_barcodes where product_id = $1 and active', [product.id])).rows.map((r) => r.gtin));
      for (const raw of byIdentity.values()) {
        const parsed = tryParseMarkingCode(raw)!;
        if (gtins.size > 0 && !gtins.has(parsed.gtin)) err('MARKING_WRONG_PRODUCT', `kod boshqa tovarga tegishli (GTIN ${parsed.gtin})`);
        if (parsed.expiry && line.expiry_date && parsed.expiry !== line.expiry_date) err('MARKING_EXPIRY_MISMATCH', `koddagi muddat (${parsed.expiry}) qatordagidan farq qiladi`);
        if (seenCodes.has(parsed.identity)) err('MARKING_DUPLICATE', 'bir xil kod hujjatda ikki marta uchraydi');
        seenCodes.add(parsed.identity);
      }
    } else if (line.codes.length > 0) {
      err('MARKING_NOT_EXPECTED', 'tovar markirovkalanadigan deb belgilanmagan, lekin kodlar kiritilgan');
    }
    prepared.push({ line, product, codes: byIdentity });
  }

  const existing = await loadCodes(q, [...seenCodes]);
  if (existing.size > 0) errors.push({ line: null, code: 'MARKING_EXISTS', message: `${existing.size} ta markirovka kodi avval kirim qilingan` });

  // Asl Belgisi: tarmoqqa chiqilmaydi — "Asl Belgisida tekshirish" natijasi (kesh) ishlatiladi. Tekshirilmagan kod to'xtatilmaydi.
  const aslNegative: { lineNo: number; name: string; identity: string; message: string }[] = [];
  if (settings.aslBelgisi.receipt !== 'off') {
    const checks = await loadAslChecks(q, [...seenCodes]);
    for (const { line, product, codes } of prepared) {
      for (const identity of codes.keys()) {
        const c = checks.get(identity);
        if (c?.verdict === 'negative') aslNegative.push({ lineNo: line.line_no, name: product.trade_name, identity, message: aslSummary(c.issues) });
      }
    }
    if (settings.aslBelgisi.receipt === 'block') {
      for (const n of aslNegative) errors.push({ line: n.lineNo, code: 'ASL_NEGATIVE', message: `${n.name}: Asl Belgisi — ${n.message}` });
    }
  }
  if (errors.length) return;
  if (aslNegative.length) {
    await raiseAlert(q, ctx.orgId, doc.branch_id, 'ASL_RECEIPT_NEGATIVE', 'warning', `Kirim ${doc.number}: ${aslNegative.length} ta kod Asl Belgisi tekshiruvidan o'tmagan holda qabul qilindi (${aslNegative[0]!.name}: ${aslNegative[0]!.message})`, { documentId: doc.id, codes: aslNegative });
  }

  let totalPurchase = 0;
  let totalRetail = 0;
  for (const { line, product, codes } of prepared) {
    const batch = (
      await q.query<{ id: string }>(
        `insert into batches (org_id, product_id, series, expiry_date, manufacture_date, base_price, purchase_price, retail_price, certificate_no, receipt_document_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
        [ctx.orgId, product.id, line.series, line.expiry_date, line.manufacture_date, line.base_price, line.purchase_price, line.retail_price, line.certificate_no, doc.id],
      )
    ).rows[0]!;
    await q.query('update document_lines set batch_id = $2 where id = $1', [line.id, batch.id]);
    await applyMovement(q, { orgId: ctx.orgId, branchId: doc.branch_id, locationId: doc.location_id, batchId: batch.id, productId: product.id, delta: line.units, kind: 'receipt', documentId: doc.id, userId: ctx.userId });
    for (const [identity, raw] of codes) {
      await q.query(
        'insert into marking_codes (org_id, identity, code, product_id, batch_id, location_id, units_left) values ($1,$2,$3,$4,$5,$6,$7)',
        [ctx.orgId, identity, raw, product.id, batch.id, doc.location_id, product.pack_size],
      );
    }
    const packs = line.units / product.pack_size;
    totalPurchase += line.purchase_price! * packs;
    totalRetail += line.retail_price! * packs;
    if (daysBetween(doc.doc_date, line.expiry_date!) < settings.receipt.minDaysToExpiry) {
      await raiseAlert(q, ctx.orgId, doc.branch_id, 'SHORT_EXPIRY_RECEIVED', 'warning', `${product.trade_name} (seriya ${line.series}): yaroqlilik muddati ${line.expiry_date} — qisqa muddatli tovar kirim qilindi`, { documentId: doc.id, batchId: batch.id });
    }
  }
  await q.query('update documents set total_purchase = $2, total_retail = $3 where id = $1', [doc.id, totalPurchase, totalRetail]);
}

interface OutLineContext {
  line: LineRow;
  product: ProductRow;
  batch: { id: string; product_id: string };
}

/** Chiqim hujjatlari (ko'chirish, hisobdan chiqarish, qaytarish) qatorlarini tekshiradi. */
async function loadOutLines(q: Queryable, lines: LineRow[], products: Map<string, ProductRow>, errors: PostingError[]): Promise<OutLineContext[]> {
  const out: OutLineContext[] = [];
  for (const line of lines) {
    const product = products.get(line.product_id)!;
    if (line.units <= 0) errors.push({ line: line.line_no, code: 'BAD_QTY', message: `${product.trade_name}: miqdor kiritilmagan` });
    if (!line.batch_id) {
      errors.push({ line: line.line_no, code: 'BATCH_REQUIRED', message: `${product.trade_name}: partiya tanlanmagan` });
      continue;
    }
    const batch = (await q.query<{ id: string; product_id: string }>('select id, product_id from batches where id = $1', [line.batch_id])).rows[0];
    if (!batch || batch.product_id !== product.id) {
      errors.push({ line: line.line_no, code: 'BAD_BATCH', message: `${product.trade_name}: partiya shu tovarga tegishli emas` });
      continue;
    }
    out.push({ line, product, batch });
  }
  return out;
}

async function codesForOutLine(q: Queryable, ctx: OutLineContext, sourceLocationId: string, settings: OrgSettings, wholePacksOnly: boolean, errors: PostingError[]) {
  const { line, product } = ctx;
  const err = (code: string, message: string) => errors.push({ line: line.line_no, code, message: `${product.trade_name}: ${message}` });
  const { identities, invalid } = identitiesOf(line.codes);
  if (invalid.length) err('BAD_MARKING_CODE', `${invalid.length} ta markirovka kodi o'qilmadi`);
  const rows = await loadCodes(q, identities);
  const usable = [];
  for (const identity of identities) {
    const row = rows.get(identity);
    if (!row) err('MARKING_UNKNOWN', 'kod bazada topilmadi');
    else if (row.batch_id !== line.batch_id) err('MARKING_WRONG_BATCH', 'kod boshqa partiyaga tegishli');
    else if (row.location_id !== sourceLocationId) err('MARKING_WRONG_LOCATION', 'kod boshqa joyda turibdi');
    else if (row.status !== 'in_stock' && row.status !== 'opened' && row.status !== 'returned') err('MARKING_NOT_AVAILABLE', 'kod muomaladan chiqqan');
    else usable.push(row);
  }
  if (product.marked) {
    if (wholePacksOnly && line.units % product.pack_size !== 0) err('WHOLE_PACKS', 'markirovkali tovar butun qadoqlarda ko\'chiriladi');
    const coverable = usable.reduce((a, r) => a + r.units_left, 0);
    if (settings.receipt.requireMarkingCodes && coverable < line.units) err('MARKING_NOT_ENOUGH', 'skanerlangan kodlar miqdorni qoplamaydi');
  }
  return usable;
}

async function postTransfer(q: Queryable, ctx: UserCtx, doc: DocRow, lines: LineRow[], products: Map<string, ProductRow>, settings: OrgSettings, errors: PostingError[]): Promise<void> {
  const target = (await q.query<{ branch_id: string }>('select branch_id from locations where id = $1', [doc.to_location_id])).rows[0];
  if (!target) {
    errors.push({ line: null, code: 'BAD_LOCATION', message: 'Qabul qiluvchi joy topilmadi' });
    return;
  }
  const contexts = await loadOutLines(q, lines, products, errors);
  const work = [];
  for (const c of contexts) work.push({ c, codes: await codesForOutLine(q, c, doc.location_id, settings, true, errors) });
  if (errors.length) return;
  for (const { c, codes } of work) {
    await applyMovement(q, { orgId: ctx.orgId, branchId: doc.branch_id, locationId: doc.location_id, batchId: c.batch.id, productId: c.product.id, delta: -c.line.units, kind: 'transfer_out', documentId: doc.id, userId: ctx.userId });
    await applyMovement(q, { orgId: ctx.orgId, branchId: target.branch_id, locationId: doc.to_location_id!, batchId: c.batch.id, productId: c.product.id, delta: c.line.units, kind: 'transfer_in', documentId: doc.id, userId: ctx.userId });
    for (const code of codes) await q.query('update marking_codes set location_id = $2 where identity = $1', [code.identity, doc.to_location_id]);
  }
}

async function postOutgoing(q: Queryable, ctx: UserCtx, doc: DocRow, lines: LineRow[], products: Map<string, ProductRow>, settings: OrgSettings, errors: PostingError[]): Promise<void> {
  const isReturn = doc.kind === 'supplier_return';
  if (isReturn && !doc.partner_id) errors.push({ line: null, code: 'PARTNER_REQUIRED', message: 'Yetkazib beruvchi ko\'rsatilmagan' });
  if (!isReturn && !doc.reason) errors.push({ line: null, code: 'REASON_REQUIRED', message: 'Hisobdan chiqarish sababi ko\'rsatilmagan' });
  const contexts = await loadOutLines(q, lines, products, errors);
  const work = [];
  for (const c of contexts) work.push({ c, codes: await codesForOutLine(q, c, doc.location_id, settings, false, errors) });
  if (errors.length) return;
  for (const { c, codes } of work) {
    await applyMovement(q, { orgId: ctx.orgId, branchId: doc.branch_id, locationId: doc.location_id, batchId: c.batch.id, productId: c.product.id, delta: -c.line.units, kind: isReturn ? 'supplier_return' : 'write_off', documentId: doc.id, userId: ctx.userId });
    await consumeCodes(q, codes, c.line.units, isReturn ? 'supplier_returned' : 'written_off', null);
  }
}

async function postInventory(q: Queryable, ctx: UserCtx, doc: DocRow, lines: LineRow[], products: Map<string, ProductRow>, errors: PostingError[]): Promise<void> {
  const contexts = [];
  for (const line of lines) {
    const product = products.get(line.product_id)!;
    if (!line.batch_id || line.book_units === null) {
      errors.push({ line: line.line_no, code: 'BATCH_REQUIRED', message: `${product.trade_name}: partiya yoki hisob qoldig'i yo'q` });
      continue;
    }
    contexts.push({ line, product });
  }
  if (errors.length) return;
  for (const { line, product } of contexts) {
    // Farq sanoq BOSHIDAGI hisob qoldig'iga nisbatan olinadi: sanoq davomidagi sotuvlar
    // allaqachon jurnalda bor va tuzatish ularning ustiga qo'shiladi.
    const diff = line.units - line.book_units!;
    if (diff === 0) continue;
    const after = await applyMovement(q, {
      orgId: ctx.orgId, branchId: doc.branch_id, locationId: doc.location_id, batchId: line.batch_id!, productId: product.id,
      delta: diff, kind: diff > 0 ? 'inventory_surplus' : 'inventory_shortage', documentId: doc.id, userId: ctx.userId, allowNegative: true,
    });
    if (after < 0) {
      await raiseAlert(q, ctx.orgId, doc.branch_id, 'NEGATIVE_STOCK', 'critical', `${product.trade_name}: inventarizatsiyadan keyin qoldiq manfiy (${after})`, { documentId: doc.id, batchId: line.batch_id });
    }
  }
}

async function loadDoc(q: Queryable, id: string, lock = false): Promise<{ doc: DocRow; lines: LineRow[] }> {
  const doc = (
    await q.query<DocRow>(
      `select id, branch_id, kind, status, number, doc_date, location_id, to_location_id, partner_id, reason, edo_document_id
       from documents where id = $1 ${lock ? 'for update' : ''}`,
      [id],
    )
  ).rows[0];
  if (!doc) throw notFound('Hujjat');
  const lines = (
    await q.query<LineRow>(
      `select id, line_no, product_id, batch_id, series, expiry_date, manufacture_date, units, book_units,
              base_price, purchase_price, retail_price, certificate_no, codes
       from document_lines where document_id = $1 order by line_no`,
      [id],
    )
  ).rows;
  return { doc, lines };
}

export async function postDocument(q: Queryable, ctx: UserCtx, id: string): Promise<{ number: string }> {
  const { doc, lines } = await loadDoc(q, id, true);
  if (!can(ctx.role, KIND_PERMISSION[doc.kind])) throw new ApiError(403, 'FORBIDDEN', 'Bu amal uchun huquqingiz yo\'q');
  assertBranch(ctx, doc.branch_id);
  if (doc.status !== 'draft') throw conflict('NOT_DRAFT', 'Faqat qoralama hujjat o\'tkaziladi');
  if (lines.length === 0) throw badRequest('EMPTY', 'Hujjatda qator yo\'q');

  const productIds = [...new Set(lines.map((l) => l.product_id))];
  const products = new Map(
    (
      await q.query<ProductRow>(
        'select id, trade_name, pack_size, vat_rate_bp, rx, marked, referent_price from products where id in (select jsonb_array_elements_text($1::jsonb)::uuid)',
        [json(productIds)],
      )
    ).rows.map((p) => [p.id, p]),
  );
  const settings = await loadSettings(q, ctx.orgId);
  const errors: PostingError[] = [];

  if (doc.kind === 'receipt') await postReceipt(q, ctx, doc, lines, products, settings, errors);
  else if (doc.kind === 'transfer') await postTransfer(q, ctx, doc, lines, products, settings, errors);
  else if (doc.kind === 'inventory') await postInventory(q, ctx, doc, lines, products, errors);
  else await postOutgoing(q, ctx, doc, lines, products, settings, errors);

  if (errors.length) {
    // Tranzaksiya bekor bo'ladi: hujjat qoralama holida qoladi.
    throw new ApiError(422, 'POSTING_FAILED', `Hujjatni o'tkazib bo'lmadi: ${errors[0]!.message}${errors.length > 1 ? ` (yana ${errors.length - 1} ta xato)` : ''}`, { errors });
  }
  await q.query("update documents set status = 'posted', posted_by = $2, posted_at = now() where id = $1", [id, ctx.userId]);
  await audit(q, ctx, 'post', 'document', id, { kind: doc.kind, number: doc.number });
  return { number: doc.number };
}

/** Qoralamani bekor qiladi; o'tkazilgan KIRIMni faqat tovarga hali tegilmagan bo'lsa qaytaradi. */
async function cancelDocument(q: Queryable, ctx: UserCtx, id: string): Promise<void> {
  const { doc, lines } = await loadDoc(q, id, true);
  if (!can(ctx.role, KIND_PERMISSION[doc.kind])) throw new ApiError(403, 'FORBIDDEN', 'Bu amal uchun huquqingiz yo\'q');
  assertBranch(ctx, doc.branch_id);
  if (doc.status === 'cancelled') throw conflict('ALREADY_CANCELLED', 'Hujjat allaqachon bekor qilingan');
  if (doc.status === 'posted') {
    if (doc.kind !== 'receipt') {
      throw conflict('CANNOT_CANCEL', 'O\'tkazilgan hujjat bekor qilinmaydi: teskari hujjat rasmiylashtiring');
    }
    for (const line of lines) {
      const other = (await q.query<{ n: number }>('select count(*)::int as n from stock_movements where batch_id = $1 and document_id is distinct from $2', [line.batch_id, id])).rows[0]!.n;
      if (other > 0) throw conflict('BATCH_IN_USE', 'Partiya bo\'yicha sotuv yoki boshqa harakat bor: kirimni bekor qilib bo\'lmaydi');
    }
    for (const line of lines) {
      await applyMovement(q, { orgId: ctx.orgId, branchId: doc.branch_id, locationId: doc.location_id, batchId: line.batch_id!, productId: line.product_id, delta: -line.units, kind: 'receipt_cancel', documentId: id, userId: ctx.userId });
      await q.query('delete from marking_codes where batch_id = $1', [line.batch_id]);
      await q.query("update batches set blocked = true, block_reason = 'Kirim hujjati bekor qilingan' where id = $1", [line.batch_id]);
    }
  }
  await q.query("update documents set status = 'cancelled', cancelled_by = $2, cancelled_at = now() where id = $1", [id, ctx.userId]);
  await audit(q, ctx, 'cancel', 'document', id, { kind: doc.kind, number: doc.number, wasPosted: doc.status === 'posted' });
}

/* ------------------------------------------------------------------ yo'llar */

/** Hujjat turi so'rov ichida bo'lgani uchun avval «umuman hujjat yurita oladimi» tekshiriladi: huquqsiz odam 400 emas, 403 oladi. */
function requireDocumentEditor(req: FastifyRequest): UserCtx {
  const ctx = requireUser(req);
  if (!Object.values(KIND_PERMISSION).some((p) => can(ctx.role, p))) throw new ApiError(403, 'FORBIDDEN', 'Bu amal uchun huquqingiz yo\'q');
  return ctx;
}

export function registerDocumentRoutes({ http, db, license }: App): void {
  http.get('/documents', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    const query = parse(
      z.object({
        kind: z.enum(DOC_KINDS).optional(),
        status: z.enum(['draft', 'posted', 'cancelled']).optional(),
        branchId: zUuid.optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
      }),
      req.query,
    );
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select d.id, d.kind, d.status, d.number, d.doc_date as "docDate", d.branch_id as "branchId", d.source,
                  d.supplier_doc_no as "supplierDocNo", d.total_purchase as "totalPurchase", d.total_retail as "totalRetail",
                  d.posted_at as "postedAt", p.name as "partnerName", l.name as "locationName", tl.name as "toLocationName",
                  u.full_name as "createdByName",
                  (select count(*)::int from document_lines dl where dl.document_id = d.id) as "lineCount"
           from documents d
           left join partners p on p.id = d.partner_id
           join locations l on l.id = d.location_id
           left join locations tl on tl.id = d.to_location_id
           join users u on u.id = d.created_by
           where ($1::text is null or d.kind = $1) and ($2::text is null or d.status = $2)
             and ($3::uuid is null or d.branch_id = $3) and ($4::uuid is null or d.branch_id = $4)
           order by d.created_at desc limit $5`,
          [query.kind ?? null, query.status ?? null, query.branchId ?? null, ctx.branchId, query.limit],
        )
      ).rows,
    }));
  });

  http.get('/documents/:id', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return db.tenant(ctx.orgId, async (q) => {
      const doc = (
        await q.query<{ branchId: string }>(
          `select d.id, d.kind, d.status, d.number, d.doc_date as "docDate", d.branch_id as "branchId",
                  d.location_id as "locationId", d.to_location_id as "toLocationId", d.partner_id as "partnerId",
                  d.supplier_doc_no as "supplierDocNo", d.supplier_doc_date as "supplierDocDate", d.source,
                  d.edo_document_id as "edoDocumentId", d.reason, d.note, d.total_purchase as "totalPurchase",
                  d.total_retail as "totalRetail", d.created_at as "createdAt", d.posted_at as "postedAt"
           from documents d where d.id = $1`,
          [id],
        )
      ).rows[0];
      if (!doc) throw notFound('Hujjat');
      assertBranch(ctx, doc.branchId);
      const lines = (
        await q.query(
          `select dl.id, dl.line_no as "lineNo", dl.product_id as "productId", p.trade_name as "productName", p.pack_size as "packSize",
                  p.unit_name as "unitName", p.rx, p.marked, p.vat_rate_bp as "vatRateBp", p.referent_price as "referentPrice",
                  dl.batch_id as "batchId", coalesce(dl.series, b.series) as series,
                  coalesce(dl.expiry_date, b.expiry_date) as "expiryDate", dl.manufacture_date as "manufactureDate",
                  dl.units, dl.book_units as "bookUnits", dl.base_price as "basePrice", dl.purchase_price as "purchasePrice",
                  dl.retail_price as "retailPrice", dl.certificate_no as "certificateNo", dl.codes, dl.note
           from document_lines dl join products p on p.id = dl.product_id left join batches b on b.id = dl.batch_id
           where dl.document_id = $1 order by dl.line_no`,
          [id],
        )
      ).rows;
      return { ...doc, lines };
    });
  });

  http.post('/documents', async (req) => {
    requireDocumentEditor(req);
    const body = parse(docSchema, req.body);
    const ctx = requireUser(req, KIND_PERMISSION[body.kind]);
    assertBranch(ctx, body.branchId);
    // Yangi kirim obuna cheklangan bosqichda yopiladi; qolgan ombor hujjatlari sotuv to'xtaguncha ishlaydi.
    if (body.kind === 'receipt') await license.assert('receive');
    return db.tenant(ctx.orgId, (q) => createDraft(q, ctx, body));
  });

  http.put('/documents/:id', async (req) => {
    requireDocumentEditor(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(docSchema, req.body);
    const ctx = requireUser(req, KIND_PERMISSION[body.kind]);
    assertBranch(ctx, body.branchId);
    return db.tenant(ctx.orgId, async (q) => {
      const { doc } = await loadDoc(q, id, true);
      assertBranch(ctx, doc.branch_id); // begona filial hujjatini o'z filialiga «ko'chirib» olish mumkin emas
      if (doc.status !== 'draft') throw conflict('NOT_DRAFT', 'Faqat qoralama hujjat tahrirlanadi');
      if (doc.kind !== body.kind) throw badRequest('KIND_CHANGE', 'Hujjat turini o\'zgartirib bo\'lmaydi');
      await assertLocations(q, body);
      await q.query(
        `update documents set branch_id=$2, doc_date=$3, location_id=$4, to_location_id=$5, partner_id=$6,
                supplier_doc_no=$7, supplier_doc_date=$8, reason=$9, note=$10 where id = $1`,
        [id, body.branchId, body.docDate, body.locationId, body.toLocationId ?? null, body.partnerId ?? null, body.supplierDocNo ?? null, body.supplierDocDate ?? null, body.reason ?? null, body.note ?? null],
      );
      await writeLines(q, ctx.orgId, id, body.lines);
      await audit(q, ctx, 'update', 'document', id, { lines: body.lines.length });
      return { ok: true };
    });
  });

  http.post('/documents/:id/post', async (req) => {
    const ctx = requireDocumentEditor(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const kind = await db.tenant(ctx.orgId, async (q) => (await q.query<{ kind: string }>('select kind from documents where id = $1', [id])).rows[0]?.kind);
    if (kind === 'receipt') await license.assert('receive');
    return db.tenant(ctx.orgId, (q) => postDocument(q, ctx, id));
  });

  http.post('/documents/:id/cancel', async (req) => {
    const ctx = requireDocumentEditor(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return db.tenant(ctx.orgId, async (q) => {
      await cancelDocument(q, ctx, id);
      return { ok: true };
    });
  });

  // Inventarizatsiyani boshlash: joydagi joriy qoldiq "surati" hujjat qatorlariga yoziladi.
  // Savdo to'xtatilmaydi: sanoq davomidagi sotuvlar jurnalda qoladi, tuzatish suratga nisbatan hisoblanadi.
  http.post('/inventory/start', async (req) => {
    const ctx = requireUser(req, 'stock.inventory');
    const body = parse(
      z.object({
        branchId: zUuid,
        locationId: zUuid,
        docDate: zDate,
        /** Qisman inventarizatsiya: faqat nazoratdagi dorilar yoki tanlangan tovarlar. */
        scope: z.enum(['all', 'controlled']).default('all'),
        productIds: z.array(zUuid).max(5000).optional(),
        note: z.string().max(500).optional(),
      }),
      req.body,
    );
    assertBranch(ctx, body.branchId);
    return db.tenant(ctx.orgId, async (q) => {
      const rows = (
        await q.query<{ product_id: string; batch_id: string; units: number }>(
          `select s.product_id, s.batch_id, s.units from stock_balances s
           join products p on p.id = s.product_id join batches b on b.id = s.batch_id
           where s.location_id = $1 and s.units <> 0
             and ($2 = 'all' or p.controlled <> 'none')
             and ($3::jsonb is null or s.product_id in (select jsonb_array_elements_text($3::jsonb)::uuid))
           order by lower(p.trade_name), b.expiry_date`,
          [body.locationId, body.scope, body.productIds ? json(body.productIds) : null],
        )
      ).rows;
      return createDraft(q, ctx, {
        kind: 'inventory', branchId: body.branchId, docDate: body.docDate, locationId: body.locationId, note: body.note ?? null,
        lines: rows.map((r) => ({ productId: r.product_id, batchId: r.batch_id, units: r.units, bookUnits: r.units, codes: [] })),
      });
    });
  });
}
