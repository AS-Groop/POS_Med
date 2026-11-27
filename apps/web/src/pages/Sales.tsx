import { formatUnits } from '@pos-med/domain';
import { Field, Modal, dateTimeUz, dateUz, money } from '@pos-med/ui';
import { useState } from 'react';
import { type Session, qs, todayIso, useLoad } from '../api.ts';

const METHOD: Record<string, string> = { cash: 'Naqd', card: 'Karta', qr: 'QR-to\'lov' };
const CARD: Record<string, string> = { personal: 'shaxsiy', corporate: 'korporativ', social: 'ijtimoiy', '': '' };
const CONTROLLED: Record<string, string> = { narcotic: 'Giyohvandlik', psychotropic: 'Psixotrop', potent: 'Kuchli ta\'sir qiluvchi' };

function Period(props: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <>
      <Field label="Sanadan"><input className="input" type="date" value={props.from} onChange={(e) => props.onChange(e.target.value, props.to)} /></Field>
      <Field label="Sanagacha"><input className="input" type="date" value={props.to} onChange={(e) => props.onChange(props.from, e.target.value)} /></Field>
    </>
  );
}

function FiscalBadge(props: { mode: string; status: string }) {
  if (props.mode === 'test') return <span className="badge warn" title="Fiskal modul ulanmagan sinov rejimida urilgan">Fiskal emas (sinov)</span>;
  return <span className={`badge ${props.status === 'registered' ? 'ok' : 'info'}`}>{props.status === 'registered' ? 'Fiskallashgan' : 'Navbatda'}</span>;
}

