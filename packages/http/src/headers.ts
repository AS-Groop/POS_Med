/** Xavfsizlik sarlavhalari, CORS manbalari va «faqat shu kompyuterdan» tekshiruvi (X4, X6, X11). */
import type { FastifyInstance, FastifyRequest } from 'fastify';

/** E-IMZO dasturining lokal manzillari (apps/web/src/eimzo.ts): boshqaruv paneli faqat shularga ulanadi. */
export const EIMZO_ORIGINS = ['wss://127.0.0.1:64443', 'ws://127.0.0.1:64646'] as const;

export function contentSecurityPolicy(connect: readonly string[] = []): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // React `style` atributi uchun
    "img-src 'self' data: blob:",
    `connect-src ${["'self'", ...connect].join(' ')}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/** Har bir javobga (sahifa, API, xato) xavfsizlik sarlavhalarini qo'shadi. Yo'llar ro'yxatga olinishidan OLDIN chaqiriladi. */
export function securityHeaders(http: FastifyInstance, options: { connect?: readonly string[] } = {}): void {
  const csp = contentSecurityPolicy(options.connect);
  http.addHook('onSend', async (req, reply) => {
    reply.header('content-security-policy', csp);
    reply.header('x-frame-options', 'DENY');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    // HTTPS serverning o'zida yoki shu kompyuterdagi teskari proksida (`X-Forwarded-Proto`, TRUST_PROXY).
    if (req.protocol === 'https') reply.header('strict-transport-security', 'max-age=31536000');
    // API javobi (shaxsiy va savdo ma'lumoti) brauzer yoki proksi keshida qolmaydi.
    if (!reply.hasHeader('cache-control') && String(reply.getHeader('content-type') ?? '').startsWith('application/json')) reply.header('cache-control', 'no-store');
  });
}

/**
 * Ishchi rejimdagi `CORS_ORIGINS` (vergul bilan). Panel serverning o'zidan beriladi, shuning uchun odatda bo'sh.
 * Faqat aniq `https://` manbalar; `*` yoki `http://` bo'lsa server ishga tushmaydi.
 */
export function corsOriginsFromEnv(value: string | undefined): string[] {
  const origins = (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const origin of origins) {
    let exact = false;
    try {
      const url = new URL(origin);
      exact = url.protocol === 'https:' && url.origin === origin && !origin.includes('*');
    } catch {
      // noto'g'ri manzil — quyida rad etiladi
    }
    if (!exact) throw new Error(`CORS_ORIGINS noto'g'ri: «${origin}». Faqat aniq https:// manba (masalan https://panel.example.uz) ruxsat etiladi; panel shu serverdan ochilsa qiymat bo'sh qoldiriladi`);
  }
  return origins;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** So'rov shu kompyuterning o'zidan kelganmi. Teskari proksi orqali kelgani (u ham 127.0.0.1 dan ulanadi) lokal hisoblanmaydi. */
export function isLocalRequest(req: FastifyRequest): boolean {
  const forwarded = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip'].some((h) => req.headers[h] !== undefined);
  return !forwarded && LOOPBACK.has(req.socket.remoteAddress ?? '');
}
