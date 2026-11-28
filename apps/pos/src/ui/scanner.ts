/**
 * Shtrix-kod skaneri (klaviatura rejimi, HID).
 *
 * Skaner o'qigan kodni tez "klaviatura bosishlari" sifatida yuboradi va oxirida Enter bosadi. Ikki muammo bor:
 *  1. Kursor qidiruv maydonida bo'lmasa (kassir sichqoncha bilan boshqa joyni bosgan), kod hech qayerga tushmaydi.
 *  2. Windows klaviaturasi rus/o'zbek kirill tartibida bo'lsa, DataMatrix dagi harflar kirillga aylanib qoladi
 *     (raqamlar o'zgarmaydi, shuning uchun oddiy EAN-13 ishlaydi-yu, markirovka kodi buziladi).
 *
 * Yechim: barcha tugma bosishlarini kuzatamiz va FIZIK tugmadan (`KeyboardEvent.code`) AQSh tartibidagi belgini
 * tiklaymiz. Belgilar odam yoza olmaydigan tezlikda (har biri < MAX_GAP_MS) kelib, Enter bilan tugasa —
 * bu skaner. Shunda kod tartibdan qat'i nazar to'g'ri olinadi va kursor qayerda bo'lishidan qat'i nazar
 * skaner kiritmasi sifatida beriladi.
 */
import { useEffect, useRef } from 'react';

/** Skaner belgilar orasidagi eng katta oraliq. Odam odatda 80+ ms da bosadi, skaner 1–20 ms da. */
export const MAX_GAP_MS = 50;
/** Bundan qisqa ketma-ketlik skaner deb hisoblanmaydi (tasodifiy tez bosishlar). */
export const MIN_LENGTH = 6;

const GS = '\u001d';

const US_SHIFT: Record<string, [string, string]> = {
  Backquote: ['`', '~'], Minus: ['-', '_'], Equal: ['=', '+'], BracketLeft: ['[', '{'], BracketRight: [']', '}'], Backslash: ['\\', '|'],
  Semicolon: [';', ':'], Quote: ["'", '"'], Comma: [',', '<'], Period: ['.', '>'], Slash: ['/', '?'], Space: [' ', ' '],
  Digit1: ['1', '!'], Digit2: ['2', '@'], Digit3: ['3', '#'], Digit4: ['4', '$'], Digit5: ['5', '%'], Digit6: ['6', '^'],
  Digit7: ['7', '&'], Digit8: ['8', '*'], Digit9: ['9', '('], Digit0: ['0', ')'],
  NumpadDivide: ['/', '/'], NumpadMultiply: ['*', '*'], NumpadSubtract: ['-', '-'], NumpadAdd: ['+', '+'], NumpadDecimal: ['.', '.'],
};

/**
 * Fizik tugmadan AQSh tartibidagi belgini tiklaydi; belgi bo'lmasa null.
 * Ctrl+] — ASCII GS (29): ko'p skanerlar GS1 ajratuvchisini klaviatura rejimida shunday yuboradi.
 */
export function usCharFromKey(e: Pick<KeyboardEvent, 'code' | 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'getModifierState'>): string | null {
  if (e.ctrlKey && e.code === 'BracketRight') return GS;
  if (e.ctrlKey || e.altKey) return null;
  const caps = e.getModifierState?.('CapsLock') ?? false;
  if (/^Key[A-Z]$/.test(e.code)) {
    const ch = e.code.slice(3);
    return e.shiftKey !== caps ? ch : ch.toLowerCase();
  }
  const numpad = /^Numpad(\d)$/.exec(e.code);
  if (numpad) return numpad[1]!;
  const pair = US_SHIFT[e.code];
  if (pair) return e.shiftKey ? pair[1] : pair[0];
  // Noma'lum fizik tugma (masalan, ba'zi skanerlar Alt+raqam bilan yuboradi): brauzer bergan belgi.
  return e.key.length === 1 ? e.key : null;
}

export interface WedgeOptions {
  /** Skaner kodi to'liq o'qildi. `inScanInput` — kursor qidiruv maydonida edimi. */
  onScan: (code: string, inScanInput: boolean) => void;
  /** Qidiruv maydoni: unda skaner kiritmasi o'z qiymati o'rniga to'g'rilangan kod bilan almashtiriladi. */
  scanInput: React.RefObject<HTMLInputElement | null>;
  /** false bo'lsa (masalan, oyna ochiq) kuzatilmaydi. */
  enabled: boolean;
}

/** Skaner kiritmasini kursor qayerda bo'lishidan va klaviatura tartibidan qat'i nazar ushlaydi. */
export function useScannerWedge(opts: WedgeOptions): void {
  const ref = useRef(opts);
  ref.current = opts;

  useEffect(() => {
    let buffer = '';
    let last = 0;

    const onKey = (e: KeyboardEvent) => {
      const { enabled, scanInput, onScan } = ref.current;
      if (!enabled || e.repeat) return;
      const now = performance.now();
      const gap = now - last;
      last = now;

      if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter') {
        const code = buffer;
        const burst = code.length >= MIN_LENGTH && gap < MAX_GAP_MS * 4;
        buffer = '';
        if (!burst) return;
        const target = e.target as HTMLElement | null;
        const inScanInput = target === scanInput.current;
        const editable = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
        // Boshqa kiritish maydonida (masalan, retsept raqami) skaner o'z ishini qilsin.
        if (editable && !inScanInput) return;
        e.preventDefault();
        e.stopPropagation();
        onScan(code, inScanInput);
        return;
      }

      if (e.key === 'Shift' || e.key === 'CapsLock' || e.key === 'Control' || e.key === 'Alt') return;
      const ch = usCharFromKey(e);
      if (ch === null) {
        buffer = '';
        return;
      }
      if (buffer && gap > MAX_GAP_MS) {
        // Sekin bosildi — bu odam. Yangi ketma-ketlikni shu belgidan boshlaymiz.
        buffer = '';
      }
      buffer += ch;
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
