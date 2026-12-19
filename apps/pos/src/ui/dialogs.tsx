import { type CardType, type PaymentMethod, cashSuggestions, formatUnits } from '@pos-med/domain';
import { Field, Modal, MoneyInput, dateTimeUz, isTouch, money, useAction, useMedia } from '@pos-med/ui';
import { useEffect, useState } from 'react';
import { ANDROID } from './android.ts';
import { type CartLine, type Payment, type PosSale, type Prescription, type RefundableLine, type SaleCorrection, api } from './api.ts';
import { Icon, PHONE_UI, Stepper } from './phone.tsx';

const METHOD_LABEL: Record<PaymentMethod, string> = { cash: 'Naqd', card: 'Karta', qr: 'QR-to\'lov' };
const CARD_LABEL: Record<CardType, string> = { personal: 'Shaxsiy', corporate: 'Korporativ', social: 'Ijtimoiy' };

function CardTypeSelect(props: { value: CardType; onChange: (v: CardType) => void }) {
  const phone = useMedia(PHONE_UI);
  if (phone) return (
    <Field label="Karta turi">
      <div className="seg">{(Object.keys(CARD_LABEL) as CardType[]).map((t) => <button key={t} type="button" className={props.value === t ? 'on' : ''} aria-pressed={props.value === t} onClick={() => props.onChange(t)}>{CARD_LABEL[t]}</button>)}</div>
    </Field>
  );
  return (
    <Field label="Karta turi" hint="Karta turi chek bilan birga operatorga yuboriladi">
      <select className="input" value={props.value} onChange={(e) => props.onChange(e.target.value as CardType)}>
        {(Object.keys(CARD_LABEL) as CardType[]).map((t) => <option key={t} value={t}>{CARD_LABEL[t]}</option>)}
      </select>
    </Field>
  );
}

/** Tranzaksiya raqami (RRN yoki QR to'lov ID): chek rekviziti (943-son qaror); terminal integratsiyasigacha ixtiyoriy (Aziz qarori 2026-12-02). Bo'sh — ruxsat. */
const validTxn = (v: string) => /^[A-Za-z0-9._/-]{1,40}$/.test(v.trim());

/**
 * To'lov: naqd, karta, QR yoki aralash. Naqd bo'lmagan qism chek summasidan oshmaydi, qaytim faqat naqddan.
 * "Tuzatuvchi chek" — kassasiz qilingan savdoni (kvitansiya daftari) kassaga kiritish (943-son qaror, 1-ilova 33, 38¹-band).
 */
