/**
 * Chek printeri (ESC/POS) va skaner (klaviatura rejimi) qoidalari.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ReceiptPrinter, encodeEscPos, encodeEscPosRaster, needsImage, parsePrinterSetting, toPrinterAscii, wrapLines } from '../src/core/printer.ts';
import { usCharFromKey } from '../src/ui/scanner.ts';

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
  });

  it('rasm rejimida uzun qator 42 belgidan bo\'linadi', () => {
    expect(wrapLines('a'.repeat(50), 42)).toBe(`${'a'.repeat(42)}\n${'a'.repeat(8)}`);
    expect(wrapLines('қисқа\nqator', 42)).toBe('қисқа\nqator');
  });

  it('rastr: GS v 0 bo\'laklari, qog\'oz surish va kesish', () => {
    const wb = 48; // 384 nuqta
    const bits = Buffer.alloc(wb * 100, 0xaa);
    const bytes = encodeEscPosRaster(bits, wb, 100, { band: 64 });
    expect([...bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...bytes.subarray(2, 10)]).toEqual([0x1d, 0x76, 0x30, 0x00, 48, 0, 64, 0]);
    const second = 10 + wb * 64;
    expect([...bytes.subarray(second, second + 8)]).toEqual([0x1d, 0x76, 0x30, 0x00, 48, 0, 36, 0]);
    expect([...bytes.subarray(-3)]).toEqual([0x1d, 0x56, 0x01]);
    expect(() => encodeEscPosRaster(bits, wb, 99)).toThrow();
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
