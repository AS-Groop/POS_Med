/**
 * Kassa bilan almashinuv.
 *
 *  GET  /pos/sync  — serverdan kassaga: tovarlar, partiyalar, qoldiq, kodlar, kassirlar, sozlamalar.
 *  POST /pos/push  — kassadan serverga: smena, kassa amallari, cheklar.
 *
 * Asosiy tamoyil: chek kassada ALLAQACHON urilgan — xaridor dorini olib ketgan. Shuning
 * uchun server sotuvni hech qachon "rad etmaydi": uni qayd qiladi va nomuvofiqlik bo'lsa
 * (manfiy qoldiq, ikki marta sotilgan kod, summa farqi) ogohlantirish yaratadi.
 * Har bir hodisa noyob id ga ega, takroriy yuborish xavfsiz (idempotent).
 */
import {
  type PosEvent,
  type PosPushResult,
  type PosSale,
  type RegisterConfig,
  type SyncPullResponse,
  ROLE_PERMISSIONS,
  ROLES,
  computePriceLimits,
  daysBetween,
  lineGross,
  vatIncluded,
} from '@pos-med/domain';
import { z } from 'zod';
import { type Queryable, json } from '../db.ts';
import { DRUG_CATALOG_COLUMNS, searchDrugCatalog } from '../drug-catalog.ts';
import { type App, type RegisterCtx, audit, parse, raiseAlert, requireRegister, zMoney, zUuid } from '../http.ts';
import { aslSummary, loadAslChecks } from '../markirovka/service.ts';
import { loadSettings } from '../settings.ts';
import { applyMovement, consumeCodes, identitiesOf, loadCodes } from '../stock.ts';

const zIso = z.string().datetime({ offset: true });
const zPayment = z.object({
  method: z.enum(['cash', 'card', 'qr']),
  amount: zMoney.positive(),
  cardType: z.enum(['personal', 'corporate', 'social']).optional(),
  rrn: z.string().max(40).optional(),
  socialCardMasked: z.string().max(20).optional(),
});
const zPrescription = z.object({
  kind: z.enum(['electronic', 'paper']),
  number: z.string().min(1).max(80),
  verified: z.boolean(),
  doctor: z.string().max(200).optional(),
});
const zFiscal = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('fiscal'),
    status: z.enum(['registered', 'queued']),
    fiscalSign: z.string().min(1).max(200),
    receiptSeq: z.string().max(60),
    moduleSerial: z.string().max(60),
    qrUrl: z.string().max(1000),
    registeredAt: zIso,
  }),
  z.object({ mode: z.literal('test'), status: z.literal('not_fiscal'), notice: z.string().max(200) }),
]);
const zSaleLine = z.object({
  id: zUuid,
  productId: zUuid,
  batchId: zUuid,
  units: z.number().int().positive(),
  packSize: z.number().int().positive(),
  packPrice: zMoney,
  vatRateBp: z.number().int().min(0).max(10000),
  gross: zMoney,
  discount: zMoney,
  total: zMoney,
  vat: zMoney,
  markingCodes: z.array(z.string().max(400)).max(500),
  prescription: zPrescription.nullable(),
  originalLineId: zUuid.nullable(),
});
const zSale = z.object({
  id: zUuid,
  type: z.enum(['sale', 'refund']),
  shiftId: zUuid,
  cashierId: zUuid,
  number: z.number().int().positive(),
  createdAt: zIso,
  lines: z.array(zSaleLine).min(1).max(500),
  payments: z.array(zPayment).min(1).max(10),
  subtotal: zMoney,
  discountTotal: zMoney,
  total: zMoney,
  vatTotal: zMoney,
  change: zMoney,
  originalSaleId: zUuid.nullable(),
  fiscal: zFiscal,
  offline: z.boolean(),
  // 943-son qaror: tuzatuvchi chek asosi (1-ilova 38¹-band) va qaytarishda xaridor F.I.O. (37-band). Eski kassada yo'q.
  correction: z.object({ reason: z.enum(['no_register', 'violation']), basis: z.string().min(1).max(200), settledOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).nullable().optional(),
  refundBuyer: z.string().max(150).nullable().optional(),
});
const zEvent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shift_opened'), id: zUuid, shiftId: zUuid, cashierId: zUuid, at: zIso, openingCash: zMoney }),
  z.object({ kind: z.literal('shift_closed'), id: zUuid, shiftId: zUuid, cashierId: zUuid, at: zIso, countedCash: zMoney, expectedCash: z.number().int() }),
  z.object({ kind: z.literal('cash_operation'), id: zUuid, shiftId: zUuid, cashierId: zUuid, at: zIso, direction: z.enum(['in', 'out']), amount: zMoney.positive(), reason: z.string().min(1).max(300) }),
  z.object({ kind: z.literal('sale'), id: zUuid, sale: zSale }),
  z.object({ kind: z.literal('security'), id: zUuid, at: zIso, code: z.string().regex(/^[A-Z_]{2,40}$/), message: z.string().min(1).max(500) }),
  z.object({ kind: z.literal('defectura'), id: zUuid, at: zIso, cashierId: zUuid, productId: zUuid.nullable(), mxikCode: z.string().regex(/^\d{17}$/).nullable(), name: z.string().trim().min(1).max(300) }),
]);

