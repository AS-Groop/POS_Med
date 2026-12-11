import { ORDER_STATUS_UZ, PRICE_COLUMNS, PRICE_COLUMN_UZ, type PriceColumn, type PriceMapping } from '@pos-med/domain';
import { Field, Modal, MoneyInput, dateTimeUz, dateUz, money, useAction } from '@pos-med/ui';
import { useEffect, useState } from 'react';
import { go } from './App.tsx';
import { type Operator, api, getToken, useLoad } from './api.ts';

/**
 * Distribyutorlar, prays-listlar, buyurtmalar va Telegram bot (docs/BUYURTMA.md).
 * Prays-list har kuni yuklanadi: fayl (.xlsx / .csv) o'qiladi, ustunlar bir marta belgilanadi (keyingi safar eslab qolinadi),
 * qatorlar dorilar ma'lumotnomasiga shtrix-kod / MXIK / tasdiqlangan bog'lanish bo'yicha bog'lanadi.
 */

const STATUS_TONE: Record<string, string> = { sent: 'info', delivered: 'info', accepted: 'ok', shipped: 'ok', received: 'ok', rejected: 'danger', cancelled: '' };
const statusBadge = (s: string) => <span className={`badge ${STATUS_TONE[s] ?? ''}`}>{ORDER_STATUS_UZ[s as 'sent'] ?? s}</span>;
const canEdit = (op: Operator) => op.role === 'admin' || op.role === 'support';

const fileToBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
  r.onerror = () => reject(new Error('Faylni o\'qib bo\'lmadi'));
  r.readAsDataURL(file);
});

