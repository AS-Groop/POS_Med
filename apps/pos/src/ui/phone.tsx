/**
 * Kassaning telefon ko'rinishi (docs/DESIGN.md 8.1-bo'lim). Yo'l: dori → savat → to'lov → tayyor; har ekranda bitta asosiy tugma.
 * Bu yerda faqat ko'rinish: savat, hisob va sotuv mantig'i App.tsx dagi Workplace da — kompyuter va planshet bilan bitta.
 */
import { formatUnits } from '@pos-med/domain';
import { Modal, PHONE, dateUz, money } from '@pos-med/ui';
import { type ReactNode, useEffect, useState } from 'react';
import type { CartLine, ProductView, Quote, QuotedLine } from './api.ts';
import type { MenuItem } from './menus.tsx';

/**
 * Telefon: tik (≤ 640px) yoki yotqizilgan (sensorli, EKRAN balandligi ≤ 500px).
 * `max-device-height` — ekranning o'zi, oyna emas: ekran klaviaturasi ochilganda oyna balandligi kichrayadi, ekranniki esa yo'q.
 * `max-height` bilan planshetda (Tab A7, yotiq — 800px) klaviatura ochilishi bilan kassa telefon ko'rinishiga o'tib, maydon qayta
 * chizilar va klaviatura darhol yopilib qolardi (2026-12-19). base.css dagi @media bilan bir xil bo'lishi shart.
 */
export const PHONE_UI = `${PHONE}, (max-device-height: 500px) and (pointer: coarse)`;

const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5',
  refund: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-1',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10',
  pause: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 9v6M14 9v6',
  chart: 'M5 20V11M12 20V4M19 20v-6',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon(props: { name: IconName; size?: number }) {
  const s = props.size ?? 22;
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[props.name]} /></svg>;
}

/* ================================================================ yuqori qator */

export function PhoneBar(props: { dot: string; alert: boolean; onMenu: () => void; children: ReactNode }) {
  return (
    <div className="phone-bar">
      <button className="phone-icon" aria-label="Menyu" aria-haspopup="menu" onClick={props.onMenu}><Icon name="menu" size={24} /><span className={`dot ${props.alert ? 'lock' : props.dot}`} /></button>
      {props.children}
    </div>
  );
}

export function PhoneCartBar(props: { onBack: () => void; onClear: () => void }) {
  // Bir bosishda butun savat yo'qolib ketmasin: ikkinchi bosish tasdiqlaydi.
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 3000);
    return () => clearTimeout(t);
  }, [sure]);
  return (
    <div className="phone-bar">
      <button className="phone-icon" data-back aria-label="Dorilarga qaytish" onClick={props.onBack}><Icon name="back" size={24} /></button>
      <b className="grow phone-title">Savat</b>
      <button className={`phone-text${sure ? ' sure' : ''}`} onClick={() => (sure ? props.onClear() : setSure(true))}>{sure ? 'Ha, tozalansin' : 'Tozalash'}</button>
    </div>
  );
}

/* ================================================================ menyu: hammasi bitta oynada */

export interface MenuSection { title: string; items: MenuItem[] }

export function PhoneMenu(props: { head: ReactNode; quick: { icon: IconName; label: string; disabled?: boolean; onClick: () => void }[]; sections: MenuSection[]; onClose: () => void }) {
  const pick = (fn: () => void) => () => { props.onClose(); fn(); };
  return (
    <Modal title="Menyu" onClose={props.onClose}>
      <div className="stack phone-menu" role="menu">
        {props.head}
        <div className="phone-tiles">
          {props.quick.map((q) => <button key={q.label} role="menuitem" disabled={q.disabled} onClick={pick(q.onClick)}><Icon name={q.icon} size={26} />{q.label}</button>)}
        </div>
        {props.sections.map((s) => (
          <section key={s.title}>
            <h3>{s.title}</h3>
            {s.items.map((m, i) => (m === 'sep' || 'info' in m ? null : (
              <button key={i} role="menuitem" className={m.danger ? 'danger' : ''} disabled={m.disabled} onClick={pick(m.onClick)}>
                <span className="grow">{m.label}{m.hint && <span className="menu-hint">{m.hint}</span>}</span>
              </button>
            )))}
          </section>
        ))}
      </div>
    </Modal>
  );
}

