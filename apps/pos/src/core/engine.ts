/**
 * Kassa yadrosi: barcha biznes-mantiq shu yerda, interfeysdan mustaqil.
 * Internet bo'lmaganda ham ishlaydi; server bilan almashinuv `sync()` orqali.
 */
import { randomUUID } from 'node:crypto';
import {
  type FiscalOutcome,
  type MarkingStatus,
  type OfflineState,
  type Payment,
  type PosAslCheckResponse,
  type PosEvent,
  type PosPushResult,
  type PosSale,
  type PosSaleLine,
  type Prescription,
  type ReceiptLineInput,
  type RegisterConfig,
  type SaleIssue,
  type SyncPullResponse,
  type Tiyin,
  DEFAULT_ASL_POLICY,
  OFFLINE_LOCK_MESSAGES_UZ,
  allocateFefo,
  can,
  checkSaleLine,
  cleanScan,
  computeReceipt,
  evaluateOffline,
  formatUnits,
  fiscalLabel,
  looksLikeMarkingCode,
  normalizeGtin,
  refundAmount,
  settlePayments,
  tryParseMarkingCode,
  vatIncluded,
  type DrugCatalogItem,
  normalizeSearch,
  type LoginGuardState,
  LOGIN_GUARD_EMPTY,
  PRODUCT_VERSION,
  clockOffset,
  clockOffsetNotice,
  loginFailed,
  loginLocked,
  registerSerial,
  resolveSecurityPolicy,
  type SaleCorrection,
  isValidTransactionId,
  paymentForm,
} from '@pos-med/domain';
import { verifyPassword } from '@pos-med/domain/node';
import { type FiscalLock, type FiscalModule, type FiscalModuleState, type FiscalReceiptRequest, type FiscalZReport, FiscalError, fiscalBindingLock, fiscalLock } from '@pos-med/fiscal';
import { type CardTerminal, type QrPaymentProvider, paymentConnections } from './payments.ts';
import { isLanHost } from './printing.ts';
import { Store } from './store.ts';

export const APP_VERSION = PRODUCT_VERSION;

export class PosError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export interface EngineOptions {
  store: Store;
  fiscal: FiscalModule;
  now?: () => Date;
  fetchImpl?: typeof fetch;
  /**
   * Bank kartasi terminali (PIN-pad) va QR to'lov provayderi — 943-son qaror, 2-ilova 6-band: "barcha bank kartalari va
   * QR-kodlar orqali to'lovni to'g'ridan-to'g'ri shu qurilma orqali qabul qilish". Haqiqiy drayverlar bank/UzQR hujjati
   * kelgach yoziladi (`payments.ts`); berilmasa kassir terminal chekidagi tranzaksiya raqamini qo'lda kiritadi.
   */
  cardTerminal?: CardTerminal;
  qrProvider?: QrPaymentProvider;
}

export interface CartLine {
  productId: string;
  /** Ko'rsatilmasa FEFO bo'yicha tanlanadi. */
  batchId?: string;
  units: number;
  discount?: Tiyin;
  markingCodes?: string[];
  prescription?: Prescription | null;
}

export interface Cart {
  lines: CartLine[];
  receiptDiscount?: Tiyin;
}

interface ProductRow {
  id: string; trade_name: string; inn: string | null; form: string | null; dosage: string | null; manufacturer: string | null;
  mxik_code: string | null; package_code: string | null; unit_name: string; pack_size: number; divisible: number;
  vat_rate_bp: number; rx: number; marked: number; controlled: string; storage: string; referent_price: number | null; active: number;
}
interface BatchRow {
  id: string; product_id: string; series: string; expiry_date: string; base_price: number | null; purchase_price: number;
  retail_price: number; blocked: number; received_at: string; available: number;
}
interface CashierRow { id: string; login: string; full_name: string; role: 'owner' | 'manager' | 'pharmacist' | 'storekeeper' | 'accountant' | 'viewer'; password_hash: string; active: number }

export interface QuotedLine {
  productId: string;
  productName: string;
  unitName: string;
  packSize: number;
  divisible: boolean;
  rx: boolean;
  marked: boolean;
  batchId: string;
  series: string;
  expiryDate: string;
  units: number;
  packPrice: Tiyin;
  vatRateBp: number;
  gross: Tiyin;
  discount: Tiyin;
  total: Tiyin;
  vat: Tiyin;
  markingCodes: string[];
  prescription: Prescription | null;
  issues: SaleIssue[];
  /** Savatdagi qaysi qatordan kelib chiqqan (FEFO bir qatorni bir nechta partiyaga bo'lishi mumkin). */
  cartIndex: number;
}

export interface Quote {
  lines: QuotedLine[];
  subtotal: Tiyin;
  discountTotal: Tiyin;
  total: Tiyin;
  vatTotal: Tiyin;
  blocking: boolean;
}

// Qidiruv normallashtirish qoidasi domen paketida (tugun ham shuni ishlatadi); eski import yo'li saqlanadi.
export { normalizeSearch };

const OFFLINE_LOCKS = new Set(['OFFLINE_LIMIT', 'CLOCK_ROLLBACK', 'NEVER_SYNCED']);

export class PosEngine {
  private readonly store: Store;
  private readonly fiscal: FiscalModule;
  private readonly now: () => Date;
  private readonly localNow: () => Date;
  private offsetMs = 0;
  private readonly fetchImpl: typeof fetch;
  private readonly cardTerminal: CardTerminal | null;
  private readonly qrProvider: QrPaymentProvider | null;
  private cashier: CashierRow | null = null;
  /** Kassirning oxirgi harakati (kassa vaqti, ms) — harakatsizlikda sessiya yopiladi. */
  private lastActivityAt = 0;
  /** Harakatsizlik sababli chiqarilgan kassir: interfeys kirish oynasi emas, qulf ekranini ko'rsatadi (savat saqlanadi). */
  private idleLocked: { login: string; fullName: string } | null = null;
  private connected = false;
  private tamper: string | null;
  private lastSyncError: string | null = null;
  private syncing: Promise<{ ok: boolean; pushed: number; error?: string }> | null = null;

  constructor(options: EngineOptions) {
    this.store = options.store;
    this.fiscal = options.fiscal;
    // Kassa vaqti = kompyuter soati + server bilan farq (talab: vaqtni operator serveridan olish). Farq har
    // muvaffaqiyatli sinxronda yangilanadi va imzo bilan saqlanadi (`clockOffset`, domain/security.ts).
    const clock = options.now ?? (() => new Date());
    this.localNow = clock;
    this.now = () => new Date(clock().getTime() + this.offsetMs);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.cardTerminal = options.cardTerminal ?? null;
    this.qrProvider = options.qrProvider ?? null;
    this.offsetMs = Number(this.store.getMeta('clock_offset') ?? 0) || 0;
    this.tamper = this.store.getMeta('tamper') ?? this.store.verifyIntegrity();
    if (this.tamper) this.markTampered(this.tamper);
  }

  /**
   * Bazaga tashqaridan o'zgartirish aniqlandi (talab: "ma'lumotlar bazasiga tashqi dasturlar orqali o'zgartirish
   * kiritilganda avtomatik bloklash"). Blok bazada qayd qilinadi va bir marta tugunga xabar yuboriladi.
   */
  private markTampered(reason: string): void {
    this.tamper = reason;
    this.store.setMeta('tamper', reason);
    if (!this.store.getMeta('tamper_reported')) {
      this.securityEvent('TAMPERED', `Lokal baza yaxlitligi buzilgan: ${reason}`);
      this.store.setMeta('tamper_reported', '1');
    }
  }

  /** Tezkor xavfsizlik tekshiruvi (imzoli sozlamalar va ma'lumotnoma muhri): sinxron va kirishda. */
  private checkSecurity(): void {
    if (this.tamper) return;
    const problem = this.store.securityProblem();
    if (problem) this.markTampered(problem);
  }

  /** Xavfsizlik hodisasi tugunga yuboriladi (u yerda ogohlantirish yaratiladi). Xato kassani to'xtatmaydi. */
  private securityEvent(code: string, message: string): void {
    try {
      this.enqueue({ kind: 'security', id: randomUUID(), at: this.isoNow(), code, message });
    } catch {
      // navbatga yozib bo'lmasa ham blok o'z kuchida qoladi
    }
  }

  /* ================================================================ holat */

  get config(): RegisterConfig | null {
    const raw = this.store.getMeta('config');
    return raw ? (JSON.parse(raw) as RegisterConfig) : null;
  }

  private requireConfig(): RegisterConfig {
    const config = this.config;
    if (!config) throw new PosError('NOT_ACTIVATED', 'Kassa faollashtirilmagan');
    return config;
  }

  /** Toshkent vaqti (UTC+05:00) bo'yicha ISO satr: chek rekvizitlari uchun. */
  private isoNow(): string {
    const local = new Date(this.now().getTime() + 5 * 3_600_000);
    return `${local.toISOString().slice(0, 19)}+05:00`;
  }
  private today(): string {
    return this.isoNow().slice(0, 10);
  }

  offlineState(): OfflineState {
    const config = this.config;
    const now = this.now().getTime();
    const high = Number(this.store.getMeta('high_water') ?? 0) || null;
    const lastOnline = Number(this.store.getMeta('last_online_at') ?? 0) || null;
    const state = evaluateOffline({ now, lastOnlineAt: lastOnline, connected: this.connected, highWaterMark: high }, config?.offline);
    if (high === null || now > high) this.store.setMeta('high_water', String(now));
    return state;
  }

  /** Sotuvga to'sqinlik qiladigan holat (bo'lsa). */
  lockReason(): { code: string; message: string } | null {
    // Avval imzoli sozlamalar o'qiladi (o'qishda imzo tekshiriladi), keyin aniqlangan buzilish hisobga olinadi.
    const config = this.config;
    const revoked = this.store.getMeta('revoked');
    // Bog'langan fiskal modul seriyasi ham imzoli: tashqaridan almashtirilsa sotuvdan OLDIN aniqlanadi.
    this.store.getMeta('fiscal_module');
    const offline = config ? this.offlineState() : null;
    if (!this.tamper) {
      const flagged = this.store.flaggedProblem();
      if (flagged) this.markTampered(flagged);
    }
    if (this.tamper) return { code: 'TAMPERED', message: `Lokal baza yaxlitligi buzilgan: ${this.tamper}. Kassa bloklandi, qo'llab-quvvatlash xizmatiga murojaat qiling.` };
    if (!config || !offline) return { code: 'NOT_ACTIVATED', message: 'Kassa faollashtirilmagan' };
    if (revoked) return { code: 'REGISTER_REVOKED', message: `Kassa tugunda o'chirilgan yoki qayta faollashtirilgan: ${revoked}. Kassani qayta faollashtirish uchun rahbarga murojaat qiling.` };
    if (offline.status === 'locked') return { code: offline.reason, message: OFFLINE_LOCK_MESSAGES_UZ[offline.reason] };
    // Obuna: kassa tugun bilan aloqasiz qolgan bo'lsa ham, sotuv to'xtaydigan vaqt kelganda o'zi to'xtaydi.
    // Soat orqaga surilishi yuqoridagi oflayn tekshiruvida ushlanadi.
    const license = config.license;
    if (license && (license.stage === 'suspended' || (license.salesBlockedAt !== null && this.now().getTime() >= Date.parse(license.salesBlockedAt)))) {
      return { code: 'SUBSCRIPTION', message: license.stage === 'suspended' ? license.message : 'Obuna muddati tugagan: sotuv to\'xtatilgan. Dorixona rahbariyatiga murojaat qiling.' };
    }
    return null;
  }

