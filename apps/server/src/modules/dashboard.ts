/**
 * Bosh sahifa (dashboard) uchun yig'ma ko'rsatkichlar — bitta so'rovda.
 *
 * Bo'limlar foydalanuvchi huquqiga qarab qaytadi (ko'rmasligi kerak bo'lgan bo'lim `null`):
 *   stock, alerts, draftDocuments — `stock.read` (sahifaga kirish huquqi);
 *   sales (tushum, cheklar, to'lov turlari, soatlar, kassirlar, top tovarlar, ochiq smenalar) — `sales.read`;
 *   profit (yalpi foyda, tannarx) va qoldiqning kirim narxidagi qiymati — `reports.read` + tarifda `reports` moduli.
 * Hisobotlar sahifasidagi bilan bir xil hisob: sof tushum = sotuv − qaytarish, naqd = to'lov − qaytim.
 * Kunlar Toshkent vaqti bo'yicha. Litsenziya holati tranzaksiyadan OLDIN so'raladi (8-qoida).
 */
import { addDays, can, licenseAllows } from '@pos-med/domain';
import { z } from 'zod';
import { type App, parse, requireUser, zUuid } from '../http.ts';

const TZ = 'Asia/Tashkent';
/** Toshkent bo'yicha bugungi sana (UTC+5, yozgi vaqt yo'q). */
const todayTashkent = (now = Date.now()): string => new Date(now + 5 * 3_600_000).toISOString().slice(0, 10);

