/**
 * Telegram bot shlyuzi (markaziy server): buyurtmani distribyutor menejeriga yetkazish va javobini olish.
 *
 * Telegram faqat ALOQA KANALI: buyurtma va uning holati markazdagi `orders` jadvalida; bot ishlamasa ham buyurtma yo'qolmaydi
 * (xabar navbatda qoladi va qayta yuboriladi). Yuridik hujjat — Didox'dagi EHF (docs/BUYURTMA.md).
 *
 * Xavfsizlik:
 *  - bot tokeni faqat shu yerda, AES-256-GCM bilan shifrlangan; javobda, jurnalda va xato matnida ko'rinmaydi
 *    (Telegram API manzilida token bor — shuning uchun tarmoq xatosi matni tashqariga chiqarilmaydi);
 *  - menejer telefon raqami yoki username bilan EMAS, operator bergan bir martalik muddatli havola (`/start <kod>`) bilan bog'lanadi;
 *    kodning faqat xeshi saqlanadi;
 *  - webhook `X-Telegram-Bot-Api-Secret-Token` sarlavhasi bilan tekshiriladi (doimiy vaqtli solishtirish);
 *  - tugma bosilganda bosgan chat shu buyurtma distribyutorining faol xodimi ekani tekshiriladi (`orders.ts`).
 *
 * Namoyish rejimi (`mode = 'demo'`): Telegram'ga hech narsa yuborilmaydi, xabarlar operator panelida ko'rinadi va tugmalar
 * o'sha yerdan bosiladi — bot tokeni olinmaguncha butun zanjirni sinash uchun.
 */
import { timingSafeEqual } from 'node:crypto';
import type { Db, Queryable } from '@pos-med/db';
import { decryptSecret, encryptSecret, randomToken } from '@pos-med/db/security';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';

export type TelegramMode = 'demo' | 'live';
export type InlineButton = { text: string; data: string };

export interface TelegramSettings {
  mode: TelegramMode;
  token: string | null;
  botUsername: string | null;
  webhookSecret: string | null;
  delivery: 'polling' | 'webhook';
}

export interface TelegramFrom { id: number; first_name?: string; last_name?: string; username?: string }
export interface TelegramUpdate {
  update_id: number;
  message?: { message_id: number; chat: { id: number; type?: string }; from?: TelegramFrom; text?: string; reply_to_message?: { message_id: number } };
  callback_query?: { id: string; from: TelegramFrom; data?: string; message?: { message_id: number; chat: { id: number } } };
}

/** Kiruvchi hodisalarni biznes mantiqqa uzatish (orders.ts). */
export interface TelegramHandlers {
  start: (chatId: number, code: string | null, from: TelegramFrom | undefined) => Promise<string>;
  stop: (chatId: number) => Promise<string>;
  callback: (chatId: number, data: string, messageId: number | null, from: TelegramFrom) => Promise<string>;
  reply: (chatId: number, replyToMessageId: number, text: string, from: TelegramFrom | undefined) => Promise<string | null>;
}

export class TelegramError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
  }
}

export const displayName = (f: TelegramFrom | undefined): string | null =>
  f ? [f.first_name, f.last_name].filter(Boolean).join(' ').trim() || (f.username ? `@${f.username}` : null) : null;

export const escapeHtml = (s: string) => s.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!);

const keyboard = (buttons: InlineButton[][] | null | undefined) =>
  buttons && buttons.length ? { inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) } : { inline_keyboard: [] };

export interface TelegramGatewayDeps {
  db: Db;
  secretsKey: string;
  fetchImpl: typeof fetch;
  now: () => Date;
  /** Markazning tashqi manzili (webhook uchun), masalan https://hub.example.uz */
  publicUrl?: string;
  log?: (msg: string) => void;
}

export class TelegramGateway {
  private handlers: TelegramHandlers | null = null;
  private chain: Promise<number> = Promise.resolve(0);
  private timers: NodeJS.Timeout[] = [];
  private polling = false;
  private pollAbort: AbortController | null = null;

  constructor(private readonly d: TelegramGatewayDeps) {}

  setHandlers(h: TelegramHandlers): void {
    this.handlers = h;
  }

