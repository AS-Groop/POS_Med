import { Field, Modal, MoneyInput, dateTimeUz, money, useAction, useActivity } from '@pos-med/ui';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { MODULE, type Operator, ROLE, STAGE, ago, api, canBill, getToken, logout, setToken, setUnauthorizedHandler, useLoad } from './api.ts';
import { DidoxPage } from './Didox.tsx';
import { DistributorDetail, DistributorsPage, OrdersPage, TelegramPage } from './Orders.tsx';
import { TenantDetail, TenantsPage } from './Tenants.tsx';

export const go = (path: string) => {
  window.location.hash = `#/${path}`;
};

function useHash(): [string, string | null] {
  const read = (): [string, string | null] => {
    const [path = 'holat', param = null] = window.location.hash.replace(/^#\/?/, '').split('/');
    return [path || 'holat', param];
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
  const [operator, setOperator] = useState<Operator | null>(null);
  const [loading, setLoading] = useState(Boolean(getToken()));
  const [path, param] = useHash();
  /** Sessiya serverda tugagan (harakatsizlik, umumiy muddat, parol yoki rol o'zgarishi): kirish oynasida sababi aytiladi. */
  const [expired, setExpired] = useState(false);
  useActivity(() => { if (operator) void api('GET', '/auth/me').catch(() => undefined); });

  const load = useCallback(async () => {
    try {
      setOperator((await api('GET', '/auth/me')).operator);
    } catch {
      setToken(null);
      setOperator(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (getToken()) setExpired(true);
      setToken(null);
      setOperator(null);
    });
    if (getToken()) void load();
  }, [load]);

  if (loading) return <div className="login"><div className="muted">Yuklanmoqda…</div></div>;
  if (!operator) return <Login expired={expired} onDone={async () => { await load(); setExpired(false); }} />;

  const routes: { path: string; label: string; show: boolean; render: () => ReactNode }[] = [
    { path: 'holat', label: 'Umumiy holat', show: true, render: () => <Overview /> },
    { path: 'dorixonalar', label: 'Dorixonalar', show: true, render: () => (param ? <TenantDetail id={param} operator={operator} /> : <TenantsPage operator={operator} />) },
    { path: 'tariflar', label: 'Tariflar', show: true, render: () => <Plans operator={operator} /> },
    { path: 'didox', label: 'Didox (EHF)', show: true, render: () => <DidoxPage operator={operator} /> },
    { path: 'distribyutorlar', label: 'Distribyutorlar', show: true, render: () => (param ? <DistributorDetail id={param} operator={operator} /> : <DistributorsPage operator={operator} />) },
    { path: 'buyurtmalar', label: 'Buyurtmalar', show: true, render: () => <OrdersPage /> },
    { path: 'telegram', label: 'Telegram bot', show: true, render: () => <TelegramPage operator={operator} /> },
    { path: 'operatorlar', label: 'Operatorlar', show: operator.role === 'admin', render: () => <Operators me={operator} /> },
    { path: 'jurnal', label: 'Harakatlar jurnali', show: operator.role === 'admin', render: () => <Audit /> },
  ].filter((r) => r.show);
  const route = routes.find((r) => r.path === path) ?? routes[0]!;

  return (
    <div className="shell">
      <nav className="nav">
        <div className="brand">POS Med</div>
        <div className="org">Operator paneli</div>
        {routes.map((r) => <a key={r.path} href={`#/${r.path}`} className={r.path === route.path ? 'on' : ''}>{r.label}</a>)}
        <div className="me">
          <b>{operator.fullName}</b>
          <div>{ROLE[operator.role]}</div>
          <button className="btn sm" onClick={() => void logout().finally(() => { setExpired(false); setOperator(null); })}>Chiqish</button>
        </div>
      </nav>
      <main className="main" key={`${route.path}/${param ?? ''}`}>{route.render()}</main>
    </div>
  );
}

function Login(props: { expired: boolean; onDone: () => Promise<void> }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, run] = useAction();
  const submit = () => run(async () => {
    setToken((await api<{ token: string }>('POST', '/auth/login', { login, password })).token);
    await props.onDone();
  });
  return (
    <div className="login">
      <div className="card stack">
        <div><h1>POS Med</h1><p className="muted">Operator paneli</p></div>
        {props.expired && <div className="alert warn">Sessiya tugadi, qayta kiring.</div>}
        <Field label="Login"><input className="input" value={login} autoFocus autoComplete="username" onChange={(e) => setLogin(e.target.value)} /></Field>
        <Field label="Parol"><input className="input" type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} /></Field>
        <button className="btn primary" disabled={busy || !login || !password} onClick={submit}>Kirish</button>
      </div>
    </div>
  );
}

