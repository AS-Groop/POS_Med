/**
 * Tugun boshqaruvi (markaziy serverga ulanish, obuna holati) va ma'lumotni yuklab olish.
 * Bu yo'llar obuna nazoratidan tashqarida: dorixona har qanday holatda o'z ma'lumotini ko'radi va yuklab oladi.
 */
import { formatUnits, tiyinToDecimalString } from '@pos-med/domain';
import { z } from 'zod';
import { type App, ApiError, audit, parse, requireUser, zDate } from '../http.ts';

/** Excel ochadigan CSV: nuqtali vergul, UTF-8 BOM, qo'shtirnoqlar ikkilanadi. */
function toCsv(header: string[], rows: unknown[][]): string {
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${[header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}

export function registerNodeRoutes({ http, db, license, uplink }: App): void {
  http.get('/node/status', async (req) => {
    requireUser(req);
    const state = await license.state();
    const status = await license.status();
    return {
      mode: license.mode,
      enrolled: Boolean(state.nodeId),
      hubUrl: state.hubUrl,
      tenantName: state.tenantName,
      lastContactAt: state.lastContactAt ? new Date(state.lastContactAt).toISOString() : null,
      lastError: state.lastError,
      license: status,
    };
  });

  // Tugunni markaziy serverga ulash: xizmat ko'rsatuvchi bergan bir martalik kod bilan.
  http.post('/node/enroll', async (req) => {
    const ctx = requireUser(req, 'org.manage');
    const body = parse(z.object({ hubUrl: z.string().url().max(300), code: z.string().trim().toUpperCase().length(8) }), req.body);
    const tin = await db.tenant(ctx.orgId, async (q) => (await q.query<{ tin: string }>('select tin from organizations where id = $1', [ctx.orgId])).rows[0]!.tin);
    let result: { tenantName: string };
    try {
      result = await uplink.enroll(body.hubUrl, body.code, tin);
    } catch (err) {
      throw new ApiError(502, 'HUB', err instanceof Error ? err.message : 'Markaziy serverga ulanib bo\'lmadi');
    }
    await db.tenant(ctx.orgId, (q) => audit(q, ctx, 'enroll', 'node', null, { hubUrl: body.hubUrl, tenantName: result.tenantName }));
    void uplink.runOnce();
    return { ok: true, tenantName: result.tenantName, license: await license.status() };
  });

  http.post('/node/sync', async (req) => {
    requireUser(req, 'org.manage');
    const result = await uplink.runOnce();
    return { ...result, license: await license.status() };
  });

  /* ------------------------------------------------------------ eksport (har doim ochiq) */

  const send = (reply: { header: (k: string, v: string) => unknown }, name: string, csv: string) => {
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header('content-disposition', `attachment; filename="${name}"`);
    return csv;
  };
  const som = (v: number | null) => (v === null ? '' : tiyinToDecimalString(v));

  http.get('/export/products.csv', async (req, reply) => {
    const ctx = requireUser(req, 'catalog.read');
    const rows = await db.tenant(ctx.orgId, async (q) =>
      (await q.query<any>(
        `select p.*, coalesce((select string_agg(b.gtin, ' ' order by b.gtin) from product_barcodes b where b.product_id = p.id and b.active), '') as barcodes
         from products p order by lower(p.trade_name)`,
      )).rows,
    );
    return send(reply, 'tovarlar.csv', toCsv(
      ['Savdo nomi', 'MNN', 'Shakl', 'Doza', 'Ishlab chiqaruvchi', 'MXIK', 'Qadoq kodi', 'Birlik', 'Qadoqdagi birliklar', 'Bo\'linadi', 'QQS %', 'Retsept', 'Markirovka', 'Nazorat', 'Referent narx', 'Shtrix-kodlar', 'Faol'],
      rows.map((p) => [p.trade_name, p.inn, p.form, p.dosage, p.manufacturer, p.mxik_code, p.package_code, p.unit_name, p.pack_size, p.divisible ? 'ha' : 'yo\'q', p.vat_rate_bp / 100, p.rx ? 'ha' : 'yo\'q', p.marked ? 'ha' : 'yo\'q', p.controlled, som(p.referent_price), p.barcodes, p.active ? 'ha' : 'yo\'q']),
    ));
  });

  http.get('/export/stock.csv', async (req, reply) => {
    const ctx = requireUser(req, 'stock.read');
    const rows = await db.tenant(ctx.orgId, async (q) =>
      (await q.query<any>(
        `select p.trade_name, p.pack_size, p.unit_name, b.series, b.expiry_date, br.name as branch, l.name as location, s.units,
                b.base_price, b.purchase_price, b.retail_price, b.blocked
         from stock_balances s join batches b on b.id = s.batch_id join products p on p.id = s.product_id
         join locations l on l.id = s.location_id join branches br on br.id = l.branch_id
         where s.units <> 0 and ($1::uuid is null or l.branch_id = $1) order by lower(p.trade_name), b.expiry_date`,
        [ctx.branchId],
      )).rows,
    );
    return send(reply, 'qoldiq.csv', toCsv(
      ['Tovar', 'Seriya', 'Yaroqlilik muddati', 'Filial', 'Joy', 'Qoldiq (birlik)', 'Qoldiq', 'Baza narx', 'Kirim narxi', 'Sotuv narxi', 'Bloklangan'],
      rows.map((s) => [s.trade_name, s.series, s.expiry_date, s.branch, s.location, s.units, formatUnits(s.units, s.pack_size, s.unit_name), som(s.base_price), som(s.purchase_price), som(s.retail_price), s.blocked ? 'ha' : 'yo\'q']),
    ));
  });

  http.get('/export/sales.csv', async (req, reply) => {
    const ctx = requireUser(req, 'sales.read');
    const query = parse(z.object({ from: zDate, to: zDate }), req.query);
    const rows = await db.tenant(ctx.orgId, async (q) =>
      (await q.query<any>(
        `select s.number, s.type, s.created_at, r.name as register, u.full_name as cashier, p.trade_name, b.series, sl.units, sl.pack_size, sl.pack_price,
                sl.discount, sl.total, sl.vat, s.fiscal_mode, s.fiscal_sign
         from sale_lines sl join sales s on s.id = sl.sale_id join products p on p.id = sl.product_id join batches b on b.id = sl.batch_id
         join registers r on r.id = s.register_id join users u on u.id = s.cashier_id
         where s.created_at >= $1::date and s.created_at < $2::date + 1 and ($3::uuid is null or s.branch_id = $3)
         order by s.created_at, s.number, sl.line_no`,
        [query.from, query.to, ctx.branchId],
      )).rows,
    );
    return send(reply, `cheklar_${query.from}_${query.to}.csv`, toCsv(
      ['Chek №', 'Tur', 'Vaqt', 'Kassa', 'Kassir', 'Tovar', 'Seriya', 'Miqdor (birlik)', 'Qadoq hajmi', 'Qadoq narxi', 'Chegirma', 'Summa', 'QQS', 'Fiskal holat', 'Fiskal belgi'],
      rows.map((s) => [s.number, s.type === 'sale' ? 'sotuv' : 'qaytarish', new Date(s.created_at).toISOString(), s.register, s.cashier, s.trade_name, s.series, s.units, s.pack_size, som(s.pack_price), som(s.discount), som(s.total), som(s.vat), s.fiscal_mode === 'test' ? 'fiskal emas (sinov)' : 'fiskal', s.fiscal_sign ?? '']),
    ));
  });
}