/* ================================================================ miqdor tugmalari */

export function Stepper(props: { value: number; label: string; max?: number; canMinus: boolean; onMinus: () => void; onPlus: () => void; onSet?: (v: number) => void }) {
  return (
    <div className="stepper" onClick={(e) => e.stopPropagation()}>
      <button aria-label={`${props.label}: kamaytirish`} disabled={!props.canMinus} onClick={props.onMinus}><Icon name="minus" size={20} /></button>
      {props.onSet
        ? <input type="number" inputMode="numeric" min={0} max={props.max} value={props.value} aria-label={props.label} onFocus={(e) => e.currentTarget.select()} onChange={(e) => props.onSet!(Math.max(0, Math.min(props.max ?? Infinity, Math.floor(Number(e.target.value)) || 0)))} />
        : <b aria-label={props.label}>{props.value}</b>}
      <button aria-label={`${props.label}: ko'paytirish`} disabled={props.max !== undefined && props.value >= props.max} onClick={props.onPlus}><Icon name="plus" size={20} /></button>
    </div>
  );
}

/* ================================================================ dorilar ro'yxatidagi qator */

/** Savatdagi dori ro'yxatning o'zida ko'rinadi: nechta olingani va (oddiy dorida) −/+ shu yerda, savatga kirib-chiqish shart emas. */
export function PhoneProduct(props: {
  product: ProductView; expiry: string | null; lines: CartLine[]; detailed: boolean; stock: ReactNode;
  onAdd: () => void; onUnits: (line: CartLine, units: number) => void;
}) {
  const { product: p, lines } = props;
  const units = lines.reduce((a, l) => a + l.units, 0);
  const single = lines.length === 1 && !p.marked && units % p.packSize === 0 ? lines[0]! : null;
  return (
    <div className={`phone-item${units > 0 ? ' in' : ''}${p.available <= 0 ? ' out' : ''}`} onClick={props.onAdd}>
      <div className="grow">
        <div className="name">{p.tradeName} {p.rx && <span className="badge danger">Rx</span>}</div>
        {props.detailed && <div className="small muted">{[p.inn, p.form, p.manufacturer].filter(Boolean).join(' · ')}</div>}
        <div className="meta">
          {p.marked && <span className="badge info">Markirovka</span>}
          <span>{props.stock}</span>
          {p.available > 0 && props.expiry && <span className="muted">{dateUz(props.expiry).slice(3)} gacha</span>}
        </div>
      </div>
      <div className="phone-item-end">
        <b className="num">{money(p.price)}</b>
        {single ? (
          <Stepper value={single.units / p.packSize} label="Qadoq" canMinus onMinus={() => props.onUnits(single, single.units - p.packSize)} onPlus={() => props.onUnits(single, single.units + p.packSize)} />
        ) : units > 0 && <span className="badge accent">savatda {formatUnits(units, p.packSize, p.unitName)}</span>}
      </div>
    </div>
  );
}

/* ================================================================ savat */

