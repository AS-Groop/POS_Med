import { formatUnits } from '@pos-med/domain';
import { dateTimeUz, dateUz, money, useAction } from '@pos-med/ui';
import { type ReactNode, useEffect, useState } from 'react';
import { type Session, allowed, api, qs, useLoad } from '../api.ts';
import { ColumnChart, Heatmap, Legend, type Part, RankBars, SegmentBar, Sparkline, TrendChart, compactSom, intUz, pctUz, shortDay, weekdayOf } from './charts.tsx';

const SEVERITY: Record<string, { cls: string; label: string }> = {
  critical: { cls: 'danger', label: 'Kritik' },
  warning: { cls: 'warn', label: 'Ogohlantirish' },
  info: { cls: 'info', label: 'Ma\'lumot' },
};

const METHOD: Record<string, string> = { cash: 'Naqd', card: 'Karta', qr: 'QR-to\'lov' };
const CARD: Record<string, string> = { personal: 'shaxsiy', corporate: 'korporativ', social: 'ijtimoiy' };
/** To'lov turining rangi turga bog'liq (tartibga emas): davr o'zgarsa ham rang o'zgarmaydi. */
const PAYMENT_ORDER = ['cash:', 'card:', 'card:personal', 'card:corporate', 'card:social', 'qr:'];
const PAYMENT_COLOR = ['var(--viz-1)', 'var(--viz-2)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)', 'var(--viz-5)'];
const EXPIRY: Record<string, { label: string; color: string; note: string }> = {
  expired: { label: 'Muddati o\'tgan', color: 'var(--st-critical)', note: 'sotilmaydi' },
  d30: { label: '30 kun ichida', color: 'var(--st-serious)', note: 'tez sotish yoki qaytarish' },
  d90: { label: '31–90 kun', color: 'var(--st-warning)', note: 'kuzatuvda' },
  d180: { label: '91–180 kun', color: 'var(--viz-neutral)', note: '' },
  later: { label: '180 kundan ko\'p', color: 'var(--st-good)', note: 'xavfsiz' },
};
const PERIODS = [7, 14, 30, 90] as const;
type PeriodDays = (typeof PERIODS)[number];

function readDays(): PeriodDays {
  try {
    const v = Number(localStorage.getItem('posmed.dash.days'));
    return (PERIODS as readonly number[]).includes(v) ? (v as PeriodDays) : 14;
  } catch {
    return 14;
  }
}

function Delta(props: { cur: number; prev: number; days: number }) {
  if (props.prev <= 0) return <span className="small muted">oldingi {props.days} kunda ma'lumot yo'q</span>;
  const change = (props.cur - props.prev) / props.prev;
  const up = change >= 0;
  return (
    <span className="small">
      <span className={`delta ${up ? 'up' : 'down'}`}>{up ? '▲' : '▼'} {Math.abs(change * 100).toFixed(1).replace('.', ',')}%</span>
      <span className="muted"> oldingi {props.days} kunga nisbatan</span>
    </span>
  );
}

function Tile(props: { label: string; value: ReactNode; children?: ReactNode; spark?: number[]; href?: string; tone?: 'danger' | 'warn' }) {
  const body = (
    <>
      <div className="row spread" style={{ alignItems: 'flex-start' }}>
        <span className="label">{props.label}</span>
        {props.spark && <Sparkline values={props.spark} color="var(--viz-1)" width={96} height={28} />}
      </div>
      <span className={`value${props.tone ? ` tone-${props.tone}` : ''}`}>{props.value}</span>
      {props.children}
    </>
  );
  return props.href ? <a className="card stat tile link" href={props.href}>{body}</a> : <div className="card stat tile">{body}</div>;
}

function Panel(props: { title: string; sub?: ReactNode; right?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className={`card panel${props.flush ? ' flush' : ''}`}>
      <div className="panel-head">
        <div><h2>{props.title}</h2>{props.sub && <div className="small muted">{props.sub}</div>}</div>
        {props.right}
      </div>
      {props.children}
    </section>
  );
}

