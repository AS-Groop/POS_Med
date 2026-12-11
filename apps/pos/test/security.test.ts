/**
 * Virtual kassaga qo'yiladigan xavfsizlik talablari (docs/XAVFSIZLIK.md): seriya raqami, kirishni bloklash, bazani tashqaridan
 * o'zgartirishni aniqlash, kassa tokenini bekor qilish, server vaqti, fiskal modul nosozligida bloklash.
 * Kassa haqiqiy tugun ilovasi (PGlite) bilan ishlaydi.
 */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LOGIN_MAX_FAILURES, clockOffset, loginFailed, loginLocked, registerSerial } from '@pos-med/domain';
import { type FiscalModule, type FiscalModuleState, TestFiscalModule, fiscalLock } from '@pos-med/fiscal';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { PosEngine } from '../src/core/engine.ts';
import { renderReceipt } from '../src/core/receipt.ts';
import { Store } from '../src/core/store.ts';

const SERVER = 'http://server.test';
let db: Db;
let server: App;
let adminToken = '';
let clock = Date.parse('2026-11-27T04:00:00Z');
/** Tugun soati kassa soatidan qancha farq qiladi (ms). */
let serverSkew = 0;
const ids: Record<string, string> = {};

// Har bir kassa o'z kompyuteridan faollashadi: bitta IP dan 10 tadan ortiq faollashtirish cheklanadi (X5).
let machine = 0;
const serverFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const res = await server.http.inject({ method: (init?.method ?? 'GET') as 'GET', url: url.pathname + url.search, payload: init?.body as string | undefined, headers: init?.headers as Record<string, string>, remoteAddress: `10.0.0.${machine}` });
  return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
};

async function admin<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await server.http.inject({ method: method as 'GET', url, payload: body as object, headers: adminToken ? { authorization: `Bearer ${adminToken}` } : {} });
  if (res.statusCode >= 300) throw new Error(`${method} ${url} → ${res.statusCode}: ${res.body}`);
  return JSON.parse(res.body) as T;
}

async function activatedEngine(fiscal: FiscalModule = new TestFiscalModule()) {
  machine += 1;
  const store = new Store({ path: ':memory:', integrityKey: randomBytes(32) });
  const engine = new PosEngine({ store, fiscal, now: () => new Date(clock), fetchImpl: serverFetch });
  const registerId = (await admin('POST', '/registers', { branchId: ids.branch, name: `Kassa ${Math.random().toString(36).slice(2, 6)}`, saleLocationId: ids.sale, quarantineLocationId: ids.quarantine })).id as string;
  await engine.activate(SERVER, (await admin('POST', `/registers/${registerId}/activation-code`)).code);
  return { store, engine, registerId };
}

const cart = () => ({ lines: [{ productId: ids.otc!, units: 1 }] });
const cash = [{ method: 'cash' as const, amount: 4_500_00 }];

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db);
  server = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: true, now: () => new Date(clock + serverSkew) });
  const setup = await admin('POST', '/setup', { orgName: 'Shifo Farm MChJ', tin: '301234567', branchName: 'Chilonzor filiali', branchAddress: 'Toshkent sh., Chilonzor 5', ownerLogin: 'egasi', ownerName: 'Aliyev Vali', ownerPassword: 'Parol-12345' });
  adminToken = (await admin('POST', '/auth/login', { login: 'egasi', password: 'Parol-12345' })).token;
  for (const l of (await admin('GET', '/branches')).locations) ids[l.kind] = l.id;
  ids.branch = setup.branchId;
  ids.otc = (await admin('POST', '/products', { tradeName: 'Paratsetamol 500 mg', inn: 'Paratsetamol', mxikCode: '03004002001000000', packageCode: '1500002', packSize: 1, barcodes: ['4780000000014'] })).id;
  const partner = (await admin('POST', '/partners', { name: 'Grand Pharm', tin: '305555555' })).id;
  const doc = await admin('POST', '/documents', {
    kind: 'receipt', branchId: ids.branch, docDate: '2026-11-27', locationId: ids.sale, partnerId: partner,
    lines: [{ productId: ids.otc, series: 'NEW', expiryDate: '2028-06-01', units: 100, purchasePrice: 3_200_00, retailPrice: 4_500_00 }],
  });
  await admin('POST', `/documents/${doc.id}/post`);
  await admin('POST', '/users', { login: 'kassir1', fullName: 'Toshmatova Dilnoza', password: 'kassir-1', role: 'pharmacist', branchId: ids.branch });
});
afterAll(async () => {
  await server.http.close();
  await db.close();
});

