/** Kassa va veb-panel uchun umumiy kichik komponentlar. */
import { formatSom, somToTiyin } from '@pos-med/domain';
import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isTouch } from './responsive.ts';

export { COMPACT, PHONE, TOUCH, isTouch, useActivity, useMedia, useTableCards } from './responsive.ts';

export const money = (tiyin: number | null | undefined): string => (tiyin === null || tiyin === undefined ? '—' : formatSom(tiyin, { trimZeroTiyin: true }));

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', onKey);
    // Dialog ochilganda fokus birinchi maydonga o'tadi (klaviatura bilan ishlash uchun).
    // Sensorli ekranda oynaning o'ziga: aks holda ekran klaviaturasi chiqib, oynani yopib qo'yadi.
    if (isTouch()) ref.current?.focus();
    else ref.current?.querySelector<HTMLElement>('[data-autofocus], input, select, textarea, button.primary')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`modal${props.wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={props.title} tabIndex={-1} ref={ref}>
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="btn ghost sm modal-close" onClick={props.onClose} aria-label="Yopish">
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

export function Field(props: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="field">
      <span className="label">{props.label}</span>
      {props.children}
      {props.hint && <span className="small muted">{props.hint}</span>}
    </div>
  );
}

/** So'mda kiritiladigan summa maydoni; qiymat tiyinda (yoki bo'sh bo'lsa null). */
export function MoneyInput(props: { value: number | null; onChange: (tiyin: number | null) => void; disabled?: boolean; className?: string; autoFocus?: boolean; placeholder?: string; onEnter?: () => void }) {
  const [text, setText] = useState(props.value === null ? '' : formatSom(props.value, { trimZeroTiyin: true }));
  const last = useRef(props.value);
  useEffect(() => {
    if (props.value !== last.current) {
      last.current = props.value;
      setText(props.value === null ? '' : formatSom(props.value, { trimZeroTiyin: true }));
    }
  }, [props.value]);
  return (
    <input
      className={`input num ${props.className ?? ''}`}
      inputMode="decimal"
      value={text}
      disabled={props.disabled}
      autoFocus={props.autoFocus && !isTouch()}
      placeholder={props.placeholder ?? '0'}
      data-autofocus={props.autoFocus ? '' : undefined}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => e.key === 'Enter' && props.onEnter?.()}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === '') {
          last.current = null;
          props.onChange(null);
          return;
        }
        try {
          const tiyin = somToTiyin(raw);
          last.current = tiyin;
          props.onChange(tiyin);
        } catch {
          // noto'g'ri yozuv: foydalanuvchi terishni tugatguncha oldingi qiymat saqlanadi
        }
      }}
    />
  );
}

interface Toast { id: number; text: string; error: boolean }
const ToastContext = createContext<(text: string, error?: boolean) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

export function ToastProvider(props: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), error ? 7000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {props.children}
      <div className="toast-area" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.error ? ' error' : ''}`}>{t.text}</div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** Asinxron amalni bajaradi: band holatini kuzatadi va xatoni xabar qilib ko'rsatadi. */
export function useAction(): [boolean, <T>(fn: () => Promise<T>, success?: string) => Promise<T | undefined>] {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setBusy(true);
      try {
        const result = await fn();
        if (success) toast(success);
        return result;
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Kutilmagan xato', true);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return [busy, run];
}

export function dateUz(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export function dateTimeUz(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