  async status() {
    const cashier = this.activeCashier();
    const fiscal: FiscalModuleState = await this.fiscal.state();
    const shift = this.currentShift();
    const config = this.config;
    return {
      appVersion: APP_VERSION,
      serverUrl: this.serverUrl,
      registerSerial: config ? registerSerial(config.registerId) : null,
      activated: Boolean(config),
      config: this.config,
      cashier: cashier ? { id: cashier.id, fullName: cashier.full_name, role: cashier.role } : null,
      idleLocked: this.idleLocked,
      shift,
      offline: this.offlineState(),
      lock: this.lockReason() ?? this.fiscalBlock(fiscal, config?.offline.limitHours),
      fiscalModuleSerial: this.store.getMeta('fiscal_module'),
      payments: paymentConnections(this.cardTerminal, this.qrProvider),
      clockNotice: clockOffsetNotice(this.offsetMs),
      loginLocked: loginLocked(this.loginGuard(), this.now().getTime()),
      license: this.config?.license ?? null,
      fiscal,
      pendingEvents: this.store.get<{ n: number }>("select count(*) as n from outbox where status = 'pending'")!.n,
      rejectedEvents: this.store.get<{ n: number }>("select count(*) as n from outbox where status = 'rejected'")!.n,
      lastSyncAt: this.store.getMeta('last_online_at') ? new Date(Number(this.store.getMeta('last_online_at'))).toISOString() : null,
      lastSyncError: this.lastSyncError,
      time: this.isoNow(),
    };
  }

  /**
   * Fiskal modul bo'yicha blok: modul yo'q/nosoz/xotira to'lgan/48 soat yubora olmayapti (`fiscalLock`) yoki kassaga
   * boshqa modul ulangan (`fiscalBindingLock` — bitta modul faqat bitta kassada, 943-son qaror 2-ilova 6-band).
   */
  private fiscalBlock(state: FiscalModuleState, limitHours?: number): FiscalLock | null {
    return fiscalLock(state, this.now().getTime(), limitHours) ?? fiscalBindingLock(state, this.store.getMeta('fiscal_module'));
  }

  /** Haqiqiy fiskal modul birinchi marta ishlaganda uning seriyasi kassaga bog'lanadi (imzoli sozlama). */
  private bindFiscalModule(state: FiscalModuleState): void {
    if (state.ready && state.mode === 'fiscal' && !this.store.getMeta('fiscal_module')) this.store.setMeta('fiscal_module', state.moduleSerial);
  }

  private async assertFiscalReady(config: RegisterConfig): Promise<void> {
    const state = await this.fiscal.state();
    const block = this.fiscalBlock(state, config.offline.limitHours);
    if (block) throw new PosError(block.code, block.message);
    this.bindFiscalModule(state);
  }

  /* ================================================================ faollashtirish va sinxron */