async function downloadFile(path: string, filename: string) {
  const token = getToken();
  const res = await fetch(`/api${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error('Faylni yuklab bo\'lmadi');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ================================================================== distribyutorlar */

export function DistributorsPage(props: { operator: Operator }) {
  const { data, reload } = useLoad<{ items: any[] }>('/distributors');
  const [creating, setCreating] = useState(false);
  return (
    <div className="stack">
      <div className="page-head">
        <h1>Distribyutorlar</h1>
        {canEdit(props.operator) && <button className="btn primary" onClick={() => setCreating(true)}>Yangi distribyutor</button>}
      </div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Distribyutor</th><th>Prays</th><th className="num">Qatorlar</th><th className="num">Bog'langan</th><th>Telegram</th><th className="num">Javob kutilmoqda</th><th className="num">Buyurtma (30 kun)</th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((d) => {
              const stale = d.priceDate && Date.now() - Date.parse(d.priceDate) > 2 * 86_400_000;
              return (
                <tr key={d.id} className="clickable" onClick={() => go(`distribyutorlar/${d.id}`)}>
                  <td><b>{d.name}</b>{!d.active && <span className="badge"> Nofaol</span>}{d.visibility === 'clients' && <span className="badge info"> Faqat mijozlar</span>}<div className="small muted">STIR {d.tin}{d.phone ? ` · ${d.phone}` : ''}</div></td>
                  <td>{d.priceDate ? <span className={`badge ${stale ? 'warn' : 'ok'}`}>{dateUz(d.priceDate)}</span> : <span className="badge warn">Yuklanmagan</span>}</td>
                  <td className="num">{d.priceRows ?? '—'}</td>
                  <td className="num">{d.priceRows ? `${Math.round((d.priceMatched / d.priceRows) * 100)}%` : '—'}</td>
                  <td>{d.linkedContacts ? <span className="badge ok">{d.linkedContacts} xodim</span> : <span className="badge danger">Ulanmagan</span>}</td>
                  <td className="num">{d.awaiting || '—'}</td><td className="num">{d.orders30d}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {data && data.items.length === 0 && <div className="empty">Distribyutorlar hali qo'shilmagan.</div>}
      </div>
      {creating && <DistributorDialog onClose={(id) => { setCreating(false); if (id) go(`distribyutorlar/${id}`); else reload(); }} />}
    </div>
  );
}

const EMPTY = { name: '', tin: '', phone: '', address: '', licenseNo: '', licenseUntil: '', minOrderAmount: 0, visibility: 'all', responseMinutes: 60, active: true, note: '' };

function DistributorDialog(props: { current?: any; onClose: (id?: string) => void }) {
  const [f, setF] = useState<any>(props.current ? { ...EMPTY, ...props.current, licenseUntil: props.current.licenseUntil ?? '' } : EMPTY);
  const [busy, run] = useAction();
  const set = (patch: object) => setF({ ...f, ...patch });
  const save = () => run(async () => {
    const body = { ...f, phone: f.phone || null, address: f.address || null, licenseNo: f.licenseNo || null, licenseUntil: f.licenseUntil || null, note: f.note || null, minOrderAmount: f.minOrderAmount ?? 0 };
    delete body.id;
    delete body.priceMapping;
    if (props.current) {
      await api('PUT', `/distributors/${props.current.id}`, body);
      props.onClose();
    } else props.onClose((await api('POST', '/distributors', body)).id);
  }, 'Saqlandi');
  return (
    <Modal title={props.current ? 'Distribyutor' : 'Yangi distribyutor'} onClose={() => props.onClose()} footer={<><button className="btn" onClick={() => props.onClose()}>Bekor qilish</button><button className="btn primary" disabled={busy || !f.name || !/^(\d{9}|\d{14})$/.test(f.tin)} onClick={save}>Saqlash</button></>}>
      <div className="stack">
        <Field label="Nomi"><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="STIR"><input className="input" value={f.tin} maxLength={14} onChange={(e) => set({ tin: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="Telefon"><input className="input" value={f.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} /></Field>
        </div>
        <Field label="Manzil"><input className="input" value={f.address ?? ''} onChange={(e) => set({ address: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="Litsenziya raqami"><input className="input" value={f.licenseNo ?? ''} onChange={(e) => set({ licenseNo: e.target.value })} /></Field>
          <Field label="Litsenziya muddati"><input className="input" type="date" value={f.licenseUntil ?? ''} onChange={(e) => set({ licenseUntil: e.target.value })} /></Field>
        </div>
        <div className="grid2">
          <Field label="Minimal buyurtma (so'm)"><MoneyInput value={f.minOrderAmount} onChange={(v) => set({ minOrderAmount: v ?? 0 })} /></Field>
          <Field label="Javob muddati (daqiqa)" hint="O'tsa dorixonada «javob kechikmoqda» deb ko'rinadi"><input className="input" type="number" min={5} max={1440} value={f.responseMinutes} onChange={(e) => set({ responseMinutes: Number(e.target.value) })} /></Field>
        </div>
        <Field label="Narxlarni kim ko'radi">
          <select className="input" value={f.visibility} onChange={(e) => set({ visibility: e.target.value })}>
            <option value="all">Obunasi bor barcha dorixonalar</option>
            <option value="clients">Faqat ro'yxatdagi mijoz dorixonalar</option>
          </select>
        </Field>
        <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> Faol (dorixonalarga ko'rinadi)</label>
        <Field label="Izoh"><textarea className="input" rows={2} value={f.note ?? ''} onChange={(e) => set({ note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export function DistributorDetail(props: { id: string; operator: Operator }) {
  const { data, reload } = useLoad<any>(`/distributors/${props.id}`);
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [listId, setListId] = useState<string | null>(null);
  const [link, setLink] = useState<any | null>(null);
  const [clients, setClients] = useState(false);
  const [busy, run] = useAction();
  const edit = canEdit(props.operator);
  if (!data) return <div className="muted">Yuklanmoqda…</div>;
  const d = data.distributor;
  const current = data.priceLists.find((p: any) => p.current);
  const addContact = () => {
    const fullName = window.prompt('Xodimning ismi (sotuv menejeri):');
    if (fullName) run(async () => { await api('POST', `/distributors/${d.id}/contacts`, { fullName }); reload(); }, 'Xodim qo\'shildi');
  };
  return (
    <div className="stack">
      <div className="page-head">
        <div><a href="#/distribyutorlar" className="small">← Distribyutorlar</a><h1>{d.name}</h1></div>
        {edit && <div className="row"><button className="btn" onClick={() => setEditing(true)}>Tahrirlash</button><button className="btn primary" onClick={() => setUploading(true)}>Prays yuklash</button></div>}
      </div>
      <div className="row wrap small muted">
        <span>STIR {d.tin}</span>{d.phone && <span>{d.phone}</span>}{d.licenseNo && <span>Litsenziya {d.licenseNo}{d.licenseUntil ? ` (${dateUz(d.licenseUntil)} gacha)` : ''}</span>}
        <span>Minimal buyurtma: {d.minOrderAmount ? `${money(d.minOrderAmount)} so'm` : 'yo\'q'}</span><span>Javob muddati: {d.responseMinutes} daqiqa</span>
        <span>{d.visibility === 'all' ? 'Barcha obunachilarga ko\'rinadi' : <>Faqat mijozlarga ({data.clients.length}) · {edit && <a href="#" onClick={(e) => { e.preventDefault(); setClients(true); }}>ro'yxat</a>}</>}</span>
      </div>
      {d.licenseUntil && Date.parse(d.licenseUntil) < Date.now() && <div className="alert danger">Distribyutor litsenziyasi muddati o'tgan.</div>}

      <div className="card stack">
        <div className="row spread"><h3>Buyurtma oladigan xodimlar (Telegram)</h3>{edit && <button className="btn sm" onClick={addContact}>Xodim qo'shish</button>}</div>
        <div className="small muted">Xodim telefon raqami bilan emas, bir martalik havola orqali bog'lanadi: havolani unga yuboring, u botda «Start» ni bosadi. Havola 48 soat amal qiladi.</div>
        <table className="table">
          <tbody>
            {data.contacts.map((c: any) => (
              <tr key={c.id}>
                <td><b>{c.fullName}</b>{!c.active && <span className="badge"> Nofaol</span>}<div className="small muted">{c.phone ?? ''}</div></td>
                <td>{c.linked ? <span className="badge ok">Ulangan{c.telegramName ? `: ${c.telegramName}` : ''}</span> : <span className="badge warn">Ulanmagan</span>}<div className="small muted">{c.linkedAt ? dateTimeUz(c.linkedAt) : c.linkExpiresAt ? `havola ${dateTimeUz(c.linkExpiresAt)} gacha` : ''}</div></td>
                <td className="num">
                  {edit && c.active && <button className="btn sm" disabled={busy} onClick={() => run(async () => setLink({ ...(await api('POST', `/contacts/${c.id}/link-code`)), name: c.fullName }))}>{c.linked ? 'Qayta ulash havolasi' : 'Ulash havolasi'}</button>}
                  {edit && c.linked && <button className="btn sm" disabled={busy} onClick={() => run(async () => { await api('PATCH', `/contacts/${c.id}`, { unlink: true }); reload(); }, 'Ulanish o\'chirildi')}>Uzish</button>}
                  {edit && <button className="btn sm" disabled={busy} onClick={() => run(async () => { await api('PATCH', `/contacts/${c.id}`, { active: !c.active }); reload(); })}>{c.active ? 'O\'chirish' : 'Faollashtirish'}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.contacts.length === 0 && <div className="alert warn small">Xodim yo'q: buyurtmalar markazda saqlanadi, lekin distribyutorga yetkazilmaydi.</div>}
      </div>

      <div className="card stack">
        <h3>Prays-listlar</h3>
        <table className="table">
          <thead><tr><th>Sana</th><th>Fayl</th><th className="num">Qatorlar</th><th className="num">Bog'langan</th><th className="num">O'tkazib yuborilgan</th><th>Yukladi</th><th /></tr></thead>
          <tbody>
            {data.priceLists.map((p: any) => (
              <tr key={p.id} className="clickable" onClick={() => setListId(p.id)}>
                <td>{dateUz(p.validDate)} {p.current && <span className="badge ok">Joriy</span>}</td><td className="small">{p.fileName ?? p.source}</td>
                <td className="num">{p.rows}</td><td className="num">{p.matched} ({p.rows ? Math.round((p.matched / p.rows) * 100) : 0}%)</td><td className="num">{p.skipped || '—'}</td>
                <td className="small">{p.uploadedBy ?? '—'}, {dateTimeUz(p.uploadedAt)}</td><td><button className="btn sm">Qatorlar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.priceLists.length === 0 && <div className="empty">Prays hali yuklanmagan.</div>}
        {current && current.matched < current.rows && <div className="alert info small">Joriy praysda {current.rows - current.matched} ta qator dorilar ma'lumotnomasiga bog'lanmagan: dorixonada ular faqat praysdagi shtrix-kod, MXIK yoki nom bo'yicha topiladi. Bir marta bog'lasangiz, keyingi prayslarda avtomatik bog'lanadi.</div>}
      </div>

      {editing && <DistributorDialog current={d} onClose={() => { setEditing(false); reload(); }} />}
      {uploading && <UploadDialog distributor={d} onClose={() => { setUploading(false); reload(); }} />}
      {listId && <PriceItemsDialog id={listId} canLink={edit} onClose={() => { setListId(null); reload(); }} />}
      {clients && <ClientsDialog distributorId={d.id} current={data.clients} onClose={() => { setClients(false); reload(); }} />}
      {link && (
        <Modal title={`Ulash havolasi — ${link.name}`} onClose={() => setLink(null)} footer={<button className="btn primary" onClick={() => setLink(null)}>Yopish</button>}>
          <div className="stack">
            {link.url
              ? <><div>Shu havolani xodimga yuboring (Telegram, SMS). U ochib «Start» ni bossa, buyurtmalar unga keladi:</div><input className="input" readOnly value={link.url} onFocus={(e) => e.target.select()} /></>
              : <div className="alert warn">Bot hali sozlanmagan (namoyish rejimi). Namoyishda «Telegram bot» bo'limida «/start {link.code}» ni yuboring.</div>}
            <div className="small muted">Havola bir martalik, {dateTimeUz(link.expiresAt)} gacha amal qiladi. U boshqa joyda ko'rsatilmaydi.</div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ClientsDialog(props: { distributorId: string; current: any[]; onClose: () => void }) {
  const tenants = useLoad<{ items: any[] }>('/tenants');
  const [selected, setSelected] = useState<Set<string>>(new Set(props.current.map((c) => c.id)));
  const [busy, run] = useAction();
  return (
    <Modal title="Mijoz dorixonalar" onClose={props.onClose} footer={<button className="btn primary" disabled={busy} onClick={() => run(async () => { await api('PUT', `/distributors/${props.distributorId}/clients`, { tenantIds: [...selected] }); props.onClose(); }, 'Saqlandi')}>Saqlash</button>}>
      <div className="stack">
        {(tenants.data?.items ?? []).map((t) => (
          <label key={t.id} className="check"><input type="checkbox" checked={selected.has(t.id)} onChange={(e) => { const s = new Set(selected); if (e.target.checked) s.add(t.id); else s.delete(t.id); setSelected(s); }} /> {t.name} <span className="small muted">{t.tin}</span></label>
        ))}
      </div>
    </Modal>
  );
}

/** Prays yuklash: fayl → ustunlarni tekshirish (taklif qilingan) → import. */
function UploadDialog(props: { distributor: any; onClose: () => void }) {
  const [file, setFile] = useState<{ name: string; base64: string } | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [mapping, setMapping] = useState<PriceMapping | null>(null);
  const [validDate, setValidDate] = useState(new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10));
  const [result, setResult] = useState<any | null>(null);
  const [busy, run] = useAction();
  const load = (f: File) => run(async () => {
    const base64 = await fileToBase64(f);
    setFile({ name: f.name, base64 });
    const p = await api('POST', `/distributors/${props.distributor.id}/price-lists/preview`, { fileBase64: base64 });
    setPreview(p);
    setMapping(p.mapping ?? { headerRow: 0, columns: {} });
  });
  const remap = (m: PriceMapping) => {
    setMapping(m);
    if (file && m.columns.name !== undefined && m.columns.price !== undefined) {
      void api('POST', `/distributors/${props.distributor.id}/price-lists/preview`, { fileBase64: file.base64, mapping: m }).then(setPreview).catch(() => undefined);
    }
  };
  const submit = () => run(async () => setResult(await api('POST', `/distributors/${props.distributor.id}/price-lists`, { fileBase64: file!.base64, fileName: file!.name, validDate, mapping })), 'Prays yuklandi');
  const cols = Math.max(0, ...(preview?.head ?? []).map((r: string[]) => r.length));
  const colOf = (i: number) => PRICE_COLUMNS.find((k) => mapping?.columns[k] === i) ?? '';

  return (
    <Modal title={`Prays yuklash — ${props.distributor.name}`} wide onClose={props.onClose} footer={result
      ? <button className="btn primary" onClick={props.onClose}>Yopish</button>
      : <><button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={busy || !file || mapping?.columns.name === undefined || mapping?.columns.price === undefined} onClick={submit}>Yuklash</button></>}>
      <div className="stack">
        {result ? (
          <div className="stack">
            <div className="alert ok">Yuklandi: {result.rows} qator, {result.matched} tasi ma'lumotnomaga bog'landi{result.skipped ? `, ${result.skipped} ta qator o'tkazib yuborildi` : ''}. Eski prays tarixga o'tdi.</div>
            {result.errors.length > 0 && <div className="small">{result.errors.slice(0, 15).map((e: any) => <div key={e.row}>{e.row}-qator: {e.message}</div>)}</div>}
          </div>
        ) : (
          <>
            <div className="row wrap">
              <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f); }} />
              <Field label="Prays sanasi"><input className="input" type="date" value={validDate} onChange={(e) => setValidDate(e.target.value)} /></Field>
            </div>
            <div className="small muted">Excel (.xlsx) yoki CSV. Eski .xls ni Excel'da «.xlsx» qilib saqlang. Ustunlar sarlavha bo'yicha taklif qilinadi — tekshirib, kerak bo'lsa o'zgartiring; keyingi safar eslab qolinadi.</div>
            {preview && mapping && (
              <>
                <Field label="Sarlavha qatori (shundan keyingi qatorlar o'qiladi)"><input className="input" type="number" min={1} style={{ width: 100 }} value={mapping.headerRow + 1} onChange={(e) => remap({ ...mapping, headerRow: Math.max(0, Number(e.target.value) - 1) })} /></Field>
                <div className="table-wrap" style={{ maxHeight: 340 }}>
                  <table className="table">
                    <thead>
                      <tr><th>#</th>{Array.from({ length: cols }, (_, i) => (
                        <th key={i}>
                          <select className="input" value={colOf(i)} onChange={(e) => {
                            const columns = { ...mapping.columns };
                            for (const k of PRICE_COLUMNS) if (columns[k] === i) delete columns[k];
                            if (e.target.value) columns[e.target.value as PriceColumn] = i;
                            remap({ ...mapping, columns });
                          }}>
                            <option value="">—</option>
                            {PRICE_COLUMNS.map((k) => <option key={k} value={k}>{PRICE_COLUMN_UZ[k]}</option>)}
                          </select>
                        </th>
                      ))}</tr>
                    </thead>
                    <tbody>
                      {preview.head.slice(0, 25).map((row: string[], r: number) => (
                        <tr key={r} style={r === mapping.headerRow ? { fontWeight: 600, background: 'var(--accent-soft)' } : r < mapping.headerRow ? { opacity: 0.45 } : {}}>
                          <td className="small muted">{r + 1}</td>{Array.from({ length: cols }, (_, i) => <td key={i} className="small">{row[i] ?? ''}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="small muted">Faylda {preview.totalRows} qator.</div>
                {preview.sample.length > 0 && (
                  <div className="card stack">
                    <b className="small">Qanday o'qiladi (birinchi qatorlar):</b>
                    <table className="table"><tbody>{preview.sample.slice(0, 6).map((s: any) => (
                      <tr key={s.rowNo} className="small"><td>{s.name}</td><td>{s.manufacturer ?? ''}</td><td className="num">{money(s.price)}</td><td>{s.gtin ?? ''}</td><td>{s.expiry ? dateUz(s.expiry) : ''}</td><td className="num">{s.stock ?? ''}</td></tr>
                    ))}</tbody></table>
                    {preview.sampleErrors.length > 0 && <div className="small muted">O'tkazib yuboriladi: {preview.sampleErrors.map((e: any) => `${e.row}-qator (${e.message})`).join(', ')}</div>}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function PriceItemsDialog(props: { id: string; canLink: boolean; onClose: () => void }) {
  const [filter, setFilter] = useState<'unmatched' | 'all' | 'matched'>('unmatched');
  const [q, setQ] = useState('');
  const { data, reload } = useLoad<{ total: number; items: any[] }>(`/price-lists/${props.id}/items?filter=${filter}${q ? `&q=${encodeURIComponent(q)}` : ''}`, [filter, q]);
  const [linking, setLinking] = useState<any | null>(null);
  return (
    <Modal title="Prays qatorlari" wide onClose={props.onClose}>
      <div className="stack">
        <div className="row wrap">
          <select className="input" style={{ width: 200 }} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}><option value="unmatched">Bog'lanmaganlar</option><option value="matched">Bog'langanlar</option><option value="all">Hammasi</option></select>
          <input className="input" style={{ width: 260 }} placeholder="Qidiruv" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="small muted">{data?.total ?? 0} ta</span>
        </div>
        <div className="table-wrap" style={{ maxHeight: 460 }}>
          <table className="table">
            <thead><tr><th>#</th><th>Praysdagi nom</th><th className="num">Narx</th><th>Shtrix-kod</th><th>Ma'lumotnomada</th><th /></tr></thead>
            <tbody>
              {(data?.items ?? []).map((it) => (
                <tr key={it.id}>
                  <td className="small muted">{it.rowNo}</td>
                  <td>{it.name}<div className="small muted">{[it.manufacturer, it.code].filter(Boolean).join(' · ')}</div></td>
                  <td className="num">{money(it.price)}</td><td className="small">{it.gtin ?? '—'}</td>
                  <td className="small">{it.matchMxik ? <><b>{it.catalogName}</b> {it.annulled && <span className="badge danger">Bekor qilingan</span>}<div className="muted">{it.catalogMaker} · {it.matchMxik} · {({ gtin: 'shtrix-kod', mxik: 'MXIK', link: 'tasdiqlangan', name: 'nom' } as Record<string, string>)[it.matchMethod] ?? ''}</div></> : <span className="badge warn">Bog'lanmagan</span>}</td>
                  <td>{props.canLink && <button className="btn sm" onClick={() => setLinking(it)}>{it.matchMxik ? 'O\'zgartirish' : 'Bog\'lash'}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {linking && <LinkDialog item={linking} onClose={() => { setLinking(null); reload(); }} />}
      </div>
    </Modal>
  );
}

function LinkDialog(props: { item: any; onClose: () => void }) {
  const [q, setQ] = useState('');
  const { data } = useLoad<{ items: any[] }>(`/price-items/${props.item.id}/candidates${q.trim().length >= 2 ? `?q=${encodeURIComponent(q)}` : ''}`, [q]);
  const [busy, run] = useAction();
  const link = (mxikCode: string | null) => run(async () => { await api('POST', `/price-items/${props.item.id}/link`, { mxikCode }); props.onClose(); }, mxikCode ? 'Bog\'landi — keyingi prayslarda avtomatik' : 'Bog\'lanish olib tashlandi');
  return (
    <Modal title={`«${props.item.name}» ni bog'lash`} wide onClose={props.onClose} footer={props.item.matchMxik ? <button className="btn danger" disabled={busy} onClick={() => link(null)}>Bog'lanishni olib tashlash</button> : undefined}>
      <div className="stack">
        <input className="input" autoFocus placeholder="Boshqa nom bilan qidirish (lotin yoki kirill)" value={q} onChange={(e) => setQ(e.target.value)} />
        <table className="table"><tbody>
          {(data?.items ?? []).map((c) => (
            <tr key={c.mxikCode} className="clickable" onClick={() => link(c.mxikCode)}>
              <td><b>{c.name}</b> {c.annulled && <span className="badge danger">Bekor qilingan</span>}<div className="small muted">{[c.form, c.maker, c.inn].filter(Boolean).join(' · ')}</div></td>
              <td className="small">{c.mxikCode}<div className="muted">{c.gtin ?? ''}</div></td>
            </tr>
          ))}
        </tbody></table>
        {data && data.items.length === 0 && <div className="empty">Ma'lumotnomada topilmadi.</div>}
        <div className="small muted">Bog'lanish distribyutor kodi (bo'lmasa nom) bo'yicha eslab qolinadi va keyingi prayslarda avtomatik qo'llanadi.</div>
      </div>
    </Modal>
  );
}

/* ================================================================== buyurtmalar */

export function OrdersPage() {
  const [status, setStatus] = useState('');
  const { data, reload, poll } = useLoad<{ items: any[] }>(`/orders${status ? `?status=${status}` : ''}`, [status]);
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(poll, 30_000);
    return () => clearInterval(t);
  }, [poll]);
  return (
    <div className="stack">
      <div className="page-head"><h1>Buyurtmalar</h1></div>
      <div className="filters">
        <Field label="Holat"><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Hammasi</option>{Object.entries(ORDER_STATUS_UZ).filter(([k]) => k !== 'draft').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      </div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Vaqt</th><th>Dorixona</th><th>№</th><th>Distribyutor</th><th className="num">Qator</th><th className="num">Summa</th><th>Holat</th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((o) => (
              <tr key={o.id} className="clickable" onClick={() => setOpened(o.id)}>
                <td className="small">{dateTimeUz(o.createdAt)}</td><td>{o.tenantName}</td><td><b>{o.number}</b></td><td>{o.distributorName}</td>
                <td className="num">{o.linesCount}</td><td className="num">{money(Number(o.total))}</td>
                <td>{statusBadge(o.status)}{o.overdue && <span className="badge warn"> Kechikmoqda</span>}{o.failedMessages > 0 && <span className="badge danger"> Telegram xato</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.items.length === 0 && <div className="empty">Buyurtmalar yo'q.</div>}
      </div>
      {opened && <OrderDialog id={opened} onClose={() => { setOpened(null); reload(); }} />}
    </div>
  );
}

function OrderDialog(props: { id: string; onClose: () => void }) {
  const { data, reload } = useLoad<any>(`/orders/${props.id}`);
  const msgs = useLoad<{ items: any[] }>(`/telegram/messages?orderId=${props.id}`);
  const [busy, run] = useAction();
  if (!data) return <Modal title="Buyurtma" onClose={props.onClose}><div className="empty">Yuklanmoqda…</div></Modal>;
  const o = data.order;
  return (
    <Modal title={`Buyurtma № ${o.number} — ${o.tenant_name}`} wide onClose={props.onClose} footer={<>
      <button className="btn" disabled={busy} onClick={() => run(() => downloadFile(`/orders/${o.id}/file`, `buyurtma-${o.number}.xlsx`))}>Excel fayl</button>
      {['sent', 'delivered', 'accepted'].includes(o.status) && <button className="btn primary" disabled={busy} onClick={() => run(async () => { const r = await api('POST', `/orders/${o.id}/resend`); reload(); msgs.reload(); if (!r.contacts) throw new Error('Distribyutorda ulangan xodim yo\'q'); }, 'Qayta yuborildi')}>Telegram'ga qayta yuborish</button>}
    </>}>
      <div className="stack">
        <div className="row wrap small muted"><span>{o.distributor_name}</span><span>Dorixona STIR {o.tenant_tin}</span>{o.branch_name && <span>{o.branch_name}</span>}{o.contact_name && <span>{o.contact_name}</span>}<span>{money(Number(o.total))} so'm</span></div>
        <div>{statusBadge(o.status)}</div>
        {o.response_comment && <div className="alert info small">Distribyutor izohi: {o.response_comment}</div>}
        <table className="table">
          <thead><tr><th>#</th><th>Nomi</th><th className="num">Qadoq</th><th className="num">Narx</th></tr></thead>
          <tbody>{data.lines.map((l: any) => <tr key={l.line_no}><td>{l.line_no}</td><td>{l.name}<div className="small muted">{[l.manufacturer, l.code].filter(Boolean).join(' · ')}</div></td><td className="num">{l.qty}</td><td className="num">{money(Number(l.price))}</td></tr>)}</tbody>
        </table>
        <h3>Tarix</h3>
        <table className="table"><tbody>{data.events.map((e: any, i: number) => <tr key={i} className="small"><td>{dateTimeUz(e.at)}</td><td>{ORDER_STATUS_UZ[e.status as 'sent'] ?? (e.status === 'comment' ? 'Izoh' : e.status)}</td><td>{e.actorName ?? e.actor}</td><td>{e.note ?? ''}</td></tr>)}</tbody></table>
        <h3>Telegram xabarlari</h3>
        <table className="table"><tbody>{(msgs.data?.items ?? []).map((m) => <tr key={m.id} className="small"><td>{dateTimeUz(m.createdAt)}</td><td>{m.contactName ?? m.chatId}</td><td>{m.kind}</td><td>{m.status === 'failed' ? <span className="badge danger">{m.error}</span> : m.status}{m.demo ? ' (namoyish)' : ''}</td></tr>)}</tbody></table>
      </div>
    </Modal>
  );
}

/* ================================================================== Telegram bot */

export function TelegramPage(props: { operator: Operator }) {
  const { data, reload } = useLoad<any>('/telegram/settings');
  const feed = useLoad<{ items: any[] }>('/telegram/messages?limit=80');
  const [editing, setEditing] = useState(false);
  const [busy, run] = useAction();
  const [text, setText] = useState('');
  useEffect(() => {
    const t = setInterval(feed.poll, 10_000);
    return () => clearInterval(t);
  }, [feed.poll]);
  if (!data) return <div className="muted">Yuklanmoqda…</div>;
  const demo = data.mode === 'demo';
  const press = (messageId: number, d: string) => run(async () => { await api('POST', '/telegram/demo/press', { messageId, data: d }); feed.reload(); });
  const reply = (messageId: number) => {
    const t = window.prompt('Menejer javobi (izoh):');
    if (t) run(async () => { await api('POST', '/telegram/demo/message', { replyTo: messageId, text: t }); feed.reload(); });
  };
  return (
    <div className="stack">
      <div className="page-head"><h1>Telegram bot</h1>{props.operator.role === 'admin' && <button className="btn primary" onClick={() => setEditing(true)}>Sozlash</button>}</div>
      <div className={`alert ${demo ? 'danger' : 'ok'}`}>
        {demo
          ? <><b>NAMOYISH REJIMI.</b> Telegram'ga hech narsa yuborilmaydi: buyurtma xabarlari pastda ko'rinadi, menejer tugmalarini shu yerdan bosish mumkin. Bot tokeni (BotFather) olingach «Ishchi rejim» ni tanlang.</>
          : <>Ishchi rejim: @{data.botUsername} · {data.delivery === 'webhook' ? `webhook (${data.webhookUrl})` : 'long-polling'}.</>}
      </div>
      <div className="row wrap small muted">
        <span>7 kunda: yuborilgan {data.outbox.sent ?? 0}, navbatda {data.outbox.pending ?? 0}, xato {data.outbox.failed ?? 0}</span>
        {data.lastError && <span className="badge danger">Oxirgi xato: {data.lastError.error} ({dateTimeUz(data.lastError.created_at)})</span>}
      </div>
      {demo && (
        <div className="card row wrap">
          <input className="input" style={{ width: 340 }} placeholder="Botga yozish (masalan: /start <ulash kodi>)" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn" disabled={busy || !text.trim()} onClick={() => run(async () => { await api('POST', '/telegram/demo/message', { text, name: 'Namoyish menejer' }); setText(''); feed.reload(); })}>Yangi chatdan yuborish</button>
        </div>
      )}
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Vaqt</th><th>Kimga / kimdan</th><th>Xabar</th><th>Holat</th></tr></thead>
          <tbody>
            {(feed.data?.items ?? []).map((m) => (
              <tr key={m.id}>
                <td className="small">{dateTimeUz(m.createdAt)}<div className="muted">{m.direction === 'in' ? '← kiruvchi' : '→ chiquvchi'}</div></td>
                <td className="small">{m.contactName ?? `chat ${m.chatId}`}<div className="muted">{m.distributorName ?? ''}</div></td>
                <td>
                  <div style={{ whiteSpace: 'pre-wrap', maxWidth: 560 }} className="small">{telegramText(m.text)}</div>
                  {demo && m.direction === 'out' && m.buttons && <div className="row wrap" style={{ marginTop: 6 }}>{m.buttons.flat().map((b: any) => <button key={b.data} className="btn sm" disabled={busy} onClick={() => press(m.id, b.data)}>{b.text}</button>)}</div>}
                  {demo && m.direction === 'out' && m.kind === 'order' && <button className="btn sm" style={{ marginTop: 6 }} disabled={busy} onClick={() => reply(m.id)}>Javob yozish</button>}
                </td>
                <td className="small">{m.status === 'failed' ? <span className="badge danger">{m.error}</span> : m.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <TelegramSettingsDialog current={data} onClose={() => { setEditing(false); reload(); }} />}
    </div>
  );
}

/** Bot xabari: faqat <b> qalin bo'ladi, boshqa hamma narsa oddiy matn (HTML hech qachon sahifaga qo'shilmaydi). */
function telegramText(text: string) {
  const plain = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return text.split(/(<b>[\s\S]*?<\/b>)/).map((part, i) => {
    const bold = /^<b>([\s\S]*)<\/b>$/.exec(part);
    return bold ? <b key={i}>{plain(bold[1]!)}</b> : plain(part);
  });
}

function TelegramSettingsDialog(props: { current: any; onClose: () => void }) {
  const [mode, setMode] = useState<'demo' | 'live'>(props.current.mode);
  const [delivery, setDelivery] = useState<'polling' | 'webhook'>(props.current.delivery);
  const [token, setToken] = useState('');
  const [busy, run] = useAction();
  const save = () => run(async () => { await api('PUT', '/telegram/settings', { mode, delivery, ...(token ? { botToken: token } : {}) }); props.onClose(); }, 'Saqlandi');
  return (
    <Modal title="Telegram bot" onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Yopish</button><button className="btn primary" disabled={busy || (mode === 'live' && !token && !props.current.tokenStored)} onClick={save}>Saqlash</button></>}>
      <div className="stack">
        <Field label="Rejim"><select className="input" value={mode} onChange={(e) => setMode(e.target.value as 'demo')}><option value="demo">Namoyish (Telegram'ga yuborilmaydi)</option><option value="live">Ishchi rejim</option></select></Field>
        <Field label="Bot tokeni" hint={props.current.tokenStored ? 'O\'zgartirmaslik uchun bo\'sh qoldiring' : 'BotFather bergan token (123456:ABC...)'}><input className="input" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value.trim())} /></Field>
        <Field label="Xabarlarni olish" hint={props.current.webhookUrl ? `Webhook: ${props.current.webhookUrl}` : 'Webhook uchun markazning HTTPS manzili (HUB_PUBLIC_URL) kerak'}>
          <select className="input" value={delivery} onChange={(e) => setDelivery(e.target.value as 'polling')}><option value="polling">Long-polling (tashqi manzil shart emas)</option><option value="webhook">Webhook (HTTPS)</option></select>
        </Field>
        <div className="alert warn small">Token saqlashdan oldin Telegram'da tekshiriladi, shifrlangan holda saqlanadi va qayta ko'rsatilmaydi.</div>
      </div>
    </Modal>
  );
}
