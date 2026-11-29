/** Tovar ma'lumotnomasi, shtrix-kodlar, kontragentlar. */
import { isValidGtin, normalizeGtin } from '@pos-med/domain';
import { z } from 'zod';
import type { Queryable } from '../db.ts';
import { DRUG_CATALOG_COLUMNS } from '../drug-catalog.ts';
import { type App, audit, badRequest, notFound, parse, requireUser, zMoney, zText, zUuid } from '../http.ts';

export const PRODUCT_COLUMNS = `
  p.id, p.trade_name as "tradeName", p.inn, p.form, p.dosage, p.manufacturer, p.country,
  p.mxik_code as "mxikCode", p.package_code as "packageCode", p.unit_name as "unitName",
  p.pack_size as "packSize", p.divisible, p.vat_rate_bp as "vatRateBp", p.rx, p.marked,
  p.controlled, p.storage, p.referent_price as "referentPrice", p.min_stock_units as "minStockUnits", p.active`;

const optionalText = z.string().trim().max(300).nullable().optional();

const productSchema = z.object({
  tradeName: zText,
  inn: optionalText,
  form: optionalText,
  dosage: optionalText,
  manufacturer: optionalText,
  country: optionalText,
  mxikCode: z.string().regex(/^\d{17}$/, 'MXIK kodi 17 raqam').nullable().optional(),
  packageCode: z.string().trim().max(30).nullable().optional(),
  unitName: z.string().trim().min(1).max(30).default('dona'),
  packSize: z.number().int().min(1).max(100000).default(1),
  divisible: z.boolean().default(false),
  vatRateBp: z.number().int().min(0).max(10000).default(1200),
  rx: z.boolean().default(false),
  marked: z.boolean().default(false),
  controlled: z.enum(['none', 'narcotic', 'psychotropic', 'potent']).default('none'),
  storage: z.enum(['room', 'cool', 'fridge', 'freezer']).default('room'),
  referentPrice: zMoney.positive().nullable().optional(),
  minStockUnits: z.number().int().min(0).default(0),
  barcodes: z.array(z.string()).max(20).default([]),
});

function toGtin(barcode: string): string {
  let gtin: string;
  try {
    gtin = normalizeGtin(barcode);
  } catch {
    throw badRequest('BAD_BARCODE', `Shtrix-kod noto'g'ri: ${barcode}`);
  }
  if (!isValidGtin(gtin)) throw badRequest('BAD_BARCODE', `Shtrix-kod nazorat raqami noto'g'ri: ${barcode}`);
  return gtin;
}

async function setBarcodes(q: Queryable, orgId: string, productId: string, barcodes: string[]): Promise<void> {
  const gtins = [...new Set(barcodes.map(toGtin))];
  await q.query('update product_barcodes set active = false where product_id = $1 and active', [productId]);
  for (const gtin of gtins) {
    const taken = (await q.query<{ product_id: string }>('select product_id from product_barcodes where gtin = $1', [gtin])).rows[0];
    if (taken && taken.product_id !== productId) throw badRequest('BARCODE_TAKEN', `Shtrix-kod boshqa tovarga biriktirilgan: ${gtin}`);
    await q.query(
      `insert into product_barcodes (org_id, product_id, gtin) values ($1, $2, $3)
       on conflict (org_id, gtin) do update set active = true`,
      [orgId, productId, gtin],
    );
  }
}

