/**
 * Android kassa (docs/ANDROID.md): haqiqiy yadro yig'masi (vite.android.config.ts dagi almashtirgichlar bilan) soxta Java ko'prigi
 * ustida yuritiladi — baza `node:sqlite`, tarmoq haqiqiy tugun. Natija kompyuterdagi kassa bilan bir xil bo'lishi shart.
 */
import * as nodeCrypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { runInNewContext } from 'node:vm';
import { hashPassword, verifyPassword } from '@pos-med/domain/node';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeBarcode } from 'zxing-wasm/full';
import { readBarcodes } from 'zxing-wasm/reader';
import { looksLikeMarkingCode, tryParseMarkingCode } from '@pos-med/domain';
import { buildApp } from '../../server/src/app.ts';
import { type Db, createPgliteDb, migrate } from '../../server/src/db.ts';
import type { App } from '../../server/src/http.ts';
import { DEMO, seedDemo } from '../../server/src/seed.ts';
import { isPrivateHost } from '../src/android/net.ts';
import { Buffer as ShimBuffer } from '../src/android/shims/buffer.ts';
import * as shim from '../src/android/shims/crypto.ts';
import { splitSql } from '../src/android/shims/sqlite.ts';
import { READ_OPTIONS, scannedText } from '../src/ui/camera-read.ts';
import { androidConfig } from '../vite.android.config.ts';

describe('almashtirgichlar Node bilan bir xil', () => {
  it('Buffer kodlashlari', () => {
    const raw = nodeCrypto.randomBytes(257);
    for (const e of ['hex', 'base64', 'base64url', 'latin1'] as const) {
      const text = raw.toString(e);
      expect(ShimBuffer.from(raw).toString(e)).toBe(text);
      expect([...ShimBuffer.from(text, e)]).toEqual([...raw]);
    }
    expect(ShimBuffer.from("O'zbek қалам ✓").toString('hex')).toBe(Buffer.from("O'zbek қалам ✓").toString('hex'));
    expect(ShimBuffer.byteLength('қ')).toBe(2);
  });

  it('HMAC, scrypt va AES-256-GCM', () => {
    const key = nodeCrypto.randomBytes(32);
    expect(shim.createHmac('sha256', key).update('a').update('қ').digest('hex')).toBe(nodeCrypto.createHmac('sha256', key).update('a').update('қ').digest('hex'));
    const salt = nodeCrypto.randomBytes(16);
    expect(shim.scryptSync('Parol-1', salt, 32, { N: 16384 }).toString('hex')).toBe(nodeCrypto.scryptSync('Parol-1', salt, 32, { N: 16384 }).toString('hex'));
    const iv = nodeCrypto.randomBytes(12);
    const c = shim.createCipheriv('aes-256-gcm', key, iv);
    const body = ShimBuffer.concat([c.update('token', 'utf8'), c.final()]);
    const d = nodeCrypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(Buffer.from(c.getAuthTag()));
    expect(Buffer.concat([d.update(Buffer.from(body)), d.final()]).toString()).toBe('token');
    const wrong = shim.createDecipheriv('aes-256-gcm', nodeCrypto.randomBytes(32), iv);
    wrong.setAuthTag(c.getAuthTag());
    wrong.update(body);
    expect(() => wrong.final()).toThrow();
    expect(() => shim.createHmac('md5', key)).toThrow();
  });

  it('SQL skripti buyruqlarga bo\'linadi, izohdagi nuqta-vergul xalaqit bermaydi', () => {
    expect(splitSql("create table a (x text); -- izoh; yana\ninsert into a values (1);\n")).toEqual(['create table a (x text)', 'insert into a values (1)']);
  });

  it("shifrlanmagan http faqat ichki tarmoqqa", () => {
    for (const h of ['localhost', '127.0.0.1', '10.0.0.5', '192.168.1.10', '172.16.0.1']) expect(isPrivateHost(h), h).toBe(true);
    for (const h of ['8.8.8.8', '172.32.0.1', 'posmed.uz', '192.169.1.1', '10.evil.uz']) expect(isPrivateHost(h), h).toBe(false);
  });
});

