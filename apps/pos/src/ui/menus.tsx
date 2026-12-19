/**
 * Yuqori qatordagi menyular (Cheklar, Kassa, Smena) va ularning oynalari:
 * cheklar jurnali, naqd pul amallari, smena hisoboti, smenani yopish, smenalar tarixi.
 */
import { type PaymentMethod, formatUnits, looksLikeMarkingCode, tryParseMarkingCode } from '@pos-med/domain';
import { Field, Modal, MoneyInput, dateTimeUz, isTouch, money, useAction, useMedia } from '@pos-med/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type CashOp, type PrinterDevice, type PrinterSettings, type PrinterStatus, type PrintersPage, type SaleDetails, type SaleSummary, type SalesPage, type ShiftReport, api } from './api.ts';
import type { PrintResult } from './dialogs.tsx';
import { PHONE_UI } from './phone.tsx';
import { WedgeDecoder, toKeyInput } from './scanner.ts';

/* ================================================================ ochiladigan menyu */

export type MenuItem = { label: string; hint?: string; kbd?: string; onClick: () => void; disabled?: boolean; danger?: boolean } | { info: string; hint?: string } | 'sep';

export function TopMenu(props: { label: ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button className={`menu-btn${open ? ' open' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{props.label} <span className="caret">▾</span></button>
      {/* Sensorli ekranda menyuni yopish uchun bosish ostidagi dorini savatga qo'shib yubormasin. */}
      {open && <div className="menu-backdrop" onClick={() => setOpen(false)} />}
      {open && (
        <div className="menu-list" role="menu">
          {props.items.map((item, i) =>
            item === 'sep' ? <div key={i} className="menu-sep" /> : 'info' in item ? (
              <div key={i} className="menu-info"><b>{item.info}</b>{item.hint && <span className="menu-hint">{item.hint}</span>}</div>
            ) : (
              <button key={i} role="menuitem" className={`menu-item${item.danger ? ' danger' : ''}`} disabled={item.disabled} title={item.hint} onClick={() => { setOpen(false); item.onClick(); }}>
                <span className="grow">{item.label}{item.hint && <span className="menu-hint">{item.hint}</span>}</span>
                {item.kbd && <span className="kbd">{item.kbd}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/* ================================================================ umumiy bo'laklar */

const METHOD_SHORT: Record<PaymentMethod, string> = { cash: 'Naqd', card: 'Karta', qr: 'QR' };

function PrintNote(props: { print: PrintResult | null | undefined; what: string }) {
  if (!props.print) return null;
  return props.print.ok
    ? <div className="alert ok small">{props.what} printerdan chiqdi.</div>
    : <div className="alert danger small">{props.what} chop etilmadi: {props.print.error}</div>;
}

function reportRows(r: ShiftReport): [string, string, ('strong' | 'section')?][] {
  const rows: [string, string, ('strong' | 'section')?][] = [
    ['Kassir', r.cashierName],
    ['Smena ochilgan', dateTimeUz(r.openedAt)],
    ...(r.closedAt ? [['Smena yopilgan', dateTimeUz(r.closedAt)] as [string, string]] : []),
    ['Savdo', '', 'section'],
    ['Sotuv cheklari', `${r.saleCount} ta · ${money(r.saleTotal)}`],
    ['Qaytarish cheklari', `${r.refundCount} ta · ${money(r.refundTotal)}`],
    ['Sof savdo', money(r.saleTotal - r.refundTotal), 'strong'],
    ['Chegirmalar', money(r.discount)],
    ['Shu jumladan QQS', money(r.vat)],
    ["To'lov turlari bo'yicha", '', 'section'],
    ['Naqd', money(r.cash)],
    ['Bank kartasi', money(r.card)],
    ["QR-to'lov", money(r.qr)],
    ['Kassadagi naqd pul', '', 'section'],
    ["Boshlang'ich naqd pul", money(r.openingCash)],
    ['Kassaga kiritilgan', money(r.cashIn)],
    ['Kassadan chiqarilgan', money(r.cashOut)],
    ["Kassada bo'lishi kerak", money(r.expectedCash), 'strong'],
  ];
  if (r.countedCash !== null && r.difference !== null) {
    rows.push(['Sanalgan', money(r.countedCash)]);
    rows.push([r.difference === 0 ? 'Farq' : r.difference > 0 ? 'Ortiqcha' : 'Kamomad', r.difference === 0 ? "yo'q" : money(Math.abs(r.difference)), 'strong']);
  }
  return rows;
}

function ReportTable(props: { report: ShiftReport }) {
  return (
    <table className="table report">
      <tbody>
        {reportRows(props.report).map(([k, v, kind]) =>
          kind === 'section' ? <tr key={k} className="section"><td colSpan={2}>{k}</td></tr> : <tr key={k}><td>{k}</td><td className="num">{kind === 'strong' ? <b>{v}</b> : v}</td></tr>,
        )}
      </tbody>
    </table>
  );
}

/* ================================================================ Cheklar jurnali */

/**
 * Shu kassada urilgan cheklar: joriy smena yoki hammasi. Chekni ochib ko'rish, qayta chop etish
 * va shu chek bo'yicha qaytarishni boshlash mumkin.
 */
export function SalesJournalDialog(props: { hasShift: boolean; onClose: () => void; onRefund: (saleNumber: number) => void }) {
  const phone = useMedia(PHONE_UI);
  const [scope, setScope] = useState<'shift' | 'all'>(props.hasShift ? 'shift' : 'all');
  const [type, setType] = useState<'' | 'sale' | 'refund'>('');
  const [number, setNumber] = useState('');
  const [page, setPage] = useState<SalesPage | null>(null);
  const [detail, setDetail] = useState<SaleDetails | null>(null);
  const [print, setPrint] = useState<PrintResult | null>(null);
  const [busy, run] = useAction();

  const load = (more = false) => run(async () => {
    const q = new URLSearchParams({ scope, limit: '100', offset: String(more && page ? page.items.length : 0) });
    if (type) q.set('type', type);
    if (number) q.set('number', number);
    const next = await api<SalesPage>('GET', `/sales?${q}`);
    setPage(more && page ? { ...next, items: [...page.items, ...next.items] } : next);
  });
  useEffect(() => void load(), [scope, type]);

  const open = (s: SaleSummary) => run(async () => {
    setPrint(null);
    setDetail(await api<SaleDetails>('GET', `/sales/${s.id}`));
  });

  if (detail) {
    const s = detail.sale;
    return (
      <Modal title={`${s.type === 'sale' ? 'Sotuv cheki' : 'Qaytarish cheki'} № ${s.number}`} wide onClose={props.onClose} footer={<>
        <button className="btn" onClick={() => setDetail(null)}>← Jurnalga qaytish</button>
        <span className="grow" />
        {s.type === 'sale' && <button className="btn" disabled={!detail.canRefund || !props.hasShift} title={!props.hasShift ? 'Qaytarish uchun smena ochiq bo\'lishi kerak' : !detail.canRefund ? 'Bu chek to\'liq qaytarilgan' : ''} onClick={() => props.onRefund(s.number)}>Qaytarish</button>}
        <button className="btn primary" disabled={busy} onClick={() => run(async () => { const r = await api<PrintResult>('POST', '/print', { saleId: s.id }); setPrint(r); if (!r.ok) throw new Error(r.error ?? 'Chop etib bo\'lmadi'); }, 'Chek printerga yuborildi')}>Nusxasini chop etish</button>
      </>}>
        <div className="journal-detail">
          <div className="stack">
            <table className="table report">
              <tbody>
                <tr><td>Sana</td><td className="num">{dateTimeUz(s.createdAt)}</td></tr>
                <tr><td>Kassir</td><td className="num">{detail.cashierName}</td></tr>
                <tr><td>Summa</td><td className="num"><b>{money(s.total)} so'm</b></td></tr>
                <tr><td>To'lov</td><td className="num">{s.payments.map((p) => `${METHOD_SHORT[p.method]} ${money(p.amount)}`).join(' · ')}</td></tr>
                {s.change > 0 && <tr><td>Qaytim</td><td className="num">{money(s.change)}</td></tr>}
                {detail.originalNumber !== null && <tr><td>Asl sotuv cheki</td><td className="num">№ {detail.originalNumber}</td></tr>}
                <tr><td>Holati</td><td className="num">{s.fiscal.mode === 'test' ? <span className="badge warn">Fiskal emas (sinov)</span> : <span className="badge ok">Fiskal</span>}</td></tr>
              </tbody>
            </table>
            {detail.refunds.length > 0 && (
              <div>
                <div className="small muted" style={{ marginBottom: 4 }}>Shu chek bo'yicha qaytarishlar</div>
                <table className="table rows-wrap"><tbody>
                  {detail.refunds.map((r) => <tr key={r.id}><td>№ {r.number}</td><td className="small muted">{dateTimeUz(r.createdAt)}</td><td className="num">−{money(r.total)}</td></tr>)}
                </tbody></table>
              </div>
            )}
            {detail.refundable.length > 0 && (
              <div>
                <div className="small muted" style={{ marginBottom: 4 }}>Tovarlar</div>
                <table className="table rows-wrap"><tbody>
                  {detail.refundable.map((l) => (
                    <tr key={l.lineId}>
                      <td>{l.productName}{l.refundedUnits > 0 && <div className="small muted">qaytarilgan: {formatUnits(l.refundedUnits, l.packSize, l.unitName)}</div>}</td>
                      <td className="small">{formatUnits(l.units, l.packSize, l.unitName)}</td>
                      <td className="num">{money(l.total)}</td>
                    </tr>
                  ))}
                </tbody></table>
              </div>
            )}
            <PrintNote print={print} what="Chek nusxasi" />
          </div>
          <pre className="receipt">{detail.receiptText}</pre>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Cheklar jurnali" wide onClose={props.onClose} footer={<button className="btn primary" data-autofocus onClick={props.onClose}><span>Yopish <span className="esc-hint">(Esc)</span></span></button>}>
      <div className="stack">
        <div className="row wrap journal-filters">
          <div className="seg">
            <button className={scope === 'shift' ? 'on' : ''} disabled={!props.hasShift} onClick={() => setScope('shift')}>Joriy smena</button>
            <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Barcha cheklar</button>
          </div>
          <div className="seg">
            <button className={type === '' ? 'on' : ''} onClick={() => setType('')}>Hammasi</button>
            <button className={type === 'sale' ? 'on' : ''} onClick={() => setType('sale')}>Sotuv</button>
            <button className={type === 'refund' ? 'on' : ''} onClick={() => setType('refund')}>Qaytarish</button>
          </div>
          <span className="grow" />
          <input className="input sm receipt-no" placeholder="Chek raqami" inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && load()} />
          <button className="btn sm" disabled={busy} onClick={() => load()}>Topish</button>
        </div>
        {page && (
          <div className="journal-summary small">
            <span>Cheklar: <b>{page.total} ta</b></span>
            <span>Sotuv: <b>{money(page.saleTotal)}</b></span>
            <span>Qaytarish: <b>{money(page.refundTotal)}</b></span>
            <span>Sof: <b>{money(page.saleTotal - page.refundTotal)}</b></span>
          </div>
        )}
        {!page ? <div className="empty">Yuklanmoqda…</div> : page.items.length === 0 ? <div className="empty">{number ? 'Bu raqamli chek topilmadi.' : scope === 'shift' ? 'Bu smenada hali chek urilmagan.' : 'Cheklar yo\'q.'}</div> : (
          <div className="table-scroll">
            {phone ? <div className="phone-sales">{page.items.map((s) => (
              <button key={s.id} onClick={() => open(s)}>
                <span className="grow"><b>№ {s.number}</b> <span className="muted">{dateTimeUz(s.createdAt)}</span>
                  <span className="small muted">{s.methods.map((m) => METHOD_SHORT[m]).join(' + ')} · {s.cashierName}</span>
                </span>
                <span className="end"><b>{s.type === 'refund' ? '−' : ''}{money(s.total)}</b>
                  {s.type === 'refund' && <span className="badge warn">Qaytarish{s.originalNumber !== null ? ` · № ${s.originalNumber}` : ''}</span>}
                  {s.refundedTotal > 0 && <span className="small muted">qaytarilgan {money(s.refundedTotal)}</span>}
                  {!s.synced && <span className="badge warn">Navbatda</span>}
                </span>
              </button>
            ))}</div> : <table className="table">
              <thead><tr><th>№</th><th>Vaqt</th><th>Turi</th><th>Kassir</th><th>To'lov</th><th className="num">Summa</th><th>Holati</th></tr></thead>
              <tbody>
                {page.items.map((s) => (
                  <tr key={s.id} className="clickable" onClick={() => open(s)}>
                    <td><b>{s.number}</b></td>
                    <td className="small">{dateTimeUz(s.createdAt)}</td>
                    <td>{s.type === 'sale' ? 'Sotuv' : <span className="badge warn">Qaytarish{s.originalNumber !== null ? ` · № ${s.originalNumber}` : ''}</span>}</td>
                    <td className="small">{s.cashierName}</td>
                    <td className="small">{s.methods.map((m) => METHOD_SHORT[m]).join(' + ')}</td>
                    <td className="num"><b>{s.type === 'refund' ? '−' : ''}{money(s.total)}</b>{s.refundedTotal > 0 && <div className="small muted">qaytarilgan {money(s.refundedTotal)}</div>}</td>
                    <td>{s.synced ? <span className="badge ok">Serverda</span> : <span className="badge warn">Navbatda</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>}
            {page.items.length < page.total && <div style={{ padding: 10, textAlign: 'center' }}><button className="btn sm" disabled={busy} onClick={() => load(true)}>Yana ko'rsatish (qoldi {page.total - page.items.length})</button></div>}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ================================================================ Kassa: naqd pul amallari */

const REASONS: Record<'in' | 'out', string[]> = {
  out: ['Inkassatsiya', "Xo'jalik xarajati", "Ta'minotchiga to'lov"],
  in: ['Mayda pul (qaytim uchun)', 'Xato chiqarilgan pulni qaytarish'],
};

/** Kassaga naqd pul kiritish yoki kassadan chiqarish. Har bir amal sababi bilan qayd qilinadi va serverga yuboriladi. */
export function CashDialog(props: { direction: 'in' | 'out'; onClose: () => void; onChanged: () => Promise<void> }) {
  const { direction } = props;
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [busy, run] = useAction();
  useEffect(() => void run(async () => setReport(await api<ShiftReport>('GET', '/shift/report'))), []);

  const expected = report?.expectedCash ?? 0;
  const after = expected + (direction === 'in' ? 1 : -1) * (amount ?? 0);
  const tooMuch = direction === 'out' && report !== null && (amount ?? 0) > expected;
  const valid = Boolean(amount) && reason.trim().length > 0 && !tooMuch;
  const submit = () => valid && !busy && run(async () => {
    await api('POST', '/cash', { direction, amount, reason: reason.trim() });
    await props.onChanged();
    props.onClose();
  }, direction === 'in' ? 'Naqd pul kassaga kiritildi' : 'Naqd pul kassadan chiqarildi');

  return (
    <Modal title={direction === 'in' ? 'Kassaga naqd pul kiritish' : 'Kassadan naqd pul chiqarish'} onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Bekor qilish</button><button className="btn primary" disabled={!valid || busy} onClick={submit}>Saqlash</button></>}>
      <div className="stack">
        <div className="totals-row"><span className="muted">Hozir kassada bo'lishi kerak</span><b>{report ? `${money(expected)} so'm` : '…'}</b></div>
        <Field label="Summa (so'm)"><MoneyInput value={amount} onChange={setAmount} autoFocus onEnter={submit} /></Field>
        <Field label="Sabab">
          <input className="input" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </Field>
        <div className="row wrap">{REASONS[direction].map((r) => <button key={r} className={`chip${reason === r ? ' on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}</div>
        {tooMuch && <div className="alert danger small">Kassada buncha naqd pul yo'q.</div>}
        {report && Boolean(amount) && !tooMuch && <div className="totals-row"><span className="muted">Amaldan keyin kassada</span><b>{money(after)} so'm</b></div>}
      </div>
    </Modal>
  );
}

/** Joriy smenadagi naqd pul kiritish/chiqarish amallari ro'yxati. */
export function CashHistoryDialog(props: { onClose: () => void; onAdd: (direction: 'in' | 'out') => void }) {
  const [ops, setOps] = useState<CashOp[] | null>(null);
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [, run] = useAction();
  useEffect(() => void run(async () => {
    setOps((await api<{ items: CashOp[] }>('GET', '/cash')).items);
    setReport(await api<ShiftReport>('GET', '/shift/report'));
  }), []);
  return (
    <Modal title="Kassa amallari (joriy smena)" wide onClose={props.onClose} footer={<>
      <button className="btn" onClick={() => props.onAdd('in')}>Naqd pul kiritish</button>
      <button className="btn" onClick={() => props.onAdd('out')}>Naqd pul chiqarish</button>
      <span className="grow" />
      <button className="btn primary" data-autofocus onClick={props.onClose}><span>Yopish <span className="esc-hint">(Esc)</span></span></button>
    </>}>
      <div className="stack">
        {report && (
          <div className="cash-cards">
            <div><span className="small muted">Boshlang'ich</span><b>{money(report.openingCash)}</b></div>
            <div><span className="small muted">Naqd tushum</span><b>{money(report.cash)}</b></div>
            <div><span className="small muted">Kiritilgan</span><b>+{money(report.cashIn)}</b></div>
            <div><span className="small muted">Chiqarilgan</span><b>−{money(report.cashOut)}</b></div>
            <div className="accent"><span className="small muted">Kassada bo'lishi kerak</span><b>{money(report.expectedCash)}</b></div>
          </div>
        )}
        {!ops ? <div className="empty">Yuklanmoqda…</div> : ops.length === 0 ? <div className="empty">Bu smenada naqd pul kiritilmagan va chiqarilmagan.</div> : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Vaqt</th><th>Amal</th><th>Sabab</th><th>Kassir</th><th className="num">Summa</th></tr></thead>
              <tbody>
                {ops.map((o) => (
                  <tr key={o.id}>
                    <td className="small">{dateTimeUz(o.at)}</td>
                    <td>{o.direction === 'in' ? <span className="badge ok">Kiritish</span> : <span className="badge warn">Chiqarish</span>}</td>
                    <td>{o.reason}</td>
                    <td className="small">{o.cashierName}</td>
                    <td className="num"><b>{o.direction === 'in' ? '+' : '−'}{money(o.amount)}</b></td>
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

/* ================================================================ Smena */

/** Smena hisoboti: joriy smena uchun oraliq (X) hisobot, `shiftId` berilsa — o'tgan smena hisoboti. */
export function ShiftReportDialog(props: { shiftId?: string; onClose: () => void; onBack?: () => void; onCloseShift?: () => void }) {
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [print, setPrint] = useState<PrintResult | null>(null);
  const [busy, run] = useAction();
  useEffect(() => void run(async () => setReport(await api<ShiftReport>('GET', `/shift/report${props.shiftId ? `?shiftId=${props.shiftId}` : ''}`))), [props.shiftId]);
  const doPrint = () => run(async () => {
    const r = await api<PrintResult>('POST', '/shift/report/print', props.shiftId ? { shiftId: props.shiftId } : {});
    setPrint(r);
    if (!r.ok) throw new Error(r.error ?? 'Chop etib bo\'lmadi');
  }, 'Hisobot printerga yuborildi');
  const current = !props.shiftId;
  return (
    <Modal title={current ? 'Smena hisoboti (X-hisobot)' : report?.closedAt ? 'Yopilgan smena hisoboti' : 'Smena hisoboti'} onClose={props.onClose} footer={<>
      {props.onBack && <button className="btn" onClick={props.onBack}>← Smenalar tarixi</button>}
      {current && props.onCloseShift && <button className="btn danger" onClick={props.onCloseShift}>Smenani yopish…</button>}
      <span className="grow" />
      <button className="btn" disabled={busy || !report} onClick={doPrint}>Chop etish</button>
      <button className="btn primary" data-autofocus onClick={props.onClose}><span>Yopish <span className="esc-hint">(Esc)</span></span></button>
    </>}>
      {!report ? <div className="empty">Yuklanmoqda…</div> : (
        <div className="stack">
          {current && <div className="alert info small">Oraliq hisobot: smena yopilmaydi, istalgan payt ko'rish mumkin. Bu kassaning ichki hisoboti, fiskal Z-hisobot emas.</div>}
          {report.nonFiscalCount > 0 && <div className="alert warn small">Shu smenadagi {report.nonFiscalCount} ta chek sinov rejimida urilgan (fiskal emas).</div>}
          <ReportTable report={report} />
          <PrintNote print={print} what="Hisobot" />
        </div>
      )}
    </Modal>
  );
}

/** Smenani yopish: naqd pul sanaladi, farq ko'rsatiladi, yakuniy hisobot avtomatik chop etiladi. */
export function CloseShiftDialog(props: { onClose: () => void; onChanged: () => Promise<void> }) {
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [heldCount, setHeldCount] = useState(0);
  const [counted, setCounted] = useState<number | null>(null);
  const [closed, setClosed] = useState<(ShiftReport & { print: PrintResult | null }) | null>(null);
  const [print, setPrint] = useState<PrintResult | null>(null);
  const [busy, run] = useAction();
  useEffect(() => void run(async () => {
    setReport(await api<ShiftReport>('GET', '/shift/report'));
    setHeldCount((await api<{ items: unknown[] }>('GET', '/held')).items.length);
  }), []);

  const finish = async () => {
    await props.onChanged();
    props.onClose();
  };

  if (closed) {
    const diff = closed.difference ?? 0;
    return (
      <Modal title="Smena yopildi" onClose={() => void finish()} footer={<>
        <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await api<PrintResult>('POST', '/shift/report/print', { shiftId: closed.shiftId }); setPrint(r); if (!r.ok) throw new Error(r.error ?? 'Chop etib bo\'lmadi'); }, 'Hisobot printerga yuborildi')}>Hisobotni chop etish</button>
        <button className="btn primary" data-autofocus onClick={() => void finish()}>Tayyor</button>
      </>}>
        <div className="stack">
          <div className={`alert ${diff === 0 ? 'ok' : 'warn'}`}>{diff === 0 ? 'Kassa to\'g\'ri chiqdi: farq yo\'q.' : diff > 0 ? `Ortiqcha: ${money(diff)} so'm` : `Kamomad: ${money(-diff)} so'm`}</div>
          <ReportTable report={closed} />
          <PrintNote print={print ?? closed.print} what="Yakuniy hisobot" />
        </div>
      </Modal>
    );
  }

  const expected = report?.expectedCash ?? 0;
  const diff = counted === null ? null : counted - expected;
  return (
    <Modal title="Smenani yopish" onClose={props.onClose} footer={<>
      <button className="btn" onClick={props.onClose}>Bekor qilish</button>
      <button className="btn danger" disabled={busy || counted === null || !report} onClick={() => run(async () => setClosed(await api('POST', '/shift/close', { countedCash: counted })), 'Smena yopildi')}>Smenani yopish</button>
    </>}>
      {!report ? <div className="empty">Yuklanmoqda…</div> : (
        <div className="stack">
          {heldCount > 0 && <div className="alert warn small">{heldCount} ta kechiktirilgan chek bor. Ular saqlanib qoladi, lekin smena yopilishidan oldin yakunlash yoki bekor qilish tavsiya etiladi.</div>}
          <div className="cash-cards">
            <div><span className="small muted">Sotuv</span><b>{report.saleCount} ta · {money(report.saleTotal)}</b></div>
            <div><span className="small muted">Qaytarish</span><b>{report.refundCount} ta · {money(report.refundTotal)}</b></div>
            <div className="accent"><span className="small muted">Kassada bo'lishi kerak</span><b>{money(expected)}</b></div>
          </div>
          <Field label="Kassadagi naqd pulni sanang va kiriting (so'm)"><MoneyInput value={counted} onChange={setCounted} autoFocus /></Field>
          <div className="row wrap"><button className="chip" onClick={() => setCounted(expected)}>Hisob bilan bir xil: {money(expected)}</button></div>
          {diff !== null && <div className={`alert ${diff === 0 ? 'ok' : 'warn'} small`}>{diff === 0 ? 'Farq yo\'q.' : diff > 0 ? `Ortiqcha: ${money(diff)} so'm` : `Kamomad: ${money(-diff)} so'm`}{diff !== 0 && ' — qayta sanab ko\'ring. Farq smena bilan birga qayd qilinadi va mudirga ko\'rinadi.'}</div>}
          <div className="small muted">Smena yopilgach yangi chek urish uchun smenani qayta ochish kerak. Yakuniy hisobot printerdan avtomatik chiqadi.</div>
        </div>
      )}
    </Modal>
  );
}

/** Shu kassadagi smenalar tarixi; qatorni bosib o'sha smena hisobotini ochish mumkin. */
export function ShiftsDialog(props: { onClose: () => void; onOpen: (shiftId: string) => void }) {
  const [items, setItems] = useState<ShiftReport[] | null>(null);
  const [, run] = useAction();
  useEffect(() => void run(async () => setItems((await api<{ items: ShiftReport[] }>('GET', '/shifts')).items)), []);
  return (
    <Modal title="Smenalar tarixi" wide onClose={props.onClose} footer={<button className="btn primary" data-autofocus onClick={props.onClose}><span>Yopish <span className="esc-hint">(Esc)</span></span></button>}>
      {!items ? <div className="empty">Yuklanmoqda…</div> : items.length === 0 ? <div className="empty">Bu kassada hali smena ochilmagan.</div> : (
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>Ochilgan</th><th>Yopilgan</th><th>Kassir</th><th className="num">Cheklar</th><th className="num">Sof savdo</th><th className="num">Kassada</th><th className="num">Sanalgan</th><th className="num">Farq</th></tr></thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.shiftId} className="clickable" onClick={() => props.onOpen(s.shiftId)}>
                  <td className="small">{dateTimeUz(s.openedAt)}</td>
                  <td className="small">{s.closedAt ? dateTimeUz(s.closedAt) : <span className="badge ok">Ochiq</span>}</td>
                  <td className="small">{s.cashierName}</td>
                  <td className="num">{s.saleCount + s.refundCount}</td>
                  <td className="num"><b>{money(s.saleTotal - s.refundTotal)}</b></td>
                  <td className="num">{money(s.expectedCash)}</td>
                  <td className="num">{s.countedCash === null ? '—' : money(s.countedCash)}</td>
                  <td className="num">{s.difference === null ? '—' : s.difference === 0 ? <span className="badge ok">0</span> : <span className="badge danger">{s.difference > 0 ? '+' : '−'}{money(Math.abs(s.difference))}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

/* ================================================================ Skaner sinovi */

interface RawKey { t: number; type: 'keydown' | 'keyup'; key: string; code: string; shift: boolean; ctrl: boolean; alt: boolean }
interface ScanTestResult { code: string | null; complete: boolean; events: number; product: string | null; error: string | null }

const visible = (code: string) => [...code].map((ch) => (ch.charCodeAt(0) >= 32 ? ch : ch.charCodeAt(0) === 29 ? '␝' : '·')).join('');

/**
 * Skaner aynan nima yuborayotganini ko'rsatadi. Oyna ochiq paytda barcha tugma hodisalari ushlanadi (brauzerga
 * o'tkazilmaydi), o'qilgan kod tahlil qilinadi va xom hodisalar kassa papkasidagi `scanner-diag.jsonl` ga yoziladi —
 * yangi skaner modeli noto'g'ri ishlasa, sababini shu fayldan topish mumkin.
 */
export function ScannerTestDialog(props: { onClose: () => void }) {
  const [result, setResult] = useState<ScanTestResult | null>(null);
  const [count, setCount] = useState(0);

  useEffect(() => {
    const decoder = new WedgeDecoder();
    let events: RawKey[] = [];
    let idle: ReturnType<typeof setTimeout> | undefined;

    const finish = async (code: string | null, complete: boolean) => {
      const batch = events;
      events = [];
      if (batch.length === 0) return;
      let product: string | null = null;
      let error: string | null = null;
      if (code && (looksLikeMarkingCode(code) || /^\d{8,14}$/.test(code))) {
        try {
          product = (await api<{ product: { tradeName: string } }>('POST', '/scan', { input: code })).product.tradeName;
        } catch (err) {
          error = err instanceof Error ? err.message : 'Xato';
        }
      }
      setResult({ code, complete, events: batch.length, product, error });
      void api('POST', '/diagnostics/scanner', { events: batch.slice(0, 3000), decoded: code, userAgent: navigator.userAgent }).catch(() => undefined);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return; // oynani yopish
      // Natijadan nusxa olish (Ctrl+C / Ctrl+A) va oynalar orasida o'tish skaner emas — ularga tegilmaydi.
      if (!decoder.pending && ((e.ctrlKey && ['c', 'a', 'Control'].includes(e.key)) || e.key === 'Tab' || e.key === 'Alt' || e.key === 'Meta')) return;
      // Skaner Enter'ining qo'yib yuborilishi (keyup) yangi o'qish emas.
      if (e.type === 'keyup' && events.length === 0) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const now = performance.now();
      events.push({ t: Math.round(now), type: e.type === 'keyup' ? 'keyup' : 'keydown', key: e.key, code: e.code, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey });
      setCount(events.length);
      const pendingBefore = decoder.pending;
      const r = decoder.feed(toKeyInput(e), now);
      clearTimeout(idle);
      if (r.scan !== undefined) {
        void finish(r.scan, true);
        return;
      }
      // Enter kelmasa ham (skaner suffiksi o'chiq) yarim soniya jimlikdan keyin yig'ilgani ko'rsatiladi.
      idle = setTimeout(() => {
        const pending = decoder.pending || pendingBefore;
        decoder.reset();
        // Bir-ikki tasodifiy tugma (kassir klaviaturaga tegib ketgan) oldingi natijani o'chirib yubormasin.
        if (!pending && events.filter((x) => x.type === 'keydown').length < 4) {
          events = [];
          setCount(0);
          return;
        }
        void finish(pending || null, false);
      }, 600);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      clearTimeout(idle);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, []);

  const parsed = result?.code ? tryParseMarkingCode(result.code) : null;
  const isMarking = Boolean(result?.code && looksLikeMarkingCode(result.code));
  return (
    <Modal title="Skaner sinovi" wide onClose={props.onClose} footer={<button className="btn primary" onClick={props.onClose}><span>Yopish <span className="esc-hint">(Esc)</span></span></button>}>
      <div className="stack">
        <div className="alert info small">Shu oyna ochiq turganda istalgan shtrix-kod yoki DataMatrix kodni skanerlang. Hech narsa sotilmaydi va savatga tushmaydi.</div>
        {!result ? <div className="empty">{count > 0 ? `Qabul qilinmoqda… (${count} ta hodisa)` : 'Skaner kutilmoqda…'}</div> : (
          <>
            {!result.code ? <div className="alert danger">Skanerdan belgi kelmadi ({result.events} ta tugma hodisasi qayd qilindi). Skaner klaviatura (HID) rejimida ekanini tekshiring.</div>
              : !result.complete ? <div className="alert warn">Kod keldi, lekin oxirida <b>Enter</b> yo'q. Kassa kodni avtomatik qabul qilishi uchun skanerda "Enter (CR) suffiksi" ni yoqing.</div>
              : <div className="alert ok">Kod to'liq o'qildi (oxirida Enter bilan).</div>}
            {result.code && (
              <table className="table report">
                <tbody>
                  <tr><td>O'qilgan kod</td><td className="num"><code className="scan-code">{visible(result.code)}</code></td></tr>
                  <tr><td>Uzunligi</td><td className="num">{result.code.length} belgi{result.code.includes(String.fromCharCode(29)) ? ' · ajratuvchi (␝) bor' : ''}</td></tr>
                  <tr><td>Turi</td><td className="num">{isMarking ? 'Markirovka kodi (DataMatrix)' : /^\d{8,14}$/.test(result.code) ? 'Oddiy shtrix-kod' : 'Noma\'lum'}</td></tr>
                  {parsed && <tr><td>Tovar kodi (GTIN)</td><td className="num">{parsed.gtin}</td></tr>}
                  {parsed && <tr><td>Qadoq seriya raqami</td><td className="num">{parsed.serial}</td></tr>}
                  {parsed?.expiry && <tr><td>Yaroqlilik muddati</td><td className="num">{parsed.expiry}</td></tr>}
                  {isMarking && !parsed && <tr><td>Tahlil</td><td className="num"><span className="badge danger">Kod tuzilmasi tanilmadi</span></td></tr>}
                  <tr><td>Bazadagi tovar</td><td className="num">{result.product ? <b>{result.product}</b> : <span className="muted">{result.error ?? '—'}</span>}</td></tr>
                </tbody>
              </table>
            )}
            <div className="small muted">Yana skanerlashingiz mumkin. {!isTouch() && "Kodni sichqoncha bilan belgilab, Ctrl+C bilan nusxa olsa bo'ladi. "}Skaner yuborgan xom ma'lumot kassa papkasidagi <code>scanner-diag.jsonl</code> fayliga yozildi.</div>
          </>
        )}
      </div>
    </Modal>
  );
}

/* ================================================================ Printer sozlamalari */

const PRINTER_KIND: Record<PrinterDevice['kind'], string> = { usb: 'USB', windows: 'Windows printeri', bluetooth: 'Bluetooth', network: 'Tarmoq' };

/**
 * Chek printerini tanlash (kompyuterda ham, Android'da ham bitta oyna). Barcha mavjud printerlar ko'rinadi, kassir bittasini
 * belgilaydi — cheklar va smena hisobotlari FAQAT shu printerdan chiqadi. Tanlov kassa bazasida saqlanadi.
 */
export function PrinterSettingsDialog(props: { onClose: () => void }) {
  const [data, setData] = useState<PrintersPage | null>(null);
  const [selected, setSelected] = useState('none');
  const [paper, setPaper] = useState<58 | 80>(58);
  const [autoPrint, setAutoPrint] = useState(true);
  const [extra, setExtra] = useState<PrinterDevice[]>([]);
  const [ip, setIp] = useState('');
  const [port, setPort] = useState('9100');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, run] = useAction();

  const load = (keep = false) => run(async () => {
    const page = await api<PrintersPage>('GET', '/printers');
    setData(page);
    if (!keep) {
      setSelected(page.settings.printerId);
      setPaper(page.settings.paper);
      setAutoPrint(page.settings.autoPrint);
    }
  });
  useEffect(() => void load(), []);

  const android = data?.platform === 'android';
  const devices = [...(data?.items ?? []), ...extra.filter((e) => !data?.items.some((d) => d.id === e.id))];
  const dirty = data !== null && (selected !== data.settings.printerId || paper !== data.settings.paper || autoPrint !== data.settings.autoPrint);

  const addNetwork = () => {
    const host = ip.trim();
    const p = Number(port);
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || !Number.isInteger(p) || p < 1 || p > 65535) {
      setNote({ ok: false, text: 'IP manzil va portni to\'g\'ri kiriting (masalan 192.168.1.50 va 9100).' });
      return;
    }
    const id = `tcp:${host}:${p}`;
    setExtra((list) => [...list.filter((d) => d.id !== id), { id, name: `Tarmoq printeri ${host}`, kind: 'network', detail: `${host}:${p}`, receipt: true }]);
    setSelected(id);
    setIp('');
    setNote(null);
  };

  const save = async (): Promise<void> => {
    const name = devices.find((d) => d.id === selected)?.name;
    const result = await api<{ settings: PrinterSettings; status: PrinterStatus }>('POST', '/printer/settings', { printerId: selected, ...(name ? { printerName: name } : {}), paper, autoPrint });
    setData((d) => (d ? { ...d, settings: result.settings, status: result.status } : d));
    setSelected(result.settings.printerId);
  };
  const saveOnly = () => run(async () => {
    await save();
    setNote({ ok: true, text: 'Saqlandi. Cheklar endi shu printerdan chiqadi.' });
  });
  const saveAndTest = () => run(async () => {
    setNote(null);
    await save();
    const r = await api<PrintResult>('POST', '/printer/test');
    setNote(r.ok ? { ok: true, text: 'Sinov cheki printerga yuborildi. Qog\'oz chiqqanini tekshiring.' } : { ok: false, text: `Sinov cheki chiqmadi: ${r.error ?? 'noma\'lum xato'}` });
  });

  const row = (id: string, title: ReactNode, detail: ReactNode, badge?: ReactNode) => (
    <label key={id} className={`printer-row${selected === id ? ' on' : ''}`}>
      <input type="radio" name="printer" checked={selected === id} onChange={() => { setSelected(id); setNote(null); }} />
      <span className="grow">
        <b>{title}</b> {badge}
        <span className="small muted">{detail}</span>
      </span>
    </label>
  );

  return (
    <Modal title="Printer sozlamalari" wide onClose={props.onClose} footer={<>
      <button className="btn" disabled={busy} onClick={() => load(true)}>Yangilash</button>
      <span className="grow" />
      <button className="btn" disabled={busy || !data || selected === 'none'} onClick={saveAndTest}>Saqlash va sinov cheki</button>
      <button className="btn primary" disabled={busy || !dirty} onClick={saveOnly}>Saqlash</button>
    </>}>
      {!data ? <div className="empty">Printerlar qidirilmoqda…</div> : (
        <div className="stack">
          <div className="alert info small">Cheklar va smena hisobotlari faqat shu yerda belgilangan printerdan chiqadi. Belgilangan printer ishlamasa, chek boshqa printerga yuborilmaydi.</div>
          {data.error && <div className="alert warn small">{data.error}</div>}
          <div className="printer-list" role="radiogroup" aria-label="Chek printeri">
            {!android && row('auto', 'Avtomatik', 'Ulangan USB chek printerini kassa o\'zi topadi (hech narsa belgilanmagan holat)')}
            {devices.map((d) => row(
              d.id, d.name, <>{PRINTER_KIND[d.kind]}{d.detail ? ` · ${d.detail}` : ''}</>,
              d.receipt === false ? <span className="badge warn">chek printeri emas</span> : d.id === data.settings.printerId ? <span className="badge ok">hozir tanlangan</span> : undefined,
            ))}
            {row('none', 'Chop etilmasin', 'Chek faqat ekranda ko\'rsatiladi')}
          </div>
          {devices.length === 0 && !data.error && (
            <div className="small muted">{android
              ? 'Printer topilmadi. Bluetooth printerni avval telefon sozlamalarida juftlang, USB printerni kabel (OTG) bilan ulang, so\'ng «Yangilash» ni bosing.'
              : 'Printer topilmadi. USB kabel va printer quvvatini tekshirib, «Yangilash» ni bosing.'}</div>
          )}
          {android && devices.length > 0 && <div className="small muted">Bluetooth printer ro'yxatda ko'rinmasa: telefon sozlamalarida Bluetooth orqali juftlang va «Yangilash» ni bosing.</div>}

          <div className="printer-net">
            <div className="small muted">Tarmoq (Wi-Fi / Ethernet) printerini qo'shish</div>
            <div className="row wrap">
              <input className="input sm" style={{ width: 170 }} placeholder="IP manzil: 192.168.1.50" inputMode="decimal" value={ip} onChange={(e) => setIp(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNetwork()} />
              <input className="input sm" style={{ width: 90 }} placeholder="Port" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && addNetwork()} />
              <button className="btn sm" disabled={!ip.trim()} onClick={addNetwork}>Qo'shish</button>
            </div>
          </div>

          <div className="grid2">
            <Field label="Qog'oz kengligi">
              <div className="seg">
                <button className={paper === 58 ? 'on' : ''} onClick={() => setPaper(58)}>58 mm</button>
                <button className={paper === 80 ? 'on' : ''} onClick={() => setPaper(80)}>80 mm</button>
              </div>
            </Field>
            <Field label="Chek urilganda">
              <div className="seg">
                <button className={autoPrint ? 'on' : ''} onClick={() => setAutoPrint(true)}>O'zi chiqsin</button>
                <button className={!autoPrint ? 'on' : ''} onClick={() => setAutoPrint(false)}>Faqat tugma bilan</button>
              </div>
            </Field>
          </div>

          {note && <div className={`alert ${note.ok ? 'ok' : 'danger'} small`}>{note.text}</div>}
          {!note && data.status.lastError && <div className="alert danger small">Oxirgi chop etish xatosi: {data.status.lastError}</div>}
        </div>
      )}
    </Modal>
  );
}

/* ================================================================ Server manzili */

/**
 * Tugun (dorixona serveri) manzilini almashtirish: kassa kabel o'rniga Wi-Fi orqali ulanadigan bo'lganda yoki server
 * boshqa manzilga ko'chganda. Kassa qayta faollashtirilmaydi; yangi manzil shu dorixona serveri ekanini yadro tekshiradi.
 */
export function ServerAddressDialog(props: { current: string | null; onClose: () => void; onChanged: () => Promise<void> }) {
  const [url, setUrl] = useState(props.current ?? '');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, run] = useAction();
  const changed = url.trim().replace(/\/+$/, '') !== (props.current ?? '');
  const save = () => changed && !busy && run(async () => {
    setNote(null);
    try {
      await api('POST', '/server', { serverUrl: url.trim() });
      await props.onChanged();
      setNote({ ok: true, text: 'Saqlandi: kassa yangi manzil orqali server bilan sinxronlandi.' });
    } catch (err) {
      setNote({ ok: false, text: err instanceof Error ? err.message : 'Saqlab bo\'lmadi' });
    }
  });
  return (
    <Modal title="Server manzili" onClose={props.onClose} footer={<><button className="btn" onClick={props.onClose}>Yopish</button><button className="btn primary" disabled={busy || !changed || url.trim().length < 8} onClick={save}>{busy ? 'Tekshirilmoqda…' : 'Tekshirish va saqlash'}</button></>}>
      <div className="stack">
        <div className="alert info small">Kassa shu manzildagi dorixona serveri bilan ishlaydi. Manzilni faqat server ko'chganda yoki ulanish usuli o'zgarganda (masalan, kabel o'rniga Wi-Fi) almashtiring. Cheklar va sozlamalar saqlanib qoladi.</div>
        <div className="totals-row"><span className="muted">Hozirgi manzil</span><b style={{ overflowWrap: 'anywhere' }}>{props.current ?? '—'}</b></div>
        <Field label="Yangi manzil" hint="Ichki tarmoqda: http://192.168.1.10:3000 · internetda faqat https://">
          <input className="input" value={url} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="http://192.168.1.10:3000" onChange={(e) => { setUrl(e.target.value); setNote(null); }} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </Field>
        {note && <div className={`alert ${note.ok ? 'ok' : 'danger'} small`}>{note.text}</div>}
        <div className="small muted">Saqlashdan oldin kassa yangi manzilga ulanib ko'radi. Ulanmasa yoki u boshqa dorixona serveri bo'lsa, avvalgi manzil qoladi.</div>
      </div>
    </Modal>
  );
}