class RejectEvent extends Error {}

async function ensureCashier(q: Queryable, cashierId: string): Promise<void> {
  // Tashqi kalit tekshiruvi RLS ni chetlab o'tadi, shuning uchun boshqa tashkilot
  // foydalanuvchisi ko'rsatilmaganini ochiq tekshiramiz.
  const ok = (await q.query('select 1 from users where id = $1', [cashierId])).rows.length > 0;
  if (!ok) throw new RejectEvent('Kassir topilmadi');
}

async function ensureShift(q: Queryable, reg: RegisterCtx, shiftId: string, cashierId: string, at: string, openingCash = 0): Promise<void> {
  await q.query(
    `insert into shifts (id, org_id, branch_id, register_id, cashier_id, opened_at, opening_cash)
     values ($1,$2,$3,$4,$5,$6,$7) on conflict (id) do nothing`,
    [shiftId, reg.orgId, reg.branchId, reg.registerId, cashierId, at, openingCash],
  );
  const row = (await q.query<{ register_id: string }>('select register_id from shifts where id = $1', [shiftId])).rows[0];
  if (!row || row.register_id !== reg.registerId) throw new RejectEvent('Smena boshqa kassaga tegishli');
}

async function ingestSale(q: Queryable, reg: RegisterCtx, sale: PosSale): Promise<string[]> {
  const alerts: string[] = [];
  const alert = async (kind: string, severity: 'warning' | 'critical', message: string, data: object = {}) => {
    alerts.push(kind);
    await raiseAlert(q, reg.orgId, reg.branchId, kind, severity, `Chek №${sale.number} (${reg.name}): ${message}`, { saleId: sale.id, ...data });
  };

  await ensureCashier(q, sale.cashierId);
  await ensureShift(q, reg, sale.shiftId, sale.cashierId, sale.createdAt);
  const settings = await loadSettings(q, reg.orgId);
  const saleDate = sale.createdAt.slice(0, 10);

  // Summalarni qayta hisoblab tekshiramiz (kassa va server bir xil domen kodidan foydalanadi).
  let total = 0;
  let consistent = true;
  for (const l of sale.lines) {
    const gross = lineGross(l.packPrice, l.units, l.packSize);
    // Qaytarish qatorida summa asl chekdagi summaning mutanosib ulushi, shuning uchun narx × miqdor tekshirilmaydi.
    if (sale.type === 'sale' && (l.gross !== gross || l.total !== gross - l.discount)) consistent = false;
    if (l.vat !== vatIncluded(l.total, l.vatRateBp)) consistent = false;
    total += l.total;
  }
  const paid = sale.payments.reduce((a, p) => a + p.amount, 0);
  if (!consistent || total !== sale.total || paid - sale.change !== sale.total) {
    await alert('TOTAL_MISMATCH', 'critical', 'chek summalari qayta hisob bilan mos kelmadi');
  }

  if (sale.type === 'refund') {
    if (!sale.originalSaleId) throw new RejectEvent('Qaytarish chekida asl chek ko\'rsatilmagan');
    const original = (await q.query('select 1 from sales where id = $1', [sale.originalSaleId])).rows.length > 0;
    if (!original) throw new RejectEvent('Asl chek serverda topilmadi (avval u yuborilishi kerak)');
  }

  await q.query(
    `insert into sales (id, org_id, branch_id, register_id, shift_id, cashier_id, type, number, created_at, subtotal, discount_total,
                        total, vat_total, change, payments, original_sale_id, fiscal_mode, fiscal_status, fiscal_sign,
                        fiscal_receipt_seq, fiscal_module_serial, fiscal_qr_url, offline, correction, refund_buyer)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25)`,
    [
      sale.id, reg.orgId, reg.branchId, reg.registerId, sale.shiftId, sale.cashierId, sale.type, sale.number, sale.createdAt,
      sale.subtotal, sale.discountTotal, sale.total, sale.vatTotal, sale.change, json(sale.payments), sale.originalSaleId,
      sale.fiscal.mode, sale.fiscal.status,
      sale.fiscal.mode === 'fiscal' ? sale.fiscal.fiscalSign : null,
      sale.fiscal.mode === 'fiscal' ? sale.fiscal.receiptSeq : null,
      sale.fiscal.mode === 'fiscal' ? sale.fiscal.moduleSerial : null,
      sale.fiscal.mode === 'fiscal' ? sale.fiscal.qrUrl : null,
      sale.offline,
      sale.correction ? json(sale.correction) : null,
      sale.refundBuyer ?? null,
    ],
  );

  let lineNo = 0;
  for (const l of sale.lines) {
    lineNo += 1;
    const batch = (
      await q.query<{
        product_id: string; expiry_date: string; blocked: boolean; base_price: number | null; purchase_price: number;
        trade_name: string; rx: boolean; marked: boolean; pack_size: number; vat_rate_bp: number; referent_price: number | null; reg_annulled: boolean;
      }>(
        `select b.product_id, b.expiry_date, b.blocked, b.base_price, b.purchase_price,
                p.trade_name, p.rx, p.marked, p.pack_size, p.vat_rate_bp, p.referent_price,
                exists (select 1 from drug_catalog c where c.mxik_code = p.mxik_code and c.annulled) as reg_annulled
         from batches b join products p on p.id = b.product_id where b.id = $1`,
        [l.batchId],
      )
    ).rows[0];
    if (!batch || batch.product_id !== l.productId) throw new RejectEvent(`${lineNo}-qator: partiya yoki tovar topilmadi`);

    await q.query(
      `insert into sale_lines (id, org_id, sale_id, line_no, product_id, batch_id, units, pack_size, pack_price, vat_rate_bp,
                               gross, discount, total, vat, marking_codes, prescription, original_line_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::jsonb,$17)`,
      [l.id, reg.orgId, sale.id, lineNo, l.productId, l.batchId, l.units, l.packSize, l.packPrice, l.vatRateBp, l.gross, l.discount, l.total, l.vat, json(l.markingCodes), l.prescription ? json(l.prescription) : null, l.originalLineId],
    );

    const { identities, invalid } = identitiesOf(l.markingCodes);
    const codes = await loadCodes(q, identities);

    if (sale.type === 'sale') {
      const after = await applyMovement(q, { orgId: reg.orgId, branchId: reg.branchId, locationId: reg.saleLocationId, batchId: l.batchId, productId: l.productId, delta: -l.units, kind: 'sale', saleId: sale.id, userId: sale.cashierId, occurredAt: sale.createdAt, allowNegative: true });
      if (after < 0) await alert('NEGATIVE_STOCK', 'critical', `${batch.trade_name}: qoldiq manfiy bo'ldi (${after})`, { batchId: l.batchId });
      if (daysBetween(saleDate, batch.expiry_date) < 0) await alert('EXPIRED_SOLD', 'critical', `${batch.trade_name}: yaroqlilik muddati o'tgan partiya sotilgan`, { batchId: l.batchId });
      if (batch.blocked) await alert('BLOCKED_SOLD', 'critical', `${batch.trade_name}: bloklangan seriya sotilgan`, { batchId: l.batchId });
      // Kassa buni o'zi to'xtatadi; bu yerga yetib kelgan bo'lsa (eski kassa, sinxronlanmagan ro'yxat) — qayd qilinadi (7-qoida).
      if (batch.reg_annulled && (settings.salePolicy.annulledRegPolicy ?? 'block') !== 'off') await alert('REG_ANNULLED_SOLD', 'critical', `${batch.trade_name}: ro'yxatdan o'tkazish guvohnomasi bekor qilingan dori sotilgan`, { batchId: l.batchId });
      // 943-son qaror (PF-191): retsept dorisi faqat elektron retsept ID bilan. `require` da kassa o'zi to'xtatadi; `warn` da
      // (yoki eski kassadan) shunday sotuv kelsa — qayd. `off` — tekshirilmaydi.
      if (batch.rx && settings.salePolicy.rxPolicy !== 'off' && (!l.prescription || l.prescription.kind !== 'electronic')) await alert('RX_WITHOUT_PRESCRIPTION', 'warning', `${batch.trade_name}: elektron retseptsiz sotilgan`);
      const limits = computePriceLimits({ rx: batch.rx, basePrice: batch.base_price, purchasePrice: batch.purchase_price, vatRateBp: batch.vat_rate_bp, referentPrice: batch.referent_price }, settings.pricing);
      if (limits.max !== null && l.packPrice > limits.max) await alert('PRICE_OVER_LIMIT', 'critical', `${batch.trade_name}: narx ruxsat etilgan chegaradan yuqori`, { batchId: l.batchId });

      if (invalid.length) await alert('MARKING_UNREADABLE', 'warning', `${batch.trade_name}: ${invalid.length} ta kod o'qilmadi`);
      const usable = [];
      for (const identity of identities) {
        const row = codes.get(identity);
        if (!row) await alert('MARKING_UNKNOWN', 'warning', `${batch.trade_name}: kirim qilinmagan kod sotilgan`, { identity });
        else if (row.status !== 'in_stock' && row.status !== 'opened') await alert('MARKING_DOUBLE_SALE', 'critical', `${batch.trade_name}: kod avval sotilgan yoki muomaladan chiqqan`, { identity, status: row.status });
        else usable.push(row);
      }
      // Asl Belgisi: kassada salbiy natija bilan (ogohlantirish rejimida yoki oflayn tekshiruvdan keyin) sotilgan kod.
      if (settings.aslBelgisi.sale !== 'off' && identities.length) {
        const checks = await loadAslChecks(q, identities);
        for (const identity of identities) {
          const c = checks.get(identity);
          if (c?.verdict === 'negative') await alert('ASL_SOLD_NEGATIVE', 'warning', `${batch.trade_name}: Asl Belgisi tekshiruvidan o'tmagan kod sotilgan — ${aslSummary(c.issues)}`, { identity });
        }
      }
      const uncovered = await consumeCodes(q, usable, l.units, 'sold', sale.id);
      // Markirovka kodi chekda majburiy (943-son qaror, 2-ilova 6-band) — sozlamaga bog'liq emas.
      if (batch.marked && uncovered > 0) {
        await alert('MARKING_MISSING', 'critical', `${batch.trade_name}: markirovka kodisiz sotilgan (${uncovered} birlik)`);
      }
    } else {
      // Qaytgan dori qayta sotuvga emas, karantinga tushadi.
      await applyMovement(q, { orgId: reg.orgId, branchId: reg.branchId, locationId: reg.quarantineLocationId, batchId: l.batchId, productId: l.productId, delta: l.units, kind: 'sale_refund', saleId: sale.id, userId: sale.cashierId, occurredAt: sale.createdAt });
      if (l.originalLineId) {
        const orig = (await q.query<{ units: number; refunded: number }>(
          `select ol.units, coalesce((select sum(r.units) from sale_lines r where r.original_line_id = ol.id), 0)::int as refunded
           from sale_lines ol where ol.id = $1`,
          [l.originalLineId],
        )).rows[0];
        if (!orig) await alert('REFUND_LINE_UNKNOWN', 'warning', `${batch.trade_name}: asl chek qatori topilmadi`);
        else if (orig.refunded > orig.units) await alert('REFUND_EXCEEDS_SALE', 'critical', `${batch.trade_name}: qaytarilgan miqdor sotilganidan ko'p`);
      }
      let left = l.units;
      for (const identity of identities) {
        const row = codes.get(identity);
        if (!row) continue;
        const back = Math.min(left, batch.pack_size - row.units_left);
        if (back <= 0) continue;
        await q.query("update marking_codes set status = 'returned', units_left = units_left + $2, location_id = $3 where identity = $1", [identity, back, reg.quarantineLocationId]);
        left -= back;
      }
    }
  }
  return alerts;
}

