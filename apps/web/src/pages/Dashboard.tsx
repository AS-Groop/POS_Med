import { dateTimeUz, money, useAction } from '@pos-med/ui';
import { type Session, allowed, api, useLoad } from '../api.ts';

const SEVERITY: Record<string, { cls: string; label: string }> = {
  critical: { cls: 'danger', label: 'Kritik' },
  warning: { cls: 'warn', label: 'Ogohlantirish' },
  info: { cls: 'info', label: 'Ma\'lumot' },
};

export function Dashboard(props: { session: Session }) {
  const { data, error } = useLoad<any>('/dashboard');
  const alerts = useLoad<{ items: any[] }>('/alerts');
  if (error) return <div className="alert danger">{error}</div>;
  if (!data) return <div className="empty">Yuklanmoqda…</div>;
  return (
    <div className="stack">
      <div className="page-head"><h1>Bosh sahifa</h1><span className="muted">{props.session.org.name}</span></div>
      {data.today.nonFiscal > 0 && (
        <div className="alert warn">Bugun {data.today.nonFiscal} ta chek sinov rejimida urilgan. Ular fiskal chek emas: fiskal modul ulanmaguncha kassani haqiqiy savdoda ishlatmang.</div>
      )}
      <div className="grid4">
        <div className="card stat"><span className="label">Bugungi tushum (so'm)</span><span className="value">{money(data.today.total)}</span><span className="small muted">{data.today.sales} ta chek</span></div>
        <div className="card stat"><span className="label">Qoldiq (sotuv narxida, so'm)</span><span className="value">{money(data.stock.value)}</span></div>
        <div className="card stat"><span className="label">Muddati o'tgan / 30 kun / 90 kun</span><span className="value">{data.stock.expired} / {data.stock.expiring30} / {data.stock.expiring90}</span><a className="small" href="#/qoldiq">Partiyalarni ko'rish</a></div>
        <div className="card stat"><span className="label">Ochiq ogohlantirishlar</span><span className="value">{data.alerts.open}</span><span className="small muted">{data.alerts.critical} tasi kritik · {data.draftDocuments} ta qoralama hujjat</span></div>
      </div>
      <div className="card flush">
        <div className="row spread" style={{ padding: '12px 16px' }}><h2>So'nggi ogohlantirishlar</h2><a href="#/ogohlantirishlar">Hammasi</a></div>
        <AlertTable items={(alerts.data?.items ?? []).slice(0, 8)} />
      </div>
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
