import { type Permission, ROLE_LABELS_UZ } from '@pos-med/domain';
import { Field, useAction, useActivity, useTableCards } from '@pos-med/ui';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { type Session, allowed, api, getToken, logout, setToken, setUnauthorizedHandler } from './api.ts';
import { AdminPage } from './pages/Admin.tsx';
import { AlertsPage, AuditPage, Dashboard } from './pages/Dashboard.tsx';
import { DocumentEditor, DocumentsPage } from './pages/Documents.tsx';
import { EdoPage } from './pages/Edo.tsx';
import { OrdersPage } from './pages/Orders.tsx';
import { PartnersPage, ProductsPage } from './pages/Catalog.tsx';
import { ReportsPage, SalesPage } from './pages/Sales.tsx';
import { StockPage } from './pages/Stock.tsx';

interface Route {
  path: string;
  label: string;
  group: string;
  permission: Permission;
  render: (session: Session, param: string | null) => ReactNode;
}

const ROUTES: Route[] = [
  { path: 'bosh', label: 'Bosh sahifa', group: '', permission: 'stock.read', render: (s) => <Dashboard session={s} /> },
  { path: 'kirim', label: 'Kirim', group: 'Ombor', permission: 'stock.read', render: (s, p) => (p ? <DocumentEditor session={s} kind="receipt" id={p} /> : <DocumentsPage session={s} kind="receipt" />) },
  { path: 'ehf', label: 'EHF (Didox)', group: 'Ombor', permission: 'edo.use', render: (s) => <EdoPage session={s} /> },
  { path: 'buyurtma', label: 'Buyurtma (distribyutor)', group: 'Ombor', permission: 'orders.use', render: (s) => <OrdersPage session={s} /> },
  { path: 'qoldiq', label: 'Qoldiq va narxlar', group: 'Ombor', permission: 'stock.read', render: (s) => <StockPage session={s} /> },
  { path: 'kochirish', label: 'Ko\'chirish', group: 'Ombor', permission: 'stock.read', render: (s, p) => (p ? <DocumentEditor session={s} kind="transfer" id={p} /> : <DocumentsPage session={s} kind="transfer" />) },
  { path: 'chiqarish', label: 'Hisobdan chiqarish', group: 'Ombor', permission: 'stock.read', render: (s, p) => (p ? <DocumentEditor session={s} kind="write_off" id={p} /> : <DocumentsPage session={s} kind="write_off" />) },
  { path: 'qaytarish', label: 'Yetkazib beruvchiga qaytarish', group: 'Ombor', permission: 'stock.read', render: (s, p) => (p ? <DocumentEditor session={s} kind="supplier_return" id={p} /> : <DocumentsPage session={s} kind="supplier_return" />) },
  { path: 'inventarizatsiya', label: 'Inventarizatsiya', group: 'Ombor', permission: 'stock.read', render: (s, p) => (p ? <DocumentEditor session={s} kind="inventory" id={p} /> : <DocumentsPage session={s} kind="inventory" />) },
  { path: 'sotuvlar', label: 'Cheklar', group: 'Savdo', permission: 'sales.read', render: (s) => <SalesPage session={s} /> },
  { path: 'hisobotlar', label: 'Hisobotlar', group: 'Savdo', permission: 'reports.read', render: (s) => <ReportsPage session={s} /> },
  { path: 'tovarlar', label: 'Tovarlar', group: 'Ma\'lumotnomalar', permission: 'catalog.read', render: (s) => <ProductsPage session={s} /> },
  { path: 'kontragentlar', label: 'Kontragentlar', group: 'Ma\'lumotnomalar', permission: 'catalog.read', render: (s) => <PartnersPage session={s} /> },
  { path: 'ogohlantirishlar', label: 'Ogohlantirishlar', group: 'Nazorat', permission: 'stock.read', render: (s) => <AlertsPage session={s} /> },
  { path: 'audit', label: 'Harakatlar jurnali', group: 'Nazorat', permission: 'audit.read', render: () => <AuditPage /> },
  { path: 'sozlamalar', label: 'Sozlamalar', group: 'Nazorat', permission: 'org.manage', render: (s) => <AdminPage session={s} /> },
];

