/** Kamera kadridan o'qilgan kodni skaner yuborgan matn ko'rinishiga keltirish (kameradan mustaqil — testlanadi). */
import type { ReadResult, ReaderOptions } from 'zxing-wasm/reader';

export const READ_OPTIONS: ReaderOptions = { formats: ['DataMatrix', 'EAN13', 'EAN8', 'UPCA', 'Code128', 'ITF14', 'QRCode'], tryHarder: true, tryInvert: false, maxNumberOfSymbols: 1 };

/** GS1 ajratuvchisi (ASCII 29) saqlanishi shart — shuning uchun ko'rinadigan matn emas, baytlar olinadi. */
export function scannedText(r: Pick<ReadResult, 'isValid' | 'bytes'>): string | null {
  if (!r.isValid || r.bytes.length === 0) return null;
  return new TextDecoder().decode(r.bytes);
}
