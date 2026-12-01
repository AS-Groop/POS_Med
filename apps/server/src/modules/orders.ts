/**
 * Distribyutorlarga buyurtma — dorixona tuguni (docs/BUYURTMA.md).
 *
 *  - Buyurtma taklifi (sotuv tezligi, minimal qoldiq, yo'ldagi buyurtmalar) — lokal, internetsiz.
 *  - Narxlar markazdan (distribyutorlarning joriy prays-listi), tovar kartochkalariga MXIK / shtrix-kod orqali bog'lanadi.
 *  - Buyurtma tugunda qoralama sifatida saqlanadi (internetsiz ham), markaz orqali yuboriladi; holati markazdan olinadi.
 *  - Kelgan tovar: buyurtmadan kirim qoralamasi; kirim o'tkazilgach markazga «qabul qilib olindi» yuboriladi.
 *
 * Tarmoq so'rovlari baza tranzaksiyasidan TASHQARIDA (8-qoida). Pul — tiyinda butun son.
 */
import { ORDER_CANCELLABLE, ORDER_FINAL, ORDER_STATUS_UZ, type OrderStatus, isValidGtin, suggestPacks } from '@pos-med/domain';
import { z } from 'zod';
import { type Queryable, json } from '../db.ts';
import { ApiError, type App, type UserCtx, assertBranch, audit, badRequest, conflict, notFound, parse, requireUser, zDate, zUuid } from '../http.ts';
import { type HubDistributor, type HubOffer, HubOrders, HubOrdersError } from '../orders/hub.ts';
import { createDraft } from './documents.ts';

const OPEN: OrderStatus[] = ['sent', 'delivered', 'accepted', 'shipped'];

interface OrderRow {
  id: string; branch_id: string; number: string; status: OrderStatus; distributor_id: string; distributor_name: string; distributor_tin: string | null;
  total: string; comment: string | null; hub_order_id: string | null; receipt_document_id: string | null; created_by: string | null;
}

const lineInput = z.object({
  priceItemId: zUuid,
  productId: zUuid.nullable().optional(),
  mxikCode: z.string().regex(/^\d{17}$/).nullable().optional(),
  gtin: z.string().regex(/^\d{14}$/).nullable().optional(),
  code: z.string().trim().max(60).nullable().optional(),
  name: z.string().trim().min(1).max(300),
  manufacturer: z.string().trim().max(200).nullable().optional(),
  qty: z.number().int().min(1).max(100_000),
  price: z.number().int().min(1).max(1e13),
  expiry: zDate.nullable().optional(),
});

