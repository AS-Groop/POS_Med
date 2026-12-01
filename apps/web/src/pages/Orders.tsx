import { COMPARE_ISSUE_UZ, type CompareIssue, ORDER_STATUS_UZ, type OrderStatus, splitByMinOrder } from '@pos-med/domain';
import { Field, Modal, dateTimeUz, dateUz, money, useAction } from '@pos-med/ui';
import { useEffect, useMemo, useState } from 'react';
import { go } from '../App.tsx';
import { type Session, allowed, api, todayIso, useLoad } from '../api.ts';

/**
 * Distribyutorlarga buyurtma (docs/BUYURTMA.md).
 * Narxlar markaziy serverdagi kunlik prays-listlardan; buyurtma markaz orqali distribyutor menejeriga (Telegram) yetkaziladi.
 * Savat shu brauzer oynasida (sessionStorage) turadi; «Yuborish» bosilganda har bir distribyutor uchun alohida buyurtma tuziladi.
 */

interface Offer {
  priceItemId: string; distributorId: string; distributorName: string; code: string | null; name: string; manufacturer: string | null;
  gtin: string | null; mxikCode: string | null; price: number; stock: number | null; expiry: string | null; priceDate: string; annulled: boolean | null; productId: string | null;
}
interface Need { productId: string; tradeName: string; form: string | null; manufacturer: string | null; packSize: number; unitName: string; stockUnits: number; soldUnits: number; onOrderUnits: number; minStockUnits: number; askedCount: number; suggestedPacks: number }
interface Requested { key: string; name: string; mxikCode: string | null; count: number; lastAt: string }
interface Distributor { id: string; name: string; tin: string; phone: string | null; minOrderAmount: number; responseMinutes: number; priceDate: string | null; priceRows: number | null; reachable: boolean }
interface CartLine { offer: Offer; qty: number; productName: string | null }

const CART_KEY = 'posmed.orderCart';
const loadCart = (): CartLine[] => {
  try {
    return JSON.parse(sessionStorage.getItem(CART_KEY) ?? '[]') as CartLine[];
  } catch {
    return [];
  }
};

const STATUS_TONE: Partial<Record<OrderStatus, string>> = { draft: '', sent: 'info', delivered: 'info', accepted: 'ok', shipped: 'accent', received: 'ok', rejected: 'danger', cancelled: '' };
export function OrderStatusBadge(props: { status: OrderStatus; overdue?: boolean }) {
  return (
    <>
      <span className={`badge ${STATUS_TONE[props.status] ?? ''}`}>{ORDER_STATUS_UZ[props.status] ?? props.status}</span>
      {props.overdue && <> <span className="badge warn">Javob kechikmoqda</span></>}
    </>
  );
}