/** Telefondagi pastki qator (icon — 24×24 chiziqli belgi). */
const TABS = [
  { path: 'bosh', label: 'Bosh', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  { path: 'qoldiq', label: 'Qoldiq', icon: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8' },
  { path: 'kirim', label: 'Kirim', icon: 'M12 4v11M7 10l5 5 5-5M5 20h14' },
  { path: 'sotuvlar', label: 'Cheklar', icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5' },
];
const TabIcon = (props: { d: string }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={props.d} /></svg>;

export const go = (path: string) => {
  window.location.hash = `#/${path}`;
};

function useHash(): [string, string | null] {
  const read = (): [string, string | null] => {
    const [path = 'bosh', param = null] = window.location.hash.replace(/^#\/?/, '').split('/');
    return [path || 'bosh', param];
  };
  const [value, setValue] = useState(read);
  useEffect(() => {
    const on = () => setValue(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return value;
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(getToken()));
  const [path, param] = useHash();
  /** Sessiya serverda tugagan (harakatsizlik, umumiy muddat, parol yoki rol o'zgarishi): kirish oynasida sababi aytiladi. */
  const [expired, setExpired] = useState(false);
  useActivity(() => { if (session) void api('GET', '/auth/me').catch(() => undefined); });
  const [menuOpen, setMenuOpen] = useState(false);
  useTableCards();
  // Telefon va planshetda yon menyu tortma: bo'lim tanlangach yoki Esc bosilganda yopiladi.
  useEffect(() => setMenuOpen(false), [path, param]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const load = useCallback(async () => {
    try {
      const me = await api('GET', '/auth/me');
      const structure = await api('GET', '/branches');
      setSession({ ...me, ...structure });
    } catch {
      setToken(null);
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (getToken()) setExpired(true);
      setToken(null);
      setSession(null);
    });
    if (getToken()) void load();
  }, [load]);

  if (loading) return <div className="login"><div className="muted">Yuklanmoqda…</div></div>;
  if (!session) return <Login expired={expired} onDone={async () => { await load(); setExpired(false); }} />;

  // Tarifga kirmaydigan bo'limlar menyuda ko'rsatilmaydi.
  const lacks = (module: 'edo' | 'reports' | 'orders') => Boolean(session.license && !session.license.modules.includes(module));
  const routes = ROUTES.filter((r) => allowed(session, r.permission) && !(r.path === 'ehf' && lacks('edo')) && !(r.path === 'buyurtma' && lacks('orders')) && !(r.path === 'hisobotlar' && lacks('reports')));
  const route = routes.find((r) => r.path === path) ?? routes[0]!;
  const groups = [...new Set(routes.map((r) => r.group))];

  return (
    <div className="shell has-drawer">
      <header className="appbar">
        <button className="burger" aria-label="Menyu" aria-expanded={menuOpen} aria-controls="nav" onClick={() => setMenuOpen(true)}>
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 6h16M3 11h16M3 16h16" /></svg>
        </button>
        <span className="title">{route.label}</span>
      </header>
      <div className={`nav-backdrop${menuOpen ? ' open' : ''}`} onClick={() => setMenuOpen(false)} />
      <nav id="nav" className={`nav${menuOpen ? ' open' : ''}`}>
        <div className="brand">POS Med</div>
        <div className="org">{session.org.name}<br />STIR {session.org.tin}</div>
        {groups.map((g) => (
          <div key={g}>
            {g && <div className="group">{g}</div>}
            {routes.filter((r) => r.group === g).map((r) => (
              <a key={r.path} href={`#/${r.path}`} className={r.path === route.path ? 'on' : ''} onClick={() => setMenuOpen(false)}>{r.label}</a>
            ))}
          </div>
        ))}
        <div className="me">
          <b>{session.user.fullName}</b>
          <div>{ROLE_LABELS_UZ[session.user.role]}</div>
          <button className="btn sm" onClick={() => void logout().finally(() => { setExpired(false); setSession(null); })}>Chiqish</button>
        </div>
      </nav>
      <main className="main" key={`${route.path}/${param ?? ''}`}>
        {session.license?.warning && (
          <div className={`alert ${session.license.stage === 'active' ? 'warn' : 'danger'}`} style={{ marginBottom: 16 }}>
            <b>Obuna:</b> {session.license.message}
          </div>
        )}
        {route.render(session, param)}
      </main>
      {/* Telefon: eng ko'p ochiladigan bo'limlar bosh barmoq ostida; qolgan hammasi — «Menyu» da. */}
      <nav className="tabbar" aria-label="Asosiy bo'limlar">
        {TABS.filter((t) => routes.some((r) => r.path === t.path)).map((t) => (
          <a key={t.path} href={`#/${t.path}`} className={t.path === route.path ? 'on' : ''} aria-current={t.path === route.path ? 'page' : undefined}><TabIcon d={t.icon} />{t.label}</a>
        ))}
        <button className={TABS.some((t) => t.path === route.path) ? '' : 'on'} aria-controls="nav" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><TabIcon d="M4 7h16M4 12h16M4 17h16" />Menyu</button>
      </nav>
    </div>
  );
}

function Login(props: { expired: boolean; onDone: () => Promise<void> }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, run] = useAction();
  const submit = () => run(async () => {
    const result = await api<{ token: string }>('POST', '/auth/login', { login, password });
    setToken(result.token);
    await props.onDone();
  });
  return (
    <div className="login">
      <div className="card stack">
        <div>
          <h1>POS Med</h1>
          <p className="muted">Dorixona boshqaruv paneli</p>
        </div>
        {props.expired && <div className="alert warn">Sessiya tugadi, qayta kiring.</div>}
        <Field label="Login"><input className="input" value={login} autoFocus autoComplete="username" onChange={(e) => setLogin(e.target.value)} /></Field>
        <Field label="Parol"><input className="input" type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} /></Field>
        <button className="btn primary" disabled={busy || !login || !password} onClick={submit}>Kirish</button>
      </div>
    </div>
  );
}
