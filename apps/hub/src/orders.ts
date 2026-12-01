/**
 * Distribyutorlarga buyurtma — markaziy server tomoni (docs/BUYURTMA.md).
 *
 *  - Operator: distribyutorlar, ularning xodimlari (Telegram bilan bog'lash), kunlik prays-list (Excel/CSV), qatorlarni
 *    dorilar ma'lumotnomasiga bog'lash, barcha buyurtmalarni kuzatish.
 *  - Dorixona tuguni (`POST /node/orders/:op`, tugun tokeni bilan): narxlarni so'rash, qidirish, buyurtma yuborish, holatini
 *    olish, bekor qilish. Markaz obunani (`orders` moduli) o'zi ham tekshiradi.
 *  - Distribyutor (Telegram bot): buyurtmani qabul qilish / rad etish / jo'natildi, xabarga javob qilib izoh yozish.
 *
 * Qoidalar: pul — tiyinda butun son; buyurtma narxi yuborish paytida muzlatiladi; buyurtma faqat distribyutorning JORIY
 * praysidagi qatorlardan tuziladi (prays yangilangan bo'lsa dorixona narxni qayta ko'radi); dorixona savdo ma'lumoti bu yerga kelmaydi.
 */
import type { Db, Queryable } from '@pos-med/db';
import { json } from '@pos-med/db';
import { randomToken, sha256 } from '@pos-med/db/security';
import {
  DISTRIBUTOR_ACTION_RESULT, type DistributorAction, ORDER_CANCELLABLE, ORDER_STATUS_UZ, type OrderStatus, PRICE_COLUMNS, PriceParseError,
  type PriceMapping, dateText, distributorActionAllowed, formatSom, guessPriceMapping, isValidGtin, normalizeSearch, priceTextToTiyin, quantityText,
} from '@pos-med/domain';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { catalogCandidates, matchPriceList } from './catalog.ts';
import { type InlineButton, type TelegramGateway, displayName, escapeHtml } from './telegram.ts';
import { SpreadsheetError, readSpreadsheet, writeXlsx } from './xlsx.ts';

type OperatorRole = 'admin' | 'billing' | 'support';

export interface OrdersDeps {
  http: FastifyInstance;
  db: Db;
  telegram: TelegramGateway;
  now: () => Date;
  op: (req: FastifyRequest, ...roles: OperatorRole[]) => { id: string; role: string; fullName: string };
  node: (req: FastifyRequest) => { id: string; tenantId: string };
  audit: (q: Queryable, operatorId: string | null, action: string, entity: string, entityId: string | null, data?: unknown, nodeId?: string | null) => Promise<unknown>;
  /** Dorixona nomi, STIR i va `orders` moduli ochiqmi (obuna holati bo'yicha). */
  tenantAccess: (tenantId: string) => Promise<{ name: string; tin: string; allowed: boolean; message: string }>;
  makeError: (status: number, code: string, message: string, details?: unknown) => Error;
  /** Bitta tugundan daqiqasiga so'rovlar chegarasi. */
  perNodePerMinute?: number;
}

const zUuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'UUID kutilgan');
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Sana yyyy-MM-dd');
const zTin = z.string().regex(/^(\d{9}|\d{14})$/, 'STIR 9 raqam');
const zOptText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const LINK_TTL_HOURS = 48;

/** Narxni foydalanuvchiga: «12 500 so'm». */
const som = (t: number) => `${formatSom(t, { trimZeroTiyin: true })} so'm`;

/* ------------------------------------------------------------------ prays faylini o'qish */

export interface ParsedPriceRow {
  rowNo: number; code: string | null; name: string; manufacturer: string | null; gtin: string | null; mxik: string | null;
  price: number; vatBp: number | null; stock: number | null; expiry: string | null;
}

/** Jadval qatorlarini prays qatorlariga aylantiradi. Xato qatorlar o'tkazib yuboriladi va sababi bilan qaytariladi. */
export function parsePriceRows(rows: string[][], mapping: PriceMapping): { items: ParsedPriceRow[]; errors: { row: number; message: string }[] } {
  const c = mapping.columns;
  const items: ParsedPriceRow[] = [];
  const errors: { row: number; message: string }[] = [];
  const cell = (row: string[], col: number | undefined) => (col === undefined ? '' : (row[col] ?? '').trim());
  for (let r = mapping.headerRow + 1; r < rows.length; r += 1) {
    const row = rows[r]!;
    const name = cell(row, c.name).replace(/\s+/g, ' ');
    const priceText = cell(row, c.price);
    if (!name && !priceText) continue; // bo'sh qator
    if (!name || !priceText) {
      // Bo'lim sarlavhasi («ANTIBIOTIKLAR») — narxsiz qator, xato emas.
      if (name && !priceText) continue;
      errors.push({ row: r + 1, message: 'nomi yo\'q' });
      continue;
    }
    let price: number;
    try {
      price = priceTextToTiyin(priceText);
    } catch (err) {
      errors.push({ row: r + 1, message: err instanceof PriceParseError ? err.message : 'narx noto\'g\'ri' });
      continue;
    }
    if (price <= 0) {
      errors.push({ row: r + 1, message: 'narx nol' });
      continue;
    }
    const gtinRaw = cell(row, c.gtin).replace(/\D/g, '');
    const gtin = gtinRaw.length >= 8 && gtinRaw.length <= 14 && isValidGtin(gtinRaw.padStart(14, '0')) ? gtinRaw.padStart(14, '0') : null;
    const mxikRaw = cell(row, c.mxik).replace(/\D/g, '');
    const vatText = cell(row, c.vat).replace('%', '').replace(',', '.').trim();
    const vat = vatText && /^\d{1,2}(\.\d+)?$/.test(vatText) ? Math.round(Number(vatText) * 100) : null;
    items.push({
      rowNo: r + 1,
      code: cell(row, c.code).slice(0, 60) || null,
      name: name.slice(0, 300),
      manufacturer: cell(row, c.manufacturer).slice(0, 200) || null,
      gtin,
      mxik: /^\d{17}$/.test(mxikRaw) ? mxikRaw : null,
      price,
      vatBp: vat !== null && vat <= 10_000 ? vat : null,
      stock: quantityText(cell(row, c.stock)),
      expiry: dateText(cell(row, c.expiry)),
    });
  }
  return { items, errors };
}

const zMapping = z.object({
  headerRow: z.number().int().min(0).max(1000),
  columns: z.object(Object.fromEntries(PRICE_COLUMNS.map((k) => [k, z.number().int().min(0).max(59).optional()])) as Record<(typeof PRICE_COLUMNS)[number], z.ZodOptional<z.ZodNumber>>),
}).refine((m) => m.columns.name !== undefined && m.columns.price !== undefined, 'Nomi va narxi ustunlari belgilanishi shart');

function decodeFile(base64: string, makeError: OrdersDeps['makeError']): string[][] {
  const buf = Buffer.from(base64, 'base64');
  try {
    return readSpreadsheet(buf);
  } catch (err) {
    if (err instanceof SpreadsheetError) throw makeError(422, 'PRICE_FILE', err.message);
    throw err;
  }
}