const monthYear = (iso: string | null) => (iso ? `${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '—');

export function OrdersPage(props: { session: Session }) {
  const [tab, setTab] = useState<'prices' | 'orders'>('prices');
  const [cart, setCartState] = useState<CartLine[]>(loadCart);
  const setCart = (next: CartLine[]) => {
    setCartState(next);
    try {
      sessionStorage.setItem(CART_KEY, JSON.stringify(next));
    } catch {
      // brauzer xotirasi yopiq — savat faqat shu sahifada
    }
  };
  const distributors = useLoad<{ items: Distributor[] }>('/orders/distributors');
  const tabs: [typeof tab, string][] = [['prices', `Narxlar va savat${cart.length ? ` (${cart.length})` : ''}`], ['orders', 'Buyurtmalar']];
  return (
    <div className="stack">
      <div className="page-head"><h1>Distribyutorlarga buyurtma</h1></div>
      {distributors.error && <div className="alert warn">{distributors.error}</div>}
      <div className="tabs">{tabs.map(([key, label]) => <button key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab === 'prices'
        ? <PricesTab session={props.session} distributors={distributors.data?.items ?? []} cart={cart} setCart={setCart} onSent={() => setTab('orders')} />
        : <OrdersTab session={props.session} />}
    </div>
  );
}

/* ------------------------------------------------------------------ narxlar va savat */

function PricesTab(props: { session: Session; distributors: Distributor[]; cart: CartLine[]; setCart: (c: CartLine[]) => void; onSent: () => void }) {
  const { session, cart, setCart } = props;
  const branches = session.branches.filter((b) => b.active && (!session.user.branchId || b.id === session.user.branchId));
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [mode, setMode] = useState<'needs' | 'search'>('needs');
  const [q, setQ] = useState('');
  const [needs, setNeeds] = useState<Need[] | null>(null);
  const [requested, setRequested] = useState<Requested[]>([]);
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [showAll, setShowAll] = useState(false);
  const [splitNote, setSplitNote] = useState<string[] | null>(null);
  const [busy, run] = useAction();

  const loadNeeds = () => run(async () => {
    const n = await api<{ items: Need[]; requested: Requested[] }>('GET', `/orders/needs?branchId=${branchId}${showAll ? '&all=true' : ''}`);
    setNeeds(n.items);
    setRequested(n.requested ?? []);
    setQty(Object.fromEntries(n.items.map((i) => [i.productId, i.suggestedPacks])));
    setOffers(n.items.length ? (await api<{ items: Offer[] }>('POST', '/orders/offers', { productIds: n.items.slice(0, 500).map((i) => i.productId) })).items : []);
  });
  const search = (text = q) => run(async () => {
    setNeeds(null);
    setOffers((await api<{ items: Offer[] }>('POST', '/orders/offers', { q: text })).items);
  });
  const searchFor = (text: string) => {
    const t = text.replace(/[^\p{L}\p{N} -]/gu, ' ').trim().split(/\s+/).slice(0, 3).join(' ');
    setQ(t);
    setMode('search');
    void search(t);
  };
  useEffect(() => {
    if (mode === 'needs' && branchId) void loadNeeds();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, branchId, showAll]);

  const inCart = (id: string) => cart.find((l) => l.offer.priceItemId === id);
  const add = (offer: Offer, packs: number, productName: string | null) => {
    if (packs <= 0) return;
    // Bitta tovar uchun bitta taklif: boshqa distribyutordagisi almashtiriladi.
    const rest = cart.filter((l) => l.offer.priceItemId !== offer.priceItemId && !(offer.productId && l.offer.productId === offer.productId));
    setCart([...rest, { offer, qty: packs, productName }]);
  };
  const offersFor = (productId: string) => (offers ?? []).filter((o) => o.productId === productId && !o.annulled).sort((a, b) => a.price - b.price);

  const pickAllCheapest = () => {
    if (!needs) return;
    const minExpiry = new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10);
    const lines = needs.filter((n) => (qty[n.productId] ?? 0) > 0).map((n) => ({ key: n.productId, packs: qty[n.productId] ?? 0, name: n.tradeName }));
    const mins = new Map(props.distributors.map((d) => [d.id, d.minOrderAmount]));
    const r = splitByMinOrder(lines, (l) => offersFor(l.key), (id) => mins.get(id) ?? 0, minExpiry);
    const next = cart.filter((c) => !lines.some((l) => l.key === c.offer.productId));
    for (const [, items] of r.byDistributor) for (const { line, offer } of items) next.push({ offer: offer as Offer, qty: line.packs, productName: line.name });
    setCart(next);
    const name = (id: string) => props.distributors.find((d) => d.id === id)?.name ?? id;
    setSplitNote([
      `${lines.length - r.missing.length} ta dori ${r.byDistributor.size} ta distribyutorga bo'lindi (muddati 6 oydan kam va qoldig'i yetmaydigan takliflar olinmadi).`,
      ...(r.moved ? [`Minimal buyurtma summasi sababli ${r.moved} ta qator boshqa distribyutorga o'tkazildi (+${money(r.extraCost)} so'm).`] : []),
      ...r.belowMin.map((b) => `«${name(b.distributorId)}»: ${money(b.total)} so'm — minimal summa ${money(b.min)} ga yetmaydi. Qator qo'shing yoki boshqa taklifni tanlang.`),
      ...(r.missing.length ? [`Mos taklif topilmadi: ${r.missing.map((m) => m.name).join(', ')}.`] : []),
    ]);
  };

  return (
    <div className="stack">
      <div className="filters">
        {branches.length > 1 && <Field label="Filial"><select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
        <div className="segmented" role="group">
          <button className={mode === 'needs' ? 'on' : ''} onClick={() => setMode('needs')}>Kam qolganlar</button>
          <button className={mode === 'search' ? 'on' : ''} onClick={() => setMode('search')}>Qidiruv</button>
        </div>
        {mode === 'search' && (
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (q.trim().length >= 2) search(); }}>
            <input className="input" style={{ width: 320 }} autoFocus placeholder="Dori nomi (lotin yoki kirill)" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn primary" disabled={busy || q.trim().length < 2}>Qidirish</button>
          </form>
        )}
        {mode === 'needs' && <label className="check"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Barcha tovarlar</label>}
        {mode === 'needs' && needs && needs.length > 0 && <button className="btn" disabled={busy} onClick={pickAllCheapest}>Eng arzonlarini savatga</button>}
      </div>

      {splitNote && <div className="alert info small">{splitNote.map((t, i) => <div key={i}>{t}</div>)}</div>}
      {props.distributors.length > 0 && (
        <div className="small muted">
          Distribyutorlar: {props.distributors.map((d) => `${d.name} (prays ${d.priceDate ? dateUz(d.priceDate) : 'yo\'q'}${d.minOrderAmount ? `, kamida ${money(d.minOrderAmount)}` : ''})`).join(' · ')}
        </div>
      )}

      {mode === 'needs' && requested.length > 0 && (
        <div className="card stack">
          <b>Dorixonada yo'q, lekin so'ralgan (defektura, 30 kun)</b>
          <div className="row wrap">
            {requested.map((r) => (
              <button key={r.key} className="btn sm" title={`Oxirgi marta: ${dateTimeUz(r.lastAt)}`} onClick={() => searchFor(r.name)}>{r.name} · {r.count} marta</button>
            ))}
          </div>
          <div className="small muted">Bosing — distribyutorlar praysidan qidiriladi. Kirimda kartochka dorilar ma'lumotnomasidan ochiladi.</div>
        </div>
      )}

      {mode === 'needs' && needs && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Tovar</th><th className="num">Qoldiq</th><th className="num">Sotuv (30 kun)</th><th className="num">Yo'lda</th><th className="num">Buyurtma (qadoq)</th><th>Takliflar (arzonidan)</th></tr></thead>
            <tbody>
              {needs.map((n) => {
                const list = offersFor(n.productId);
                return (
                  <tr key={n.productId}>
                    <td><b>{n.tradeName}</b>{n.askedCount > 0 && <> <span className="badge warn" title="Kassada «So'raldi» deb qayd qilingan (defektura)">So'ralgan: {n.askedCount}</span></>}<div className="small muted">{[n.form, n.manufacturer].filter(Boolean).join(' · ')}{n.minStockUnits ? ` · min ${n.minStockUnits} ${n.unitName}` : ''}</div></td>
                    <td className="num">{n.stockUnits}</td><td className="num">{n.soldUnits}</td><td className="num">{n.onOrderUnits || ''}</td>
                    <td className="num"><input className="input" type="number" min={0} style={{ width: 80 }} value={qty[n.productId] ?? 0} onChange={(e) => setQty({ ...qty, [n.productId]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></td>
                    <td>
                      {list.length === 0 ? <span className="small muted">Praysda yo'q</span> : (
                        <div className="row wrap">
                          {list.slice(0, 4).map((o, i) => {
                            const chosen = inCart(o.priceItemId);
                            return (
                              <button key={o.priceItemId} className={`btn sm ${chosen ? 'primary' : ''}`} title={`${o.name}${o.manufacturer ? ` · ${o.manufacturer}` : ''}\nQoldiq: ${o.stock ?? 'noma\'lum'} · muddat ${monthYear(o.expiry)} · prays ${dateUz(o.priceDate)}`}
                                onClick={() => add(o, qty[n.productId] ?? 0, n.tradeName)}>
                                {i === 0 && '★ '}{o.distributorName}: {money(o.price)}{o.stock !== null && o.stock < (qty[n.productId] ?? 0) ? ' (yetmaydi)' : ''}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {needs.length === 0 && <div className="empty">Hozir buyurtma kerak bo'lgan tovar yo'q (qoldiq minimal va 14 kunlik sotuvdan yuqori). «Barcha tovarlar» ni belgilang yoki kerakli dorini «Qidiruv» orqali toping.</div>}
        </div>
      )}

      {mode === 'search' && offers && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Distribyutordagi nom</th><th>Distribyutor</th><th className="num">Narx</th><th className="num">Qoldiq</th><th>Muddat</th><th>Kartochka</th><th className="num">Qadoq</th><th /></tr></thead>
            <tbody>
              {offers.map((o) => (
                <tr key={o.priceItemId}>
                  <td>{o.name}<div className="small muted">{[o.manufacturer, o.code].filter(Boolean).join(' · ')}</div>{o.annulled && <span className="badge danger">Guvohnoma bekor qilingan</span>}</td>
                  <td>{o.distributorName}<div className="small muted">prays {dateUz(o.priceDate)}</div></td>
                  <td className="num"><b>{money(o.price)}</b></td><td className="num">{o.stock ?? '—'}</td><td>{monthYear(o.expiry)}</td>
                  <td className="small">{o.productId ? <span className="badge ok">Bor</span> : <span className="badge" title="Kirimda kartochka ma'lumotnomadan ochiladi">Yo'q</span>}</td>
                  <td className="num"><input className="input" type="number" min={1} style={{ width: 70 }} value={qty[o.priceItemId] ?? 1} onChange={(e) => setQty({ ...qty, [o.priceItemId]: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} /></td>
                  <td><button className={`btn sm ${inCart(o.priceItemId) ? 'primary' : ''}`} disabled={Boolean(o.annulled)} onClick={() => add(o, qty[o.priceItemId] ?? 1, null)}>{inCart(o.priceItemId) ? 'Savatda' : 'Savatga'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {offers.length === 0 && <div className="empty">Prays-listlarda topilmadi.</div>}
        </div>
      )}

      <Cart session={session} branchId={branchId} distributors={props.distributors} cart={cart} setCart={setCart} onSent={props.onSent} />
    </div>
  );
}

function Cart(props: { session: Session; branchId: string; distributors: Distributor[]; cart: CartLine[]; setCart: (c: CartLine[]) => void; onSent: () => void }) {
  const { cart, setCart } = props;
  const [comment, setComment] = useState('');
  const [busy, run] = useAction();
  const groups = useMemo(() => {
    const m = new Map<string, CartLine[]>();
    for (const l of cart) m.set(l.offer.distributorId, [...(m.get(l.offer.distributorId) ?? []), l]);
    return [...m.entries()];
  }, [cart]);
  if (!cart.length) return <div className="card small muted">Savat bo'sh. Taklifni bosib savatga qo'shing — har bir distribyutor uchun alohida buyurtma tuziladi.</div>;

  const submit = (distributorId: string, lines: CartLine[], send: boolean) => run(async () => {
    const d = props.distributors.find((x) => x.id === distributorId);
    const created = await api<{ id: string }>('POST', '/orders', {
      branchId: props.branchId, distributorId, distributorName: lines[0]!.offer.distributorName, distributorTin: d?.tin ?? null, comment: comment || null,
      lines: lines.map((l) => ({ priceItemId: l.offer.priceItemId, productId: l.offer.productId, mxikCode: l.offer.mxikCode, gtin: l.offer.gtin, code: l.offer.code, name: l.offer.name, manufacturer: l.offer.manufacturer, qty: l.qty, price: l.offer.price, expiry: l.offer.expiry })),
    });
    setCart(cart.filter((l) => l.offer.distributorId !== distributorId));
    if (send) {
      const r = await api<{ reachable: boolean }>('POST', `/orders/${created.id}/send`);
      if (!r.reachable) throw new Error('Buyurtma markazga yetdi, lekin distribyutorning Telegram bog\'lanishi hali sozlanmagan: xizmat ko\'rsatuvchi xabardor. Holatini «Buyurtmalar» bo\'limida kuzating');
    }
    props.onSent();
  }, send ? 'Buyurtma distribyutorga yuborildi' : 'Qoralama saqlandi');

  return (
    <div className="stack">
      <h2>Savat</h2>
      {groups.map(([distributorId, lines]) => {
        const d = props.distributors.find((x) => x.id === distributorId);
        const total = lines.reduce((s, l) => s + l.offer.price * l.qty, 0);
        const short = d && total < d.minOrderAmount;
        return (
          <div key={distributorId} className="card stack">
            <div className="row spread wrap">
              <b>{lines[0]!.offer.distributorName}</b>
              <span className="small muted">{d?.phone ?? ''}{d && !d.reachable ? ' · Telegram ulanmagan' : ''}</span>
            </div>
            <table className="table">
              <tbody>
                {lines.map((l) => (
                  <tr key={l.offer.priceItemId}>
                    <td>{l.offer.name}<div className="small muted">{l.productName ?? (l.offer.productId ? '' : 'kartochka yo\'q')}</div></td>
                    <td className="num" style={{ width: 90 }}><input className="input" type="number" min={1} value={l.qty} onChange={(e) => setCart(cart.map((c) => (c === l ? { ...c, qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : c)))} /></td>
                    <td className="num">× {money(l.offer.price)}</td><td className="num"><b>{money(l.offer.price * l.qty)}</b></td>
                    <td style={{ width: 40 }}><button className="btn sm" title="Olib tashlash" onClick={() => setCart(cart.filter((c) => c !== l))}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row spread wrap">
              <span>Jami: <b>{money(total)} so'm</b>{short && <span className="badge warn"> Minimal buyurtma {money(d.minOrderAmount)}</span>}</span>
              <div className="row">
                <button className="btn" disabled={busy} onClick={() => submit(distributorId, lines, false)}>Qoralama</button>
                <button className="btn primary" disabled={busy || Boolean(short)} onClick={() => submit(distributorId, lines, true)}>Yuborish</button>
              </div>
            </div>
          </div>
        );
      })}
      <Field label="Izoh (barcha buyurtmalarga)"><input className="input" value={comment} maxLength={500} placeholder="Masalan: ertalab 10:00 gacha" onChange={(e) => setComment(e.target.value)} /></Field>
    </div>
  );
}

/* ------------------------------------------------------------------ buyurtmalar */

function OrdersTab(props: { session: Session }) {
  const list = useLoad<{ items: any[] }>('/orders');
  const [opened, setOpened] = useState<string | null>(null);
  const [busy, run] = useAction();
  // Ochiq buyurtmalar holati markazdan: sahifa ochilganda va har daqiqada.
  useEffect(() => {
    const refresh = () => api('POST', '/orders/refresh').then((r: { updated: number }) => r.updated && list.reload()).catch(() => undefined);
    void refresh();
    const t = setInterval(refresh, 60_000);
    return () => clearInterval(t);
  }, [list.reload]);
  return (
    <div className="stack">
      <div className="row spread">
        <span className="small muted">Distribyutor javobi (Telegram orqali) shu yerda ko'rinadi. Holat har daqiqada yangilanadi.</span>
        <button className="btn" disabled={busy} onClick={() => run(async () => { await api('POST', '/orders/refresh'); list.reload(); }, 'Yangilandi')}>Holatni yangilash</button>
      </div>
      {list.error && <div className="alert warn">{list.error}</div>}
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>№</th><th>Sana</th><th>Distribyutor</th><th className="num">Qator</th><th className="num">Summa</th><th>Holat</th><th>Javob</th></tr></thead>
          <tbody>
            {(list.data?.items ?? []).map((o) => (
              <tr key={o.id} className="clickable" onClick={() => setOpened(o.id)}>
                <td><b>{o.number}</b></td><td>{dateTimeUz(o.sentAt ?? o.createdAt)}</td><td>{o.distributorName}</td><td className="num">{o.linesCount}</td><td className="num">{money(Number(o.total))}</td>
                <td><OrderStatusBadge status={o.status} overdue={o.overdue} />{o.sendError && o.status === 'draft' && <div className="small" style={{ color: 'var(--danger)' }}>{o.sendError}</div>}</td>
                <td className="small">{o.responseComment ?? (o.respondedBy ? o.respondedBy : '')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && list.data.items.length === 0 && <div className="empty">Buyurtmalar yo'q.</div>}
      </div>
      {opened && <OrderDialog session={props.session} id={opened} onClose={() => { setOpened(null); list.reload(); }} />}
    </div>
  );
}

function OrderDialog(props: { session: Session; id: string; onClose: () => void }) {
  const { session } = props;
  const { data, reload } = useLoad<{ order: any; lines: any[] }>(`/orders/${props.id}`);
  const [busy, run] = useAction();
  const storage = session.locations.filter((l) => l.active && l.kind !== 'quarantine');
  const [locationId, setLocationId] = useState('');
  if (!data) return <Modal title="Buyurtma" onClose={props.onClose}><div className="empty">Yuklanmoqda…</div></Modal>;
  const o = data.order;
  const locs = storage.filter((l) => l.branchId === o.branchId);
  const loc = locationId || locs.find((l) => l.kind === 'storage')?.id || locs[0]?.id || '';
  const act = (fn: () => Promise<unknown>, msg: string) => run(async () => { await fn(); reload(); }, msg);
  return (
    <Modal title={`Buyurtma № ${o.number}`} wide onClose={props.onClose} footer={
      <>
        {o.status === 'draft' && <button className="btn danger" disabled={busy} onClick={() => run(async () => { await api('DELETE', `/orders/${o.id}`); props.onClose(); }, 'Qoralama o\'chirildi')}>O'chirish</button>}
        {['sent', 'delivered'].includes(o.status) && <button className="btn danger" disabled={busy} onClick={() => { const reason = window.prompt('Bekor qilish sababi (distribyutor ko\'radi):'); if (reason !== null) act(() => api('POST', `/orders/${o.id}/cancel`, { reason: reason || null }), 'Buyurtma bekor qilindi'); }}>Bekor qilish</button>}
        {o.status === 'draft' && <button className="btn primary" disabled={busy} onClick={() => act(() => api('POST', `/orders/${o.id}/send`), 'Yuborildi')}>Yuborish</button>}
        {['accepted', 'shipped'].includes(o.status) && allowed(session, 'stock.receive') && (o.receiptDocumentId && o.receiptStatus !== 'cancelled'
          ? <button className="btn primary" onClick={() => go(`kirim/${o.receiptDocumentId}`)}>Kirim {o.receiptNumber} ni ochish</button>
          : <>
            <select className="input" style={{ width: 220 }} value={loc} onChange={(e) => setLocationId(e.target.value)}>{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <button className="btn primary" disabled={busy || !loc} onClick={() => run(async () => { const d = await api('POST', `/orders/${o.id}/create-receipt`, { locationId: loc, docDate: todayIso() }); go(`kirim/${d.id}`); }, 'Kirim qoralamasi yaratildi')}>Tovar keldi — kirim qilish</button>
          </>)}
        {o.receiptDocumentId && o.status === 'received' && <button className="btn" onClick={() => go(`kirim/${o.receiptDocumentId}`)}>Kirim hujjati</button>}
      </>
    }>
      <div className="stack">
        <div className="row wrap small muted">
          <span>Distribyutor: <b>{o.distributorName}</b>{o.distributorTin ? ` (${o.distributorTin})` : ''}</span><span>Filial: {o.branchName}</span>
          <span>Tuzdi: {o.createdByName ?? '—'}, {dateTimeUz(o.createdAt)}</span>{o.sentAt && <span>Yuborildi: {dateTimeUz(o.sentAt)}</span>}
        </div>
        <div className="row wrap"><OrderStatusBadge status={o.status} overdue={o.overdue} />{o.respondedBy && <span className="small muted">Javob: {o.respondedBy}{o.statusAt ? `, ${dateTimeUz(o.statusAt)}` : ''}</span>}</div>
        {o.responseComment && <div className="alert info small"><b>Distribyutor izohi:</b> {o.responseComment}</div>}
        {o.sendError && o.status === 'draft' && <div className="alert danger small">{o.sendError}</div>}
        {o.comment && <div className="small">Izoh: {o.comment}</div>}
        {o.status === 'received' && <div className="alert ok small">Kirim o'tkazildi, distribyutorga «qabul qilib olindi» yuborildi.</div>}
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th>Nomi</th><th>Kartochka</th><th className="num">Qadoq</th><th className="num">Narx</th><th className="num">Summa</th><th>Muddat (praysda)</th></tr></thead>
            <tbody>
              {data.lines.map((l) => (
                <tr key={l.lineNo}>
                  <td>{l.lineNo}</td><td>{l.name}<div className="small muted">{[l.manufacturer, l.code].filter(Boolean).join(' · ')}</div></td>
                  <td className="small">{l.productName ?? <span className="badge warn">Yo'q</span>}</td>
                  <td className="num">{l.qty}</td><td className="num">{money(Number(l.price))}</td><td className="num">{money(Number(l.price) * l.qty)}</td><td>{monthYear(l.expiry)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row spread"><span className="small muted">Narxlar buyurtma paytidagi prays bo'yicha. Seriya va aniq muddat kirimda kiritiladi.</span><b>Jami: {money(Number(o.total))} so'm</b></div>
        {!['draft', 'cancelled', 'sent', 'delivered'].includes(o.status) && <CompareSection orderId={o.id} />}
      </div>
    </Modal>
  );
}

/** Buyurtma ↔ distribyutor EHF i ↔ haqiqiy kirim: kam/ortiqcha kelgan, buyurtmada yo'q, narxi oshgan qatorlar (da'vo uchun asos). */
function CompareSection(props: { orderId: string }) {
  const { data, reload } = useLoad<any>(`/orders/${props.orderId}/compare`);
  const [busy, run] = useAction();
  if (!data) return null;
  const link = (edoDocumentId: string | null) => run(async () => { await api('POST', `/orders/${props.orderId}/link-edo`, { edoDocumentId }); reload(); }, edoDocumentId ? 'EHF bog\'landi' : 'Bog\'lanish olib tashlandi');
  const cell = (v: { qty: number; price: number } | null) => (v ? <>{v.qty} × {money(v.price)}</> : <span className="muted">—</span>);
  const tone = (i: CompareIssue) => (i === 'price_down' ? 'ok' : i === 'price_up' || i === 'short' || i === 'not_received' ? 'danger' : 'warn');
  return (
    <div className="card stack">
      <div className="row spread wrap">
        <h3>Solishtirish: buyurtma · EHF · kelgan tovar</h3>
        {data.problems > 0 ? <span className="badge danger">{data.problems} ta farq</span> : data.receipt ? <span className="badge ok">Farq yo'q</span> : null}
      </div>
      <div className="row wrap small">
        <span>EHF: {data.edoDocument ? <><b>{data.edoDocument.number ?? '—'}</b> {dateUz(data.edoDocument.date)}{data.edoDocument.environment === 'demo' && <span className="badge danger"> NAMOYISH</span>} <button className="btn sm" disabled={busy} onClick={() => link(null)}>Ajratish</button></> : 'bog\'lanmagan'}</span>
        <span>Kirim: {data.receipt ? <a href={`#/kirim/${data.receipt.id}`}>{data.receipt.number}</a> : 'hali yo\'q'}{data.receipt && data.receipt.status !== 'posted' && <span className="badge warn"> qoralama</span>}</span>
        {data.priceDiff !== 0 && <span>Narx farqi: <b style={{ color: data.priceDiff > 0 ? 'var(--danger)' : 'var(--ok)' }}>{data.priceDiff > 0 ? '+' : ''}{money(data.priceDiff)} so'm</b></span>}
      </div>
      {!data.edoDocument && data.candidates.length > 0 && (
        <div className="row wrap small">
          <span className="muted">Shu distribyutordan kelgan EHF ni bog'lang:</span>
          {data.candidates.map((c: any) => <button key={c.id} className="btn sm" disabled={busy} onClick={() => link(c.id)}>{c.number ?? 'EHF'} · {dateUz(c.date)} · {money(Number(c.total ?? 0))}</button>)}
        </div>
      )}
      <table className="table">
        <thead><tr><th>Dori</th><th className="num">Buyurtma</th><th className="num">EHF</th><th className="num">Kelgan</th><th>Farq</th></tr></thead>
        <tbody>
          {data.rows.map((r: any) => (
            <tr key={r.key}>
              <td>{r.name}</td><td className="num">{cell(r.ordered)}</td><td className="num">{cell(r.edo)}</td><td className="num">{cell(r.received)}</td>
              <td>{r.issues.map((i: CompareIssue) => <span key={i} className={`badge ${tone(i)}`} style={{ marginRight: 4 }}>{COMPARE_ISSUE_UZ[i]}</span>)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="small muted">Miqdor — qadoqda, narx — bir qadoq uchun (QQS bilan). EHF va kirim bo'lmaguncha faqat buyurtma ko'rinadi.</div>
    </div>
  );
}
