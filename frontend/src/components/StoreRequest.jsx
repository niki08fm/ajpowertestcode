import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qty, plural, canWrite, dmy } from '../api';
import { Modal, Loading, ErrorNote, useApi, useToast } from './ui';
import { groupStoreDemand, planStoreRequest } from './storeRequestModel';

const statusOf = (r) => r.status === 'DRAFT' ? 'Draft'
  : r.status === 'RETURNED' ? 'Returned for correction'
  : r.status === 'SUBMITTED' ? 'Awaiting approval'
  : Number(r.outstanding_qty) <= 0.0005 ? 'Received'
  : Number(r.received_qty) > 0 ? 'Part received' : 'Awaiting receipt';

const ageOf = (r) => Number(r.days_since_raised) === 0 ? 'Raised today'
  : Number(r.days_since_raised) === 1 ? 'Raised yesterday'
  : `Raised ${r.days_since_raised} days ago`;

export default function StoreRequest({ indentIds, onClose, onDone }) {
  const toast = useToast();
  const query = indentIds.join(',');
  const { data, error, loading, reload } = useApi(`/procurement/decide?indentIds=${query}&show=OPEN`, [query]);
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const scoped = useMemo(() => ({ ...data,
    rows: (data?.rows || []).filter((r) => indentIds.includes(r.indent_id)),
  }), [data, query]);
  const groups = useMemo(() => groupStoreDemand(scoped), [scoped]);
  const plan = planStoreRequest(groups, values);
  const hasStock = groups.some((g) => Number(g.stock.free) > 0.0005);
  const hasRefills = groups.some((g) => g.stock.refills.length > 0);
  const store = data?.stock?.[scoped.rows[0]?.branch_id]?.store;
  const blocked = busy || loading;
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/procurement/instructions', { lines: plan.lines });
      onDone();
      toast('Store request sent. Select the remaining PRNs and click Raise purchase order to buy the balance.', 'ok');
    } catch (e) {
      toast(e.message, 'bad'); reload();
    } finally { setBusy(false); }
  };

  return <Modal wide title="Request Store"
    sub={`${plural(indentIds.length, 'selected PRN')}${store ? ` · ${store.name}` : ''}`}
    onClose={() => { if (!busy) onClose(); }}
    footer={<>
      <button className="btn" disabled={busy} onClick={onClose}>Close</button>
      {hasStock && canWrite('/procurement/instructions') && <button className="btn pri"
        disabled={blocked || !!error || !!plan.error || !plan.lines.length} onClick={save}>
        {busy ? 'Sending…' : 'Send request to Store'}
      </button>}
    </>}>
    {error && <ErrorNote error={error} onRetry={reload} />}
    {loading && !data ? <Loading what="store stock" /> : data && <>
      {!groups.length ? <div className="store-request-empty"><b>Nothing remaining to request</b><p>The selected PRNs are already allocated to Store or purchase orders.</p></div> : <>
        {!hasStock && <div className="store-request-notice">
          <b>{store ? 'No stock available to request' : 'No central store configured'}</b>
          <p>{hasRefills ? 'Refill orders and their status are listed below. Stock is available only after receipt. Close this window and use Raise purchase order on Pending PRNs to buy the balance.'
            : 'There are no refill orders for these items. Close this window and use Raise purchase order on Pending PRNs.'}</p>
        </div>}
        {hasStock && <div className="store-request-intro">Enter how much to get from Store. The rest stays on your buy list.</div>}
        <div className="tw"><table className="store-request-table">
          <thead><tr><th>Item / PRNs</th><th className="rt">To buy</th><th className="rt">Available now</th>
            {hasRefills && <><th>Refills</th><th className="rt">Available after refill</th></>}
            {hasStock && <th className="rt">Request</th>}<th className="rt">Left to buy</th></tr></thead>
          <tbody>{groups.map((g) => {
            const free = Number(g.stock.free);
            const max = Math.min(free, g.need);
            const entered = Number(values[g.key] || 0);
            const refills = g.stock.refills;
            return <tr key={g.key}>
              <td><b>{g.name}</b><small>{g.code} · {g.uom}</small>
                <details className="store-request-prns"><summary>{plural(g.rows.length, 'PRN')}</summary>
                  {g.rows.map((r) => <small key={r.indent_id}>{r.doc_no} · {r.site_name} · {qty(r.to_decide_qty)} {g.uom}</small>)}
                </details></td>
              <td className="rt mono">{qty(g.need)}</td>
              <td className="rt mono">{free > 0 ? <b>{qty(free)}</b> : <span className="store-request-muted">Out of stock</span>}
                {Number(g.stock.held) > 0 && <small>{qty(g.stock.shelf)} on shelf · {qty(g.stock.held)} reserved</small>}</td>
              {hasRefills && <><td>{refills.length ? <div className="store-request-refills">
                {refills.map((r) => <div key={r.po_line_id} className="store-request-refill">
                  <Link to={`/purchase-orders/${r.po_id}`}>{r.doc_no}</Link> · <b>{statusOf(r)}</b>
                  <small>{ageOf(r)} · {dmy(r.raised_at)} · {r.supplier_name}</small>
                  <small>{qty(r.ordered_qty)} {g.uom} ordered · {qty(r.received_qty)} received · {qty(r.outstanding_qty)} pending</small>
                  {Number(r.allocated_qty) > 0 && <small>{qty(r.allocated_qty)} {g.uom} committed to PRNs</small>}
                </div>)}
              </div> : <span className="store-request-muted">No refill orders</span>}</td>
                <td className="rt mono">{g.stock.incoming > 0 ? <><b>{qty(g.stock.freeAfterReceipt)}</b><small>{qty(g.stock.afterReceipt)} on shelf after receipt</small></> : '—'}</td></>}
              {hasStock && <td className="rt">{max > 0 ? <div className="store-request-input">
                <input className="inp rt" type="number" min="0" max={max} step="0.001" placeholder="0"
                  disabled={blocked} aria-label={`Request ${g.name} from Store`} value={values[g.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [g.key]: e.target.value }))} />
                <button className="btn sm ghost" disabled={blocked} onClick={() => setValues((v) => ({ ...v, [g.key]: String(max) }))}>Max</button>
              </div> : <span className="store-request-muted">Unavailable</span>}</td>}
              <td className="rt mono"><b>{qty(Math.max(g.need - (Number.isFinite(entered) ? entered : 0), 0))}</b></td>
            </tr>;
          })}</tbody>
        </table></div>
        {plan.error && <div className="store-request-notice error" role="alert">{plan.error}</div>}
        <div className="store-request-footnote">{hasRefills && <>After-refill availability includes approved orders only, less existing commitments. Incoming stock can be requested after receipt.<br /></>}
          Requests shared across PRNs are allocated to those needed soonest first.</div>
      </>}
    </>}
  </Modal>;
}
