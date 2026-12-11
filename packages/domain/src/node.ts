/**
 * Faqat Node muhitida ishlaydigan yordamchilar (brauzer to'plamiga kirmaydi):
 * parol xeshi va yaxlitlik imzosi. Server va kassa yadrosi bir xil formatdan foydalanadi,
 * shunda kassir oflayn holatda ham o'z paroli bilan kira oladi.
 */
import { createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, scryptSync, sign, timingSafeEqual, verify } from 'node:crypto';
import type { LicensePayload } from './license.ts';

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

/** Hech qanday parolga mos kelmaydigan xesh: login topilmaganda ham bir xil hisob bajariladi (vaqt farqi loginni oshkor qilmasin). */
export const DUMMY_PASSWORD_HASH = 'scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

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

/* ------------------------------------------------------------------ litsenziya imzosi (Ed25519) */

/** Markaziy server uchun kalit juftligi (PEM). Maxfiy kalit faqat markaziy serverda saqlanadi. */
export function generateLicenseKeyPair(): { publicKey: string; privateKey: string } {
  const pair = generateKeyPairSync('ed25519');
  return {
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

/** Litsenziya tokeni: base64url(JSON) + "." + base64url(imzo). */
export function signLicense(payload: LicensePayload, privateKeyPem: string): string {
  const body = Buffer.from(canonicalJson(payload), 'utf8');
  const signature = sign(null, body, createPrivateKey(privateKeyPem));
  return body.toString('base64url') + '.' + signature.toString('base64url');
}

/** Imzoni tekshiradi; yaroqsiz bo'lsa null. Muddatni tekshirmaydi — buni `evaluateLicense` qiladi. */
export function verifyLicense(token: string, publicKeyPem: string): LicensePayload | null {
  const [bodyText, signatureText] = token.split('.');
  if (!bodyText || !signatureText) return null;
  try {
    const body = Buffer.from(bodyText, 'base64url');
    if (!verify(null, body, createPublicKey(publicKeyPem), Buffer.from(signatureText, 'base64url'))) return null;
    const payload = JSON.parse(body.toString('utf8')) as LicensePayload;
    return payload.v === 1 && typeof payload.paidUntil === 'string' ? payload : null;
  } catch {
    return null;
  }
}

export * from './keystore.ts';
