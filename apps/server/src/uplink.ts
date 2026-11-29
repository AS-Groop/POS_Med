/**
 * Markaziy server bilan aloqa (tugun tomoni).
 *
 * Har bir siklda: (1) holat yuboriladi va joriy litsenziya olinadi; (2) o'zgargan ma'lumot nusxasi yuboriladi.
 * Aloqa bo'lmasa hech narsa to'xtamaydi: tugun mahalliy ishlayveradi, keyingi siklda davom etadi.
 * Tarmoq so'rovlari baza tranzaksiyasidan TASHQARIDA bajariladi.
 */
import { verifyLicense } from '@pos-med/domain/node';
import { type Db, json } from './db.ts';
import { type LicenseService, NODE_STATE_KEYS } from './license.ts';
import { decryptSecret, encryptSecret } from './security.ts';

export const NODE_VERSION = '0.1.0';
const PAGE = 500;
const MAX_PAGES_PER_TABLE = 10;

interface ReplicaTable {
  name: string;
  /** Qatorning yagona kaliti (matn). */
  pk: string;
  /** Yuboriladigan mazmun: maxfiy ustunlar olib tashlanadi. */
  data: string;
}

const plain = (name: string, pk = 't.id::text', extra = ''): ReplicaTable => ({ name, pk, data: `to_jsonb(t) - 'updated_xid'${extra}` });

/** Nusxasi yuboriladigan jadvallar. Parol xeshlari va tokenlar HECH QACHON yuborilmaydi. */
const TABLES: ReplicaTable[] = [
  plain('organizations'),
  plain('branches'),
  plain('locations'),
  plain('users', 't.id::text', ` - 'password_hash'`),
  plain('registers', 't.id::text', ` - 'token_hash' - 'activation_hash'`),
  plain('products'),
  plain('product_barcodes'),
  plain('partners'),
  // Hujjat qatorlari hujjat bilan birga yuboriladi: qoralama tahrirlanganda o'chirilgan qatorlar nusxada qolib ketmaydi.
  { name: 'documents', pk: 't.id::text', data: `to_jsonb(t) - 'updated_xid' || jsonb_build_object('lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no) from document_lines l where l.document_id = t.id), '[]'::jsonb))` },
  plain('batches'),
  plain('stock_balances', `t.location_id::text || ':' || t.batch_id::text`),
  plain('stock_movements'),
  plain('marking_codes', `t.org_id::text || ':' || t.identity`),
  plain('price_history'),
  plain('shifts'),
  plain('cash_operations'),
  { name: 'sales', pk: 't.id::text', data: `to_jsonb(t) - 'updated_xid' || jsonb_build_object('lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no) from sale_lines l where l.sale_id = t.id), '[]'::jsonb))` },
  plain('alerts'),
  plain('audit_log'),
];

type Cursor = Record<string, { xid: string; pk: string }>;

export interface UplinkOptions {
  db: Db;
  license: LicenseService;
  secretsKey: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  /** Ishchi rejim: markaziy server manzili faqat https:// (lokal 127.0.0.1/localhost bundan mustasno). */
  requireHttps?: boolean;
}

/** Markaziy server manzili xavfsizmi: https, yoki shu kompyuterning o'zi (sinov). */
export function hubUrlProblem(hubUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(hubUrl);
  } catch {
    return "Markaziy server manzili noto'g'ri";
  }
  if (url.protocol === 'https:') return null;
  if (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return null;
  return "Markaziy server manzili https:// bilan boshlanishi kerak: litsenziya va ma'lumot nusxasi internet orqali faqat shifrlangan kanalda yuboriladi";
}

export class Uplink {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private running: Promise<{ ok: boolean; error?: string; replicated: number }> | null = null;

  constructor(private readonly o: UplinkOptions) {
    this.fetchImpl = o.fetchImpl ?? fetch;
    this.now = o.now ?? (() => new Date());
  }