async function ingestEvent(q: Queryable, reg: RegisterCtx, event: PosEvent): Promise<string[]> {
  switch (event.kind) {
    case 'shift_opened':
      await ensureCashier(q, event.cashierId);
      await ensureShift(q, reg, event.shiftId, event.cashierId, event.at, event.openingCash);
      return [];
    case 'shift_closed': {
      await ensureCashier(q, event.cashierId);
      await ensureShift(q, reg, event.shiftId, event.cashierId, event.at);
      await q.query('update shifts set closed_at = $2, counted_cash = $3, expected_cash = $4 where id = $1', [event.shiftId, event.at, event.countedCash, event.expectedCash]);
      if (event.countedCash !== event.expectedCash) {
        await raiseAlert(q, reg.orgId, reg.branchId, 'CASH_DISCREPANCY', 'warning', `${reg.name}: smena yopilganda naqd pul farqi ${(event.countedCash - event.expectedCash) / 100} so'm`, { shiftId: event.shiftId });
        return ['CASH_DISCREPANCY'];
      }
      return [];
    }
    case 'cash_operation':
      await ensureCashier(q, event.cashierId);
      await ensureShift(q, reg, event.shiftId, event.cashierId, event.at);
      await q.query(
        'insert into cash_operations (id, org_id, shift_id, register_id, cashier_id, at, direction, amount, reason) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [event.id, reg.orgId, event.shiftId, reg.registerId, event.cashierId, event.at, event.direction, event.amount, event.reason],
      );
      return [];
    case 'sale':
      return ingestSale(q, reg, event.sale);
    case 'security':
      // Kassa sotuvni o'zi to'xtatgan; tugun rahbariyatga darhol ko'rsatadi (panel ogohlantirishlari, markazga telemetriya).
      await raiseAlert(q, reg.orgId, reg.branchId, 'POS_SECURITY', event.code === 'TAMPERED' ? 'critical' : 'warning', `${reg.name}: ${event.message}`, { code: event.code, at: event.at });
      await audit(q, { orgId: reg.orgId, registerId: reg.registerId }, 'security', 'register', reg.registerId, { code: event.code, message: event.message });
      return ['POS_SECURITY'];
    case 'defectura': {
      // Defektura (so'ralgan, lekin yo'q). Kassadan kelgan productId shu tashkilotniki ekani tekshiriladi (FK RLS ni chetlab o'tadi).
      const productId = event.productId && (await q.query('select 1 from products where id = $1', [event.productId])).rows.length ? event.productId : null;
      const cashierId = (await q.query('select 1 from users where id = $1', [event.cashierId])).rows.length ? event.cashierId : null;
      await q.query(
        'insert into defectura (id, org_id, branch_id, register_id, cashier_id, product_id, mxik_code, name, at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (id) do nothing',
        [event.id, reg.orgId, reg.branchId, reg.registerId, cashierId, productId, event.mxikCode, event.name, event.at],
      );
      return [];
    }
  }
}