describe('kamera o\'qigan kod', () => {
  const GS = '\u001d';
  const code = `0104603276013109211UW536O1UKO44${GS}91UZF0${GS}92${'A1b2'.repeat(11)}`;
  const read = async (format: 'DataMatrix' | 'EAN13', text: string, options?: string) => {
    const w = await writeBarcode(text, { format, scale: 4, ...(options ? { options } : {}) });
    expect(w.error).toBe('');
    return (await readBarcodes(new Uint8Array(await w.image!.arrayBuffer()), READ_OPTIONS)).map(scannedText)[0];
  };
  it('DataMatrix: GS ajratuvchilari saqlanadi va markirovka kodi sifatida tanilib, to\'liq tahlil qilinadi', async () => {
    const text = (await read('DataMatrix', code))!;
    expect(text).toBe(code);
    expect(looksLikeMarkingCode(text)).toBe(true);
    expect(tryParseMarkingCode(text)).toEqual(tryParseMarkingCode(code));
  });
  it('EAN-13 raqamlar bilan qaytadi', async () => {
    expect(await read('EAN13', '4780000000014'.slice(0, 12))).toMatch(/^478000000001\d$/);
  });
});

describe('yadro yig\'masi ko\'prik ustida', () => {
  let db: Db;
  let server: App;
  let bundle = '';
  const deviceKey = nodeCrypto.randomBytes(32).toString('hex');
  const files = new Map<string, string>();
  const sql = new DatabaseSync(':memory:');
  let online = true;
  let activation = '';

  /** Ilovani ishga tushirish: Java o'rnida shu yerdagi ko'prik. Qayta chaqirilsa — ilova qayta ochilgan. */
  const printedJobs: { printerId: string; bytes: Buffer }[] = [];
  const printResults = new Map<number, string>();
  let printerFails = false;

  function start() {
    const replies = new Map<number, (r: { status: number; body: any }) => void>();
    const taken = new Map<number, string>();
    const timers: NodeJS.Timeout[] = [];
    let id = 0;
    const ctx: any = {
      console, TextEncoder, TextDecoder, URL, URLSearchParams, Response, AbortSignal, atob, btoa, setTimeout, clearTimeout,
      setInterval: (fn: () => void, ms: number) => timers.push(setInterval(fn, ms)),
      crypto: globalThis.crypto,
      KassaNative: {
        db(op: string, text: string, params: string) {
          try {
            const st = sql.prepare(text);
            const p = JSON.parse(params);
            return JSON.stringify({ ok: op === 'all' ? st.all(...p) : op === 'run' ? Number(st.run(...p).changes) : (st.all(...p), 0) });
          } catch (err) {
            return JSON.stringify({ error: (err as Error).message });
          }
        },
        fileExists: (n: string) => files.has(n),
        fileRead: (n: string) => files.get(n) ?? null,
        fileWrite: (n: string, t: string) => void files.set(n, t),
        deviceKey: () => deviceKey,
        http(rid: number, method: string, url: string, headers: string, body: string | null) {
          const u = new URL(url);
          void (async () => {
            if (!online) return JSON.stringify({ error: 'aloqa yo\'q' });
            const r = await server.http.inject({ method: method as 'GET', url: u.pathname + u.search, headers: JSON.parse(headers), payload: body ?? undefined });
            return JSON.stringify({ status: r.statusCode, body: r.body });
          })().then((raw) => { taken.set(rid, raw); ctx.__kassaHttp(rid); });
        },
        httpTake: (rid: number) => taken.get(rid)!,
        // Chek printeri: juftlangan bitta Bluetooth printer; yuborilgan baytlar `printedJobs` da.
        printers: () => JSON.stringify({ devices: [{ id: 'bt:00:11:22:33:44:55', name: 'MPT-II', kind: 'bluetooth', detail: 'Bluetooth · 00:11:22:33:44:55', receipt: true }] }),
        printStart(pid: number, printerId: string, chunksJson: string) {
          printedJobs.push({ printerId, bytes: Buffer.concat((JSON.parse(chunksJson) as string[]).map((c) => Buffer.from(c, 'base64'))) });
          printResults.set(pid, printerFails ? 'Bluetooth printerga ulanib bo\'lmadi' : '');
          setTimeout(() => ctx.__kassaPrint(pid), 0);
        },
        printTake: (pid: number) => printResults.get(pid) ?? 'yo\'q',
        renderText: (_text: string, widthDots: number) => `${widthDots / 8} 24 ${Buffer.alloc((widthDots / 8) * 24, 0x55).toString('base64')}`,
        reply: (rid: number, status: number, json: string) => replies.get(rid)!({ status, body: JSON.parse(json) }),
      },
    };
    ctx.globalThis = ctx;
    runInNewContext(bundle, ctx);
    const api = (method: string, url: string, body?: unknown) => new Promise<{ status: number; body: any }>((resolve) => {
      replies.set(++id, resolve);
      ctx.__kassaApi(id, method, `/api${url}`, body === undefined ? null : JSON.stringify(body));
    });
    return { api, stop: () => timers.forEach(clearInterval) };
  }

  beforeAll(async () => {
    const config = androidConfig('test');
    const out = await build({
      ...config, configFile: false, logLevel: 'error',
      build: { write: false, minify: false, target: 'node22', rollupOptions: { input: new URL('../src/android/core.ts', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), output: { format: 'iife' } } },
    });
    bundle = (Array.isArray(out) ? out[0]! : (out as any)).output[0].code;
    db = await createPgliteDb();
    await migrate(db);
    server = await buildApp(db, { jwtSecret: 'test-secret-test-secret-test-secret-1234', secretsKey: 'c'.repeat(64), tokenTtlSeconds: 3600, corsOrigins: [] });
    await seedDemo(server);
    const call = async (method: 'GET' | 'POST', url: string, body?: object, token?: string) => (await server.http.inject({ method, url, payload: body, headers: token ? { authorization: `Bearer ${token}` } : {} })).json();
    const { token } = await call('POST', '/auth/login', DEMO.owner);
    const { items } = await call('GET', '/registers', undefined, token);
    activation = (await call('POST', `/registers/${items[0].id}/activation-code`, undefined, token)).code;
  });
  afterAll(async () => {
    await server?.http.close();
    await db?.close();
  });

  it('faollashtirish → kirish → smena → sotuv → oflayn sotuv → qayta ochish → navbat yuborilishi', async () => {
    let app = start();
    expect((await app.api('GET', '/bootstrap')).body).toMatchObject({ activated: false });
    expect((await app.api('GET', '/catalog')).status).toBe(401); // kassirsiz ma'lumot yo'q
    expect((await app.api('POST', '/activate', { serverUrl: 'http://example.uz', code: activation })).body.error.code).toBe('NO_CONNECTION');
    const on = await app.api('POST', '/activate', { serverUrl: 'http://192.168.1.10:3000', code: activation });
    expect(on.body.activated, JSON.stringify(on.body)).toBe(true);
    expect((await app.api('POST', '/login', { login: DEMO.cashier.login, password: 'xato-parol' })).status).toBe(422);
    expect((await app.api('POST', '/login', DEMO.cashier)).status).toBe(200);
    expect((await app.api('POST', '/shift/open', { openingCash: 100_000, timeConfirmed: true })).status).toBe(200);

    const catalog = (await app.api('GET', '/catalog?limit=200')).body;
    const p = catalog.items.find((x: any) => x.available > x.packSize * 3 && !x.rx && !x.marked && x.price > 0);
    const sell = async () => {
      const cart = { lines: [{ productId: p.id, units: p.packSize }] };
      const q = await app.api('POST', '/quote', cart);
      expect(q.body.blocking, JSON.stringify(q.body)).toBe(false);
      const r = await app.api('POST', '/checkout', { cart, payments: [{ method: 'cash', amount: q.body.total }] });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body;
    };
    // Printer sozlamalari: hech narsa belgilanmagan — chek chiqmaydi; ro'yxatdan belgilangach faqat o'sha printerdan chiqadi.
    const before = (await app.api('GET', '/printers')).body;
    expect(before).toMatchObject({ platform: 'android', settings: { printerId: 'none' }, items: [{ id: 'bt:00:11:22:33:44:55', name: 'MPT-II', kind: 'bluetooth' }] });
    expect((await app.api('POST', '/printer/test')).body).toMatchObject({ ok: false });
    expect(printedJobs).toHaveLength(0);
    for (const bad of ['auto', 'bt:AA:BB:CC:DD:EE:FF', 'tcp:8.8.8.8:9100', 'file:/sdcard/x']) {
      expect((await app.api('POST', '/printer/settings', { printerId: bad })).body.error?.code, bad).toBe('BAD_PRINTER');
    }
    expect((await app.api('POST', '/printer/settings', { printerId: 'bt:00:11:22:33:44:55', paper: 58, autoPrint: true })).body.settings).toMatchObject({ printerId: 'bt:00:11:22:33:44:55', printerName: 'MPT-II' });

    const first = await sell();
    expect(first.print).toEqual({ ok: true });
    expect(printedJobs).toHaveLength(1);
    expect(printedJobs[0]!.printerId).toBe('bt:00:11:22:33:44:55');
    expect([...printedJobs[0]!.bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]); // ESC @ — kompyuterdagi bilan bitta kodlash
    // Belgilangan printer ishlamasa: sotuv baribir o'tadi, xato ko'rsatiladi, chek boshqa joyga ketmaydi.
    printerFails = true;
    const failed = await sell();
    expect(failed.print).toMatchObject({ ok: false, error: expect.stringContaining('Bluetooth') });
    printerFails = false;
    expect(first.receiptText).toContain('FISKAL CHEK EMAS');
    expect((await app.api('GET', `/sales/by-number/${first.sale.number}`)).body.refundable).toHaveLength(1);

    online = false;
    await app.api('POST', '/sync');
    const second = await sell();
    expect(second.sale.number).toBe(first.sale.number + 2);
    app.stop();

    // Ilova yopilib qayta ochildi: baza butun, sotuvlar joyida, navbat aloqa tiklangach ketadi.
    app = start();
    let st = (await app.api('GET', '/bootstrap')).body;
    expect(st.lock).toBeNull();
    expect(st.pendingEvents).toBeGreaterThan(0);
    expect(st.cashier).toBeNull();
    online = true;
    expect((await app.api('POST', '/sync')).body.ok).toBe(true);
    st = (await app.api('GET', '/status')).body;
    expect(st).toMatchObject({ pendingEvents: 0, rejectedEvents: 0 });
    // Printer tanlovi ilova qayta ochilgandan keyin ham saqlanadi.
    expect((await app.api('POST', '/login', DEMO.cashier)).status).toBe(200);
    expect((await app.api('GET', '/printers')).body.settings).toMatchObject({ printerId: 'bt:00:11:22:33:44:55', printerName: 'MPT-II', paper: 58, autoPrint: true });
    app.stop();
  });

  it("baza tashqaridan o'zgartirilsa kassa bloklanadi", async () => {
    sql.exec('update batches set retail_price = 1');
    const app = start();
    expect((await app.api('GET', '/bootstrap')).body.lock.code).toBe('TAMPERED');
    app.stop();
  });

  it('parol xeshi: tugunda yaratilgani Android yadrosida tekshiriladi', () => {
    const stored = hashPassword('kassir-1');
    const [, n, salt, hash] = stored.split('$');
    expect(shim.scryptSync('kassir-1', ShimBuffer.from(salt!, 'base64url'), 32, { N: Number(n) }).toString('base64url')).toBe(hash);
    expect(verifyPassword('kassir-1', stored)).toBe(true);
  });
});
