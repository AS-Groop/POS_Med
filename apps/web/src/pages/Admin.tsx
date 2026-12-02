import { ROLES, ROLE_LABELS_UZ, tashkentDate } from '@pos-med/domain';
import { Field, Modal, dateTimeUz, dateUz, useAction } from '@pos-med/ui';
import { useEffect, useRef, useState } from 'react';
import { LOCATION_KIND, type Session, api, download, getToken, todayIso, useLoad } from '../api.ts';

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
          <thead><tr><th>Kassa</th><th>Seriya raqami</th><th>Filial</th><th>Holat</th><th>Oxirgi aloqa</th><th>Versiya</th><th /></tr></thead>
          <tbody>{(data?.items ?? []).map((r) => (
            <tr key={r.id}>
              <td><b>{r.name}</b></td><td className="small mono">{r.serial}</td><td className="small">{session.branches.find((b) => b.id === r.branchId)?.name}</td>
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
          <Field label="Retsept dorisini retseptsiz sotish" hint="943-son qaror (PF-191): faqat «Taqiqlash» qarorga mos"><select className="input" value={s.salePolicy.rxPolicy} onChange={(e) => setS({ ...s, salePolicy: { ...s.salePolicy, rxPolicy: e.target.value } })}><option value="require">Taqiqlash (elektron retsept ID majburiy)</option><option value="warn">Faqat ogohlantirish</option><option value="off">Tekshirmaslik</option></select></Field>
          <Field label="Guvohnomasi bekor qilingan dori"><select className="input" value={s.salePolicy.annulledRegPolicy ?? 'block'} onChange={(e) => setS({ ...s, salePolicy: { ...s.salePolicy, annulledRegPolicy: e.target.value } })}><option value="block">Sotishni to'xtatish</option><option value="warn">Faqat ogohlantirish</option><option value="off">Tekshirmaslik</option></select></Field>
          {num('salePolicy', 'maxDiscountBp', 'Kassir bera oladigan chegirma, %', 100)}
          {num('salePolicy', 'expiryWarnDays', 'Muddat ogohlantirishi, kun')}
          {num('offline', 'limitHours', 'Oflayn ish chegarasi, soat', 1, "943-son qaror: ko'pi bilan 48 soat")}
          {num('offline', 'warnBeforeHours', 'Bloklashdan oldin ogohlantirish, soat')}
        </div>
        {bool('salePolicy', 'requireMarkingCodes', "Kirim qilinmagan (bazada yo'q) markirovka kodi bilan sotishni taqiqlash")}
        <div className="alert info small">
          943-son qaror bo'yicha kassada sozlanmaydigan qoidalar: markirovkalangan tovar DataMatrix kodisiz sotilmaydi, bitta chekda bir xil kod
          ikki marta bo'lmaydi, muddati o'tgan yoki ko'rsatilmagan
          tovar sotilmaydi, MXIK kodi yoki shtrix-kodi yo'q tovarga chek urilmaydi, kassa 48 soatdan ortiq oflayn ishlamaydi.
        </div>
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
const ASL_STATUS: Record<string, string> = {
  RECEIVED: 'Buyurtma qilingan (hali qo\'llanmagan)', APPLIED: 'Qadoqqa surilgan, muomalaga kiritilmagan', INTRODUCED: 'Muomalada (sotish mumkin)',
  WITHDRAWN: 'Muomaladan chiqarilgan (sotilgan)', WRITTEN_OFF: 'Hisobdan chiqarilgan',
};
const ASL_EXT: Record<string, string> = {
  WAIT_SHIPMENT: 'Qabulni kutmoqda (EHF tasdiqlanmagan)', CONNECTED: 'Bog\'langan kod bor', INSERT_INTO_ACC: 'Agregat kodga kiritilgan',
  CUSTOMS_ISSUED: 'Bojxonada rasmiylashtirilmoqda', CUSTOMS_ACCEPTED: 'Bojxonadan o\'tgan', ACC_AGGREGATED: 'Agregatsiyalangan', ACC_DISAGGREGATED: 'Agregatsiyadan chiqarilgan',
};
const MARK_STATUS: Record<string, string> = { in_stock: 'Omborda', opened: 'Qadoq ochilgan', sold: 'Sotilgan', returned: 'Qaytarilgan', written_off: 'Hisobdan chiqarilgan', supplier_returned: 'Yetkazib beruvchiga qaytarilgan' };
// Quyidagi lug'atlar Open API v1.45.0 §13 ma'lumotnomalaridan (docs/ASL-BELGISI.md 8-bo'lim). Ro'yxatda yo'q qiymat asl kodi bilan ko'rsatiladi.
const ASL_PACKAGE: Record<string, string> = { UNIT: 'Iste\'mol qadog\'i', GROUP: 'Guruh qadog\'i', SET: 'To\'plam', BOX_LV_1: 'Transport qutisi (1-daraja)', BOX_LV_2: 'Transport qutisi (2-daraja)', ACC: 'Agregat kod' };
const ASL_EVENT: Record<string, string> = {
  EMISSION: 'Kod yaratildi', ENROLLMENT: 'Kod ro\'yxatga olindi', VALIDATION: 'Kod tekshirildi (bosma sifati)', UTILISATION: 'Qadoqqa surildi', PAYMENT: 'Kod uchun to\'lov',
  INTRODUCTION: 'Muomalaga kiritildi', WITHDRAW: 'Muomaladan chiqarildi (sotuv)', RETURN: 'Xaridordan qaytarildi', OWNER_CHANGE: 'Egasi o\'zgardi',
  WRITE_OFF: 'Hisobdan chiqarildi', DROPOUT: 'Hisobdan chiqarildi', OWNER_RETURN: 'Yetkazib beruvchiga qaytarildi', REVERSAL: 'Jo\'natish bekor qilindi',
  STOCK_UPDATE: 'Inventarizatsiya', CHANGE_PARENT: 'Qadoq (ota kod) o\'zgardi', UPDATE_CHILDREN: 'Qadoq tarkibi o\'zgardi', CUSTOMS_CONTROL: 'Bojxona nazorati',
  CODE_CORRECTION: 'Kod ma\'lumoti tuzatildi', EXTERNAL_ENROLLMENT: 'Tashqi kod ro\'yxatga olindi',
};
const ASL_DOC: Record<string, string> = {
  SALES_RECEIPT: 'Savdo cheki', REFUND_RECEIPT: 'Qaytarish cheki', WITHDRAWAL: 'Muomaladan chiqarish', WRITE_OFF_NOTICE: 'Hisobdan chiqarish bildirishnomasi',
  STOCK_REPORT: 'Qoldiq hisoboti', ORIGINAL_INVOICE: 'EHF (asl)', ADDITIONAL_INVOICE: 'EHF (qo\'shimcha)', CORRECTED_INVOICE: 'EHF (tuzatilgan)', CANCELLED_INVOICE: 'EHF (bekor qilingan)',
  OWNER_CHANGE_NOTICE: 'Egasi o\'zgarishi bildirishnomasi', TRANSPORT_CODE_DISAGGREGATION: 'Transport qutisini ochish', TRANSFER_REQUEST: 'O\'tkazish so\'rovi',
  ORIGINAL_CUSTOMS_DECLARATION: 'Bojxona deklaratsiyasi', CUSTOMS_CODE_REGISTRATION: 'Bojxonada kodni ro\'yxatga olish',
};
const ASL_REASON: Record<string, string> = {
  RECEIPT_SALE: 'Chek bo\'yicha sotuv', RETAIL: 'Chakana savdo', FREE_PRESCRIPTION: 'Bepul retsept', MEDICAL_PURPOSE: 'Tibbiy maqsadda', EXPIRATION: 'Muddati o\'tgan',
  PRODUCT_RECALL: 'Muomaladan qaytarib olingan', DEFECT: 'Nuqson', LOSS: 'Yo\'qolgan', DESTRUCTION: 'Yo\'q qilingan', AUTO_DISAGGREGATED: 'Ochilgan qadoqdan sotuv',
  INVENTORY: 'Inventarizatsiya', DISTANCE: 'Masofaviy savdo', RECEIPT_RETURN: 'Chek bo\'yicha qaytarish', RETAIL_RETURN: 'Chakana qaytarish',
};
const ASL_RELEASE: Record<string, string> = { IMPORT: 'Import', LOCAL: 'Mahalliy ishlab chiqarish', PRODUCTION: 'Mahalliy ishlab chiqarish', REMAINS: 'Qoldiqlarni markirovkalash', REMARK: 'Qayta markirovka' };
const COUNTRY: Record<string, string> = {
  UZ: 'O\'zbekiston', RU: 'Rossiya', KZ: 'Qozog\'iston', BY: 'Belarus', UA: 'Ukraina', IN: 'Hindiston', PK: 'Pokiston', BD: 'Bangladesh', CN: 'Xitoy', KR: 'Janubiy Koreya',
  JP: 'Yaponiya', TR: 'Turkiya', IR: 'Eron', JO: 'Iordaniya', EG: 'Misr', DE: 'Germaniya', FR: 'Fransiya', IT: 'Italiya', ES: 'Ispaniya', PT: 'Portugaliya', GB: 'Buyuk Britaniya',
  IE: 'Irlandiya', NL: 'Niderlandiya', BE: 'Belgiya', CH: 'Shveytsariya', AT: 'Avstriya', SI: 'Sloveniya', HR: 'Xorvatiya', HU: 'Vengriya', PL: 'Polsha', CZ: 'Chexiya',
  SK: 'Slovakiya', BG: 'Bolgariya', RO: 'Ruminiya', RS: 'Serbiya', GR: 'Gretsiya', CY: 'Kipr', MT: 'Malta', LV: 'Latviya', LT: 'Litva', EE: 'Estoniya', SE: 'Shvetsiya',
  DK: 'Daniya', FI: 'Finlyandiya', NO: 'Norvegiya', GE: 'Gruziya', AM: 'Armaniston', AZ: 'Ozarbayjon', KG: 'Qirg\'iziston', TJ: 'Tojikiston', TM: 'Turkmaniston',
  US: 'AQSh', CA: 'Kanada', IL: 'Isroil', AE: 'BAA', SA: 'Saudiya Arabistoni', VN: 'Vyetnam', ID: 'Indoneziya', MY: 'Malayziya', SG: 'Singapur', AR: 'Argentina', BR: 'Braziliya', MX: 'Meksika', AU: 'Avstraliya',
};
/** Hodisa tafsilotidagi maydon nomlari (§9.1 `eventDescription`). */
const ASL_EVENT_FIELD: Record<string, string> = {
  withdrawalReason: 'Sabab', returnReason: 'Qaytarish sababi', price: 'Narx (QQS bilan)', vatRate: 'QQS, %', partialQuantity: 'Qolgan miqdor', changedPartialQuantity: 'O\'zgargan miqdor',
  receiverTin: 'Oluvchi', ownerTin: 'Egasi', principalTin: 'Topshiruvchi', actualParentCode: 'Qadoqqa joylandi', formerParentCode: 'Qadoqdan chiqarildi',
  originalReleaseMethod: 'Kiritish usuli', printQualityClass: 'Bosma sifati', manufacturerCountry: 'Mamlakat', addedApplicationIdentifier: 'Qo\'shilgan ma\'lumot',
  maxPackageCapacity: 'Qadoq sig\'imi', actuallyPacked: 'Joylandi', actuallyRemoved: 'Olindi', emptyPackage: 'Bo\'sh qadoq', childrenWriteOff: 'Ichidagilar bilan',
  chargeId: 'To\'lov', extendedStatus: 'Qo\'shimcha holat', productSeries: 'Seriya', productionDate: 'Ishlab chiqarilgan', expirationDate: 'Muddat',
  productSeriesBefore: 'Avvalgi seriya', productionDateBefore: 'Avvalgi ishlab chiqarilgan', expirationDateBefore: 'Avvalgi muddat', manufacturerCountryBefore: 'Avvalgi mamlakat',
  customsDeclaration: 'Bojxona deklaratsiyasi', firstWithdrawCodeStateUnchanged: 'Chekda holat o\'zgarmagan',
};
const dict = (map: Record<string, string>, code: string | null | undefined) => (code ? (map[code] ? `${map[code]} (${code})` : code) : null);
const country = (code: string | null | undefined) => (code ? COUNTRY[code.toUpperCase()] ? `${COUNTRY[code.toUpperCase()]} (${code})` : code : null);
/** Asl Belgisi sanasi (UTC) → Toshkent sanasi; muddat 18:59Z ko'rinishida keladi. */
const aslDate = (iso: string | null | undefined) => (iso ? dateUz(tashkentDate(iso)) : null);
const partyText = (p: { tin: string | null; name: string | null } | null | undefined) => (p ? [p.name, p.tin ? `STIR ${p.tin}` : null].filter(Boolean).join(' · ') : null);
const eventValue = (key: string, value: string) =>
  key === 'withdrawalReason' || key === 'returnReason' ? dict(ASL_REASON, value)
  : key === 'originalReleaseMethod' ? dict(ASL_RELEASE, value)
  : key === 'manufacturerCountry' || key === 'manufacturerCountryBefore' ? country(value)
  : key === 'extendedStatus' ? dict(ASL_EXT, value)
  : /Date(Before)?$/.test(key) ? aslDate(value)
  : value;

/**
 * Asl Belgisi kartochkasidagi mahsulot fotosurati (§10.4). Tugun orqali tokenli so'rov bilan olinadi (oddiy <img src> token
 * yubora olmaydi), bosilsa yangi oynada to'liq o'lchamda ochiladi. Olinmasa — fayl nomi va sababi.
 */
function AslPhoto(props: { file: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    const token = getToken();
    fetch(`/api/asl/product-file/${encodeURIComponent(props.file)}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
      .then(async (res) => {
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as any).error?.message ?? `HTTP ${res.status}`);
        objectUrl = URL.createObjectURL(await res.blob());
        if (!cancelled) setUrl(objectUrl);
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [props.file]);
  if (error) return <span className="muted small">Rasm olinmadi ({props.file}): {error}</span>;
  if (!url) return <span className="muted small">Rasm yuklanmoqda…</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" title="To'liq o'lchamda ochish">
      <img src={url} alt="Mahsulot fotosurati" style={{ maxHeight: 160, maxWidth: 220, objectFit: 'contain', border: '1px solid var(--border)', borderRadius: 6, background: '#fff' }} />
    </a>
  );
}

/**
 * «Kodni sinash»: hech qanday hujjat yaratmasdan bitta markirovka kodini skanerlab, u haqda olish mumkin bo'lgan hamma narsani ko'rish:
 * koddan o'qilgani, Asl Belgisi (§9.1 ommaviy, §9.2 batafsil — egasi bo'lsak, §9.3 egalik, §9.4 haqiqiylik, §10.2/§10.3 tovar
 * kartochkasi, §12.1 tashkilot nomlari), dorilar ma'lumotnomasi (Milliy katalog + Davlat reyestri) va bizning baza.
 * Skaner kodni Enter bilan yuboradi; GS ajratuvchisi yo'qolgan bo'lsa ham kod tiklanadi (cleanScan).
 */
function AslInspect(props: { configured: boolean }) {
  const [code, setCode] = useState('');
  const [result, setResult] = useState<any | null>(null);
  const [busy, run] = useAction();
  const ref = useRef<HTMLInputElement>(null);
  const inspect = (text: string) => run(async () => {
    if (!text.trim()) return;
    setResult(await api('POST', '/asl/inspect', { code: text }));
    setCode('');
    ref.current?.focus();
  });
  const row = (label: string, value: React.ReactNode) => (
    <tr><td className="muted" style={{ width: 230 }}>{label}</td><td style={{ wordBreak: 'break-word' }}>{value ?? '—'}</td></tr>
  );
  /** Qiymati bo'lmasa qator umuman chiqmaydi (ixtiyoriy maydonlar uchun). */
  const opt = (label: string, value: React.ReactNode) => (value === null || value === undefined || value === '' ? null : row(label, value));
  const r = result;
  const info = r?.evaluation?.info;
  const verdict = r?.evaluation?.verdict as string | undefined;
  const d = r?.details?.code;
  const card = r?.details?.card;
  const history: any[] = r?.details?.history ?? [];
  const ref2 = r?.local?.reference;
  const aggUnits = d ? (d.aggregateCategories as { unitsNumber: number }[]).reduce((s, x) => s + x.unitsNumber, 0) : 0;
  const owner = !info ? null
    : !info.found ? 'Asl Belgisida bunday kod yo\'q'
    : info.ownedByUs === true ? `Siz${d?.owner?.name ? ` — ${d.owner.name}` : ''} (STIR ${r.tin})`
    : info.ownedByUs === false ? `Boshqa tashkilot (sizning STIRingiz ${r.tin} emas; Asl Belgisi boshqa egani oshkor qilmaydi)`
    : 'Ma\'lum emas';
  return (
    <div className="card stack">
      <h2>Kodni sinash</h2>
      <p className="muted small">Qadoqdagi DataMatrix kodni skanerlang: kod va dori haqida olish mumkin bo'lgan hamma ma'lumot (Asl Belgisi, dorilar ma'lumotnomasi, bizning baza) shu yerda ko'rinadi. Hech qanday hujjat yaratilmaydi, qoldiq o'zgarmaydi.</p>
      {!props.configured && <div className="alert warn small">Asl Belgisi ulanmagan: koddan o'qilgan ma'lumot, dorilar ma'lumotnomasi va bizning bazamiz ko'rinadi. Asl Belgisi javobi uchun yuqorida API kalitini kiriting.</div>}
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="grow">
          <Field label="Markirovka kodi">
            <input ref={ref} className="input" autoFocus value={code} placeholder="Skanerlang yoki kodni joylang va Enter bosing" style={{ fontFamily: 'Consolas, monospace' }}
              onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void inspect(code); } }} />
          </Field>
        </div>
        <button className="btn primary" disabled={busy || !code.trim()} onClick={() => inspect(code)}>Tekshirish</button>
      </div>
      {r && (
        <div className="stack">
          {!r.decoded.recognized ? (
            <div className="alert danger small">Kod markirovka kodi sifatida tanilmadi. Skaner DataMatrix kodni to'liq o'qiganini tekshiring (Kassa → Skaner sinovi).</div>
          ) : r.evaluation && (
            <div className={`alert ${verdict === 'ok' ? 'ok' : verdict === 'negative' ? 'danger' : 'warn'} small`}>
              <b>{verdict === 'ok' ? 'Asl Belgisi: kod tasdiqlandi' : verdict === 'negative' ? 'Asl Belgisi: salbiy natija' : 'Asl Belgisidan javob olinmadi'}</b>
              {r.evaluation.error && <div>{r.evaluation.error}</div>}
              {(r.evaluation.issues ?? []).map((i: any, n: number) => <div key={n}>{i.severity === 'negative' ? '• ' : 'ⓘ '}{i.message}</div>)}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, alignItems: 'start' }}>
            <div>
              <h3>Asl Belgisida (kod)</h3>
              <table className="table"><tbody>
                {row('Holati', info?.status ? `${ASL_STATUS[info.status] ?? info.status} (${info.status})` : null)}
                {info?.extendedStatus && row('Qo\'shimcha holat', dict(ASL_EXT, info.extendedStatus))}
                {row('Egasi', owner)}
                {row('Qadoq turi', dict(ASL_PACKAGE, info?.packageType))}
                {row('Yaroqlilik muddati', info?.expirationDate ? dateUz(info.expirationDate) : null)}
                {row('Seriya (partiya)', info?.productSeries)}
                {row('Himoya qismi (kripto)', info?.verified === true ? 'Haqiqiy' : info?.verified === false ? 'Haqiqiy EMAS' : 'Tekshirilmadi')}
                {r.connected && row('Tovar (Asl Belgisi kartochkasi)', r.product?.error ? <span className="muted">{r.product.error}</span> : r.product ? `${r.product.name ?? '—'}${r.product.productGroup ? ` · ${r.product.productGroup}` : ''}${r.product.status ? ` · ${r.product.status}` : ''}` : null)}
                {info?.children?.length > 0 && row('Ichidagi kodlar', `${info.children.length} ta`)}
                {d && <>
                  {opt('Emitent (kodni buyurtma qilgan)', partyText(d.issuer))}
                  {opt('Xizmat ko\'rsatuvchi', partyText(d.contractor))}
                  {opt('Ishlab chiqarilgan sana', aslDate(d.productionDate))}
                  {opt('Ishlab chiqarilgan mamlakat', country(d.manufacturerCountry))}
                  {opt('Muomalaga kiritish usuli', dict(ASL_RELEASE, d.originalReleaseMethod))}
                  {opt('Kod yaratilgan', d.emissionDate ? dateTimeUz(d.emissionDate) : null)}
                  {opt('Muomalaga chiqarilgan', d.issueDate ? dateTimeUz(d.issueDate) : null)}
                  {opt('Qadoqqa surilgan', d.utilisationDate ? dateTimeUz(d.utilisationDate) : null)}
                  {opt('Bojxona deklaratsiyasi', d.customsDeclaration ? [d.customsDeclaration.number, aslDate(d.customsDeclaration.date), d.customsDeclaration.authorityCode ? `post ${d.customsDeclaration.authorityCode}` : null].filter(Boolean).join(' · ') : null)}
                  {opt('Ota qadoq (quti) kodi', d.parentCode)}
                  {opt('Ichidagi iste\'mol qadoqlari', aggUnits > 0 ? `${aggUnits} ta${d.actuallyPacked ? ` (to'g'ridan-to'g'ri ichida ${d.actuallyPacked} ta kod)` : ''}` : d.actuallyPacked ? `${d.actuallyPacked} ta kod` : null)}
                  {opt('Muomaladan chiqarilgan', d.withdrawalDate || d.withdrawalReason ? [d.withdrawalDate ? dateTimeUz(d.withdrawalDate) : null, dict(ASL_REASON, d.withdrawalReason)].filter(Boolean).join(' · ') : null)}
                  {opt('Qisman sotuvdan qolgan miqdor', d.partialQuantity)}
                  {opt('Qaytarilgan', d.returnDate || d.returnReason ? [d.returnDate ? dateTimeUz(d.returnDate) : null, dict(ASL_REASON, d.returnReason)].filter(Boolean).join(' · ') : null)}
                  {opt('Tovar toifasi', d.categoryId ? (card?.category?.code === d.categoryId && card.category.name ? `${card.category.name} (${d.categoryId})` : d.categoryId) : null)}
                  {opt('Kod shabloni', d.template)}
                  {d.isHadExtendedCode === true && row('Kengaytirilgan kod', 'Bor (qo\'shimcha ma\'lumot guruhlari bilan)')}
                </>}
              </tbody></table>
            </div>
            <div>
              <h3>Koddan o'qildi</h3>
              <table className="table"><tbody>
                {row('GTIN', r.decoded.gtin)}
                {row('Seriya raqami (21)', r.decoded.serial)}
                {row('Muddat (17)', r.decoded.expiry ? dateUz(r.decoded.expiry) : null)}
                {opt('Partiya (10)', r.decoded.batch)}
                {row('Chek uchun kod (label)', r.decoded.fiscalLabel)}
                {row('Himoya qismi (91/92)', r.decoded.hasCrypto ? 'Bor' : 'Yo\'q')}
              </tbody></table>
              <h3 style={{ marginTop: 12 }}>Bizning bazada</h3>
              <table className="table"><tbody>
                {row('Tovar kartochkasi', r.local.product ? `${r.local.product.name}${r.local.product.marked ? '' : ' (markirovkali deb belgilanmagan!)'}` : 'Bu GTIN bilan tovar yo\'q')}
                {opt('MXIK', r.local.product?.mxikCode)}
                {row('Kod', r.local.marking ? `${MARK_STATUS[r.local.marking.status] ?? r.local.marking.status}${r.local.marking.location ? ` · ${r.local.marking.location}` : ''} · seriya ${r.local.marking.series} · ${dateUz(r.local.marking.expiry_date)}` : 'Kirim qilinmagan')}
                {r.local.marking && row('Qadoqda qolgan', `${r.local.marking.units_left}`)}
              </tbody></table>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, alignItems: 'start' }}>
            {r.connected && (
              <div>
                <h3>Tovar kartochkasi (Asl Belgisi)</h3>
                {!card ? (
                  <p className="muted small">{r.raw?.productSearch?.error ?? 'Asl Belgisida bu GTIN bilan tovar kartochkasi topilmadi.'}</p>
                ) : (
                  <table className="table"><tbody>
                    {row('Nomi', card.name)}
                    {opt('Nomi (ruscha)', card.nameRu)}
                    {row('GTIN', card.gtin)}
                    {opt('Kartochka egasi (ishlab chiqaruvchi / importyor)', partyText(card.applicant))}
                    {opt('Tovar guruhi', card.productGroup ? [card.productGroup.name, card.productGroup.code ? `(${card.productGroup.code})` : null].filter(Boolean).join(' ') : null)}
                    {opt('Toifa', card.category ? [card.category.name, card.category.code ? `(${card.category.code})` : null].filter(Boolean).join(' ') : null)}
                    {opt('TN VED', card.tnved ? [card.tnved.code, card.tnved.name].filter(Boolean).join(' — ') : null)}
                    {opt('Qadoq turi', card.packageType ? card.packageType.name ?? dict(ASL_PACKAGE, card.packageType.code?.toUpperCase()) : null)}
                    {opt('Kartochka holati', card.status ? [card.status.name, card.status.code ? `(${card.status.code})` : null].filter(Boolean).join(' ') : null)}
                    {(card.attributes as any[]).map((a, i) => (
                      <tr key={`a${i}`}>
                        <td className="muted">{a.name}</td>
                        <td style={{ wordBreak: 'break-word' }}>
                          {a.files ? <div className="row wrap" style={{ gap: 8 }}>{(a.files as string[]).map((f) => <AslPhoto key={f} file={f} />)}</div> : <>{a.value}{a.unit ? ` ${a.unit}` : ''}</>}
                        </td>
                      </tr>
                    ))}
                    {opt('Kartochka yaratilgan', card.createdAt ? dateTimeUz(card.createdAt) : null)}
                    {opt('Oxirgi o\'zgarish', card.updatedAt ? dateTimeUz(card.updatedAt) : null)}
                    {card.languagesComplete.length > 0 && row('To\'ldirilgan tillar', card.languagesComplete.join(', '))}
                  </tbody></table>
                )}
                {card && r.raw?.productCard && !r.raw.productCard.ok && <p className="muted small">To'liq kartochka (atributlar) olinmadi: {r.raw.productCard.error}</p>}
              </div>
            )}
            <div>
              <h3>Dorilar ma'lumotnomasida</h3>
              {!ref2 ? (
                <p className="muted small">Milliy katalog va Davlat reyestri ma'lumotnomasida bu shtrix-kod topilmadi{r.local.product?.mxikCode ? ' (kartochkadagi MXIK bo\'yicha ham)' : ''}.</p>
              ) : (
                <table className="table"><tbody>
                  {ref2.annulled && <tr><td colSpan={2}><span className="badge danger">Davlat ro'yxatidan o'tganligi to'g'risidagi guvohnoma bekor qilingan</span></td></tr>}
                  {ref2.matchedBy === 'mxik' && <tr><td colSpan={2} className="muted small">Shtrix-kod bo'yicha topilmadi — tovar kartochkasidagi MXIK bo'yicha ko'rsatilmoqda.</td></tr>}
                  {row('Savdo nomi', ref2.regName && ref2.regName !== ref2.name ? `${ref2.name} (reyestrda: ${ref2.regName})` : ref2.name)}
                  {opt('Ishlab chiqaruvchi', ref2.regMaker ?? ref2.maker)}
                  {opt('Mamlakat', ref2.regCountry)}
                  {opt('Shakli, dozasi, qadog\'i', ref2.form)}
                  {opt('Dozasi (reyestr)', ref2.regDosage)}
                  {opt('Qadoqdagi soni', ref2.packSize ? `${ref2.packSize}${ref2.unitName ? ` ${ref2.unitName}` : ''}` : null)}
                  {opt('Qadoq yozuvi (katalog)', ref2.packText)}
                  {opt('Xalqaro nomi (MNN)', ref2.regInn ?? ref2.inn)}
                  {opt('ATX', ref2.regAtc ?? ref2.atc)}
                  {row('MXIK', ref2.mxikCode)}
                  {opt('Shtrix-kod (katalog)', ref2.gtin)}
                  {opt('Davlat ro\'yxatidan o\'tganlik guvohnomasi', ref2.regNumber ? `${ref2.regNumber}${ref2.regValidUntil ? ` · ${dateUz(ref2.regValidUntil)} gacha` : ''}` : null)}
                  {opt('Berilish tartibi', ref2.rx === 'rx' ? 'Retsept bo\'yicha' : ref2.rx === 'otc' ? 'Retseptsiz' : null)}
                  {opt('Soliq imtiyozi ID', ref2.benefitId)}
                </tbody></table>
              )}
            </div>
          </div>

          {r.connected && r.details && (
            <div>
              <h3>Kod tarixi (Asl Belgisi)</h3>
              {history.length === 0 ? (
                <p className="muted small">Tarix bo'sh. Asl Belgisi tarixda faqat so'rov yuborgan tashkilot (siz) qilgan amallarni ko'rsatadi — boshqa ishtirokchilarning amallari bu yerda chiqmaydi.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Sana</th><th>Hodisa</th><th>Hujjat</th><th>Kimdan</th><th>Kimga</th><th>Holat</th><th>Tafsilot</th></tr></thead>
                    <tbody>
                      {history.map((h, i) => (
                        <tr key={i}>
                          <td style={{ whiteSpace: 'nowrap' }}>{dateTimeUz(h.businessDate ?? h.date)}</td>
                          <td>{dict(ASL_EVENT, h.eventType) ?? '—'}{h.stateChanged === false && <div className="muted small">holat o'zgarmagan</div>}</td>
                          <td>{dict(ASL_DOC, h.documentType) ?? '—'}{h.externalDocId && <div className="muted small">{h.externalDocId}</div>}</td>
                          <td>{partyText(h.sender) ?? '—'}</td>
                          <td>{partyText(h.receiver) ?? '—'}</td>
                          <td>{[h.status ? ASL_STATUS[h.status] ?? h.status : null, h.extendedStatus ? ASL_EXT[h.extendedStatus] ?? h.extendedStatus : null].filter(Boolean).join(' · ') || '—'}</td>
                          <td className="small">{Object.entries(h.details as Record<string, string>).map(([k, v]) => <div key={k}><span className="muted">{ASL_EVENT_FIELD[k] ?? k}:</span> {eventValue(k, v)}</div>)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {history.length > 0 && <p className="muted small" style={{ marginTop: 6 }}>Tarixda faqat sizning tashkilotingiz qilgan amallar ko'rinadi (Asl Belgisi cheklovi).</p>}
            </div>
          )}

          {r.raw && (
            <details>
              <summary className="small">Asl Belgisi javoblari (ishlovsiz, mutaxassis uchun)</summary>
              <pre style={{ fontSize: 11, maxHeight: 420, overflow: 'auto', background: 'var(--bg-soft, #f5f6f7)', padding: 10, borderRadius: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{JSON.stringify(r.raw, null, 2)}</pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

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

      <AslInspect configured={Boolean(data.configured)} />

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