export function Dashboard(props: { session: Session }) {
  const s = props.session;
  const [days, setDays] = useState<PeriodDays>(readDays);
  const [branchId, setBranchId] = useState('');
  const { data, error, reload } = useLoad<any>(`/dashboard/overview${qs({ days, branchId })}`);
  const alerts = useLoad<{ items: any[] }>('/alerts');
  const [tab, setTab] = useState<'revenue' | 'profit'>('revenue');
  useEffect(() => {
    try { localStorage.setItem('posmed.dash.days', String(days)); } catch { /* brauzer xotirasi yopiq */ }
  }, [days]);

  if (error) return <div className="alert danger">{error}</div>;
  if (!data) return <div className="empty">Yuklanmoqda…</div>;
  const { sales, profit, stock } = data;
  const seeReports = allowed(s, 'reports.read');
  const labels: string[] = sales?.days.map((d: any) => d.day) ?? [];
  const nb = (v: unknown) => Number(v ?? 0);
  const branches = s.branches.filter((b) => b.active);

  const payments: Part[] = (sales?.payments ?? [])
    .map((p: any) => {
      const key = `${p.method}:${p.cardType}`;
      const idx = PAYMENT_ORDER.indexOf(key);
      return { key, order: idx < 0 ? 99 : idx, label: `${METHOD[p.method] ?? p.method}${p.cardType ? ` (${CARD[p.cardType] ?? p.cardType})` : ''}`, value: nb(p.amount), color: PAYMENT_COLOR[idx] ?? 'var(--viz-neutral)' };
    })
    .sort((a: any, b: any) => a.order - b.order);
  const profitTotal = profit ? nb(profit.totals.revenue) - nb(profit.totals.cost) : 0;
  const profitPrev = profit ? nb(profit.previous.revenue) - nb(profit.previous.cost) : 0;
  const dayTitle = (i: number) => `${dateUz(labels[i])}, ${weekdayOf(labels[i] ?? '')}`;

  return (
    <div className="stack dash">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Bosh sahifa</h1>
          <span className="small muted">{s.org.name}{sales && ` · ${dateUz(data.period.from)} – ${dateUz(data.period.to)}`}</span>
        </div>
        <div className="row wrap">
          {!s.user.branchId && branches.length > 1 && (
            <select className="input" style={{ width: 'auto' }} value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label="Filial">
              <option value="">Barcha filiallar</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          {sales && (
            <div className="segmented" role="group" aria-label="Davr">
              {PERIODS.map((p) => <button key={p} className={p === days ? 'on' : ''} onClick={() => setDays(p)}>{p} kun</button>)}
            </div>
          )}
          <button className="btn sm ghost" onClick={() => { reload(); alerts.reload(); }} title="Ma'lumotni qayta yuklash">↻ Yangilash</button>
        </div>
      </div>

      {sales && sales.totals.nonFiscal > 0 && (
        <div className="alert warn">Tanlangan davrda {sales.totals.nonFiscal} ta chek sinov rejimida urilgan. Ular fiskal chek emas: fiskal modul ulanmaguncha kassani haqiqiy savdoda ishlatmang.</div>
      )}

      {sales && (
        <>
          <div className="grid4">
            <Tile label={`Sof tushum, ${days} kun (so'm)`} value={money(sales.totals.net)} spark={sales.days.map((d: any) => nb(d.net))}>
              <Delta cur={nb(sales.totals.net)} prev={nb(sales.previous.net)} days={days} />
              <span className="small muted">Bugun {compactSom(nb(sales.today.net))} · kecha {compactSom(nb(sales.yesterday.net))}</span>
            </Tile>
            <Tile label="Cheklar soni" value={intUz(sales.totals.saleCount)} spark={sales.days.map((d: any) => d.saleCount)}>
              <Delta cur={sales.totals.saleCount} prev={sales.previous.saleCount} days={days} />
              <span className="small muted">Bugun {sales.today.saleCount} ta · qaytarish {sales.totals.refundCount} ta</span>
            </Tile>
            <Tile label="O'rtacha chek (so'm)" value={money(sales.totals.avgCheck)}>
              <Delta cur={sales.totals.avgCheck} prev={sales.previous.avgCheck} days={days} />
              <span className="small muted">Retseptli dorilar ulushi: {pctUz(nb(sales.rx.rxRevenue), nb(sales.rx.revenue))}</span>
            </Tile>
            {profit ? (
              <Tile label="Yalpi foyda (so'm)" value={money(profitTotal)} spark={profit.days.map((d: any) => nb(d.revenue) - nb(d.cost))}>
                <Delta cur={profitTotal} prev={profitPrev} days={days} />
                <span className="small muted">Rentabellik {pctUz(profitTotal, nb(profit.totals.revenue))}</span>
              </Tile>
            ) : (
              <Tile label="Bugungi tushum (so'm)" value={money(sales.today.net)}>
                <span className="small muted">{sales.today.saleCount} ta chek · kecha {compactSom(nb(sales.yesterday.net))}</span>
              </Tile>
            )}
          </div>

          <Panel title="Tushum dinamikasi" sub={profit ? 'Kunlik sof tushum va yalpi foyda, so\'m' : 'Kunlik sof tushum (sotuv − qaytarish), so\'m'}
            right={profit && <Legend items={[{ label: 'Sof tushum', color: 'var(--viz-1)', kind: 'line' }, { label: 'Yalpi foyda', color: 'var(--viz-2)', kind: 'line' }]} />}>
            <TrendChart
              labels={labels}
              format={compactSom}
              tipTitle={dayTitle}
              series={[
                { key: 'net', label: 'Sof tushum', color: 'var(--viz-1)', area: true, values: sales.days.map((d: any) => nb(d.net)) },
                ...(profit ? [{ key: 'profit', label: 'Yalpi foyda', color: 'var(--viz-2)', values: profit.days.map((d: any) => nb(d.revenue) - nb(d.cost)) }] : []),
              ]}
            />
          </Panel>

          <div className="grid2 dash-row">
            <Panel title="Cheklar soni" sub="Kunlik sotuv cheklari">
              <ColumnChart
                labels={labels.map(shortDay)}
                values={sales.days.map((d: any) => d.saleCount)}
                color="var(--viz-1)"
                format={intUz}
                tipTitle={dayTitle}
                tipRows={(i) => {
                  const d = sales.days[i];
                  return (
                    <>
                      <div className="viz-tip-row">Cheklar<b>{d.saleCount}</b></div>
                      <div className="viz-tip-row">Qaytarishlar<b>{d.refundCount}</b></div>
                      <div className="viz-tip-row">O'rtacha chek<b>{d.saleCount ? money(Math.round(nb(d.saleTotal) / d.saleCount)) : '—'}</b></div>
                    </>
                  );
                }}
              />
            </Panel>
            <Panel title="To'lov turlari" sub={`Sof tushum ${compactSom(nb(sales.totals.net))} so'm, naqddan qaytim ayirilgan`}>
              {payments.length ? <SegmentBar parts={payments} format={(v) => `${money(v)} so'm`} /> : <div className="empty">Bu davrda to'lov yo'q.</div>}
            </Panel>
          </div>

          <div className="grid2 dash-row">
            <Panel title="Eng ko'p sotilgan tovarlar"
              right={profit && <div className="segmented sm">{(['revenue', 'profit'] as const).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'revenue' ? 'Tushum' : 'Foyda'}</button>)}</div>}>
              {tab === 'profit' && profit ? (
                <RankBars color="var(--viz-2)" format={compactSom}
                  items={profit.topProducts.map((p: any) => ({ key: p.productId, label: p.name, value: nb(p.revenue) - nb(p.cost), sub: `rentabellik ${pctUz(nb(p.revenue) - nb(p.cost), nb(p.revenue))}` }))} />
              ) : (
                <RankBars color="var(--viz-1)" format={compactSom} empty="Bu davrda savdo yo'q."
                  items={sales.topProducts.map((p: any) => ({ key: p.productId, label: p.name, value: nb(p.revenue), sub: `${formatUnits(p.units, p.packSize, p.unitName)}${p.rx ? ' · retseptli' : ''}` }))} />
              )}
            </Panel>
            <Panel title="Savdo vaqti" sub="Qaysi kun va soatda xaridor ko'p — smena rejasi uchun">
              <Heatmap cells={sales.heat} format={(v) => `${compactSom(v)} so'm`} />
            </Panel>
          </div>

          <div className="grid2 dash-row">
            <Panel title="Kassirlar" sub="Sof tushum bo'yicha">
              <RankBars color="var(--viz-3)" format={compactSom}
                items={sales.cashiers.map((c: any) => ({ key: c.cashierId, label: c.name, value: nb(c.net), sub: `${c.saleCount} ta chek` }))} />
            </Panel>
            <Panel title="Ochiq smenalar" sub="Hozir ishlayotgan kassalar">
              {sales.openShifts.length === 0 ? <div className="empty">Ochiq smena yo'q.</div> : (
                <div className="viz-list">
                  {sales.openShifts.map((sh: any) => (
                    <div key={sh.id} className="row spread">
                      <div><b>{sh.registerName}</b><div className="small muted">{sh.cashierName} · {dateTimeUz(sh.openedAt)} dan</div></div>
                      <div className="num"><b>{money(nb(sh.net))}</b><div className="small muted">{sh.saleCount} ta chek</div></div>
                    </div>
                  ))}
                </div>
              )}
              {sales.totals.offline > 0 && <div className="small muted" style={{ marginTop: 12 }}>Davrda {sales.totals.offline} ta chek kassa oflayn paytida urilgan va keyin yuborilgan.</div>}
            </Panel>
          </div>
        </>
      )}

      <h2 className="dash-section">Ombor</h2>
      <div className="grid4">
        <Tile label="Qoldiq (sotuv narxida, so'm)" value={money(stock.retailValue)} href="#/qoldiq">
          {stock.costValue !== null
            ? <span className="small muted">Kirim narxida {compactSom(nb(stock.costValue))} · ustama {pctUz(nb(stock.retailValue) - nb(stock.costValue), nb(stock.costValue))}</span>
            : <span className="small muted">{stock.products} tovar, {stock.batches} partiya</span>}
        </Tile>
        <Tile label="Muddati o'tgan / 30 kun ichida" value={<>{stock.expiry[0].batches} / {stock.expiry[1].batches}</>} href="#/qoldiq" tone={stock.expiry[0].batches > 0 ? 'danger' : undefined}>
          <span className="small muted">partiya · {compactSom(nb(stock.expiry[0].value) + nb(stock.expiry[1].value))} so'mlik tovar</span>
        </Tile>
        <Tile label="Minimal qoldiqdan past" value={stock.lowStock} href={seeReports ? '#/hisobotlar' : '#/qoldiq'} tone={stock.lowStock > 0 ? 'warn' : undefined}>
          <span className="small muted">{stock.lowStock ? 'buyurtma berish kerak' : 'hammasi yetarli'}{stock.blocked ? ` · ${stock.blocked} partiya bloklangan` : ''}</span>
        </Tile>
        <Tile label="Ochiq ogohlantirishlar" value={data.alerts.open} href="#/ogohlantirishlar" tone={data.alerts.critical > 0 ? 'danger' : undefined}>
          <span className="small muted">{data.alerts.critical} kritik · {data.alerts.warning} ogohlantirish · {data.draftDocuments} qoralama hujjat</span>
        </Tile>
      </div>

      <div className="grid2 dash-row">
        <Panel title="Yaroqlilik muddati bo'yicha qoldiq" sub="Sotuv narxidagi qiymat ulushi">
          <SegmentBar format={(v) => `${compactSom(v)} so'm`}
            parts={stock.expiry.map((e: any) => ({ key: e.bucket, label: EXPIRY[e.bucket]!.label, value: nb(e.value), color: EXPIRY[e.bucket]!.color, note: `${e.batches} partiya${EXPIRY[e.bucket]!.note ? ` · ${EXPIRY[e.bucket]!.note}` : ''}` }))} />
          {stock.expiringSoon.length > 0 && (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="table compact">
                <thead><tr><th>Eng yaqin muddatlar</th><th>Muddat</th><th className="num">Qoldiq</th><th className="num">Qiymat</th></tr></thead>
                <tbody>
                  {stock.expiringSoon.map((b: any) => {
                    const left = Math.round((Date.parse(b.expiryDate) - Date.parse(data.period.to)) / 86_400_000);
                    return (
                      <tr key={b.batchId}>
                        <td>{b.productName}<div className="small muted">seriya {b.series}</div></td>
                        <td style={{ whiteSpace: 'nowrap' }}>{dateUz(b.expiryDate)}<div><span className={`badge ${left < 0 ? 'danger' : left <= 30 ? 'warn' : ''}`}>{left < 0 ? `${-left} kun o'tgan` : `${left} kun qoldi`}</span></div></td>
                        <td className="num">{formatUnits(b.units, b.packSize, b.unitName)}</td>
                        <td className="num">{compactSom(nb(b.value))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title="So'nggi ogohlantirishlar" right={<a href="#/ogohlantirishlar" className="small">Hammasi</a>} flush>
          <AlertTable items={(alerts.data?.items ?? []).filter((a) => !a.resolvedAt).slice(0, 7)} />
        </Panel>
      </div>
      {!sales && <p className="small muted">Savdo ko'rsatkichlari sizning rolingizga ochiq emas.</p>}
    </div>
  );
}

function AlertTable(props: { items: any[]; onResolve?: (id: number) => void }) {
  if (props.items.length === 0) return <div className="empty">Ogohlantirish yo'q.</div>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Vaqt</th><th>Daraja</th><th>Xabar</th>{props.onResolve && <th />}</tr></thead>
        <tbody>
          {props.items.map((a) => (
            <tr key={a.id}>
              <td className="small" style={{ whiteSpace: 'nowrap' }}>{dateTimeUz(a.createdAt)}</td>
              <td><span className={`badge ${SEVERITY[a.severity]?.cls}`}>{SEVERITY[a.severity]?.label}</span></td>
              <td>{a.message}<div className="small muted">{a.kind}</div></td>
              {props.onResolve && <td className="num">{!a.resolvedAt && <button className="btn sm" onClick={() => props.onResolve!(a.id)}>Ko'rib chiqildi</button>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AlertsPage(props: { session: Session }) {
  const { data, reload } = useLoad<{ items: any[] }>('/alerts');
  const [, run] = useAction();
  const canResolve = allowed(props.session, 'stock.move');
  return (
    <div>
      <div className="page-head"><h1>Ogohlantirishlar</h1></div>
      <p className="muted" style={{ marginBottom: 14 }}>Kassadan kelgan cheklardagi nomuvofiqliklar (manfiy qoldiq, ikki marta sotilgan kod, summa farqi), qisqa muddatli kirim va kassa farqlari.</p>
      <div className="card flush">
        <AlertTable items={data?.items ?? []} onResolve={canResolve ? (id) => run(async () => { await api('POST', `/alerts/${id}/resolve`); reload(); }) : undefined} />
      </div>
    </div>
  );
}

export function AuditPage() {
  const { data } = useLoad<{ items: any[] }>('/audit?limit=300');
  return (
    <div>
      <div className="page-head"><h1>Harakatlar jurnali</h1></div>
      <div className="card flush table-wrap">
        <table className="table">
          <thead><tr><th>Vaqt</th><th>Kim</th><th>Amal</th><th>Obyekt</th><th>Tafsilot</th></tr></thead>
          <tbody>
            {(data?.items ?? []).map((a) => (
              <tr key={a.id}>
                <td className="small" style={{ whiteSpace: 'nowrap' }}>{dateTimeUz(a.at)}</td>
                <td>{a.userName ?? a.registerName ?? '—'}</td>
                <td><span className="badge">{a.action}</span></td>
                <td className="small">{a.entity}</td>
                <td className="small muted" style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={JSON.stringify(a.data)}>{JSON.stringify(a.data)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.items.length === 0 && <div className="empty">Yozuv yo'q.</div>}
      </div>
    </div>
  );
}