  private async post<T>(hubUrl: string, path: string, body: unknown, token?: string): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${hubUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Node ${token}` } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error('Markaziy serverga ulanib bo\'lmadi');
    }
    const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!response.ok) throw new Error(data.error?.message ?? `Markaziy server xatosi: HTTP ${response.status}`);
    return data as T;
  }

  /** Tugunni markaziy serverga ulaydi: bir martalik kod → doimiy token va birinchi litsenziya. */
  async enroll(hubUrl: string, code: string, tin: string): Promise<{ tenantName: string }> {
    const base = hubUrl.replace(/\/+$/, '');
    const problem = this.o.requireHttps ? hubUrlProblem(base) : null;
    if (problem) throw new Error(problem);
    const res = await this.post<{ token: string; nodeId: string; tenantName: string; licenseToken: string; publicKey: string }>(base, '/api/node/enroll', { code, tin, appVersion: NODE_VERSION });
    // QORALAMA: ochiq kalit birinchi ulanishda qabul qilinadi (trust-on-first-use). O'rnatuvchi paydo bo'lgach kalit dastur bilan birga beriladi.
    if (!verifyLicense(res.licenseToken, res.publicKey)) throw new Error('Markaziy server bergan litsenziya imzosi tekshiruvdan o\'tmadi');
    await this.o.license.set({
      [NODE_STATE_KEYS.hubUrl]: base,
      [NODE_STATE_KEYS.nodeId]: res.nodeId,
      [NODE_STATE_KEYS.tenantName]: res.tenantName,
      [NODE_STATE_KEYS.publicKey]: res.publicKey,
      [NODE_STATE_KEYS.licenseToken]: res.licenseToken,
      [NODE_STATE_KEYS.lastContactAt]: String(this.now().getTime()),
      [NODE_STATE_KEYS.lastError]: null,
      node_token_enc: encryptSecret(res.token, this.o.secretsKey),
      replica_cursor: '{}',
    });
    return { tenantName: res.tenantName };
  }

  /** Markaziy serverga yuboriladigan holat: shaxsiy va tijorat tafsilotlarisiz yig'ma ko'rsatkichlar. */
  async telemetry(replicaLag: number): Promise<Record<string, unknown>> {
    const one = async <T>(sql: string) => (await this.o.db.query<T>(sql)).rows[0]!;
    const orgs = (await this.o.db.query('select name, tin from organizations order by created_at')).rows;
    const counts = await one<Record<string, number>>(
      `select (select count(*)::int from branches where active) as branches, (select count(*)::int from registers where active) as registers,
              (select count(*)::int from users where active) as users, (select count(*)::int from products where active) as products,
              (select count(*)::int from documents where status = 'draft') as drafts`,
    );
    const registers = (await this.o.db.query(`select r.name, b.name as branch, r.last_seen_at as "lastSeenAt", r.app_version as "appVersion", r.activated_at is not null as activated from registers r join branches b on b.id = r.branch_id where r.active order by r.name`)).rows;
    const today = await one<Record<string, number>>(
      `select count(*) filter (where type = 'sale')::int as sales, coalesce(sum(case when type = 'sale' then total else -total end), 0)::bigint as total,
              count(*) filter (where type = 'refund')::int as refunds, count(*) filter (where fiscal_mode = 'test')::int as "nonFiscal",
              max(created_at) as "lastSaleAt"
       from sales where created_at >= (now() at time zone 'Asia/Tashkent')::date`,
    );
    const alerts = await one<Record<string, number>>(`select count(*)::int as open, count(*) filter (where severity = 'critical')::int as critical from alerts where resolved_at is null`);
    const stock = await one<Record<string, number>>(
      `select count(*) filter (where b.expiry_date < current_date and s.units > 0)::int as expired,
              count(*) filter (where b.expiry_date >= current_date and b.expiry_date <= current_date + 30 and s.units > 0)::int as expiring30,
              count(*) filter (where s.units < 0)::int as negative
       from stock_balances s join batches b on b.id = s.batch_id`,
    );
    const status = await this.o.license.status();
    return { version: NODE_VERSION, time: this.now().toISOString(), orgs, counts, registers, today, alerts, stock, replicaLag, licenseStage: status?.stage ?? null };
  }

  /** O'zgargan qatorlarni markaziy serverga yuboradi. Yuborilgan qatorlar sonini va qolgan (taxminiy) sonni qaytaradi. */
  private async replicate(hubUrl: string, token: string): Promise<{ sent: number; lag: number }> {
    const cursor = JSON.parse((await this.o.license.get('replica_cursor')) ?? '{}') as Cursor;
    let sent = 0;
    let lag = 0;
    for (const table of TABLES) {
      let at = cursor[table.name] ?? { xid: '0', pk: '' };
      for (let page = 0; page < MAX_PAGES_PER_TABLE; page += 1) {
        // Shu raqamdan kichik barcha tranzaksiyalar yakunlangan (kassa sinxronidagi bilan bir xil usul).
        // Har sahifadan oldin qayta olinadi: sikl davomida kelgan yozuvlar keyingi safar qayta yuborilmasin.
        const xmin = (await this.o.db.query<{ xmin: string }>('select pg_snapshot_xmin(pg_current_snapshot())::text as xmin')).rows[0]!.xmin;
        const rows = (
          await this.o.db.query<{ pk: string; data: Record<string, unknown>; xid: string }>(
            `select ${table.pk} as pk, ${table.data} as data, t.updated_xid::text as xid from ${table.name} t
             where (t.updated_xid, ${table.pk}) > ($1::xid8, $2::text) order by t.updated_xid, ${table.pk} limit ${PAGE}`,
            [at.xid, at.pk],
          )
        ).rows;
        if (rows.length > 0) {
          await this.post(hubUrl, '/api/node/replicate', { batches: [{ table: table.name, rows: rows.map((r) => ({ pk: r.pk, data: r.data })) }] }, token);
          sent += rows.length;
        }
        if (rows.length < PAGE) {
          // Jadval oxiriga yetildi: keyingi safar hali yakunlanmagan tranzaksiyalar chegarasidan boshlanadi.
          at = { xid: xmin, pk: '' };
          cursor[table.name] = at;
          break;
        }
        const last = rows.at(-1)!;
        at = { xid: last.xid, pk: last.pk };
        cursor[table.name] = at;
        if (page === MAX_PAGES_PER_TABLE - 1) lag += 1;
      }
      // Kursor har jadvaldan keyin saqlanadi: aloqa uzilsa, yuborilgani qayta yuborilmaydi.
      await this.o.license.set({ replica_cursor: json(cursor) });
    }
    return { sent, lag };
  }

  /** Bitta aloqa sikli. Xato tashlamaydi. */
  runOnce(): Promise<{ ok: boolean; error?: string; replicated: number }> {
    this.running ??= this.cycle().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async cycle(): Promise<{ ok: boolean; error?: string; replicated: number }> {
    const state = await this.o.license.state();
    const tokenEnc = await this.o.license.get('node_token_enc');
    if (!state.hubUrl || !tokenEnc || !state.publicKey) return { ok: false, error: 'Tugun markaziy serverga ulanmagan', replicated: 0 };
    try {
      const token = decryptSecret(tokenEnc, this.o.secretsKey);
      const lagBefore = Number((await this.o.license.get('replica_lag')) ?? 0);
      const beat = await this.post<{ licenseToken: string }>(state.hubUrl, '/api/node/heartbeat', { appVersion: NODE_VERSION, telemetry: await this.telemetry(lagBefore) }, token);
      // Faqat imzosi to'g'ri va shu tugunga berilgan litsenziya qabul qilinadi.
      const payload = verifyLicense(beat.licenseToken, state.publicKey);
      if (!payload || payload.nodeId !== state.nodeId) throw new Error('Markaziy server bergan litsenziya imzosi tekshiruvdan o\'tmadi');
      await this.o.license.set({ [NODE_STATE_KEYS.licenseToken]: beat.licenseToken, [NODE_STATE_KEYS.lastContactAt]: String(this.now().getTime()), [NODE_STATE_KEYS.lastError]: null });
      const { sent, lag } = await this.replicate(state.hubUrl, token);
      await this.o.license.set({ replica_lag: String(lag) });
      return { ok: true, replicated: sent };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Markaziy server bilan aloqa yo\'q';
      await this.o.license.set({ [NODE_STATE_KEYS.lastError]: message }).catch(() => undefined);
      return { ok: false, error: message, replicated: 0 };
    }
  }

  /** Fon sikli: darhol va keyin har `intervalMs` da. */
  start(intervalMs = 60_000): () => void {
    void this.runOnce();
    const timer = setInterval(() => void this.runOnce(), intervalMs);
    return () => clearInterval(timer);
  }
}
