import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D, inr } from '../../lib/fmt';

/**
 * Documents (15 Nov 2026): every PRN, purchase order, goods receipt and
 * challan in one place, for Management and the GM. Pick the kind, then what
 * you want of it — still to receive, or received — and search. A row opens
 * the document itself.
 */
const WHO = { PRN: 'Site', PO: 'Supplier', GRN: 'Supplier', DC: 'Sent to' };
const HINT = {
  PRN: 'What the sites asked for. To deliver: approved, and not all of it at the site yet.',
  PO: 'What was ordered from suppliers. To receive: approved, and not all of it has come.',
  GRN: 'To receive: orders with something still to come. Received: every goods receipt, with what came on it.',
  DC: 'What the store sent to the sites. Received short: the site signed for less than was sent.',
};

export default function Documents() {
  const nav = useNavigate();
  const { branchId } = useApp();
  const [sp, setSp] = useSearchParams();
  const kind = ['PRN', 'PO', 'GRN', 'DC'].includes(sp.get('kind')) ? sp.get('kind') : 'PRN';
  const r = useApi(`/mgmt/documents?kind=${kind}${branchId ? `&branchId=${branchId}` : ''}`, [kind, branchId]);
  const head = <PageHead title="Documents" sub="Every PRN, purchase order, goods receipt and challan. Choose what to see, search, and open any one." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the documents" /></div></>;

  const d = r.data;
  const tab = d.tabs.some((t) => t.k === sp.get('show')) ? sp.get('show') : d.tabs[0].k;
  const go = (o) => setSp({ kind, show: tab, ...o }, { replace: true });
  const rows = d.rows.filter((x) => x.k === tab).map((x) => ({
    ...x, _key: x.id, dateS: D(x.date, true), _s_dateS: x.date, valueS: x.value == null ? '—' : inr(x.value), _s_valueS: x.value || 0,
    onClick: () => nav(x.go),
  }));
  const money = kind === 'PO' || (kind === 'GRN' && tab === 'done');
  const label = d.tabs.find((t) => t.k === tab)?.label || '';

  return (
    <>
      {head}
      <div className="page-body">
        <div className="doc-kinds" role="tablist" aria-label="Kind of document">
          {d.kinds.map((k) => (
            <button key={k.k} type="button" role="tab" aria-selected={k.k === kind} className={k.k === kind ? 'on' : ''} onClick={() => setSp({ kind: k.k }, { replace: true })}>
              <b>{k.label}</b>
              <small>{k.open ? `${k.open} open` : 'nothing open'}<span>{` · ${k.all} in all`}</span></small>
            </button>
          ))}
        </div>
        <Card flush>
          <div className="doc-tabs" role="tablist" aria-label="What to show">
            {d.tabs.map((t) => (
              <button key={t.k} type="button" role="tab" aria-selected={t.k === tab} className={t.k === tab ? 'on' : ''} onClick={() => go({ show: t.k })}>
                {t.label}<span className="n">{t.n}</span>
              </button>
            ))}
            <span className="doc-hint">{HINT[kind]}</span>
          </div>
          <DataTable key={`${kind}:${tab}`} tools minw={860} rows={rows}
            empty={`Nothing under “${label}”.`}
            cols={[
              { k: 'doc', label: 'Number', kind: 'code' },
              { k: 'dateS', label: kind === 'GRN' && tab === 'open' ? 'Due' : 'Date' },
              { k: 'who', label: WHO[kind], sub: 'whoSub' },
              { k: 'what', label: 'What', sub: 'whatSub' },
              ...(rows.some((x) => x.prog) ? [{ k: 'prog', label: 'Progress', kind: 'bar' }] : []),
              ...(money ? [{ k: 'valueS', label: 'Value', al: 'r' }] : []),
              { k: 'st', label: 'State', kind: 'tag' },
            ]} />
        </Card>
      </div>
    </>
  );
}
