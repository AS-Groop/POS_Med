import { Field, Modal, MoneyInput, dateTimeUz, dateUz, money, useAction } from '@pos-med/ui';
import { useState } from 'react';
import { go } from './App.tsx';
import { MODULE, type Operator, STAGE, ago, api, canBill, useLoad } from './api.ts';

const TENANT_STATUS: Record<string, string> = { active: 'Faol', suspended: 'To\'xtatilgan (qo\'lda)', closed: 'Yopilgan' };
const METHOD: Record<string, string> = { bank: 'Bank o\'tkazmasi', cash: 'Naqd', card: 'Karta', other: 'Boshqa' };
const TABLE: Record<string, string> = {
  organizations: 'Tashkilot', branches: 'Filiallar', locations: 'Joylar', users: 'Foydalanuvchilar', registers: 'Kassalar', products: 'Tovarlar',
  product_barcodes: 'Shtrix-kodlar', partners: 'Kontragentlar', documents: 'Ombor hujjatlari', batches: 'Partiyalar', stock_balances: 'Qoldiq',
  stock_movements: 'Qoldiq harakati', marking_codes: 'Markirovka kodlari', price_history: 'Narx tarixi', shifts: 'Smenalar', cash_operations: 'Kassa amallari',
  sales: 'Cheklar', alerts: 'Ogohlantirishlar', audit_log: 'Harakatlar jurnali',
};

function Connection(props: { t: any }) {
  const { t } = props;
  if (t.enrolledCount === 0) return <span className="badge">Ulanmagan</span>;
  if (t.onlineCount === t.enrolledCount) return <span className="badge ok">Onlayn</span>;
  return <span className="badge warn">Oflayn · {ago(t.lastSeenAt)}</span>;
}

