/** Qoldiq ko'rinishlari, narx belgilash, seriyani bloklash, sotuvlar va hisobotlar. */
import { can, validateRetailPrice } from '@pos-med/domain';
import { z } from 'zod';
import { type App, assertBranch, audit, badRequest, notFound, parse, requireUser, zDate, zMoney, zText, zUuid } from '../http.ts';
import { loadSettings } from '../settings.ts';

export function registerWarehouseRoutes({ http, db }: App): void {
  /* ------------------------------------------------------------ qoldiq */

  // Partiya darajasidagi qoldiq: "qaysi seriyadan, qaysi muddat bilan, qaysi narxda nechta".
  http.get('/stock', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    const query = parse(
      z.object({
        branchId: zUuid.optional(),
        locationId: zUuid.optional(),
        productId: zUuid.optional(),
        q: z.string().trim().max(100).optional(),
        expiringInDays: z.coerce.number().int().min(0).max(3650).optional(),
        includeZero: z.enum(['true', 'false']).default('false'),
        limit: z.coerce.number().int().min(1).max(2000).default(500),
      }),
      req.query,
    );
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select s.batch_id as "batchId", s.location_id as "locationId", l.name as "locationName", l.kind as "locationKind",
                  l.branch_id as "branchId", s.units, p.id as "productId", p.trade_name as "productName", p.inn, p.unit_name as "unitName",
                  p.pack_size as "packSize", p.rx, p.marked, p.controlled, p.vat_rate_bp as "vatRateBp", p.referent_price as "referentPrice",
                  b.series, b.expiry_date as "expiryDate", b.base_price as "basePrice", b.purchase_price as "purchasePrice",
                  b.retail_price as "retailPrice", b.blocked, b.block_reason as "blockReason",
                  (b.expiry_date - current_date) as "daysLeft",
                  (select count(*)::int from marking_codes m where m.batch_id = b.id and m.location_id = s.location_id and m.status in ('in_stock', 'opened')) as "codesInStock"
           from stock_balances s
           join locations l on l.id = s.location_id
           join batches b on b.id = s.batch_id
           join products p on p.id = s.product_id
           where ($1::uuid is null or l.branch_id = $1) and ($2::uuid is null or l.branch_id = $2)
             and ($3::uuid is null or s.location_id = $3) and ($4::uuid is null or s.product_id = $4)
             and ($5::text is null or lower(p.trade_name) like $5 or lower(coalesce(p.inn, '')) like $5 or lower(b.series) like $5)
             and ($6::int is null or b.expiry_date <= current_date + $6::int)
             and ($7::boolean or s.units <> 0)
           order by lower(p.trade_name), b.expiry_date limit $8`,
          [query.branchId ?? null, ctx.branchId, query.locationId ?? null, query.productId ?? null, query.q ? `%${query.q.toLowerCase()}%` : null, query.expiringInDays ?? null, query.includeZero === 'true', query.limit],
        )
      ).rows,
    }));
  });

  http.get('/batches/:id/movements', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select m.id, m.occurred_at as "occurredAt", m.kind, m.units_delta as "unitsDelta", l.name as "locationName",
                  d.number as "documentNumber", m.document_id as "documentId", m.sale_id as "saleId", u.full_name as "userName"
           from stock_movements m join locations l on l.id = m.location_id
           left join documents d on d.id = m.document_id left join users u on u.id = m.created_by
           where m.batch_id = $1 and ($2::uuid is null or l.branch_id = $2) order by m.id desc limit 500`,
          [id, ctx.branchId],
        )
      ).rows,
    }));
  });

  /* ------------------------------------------------------------ narx */

  http.patch('/batches/:id/price', async (req) => {
    const ctx = requireUser(req, 'price.write');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ retailPrice: zMoney.positive(), reason: z.string().trim().max(300).optional() }), req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const batch = (
        await q.query<{ retail_price: number; base_price: number | null; purchase_price: number; rx: boolean; vat_rate_bp: number; referent_price: number | null }>(
          `select b.retail_price, b.base_price, b.purchase_price, p.rx, p.vat_rate_bp, p.referent_price
           from batches b join products p on p.id = b.product_id where b.id = $1 for update of b`,
          [id],
        )
      ).rows[0];
      if (!batch) throw notFound('Partiya');
      const settings = await loadSettings(q, ctx.orgId);
      const violations = validateRetailPrice(
        body.retailPrice,
        { rx: batch.rx, basePrice: batch.base_price, purchasePrice: batch.purchase_price, vatRateBp: batch.vat_rate_bp, referentPrice: batch.referent_price },
        settings.pricing,
      );
      const blocking = violations.filter((v) => v.blocking && !(v.code === 'BELOW_COST' && can(ctx.role, 'price.override') && body.reason));
      if (blocking.length) throw badRequest('PRICE_RULE', blocking[0]!.message, { violations });
      if (batch.retail_price !== body.retailPrice) {
        await q.query('update batches set retail_price = $2 where id = $1', [id, body.retailPrice]);
        await q.query('insert into price_history (org_id, batch_id, old_price, new_price, reason, changed_by) values ($1,$2,$3,$4,$5,$6)', [ctx.orgId, id, batch.retail_price, body.retailPrice, body.reason ?? null, ctx.userId]);
        await audit(q, ctx, 'change_price', 'batch', id, { from: batch.retail_price, to: body.retailPrice, reason: body.reason });
      }
      return { ok: true, warnings: violations.filter((v) => !blocking.includes(v)) };
    });
  });

  /* ------------------------------------------------------------ seriyani bloklash (chaqirib olish) */

  http.post('/recalls', async (req) => {
    const ctx = requireUser(req, 'recall.manage');
    const body = parse(z.object({ productId: zUuid, series: zText, blocked: z.boolean(), reason: zText }), req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const r = await q.query(
        'update batches set blocked = $3, block_reason = case when $3 then $4 else null end where product_id = $1 and series = $2',
        [body.productId, body.series, body.blocked, body.reason],
      );
      if (r.rowCount === 0) throw notFound('Bu seriyadagi partiya');
      await audit(q, ctx, body.blocked ? 'block_series' : 'unblock_series', 'product', body.productId, body);
      return { batches: r.rowCount };
    });
  });

  /* ------------------------------------------------------------ sotuvlar */

  http.get('/sales', async (req) => {
    const ctx = requireUser(req, 'sales.read');
    const query = parse(
      z.object({ from: zDate, to: zDate, branchId: zUuid.optional(), registerId: zUuid.optional(), limit: z.coerce.number().int().min(1).max(1000).default(200) }),
      req.query,
    );
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select s.id, s.type, s.number, s.created_at as "createdAt", s.total, s.vat_total as "vatTotal", s.discount_total as "discountTotal",
                  s.payments, s.fiscal_mode as "fiscalMode", s.fiscal_status as "fiscalStatus", s.fiscal_sign as "fiscalSign", s.offline,
                  r.name as "registerName", u.full_name as "cashierName", s.original_sale_id as "originalSaleId"
           from sales s join registers r on r.id = s.register_id join users u on u.id = s.cashier_id
           where s.created_at >= $1::date and s.created_at < $2::date + 1
             and ($3::uuid is null or s.branch_id = $3) and ($4::uuid is null or s.branch_id = $4)
             and ($5::uuid is null or s.register_id = $5)
           order by s.created_at desc limit $6`,
          [query.from, query.to, query.branchId ?? null, ctx.branchId, query.registerId ?? null, query.limit],
        )
      ).rows,
    }));
  });

  http.get('/sales/:id', async (req) => {
    const ctx = requireUser(req, 'sales.read');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return db.tenant(ctx.orgId, async (q) => {
      const sale = (await q.query<{ branch_id: string }>('select * from sales where id = $1', [id])).rows[0];
      if (!sale) throw notFound('Chek');
      assertBranch(ctx, sale.branch_id);
      const lines = (
        await q.query(
          `select sl.line_no as "lineNo", p.trade_name as "productName", b.series, b.expiry_date as "expiryDate", sl.units, sl.pack_size as "packSize",
                  sl.pack_price as "packPrice", sl.discount, sl.total, sl.vat, sl.marking_codes as "markingCodes", sl.prescription
           from sale_lines sl join products p on p.id = sl.product_id join batches b on b.id = sl.batch_id
           where sl.sale_id = $1 order by sl.line_no`,
          [id],
        )
      ).rows;
      return { sale, lines };
    });
  });

  /* ------------------------------------------------------------ hisobotlar */

  const period = z.object({ from: zDate, to: zDate, branchId: zUuid.optional() });

  // Kunlik savdo: tushum, qaytarish, QQS, to'lov turlari. Sinov (fiskal bo'lmagan) cheklar alohida ko'rsatiladi.
  http.get('/reports/sales-summary', async (req) => {
    const ctx = requireUser(req, 'reports.read');
    const query = parse(period, req.query);
    return db.tenant(ctx.orgId, async (q) => {
      const params = [query.from, query.to, query.branchId ?? null, ctx.branchId];
      const where = `s.created_at >= $1::date and s.created_at < $2::date + 1 and ($3::uuid is null or s.branch_id = $3) and ($4::uuid is null or s.branch_id = $4)`;
      const byDay = (
        await q.query(
          `select (s.created_at at time zone 'Asia/Tashkent')::date as day,
                  count(*) filter (where s.type = 'sale')::int as "saleCount",
                  coalesce(sum(s.total) filter (where s.type = 'sale'), 0)::bigint as "saleTotal",
                  count(*) filter (where s.type = 'refund')::int as "refundCount",
                  coalesce(sum(s.total) filter (where s.type = 'refund'), 0)::bigint as "refundTotal",
                  coalesce(sum(case when s.type = 'sale' then s.vat_total else -s.vat_total end), 0)::bigint as "vatTotal",
                  count(*) filter (where s.fiscal_mode = 'test')::int as "nonFiscalCount"
           from sales s where ${where} group by 1 order by 1`,
          params,
        )
      ).rows;
      const byPayment = (
        await q.query(
          `select pay->>'method' as method, coalesce(pay->>'cardType', '') as "cardType",
                  sum(case when s.type = 'sale' then (pay->>'amount')::bigint else -(pay->>'amount')::bigint end)::bigint as amount
           from sales s, jsonb_array_elements(s.payments) pay where ${where} group by 1, 2 order by 1, 2`,
          params,
        )
      ).rows;
      const change = (await q.query<{ change: number }>(`select coalesce(sum(case when s.type = 'sale' then s.change else 0 end), 0)::bigint as change from sales s where ${where}`, params)).rows[0]!.change;
      return { byDay, byPayment, changeGiven: change };
    });
  });

  // Yalpi foyda partiya bo'yicha: sotuv summasi (QQSsiz emas, QQS bilan) minus kirim narxi.
  http.get('/reports/profit', async (req) => {
    const ctx = requireUser(req, 'reports.read');
    const query = parse(period, req.query);
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select p.id as "productId", p.trade_name as "productName",
                  sum(case when s.type = 'sale' then sl.units else -sl.units end)::int as units,
                  sum(case when s.type = 'sale' then sl.total else -sl.total end)::bigint as revenue,
                  sum(case when s.type = 'sale' then 1 else -1 end * round(b.purchase_price::numeric * sl.units / sl.pack_size))::bigint as cost
           from sale_lines sl join sales s on s.id = sl.sale_id join products p on p.id = sl.product_id join batches b on b.id = sl.batch_id
           where s.created_at >= $1::date and s.created_at < $2::date + 1
             and ($3::uuid is null or s.branch_id = $3) and ($4::uuid is null or s.branch_id = $4)
           group by p.id, p.trade_name order by revenue desc limit 500`,
          [query.from, query.to, query.branchId ?? null, ctx.branchId],
        )
      ).rows,
    }));
  });

  // Minimal qoldiqdan past tovarlar (buyurtma taklifi uchun asos).
  http.get('/reports/low-stock', async (req) => {
    const ctx = requireUser(req, 'reports.read');
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select p.id as "productId", p.trade_name as "productName", p.pack_size as "packSize", p.unit_name as "unitName",
                  p.min_stock_units as "minStockUnits", coalesce(sum(s.units) filter (where b.expiry_date >= current_date and not b.blocked), 0)::int as "stockUnits"
           from products p left join stock_balances s on s.product_id = p.id left join batches b on b.id = s.batch_id
           where p.active and p.min_stock_units > 0
           group by p.id having coalesce(sum(s.units) filter (where b.expiry_date >= current_date and not b.blocked), 0) < p.min_stock_units
           order by lower(p.trade_name)`,
        )
      ).rows,
    }));
  });

  // Predmet-miqdoriy hisob jurnali: nazoratdagi (giyohvandlik, psixotrop, kuchli ta'sir qiluvchi)
  // dorilar bo'yicha davr boshidagi qoldiq, kirim, chiqim va davr oxiridagi qoldiq.
  http.get('/reports/controlled-journal', async (req) => {
    const ctx = requireUser(req, 'reports.read');
    const query = parse(period, req.query);
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select p.id as "productId", p.trade_name as "productName", p.controlled, p.unit_name as "unitName", p.pack_size as "packSize",
                  b.series, b.expiry_date as "expiryDate",
                  coalesce(sum(m.units_delta) filter (where m.occurred_at < $1::date), 0)::int as "openingUnits",
                  coalesce(sum(m.units_delta) filter (where m.occurred_at >= $1::date and m.occurred_at < $2::date + 1 and m.units_delta > 0), 0)::int as "inUnits",
                  coalesce(-sum(m.units_delta) filter (where m.occurred_at >= $1::date and m.occurred_at < $2::date + 1 and m.units_delta < 0), 0)::int as "outUnits",
                  coalesce(sum(m.units_delta) filter (where m.occurred_at < $2::date + 1), 0)::int as "closingUnits"
           from stock_movements m join products p on p.id = m.product_id join batches b on b.id = m.batch_id
           where p.controlled <> 'none' and ($3::uuid is null or m.branch_id = $3) and ($4::uuid is null or m.branch_id = $4)
           group by p.id, b.id order by lower(p.trade_name), b.expiry_date`,
          [query.from, query.to, query.branchId ?? null, ctx.branchId],
        )
      ).rows,
    }));
  });

  http.get('/dashboard', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    return db.tenant(ctx.orgId, async (q) => {
      const one = async <T>(sql: string, params: unknown[] = []) => (await q.query<T>(sql, params)).rows[0]!;
      const b = ctx.branchId;
      const stock = await one<{ value: number; expired: number; expiring30: number; expiring90: number }>(
        `select coalesce(sum(round(bt.retail_price::numeric * s.units / p.pack_size)), 0)::bigint as value,
                count(*) filter (where bt.expiry_date < current_date and s.units > 0)::int as expired,
                count(*) filter (where bt.expiry_date >= current_date and bt.expiry_date <= current_date + 30 and s.units > 0)::int as expiring30,
                count(*) filter (where bt.expiry_date > current_date + 30 and bt.expiry_date <= current_date + 90 and s.units > 0)::int as expiring90
         from stock_balances s join batches bt on bt.id = s.batch_id join products p on p.id = s.product_id join locations l on l.id = s.location_id
         where ($1::uuid is null or l.branch_id = $1)`,
        [b],
      );
      const today = await one<{ sales: number; total: number; nonFiscal: number }>(
        `select count(*) filter (where type = 'sale')::int as sales,
                coalesce(sum(case when type = 'sale' then total else -total end), 0)::bigint as total,
                count(*) filter (where fiscal_mode = 'test')::int as "nonFiscal"
         from sales where created_at >= (now() at time zone 'Asia/Tashkent')::date and ($1::uuid is null or branch_id = $1)`,
        [b],
      );
      const alerts = await one<{ open: number; critical: number }>(
        `select count(*)::int as open, count(*) filter (where severity = 'critical')::int as critical
         from alerts where resolved_at is null and ($1::uuid is null or branch_id = $1 or branch_id is null)`,
        [b],
      );
      const drafts = await one<{ n: number }>("select count(*)::int as n from documents where status = 'draft' and ($1::uuid is null or branch_id = $1)", [b]);
      // Savdo raqamlari faqat `sales.read` bilan (omborchi ko'rmaydi) — `/dashboard/overview` dagi kabi.
      return { stock, today: can(ctx.role, 'sales.read') ? today : null, alerts, draftDocuments: drafts.n };
    });
  });
}
