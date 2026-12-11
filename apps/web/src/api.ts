/** Markaziy server API mijozi. Token faqat shu brauzer oynasi xotirasida (sessionStorage) saqlanadi. */
import { type LicenseStatus, type Permission, type Role, can } from '@pos-med/domain';
import { useCallback, useEffect, useState } from 'react';

const TOKEN_KEY = 'posmed.token';
let onUnauthorized: () => void = () => undefined;
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (token: string | null) => (token ? sessionStorage.setItem(TOKEN_KEY, token) : sessionStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: any,
  ) {
    super(message);
  }
}

export async function api<T = any>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, options: { background?: boolean } = {}): Promise<T> {
  const token = getToken();
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(options.background ? { 'x-background': '1' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Server bilan aloqa yo\'q');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') onUnauthorized();
    const details = data.error?.details;
    // Hujjatni o'tkazishdagi xatolar ro'yxati bitta xabarga yig'iladi.
    const list: string[] = Array.isArray(details?.errors) ? details.errors.map((e: { message: string }) => e.message) : [];
    throw new ApiError(response.status, data.error?.code ?? 'ERROR', list.length ? list.slice(0, 6).join('\n') : (data.error?.message ?? `Xato: HTTP ${response.status}`), details);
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

/** Faylni yuklab oladi (eksport). Token sarlavhada ketishi uchun oddiy havola o'rniga fetch ishlatiladi. */
export async function download(path: string, filename: string): Promise<void> {
  const token = getToken();
  const response = await fetch(`/api${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new ApiError(response.status, 'DOWNLOAD', 'Faylni yuklab bo\'lmadi');
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const qs = (params: Record<string, string | number | boolean | null | undefined>): string => {
  const parts = Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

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

export interface Session {
  user: { id: string; login: string; fullName: string; role: Role; branchId: string | null };
  org: { id: string; name: string; tin: string; vatPayer: boolean; settings: any };
  /** Obuna holati; null — litsenziya nazorati yoqilmagan. */
  license: LicenseStatus | null;
  branches: { id: string; name: string; address: string; active: boolean }[];
  locations: { id: string; branchId: string; name: string; kind: 'sale' | 'storage' | 'quarantine' | 'fridge'; active: boolean }[];
}

export const allowed = (session: Session, permission: Permission): boolean => can(session.user.role, permission);
export const todayIso = (): string => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
export const LOCATION_KIND: Record<string, string> = { sale: 'Savdo zali', storage: 'Zaxira ombor', quarantine: 'Karantin', fridge: 'Sovutgich' };
