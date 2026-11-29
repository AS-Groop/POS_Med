import { ROLES, ROLE_LABELS_UZ } from '@pos-med/domain';
import { Field, Modal, dateTimeUz, useAction } from '@pos-med/ui';
import { useState } from 'react';
import { LOCATION_KIND, type Session, api, download, todayIso, useLoad } from '../api.ts';

export function AdminPage(props: { session: Session }) {
  const [tab, setTab] = useState<'users' | 'registers' | 'structure' | 'rules' | 'asl' | 'node'>('users');
  const tabs: [typeof tab, string][] = [['users', 'Foydalanuvchilar'], ['registers', 'Kassalar'], ['structure', 'Filiallar va joylar'], ['rules', 'Qoidalar'], ['asl', 'Asl Belgisi'], ['node', 'Obuna va ulanish']];
  return (
    <div>
      <div className="page-head"><h1>Sozlamalar</h1></div>
      <div className="tabs">{tabs.map(([key, label]) => <button key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab === 'users' && <Users session={props.session} />}
      {tab === 'registers' && <Registers session={props.session} />}
      {tab === 'structure' && <Structure session={props.session} />}
      {tab === 'rules' && <Rules session={props.session} />}
      {tab === 'asl' && <AslPanel />}
      {tab === 'node' && <NodePanel />}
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
          <Field label="Guvohnomasi bekor qilingan dori"><select className="input" value={s.salePolicy.annulledRegPolicy ?? 'block'} onChange={(e) => setS({ ...s, salePolicy: { ...s.salePolicy, annulledRegPolicy: e.target.value } })}><option value="block">Sotishni to'xtatish</option><option value="warn">Faqat ogohlantirish</option><option value="off">Tekshirmaslik</option></select></Field>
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

const ASL_MODE: [string, string][] = [['warn', 'Faqat ogohlantirish'], ['block', "To'xtatish (sotmaslik / o'tkazmaslik)"], ['off', 'Tekshirmaslik']];

/**
 * Asl Belgisi (milliy markirovka) ulanishi: dorixonaning API kaliti va tekshiruv qoidalari.
 * Kalit faqat shifrlangan holda tugunda saqlanadi, qayta ko'rsatilmaydi va kassaga tushmaydi.
 */
function AslPanel() {
  const { data, reload } = useLoad<any>('/asl/connection');
  const [env, setEnv] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [tin, setTin] = useState<string | null>(null);
  const [policy, setPolicy] = useState<any | null>(null);
  const [busy, run] = useAction();
  if (!data) return <div className="empty">Yuklanmoqda…</div>;
  const p = policy ?? data.policy;
  const currentEnv = env ?? data.env ?? 'stage';
  const save = () => run(async () => {
    const t = tin === null ? undefined : tin.trim() === '' || tin.trim() === data.orgTin ? null : tin.trim();
    await api('PUT', '/asl/connection', { env: currentEnv, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), ...(t !== undefined ? { tin: t } : {}) });
    setApiKey('');
    setTin(null);
    reload();
  }, 'Saqlandi');
  const expiring = data.configured && data.keyDaysLeft !== null && data.keyDaysLeft <= 14;
  return (
    <div className="stack">
      <div className="card stack">
        <div className="row spread">
          <h2>Ulanish</h2>
          {!data.configured ? <span className="badge">Ulanmagan</span> : data.lastCheckOk ? <span className="badge ok">Kalit tasdiqlangan</span> : <span className="badge danger">Kalit tasdiqlanmagan</span>}
        </div>
        <div className="alert info small">
          Asl Belgisi bilan bog'lanish <b>sinov holatida</b>: haqiqiy tizimda hali sinalmagan. Ulanmagan bo'lsa ham kassa va kirim avvalgidek ichki tekshiruv bilan ishlaydi;
          internet bo'lmaganda kassa kutib qolmaydi. Sotilgan kod Asl Belgisiga fiskal chek orqali boradi (bu yerdan emas).
        </div>
        {data.configured && (
          <div className="grid4">
            <div className="stat"><span className="label">Muhit</span><b>{data.env === 'prod' ? 'Ishchi' : 'Sinov'}</b></div>
            <div className="stat"><span className="label">Asl Belgisidagi STIR</span><b>{data.tin}{data.partyTin ? ' (qo\'lda)' : ''}</b></div>
            <div className="stat"><span className="label">Kalit amal qiladi</span><b>{data.keyExpiresOn ? `${dateTimeUz(data.keyExpiresOn)}${data.keyDaysLeft !== null ? ` (${data.keyDaysLeft} kun)` : ''}` : '—'}</b></div>
            <div className="stat"><span className="label">Oxirgi tekshiruv</span><b>{data.lastCheckAt ? dateTimeUz(data.lastCheckAt) : '—'}</b></div>
          </div>
        )}
        {data.lastError && <div className="alert danger small">{data.lastError}</div>}
        {expiring && <div className="alert warn small">API kaliti muddati tugashiga {data.keyDaysLeft} kun qoldi. Asl Belgisi shaxsiy kabinetida yangi kalit yaratib, shu yerga kiriting.</div>}
        {/* Uchala maydon bitta to'rda: yorliqlar va maydonlar bir chiziqda turadi, izohlar pastda bitta ro'yxatda. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, alignItems: 'start' }}>
          <Field label="Muhit">
            <select className="input" value={currentEnv} onChange={(e) => setEnv(e.target.value)}>
              <option value="stage">Sinov (xtrace.stage.aslbelgisi.uz)</option>
              <option value="prod">Ishchi (xtrace.aslbelgisi.uz)</option>
            </select>
          </Field>
          <Field label="Asl Belgisidagi STIR (ixtiyoriy)">
            <input className="input" inputMode="numeric" maxLength={14} value={tin ?? data.partyTin ?? ''} placeholder={`tashkilot STIRi: ${data.orgTin}`} onChange={(e) => setTin(e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label="API kaliti">
            <input className="input" type="password" autoComplete="off" value={apiKey} placeholder={data.configured ? "o'zgartirmaslik uchun bo'sh qoldiring" : 'kabinetdan nusxa oling'} onChange={(e) => setApiKey(e.target.value)} />
          </Field>
        </div>
        <ul className="muted small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li><b>Muhit:</b> kalit qaysi kabinetda yaratilgan bo'lsa, o'shani tanlang (ishchi yoki sinov).</li>
          <li><b>STIR:</b> bo'sh qoldirsangiz tashkilot STIRi ({data.orgTin}) ishlatiladi. Kalit boshqa STIR bilan ro'yxatdan o'tgan tashkilotniki bo'lsa, o'sha STIRni yozing.</li>
          <li><b>API kaliti:</b> Asl Belgisi kabineti → Profil → Tashkilot → Foydalanuvchilar → API kalitlar. Kalitning o'zini kiriting (kalit ID sini emas); u 90 kungacha amal qiladi va faqat bir marta ko'rsatiladi.</li>
        </ul>
        <div className="row wrap">
          <button className="btn primary" disabled={busy || (!data.configured && !apiKey.trim()) || (tin !== null && tin !== '' && !/^(\d{9}|\d{14})$/.test(tin))} onClick={save}>Saqlash va tekshirish</button>
          {data.configured && <button className="btn" disabled={busy} onClick={() => run(async () => { await api('POST', '/asl/connection/check'); reload(); })}>Qayta tekshirish</button>}
          {data.configured && <button className="btn danger" disabled={busy} onClick={() => confirm("Asl Belgisi kaliti o'chirilsinmi? Tekshiruv to'xtaydi, kassa ichki tekshiruv bilan ishlaydi.") && run(async () => { await api('DELETE', '/asl/connection'); reload(); }, "O'chirildi")}>O'chirish</button>}
        </div>
      </div>

      <div className="card stack">
        <h2>Tekshiruv qoidalari</h2>
        <p className="muted small">Faqat Asl Belgisining aniq salbiy javobi hisobga olinadi (kod sotilgan, boshqa tashkilot nomida, ro'yxatda yo'q, hisobdan chiqarilgan...). Javob kelmasa — tekshiruvsiz davom etiladi.</p>
        <div className="grid3">
          <Field label="Kassada salbiy natija"><select className="input" value={p.sale} onChange={(e) => setPolicy({ ...p, sale: e.target.value })}>{ASL_MODE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Kirimda salbiy natija"><select className="input" value={p.receipt} onChange={(e) => setPolicy({ ...p, receipt: e.target.value })}>{ASL_MODE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Kassa javobni kutadi, soniya" hint="Shundan keyin chek tekshiruvsiz davom etadi"><input className="input num" type="number" step="0.5" min="0.3" max="10" value={p.saleTimeoutMs / 1000} onChange={(e) => setPolicy({ ...p, saleTimeoutMs: Math.round(Number(e.target.value) * 1000) })} /></Field>
          <Field label="Natija yangi hisoblanadi, daqiqa"><input className="input num" type="number" min="0" value={p.cacheMinutes} onChange={(e) => setPolicy({ ...p, cacheMinutes: Math.round(Number(e.target.value)) })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={p.verifyCrypto} onChange={(e) => setPolicy({ ...p, verifyCrypto: e.target.checked })} />Kodning himoya qismini (kripto-dum) ham tekshirish — Asl Belgisi foydalanuvchisida «Observer Marking Codes» roli kerak</label>
        <div><button className="btn primary" disabled={busy || !policy} onClick={() => run(async () => { await api('PATCH', '/org/settings', { aslBelgisi: policy }); setPolicy(null); reload(); }, 'Qoidalar saqlandi. Kassalarga keyingi sinxronda yetib boradi')}>Qoidalarni saqlash</button></div>
      </div>
    </div>
  );
}

const STAGE: Record<string, { cls: string; label: string }> = {
  active: { cls: 'ok', label: 'Faol' },
  grace: { cls: 'warn', label: 'Imtiyozli davr' },
  restricted: { cls: 'danger', label: 'Cheklangan' },
  suspended: { cls: 'danger', label: 'To\'xtatilgan' },
};
const MODULE: Record<string, string> = { edo: 'EHF (Didox)', reports: 'Hisobotlar', multi_branch: 'Bir nechta filial' };

/** Markaziy serverga ulanish, obuna holati va ma'lumotni yuklab olish. */
function NodePanel() {
  const { data, reload } = useLoad<any>('/node/status');
  const [hubUrl, setHubUrl] = useState('');
  const [code, setCode] = useState('');
  const [from, setFrom] = useState(`${todayIso().slice(0, 8)}01`);
  const [to, setTo] = useState(todayIso());
  const [busy, run] = useAction();
  if (!data) return <div className="empty">Yuklanmoqda…</div>;
  const license = data.license;
  return (
    <div className="stack">
      <div className="card stack">
        <div className="row spread">
          <h2>Obuna</h2>
          {license ? <span className={`badge ${STAGE[license.stage]!.cls}`}>{STAGE[license.stage]!.label}</span> : <span className="badge">Nazorat yoqilmagan</span>}
        </div>
        {license ? (
          <>
            <div className={`alert ${license.stage === 'active' && !license.warning ? 'ok' : license.stage === 'active' ? 'warn' : 'danger'}`}>{license.message}</div>
            <div className="grid4">
              <div className="stat"><span className="label">Tarif</span><b>{license.plan ?? '—'}</b></div>
              <div className="stat"><span className="label">To'langan muddat</span><b>{license.paidUntil ?? '—'}</b></div>
              <div className="stat"><span className="label">Kassalar / filiallar chegarasi</span><b>{license.maxRegisters} / {license.modules.includes('multi_branch') ? license.maxBranches : 1}</b></div>
              <div className="stat"><span className="label">Qo'shimcha modullar</span><b>{license.modules.length ? license.modules.map((m: string) => MODULE[m] ?? m).join(', ') : 'yo\'q'}</b></div>
            </div>
          </>
        ) : (
          <p className="muted">Bu tugun markaziy serverga ulanmagan va obuna nazorati qo'llanmayapti (namoyish yoki ishlab chiqish rejimi).</p>
        )}
      </div>

      <div className="card stack">
        <div className="row spread">
          <h2>Markaziy server bilan aloqa</h2>
          {data.enrolled && <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await api('POST', '/node/sync'); reload(); if (!r.ok) throw new Error(r.error ?? 'Aloqa yo\'q'); }, 'Sinxronlandi')}>Hozir sinxronlash</button>}
        </div>
        {data.enrolled ? (
          <div className="stack">
            <div className="grid3">
              <div className="stat"><span className="label">Manzil</span><b>{data.hubUrl}</b></div>
              <div className="stat"><span className="label">Tashkilot (shartnoma bo'yicha)</span><b>{data.tenantName}</b></div>
              <div className="stat"><span className="label">Oxirgi aloqa</span><b>{dateTimeUz(data.lastContactAt)}</b></div>
            </div>
            {data.lastError && <div className="alert warn small">Oxirgi urinish: {data.lastError}. Dastur ishlashda davom etadi; aloqa tiklangach ma'lumot o'zi yuboriladi.</div>}
          </div>
        ) : (
          <div className="stack">
            <p className="muted">Xizmat ko'rsatuvchidan bir martalik ulash kodini oling. Ulangach obuna holati shu yerda ko'rinadi, ma'lumotlaringizning zaxira nusxasi esa markaziy serverga yuborib turiladi.</p>
            <div className="row wrap" style={{ alignItems: 'flex-end' }}>
              <div className="grow"><Field label="Markaziy server manzili"><input className="input" placeholder="https://..." value={hubUrl} onChange={(e) => setHubUrl(e.target.value)} /></Field></div>
              <Field label="Ulash kodi"><input className="input" style={{ width: 160, letterSpacing: '0.15em', textTransform: 'uppercase' }} maxLength={8} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></Field>
              <button className="btn primary" disabled={busy || code.length !== 8 || !hubUrl} onClick={() => run(async () => { await api('POST', '/node/enroll', { hubUrl, code }); window.location.reload(); }, 'Ulandi')}>Ulash</button>
            </div>
          </div>
        )}
      </div>

      <div className="card stack">
        <h2>Ma'lumotni yuklab olish</h2>
        <p className="muted">Ma'lumotlaringiz sizniki: obuna holatidan qat'i nazar ularni istalgan payt yuklab olishingiz mumkin (CSV, Excel'da ochiladi).</p>
        <div className="row wrap" style={{ alignItems: 'flex-end' }}>
          <button className="btn" disabled={busy} onClick={() => run(() => download('/export/products.csv', 'tovarlar.csv'))}>Tovarlar</button>
          <button className="btn" disabled={busy} onClick={() => run(() => download('/export/stock.csv', 'qoldiq.csv'))}>Qoldiq</button>
          <span className="grow" />
          <Field label="Sanadan"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Sanagacha"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <button className="btn" disabled={busy} onClick={() => run(() => download(`/export/sales.csv?from=${from}&to=${to}`, `cheklar_${from}_${to}.csv`))}>Cheklar</button>
        </div>
      </div>
    </div>
  );
}