export function registerDashboardRoutes({ http, db, license }: App): void {
  http.get('/dashboard/overview', async (req) => {
    const ctx = requireUser(req, 'stock.read');
    const query = parse(z.object({ days: z.coerce.number().int().refine((d) => [7, 14, 30, 90].includes(d)).default(14), branchId: zUuid.optional() }), req.query);
    const status = await license.status();
    const seeSales = can(ctx.role, 'sales.read');
    const seeProfit = can(ctx.role, 'reports.read') && (!status || licenseAllows(status, 'reports'));

    const to = todayTashkent();
    const from = addDays(to, -(query.days - 1));
    const prevFrom = addDays(from, -query.days);
    const prevTo = addDays(from, -1);
    // Filialga biriktirilgan xodim faqat o'z filialini ko'radi.
    const branch = ctx.branchId ?? query.branchId ?? null;

    return db.tenant(ctx.orgId, async (q) => {
      const rows = async <T>(sql: string, params: unknown[] = []) => (await q.query<T>(sql, params)).rows;
      const one = async <T>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;

      /* ---------------------------------------------------------- qoldiq */
      const stockTotals = await one<{ retailValue: number; costValue: number; batches: number; products: number; blocked: number }>(
        `select coalesce(sum(round(b.retail_price::numeric * s.units / p.pack_size)), 0)::bigint as "retailValue",
                coalesce(sum(round(b.purchase_price::numeric * s.units / p.pack_size)), 0)::bigint as "costValue",
                count(distinct b.id)::int as batches, count(distinct p.id)::int as products,
                count(distinct b.id) filter (where b.blocked)::int as blocked
         from stock_balances s join batches b on b.id = s.batch_id join products p on p.id = s.product_id join locations l on l.id = s.location_id
         where s.units > 0 and ($1::uuid is null or l.branch_id = $1)`,
        [branch],
      );
      const expiry = await rows<{ bucket: string; batches: number; value: number }>(
        `select case when b.expiry_date < current_date then 'expired'
                     when b.expiry_date <= current_date + 30 then 'd30'
                     when b.expiry_date <= current_date + 90 then 'd90'
                     when b.expiry_date <= current_date + 180 then 'd180'
                     else 'later' end as bucket,
                count(distinct b.id)::int as batches,
                coalesce(sum(round(b.retail_price::numeric * s.units / p.pack_size)), 0)::bigint as value
         from stock_balances s join batches b on b.id = s.batch_id join products p on p.id = s.product_id join locations l on l.id = s.location_id
         where s.units > 0 and ($1::uuid is null or l.branch_id = $1) group by 1`,
        [branch],
      );
      const expiringSoon = await rows(
        `select b.id as "batchId", p.trade_name as "productName", b.series, b.expiry_date as "expiryDate",
                sum(s.units)::int as units, p.pack_size as "packSize", p.unit_name as "unitName",
                sum(round(b.retail_price::numeric * s.units / p.pack_size))::bigint as value
         from stock_balances s join batches b on b.id = s.batch_id join products p on p.id = s.product_id join locations l on l.id = s.location_id
         where s.units > 0 and b.expiry_date <= current_date + 90 and ($1::uuid is null or l.branch_id = $1)
         group by b.id, p.id order by b.expiry_date, lower(p.trade_name) limit 8`,
        [branch],
      );
      // /reports/low-stock bilan bir xil qoida: muddati o'tmagan va bloklanmagan qoldiq minimal qoldiqdan past.
      const lowStock = await one<{ n: number }>(
        `select count(*)::int as n from (
           select p.id from products p left join stock_balances s on s.product_id = p.id left join batches b on b.id = s.batch_id
           where p.active and p.min_stock_units > 0 group by p.id
           having coalesce(sum(s.units) filter (where b.expiry_date >= current_date and not b.blocked), 0) < p.min_stock_units) x`,
      );

      /* ---------------------------------------------------------- ogohlantirish va hujjat */
      const alerts = await one<{ open: number; critical: number; warning: number; info: number }>(
        `select count(*)::int as open, count(*) filter (where severity = 'critical')::int as critical,
                count(*) filter (where severity = 'warning')::int as warning, count(*) filter (where severity = 'info')::int as info
         from alerts where resolved_at is null and ($1::uuid is null or branch_id = $1 or branch_id is null)`,
        [branch],
      );
      const drafts = await one<{ n: number }>("select count(*)::int as n from documents where status = 'draft' and ($1::uuid is null or branch_id = $1)", [branch]);

      const stock = {
        retailValue: stockTotals.retailValue,
        costValue: seeProfit ? stockTotals.costValue : null,
        batches: stockTotals.batches,
        products: stockTotals.products,
        blocked: stockTotals.blocked,
        lowStock: lowStock.n,
        expiry: ['expired', 'd30', 'd90', 'd180', 'later'].map((bucket) => expiry.find((e) => e.bucket === bucket) ?? { bucket, batches: 0, value: 0 }),
        expiringSoon,
      };

      /* ---------------------------------------------------------- savdo */
      // Davr chegaralari Toshkent vaqtidagi yarim tun; indeks (created_at) ishlatiladi.
      const range = `s.created_at >= ($1::date::timestamp at time zone '${TZ}') and s.created_at < (($2::date + 1)::timestamp at time zone '${TZ}') and ($3::uuid is null or s.branch_id = $3)`;
      const localDay = `(s.created_at at time zone '${TZ}')::date`;
      const totalsSql = `select count(*) filter (where s.type = 'sale')::int as "saleCount",
                coalesce(sum(s.total) filter (where s.type = 'sale'), 0)::bigint as "saleTotal",
                count(*) filter (where s.type = 'refund')::int as "refundCount",
                coalesce(sum(s.total) filter (where s.type = 'refund'), 0)::bigint as "refundTotal",
                count(*) filter (where s.fiscal_mode = 'test')::int as "nonFiscal",
                count(*) filter (where s.offline)::int as offline
         from sales s where ${range}`;
      type Totals = { saleCount: number; saleTotal: number; refundCount: number; refundTotal: number; nonFiscal: number; offline: number };
      const withNet = (t: Totals) => ({ ...t, net: t.saleTotal - t.refundTotal, avgCheck: t.saleCount > 0 ? Math.round(t.saleTotal / t.saleCount) : 0 });

      let sales = null;
      if (seeSales) {
        const p = [from, to, branch];
        const byDay = await rows<{ day: string; saleCount: number; saleTotal: number; refundCount: number; refundTotal: number }>(
          `select to_char(${localDay}, 'YYYY-MM-DD') as day,
                  count(*) filter (where s.type = 'sale')::int as "saleCount",
                  coalesce(sum(s.total) filter (where s.type = 'sale'), 0)::bigint as "saleTotal",
                  count(*) filter (where s.type = 'refund')::int as "refundCount",
                  coalesce(sum(s.total) filter (where s.type = 'refund'), 0)::bigint as "refundTotal"
           from sales s where ${range} group by 1 order by 1`,
          p,
        );
        const days = [];
        for (let d = from; d <= to; d = addDays(d, 1)) {
          const r = byDay.find((x) => x.day === d) ?? { day: d, saleCount: 0, saleTotal: 0, refundCount: 0, refundTotal: 0 };
          days.push({ ...r, net: r.saleTotal - r.refundTotal });
        }
        const change = (await one<{ change: number }>(`select coalesce(sum(s.change) filter (where s.type = 'sale'), 0)::bigint as change from sales s where ${range}`, p)).change;
        const payments = (
          await rows<{ method: string; cardType: string; amount: number }>(
            `select pay->>'method' as method, coalesce(pay->>'cardType', '') as "cardType",
                    sum(case when s.type = 'sale' then (pay->>'amount')::bigint else -(pay->>'amount')::bigint end)::bigint as amount
             from sales s, jsonb_array_elements(s.payments) pay where ${range} group by 1, 2 order by 3 desc`,
            p,
          )
        ).map((x) => (x.method === 'cash' ? { ...x, amount: x.amount - change } : x));
        const heat = await rows<{ dow: number; hour: number; count: number; net: number }>(
          `select extract(isodow from s.created_at at time zone '${TZ}')::int as dow, extract(hour from s.created_at at time zone '${TZ}')::int as hour,
                  count(*) filter (where s.type = 'sale')::int as count,
                  coalesce(sum(case when s.type = 'sale' then s.total else -s.total end), 0)::bigint as net
           from sales s where ${range} group by 1, 2`,
          p,
        );
        const cashiers = await rows<{ cashierId: string; name: string; saleCount: number; net: number }>(
          `select u.id as "cashierId", u.full_name as name, count(*) filter (where s.type = 'sale')::int as "saleCount",
                  coalesce(sum(case when s.type = 'sale' then s.total else -s.total end), 0)::bigint as net
           from sales s join users u on u.id = s.cashier_id where ${range} group by u.id order by net desc limit 8`,
          p,
        );
        const topProducts = await rows<{ productId: string; name: string; revenue: number; units: number; packSize: number; unitName: string; rx: boolean }>(
          `select p.id as "productId", p.trade_name as name, p.pack_size as "packSize", p.unit_name as "unitName", p.rx,
                  sum(case when s.type = 'sale' then sl.units else -sl.units end)::int as units,
                  sum(case when s.type = 'sale' then sl.total else -sl.total end)::bigint as revenue
           from sale_lines sl join sales s on s.id = sl.sale_id join products p on p.id = sl.product_id
           where ${range} group by p.id order by revenue desc limit 8`,
          p,
        );
        const rx = await one<{ rxRevenue: number; revenue: number }>(
          `select coalesce(sum(case when s.type = 'sale' then sl.total else -sl.total end) filter (where p.rx), 0)::bigint as "rxRevenue",
                  coalesce(sum(case when s.type = 'sale' then sl.total else -sl.total end), 0)::bigint as revenue
           from sale_lines sl join sales s on s.id = sl.sale_id join products p on p.id = sl.product_id where ${range}`,
          p,
        );
        const openShifts = await rows(
          `select sh.id, r.name as "registerName", u.full_name as "cashierName", sh.opened_at as "openedAt",
                  (select count(*) from sales s where s.shift_id = sh.id and s.type = 'sale')::int as "saleCount",
                  (select coalesce(sum(case when s.type = 'sale' then s.total else -s.total end), 0) from sales s where s.shift_id = sh.id)::bigint as net
           from shifts sh join registers r on r.id = sh.register_id join users u on u.id = sh.cashier_id
           where sh.closed_at is null and ($1::uuid is null or sh.branch_id = $1) order by sh.opened_at`,
          [branch],
        );
        const current = withNet(await one<Totals>(totalsSql, p));
        const previous = withNet(await one<Totals>(totalsSql, [prevFrom, prevTo, branch]));
        const today = withNet(await one<Totals>(totalsSql, [to, to, branch]));
        const yesterday = withNet(await one<Totals>(totalsSql, [addDays(to, -1), addDays(to, -1), branch]));
        sales = { days, totals: current, previous, today, yesterday, payments, changeGiven: change, heat, cashiers, topProducts, rx, openShifts };
      }

      /* ---------------------------------------------------------- yalpi foyda */
      let profit = null;
      if (seeProfit) {
        // /reports/profit bilan bir xil: sotuv summasi minus partiyaning kirim narxi.
        const profitSql = (select: string, tail: string) =>
          `select ${select} sum(case when s.type = 'sale' then sl.total else -sl.total end)::bigint as revenue,
                  sum(case when s.type = 'sale' then 1 else -1 end * round(b.purchase_price::numeric * sl.units / sl.pack_size))::bigint as cost
           from sale_lines sl join sales s on s.id = sl.sale_id join batches b on b.id = sl.batch_id join products p on p.id = sl.product_id
           where ${range} ${tail}`;
        const byDay = await rows<{ day: string; revenue: number; cost: number }>(profitSql(`to_char(${localDay}, 'YYYY-MM-DD') as day,`, 'group by 1'), [from, to, branch]);
        const days = [];
        for (let d = from; d <= to; d = addDays(d, 1)) days.push(byDay.find((x) => x.day === d) ?? { day: d, revenue: 0, cost: 0 });
        const totalsOf = async (a: string, b: string) => {
          const r = await one<{ revenue: number | null; cost: number | null }>(profitSql('', ''), [a, b, branch]);
          return { revenue: Number(r.revenue ?? 0), cost: Number(r.cost ?? 0) };
        };
        const topProducts = await rows<{ productId: string; name: string; revenue: number; cost: number }>(
          profitSql('p.id as "productId", p.trade_name as name,', 'group by p.id order by sum(case when s.type = \'sale\' then 1 else -1 end * (sl.total - round(b.purchase_price::numeric * sl.units / sl.pack_size))) desc limit 8'),
          [from, to, branch],
        );
        profit = { days, totals: await totalsOf(from, to), previous: await totalsOf(prevFrom, prevTo), topProducts };
      }

      return { period: { days: query.days, from, to, previousFrom: prevFrom, previousTo: prevTo }, stock, alerts, draftDocuments: drafts.n, sales, profit };
    });
  });
}