  async settings(): Promise<TelegramSettings> {
    const row = (await this.d.db.query<{ mode: TelegramMode; bot_token_enc: string | null; bot_username: string | null; webhook_secret_enc: string | null; delivery: 'polling' | 'webhook' }>(
      'select mode, bot_token_enc, bot_username, webhook_secret_enc, delivery from telegram_settings',
    )).rows[0];
    // Sozlanmagan markaz — namoyish: hech narsa tashqariga ketmaydi.
    if (!row) return { mode: 'demo', token: null, botUsername: null, webhookSecret: null, delivery: 'polling' };
    return {
      mode: row.mode,
      token: row.bot_token_enc ? decryptSecret(row.bot_token_enc, this.d.secretsKey) : null,
      botUsername: row.bot_username,
      webhookSecret: row.webhook_secret_enc ? decryptSecret(row.webhook_secret_enc, this.d.secretsKey) : null,
      delivery: row.delivery,
    };
  }

  /** Telegram Bot API chaqiruvi. Xato matnida token (URL) bo'lmasligi kafolatlanadi. */
  async api<T = unknown>(token: string, method: string, params: Record<string, unknown> | FormData, timeoutMs = 20_000): Promise<T> {
    let response: Response;
    try {
      response = await this.d.fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        ...(params instanceof FormData ? { body: params } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(params) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new TelegramError('TELEGRAM_UNAVAILABLE', 'Telegram serveriga ulanib bo\'lmadi');
    }
    let body: { ok?: boolean; result?: T; description?: string; error_code?: number };
    try {
      body = (await response.json()) as typeof body;
    } catch {
      throw new TelegramError('TELEGRAM_BAD_RESPONSE', `Telegram javobi noto'g'ri (HTTP ${response.status})`);
    }
    if (!body.ok) {
      const code = body.error_code === 401 ? 'TELEGRAM_TOKEN' : body.error_code === 403 ? 'TELEGRAM_BLOCKED' : body.error_code === 429 ? 'TELEGRAM_RATE' : 'TELEGRAM_ERROR';
      throw new TelegramError(code, `Telegram: ${String(body.description ?? response.status).slice(0, 200)}`);
    }
    return body.result as T;
  }

  /* ------------------------------------------------------------------ chiquvchi navbat */

  async enqueue(q: Queryable, m: { chatId: number; contactId?: string | null; orderId?: string | null; kind: string; text: string; buttons?: InlineButton[][] | null; attachment?: string | null; editOf?: number | null }): Promise<void> {
    await q.query(
      `insert into telegram_messages (direction, chat_id, contact_id, order_id, kind, text, buttons, attachment, telegram_message_id)
       values ('out', $1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
      [m.chatId, m.contactId ?? null, m.orderId ?? null, m.kind, m.text, m.buttons ? JSON.stringify(m.buttons) : null, m.attachment ?? null, m.editOf ?? null],
    );
  }

  /** Fayl ilovasini tayyorlash (orders.ts beradi): nom va mazmun. */
  attachmentBuilder: ((orderId: string, kind: string) => Promise<{ filename: string; data: Buffer } | null>) | null = null;

  /**
   * Navbatdagi xabarlarni yuboradi. Namoyishda darhol «yuborilgan» deb belgilanadi (tashqariga hech narsa ketmaydi).
   * Bir vaqtda bitta ishlov (navbat zanjiri). Xato bo'lsa 5 martagacha qayta uriniladi.
   */
  processOutbox(): Promise<number> {
    // Ketma-ket: avvalgi ishlov tugagach yana bir marta (shu orada qo'shilgan xabarlar ham ketadi).
    const run = this.chain.then(() => this.drainOnce());
    this.chain = run.catch(() => 0);
    return run;
  }

  private async drainOnce(): Promise<number> {
    let done = 0;
    {
      const s = await this.settings();
      const rows = (await this.d.db.query<{ id: number; chat_id: string; kind: string; text: string; buttons: InlineButton[][] | null; attachment: string | null; order_id: string | null; telegram_message_id: string | null; attempts: number }>(
        `select id, chat_id::text, kind, text, buttons, attachment, order_id, telegram_message_id::text, attempts from telegram_messages
         where direction = 'out' and status = 'pending' order by id limit 50`,
      )).rows;
      for (const row of rows) {
        if (s.mode === 'demo' || !s.token) {
          if (s.mode === 'live') continue; // token yo'q — xabar navbatda kutadi
          if (row.kind === 'edit') {
            // Namoyishda tahrir asl yozuvning o'zida ko'rinadi.
            await this.d.db.query(
              `update telegram_messages set text = $2, buttons = $3::jsonb where direction = 'out' and chat_id = $1 and telegram_message_id = $4 and kind <> 'edit'`,
              [row.chat_id, row.text, row.buttons ? JSON.stringify(row.buttons) : null, row.telegram_message_id],
            );
            await this.d.db.query("update telegram_messages set status = 'done', demo = true, sent_at = now() where id = $1", [row.id]);
          } else {
            await this.d.db.query("update telegram_messages set status = 'sent', demo = true, sent_at = now(), telegram_message_id = id, attempts = attempts + 1 where id = $1", [row.id]);
          }
          done += 1;
          continue;
        }
        try {
          if (row.kind === 'edit') {
            await this.api(s.token, 'editMessageText', { chat_id: row.chat_id, message_id: Number(row.telegram_message_id), text: row.text, parse_mode: 'HTML', reply_markup: keyboard(row.buttons) }).catch((err: unknown) => {
              // «message is not modified» — xato emas.
              if (!(err instanceof TelegramError && /not modified/i.test(err.message))) throw err;
            });
            await this.d.db.query("update telegram_messages set status = 'done', sent_at = now(), attempts = attempts + 1 where id = $1", [row.id]);
          } else {
            const sent = await this.api<{ message_id: number }>(s.token, 'sendMessage', {
              chat_id: row.chat_id, text: row.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
              ...(row.buttons ? { reply_markup: keyboard(row.buttons) } : row.kind === 'ask_reason' ? { reply_markup: { force_reply: true, selective: true } } : {}),
            });
            await this.d.db.query("update telegram_messages set status = 'sent', sent_at = now(), telegram_message_id = $2, attempts = attempts + 1 where id = $1", [row.id, sent.message_id]);
            if (row.attachment && row.order_id && this.attachmentBuilder) {
              const file = await this.attachmentBuilder(row.order_id, row.attachment);
              if (file) {
                const form = new FormData();
                form.set('chat_id', row.chat_id);
                form.set('reply_parameters', JSON.stringify({ message_id: sent.message_id }));
                form.set('document', new Blob([new Uint8Array(file.data)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), file.filename);
                // Fayl yuborilmasa ham xabar yetgan — buyurtma matni asosiy.
                await this.api(s.token, 'sendDocument', form, 60_000).catch((err: unknown) => this.d.log?.(`Telegram fayl yuborilmadi: ${(err as Error).message}`));
              }
            }
          }
          done += 1;
        } catch (err) {
          const message = err instanceof TelegramError ? err.message : 'Noma\'lum xato';
          // Menejer botni bloklagan bo'lsa qayta urinish foydasiz.
          const final = row.attempts + 1 >= 5 || (err instanceof TelegramError && (err.code === 'TELEGRAM_BLOCKED' || err.code === 'TELEGRAM_TOKEN'));
          await this.d.db.query('update telegram_messages set attempts = attempts + 1, error = $2, status = $3 where id = $1', [row.id, message, final ? 'failed' : 'pending']);
          if (err instanceof TelegramError && err.code === 'TELEGRAM_TOKEN') break;
        }
      }
    }
    return done;
  }

  /** Navbatni fonda ishlatib yuboradi (javobni kutmasdan). */
  kick(): void {
    void this.processOutbox().catch((err: unknown) => this.d.log?.(`Telegram navbati: ${(err as Error).message}`));
  }

  /* ------------------------------------------------------------------ kiruvchi */

  /** Bitta yangilanishni qayta ishlaydi. Namoyishda javoblar ham navbat orqali (panelda ko'rinadi). */
  async handleUpdate(update: TelegramUpdate): Promise<void> {
    const h = this.handlers;
    if (!h) return;
    const s = await this.settings();
    if (update.callback_query) {
      const cq = update.callback_query;
      const chatId = cq.message?.chat.id ?? cq.from.id;
      let answer: string;
      try {
        answer = await h.callback(chatId, String(cq.data ?? ''), cq.message?.message_id ?? null, cq.from);
      } catch (err) {
        answer = err instanceof Error && err.message.length < 180 ? err.message : 'Xato yuz berdi';
      }
      await this.d.db.query(
        "insert into telegram_messages (direction, chat_id, kind, text, status, demo) values ('in', $1, 'callback', $2, 'done', $3)",
        [chatId, `${String(cq.data ?? '').slice(0, 64)} → ${answer}`, s.mode === 'demo'],
      );
      if (s.mode === 'live' && s.token) await this.api(s.token, 'answerCallbackQuery', { callback_query_id: cq.id, text: answer.slice(0, 190) }).catch(() => undefined);
      this.kick();
      return;
    }
    const msg = update.message;
    if (!msg?.text) return;
    // Faqat shaxsiy yoki guruh chatidan matn; boshqa turdagi xabarlar e'tiborsiz.
    const text = msg.text.trim().slice(0, 1000);
    await this.d.db.query(
      "insert into telegram_messages (direction, chat_id, kind, text, status, demo) values ('in', $1, 'text', $2, 'done', $3)",
      [msg.chat.id, text.startsWith('/start') ? '/start ***' : text.slice(0, 300), s.mode === 'demo'],
    );
    let reply: string | null = null;
    const start = text.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?$/);
    if (start) reply = await h.start(msg.chat.id, start[1] ?? null, msg.from);
    else if (/^\/stop(?:@\w+)?$/.test(text)) reply = await h.stop(msg.chat.id);
    else if (msg.reply_to_message) reply = await h.reply(msg.chat.id, msg.reply_to_message.message_id, text, msg.from);
    else reply = 'Bu bot buyurtmalarni yetkazadi. Buyurtma xabaridagi tugmalardan foydalaning yoki xabarga javob qilib izoh yozing.';
    if (reply) {
      await this.enqueue(this.d.db, { chatId: msg.chat.id, kind: 'reply', text: reply });
      this.kick();
    }
  }

  /* ------------------------------------------------------------------ polling va webhook */

  /** Fon ishlari: navbat (har 10 soniya) va long-polling (webhook bo'lmasa). Testlarda ishga tushirilmaydi. */
  start(): void {
    this.timers.push(setInterval(() => this.kick(), 10_000));
    this.polling = true;
    void this.pollLoop();
  }

  stop(): void {
    this.polling = false;
    this.pollAbort?.abort();
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  private async pollLoop(): Promise<void> {
    while (this.polling) {
      const s = await this.settings().catch(() => null);
      if (!s || s.mode !== 'live' || !s.token || s.delivery !== 'polling') {
        await new Promise((r) => setTimeout(r, 15_000));
        continue;
      }
      try {
        const offset = Number((await this.d.db.query<{ value: string }>("select value from hub_meta where key = 'telegram_offset'")).rows[0]?.value ?? 0);
        const updates = await this.api<TelegramUpdate[]>(s.token, 'getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, 35_000);
        for (const u of updates) {
          await this.handleUpdate(u).catch((err: unknown) => this.d.log?.(`Telegram yangilanishi: ${(err as Error).message}`));
          await this.d.db.query("insert into hub_meta (key, value) values ('telegram_offset', $1) on conflict (key) do update set value = excluded.value", [String(u.update_id + 1)]);
        }
      } catch (err) {
        this.d.log?.(`Telegram polling: ${(err as Error).message}`);
        await new Promise((r) => setTimeout(r, 10_000));
      }
    }
  }

  registerRoutes(http: FastifyInstance, op: (req: FastifyRequest, ...roles: ('admin' | 'billing' | 'support')[]) => { id: string; role: string }, makeError: (status: number, code: string, message: string) => Error, audit: (q: Queryable, operatorId: string | null, action: string, entity: string, entityId: string | null, data?: unknown) => Promise<unknown>): void {
    const { db } = this.d;

    // Telegram webhook. Har doim 200 qaytariladi (aks holda Telegram qayta-qayta yuboradi); sir noto'g'ri bo'lsa — 403.
    http.post('/telegram/webhook', async (req, reply) => {
      const s = await this.settings();
      const got = String(req.headers['x-telegram-bot-api-secret-token'] ?? '');
      const want = s.webhookSecret ?? '';
      if (s.mode !== 'live' || s.delivery !== 'webhook' || !want || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
        return reply.status(403).send({ ok: false });
      }
      await this.handleUpdate(req.body as TelegramUpdate).catch((err: unknown) => this.d.log?.(`Telegram webhook: ${(err as Error).message}`));
      return { ok: true };
    });

    http.get('/telegram/settings', async (req) => {
      op(req);
      const s = await this.settings();
      const counts = (await db.query<{ status: string; n: number }>("select status, count(*)::int as n from telegram_messages where direction = 'out' and created_at > now() - interval '7 days' group by status")).rows;
      const lastError = (await db.query<{ error: string; created_at: Date }>("select error, created_at from telegram_messages where status = 'failed' order by id desc limit 1")).rows[0] ?? null;
      return {
        mode: s.mode, delivery: s.delivery, botUsername: s.botUsername, tokenStored: Boolean(s.token), webhookUrl: this.d.publicUrl ? `${this.d.publicUrl}/api/telegram/webhook` : null,
        outbox: Object.fromEntries(counts.map((c) => [c.status, c.n])), lastError,
      };
    });

    // Token faqat yoziladi. Saqlashdan oldin Telegram'da tekshiriladi (getMe) — noto'g'ri token saqlanmaydi.
    http.put('/telegram/settings', async (req) => {
      const me = op(req, 'admin');
      if (me.role !== 'admin') throw makeError(403, 'FORBIDDEN', 'Faqat administrator');
      const parsed = z.object({
        mode: z.enum(['demo', 'live']),
        botToken: z.string().trim().regex(/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/, 'Bot tokeni BotFather bergan ko\'rinishda bo\'lishi kerak').nullable().optional(),
        delivery: z.enum(['polling', 'webhook']).default('polling'),
      }).safeParse(req.body);
      if (!parsed.success) throw makeError(400, 'VALIDATION', `${parsed.error.issues[0]?.path.join('.') || 'so\'rov'}: ${parsed.error.issues[0]?.message}`);
      const b = parsed.data;
      const current = await this.settings();
      const token = b.botToken === undefined ? current.token : b.botToken;
      let username = b.botToken === undefined ? current.botUsername : null;
      if (b.mode === 'live' && !token) throw makeError(400, 'TELEGRAM_TOKEN_REQUIRED', 'Ishchi rejim uchun bot tokeni kerak');
      if (token && b.botToken) {
        try {
          username = (await this.api<{ username: string }>(token, 'getMe', {})).username;
        } catch (err) {
          throw makeError(422, 'TELEGRAM_TOKEN', err instanceof TelegramError ? `Token tekshirilmadi: ${err.message}` : 'Token tekshirilmadi');
        }
      }
      let secret = current.webhookSecret;
      if (b.mode === 'live' && token) {
        try {
          if (b.delivery === 'webhook') {
            if (!this.d.publicUrl?.startsWith('https://')) throw makeError(400, 'TELEGRAM_WEBHOOK_URL', 'Webhook uchun markazning HTTPS manzili (HUB_PUBLIC_URL) kerak. Hozircha «polling» ni tanlang');
            secret = randomToken(24).replace(/[^A-Za-z0-9_-]/g, '');
            await this.api(token, 'setWebhook', { url: `${this.d.publicUrl}/api/telegram/webhook`, secret_token: secret, allowed_updates: ['message', 'callback_query'] });
          } else {
            await this.api(token, 'deleteWebhook', {});
          }
        } catch (err) {
          if (err instanceof TelegramError) throw makeError(502, err.code, err.message);
          throw err;
        }
      }
      await db.tx(async (q) => {
        await q.query(
          `insert into telegram_settings (id, mode, bot_token_enc, bot_username, webhook_secret_enc, delivery, updated_by, updated_at)
           values (true, $1, $2, $3, $4, $5, $6, now())
           on conflict (id) do update set mode = excluded.mode, bot_token_enc = excluded.bot_token_enc, bot_username = excluded.bot_username,
             webhook_secret_enc = excluded.webhook_secret_enc, delivery = excluded.delivery, updated_by = excluded.updated_by, updated_at = now()`,
          [b.mode, token ? encryptSecret(token, this.d.secretsKey) : null, username, secret ? encryptSecret(secret, this.d.secretsKey) : null, b.delivery, me.id],
        );
        await audit(q, me.id, 'update', 'telegram_settings', null, { mode: b.mode, delivery: b.delivery, tokenChanged: b.botToken !== undefined });
      });
      this.kick();
      return { ok: true, botUsername: username };
    });

    /* ---- namoyish: xabarlar lentasi va tugma bosish */

    http.get('/telegram/messages', async (req) => {
      op(req);
      const { orderId, limit } = z.object({ orderId: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(200).default(60) }).parse(req.query);
      return {
        items: (await db.query(
          `select m.id, m.direction, m.chat_id::text as "chatId", m.kind, m.text, m.buttons, m.status, m.error, m.demo, m.order_id as "orderId",
                  m.telegram_message_id::text as "telegramMessageId", m.created_at as "createdAt", c.full_name as "contactName", d.name as "distributorName"
           from telegram_messages m
           left join distributor_contacts c on c.id = m.contact_id left join distributors d on d.id = c.distributor_id
           where m.kind <> 'edit' and ($1::uuid is null or m.order_id = $1) order by m.id desc limit $2`,
          [orderId ?? null, limit],
        )).rows,
      };
    });

    const demoOnly = async () => {
      if ((await this.settings()).mode !== 'demo') throw makeError(409, 'TELEGRAM_NOT_DEMO', 'Bu amal faqat namoyish rejimida');
    };

    // Namoyish: menejer tugmani bosgandek (shu xabar yuborilgan chat nomidan).
    http.post('/telegram/demo/press', async (req) => {
      op(req, 'support');
      await demoOnly();
      const b = z.object({ messageId: z.number().int(), data: z.string().max(64) }).parse(req.body);
      const m = (await db.query<{ chat_id: string; telegram_message_id: string; buttons: InlineButton[][] | null; full_name: string | null }>(
        `select m.chat_id::text, m.telegram_message_id::text, m.buttons, c.full_name from telegram_messages m left join distributor_contacts c on c.id = m.contact_id
         where m.id = $1 and m.direction = 'out'`, [b.messageId],
      )).rows[0];
      if (!m) throw makeError(404, 'NOT_FOUND', 'Xabar topilmadi');
      if (!(m.buttons ?? []).flat().some((x) => x.data === b.data)) throw makeError(409, 'TELEGRAM_STALE', 'Bu tugma endi yo\'q');
      const [first, ...rest] = (m.full_name ?? 'Namoyish menejer').split(' ');
      await this.handleUpdate({ update_id: 0, callback_query: { id: 'demo', from: { id: Number(m.chat_id), first_name: first, last_name: rest.join(' ') || undefined }, data: b.data, message: { message_id: Number(m.telegram_message_id), chat: { id: Number(m.chat_id) } } } });
      await this.processOutbox();
      return { ok: true };
    });

    // Namoyish: menejer xabarga javob yozgandek yoki /start havolasini ochgandek.
    http.post('/telegram/demo/message', async (req) => {
      op(req, 'support');
      await demoOnly();
      const b = z.object({ chatId: z.number().int().optional(), text: z.string().trim().min(1).max(1000), replyTo: z.number().int().optional(), name: z.string().trim().max(60).optional() }).parse(req.body);
      let chatId = b.chatId;
      let replyTo: number | undefined;
      if (b.replyTo !== undefined) {
        const m = (await db.query<{ chat_id: string; telegram_message_id: string }>("select chat_id::text, telegram_message_id::text from telegram_messages where id = $1 and direction = 'out'", [b.replyTo])).rows[0];
        if (!m) throw makeError(404, 'NOT_FOUND', 'Xabar topilmadi');
        chatId = Number(m.chat_id);
        replyTo = Number(m.telegram_message_id);
      }
      // Yangi namoyish chati: katta tasodifiy raqam (haqiqiy chatlar bilan to'qnashmaydi, namoyishda tashqariga hech narsa ketmaydi).
      chatId ??= 9_000_000_000 + Math.floor(Math.random() * 900_000_000);
      const [first, ...rest] = (b.name ?? 'Namoyish menejer').split(' ');
      await this.handleUpdate({ update_id: 0, message: { message_id: 0, chat: { id: chatId, type: 'private' }, from: { id: chatId, first_name: first, last_name: rest.join(' ') || undefined }, text: b.text, ...(replyTo !== undefined ? { reply_to_message: { message_id: replyTo } } : {}) } });
      await this.processOutbox();
      return { ok: true, chatId };
    });
  }
}
