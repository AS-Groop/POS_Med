import { type DrugCatalogItem, catalogItemWarnings, formatUnits, gtinFromScan, productDraftFromCatalog, unitNameKey, unitNameOptions } from '@pos-med/domain';
import { Field, Modal, MoneyInput, isTouch, money, useAction } from '@pos-med/ui';
import { useEffect, useRef, useState } from 'react';
import { type Session, allowed, api, qs, todayIso, useLoad } from '../api.ts';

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
  const [picking, setPicking] = useState(false);
  const { data, reload } = useLoad<{ items: any[] }>(`/products${qs({ q, active: 'all', limit: 300 })}`);
  const canWrite = allowed(props.session, 'catalog.write');
  // Qidiruv paytida dorilar ma'lumotnomasidan ham qidiriladi: kartochkasi yo'q dorilar ro'yxat ostida chiqadi.
  const term = q.trim();
  const scannedGtin = gtinFromScan(q);
  const { data: reference, reload: reloadReference } = useLoad<{ items: (DrugCatalogItem & { productId: string | null })[] }>(term.length >= 2 ? `/drug-catalog${qs({ q: term, limit: 30 })}` : null);
  const referenceItems = term.length >= 2 ? (reference?.items ?? []).filter((it) => !it.productId) : [];
  return (
    <div>
      <div className="page-head">
        <h1>Tovarlar</h1>
        {canWrite && (
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => setPicking(true)}>Ma'lumotnomadan qo'shish</button>
            <button className="btn primary" onClick={() => setEditing({ ...EMPTY_PRODUCT })}>Yangi tovar</button>
          </div>
        )}
      </div>
      <div className="filters">
        <Field label="Qidiruv"><input className="input w-search" placeholder="Nom, MNN, MXIK yoki shtrix-kod" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
      </div>
      {scannedGtin && <div className="muted small" style={{ margin: '-4px 0 8px' }}>Markirovka kodi skanerlandi: shtrix-kod {scannedGtin} bo'yicha qidirildi.</div>}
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
        {data && data.items.length === 0 && <div className="empty">{referenceItems.length > 0 ? 'Dorixonada bunday tovar kartochkasi yo\'q. Pastda — dorilar ma\'lumotnomasidan topilganlar.' : 'Tovar topilmadi.'}</div>}
      </div>
      {term.length < 2 && <div className="muted small" style={{ marginTop: 10 }}>Bu ro'yxatda faqat dorixonaning o'z tovar kartochkalari. Umumiy dorilar bazasidan (42 796 ta dori) topish uchun qidiruvga nom, MNN yoki shtrix-kod yozing — natijalar shu yerda chiqadi.</div>}
      {referenceItems.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <h2 style={{ fontSize: 16, margin: '0 0 8px' }}>Dorilar ma'lumotnomasidan <span className="muted small" style={{ fontWeight: 400 }}>· dorixonada kartochkasi yo'q · {referenceItems.length}{reference && reference.items.length >= 30 ? '+' : ''} ta</span></h2>
          <div className="card flush table-wrap">
            <table className="table">
              <thead><tr><th>Nomi</th><th>MNN</th><th>MXIK / shtrix-kod</th><th>Belgilar</th><th></th></tr></thead>
              <tbody>
                {referenceItems.map((it) => (
                  <tr key={it.mxikCode}>
                    <td><b>{it.name}</b><div className="small muted">{[it.form, it.regMaker ?? it.maker, it.regCountry].filter(Boolean).join(' · ')}</div></td>
                    <td className="small">{it.regInn ?? it.inn ?? '—'}</td>
                    <td className="small">{it.mxikCode}<div className="muted">{it.gtin ?? 'shtrix-kod yo\'q'}</div></td>
                    <td><div className="row wrap" style={{ gap: 4 }}>
                      {it.rx === 'rx' && <span className="badge danger">Rx</span>}
                      {it.regNumber ? <span className="badge info" title={it.regNumber}>Reyestrda</span> : <span className="badge warn" title="Davlat reyestri bilan tasdiqlangan bog'lanish yo'q">Reyestrsiz</span>}
                      {it.annulled && <span className="badge danger">Bekor qilingan</span>}
                    </div></td>
                    <td className="num">{canWrite && <button className="btn" onClick={() => setEditing(productFromCatalog(it))}>Kartochka yaratish</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {picking && <DrugCatalogDialog onClose={() => setPicking(false)} onPick={(item) => { setPicking(false); setEditing(productFromCatalog(item)); }} onOpenProduct={async (id) => { setPicking(false); setEditing(await api('GET', `/products/${id}`)); }} />}
      {editing && <ProductDialog product={editing} readOnly={!canWrite} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); reloadReference(); }} />}
    </div>
  );
}

/** Ma'lumotnoma qatoridan yangi kartochka formasi: bo'sh shablon + ma'lumotnoma qiymatlari + tekshirish eslatmalari. */
export function productFromCatalog(item: DrugCatalogItem): any {
  return { ...EMPTY_PRODUCT, ...productDraftFromCatalog(item), catalogNotes: catalogItemWarnings(item, todayIso()), catalogSource: item };
}

/**
 * Dorilar ma'lumotnomasidan qidirish (umumiy baza: Milliy katalog + Davlat reyestri). Skaner bilan ham ishlaydi:
 * shtrix-kod o'qilsa Enter bilan birga keladi va qidiruvga tushadi. Tanlangan qator tovar kartochkasi formasini to'ldiradi —
 * saqlashdan oldin foydalanuvchi ko'rib chiqadi.
 */
export function DrugCatalogDialog(props: { onClose: () => void; onPick: (item: DrugCatalogItem) => void; onOpenProduct?: (productId: string) => void; initialQuery?: string }) {
  const [q, setQ] = useState(props.initialQuery ?? '');
  const [items, setItems] = useState<(DrugCatalogItem & { productId: string | null })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data: status } = useLoad<{ version: string | null; rows: number }>('/drug-catalog/status');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!isTouch()) input.current?.focus(); }, []);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setItems(null); setError(null); return; }
    let cancelled = false;
    const timer = setTimeout(() => {
      api('GET', `/drug-catalog${qs({ q: term, limit: 30 })}`)
        .then((r) => { if (!cancelled) { setItems(r.items); setError(null); } })
        .catch((e) => { if (!cancelled) { setItems([]); setError(e instanceof Error ? e.message : 'Qidiruvda xato'); } });
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [q]);
  return (
    <Modal title="Dorilar ma'lumotnomasi" wide onClose={props.onClose} footer={<><span className="grow muted small">{status ? (status.rows > 0 ? `Ma'lumotnomada ${status.rows.toLocaleString('ru-RU')} ta dori (MXIK). Manba: Milliy katalog va Davlat reyestri.` : 'Ma\'lumotnoma yuklanmagan.') : ''}</span><button className="btn" onClick={props.onClose}>Yopish</button></>}>
      <div className="stack">
        <input ref={input} className="input" placeholder="Savdo nomi, MNN, ishlab chiqaruvchi, MXIK yoki shtrix-kod (skanerlash mumkin)" value={q} onChange={(e) => setQ(e.target.value)} />
        {error && <div className="alert danger small">{error}</div>}
        {items && items.length === 0 && !error && <div className="empty">Ma'lumotnomada topilmadi. Tovarni "Yangi tovar" orqali qo'lda kiritish mumkin.</div>}
        {items && items.length > 0 && (
          <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
            <table className="table">
              <thead><tr><th>Dori</th><th>MNN</th><th>MXIK / shtrix-kod</th><th>Belgilar</th><th></th></tr></thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.mxikCode}>
                    <td><b>{it.name}</b><div className="small muted">{[it.form, it.regMaker ?? it.maker, it.regCountry].filter(Boolean).join(' · ')}</div></td>
                    <td className="small">{it.regInn ?? it.inn ?? '—'}</td>
                    <td className="small">{it.mxikCode}<div className="muted">{it.gtin ?? 'shtrix-kod yo\'q'}</div></td>
                    <td><div className="row wrap" style={{ gap: 4 }}>
                      {it.rx === 'rx' && <span className="badge danger">Rx</span>}
                      {it.rx === 'otc' && <span className="badge">Retseptsiz</span>}
                      {it.regNumber ? <span className="badge info" title={it.regNumber}>Reyestrda</span> : <span className="badge warn" title="Davlat reyestri bilan tasdiqlangan bog'lanish yo'q">Reyestrsiz</span>}
                      {it.annulled && <span className="badge danger">Bekor qilingan</span>}
                    </div></td>
                    <td className="num">
                      {it.productId
                        ? <button className="btn" disabled={!props.onOpenProduct} onClick={() => props.onOpenProduct?.(it.productId!)}>Kartochka bor</button>
                        : <button className="btn primary" onClick={() => props.onPick(it)}>Tanlash</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

const CUSTOM_UNIT = '__custom__';

/**
 * Birlik nomi: standart birliklar (domen `STANDARD_UNIT_NAMES`) + dorixonada avval ishlatilganlar ro'yxatdan tanlanadi,
 * ro'yxatda yo'q birlik «Boshqa…» orqali qo'lda yoziladi. Mavjud qiymat (har qanday yozilishda) o'zgarmay ko'rinadi.
 */
function UnitNameInput(props: { value: string; disabled?: boolean; onChange: (value: string) => void }) {
  const { data } = useLoad<{ items: string[] }>('/products/unit-names');
  const [typing, setTyping] = useState(false);
  const options = unitNameOptions([...(data?.items ?? []), props.value]);
  const selected = options.find((o) => unitNameKey(o) === unitNameKey(props.value));
  if (typing || (props.value.trim() === '' && !props.disabled)) {
    return (
      <div className="row" style={{ gap: 6 }}>
        <input className="input" autoFocus={typing} maxLength={30} placeholder="Masalan: quti" value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(e.target.value)} />
        <button type="button" className="btn sm" title="Ro'yxatdan tanlash" disabled={props.disabled} onClick={() => { setTyping(false); if (!props.value.trim()) props.onChange('dona'); }}>Ro'yxat</button>
      </div>
    );
  }
  return (
    <select className="input" value={selected ?? props.value} disabled={props.disabled} onChange={(e) => {
      if (e.target.value === CUSTOM_UNIT) { setTyping(true); props.onChange(''); } else props.onChange(e.target.value);
    }}>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
      <option value={CUSTOM_UNIT}>Boshqa (qo'lda yozish)…</option>
    </select>
  );
}

export function ProductDialog(props: { product: any; readOnly: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const [p, setP] = useState(props.product);
  const [barcodes, setBarcodes] = useState<string>((props.product.barcodes ?? []).join('\n'));
  const [busy, run] = useAction();
  const set = (patch: object) => setP({ ...p, ...patch });
  const text = (key: string, label: string, extra: object = {}) => (
    <Field label={label}><input className="input" value={p[key] ?? ''} disabled={props.readOnly} onChange={(e) => set({ [key]: e.target.value })} {...extra} /></Field>
  );
  const save = () => run(async () => {
    const { catalogNotes: _notes, catalogSource: _source, ...fields } = p;
    const body = {
      ...fields,
      inn: p.inn || null, form: p.form || null, dosage: p.dosage || null, manufacturer: p.manufacturer || null, country: p.country || null,
      mxikCode: p.mxikCode || null, packageCode: p.packageCode || null, packSize: Number(p.packSize), minStockUnits: Number(p.minStockUnits),
      barcodes: barcodes.split(/[\s,;]+/).filter(Boolean),
    };
    let id: string = p.id;
    if (p.id) await api('PUT', `/products/${p.id}`, body);
    else id = (await api('POST', '/products', body)).id;
    props.onSaved(id);
  }, 'Saqlandi');

  return (
    <Modal title={p.id ? 'Tovar kartochkasi' : 'Yangi tovar'} wide onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Yopish</button>{!props.readOnly && <button className="btn primary" disabled={busy || !p.tradeName.trim() || !String(p.unitName ?? '').trim()} onClick={save}>Saqlash</button>}</>}>
      <div className="stack">
        {!p.id && p.catalogSource && (
          <div className="alert warn small">
            <b>Ma'lumotnomadan to'ldirildi{p.catalogSource.regNumber ? ` (guvohnoma ${p.catalogSource.regNumber})` : ''}. Saqlashdan oldin qadoq bilan solishtiring:</b>
            <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>{(p.catalogNotes as string[]).map((n, i) => <li key={i}>{n}</li>)}<li>QQS stavkasi, markirovka, saqlash sharoiti va predmet-miqdoriy hisob ma'lumotnomada yo'q: o'zingiz belgilang.</li></ul>
          </div>
        )}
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
          <Field label="Birlik nomi" hint="Ro'yxatda yo'q bo'lsa — «Boshqa…» ni tanlab o'zingiz yozing"><UnitNameInput value={p.unitName ?? ''} disabled={props.readOnly} onChange={(unitName) => set({ unitName })} /></Field>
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