  async activate(serverUrl: string, code: string): Promise<void> {
    if (this.config) throw new PosError('ALREADY_ACTIVATED', 'Kassa allaqachon faollashtirilgan');
    const base = serverUrl.replace(/\/+$/, '');
    let response: Response;
    try {
      response = await this.fetchImpl(`${base}/pos/activate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, appVersion: APP_VERSION }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new PosError('NO_CONNECTION', 'Serverga ulanib bo\'lmadi. Manzil va internetni tekshiring');
    }
    const body = (await response.json().catch(() => ({}))) as { token?: string; error?: { message?: string } };
    if (!response.ok || !body.token) throw new PosError('ACTIVATION_FAILED', body.error?.message ?? 'Faollashtirish amalga oshmadi');
    this.store.setMeta('server_url', base);
    // QORALAMA: token lokal bazada ochiq saqlanadi; desktop qobig'ida OS kalit ombori (DPAPI) ga ko'chiriladi.
    this.store.setMeta('token', body.token);
    await this.sync();
    if (!this.config) throw new PosError('ACTIVATION_FAILED', this.lastSyncError ?? 'Birinchi sinxronlash amalga oshmadi');
  }

  /** Tugun manzili (kassirga ko'rsatish uchun); faollashtirilmagan bo'lsa null. */
  get serverUrl(): string | null {
    return this.config ? this.store.getMeta('server_url') : null;
  }

  /**
   * Tugun manzilini almashtiradi: tugun boshqa manzilga ko'chgan yoki kassa kabel o'rniga Wi-Fi orqali ulanadigan bo'lgan.
   * Kassa qayta faollashtirilmaydi — token, cheklar va chek raqamlari joyida qoladi.
   *
   * Yangi manzil O'SHA tugun ekani shu yerda tekshiriladi: mavjud token bilan sinxron o'tishi kerak (token faqat o'z tugunida
   * tanilgan). O'tmasa eski manzil qaytariladi. Token begona qurilmaga ketib qolmasligi uchun manzil faqat `https://` yoki
   * ichki tarmoqdagi `http://` bo'lishi mumkin — faollashtirishdagi kabi.
   */
  async changeServer(serverUrl: string): Promise<void> {
    this.requireCashier();
    this.requireConfig();
    const base = serverUrl.trim().replace(/\/+$/, '');
    let url: URL;
    try {
      url = new URL(base);
    } catch {
      throw new PosError('BAD_SERVER_URL', "Server manzili noto'g'ri. Namuna: http://192.168.1.10:3000");
    }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLanHost(url.hostname))) {
      throw new PosError('BAD_SERVER_URL', "Internetdagi server manzili https:// bilan boshlanishi kerak; http:// faqat ichki tarmoqdagi manzil uchun");
    }
    const previous = this.store.getMeta('server_url');
    if (!previous) throw new PosError('NOT_ACTIVATED', 'Kassa faollashtirilmagan');
    if (base === previous) return;
    await this.syncing; // ketayotgan sinxron eski manzil bilan tugasin
    this.store.setMeta('server_url', base);
    const result = await this.sync();
    if (!result.ok) {
      this.store.setMeta('server_url', previous);
      void this.sync();
      throw new PosError('SERVER_UNREACHABLE', `Yangi manzil bilan ulanib bo'lmadi (${result.error ?? 'javob yo\'q'}). Avvalgi manzil qoldirildi`);
    }
  }

  private async api<T>(method: string, path: string, body?: unknown, timeoutMs = 30_000): Promise<T> {
    const base = this.store.getMeta('server_url');
    const token = this.store.getMeta('token');
    if (!base || !token) throw new PosError('NOT_ACTIVATED', 'Kassa faollashtirilmagan');
    const response = await this.fetchImpl(`${base}${path}`, {
      method,
      headers: { authorization: `Register ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const error = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
      const message = error.error?.message ?? `Server xatosi: HTTP ${response.status}`;
      // Token bekor qilingan (kassa o'chirilgan yoki boshqa kompyuterda qayta faollashtirilgan): bu kassadan foydalanish
      // ruxsatsiz — sotuv to'xtatiladi (texnik talab: ruxsatsiz foydalanishda avtomatik bloklash).
      if (response.status === 401) this.store.setMeta('revoked', message);
      throw new PosError(response.status === 401 ? 'REGISTER_REVOKED' : 'SERVER_ERROR', message);
    }
    return (await response.json()) as T;
  }

  /** Navbatni yuboradi, so'ng serverdan yangilanishlarni oladi. Xato tashlamaydi: natijani qaytaradi. */
  sync(): Promise<{ ok: boolean; pushed: number; error?: string }> {
    // Bir vaqtda faqat bitta sinxron: taymer va chekdan keyingi chaqiruv ustma-ust tushmaydi.
    this.syncing ??= this.syncOnce().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async syncOnce(): Promise<{ ok: boolean; pushed: number; error?: string }> {
    let pushed = 0;
    try {
      this.checkSecurity();
      pushed = await this.pushOutbox();
      await this.pull();
      this.connected = true;
      this.lastSyncError = null;
      if (this.store.getMeta('revoked')) this.store.deleteMeta('revoked');
      this.store.setMeta('last_online_at', String(this.now().getTime()));
      // Soat bir marta xato oldinga surilgan bo'lsa, kassa abadiy bloklanib qolmasligi uchun
      // muvaffaqiyatli aloqadan keyin vaqt belgisi qayta o'rnatiladi.
      this.store.setMeta('high_water', String(this.now().getTime()));
      return { ok: true, pushed };
    } catch (err) {
      this.connected = false;
      this.lastSyncError = err instanceof PosError ? err.message : 'Server bilan aloqa yo\'q';
      return { ok: false, pushed, error: this.lastSyncError };
    }
  }

  private async pushOutbox(): Promise<number> {
    let sent = 0;
    for (;;) {
      const all = this.store.all<{ seq: number; event_id: string; payload: string; mac: string | null }>("select seq, event_id, payload, mac from outbox where status = 'pending' order by seq limit 50");
      // Imzosi mos kelmagan hodisa (navbatga tashqaridan yozilgan yoki o'zgartirilgan) yuborilmaydi va kassa bloklanadi.
      const forged = all.filter((r) => !this.store.outboxRowValid(r));
      for (const f of forged) {
        this.store.run("update outbox set status = 'rejected', last_error = ? where seq = ?", "imzo mos kelmadi (tashqaridan o'zgartirilgan)", f.seq);
        if (!this.tamper) this.markTampered(`Navbatdagi hodisa tashqaridan o'zgartirilgan (${f.event_id})`);
      }
      const rows = all.filter((r) => !forged.includes(r));
      if (rows.length === 0) {
        if (forged.length) continue;
        return sent;
      }
      const result = await this.api<PosPushResult>('POST', '/pos/push', { events: rows.map((r) => JSON.parse(r.payload) as PosEvent) });
      let progressed = false;
      this.store.tx(() => {
        for (const r of result.results) {
          if (r.status === 'accepted' || r.status === 'duplicate') {
            this.store.run("update outbox set status = 'sent', last_error = null where event_id = ?", r.id);
            this.store.run('update sales set synced = 1 where id = ?', r.id);
            progressed = true;
          } else if (r.status === 'rejected') {
            // Server hodisani to'liq holda ogohlantirishga yozib qo'ygan: qayta yuborilmaydi.
            this.store.run("update outbox set status = 'rejected', last_error = ? where event_id = ?", r.error ?? 'rad etildi', r.id);
            this.store.run('update sales set synced = 1 where id = ?', r.id);
            progressed = true;
          } else {
            this.store.run('update outbox set attempts = attempts + 1, last_error = ? where event_id = ?', r.error ?? 'qayta urinish', r.id);
          }
        }
      });
      sent += result.results.filter((r) => r.status === 'accepted').length;
      // Hech narsa siljimasa (server vaqtincha qabul qila olmayapti) — keyingi sinxronda davom etamiz.
      if (!progressed) throw new PosError('SERVER_ERROR', 'Server navbatni qabul qila olmadi, keyinroq qayta uriniladi');
    }
  }

  private async pull(): Promise<void> {
    const cursor = this.store.getMeta('cursor');
    const data = await this.api<SyncPullResponse>('GET', `/pos/sync?appVersion=${APP_VERSION}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    const b = (v: boolean) => (v ? 1 : 0);
    // Server vaqti bilan farq: shundan keyin kassaning barcha vaqtlari server vaqti bo'yicha.
    const offset = clockOffset(data.serverTime, this.localNow().getTime(), this.offsetMs);
    this.store.tx(() => {
      if (offset !== this.offsetMs) {
        // Soat tuzatilishi kassirning harakatsizligi emas: oxirgi harakat vaqti ham shunga suriladi.
        this.lastActivityAt += offset - this.offsetMs;
        this.offsetMs = offset;
        this.store.setMeta('clock_offset', String(offset));
      }
      this.store.setMeta('config', JSON.stringify(data.config));
      for (const p of data.products) {
        this.store.run(
          `insert into products (id, trade_name, inn, form, dosage, manufacturer, mxik_code, package_code, unit_name, pack_size, divisible,
                                 vat_rate_bp, rx, marked, controlled, storage, referent_price, active, search)
           values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           on conflict (id) do update set trade_name=excluded.trade_name, inn=excluded.inn, form=excluded.form, dosage=excluded.dosage,
             manufacturer=excluded.manufacturer, mxik_code=excluded.mxik_code, package_code=excluded.package_code, unit_name=excluded.unit_name,
             pack_size=excluded.pack_size, divisible=excluded.divisible, vat_rate_bp=excluded.vat_rate_bp, rx=excluded.rx, marked=excluded.marked,
             controlled=excluded.controlled, storage=excluded.storage, referent_price=excluded.referent_price, active=excluded.active, search=excluded.search`,
          p.id, p.tradeName, p.inn, p.form, p.dosage, p.manufacturer, p.mxikCode, p.packageCode, p.unitName, p.packSize, b(p.divisible),
          p.vatRateBp, b(p.rx), b(p.marked), p.controlled, p.storage, p.referentPrice, b(p.active), normalizeSearch(`${p.tradeName} ${p.inn ?? ''}`),
        );
      }
      for (const c of data.barcodes) {
        this.store.run('insert into barcodes (gtin, product_id, active) values (?,?,?) on conflict (gtin) do update set product_id=excluded.product_id, active=excluded.active', c.gtin, c.productId, b(c.active));
      }
      for (const t of data.batches) {
        this.store.run(
          `insert into batches (id, product_id, series, expiry_date, base_price, purchase_price, retail_price, blocked, received_at)
           values (?,?,?,?,?,?,?,?,?)
           on conflict (id) do update set series=excluded.series, expiry_date=excluded.expiry_date, base_price=excluded.base_price,
             purchase_price=excluded.purchase_price, retail_price=excluded.retail_price, blocked=excluded.blocked`,
          t.id, t.productId, t.series, t.expiryDate, t.basePrice, t.purchasePrice, t.retailPrice, b(t.blocked), String(t.receivedAt),
        );
      }
      for (const s of data.balances) this.store.run('update batches set server_units = ? where id = ?', s.units, s.batchId);
      if (data.annulledMxik) {
        this.store.run('delete from reg_annulled');
        for (const mxik of data.annulledMxik) this.store.run('insert or ignore into reg_annulled (mxik_code) values (?)', mxik);
      }
      if (data.elsewhere) {
        this.store.run('delete from stock_elsewhere');
        for (const e of data.elsewhere) this.store.run('insert into stock_elsewhere (product_id, location_name, units) values (?,?,?)', e.productId, e.locationName, e.units);
      }
      for (const m of data.markingCodes) {
        // Hali serverga yetib bormagan lokal sotuvda ishlatilgan kodni serverdagi eski holat bilan ustidan yozmaymiz.
        const local = this.store.get('select 1 from sale_line_codes c join sales s on s.id = c.sale_id where c.identity = ? and s.synced = 0 and s.state <> ?', m.identity, 'void');
        if (local) continue;
        this.store.run(
          'insert into marking_codes (identity, code, batch_id, status, units_left) values (?,?,?,?,?) on conflict (identity) do update set code=excluded.code, batch_id=excluded.batch_id, status=excluded.status, units_left=excluded.units_left',
          m.identity, m.code, m.batchId, m.status, m.unitsLeft,
        );
      }
      for (const u of data.cashiers) {
        this.store.run(
          'insert into cashiers (id, login, full_name, role, password_hash, active) values (?,?,?,?,?,?) on conflict (id) do update set login=excluded.login, full_name=excluded.full_name, role=excluded.role, password_hash=excluded.password_hash, active=excluded.active',
          u.id, u.login, u.fullName, u.role, u.passwordHash, b(u.active),
        );
      }
      this.store.setMeta('cursor', data.cursor);
      this.store.sealReferences();
    });
  }

  /* ================================================================ kassir va smena */

  private loginGuard(): LoginGuardState {
    const raw = this.store.getMeta('login_guard');
    return raw ? (JSON.parse(raw) as LoginGuardState) : LOGIN_GUARD_EMPTY;
  }

  /**
   * Kassir kirishi. Ketma-ket 5 ta xato urinishdan keyin kassada kirish 15 daqiqaga yopiladi va tugunga xabar ketadi
   * (texnik talab: ruxsatsiz foydalanishga urinishda avtomatik bloklash; parol kamida 6 belgi — tugunda tekshiriladi).
   */
  login(login: string, password: string): { id: string; fullName: string; role: string } {
    this.requireConfig();
    this.checkSecurity();
    if (this.tamper) throw new PosError('TAMPERED', this.lockReason()!.message);
    const now = this.now().getTime();
    const guard = this.loginGuard();
    const locked = loginLocked(guard, now);
    if (locked.locked) throw new PosError('LOGIN_LOCKED', `Juda ko'p xato urinish: kassaga kirish ${locked.minutesLeft} daqiqaga yopildi`);
    const row = this.store.get<CashierRow>('select * from cashiers where login = ?', login.trim().toLowerCase());
    if (!row || !row.active || !verifyPassword(password, row.password_hash)) {
      const next = loginFailed(guard, now);
      this.store.setMeta('login_guard', JSON.stringify(next.state));
      if (next.lockedNow) {
        this.securityEvent('LOGIN_LOCKED', `Kassada ketma-ket xato parol kiritildi (oxirgi login: "${login.trim().slice(0, 40)}"): kirish vaqtincha yopildi`);
        throw new PosError('LOGIN_LOCKED', "Juda ko'p xato urinish: kassaga kirish vaqtincha yopildi");
      }
      throw new PosError('INVALID_CREDENTIALS', 'Login yoki parol noto\'g\'ri');
    }
    if (guard.failures > 0 || guard.lockedUntil !== null) this.store.setMeta('login_guard', JSON.stringify(LOGIN_GUARD_EMPTY));
    if (!can(row.role, 'pos.sell')) throw new PosError('FORBIDDEN', 'Sizda kassada ishlash huquqi yo\'q');
    this.cashier = row;
    this.idleLocked = null;
    this.lastActivityAt = now;
    return { id: row.id, fullName: row.full_name, role: row.role };
  }

  logout(): void {
    this.cashier = null;
    this.idleLocked = null;
  }

  /**
   * Hozirgi kassir. Belgilangan muddat (tashkilot sozlamasi, 5–60 daqiqa) harakat bo'lmasa, sessiya shu yerda yopiladi:
   * taymerga emas, har bir murojaatga bog'langan — dastur "uxlab qolsa" ham muddat o'tgan sessiya bilan amal bajarilmaydi.
   * Smena va savat yopilmaydi.
   */
  private activeCashier(): CashierRow | null {
    if (!this.cashier) return null;
    const now = this.now().getTime();
    if (now < this.lastActivityAt) this.lastActivityAt = now;
    const limitMs = resolveSecurityPolicy(this.config?.security).cashierIdleMinutes * 60_000;
    if (now - this.lastActivityAt >= limitMs) {
      this.idleLocked = { login: this.cashier.login, fullName: this.cashier.full_name };
      this.cashier = null;
    }
    return this.cashier;
  }

  /** Kassir ekran bilan ishlayapti (klaviatura, sichqoncha, sensor). Yopilgan sessiyani tiriltirmaydi. */
  activity(): void {
    if (this.activeCashier()) this.lastActivityAt = this.now().getTime();
  }

  /** Kassir kirganmi; `false` — kirmagan yoki harakatsizlik sababli chiqarilgan. */
  hasCashier(): boolean {
    return this.activeCashier() !== null;
  }

  private requireCashier(): CashierRow {
    const cashier = this.activeCashier();
    if (!cashier) throw new PosError('UNAUTHENTICATED', this.idleLocked ? 'Kassa harakatsizlik sababli qulflangan: parolni qayta kiriting' : 'Kassir tizimga kirmagan');
    this.lastActivityAt = this.now().getTime();
    return cashier;
  }

  currentShift() {
    return (
      this.store.get<{ id: string; cashier_id: string; opened_at: string; opening_cash: number }>(
        'select id, cashier_id, opened_at, opening_cash from shifts where closed_at is null order by opened_at desc limit 1',
      ) ?? null
    );
  }

  private requireShift() {
    const shift = this.currentShift();
    if (!shift) throw new PosError('NO_SHIFT', 'Smena ochilmagan');
    return shift;
  }

  private assertUnlocked(): void {
    const lock = this.lockReason();
    if (lock) throw new PosError(OFFLINE_LOCKS.has(lock.code) ? 'LOCKED' : lock.code, lock.message);
  }

  private enqueue(event: PosEvent): void {
    const payload = JSON.stringify(event);
    this.store.run('insert into outbox (event_id, payload, mac) values (?, ?, ?)', event.id, payload, this.store.outboxMac(event.id, payload));
  }

  private journalRow(entity: 'shift' | 'cash', kind: string, id: string, at: string): void {
    const table = entity === 'shift' ? 'shifts' : 'cash_ops';
    this.store.appendJournal(kind, id, this.store.get(`select * from ${table} where id = ?`, id), at);
  }

  openShift(openingCash: Tiyin): { id: string } {
    const cashier = this.requireCashier();
    this.assertUnlocked();
    if (this.currentShift()) throw new PosError('SHIFT_OPEN', 'Smena allaqachon ochiq');
    if (!Number.isSafeInteger(openingCash) || openingCash < 0) throw new PosError('BAD_AMOUNT', 'Summa noto\'g\'ri');
    const id = randomUUID();
    const at = this.isoNow();
    this.store.tx(() => {
      this.store.run('insert into shifts (id, cashier_id, opened_at, opening_cash) values (?,?,?,?)', id, cashier.id, at, openingCash);
      this.journalRow('shift', 'shift:open', id, at);
      this.enqueue({ kind: 'shift_opened', id: randomUUID(), shiftId: id, cashierId: cashier.id, at, openingCash });
    });
    this.store.persistHead();
    return { id };
  }

  /** Smena bo'yicha yig'ma (X-hisobot): yopmasdan istalgan payt ko'riladi. */
  shiftReport(shiftId?: string) {
    const id = shiftId ?? this.currentShift()?.id;
    const shift = id ? this.store.get<{ id: string; cashier_id: string; opened_at: string; opening_cash: number; closed_at: string | null; counted_cash: number | null }>('select * from shifts where id = ?', id) : undefined;
    if (!shift) throw new PosError('NO_SHIFT', 'Smena topilmadi');
    const sales = this.store.all<{ type: string; payload: string }>("select type, payload from sales where shift_id = ? and state = 'done'", shift.id).map((r) => ({ type: r.type, sale: JSON.parse(r.payload) as PosSale }));
    const report = { saleCount: 0, saleTotal: 0, refundCount: 0, refundTotal: 0, cash: 0, card: 0, qr: 0, vat: 0, discount: 0, nonFiscalCount: 0 };
    let correctionCount = 0;
    for (const { type, sale } of sales) {
      if (sale.correction) correctionCount += 1;
      const sign = type === 'sale' ? 1 : -1;
      if (type === 'sale') {
        report.saleCount += 1;
        report.saleTotal += sale.total;
      } else {
        report.refundCount += 1;
        report.refundTotal += sale.total;
      }
      report.vat += sign * sale.vatTotal;
      report.discount += sign * sale.discountTotal;
      if (sale.fiscal.mode === 'test') report.nonFiscalCount += 1;
      for (const p of sale.payments) {
        const amount = p.method === 'cash' ? p.amount - sale.change : p.amount;
        report[p.method] += sign * amount;
      }
    }
    const ops = this.store.all<{ direction: string; amount: number }>('select direction, amount from cash_ops where shift_id = ?', shift.id);
    const cashIn = ops.filter((o) => o.direction === 'in').reduce((a, o) => a + o.amount, 0);
    const cashOut = ops.filter((o) => o.direction === 'out').reduce((a, o) => a + o.amount, 0);
    const expectedCash = shift.opening_cash + report.cash + cashIn - cashOut;
    return {
      shiftId: shift.id, openedAt: shift.opened_at, openingCash: shift.opening_cash, ...report, cashIn, cashOut, expectedCash,
      cashierName: this.cashierName(shift.cashier_id),
      closedAt: shift.closed_at,
      countedCash: shift.counted_cash,
      difference: shift.counted_cash === null ? null : shift.counted_cash - expectedCash,
      zReport: ((raw) => (raw ? (JSON.parse(raw) as FiscalZReport) : null))(this.store.get<{ payload: string }>('select payload from z_reports where shift_id = ?', shift.id)?.payload),
      correctionCount,
    };
  }

  private cashierName(id: string): string {
    return this.store.get<{ full_name: string }>('select full_name from cashiers where id = ?', id)?.full_name ?? '';
  }

  /** Smenalar tarixi (eng yangisi birinchi), har biri yig'ma hisobot bilan. */
  listShifts(limit = 30) {
    return this.store.all<{ id: string }>('select id from shifts order by opened_at desc limit ?', limit).map((s) => this.shiftReport(s.id));
  }

  /** Smenadagi naqd pul kiritish/chiqarish amallari (standart: joriy smena). */
  cashOps(shiftId?: string) {
    const id = shiftId ?? this.requireShift().id;
    return this.store
      .all<{ id: string; at: string; direction: 'in' | 'out'; amount: number; reason: string; cashier_id: string }>('select * from cash_ops where shift_id = ? order by at desc', id)
      .map((o) => ({ id: o.id, at: o.at, direction: o.direction, amount: o.amount, reason: o.reason, cashierName: this.cashierName(o.cashier_id) }));
  }

  /**
   * Smenani yopish + fiskal modulda Z-hisobot (943-son qaror, 2-ilova 11-band: Z-hisobot fiskal modul xotirasida
   * shakllanadi). Avval modul Z-hisobotni shakllantiradi; muvaffaqiyatsiz bo'lsa smena ochiq qoladi. Modul Z-hisobot
   * rekvizitlarini qaytarsa ular jurnal bilan saqlanadi. Sinov modulida Z-hisobot yo'q — faqat ichki hisobot.
   */
  async closeShiftWithZ(countedCash: Tiyin) {
    this.requireCashier();
    const shift = this.requireShift();
    this.assertCanClose(shift.id, countedCash);
    let z: FiscalZReport | void = undefined;
    if (this.fiscal.closeShift) {
      try {
        z = await this.fiscal.closeShift(shift.id, this.isoNow());
      } catch (err) {
        throw new PosError('FISCAL_Z_FAILED', `Z-hisobot fiskal modulda shakllanmadi: ${err instanceof Error ? err.message : String(err)}. Smena ochiq qoldi.`);
      }
    }
    const report = this.closeShift(countedCash, z ?? null);
    return report;
  }

  /** Smena ochish + fiskal modulga xabar (modul talab qilsa). Modul rad etsa smena ochilmaydi. */
  async openShiftWithFiscal(openingCash: Tiyin): Promise<{ id: string }> {
    this.requireCashier();
    this.assertUnlocked();
    if (this.currentShift()) throw new PosError('SHIFT_OPEN', 'Smena allaqachon ochiq');
    const result = this.openShift(openingCash);
    if (this.fiscal.openShift) {
      try {
        await this.fiscal.openShift(result.id, this.isoNow());
      } catch (err) {
        // Smena lokal ochildi, lekin modul uni qabul qilmadi: chek urishda modul holati baribir tekshiriladi.
        this.securityEvent('FISCAL_SHIFT', `Fiskal modul smenani ochmadi: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return result;
  }

  private assertCanClose(shiftId: string, countedCash: Tiyin): void {
    if (!Number.isSafeInteger(countedCash) || countedCash < 0) throw new PosError('BAD_AMOUNT', 'Summa noto\'g\'ri');
    if (this.store.get("select 1 from sales where shift_id = ? and state = 'pending'", shiftId)) throw new PosError('PENDING_SALE', 'Yakunlanmagan chek bor');
  }

  closeShift(countedCash: Tiyin, zReport: FiscalZReport | null = null) {
    const cashier = this.requireCashier();
    const shift = this.requireShift();
    this.assertCanClose(shift.id, countedCash);
    const report = this.shiftReport(shift.id);
    const at = this.isoNow();
    this.store.tx(() => {
      this.store.run('update shifts set closed_at = ?, counted_cash = ?, expected_cash = ? where id = ?', at, countedCash, report.expectedCash, shift.id);
      this.journalRow('shift', 'shift:close', shift.id, at);
      if (zReport) {
        const zid = randomUUID();
        this.store.run('insert into z_reports (id, shift_id, payload) values (?,?,?)', zid, shift.id, JSON.stringify(zReport));
        this.store.appendJournal('zreport:close', zid, this.store.get('select * from z_reports where id = ?', zid), at);
      }
      this.enqueue({ kind: 'shift_closed', id: randomUUID(), shiftId: shift.id, cashierId: cashier.id, at, countedCash, expectedCash: report.expectedCash });
    });
    this.store.persistHead();
    return this.shiftReport(shift.id);
  }

  cashOperation(direction: 'in' | 'out', amount: Tiyin, reason: string): void {
    const cashier = this.requireCashier();
    const shift = this.requireShift();
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new PosError('BAD_AMOUNT', 'Summa noto\'g\'ri');
    if (!reason.trim()) throw new PosError('REASON_REQUIRED', 'Sababni kiriting');
    if (direction === 'out' && amount > this.shiftReport(shift.id).expectedCash) throw new PosError('NOT_ENOUGH_CASH', 'Kassada buncha naqd pul yo\'q');
    const id = randomUUID();
    const at = this.isoNow();
    this.store.tx(() => {
      this.store.run('insert into cash_ops (id, shift_id, cashier_id, at, direction, amount, reason) values (?,?,?,?,?,?,?)', id, shift.id, cashier.id, at, direction, amount, reason.trim());
      this.journalRow('cash', 'cash:op', id, at);
      this.enqueue({ kind: 'cash_operation', id, shiftId: shift.id, cashierId: cashier.id, at, direction, amount, reason: reason.trim() });
    });
    this.store.persistHead();
  }

  /**
   * Defektura: xaridor so'radi, lekin dori yo'q. Pul hodisasi emas — faqat tugunga ma'lumot (buyurtma taklifi uchun), shuning
   * uchun smena ochiq bo'lishi shart emas va kassa bloklangan bo'lsa ham yoziladi (sotuvga ta'siri yo'q). Navbatga imzo bilan.
   */
  recordDefectura(input: { productId?: string | null; mxikCode?: string | null; name: string }): { id: string } {
    const cashier = this.requireCashier();
    const name = input.name.trim().slice(0, 300);
    if (!name) throw new PosError('NAME_REQUIRED', 'Dori nomini kiriting');
    const productId = input.productId && this.store.get('select 1 from products where id = ?', input.productId) ? input.productId : null;
    const id = randomUUID();
    this.store.tx(() => {
      this.enqueue({ kind: 'defectura', id, at: this.isoNow(), cashierId: cashier.id, productId, mxikCode: input.mxikCode && /^\d{17}$/.test(input.mxikCode) ? input.mxikCode : null, name });
    });
    this.store.persistHead();
    return { id };
  }

  /* ================================================================ qidiruv va skaner */

  private batchesOf(productId: string): BatchRow[] {
    // Mavjud qoldiq = serverdagi qoldiq − hali serverga yetib bormagan o'z sotuvlarimiz.
    return this.store.all<BatchRow>(
      `select b.*, b.server_units - coalesce((
         select sum(l.units) from sale_lines l join sales s on s.id = l.sale_id
         where l.batch_id = b.id and s.synced = 0 and s.state <> 'void' and s.type = 'sale'), 0) as available
       from batches b where b.product_id = ? order by b.expiry_date, b.received_at`,
      productId,
    );
  }

  private productView(p: ProductRow) {
    const today = this.today();
    const batches = this.batchesOf(p.id).map((b) => ({
      id: b.id, series: b.series, expiryDate: b.expiry_date, retailPrice: b.retail_price, available: b.available, blocked: Boolean(b.blocked), expired: b.expiry_date < today,
    }));
    const sellable = batches.filter((b) => !b.blocked && !b.expired && b.available > 0);
    return {
      elsewhere: this.elsewhereOf(p.id),
      id: p.id, tradeName: p.trade_name, inn: p.inn, form: p.form, dosage: p.dosage, manufacturer: p.manufacturer, unitName: p.unit_name,
      packSize: p.pack_size, divisible: Boolean(p.divisible), rx: Boolean(p.rx), marked: Boolean(p.marked), controlled: p.controlled,
      available: sellable.reduce((a, x) => a + x.available, 0),
      price: sellable[0]?.retailPrice ?? batches[0]?.retailPrice ?? null,
      batches,
    };
  }

  /** Tovarning savdo joyidan boshqa joylardagi qoldig'i (oxirgi sinxron holatida). */
  private elsewhereOf(productId: string): { locationName: string; units: number }[] {
    return this.store
      .all<{ location_name: string; units: number }>('select location_name, units from stock_elsewhere where product_id = ? order by location_name', productId)
      .map((r) => ({ locationName: r.location_name, units: r.units }));
  }

  /** "Zaxira omborda 2 qadoq" — kassirga tovar qayerda turganini aytadigan matn; boshqa joyda bo'lmasa bo'sh satr. */
  private elsewhereText(p: ProductRow): string {
    return this.elsewhereOf(p.id).map((e) => `«${e.locationName}»da ${formatUnits(e.units, p.pack_size, p.unit_name)}`).join(', ');
  }

  /** Nom, MNN yoki shtrix-kod bo'yicha qidiruv; lotin va kirill yozuvida. */
  search(query: string, limit = 30) {
    const q = normalizeSearch(query);
    if (!q) return [];
    const words = q.split(' ');
    const where = words.map(() => 'search like ?').join(' and ');
    const rows = this.store.all<ProductRow>(`select * from products where active = 1 and ${where} order by trade_name limit ?`, ...words.map((w) => `%${w}%`), limit);
    return rows.map((p) => this.productView(p));
  }

  /**
   * Kassir ekranidagi standart ro'yxat (qidiruv bo'sh paytda): sotuvga yaroqli qoldig'i bor tovarlar birinchi,
   * keyin nom bo'yicha. Sahifalab beriladi — katta katalogda hammasi birdan yuklanmaydi.
   */
  catalog(offset = 0, limit = 60) {
    const total = this.store.get<{ n: number }>('select count(*) as n from products where active = 1')!.n;
    const rows = this.store.all<ProductRow>(
      `select p.* from products p where p.active = 1
       order by exists(select 1 from batches b where b.product_id = p.id and b.blocked = 0 and b.expiry_date >= ? and b.server_units > 0) desc, p.trade_name
       limit ? offset ?`,
      this.today(), limit, offset,
    );
    return { total, items: rows.map((p) => this.productView(p)) };
  }

  /** Bir xil MNN li boshqa savdo nomlari (analoglar), narxi va qoldig'i bilan. */
  analogs(productId: string) {
    const p = this.store.get<ProductRow>('select * from products where id = ?', productId);
    if (!p?.inn) return [];
    return this.store
      .all<ProductRow>('select * from products where active = 1 and id <> ? and lower(inn) = lower(?) order by trade_name limit 30', productId, p.inn)
      .map((x) => this.productView(x))
      .filter((x) => x.available > 0);
  }

  /**
   * Skaner kiritmasi: DataMatrix (markirovka kodi) yoki oddiy shtrix-kod.
   * Markirovka kodida partiya koddan aniqlanadi, aks holda FEFO.
   */
  scan(input: string) {
    const text = cleanScan(input);
    if (looksLikeMarkingCode(text)) {
      const parsed = tryParseMarkingCode(text);
      if (!parsed) throw new PosError('BAD_CODE', 'Markirovka kodi o\'qilmadi, qayta skanerlang');
      const known = this.store.get<{ identity: string; code: string; batch_id: string; status: MarkingStatus; units_left: number }>('select * from marking_codes where identity = ?', parsed.identity);
      const productId = known
        ? this.store.get<{ product_id: string }>('select product_id from batches where id = ?', known.batch_id)?.product_id
        : this.store.get<{ product_id: string }>('select product_id from barcodes where gtin = ? and active = 1', parsed.gtin)?.product_id;
      const product = productId ? this.store.get<ProductRow>('select * from products where id = ?', productId) : undefined;
      if (!product) throw new PosError('UNKNOWN_PRODUCT', 'Bu kod bo\'yicha tovar topilmadi (kirim qilinmagan)');
      return {
        kind: 'marking' as const,
        product: this.productView(product),
        code: { raw: parsed.raw, identity: parsed.identity, status: known?.status ?? ('unknown' as MarkingStatus), unitsLeft: known?.units_left ?? 0, batchId: known?.batch_id ?? null, expiry: parsed.expiry ?? null },
      };
    }
    if (/^\d{8,14}$/.test(text)) {
      const row = this.store.get<{ product_id: string }>('select product_id from barcodes where gtin = ? and active = 1', normalizeGtin(text));
      const product = row ? this.store.get<ProductRow>('select * from products where id = ?', row.product_id) : undefined;
      if (!product) throw new PosError('UNKNOWN_PRODUCT', `Shtrix-kod ${text} bo'yicha tovar topilmadi. Boshqaruv panelida tovar kartochkasiga shu shtrix-kodni qo'shing va kassani sinxronlang`);
      return { kind: 'barcode' as const, product: this.productView(product), code: null };
    }
    throw new PosError('BAD_CODE', 'Kod tanilmadi');
  }

  /**
   * `scan()` + noma'lum shtrix-kod uchun izoh: tovar kassada topilmasa, tugundagi dorilar ma'lumotnomasidan
   * so'raladi va kassirga dori nomi bilan aniq xabar beriladi ("ma'lumotnomada bor, lekin kirim qilinmagan").
   * Bu faqat xabar matni: sotuv qoidalari o'zgarmaydi. Kutish qisqa; tugun javob bermasa oddiy xabar qoladi
   * (kassa internetga bog'liq emas).
   */
  async scanWithHint(input: string, timeoutMs = 1500): Promise<ReturnType<PosEngine['scan']>> {
    try {
      return this.scan(input);
    } catch (err) {
      if (!(err instanceof PosError) || err.code !== 'UNKNOWN_PRODUCT') throw err;
      const text = cleanScan(input);
      const gtin = looksLikeMarkingCode(text) ? tryParseMarkingCode(text)?.gtin : /^\d{8,14}$/.test(text) ? normalizeGtin(text) : undefined;
      if (!gtin) throw err;
      let item: DrugCatalogItem | null = null;
      try {
        item = (await this.api<{ item: DrugCatalogItem | null }>('GET', `/pos/drug-catalog?gtin=${gtin}`, undefined, timeoutMs)).item;
      } catch {
        throw err;
      }
      if (!item) throw err;
      const title = [item.name, item.form].filter(Boolean).join(', ');
      throw new PosError(
        'UNKNOWN_PRODUCT',
        `Bu dori ma'lumotnomada bor: ${title}${item.maker ? ` (${item.maker})` : ''}. Lekin dorixonada kirim qilinmagan yoki tovar kartochkasiga shu shtrix-kod qo'shilmagan — boshqaruv panelida kirim qiling va kassani sinxronlang`,
        { catalog: { mxikCode: item.mxikCode, name: item.name, gtin } },
      );
    }
  }

  /**
   * Qidiruvga qo'shimcha: tugundagi dorilar ma'lumotnomasidan shu so'z bo'yicha KARTOCHKASI YO'Q dorilar. Kassir dori
   * "umuman bormi" degan savolga javob oladi; ular sotilmaydi (kirim kerak). Kutish qisqa, aloqa bo'lmasa bo'sh ro'yxat.
   */
  async referenceSearch(query: string, limit = 15, timeoutMs = 1500): Promise<DrugCatalogItem[]> {
    const q = normalizeSearch(query);
    if (q.length < 2) return [];
    try {
      return (await this.api<{ items: DrugCatalogItem[] }>('GET', `/pos/drug-catalog/search?q=${encodeURIComponent(q)}&limit=${limit}`, undefined, timeoutMs)).items;
    } catch {
      return [];
    }
  }

  /* ================================================================ Asl Belgisi */

  /** Asl Belgisi qoidalari: eski tugun sozlamasida bo'lmasa standart qiymatlar. */
  aslPolicy() {
    const asl = this.config?.asl;
    return { ...DEFAULT_ASL_POLICY, ...asl, enabled: asl?.enabled ?? false };
  }

  /**
   * Kodlarni tugun orqali Asl Belgisida tekshiradi. Kutish qisqa (`saleTimeoutMs`): javob kelmasa yoki aloqa bo'lmasa
   * natija "noma'lum" va savat ichki tekshiruv bilan davom etadi — kassa internetga bog'liq emas.
   * Aniq javob (ok/salbiy) lokal `asl_checks` jadvaliga yoziladi; `quote()` shu jadvaldan o'qiydi.
   */
  async aslCheck(raws: string[]): Promise<{ enabled: boolean; results: { identity: string; verdict: 'ok' | 'negative' | 'unknown'; message: string }[]; error?: string }> {
    const policy = this.aslPolicy();
    const codes = [...new Set(raws.map(cleanScan))].filter((c) => tryParseMarkingCode(c));
    if (!policy.enabled || policy.sale === 'off' || codes.length === 0) return { enabled: false, results: [] };
    let response: PosAslCheckResponse;
    try {
      // Tarmoq va tugun ishlovi uchun ozgina zaxira vaqt.
      response = await this.api<PosAslCheckResponse>('POST', '/pos/asl-check', { codes }, policy.saleTimeoutMs + 1500);
    } catch {
      return { enabled: true, results: [], error: "Asl Belgisi tekshiruvi bajarilmadi (tugun bilan aloqa yo'q): ichki tekshiruv bilan davom etiladi" };
    }
    const at = this.isoNow();
    const results = response.results.map((r) => {
      const message = r.issues.filter((i) => i.severity === 'negative').map((i) => i.message).join('; ');
      if (r.verdict !== 'unknown') {
        this.store.run(
          'insert into asl_checks (identity, verdict, message, checked_at) values (?,?,?,?) on conflict (identity) do update set verdict=excluded.verdict, message=excluded.message, checked_at=excluded.checked_at',
          r.identity, r.verdict, message, r.checkedAt ?? at,
        );
      }
      return { identity: r.identity, verdict: r.verdict, message };
    });
    return { enabled: response.enabled, results, ...(response.error ? { error: response.error } : {}) };
  }

  /* ================================================================ savat hisobi */

  quote(cart: Cart): Quote {
    const config = this.requireConfig();
    const today = this.today();
    if (cart.lines.length === 0) throw new PosError('EMPTY', 'Savat bo\'sh');

    const drafts: (Omit<QuotedLine, 'gross' | 'discount' | 'total' | 'vat'> & { ownDiscount: Tiyin; check: { product: ProductRow; batch: BatchRow } })[] = [];
    const usedCodes = new Set<string>();

    cart.lines.forEach((line, cartIndex) => {
      const product = this.store.get<ProductRow>('select * from products where id = ?', line.productId);
      if (!product) throw new PosError('UNKNOWN_PRODUCT', 'Tovar topilmadi');
      if (!Number.isSafeInteger(line.units) || line.units <= 0) throw new PosError('BAD_QTY', `${product.trade_name}: miqdor noto'g'ri`);
      const batches = this.batchesOf(product.id);
      const codes = [...new Set((line.markingCodes ?? []).map(cleanScan))];

      // Partiyani aniqlash: ochiq ko'rsatilgan → skanerlangan kod partiyasi → FEFO.
      let parts: { batch: BatchRow; units: number }[];
      const codeBatch = codes.map((c) => tryParseMarkingCode(c)).map((p) => (p ? this.store.get<{ batch_id: string }>('select batch_id from marking_codes where identity = ?', p.identity)?.batch_id : undefined)).find(Boolean);
      const fixedId = line.batchId ?? codeBatch;
      if (fixedId) {
        const batch = batches.find((x) => x.id === fixedId);
        if (!batch) throw new PosError('UNKNOWN_BATCH', `${product.trade_name}: partiya topilmadi`);
        parts = [{ batch, units: line.units }];
      } else {
        const result = allocateFefo(batches.map((x) => ({ batchId: x.id, expiryDate: x.expiry_date, units: x.available, blocked: Boolean(x.blocked), receivedAt: x.received_at })), line.units, today);
        if (result.allocations.length === 0 || result.shortage > 0) {
          // Sotuvga yaroqli qoldiq yetmasa, sababini aniq ko'rsatish uchun eng mos partiyaga bog'laymiz.
          const fallback = batches.find((x) => x.available > 0) ?? batches[0];
          if (!fallback) {
            const where = this.elsewhereText(product);
            throw new PosError(
              'NO_STOCK',
              where
                ? `${product.trade_name}: savdo zalida yo'q, lekin ${where} bor. Kassa faqat savdo zalidan sotadi — boshqaruv panelida «Ko'chirish» orqali savdo zaliga o'tkazing va kassani sinxronlang`
                : `${product.trade_name}: qoldiq yo'q`,
            );
          }
          parts = [{ batch: fallback, units: line.units }];
        } else {
          parts = result.allocations.map((a) => ({ batch: batches.find((x) => x.id === a.batchId)!, units: a.units }));
        }
      }

      let discountLeft = line.discount ?? 0;
      parts.forEach(({ batch, units }, partIndex) => {
        // Qator bo'lingan bo'lsa chegirma va kodlar birinchi bo'lakka biriktiriladi.
        const ownDiscount = partIndex === 0 ? discountLeft : 0;
        discountLeft -= ownDiscount;
        const lineCodes = partIndex === 0 ? codes : [];
        let duplicateInLine = false;
        const codeStates = lineCodes.map((raw) => {
          const parsed = tryParseMarkingCode(raw);
          const row = parsed ? this.store.get<{ status: MarkingStatus; units_left: number; batch_id: string }>('select status, units_left, batch_id from marking_codes where identity = ?', parsed.identity) : undefined;
          const duplicate = parsed ? usedCodes.has(parsed.identity) : false;
          if (parsed) usedCodes.add(parsed.identity);
          const wrongBatch = row && row.batch_id !== batch.id;
          const asl = parsed ? this.store.get<{ verdict: 'ok' | 'negative'; message: string }>('select verdict, message from asl_checks where identity = ?', parsed.identity) : undefined;
          if (duplicate) duplicateInLine = true;
          return { code: raw, status: !parsed || !row || wrongBatch ? ('unknown' as MarkingStatus) : duplicate ? ('sold' as MarkingStatus) : row.status, unitsLeft: row && !wrongBatch ? row.units_left : 0, expiry: parsed?.expiry ?? null, ...(asl ? { asl } : {}) };
        });
        const input: ReceiptLineInput = { productId: product.id, batchId: batch.id, units, packSize: product.pack_size, packPrice: batch.retail_price, vatRateBp: product.vat_rate_bp, discount: ownDiscount, markingCodes: lineCodes, prescription: line.prescription ?? null };
        const issues = checkSaleLine(
          {
            line: input,
            product: {
              rx: Boolean(product.rx), marked: Boolean(product.marked), divisible: Boolean(product.divisible), packSize: product.pack_size,
              regAnnulled: Boolean(product.mxik_code && this.store.get('select 1 from reg_annulled where mxik_code = ?', product.mxik_code)),
              mxikCode: product.mxik_code, packageCode: product.package_code, barcode: this.barcodeOf(product.id),
            },
            batch: { expiryDate: batch.expiry_date, blocked: Boolean(batch.blocked), unitsAvailable: batch.available, price: { rx: Boolean(product.rx), basePrice: batch.base_price, purchasePrice: batch.purchase_price, vatRateBp: product.vat_rate_bp, referentPrice: product.referent_price } },
            codes: codeStates,
            todayIso: today,
            aslMode: this.aslPolicy().enabled ? this.aslPolicy().sale : 'off',
          },
          config.salePolicy,
          config.pricing,
        );
        // Bitta chekda ikkita bir xil markirovka kodi bo'lmasligi (943-son qaror, 2-ilova 6-band) — boshqa qatorda ham.
        if (duplicateInLine) issues.unshift({ code: 'MARKING_DUPLICATE', blocking: true, message: 'Bu markirovka kodi chekda allaqachon bor: bitta qadoq kodi chekda ikki marta bo\'lmaydi' });
        drafts.push({
          productId: product.id, productName: product.trade_name, unitName: product.unit_name, packSize: product.pack_size, divisible: Boolean(product.divisible), rx: Boolean(product.rx), marked: Boolean(product.marked),
          batchId: batch.id, series: batch.series, expiryDate: batch.expiry_date, units, packPrice: batch.retail_price, vatRateBp: product.vat_rate_bp,
          markingCodes: lineCodes, prescription: line.prescription ?? null, issues, cartIndex, ownDiscount, check: { product, batch },
        });
      });
    });

    // Chegirma huquqi: kassirga ruxsat berilmagan bo'lsa har qanday chegirma to'siq.
    const hasDiscount = (cart.receiptDiscount ?? 0) > 0 || drafts.some((d) => d.ownDiscount > 0);
    const totals = computeReceipt(drafts.map((d) => ({ productId: d.productId, batchId: d.batchId, units: d.units, packSize: d.packSize, packPrice: d.packPrice, vatRateBp: d.vatRateBp, discount: d.ownDiscount })), cart.receiptDiscount ?? 0);
    const lines: QuotedLine[] = drafts.map(({ ownDiscount: _own, check: _check, ...d }, i) => {
      const t = totals.lines[i]!;
      const issues = [...d.issues];
      if (hasDiscount && this.cashier && !can(this.cashier.role, 'pos.discount')) issues.push({ code: 'DISCOUNT_OVER_LIMIT', blocking: true, message: 'Chegirma berish huquqingiz yo\'q' });
      // Chek chegirmasi ulushi bilan birga ham chegaradan oshmasligi kerak.
      if (t.discount * 10_000 > t.gross * config.salePolicy.maxDiscountBp && !issues.some((x) => x.code === 'DISCOUNT_OVER_LIMIT')) {
        issues.push({ code: 'DISCOUNT_OVER_LIMIT', blocking: true, message: `Chegirma ${config.salePolicy.maxDiscountBp / 100}% dan oshmasligi kerak` });
      }
      return { ...d, ...t, issues };
    });
    return { lines, subtotal: totals.subtotal, discountTotal: totals.discountTotal, total: totals.total, vatTotal: totals.vatTotal, blocking: lines.some((l) => l.issues.some((x) => x.blocking)) };
  }

