/**
 * Kirish va ulash yo'llarida IP bo'yicha urinishlar cheklovi (X5).
 *
 * Umumiy (global) cheklov ataylab yo'q: kassa almashinuvi (`/pos/*`) va tugun aloqasi hech qachon cheklanmaydi (CLAUDE.md 7-qoida).
 * Hisoblagich jarayon xotirasida: server qayta ishga tushsa nollanadi, hisobning o'z bloki esa bazada qoladi.
 */
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/** Bitta IP dan har bir himoyalangan yo'lga ruxsat etilgan urinishlar. */
export const ATTEMPTS_PER_MINUTE = 10;
export const ATTEMPTS_PER_HOUR = 50;

/**
 * Teskari proksi faqat shu kompyuterda bo'lsa `X-Forwarded-For` ga ishoniladi. Tashqi mijoz bu sarlavhani o'zi yuborib
 * cheklovni chetlab o'ta olmaydi; proksi ortidagi mijozlar esa bitta 127.0.0.1 bo'lib qolmaydi.
 */
export const TRUST_PROXY = 'loopback';

export class TooManyAttempts extends Error {
  readonly statusCode = 429;
  readonly code = 'TOO_MANY_REQUESTS';
  constructor(readonly retryAfterSeconds: number) {
    super(`Juda ko'p urinish. ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} daqiqadan keyin qayta urinib ko'ring`);
  }
}

export type AttemptGuard = (req: FastifyRequest) => Promise<void>;

/** Har bir chaqiriq alohida hisoblagichli himoya yaratadi; yo'lning `onRequest` iga beriladi. */
export async function attemptGuards(http: FastifyInstance): Promise<() => AttemptGuard> {
  await http.register(rateLimit, { global: false });
  return () => {
    const windows = [
      http.createRateLimit({ max: ATTEMPTS_PER_MINUTE, timeWindow: 60_000 }),
      http.createRateLimit({ max: ATTEMPTS_PER_HOUR, timeWindow: 3_600_000 }),
    ];
    return async (req) => {
      for (const check of windows) {
        const r = await check(req);
        if (!r.isAllowed && r.isExceeded) throw new TooManyAttempts(r.ttlInSeconds);
      }
    };
  };
}

const LOGIN_FAILURE_MS = 300;

/**
 * Xato kirish javobi so'rov boshidan hisoblab bir xil vaqtda qaytadi: bazaga qo'shimcha yozuv (urinishlar hisobi)
 * bor-yo'qligi javob vaqtidan bilinmaydi.
 */
export async function loginFailurePause(startedAt: number): Promise<void> {
  const left = LOGIN_FAILURE_MS - (performance.now() - startedAt);
  if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
}