export function PhoneCart(props: {
  quote: Quote; cart: CartLine[]; busy: boolean; canPay: boolean;
  onUnits: (index: number, units: number) => void; onRemove: (index: number) => void; onRx: (index: number) => void;
  onMore: () => void; onScan?: () => void; onHold: () => void; onPay: () => void;
}) {
  const { quote, cart } = props;
  const row = (l: QuotedLine, i: number) => {
    const source = cart[l.cartIndex]!;
    const first = quote.lines.findIndex((x) => x.cartIndex === l.cartIndex) === i;
    const packs = Math.floor(source.units / l.packSize);
    const loose = source.units % l.packSize;
    const set = (units: number) => units > 0 && props.onUnits(l.cartIndex, units);
    return (
      <div key={`${l.cartIndex}-${l.batchId}`} className="phone-line">
        <div className="phone-line-head">
          <div className="grow"><b>{l.productName}</b> {l.rx && <span className="badge danger">Rx</span>}
            <div className="small muted">{l.series} · {dateUz(l.expiryDate)} gacha{l.marked && l.markingCodes.length > 0 ? ` · ${l.markingCodes.length} ta kod` : ''}</div>
          </div>
          {first && <button className="phone-remove" aria-label="O'chirish" onClick={() => props.onRemove(l.cartIndex)}><Icon name="close" size={20} /></button>}
        </div>
        {l.issues.map((issue, k) => <div key={k} className={`alert small ${issue.blocking ? 'danger' : 'warn'}`}>{issue.message}</div>)}
        {l.rx && first && <button className="btn phone-rx" onClick={() => props.onRx(l.cartIndex)}>{source.prescription ? `Retsept № ${source.prescription.number}` : 'Retsept raqamini kiritish'}</button>}
        <div className="phone-line-foot">
          {first ? (
            <>
              <div><Stepper value={packs} label="Qadoq" canMinus={source.units - l.packSize > 0} onMinus={() => set(source.units - l.packSize)} onPlus={() => set(source.units + l.packSize)} onSet={(v) => set(v * l.packSize + loose)} /><span className="unit">qadoq</span></div>
              {l.divisible && l.packSize > 1 && <div><Stepper value={loose} label={l.unitName} max={l.packSize - 1} canMinus={loose > 0 && source.units > 1} onMinus={() => set(source.units - 1)} onPlus={() => set(source.units + 1)} onSet={(v) => set(packs * l.packSize + v)} /><span className="unit">{l.unitName}</span></div>}
            </>
          ) : <span className="small muted">{formatUnits(l.units, l.packSize, l.unitName)} (keyingi partiya)</span>}
          <div className="phone-line-sum"><b>{money(l.total)}</b>{l.total !== l.packPrice && <span className="small muted">{money(l.packPrice)} dan</span>}{l.discount > 0 && <span className="small muted">−{money(l.discount)}</span>}</div>
        </div>
      </div>
    );
  };
  return (
    <>
      <div className="phone-scroll">
        <div className="phone-lines">{quote.lines.map(row)}</div>
        <div className="phone-cart-more">
          {props.onScan && <button className="btn" onClick={props.onScan}><Icon name="scan" size={18} /> Skanerlash</button>}
          <button className="btn" onClick={props.onMore}><Icon name="plus" size={18} /> Dori qo'shish</button>
          <button className="btn" disabled={props.busy} onClick={props.onHold}><Icon name="pause" size={18} /> Kechiktirish</button>
        </div>
      </div>
      <div className="phone-foot">
        <div className="phone-sum">
          <span className="muted">Jami{quote.discountTotal > 0 && <span className="small"> · chegirma {money(quote.discountTotal)}</span>}<span className="small"> · QQS {money(quote.vatTotal)}</span></span>
          <b>{money(quote.total)} <span className="small">so'm</span></b>
        </div>
        {quote.blocking && <div className="phone-block">Avval qizil yozuvlarni hal qiling</div>}
        <button className="btn primary phone-main" disabled={!props.canPay} onClick={props.onPay}>To'lov</button>
      </div>
    </>
  );
}

/** Dorilar ro'yxati ostidagi yagona tugma: savatda nima borligi va umumiy summa. Savat bo'sh bo'lsa joy egallamaydi. */
export function PhoneCartButton(props: { count: number; total: number; blocking: boolean; onClick: () => void }) {
  return (
    <div className="phone-foot">
      <button className="btn primary phone-main phone-cart-btn" onClick={props.onClick}>
        <span className="count">{props.count}</span><span>Savat{props.blocking && <span className="small"> · e'tibor kerak</span>}</span>
        <span className="grow" /><span>{money(props.total)}</span><Icon name="next" size={20} />
      </button>
    </div>
  );
}