  /* ================================================================ sotuv */

  private nextNumber(): number {
    const next = Number(this.store.getMeta('last_number') ?? 0) + 1;
    this.store.setMeta('last_number', String(next));
    return next;
  }

  private fiscalRequest(sale: PosSale, config: RegisterConfig, cashier: { id: string; full_name: string }, refundOf?: FiscalReceiptRequest['refundOf']): FiscalReceiptRequest {
    return {
      idempotencyKey: sale.id,
      type: sale.type,
      number: sale.number,
      issuedAt: sale.createdAt,
      seller: { name: config.orgName, tin: config.orgTin, address: config.branchAddress, vatPayer: config.vatPayer },
      cashier: { id: cashier.id, fullName: cashier.full_name },
      register: { serial: registerSerial(config.registerId), appVersion: APP_VERSION },
      items: sale.lines.map((l) => {
        const p = this.store.get<ProductRow>('select * from products where id = ?', l.productId)!;
        const barcode = this.barcodeOf(l.productId);
        return { name: p.trade_name, mxikCode: p.mxik_code ?? '', packageCode: p.package_code ?? '', barcode, rx: Boolean(p.rx), prescriptionId: l.prescription?.number ?? null, markingCodes: l.markingCodes, markingLabels: l.markingCodes.map(fiscalLabel).filter((x): x is string => x !== null), unitName: p.unit_name, units: l.units, packSize: l.packSize, packPrice: l.packPrice, discount: l.discount, total: l.total, vatRateBp: l.vatRateBp, vat: l.vat };
      }),
      // Fiskal chekda to'lov = chek summasi: qaytim naqd to'lovdan ayiriladi.
      payments: sale.payments.map((p) => ({ ...p, amount: p.method === 'cash' ? p.amount - sale.change : p.amount })).filter((p) => p.amount > 0),
      paymentForm: paymentForm(sale.payments.map((p) => ({ ...p, amount: p.method === 'cash' ? p.amount - sale.change : p.amount }))),
      total: sale.total,
      vatTotal: sale.vatTotal,
      ...(refundOf ? { refundOf } : {}),
      ...(sale.correction ? { correction: sale.correction } : {}),
    };
  }