describe('domen va fiskal qoidalar', () => {
  it('seriya raqami kassa identifikatoridan barqaror hosil qilinadi', () => {
    expect(registerSerial('3f2a9c1b-4d7e-4a1b-9c3d-0123456789ab')).toBe('PM-3F2A-9C1B-4D7E');
    expect(() => registerSerial('xato')).toThrow();
  });

  it('kirish 5 ta xato urinishdan keyin 15 daqiqaga yopiladi', () => {
    let state = { failures: 0, lockedUntil: null as number | null };
    for (let i = 1; i < LOGIN_MAX_FAILURES; i++) {
      const r = loginFailed(state, 0);
      expect(r.lockedNow).toBe(false);
      state = r.state;
    }
    const last = loginFailed(state, 1000);
    expect(last.lockedNow).toBe(true);
    expect(loginLocked(last.state, 1000 + 14 * 60_000)).toMatchObject({ locked: true, minutesLeft: 1 });
    expect(loginLocked(last.state, 1000 + 15 * 60_000)).toEqual({ locked: false });
  });

  it('server vaqti bilan farq: kichik farq e\'tiborga olinmaydi, noto\'g\'ri vaqt eski farqni saqlaydi', () => {
    expect(clockOffset('2026-11-27T04:00:03Z', Date.parse('2026-11-27T04:00:00Z'), 0)).toBe(0);
    expect(clockOffset('2026-11-27T07:00:00Z', Date.parse('2026-11-27T04:00:00Z'), 0)).toBe(3 * 3_600_000);
    expect(clockOffset('xato', 0, 42)).toBe(42);
  });

  it('fiskal modul: nosoz, xotirasi to\'lgan va 48 soat yubora olmagan holatlarda blok', () => {
    const now = Date.parse('2026-11-27T04:00:00Z');
    const fiscal = (extra: object): FiscalModuleState => ({ ready: true, mode: 'fiscal', moduleSerial: 'FM1', pendingCount: 0, lastSentAt: null, ...extra });
    expect(fiscalLock({ ready: true, mode: 'test', notice: '' }, now)).toBeNull();
    expect(fiscalLock(fiscal({}), now)).toBeNull();
    expect(fiscalLock({ ready: false, reason: 'yo\'q', code: 'NOT_CONFIGURED' }, now)?.code).toBe('FISCAL_NOT_READY');
    expect(fiscalLock({ ready: false, reason: 'USB uzildi', code: 'MODULE_MISSING' }, now)?.code).toBe('FISCAL_FAULT');
    expect(fiscalLock({ ready: false, reason: 'to\'la', code: 'MODULE_FULL' }, now)?.code).toBe('FISCAL_MEMORY_FULL');
    expect(fiscalLock(fiscal({ capacityLeft: 0 }), now)?.code).toBe('FISCAL_MEMORY_FULL');
    const old = new Date(now - 49 * 3_600_000).toISOString();
    expect(fiscalLock(fiscal({ pendingCount: 3, oldestPendingAt: old }), now)?.code).toBe('FISCAL_OFFLINE_LIMIT');
    expect(fiscalLock(fiscal({ pendingCount: 3, oldestPendingAt: new Date(now - 3_600_000).toISOString() }), now)).toBeNull();
    // 48 soatdan katta chegara berilsa ham qaror chegarasi (48) ishlaydi.
    expect(fiscalLock(fiscal({ pendingCount: 3, oldestPendingAt: old }), now, 72)?.code).toBe('FISCAL_OFFLINE_LIMIT');
    expect(fiscalLock(fiscal({ pendingCount: 3, oldestPendingAt: new Date(now - 30 * 3_600_000).toISOString() }), now)).toBeNull();
  });
});

