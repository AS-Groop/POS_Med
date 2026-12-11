/** Markaziy server API mijozi (operator paneli). Token faqat shu brauzer oynasida saqlanadi. */
import { useCallback, useEffect, useState } from 'react';

const TOKEN_KEY = 'posmed.operator.token';
let onUnauthorized: () => void = () => undefined;
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);
export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (token: string | null) => (token ? sessionStorage.setItem(TOKEN_KEY, token) : sessionStorage.removeItem(TOKEN_KEY));

export async function api<T = any>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown, options: { background?: boolean } = {}): Promise<T> {
  const token = getToken();
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(options.background ? { 'x-background': '1' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Server bilan aloqa yo\'q');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') onUnauthorized();
    throw new Error(data.error?.message ?? `Xato: HTTP ${response.status}`);
  }
  return data as T;
}

/** «Chiqish»: avval serverdagi sessiya bekor qilinadi; aloqa bo'lmasa ham token shu brauzerdan o'chiriladi. */
export async function logout(): Promise<void> {
  try {
    await api('POST', '/auth/logout');
  } catch {
    // Sessiya allaqachon tugagan yoki aloqa yo'q: serverda u harakatsizlik bo'yicha o'zi yopiladi.
  } finally {
    setToken(null);
  }
}

/** Ma'lumotni yuklaydi; `reload()` qayta yuklaydi, `poll()` — davriy yangilash (server sessiyasini uzaytirmaydi). */
export function useLoad<T>(path: string | null, deps: unknown[] = []): { data: T | null; error: string | null; reload: () => void; poll: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState({ n: 0, background: false });
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    api<T>('GET', path, undefined, { background: tick.background })
      .then((d) => !cancelled && (setData(d), setError(null)))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [path, tick, ...deps]);
  return {
    data,
    error,
    reload: useCallback(() => setTick((t) => ({ n: t.n + 1, background: false })), []),
    poll: useCallback(() => setTick((t) => ({ n: t.n + 1, background: true })), []),
  };
}

export interface Operator { id: string; fullName: string; role: 'admin' | 'billing' | 'support' }
export const ROLE: Record<string, string> = { admin: 'Administrator', billing: 'Hisob-kitob', support: 'Qo\'llab-quvvatlash' };
export const STAGE: Record<string, { cls: string; label: string }> = {
  active: { cls: 'ok', label: 'Faol' },
  grace: { cls: 'warn', label: 'Imtiyozli davr' },
  restricted: { cls: 'danger', label: 'Cheklangan' },
  suspended: { cls: 'danger', label: 'To\'xtatilgan' },
};
export const MODULE: Record<string, string> = { edo: 'EHF (Didox)', reports: 'Hisobotlar', multi_branch: 'Bir nechta filial', orders: 'Buyurtma' };
export const canBill = (op: Operator) => op.role === 'admin' || op.role === 'billing';

/** "3 daqiqa oldin" ko'rinishidagi nisbiy vaqt. */
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'hech qachon';
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'hozirgina';
  if (minutes < 60) return `${minutes} daqiqa oldin`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} soat oldin`;
  return `${Math.floor(minutes / 1440)} kun oldin`;
}