export function registerOrderRoutes({ http, db, config, license }: App): void {
  const hub = new HubOrders({ license, secretsKey: config.secretsKey, fetchImpl: config.hubFetch });

  const hubError = (err: unknown): never => {
    if (err instanceof HubOrdersError) throw new ApiError(err.status === 401 ? 502 : err.status, err.code, err.message, err.details);
    throw err;
  };

  const loadOrder = async (q: Queryable, id: string): Promise<OrderRow> => {
    const row = (await q.query<OrderRow>('select id, branch_id, number, status, distributor_id, distributor_name, distributor_tin, total::text, comment, hub_order_id, receipt_document_id, created_by from purchase_orders where id = $1', [id])).rows[0];
    if (!row) throw notFound('Buyurtma');
    return row;
  };

  /** Qatorlarni tekshirib yozadi. Mijozdan kelgan productId shu tashkilotniki ekani tekshiriladi (RLS FK ni chetlab o'tadi). */
  const writeLines = async (q: Queryable, orgId: string, orderId: string, lines: z.infer<typeof lineInput>[]): Promise<number> => {
    const productIds = [...new Set(lines.map((l) => l.productId).filter((x): x is string => Boolean(x)))];
    if (productIds.length) {
      const found = (await q.query<{ id: string }>('select id from products where id in (select jsonb_array_elements_text($1::jsonb)::uuid)', [json(productIds)])).rows.length;
      if (found !== productIds.length) throw badRequest('BAD_PRODUCT', 'Tovar kartochkasi topilmadi');
    }
    if (new Set(lines.map((l) => l.priceItemId)).size !== lines.length) throw badRequest('DUPLICATE_LINE', 'Bitta taklif buyurtmada ikki marta');
    await q.query('delete from purchase_order_lines where order_id = $1', [orderId]);
    let total = 0;
    for (const [i, l] of lines.entries()) {
      total += l.price * l.qty;
      await q.query(
        `insert into purchase_order_lines (org_id, order_id, line_no, price_item_id, product_id, mxik_code, gtin, code, name, manufacturer, qty, price, expiry)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [orgId, orderId, i + 1, l.priceItemId, l.productId ?? null, l.mxikCode ?? null, l.gtin ?? null, l.code ?? null, l.name, l.manufacturer ?? null, l.qty, l.price, l.expiry ?? null],
      );
    }
    if (!Number.isSafeInteger(total)) throw badRequest('TOO_LARGE', 'Buyurtma summasi juda katta');
    await q.query('update purchase_orders set total = $2, updated_at = now() where id = $1', [orderId, total]);
    return total;
  };

  /* ------------------------------------------------------------------ distribyutorlar va narxlar (markazdan) */

  http.get('/orders/distributors', async (req) => {
    requireUser(req, 'orders.use');
    try {
      return await hub.call<{ items: HubDistributor[] }>('distributors', {});
    } catch (err) {
      return hubError(err);
    }
  });

  /**
   * Takliflar: tovar kartochkalari bo'yicha (MXIK va shtrix-kodlari) yoki matn bo'yicha qidiruv.
   * Har bir taklifga dorixonadagi tovar (`productId`) biriktiriladi — MXIK yoki shtrix-kod mos kelsa.
   */
  http.post('/orders/offers', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const body = parse(z.object({ productIds: z.array(zUuid).max(500).optional(), q: z.string().trim().min(2).max(100).optional() }), req.body);
    if (!body.productIds?.length && !body.q) throw badRequest('VALIDATION', 'Tovar yoki qidiruv matni kerak');
    const products = body.productIds?.length
      ? await db.tenant(ctx.orgId, async (q) => (await q.query<{ id: string; mxik_code: string | null; gtins: string[] }>(
        `select p.id, p.mxik_code, coalesce((select jsonb_agg(b.gtin) from product_barcodes b where b.product_id = p.id and b.active), '[]'::jsonb) as gtins
         from products p where p.id in (select jsonb_array_elements_text($1::jsonb)::uuid)`, [json(body.productIds)],
      )).rows)
      : [];
    let offers: HubOffer[];
    try {
      offers = body.q
        ? (await hub.call<{ items: HubOffer[] }>('search', { q: body.q, limit: 100 })).items
        : (await hub.call<{ items: HubOffer[] }>('offers', { mxik: [...new Set(products.map((p) => p.mxik_code).filter(Boolean))], gtin: [...new Set(products.flatMap((p) => p.gtins))] })).items;
    } catch (err) {
      return hubError(err);
    }
    // Taklif → dorixonadagi tovar: avval so'ralgan tovarlar ichidan, qidiruvda esa butun katalogdan.
    const mapped = await db.tenant(ctx.orgId, async (q) => {
      const byMxik = new Map<string, string>();
      const byGtin = new Map<string, string>();
      if (products.length) {
        for (const p of products) {
          if (p.mxik_code && !byMxik.has(p.mxik_code)) byMxik.set(p.mxik_code, p.id);
          for (const g of p.gtins) byGtin.set(g, p.id);
        }
      } else {
        const mx = [...new Set(offers.map((o) => o.mxikCode).filter(Boolean))];
        const gt = [...new Set(offers.map((o) => o.gtin).filter(Boolean))];
        for (const r of (await q.query<{ id: string; mxik_code: string }>('select id, mxik_code from products where active and mxik_code in (select jsonb_array_elements_text($1::jsonb)) order by created_at', [json(mx)])).rows) {
          if (!byMxik.has(r.mxik_code)) byMxik.set(r.mxik_code, r.id);
        }
        for (const r of (await q.query<{ product_id: string; gtin: string }>('select product_id, gtin from product_barcodes where active and gtin in (select jsonb_array_elements_text($1::jsonb))', [json(gt)])).rows) byGtin.set(r.gtin, r.product_id);
      }
      return offers.map((o) => ({ ...o, productId: (o.gtin && byGtin.get(o.gtin)) || (o.mxikCode && byMxik.get(o.mxikCode)) || null }));
    });
    return { items: mapped };
  });

  /* ------------------------------------------------------------------ buyurtma taklifi (lokal) */

  http.get('/orders/needs', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const f = parse(z.object({ branchId: zUuid, days: z.coerce.number().int().min(7).max(180).default(30), cover: z.coerce.number().int().min(1).max(120).default(14), all: z.coerce.boolean().default(false) }), req.query);
    assertBranch(ctx, f.branchId);
    const now = config.now?.() ?? new Date();
    const since = new Date(now.getTime() - f.days * 86_400_000);
    return db.tenant(ctx.orgId, async (q) => {
      const rows = (await q.query<{ id: string; trade_name: string; form: string | null; manufacturer: string | null; mxik_code: string | null; pack_size: number; unit_name: string; min_stock_units: number; stock: number; sold: number; on_order: number }>(
        `select p.id, p.trade_name, p.form, p.manufacturer, p.mxik_code, p.pack_size, p.unit_name, p.min_stock_units,
                coalesce((select sum(sb.units) from stock_balances sb join locations l on l.id = sb.location_id
                          where sb.product_id = p.id and l.branch_id = $1 and l.kind <> 'quarantine'), 0)::int as stock,
                coalesce((select sum(case when s.type = 'sale' then sl.units else -sl.units end) from sale_lines sl join sales s on s.id = sl.sale_id
                          where sl.product_id = p.id and s.branch_id = $1 and s.created_at >= $2), 0)::int as sold,
                coalesce((select sum(ol.qty * p.pack_size) from purchase_order_lines ol join purchase_orders o on o.id = ol.order_id
                          where ol.product_id = p.id and o.branch_id = $1 and o.status in ('draft','sent','delivered','accepted','shipped')), 0)::int as on_order
         from products p where p.active order by p.trade_name`,
        [f.branchId, since],
      )).rows;
      const items = rows.map((r) => {
        const packs = suggestPacks({ stockUnits: r.stock, soldUnits: r.sold, days: f.days, coverDays: f.cover, minStockUnits: r.min_stock_units, onOrderUnits: r.on_order, packSize: r.pack_size });
        return {
          productId: r.id, tradeName: r.trade_name, form: r.form, manufacturer: r.manufacturer, mxikCode: r.mxik_code, packSize: r.pack_size, unitName: r.unit_name,
          stockUnits: r.stock, soldUnits: r.sold, onOrderUnits: r.on_order, minStockUnits: r.min_stock_units, suggestedPacks: packs,
        };
      });
      return { days: f.days, cover: f.cover, items: f.all ? items : items.filter((i) => i.suggestedPacks > 0) };
    });
  });

  /* ------------------------------------------------------------------ buyurtmalar */

  http.get('/orders', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const f = parse(z.object({ status: z.string().max(20).optional(), branchId: zUuid.optional() }), req.query);
    return db.tenant(ctx.orgId, async (q) => ({
      items: (await q.query(
        `select o.id, o.number, o.status, o.distributor_id as "distributorId", o.distributor_name as "distributorName", o.total, o.comment,
                o.response_comment as "responseComment", o.responded_by as "respondedBy", o.overdue, o.send_error as "sendError",
                o.created_at as "createdAt", o.sent_at as "sentAt", o.status_at as "statusAt", o.receipt_document_id as "receiptDocumentId",
                b.name as "branchName", u.full_name as "createdByName", (select count(*)::int from purchase_order_lines l where l.order_id = o.id) as "linesCount"
         from purchase_orders o join branches b on b.id = o.branch_id left join users u on u.id = o.created_by
         where ($1::text is null or o.status = $1) and ($2::uuid is null or o.branch_id = $2) and ($3::uuid is null or o.branch_id = $3)
         order by o.created_at desc limit 300`,
        [f.status ?? null, f.branchId ?? null, ctx.branchId],
      )).rows,
    }));
  });

  http.get('/orders/:id', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return db.tenant(ctx.orgId, async (q) => {
      const order = (await q.query(
        `select o.id, o.number, o.status, o.branch_id as "branchId", b.name as "branchName", o.distributor_id as "distributorId", o.distributor_name as "distributorName",
                o.distributor_tin as "distributorTin", o.total, o.comment, o.response_comment as "responseComment", o.responded_by as "respondedBy", o.overdue,
                o.send_error as "sendError", o.hub_order_id as "hubOrderId", o.receipt_document_id as "receiptDocumentId",
                (select d.status from documents d where d.id = o.receipt_document_id) as "receiptStatus",
                (select d.number from documents d where d.id = o.receipt_document_id) as "receiptNumber",
                o.created_at as "createdAt", o.sent_at as "sentAt", o.status_at as "statusAt", u.full_name as "createdByName"
         from purchase_orders o join branches b on b.id = o.branch_id left join users u on u.id = o.created_by where o.id = $1`, [id],
      )).rows[0] as { branchId: string } | undefined;
      if (!order) throw notFound('Buyurtma');
      assertBranch(ctx, order.branchId);
      const lines = (await q.query(
        `select l.line_no as "lineNo", l.price_item_id as "priceItemId", l.product_id as "productId", p.trade_name as "productName", p.pack_size as "packSize",
                l.mxik_code as "mxikCode", l.gtin, l.code, l.name, l.manufacturer, l.qty, l.price, l.expiry
         from purchase_order_lines l left join products p on p.id = l.product_id where l.order_id = $1 order by l.line_no`, [id],
      )).rows;
      return { order, lines };
    });
  });

  // Qoralama(lar): bitta distribyutor — bitta buyurtma. Internetsiz ham saqlanadi.
  http.post('/orders', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const b = parse(z.object({
      branchId: zUuid, distributorId: zUuid, distributorName: z.string().trim().min(1).max(200), distributorTin: z.string().regex(/^(\d{9}|\d{14})$/).nullable().optional(),
      comment: z.string().trim().max(1000).nullable().optional(), lines: z.array(lineInput).min(1).max(500),
    }), req.body);
    assertBranch(ctx, b.branchId);
    return db.tenant(ctx.orgId, async (q) => {
      if (!(await q.query('select 1 from branches where id = $1 and active', [b.branchId])).rows.length) throw badRequest('BAD_BRANCH', 'Filial topilmadi');
      const seq = (await q.query<{ n: number }>('select coalesce(max(seq), 0) + 1 as n from purchase_orders')).rows[0]!.n;
      const number = `B-${String(seq).padStart(5, '0')}`;
      const row = (await q.query<{ id: string }>(
        `insert into purchase_orders (org_id, branch_id, seq, number, distributor_id, distributor_name, distributor_tin, comment, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [ctx.orgId, b.branchId, seq, number, b.distributorId, b.distributorName, b.distributorTin ?? null, b.comment ?? null, ctx.userId],
      )).rows[0]!;
      const total = await writeLines(q, ctx.orgId, row.id, b.lines);
      await audit(q, ctx, 'create', 'purchase_order', row.id, { number, distributor: b.distributorName, lines: b.lines.length, total });
      return { id: row.id, number, total };
    });
  });

  http.put('/orders/:id', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(z.object({ comment: z.string().trim().max(1000).nullable().optional(), lines: z.array(lineInput).min(1).max(500) }), req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const o = await loadOrder(q, id);
      assertBranch(ctx, o.branch_id);
      if (o.status !== 'draft') throw conflict('ORDER_STATE', 'Faqat qoralamani o\'zgartirish mumkin');
      await q.query('update purchase_orders set comment = $2, send_error = null where id = $1', [id, b.comment ?? null]);
      const total = await writeLines(q, ctx.orgId, id, b.lines);
      await audit(q, ctx, 'update', 'purchase_order', id, { lines: b.lines.length, total });
      return { ok: true, total };
    });
  });

  http.delete('/orders/:id', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return db.tenant(ctx.orgId, async (q) => {
      const o = await loadOrder(q, id);
      assertBranch(ctx, o.branch_id);
      if (o.status !== 'draft') throw conflict('ORDER_STATE', 'Yuborilgan buyurtmani o\'chirib bo\'lmaydi — bekor qiling');
      await q.query('delete from purchase_orders where id = $1', [id]);
      await audit(q, ctx, 'delete', 'purchase_order', id, { number: o.number });
      return { ok: true };
    });
  });

  // Yuborish: tarmoq so'rovi tranzaksiyadan tashqarida. Javob yo'qolsa ham takroriy yuborish xavfsiz (markazda client_order_id noyob).
  http.post('/orders/:id/send', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const prepared = await db.tenant(ctx.orgId, async (q) => {
      const o = await loadOrder(q, id);
      assertBranch(ctx, o.branch_id);
      if (o.status !== 'draft') throw conflict('ORDER_STATE', `Buyurtma allaqachon yuborilgan (${ORDER_STATUS_UZ[o.status]})`);
      const lines = (await q.query<{ price_item_id: string; qty: number }>('select price_item_id, qty from purchase_order_lines where order_id = $1 order by line_no', [id])).rows;
      const branch = (await q.query<{ name: string; address: string }>('select name, address from branches where id = $1', [o.branch_id])).rows[0]!;
      const user = (await q.query<{ full_name: string }>('select full_name from users where id = $1', [ctx.userId])).rows[0];
      return { o, lines, branch, user };
    });
    let result: { id: string; status: OrderStatus; reachable: boolean };
    try {
      result = await hub.call('submit', {
        clientOrderId: id, number: prepared.o.number, distributorId: prepared.o.distributor_id, comment: prepared.o.comment,
        branchName: prepared.branch.name, deliveryAddress: prepared.branch.address, contactName: prepared.user?.full_name ?? null, contactPhone: null,
        lines: prepared.lines.map((l) => ({ priceItemId: l.price_item_id, qty: l.qty })),
      });
    } catch (err) {
      if (err instanceof HubOrdersError) {
        await db.tenant(ctx.orgId, (q) => q.query('update purchase_orders set send_error = $2 where id = $1', [id, err.message]));
      }
      return hubError(err);
    }
    return db.tenant(ctx.orgId, async (q) => {
      await q.query(
        "update purchase_orders set status = $2, hub_order_id = $3, sent_at = now(), status_at = now(), send_error = null, updated_at = now() where id = $1 and status = 'draft'",
        [id, result.status, result.id],
      );
      await audit(q, ctx, 'send', 'purchase_order', id, { hubOrderId: result.id, status: result.status });
      return { ok: true, status: result.status, reachable: result.reachable };
    });
  });

  http.post('/orders/:id/cancel', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const { reason } = parse(z.object({ reason: z.string().trim().max(500).nullable().optional() }), req.body ?? {});
    const o = await db.tenant(ctx.orgId, async (q) => loadOrder(q, id));
    assertBranch(ctx, o.branch_id);
    if (!ORDER_CANCELLABLE.includes(o.status)) throw conflict('ORDER_STATE', `Distribyutor javob bergan (${ORDER_STATUS_UZ[o.status]}): bekor qilish uchun u bilan bog'laning`);
    if (o.status !== 'draft') {
      try {
        await hub.call('cancel', { clientOrderId: id, reason: reason ?? null });
      } catch (err) {
        return hubError(err);
      }
    }
    return db.tenant(ctx.orgId, async (q) => {
      await q.query("update purchase_orders set status = 'cancelled', status_at = now(), updated_at = now() where id = $1", [id]);
      await audit(q, ctx, 'cancel', 'purchase_order', id, { reason: reason ?? null });
      return { ok: true };
    });
  });

  /**
   * Ochiq buyurtmalar holatini markazdan yangilash. Kirimi o'tkazilgan buyurtma uchun markazga «qabul qilib olindi» yuboriladi.
   * Panel buyurtmalar sahifasi ochiq turganda vaqti-vaqti bilan chaqiradi.
   */
  http.post('/orders/refresh', async (req) => {
    const ctx = requireUser(req, 'orders.use');
    const open = await db.tenant(ctx.orgId, async (q) => (await q.query<{ id: string; status: OrderStatus; receipt_posted: boolean }>(
      `select o.id, o.status, coalesce((select d.status = 'posted' from documents d where d.id = o.receipt_document_id), false) as receipt_posted
       from purchase_orders o where o.status in ('sent','delivered','accepted','shipped') and o.hub_order_id is not null`,
    )).rows);
    if (!open.length) return { updated: 0 };
    let updated = 0;
    try {
      for (const o of open.filter((x) => x.receipt_posted && (x.status === 'accepted' || x.status === 'shipped'))) {
        await hub.call('received', { clientOrderId: o.id });
      }
      const { items } = await hub.call<{ items: { clientOrderId: string; status: OrderStatus; responseComment: string | null; respondedBy: string | null; overdue: boolean }[] }>(
        'status', { clientOrderIds: open.map((o) => o.id) },
      );
      await db.tenant(ctx.orgId, async (q) => {
        for (const it of items) {
          const r = await q.query(
            `update purchase_orders set status = $2, response_comment = $3, responded_by = $4, overdue = $5,
               status_at = case when status <> $2 then now() else status_at end, updated_at = now()
             where id = $1 and (status <> $2 or response_comment is distinct from $3 or overdue <> $5) returning id`,
            [it.clientOrderId, it.status, it.responseComment, it.respondedBy, it.overdue],
          );
          updated += r.rows.length;
        }
      });
    } catch (err) {
      return hubError(err);
    }
    return { updated };
  });

  // Kelgan tovar: buyurtmadan kirim qoralamasi. Seriya va yaroqlilik muddati kirimda kiritiladi (praysda partiya yo'q).
  http.post('/orders/:id/create-receipt', async (req) => {
    const ctx = requireUser(req, 'stock.receive');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(z.object({ locationId: zUuid, docDate: zDate }), req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const o = (await q.query<OrderRow>('select id, branch_id, number, status, distributor_name, distributor_tin, receipt_document_id from purchase_orders where id = $1 for update', [id])).rows[0];
      if (!o) throw notFound('Buyurtma');
      assertBranch(ctx, o.branch_id);
      if (!['accepted', 'shipped'].includes(o.status)) throw conflict('ORDER_STATE', `Kirim faqat qabul qilingan buyurtma bo'yicha (${ORDER_STATUS_UZ[o.status]})`);
      if (o.receipt_document_id) {
        const st = (await q.query<{ status: string }>('select status from documents where id = $1', [o.receipt_document_id])).rows[0]?.status;
        if (st && st !== 'cancelled') throw conflict('ORDER_ALREADY_RECEIVED', 'Bu buyurtma bo\'yicha kirim hujjati allaqachon yaratilgan');
      }
      const lines = (await q.query<{ line_no: number; product_id: string | null; mxik_code: string | null; gtin: string | null; name: string; qty: number; price: string; expiry: string | null }>(
        'select line_no, product_id, mxik_code, gtin, name, qty, price::text, expiry::text from purchase_order_lines where order_id = $1 order by line_no', [id],
      )).rows;
      // Kartochkasi ko'rsatilmagan qator — shtrix-kod yoki MXIK (bitta tovarga aniq mos kelsa) bo'yicha.
      for (const l of lines.filter((x) => !x.product_id)) {
        let pid: string | null = null;
        if (l.gtin && isValidGtin(l.gtin)) pid = (await q.query<{ product_id: string }>('select product_id from product_barcodes where gtin = $1 and active', [l.gtin])).rows[0]?.product_id ?? null;
        if (!pid && l.mxik_code) {
          const r = (await q.query<{ id: string }>('select id from products where mxik_code = $1 and active limit 2', [l.mxik_code])).rows;
          if (r.length === 1) pid = r[0]!.id;
        }
        if (pid) {
          l.product_id = pid;
          await q.query('update purchase_order_lines set product_id = $3 where order_id = $1 and line_no = $2', [id, l.line_no, pid]);
        }
      }
      const unmatched = lines.filter((l) => !l.product_id);
      if (unmatched.length) throw badRequest('ORDER_UNMATCHED', `${unmatched.length} ta qatorning tovar kartochkasi yo'q: avval «Tovarlar» bo'limida kartochka oching (ma'lumotnomadan bir bosishda)`, { unmatched: unmatched.map((l) => l.name) });
      const packs = new Map((await q.query<{ id: string; pack_size: number }>('select id, pack_size from products where id in (select jsonb_array_elements_text($1::jsonb)::uuid)', [json(lines.map((l) => l.product_id))])).rows.map((r) => [r.id, r.pack_size]));
      let partnerId: string | null = null;
      if (o.distributor_tin) {
        partnerId = (await q.query<{ id: string }>(
          `insert into partners (org_id, name, tin) values ($1,$2,$3) on conflict (org_id, tin) do update set name = partners.name returning id`,
          [ctx.orgId, o.distributor_name, o.distributor_tin],
        )).rows[0]!.id;
      }
      const draft = await createDraft(q, ctx as UserCtx, {
        kind: 'receipt', branchId: o.branch_id, docDate: body.docDate, locationId: body.locationId, partnerId,
        supplierDocNo: null, supplierDocDate: null, note: `Buyurtma ${o.number} (${o.distributor_name})`,
        lines: lines.map((l) => ({
          productId: l.product_id!, series: null, expiryDate: l.expiry, units: l.qty * (packs.get(l.product_id!) ?? 1),
          basePrice: null, purchasePrice: Number(l.price), retailPrice: null, codes: [],
        })),
      }, { source: 'manual' });
      await q.query('update purchase_orders set receipt_document_id = $2, updated_at = now() where id = $1', [id, draft.id]);
      return draft;
    });
  });

  // Yakunlanmagan holatlar ro'yxati panel uchun (foydalanuvchiga ko'rsatiladigan nomlar bilan).
  http.get('/orders-meta', async (req) => {
    requireUser(req, 'orders.use');
    return { statuses: ORDER_STATUS_UZ, final: ORDER_FINAL, open: OPEN, cancellable: ORDER_CANCELLABLE };
  });
}
