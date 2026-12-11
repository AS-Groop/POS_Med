import { computePriceLimits, effectiveMarkupBp, formatUnits, isAggregateCode, suggestRetailPrice, tryParseMarkingCode, validateRetailPrice } from '@pos-med/domain';
import { Field, Modal, MoneyInput, PHONE, dateUz, money, useAction, useMedia, useToast } from '@pos-med/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { go } from '../App.tsx';
import { LOCATION_KIND, type Session, allowed, api, qs, todayIso, useLoad } from '../api.ts';
import { DrugCatalogDialog, ProductDialog, productFromCatalog } from './Catalog.tsx';

export type DocKind = 'receipt' | 'transfer' | 'write_off' | 'supplier_return' | 'inventory';

const KIND: Record<DocKind, { title: string; one: string; path: string; permission: 'stock.receive' | 'stock.move' | 'stock.inventory' }> = {
  receipt: { title: 'Kirim hujjatlari', one: 'Kirim', path: 'kirim', permission: 'stock.receive' },
  transfer: { title: 'Ko\'chirish', one: 'Ko\'chirish', path: 'kochirish', permission: 'stock.move' },
  write_off: { title: 'Hisobdan chiqarish', one: 'Hisobdan chiqarish', path: 'chiqarish', permission: 'stock.move' },
  supplier_return: { title: 'Yetkazib beruvchiga qaytarish', one: 'Qaytarish', path: 'qaytarish', permission: 'stock.move' },
  inventory: { title: 'Inventarizatsiya', one: 'Inventarizatsiya', path: 'inventarizatsiya', permission: 'stock.inventory' },
};
const STATUS: Record<string, { cls: string; label: string }> = { draft: { cls: 'warn', label: 'Qoralama' }, posted: { cls: 'ok', label: 'O\'tkazilgan' }, cancelled: { cls: '', label: 'Bekor qilingan' } };
const SOURCE: Record<string, string> = { manual: 'Qo\'lda', edo: 'EHF', import: 'Import' };

export function DocumentsPage(props: { session: Session; kind: DocKind }) {
  const { session, kind } = props;
  const meta = KIND[kind];
  const { data } = useLoad<{ items: any[] }>(`/documents${qs({ kind })}`, [kind]);
  const [startInventory, setStartInventory] = useState(false);
  const canCreate = allowed(session, meta.permission);
  return (
    <div>
      <div className="page-head">
        <h1>{meta.title}</h1>
        {canCreate && (kind === 'inventory'
          ? <button className="btn primary" onClick={() => setStartInventory(true)}>Inventarizatsiyani boshlash</button>
          : <button className="btn primary" onClick={() => go(`${meta.path}/yangi`)}>Yangi hujjat</button>)}
      </div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Raqam</th><th>Sana</th><th>Holat</th><th>{kind === 'receipt' || kind === 'supplier_return' ? 'Kontragent' : 'Joy'}</th><th>Manba</th><th className="num">Qatorlar</th>{kind === 'receipt' && <th className="num">Kirim summasi</th>}<th>Kim yaratgan</th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((d) => (
              <tr key={d.id} className="clickable" onClick={() => go(`${meta.path}/${d.id}`)}>
                <td><b>{d.number}</b></td>
                <td>{dateUz(d.docDate)}</td>
                <td><span className={`badge ${STATUS[d.status]!.cls}`}>{STATUS[d.status]!.label}</span></td>
                <td>{kind === 'receipt' || kind === 'supplier_return' ? (d.partnerName ?? '—') : `${d.locationName}${d.toLocationName ? ` → ${d.toLocationName}` : ''}`}{d.supplierDocNo && <div className="small muted">Hujjat № {d.supplierDocNo}</div>}</td>
                <td className="small">{SOURCE[d.source]}</td>
                <td className="num">{d.lineCount}</td>
                {kind === 'receipt' && <td className="num">{d.status === 'posted' ? money(d.totalPurchase) : '—'}</td>}
                <td className="small">{d.createdByName}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.items.length === 0 && <div className="empty">Hujjat yo'q.</div>}
      </div>
      {startInventory && <StartInventoryDialog session={session} onClose={() => setStartInventory(false)} />}
    </div>
  );
}

function StartInventoryDialog(props: { session: Session; onClose: () => void }) {
  const locations = props.session.locations.filter((l) => l.active && (!props.session.user.branchId || l.branchId === props.session.user.branchId));
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [scope, setScope] = useState<'all' | 'controlled'>('all');
  const [busy, run] = useAction();
  const start = () => run(async () => {
    const location = locations.find((l) => l.id === locationId)!;
    const doc = await api('POST', '/inventory/start', { branchId: location.branchId, locationId, docDate: todayIso(), scope });
    go(`inventarizatsiya/${doc.id}`);
  });
  return (
    <Modal title="Inventarizatsiyani boshlash" onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={busy || !locationId} onClick={start}>Boshlash</button></>}>
      <div className="stack">
        <div className="alert info small">Joydagi joriy qoldiq «surati» olinadi. Savdo to'xtatilmaydi: sanoq davomidagi sotuvlar hisobga olinadi.</div>
        <Field label="Joy"><LocationSelect session={props.session} value={locationId} onChange={setLocationId} /></Field>
        <Field label="Qamrov"><select className="input" value={scope} onChange={(e) => setScope(e.target.value as 'all')}><option value="all">To'liq (joydagi barcha tovar)</option><option value="controlled">Faqat predmet-miqdoriy hisobdagi dorilar</option></select></Field>
      </div>
    </Modal>
  );
}

function LocationSelect(props: { session: Session; value: string; onChange: (id: string) => void; disabled?: boolean; exclude?: string; allBranches?: boolean }) {
  const { session } = props;
  const list = session.locations.filter((l) => l.active && l.id !== props.exclude && (props.allBranches || !session.user.branchId || l.branchId === session.user.branchId));
  return (
    <select className="input" value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(e.target.value)}>
      <option value="">— tanlang —</option>
      {list.map((l) => <option key={l.id} value={l.id}>{session.branches.find((b) => b.id === l.branchId)?.name} · {l.name} ({LOCATION_KIND[l.kind]})</option>)}
    </select>
  );
}