  /** Tovarning chekka chiqadigan shtrix-kodi (faol, birinchisi). */
  private barcodeOf(productId: string): string | null {
    return this.store.get<{ gtin: string }>('select gtin from barcodes where product_id = ? and active = 1 order by gtin limit 1', productId)?.gtin ?? null;
  }

  private writePending(sale: PosSale, codeUse: { lineId: string; identity: string; units: number; raw: string }[]): void {
    this.store.tx(() => {
      this.store.run('insert into sales (id, number, type, shift_id, cashier_id, created_at, total, state, payload, original_sale_id) values (?,?,?,?,?,?,?,?,?,?)', sale.id, sale.number, sale.type, sale.shiftId, sale.cashierId, sale.createdAt, sale.total, 'pending', JSON.stringify(sale), sale.originalSaleId);
      for (const l of sale.lines) this.store.run('insert into sale_lines (id, sale_id, product_id, batch_id, units, total, original_line_id) values (?,?,?,?,?,?,?)', l.id, sale.id, l.productId, l.batchId, l.units, l.total, l.originalLineId);
      for (const c of codeUse) {
        this.store.run('insert into sale_line_codes (sale_id, line_id, identity, units) values (?,?,?,?)', sale.id, c.lineId, c.identity, c.units);
        if (sale.type === 'sale') {
          this.store.run(
            `insert into marking_codes (identity, code, batch_id, status, units_left) values (?, ?, ?, 'sold', 0)
             on conflict (identity) do update set units_left = units_left - ?, status = case when units_left - ? <= 0 then 'sold' else 'opened' end`,
            c.identity, c.raw, sale.lines.find((l) => l.id === c.lineId)!.batchId, c.units, c.units,
          );
        } else {
          this.store.run("update marking_codes set status = 'returned', units_left = units_left + ? where identity = ?", c.units, c.identity);
        }
      }
      this.store.appendJournal('sale:pending', sale.id, { state: 'pending', payload: sale }, sale.createdAt);
    });
    this.store.persistHead();
  }