/** Barcha dorixonalar bo'yicha yig'ma holat va e'tibor talab qiladiganlar ro'yxati. */
function Overview() {
  const { data, error, poll } = useLoad<any>('/overview');
  useEffect(() => {
    const timer = setInterval(poll, 30_000);
    return () => clearInterval(timer);
  }, [poll]);
  if (error) return <div className="alert danger">{error}</div>;
  if (!data) return <div className="empty">Yuklanmoqda…</div>;
  return (
    <div className="stack">
      <div className="page-head"><h1>Umumiy holat</h1><span className="muted small">Har 30 soniyada yangilanadi</span></div>
      <div className="grid4">
        <div className="card stat"><span className="label">Dorixonalar</span><span className="value">{data.tenants}</span><span className="small muted">faol obuna: {data.byStage.active}</span></div>
        <div className="card stat"><span className="label">Muddati yaqin / imtiyozli / cheklangan / to'xtatilgan</span><span className="value">{data.expiringSoon} / {data.byStage.grace} / {data.byStage.restricted} / {data.byStage.suspended}</span></div>
        <div className="card stat"><span className="label">Tugunlar onlayn</span><span className="value">{data.nodes.online} / {data.nodes.total}</span><span className="small muted">ulanmagan: {data.nodes.neverEnrolled}</span></div>
        <div className="card stat"><span className="label">Bugungi savdo (barcha dorixonalar, so'm)</span><span className="value">{money(data.todaySales)}</span><span className="small muted">kritik ogohlantirishlar: {data.criticalAlerts}</span></div>
      </div>
      <div className="card flush">
        <div style={{ padding: '12px 16px' }}><h2>E'tibor talab qiladi</h2></div>
        {data.attention.length === 0 ? <div className="empty">Hammasi joyida.</div> : (
          <table className="table">
            <thead><tr><th>Dorixona</th><th>Obuna</th><th>Aloqa</th><th>Kritik ogohlantirishlar</th></tr></thead>
            <tbody>
              {data.attention.map((t: any) => (
                <tr key={t.id} className="clickable" onClick={() => go(`dorixonalar/${t.id}`)}>
                  <td><b>{t.name}</b><div className="small muted">STIR {t.tin}</div></td>
                  <td><span className={`badge ${STAGE[t.stage]!.cls}`}>{STAGE[t.stage]!.label}</span> <span className="small muted">{t.paidUntil} gacha{t.daysLeft !== null && t.stage === 'active' ? ` · ${t.daysLeft} kun qoldi` : ''}</span></td>
                  <td>{t.enrolledCount === 0 ? <span className="badge">Ulanmagan</span> : t.onlineCount === t.enrolledCount ? <span className="badge ok">Onlayn</span> : <span className="badge warn">Oflayn · {ago(t.lastSeenAt)}</span>}</td>
                  <td>{t.criticalAlerts > 0 ? <span className="badge danger">{t.criticalAlerts}</span> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

const EMPTY_PLAN = { code: '', name: '', priceMonth: 0 as number | null, modules: [] as string[], maxRegisters: 1, maxBranches: 1, active: true };

function Plans(props: { operator: Operator }) {
  const { data, reload } = useLoad<{ items: any[] }>('/plans');
  const [editing, setEditing] = useState<any | null>(null);
  const [busy, run] = useAction();
  const editable = canBill(props.operator);
  const set = (patch: object) => setEditing({ ...editing, ...patch });
  const save = () => run(async () => {
    const body = { code: editing.code, name: editing.name, priceMonth: editing.priceMonth ?? 0, modules: editing.modules, maxRegisters: Number(editing.maxRegisters), maxBranches: Number(editing.maxBranches), active: editing.active };
    if (editing.id) await api('PUT', `/plans/${editing.id}`, body);
    else await api('POST', '/plans', body);
    setEditing(null);
    reload();
  }, 'Saqlandi');
  return (
    <div>
      <div className="page-head"><h1>Tariflar</h1>{editable && <button className="btn primary" onClick={() => setEditing({ ...EMPTY_PLAN })}>Yangi tarif</button>}</div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Tarif</th><th className="num">Oylik narx</th><th>Modullar</th><th className="num">Kassalar</th><th className="num">Filiallar</th><th className="num">Dorixonalar</th></tr></thead>
          <tbody>{(data?.items ?? []).map((p) => (
            <tr key={p.id} className={editable ? 'clickable' : ''} onClick={() => editable && setEditing({ ...p })}>
              <td><b>{p.name}</b> <span className="small muted">{p.code}</span>{!p.active && <span className="badge" style={{ marginLeft: 6 }}>Faol emas</span>}</td>
              <td className="num">{money(p.priceMonth)}</td>
              <td><div className="row wrap" style={{ gap: 4 }}>{p.modules.length ? p.modules.map((m: string) => <span key={m} className="badge accent">{MODULE[m] ?? m}</span>) : <span className="muted small">faqat asosiy</span>}</div></td>
              <td className="num">{p.maxRegisters}</td><td className="num">{p.maxBranches}</td><td className="num">{p.tenantCount}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {editing && (
        <Modal title={editing.id ? 'Tarif' : 'Yangi tarif'} onClose={() => setEditing(null)} footer={<><button className="btn" onClick={() => setEditing(null)}>Yopish</button><button className="btn primary" disabled={busy || !editing.code || !editing.name} onClick={save}>Saqlash</button></>}>
          <div className="stack">
            {editing.id && <div className="alert warn small">O'zgarish shu tarifdagi barcha dorixonalarga keyingi aloqada qo'llanadi.</div>}
            <div className="grid2">
              <Field label="Nomi"><input className="input" value={editing.name} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="Kod (lotin harflari)"><input className="input" value={editing.code} onChange={(e) => set({ code: e.target.value.toLowerCase() })} /></Field>
            </div>
            <div className="grid3">
              <Field label="Oylik narx (so'm)"><MoneyInput value={editing.priceMonth} onChange={(v) => set({ priceMonth: v })} /></Field>
              <Field label="Kassalar soni"><input className="input num" type="number" min={1} value={editing.maxRegisters} onChange={(e) => set({ maxRegisters: e.target.value })} /></Field>
              <Field label="Filiallar soni"><input className="input num" type="number" min={1} value={editing.maxBranches} onChange={(e) => set({ maxBranches: e.target.value })} /></Field>
            </div>
            <div className="row wrap" style={{ gap: 18 }}>
              {Object.entries(MODULE).map(([key, label]) => (
                <label key={key} className="check"><input type="checkbox" checked={editing.modules.includes(key)} onChange={(e) => set({ modules: e.target.checked ? [...editing.modules, key] : editing.modules.filter((m: string) => m !== key) })} />{label}</label>
              ))}
              <label className="check"><input type="checkbox" checked={editing.active} onChange={(e) => set({ active: e.target.checked })} />Faol</label>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Operators(props: { me: Operator }) {
  const { data, reload } = useLoad<{ items: any[] }>('/operators');
  const [editing, setEditing] = useState<any | null>(null);
  const [busy, run] = useAction();
  const set = (patch: object) => setEditing({ ...editing, ...patch });
  const save = () => run(async () => {
    if (editing.id) await api('PATCH', `/operators/${editing.id}`, { fullName: editing.fullName, role: editing.role, active: editing.active, ...(editing.password ? { password: editing.password } : {}) });
    else await api('POST', '/operators', { login: editing.login, fullName: editing.fullName, password: editing.password, role: editing.role });
    setEditing(null);
    reload();
  }, 'Saqlandi');
  return (
    <div>
      <div className="page-head"><h1>Operatorlar</h1><button className="btn primary" onClick={() => setEditing({ login: '', fullName: '', password: '', role: 'support', active: true })}>Yangi operator</button></div>
      <div className="card flush">
        <table className="table">
          <thead><tr><th>F.I.Sh.</th><th>Login</th><th>Rol</th><th>Holat</th></tr></thead>
          <tbody>{(data?.items ?? []).map((o) => (
            <tr key={o.id} className="clickable" onClick={() => setEditing({ ...o, password: '' })}>
              <td><b>{o.fullName}</b>{o.id === props.me.id && <span className="small muted"> (siz)</span>}</td><td>{o.login}</td><td>{ROLE[o.role]}</td><td>{o.active ? <span className="badge ok">Faol</span> : <span className="badge">O'chirilgan</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {editing && (
        <Modal title={editing.id ? 'Operator' : 'Yangi operator'} onClose={() => setEditing(null)} footer={<><button className="btn" onClick={() => setEditing(null)}>Yopish</button><button className="btn primary" disabled={busy || !editing.fullName || (!editing.id && (!editing.login || editing.password.length < 10))} onClick={save}>Saqlash</button></>}>
          <div className="stack">
            <Field label="F.I.Sh."><input className="input" value={editing.fullName} onChange={(e) => set({ fullName: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="Login"><input className="input" value={editing.login} disabled={Boolean(editing.id)} autoComplete="off" onChange={(e) => set({ login: e.target.value.toLowerCase() })} /></Field>
              <Field label={editing.id ? 'Yangi parol (o\'zgartirish uchun)' : 'Parol'} hint="Kamida 10 belgi"><input className="input" type="password" autoComplete="new-password" value={editing.password} onChange={(e) => set({ password: e.target.value })} /></Field>
            </div>
            <Field label="Rol" hint="Hisob-kitob: dorixona, tarif va to'lovlar. Qo'llab-quvvatlash: kuzatuv, ulash kodi, ma'lumotni ko'rish."><select className="input" value={editing.role} onChange={(e) => set({ role: e.target.value })}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            {editing.id && <label className="check"><input type="checkbox" checked={editing.active} onChange={(e) => set({ active: e.target.checked })} />Faol</label>}
          </div>
        </Modal>
      )}
    </div>
  );
}

function Audit() {
  const { data } = useLoad<{ items: any[] }>('/audit?limit=300');
  return (
    <div>
      <div className="page-head"><h1>Harakatlar jurnali</h1></div>
      <p className="muted" style={{ marginBottom: 14 }}>Operatorlarning barcha amallari, jumladan dorixona ma'lumotini ko'rish (sababi bilan).</p>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Vaqt</th><th>Kim</th><th>Amal</th><th>Obyekt</th><th>Tafsilot</th></tr></thead>
          <tbody>{(data?.items ?? []).map((a) => (
            <tr key={a.id}>
              <td className="small" style={{ whiteSpace: 'nowrap' }}>{dateTimeUz(a.at)}</td><td>{a.operatorName ?? a.nodeName ?? '—'}</td>
              <td><span className={`badge ${a.action === 'view_data' ? 'warn' : ''}`}>{a.action}</span></td><td className="small">{a.entity}</td>
              <td className="small muted" style={{ maxWidth: 460, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={JSON.stringify(a.data)}>{JSON.stringify(a.data)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
