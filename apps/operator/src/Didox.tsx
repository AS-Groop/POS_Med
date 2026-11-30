import { Field, Modal, dateTimeUz, useAction } from '@pos-med/ui';
import { useState } from 'react';
import { type Operator, api, useLoad } from './api.ts';

/**
 * Didox ulanishi (markaziy server). Hamkorlik tokeni FAQAT shu yerda kiritiladi va saqlanadi: Didox kirishni markaziy
 * server IP manziliga bog'laydi, dorixonalar Didox'ga shu server orqali murojaat qiladi. Token qayta ko'rsatilmaydi.
 */
export function DidoxPage(props: { operator: Operator }) {
  const { data, reload } = useLoad<any>('/didox/settings');
  const [editing, setEditing] = useState(false);
  const admin = props.operator.role === 'admin';
  if (!data) return <div className="muted">Yuklanmoqda…</div>;
  return (
    <div className="stack">
      <div className="page-head">
        <h1>Didox (EHF)</h1>
        {admin && <button className="btn primary" onClick={() => setEditing(true)}>Ulanishni sozlash</button>}
      </div>
      <div className={`alert ${data.demo ? 'danger' : data.configured ? (data.environment === 'prod' ? 'ok' : 'info') : 'warn'}`}>
        {data.demo
          ? <><b>NAMOYISH REJIMI.</b> Dorixonalar markaz ichidagi soxta Didox bilan ishlaydi: namunaviy hisob-fakturalar, imzo tekshirilmaydi va hech narsa Didox'ga yuborilmaydi. Haqiqiy tokenni olgach «Sinov muhiti» yoki «Ishchi muhit» ni tanlang.{data.updatedAt ? '' : ' (Sozlama saqlanmagan — namoyish serveri standarti.)'}</>
          : data.configured
          ? <>Ulangan: <b>{data.environment === 'prod' ? 'ishchi muhit' : 'SINOV muhiti'}</b> ({data.baseUrl}). Oxirgi o'zgarish: {dateTimeUz(data.updatedAt)}.</>
          : <>Didox hamkorlik tokeni kiritilmagan: dorixonalar Didox'dan hujjat ola olmaydi (JSON faylni qo'lda yuklash ishlaydi). Token Didox akkaunt menejeridan arizadan keyin olinadi; arizada shu serverning tashqi IP manzili ko'rsatiladi.</>}
      </div>
      <div className="card">
        <h3>Foydalanish — {data.month}</h3>
        <p className="small muted">Didox tarifida oylik so'rovlar chegarasi bor. Har bir dorixona tugunidan daqiqasiga 120 tagacha so'rov o'tkaziladi. Jami: <b>{data.totalRequests}</b> so'rov.</p>
        <table className="table">
          <thead><tr><th>Dorixona</th><th>STIR</th><th className="num">So'rovlar</th><th className="num">Xatolar</th><th>Oxirgi</th><th>Oxirgi xato</th></tr></thead>
          <tbody>{(data.usage ?? []).map((u: any) => (
            <tr key={u.tenantId}><td><a href={`#/dorixonalar/${u.tenantId}`}>{u.tenantName}</a></td><td>{u.tin}</td><td className="num">{u.requests}</td><td className="num">{u.errors}</td><td className="small">{dateTimeUz(u.lastAt)}</td><td className="small muted">{u.lastError ?? '—'}</td></tr>
          ))}</tbody>
        </table>
        {(data.usage ?? []).length === 0 && <div className="empty">Bu oyda so'rov bo'lmagan.</div>}
      </div>
      {editing && <SettingsDialog current={data} onClose={() => { setEditing(false); reload(); }} />}
    </div>
  );
}

function SettingsDialog(props: { current: any; onClose: () => void }) {
  const [environment, setEnvironment] = useState<'demo' | 'test' | 'prod'>(props.current.environment ?? 'test');
  const [token, setToken] = useState('');
  const [busy, run] = useAction();
  const needsToken = environment !== 'demo' && !props.current.tokenStored && !token;
  const save = (clear = false) => run(async () => {
    await api('PUT', '/didox/settings', { environment, ...(clear ? { partnerToken: null } : token ? { partnerToken: token } : {}) });
    props.onClose();
  }, 'Saqlandi');
  return (
    <Modal title="Didox ulanishi" onClose={props.onClose} footer={<>
      {props.current.tokenStored && <button className="btn danger" disabled={busy} onClick={() => save(true)}>Tokenni o'chirish</button>}
      <button className="btn" onClick={props.onClose}>Yopish</button>
      <button className="btn primary" disabled={busy || needsToken} onClick={() => save()}>Saqlash</button>
    </>}>
      <div className="stack">
        <Field label="Muhit" hint="Sinov: testapi3.didox.uz · Ishchi: api-partners.didox.uz. Har biriga Didox alohida token va IP manzil bog'laydi.">
          <select className="input" value={environment} onChange={(e) => setEnvironment(e.target.value as 'demo' | 'test' | 'prod')}>
            <option value="demo">Namoyish (soxta Didox, token kerak emas)</option>
            <option value="test">Sinov muhiti</option>
            <option value="prod">Ishchi muhit</option>
          </select>
        </Field>
        <Field label="Hamkorlik tokeni (Partner-Authorization)" hint={props.current.tokenStored ?"O'zgartirmaslik uchun bo'sh qoldiring" : 'Didox bergan token'}>
          <input className="input" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value.trim())} />
        </Field>
        <div className="alert warn small">Token shifrlangan holda saqlanadi va hech qayerda qayta ko'rsatilmaydi. Muhit o'zgarsa, shu muhitning tokenini kiriting.</div>
      </div>
    </Modal>
  );
}