  private revertCodes(sale: PosSale): void {
    for (const c of this.store.all<{ identity: string; units: number }>('select identity, units from sale_line_codes where sale_id = ?', sale.id)) {
      if (sale.type === 'sale') this.store.run("update marking_codes set units_left = units_left + ?, status = case when status = 'sold' and units_left + ? > 0 then 'in_stock' else status end where identity = ?", c.units, c.units, c.identity);
      else this.store.run("update marking_codes set units_left = max(units_left - ?, 0), status = 'sold' where identity = ?", c.units, c.identity);
    }
  }

  /** Fiskal modul javobiga ko'ra kutilayotgan chekni yakunlaydi yoki bekor qiladi. */
  private async finalize(sale: PosSale, request: FiscalReceiptRequest): Promise<PosSale> {
    let outcome: FiscalOutcome;
    try {
      outcome = await this.fiscal.registerReceipt(request);
    } catch (err) {
      if (!(err instanceof FiscalError)) throw err; // noaniq holat: chek "pending" qoladi, keyin qayta uriniladi
      this.store.tx(() => {
        this.revertCodes(sale);
        this.store.run("update sales set state = 'void', synced = 1 where id = ?", sale.id);
        this.store.appendJournal('sale:void', sale.id, { state: 'void', payload: sale }, this.isoNow());
      });
      this.store.persistHead();
      throw new PosError('FISCAL_FAILED', `Chek urilmadi: ${err.message}`);
    }
    const done: PosSale = { ...sale, fiscal: outcome };
    this.store.tx(() => {
      this.store.run("update sales set state = 'done', payload = ? where id = ?", JSON.stringify(done), sale.id);
      this.store.appendJournal('sale:done', sale.id, { state: 'done', payload: done }, this.isoNow());
      this.enqueue({ kind: 'sale', id: sale.id, sale: done });
    });
    this.store.persistHead();
    return done;
  }