export function TenantsPage(props: { operator: Operator }) {
  const { data, reload } = useLoad<{ items: any[] }>('/tenants');
  const plans = useLoad<{ items: any[] }>('/plans');
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [creating, setCreating] = useState<any | null>(null);
  const [busy, run] = useAction();
  const items = (data?.items ?? []).filter((t) => (!q || `${t.name} ${t.tin}`.toLowerCase().includes(q.toLowerCase())) && (!stage || t.stage === stage));
  const set = (patch: object) => setCreating({ ...creating, ...patch });
  return (
    <div>
      <div className="page-head">
        <h1>Dorixonalar</h1>
        {canBill(props.operator) && <button className="btn primary" onClick={() => setCreating({ name: '', tin: '', contactName: '', phone: '', address: '', planId: plans.data?.items.find((p) => p.active)?.id ?? '', trialDays: 14 })}>Yangi dorixona</button>}
      </div>
      <div className="filters">
        <Field label="Qidiruv"><input className="input" style={{ width: 280 }} placeholder="Nomi yoki STIR" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Obuna holati"><select className="input" value={stage} onChange={(e) => setStage(e.target.value)}><option value="">Hammasi</option>{Object.entries(STAGE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
      </div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Dorixona</th><th>Tarif</th><th>Obuna</th><th>To'langan muddat</th><th>Aloqa</th><th>Versiya</th><th className="num">Bugungi savdo</th><th className="num">Kritik</th></tr></thead>
          <tbody>
            {items.map((t) => (
              <tr key={t.id} className="clickable" onClick={() => go(`dorixonalar/${t.id}`)}>
                <td><b>{t.name}</b><div className="small muted">STIR {t.tin}{t.phone ? ` · ${t.phone}` : ''}</div></td>
                <td>{t.planName}</td>
                <td><span className={`badge ${STAGE[t.stage]!.cls}`}>{STAGE[t.stage]!.label}</span></td>
                <td>{dateUz(t.paidUntil)}{t.stage === 'active' && t.daysLeft !== null && t.daysLeft <= 7 && <span className="badge warn" style={{ marginLeft: 6 }}>{t.daysLeft} kun</span>}</td>
                <td><Connection t={t} /></td>
                <td className="small">{t.appVersion ?? '—'}</td>
                <td className="num">{money(t.todaySales)}</td>
                <td className="num">{t.criticalAlerts > 0 ? <span className="badge danger">{t.criticalAlerts}</span> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && items.length === 0 && <div className="empty">Dorixona topilmadi.</div>}
      </div>
      {creating && (
        <Modal title="Yangi dorixona" onClose={() => setCreating(null)} footer={<><button className="btn" onClick={() => setCreating(null)}>Yopish</button><button className="btn primary" disabled={busy || !creating.name || !/^(\d{9}|\d{14})$/.test(creating.tin) || !creating.planId} onClick={() => run(async () => { const r = await api('POST', '/tenants', { ...creating, trialDays: Number(creating.trialDays), contactName: creating.contactName || null, phone: creating.phone || null, address: creating.address || null }); reload(); go(`dorixonalar/${r.id}`); }, 'Dorixona yaratildi')}>Yaratish</button></>}>
          <div className="stack">
            <Field label="Tashkilot nomi"><input className="input" value={creating.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="STIR (9) yoki JShShIR (14)" hint="Dorixona dasturidagi STIR bilan bir xil bo'lishi shart"><input className="input" inputMode="numeric" maxLength={14} value={creating.tin} onChange={(e) => set({ tin: e.target.value.replace(/\D/g, '') })} /></Field>
              <Field label="Tarif"><select className="input" value={creating.planId} onChange={(e) => set({ planId: e.target.value })}>{(plans.data?.items ?? []).filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.priceMonth)} so'm/oy</option>)}</select></Field>
            </div>
            <div className="grid2">
              <Field label="Mas'ul shaxs"><input className="input" value={creating.contactName} onChange={(e) => set({ contactName: e.target.value })} /></Field>
              <Field label="Telefon"><input className="input" value={creating.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
            </div>
            <Field label="Manzil"><input className="input" value={creating.address} onChange={(e) => set({ address: e.target.value })} /></Field>
            <Field label="Sinov muddati (kun)" hint="Shu kunlar davomida to'lovsiz ishlaydi"><input className="input num" type="number" min={0} max={90} value={creating.trialDays} onChange={(e) => set({ trialDays: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function TenantDetail(props: { id: string; operator: Operator }) {
  const { id, operator } = props;
  const { data, error, reload } = useLoad<any>(`/tenants/${id}`);
  const plans = useLoad<{ items: any[] }>('/plans');
  const [dialog, setDialog] = useState<null | 'pay' | 'suspend' | 'edit' | 'data' | { code: string; minutes: number; node: string }>(null);
  const [busy, run] = useAction();
  if (error) return <div className="alert danger">{error}</div>;
  if (!data) return <div className="empty">Yuklanmoqda…</div>;
  const { tenant, license, nodes, payments, licenses } = data;
  const billing = canBill(operator);
  const plan = plans.data?.items.find((p) => p.id === tenant.planId);

  return (
    <div className="stack">
      <div className="page-head">
        <div className="row"><a href="#/dorixonalar" className="btn ghost sm">← Ro'yxat</a><h1>{tenant.name}</h1><span className={`badge ${STAGE[license.stage]!.cls}`}>{STAGE[license.stage]!.label}</span></div>
        <div className="row">
          {(operator.role === 'admin' || operator.role === 'support') && <button className="btn" onClick={() => setDialog('data')}>Ma'lumot nusxasi</button>}
          {billing && <button className="btn" onClick={() => setDialog('edit')}>Tahrirlash</button>}
          {billing && tenant.status === 'active' && <button className="btn danger" onClick={() => setDialog('suspend')}>Obunani to'xtatish</button>}
          {billing && tenant.status !== 'active' && <button className="btn" disabled={busy} onClick={() => run(async () => { await api('PATCH', `/tenants/${id}`, { status: 'active' }); reload(); }, 'Obuna tiklandi')}>Obunani tiklash</button>}
          {billing && <button className="btn primary" onClick={() => setDialog('pay')}>To'lov qayd qilish</button>}
        </div>
      </div>

      <div className={`alert ${license.stage === 'active' && !license.warning ? 'ok' : license.stage === 'active' ? 'warn' : 'danger'}`}>{license.message}{tenant.status !== 'active' && tenant.statusReason ? ` Sabab: ${tenant.statusReason}` : ''}</div>

      <div className="grid4">
        <div className="card stat"><span className="label">STIR · mas'ul</span><b>{tenant.tin}</b><span className="small muted">{[tenant.contactName, tenant.phone].filter(Boolean).join(' · ') || '—'}</span></div>
        <div className="card stat"><span className="label">Tarif</span><b>{plan?.name ?? '—'}</b><span className="small muted">{plan ? `${money(plan.priceMonth)} so'm/oy · ${plan.maxRegisters} kassa · ${plan.modules.map((m: string) => MODULE[m]).join(', ') || 'asosiy'}` : ''}</span></div>
        <div className="card stat"><span className="label">To'langan muddat</span><b>{dateUz(tenant.paidUntil)}</b><span className="small muted">{license.daysLeft !== null ? (license.daysLeft >= 0 ? `${license.daysLeft} kun qoldi` : `${-license.daysLeft} kun o'tdi`) : ''}</span></div>
        <div className="card stat"><span className="label">Cheklash tartibi</span><b>{tenant.graceDays} + {tenant.restrictDays} kun</b><span className="small muted">imtiyozli + cheklangan; sotuv to'xtaydi: {license.salesBlockedAt ? dateUz(license.salesBlockedAt) : '—'}</span></div>
      </div>

      {nodes.map((n: any) => {
        const t = n.telemetry ?? {};
        return (
          <div key={n.id} className="card stack">
            <div className="row spread">
              <div className="row"><h2>{n.name}</h2>{!n.enrolledAt ? <span className="badge">Ulanmagan</span> : n.online ? <span className="badge ok">Onlayn</span> : <span className="badge warn">Oflayn · {ago(n.lastSeenAt)}</span>}{n.appVersion && <span className="small muted">versiya {n.appVersion}</span>}</div>
              <button className="btn sm" disabled={busy} onClick={() => (!n.enrolledAt || confirm('Yangi kod berilsa, tugunning joriy ulanishi bekor bo\'ladi. Davom etilsinmi?')) && run(async () => { const r = await api('POST', `/nodes/${n.id}/enroll-code`); setDialog({ code: r.code, minutes: r.expiresInMinutes, node: n.name }); reload(); })}>Ulash kodi</button>
            </div>
            {!n.enrolledAt ? (
              <p className="muted">Tugun hali ulanmagan. Ulash kodini bering: dorixona uni o'z panelida «Sozlamalar → Obuna va ulanish» bo'limiga kiritadi.{n.enrollPending ? ' Faol kod bor.' : ''}</p>
            ) : (
              <>
                <div className="grid4">
                  <div className="stat"><span className="label">Bugungi savdo</span><b>{money(Number(t.today?.total ?? 0))} so'm</b><span className="small muted">{t.today?.sales ?? 0} ta chek{t.today?.nonFiscal ? ` · ${t.today.nonFiscal} tasi fiskal emas` : ''}</span></div>
                  <div className="stat"><span className="label">Ogohlantirishlar</span><b>{t.alerts?.open ?? 0}</b><span className="small muted">kritik: {t.alerts?.critical ?? 0}</span></div>
                  <div className="stat"><span className="label">Ombor</span><b>{t.counts?.products ?? 0} tovar</b><span className="small muted">muddati o'tgan: {t.stock?.expired ?? 0} · 30 kunda: {t.stock?.expiring30 ?? 0} · manfiy: {t.stock?.negative ?? 0}</span></div>
                  <div className="stat"><span className="label">Tugun</span><b>{t.counts?.registers ?? 0} kassa · {t.counts?.users ?? 0} foydalanuvchi</b><span className="small muted">tugundagi obuna holati: {t.licenseStage ? STAGE[t.licenseStage]?.label : 'nazoratsiz'}{t.replicaLag ? ' · nusxa orqada' : ''}</span></div>
                </div>
                {(t.registers ?? []).length > 0 && (
                  <table className="table">
                    <thead><tr><th>Kassa</th><th>Filial</th><th>Holat</th><th>Oxirgi aloqa (tugun bilan)</th><th>Versiya</th></tr></thead>
                    <tbody>{t.registers.map((r: any, i: number) => (
                      <tr key={i}><td>{r.name}</td><td className="small">{r.branch}</td><td>{r.activated ? <span className="badge ok">Faollashtirilgan</span> : <span className="badge">Faollashtirilmagan</span>}</td><td className="small">{ago(r.lastSeenAt)}</td><td className="small">{r.appVersion ?? '—'}</td></tr>
                    ))}</tbody>
                  </table>
                )}
                <div className="small muted">Oxirgi holat: {dateTimeUz(n.lastSeenAt)}</div>
              </>
            )}
          </div>
        );
      })}

      <div className="grid2">
        <div className="card flush">
          <div style={{ padding: '12px 16px' }}><h2>To'lovlar</h2></div>
          {payments.length === 0 ? <div className="empty">To'lov qayd qilinmagan.</div> : (
            <table className="table">
              <thead><tr><th>Sana</th><th className="num">Summa</th><th>Davr</th><th>Usul</th><th>Kim</th></tr></thead>
              <tbody>{payments.map((p: any) => (
                <tr key={p.id}><td>{dateUz(p.paidAt)}</td><td className="num"><b>{money(p.amount)}</b></td><td className="small">{dateUz(p.periodFrom)} – {dateUz(p.periodTo)} ({p.months} oy)</td><td className="small">{METHOD[p.method]}{p.reference ? ` · ${p.reference}` : ''}</td><td className="small">{p.operatorName}</td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
        <div className="card flush">
          <div style={{ padding: '12px 16px' }}><h2>Berilgan litsenziyalar</h2></div>
          {licenses.length === 0 ? <div className="empty">Litsenziya berilmagan (tugun ulanmagan).</div> : (
            <table className="table">
              <thead><tr><th>Berilgan</th><th>Muddat</th><th>Tarif</th><th>Holat</th></tr></thead>
              <tbody>{licenses.map((l: any) => (
                <tr key={l.id}><td className="small">{dateTimeUz(l.issuedAt)}</td><td>{dateUz(l.payload.paidUntil)}</td><td className="small">{l.payload.plan}</td><td>{l.payload.revoked ? <span className="badge danger">To'xtatilgan</span> : <span className="badge ok">Amalda</span>}</td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>

      {dialog === 'pay' && <PaymentDialog id={id} plan={plan} paidUntil={tenant.paidUntil} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload(); }} />}
      {dialog === 'suspend' && <SuspendDialog id={id} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload(); }} />}
      {dialog === 'edit' && <EditDialog tenant={tenant} plans={plans.data?.items ?? []} admin={operator.role === 'admin'} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload(); }} />}
      {dialog === 'data' && <DataDialog id={id} onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === 'object' && (
        <Modal title={`${dialog.node}: ulash kodi`} onClose={() => setDialog(null)} footer={<button className="btn primary" onClick={() => setDialog(null)}>Yopish</button>}>
          <div className="stack" style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: '0.25em', fontFamily: 'Consolas, monospace' }}>{dialog.code}</div>
            <p className="muted">Kodni dorixonaga yetkazing. U bir martalik, {dialog.minutes} daqiqa amal qiladi va bu oyna yopilgach qayta ko'rsatilmaydi.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}

function PaymentDialog(props: { id: string; plan: any; paidUntil: string; onClose: () => void; onDone: () => void }) {
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState<number | null>(props.plan?.priceMonth ?? 0);
  const [method, setMethod] = useState('bank');
  const [reference, setReference] = useState('');
  const [busy, run] = useAction();
  return (
    <Modal title="To'lovni qayd qilish" onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={busy || amount === null} onClick={() => run(async () => { await api('POST', `/tenants/${props.id}/payments`, { amount, months, method, reference: reference || null }); props.onDone(); }, 'To\'lov qayd qilindi, obuna uzaytirildi')}>Saqlash</button></>}>
      <div className="stack">
        <div className="alert info small">Joriy muddat: {dateUz(props.paidUntil)}. Muddat hali tugamagan bo'lsa yangi davr uning oxiridan, tugagan bo'lsa bugundan boshlanadi. Dorixona dasturi yangi muddatni keyingi aloqada (odatda bir daqiqa ichida) oladi.</div>
        <div className="grid2">
          <Field label="Necha oy uchun"><input className="input num" type="number" min={1} max={36} value={months} onChange={(e) => { const m = Math.max(1, Number(e.target.value) || 1); setMonths(m); setAmount((props.plan?.priceMonth ?? 0) * m); }} /></Field>
          <Field label="Summa (so'm)"><MoneyInput value={amount} onChange={setAmount} /></Field>
        </div>
        <div className="grid2">
          <Field label="To'lov usuli"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Hujjat raqami"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function SuspendDialog(props: { id: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState('suspended');
  const [busy, run] = useAction();
  return (
    <Modal title="Obunani to'xtatish" onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn danger" disabled={busy || reason.trim().length < 3} onClick={() => run(async () => { await api('PATCH', `/tenants/${props.id}`, { status, statusReason: reason.trim() }); props.onDone(); }, 'Obuna to\'xtatildi')}>To'xtatish</button></>}>
      <div className="stack">
        <div className="alert danger small">Bu amal muddatdan qat'i nazar dorixonada sotuv va o'zgartirishlarni darhol (keyingi aloqada) to'xtatadi. Dorixona ma'lumotini ko'ra oladi va yuklab ola oladi. Odatda obuna muddat tugashi bilan o'zi bosqichma-bosqich cheklanadi; qo'lda to'xtatish faqat shartnoma bo'yicha asos bo'lganda ishlatiladi.</div>
        <Field label="Holat"><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="suspended">Vaqtincha to'xtatish</option><option value="closed">Shartnoma yopildi</option></select></Field>
        <Field label="Sabab (dorixonaga ko'rsatiladi)"><input className="input" value={reason} autoFocus onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function EditDialog(props: { tenant: any; plans: any[]; admin: boolean; onClose: () => void; onDone: () => void }) {
  const [t, setT] = useState({ ...props.tenant });
  const [busy, run] = useAction();
  const set = (patch: object) => setT({ ...t, ...patch });
  const save = () => run(async () => {
    await api('PATCH', `/tenants/${t.id}`, {
      name: t.name, contactName: t.contactName || null, phone: t.phone || null, address: t.address || null, planId: t.planId, note: t.note || null,
      graceDays: Number(t.graceDays), restrictDays: Number(t.restrictDays), offlineLimitDays: Number(t.offlineLimitDays),
      ...(props.admin && t.paidUntil !== props.tenant.paidUntil ? { paidUntil: t.paidUntil } : {}),
    });
    props.onDone();
  }, 'Saqlandi');
  return (
    <Modal title="Dorixona ma'lumotlari" wide onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Yopish</button><button className="btn primary" disabled={busy || !t.name} onClick={save}>Saqlash</button></>}>
      <div className="stack">
        <div className="grid2">
          <Field label="Tashkilot nomi"><input className="input" value={t.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Tarif"><select className="input" value={t.planId} onChange={(e) => set({ planId: e.target.value })}>{props.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        </div>
        <div className="grid3">
          <Field label="Mas'ul shaxs"><input className="input" value={t.contactName ?? ''} onChange={(e) => set({ contactName: e.target.value })} /></Field>
          <Field label="Telefon"><input className="input" value={t.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} /></Field>
          <Field label="Manzil"><input className="input" value={t.address ?? ''} onChange={(e) => set({ address: e.target.value })} /></Field>
        </div>
        <div className="grid4">
          <Field label="Imtiyozli davr (kun)" hint="Muddat tugagach hamma narsa ishlaydi"><input className="input num" type="number" min={0} max={90} value={t.graceDays} onChange={(e) => set({ graceDays: e.target.value })} /></Field>
          <Field label="Cheklangan davr (kun)" hint="EHF, hisobot, kirim yopiq; sotuv ishlaydi"><input className="input num" type="number" min={0} max={90} value={t.restrictDays} onChange={(e) => set({ restrictDays: e.target.value })} /></Field>
          <Field label="Aloqasiz ishlash chegarasi (kun)" hint="Internet bo'lmasa ham shuncha kun to'liq ishlaydi"><input className="input num" type="number" min={1} max={365} value={t.offlineLimitDays} onChange={(e) => set({ offlineLimitDays: e.target.value })} /></Field>
          <Field label="To'langan muddat" hint={props.admin ? 'Qo\'lda o\'zgartirish jurnalga yoziladi' : 'Faqat administrator o\'zgartiradi'}><input className="input" type="date" disabled={!props.admin} value={t.paidUntil} onChange={(e) => set({ paidUntil: e.target.value })} /></Field>
        </div>
        <Field label="Izoh"><textarea className="input" rows={2} value={t.note ?? ''} onChange={(e) => set({ note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

/** Dorixona ma'lumotining nusxasini ko'rish: sabab majburiy, har bir ko'rish jurnalga yoziladi. */
function DataDialog(props: { id: string; onClose: () => void }) {
  const tables = useLoad<{ tables: any[] }>(`/tenants/${props.id}/data`);
  const [table, setTable] = useState('');
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);
  const [busy, run] = useAction();
  const load = () => run(async () => setRows((await api('GET', `/tenants/${props.id}/data/${table}?reason=${encodeURIComponent(reason)}${q ? `&q=${encodeURIComponent(q)}` : ''}&limit=200`)).items));
  const columns = rows && rows.length ? Object.keys(rows[0].data).filter((k) => !['org_id', 'updated_at', 'lines'].includes(k)).slice(0, 9) : [];
  const cell = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v).slice(0, 60) : String(v).slice(0, 60));
  return (
    <Modal title="Ma'lumot nusxasi" wide onClose={props.onClose}>
      <div className="stack">
        <div className="alert warn small">Bu dorixonaning ish ma'lumoti. Uni faqat qo'llab-quvvatlash zarurati bo'lganda ko'ring: sabab majburiy va har bir ko'rish harakatlar jurnaliga yoziladi.</div>
        <div className="row wrap" style={{ alignItems: 'flex-end' }}>
          <Field label="Jadval"><select className="input" style={{ width: 240 }} value={table} onChange={(e) => { setTable(e.target.value); setRows(null); }}><option value="">— tanlang —</option>{(tables.data?.tables ?? []).map((t) => <option key={t.table} value={t.table}>{TABLE[t.table] ?? t.table} ({t.rows})</option>)}</select></Field>
          <div className="grow"><Field label="Ko'rish sababi"><input className="input" value={reason} placeholder="Masalan: mijoz murojaati №..." onChange={(e) => setReason(e.target.value)} /></Field></div>
          <Field label="Qidiruv"><input className="input" style={{ width: 160 }} value={q} onChange={(e) => setQ(e.target.value)} /></Field>
          <button className="btn primary" disabled={busy || !table || reason.trim().length < 5} onClick={load}>Ko'rish</button>
        </div>
        {tables.data && tables.data.tables.length === 0 && <div className="empty">Nusxa hali kelmagan (tugun ulanmagan yoki birinchi aloqa bo'lmagan).</div>}
        {rows && (rows.length === 0 ? <div className="empty">Qator topilmadi.</div> : (
          <div className="table-wrap" style={{ maxHeight: '55vh', overflowY: 'auto' }}>
            <table className="table">
              <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{rows.map((r) => <tr key={r.pk} title={JSON.stringify(r.data, null, 1)}>{columns.map((c) => <td key={c} className="small">{cell(r.data[c])}</td>)}</tr>)}</tbody>
            </table>
          </div>
        ))}
      </div>
    </Modal>
  );
}
