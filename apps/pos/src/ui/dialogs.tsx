import { type CardType, type PaymentMethod, formatUnits } from '@pos-med/domain';
import { Field, Modal, MoneyInput, dateTimeUz, money, useAction } from '@pos-med/ui';
import { useEffect, useState } from 'react';
import { type CartLine, type Payment, type PosSale, type Prescription, type RefundableLine, type ShiftReport, api } from './api.ts';

const METHOD_LABEL: Record<PaymentMethod, string> = { cash: 'Naqd', card: 'Karta', qr: 'QR-to\'lov' };
const CARD_LABEL: Record<CardType, string> = { personal: 'Shaxsiy', corporate: 'Korporativ', social: 'Ijtimoiy' };

function CardTypeSelect(props: { value: CardType; onChange: (v: CardType) => void }) {
  return (
    <Field label="Karta turi" hint="Karta turi chek bilan birga operatorga yuboriladi">
      <select className="input" value={props.value} onChange={(e) => props.onChange(e.target.value as CardType)}>
        {(Object.keys(CARD_LABEL) as CardType[]).map((t) => <option key={t} value={t}>{CARD_LABEL[t]}</option>)}
      </select>
    </Field>
  );
}

/** To'lov: naqd, karta, QR yoki aralash. Naqd bo'lmagan qism chek summasidan oshmaydi, qaytim faqat naqddan. */
export function PaymentDialog(props: { total: number; onClose: () => void; onPaid: (payments: Payment[]) => Promise<void> }) {
  const [method, setMethod] = useState<PaymentMethod | 'mixed'>('cash');
  const [cash, setCash] = useState<number | null>(props.total);
  const [nonCash, setNonCash] = useState<number | null>(0);
  const [nonCashMethod, setNonCashMethod] = useState<'card' | 'qr'>('card');
  const [cardType, setCardType] = useState<CardType>('personal');
  const [rrn, setRrn] = useState('');
  const [busy, run] = useAction();

  const payments: Payment[] = [];
  const cardLike = (m: 'card' | 'qr', amount: number): Payment => ({ method: m, amount, ...(m === 'card' ? { cardType } : {}), ...(rrn.trim() ? { rrn: rrn.trim() } : {}) });
  if (method === 'cash') { if (cash) payments.push({ method: 'cash', amount: cash }); }
  else if (method === 'mixed') {
    if (nonCash) payments.push(cardLike(nonCashMethod, nonCash));
    if (cash) payments.push({ method: 'cash', amount: cash });
  } else payments.push(cardLike(method, props.total));

  const paid = payments.reduce((a, p) => a + p.amount, 0);
  const nonCashPaid = payments.filter((p) => p.method !== 'cash').reduce((a, p) => a + p.amount, 0);
  const change = paid - props.total;
  const valid = paid >= props.total && nonCashPaid <= props.total;
  const usesCard = method === 'card' || (method === 'mixed' && nonCashMethod === 'card');
  const usesNonCash = method !== 'cash';
  const submit = () => valid && !busy && run(() => props.onPaid(payments));

  const pick = (m: typeof method) => {
    setMethod(m);
    if (m === 'cash') setCash(props.total);
    if (m === 'mixed') { setNonCash(0); setCash(props.total); }
  };

  return (
    <Modal title={`To'lov: ${money(props.total)} so'm`} onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={!valid || busy} onClick={submit}>Chekni urish</button></>}>
      <div className="stack">
        <div className="pay-methods" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          {(['cash', 'card', 'qr', 'mixed'] as const).map((m) => (
            <button key={m} className={`btn${method === m ? ' on' : ''}`} onClick={() => pick(m)}>{m === 'mixed' ? 'Aralash' : METHOD_LABEL[m]}</button>
          ))}
        </div>
        {method === 'mixed' && (
          <div className="grid2">
            <Field label="Naqd bo'lmagan to'lov turi">
              <select className="input" value={nonCashMethod} onChange={(e) => setNonCashMethod(e.target.value as 'card' | 'qr')}><option value="card">Karta</option><option value="qr">QR-to'lov</option></select>
            </Field>
            <Field label="Naqd bo'lmagan summa"><MoneyInput value={nonCash} autoFocus onChange={(v) => { setNonCash(v); setCash(Math.max(0, props.total - (v ?? 0))); }} onEnter={submit} /></Field>
          </div>
        )}
        {(method === 'cash' || method === 'mixed') && <Field label="Xaridor bergan naqd pul"><MoneyInput value={cash} onChange={setCash} autoFocus={method === 'cash'} onEnter={submit} /></Field>}
        {usesCard && <CardTypeSelect value={cardType} onChange={setCardType} />}
        {usesNonCash && <Field label="Tranzaksiya raqami (RRN)" hint="Bank terminali chekidagi raqam"><input className="input" value={rrn} maxLength={40} onChange={(e) => setRrn(e.target.value)} /></Field>}
        {nonCashPaid > props.total && <div className="alert danger">Naqd bo'lmagan to'lov chek summasidan oshmasligi kerak.</div>}
        {paid < props.total && <div className="alert warn">Yetishmayapti: {money(props.total - paid)} so'm</div>}
        {valid && change > 0 && <div className="alert ok"><b>Qaytim: {money(change)} so'm</b></div>}
      </div>
    </Modal>
  );
}

export interface PrintResult { ok: boolean; error?: string }
export interface ReceiptView { saleId: string; text: string; print: PrintResult | null }

/**
 * Urilgan chek. Chek printeri ulangan bo'lsa chek allaqachon avtomatik chiqqan (natijasi `print` da);
 * "Chop etish" tugmasi chekni printerga qayta yuboradi. Printer yo'q bo'lsa — brauzer oynasi orqali.
 */
export function ReceiptDialog(props: { receipt: ReceiptView; onClose: () => void }) {
  const [print, setPrint] = useState<PrintResult | null>(props.receipt.print);
  const [busy, run] = useAction();
  const reprint = () => run(async () => {
    const r = await api<PrintResult>('POST', '/print', { saleId: props.receipt.saleId });
    setPrint(r);
    if (!r.ok) throw new Error(r.error ?? 'Chop etib bo\'lmadi');
  }, 'Chek printerga yuborildi');
  const noPrinter = print !== null && !print.ok && /sozlanmagan|o'chirilgan/.test(print.error ?? '');
  return (
    <Modal title="Chek" onClose={props.onClose} footer={<>
      <button className="btn" disabled={busy} onClick={reprint}>Chop etish</button>
      {noPrinter && <button className="btn" onClick={() => window.print()}>Brauzer orqali</button>}
      <button className="btn primary" data-autofocus onClick={props.onClose}>Yopish (Esc)</button>
    </>}>
      <div className="stack">
        {print?.ok && <div className="alert ok">Chek printerdan chiqdi.</div>}
        {print && !print.ok && <div className="alert danger">Chek chop etilmadi: {print.error}. Sotuv saqlangan — printerni tekshirib, "Chop etish" ni bosing.</div>}
        <pre className="receipt printable">{props.receipt.text}</pre>
      </div>
    </Modal>
  );
}

export function PrescriptionDialog(props: { value: Prescription | null; onClose: () => void; onSave: (p: Prescription | null) => void }) {
  const [kind, setKind] = useState<Prescription['kind']>(props.value?.kind ?? 'paper');
  const [number, setNumber] = useState(props.value?.number ?? '');
  const [doctor, setDoctor] = useState(props.value?.doctor ?? '');
  const save = () => number.trim() && props.onSave({ kind, number: number.trim(), verified: false, ...(doctor.trim() ? { doctor: doctor.trim() } : {}) });
  return (
    <Modal title="Retsept ma'lumoti" onClose={props.onClose} footer={<>{props.value && <button className="btn danger" onClick={() => props.onSave(null)}>O'chirish</button>}<button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={!number.trim()} onClick={save}>Saqlash</button></>}>
      <div className="stack">
        <div className="alert info small">Elektron retsept platformasi bilan avtomatik tekshiruv hali ulanmagan: retsept raqami chek bilan birga qayd qilinadi.</div>
        <Field label="Retsept turi">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Prescription['kind'])}><option value="paper">Qog'oz retsept</option><option value="electronic">Elektron retsept</option></select>
        </Field>
        <Field label="Retsept raqami"><input className="input" value={number} autoFocus onChange={(e) => setNumber(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></Field>
        <Field label="Shifokor (ixtiyoriy)"><input className="input" value={doctor} onChange={(e) => setDoctor(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function HeldDialog(props: { onClose: () => void; onResume: (lines: CartLine[]) => void; hasCart: boolean }) {
  const [items, setItems] = useState<{ id: string; createdAt: string; label: string; cart: { lines: CartLine[] } }[] | null>(null);
  const [busy, run] = useAction();
  useEffect(() => void run(async () => setItems((await api<{ items: never[] }>('GET', '/held')).items)), []);
  return (
    <Modal title="Kechiktirilgan cheklar" onClose={props.onClose}>
      {props.hasCart && <div className="alert warn small" style={{ marginBottom: 12 }}>Joriy savat bo'sh emas: avval uni yakunlang yoki kechiktiring.</div>}
      {!items ? <div className="empty">Yuklanmoqda…</div> : items.length === 0 ? <div className="empty">Kechiktirilgan chek yo'q.</div> : (
        <table className="table">
          <tbody>
            {items.map((h) => (
              <tr key={h.id}>
                <td>{h.label}<div className="small muted">{dateTimeUz(h.createdAt)} · {h.cart.lines.length} ta qator</div></td>
                <td className="num"><button className="btn sm primary" disabled={busy || props.hasCart} onClick={() => run(async () => props.onResume((await api<{ lines: CartLine[] }>('POST', `/held/${h.id}/resume`)).lines))}>Davom ettirish</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

/** Qaytarish: shu kassada urilgan chek raqami bo'yicha. Qaytgan dori karantinga tushadi. */
export function RefundDialog(props: { onClose: () => void; onDone: (receipt: ReceiptView) => void }) {
  const [number, setNumber] = useState('');
  const [found, setFound] = useState<{ sale: PosSale; refundable: RefundableLine[] } | null>(null);
  const [units, setUnits] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cardType, setCardType] = useState<CardType>('personal');
  const [busy, run] = useAction();

  const search = () => run(async () => {
    const result = await api<{ sale: PosSale; refundable: RefundableLine[] }>('GET', `/sales/by-number/${Number(number)}`);
    if (result.sale.type !== 'sale') throw new Error('Bu qaytarish cheki: qaytarish faqat sotuv cheki bo\'yicha qilinadi');
    setFound(result);
    setUnits({});
  });
  const items = Object.entries(units).filter(([, u]) => u > 0).map(([lineId, u]) => ({ lineId, units: u }));
  const submit = () => run(async () => {
    const result = await api<{ sale: PosSale; receiptText: string; print: PrintResult | null }>('POST', '/refund', { saleId: found!.sale.id, items, method, ...(method === 'card' ? { cardType } : {}) });
    props.onDone({ saleId: result.sale.id, text: result.receiptText, print: result.print });
  }, 'Qaytarish cheki urildi');

  return (
    <Modal title="Xaridordan qaytarish" wide onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Yopish</button><button className="btn primary" disabled={busy || items.length === 0} onClick={submit}>Qaytarish chekini urish</button></>}>
      <div className="stack">
        <div className="row">
          <div className="grow"><Field label="Sotuv cheki raqami"><input className="input" value={number} autoFocus inputMode="numeric" onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && number && search()} /></Field></div>
          <button className="btn" style={{ alignSelf: 'flex-end' }} disabled={!number || busy} onClick={search}>Topish</button>
        </div>
        {found && (
          <>
            <div className="small muted">Chek № {found.sale.number} · {dateTimeUz(found.sale.createdAt)} · {money(found.sale.total)} so'm</div>
            <table className="table">
              <thead><tr><th>Tovar</th><th>Sotilgan</th><th>Avval qaytarilgan</th><th>Qaytariladi (birlik)</th></tr></thead>
              <tbody>
                {found.refundable.map((l) => {
                  const left = l.units - l.refundedUnits;
                  return (
                    <tr key={l.lineId}>
                      <td>{l.productName}</td>
                      <td>{formatUnits(l.units, l.packSize, l.unitName)}</td>
                      <td>{l.refundedUnits ? formatUnits(l.refundedUnits, l.packSize, l.unitName) : '—'}</td>
                      <td>
                        <div className="row">
                          <input className="input sm num" style={{ width: 80 }} type="number" min={0} max={left} disabled={left === 0} value={units[l.lineId] ?? 0} onChange={(e) => setUnits({ ...units, [l.lineId]: Math.min(left, Math.max(0, Number(e.target.value) || 0)) })} />
                          <button className="btn sm" disabled={left === 0} onClick={() => setUnits({ ...units, [l.lineId]: left })}>Hammasi</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="grid2">
              <Field label="Pulni qaytarish usuli">
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>{(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select>
              </Field>
              {method === 'card' && <CardTypeSelect value={cardType} onChange={setCardType} />}
            </div>
            <div className="alert info small">Qaytgan dori qayta sotuvga chiqmaydi: u karantin joyiga tushadi va omborchi tomonidan ko'rib chiqiladi.</div>
          </>
        )}
      </div>
    </Modal>
  );
}

export function ShiftDialog(props: { onClose: () => void; onChanged: () => Promise<void> }) {
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [mode, setMode] = useState<'report' | 'cash' | 'close'>('report');
  const [amount, setAmount] = useState<number | null>(null);
  const [direction, setDirection] = useState<'in' | 'out'>('out');
  const [reason, setReason] = useState('');
  const [closed, setClosed] = useState<(ShiftReport & { countedCash: number; difference: number }) | null>(null);
  const [busy, run] = useAction();
  const load = () => run(async () => setReport(await api<ShiftReport>('GET', '/shift/report')));
  useEffect(() => void load(), []);

  const rows: [string, string][] = report
    ? [
        ['Smena ochilgan', dateTimeUz(report.openedAt)],
        ['Boshlang\'ich naqd pul', money(report.openingCash)],
        ['Sotuv cheklari', `${report.saleCount} ta · ${money(report.saleTotal)}`],
        ['Qaytarish cheklari', `${report.refundCount} ta · ${money(report.refundTotal)}`],
        ['Naqd tushum', money(report.cash)],
        ['Karta orqali', money(report.card)],
        ['QR-to\'lov orqali', money(report.qr)],
        ['QQS', money(report.vat)],
        ['Kassaga kiritilgan', money(report.cashIn)],
        ['Kassadan chiqarilgan', money(report.cashOut)],
        ['Kassada bo\'lishi kerak', money(report.expectedCash)],
      ]
    : [];

  if (closed) {
    return (
      <Modal title="Smena yopildi" onClose={props.onClose} footer={<button className="btn primary" onClick={props.onClose}>Yopish</button>}>
        <div className="stack">
          <div className="totals-row"><span>Hisob bo'yicha</span><b>{money(closed.expectedCash)}</b></div>
          <div className="totals-row"><span>Sanalgan</span><b>{money(closed.countedCash)}</b></div>
          <div className={`alert ${closed.difference === 0 ? 'ok' : 'warn'}`}>{closed.difference === 0 ? 'Farq yo\'q.' : `Farq: ${money(closed.difference)} so'm`}</div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Smena (X-hisobot)" onClose={props.onClose} footer={
      mode === 'report' ? <><button className="btn" onClick={() => { setMode('cash'); setAmount(null); }}>Naqd pul kiritish / chiqarish</button><button className="btn danger" onClick={() => { setMode('close'); setAmount(report?.expectedCash ?? 0); }}>Smenani yopish</button></>
      : mode === 'cash' ? <><button className="btn" onClick={() => setMode('report')}>Orqaga</button><button className="btn primary" disabled={busy || !amount || !reason.trim()} onClick={() => run(async () => { await api('POST', '/cash', { direction, amount, reason }); setMode('report'); setReason(''); await load(); await props.onChanged(); }, 'Qayd qilindi')}>Saqlash</button></>
      : <><button className="btn" onClick={() => setMode('report')}>Orqaga</button><button className="btn danger" disabled={busy || amount === null} onClick={() => run(async () => { setClosed(await api('POST', '/shift/close', { countedCash: amount })); await props.onChanged(); })}>Smenani yopish</button></>
    }>
      {!report ? <div className="empty">Yuklanmoqda…</div> : mode === 'report' ? (
        <div className="stack">
          {report.nonFiscalCount > 0 && <div className="alert warn small">Shu smenadagi {report.nonFiscalCount} ta chek sinov rejimida urilgan (fiskal emas).</div>}
          <table className="table"><tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num"><b>{v}</b></td></tr>)}</tbody></table>
        </div>
      ) : mode === 'cash' ? (
        <div className="stack">
          <Field label="Amal"><select className="input" value={direction} onChange={(e) => setDirection(e.target.value as 'in' | 'out')}><option value="out">Kassadan chiqarish (inkassatsiya)</option><option value="in">Kassaga kiritish</option></select></Field>
          <Field label="Summa (so'm)"><MoneyInput value={amount} onChange={setAmount} autoFocus /></Field>
          <Field label="Sabab"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
      ) : (
        <div className="stack">
          <div className="alert info small">Kassadagi naqd pulni sanang va kiriting. Hisob bo'yicha: <b>{money(report.expectedCash)} so'm</b>.</div>
          <Field label="Sanalgan naqd pul (so'm)"><MoneyInput value={amount} onChange={setAmount} autoFocus /></Field>
        </div>
      )}
    </Modal>
  );
}
