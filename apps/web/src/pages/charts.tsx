/**
 * Bosh sahifa uchun kichik SVG grafiklar (kutubxonasiz — panel internetsiz ishlaydi, bog'liqlik qo'shilmaydi).
 * Ranglar web.css dagi --viz-* tokenlaridan; matn hech qachon seriya rangida emas (o'qilishi uchun).
 * Har bir grafikda sichqoncha bilan qiymat ko'rinadi (tooltip).
 */
import { isTouch } from '@pos-med/ui';
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

/* ------------------------------------------------------------------ formatlar */

const nf = (digits: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
/** Tiyin → qisqa so'm: 12,4 mln · 850 ming · 1,2 mlrd. */
export function compactSom(tiyin: number): string {
  const som = tiyin / 100;
  const abs = Math.abs(som);
  if (abs >= 1e9) return `${nf(1).format(som / 1e9)} mlrd`;
  if (abs >= 1e6) return `${nf(abs >= 1e8 ? 0 : 1).format(som / 1e6)} mln`;
  if (abs >= 1e3) return `${nf(0).format(som / 1e3)} ming`;
  return nf(0).format(som);
}
export const intUz = (n: number) => nf(0).format(n);
export const pctUz = (part: number, whole: number) => (whole > 0 ? `${nf(1).format((part / whole) * 100)}%` : '—');
const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
export const shortDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''}`;
export const WEEKDAYS = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
const WEEKDAYS_FULL = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];
export const weekdayOf = (iso: string) => WEEKDAYS_FULL[(new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7]!;

/** O'qda "chiroyli" qadamlar: 0, 2 mln, 4 mln... */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1]! < max) ticks.push(ticks[ticks.length - 1]! + step);
  return ticks;
}

/* ------------------------------------------------------------------ yordamchilar */

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

interface Tip { x: number; y: number; content: ReactNode }
function Tooltip(props: { tip: Tip | null; width: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(160);
  useEffect(() => { if (ref.current) setW(ref.current.offsetWidth); }, [props.tip]);
  if (!props.tip) return null;
  const left = Math.max(0, Math.min(props.tip.x + 14, props.width - w));
  const flip = props.tip.x + 14 + w > props.width && props.tip.x - 14 - w >= 0;
  return (
    <div ref={ref} className="viz-tip" style={{ left: flip ? props.tip.x - 14 - w : left, top: Math.max(0, props.tip.y - 10) }}>
      {props.tip.content}
    </div>
  );
}

export function Legend(props: { items: { label: string; color: string; kind?: 'line' | 'box' }[] }) {
  return (
    <div className="viz-legend">
      {props.items.map((i) => <span key={i.label}><i className={i.kind === 'line' ? 'line' : ''} style={{ background: i.color }} />{i.label}</span>)}
    </div>
  );
}

/* ------------------------------------------------------------------ chiziqli grafik (vaqt bo'yicha) */

export interface Series { key: string; label: string; color: string; values: number[]; area?: boolean }

/** Kunlar bo'yicha bir yoki bir nechta seriya (bitta o'q, bitta birlik). Sichqoncha — kesishma chiziq va tooltip. */
export function TrendChart(props: { labels: string[]; series: Series[]; format: (v: number) => string; height?: number; tipTitle?: (i: number) => ReactNode }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = props.height ?? 240;
  const pad = { l: 58, r: 16, t: 12, b: 26 };
  const n = props.labels.length;
  const max = Math.max(0, ...props.series.flatMap((s) => s.values));
  const min = Math.min(0, ...props.series.flatMap((s) => s.values));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1]!;
  const bottom = min < 0 ? -niceTicks(-min)[1]! : 0;
  const iw = Math.max(10, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => pad.t + ih - ((v - bottom) / (top - bottom || 1)) * ih;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
  const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const tip: Tip | null = hover === null ? null : {
    x: x(hover), y: pad.t,
    content: (
      <>
        <div className="viz-tip-title">{props.tipTitle ? props.tipTitle(hover) : props.labels[hover]}</div>
        {props.series.map((s) => <div key={s.key} className="viz-tip-row"><i style={{ background: s.color }} />{s.label}<b>{props.format(s.values[hover] ?? 0)}</b></div>)}
      </>
    ),
  };
  return (
    <div ref={ref} className="viz" style={{ height }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={props.series.map((s) => s.label).join(', ')}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="viz-grid" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
              <text className="viz-axis" x={pad.l - 8} y={y(t) + 4} textAnchor="end">{props.format(t)}</text>
            </g>
          ))}
          {bottom < 0 && <line className="viz-grid" x1={pad.l} x2={width - pad.r} y1={y(bottom)} y2={y(bottom)} />}
          {props.labels.map((l, i) => (i % every === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= every * 0.6) ? (
            <text key={l} className="viz-axis" x={x(i)} y={height - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{shortDay(l)}</text>
          ) : null)}
          {props.series.map((s) => s.area && n > 1 && (
            <path key={`a${s.key}`} d={`${path(s.values)}L${x(n - 1)},${y(Math.max(bottom, 0))}L${x(0)},${y(Math.max(bottom, 0))}Z`} fill={s.color} opacity={0.1} />
          ))}
          {props.series.map((s) => <path key={s.key} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
          {hover !== null && <line className="viz-cross" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} />}
          {props.series.map((s) => {
            const i = hover ?? n - 1;
            return <circle key={`d${s.key}`} cx={x(i)} cy={y(s.values[i] ?? 0)} r={4} fill={s.color} className="viz-dot" />;
          })}
          {props.labels.map((l, i) => (
            <rect key={`h${l}`} x={x(i) - iw / Math.max(1, n - 1) / 2} y={pad.t} width={iw / Math.max(1, n - 1)} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

/* ------------------------------------------------------------------ ustunli grafik */

export function ColumnChart(props: { labels: string[]; values: number[]; color: string; format: (v: number) => string; height?: number; tipTitle?: (i: number) => ReactNode; tipRows?: (i: number) => ReactNode; highlightLast?: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = props.height ?? 200;
  const pad = { l: 40, r: 8, t: 12, b: 26 };
  const n = props.labels.length;
  const ticks = niceTicks(Math.max(0, ...props.values), 3);
  const top = ticks[ticks.length - 1]!;
  const iw = Math.max(10, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const band = iw / Math.max(1, n);
  const bw = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => pad.t + ih - (v / (top || 1)) * ih;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))));
  const tip: Tip | null = hover === null ? null : {
    x: pad.l + band * hover + band / 2, y: y(props.values[hover] ?? 0),
    content: <><div className="viz-tip-title">{props.tipTitle ? props.tipTitle(hover) : props.labels[hover]}</div>{props.tipRows ? props.tipRows(hover) : <div className="viz-tip-row"><b>{props.format(props.values[hover] ?? 0)}</b></div>}</>,
  };
  return (
    <div ref={ref} className="viz" style={{ height }} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img">
          {ticks.map((t) => (
            <g key={t}>
              <line className="viz-grid" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
              <text className="viz-axis" x={pad.l - 8} y={y(t) + 4} textAnchor="end">{props.format(t)}</text>
            </g>
          ))}
          {props.values.map((v, i) => {
            const cx = pad.l + band * i + band / 2;
            const h = Math.max(0, pad.t + ih - y(v));
            const r = Math.min(4, bw / 2, h);
            const x0 = cx - bw / 2;
            const y0 = pad.t + ih - h;
            const d = h <= 0 ? '' : `M${x0},${pad.t + ih}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${pad.t + ih}Z`;
            const dim = hover !== null && hover !== i;
            return <path key={i} d={d} fill={props.color} opacity={dim ? 0.45 : props.highlightLast && i !== n - 1 && hover === null ? 0.7 : 1} />;
          })}
          {props.labels.map((l, i) => (i % every === 0 ? <text key={l} className="viz-axis" x={pad.l + band * i + band / 2} y={height - 8} textAnchor="middle">{l}</text> : null))}
          {props.labels.map((l, i) => <rect key={`h${l}`} x={pad.l + band * i} y={pad.t} width={band} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />)}
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

/* ------------------------------------------------------------------ yaxlitning ulushlari */

export interface Part { key: string; label: string; value: number; color: string; note?: string }

/** Bitta yaxlit (100%) — bo'laklar orasida 2px oraliq; ostida qiymatli izoh (rangga yolg'iz tayanilmaydi). */
export function SegmentBar(props: { parts: Part[]; format: (v: number) => string }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = props.parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  return (
    <div className="viz-seg-wrap">
      <div className="viz-seg" role="img">
        {props.parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.key} style={{ flexGrow: p.value, background: p.color, opacity: hover && hover !== p.key ? 0.45 : 1 }} title={`${p.label}: ${props.format(p.value)} (${pctUz(p.value, total)})`}
            onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)} />
        ))}
      </div>
      <div className="viz-seg-legend">
        {props.parts.map((p) => (
          <div key={p.key} className={hover === p.key ? 'on' : ''} onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}>
            <i style={{ background: p.color }} />
            <span className="grow">{p.label}{p.note && <span className="small muted"> · {p.note}</span>}</span>
            <b>{props.format(p.value)}</b>
            <span className="muted small viz-pct">{pctUz(Math.max(0, p.value), total)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ gorizontal ustunlar (reyting) */

export function RankBars(props: { items: { key: string; label: string; value: number; sub?: string; href?: string }[]; format: (v: number) => string; color: string; empty?: string }) {
  if (props.items.length === 0) return <div className="empty">{props.empty ?? 'Ma\'lumot yo\'q.'}</div>;
  const max = Math.max(1, ...props.items.map((i) => i.value));
  return (
    <div className="viz-rank">
      {props.items.map((i, idx) => (
        <div key={i.key} className="viz-rank-row" title={`${i.label}: ${props.format(i.value)}`}>
          <span className="viz-rank-n">{idx + 1}</span>
          <div className="grow">
            <div className="row spread nowrap" style={{ gap: 8 }}>
              <span className="viz-rank-label">{i.label}{i.sub && <span className="small muted"> · {i.sub}</span>}</span>
              <b className="num">{props.format(i.value)}</b>
            </div>
            <div className="viz-rank-track"><div style={{ width: `${Math.max(1, (Math.max(0, i.value) / max) * 100)}%`, background: props.color }} /></div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ issiqlik xaritasi (hafta kuni × soat) */

const SEQ = ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95'];

export function Heatmap(props: { cells: { dow: number; hour: number; count: number; net: number }[]; format: (v: number) => string }) {
  const [hover, setHover] = useState<{ dow: number; hour: number } | null>(null);
  const withSales = props.cells.filter((c) => c.count > 0);
  if (withSales.length === 0) return <div className="empty">Bu davrda savdo yo'q.</div>;
  const minH = Math.min(...withSales.map((c) => c.hour));
  const maxH = Math.max(...withSales.map((c) => c.hour));
  const hours = Array.from({ length: maxH - minH + 1 }, (_, i) => minH + i);
  const max = Math.max(...withSales.map((c) => c.count));
  const cell = (dow: number, hour: number) => props.cells.find((c) => c.dow === dow && c.hour === hour);
  const color = (count: number) => (count <= 0 ? 'var(--viz-empty)' : SEQ[Math.min(SEQ.length - 1, Math.floor((count / max) * SEQ.length - 1e-9))]!);
  const h = hover ? cell(hover.dow, hover.hour) : undefined;
  return (
    <div>
      <div className="viz-heat" style={{ gridTemplateColumns: `28px repeat(${hours.length}, minmax(14px, 1fr))` }}>
        <span />
        {hours.map((hr) => <span key={hr} className="viz-axis-html">{hr % 2 === minH % 2 ? hr : ''}</span>)}
        {WEEKDAYS.map((wd, d) => (
          <div key={wd} style={{ display: 'contents' }}>
            <span className="viz-axis-html" style={{ textAlign: 'left' }}>{wd}</span>
            {hours.map((hr) => {
              const c = cell(d + 1, hr);
              const on = hover?.dow === d + 1 && hover.hour === hr;
              return <div key={hr} className={`viz-heat-cell${on ? ' on' : ''}`} style={{ background: color(c?.count ?? 0) }} onMouseEnter={() => setHover({ dow: d + 1, hour: hr })} onMouseLeave={() => setHover(null)} />;
            })}
          </div>
        ))}
      </div>
      <div className="row spread small" style={{ marginTop: 10, minHeight: 20 }}>
        <span className="muted">
          {hover ? <><b style={{ color: 'var(--text)' }}>{WEEKDAYS_FULL[hover.dow - 1]}, {hover.hour}:00–{hover.hour + 1}:00</b> — {h?.count ?? 0} ta chek · {props.format(h?.net ?? 0)}</> : `${isTouch() ? 'Katakni tanlang' : 'Katakka olib boring'}: hafta kuni va soat bo'yicha cheklar soni`}
        </span>
        <span className="row" style={{ gap: 4 }}>
          <span className="muted">kam</span>
          {SEQ.map((c) => <i key={c} className="viz-heat-key" style={{ background: c }} />)}
          <span className="muted">ko'p</span>
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ kichik trend (ko'rsatkich kartochkasi uchun) */

export function Sparkline(props: { values: number[]; color: string; width?: number; height?: number }) {
  const w = props.width ?? 120;
  const h = props.height ?? 32;
  const n = props.values.length;
  if (n < 2) return null;
  const max = Math.max(...props.values);
  const min = Math.min(0, ...props.values);
  const x = (i: number) => 2 + (i / (n - 1)) * (w - 6);
  const y = (v: number) => 3 + (h - 6) - ((v - min) / (max - min || 1)) * (h - 6);
  const d = props.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  return (
    <svg width={w} height={h} aria-hidden="true" className="viz-spark">
      <path d={d} fill="none" stroke="var(--viz-muted)" strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={x(n - 1)} cy={y(props.values[n - 1]!)} r={3} fill={props.color} />
    </svg>
  );
}
