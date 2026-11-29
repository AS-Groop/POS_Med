/**
 * Chek printeri (ESC/POS) va skaner (klaviatura rejimi) qoidalari.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ReceiptPrinter, encodeEscPos, encodeEscPosRaster, needsImage, parsePrinterSetting, toPrinterAscii, wrapLines } from '../src/core/printer.ts';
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
    expect(bytes.includes(Buffer.from([0x1b, 0x4d, 0x01]))).toBe(true);
    expect(bytes.includes(Buffer.from('SOTUV CHEKI\nJAMI: 10 000,00\n'))).toBe(true);
    expect([...bytes.subarray(-3)]).toEqual([0x1d, 0x56, 0x01]);
    expect(encodeEscPos('x', { font: 'A' }).includes(Buffer.from([0x1b, 0x4d, 0x00]))).toBe(true);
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
