import { Field, Modal, dateTimeUz, dateUz, money, useAction } from '@pos-med/ui';
import { useEffect, useState } from 'react';
import { go } from '../App.tsx';
import { type Session, allowed, api, qs, todayIso, useLoad } from '../api.ts';
import { type EimzoKey, eimzoInit, listKeys, signBase64, toBase64 } from '../eimzo.ts';

/** Didox hujjat holatlari (kiruvchi hujjat nuqtai nazaridan). */
const DIDOX_STATUS: Record<string, string> = {
  '0': 'Qoralama',
  '1': 'Kontragent imzosini kutmoqda',
  '2': 'Imzongizni kutmoqda',
  '3': 'Imzolangan',
  '4': 'Rad etilgan',
  '5': "O'chirilgan",
  '6': 'Agent imzosini kutmoqda',
  '8': 'Agent imzolagan',
  '40': 'Haqiqiy emas',
  '60': 'Ishonchli shaxs imzosini kutmoqda',
};

function StatusBadge(props: { provider: string; status: string | null }) {
  if (props.provider !== 'didox') return <span className="badge">Fayldan</span>;
  const cls = props.status === '2' ? 'warn' : props.status === '3' ? 'ok' : props.status === '4' || props.status === '40' ? 'danger' : '';
  return <span className={`badge ${cls}`}>{DIDOX_STATUS[props.status ?? ''] ?? props.status ?? '—'}</span>;
}

/**
 * EHF orqali kirim. Didox bilan almashinuv markaziy server orqali (hamkorlik tokeni dorixonada yo'q):
 * dorixona faqat o'z E-IMZO kaliti yoki Didox paroli bilan kiradi. Didox'siz ham ishlaydi — JSON faylni qo'lda yuklash.
 * Imzo (qabul qilish / rad etish) brauzerda E-IMZO bilan qo'yiladi — tovar fakt bo'yicha kirim qilingach.
 */