/* ------------------------------------------------------------------ xabar matni */

interface OrderRow {
  id: string; number: string; status: OrderStatus; total: string; lines_count: number; comment: string | null; branch_name: string | null;
  delivery_address: string | null; contact_name: string | null; contact_phone: string | null; distributor_id: string; tenant_id: string;
  created_at: Date; response_comment: string | null; tenant_name: string; tenant_tin: string; distributor_name: string;
}
interface LineRow { line_no: number; name: string; code: string | null; manufacturer: string | null; qty: number; price: string; expiry: string | null; gtin: string | null; mxik_code: string | null }

const ORDER_SELECT = `
  select o.*, t.name as tenant_name, t.tin as tenant_tin, d.name as distributor_name
  from orders o join tenants t on t.id = o.tenant_id join distributors d on d.id = o.distributor_id`;

const MAX_LINES_IN_MESSAGE = 25;

function orderText(o: OrderRow, lines: LineRow[], statusLine: string | null): string {
  const out = [
    `🧾 <b>Buyurtma № ${escapeHtml(o.number)}</b>`,
    `Dorixona: <b>${escapeHtml(o.tenant_name)}</b> (STIR ${o.tenant_tin})`,
    ...(o.branch_name ? [`Filial: ${escapeHtml(o.branch_name)}`] : []),
    ...(o.delivery_address ? [`Manzil: ${escapeHtml(o.delivery_address)}`] : []),
    ...(o.contact_name || o.contact_phone ? [`Aloqa: ${escapeHtml([o.contact_name, o.contact_phone].filter(Boolean).join(', '))}`] : []),
    `Qatorlar: ${o.lines_count} ta, jami: <b>${som(Number(o.total))}</b>`,
    ...(o.comment ? [`Izoh: ${escapeHtml(o.comment)}`] : []),
    '',
    ...lines.slice(0, MAX_LINES_IN_MESSAGE).map((l) => `${l.line_no}. ${escapeHtml(l.name)}${l.code ? ` [${escapeHtml(l.code)}]` : ''} — ${l.qty} × ${som(Number(l.price))}`),
    ...(lines.length > MAX_LINES_IN_MESSAGE ? [`… va yana ${lines.length - MAX_LINES_IN_MESSAGE} ta qator (to'liq ro'yxat faylda)`] : []),
  ];
  if (statusLine) out.push('', statusLine);
  // Telegram cheklovi 4096 belgi.
  const text = out.join('\n');
  return text.length > 4000 ? `${text.slice(0, 3990)}\n…` : text;
}

const buttonsFor = (status: OrderStatus, orderId: string): InlineButton[][] | null => {
  if (status === 'sent' || status === 'delivered') return [[{ text: '✅ Qabul qilish', data: `o:accept:${orderId}` }, { text: '❌ Rad etish', data: `o:reject:${orderId}` }]];
  if (status === 'accepted') return [[{ text: '🚚 Jo\'natildi', data: `o:ship:${orderId}` }, { text: '❌ Rad etish', data: `o:reject:${orderId}` }]];
  return null;
};

const STATUS_ICON: Partial<Record<OrderStatus, string>> = { accepted: '✅', rejected: '❌', shipped: '🚚', received: '📦', cancelled: '🚫' };

/* ------------------------------------------------------------------ marshrutlar */

