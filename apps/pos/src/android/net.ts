/**
 * Yadroning tarmog'i: so'rov WebView dan emas, Java'dan ketadi (tugunda CORS yopiq va shunday qolishi kerak — X4).
 * Shifrlanmagan `http://` faqat dorixonaning ichki tarmog'iga; internetdagi manzil — faqat `https://`.
 */
import { native } from './native.ts';

const waiting = new Map<number, (raw: string) => void>();
let nextId = 1;

export function isPrivateHost(host: string): boolean {
  if (host === 'localhost') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}

export function installHttpCallback(): void {
  (globalThis as { __kassaHttp?: (id: number) => void }).__kassaHttp = (id) => {
    const raw = native().httpTake(id);
    const done = waiting.get(id);
    waiting.delete(id);
    done?.(raw);
  };
}

export const nativeFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isPrivateHost(url.hostname))) {
    throw new TypeError("Internetdagi server manzili https:// bilan boshlanishi kerak");
  }
  const id = nextId++;
  const raw = await new Promise<string>((resolve, reject) => {
    const signal = init?.signal;
    const abort = () => {
      waiting.delete(id);
      reject(signal!.reason);
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
    waiting.set(id, (text) => {
      signal?.removeEventListener('abort', abort);
      resolve(text);
    });
    native().http(id, init?.method ?? 'GET', url.href, JSON.stringify(init?.headers ?? {}), (init?.body as string | null | undefined) ?? null);
  });
  const res = JSON.parse(raw) as { status?: number; body?: string; error?: string };
  if (res.error !== undefined || !res.status) throw new TypeError(res.error ?? 'Tarmoq xatosi');
  return new Response(res.status === 204 || res.status === 304 ? null : (res.body ?? ''), { status: res.status });
};
