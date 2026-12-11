import { computePriceLimits, formatUnits } from '@pos-med/domain';
import { Field, Modal, MoneyInput, dateTimeUz, dateUz, money, useAction } from '@pos-med/ui';
import { useState } from 'react';
import { LOCATION_KIND, type Session, allowed, api, qs, useLoad } from '../api.ts';

const MOVEMENT: Record<string, string> = {
  receipt: 'Kirim', receipt_cancel: 'Kirim bekor qilindi', transfer_out: 'Ko\'chirish (chiqim)', transfer_in: 'Ko\'chirish (kirim)', write_off: 'Hisobdan chiqarish',
  supplier_return: 'Yetkazib beruvchiga qaytarish', inventory_surplus: 'Inventarizatsiya: ortiqcha', inventory_shortage: 'Inventarizatsiya: kamomad', sale: 'Sotuv', sale_refund: 'Xaridordan qaytarish',
};

function expiryBadge(daysLeft: number) {
  if (daysLeft < 0) return <span className="badge danger">Muddati o'tgan</span>;
  if (daysLeft <= 30) return <span className="badge danger">{daysLeft} kun</span>;
  if (daysLeft <= 90) return <span className="badge warn">{daysLeft} kun</span>;
  return null;
}

export function StockPage(props: { session: Session }) {
  const { session } = props;
  const [q, setQ] = useState('');
  const [locationId, setLocationId] = useState('');
  const [expiring, setExpiring] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const { data, reload } = useLoad<{ items: any[] }>(`/stock${qs({ q, locationId, expiringInDays: expiring, limit: 1000 })}`);
  const items = data?.items ?? [];
  const value = items.reduce((a, s) => a + Math.round((s.retailPrice * s.units) / s.packSize), 0);
  return (
    <div>
      <div className="page-head"><h1>Qoldiq va narxlar</h1><span className="muted">Partiyalar: {items.length} · sotuv narxida {money(value)} so'm</span></div>
      <div className="filters">
        <Field label="Qidiruv"><input className="input w-search" style={{ ['--w' as string]: '280px' }} placeholder="Tovar, MNN yoki seriya" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Joy">
          <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">Barcha joylar</option>
            {session.locations.map((l) => <option key={l.id} value={l.id}>{session.branches.find((b) => b.id === l.branchId)?.name} · {l.name}</option>)}
          </select>
        </Field>
        <Field label="Yaroqlilik muddati">
          <select className="input" value={expiring} onChange={(e) => setExpiring(e.target.value)}>
            <option value="">Hammasi</option><option value="0">Muddati o'tgan</option><option value="30">30 kun ichida tugaydi</option><option value="60">60 kun ichida</option><option value="90">90 kun ichida</option>
          </select>
        </Field>
      </div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Tovar</th><th>Seriya</th><th>Muddat</th><th>Joy</th><th className="num">Qoldiq</th><th className="num">Kirim narxi</th><th className="num">Sotuv narxi</th><th>Holat</th></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr key={`${s.batchId}-${s.locationId}`} className="clickable" onClick={() => setSelected(s)}>
                <td><b>{s.productName}</b> {s.rx && <span className="badge danger">Rx</span>}<div className="small muted">{s.inn ?? ''}</div></td>
                <td>{s.series}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{dateUz(s.expiryDate)} {expiryBadge(s.daysLeft)}</td>
                <td className="small">{s.locationName}<div className="muted">{LOCATION_KIND[s.locationKind]}</div></td>
                <td className="num">{s.units < 0 ? <span className="badge danger">{s.units}</span> : formatUnits(s.units, s.packSize, s.unitName)}{s.marked && <div className="small muted">kodlar: {s.codesInStock}</div>}</td>
                <td className="num">{money(s.purchasePrice)}</td>
                <td className="num"><b>{money(s.retailPrice)}</b></td>
                <td>{s.blocked ? <span className="badge danger" title={s.blockReason ?? ''}>Bloklangan</span> : <span className="badge ok">Sotuvda</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && items.length === 0 && <div className="empty">Qoldiq topilmadi.</div>}
      </div>
      {selected && <BatchDialog session={session} batch={selected} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); reload(); }} />}
    </div>
  );
}