export function registerOrderRoutes(d: OrdersDeps): void {
  const { http, db, telegram } = d;
  const err = d.makeError;
  const parse = <T extends z.ZodType>(schema: T, value: unknown): z.infer<T> => {
    const r = schema.safeParse(value);
    if (!r.success) throw err(400, 'VALIDATION', `${r.error.issues[0]?.path.join('.') || 'so\'rov'}: ${r.error.issues[0]?.message}`);
    return r.data;
  };
  const today = () => new Date(d.now().getTime() + 5 * 3_600_000).toISOString().slice(0, 10);

  const loadOrder = async (q: Queryable, id: string): Promise<{ order: OrderRow; lines: LineRow[] }> => {
    const order = (await q.query<OrderRow>(`${ORDER_SELECT} where o.id = $1`, [id])).rows[0];
    if (!order) throw err(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    const lines = (await q.query<LineRow>('select line_no, name, code, manufacturer, qty, price::text, expiry::text, gtin, mxik_code from order_lines where order_id = $1 order by line_no', [id])).rows;
    return { order, lines };
  };

  /** Buyurtma faylini (.xlsx) tayyorlash — Telegram'ga ilova va operator paneli uchun. */
  const orderFile = async (orderId: string) => {
    const { order, lines } = await loadOrder(db, orderId);
    const rows: (string | number | null)[][] = [
      [`Buyurtma № ${order.number}`, null, null, null, null, null, null],
      [`Dorixona: ${order.tenant_name} (STIR ${order.tenant_tin})`],
      [`Sana: ${order.created_at.toISOString().slice(0, 16).replace('T', ' ')} (UTC)`],
      [],
      ['№', 'Kod', 'Nomi', 'Ishlab chiqaruvchi', 'Shtrix-kod', 'Miqdor', 'Narx (so\'m)', 'Summa (so\'m)'],
      ...lines.map((l) => [l.line_no, l.code, l.name, l.manufacturer, l.gtin, l.qty, Number(l.price) / 100, (Number(l.price) * l.qty) / 100]),
      [],
      [null, null, 'Jami', null, null, null, null, Number(order.total) / 100],
    ];
    return { filename: `buyurtma-${order.number.replace(/[^A-Za-z0-9-]/g, '_')}.xlsx`, data: writeXlsx(rows, { widths: [5, 12, 45, 25, 16, 8, 14, 16] }) };
  };
  telegram.attachmentBuilder = async (orderId, kind) => (kind === 'order_xlsx' ? orderFile(orderId) : null);

  const event = (q: Queryable, orderId: string, status: string, actor: 'node' | 'telegram' | 'operator' | 'system', actorName: string | null, note: string | null = null) =>
    q.query('insert into order_events (order_id, status, actor, actor_name, note) values ($1,$2,$3,$4,$5)', [orderId, status, actor, actorName, note]);

  /** Distribyutorning faol, Telegram bog'langan xodimlari. */
  const linkedContacts = async (q: Queryable, distributorId: string) =>
    (await q.query<{ id: string; chat_id: string; full_name: string }>(
      'select id, telegram_chat_id::text as chat_id, full_name from distributor_contacts where distributor_id = $1 and active and telegram_chat_id is not null',
      [distributorId],
    )).rows;

  /** Buyurtmaning barcha nusxalarini (har bir xodimdagi xabarni) joriy holatga keltiradi. */
  const refreshOrderMessages = async (q: Queryable, orderId: string, statusLine: string | null) => {
    const { order, lines } = await loadOrder(q, orderId);
    const text = orderText(order, lines, statusLine);
    const buttons = buttonsFor(order.status, orderId);
    const sent = (await q.query<{ id: number; chat_id: string; telegram_message_id: string | null; status: string; contact_id: string | null }>(
      "select id, chat_id::text, telegram_message_id::text, status, contact_id from telegram_messages where order_id = $1 and direction = 'out' and kind = 'order'",
      [orderId],
    )).rows;
    for (const m of sent) {
      if (m.status === 'pending') {
        // Hali yuborilmagan — matnni yangilaymiz, yuborilganda to'g'ri holat ketadi.
        await q.query('update telegram_messages set text = $2, buttons = $3::jsonb where id = $1', [m.id, text, buttons ? JSON.stringify(buttons) : null]);
      } else if (m.status === 'sent' && m.telegram_message_id) {
        await q.query('update telegram_messages set text = $2, buttons = $3::jsonb where id = $1', [m.id, text, buttons ? JSON.stringify(buttons) : null]);
        await telegram.enqueue(q, { chatId: Number(m.chat_id), contactId: m.contact_id, orderId, kind: 'edit', text, buttons, editOf: Number(m.telegram_message_id) });
      }
    }
  };

  /* ================================================================ Telegram hodisalari */

  telegram.setHandlers({
    start: async (chatId, code, from) => {
      if (!code) return 'Assalomu alaykum! Bu bot dorixonalardan kelgan buyurtmalarni yetkazadi. Ulanish uchun xizmat ko\'rsatuvchi bergan havolani oching.';
      return db.tx(async (q) => {
        const c = (await q.query<{ id: string; distributor_id: string; full_name: string; link_expires_at: Date; distributor_name: string }>(
          `select c.id, c.distributor_id, c.full_name, c.link_expires_at, d.name as distributor_name
           from distributor_contacts c join distributors d on d.id = c.distributor_id where c.link_code_hash = $1 and c.active for update of c`,
          [sha256(code)],
        )).rows[0];
        if (!c || c.link_expires_at.getTime() < d.now().getTime()) return 'Havola eskirgan yoki noto\'g\'ri. Xizmat ko\'rsatuvchidan yangi havola so\'rang.';
        // Shu chat shu distribyutorning boshqa xodimiga bog'langan bo'lsa — undan olinadi (bitta chat — bitta xodim).
        await q.query('update distributor_contacts set telegram_chat_id = null where distributor_id = $1 and telegram_chat_id = $2 and id <> $3', [c.distributor_id, chatId, c.id]);
        await q.query(
          'update distributor_contacts set telegram_chat_id = $2, telegram_name = $3, linked_at = now(), link_code_hash = null, link_expires_at = null where id = $1',
          [c.id, chatId, displayName(from)],
        );
        await d.audit(q, null, 'telegram_link', 'distributor_contact', c.id, { distributorId: c.distributor_id });
        return `Ulandi ✅\n${c.full_name}, endi «${c.distributor_name}» uchun dorixonalardan kelgan buyurtmalar shu yerga keladi.\nUlanishni o'chirish: /stop`;
      });
    },
    stop: async (chatId) => {
      const r = await db.query("update distributor_contacts set telegram_chat_id = null, linked_at = null where telegram_chat_id = $1 returning id", [chatId]);
      return r.rows.length ? 'Ulanish o\'chirildi. Buyurtmalar endi bu chatga kelmaydi.' : 'Bu chat hech qaysi distribyutorga ulanmagan.';
    },
    callback: async (chatId, data, _messageId, from) => {
      const m = data.match(/^o:(accept|reject|ship):([0-9a-f-]{36})$/);
      if (!m) return 'Noma\'lum amal';
      const action = m[1] as DistributorAction;
      const orderId = m[2]!;
      const result = await db.tx(async (q) => {
        const o = (await q.query<{ status: OrderStatus; distributor_id: string; number: string }>('select status, distributor_id, number from orders where id = $1 for update', [orderId])).rows[0];
        if (!o) return { text: 'Buyurtma topilmadi', changed: false };
        // Tugmani faqat shu distribyutorning faol, bog'langan xodimi bosa oladi.
        const contact = (await q.query<{ id: string; full_name: string }>(
          'select id, full_name from distributor_contacts where distributor_id = $1 and telegram_chat_id = $2 and active', [o.distributor_id, chatId],
        )).rows[0];
        if (!contact) return { text: 'Siz bu buyurtma bo\'yicha javob bera olmaysiz', changed: false };
        if (!distributorActionAllowed(action, o.status)) return { text: `Buyurtma holati: ${ORDER_STATUS_UZ[o.status]}`, changed: false };
        const to = DISTRIBUTOR_ACTION_RESULT[action];
        await q.query('update orders set status = $2, responded_by = $3, responded_at = now(), updated_at = now() where id = $1', [orderId, to, contact.id]);
        const who = displayName(from) ?? contact.full_name;
        await event(q, orderId, to, 'telegram', contact.full_name);
        const time = new Date(d.now().getTime() + 5 * 3_600_000).toISOString().slice(11, 16);
        await refreshOrderMessages(q, orderId, `${STATUS_ICON[to] ?? ''} ${ORDER_STATUS_UZ[to]}: ${escapeHtml(who)}, ${time}`);
        if (action === 'reject') {
          await telegram.enqueue(q, { chatId, contactId: contact.id, orderId, kind: 'ask_reason', text: `№ ${escapeHtml(o.number)} rad etildi. Sababini shu xabarga javob qilib yozing (dorixona ko'radi).` });
        }
        return { text: ORDER_STATUS_UZ[to], changed: true };
      });
      return result.text;
    },
    reply: async (chatId, replyTo, text) => {
      // Javob qilingan xabar qaysi buyurtmaniki — faqat shu chatga yuborilgan xabarlar ichidan.
      const m = (await db.query<{ order_id: string | null }>(
        "select order_id from telegram_messages where direction = 'out' and chat_id = $1 and telegram_message_id = $2 and order_id is not null order by id desc limit 1",
        [chatId, replyTo],
      )).rows[0];
      if (!m?.order_id) return 'Izoh buyurtma xabariga javob qilib yozilishi kerak.';
      const orderId = m.order_id;
      return db.tx(async (q) => {
        const o = (await q.query<{ distributor_id: string; response_comment: string | null }>('select distributor_id, response_comment from orders where id = $1 for update', [orderId])).rows[0];
        const contact = o ? (await q.query<{ id: string; full_name: string }>('select id, full_name from distributor_contacts where distributor_id = $1 and telegram_chat_id = $2 and active', [o.distributor_id, chatId])).rows[0] : undefined;
        if (!o || !contact) return 'Siz bu buyurtma bo\'yicha javob bera olmaysiz';
        const comment = [o.response_comment, text.slice(0, 500)].filter(Boolean).join('\n').slice(-1500);
        await q.query('update orders set response_comment = $2, updated_at = now() where id = $1', [orderId, comment]);
        await event(q, orderId, 'comment', 'telegram', contact.full_name, text.slice(0, 500));
        return 'Izoh dorixonaga yetkaziladi ✅';
      });
    },
  });

  /* ================================================================ operator: distribyutorlar */

  const distributorBody = z.object({
    name: z.string().trim().min(2).max(200),
    tin: zTin,
    phone: zOptText(40),
    address: zOptText(300),
    licenseNo: zOptText(60),
    licenseUntil: zDate.nullable().optional(),
    minOrderAmount: z.number().int().min(0).max(1e13).default(0),
    visibility: z.enum(['all', 'clients']).default('all'),
    responseMinutes: z.number().int().min(5).max(1440).default(60),
    active: z.boolean().default(true),
    note: zOptText(1000),
  });

  http.get('/distributors', async (req) => {
    d.op(req);
    return {
      items: (await db.query(
        `select d.id, d.name, d.tin, d.phone, d.active, d.visibility, d.min_order_amount as "minOrderAmount", d.license_until as "licenseUntil",
                pl.valid_date as "priceDate", pl.rows as "priceRows", pl.matched as "priceMatched", pl.uploaded_at as "priceUploadedAt",
                (select count(*)::int from distributor_contacts c where c.distributor_id = d.id and c.active and c.telegram_chat_id is not null) as "linkedContacts",
                (select count(*)::int from orders o where o.distributor_id = d.id and o.status in ('sent','delivered')) as "awaiting",
                (select count(*)::int from orders o where o.distributor_id = d.id and o.created_at > now() - interval '30 days') as "orders30d"
         from distributors d left join price_lists pl on pl.distributor_id = d.id and pl.current
         order by d.active desc, d.name`,
      )).rows,
    };
  });

  http.post('/distributors', async (req) => {
    const me = d.op(req, 'support');
    const b = parse(distributorBody, req.body);
    return db.tx(async (q) => {
      const row = (await q.query<{ id: string }>(
        `insert into distributors (name, tin, phone, address, license_no, license_until, min_order_amount, visibility, response_minutes, active, note)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
        [b.name, b.tin, b.phone, b.address, b.licenseNo, b.licenseUntil ?? null, b.minOrderAmount, b.visibility, b.responseMinutes, b.active, b.note],
      )).rows[0]!;
      await d.audit(q, me.id, 'create', 'distributor', row.id, { name: b.name, tin: b.tin });
      return { id: row.id };
    });
  });

  http.put('/distributors/:id', async (req) => {
    const me = d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(distributorBody, req.body);
    return db.tx(async (q) => {
      const r = await q.query(
        `update distributors set name=$2, tin=$3, phone=$4, address=$5, license_no=$6, license_until=$7, min_order_amount=$8, visibility=$9,
           response_minutes=$10, active=$11, note=$12, updated_at=now() where id = $1 returning id`,
        [id, b.name, b.tin, b.phone, b.address, b.licenseNo, b.licenseUntil ?? null, b.minOrderAmount, b.visibility, b.responseMinutes, b.active, b.note],
      );
      if (!r.rows.length) throw err(404, 'NOT_FOUND', 'Distribyutor topilmadi');
      await d.audit(q, me.id, 'update', 'distributor', id, b);
      return { ok: true };
    });
  });

  http.get('/distributors/:id', async (req) => {
    d.op(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const distributor = (await db.query(
      `select id, name, tin, phone, address, license_no as "licenseNo", license_until as "licenseUntil", min_order_amount as "minOrderAmount",
              visibility, response_minutes as "responseMinutes", active, note, price_mapping as "priceMapping" from distributors where id = $1`, [id],
    )).rows[0];
    if (!distributor) throw err(404, 'NOT_FOUND', 'Distribyutor topilmadi');
    const contacts = (await db.query(
      `select id, full_name as "fullName", phone, active, telegram_chat_id is not null as linked, telegram_name as "telegramName", linked_at as "linkedAt",
              link_expires_at as "linkExpiresAt" from distributor_contacts where distributor_id = $1 order by active desc, full_name`, [id],
    )).rows;
    const priceLists = (await db.query(
      `select p.id, p.valid_date as "validDate", p.source, p.file_name as "fileName", p.rows, p.matched, p.skipped, p.current, p.uploaded_at as "uploadedAt",
              o.full_name as "uploadedBy" from price_lists p left join operators o on o.id = p.uploaded_by
       where p.distributor_id = $1 order by p.uploaded_at desc limit 30`, [id],
    )).rows;
    const clients = (await db.query('select t.id, t.name, t.tin from distributor_clients c join tenants t on t.id = c.tenant_id where c.distributor_id = $1 order by t.name', [id])).rows;
    return { distributor, contacts, priceLists, clients };
  });

  http.put('/distributors/:id/clients', async (req) => {
    const me = d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const { tenantIds } = parse(z.object({ tenantIds: z.array(zUuid).max(5000) }), req.body);
    await db.tx(async (q) => {
      await q.query('delete from distributor_clients where distributor_id = $1', [id]);
      await q.query('insert into distributor_clients (distributor_id, tenant_id) select $1, x::uuid from jsonb_array_elements_text($2::jsonb) x on conflict do nothing', [id, json(tenantIds)]);
      await d.audit(q, me.id, 'update', 'distributor_clients', id, { count: tenantIds.length });
    });
    return { ok: true };
  });

  /* ---- xodimlar va Telegram havolasi */

  http.post('/distributors/:id/contacts', async (req) => {
    const me = d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(z.object({ fullName: z.string().trim().min(2).max(120), phone: zOptText(40) }), req.body);
    return db.tx(async (q) => {
      const row = (await q.query<{ id: string }>('insert into distributor_contacts (distributor_id, full_name, phone) values ($1,$2,$3) returning id', [id, b.fullName, b.phone])).rows[0]!;
      await d.audit(q, me.id, 'create', 'distributor_contact', row.id, { distributorId: id });
      return { id: row.id };
    });
  });

  http.patch('/contacts/:id', async (req) => {
    const me = d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(z.object({ fullName: z.string().trim().min(2).max(120).optional(), phone: zOptText(40), active: z.boolean().optional(), unlink: z.boolean().optional() }), req.body);
    return db.tx(async (q) => {
      const r = await q.query(
        `update distributor_contacts set full_name = coalesce($2, full_name), phone = case when $3::boolean then $4 else phone end, active = coalesce($5, active),
           telegram_chat_id = case when $6::boolean or $5 = false then null else telegram_chat_id end,
           linked_at = case when $6::boolean or $5 = false then null else linked_at end
         where id = $1 returning id`,
        [id, b.fullName ?? null, b.phone !== undefined, b.phone ?? null, b.active ?? null, Boolean(b.unlink)],
      );
      if (!r.rows.length) throw err(404, 'NOT_FOUND', 'Xodim topilmadi');
      await d.audit(q, me.id, 'update', 'distributor_contact', id, { active: b.active, unlink: b.unlink });
      return { ok: true };
    });
  });

  // Bir martalik havola: kod faqat shu javobda ko'rinadi, bazada xeshi turadi, 48 soatda eskiradi.
  http.post('/contacts/:id/link-code', async (req) => {
    const me = d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const code = randomToken(18).replace(/[^A-Za-z0-9_-]/g, '');
    const expires = new Date(d.now().getTime() + LINK_TTL_HOURS * 3_600_000);
    const r = await db.query('update distributor_contacts set link_code_hash = $2, link_expires_at = $3 where id = $1 and active returning id', [id, sha256(code), expires]);
    if (!r.rows.length) throw err(404, 'NOT_FOUND', 'Faol xodim topilmadi');
    await d.audit(db, me.id, 'link_code', 'distributor_contact', id);
    const s = await telegram.settings();
    return { code, expiresAt: expires.toISOString(), url: s.botUsername ? `https://t.me/${s.botUsername}?start=${code}` : null, demo: s.mode === 'demo' };
  });

  /* ---- prays-list */

  // 1-qadam: fayl o'qiladi, birinchi qatorlar va ustunlar taklifi qaytariladi (bazaga hech narsa yozilmaydi).
  http.post('/distributors/:id/price-lists/preview', async (req) => {
    d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(z.object({ fileBase64: z.string().min(4).max(15_000_000), mapping: zMapping.optional() }), req.body);
    const rows = decodeFile(b.fileBase64, err);
    const saved = (await db.query<{ price_mapping: PriceMapping | null }>('select price_mapping from distributors where id = $1', [id])).rows[0];
    if (!saved) throw err(404, 'NOT_FOUND', 'Distribyutor topilmadi');
    // Saqlangan moslik hali shu faylga to'g'ri kelsa (sarlavha joyida) — o'sha; aks holda taxmin.
    const guess = guessPriceMapping(rows);
    const mapping = b.mapping ?? (saved.price_mapping && guess && saved.price_mapping.headerRow === guess.headerRow ? saved.price_mapping : guess);
    const sample = mapping ? parsePriceRows(rows.slice(0, mapping.headerRow + 31), mapping) : null;
    return {
      totalRows: rows.length,
      head: rows.slice(0, 40),
      mapping,
      sample: sample?.items.slice(0, 15) ?? [],
      sampleErrors: sample?.errors.slice(0, 10) ?? [],
    };
  });

  // 2-qadam: import. Eski joriy prays tarixga o'tadi, yangisi joriy bo'ladi; qatorlar ma'lumotnomaga bog'lanadi.
  http.post('/distributors/:id/price-lists', async (req) => {
    const me = d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const b = parse(z.object({ fileBase64: z.string().min(4).max(15_000_000), fileName: z.string().trim().max(200).optional(), validDate: zDate.optional(), mapping: zMapping }), req.body);
    const rows = decodeFile(b.fileBase64, err);
    const { items, errors } = parsePriceRows(rows, b.mapping);
    if (!items.length) throw err(422, 'PRICE_EMPTY', 'Faylda narxli qator topilmadi: ustunlar to\'g\'ri belgilanganini tekshiring', { errors: errors.slice(0, 20) });
    return db.tx(async (q) => {
      const dist = (await q.query<{ id: string }>('select id from distributors where id = $1 for update', [id])).rows[0];
      if (!dist) throw err(404, 'NOT_FOUND', 'Distribyutor topilmadi');
      await q.query('update price_lists set current = false where distributor_id = $1 and current', [id]);
      const list = (await q.query<{ id: string }>(
        `insert into price_lists (distributor_id, valid_date, source, file_name, rows, skipped, uploaded_by) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [id, b.validDate ?? today(), /\.csv$/i.test(b.fileName ?? '') ? 'csv' : 'excel', b.fileName ?? null, items.length, errors.length, me.id],
      )).rows[0]!;
      for (let i = 0; i < items.length; i += 1000) {
        const batch = items.slice(i, i + 1000).map((it) => ({ ...it, search: normalizeSearch(it.name) }));
        await q.query(
          `insert into price_items (price_list_id, distributor_id, row_no, code, name, manufacturer, gtin, mxik_code, price, vat_bp, stock, expiry, search)
           select $1, $2, "rowNo", code, name, manufacturer, gtin, mxik, price, "vatBp", stock, expiry, search
           from jsonb_to_recordset($3::jsonb) as x("rowNo" integer, code text, name text, manufacturer text, gtin text, mxik text, price bigint, "vatBp" integer, stock integer, expiry date, search text)`,
          [list.id, id, json(batch)],
        );
      }
      const matched = await matchPriceList(q, list.id);
      await q.query('update distributors set price_mapping = $2::jsonb, updated_at = now() where id = $1', [id, json(b.mapping)]);
      await d.audit(q, me.id, 'price_upload', 'price_list', list.id, { distributorId: id, rows: items.length, matched, skipped: errors.length });
      return { id: list.id, rows: items.length, matched, skipped: errors.length, errors: errors.slice(0, 50) };
    });
  });

  http.get('/price-lists/:id/items', async (req) => {
    d.op(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const f = parse(z.object({ filter: z.enum(['all', 'unmatched', 'matched']).default('all'), q: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).default(1) }), req.query);
    const words = f.q ? normalizeSearch(f.q).split(' ').filter(Boolean).slice(0, 5) : [];
    const params: unknown[] = [id];
    const where = ['p.price_list_id = $1'];
    if (f.filter === 'unmatched') where.push('p.match_mxik is null');
    if (f.filter === 'matched') where.push('p.match_mxik is not null');
    for (const w of words) {
      params.push(`%${w}%`);
      where.push(`p.search like $${params.length}`);
    }
    const total = (await db.query<{ n: number }>(`select count(*)::int as n from price_items p where ${where.join(' and ')}`, params)).rows[0]!.n;
    params.push((f.page - 1) * 100);
    const items = (await db.query(
      `select p.id, p.row_no as "rowNo", p.code, p.name, p.manufacturer, p.gtin, p.mxik_code as "mxikCode", p.price, p.vat_bp as "vatBp", p.stock, p.expiry,
              p.match_mxik as "matchMxik", p.match_method as "matchMethod", c.name as "catalogName", c.maker as "catalogMaker", c.annulled
       from price_items p left join drug_catalog c on c.mxik_code = p.match_mxik
       where ${where.join(' and ')} order by p.row_no limit 100 offset $${params.length}`,
      params,
    )).rows;
    return { total, items };
  });

  http.get('/price-items/:id/candidates', async (req) => {
    d.op(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const { q: term } = parse(z.object({ q: z.string().trim().max(100).optional() }), req.query);
    const item = (await db.query<{ name: string; manufacturer: string | null }>('select name, manufacturer from price_items where id = $1', [id])).rows[0];
    if (!item) throw err(404, 'NOT_FOUND', 'Prays qatori topilmadi');
    return { items: await catalogCandidates(db, term || item.name, term ? null : item.manufacturer) };
  });

  // Operator bog'laydi (yoki bog'lanishni olib tashlaydi). Bog'lanish eslab qolinadi va shu praysdagi o'xshash qatorlarga ham qo'llanadi.
  http.post('/price-items/:id/link', async (req) => {
    const me = d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const { mxikCode } = parse(z.object({ mxikCode: z.string().regex(/^\d{17}$/).nullable() }), req.body);
    return db.tx(async (q) => {
      const item = (await q.query<{ distributor_id: string; price_list_id: string; code: string | null; search: string }>('select distributor_id, price_list_id, code, search from price_items where id = $1', [id])).rows[0];
      if (!item) throw err(404, 'NOT_FOUND', 'Prays qatori topilmadi');
      const key = item.code ? `code:${item.code}` : `name:${item.search}`;
      if (mxikCode) {
        if (!(await q.query('select 1 from drug_catalog where mxik_code = $1', [mxikCode])).rows.length) throw err(404, 'NOT_FOUND', 'MXIK ma\'lumotnomada topilmadi');
        await q.query(
          `insert into price_links (distributor_id, match_key, mxik_code, created_by) values ($1,$2,$3,$4)
           on conflict (distributor_id, match_key) do update set mxik_code = excluded.mxik_code, created_by = excluded.created_by, created_at = now()`,
          [item.distributor_id, key, mxikCode, me.id],
        );
        await q.query("update price_items set match_mxik = $2, match_method = 'link' where id = $1", [id, mxikCode]);
      } else {
        await q.query('delete from price_links where distributor_id = $1 and match_key = $2', [item.distributor_id, key]);
        await q.query('update price_items set match_mxik = null, match_method = null where id = $1', [id]);
      }
      const matched = await matchPriceList(q, item.price_list_id);
      await d.audit(q, me.id, 'price_link', 'price_item', id, { mxikCode, key });
      return { ok: true, matched };
    });
  });

  /* ---- buyurtmalar (operator) */

  http.get('/orders', async (req) => {
    d.op(req);
    const f = parse(z.object({ status: z.string().max(20).optional(), distributorId: zUuid.optional(), tenantId: zUuid.optional() }), req.query);
    return {
      items: (await db.query(
        `select o.id, o.number, o.status, o.total, o.lines_count as "linesCount", o.created_at as "createdAt", o.updated_at as "updatedAt",
                o.respond_by as "respondBy", (o.status in ('sent','delivered') and o.respond_by < now()) as overdue,
                t.name as "tenantName", d.name as "distributorName",
                (select count(*)::int from telegram_messages m where m.order_id = o.id and m.kind = 'order' and m.status = 'failed') as "failedMessages"
         from orders o join tenants t on t.id = o.tenant_id join distributors d on d.id = o.distributor_id
         where ($1::text is null or o.status = $1) and ($2::uuid is null or o.distributor_id = $2) and ($3::uuid is null or o.tenant_id = $3)
         order by o.created_at desc limit 300`,
        [f.status ?? null, f.distributorId ?? null, f.tenantId ?? null],
      )).rows,
    };
  });

  http.get('/orders/:id', async (req) => {
    d.op(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const { order, lines } = await loadOrder(db, id);
    const events = (await db.query('select at, status, actor, actor_name as "actorName", note from order_events where order_id = $1 order by id', [id])).rows;
    return { order, lines, events };
  });

  http.get('/orders/:id/file', async (req, reply) => {
    d.op(req);
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const f = await orderFile(id);
    return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('content-disposition', `attachment; filename="${f.filename}"`).send(f.data);
  });

  // Telegram xabari yetmagan bo'lsa (xodim keyin bog'landi, bot bloklangan edi) — qayta yuborish.
  http.post('/orders/:id/resend', async (req) => {
    const me = d.op(req, 'support');
    const { id } = parse(z.object({ id: zUuid }), req.params);
    const n = await db.tx(async (q) => {
      const { order, lines } = await loadOrder(q, id);
      if (!['sent', 'delivered', 'accepted'].includes(order.status)) throw err(409, 'ORDER_STATE', `Buyurtma holati: ${ORDER_STATUS_UZ[order.status]}`);
      const count = await notifyNewOrder(q, order, lines);
      await d.audit(q, me.id, 'order_resend', 'order', id, { contacts: count });
      return count;
    });
    telegram.kick();
    return { ok: true, contacts: n };
  });

  /** Yangi buyurtmani distribyutorning barcha bog'langan xodimlariga navbatga qo'yadi. */
  async function notifyNewOrder(q: Queryable, order: OrderRow, lines: LineRow[]): Promise<number> {
    const contacts = await linkedContacts(q, order.distributor_id);
    for (const c of contacts) {
      await telegram.enqueue(q, { chatId: Number(c.chat_id), contactId: c.id, orderId: order.id, kind: 'order', text: orderText(order, lines, null), buttons: buttonsFor(order.status, order.id), attachment: 'order_xlsx' });
    }
    return contacts.length;
  }

  /* ================================================================ dorixona tuguni */

  const limit = d.perNodePerMinute ?? 120;
  const windows = new Map<string, { start: number; count: number }>();
  const rateCheck = (nodeId: string) => {
    const t = d.now().getTime();
    const w = windows.get(nodeId);
    if (!w || t - w.start >= 60_000) {
      windows.set(nodeId, { start: t, count: 1 });
      return;
    }
    w.count += 1;
    if (w.count > limit) throw err(429, 'ORDERS_RATE', 'So\'rovlar juda ko\'p: bir daqiqadan keyin qayta urinib ko\'ring');
  };

  /** Dorixonaga ko'rinadigan distribyutorlar sharti (SQL; $1 — tenant_id). */
  const VISIBLE = `d.active and (d.visibility = 'all' or exists (select 1 from distributor_clients dc where dc.distributor_id = d.id and dc.tenant_id = $1))`;

  const OFFER_COLUMNS = `
    p.id as "priceItemId", p.distributor_id as "distributorId", d.name as "distributorName", p.code, p.name, p.manufacturer, p.gtin,
    coalesce(p.match_mxik, p.mxik_code) as "mxikCode", p.price::float8 as price, p.vat_bp as "vatBp", p.stock, p.expiry::text as expiry,
    pl.valid_date::text as "priceDate", c.annulled`;
  const OFFER_FROM = `
    from price_items p join price_lists pl on pl.id = p.price_list_id and pl.current
    join distributors d on d.id = p.distributor_id
    left join drug_catalog c on c.mxik_code = p.match_mxik`;

  const NODE_OPS = {
    distributors: z.object({}),
    offers: z.object({
      mxik: z.array(z.string().regex(/^\d{17}$/)).max(1000).default([]),
      gtin: z.array(z.string().regex(/^\d{14}$/)).max(2000).default([]),
    }),
    search: z.object({ q: z.string().trim().min(2).max(100), limit: z.number().int().min(1).max(200).default(60) }),
    catalog: z.object({
      q: z.string().trim().max(100).default(''),
      gtin: z.string().regex(/^\d{14}$/).nullable().default(null),
      mxik: z.string().regex(/^\d{17}$/).nullable().default(null),
      page: z.number().int().min(1).max(10_000).default(1),
      pageSize: z.number().int().min(10).max(100).default(50),
    }),
    submit: z.object({
      clientOrderId: zUuid,
      number: z.string().trim().min(1).max(40),
      distributorId: zUuid,
      comment: zOptText(1000),
      branchName: zOptText(200),
      deliveryAddress: zOptText(300),
      contactName: zOptText(120),
      contactPhone: zOptText(40),
      lines: z.array(z.object({ priceItemId: zUuid, qty: z.number().int().min(1).max(100_000) })).min(1).max(500),
    }),
    status: z.object({ clientOrderIds: z.array(zUuid).max(500) }),
    cancel: z.object({ clientOrderId: zUuid, reason: zOptText(500) }),
    received: z.object({ clientOrderId: zUuid }),
  } as const;
  type NodeOp = keyof typeof NODE_OPS;

  http.post('/node/orders/:op', async (req) => {
    const ctx = d.node(req);
    const opName = (req.params as { op?: string }).op as NodeOp;
    if (!opName || !Object.hasOwn(NODE_OPS, opName)) throw err(404, 'NOT_FOUND', 'Bunday amal yo\'q');
    const body = parse(NODE_OPS[opName] as z.ZodType, req.body) as Record<string, any>;
    const access = await d.tenantAccess(ctx.tenantId);
    // Holatni o'qish va bekor qilish obuna tugaganda ham ochiq (ma'lumot egasi — dorixona); yangi buyurtma va narxlar — faqat modul bilan.
    if (!access.allowed && !['status', 'cancel', 'received'].includes(opName)) throw err(402, 'LICENSE', access.message);
    rateCheck(ctx.id);
    const t = ctx.tenantId;

    switch (opName) {
      case 'distributors':
        return {
          items: (await db.query(
            `select d.id, d.name, d.tin, d.phone, d.min_order_amount::float8 as "minOrderAmount", d.response_minutes as "responseMinutes",
                    pl.valid_date::text as "priceDate", pl.rows as "priceRows",
                    exists (select 1 from distributor_contacts c where c.distributor_id = d.id and c.active and c.telegram_chat_id is not null) as reachable
             from distributors d left join price_lists pl on pl.distributor_id = d.id and pl.current
             where ${VISIBLE} order by d.name`,
            [t],
          )).rows,
        };

      case 'offers': {
        if (!body.mxik.length && !body.gtin.length) return { items: [] };
        return {
          items: (await db.query(
            `select ${OFFER_COLUMNS} ${OFFER_FROM}
             where ${VISIBLE} and (coalesce(p.match_mxik, p.mxik_code) in (select jsonb_array_elements_text($2::jsonb)) or p.gtin in (select jsonb_array_elements_text($3::jsonb)))
             order by p.price limit 5000`,
            [t, json(body.mxik), json(body.gtin)],
          )).rows,
        };
      }

      case 'search': {
        const words = normalizeSearch(body.q).split(' ').filter(Boolean).slice(0, 5);
        if (!words.length) return { items: [] };
        const params: unknown[] = [t];
        const where = words.map((w) => {
          params.push(`%${w}%`);
          return `(p.search like $${params.length} or c.search like $${params.length})`;
        });
        params.push(body.limit);
        return {
          items: (await db.query(
            `select ${OFFER_COLUMNS} ${OFFER_FROM} where ${VISIBLE} and ${where.join(' and ')} order by p.name, p.price limit $${params.length}`,
            params,
          )).rows,
        };
      }

      case 'catalog': {
        // Barcha distribyutorlar praysi — bitta dori bitta qator: bir xil MXIK (bo'lmasa shtrix-kod, bo'lmasa nom) guruhlanadi,
        // eng arzon va eng qimmat narx; ichida har bir distribyutor taklifi. Dorixonada bo'lmagan dorilar ham chiqadi.
        const params: unknown[] = [t];
        const where: string[] = [VISIBLE];
        if (body.gtin) {
          params.push(body.gtin);
          where.push(`(p.gtin = $${params.length} or c.gtin = $${params.length})`);
        }
        if (body.mxik) {
          params.push(body.mxik);
          where.push(`coalesce(p.match_mxik, p.mxik_code) = $${params.length}`);
        }
        for (const w of normalizeSearch(body.q).split(' ').filter(Boolean).slice(0, 5)) {
          params.push(`%${w}%`);
          where.push(`(p.search like $${params.length} or c.search like $${params.length})`);
        }
        const base = `
          with o as (
            select p.*, coalesce(p.match_mxik, p.mxik_code) as mx, d.name as distributor_name, pl.valid_date, c.annulled,
                   coalesce(coalesce(p.match_mxik, p.mxik_code), 'g:' || p.gtin, 'n:' || p.search) as gkey
            ${OFFER_FROM} where ${where.join(' and ')}
          )`;
        const total = (await db.query<{ n: number }>(`${base} select count(distinct gkey)::int as n from o`, params)).rows[0]!.n;
        const groups = (await db.query<{ key: string; name: string; manufacturer: string | null; mxikCode: string | null; gtin: string | null; minPrice: number; maxPrice: number; offers: number; annulled: boolean }>(
          `${base}
           select o.gkey as key, min(o.name) as name, min(o.manufacturer) as manufacturer, max(o.mx) as "mxikCode", max(o.gtin) as gtin,
                  min(o.price)::float8 as "minPrice", max(o.price)::float8 as "maxPrice", count(*)::int as offers, bool_or(coalesce(o.annulled, false)) as annulled
           from o group by o.gkey order by lower(min(o.name)), o.gkey limit $${params.length + 1} offset $${params.length + 2}`,
          [...params, body.pageSize, (body.page - 1) * body.pageSize],
        )).rows;
        const keys = groups.map((g) => g.key);
        const offers = keys.length ? (await db.query<{ gkey: string }>(
          `${base} select o.gkey, o.id as "priceItemId", o.distributor_id as "distributorId", o.distributor_name as "distributorName", o.code, o.name,
                  o.manufacturer, o.gtin, o.mx as "mxikCode", o.price::float8 as price, o.vat_bp as "vatBp", o.stock, o.expiry::text as expiry,
                  o.valid_date::text as "priceDate", o.annulled
           from o where o.gkey in (select jsonb_array_elements_text($${params.length + 1}::jsonb)) order by o.price`,
          [...params, json(keys)],
        )).rows : [];
        return { total, page: body.page, pageSize: body.pageSize, groups: groups.map((g) => ({ ...g, items: offers.filter((x) => x.gkey === g.key) })) };
      }

      case 'submit': {
        const result = await db.tx(async (q) => {
          // Takroriy yuborish (javob yo'qolgan) — avvalgi natija qaytariladi.
          const existing = (await q.query<{ id: string; status: string }>('select id, status from orders where tenant_id = $1 and client_order_id = $2', [t, body.clientOrderId])).rows[0];
          if (existing) return { id: existing.id, status: existing.status, duplicate: true, contacts: 0 };
          const dist = (await q.query<{ id: string; name: string; min_order_amount: string; response_minutes: number }>(
            `select d.id, d.name, d.min_order_amount::text, d.response_minutes from distributors d where d.id = $2 and ${VISIBLE}`, [t, body.distributorId],
          )).rows[0];
          if (!dist) throw err(404, 'DISTRIBUTOR_NOT_FOUND', 'Distribyutor topilmadi yoki sizga yopiq');
          const ids = (body.lines as { priceItemId: string }[]).map((l) => l.priceItemId);
          if (new Set(ids).size !== ids.length) throw err(400, 'DUPLICATE_LINE', 'Bitta prays qatori buyurtmada ikki marta');
          const items = new Map((await q.query<{ id: string; current: boolean; distributor_id: string; name: string; code: string | null; manufacturer: string | null; gtin: string | null; mxik: string | null; price: string; expiry: string | null; annulled: boolean | null }>(
            `select p.id, pl.current, p.distributor_id, p.name, p.code, p.manufacturer, p.gtin, coalesce(p.match_mxik, p.mxik_code) as mxik, p.price::text, p.expiry::text, c.annulled
             from price_items p join price_lists pl on pl.id = p.price_list_id left join drug_catalog c on c.mxik_code = p.match_mxik
             where p.id in (select jsonb_array_elements_text($1::jsonb)::uuid)`, [json(ids)],
          )).rows.map((r) => [r.id, r]));
          const stale = ids.filter((id) => { const it = items.get(id); return !it || !it.current || it.distributor_id !== dist.id; });
          if (stale.length) throw err(409, 'PRICE_LIST_CHANGED', 'Distribyutor praysi yangilangan: narxlarni qayta oching va buyurtmani yangilang', { stale });
          const annulled = ids.filter((id) => items.get(id)!.annulled);
          if (annulled.length) throw err(422, 'REG_ANNULLED', 'Buyurtmada guvohnomasi bekor qilingan dori bor', { annulled });
          const lines = (body.lines as { priceItemId: string; qty: number }[]).map((l, i) => ({ ...items.get(l.priceItemId)!, qty: l.qty, lineNo: i + 1 }));
          const total = lines.reduce((s, l) => s + Number(l.price) * l.qty, 0);
          if (!Number.isSafeInteger(total)) throw err(400, 'TOO_LARGE', 'Buyurtma summasi juda katta');
          if (total < Number(dist.min_order_amount)) throw err(422, 'MIN_ORDER', `«${dist.name}» uchun minimal buyurtma: ${som(Number(dist.min_order_amount))}`, { minOrderAmount: Number(dist.min_order_amount) });
          const respondBy = new Date(d.now().getTime() + dist.response_minutes * 60_000);
          const row = (await q.query<{ id: string }>(
            `insert into orders (tenant_id, node_id, client_order_id, number, distributor_id, status, total, lines_count, comment, branch_name, delivery_address,
                                 contact_name, contact_phone, respond_by)
             values ($1,$2,$3,$4,$5,'sent',$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
            [t, ctx.id, body.clientOrderId, body.number, dist.id, total, lines.length, body.comment, body.branchName, body.deliveryAddress, body.contactName, body.contactPhone, respondBy],
          )).rows[0]!;
          await q.query(
            `insert into order_lines (order_id, line_no, price_item_id, mxik_code, gtin, code, name, manufacturer, qty, price, expiry)
             select $1, "lineNo", id::uuid, mxik, gtin, code, name, manufacturer, qty, price::bigint, expiry::date
             from jsonb_to_recordset($2::jsonb) as x("lineNo" integer, id text, mxik text, gtin text, code text, name text, manufacturer text, qty integer, price text, expiry text)`,
            [row.id, json(lines)],
          );
          await event(q, row.id, 'sent', 'node', access.name);
          const loaded = await loadOrder(q, row.id);
          const contacts = await notifyNewOrder(q, loaded.order, loaded.lines);
          await d.audit(q, null, 'order_submit', 'order', row.id, { distributorId: dist.id, lines: lines.length, total, contacts }, ctx.id);
          return { id: row.id, status: 'sent', duplicate: false, contacts };
        });
        // Telegram'ga yuborish tranzaksiyadan tashqarida; namoyishda darhol «yetkazildi».
        await telegram.processOutbox().catch(() => 0);
        await markDelivered(result.id);
        const status = (await db.query<{ status: string }>('select status from orders where id = $1', [result.id])).rows[0]!.status;
        return { ...result, status, reachable: result.duplicate || result.contacts > 0 };
      }

      case 'status': {
        await markDeliveredForTenant(t);
        const rows = (await db.query(
          `select o.id, o.client_order_id as "clientOrderId", o.status, o.response_comment as "responseComment", o.responded_at as "respondedAt",
                  o.updated_at as "updatedAt", (o.status in ('sent','delivered') and o.respond_by < now()) as overdue,
                  (select c.full_name from distributor_contacts c where c.id = o.responded_by) as "respondedBy"
           from orders o where o.tenant_id = $1 and o.client_order_id in (select jsonb_array_elements_text($2::jsonb)::uuid)`,
          [t, json(body.clientOrderIds)],
        )).rows;
        return { items: rows };
      }

      case 'cancel': {
        const out = await db.tx(async (q) => {
          const o = (await q.query<{ id: string; status: OrderStatus }>('select id, status from orders where tenant_id = $1 and client_order_id = $2 for update', [t, body.clientOrderId])).rows[0];
          if (!o) throw err(404, 'NOT_FOUND', 'Buyurtma markazda topilmadi');
          if (o.status === 'cancelled') return { status: o.status };
          if (!ORDER_CANCELLABLE.includes(o.status)) throw err(409, 'ORDER_STATE', `Distribyutor allaqachon javob bergan (${ORDER_STATUS_UZ[o.status]}): bekor qilish uchun u bilan bog'laning`);
          await q.query("update orders set status = 'cancelled', updated_at = now() where id = $1", [o.id]);
          await event(q, o.id, 'cancelled', 'node', access.name, body.reason);
          await refreshOrderMessages(q, o.id, `🚫 Dorixona bekor qildi${body.reason ? `: ${escapeHtml(body.reason)}` : ''}`);
          return { status: 'cancelled' };
        });
        telegram.kick();
        return out;
      }

      case 'received': {
        const out = await db.tx(async (q) => {
          const o = (await q.query<{ id: string; status: OrderStatus }>('select id, status from orders where tenant_id = $1 and client_order_id = $2 for update', [t, body.clientOrderId])).rows[0];
          if (!o) throw err(404, 'NOT_FOUND', 'Buyurtma markazda topilmadi');
          if (o.status === 'received') return { status: o.status };
          if (!['accepted', 'shipped'].includes(o.status)) throw err(409, 'ORDER_STATE', `Buyurtma holati: ${ORDER_STATUS_UZ[o.status]}`);
          await q.query("update orders set status = 'received', updated_at = now() where id = $1", [o.id]);
          await event(q, o.id, 'received', 'node', access.name);
          await refreshOrderMessages(q, o.id, '📦 Dorixona tovarni qabul qilib oldi (kirim qilindi)');
          return { status: 'received' };
        });
        telegram.kick();
        return out;
      }
    }
    return {};
  });

  /** Kamida bitta xabari yetkazilgan buyurtma — «distribyutorga yetdi». */
  async function markDelivered(orderId: string): Promise<void> {
    const r = await db.query(
      `update orders o set status = 'delivered', updated_at = now() where o.id = $1 and o.status = 'sent'
         and exists (select 1 from telegram_messages m where m.order_id = o.id and m.kind = 'order' and m.status = 'sent') returning id`,
      [orderId],
    );
    if (r.rows.length) await event(db, orderId, 'delivered', 'system', 'Telegram');
  }
  async function markDeliveredForTenant(tenantId: string): Promise<void> {
    const ids = (await db.query<{ id: string }>("select id from orders where tenant_id = $1 and status = 'sent' and created_at > now() - interval '30 days'", [tenantId])).rows;
    for (const r of ids) await markDelivered(r.id);
  }
}