export function registerCatalogRoutes({ http, db }: App): void {
  http.get('/products', async (req) => {
    const ctx = requireUser(req, 'catalog.read');
    const query = parse(
      z.object({
        q: z.string().trim().max(100).optional(),
        rx: z.enum(['true', 'false']).optional(),
        active: z.enum(['true', 'false', 'all']).default('true'),
        limit: z.coerce.number().int().min(1).max(500).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      }),
      req.query,
    );
    return db.tenant(ctx.orgId, async (q) => {
      // Qidiruv: savdo nomi, MNN, MXIK yoki shtrix-kod bo'yicha.
      const term = query.q ? `%${query.q.toLowerCase()}%` : null;
      const digits = query.q && /^\d{8,14}$/.test(query.q) ? query.q.padStart(14, '0') : null;
      const rows = (
        await q.query(
          `select ${PRODUCT_COLUMNS},
                  coalesce((select jsonb_agg(b.gtin order by b.gtin) from product_barcodes b where b.product_id = p.id and b.active), '[]'::jsonb) as barcodes,
                  coalesce((select sum(s.units) from stock_balances s where s.product_id = p.id), 0)::int as "stockUnits"
           from products p
           where ($1::text is null or lower(p.trade_name) like $1 or lower(coalesce(p.inn, '')) like $1 or p.mxik_code like $1
                  or ($2::text is not null and exists (select 1 from product_barcodes b where b.product_id = p.id and b.gtin = $2 and b.active)))
             and ($3::text is null or p.rx = ($3 = 'true'))
             and ($4 = 'all' or p.active = ($4 = 'true'))
           order by lower(p.trade_name) limit $5 offset $6`,
          [term, digits, query.rx ?? null, query.active, query.limit, query.offset],
        )
      ).rows;
      return { items: rows };
    });
  });

  http.get('/products/:id', async (req) => {
    const ctx = requireUser(req, 'catalog.read');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    return db.tenant(ctx.orgId, async (q) => {
      const product = (
        await q.query(
          `select ${PRODUCT_COLUMNS},
                  coalesce((select jsonb_agg(b.gtin order by b.gtin) from product_barcodes b where b.product_id = p.id and b.active), '[]'::jsonb) as barcodes
           from products p where p.id = $1`,
          [id],
        )
      ).rows[0];
      if (!product) throw notFound('Tovar');
      return product;
    });
  });

  http.post('/products', async (req) => {
    const ctx = requireUser(req, 'catalog.write');
    const body = parse(productSchema, req.body);
    if (body.packSize === 1 && body.divisible) throw badRequest('BAD_PACK', 'Qadoqda 1 birlik bo\'lsa, bo\'lib sotish mumkin emas');
    return db.tenant(ctx.orgId, async (q) => {
      const row = (
        await q.query<{ id: string }>(
          `insert into products (org_id, trade_name, inn, form, dosage, manufacturer, country, mxik_code, package_code,
                                 unit_name, pack_size, divisible, vat_rate_bp, rx, marked, controlled, storage, referent_price, min_stock_units)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) returning id`,
          [
            ctx.orgId, body.tradeName, body.inn ?? null, body.form ?? null, body.dosage ?? null, body.manufacturer ?? null,
            body.country ?? null, body.mxikCode ?? null, body.packageCode ?? null, body.unitName, body.packSize, body.divisible,
            body.vatRateBp, body.rx, body.marked, body.controlled, body.storage, body.referentPrice ?? null, body.minStockUnits,
          ],
        )
      ).rows[0]!;
      await setBarcodes(q, ctx.orgId, row.id, body.barcodes);
      await audit(q, ctx, 'create', 'product', row.id, body);
      return { id: row.id };
    });
  });

  http.put('/products/:id', async (req) => {
    const ctx = requireUser(req, 'catalog.write');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(productSchema.extend({ active: z.boolean().default(true) }), req.body);
    if (body.packSize === 1 && body.divisible) throw badRequest('BAD_PACK', 'Qadoqda 1 birlik bo\'lsa, bo\'lib sotish mumkin emas');
    return db.tenant(ctx.orgId, async (q) => {
      const current = (await q.query<{ pack_size: number }>('select pack_size from products where id = $1 for update', [id])).rows[0];
      if (!current) throw notFound('Tovar');
      if (current.pack_size !== body.packSize) {
        // Qoldiq baza birlikda yuritiladi: harakat bo'lgach qadoq hajmini o'zgartirish barcha qoldiqni buzadi.
        const used = (await q.query('select 1 from stock_movements where product_id = $1 limit 1', [id])).rows.length > 0;
        if (used) throw badRequest('PACK_SIZE_LOCKED', 'Tovar bo\'yicha harakat bor: qadoq hajmini o\'zgartirib bo\'lmaydi. Yangi tovar kartochkasi yarating');
      }
      await q.query(
        `update products set trade_name=$2, inn=$3, form=$4, dosage=$5, manufacturer=$6, country=$7, mxik_code=$8, package_code=$9,
                unit_name=$10, pack_size=$11, divisible=$12, vat_rate_bp=$13, rx=$14, marked=$15, controlled=$16, storage=$17,
                referent_price=$18, min_stock_units=$19, active=$20
         where id = $1`,
        [
          id, body.tradeName, body.inn ?? null, body.form ?? null, body.dosage ?? null, body.manufacturer ?? null,
          body.country ?? null, body.mxikCode ?? null, body.packageCode ?? null, body.unitName, body.packSize, body.divisible,
          body.vatRateBp, body.rx, body.marked, body.controlled, body.storage, body.referentPrice ?? null, body.minStockUnits, body.active,
        ],
      );
      await setBarcodes(q, ctx.orgId, id, body.barcodes);
      await audit(q, ctx, 'update', 'product', id, body);
      return { ok: true };
    });
  });

  /* ------------------------------------------------------------ dorilar ma'lumotnomasi (umumiy, faqat o'qiladi) */

  http.get('/drug-catalog/status', async (req) => {
    const ctx = requireUser(req, 'catalog.read');
    return db.tenant(ctx.orgId, async (q) => {
      const meta = Object.fromEntries(
        (await q.query<{ key: string; value: string }>("select key, value from app_meta where key in ('drug_catalog_version', 'drug_catalog_rows')")).rows.map((r) => [r.key, r.value]),
      );
      return { version: meta.drug_catalog_version ?? null, rows: Number(meta.drug_catalog_rows ?? 0) };
    });
  });

  // Qidiruv: savdo nomi / MNN / ishlab chiqaruvchi so'zlari (hammasi uchrashi kerak), MXIK kodi yoki shtrix-kod.
  // `productId` — shu tashkilotda shu MXIK yoki shtrix-kod bilan kartochka allaqachon bor bo'lsa.
  http.get('/drug-catalog', async (req) => {
    const ctx = requireUser(req, 'catalog.read');
    const query = parse(z.object({ q: z.string().trim().min(2).max(100), limit: z.coerce.number().int().min(1).max(50).default(20) }), req.query);
    const digits = /^\d+$/.test(query.q) ? query.q : null;
    const gtin = digits && digits.length >= 8 && digits.length <= 14 ? digits.padStart(14, '0') : null;
    const words = digits ? [] : query.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    // LIKE maxsus belgilari matn sifatida qidiriladi.
    const escapeLike = (w: string): string => w.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    return db.tenant(ctx.orgId, async (q) => {
      const params: unknown[] = [];
      let where: string;
      let order = '';
      if (digits) {
        params.push(`${digits}%`, gtin);
        where = '(c.mxik_code like $1 or ($2::text is not null and c.gtin = $2))';
      } else {
        where = words.map((w) => { params.push(`%${escapeLike(w)}%`); return `c.search like $${params.length}`; }).join(' and ');
        // Nomi so'rov bilan boshlanadiganlar birinchi.
        params.push(`${escapeLike(words[0]!)}%`);
        order = `(lower(c.name) like $${params.length}) desc, `;
      }
      params.push(query.limit);
      const rows = (
        await q.query(
          `select ${DRUG_CATALOG_COLUMNS},
                  coalesce(
                    (select p.id from products p where p.mxik_code = c.mxik_code order by p.active desc, p.created_at limit 1),
                    (select b.product_id from product_barcodes b where c.gtin is not null and b.gtin = c.gtin and b.active limit 1)
                  ) as "productId"
           from drug_catalog c
           where ${where}
           order by ${order}(c.reg_number is not null) desc, lower(c.name), c.mxik_code
           limit $${params.length}`,
          params,
        )
      ).rows;
      return { items: rows };
    });
  });

  /* ------------------------------------------------------------ kontragentlar */

  const partnerSchema = z.object({
    name: zText,
    tin: z.string().regex(/^(\d{9}|\d{14})$/, 'STIR 9 yoki JShShIR 14 raqam'),
    vatCode: optionalText,
    address: optionalText,
    bankAccount: optionalText,
    bankMfo: optionalText,
    phone: optionalText,
    active: z.boolean().default(true),
  });

  http.get('/partners', async (req) => {
    const ctx = requireUser(req, 'catalog.read');
    return db.tenant(ctx.orgId, async (q) => ({
      items: (
        await q.query(
          `select id, name, tin, vat_code as "vatCode", address, bank_account as "bankAccount", bank_mfo as "bankMfo", phone, active
           from partners order by lower(name)`,
        )
      ).rows,
    }));
  });

  http.post('/partners', async (req) => {
    const ctx = requireUser(req, 'catalog.write');
    const body = parse(partnerSchema, req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const row = (
        await q.query<{ id: string }>(
          'insert into partners (org_id, name, tin, vat_code, address, bank_account, bank_mfo, phone) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id',
          [ctx.orgId, body.name, body.tin, body.vatCode ?? null, body.address ?? null, body.bankAccount ?? null, body.bankMfo ?? null, body.phone ?? null],
        )
      ).rows[0]!;
      await audit(q, ctx, 'create', 'partner', row.id, body);
      return { id: row.id };
    });
  });

  http.put('/partners/:id', async (req) => {
    const ctx = requireUser(req, 'catalog.write');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const body = parse(partnerSchema, req.body);
    return db.tenant(ctx.orgId, async (q) => {
      const r = await q.query(
        'update partners set name=$2, tin=$3, vat_code=$4, address=$5, bank_account=$6, bank_mfo=$7, phone=$8, active=$9 where id = $1',
        [id, body.name, body.tin, body.vatCode ?? null, body.address ?? null, body.bankAccount ?? null, body.bankMfo ?? null, body.phone ?? null, body.active],
      );
      if (r.rowCount === 0) throw notFound('Kontragent');
      await audit(q, ctx, 'update', 'partner', id, body);
      return { ok: true };
    });
  });
}
