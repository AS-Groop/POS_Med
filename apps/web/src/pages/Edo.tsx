import { Field, Modal, dateUz, money, useAction } from '@pos-med/ui';
import { useState } from 'react';
import { go } from '../App.tsx';
import { type Session, allowed, api, qs, todayIso, useLoad } from '../api.ts';

/**
 * EHF orqali kirim. Operator (Didox) ulanmagan bo'lsa ham ishlaydi: hujjat JSON fayli qo'lda yuklanadi.
 * Imzolash (E-IMZO) bu yerda yo'q — tovar fakt bo'yicha qabul qilingach operator kabinetida imzolanadi.
 */
export function EdoPage(props: { session: Session }) {
  const { session } = props;
  const docs = useLoad<{ items: any[] }>('/edo/documents');
  const conn = useLoad<any>('/edo/connection');
  const [opened, setOpened] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [busy, run] = useAction();
  const fetchDocs = () => run(async () => {
    const to = todayIso();
    const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const result = await api('POST', '/edo/fetch', { from, to });
    docs.reload();
    return result;
  }, 'Hujjatlar yuklandi');

  return (
    <div className="stack">
      <div className="page-head">
        <h1>EHF orqali kirim</h1>
        <div className="row">
          <button className="btn" onClick={() => setImporting(true)}>JSON faylni yuklash</button>
          <button className="btn primary" disabled={busy || !conn.data?.connected} onClick={fetchDocs}>Operatordan yuklash (30 kun)</button>
        </div>
      </div>

      <div className={`alert ${conn.data?.connected ? 'ok' : 'info'}`}>
        <div className="row spread">
          <span>
            {conn.data?.connected
              ? <>Didox ulangan ({conn.data.baseUrl}).{conn.data.userTokenExpired && ' Foydalanuvchi tokeni muddati o\'tgan — yangilang.'}</>
              : <>EHF operatori ulanmagan. Kirimni qo'lda kiritishingiz yoki operator kabinetidan yuklab olingan hujjat JSON faylini import qilishingiz mumkin. <b>Didox bilan avtomatik almashinuv qoralama holatida:</b> hamkorlik tokeni olinmaguncha haqiqiy muhitda sinalmagan.</>}
          </span>
          {allowed(session, 'org.manage') && <button className="btn sm" onClick={() => setConnecting(true)}>Ulanish sozlamalari</button>}
        </div>
      </div>

      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Hujjat №</th><th>Sana</th><th>Yetkazib beruvchi</th><th>Tur</th><th className="num">Summa</th><th>Kirim</th></tr></thead>
          <tbody>
            {(docs.data?.items ?? []).map((d) => (
              <tr key={d.id} className="clickable" onClick={() => setOpened(d.id)}>
                <td><b>{d.number ?? d.externalId}</b></td><td>{dateUz(d.docDate)}</td>
                <td>{d.sellerName ?? '—'}<div className="small muted">{d.sellerTin}</div></td>
                <td className="small">{d.docType}</td><td className="num">{money(d.total)}</td>
                <td>{d.receiptNumber && d.receiptStatus !== 'cancelled' ? <span className={`badge ${d.receiptStatus === 'posted' ? 'ok' : 'warn'}`}>{d.receiptNumber}</span> : <span className="badge">Kirim qilinmagan</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {docs.data && docs.data.items.length === 0 && <div className="empty">EHF hujjatlari yo'q.</div>}
      </div>

      {opened && <EdoDocumentDialog session={session} id={opened} onClose={() => { setOpened(null); docs.reload(); }} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} onDone={(id) => { setImporting(false); docs.reload(); setOpened(id); }} />}
      {connecting && <ConnectionDialog current={conn.data} onClose={() => { setConnecting(false); conn.reload(); }} />}
    </div>
  );
}

function ImportDialog(props: { onClose: () => void; onDone: (id: string) => void }) {
  const [text, setText] = useState('');
  const [busy, run] = useAction();
  const submit = () => run(async () => {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new Error('Matn JSON formatida emas');
    }
    props.onDone((await api('POST', '/edo/import-json', { raw })).id);
  }, 'Hujjat yuklandi');
  return (
    <Modal title="EHF hujjatini JSON dan yuklash" wide onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={busy || !text.trim()} onClick={submit}>Yuklash</button></>}>
      <div className="stack">
        <input type="file" accept=".json,application/json" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setText(await file.text()); }} />
        <textarea className="input" rows={14} style={{ fontFamily: 'Consolas, monospace', fontSize: 12 }} placeholder="Yoki hujjat JSON matnini shu yerga joylang" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
    </Modal>
  );
}

function ConnectionDialog(props: { current: any; onClose: () => void }) {
  const [baseUrl, setBaseUrl] = useState(props.current?.baseUrl ?? 'https://testapi3.didox.uz');
  const [partnerToken, setPartnerToken] = useState('');
  const [userToken, setUserToken] = useState('');
  const [busy, run] = useAction();
  const save = () => run(async () => {
    await api('PUT', '/edo/connection', { provider: 'didox', baseUrl, ...(partnerToken ? { partnerToken } : {}), ...(userToken ? { userToken } : {}) });
    props.onClose();
  }, 'Saqlandi');
  return (
    <Modal title="Didox ulanishi" onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Yopish</button><button className="btn primary" disabled={busy} onClick={save}>Saqlash</button></>}>
      <div className="stack">
        <div className="alert warn small">Tokenlar serverda shifrlangan holda saqlanadi va qayta ko'rsatilmaydi. Foydalanuvchi tokeni (user-key) 360 daqiqa amal qiladi; uni E-IMZO orqali avtomatik olish keyingi bosqichda qo'shiladi.</div>
        <Field label="API manzili" hint="Test: https://testapi3.didox.uz · Ishchi: https://api-partners.didox.uz"><input className="input" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} /></Field>
        <Field label="Hamkorlik tokeni (Partner-Authorization)"><input className="input" type="password" autoComplete="off" value={partnerToken} placeholder={props.current?.connected ? 'o\'zgartirmaslik uchun bo\'sh qoldiring' : ''} onChange={(e) => setPartnerToken(e.target.value)} /></Field>
        <Field label="Foydalanuvchi tokeni (user-key)"><input className="input" type="password" autoComplete="off" value={userToken} onChange={(e) => setUserToken(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function EdoDocumentDialog(props: { session: Session; id: string; onClose: () => void }) {
  const { session } = props;
  const { data, reload } = useLoad<any>(`/edo/documents/${props.id}`);
  const [linking, setLinking] = useState<any | null>(null);
  const [q, setQ] = useState('');
  const products = useLoad<{ items: any[] }>(linking && q.trim().length >= 2 ? `/products${qs({ q, limit: 15 })}` : null, [q]);
  const storage = session.locations.filter((l) => l.active && (!session.user.branchId || l.branchId === session.user.branchId));
  const [locationId, setLocationId] = useState(storage.find((l) => l.kind === 'storage')?.id ?? storage[0]?.id ?? '');
  const [busy, run] = useAction();
  if (!data) return <Modal title="EHF hujjati" onClose={props.onClose}><div className="empty">Yuklanmoqda…</div></Modal>;
  const unmatched = data.lines.filter((l: any) => !l.productId).length;
  const create = () => run(async () => {
    const location = storage.find((l) => l.id === locationId)!;
    const draft = await api('POST', `/edo/documents/${props.id}/create-receipt`, { branchId: location.branchId, locationId, docDate: todayIso() });
    go(`kirim/${draft.id}`);
  }, 'Kirim qoralamasi yaratildi');

  return (
    <Modal title={`EHF № ${data.number ?? data.externalId}`} wide onClose={props.onClose} footer={
      data.receiptDocumentId
        ? <button className="btn primary" onClick={() => go(`kirim/${data.receiptDocumentId}`)}>Kirim hujjatini ochish</button>
        : allowed(session, 'stock.receive') && (
          <>
            <select className="input" style={{ width: 280 }} value={locationId} onChange={(e) => setLocationId(e.target.value)}>{storage.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <button className="btn primary" disabled={busy || unmatched > 0 || !locationId} onClick={create}>Kirim qoralamasini yaratish</button>
          </>
        )
    }>
      <div className="stack">
        <div className="row wrap small muted"><span>Sana: {dateUz(data.date)}</span><span>Yetkazib beruvchi: {data.sellerName} ({data.sellerTin})</span><span>Jami: {money(data.total)} so'm</span></div>
        {data.warnings.map((w: string, i: number) => <div key={i} className="alert warn small">{w}</div>)}
        {unmatched > 0 && <div className="alert info small">{unmatched} ta qator tovar kartochkasiga bog'lanmagan. Bir marta bog'lang — keyingi hujjatlarda avtomatik topiladi.</div>}
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>EHFdagi nom</th><th>Seriya</th><th className="num">Qadoq</th><th className="num">Kirim narxi</th><th className="num">Baza narx</th><th>Kodlar</th><th>Tovar kartochkasi</th></tr></thead>
            <tbody>
              {data.lines.map((l: any) => (
                <tr key={l.ordNo}>
                  <td>{l.name}<div className="small muted">MXIK {l.mxikCode ?? '—'} · {l.barcode ?? 'shtrix-kodsiz'}{l.rx === true ? ' · retsept bilan' : ''}</div></td>
                  <td>{l.series ?? '—'}</td><td className="num">{l.packs}</td><td className="num">{money(l.purchasePrice)}</td><td className="num">{money(l.basePrice)}</td><td className="num">{l.marks.length}</td>
                  <td>{l.product ? <><span className="badge ok">{l.product.tradeName}</span><div className="small muted">{l.matchedBy === 'link' ? 'eslab qolingan' : l.matchedBy === 'barcode' ? 'shtrix-kod bo\'yicha' : 'MXIK bo\'yicha'}</div></> : <button className="btn sm" onClick={() => { setLinking(l); setQ(l.name.split(' ')[0] ?? ''); }}>Bog'lash</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {linking && (
          <div className="card stack">
            <h3>«{linking.name}» ni tovar kartochkasiga bog'lash</h3>
            <input className="input" autoFocus value={q} placeholder="Tovarni qidiring" onChange={(e) => setQ(e.target.value)} />
            <table className="table"><tbody>
              {(products.data?.items ?? []).map((p) => (
                <tr key={p.id} className="clickable" onClick={() => run(async () => { await api('POST', '/edo/links', { productId: p.id, barcode: linking.barcode, mxikCode: linking.mxikCode, packageCode: linking.packageCode, name: linking.name }); setLinking(null); reload(); }, 'Bog\'landi')}>
                  <td><b>{p.tradeName}</b> <span className="small muted">{p.inn ?? ''} · {p.packSize} {p.unitName}</span></td>
                </tr>
              ))}
            </tbody></table>
            <div className="small muted">Mos tovar bo'lmasa, avval «Tovarlar» bo'limida kartochka yarating.</div>
          </div>
        )}
      </div>
    </Modal>
  );
}
