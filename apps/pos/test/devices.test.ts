/**
 * Chek printeri (ESC/POS) va skaner (klaviatura rejimi) qoidalari.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ReceiptPrinter, encodeEscPos, encodeEscPosRaster, needsImage, parsePrinterSetting, toPrinterAscii, wrapLines } from '../src/core/printer.ts';
import { checkPrinterChoice, parseTcpId, readPrinterSettings } from '../src/core/printing.ts';
import { AndroidPrinter, installPrintCallback } from '../src/android/printer.ts';
import type { KassaNative } from '../src/android/native.ts';
import { type KeyInput, WedgeDecoder, usCharFromKey } from '../src/ui/scanner.ts';

describe('chek printeri', () => {
  it('sozlamani tahlil qiladi', () => {
    expect(parsePrinterSetting(undefined)).toEqual({ kind: 'auto' });
    expect(parsePrinterSetting('none')).toEqual({ kind: 'none' });
    expect(parsePrinterSetting('queue:Generic / Text Only')).toEqual({ kind: 'queue', name: 'Generic / Text Only' });
    expect(parsePrinterSetting('usb:\\\\?\\USB#VID_0416&PID_5011#X#{g}')).toEqual({ kind: 'usb', path: '\\\\?\\USB#VID_0416&PID_5011#X#{g}' });
    expect(() => parsePrinterSetting('lpt')).toThrow();
  });

  it('matnni printer chiqaradigan ASCII ga o\'giradi', () => {
    expect(toPrinterAscii('Амоксиклав 625 мг')).toBe('Amoksiklav 625 mg');
    expect(toPrinterAscii('Ўзбекистон, ҚҚС № 5')).toBe("O'zbekiston, QQS No 5");
    expect(toPrinterAscii('o‘g‘il ko’z — 1 000,00')).toBe("o'g'il ko'z - 1 000,00");
    expect(toPrinterAscii('漢')).toBe('?');
    expect(toPrinterAscii('MK: 01\u001d21')).toBe('MK: 0121');
  });

  it('ESC/POS: boshlash, B shrift (58 mm da 42 belgi), qog\'oz surish va kesish', () => {
    const bytes = encodeEscPos('SOTUV CHEKI\nJAMI: 10 000,00');
    expect([...bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect(bytes.includes(Buffer.from([0x1b, 0x4d, 0x00]))).toBe(true);
    expect(bytes.includes(Buffer.from('SOTUV CHEKI\nJAMI: 10 000,00\n'))).toBe(true);
    expect([...bytes.subarray(-3)]).toEqual([0x1d, 0x56, 0x01]);
    expect(encodeEscPos('x', { font: 'B' }).includes(Buffer.from([0x1b, 0x4d, 0x01]))).toBe(true);
    expect(encodeEscPos('x', { cut: false }).includes(Buffer.from([0x1d, 0x56]))).toBe(false);
  });

  it('kirill bor chek rasm qilib chop etiladi, lotin chek — matn', () => {
    expect(needsImage('Paratsetamol 500 mg\nJAMI: 3 000,00')).toBe(false);
    expect(needsImage("o‘g‘il ko’z — 1 000,00")).toBe(false); // tinish belgilarining ASCII muqobili bor
    expect(needsImage('Амоксиклав 625 мг')).toBe(true);
    expect(needsImage('Ҳаб №5')).toBe(true);
    expect(needsImage('SOTUV CHEKI                        № 128')).toBe(false); // "№" uchun rasm shart emas
  });

  it('rasm rejimida uzun qator 42 belgidan bo\'linadi', () => {
    expect(wrapLines('a'.repeat(50), 42)).toBe(`${'a'.repeat(42)}\n${'a'.repeat(8)}`);
    expect(wrapLines('қисқа\nqator', 42)).toBe('қисқа\nqator');
  });

  it('rastr: 24 qatorli alohida bo\'laklar (printer buferi to\'lmasligi uchun), oxirida surish va kesish', () => {
    const wb = 48; // 384 nuqta
    const bits = Buffer.alloc(wb * 60, 0xaa);
    const parts = encodeEscPosRaster(bits, wb, 60);
    expect(parts).toHaveLength(5); // boshlash + 3 bo'lak (24 + 24 + 12) + yakun
    expect([...parts[0]!]).toEqual([0x1b, 0x40]);
    expect([...parts[1]!.subarray(0, 8)]).toEqual([0x1d, 0x76, 0x30, 0x00, 48, 0, 24, 0]);
    expect(parts[1]!.length).toBe(8 + wb * 24);
    expect([...parts[3]!.subarray(0, 8)]).toEqual([0x1d, 0x76, 0x30, 0x00, 48, 0, 12, 0]);
    expect([...parts[4]!.subarray(-3)]).toEqual([0x1d, 0x56, 0x01]);
    expect(() => encodeEscPosRaster(bits, wb, 59)).toThrow();
  });

  it('rastr (ESC * 33): ustunlar bo\'yicha, har ustunga 3 bayt', () => {
    // 8 nuqta kenglik, 24 qator: faqat chap yuqori nuqta qora.
    const bits = Buffer.alloc(24, 0);
    bits[0] = 0x80;
    const parts = encodeEscPosRaster(bits, 1, 24, { method: 'escstar', cut: false });
    expect([...parts[0]!]).toEqual([0x1b, 0x40, 0x1b, 0x33, 24]);
    expect([...parts[1]!.subarray(0, 5)]).toEqual([0x1b, 0x2a, 33, 8, 0]);
    expect([...parts[1]!.subarray(5, 8)]).toEqual([0x80, 0, 0]);
    expect(parts[1]!.length).toBe(5 + 8 * 3 + 1);
    expect(parts[1]!.at(-1)).toBe(0x0a);
  });

  it('rasm chizib bo\'lmaydigan tizimda kirill chek lotinga o\'girilib chiqadi (chek baribir chiqadi)', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'posmed-')), 'chek.bin');
    const printer = new ReceiptPrinter({ kind: 'file', path: file }, { platform: 'linux' });
    expect(await printer.print('Амоксиклав')).toEqual({ ok: true });
    expect(readFileSync(file).includes(Buffer.from('Amoksiklav\n'))).toBe(true);
  });

  it('file: rejimida baytlarni yozadi; none rejimida rad etadi', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'posmed-')), 'chek.bin');
    const printer = new ReceiptPrinter({ kind: 'file', path: file });
    expect(await printer.print('Salom')).toEqual({ ok: true });
    expect(readFileSync(file).includes(Buffer.from('Salom\n'))).toBe(true);
    expect((await printer.status()).configured).toBe(true);

    const off = new ReceiptPrinter({ kind: 'none' });
    expect((await off.print('x')).ok).toBe(false);
    expect((await off.status()).configured).toBe(false);
  });

  it('auto rejimi Windowsdan boshqa tizimda printer topmaydi va sotuvni to\'xtatmaydi', async () => {
    const printer = new ReceiptPrinter({ kind: 'auto' }, { platform: 'linux' });
    const r = await printer.print('x');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/topilmadi/);
  });
});

describe('skaner (klaviatura rejimi)', () => {
  const key = (code: string, over: Partial<KeyboardEvent> = {}) =>
    usCharFromKey({ code, key: over.key ?? '', shiftKey: false, ctrlKey: false, altKey: false, getModifierState: () => false, ...over } as KeyboardEvent);

  it('kirill tartibida ham fizik tugmadan lotin belgisini tiklaydi', () => {
    expect(key('KeyQ', { key: 'й' })).toBe('q');
    expect(key('KeyE', { key: 'У', shiftKey: true })).toBe('E');
    expect(key('Digit2', { key: '"', shiftKey: true })).toBe('@');
    expect(key('Slash', { key: '.' })).toBe('/');
    expect(key('Digit4', { key: '4' })).toBe('4');
    expect(key('Numpad7', { key: '7' })).toBe('7');
  });

  it('Ctrl+] — GS1 ajratuvchisi (GS)', () => {
    expect(key('BracketRight', { ctrlKey: true })).toBe('\u001d');
    expect(key('KeyC', { ctrlKey: true })).toBeNull();
  });

  it('CapsLock yoqilgan bo\'lsa harf registri teskari', () => {
    expect(key('KeyA', { getModifierState: (k: string) => k === 'CapsLock' } as Partial<KeyboardEvent>)).toBe('A');
  });
});

describe('skaner ketma-ketligi (WedgeDecoder)', () => {
  const GS = String.fromCharCode(29);
  const REAL = ['010460327601310921UW536O1UKO44D', '91UZF0', '92MmVnVViHGww+Ly4iqwWRYboLi1iJPUgIlXkokCzMNIg='];

  /** Belgini skaner yuboradigan tugma hodisasiga aylantiradi (AQSh tartibi). */
  const keyFor = (ch: string): Partial<KeyInput> => {
    if (/[0-9]/.test(ch)) return { code: `Digit${ch}`, key: ch };
    if (/[a-z]/.test(ch)) return { code: `Key${ch.toUpperCase()}`, key: ch };
    if (/[A-Z]/.test(ch)) return { code: `Key${ch}`, key: ch, shiftKey: true };
    if (ch === '+') return { code: 'Equal', key: '+', shiftKey: true };
    if (ch === '=') return { code: 'Equal', key: '=' };
    throw new Error(`test: belgi ${ch}`);
  };
  const ev = (over: Partial<KeyInput>): KeyInput => ({ type: 'keydown', key: '', code: '', shiftKey: false, ctrlKey: false, altKey: false, ...over });

  /** Hodisalarni 5 ms oraliq bilan beradi; natija: o'qilgan kod va bloklangan hodisalar. */
  const run = (events: KeyInput[], gap = 5) => {
    const d = new WedgeDecoder();
    let t = 1000;
    let scan: string | undefined;
    const blocked: KeyInput[] = [];
    for (const e of events) {
      const r = d.feed(e, (t += gap));
      if (r.block) blocked.push(e);
      if (r.scan !== undefined) scan = r.scan;
    }
    return { scan, blocked };
  };
  const typed = (text: string) => [...text].map((ch) => ev(keyFor(ch)));
  const enter = ev({ key: 'Enter', code: 'Enter' });

  it('GS umuman kelmasa: uzluksiz kod, kassa ajratuvchilarni o\'zi tiklaydi', () => {
    const { scan } = run([...typed(REAL.join('')), enter]);
    expect(scan).toBe(REAL.join(''));
  });

  it('GS Alt+0029 bo\'lib kelsa (raqamli klaviatura): GS ga aylanadi va Alt brauzerga o\'tkazilmaydi', () => {
    const altGs = [
      ev({ key: 'Alt', code: 'AltLeft', altKey: true }),
      ...['0', '0', '2', '9'].map((d) => ev({ key: d, code: `Numpad${d}`, altKey: true })),
      ev({ type: 'keyup', key: 'Alt', code: 'AltLeft' }),
    ];
    const { scan, blocked } = run([...typed(REAL[0]!), ...altGs, ...typed(REAL[1]!), ...altGs, ...typed(REAL[2]!), enter]);
    expect(scan).toBe(REAL.join(GS));
    // Ikkala Alt ketma-ketligining barcha 6 hodisasi (va Enter) to'silgan: fokus brauzer menyusiga ketmaydi.
    expect(blocked.filter((e) => e.altKey || e.key === 'Alt')).toHaveLength(12);
    expect(blocked).toContain(enter);
  });

  it('GS Ctrl+] bo\'lib kelsa: GS ga aylanadi', () => {
    const ctrlGs = [ev({ key: 'Control', code: 'ControlLeft', ctrlKey: true }), ev({ key: ']', code: 'BracketRight', ctrlKey: true }), ev({ type: 'keyup', key: 'Control', code: 'ControlLeft' })];
    const { scan, blocked } = run([...typed(REAL[0]!), ...ctrlGs, ...typed(REAL[1]!), ...ctrlGs, ...typed(REAL[2]!), enter]);
    expect(scan).toBe(REAL.join(GS));
    expect(blocked.some((e) => e.code === 'BracketRight')).toBe(true);
  });

  it('GS F8 bo\'lib kelsa (Azizning skaneri shunday yuboradi): GS ga aylanadi, smena hisoboti oynasi ochilmaydi', () => {
    const f8 = ev({ key: 'F8', code: 'F8' });
    const { scan, blocked } = run([...typed(REAL[0]!), f8, ...typed(REAL[1]!), f8, ...typed(REAL[2]!), enter]);
    expect(scan).toBe(REAL.join(GS));
    expect(blocked.filter((e) => e.key === 'F8')).toHaveLength(2);
    // Boshqa funksional tugma kod ichida e'tiborsiz qoldiriladi (lekin baribir to'siladi).
    const f7 = ev({ key: 'F7', code: 'F7' });
    const other = run([...typed(REAL[0]!), f7, ...typed(REAL[1]!), enter]);
    expect(other.scan).toBe(REAL[0]! + REAL[1]!);
    expect(other.blocked).toContain(f7);
  });

  it('kirill tartibida ham bir xil kod (fizik tugma bo\'yicha)', () => {
    const cyr = typed(REAL.join('')).map((e) => ({ ...e, key: /^Key/.test(e.code) ? 'ф' : e.key }));
    expect(run([...cyr, enter]).scan).toBe(REAL.join(''));
  });

  it('odam qo\'lda yozsa (sekin) skaner deb hisoblanmaydi va hech narsa to\'silmaydi', () => {
    const { scan, blocked } = run([...typed('4780001000440'), enter], 120);
    expect(scan).toBeUndefined();
    expect(blocked).toHaveLength(0);
    // Oddiy F8 (kassir bosgan) ham to'silmaydi.
    expect(run([ev({ key: 'F8', code: 'F8' })], 500).blocked).toHaveLength(0);
  });

  it('oddiy shtrix-kod', () => {
    expect(run([...typed('4780034400446'), enter]).scan).toBe('4780034400446');
  });
});