function BatchDialog(props: { session: Session; batch: any; onClose: () => void; onChanged: () => void }) {
  const { session, batch } = props;
  const movements = useLoad<{ items: any[] }>(`/batches/${batch.batchId}/movements`);
  const [price, setPrice] = useState<number | null>(batch.retailPrice);
  const [reason, setReason] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [busy, run] = useAction();
  const limits = computePriceLimits({ rx: batch.rx, basePrice: batch.basePrice, purchasePrice: batch.purchasePrice, vatRateBp: batch.vatRateBp, referentPrice: batch.referentPrice }, session.org.settings.pricing);
  const canPrice = allowed(session, 'price.write');
  const canRecall = allowed(session, 'recall.manage');
  return (
    <Modal title={`${batch.productName} · seriya ${batch.series}`} wide onClose={props.onClose}>
      <div className="stack">
        <div className="grid4">
          <div className="stat"><span className="label">Qoldiq ({batch.locationName})</span><b>{formatUnits(batch.units, batch.packSize, batch.unitName)}</b></div>
          <div className="stat"><span className="label">Yaroqlilik muddati</span><b>{dateUz(batch.expiryDate)}</b></div>
          <div className="stat"><span className="label">Baza narx (QQSsiz)</span><b>{money(batch.basePrice)}</b></div>
          <div className="stat"><span className="label">Kirim narxi</span><b>{money(batch.purchasePrice)}</b></div>
        </div>

        {canPrice && (
          <div className="card stack">
            <h3>Sotuv narxi</h3>
            <div className="row wrap" style={{ alignItems: 'flex-end' }}>
              <Field label="Yangi narx (1 qadoq, so'm)"><MoneyInput value={price} onChange={setPrice} /></Field>
              <div className="grow"><Field label="Sabab"><input className="input" value={reason} placeholder="Masalan: muddati yaqin, aksiya" onChange={(e) => setReason(e.target.value)} /></Field></div>
              <button className="btn primary" disabled={busy || !price || price === batch.retailPrice} onClick={() => run(async () => { await api('PATCH', `/batches/${batch.batchId}/price`, { retailPrice: price, ...(reason.trim() ? { reason: reason.trim() } : {}) }); props.onChanged(); }, 'Narx o\'zgartirildi')}>Saqlash</button>
            </div>
            {limits.max !== null ? <div className="small muted">Retsept dorisi: ruxsat etilgan eng yuqori narx {money(limits.max)} so'm{limits.maxByMarkup !== null ? ` (ustama bo'yicha ${money(limits.maxByMarkup)})` : ''}{limits.maxByReferent !== null ? ` (referent ${money(limits.maxByReferent)})` : ''}.</div> : <div className="small muted">Bu tovarga narx chegarasi qo'llanmaydi (retseptsiz).</div>}
          </div>
        )}

        {canRecall && (
          <div className="card stack">
            <h3>Seriyani bloklash</h3>
            {batch.blocked ? (
              <div className="row spread"><span className="alert danger grow">Seriya bloklangan: {batch.blockReason}</span><button className="btn" disabled={busy} onClick={() => run(async () => { await api('POST', '/recalls', { productId: batch.productId, series: batch.series, blocked: false, reason: 'Blok olib tashlandi' }); props.onChanged(); }, 'Blok olib tashlandi')}>Blokni olib tashlash</button></div>
            ) : (
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <div className="grow"><Field label="Sabab (regulyator xati, sifat muammosi…)" hint="Blok shu seriyaning barcha partiyalariga qo'llanadi va kassalarga keyingi sinxronda yetib boradi"><input className="input" value={blockReason} onChange={(e) => setBlockReason(e.target.value)} /></Field></div>
                <button className="btn danger" disabled={busy || !blockReason.trim()} onClick={() => run(async () => { await api('POST', '/recalls', { productId: batch.productId, series: batch.series, blocked: true, reason: blockReason.trim() }); props.onChanged(); }, 'Seriya bloklandi')}>Bloklash</button>
              </div>
            )}
          </div>
        )}

        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Vaqt</th><th>Harakat</th><th>Joy</th><th>Hujjat</th><th className="num">Miqdor</th></tr></thead>
            <tbody>
              {(movements.data?.items ?? []).map((m) => (
                <tr key={m.id}>
                  <td className="small">{dateTimeUz(m.occurredAt)}</td><td>{MOVEMENT[m.kind] ?? m.kind}</td><td className="small">{m.locationName}</td>
                  <td className="small">{m.documentNumber ?? (m.saleId ? 'Chek' : '—')}</td>
                  <td className="num"><span className={m.unitsDelta > 0 ? '' : 'muted'}>{m.unitsDelta > 0 ? '+' : ''}{m.unitsDelta}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