export function registerPosRoutes({ http, db, license, config: config_ }: App): void {
  // Kassa qidiruviga qo'shimcha: ma'lumotnomada bor, lekin dorixonada kartochkasi yo'q dorilar (faqat ma'lumot, sotilmaydi).
  http.get('/pos/drug-catalog/search', async (req) => {
    const reg = requireRegister(req);
    const query = parse(z.object({ q: z.string().trim().min(2).max(100), limit: z.coerce.number().int().min(1).max(30).default(15) }), req.query);
    return db.tenant(reg.orgId, async (q) => ({ items: await searchDrugCatalog(q, query.q, query.limit, true) }));
  });

  // Kassada noma'lum shtrix-kod skanerlanganda: dori ma'lumotnomada bormi (kassirga aniq xabar berish uchun).
  // Faqat ma'lumot — sotuvga ta'sir qilmaydi; kassa javobni qisqa kutadi va javobsiz ham ishlayveradi.
  http.get('/pos/drug-catalog', async (req) => {
    const reg = requireRegister(req);
    const { gtin } = parse(z.object({ gtin: z.string().regex(/^\d{8,14}$/) }), req.query);
    return db.tenant(reg.orgId, async (q) => {
      const item = (await q.query(`select ${DRUG_CATALOG_COLUMNS} from drug_catalog c where c.gtin = $1`, [gtin.padStart(14, '0')])).rows[0] ?? null;
      return { item };
    });
  });

  http.get('/pos/sync', async (req): Promise<SyncPullResponse> => {
    const reg = requireRegister(req);
    const query = parse(z.object({ cursor: z.string().max(100).optional(), appVersion: z.string().max(40).optional() }), req.query);
    const ls = await license.status();
    return db.tenant(reg.orgId, async (q) => {
      const epoch = (await q.query<{ value: string }>("select value from app_meta where key = 'sync_epoch'")).rows[0]!.value;
      const [cursorEpoch, cursorXid] = (query.cursor ?? '').split(':');
      // Epoxa mos kelmasa (baza tiklangan) yoki kursor yo'q bo'lsa — to'liq sinxron.
      const from = cursorEpoch === epoch && cursorXid && /^\d+$/.test(cursorXid) ? cursorXid : '0';
      // Shu raqamdan kichik barcha tranzaksiyalar yakunlangan: keyingi kursor shu bo'ladi.
      const xmin = (await q.query<{ xmin: string }>('select pg_snapshot_xmin(pg_current_snapshot())::text as xmin')).rows[0]!.xmin;

      const org = (await q.query<{ name: string; tin: string; vat_payer: boolean }>('select name, tin, vat_payer from organizations where id = $1', [reg.orgId])).rows[0]!;
      const branch = (await q.query<{ name: string; address: string }>('select name, address from branches where id = $1', [reg.branchId])).rows[0]!;
      const settings = await loadSettings(q, reg.orgId);
      const config: RegisterConfig = {
        registerId: reg.registerId, registerName: reg.name, orgId: reg.orgId, orgName: org.name, orgTin: org.tin, vatPayer: org.vat_payer,
        branchId: reg.branchId, branchName: branch.name, branchAddress: branch.address,
        saleLocationId: reg.saleLocationId, quarantineLocationId: reg.quarantineLocationId,
        pricing: settings.pricing, salePolicy: settings.salePolicy, offline: settings.offline, security: settings.security,
        asl: { ...settings.aslBelgisi, enabled: (await q.query("select 1 from asl_connections where org_id = $1 and api_key_enc is not null", [reg.orgId])).rows.length > 0 },
        license: ls ? { stage: ls.stage, warning: ls.warning, paidUntil: ls.paidUntil, salesBlockedAt: ls.salesBlockedAt, message: ls.message } : null,
      };

      const products = (
        await q.query<SyncPullResponse['products'][number]>(
          `select id, trade_name as "tradeName", inn, form, dosage, manufacturer, mxik_code as "mxikCode", package_code as "packageCode",
                  unit_name as "unitName", pack_size as "packSize", divisible, vat_rate_bp as "vatRateBp", rx, marked, controlled, storage,
                  referent_price as "referentPrice", active
           from products where updated_xid >= $1::xid8`,
          [from],
        )
      ).rows;
      const barcodes = (
        await q.query<SyncPullResponse['barcodes'][number]>('select id, product_id as "productId", gtin, active from product_barcodes where updated_xid >= $1::xid8', [from])
      ).rows;
      // Partiya kassaga uning savdo joyida qoldiq qatori bo'lgandagina kerak. Partiya o'zi
      // o'zgarmagan, lekin joyga endi ko'chirilgan bo'lsa ham yuboriladi.
      const batches = (
        await q.query<SyncPullResponse['batches'][number]>(
          `select b.id, b.product_id as "productId", b.series, b.expiry_date as "expiryDate", b.base_price as "basePrice",
                  b.purchase_price as "purchasePrice", b.retail_price as "retailPrice", b.blocked, b.received_at as "receivedAt"
           from batches b join stock_balances s on s.batch_id = b.id and s.location_id = $2
           where b.updated_xid >= $1::xid8 or s.updated_xid >= $1::xid8`,
          [from, reg.saleLocationId],
        )
      ).rows;
      const balances = (
        await q.query<SyncPullResponse['balances'][number]>(
          'select batch_id as "batchId", location_id as "locationId", units from stock_balances where location_id = $2 and updated_xid >= $1::xid8',
          [from, reg.saleLocationId],
        )
      ).rows;
      const markingCodes = (
        await q.query<SyncPullResponse['markingCodes'][number]>(
          `select m.identity, m.code, m.batch_id as "batchId", m.status, m.units_left as "unitsLeft"
           from marking_codes m
           where m.updated_xid >= $1::xid8
             and exists (select 1 from stock_balances s where s.batch_id = m.batch_id and s.location_id = $2)`,
          [from, reg.saleLocationId],
        )
      ).rows;
      const sellerRoles = ROLES.filter((r) => ROLE_PERMISSIONS[r].includes('pos.sell'));
      const cashiers = (
        await q.query<SyncPullResponse['cashiers'][number]>(
          `select id, login, full_name as "fullName", role, password_hash as "passwordHash", active
           from users where updated_xid >= $1::xid8 and role in (select jsonb_array_elements_text($2::jsonb))
             and (branch_id is null or branch_id = $3)`,
          [from, json(sellerRoles), reg.branchId],
        )
      ).rows;

      await q.query('update registers set last_seen_at = now(), app_version = coalesce($2, app_version) where id = $1', [reg.registerId, query.appVersion ?? null]);
      const annulledMxik = (await q.query<{ mxik_code: string }>('select mxik_code from drug_catalog where annulled order by mxik_code')).rows.map((r) => r.mxik_code);
      // Savdo joyidan boshqa joydagi qoldiq (zaxira ombor, sovutgich): kassa uni sotmaydi, faqat kassirga aytadi.
      // Karantin kiritilmaydi — u yerdagi tovar sotuvga qaytmaydi.
      const elsewhere = (
        await q.query<{ productId: string; locationName: string; units: number }>(
          `select b.product_id as "productId", l.name as "locationName", sum(s.units)::int as units
           from stock_balances s join batches b on b.id = s.batch_id join locations l on l.id = s.location_id
           where l.branch_id = $1 and l.id <> $2 and l.kind in ('storage', 'fridge') and l.active and s.units > 0 and not b.blocked
           group by b.product_id, l.name order by l.name`,
          [reg.branchId, reg.saleLocationId],
        )
      ).rows;
      return { cursor: `${epoch}:${xmin}`, serverTime: (config_.now?.() ?? new Date()).toISOString(), config, products, barcodes, batches, balances, markingCodes, cashiers, annulledMxik, elsewhere };
    });
  });

  http.post('/pos/push', async (req): Promise<PosPushResult> => {
    const reg = requireRegister(req);
    const body = parse(z.object({ events: z.array(z.unknown()).max(500) }), req.body);
    const results: PosPushResult['results'] = [];
    for (const raw of body.events) {
      const parsed = zEvent.safeParse(raw);
      const id = typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : 'unknown';
      if (!parsed.success) {
        results.push({ id, status: 'rejected', error: `Format xato: ${parsed.error.issues[0]?.path.join('.')}: ${parsed.error.issues[0]?.message}` });
        continue;
      }
      const event = parsed.data as PosEvent;
      try {
        // Har bir hodisa alohida tranzaksiyada: bittasining xatosi qolganlarini to'xtatmaydi.
        const outcome = await db.tenant(reg.orgId, async (q) => {
          const fresh = await q.query('insert into pos_events (id, org_id, register_id, kind) values ($1,$2,$3,$4) on conflict (id) do nothing', [event.id, reg.orgId, reg.registerId, event.kind]);
          if (fresh.rowCount === 0) return { status: 'duplicate' as const };
          const alerts = await ingestEvent(q, reg, event);
          return { status: 'accepted' as const, alerts };
        });
        results.push({ id: event.id, ...outcome });
      } catch (err) {
        if (!(err instanceof RejectEvent)) {
          // Kutilmagan (vaqtinchalik bo'lishi mumkin) xato: kassa hodisani keyinroq qayta yuboradi.
          req.log.error(err);
          results.push({ id: event.id, status: 'retry', error: 'Serverda qayta ishlash xatosi' });
          continue;
        }
        const message = err.message;
        results.push({ id: event.id, status: 'rejected', error: message });
        await db
          .tenant(reg.orgId, async (q) => {
            await raiseAlert(q, reg.orgId, reg.branchId, 'POS_EVENT_REJECTED', 'critical', `${reg.name}: kassadan kelgan hodisa qabul qilinmadi (${event.kind}): ${message}`, { eventId: event.id, event });
            await audit(q, { orgId: reg.orgId, registerId: reg.registerId }, 'reject', 'pos_event', event.id, { kind: event.kind, message });
          })
          .catch(() => undefined);
      }
    }
    await db.query('update registers set last_seen_at = now() where id = $1', [reg.registerId]);
    return { results, serverTime: (config_.now?.() ?? new Date()).toISOString() };
  });
}