describe('printer sozlamalari (tanlangan printer)', () => {
  /** Mahalliy "tarmoq printeri": qabul qilingan baytlarni yig'adi. */
  const fakeNetPrinter = async () => {
    const got: Buffer[] = [];
    const server = createServer((socket) => socket.on('data', (d) => got.push(d)));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    return { port, bytes: () => Buffer.concat(got), close: () => new Promise((r) => server.close(r)) };
  };

  it('tarmoq printeri manzili faqat ichki tarmoqda', () => {
    expect(parseTcpId('tcp:192.168.1.50:9100')).toEqual({ host: '192.168.1.50', port: 9100 });
    expect(parseTcpId('tcp:10.0.0.7:515')).toEqual({ host: '10.0.0.7', port: 515 });
    for (const bad of ['tcp:8.8.8.8:9100', 'tcp:printer.example.com:9100', 'tcp:192.168.1.50:0', 'tcp:192.168.1.50:70000', 'tcp:192.168.1.999:9100', 'tcp:192.168.1.50']) expect(parseTcpId(bad), bad).toBeNull();
    expect(parsePrinterSetting('tcp:192.168.1.50:9100')).toEqual({ kind: 'tcp', host: '192.168.1.50', port: 9100 });
    expect(() => parsePrinterSetting('tcp:8.8.8.8:9100')).toThrow();
  });

  it('tanlov tekshiruvi: faqat ro\'yxatdagi printer, ichki tarmoq manzili, none yoki (kompyuterda) auto', () => {
    const devices = [{ id: 'usb:A', name: 'POS58', kind: 'usb' as const }];
    expect(checkPrinterChoice('usb:A', devices, true)).toBeNull();
    expect(checkPrinterChoice('none', devices, false)).toBeNull();
    expect(checkPrinterChoice('auto', devices, true)).toBeNull();
    expect(checkPrinterChoice('auto', devices, false)).toMatch(/ro'yxatdan/);
    expect(checkPrinterChoice('usb:B', devices, true)).toMatch(/ro'yxatda yo'q/);
    expect(checkPrinterChoice('file:C:/x.bin', devices, true)).not.toBeNull();
    expect(checkPrinterChoice('tcp:1.2.3.4:9100', devices, true)).toMatch(/ichki tarmoq/);
  });

  it('saqlangan sozlama xavfsiz o\'qiladi', () => {
    expect(readPrinterSettings(null)).toBeNull();
    expect(readPrinterSettings('{buzilgan')).toBeNull();
    expect(readPrinterSettings(JSON.stringify({ printerId: 'usb:A', printerName: 'POS58', paper: 80, autoPrint: false, ortiqcha: 1 }))).toEqual({ printerId: 'usb:A', printerName: 'POS58', paper: 80, autoPrint: false });
    expect(readPrinterSettings(JSON.stringify({ paper: 57, autoPrint: 'ha' }))).toEqual({});
  });

  it('belgilangan printerdan chop etadi; qog\'oz kengligi va avtomatik chop etish sozlanadi', async () => {
    const net = await fakeNetPrinter();
    const printer = new ReceiptPrinter({ kind: 'auto' }, { platform: 'linux' });
    expect(printer.settings()).toMatchObject({ printerId: 'auto', paper: 58, autoPrint: true });
    expect(printer.columns).toBe(32);
    const id = `tcp:127.0.0.1:${net.port}`;
    expect(await printer.configure({ printerId: id, printerName: 'Zal printeri', paper: 80, autoPrint: false })).toEqual({ printerId: id, printerName: 'Zal printeri', paper: 80, autoPrint: false });
    expect(printer.columns).toBe(48);
    expect(printer.autoPrint).toBe(false);
    expect(await printer.status()).toMatchObject({ configured: true, description: 'Zal printeri' });
    // Tanlangan tarmoq printeri ro'yxatda ko'rinadi (kassir nima belgilanganini ko'rishi kerak).
    expect(await printer.list()).toEqual([{ id, name: 'Zal printeri', kind: 'network', detail: `127.0.0.1:${net.port}`, receipt: true }]);
    expect(await printer.print('Salom, printer')).toEqual({ ok: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(net.bytes().includes(Buffer.from('Salom, printer\n'))).toBe(true);
    await net.close();
    // Belgilangan printer endi javob bermaydi: xato, boshqa printerga o'tilmaydi.
    const failed = await printer.print('Yana');
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/Tarmoq printeri 127\.0\.0\.1/);
  });

  it('ekrandan noto\'g\'ri tanlov qabul qilinmaydi, sozlama o\'zgarmaydi', async () => {
    const printer = new ReceiptPrinter({ kind: 'auto' }, { platform: 'linux' });
    for (const bad of ['usb:yoq', 'queue:Epson', 'file:C:/Windows/x.bin', 'tcp:8.8.8.8:9100']) await expect(printer.configure({ printerId: bad }), bad).rejects.toThrow();
    expect(printer.settings().printerId).toBe('auto');
    // Bazadan o'qilgan (avval tekshirilgan) tanlov printer hozir ulanmagan bo'lsa ham saqlanadi va ro'yxatda "ulanmagan" deb turadi.
    await printer.configure({ printerId: 'usb:\\\\?\\USB#VID_0416&PID_5011#X#{g}', printerName: 'POS58 USB Printer' }, false);
    expect(printer.settings()).toMatchObject({ printerName: 'POS58 USB Printer' });
    expect(await printer.list()).toMatchObject([{ name: 'POS58 USB Printer', kind: 'usb', detail: 'Hozir ulanmagan' }]);
    await printer.configure({ printerId: 'none' });
    expect(await printer.print('x')).toMatchObject({ ok: false });
  });
});

describe('Android printeri (soxta qobiq bilan)', () => {
  const makeNative = (over: Partial<KassaNative> = {}) => {
    const jobs: { printerId: string; chunks: Buffer[]; pauseMs: number }[] = [];
    const results = new Map<number, string>();
    let fail = '';
    const native = {
      printers: () => JSON.stringify({ devices: [
        { id: 'bt:00:11:22:33:44:55', name: 'MPT-II', kind: 'bluetooth', detail: 'Bluetooth · 00:11:22:33:44:55' },
        { id: 'usb:0416:5011', name: 'POS58 Printer', kind: 'usb', receipt: true },
      ] }),
      printStart(id: number, printerId: string, chunksJson: string, pauseMs: number) {
        jobs.push({ printerId, chunks: (JSON.parse(chunksJson) as string[]).map((c) => Buffer.from(c, 'base64')), pauseMs });
        results.set(id, fail);
        setTimeout(() => (globalThis as unknown as { __kassaPrint: (id: number) => void }).__kassaPrint(id), 0);
      },
      printTake: (id: number) => results.get(id) ?? 'yo\'q',
      renderText: (_t: string, widthDots: number) => `${widthDots / 8} 24 ${Buffer.alloc((widthDots / 8) * 24, 0xff).toString('base64')}`,
      ...over,
    } as unknown as KassaNative;
    installPrintCallback(() => native);
    return { native, jobs, failWith: (e: string) => { fail = e; } };
  };

  it('printer belgilanmaguncha chop etmaydi; "o\'zi tanlash" yo\'q', async () => {
    const { native, jobs } = makeNative();
    const printer = new AndroidPrinter(() => native);
    expect(printer.settings()).toMatchObject({ printerId: 'none' });
    expect(printer.autoPrint).toBe(false);
    expect(await printer.print('x')).toMatchObject({ ok: false, error: expect.stringContaining('tanlanmagan') });
    await expect(printer.configure({ printerId: 'auto' })).rejects.toThrow(/ro'yxatdan/);
    await expect(printer.configure({ printerId: 'bt:AA:AA:AA:AA:AA:AA' })).rejects.toThrow(/ro'yxatda yo'q/);
    expect(jobs).toHaveLength(0);
  });

  it('belgilangan Bluetooth printerga butun chek bitta ulanishda ketadi; kirill chek rasm bo\'lib', async () => {
    const { native, jobs, failWith } = makeNative();
    const printer = new AndroidPrinter(() => native);
    expect((await printer.list()).map((d) => d.id)).toEqual(['bt:00:11:22:33:44:55', 'usb:0416:5011']);
    expect(await printer.configure({ printerId: 'bt:00:11:22:33:44:55' })).toMatchObject({ printerName: 'MPT-II', paper: 58 });
    expect(printer.autoPrint).toBe(true);
    expect(printer.columns).toBe(32);

    expect(await printer.print('JAMI: 10 000,00')).toEqual({ ok: true });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ printerId: 'bt:00:11:22:33:44:55', pauseMs: 40 });
    expect(Buffer.concat(jobs[0]!.chunks).includes(Buffer.from('JAMI: 10 000,00\n'))).toBe(true);

    // Kirill: telefon shrifti bilan rasm (GS v 0), bir nechta bo'lak — lekin bitta ish (bitta ulanish).
    expect(await printer.print('Фурацилин 20 мг')).toEqual({ ok: true });
    expect(jobs).toHaveLength(2);
    expect(jobs[1]!.chunks.length).toBeGreaterThan(1);
    expect([...jobs[1]!.chunks[1]!.subarray(0, 4)]).toEqual([0x1d, 0x76, 0x30, 0x00]);

    // 80 mm qog'oz: rasm 576 nuqta kenglikda.
    await printer.configure({ paper: 80 });
    expect(printer.columns).toBe(48);
    await printer.print('Қоғоз');
    expect([...jobs[2]!.chunks[1]!.subarray(4, 6)]).toEqual([72, 0]);

    failWith('Bluetooth printerga ulanib bo\'lmadi: printer yoqilganini va yaqinligini tekshiring');
    const failed = await printer.print('x');
    expect(failed).toMatchObject({ ok: false, error: expect.stringContaining('Bluetooth printerga ulanib') });
    expect((await printer.status()).lastError).toContain('Bluetooth');
  });

  it('rasm chizilmasa kirill lotinga o\'girilib chiqadi; tarmoq printeri ichki manzil bilan', async () => {
    const { native, jobs } = makeNative({ renderText: () => '' });
    const printer = new AndroidPrinter(() => native);
    await printer.configure({ printerId: 'tcp:192.168.1.50:9100' });
    expect(await printer.list()).toContainEqual({ id: 'tcp:192.168.1.50:9100', name: 'Tarmoq printeri 192.168.1.50', kind: 'network', detail: '192.168.1.50:9100', receipt: true });
    await printer.print('Фурацилин');
    expect(Buffer.concat(jobs[0]!.chunks).includes(Buffer.from('Furatsilin\n'))).toBe(true);
    await expect(printer.configure({ printerId: 'tcp:8.8.8.8:9100' })).rejects.toThrow(/ichki tarmoq/);
    // Kompyuterdan ko'chgan yozuv (bazadan) bu qurilmaga mos emas — rad etiladi, kassa to'xtamaydi.
    await expect(printer.configure({ printerId: 'queue:Epson' }, false)).rejects.toThrow();
  });

  it('eski qobiq (printer imkoniyatisiz): yadro ishlaydi, chop etish tushunarli xato beradi', async () => {
    const printer = new AndroidPrinter(() => ({}) as KassaNative);
    await expect(printer.list()).rejects.toThrow(/yangilang/);
    expect(await printer.status()).toMatchObject({ configured: false });
  });
});
