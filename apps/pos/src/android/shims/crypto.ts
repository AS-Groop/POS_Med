/**
 * `node:crypto` ning kassa yadrosi ishlatadigan qismi: @noble (sof JavaScript, tekshirilgan) ustida. Natijalar Node bilan bayt-bayt
 * bir xil bo'lishi shart — jurnal zanjiri, imzolar va parol xeshi shunga bog'liq (`test/android.test.ts`).
 */
import { gcm } from '@noble/ciphers/aes.js';
import { hmac } from '@noble/hashes/hmac.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Buffer } from './buffer.ts';

const bytes = (v: string | Uint8Array): Uint8Array => (typeof v === 'string' ? new TextEncoder().encode(v) : Uint8Array.from(v));
const only = (what: string, got: string, want: string) => {
  if (got !== want) throw new Error(`${what}: ${got} bu yerda yo'q`);
};

export const randomUUID = (): string => globalThis.crypto.randomUUID();
export function randomBytes(size: number): Buffer {
  const out = new Buffer(size);
  globalThis.crypto.getRandomValues(out as Uint8Array<ArrayBuffer>);
  return out;
}
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}
export function createHmac(algorithm: string, key: string | Uint8Array) {
  only('HMAC', algorithm, 'sha256');
  const mac = hmac.create(sha256, bytes(key));
  const api = {
    update(data: string | Uint8Array) {
      mac.update(bytes(data));
      return api;
    },
    digest(encoding?: 'hex' | 'base64' | 'base64url'): any {
      const out = Buffer.from(mac.digest());
      return encoding ? out.toString(encoding) : out;
    },
  };
  return api;
}
export function scryptSync(password: string | Uint8Array, salt: string | Uint8Array, keylen: number, options: { N?: number; r?: number; p?: number } = {}): Buffer {
  return Buffer.from(scrypt(bytes(password), bytes(salt), { N: options.N ?? 16384, r: options.r ?? 8, p: options.p ?? 1, dkLen: keylen }));
}

/** AES-256-GCM. Baytlar `final()` da bir yo'la ishlanadi: yadro faqat qisqa qiymatni (server tokeni) shifrlaydi. */
export function createCipheriv(algorithm: string, key: Uint8Array, iv: Uint8Array) {
  only('Shifr', algorithm, 'aes-256-gcm');
  const parts: Uint8Array[] = [];
  let tag: Buffer | null = null;
  return {
    update(data: string | Uint8Array, _encoding?: string): Buffer {
      parts.push(bytes(data));
      return Buffer.alloc(0);
    },
    final(): Buffer {
      const sealed = gcm(bytes(key), bytes(iv)).encrypt(bytes(Buffer.concat(parts)));
      tag = Buffer.from(sealed.subarray(sealed.length - 16));
      return Buffer.from(sealed.subarray(0, sealed.length - 16));
    },
    getAuthTag(): Buffer {
      if (!tag) throw new Error('getAuthTag: avval final()');
      return tag;
    },
  };
}
export function createDecipheriv(algorithm: string, key: Uint8Array, iv: Uint8Array) {
  only('Shifr', algorithm, 'aes-256-gcm');
  const parts: Uint8Array[] = [];
  let tag: Uint8Array = new Uint8Array(0);
  return {
    setAuthTag(t: Uint8Array) {
      tag = t;
    },
    update(data: Uint8Array): Buffer {
      parts.push(bytes(data));
      return Buffer.alloc(0);
    },
    final(): Buffer {
      return Buffer.from(gcm(bytes(key), bytes(iv)).decrypt(bytes(Buffer.concat([...parts, tag]))));
    },
  };
}

// Litsenziya imzosi faqat tugun va markazda tekshiriladi; `@pos-med/domain/node` importi uchun nomlar kerak.
const absent = (name: string) => (): never => {
  throw new Error(`${name} Android kassada yo'q`);
};
export const createPrivateKey = absent('createPrivateKey');
export const createPublicKey = absent('createPublicKey');
export const generateKeyPairSync = absent('generateKeyPairSync');
export const sign = absent('sign');
export const verify = absent('verify');