describe('kassa xavfsizligi', () => {
  it('versiya va seriya raqami holatda, fiskal so\'rovda bor', async () => {
    const fiscal = new TestFiscalModule();
    const { engine, registerId } = await activatedEngine(fiscal);
    const status = await engine.status();
    expect(status).toMatchObject({ appVersion: '0.1.0', registerSerial: registerSerial(registerId) });
    engine.login('kassir1', 'kassir-1');
    engine.openShift(0);
    const sale = await engine.checkout(cart(), cash);
    expect(fiscal.received.at(-1)!.register).toEqual({ serial: registerSerial(registerId), appVersion: '0.1.0' });
    const text = renderReceipt(sale, engine.config!, 'Toshmatova Dilnoza', new Map());
    expect(text).toContain(registerSerial(registerId));
    expect(text).toContain('POS_Med 0.1.0');
    expect(text.split('\n').every((l) => l.length <= 42)).toBe(true);
  });

  it('ketma-ket xato parol: kirish yopiladi va tugunda ogohlantirish paydo bo\'ladi', async () => {
    const { engine } = await activatedEngine();
    for (let i = 1; i < LOGIN_MAX_FAILURES; i++) expect(() => engine.login('kassir1', 'xato-parol')).toThrow(/noto'g'ri/);
    expect(() => engine.login('kassir1', 'xato-parol')).toThrow(/yopildi/);
    // To'g'ri parol bilan ham blok tugaguncha kirib bo'lmaydi.
    expect(() => engine.login('kassir1', 'kassir-1')).toThrow(/daqiqaga yopildi/);
    expect((await engine.status()).loginLocked).toMatchObject({ locked: true });
    await engine.sync();
    const alerts = (await admin('GET', '/alerts')).items;
    expect(alerts.some((a: any) => a.kind === 'POS_SECURITY' && /xato parol/.test(a.message))).toBe(true);
    clock += 16 * 60_000;
    expect(engine.login('kassir1', 'kassir-1')).toMatchObject({ fullName: 'Toshmatova Dilnoza' });
  });

  it('narx yoki kassir paroli bazada tashqaridan o\'zgartirilsa kassa bloklanadi', async () => {
    const price = await activatedEngine();
    price.store.run('update batches set retail_price = 1');
    expect(() => price.engine.login('kassir1', 'kassir-1')).toThrow();
    expect(price.engine.lockReason()?.code).toBe('TAMPERED');
    expect(price.engine.lockReason()?.message).toMatch(/Ma'lumotnoma/);

    const pass = await activatedEngine();
    const other = pass.store.get<{ password_hash: string }>("select password_hash from cashiers where login = 'egasi'")!.password_hash;
    pass.store.run("update cashiers set password_hash = ? where login = 'kassir1'", other);
    await pass.engine.sync();
    expect(pass.engine.lockReason()?.code).toBe('TAMPERED');
    // Xabar tugunga yetib boradi.
    await pass.engine.sync();
    expect((await admin('GET', '/alerts')).items.some((a: any) => a.kind === 'POS_SECURITY' && a.severity === 'critical')).toBe(true);
  });

  it('oflayn muddatni uzaytirish uchun sozlamani o\'zgartirish yoki o\'chirish aniqlanadi', async () => {
    const a = await activatedEngine();
    a.store.run("update meta set value = ? where key = 'last_online_at'", String(clock + 10 * 86_400_000));
    expect(a.engine.lockReason()?.code).toBe('TAMPERED');

    const b = await activatedEngine();
    b.store.run("delete from meta where key = 'high_water'");
    expect(b.engine.lockReason()?.code).toBe('TAMPERED');

    const c = await activatedEngine();
    c.store.run("update meta set value = replace(value, '\"limitHours\":48', '\"limitHours\":999') where key = 'config'");
    expect(c.engine.lockReason()?.code).toBe('TAMPERED');
  });

  it('navbatga tashqaridan yozilgan hodisa yuborilmaydi', async () => {
    const { store, engine } = await activatedEngine();
    const fake = { kind: 'cash_operation', id: crypto.randomUUID(), shiftId: crypto.randomUUID(), cashierId: crypto.randomUUID(), at: '2026-11-27T09:00:00+05:00', direction: 'out', amount: 100, reason: 'soxta' };
    store.run('insert into outbox (event_id, payload) values (?, ?)', fake.id, JSON.stringify(fake));
    await engine.sync();
    expect(store.get<{ status: string }>('select status from outbox where event_id = ?', fake.id)!.status).toBe('rejected');
    expect(engine.lockReason()?.code).toBe('TAMPERED');
  });

  it('kassa tokeni bekor qilinsa (yangi faollashtirish kodi) eski kassa sotmaydi', async () => {
    const { engine, registerId } = await activatedEngine();
    await admin('POST', `/registers/${registerId}/activation-code`);
    expect((await engine.sync()).ok).toBe(false);
    expect(engine.lockReason()?.code).toBe('REGISTER_REVOKED');
    engine.login('kassir1', 'kassir-1');
    expect(() => engine.openShift(0)).toThrow(/qayta faollashtir/);
    await expect(engine.checkout(cart(), cash)).rejects.toMatchObject({ code: 'REGISTER_REVOKED' });
  });

  it('kassa vaqtini tugun (server) vaqtidan oladi', async () => {
    serverSkew = 3 * 3_600_000; // kompyuter soati 3 soat orqada
    try {
      const { engine } = await activatedEngine();
      const status = await engine.status();
      expect(Date.parse(status.time)).toBe(clock + serverSkew);
      expect(status.clockNotice).toMatch(/3 soat orqada/);
      expect(engine.lockReason()).toBeNull();
      engine.login('kassir1', 'kassir-1');
      engine.openShift(0);
      const sale = await engine.checkout(cart(), cash);
      expect(Date.parse(sale.createdAt)).toBe(clock + serverSkew);
    } finally {
      serverSkew = 0;
    }
  });

  it('fiskal modul xotirasi to\'lsa yoki nosoz bo\'lsa chek urilmaydi', async () => {
    let state: FiscalModuleState = { ready: true, mode: 'fiscal', moduleSerial: 'FM1', pendingCount: 0, lastSentAt: null, capacityLeft: 0 };
    const module: FiscalModule = { state: async () => state, registerReceipt: async () => { throw new Error('chaqirilmasligi kerak'); } };
    const { engine } = await activatedEngine(module);
    engine.login('kassir1', 'kassir-1');
    engine.openShift(0);
    await expect(engine.checkout(cart(), cash)).rejects.toMatchObject({ code: 'FISCAL_MEMORY_FULL' });
    expect((await engine.status()).lock).toMatchObject({ code: 'FISCAL_MEMORY_FULL' });
    state = { ready: false, reason: 'USB uzildi', code: 'MODULE_MISSING' };
    await expect(engine.checkout(cart(), cash)).rejects.toMatchObject({ code: 'FISCAL_FAULT' });
  });
});

describe('lokal baza himoyasini yoqish (eski bazalar)', () => {
  it('eski baza birinchi ishga tushishda imzolanadi, token shifrlanadi, ma\'lumot yo\'qolmaydi', () => {
    const dir = mkdtempSync(join(tmpdir(), 'posmed-sec-'));
    try {
      const key = randomBytes(32);
      const path = join(dir, 'pos.sqlite');
      const headFile = join(dir, 'journal.head');
      // Eski dastur yaratgan baza: token ochiq, imzolar yo'q.
      const old = new DatabaseSync(path);
      old.exec('create table meta (key text primary key, value text not null)');
      old.prepare('insert into meta (key, value) values (?, ?), (?, ?)').run('token', 'ochiq-token', 'last_number', '41');
      old.close();
      writeFileSync(headFile, JSON.stringify({ seq: 0, hash: 'genesis' }));

      const store = new Store({ path, integrityKey: key, headFile });
      expect(store.verifyIntegrity()).toBeNull();
      expect(store.getMeta('token')).toBe('ochiq-token');
      expect(store.getMeta('last_number')).toBe('41');
      expect(store.get<{ value: string }>("select value from meta where key = 'token'")!.value).toMatch(/^enc:v1:/);
      store.close();

      // Qayta ochilganda hammasi joyida.
      const again = new Store({ path, integrityKey: key, headFile });
      expect(again.verifyIntegrity()).toBeNull();
      // Imzolarni o'chirib "eski baza" qilib ko'rsatish aniqlanadi (tashqi fayl baza imzolanganini biladi).
      again.run("delete from meta where key like 'sig:%' or key = 'sealed_v1'");
      again.close();
      const stripped = new Store({ path, integrityKey: key, headFile });
      expect(stripped.verifyIntegrity()).toMatch(/himoya belgilari o'chirilgan/);
      stripped.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('boshqa qurilma kaliti bilan token ochilmaydi va imzolar mos kelmaydi', () => {
    const dir = mkdtempSync(join(tmpdir(), 'posmed-sec-'));
    try {
      const path = join(dir, 'pos.sqlite');
      const store = new Store({ path, integrityKey: randomBytes(32) });
      store.setMeta('token', 'maxfiy');
      store.close();
      const foreign = new Store({ path, integrityKey: randomBytes(32) });
      expect(foreign.verifyIntegrity()).not.toBeNull();
      foreign.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