export function PaymentDialog(props: {
  total: number;
  connections?: { card: string | null; qr: string | null; notice: string | null } | null;
  onClose: () => void;
  onPaid: (payments: Payment[], correction: SaleCorrection | null) => Promise<void>;
}) {
  const [correcting, setCorrecting] = useState(false);
  const [correction, setCorrection] = useState<SaleCorrection>({ reason: 'no_register', basis: '', settledOn: new Date().toISOString().slice(0, 10) });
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
  const usesCard = method === 'card' || (method === 'mixed' && nonCashMethod === 'card');
  const usesNonCash = method !== 'cash';
  const correctionOk = !correcting || (correction.basis.trim().length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(correction.settledOn));
  const valid = paid >= props.total && nonCashPaid <= props.total && (!usesNonCash || !rrn.trim() || validTxn(rrn)) && correctionOk;
  const submit = () => valid && !busy && run(() => props.onPaid(payments, correcting ? { ...correction, basis: correction.basis.trim() } : null));

  const phone = useMedia(PHONE_UI);
  const quickCash = method === 'cash' && (phone || isTouch()) ? cashSuggestions(props.total) : [];

  const pick = (m: typeof method) => {
    setMethod(m);
    if (m === 'cash') setCash(props.total);
    if (m === 'mixed') { setNonCash(0); setCash(props.total); }
  };

  return (
    <Modal title={phone ? "To'lov" : `To'lov: ${money(props.total)} so'm`} onClose={props.onClose} footer={<>{!phone && <button className="btn" onClick={props.onClose}>Bekor qilish</button>}<button className={`btn primary${phone ? ' phone-main' : ''}`} disabled={!valid || busy} onClick={submit}>{correcting ? 'Tuzatuvchi chekni urish' : 'Chekni urish'}</button></>}>
      <div className="stack">
        {phone && <div className="phone-due"><span className="muted">To'lanadigan summa</span><b>{money(props.total)} <span className="small">so'm</span></b></div>}
        <div className="pay-methods">
          {(['cash', 'card', 'qr', 'mixed'] as const).map((m) => (
            <button key={m} className={`btn${method === m ? ' on' : ''}`} onClick={() => pick(m)}>{m === 'mixed' ? 'Aralash' : phone && m === 'qr' ? 'QR' : METHOD_LABEL[m]}</button>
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
        {quickCash.length > 0 && (
          <div className="cash-quick">
            {[props.total, ...quickCash].map((v, i) => <button key={v} type="button" className={`btn${cash === v ? ' on' : ''}`} aria-pressed={cash === v} onClick={() => setCash(v)}>{i === 0 ? 'Aniq summa' : money(v)}</button>)}
          </div>
        )}
        {phone && valid && change > 0 && <div className="phone-change"><span>Qaytim</span><b>{money(change)} <span className="small">so'm</span></b></div>}
        {usesCard && <CardTypeSelect value={cardType} onChange={setCardType} />}
        {usesNonCash && (
          <Field label="Tranzaksiya raqami (bo'lsa)" hint={usesCard ? 'Bank terminali chekidagi RRN' : "QR to'lov tizimidagi to'lov raqami (ID)"}>
            <input className="input" value={rrn} maxLength={40} onChange={(e) => setRrn(e.target.value)} />
          </Field>
        )}
        {usesNonCash && props.connections?.notice && <div className="alert info small">{props.connections.notice}.</div>}
        <label className="row small"><input type="checkbox" checked={correcting} onChange={(e) => setCorrecting(e.target.checked)} /> Tuzatuvchi chek (kassasiz qilingan savdoni kiritish)</label>
        {correcting && (
          <div className="stack">
            <div className="grid2">
              <Field label="Sabab">
                <select className="input" value={correction.reason} onChange={(e) => setCorrection({ ...correction, reason: e.target.value as SaleCorrection['reason'] })}>
                  <option value="no_register">Kassasiz qilingan hisob-kitob (kvitansiya daftari)</option>
                  <option value="violation">Kassa qoidalar buzilgan holda ishlatilgan</option>
                </select>
              </Field>
              <Field label="Asl hisob-kitob sanasi"><input className="input" type="date" value={correction.settledOn} onChange={(e) => setCorrection({ ...correction, settledOn: e.target.value })} /></Field>
            </div>
            <Field label="Asos (hujjat va raqami)" hint="Masalan: Kvitansiya daftari № 3, kvitansiya № 15">
              <input className="input" value={correction.basis} maxLength={200} onChange={(e) => setCorrection({ ...correction, basis: e.target.value })} />
            </Field>
          </div>
        )}
        {nonCashPaid > props.total && <div className="alert danger">Naqd bo'lmagan to'lov chek summasidan oshmasligi kerak.</div>}
        {paid < props.total && <div className="alert warn">Yetishmayapti: {money(props.total - paid)} so'm</div>}
        {!phone && valid && change > 0 && <div className="alert ok"><b>Qaytim: {money(change)} so'm</b></div>}
      </div>
    </Modal>
  );
}

export interface PrintResult { ok: boolean; error?: string }
/** `done` — telefondagi yakuniy ekran uchun: nima bo'ldi, qancha va qaytim. */
export interface ReceiptView { saleId: string; text: string; print: PrintResult | null; done?: { title: string; total: number; change: number; test: boolean } }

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
  const noPrinter = !ANDROID && print !== null && !print.ok && /sozlanmagan|o'chirilgan/.test(print.error ?? '');
  const phone = useMedia(PHONE_UI);
  const [showText, setShowText] = useState(false);
  const done = props.receipt.done;
  if (phone && done) return (
    // Kassirga avval natija kerak: qancha, qaytim, chek chiqdimi. Chek matni bir bosishda.
    <Modal title={done.title} onClose={props.onClose} footer={<button className="btn primary phone-main" onClick={props.onClose}>Yangi sotuv</button>}>
      <div className="phone-done">
        <span className="phone-done-icon"><Icon name="check" size={40} /></span>
        <div className="phone-done-total">{money(done.total)} <span className="small">so'm</span></div>
        {done.change > 0 && <div className="phone-change"><span>Qaytim bering</span><b>{money(done.change)} <span className="small">so'm</span></b></div>}
        {done.test && <div className="alert warn small"><b>FISKAL CHEK EMAS</b> — sinov rejimi.</div>}
        {print?.ok && <div className="alert ok">Chek printerdan chiqdi.</div>}
        {print && !print.ok && <div className="alert danger small">Chek chop etilmadi: {print.error}. Sotuv saqlangan.</div>}
        <div className="phone-done-actions">
          <button className="btn" disabled={busy} onClick={reprint}>Chop etish</button>
          {noPrinter && <button className="btn" onClick={() => { setShowText(true); setTimeout(() => window.print(), 100); }}>Brauzer orqali</button>}
          <button className="btn" aria-expanded={showText} onClick={() => setShowText(!showText)}>{showText ? 'Chekni yashirish' : "Chekni ko'rish"}</button>
        </div>
        {showText && <pre className="receipt printable">{props.receipt.text}</pre>}
      </div>
    </Modal>
  );
  return (
    <Modal title="Chek" onClose={props.onClose} footer={<>
      <button className="btn" disabled={busy} onClick={reprint}>Chop etish</button>
      {noPrinter && <button className="btn" onClick={() => window.print()}>Brauzer orqali</button>}
      <button className="btn primary" data-autofocus onClick={props.onClose}><span>Yopish <span className="esc-hint">(Esc)</span></span></button>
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
  // 943-son qaror (PF-191): retsept dorisi faqat elektron retsept bilan — qog'oz retsept qabul qilinmaydi.
  const [number, setNumber] = useState(props.value?.kind === 'electronic' ? props.value.number : '');
  const [doctor, setDoctor] = useState(props.value?.doctor ?? '');
  const ok = /^[\p{L}\p{N}][\p{L}\p{N}._/-]{2,79}$/u.test(number.trim());
  const save = () => ok && props.onSave({ kind: 'electronic', number: number.trim(), verified: false, ...(doctor.trim() ? { doctor: doctor.trim() } : {}) });
  return (
    <Modal title="Retsept ma'lumoti" onClose={props.onClose} footer={<>{props.value && <button className="btn danger" onClick={() => props.onSave(null)}>O'chirish</button>}<button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={!ok} onClick={save}>Saqlash</button></>}>
      <div className="stack">
        <div className="alert info small">Retsept bilan beriladigan dori faqat elektron retsept bilan sotiladi, retsept raqami chekda chiqadi. Qog'oz retsept qabul qilinmaydi. Elektron retsept platformasi bilan avtomatik tekshiruv hali ulanmagan.</div>
        <Field label="Elektron retsept raqami (retsept ID)"><input className="input" value={number} autoFocus={!isTouch()} onChange={(e) => setNumber(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></Field>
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
export function RefundDialog(props: { initialNumber?: number; onClose: () => void; onDone: (receipt: ReceiptView) => void }) {
  const [number, setNumber] = useState(props.initialNumber ? String(props.initialNumber) : '');
  const [found, setFound] = useState<{ sale: PosSale; refundable: RefundableLine[] } | null>(null);
  const [units, setUnits] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cardType, setCardType] = useState<CardType>('personal');
  // 943-son qaror, 1-ilova 37-band: pul xaridorning F.I.O. ko'rsatilgan yozma arizasi asosida qaytariladi.
  const [buyerName, setBuyerName] = useState('');
  const [rrn, setRrn] = useState('');
  const [busy, run] = useAction();

  const search = () => run(async () => {
    const result = await api<{ sale: PosSale; refundable: RefundableLine[] }>('GET', `/sales/by-number/${Number(number)}`);
    if (result.sale.type !== 'sale') throw new Error('Bu qaytarish cheki: qaytarish faqat sotuv cheki bo\'yicha qilinadi');
    setFound(result);
    setUnits({});
  });
  // Cheklar jurnalidan ochilganda chek darhol topiladi.
  useEffect(() => void (props.initialNumber && search()), []);
  const items = Object.entries(units).filter(([, u]) => u > 0).map(([lineId, u]) => ({ lineId, units: u }));
  const submit = () => run(async () => {
    const result = await api<{ sale: PosSale; receiptText: string; print: PrintResult | null }>('POST', '/refund', { saleId: found!.sale.id, items, method, buyerName: buyerName.trim(), ...(method === 'card' ? { cardType } : {}), ...(method !== 'cash' && rrn.trim() ? { rrn: rrn.trim() } : {}) });
    props.onDone({ saleId: result.sale.id, text: result.receiptText, print: result.print, done: { title: 'Qaytarish cheki urildi', total: result.sale.total, change: 0, test: result.sale.fiscal.mode === 'test' } });
  }, 'Qaytarish cheki urildi');
  const phone = useMedia(PHONE_UI);

  return (
    <Modal title="Xaridordan qaytarish" wide onClose={props.onClose} footer={<>{!phone && <button className="btn" onClick={props.onClose}>Yopish</button>}<button className={`btn primary${phone ? ' phone-main' : ''}`} disabled={busy || items.length === 0 || buyerName.trim().length < 3 || (method !== 'cash' && rrn.trim() !== '' && !validTxn(rrn))} onClick={submit}>Qaytarish chekini urish</button></>}>
      <div className="stack">
        <div className="row">
          <div className="grow"><Field label="Sotuv cheki raqami"><input className="input" value={number} autoFocus={!isTouch()} inputMode="numeric" onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && number && search()} /></Field></div>
          <button className="btn" style={{ alignSelf: 'flex-end' }} disabled={!number || busy} onClick={search}>Topish</button>
        </div>
        {found && (
          <>
            <div className="small muted">Chek № {found.sale.number} · {dateTimeUz(found.sale.createdAt)} · {money(found.sale.total)} so'm</div>
            {phone ? (
              <div className="phone-lines">
                {found.refundable.map((l) => {
                  const left = l.units - l.refundedUnits;
                  const set = (u: number) => setUnits({ ...units, [l.lineId]: Math.min(left, Math.max(0, u)) });
                  return (
                    <div key={l.lineId} className="phone-line">
                      <b>{l.productName}</b>
                      <div className="small muted">Sotilgan: {formatUnits(l.units, l.packSize, l.unitName)}{l.refundedUnits > 0 && ` · avval qaytarilgan: ${formatUnits(l.refundedUnits, l.packSize, l.unitName)}`}</div>
                      {left > 0 && (
                        <div className="phone-line-foot">
                          <div><Stepper value={units[l.lineId] ?? 0} label="Qaytariladi" max={left} canMinus={(units[l.lineId] ?? 0) > 0} onMinus={() => set((units[l.lineId] ?? 0) - 1)} onPlus={() => set((units[l.lineId] ?? 0) + 1)} onSet={set} /><span className="unit">{l.unitName}</span></div>
                          <button className="btn" onClick={() => set(left)}>Hammasi</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : <table className="table">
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
            </table>}
            <div className="grid2">
              <Field label="Pulni qaytarish usuli">
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>{(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select>
              </Field>
              {method === 'card' && <CardTypeSelect value={cardType} onChange={setCardType} />}
            </div>
            <div className="grid2">
              <Field label="Xaridorning F.I.O. (yozma ariza bo'yicha)"><input className="input" value={buyerName} maxLength={150} onChange={(e) => setBuyerName(e.target.value)} /></Field>
              {method !== 'cash' && <Field label="Qaytarish tranzaksiya raqami (RRN)"><input className="input" value={rrn} maxLength={40} onChange={(e) => setRrn(e.target.value)} /></Field>}
            </div>
            <div className="alert info small">Qaytgan dori qayta sotuvga chiqmaydi: u karantin joyiga tushadi va omborchi tomonidan ko'rib chiqiladi.</div>
          </>
        )}
      </div>
    </Modal>
  );
}