  /**
   * Savatni chekka aylantiradi: tekshiruv → fiskal modul → lokal yozuv → server navbati.
   * `correction` berilsa — tuzatuvchi chek (943-son qaror, 1-ilova 38¹-band; masalan, kvitansiya daftari bo'yicha
   * kassasiz qilingan savdoni kassaga kiritish — 33-band). Tuzatuvchi chek ham barcha sotuv tekshiruvlaridan o'tadi.
   */
  async checkout(cart: Cart, payments: Payment[], options: { correction?: SaleCorrection | null } = {}): Promise<PosSale> {
    const cashier = this.requireCashier();
    const config = this.requireConfig();
    this.assertUnlocked();
    const shift = this.requireShift();
    const correction = options.correction ? this.validateCorrection(options.correction, cashier) : null;
    await this.assertFiscalReady(config);

    const quote = this.quote(cart);
    const blocking = quote.lines.flatMap((l) => l.issues.filter((i) => i.blocking).map((i) => `${l.productName}: ${i.message}`));
    if (blocking.length) throw new PosError('SALE_BLOCKED', blocking[0]!, { issues: blocking });
    const settlement = settlePayments(quote.total, payments);

    const saleId = randomUUID();
    const codeUse: { lineId: string; identity: string; units: number; raw: string }[] = [];
    const lines: PosSaleLine[] = quote.lines.map((l) => {
      const id = randomUUID();
      let left = l.units;
      for (const raw of l.markingCodes) {
        const parsed = tryParseMarkingCode(raw);
        if (!parsed || left <= 0) continue;
        const row = this.store.get<{ units_left: number }>('select units_left from marking_codes where identity = ?', parsed.identity);
        const take = Math.min(left, row?.units_left ?? l.packSize);
        if (take <= 0) continue;
        codeUse.push({ lineId: id, identity: parsed.identity, units: take, raw: parsed.raw });
        left -= take;
      }
      return { id, productId: l.productId, batchId: l.batchId, units: l.units, packSize: l.packSize, packPrice: l.packPrice, vatRateBp: l.vatRateBp, gross: l.gross, discount: l.discount, total: l.total, vat: l.vat, markingCodes: l.markingCodes, prescription: l.prescription, originalLineId: null };
    });

    const sale: PosSale = {
      id: saleId, type: 'sale', shiftId: shift.id, cashierId: cashier.id, number: 0, createdAt: this.isoNow(), lines, payments,
      subtotal: quote.subtotal, discountTotal: quote.discountTotal, total: quote.total, vatTotal: quote.vatTotal, change: settlement.change,
      originalSaleId: null, fiscal: { mode: 'test', status: 'not_fiscal', notice: '' }, offline: this.offlineState().status !== 'online',
      ...(correction ? { correction } : {}),
    };
    this.store.tx(() => {
      sale.number = this.nextNumber();
    });
    this.writePending(sale, codeUse);
    return this.finalize(sale, this.fiscalRequest(sale, config, cashier));
  }

