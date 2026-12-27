import { useApi, Loading, ErrorNote } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import '../../../storeApp.css';

/*
 * Where a document stands, step by step, from the activity log (19 Dec 2026):
 * who did each step and when, oldest first. Steps of the documents it hangs
 * on (the PRNs on a challan, the order behind a receipt) show lighter, with
 * their number.
 */
export const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso); const t = new Date();
  const day = d.toDateString() === t.toDateString() ? 'Today'
    : d.toDateString() === new Date(t.getTime() - 864e5).toDateString() ? 'Yesterday'
      : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${day} · ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
};

/** Older log entries name a step in capitals (GM_APPROVED); say it in words. */
const SAY = { GM_APPROVED: 'Approved by the GM', PM_APPROVED: 'Approved by the project manager', APPROVED: 'Approved', REJECTED: 'Rejected', RETURNED: 'Sent back', SUBMITTED: 'Submitted', CANCELLED: 'Cancelled', CLOSED: 'Closed' };
export const sayStep = (a) => (/^[A-Z_]+$/.test(a || '') ? (SAY[a] || `${a[0]}${a.slice(1).toLowerCase().replace(/_/g, ' ')}`) : a);

export function Timeline({ type, id }) {
  const r = useApi(`/storeops/timeline/${type}/${id}`, [type, id]);
  if (r.error) return <ErrorNote error={r.error} onRetry={r.reload} />;
  if (!r.data) return <Loading what="the history" />;
  const ev = r.data.events || [];
  if (!ev.length) return <div className="sa-empty">Nothing recorded yet.</div>;
  return (
    <ol className="sa-tl">{ev.map((e, k) => (
      <li key={k} className={`${e.own ? 'own' : 'link'}${k === ev.length - 1 ? ' last' : ''}`}>
        <i aria-hidden="true" />
        <div className="b">
          <b>{sayStep(e.action)}{!e.own ? <span className="dn">{` · ${e.docNo}`}</span> : null}</b>
          {e.detail ? <span className="dt">{e.detail}</span> : null}
          <small>{`${when(e.at)} · ${e.by}`}</small>
        </div>
      </li>
    ))}</ol>
  );
}

export default function TrackSheet({ type, id, title, sub, onClose, children }) {
  return (
    <div className="sa-sheet-bg" role="presentation" onClick={onClose}>
      <section className="sa-sheet" role="dialog" aria-modal="true" aria-label={`History of ${title}`} onClick={(e) => e.stopPropagation()}>
        <span className="grip" aria-hidden="true" />
        <header className="sh-hd">
          <span className="ic trk"><Icon name="history" size={18} /></span>
          <span className="t"><b>{title}</b>{sub ? <small>{sub}</small> : null}</span>
          <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
        </header>
        {children}
        <h4 className="sh-h">History</h4>
        <Timeline type={type} id={id} />
      </section>
    </div>
  );
}
