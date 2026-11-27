import { formatUnits } from '@pos-med/domain';
import { Field, Modal, MoneyInput, money, useAction } from '@pos-med/ui';
import { useState } from 'react';
import { type Session, allowed, api, qs, useLoad } from '../api.ts';

const CONTROLLED: Record<string, string> = { none: 'Yo\'q', narcotic: 'Giyohvandlik vositasi', psychotropic: 'Psixotrop', potent: 'Kuchli ta\'sir qiluvchi' };
const STORAGE: Record<string, string> = { room: 'Xona harorati', cool: 'Salqin joy (8–15 °C)', fridge: 'Sovutgich (2–8 °C)', freezer: 'Muzlatgich' };

const EMPTY_PRODUCT = {
  tradeName: '', inn: '', form: '', dosage: '', manufacturer: '', country: '', mxikCode: '', packageCode: '', unitName: 'dona', packSize: 1,
  divisible: false, vatRateBp: 1200, rx: false, marked: true, controlled: 'none', storage: 'room', referentPrice: null as number | null,
  minStockUnits: 0, barcodes: [] as string[], active: true,
};

export function ProductsPage(props: { session: Session }) {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<any | null>(null);
  const { data, reload } = useLoad<{ items: any[] }>(`/products${qs({ q, active: 'all', limit: 300 })}`);
  const canWrite = allowed(props.session, 'catalog.write');
  return (
    <div>
      <div className="page-head">
        <h1>Tovarlar</h1>
        {canWrite && <button className="btn primary" onClick={() => setEditing({ ...EMPTY_PRODUCT })}>Yangi tovar</button>}
      </div>
      <div className="filters">
        <Field label="Qidiruv"><input className="input" style={{ width: 340 }} placeholder="Nom, MNN, MXIK yoki shtrix-kod" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
      </div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Nomi</th><th>MNN</th><th>MXIK</th><th>Qadoq</th><th>Belgilar</th><th className="num">Qoldiq</th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((p) => (
              <tr key={p.id} className="clickable" onClick={() => setEditing({ ...p })}>
                <td><b>{p.tradeName}</b>{!p.active && <span className="badge" style={{ marginLeft: 6 }}>Faol emas</span>}<div className="small muted">{[p.form, p.dosage, p.manufacturer].filter(Boolean).join(' · ')}</div></td>
                <td className="small">{p.inn ?? '—'}</td>
                <td className="small">{p.mxikCode ?? <span className="badge warn">yo'q</span>}</td>
                <td className="small">{p.packSize} {p.unitName}{p.divisible ? ' · bo\'linadi' : ''}</td>
                <td><div className="row wrap" style={{ gap: 4 }}>{p.rx && <span className="badge danger">Rx</span>}{p.marked && <span className="badge info">Markirovka</span>}{p.controlled !== 'none' && <span className="badge warn">PMH</span>}{p.storage !== 'room' && <span className="badge accent">Sovuq</span>}</div></td>
                <td className="num">{formatUnits(p.stockUnits, p.packSize, p.unitName)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.items.length === 0 && <div className="empty">Tovar topilmadi.</div>}
      </div>
      {editing && <ProductDialog product={editing} readOnly={!canWrite} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

function ProductDialog(props: { product: any; readOnly: boolean; onClose: () => void; onSaved: () => void }) {
  const [p, setP] = useState(props.product);
  const [barcodes, setBarcodes] = useState<string>((props.product.barcodes ?? []).join('\n'));
  const [busy, run] = useAction();
  const set = (patch: object) => setP({ ...p, ...patch });
  const text = (key: string, label: string, extra: object = {}) => (
    <Field label={label}><input className="input" value={p[key] ?? ''} disabled={props.readOnly} onChange={(e) => set({ [key]: e.target.value })} {...extra} /></Field>
  );
  const save = () => run(async () => {
    const body = {
      ...p,
      inn: p.inn || null, form: p.form || null, dosage: p.dosage || null, manufacturer: p.manufacturer || null, country: p.country || null,
      mxikCode: p.mxikCode || null, packageCode: p.packageCode || null, packSize: Number(p.packSize), minStockUnits: Number(p.minStockUnits),
      barcodes: barcodes.split(/[\s,;]+/).filter(Boolean),
    };
    if (p.id) await api('PUT', `/products/${p.id}`, body);
    else await api('POST', '/products', body);
    props.onSaved();
  }, 'Saqlandi');

  return (
    <Modal title={p.id ? 'Tovar kartochkasi' : 'Yangi tovar'} wide onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Yopish</button>{!props.readOnly && <button className="btn primary" disabled={busy || !p.tradeName.trim()} onClick={save}>Saqlash</button>}</>}>
      <div className="stack">
        <div className="grid2">{text('tradeName', 'Savdo nomi')}{text('inn', 'Xalqaro nom (MNN)')}</div>
        <div className="grid4">{text('form', 'Dori shakli')}{text('dosage', 'Doza')}{text('manufacturer', 'Ishlab chiqaruvchi')}{text('country', 'Mamlakat')}</div>
        <div className="grid4">
          {text('mxikCode', 'MXIK kodi (17 raqam)', { maxLength: 17, inputMode: 'numeric' })}
          {text('packageCode', 'Qadoq kodi')}
          <Field label="QQS stavkasi">
            <select className="input" value={p.vatRateBp} disabled={props.readOnly} onChange={(e) => set({ vatRateBp: Number(e.target.value) })}><option value={1200}>12%</option><option value={0}>QQSsiz</option></select>
          </Field>
          <Field label="Referent narx (1 qadoq, so'm)" hint="Faqat retsept dorilari uchun"><MoneyInput value={p.referentPrice} disabled={props.readOnly} onChange={(v) => set({ referentPrice: v || null })} placeholder="—" /></Field>
        </div>
        <div className="grid4">
          <Field label="Qadoqdagi birliklar soni" hint="Harakat bo'lgach o'zgartirib bo'lmaydi"><input className="input num" type="number" min={1} value={p.packSize} disabled={props.readOnly} onChange={(e) => set({ packSize: e.target.value })} /></Field>
          {text('unitName', 'Birlik nomi (tabletka, ampula…)')}
          <Field label="Minimal qoldiq (birlikda)"><input className="input num" type="number" min={0} value={p.minStockUnits} disabled={props.readOnly} onChange={(e) => set({ minStockUnits: e.target.value })} /></Field>
          <Field label="Saqlash sharoiti"><select className="input" value={p.storage} disabled={props.readOnly} onChange={(e) => set({ storage: e.target.value })}>{Object.entries(STORAGE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        </div>
        <div className="row wrap" style={{ gap: 20 }}>
          <label className="check"><input type="checkbox" checked={p.rx} disabled={props.readOnly} onChange={(e) => set({ rx: e.target.checked })} />Retsept bo'yicha beriladi</label>
          <label className="check"><input type="checkbox" checked={p.marked} disabled={props.readOnly} onChange={(e) => set({ marked: e.target.checked })} />Majburiy markirovka (DataMatrix)</label>
          <label className="check"><input type="checkbox" checked={p.divisible} disabled={props.readOnly || Number(p.packSize) === 1} onChange={(e) => set({ divisible: e.target.checked })} />Qadoqni bo'lib sotish mumkin</label>
          {p.id && <label className="check"><input type="checkbox" checked={p.active} disabled={props.readOnly} onChange={(e) => set({ active: e.target.checked })} />Faol</label>}
        </div>
        <div className="grid2">
          <Field label="Predmet-miqdoriy hisob"><select className="input" value={p.controlled} disabled={props.readOnly} onChange={(e) => set({ controlled: e.target.value })}>{Object.entries(CONTROLLED).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Shtrix-kodlar (har biri yangi qatorda)"><textarea className="input" rows={2} value={barcodes} disabled={props.readOnly} onChange={(e) => setBarcodes(e.target.value)} /></Field>
        </div>
        {p.rx && <div className="alert info small">Retsept dorisi: chakana narx baza narxdan belgilangan ustama chegarasidan va referent narxdan oshmasligi tizim tomonidan tekshiriladi. Joriy referent narx: {money(p.referentPrice)}.</div>}
      </div>
    </Modal>
  );
}

const EMPTY_PARTNER = { name: '', tin: '', vatCode: '', address: '', bankAccount: '', bankMfo: '', phone: '', active: true };

export function PartnersPage(props: { session: Session }) {
  const { data, reload } = useLoad<{ items: any[] }>('/partners');
  const [editing, setEditing] = useState<any | null>(null);
  const [busy, run] = useAction();
  const canWrite = allowed(props.session, 'catalog.write');
  const set = (patch: object) => setEditing({ ...editing, ...patch });
  const save = () => run(async () => {
    const body = Object.fromEntries(Object.entries(editing).map(([k, v]) => [k, v === '' ? null : v]));
    if (editing.id) await api('PUT', `/partners/${editing.id}`, body);
    else await api('POST', '/partners', body);
    setEditing(null);
    reload();
  }, 'Saqlandi');
  return (
    <div>
      <div className="page-head"><h1>Kontragentlar</h1>{canWrite && <button className="btn primary" onClick={() => setEditing({ ...EMPTY_PARTNER })}>Yangi kontragent</button>}</div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Nomi</th><th>STIR</th><th>Manzil</th><th>Telefon</th></tr></thead>
          <tbody>{(data?.items ?? []).map((p) => (
            <tr key={p.id} className="clickable" onClick={() => setEditing(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ''])))}>
              <td><b>{p.name}</b>{!p.active && <span className="badge" style={{ marginLeft: 6 }}>Faol emas</span>}</td><td>{p.tin}</td><td className="small">{p.address ?? '—'}</td><td className="small">{p.phone ?? '—'}</td>
            </tr>
          ))}</tbody>
        </table>
        {data && data.items.length === 0 && <div className="empty">Kontragent yo'q.</div>}
      </div>
      {editing && (
        <Modal title={editing.id ? 'Kontragent' : 'Yangi kontragent'} onClose={() => setEditing(null)} footer={<><button className="btn" onClick={() => setEditing(null)}>Yopish</button>{canWrite && <button className="btn primary" disabled={busy || !editing.name || !/^(\d{9}|\d{14})$/.test(editing.tin)} onClick={save}>Saqlash</button>}</>}>
          <div className="stack">
            <Field label="Nomi"><input className="input" value={editing.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="STIR (9 raqam) yoki JShShIR (14 raqam)"><input className="input" value={editing.tin} inputMode="numeric" maxLength={14} onChange={(e) => set({ tin: e.target.value.replace(/\D/g, '') })} /></Field>
              <Field label="QQS to'lovchi kodi"><input className="input" value={editing.vatCode} onChange={(e) => set({ vatCode: e.target.value })} /></Field>
            </div>
            <Field label="Manzil"><input className="input" value={editing.address} onChange={(e) => set({ address: e.target.value })} /></Field>
            <div className="grid3">
              <Field label="Hisobraqam"><input className="input" value={editing.bankAccount} onChange={(e) => set({ bankAccount: e.target.value })} /></Field>
              <Field label="MFO"><input className="input" value={editing.bankMfo} onChange={(e) => set({ bankMfo: e.target.value })} /></Field>
              <Field label="Telefon"><input className="input" value={editing.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