  private validateCorrection(c: SaleCorrection, cashier: CashierRow): SaleCorrection {
    // Tuzatuvchi chek — mas'uliyatli amal: qaytarish huquqi bor xodim (farmatsevt, mudir, rahbar) uradi.
    if (!can(cashier.role, 'pos.refund')) throw new PosError('FORBIDDEN', 'Tuzatuvchi chek urish huquqingiz yo\'q');
    if (c.reason !== 'no_register' && c.reason !== 'violation') throw new PosError('BAD_CORRECTION', 'Tuzatish sababi noto\'g\'ri');
    const basis = (c.basis ?? '').trim();
    if (basis.length < 3 || basis.length > 200) throw new PosError('BAD_CORRECTION', 'Tuzatuvchi chek asosini kiriting (masalan, kvitansiya daftari va kvitansiya raqami)');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.settledOn) || !Number.isFinite(Date.parse(c.settledOn))) throw new PosError('BAD_CORRECTION', 'Asl hisob-kitob sanasini kiriting');
    if (c.settledOn > this.today()) throw new PosError('BAD_CORRECTION', 'Asl hisob-kitob sanasi kelajakda bo\'lishi mumkin emas');
    return { reason: c.reason, basis, settledOn: c.settledOn };
  }

  /** Dastur kutilmaganda to'xtagan bo'lsa, yakunlanmagan cheklarni fiskal modul orqali tugatadi. */
  async recoverPending(): Promise<number> {
    const config = this.config;
    if (!config) return 0;
    const rows = this.store.all<{ payload: string; cashier_id: string }>("select payload, cashier_id from sales where state = 'pending' order by number");
    let recovered = 0;
    for (const row of rows) {
      const sale = JSON.parse(row.payload) as PosSale;
      const cashier = this.store.get<CashierRow>('select * from cashiers where id = ?', row.cashier_id);
      if (!cashier) continue;
      try {
        await this.finalize(sale, this.fiscalRequest(sale, config, cashier, this.refundOf(sale)));
        recovered += 1;
      } catch {
        // bekor qilingan yoki hali noaniq: keyingi ishga tushishda yana uriniladi
      }
    }
    return recovered;
  }

  private refundOf(sale: PosSale): FiscalReceiptRequest['refundOf'] | undefined {
    if (sale.type !== 'refund' || !sale.originalSaleId) return undefined;
    const original = this.getSale(sale.originalSaleId);
    return original.fiscal.mode === 'fiscal'
      ? { fiscalSign: original.fiscal.fiscalSign, receiptSeq: original.fiscal.receiptSeq, issuedAt: original.createdAt }
      : { fiscalSign: 'TEST', receiptSeq: String(original.number), issuedAt: original.createdAt };
  }

  /* ================================================================ qaytarish */

  getSale(id: string): PosSale {
    const row = this.store.get<{ payload: string; state: string }>('select payload, state from sales where id = ?', id);
    if (!row || row.state !== 'done') throw new PosError('SALE_NOT_FOUND', 'Chek topilmadi');
    return JSON.parse(row.payload) as PosSale;
  }

  findSaleByNumber(number: number): PosSale {
    const row = this.store.get<{ id: string }>("select id from sales where number = ? and state = 'done'", number);
    if (!row) throw new PosError('SALE_NOT_FOUND', 'Bu raqamli chek shu kassada topilmadi');
    return this.getSale(row.id);
  }

  recentSales(limit = 50) {
    return this.store
      .all<{ payload: string; synced: number }>("select payload, synced from sales where state = 'done' order by number desc limit ?", limit)
      .map((r) => ({ ...(JSON.parse(r.payload) as PosSale), synced: Boolean(r.synced) }));
  }

  /**
   * Cheklar jurnali: shu kassada urilgan cheklar (eng yangisi birinchi).
   * `scope: 'shift'` — faqat joriy smena; `number` — aniq chek raqami.
   */
  listSales(filter: { scope?: 'shift' | 'all'; type?: 'sale' | 'refund'; number?: number; limit?: number; offset?: number } = {}) {
    const where = ["state = 'done'"];
    const params: (string | number)[] = [];
    if (filter.scope === 'shift') {
      where.push('shift_id = ?');
      params.push(this.requireShift().id);
    }
    if (filter.type) {
      where.push('type = ?');
      params.push(filter.type);
    }
    if (filter.number !== undefined) {
      where.push('number = ?');
      params.push(filter.number);
    }
    const sql = where.join(' and ');
    const summary = this.store.get<{ n: number; sales: number; refunds: number }>(
      `select count(*) as n, coalesce(sum(case when type = 'sale' then total else 0 end), 0) as sales, coalesce(sum(case when type = 'refund' then total else 0 end), 0) as refunds from sales where ${sql}`,
      ...params,
    )!;
    const rows = this.store.all<{ payload: string; synced: number }>(`select payload, synced from sales where ${sql} order by number desc limit ? offset ?`, ...params, filter.limit ?? 100, filter.offset ?? 0);
    const items = rows.map((r) => {
      const s = JSON.parse(r.payload) as PosSale;
      const refunded = s.type === 'sale' ? this.store.get<{ total: number }>("select coalesce(sum(total), 0) as total from sales where original_sale_id = ? and state = 'done'", s.id)!.total : 0;
      const originalNumber = s.originalSaleId ? (this.store.get<{ number: number }>('select number from sales where id = ?', s.originalSaleId)?.number ?? null) : null;
      return {
        id: s.id, number: s.number, type: s.type, createdAt: s.createdAt, total: s.total, lineCount: s.lines.length,
        methods: [...new Set(s.payments.map((p) => p.method))], cashierName: this.cashierName(s.cashierId),
        fiscalMode: s.fiscal.mode, synced: Boolean(r.synced), refundedTotal: refunded, originalNumber,
      };
    });
    return { total: summary.n, saleTotal: summary.sales, refundTotal: summary.refunds, items };
  }

  /** Bitta chek: to'liq ma'lumot, shu chek bo'yicha qilingan qaytarishlar va qaytarish mumkin bo'lgan qoldiq. */
  saleDetails(id: string) {
    const sale = this.getSale(id);
    const refunds = this.store
      .all<{ id: string; number: number; created_at: string; total: number }>("select id, number, created_at, total from sales where original_sale_id = ? and state = 'done' order by number", id)
      .map((r) => ({ id: r.id, number: r.number, createdAt: r.created_at, total: r.total }));
    const refundable = sale.type === 'sale' ? this.refundable(id) : [];
    const original = sale.originalSaleId ? this.store.get<{ number: number }>('select number from sales where id = ?', sale.originalSaleId) : undefined;
    return {
      sale, cashierName: this.cashierName(sale.cashierId), refunds, refundable,
      canRefund: refundable.some((l) => l.refundedUnits < l.units),
      originalNumber: original?.number ?? null,
    };
  }

  /** Asl chek qatorlari bo'yicha hali qaytarilmagan miqdorlar. */
  refundable(saleId: string) {
    const sale = this.getSale(saleId);
    if (sale.type !== 'sale') throw new PosError('NOT_A_SALE', 'Qaytarish faqat sotuv cheki bo\'yicha qilinadi');
    return sale.lines.map((l) => {
      const done = this.store.get<{ units: number; total: number }>(
        "select coalesce(sum(r.units), 0) as units, coalesce(sum(r.total), 0) as total from sale_lines r join sales s on s.id = r.sale_id where r.original_line_id = ? and s.state <> 'void'",
        l.id,
      )!;
      const product = this.store.get<ProductRow>('select * from products where id = ?', l.productId);
      return { lineId: l.id, productName: product?.trade_name ?? l.productId, unitName: product?.unit_name ?? 'dona', packSize: l.packSize, units: l.units, refundedUnits: done.units, refundedTotal: done.total, total: l.total, markingCodes: l.markingCodes };
    });
  }

  /**
   * Qaytarish cheki. Faqat SHU kassada urilgan chek bo'yicha (boshqa kassa cheki uchun
   * server orqali qidiruv — keyingi bosqich). Qaytgan dori karantinga tushadi.
   */
  /**
   * Qaytarish cheki (943-son qaror, 1-ilova 35–38-band). Pul xaridorning F.I.O. ko'rsatilgan yozma arizasi asosida
   * qaytariladi (37-band) — shuning uchun `buyerName` majburiy va chekda aks etadi. Naqd bo'lmagan qaytarishda tranzaksiya
   * raqami (`rrn`) vaqtincha ixtiyoriy (Aziz qarori 2026-12-02, terminal integratsiyasigacha); kiritilsa formati tekshiriladi.
   */
  async refund(
    originalSaleId: string,
    items: { lineId: string; units: number }[],
    method: 'cash' | 'card' | 'qr',
    cardType?: Payment['cardType'],
    extra: { rrn?: string; buyerName?: string } = {},
  ): Promise<PosSale> {
    const cashier = this.requireCashier();
    const config = this.requireConfig();
    this.assertUnlocked();
    if (!can(cashier.role, 'pos.refund')) throw new PosError('FORBIDDEN', 'Qaytarish huquqingiz yo\'q');
    const shift = this.requireShift();
    const buyerName = (extra.buyerName ?? '').trim().replace(/\s+/g, ' ');
    if (buyerName.length < 3 || buyerName.length > 150) throw new PosError('BUYER_REQUIRED', 'Xaridorning familiyasi, ismi va otasining ismini kiriting (yozma ariza bo\'yicha)');
    const rrn = extra.rrn?.trim();
    if (method !== 'cash' && rrn && !isValidTransactionId(rrn)) throw new PosError('TRANSACTION_ID_INVALID', "Qaytarish tranzaksiyasining raqami (RRN) noto'g'ri");
    await this.assertFiscalReady(config);
    const original = this.getSale(originalSaleId);
    const state = this.refundable(originalSaleId);
    if (items.length === 0) throw new PosError('EMPTY', 'Qaytariladigan qator tanlanmagan');

    const codeUse: { lineId: string; identity: string; units: number; raw: string }[] = [];
    const lines: PosSaleLine[] = items.map((item) => {
      const src = original.lines.find((l) => l.id === item.lineId);
      const info = state.find((s) => s.lineId === item.lineId);
      if (!src || !info) throw new PosError('BAD_LINE', 'Asl chekda bunday qator yo\'q');
      if (!Number.isSafeInteger(item.units) || item.units <= 0 || item.units + info.refundedUnits > src.units) throw new PosError('BAD_REFUND_QTY', `${info.productName}: qaytariladigan miqdor sotilganidan oshib ketdi`);
      const total = refundAmount(src.total, src.units, item.units, info.refundedUnits, info.refundedTotal);
      const id = randomUUID();
      // Asl qatorda ishlatilgan kodlardan qaytarilayotgan miqdorga mosini qaytaramiz.
      let left = item.units;
      const codes: string[] = [];
      for (const c of this.store.all<{ identity: string; units: number }>('select identity, units from sale_line_codes where line_id = ?', src.id)) {
        if (left <= 0) break;
        const back = Math.min(left, c.units);
        const raw = src.markingCodes.find((m) => tryParseMarkingCode(m)?.identity === c.identity) ?? c.identity;
        codeUse.push({ lineId: id, identity: c.identity, units: back, raw });
        codes.push(raw);
        left -= back;
      }
      return { id, productId: src.productId, batchId: src.batchId, units: item.units, packSize: src.packSize, packPrice: src.packPrice, vatRateBp: src.vatRateBp, gross: total, discount: 0, total, vat: vatIncluded(total, src.vatRateBp), markingCodes: codes, prescription: src.prescription ?? null, originalLineId: src.id };
    });
    const total = lines.reduce((a, l) => a + l.total, 0);
    if (method === 'cash' && total > this.shiftReport(shift.id).expectedCash) throw new PosError('NOT_ENOUGH_CASH', 'Kassada qaytarish uchun yetarli naqd pul yo\'q');
    if (method === 'card' && !cardType) throw new PosError('CARD_TYPE_REQUIRED', 'Karta turini tanlang');
    // Qaytarish qatorida summa asl chekdagi (chegirmadan keyingi) summaning mutanosib ulushi: gross = total.
    const sale: PosSale = {
      id: randomUUID(), type: 'refund', shiftId: shift.id, cashierId: cashier.id, number: 0, createdAt: this.isoNow(),
      lines,
      payments: [{ method, amount: total, ...(cardType ? { cardType } : {}), ...(method !== 'cash' && rrn ? { rrn } : {}) }],
      subtotal: total, discountTotal: 0, total, vatTotal: lines.reduce((a, l) => a + l.vat, 0), change: 0,
      originalSaleId, fiscal: { mode: 'test', status: 'not_fiscal', notice: '' }, offline: this.offlineState().status !== 'online',
      refundBuyer: buyerName,
    };
    this.store.tx(() => {
      sale.number = this.nextNumber();
    });
    this.writePending(sale, codeUse);
    return this.finalize(sale, this.fiscalRequest(sale, config, cashier, this.refundOf(sale)));
  }

  /* ================================================================ kechiktirilgan cheklar */

  hold(cart: Cart, label: string): { id: string } {
    this.requireCashier();
    if (cart.lines.length === 0) throw new PosError('EMPTY', 'Savat bo\'sh');
    const id = randomUUID();
    this.store.run('insert into held (id, created_at, label, cart) values (?,?,?,?)', id, this.isoNow(), label.trim() || 'Kechiktirilgan chek', JSON.stringify(cart));
    return { id };
  }

  listHeld() {
    return this.store.all<{ id: string; created_at: string; label: string; cart: string }>('select * from held order by created_at').map((h) => ({ id: h.id, createdAt: h.created_at, label: h.label, cart: JSON.parse(h.cart) as Cart }));
  }

  resumeHeld(id: string): Cart {
    const row = this.store.get<{ cart: string }>('select cart from held where id = ?', id);
    if (!row) throw new PosError('NOT_FOUND', 'Kechiktirilgan chek topilmadi');
    this.store.run('delete from held where id = ?', id);
    return JSON.parse(row.cart) as Cart;
  }
}
