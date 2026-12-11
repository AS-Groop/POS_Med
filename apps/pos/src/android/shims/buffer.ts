/**
 * Node `Buffer` ining kassa yadrosi ishlatadigan qismi (WebView da `Buffer` yo'q). Kodlash qoidalari Node bilan bir xil —
 * `test/android.test.ts` solishtiradi. Yangi usul kerak bo'lsa shu yerga qo'shiladi.
 */
type Encoding = 'utf8' | 'utf-8' | 'hex' | 'base64' | 'base64url' | 'latin1';
const enc = new TextEncoder();
const dec = new TextDecoder();

function decode(text: string, encoding: Encoding): Uint8Array {
  if (encoding === 'hex') {
    const out = new Uint8Array(text.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  if (encoding === 'base64' || encoding === 'base64url') {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/').replace(/[=\s]/g, ''));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }
  if (encoding === 'latin1') return Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
  return enc.encode(text);
}

export class Buffer extends Uint8Array {
  static override from(value: any, encoding?: any): any {
    const src: Uint8Array = typeof value === 'string' ? decode(value, (encoding ?? 'utf8') as Encoding) : Uint8Array.from(value as ArrayLike<number>);
    const out = new Buffer(src.length);
    out.set(src);
    return out;
  }
  static concat(parts: readonly Uint8Array[]): Buffer {
    const out = new Buffer(parts.reduce((a, p) => a + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
  static alloc(size: number): Buffer {
    return new Buffer(size);
  }
  static byteLength(text: string): number {
    return enc.encode(text).length;
  }
  static isBuffer(value: unknown): boolean {
    return value instanceof Buffer;
  }
  override toString(encoding: Encoding = 'utf8'): string {
    if (encoding === 'hex') return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('');
    if (encoding === 'utf8' || encoding === 'utf-8') return dec.decode(this);
    let bin = '';
    for (const b of this) bin += String.fromCharCode(b);
    if (encoding === 'latin1') return bin;
    const b64 = btoa(bin);
    return encoding === 'base64' ? b64 : b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
}
