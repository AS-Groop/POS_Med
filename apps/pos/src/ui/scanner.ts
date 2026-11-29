/**
 * Shtrix-kod skaneri (klaviatura rejimi, HID).
 *
 * Skaner o'qigan kodni tez "klaviatura bosishlari" sifatida yuboradi va oxirida Enter bosadi. Muammolar:
 *  1. Kursor qidiruv maydonida bo'lmasa (kassir sichqoncha bilan boshqa joyni bosgan), kod hech qayerga tushmaydi.
 *  2. Windows klaviaturasi rus/o'zbek kirill tartibida bo'lsa, DataMatrix dagi harflar kirillga aylanib qoladi
 *     (raqamlar o'zgarmaydi, shuning uchun oddiy EAN-13 ishlaydi-yu, markirovka kodi buziladi).
 *  3. DataMatrix ichidagi GS ajratuvchisi (ASCII 29) bosma belgi emas. Skanerlar uni har xil yuboradi:
 *     F8 tugmasi, Ctrl+], Alt+0029 (raqamli klaviaturada), yoki umuman yubormaydi. Bu tugmalar esa brauzerda yoki
 *     kassada o'z buyrug'iga ega: F8 smena hisobotini ochadi, yolg'iz Alt menyuga fokus beradi — va kodning qolgan
 *     qismi (hatto Enter ham) qidiruv maydoniga yetib kelmaydi, kod seriya raqamidan keyin "uzilib qoladi".
 *     Azizning skaneri (VID_AC90 PID_3002) GS ni aynan F8 qilib yuboradi — «Skaner sinovi» jurnalidan aniqlangan (2026-11-29).
 *
 * Yechim: barcha tugma hodisalarini ushlash bosqichida (capture) kuzatamiz va FIZIK tugmadan (`KeyboardEvent.code`)
 * AQSh tartibidagi belgini tiklaymiz. Belgilar odam yoza olmaydigan tezlikda (har biri < MAX_GAP_MS) kelib, Enter bilan
 * tugasa — bu skaner. Shunday ketma-ketlik ichidagi Ctrl/Alt birikmalari va funksional tugmalar brauzerga
 * O'TKAZILMAYDI (preventDefault): F8, Ctrl+] va Alt+0029 GS ga aylanadi, qolganlari e'tiborsiz qoldiriladi.
 *
 * Mantiq `WedgeDecoder` da — React'dan mustaqil, shuning uchun testlanadi va "Skaner sinovi" oynasida ham ishlatiladi.
 */
import { useEffect, useRef } from 'react';

/** Skaner belgilari orasidagi eng katta oraliq. Odam odatda 80+ ms da bosadi, skaner har biri 1–30 ms da. */
export const MAX_GAP_MS = 50;
/** Bundan qisqa ketma-ketlik skaner deb hisoblanmaydi (tasodifiy tez bosishlar). */
export const MIN_LENGTH = 6;
/** Shuncha belgi tez kelgach ketma-ketlik "skaner" deb hisoblanadi va brauzer buyruqlari to'siladi. */
const BURST_GUARD = 3;

const GS = String.fromCharCode(29);

const US_SHIFT: Record<string, [string, string]> = {
  Backquote: ['`', '~'], Minus: ['-', '_'], Equal: ['=', '+'], BracketLeft: ['[', '{'], BracketRight: [']', '}'], Backslash: ['\\', '|'],
  Semicolon: [';', ':'], Quote: ["'", '"'], Comma: [',', '<'], Period: ['.', '>'], Slash: ['/', '?'], Space: [' ', ' '],
  Digit1: ['1', '!'], Digit2: ['2', '@'], Digit3: ['3', '#'], Digit4: ['4', '$'], Digit5: ['5', '%'], Digit6: ['6', '^'],
  Digit7: ['7', '&'], Digit8: ['8', '*'], Digit9: ['9', '('], Digit0: ['0', ')'],
  NumpadDivide: ['/', '/'], NumpadMultiply: ['*', '*'], NumpadSubtract: ['-', '-'], NumpadAdd: ['+', '+'], NumpadDecimal: ['.', '.'],
};

/** Ctrl + tugma → boshqaruv belgisi. Skanerlar "Function key mapping" rejimida GS/RS/EOT ni shunday yuboradi. */
const CTRL_CHARS: Record<string, string> = { BracketRight: GS, Digit6: String.fromCharCode(30), KeyD: String.fromCharCode(4) };

/** Tugma hodisasining dekoderga kerakli qismi (KeyboardEvent shunga mos keladi). */
export interface KeyInput {
  type: 'keydown' | 'keyup';
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  /** CapsLock yoqilganmi. */
  caps?: boolean;
  repeat?: boolean;
}

/**
 * Fizik tugmadan AQSh tartibidagi belgini tiklaydi; belgi bo'lmasa null.
 * Ctrl+] — ASCII GS (29): ko'p skanerlar GS1 ajratuvchisini klaviatura rejimida shunday yuboradi.
 */
export function usCharFromKey(e: Pick<KeyboardEvent, 'code' | 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'getModifierState'>): string | null {
  return usChar({ type: 'keydown', key: e.key, code: e.code, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, caps: e.getModifierState?.('CapsLock') ?? false });
}

function usChar(e: KeyInput): string | null {
  if (e.ctrlKey && !e.altKey) return CTRL_CHARS[e.code] ?? null;
  if (e.ctrlKey || e.altKey) return null;
  if (/^Key[A-Z]$/.test(e.code)) {
    const ch = e.code.slice(3);
    return e.shiftKey !== Boolean(e.caps) ? ch : ch.toLowerCase();
  }
  const numpad = /^Numpad(\d)$/.exec(e.code);
  if (numpad) return numpad[1]!;
  const pair = US_SHIFT[e.code];
  if (pair) return e.shiftKey ? pair[1] : pair[0];
  // Noma'lum fizik tugma: brauzer bergan belgi.
  return e.key.length === 1 ? e.key : null;
}