/** Qidiruvli tanlagich: tovar yoki (chiqim hujjatlarida) joydagi partiya. */
function Picker(props: { placeholder: string; search: (q: string) => Promise<any[]>; render: (item: any) => React.ReactNode; onPick: (item: any) => void }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); return; }
    const timer = setTimeout(() => props.search(q.trim()).then((r) => { setItems(r); setOpen(true); }).catch(() => setItems([])), 150);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <div style={{ position: 'relative', maxWidth: 560 }}>
      <input className="input" placeholder={props.placeholder} value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setTimeout(() => setOpen(false), 150)} onFocus={() => items.length && setOpen(true)} />
      {open && items.length > 0 && (
        <div className="card flush" style={{ position: 'absolute', zIndex: 10, left: 0, right: 0, top: 40, maxHeight: 320, overflowY: 'auto', boxShadow: 'var(--shadow)' }}>
          <table className="table"><tbody>
            {items.map((item, i) => <tr key={i} className="clickable" onMouseDown={() => { props.onPick(item); setQ(''); setItems([]); }}><td>{props.render(item)}</td></tr>)}
          </tbody></table>
        </div>
      )}
    </div>
  );
}

function CodesDialog(props: { line: any; readOnly: boolean; onClose: () => void; onSave: (codes: string[]) => void }) {
  const [text, setText] = useState<string>((props.line.codes ?? []).join('\n'));
  const ref = useRef<HTMLTextAreaElement>(null);
  const all = useMemo(() => [...new Set(text.split('\n').map((s) => s.trim()).filter(Boolean))], [text]);
  const boxes = all.filter((c) => isAggregateCode(c));
  const codes = all.filter((c) => !isAggregateCode(c));
  const bad = codes.filter((c) => !tryParseMarkingCode(c)).length;
  const packs = Math.ceil(props.line.units / props.line.packSize);
  const toast = useToast();
  const [busy, run] = useAction();
  // Transport quti (SSCC) kodi skanerlansa, ichidagi qadoq kodlari Asl Belgisidan olinadi (§9.3).
  const openBoxes = () => run(async () => {
    let next = codes;
    const problems: string[] = [];
    for (const box of boxes) {
      const r = await api<{ codes: string[]; forbidden: string[]; missing: string[] }>('POST', '/asl/expand', { code: box });
      next = [...new Set([...next, ...r.codes])];
      if (r.forbidden.length) problems.push(`${box}: quti hali sizning STIRingizga o'tmagan`);
      if (r.missing.length) problems.push(`${box}: Asl Belgisida topilmadi`);
    }
    setText([...next, ...boxes.filter((b) => problems.some((x) => x.startsWith(b)))].join('\n'));
    if (problems.length) toast(problems.join('; '), true);
  });
  return (
    <Modal title={`Markirovka kodlari: ${props.line.productName}`} wide onClose={props.onClose} footer={<><span className="grow muted small">Skaner har bir kodni yangi qatorga kiritadi. Transport quti kodini skanerlasangiz, ichidagi kodlarni Asl Belgisidan olish mumkin.</span><button className="btn" onClick={props.onClose}>Yopish</button>{!props.readOnly && <button className="btn primary" disabled={boxes.length > 0} title={boxes.length > 0 ? 'Avval qutilarni oching' : undefined} onClick={() => props.onSave(codes)}>Saqlash</button>}</>}>
      <div className="stack">
        <div className="row wrap">
          <span className={`badge ${codes.length === packs ? 'ok' : 'warn'}`}>Kodlar: {codes.length} / qadoqlar: {packs}</span>
          {bad > 0 && <span className="badge danger">O'qilmagan: {bad}</span>}
          {boxes.length > 0 && <span className="badge info">Quti kodlari: {boxes.length}</span>}
          {boxes.length > 0 && !props.readOnly && <button className="btn sm" disabled={busy} onClick={openBoxes} title="Asl Belgisidan quti ichidagi qadoq kodlarini olish">Qutilarni ochish</button>}
        </div>
        <textarea ref={ref} className="input" rows={14} style={{ fontFamily: 'Consolas, monospace', fontSize: 12 }} value={text} readOnly={props.readOnly} autoFocus placeholder="Har bir qadoqdagi DataMatrix kodni skanerlang" onChange={(e) => setText(e.target.value)} />
      </div>
    </Modal>
  );
}

const VERDICT: Record<string, { cls: string; label: string }> = { ok: { cls: 'ok', label: 'Tasdiqlandi' }, negative: { cls: 'danger', label: 'Salbiy' }, unknown: { cls: '', label: 'Tekshirilmadi' } };

/** Kirim kodlarining Asl Belgisi tekshiruvi natijasi (egalik, holat, muddat, seriya). */
function AslResultDialog(props: { result: any; onClose: () => void }) {
  const { result } = props;
  return (
    <Modal title="Asl Belgisi tekshiruvi" wide onClose={props.onClose} footer={<button className="btn" onClick={props.onClose}>Yopish</button>}>
      <div className="stack">
        <div className="row wrap">
          <span className="badge ok">Tasdiqlandi: {result.summary.ok}</span>
          <span className={`badge ${result.summary.negative ? 'danger' : ''}`}>Salbiy: {result.summary.negative}</span>
          {result.summary.unknown > 0 && <span className="badge warn">Tekshirilmadi: {result.summary.unknown}</span>}
        </div>
        {result.error && <div className="alert warn small">{result.error}. Tekshirilmagan kodlar kirimni to'xtatmaydi; keyinroq qayta tekshirishingiz mumkin.</div>}
        {result.summary.negative > 0 && (
          <div className={`alert ${result.policy === 'block' ? 'danger' : 'warn'} small`}>
            {result.policy === 'block'
              ? "Sozlamaga ko'ra salbiy natijali kodlar bilan kirim o'tkazilmaydi. Yetkazib beruvchi EHF ni yuborib, siz uni qabul qilganingizdan keyin qayta tekshiring yoki kodni olib tashlang."
              : "Salbiy natijali kodlar bilan ham kirim o'tkaziladi, lekin ogohlantirish yoziladi. Kod hali sizga o'tmagan bo'lsa, sotuvda ham muammo bo'ladi."}
          </div>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th>Tovar</th><th>Kod</th><th>Natija</th><th>Izoh</th></tr></thead>
            <tbody>
              {result.lines.flatMap((l: any) => l.results.map((r: any, k: number) => (
                <tr key={`${l.lineNo}-${k}`}>
                  <td className="muted">{l.lineNo}</td>
                  <td>{l.productName}</td>
                  <td style={{ fontFamily: 'Consolas, monospace', fontSize: 11, wordBreak: 'break-all' }}>{(r.code as string).split('\u001d')[0]}</td>
                  <td><span className={`badge ${VERDICT[r.verdict]!.cls}`}>{VERDICT[r.verdict]!.label}</span></td>
                  <td className="small">{r.issues.map((i: any, n: number) => <div key={n} style={{ color: i.severity === 'negative' ? 'var(--danger)' : 'var(--muted)' }}>{i.message}</div>)}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

function UnitsInput(props: { units: number; packSize: number; unitName: string; wholePacks?: boolean; disabled?: boolean; onChange: (units: number) => void }) {
  const packs = Math.floor(props.units / props.packSize);
  const loose = props.units % props.packSize;
  return (
    <div className="row units-input" style={{ gap: 5 }}>
      <input className="input sm num" style={{ width: 64 }} type="number" min={0} value={packs} disabled={props.disabled} aria-label="Qadoq" onChange={(e) => props.onChange(Math.max(0, Number(e.target.value) || 0) * props.packSize + loose)} />
      <span className="small muted">qad.</span>
      {!props.wholePacks && props.packSize > 1 && (
        <>
          <input className="input sm num" style={{ width: 56 }} type="number" min={0} max={props.packSize - 1} value={loose} disabled={props.disabled} aria-label={props.unitName} onChange={(e) => props.onChange(packs * props.packSize + Math.min(props.packSize - 1, Math.max(0, Number(e.target.value) || 0)))} />
          <span className="small muted">{props.unitName}</span>
        </>
      )}
    </div>
  );
}

export function DocumentEditor(props: { session: Session; kind: DocKind; id: string }) {
  const phone = useMedia(PHONE);
  const { session, kind } = props;
  const meta = KIND[kind];
  const isNew = props.id === 'yangi';
  const toast = useToast();
  const [busy, run] = useAction();
  const [doc, setDoc] = useState<any | null>(null);
  const [codesFor, setCodesFor] = useState<number | null>(null);
  const [aslResult, setAslResult] = useState<any | null>(null);
  // Kirimda kartochkasi yo'q dori: ma'lumotnomadan topiladi, kartochka tasdiqlanadi va qatorga qo'shiladi.
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [newProduct, setNewProduct] = useState<any | null>(null);
  const partners = useLoad<{ items: any[] }>(kind === 'receipt' || kind === 'supplier_return' ? '/partners' : null);
  const settings = session.org.settings;

  const load = async () => setDoc(await api('GET', `/documents/${props.id}`));
  useEffect(() => {
    if (!isNew) return void run(load);
    const defaultLocation = session.locations.find((l) => l.active && (!session.user.branchId || l.branchId === session.user.branchId) && l.kind === (kind === 'receipt' ? 'storage' : 'sale')) ?? session.locations[0];
    setDoc({ kind, status: 'draft', docDate: todayIso(), branchId: defaultLocation?.branchId, locationId: defaultLocation?.id ?? '', toLocationId: '', partnerId: '', supplierDocNo: '', supplierDocDate: '', reason: '', note: '', lines: [] });
  }, [props.id]);

  if (!doc) return <div className="empty">Yuklanmoqda…</div>;
  const readOnly = doc.status !== 'draft' || !allowed(session, meta.permission);
  const set = (patch: object) => setDoc({ ...doc, ...patch });
  const setLine = (index: number, patch: object) => set({ lines: doc.lines.map((l: any, i: number) => (i === index ? { ...l, ...patch } : l)) });
  const removeLine = (index: number) => set({ lines: doc.lines.filter((_: any, i: number) => i !== index) });

  const priceCtx = (l: any) => ({ rx: l.rx, basePrice: l.basePrice ?? null, purchasePrice: l.purchasePrice ?? 0, vatRateBp: l.vatRateBp, referentPrice: l.referentPrice ?? null });

  const payload = () => {
    const location = session.locations.find((l) => l.id === doc.locationId);
    return {
      kind, branchId: location?.branchId ?? doc.branchId, docDate: doc.docDate, locationId: doc.locationId,
      toLocationId: doc.toLocationId || null, partnerId: doc.partnerId || null, supplierDocNo: doc.supplierDocNo || null,
      supplierDocDate: doc.supplierDocDate || null, reason: doc.reason || null, note: doc.note || null,
      lines: doc.lines.map((l: any) => ({
        productId: l.productId, batchId: l.batchId ?? null, series: l.series || null, expiryDate: l.expiryDate || null, manufactureDate: l.manufactureDate || null,
        units: l.units, bookUnits: l.bookUnits ?? null, basePrice: l.basePrice ?? null, purchasePrice: l.purchasePrice ?? null, retailPrice: l.retailPrice ?? null,
        certificateNo: l.certificateNo || null, codes: l.codes ?? [], note: l.note || null,
      })),
    };
  };

  const save = async (): Promise<string> => {
    if (!doc.locationId) throw new Error('Joyni tanlang');
    if (isNew) return (await api('POST', '/documents', payload())).id;
    await api('PUT', `/documents/${props.id}`, payload());
    return props.id;
  };
  const onSave = () => run(async () => {
    const id = await save();
    if (isNew) go(`${meta.path}/${id}`);
    else await load();
  }, 'Saqlandi');
  const onPost = () => run(async () => {
    const id = await save();
    try {
      // Kirimda kodlar bo'lsa, o'tkazishdan oldin Asl Belgisida o'zi tekshiriladi. Ulanmagan yoki internet yo'q bo'lsa — jim davom etadi.
      if (isReceipt && doc.lines.some((l: any) => (l.codes?.length ?? 0) > 0)) {
        const check = await api<any>('POST', `/documents/${id}/asl-check`).catch(() => null);
        if (check?.error) toast(`Asl Belgisi tekshiruvi bajarilmadi: ${check.error}`, true);
        else if (check && check.summary.negative > 0) {
          setAslResult(check);
          if (check.policy === 'block' || !confirm(`Asl Belgisi: ${check.summary.negative} ta kod tekshiruvdan o'tmadi (sabablari jadvalda). Baribir o'tkazilsinmi?`)) return;
        } else if (check) toast(`Asl Belgisi: ${check.summary.ok} ta kod tasdiqlandi`);
      }
      await api('POST', `/documents/${id}/post`);
      toast('Hujjat o\'tkazildi');
    } finally {
      if (isNew) go(`${meta.path}/${id}`);
      else await load();
    }
  });
  // Asl Belgisi: hujjat saqlanadi, keyin barcha kodlar tekshiriladi. Natija tugunda qoladi va "O'tkazish" unga qaraydi.
  const onAslCheck = () => run(async () => {
    const id = await save();
    setAslResult(await api('POST', `/documents/${id}/asl-check`));
    if (isNew) go(`${meta.path}/${id}`);
    else await load();
  });
  const onCancel = () => confirm(doc.status === 'posted' ? 'O\'tkazilgan kirim bekor qilinsinmi? Qoldiq qaytariladi.' : 'Qoralama bekor qilinsinmi?') && run(async () => {
    await api('POST', `/documents/${props.id}/cancel`);
    await load();
  }, 'Bekor qilindi');

  const addProduct = (p: any) => set({
    lines: [...doc.lines, { productId: p.id, productName: p.tradeName, packSize: p.packSize, unitName: p.unitName, rx: p.rx, marked: p.marked, vatRateBp: p.vatRateBp, referentPrice: p.referentPrice, series: '', expiryDate: '', units: p.packSize, basePrice: null, purchasePrice: null, retailPrice: null, codes: [] }],
  });
  const addBatch = (s: any) => {
    if (doc.lines.some((l: any) => l.batchId === s.batchId)) return toast('Bu partiya hujjatda bor', true);
    set({ lines: [...doc.lines, { productId: s.productId, productName: s.productName, packSize: s.packSize, unitName: s.unitName, rx: s.rx, marked: s.marked, batchId: s.batchId, series: s.series, expiryDate: s.expiryDate, units: Math.min(s.units, s.packSize), available: s.units, codes: [] }] });
  };

  const isReceipt = kind === 'receipt';
  const isInventory = kind === 'inventory';
  const totalPurchase = isReceipt ? doc.lines.reduce((a: number, l: any) => a + (l.purchasePrice ?? 0) * (l.units / l.packSize), 0) : 0;
  const saveButton = <button className="btn" disabled={busy} onClick={onSave}>Saqlash</button>;
  const postButton = <button className="btn primary" disabled={busy || doc.lines.length === 0} onClick={onPost}>O'tkazish</button>;

  return (
    <div className="stack">
      <div className="page-head">
        <div className="row">
          <a href={`#/${meta.path}`} className="btn ghost sm">← Ro'yxat</a>
          <h1>{meta.one} {doc.number ?? '(yangi)'}</h1>
          <span className={`badge ${STATUS[doc.status]!.cls}`}>{STATUS[doc.status]!.label}</span>
          {doc.source === 'edo' && <span className="badge info">EHF asosida</span>}
        </div>
        <div className="row">
          {!readOnly && !phone && saveButton}
          {!readOnly && isReceipt && doc.lines.some((l: any) => (l.codes?.length ?? 0) > 0) && <button className="btn" disabled={busy} onClick={onAslCheck} title="Kodlar sizning STIRingizga o'tganini, holati va muddatini Asl Belgisida tekshirish">Asl Belgisida tekshirish</button>}
          {!readOnly && !phone && postButton}
          {!isNew && allowed(session, meta.permission) && (doc.status === 'draft' || (doc.status === 'posted' && isReceipt)) && <button className="btn danger" disabled={busy} onClick={onCancel}>Bekor qilish</button>}
        </div>
      </div>
      {/* Telefonda ekran pastiga yopishadi (web.css): uzun hujjatda saqlash uchun tepaga qaytish shart emas. */}
      {!readOnly && phone && <div className="doc-dock">{saveButton}{postButton}</div>}

      <div className="card">
        <div className="grid4">
          <Field label="Sana"><input className="input" type="date" value={doc.docDate} disabled={readOnly} onChange={(e) => set({ docDate: e.target.value })} /></Field>
          <Field label={isReceipt ? 'Qabul qiluvchi joy' : kind === 'transfer' ? 'Qayerdan' : 'Joy'}><LocationSelect session={session} value={doc.locationId} disabled={readOnly || isInventory || (!isReceipt && doc.lines.length > 0)} onChange={(id) => set({ locationId: id })} /></Field>
          {kind === 'transfer' && <Field label="Qayerga"><LocationSelect session={session} value={doc.toLocationId ?? ''} disabled={readOnly} exclude={doc.locationId} allBranches onChange={(id) => set({ toLocationId: id })} /></Field>}
          {(isReceipt || kind === 'supplier_return') && (
            <Field label="Yetkazib beruvchi">
              <select className="input" value={doc.partnerId ?? ''} disabled={readOnly} onChange={(e) => set({ partnerId: e.target.value })}>
                <option value="">— tanlang —</option>
                {(partners.data?.items ?? []).filter((p) => p.active || p.id === doc.partnerId).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.tin})</option>)}
              </select>
            </Field>
          )}
          {isReceipt && <Field label="Yetkazib beruvchi hujjati №"><input className="input" value={doc.supplierDocNo ?? ''} disabled={readOnly} onChange={(e) => set({ supplierDocNo: e.target.value })} /></Field>}
          {isReceipt && <Field label="Hujjat sanasi"><input className="input" type="date" value={doc.supplierDocDate ?? ''} disabled={readOnly} onChange={(e) => set({ supplierDocDate: e.target.value })} /></Field>}
          {kind === 'write_off' && <Field label="Sabab"><input className="input" value={doc.reason ?? ''} disabled={readOnly} placeholder="Muddati o'tgan, shikastlangan…" onChange={(e) => set({ reason: e.target.value })} /></Field>}
          <Field label="Izoh"><input className="input" value={doc.note ?? ''} disabled={readOnly} onChange={(e) => set({ note: e.target.value })} /></Field>
        </div>
      </div>

      {!readOnly && !isInventory && (
        isReceipt
          ? (
            <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
              <div className="grow" style={{ maxWidth: 560 }}><Picker placeholder="Tovar qo'shish: nom, MNN yoki shtrix-kod" search={async (q) => (await api('GET', `/products${qs({ q, limit: 20 })}`)).items} onPick={addProduct} render={(p) => <><b>{p.tradeName}</b> {p.rx && <span className="badge danger">Rx</span>} <span className="small muted">{[p.inn, p.manufacturer].filter(Boolean).join(' · ')}</span></>} /></div>
              {allowed(session, 'catalog.write') && <button className="btn" title="Tovar ro'yxatda bo'lmasa: dorilar ma'lumotnomasidan topib, kartochka yarating" onClick={() => setCatalogOpen(true)}>Ma'lumotnomadan qo'shish</button>}
            </div>
          )
          : doc.locationId
            ? <Picker placeholder="Partiya qo'shish: tovar nomi yoki seriya" search={async (q) => (await api('GET', `/stock${qs({ q, locationId: doc.locationId, limit: 30 })}`)).items} onPick={addBatch} render={(s) => <><b>{s.productName}</b> <span className="small muted">seriya {s.series} · {dateUz(s.expiryDate)} · qoldiq {formatUnits(s.units, s.packSize, s.unitName)}</span></>} />
            : <div className="alert info small">Avval joyni tanlang.</div>
      )}

      <div className="card flush table-wrap">
        <table className="table lines">
          <thead>
            <tr>
              <th>#</th><th>Tovar</th><th>Seriya</th><th>Yaroqlilik muddati</th>
              {isInventory ? <><th className="num">Hisobda</th><th>Sanoq</th><th className="num">Farq</th></> : <th>Miqdor</th>}
              {isReceipt && <><th>Baza narx (QQSsiz)</th><th>Kirim narxi (QQS bilan)</th><th>Sotuv narxi</th></>}
              {!isInventory && <th>Kodlar</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l: any, i: number) => {
              const violations = isReceipt && l.retailPrice && l.purchasePrice !== null ? validateRetailPrice(l.retailPrice, priceCtx(l), settings.pricing) : [];
              const limits = isReceipt ? computePriceLimits(priceCtx(l), settings.pricing) : null;
              const diff = isInventory ? l.units - (l.bookUnits ?? 0) : 0;
              const packs = Math.ceil(l.units / l.packSize);
              return (
                <tr key={i}>
                  <td className="muted">{i + 1}</td>
                  <td><b>{l.productName}</b> {l.rx && <span className="badge danger">Rx</span>}<div className="small muted">{l.packSize} {l.unitName}{l.available !== undefined ? ` · qoldiq ${formatUnits(l.available, l.packSize, l.unitName)}` : ''}</div></td>
                  <td>{isReceipt ? <input className="input sm" style={{ width: 110 }} value={l.series ?? ''} disabled={readOnly} onChange={(e) => setLine(i, { series: e.target.value })} /> : l.series}</td>
                  <td>{isReceipt ? <input className="input sm" type="date" value={l.expiryDate ?? ''} disabled={readOnly} onChange={(e) => setLine(i, { expiryDate: e.target.value })} /> : dateUz(l.expiryDate)}</td>
                  {isInventory ? (
                    <>
                      <td className="num">{formatUnits(l.bookUnits ?? 0, l.packSize, l.unitName)}</td>
                      <td><UnitsInput units={l.units} packSize={l.packSize} unitName={l.unitName} disabled={readOnly} onChange={(units) => setLine(i, { units })} /></td>
                      <td className="num">{diff === 0 ? '—' : <span className={`badge ${diff > 0 ? 'info' : 'danger'}`}>{diff > 0 ? '+' : ''}{diff} {l.unitName}</span>}</td>
                    </>
                  ) : (
                    <td><UnitsInput units={l.units} packSize={l.packSize} unitName={l.unitName} wholePacks={isReceipt} disabled={readOnly} onChange={(units) => setLine(i, { units })} /></td>
                  )}
                  {isReceipt && (
                    <>
                      <td><MoneyInput className="sm" value={l.basePrice ?? null} disabled={readOnly} placeholder={l.rx ? 'majburiy' : '—'} onChange={(v) => setLine(i, { basePrice: v || null })} /></td>
                      <td><MoneyInput className="sm" value={l.purchasePrice ?? null} disabled={readOnly} onChange={(v) => setLine(i, { purchasePrice: v })} /></td>
                      <td>
                        <div className="row" style={{ gap: 5 }}>
                          <MoneyInput className="sm" value={l.retailPrice ?? null} disabled={readOnly} onChange={(v) => setLine(i, { retailPrice: v })} />
                          {!readOnly && l.purchasePrice > 0 && <button className="btn sm" title="Standart ustama bilan hisoblash (chegaradan oshmaydi)" onClick={() => setLine(i, { retailPrice: suggestRetailPrice(priceCtx(l), settings.receipt.defaultMarkupBp, settings.receipt.priceRoundTo, settings.pricing) })}>Hisobla</button>}
                        </div>
                        {limits?.max != null && <div className="small muted">Chegara: {money(limits.max)}</div>}
                        {l.retailPrice > 0 && l.basePrice > 0 && <div className="small muted">Ustama: {(effectiveMarkupBp(l.retailPrice, l.basePrice, l.vatRateBp) / 100).toFixed(1)}%</div>}
                        {violations.map((v, k) => <div key={k} className="small" style={{ color: v.blocking ? 'var(--danger)' : 'var(--warn)' }}>{v.message}</div>)}
                      </td>
                    </>
                  )}
                  {!isInventory && (
                    <td>{l.marked ? <button className={`btn sm${(l.codes?.length ?? 0) === packs ? '' : ' danger'}`} onClick={() => setCodesFor(i)}>{l.codes?.length ?? 0} / {packs}</button> : <span className="muted small">—</span>}</td>
                  )}
                  <td>{!readOnly && !isInventory && <button className="btn ghost sm" aria-label="O'chirish" onClick={() => removeLine(i)}>✕</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {doc.lines.length === 0 && <div className="empty">Qatorlar yo'q.</div>}
      </div>

      {isReceipt && <div className="row spread"><span className="muted small">EHFda yaroqlilik muddati bo'lmaydi: uni har bir qatorda kiriting yoki DataMatrix koddan olinganini tekshiring.</span><span>Kirim summasi: <b>{money(Math.round(totalPurchase))}</b> so'm</span></div>}
      {aslResult && <AslResultDialog result={aslResult} onClose={() => setAslResult(null)} />}
      {catalogOpen && <DrugCatalogDialog onClose={() => setCatalogOpen(false)} onPick={(item) => { setCatalogOpen(false); setNewProduct(productFromCatalog(item)); }} onOpenProduct={async (id) => { setCatalogOpen(false); addProduct(await api('GET', `/products/${id}`)); }} />}
      {newProduct && <ProductDialog product={newProduct} readOnly={false} onClose={() => setNewProduct(null)} onSaved={async (id) => { setNewProduct(null); addProduct(await api('GET', `/products/${id}`)); }} />}
      {codesFor !== null && doc.lines[codesFor] && <CodesDialog line={doc.lines[codesFor]} readOnly={readOnly} onClose={() => setCodesFor(null)} onSave={(codes) => {
        // Koddagi yaroqlilik muddati (AI 17) qatorda hali kiritilmagan bo'lsa, avtomatik to'ldiriladi.
        const expiry = codes.map((c) => tryParseMarkingCode(c)?.expiry).find(Boolean);
        setLine(codesFor, { codes, ...(isReceipt && expiry && !doc.lines[codesFor].expiryDate ? { expiryDate: expiry } : {}) });
        setCodesFor(null);
      }} />}
    </div>
  );
}