export function SalesPage(_props: { session: Session }) {
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(todayIso());
  const [opened, setOpened] = useState<string | null>(null);
  const { data } = useLoad<{ items: any[] }>(`/sales${qs({ from, to, limit: 500 })}`);
  const detail = useLoad<any>(opened ? `/sales/${opened}` : null, [opened]);
  return (
    <div>
      <div className="page-head"><h1>Cheklar</h1></div>
      <div className="filters"><Period from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} /></div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>№</th><th>Vaqt</th><th>Tur</th><th>Kassa · kassir</th><th>To'lov</th><th className="num">Summa</th><th>Fiskal holat</th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((s) => (
              <tr key={s.id} className="clickable" onClick={() => setOpened(s.id)}>
                <td><b>{s.number}</b></td><td className="small">{dateTimeUz(s.createdAt)}</td>
                <td>{s.type === 'sale' ? 'Sotuv' : <span className="badge danger">Qaytarish</span>}{s.offline && <span className="badge" style={{ marginLeft: 6 }}>oflayn</span>}</td>
                <td className="small">{s.registerName} · {s.cashierName}</td>
                <td className="small">{s.payments.map((p: any) => METHOD[p.method]).join(' + ')}</td>
                <td className="num"><b>{money(s.total)}</b></td>
                <td><FiscalBadge mode={s.fiscalMode} status={s.fiscalStatus} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.items.length === 0 && <div className="empty">Bu davrda chek yo'q.</div>}
      </div>
      {opened && (
        <Modal title="Chek tafsiloti" wide onClose={() => setOpened(null)}>
          {!detail.data ? <div className="empty">Yuklanmoqda…</div> : (
            <div className="stack">
              <div className="row wrap small muted"><span>№ {detail.data.sale.number}</span><span>{dateTimeUz(detail.data.sale.created_at)}</span><FiscalBadge mode={detail.data.sale.fiscal_mode} status={detail.data.sale.fiscal_status} />{detail.data.sale.fiscal_sign && <span>Fiskal belgi: {detail.data.sale.fiscal_sign}</span>}</div>
              <table className="table">
                <thead><tr><th>Tovar</th><th>Seriya · muddat</th><th>Miqdor</th><th className="num">Narx</th><th className="num">Chegirma</th><th className="num">Summa</th><th className="num">QQS</th></tr></thead>
                <tbody>
                  {detail.data.lines.map((l: any) => (
                    <tr key={l.lineNo}>
                      <td>{l.productName}{l.prescription && <div className="small muted">Retsept № {l.prescription.number}</div>}{l.markingCodes.length > 0 && <div className="small muted">Kodlar: {l.markingCodes.length}</div>}</td>
                      <td className="small">{l.series} · {dateUz(l.expiryDate)}</td><td>{formatUnits(l.units, l.packSize)}</td>
                      <td className="num">{money(l.packPrice)}</td><td className="num">{money(l.discount)}</td><td className="num"><b>{money(l.total)}</b></td><td className="num">{money(l.vat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="row spread"><span className="small muted">{detail.data.sale.payments.map((p: any) => `${METHOD[p.method]}${p.cardType ? ` (${CARD[p.cardType]})` : ''}: ${money(p.amount)}${p.rrn ? ` · RRN ${p.rrn}` : ''}`).join(' · ')}</span><b>Jami: {money(detail.data.sale.total)} so'm</b></div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

export function ReportsPage(_props: { session: Session }) {
  const [tab, setTab] = useState<'sales' | 'profit' | 'low' | 'controlled'>('sales');
  const [from, setFrom] = useState(`${todayIso().slice(0, 8)}01`);
  const [to, setTo] = useState(todayIso());
  const range = qs({ from, to });
  const sales = useLoad<any>(tab === 'sales' ? `/reports/sales-summary${range}` : null, [tab]);
  const profit = useLoad<{ items: any[] }>(tab === 'profit' ? `/reports/profit${range}` : null, [tab]);
  const low = useLoad<{ items: any[] }>(tab === 'low' ? '/reports/low-stock' : null, [tab]);
  const controlled = useLoad<{ items: any[] }>(tab === 'controlled' ? `/reports/controlled-journal${range}` : null, [tab]);
  const tabs: [typeof tab, string][] = [['sales', 'Savdo'], ['profit', 'Yalpi foyda'], ['low', 'Minimal qoldiqdan past'], ['controlled', 'Predmet-miqdoriy hisob']];
  return (
    <div>
      <div className="page-head"><h1>Hisobotlar</h1></div>
      <div className="tabs">{tabs.map(([key, label]) => <button key={key} className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab !== 'low' && <div className="filters"><Period from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} /></div>}

      {tab === 'sales' && sales.data && (
        <div className="stack">
          <div className="card flush table-wrap">
            <table className="table">
              <thead><tr><th>Kun</th><th className="num">Cheklar</th><th className="num">Sotuv</th><th className="num">Qaytarishlar</th><th className="num">Sof tushum</th><th className="num">QQS</th><th className="num">Fiskal bo'lmagan</th></tr></thead>
              <tbody>
                {sales.data.byDay.map((d: any) => (
                  <tr key={d.day}><td>{dateUz(d.day)}</td><td className="num">{d.saleCount}</td><td className="num">{money(d.saleTotal)}</td><td className="num">{d.refundCount ? `${d.refundCount} · ${money(d.refundTotal)}` : '—'}</td><td className="num"><b>{money(d.saleTotal - d.refundTotal)}</b></td><td className="num">{money(d.vatTotal)}</td><td className="num">{d.nonFiscalCount ? <span className="badge warn">{d.nonFiscalCount}</span> : '—'}</td></tr>
                ))}
              </tbody>
            </table>
            {sales.data.byDay.length === 0 && <div className="empty">Bu davrda savdo yo'q.</div>}
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 10 }}>To'lov turlari bo'yicha</h3>
            <div className="row wrap" style={{ gap: 24 }}>
              {sales.data.byPayment.map((p: any) => <div key={`${p.method}${p.cardType}`} className="stat"><span className="label">{METHOD[p.method]}{p.cardType ? ` (${CARD[p.cardType]})` : ''}</span><b>{money(p.method === 'cash' ? p.amount - sales.data.changeGiven : p.amount)}</b></div>)}
            </div>
          </div>
        </div>
      )}

      {tab === 'profit' && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Tovar</th><th className="num">Sotilgan (birlik)</th><th className="num">Tushum</th><th className="num">Tannarx</th><th className="num">Yalpi foyda</th><th className="num">Rentabellik</th></tr></thead>
            <tbody>{(profit.data?.items ?? []).map((p) => (
              <tr key={p.productId}><td>{p.productName}</td><td className="num">{p.units}</td><td className="num">{money(p.revenue)}</td><td className="num">{money(p.cost)}</td><td className="num"><b>{money(p.revenue - p.cost)}</b></td><td className="num">{p.revenue > 0 ? `${(((p.revenue - p.cost) / p.revenue) * 100).toFixed(1)}%` : '—'}</td></tr>
            ))}</tbody>
          </table>
          {profit.data?.items.length === 0 && <div className="empty">Ma'lumot yo'q.</div>}
        </div>
      )}

      {tab === 'low' && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Tovar</th><th className="num">Sotuvga yaroqli qoldiq</th><th className="num">Minimal qoldiq</th><th className="num">Yetishmaydi</th></tr></thead>
            <tbody>{(low.data?.items ?? []).map((p) => (
              <tr key={p.productId}><td>{p.productName}</td><td className="num">{formatUnits(p.stockUnits, p.packSize, p.unitName)}</td><td className="num">{formatUnits(p.minStockUnits, p.packSize, p.unitName)}</td><td className="num"><span className="badge danger">{formatUnits(p.minStockUnits - p.stockUnits, p.packSize, p.unitName)}</span></td></tr>
            ))}</tbody>
          </table>
          {low.data?.items.length === 0 && <div className="empty">Barcha tovarlar minimal qoldiqdan yuqori.</div>}
        </div>
      )}

      {tab === 'controlled' && (
        <div className="card flush table-wrap">
          <table className="table">
            <thead><tr><th>Dori</th><th>Guruh</th><th>Seriya</th><th className="num">Davr boshida</th><th className="num">Kirim</th><th className="num">Chiqim</th><th className="num">Davr oxirida</th></tr></thead>
            <tbody>{(controlled.data?.items ?? []).map((r, i) => (
              <tr key={i}><td>{r.productName}</td><td><span className="badge warn">{CONTROLLED[r.controlled]}</span></td><td className="small">{r.series} · {dateUz(r.expiryDate)}</td><td className="num">{r.openingUnits}</td><td className="num">{r.inUnits}</td><td className="num">{r.outUnits}</td><td className="num"><b>{r.closingUnits}</b> {r.unitName}</td></tr>
            ))}</tbody>
          </table>
          {controlled.data?.items.length === 0 && <div className="empty">Nazoratdagi dorilar bo'yicha harakat yo'q.</div>}
        </div>
      )}
    </div>
  );
}
