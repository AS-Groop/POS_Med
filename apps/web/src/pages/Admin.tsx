import { ROLES, ROLE_LABELS_UZ } from '@pos-med/domain';
import { Field, Modal, dateTimeUz, useAction } from '@pos-med/ui';
import { useState } from 'react';
import { LOCATION_KIND, type Session, api, useLoad } from '../api.ts';

export function AdminPage(props: { session: Session }) {
  const [tab, setTab] = useState<'users' | 'registers' | 'structure' | 'rules'>('users');
  const tabs: [typeof tab, string][] = [['users', 'Foydalanuvchilar'], ['registers', 'Kassalar'], ['structure', 'Filiallar va joylar'], ['rules', 'Qoidalar']];
  return (
    <div>
      <div className="page-head"><h1>Sozlamalar</h1></div>
      <div className="tabs">{tabs.map(([key, label]) => <button key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab === 'users' && <Users session={props.session} />}
      {tab === 'registers' && <Registers session={props.session} />}
      {tab === 'structure' && <Structure session={props.session} />}
      {tab === 'rules' && <Rules session={props.session} />}
    </div>
  );
}

function Users(props: { session: Session }) {
  const { data, reload } = useLoad<{ items: any[] }>('/users');
  const [editing, setEditing] = useState<any | null>(null);
  const [busy, run] = useAction();
  const set = (patch: object) => setEditing({ ...editing, ...patch });
  const save = () => run(async () => {
    if (editing.id) await api('PATCH', `/users/${editing.id}`, { fullName: editing.fullName, role: editing.role, branchId: editing.branchId || null, active: editing.active, ...(editing.password ? { password: editing.password } : {}) });
    else await api('POST', '/users', { login: editing.login, fullName: editing.fullName, password: editing.password, role: editing.role, branchId: editing.branchId || null });
    setEditing(null);
    reload();
  }, 'Saqlandi');
  return (
    <div className="stack">
      <div><button className="btn primary" onClick={() => setEditing({ login: '', fullName: '', password: '', role: 'pharmacist', branchId: '', active: true })}>Yangi foydalanuvchi</button></div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>F.I.Sh.</th><th>Login</th><th>Rol</th><th>Filial</th><th>Holat</th></tr></thead>
          <tbody>{(data?.items ?? []).map((u) => (
            <tr key={u.id} className="clickable" onClick={() => setEditing({ ...u, branchId: u.branchId ?? '', password: '' })}>
              <td><b>{u.fullName}</b></td><td>{u.login}</td><td>{ROLE_LABELS_UZ[u.role as keyof typeof ROLE_LABELS_UZ]}</td>
              <td className="small">{props.session.branches.find((b) => b.id === u.branchId)?.name ?? 'Barcha filiallar'}</td>
              <td>{u.active ? <span className="badge ok">Faol</span> : <span className="badge">O'chirilgan</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {editing && (
        <Modal title={editing.id ? 'Foydalanuvchi' : 'Yangi foydalanuvchi'} onClose={() => setEditing(null)} footer={<><button className="btn" onClick={() => setEditing(null)}>Yopish</button><button className="btn primary" disabled={busy || !editing.fullName || (!editing.id && (!editing.login || !editing.password))} onClick={save}>Saqlash</button></>}>
          <div className="stack">
            <Field label="F.I.Sh."><input className="input" value={editing.fullName} onChange={(e) => set({ fullName: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="Login"><input className="input" value={editing.login} disabled={Boolean(editing.id)} autoComplete="off" onChange={(e) => set({ login: e.target.value.toLowerCase() })} /></Field>
              <Field label={editing.id ? 'Yangi parol (o\'zgartirish uchun)' : 'Parol'} hint="Kassir uchun kamida 6, mudir va egasi uchun 8 belgi"><input className="input" type="password" autoComplete="new-password" value={editing.password} onChange={(e) => set({ password: e.target.value })} /></Field>
            </div>
            <div className="grid2">
              <Field label="Rol"><select className="input" value={editing.role} onChange={(e) => set({ role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS_UZ[r]}</option>)}</select></Field>
              <Field label="Filial"><select className="input" value={editing.branchId} onChange={(e) => set({ branchId: e.target.value })}><option value="">Barcha filiallar</option>{props.session.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            </div>
            {editing.id && <label className="check"><input type="checkbox" checked={editing.active} onChange={(e) => set({ active: e.target.checked })} />Faol</label>}
          </div>
        </Modal>
      )}
    </div>
  );
}

function Registers(props: { session: Session }) {
  const { session } = props;
  const { data, reload } = useLoad<{ items: any[] }>('/registers');
  const [creating, setCreating] = useState<any | null>(null);
  const [code, setCode] = useState<{ name: string; code: string; minutes: number } | null>(null);
  const [busy, run] = useAction();
  const locationsOf = (branchId: string, kind?: string) => session.locations.filter((l) => l.branchId === branchId && l.active && (!kind || l.kind === kind));
  const open = () => {
    const branch = session.branches[0]!;
    setCreating({ name: `Kassa ${(data?.items.length ?? 0) + 1}`, branchId: branch.id, saleLocationId: locationsOf(branch.id, 'sale')[0]?.id ?? '', quarantineLocationId: locationsOf(branch.id, 'quarantine')[0]?.id ?? '' });
  };
  return (
    <div className="stack">
      <div><button className="btn primary" onClick={open}>Yangi kassa</button></div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Kassa</th><th>Filial</th><th>Holat</th><th>Oxirgi aloqa</th><th>Versiya</th><th /></tr></thead>
          <tbody>{(data?.items ?? []).map((r) => (
            <tr key={r.id}>
              <td><b>{r.name}</b></td><td className="small">{session.branches.find((b) => b.id === r.branchId)?.name}</td>
              <td>{!r.active ? <span className="badge">O'chirilgan</span> : r.activatedAt ? <span className="badge ok">Faollashtirilgan</span> : <span className="badge warn">Faollashtirilmagan</span>}</td>
              <td className="small">{dateTimeUz(r.lastSeenAt)}</td><td className="small">{r.appVersion ?? '—'}</td>
              <td className="num">
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn sm" disabled={busy || !r.active} onClick={() => (!r.activatedAt || confirm('Yangi kod berilsa, kassaning joriy ulanishi bekor bo\'ladi. Davom etilsinmi?')) && run(async () => { const res = await api('POST', `/registers/${r.id}/activation-code`); setCode({ name: r.name, code: res.code, minutes: res.expiresInMinutes }); reload(); })}>Faollashtirish kodi</button>
                  <button className="btn sm" disabled={busy} onClick={() => run(async () => { await api('PATCH', `/registers/${r.id}`, { active: !r.active }); reload(); })}>{r.active ? 'O\'chirish' : 'Yoqish'}</button>
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>
        {data?.items.length === 0 && <div className="empty">Kassa yo'q.</div>}
      </div>
      {creating && (
        <Modal title="Yangi kassa" onClose={() => setCreating(null)} footer={<><button className="btn" onClick={() => setCreating(null)}>Yopish</button><button className="btn primary" disabled={busy || !creating.name || !creating.saleLocationId || !creating.quarantineLocationId} onClick={() => run(async () => { await api('POST', '/registers', creating); setCreating(null); reload(); }, 'Kassa yaratildi')}>Yaratish</button></>}>
          <div className="stack">
            <Field label="Nomi"><input className="input" value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} /></Field>
            <Field label="Filial"><select className="input" value={creating.branchId} onChange={(e) => setCreating({ ...creating, branchId: e.target.value, saleLocationId: locationsOf(e.target.value, 'sale')[0]?.id ?? '', quarantineLocationId: locationsOf(e.target.value, 'quarantine')[0]?.id ?? '' })}>{session.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            <Field label="Sotadigan joy" hint="Kassa faqat shu joydagi qoldiqni ko'radi va sotadi"><select className="input" value={creating.saleLocationId} onChange={(e) => setCreating({ ...creating, saleLocationId: e.target.value })}>{locationsOf(creating.branchId).filter((l) => l.kind !== 'quarantine').map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Qaytgan tovar joyi (karantin)"><select className="input" value={creating.quarantineLocationId} onChange={(e) => setCreating({ ...creating, quarantineLocationId: e.target.value })}>{locationsOf(creating.branchId, 'quarantine').map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          </div>
        </Modal>
      )}
      {code && (
        <Modal title={`${code.name}: faollashtirish kodi`} onClose={() => setCode(null)} footer={<button className="btn primary" onClick={() => setCode(null)}>Yopish</button>}>
          <div className="stack" style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: '0.25em', fontFamily: 'Consolas, monospace' }}>{code.code}</div>
            <p className="muted">Kodni kassa kompyuteridagi dasturga kiriting. Kod bir martalik va {code.minutes} daqiqa amal qiladi; bu oynani yopgach qayta ko'rsatilmaydi.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Structure(props: { session: Session }) {
  const { session } = props;
  const [busy, run] = useAction();
  const [branch, setBranch] = useState<{ name: string; address: string } | null>(null);
  const [location, setLocation] = useState<{ branchId: string; name: string; kind: string } | null>(null);
  const reloadPage = () => window.location.reload();
  return (
    <div className="stack">
      <div className="row"><button className="btn primary" onClick={() => setBranch({ name: '', address: '' })}>Yangi filial</button><button className="btn" onClick={() => setLocation({ branchId: session.branches[0]!.id, name: '', kind: 'storage' })}>Yangi joy</button></div>
      {session.branches.map((b) => (
        <div key={b.id} className="card">
          <h2>{b.name}</h2>
          <p className="muted small" style={{ marginBottom: 10 }}>{b.address}</p>
          <div className="row wrap">{session.locations.filter((l) => l.branchId === b.id).map((l) => <span key={l.id} className="badge accent">{l.name} · {LOCATION_KIND[l.kind]}</span>)}</div>
        </div>
      ))}
      {branch && (
        <Modal title="Yangi filial" onClose={() => setBranch(null)} footer={<><button className="btn" onClick={() => setBranch(null)}>Yopish</button><button className="btn primary" disabled={busy || !branch.name || !branch.address} onClick={() => run(async () => { await api('POST', '/branches', branch); reloadPage(); })}>Yaratish</button></>}>
          <div className="stack">
            <div className="alert info small">Filial bilan birga uchta joy yaratiladi: savdo zali, zaxira ombor va karantin.</div>
            <Field label="Nomi"><input className="input" value={branch.name} onChange={(e) => setBranch({ ...branch, name: e.target.value })} /></Field>
            <Field label="Manzil" hint="Chekda hisob-kitob manzili sifatida chiqadi"><input className="input" value={branch.address} onChange={(e) => setBranch({ ...branch, address: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
      {location && (
        <Modal title="Yangi joy" onClose={() => setLocation(null)} footer={<><button className="btn" onClick={() => setLocation(null)}>Yopish</button><button className="btn primary" disabled={busy || !location.name} onClick={() => run(async () => { await api('POST', '/locations', location); reloadPage(); })}>Yaratish</button></>}>
          <div className="stack">
            <Field label="Filial"><select className="input" value={location.branchId} onChange={(e) => setLocation({ ...location, branchId: e.target.value })}>{session.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            <Field label="Nomi"><input className="input" value={location.name} onChange={(e) => setLocation({ ...location, name: e.target.value })} /></Field>
            <Field label="Turi"><select className="input" value={location.kind} onChange={(e) => setLocation({ ...location, kind: e.target.value })}>{Object.entries(LOCATION_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Qonunchilikka bog'liq qoidalar: kodni o'zgartirmasdan sozlanadi, har bir o'zgarish jurnalga yoziladi. */
function Rules(props: { session: Session }) {
  const [s, setS] = useState(props.session.org.settings);
  const [busy, run] = useAction();
  const num = (group: string, key: string, label: string, scale = 1, hint?: string) => (
    <Field label={label} hint={hint}><input className="input num" type="number" value={s[group][key] / scale} onChange={(e) => setS({ ...s, [group]: { ...s[group], [key]: Math.round(Number(e.target.value) * scale) } })} /></Field>
  );
  const bool = (group: string, key: string, label: string) => (
    <label className="check"><input type="checkbox" checked={s[group][key]} onChange={(e) => setS({ ...s, [group]: { ...s[group], [key]: e.target.checked } })} />{label}</label>
  );
  return (
    <div className="stack">
      <div className="alert warn small">Bu qiymatlar amaldagi qonunchilikka mos bo'lishi kerak. O'zgartirishdan oldin huquqshunos yoki buxgalter bilan tekshiring; har bir o'zgarish harakatlar jurnaliga yoziladi va kassalarga keyingi sinxronda yetib boradi.</div>
      <div className="card stack">
        <h2>Narx belgilash</h2>
        <div className="grid3">
          {num('pricing', 'rxRetailMarkupCapBp', 'Retsept dorilariga chakana ustama chegarasi, %', 100)}
          {num('receipt', 'defaultMarkupBp', 'Narx taklifi uchun standart ustama, %', 100)}
          {num('receipt', 'priceRoundTo', 'Narxni yaxlitlash qadami, so\'m', 100)}
        </div>
        <div className="row wrap" style={{ gap: 20 }}>{bool('pricing', 'referentIncludesVat', 'Referent narx QQSni o\'z ichiga oladi')}{bool('pricing', 'allowBelowCost', 'Kirim narxidan past sotishga ruxsat')}</div>
      </div>
      <div className="card stack">
        <h2>Kassa</h2>
        <div className="grid3">
          <Field label="Retsept dorisini retseptsiz sotish"><select className="input" value={s.salePolicy.rxPolicy} onChange={(e) => setS({ ...s, salePolicy: { ...s.salePolicy, rxPolicy: e.target.value } })}><option value="require">Taqiqlash (retsept ma'lumoti majburiy)</option><option value="warn">Faqat ogohlantirish</option><option value="off">Tekshirmaslik</option></select></Field>
          {num('salePolicy', 'maxDiscountBp', 'Kassir bera oladigan chegirma, %', 100)}
          {num('salePolicy', 'expiryWarnDays', 'Muddat ogohlantirishi, kun')}
          {num('offline', 'limitHours', 'Oflayn ish chegarasi, soat', 1, 'Operator talabi: 24 soat')}
          {num('offline', 'warnBeforeHours', 'Bloklashdan oldin ogohlantirish, soat')}
        </div>
        {bool('salePolicy', 'requireMarkingCodes', 'Markirovkalangan tovarni DataMatrix kodsiz sotishni taqiqlash')}
      </div>
      <div className="card stack">
        <h2>Kirim</h2>
        <div className="grid3">{num('receipt', 'minDaysToExpiry', 'Qisqa muddat ogohlantirishi, kun')}</div>
        {bool('receipt', 'requireMarkingCodes', 'Markirovkalangan tovar kirimida har bir qadoq kodi majburiy')}
      </div>
      <div><button className="btn primary" disabled={busy} onClick={() => run(async () => { await api('PATCH', '/org/settings', s); }, 'Qoidalar saqlandi')}>Saqlash</button></div>
    </div>
  );
}
