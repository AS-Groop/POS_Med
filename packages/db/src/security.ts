/** Tokenlar va shifrlash. Tashqi kutubxonasiz, faqat node:crypto. */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface TokenClaims {
  sub: string; // foydalanuvchi yoki operator id si
  org: string;
  role: string;
  branch: string | null;
  /** Server sessiyasi (`sessions.ts`): tokenning o'zi yetarli emas, sessiya bazada ochiq bo'lishi shart. */
  sid: string;
  exp: number; // unix soniya
}

const b64 = (data: Buffer | string) => Buffer.from(data).toString('base64url');

/** HS256 JWT. */
export function signToken(claims: Omit<TokenClaims, 'exp'>, secret: string, ttlSeconds: number): string {
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64(JSON.stringify({ ...claims, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifyToken(token: string, secret: string): TokenClaims | null {
  const [header, payload, signature] = token.split('.');
  if (!header || !payload || !signature) return null;
  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as TokenClaims;
    if (typeof claims.exp !== 'number' || claims.exp < Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}

/** Maxfiy satrlarni vaqt bo'yicha iz qoldirmasdan solishtirish (uzunligi ham oshkor bo'lmaydi). */
export function secretEquals(actual: unknown, expected: string): boolean {
  if (typeof actual !== 'string') return false;
  const digest = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(actual), digest(expected));
}

/** Tasodifiy maxfiy satr (kassa tokeni). */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

/** Odam terishi qulay faollashtirish kodi: 8 ta belgi, o'xshash harflarsiz. */
export function randomActivationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/** Yuqori entropiyali tokenlar uchun tez xesh (parollar uchun EMAS). */
export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** AES-256-GCM: tashqi tizim tokenlarini bazada shifrlangan holda saqlash uchun. */
export function encryptSecret(plain: string, keyHex: string): string {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32) throw new Error('SECRETS_KEY 32 bayt (64 hex belgi) bo\'lishi kerak');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', b64(iv), b64(cipher.getAuthTag()), b64(data)].join('.');
}

export function decryptSecret(encrypted: string, keyHex: string): string {
  const [version, iv, tag, data] = encrypted.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Shifrlangan qiymat formati noto\'g\'ri');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}