const MODIFIERS = new Set(['Shift', 'CapsLock', 'Control', 'Alt', 'AltGraph', 'Meta', 'NumLock']);
const ENTER_CODES = new Set(['Enter', 'NumpadEnter']);

export interface DecodeResult {
  /** Hodisa brauzerga o'tkazilmasin (preventDefault + stopPropagation). */
  block: boolean;
  /** Enter bilan yakunlangan skaner kodi (bo'lsa). */
  scan?: string;
}

/** Tugma hodisalari oqimidan skaner kodini yig'adi. Vaqt tashqaridan beriladi (ms) — testda boshqariladi. */
export class WedgeDecoder {
  private buffer = '';
  private last = Number.NEGATIVE_INFINITY;
  /** Alt bosib turilganda raqamli klaviaturadan terilayotgan belgi kodi ("0029"); Alt bosilmagan bo'lsa null. */
  private altDigits: string | null = null;

  /** Hozir skaner ketma-ketligi ichidamizmi (tez kelgan bir nechta belgi bor). */
  private inBurst(gap: number): boolean {
    return this.buffer.length >= BURST_GUARD && gap <= MAX_GAP_MS * 4;
  }

  /** Yig'ilayotgan kod (diagnostika uchun). */
  get pending(): string {
    return this.buffer;
  }

  reset(): void {
    this.buffer = '';
    this.altDigits = null;
  }

  feed(e: KeyInput, now: number): DecodeResult {
    const gap = now - this.last;
    const burst = this.inBurst(gap);

    if (e.type === 'keyup') {
      if (e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight') {
        const digits = this.altDigits;
        this.altDigits = null;
        if (digits) {
          // Alt+0029 → GS. Faqat boshqaruv belgilari va ASCII qabul qilinadi.
          const value = Number(digits);
          if (value > 0 && value < 127) this.buffer += String.fromCharCode(value);
          this.last = now;
          return { block: true };
        }
        // Yolg'iz Alt brauzer menyusiga fokus beradi — skaner ketma-ketligi ichida bunga yo'l qo'yilmaydi.
        return { block: burst };
      }
      return { block: false };
    }

    if (e.repeat) return { block: false };

    if (e.key === 'Enter' || ENTER_CODES.has(e.code)) {
      const code = this.buffer;
      const isScan = code.length >= MIN_LENGTH && gap <= MAX_GAP_MS * 4;
      this.reset();
      this.last = now;
      return isScan ? { block: true, scan: code } : { block: false };
    }

    if (MODIFIERS.has(e.key)) {
      if (e.key === 'Alt') this.altDigits = '';
      // Vaqt hisobi yangilanadi: modifikator ham skaner ketma-ketligining bir qismi.
      if (burst) this.last = now;
      return { block: burst && (e.key === 'Alt' || e.key === 'Control') };
    }

    // Alt + raqamli klaviatura: belgi kodi terilmoqda.
    if (e.altKey && !e.ctrlKey && this.altDigits !== null) {
      const digit = /^Numpad(\d)$/.exec(e.code)?.[1] ?? (/^\d$/.test(e.key) && e.code.startsWith('Numpad') ? e.key : undefined);
      if (digit !== undefined) {
        this.altDigits += digit;
        this.last = now;
        return { block: true };
      }
    }

    const ch = usChar(e);
    if (ch === null) {
      // Belgi bermaydigan tugma (F8, Tab, Ctrl+birikma...). Skaner ketma-ketligi ichida brauzerga o'tkazilmaydi
      // (aks holda F8 hisobot oynasini ochib yuborar yoki Ctrl+birikma brauzer buyrug'i bo'lardi).
      // F8 — ko'p 2D skanerlarda GS ajratuvchisining klaviaturadagi o'rnini bosuvchisi; qolganlari e'tiborsiz qoldiriladi.
      if (burst) {
        if (e.key === 'F8' && !e.ctrlKey && !e.altKey) this.buffer += GS;
        this.last = now;
        return { block: true };
      }
      this.reset();
      this.last = now;
      return { block: false };
    }

    if (this.buffer && gap > MAX_GAP_MS) this.buffer = ''; // sekin bosildi — bu odam: yangi ketma-ketlik
    this.buffer += ch;
    this.last = now;
    // Boshqaruv belgisi (Ctrl+]) brauzer buyrug'i bo'lib ketmasin.
    return { block: e.ctrlKey };
  }
}

export const toKeyInput = (e: KeyboardEvent): KeyInput => ({
  type: e.type === 'keyup' ? 'keyup' : 'keydown',
  key: e.key,
  code: e.code,
  shiftKey: e.shiftKey,
  ctrlKey: e.ctrlKey,
  altKey: e.altKey,
  caps: e.getModifierState?.('CapsLock') ?? false,
  repeat: e.repeat,
});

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
    const decoder = new WedgeDecoder();
    const onKey = (e: KeyboardEvent) => {
      const { enabled, scanInput, onScan } = ref.current;
      if (!enabled) {
        decoder.reset();
        return;
      }
      const target = e.target as HTMLElement | null;
      const inScanInput = target === scanInput.current;
      const editable = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));
      const result = decoder.feed(toKeyInput(e), performance.now());
      // Boshqa kiritish maydonida (masalan, retsept raqami) skaner oddiy klaviatura kabi ishlasin.
      if (editable && !inScanInput) return;
      if (result.block) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (result.scan !== undefined) onScan(result.scan, inScanInput);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, []);
}