export function EdoPage(props: { session: Session }) {
  const { session } = props;
  const docs = useLoad<{ items: any[] }>('/edo/documents');
  const conn = useLoad<any>('/edo/connection');
  const [opened, setOpened] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [busy, run] = useAction();
  const c = conn.data;
  const fetchDocs = () => run(async () => {
    const to = todayIso();
    const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    try {
      return await api('POST', '/edo/fetch', { from, to });
    } finally {
      docs.reload();
      conn.reload();
    }
  }, "Didox'dan yangilandi");
  const logout = () => run(async () => {
    await api('POST', '/edo/logout');
    conn.reload();
  }, "Didox'dan chiqildi");

  return (
    <div className="stack">
      <div className="page-head">
        <h1>EHF orqali kirim</h1>
        <div className="row">
          <button className="btn" onClick={() => setImporting(true)}>JSON faylni yuklash</button>
          <button className="btn primary" disabled={busy || !c?.loggedIn} onClick={fetchDocs}>Didox'dan yangilash (30 kun)</button>
        </div>
      </div>

      {c && (
        <div className={`alert ${c.loggedIn ? 'ok' : c.hubConnected ? 'info' : 'warn'}`}>
          <div className="row spread">
            <span>
              {!c.hubConnected
                ? <>Didox markaziy server orqali ishlaydi, bu tugun esa markaziy serverga ulanmagan («Sozlamalar»). Ungacha kirimni qo'lda yoki Didox kabinetidan yuklab olingan JSON fayl bilan kiriting.</>
                : c.loggedIn
                  ? <>{c.environment === 'demo' ? 'Didox (NAMOYISH)' : c.environment === 'test' ? 'Didox (sinov muhiti)' : 'Didox'}: STIR {c.loginTin} nomidan kirilgan ({c.loginMethod === 'eimzo' ? 'E-IMZO' : 'parol'}{c.loggedInBy ? `, ${c.loggedInBy}` : ''}). Seans {dateTimeUz(c.expiresAt)} gacha.</>
                  : <>Didox'ga kirilmagan. Kiruvchi hisob-fakturalarni olish uchun tashkilot (yoki rahbar) E-IMZO kaliti yoki Didox paroli bilan kiring. Seans 6 soat amal qiladi.</>}
            </span>
            {c.hubConnected && (c.loggedIn
              ? <button className="btn sm" disabled={busy} onClick={logout}>Chiqish</button>
              : <button className="btn sm primary" onClick={() => setLoggingIn(true)}>Didox'ga kirish</button>)}
          </div>
        </div>
      )}

      {c?.environment === 'demo' && (
        <div className="alert danger">
          <b>NAMOYISH REJIMI — hujjatlar soxta.</b> Didox hali ulanmagan (hamkorlik tokeni yo'q), markaziy server ichidagi namunaviy hisob-fakturalar
          ko'rsatilmoqda. Imzo va qabul qilish Didox'ga yuborilmaydi va yuridik kuchga ega emas. Namoyish hujjatidan kirim qilsangiz, tovar
          omborga haqiqatan qo'shiladi — faqat sinov bazasida qiling.
        </div>
      )}

      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Hujjat №</th><th>Sana</th><th>Yetkazib beruvchi</th><th>Tur</th><th className="num">Summa</th><th>Didox</th><th>Kirim</th></tr></thead>
          <tbody>
            {(docs.data?.items ?? []).map((d) => (
              <tr key={d.id} className="clickable" onClick={() => setOpened(d.id)}>
                <td><b>{d.number ?? d.externalId}</b>{d.environment === 'demo' && <> <span className="badge danger">NAMOYISH</span></>}</td><td>{dateUz(d.docDate)}</td>
                <td>{d.sellerName ?? '—'}<div className="small muted">{d.sellerTin}</div></td>
                <td className="small">{d.docType === '008' ? 'Farm HF' : d.docType === '002' ? 'HF' : d.docType}</td><td className="num">{money(d.total)}</td>
                <td><StatusBadge provider={d.provider} status={d.status} /></td>
                <td>{d.receiptNumber && d.receiptStatus !== 'cancelled' ? <span className={`badge ${d.receiptStatus === 'posted' ? 'ok' : 'warn'}`}>{d.receiptNumber}</span> : <span className="badge">Kirim qilinmagan</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {docs.data && docs.data.items.length === 0 && <div className="empty">EHF hujjatlari yo'q.</div>}
      </div>

      {opened && <EdoDocumentDialog session={session} id={opened} connection={c} onLogin={() => setLoggingIn(true)} onClose={() => { setOpened(null); docs.reload(); }} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} onDone={(id) => { setImporting(false); docs.reload(); setOpened(id); }} />}
      {loggingIn && c && <LoginDialog apiKeys={c.eimzoApiKeys} onClose={() => { setLoggingIn(false); conn.reload(); }} />}
    </div>
  );
}

/** E-IMZO kalitini tanlash: kompyuterdagi .pfx kalitlar va USB tokenlar. */
function KeyPicker(props: { apiKeys: [string, string][]; value: EimzoKey | null; onChange: (k: EimzoKey) => void }) {
  const [keys, setKeys] = useState<EimzoKey[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setError(null);
    setKeys(null);
    try {
      await eimzoInit(props.apiKeys);
      const list = await listKeys();
      setKeys(list);
      const first = list.find((k) => !k.expired);
      if (first && !props.value) props.onChange(first);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  if (error) return <div className="alert warn small"><div className="row spread"><span>{error}</span><button className="btn sm" onClick={load}>Qayta urinish</button></div></div>;
  if (!keys) return <div className="small muted">E-IMZO dan kalitlar o'qilmoqda…</div>;
  if (keys.length === 0) return <div className="alert warn small"><div className="row spread"><span>Kompyuterda E-IMZO kaliti topilmadi. Kalit faylini (.pfx) diskdagi DSKEYS papkasiga qo'ying yoki USB tokenni ulang.</span><button className="btn sm" onClick={load}>Qayta o'qish</button></div></div>;
  return (
    <div className="stack">
      {keys.map((k, i) => (
        <label key={i} className={`row small ${k.expired ? 'muted' : ''}`} style={{ alignItems: 'flex-start', gap: 8 }}>
          <input type="radio" name="eimzo-key" disabled={k.expired} checked={props.value === k} onChange={() => props.onChange(k)} />
          <span>
            <b>{k.title}</b>{k.organization ? ` — ${k.organization}` : ''}
            <div className="muted">
              {[k.tin ? `STIR ${k.tin}` : null, k.pinfl ? `JShShIR ${k.pinfl}` : null, k.validTo ? `${dateUz(k.validTo.toISOString())} gacha` : null, k.expired ? "MUDDATI O'TGAN" : null].filter(Boolean).join(' · ')}
            </div>
          </span>
        </label>
      ))}
    </div>
  );
}

function LoginDialog(props: { apiKeys: [string, string][]; onClose: () => void }) {
  const [mode, setMode] = useState<'eimzo' | 'password'>('eimzo');
  const [key, setKey] = useState<EimzoKey | null>(null);
  const [tin, setTin] = useState('');
  const [password, setPassword] = useState('');
  const [usbTin, setUsbTin] = useState('');
  const [busy, run] = useAction();
  const keyTin = key ? (key.kind === 'ckc' ? usbTin : (key.tin ?? key.pinfl ?? '')) : '';
  const submit = () => run(async () => {
    if (mode === 'eimzo') {
      if (!key) throw new Error('Kalitni tanlang');
      if (!/^(\d{9}|\d{14})$/.test(keyTin)) throw new Error('STIR (9 raqam) yoki JShShIR (14 raqam) aniqlanmadi');
      // Didox talabi: STIR (JShShIR) base64 da imzolanadi; vaqt belgisi tugun → markaz orqali qo'yiladi.
      const signed = await signBase64(key, toBase64(keyTin));
      await api('POST', '/edo/login', { method: 'eimzo', tin: keyTin, ...signed });
    } else {
      await api('POST', '/edo/login', { method: 'password', tin, password });
    }
    props.onClose();
  }, "Didox'ga kirildi");
  return (
    <Modal title="Didox'ga kirish" onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={busy || (mode === 'eimzo' ? !key : !tin || !password)} onClick={submit}>Kirish</button></>}>
      <div className="stack">
        <div className="row">
          <button className={`btn sm ${mode === 'eimzo' ? 'primary' : ''}`} onClick={() => setMode('eimzo')}>E-IMZO kaliti</button>
          <button className={`btn sm ${mode === 'password' ? 'primary' : ''}`} onClick={() => setMode('password')}>Didox paroli</button>
        </div>
        {mode === 'eimzo' ? (
          <>
            <div className="small muted">Tashkilot kaliti yoki rahbar (jismoniy shaxs) kaliti. Jismoniy shaxs kaliti bilan faqat shu dorixona tashkilotiga kiriladi. Kalit paroli E-IMZO oynasida so'raladi — u bu dasturga tushmaydi.</div>
            <KeyPicker apiKeys={props.apiKeys} value={key} onChange={setKey} />
            {key?.kind === 'ckc' && <Field label="STIR yoki JShShIR (USB token egasi)"><input className="input" value={usbTin} inputMode="numeric" onChange={(e) => setUsbTin(e.target.value.trim())} /></Field>}
          </>
        ) : (
          <>
            <div className="small muted">Didox'da ro'yxatdan o'tishda qo'yilgan parol. Parol saqlanmaydi.</div>
            <Field label="STIR yoki JShShIR"><input className="input" value={tin} inputMode="numeric" onChange={(e) => setTin(e.target.value.trim())} /></Field>
            <Field label="Parol"><input className="input" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Didox'da qabul qilish yoki rad etish: kalit tanlanadi → imzolanadigan ma'lumot olinadi → E-IMZO imzosi → yuboriladi. */
function SignDialog(props: { mode: 'accept' | 'reject'; docId: string; apiKeys: [string, string][]; receiptPosted: boolean; onClose: (done: boolean) => void }) {
  const [key, setKey] = useState<EimzoKey | null>(null);
  const [comment, setComment] = useState('');
  const [withoutReceipt, setWithoutReceipt] = useState(false);
  const [busy, run] = useAction();
  const accept = props.mode === 'accept';
  const submit = () => run(async () => {
    if (!key) throw new Error('Kalitni tanlang');
    if (accept) {
      const { data64 } = await api('POST', `/edo/documents/${props.docId}/accept/prepare`, { withoutReceipt });
      const signed = await signBase64(key, data64);
      await api('POST', `/edo/documents/${props.docId}/accept`, { ...signed, withoutReceipt });
    } else {
      const { data64 } = await api('POST', `/edo/documents/${props.docId}/reject/prepare`, { comment });
      const signed = await signBase64(key, data64);
      await api('POST', `/edo/documents/${props.docId}/reject`, { ...signed, comment });
    }
    props.onClose(true);
  }, accept ? "Hujjat Didox'da qabul qilindi" : 'Hujjat rad etildi');
  const blocked = accept ? !props.receiptPosted && !withoutReceipt : comment.trim().length < 3;
  return (
    <Modal title={accept ? 'EHF ni qabul qilish (imzolash)' : 'EHF ni rad etish'} onClose={() => props.onClose(false)} footer={<><button className="btn" onClick={() => props.onClose(false)}>Bekor qilish</button><button className={`btn ${accept ? 'primary' : 'danger'}`} disabled={busy || !key || blocked} onClick={submit}>{accept ? 'Imzolash va qabul qilish' : 'Imzolash va rad etish'}</button></>}>
      <div className="stack">
        {accept
          ? <div className="alert info small">Imzo — tovarni olganingizni yuridik tasdiqlash. Faqat tovar fakt bo'yicha sanalib, kirim hujjati o'tkazilgandan keyin imzolang. Imzolangan hujjatni o'zgartirish uchun yetkazib beruvchi tuzatuvchi hujjat yuborishi kerak bo'ladi.</div>
          : <Field label="Rad etish sababi (yetkazib beruvchiga ko'rinadi)"><textarea className="input" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>}
        {accept && !props.receiptPosted && (
          <label className="row small"><input type="checkbox" checked={withoutReceipt} onChange={(e) => setWithoutReceipt(e.target.checked)} /> Tovarsiz hujjat (xizmat, ijara va h.k.) — kirim kerak emas</label>
        )}
        {accept && !props.receiptPosted && !withoutReceipt && <div className="alert warn small">Bu hujjat bo'yicha kirim hali o'tkazilmagan.</div>}
        <KeyPicker apiKeys={props.apiKeys} value={key} onChange={setKey} />
      </div>
    </Modal>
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

function EdoDocumentDialog(props: { session: Session; id: string; connection: any; onLogin: () => void; onClose: () => void }) {
  const { session } = props;
  const { data, reload } = useLoad<any>(`/edo/documents/${props.id}`);
  const [linking, setLinking] = useState<any | null>(null);
  const [signing, setSigning] = useState<'accept' | 'reject' | null>(null);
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
  const didox = data.provider === 'didox';
  const loggedIn = Boolean(props.connection?.loggedIn);
  const refresh = () => run(async () => {
    await api('POST', `/edo/documents/${props.id}/refresh`);
    reload();
  }, 'Holat yangilandi');
  const openPdf = () => run(async () => {
    const pdf = await api('GET', `/edo/documents/${props.id}/pdf`);
    const bytes = Uint8Array.from(atob(pdf.base64), (ch) => ch.charCodeAt(0));
    window.open(URL.createObjectURL(new Blob([bytes], { type: pdf.contentType ?? 'application/pdf' })), '_blank');
  });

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
        {data.environment === 'demo' && <div className="alert danger small"><b>NAMOYISH HUJJATI — haqiqiy emas.</b> Markaziy serverdagi soxta Didox'dan. Imzo hech qayerga yuborilmaydi.</div>}
        {didox ? (
          <div className="card">
            <div className="row spread wrap">
              <span>
                Didox: <StatusBadge provider="didox" status={data.didoxStatus} />
                {data.action && <span className="small muted"> · {data.action === 'accepted' ? 'Qabul qildi' : 'Rad etdi'}: {data.actionBy ?? '—'}, {dateTimeUz(data.actionAt)}{data.actionComment ? ` («${data.actionComment}»)` : ''}</span>}
              </span>
              <div className="row">
                {loggedIn ? (
                  <>
                    <button className="btn sm" disabled={busy} onClick={openPdf}>Asl nusxa (PDF)</button>
                    <button className="btn sm" disabled={busy} onClick={refresh}>Holatni yangilash</button>
                    {data.awaitingOurSignature && allowed(session, 'edo.sign') && (
                      <>
                        <button className="btn sm danger" onClick={() => setSigning('reject')}>Rad etish</button>
                        <button className="btn sm primary" onClick={() => setSigning('accept')}>Qabul qilish (imzolash)</button>
                      </>
                    )}
                  </>
                ) : <button className="btn sm" onClick={props.onLogin}>Didox amallari uchun kiring</button>}
              </div>
            </div>
          </div>
        ) : <div className="small muted">Hujjat fayldan yuklangan: Didox'dagi holati kuzatilmaydi, imzo Didox kabinetida qo'yiladi.</div>}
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
                  <td>{l.product ? <><span className="badge ok">{l.product.tradeName}</span><div className="small muted">{l.matchedBy === 'link' ? 'eslab qolingan' : l.matchedBy === 'barcode' ? "shtrix-kod bo'yicha" : "MXIK bo'yicha"}</div></> : <button className="btn sm" onClick={() => { setLinking(l); setQ(l.name.split(' ')[0] ?? ''); }}>Bog'lash</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {signing && <SignDialog mode={signing} docId={props.id} apiKeys={props.connection?.eimzoApiKeys ?? []} receiptPosted={data.receiptStatus === 'posted'} onClose={(done) => { setSigning(null); if (done) reload(); }} />}
        {linking && (
          <div className="card stack">
            <h3>«{linking.name}» ni tovar kartochkasiga bog'lash</h3>
            <input className="input" autoFocus value={q} placeholder="Tovarni qidiring" onChange={(e) => setQ(e.target.value)} />
            <table className="table"><tbody>
              {(products.data?.items ?? []).map((p) => (
                <tr key={p.id} className="clickable" onClick={() => run(async () => { await api('POST', '/edo/links', { productId: p.id, barcode: linking.barcode, mxikCode: linking.mxikCode, packageCode: linking.packageCode, name: linking.name }); setLinking(null); reload(); }, "Bog'landi")}>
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
