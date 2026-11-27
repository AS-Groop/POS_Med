/**
 * Faqat Node muhitida ishlaydigan yordamchilar (brauzer to'plamiga kirmaydi):
 * parol xeshi va yaxlitlik imzosi. Server va kassa yadrosi bir xil formatdan foydalanadi,
 * shunda kassir oflayn holatda ham o'z paroli bilan kira oladi.
 */
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_N = 16384;
const KEY_LEN = 32;
const SEP = '$';

/** Format: scrypt$N$salt(base64url)$hash(base64url) */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize('NFKC'), salt, KEY_LEN, { N: SCRYPT_N });
  return ['scrypt', String(SCRYPT_N), salt.toString('base64url'), hash.toString('base64url')].join(SEP);
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, n, saltText, hashText] = stored.split(SEP);
  if (scheme !== 'scrypt' || !n || !saltText || !hashText) return false;
  const expected = Buffer.from(hashText, 'base64url');
  const actual = scryptSync(password.normalize('NFKC'), Buffer.from(saltText, 'base64url'), expected.length, {
    N: Number(n),
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Kalitlari tartiblangan, bo'sh joysiz JSON: imzo hisoblash uchun barqaror ko'rinish. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const body = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k]))
    .join(',');
  return '{' + body + '}';
}

export function hmacHex(key: Buffer | string, data: string): string {
  return createHmac('sha256', key).update(data).digest('hex');
}
