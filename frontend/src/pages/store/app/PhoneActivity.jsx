import { useState } from 'react';
import { useApi, Loading, ErrorNote } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { useStoreQs } from '../common';
import PhoneFilter from './PhoneFilter';
import TrackSheet, { sayStep } from './Track';
import '../../../storeDash.css';
import '../../../storeApp.css';

/*
 * Who did what in the store (19 Dec 2026): receipts, dispatches, damage
 * and audits from the activity log, by day, newest first; filtered by kind
 * or by person; a row opens that document's history.
 */
export const KIND_IC = { Receive: ['download', 'rcv'], Dispatch: ['truck', 'pack'], Damage: ['alert', 'dmg'], Audit: ['check', 'aud'] };
const tm = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const dayKey = (iso) => new Date(iso).toDateString();
const dayLabel = (iso) => {
  const d = new Date(iso); const t = new Date();
  return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === new Date(t.getTime() - 864e5).toDateString() ? 'Yesterday'
    : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
};

export function ActivityRows({ rows, onOpen }) {
  return (
    <div className="sa-list">{rows.map((x, k) => {
      const [ic, cl] = KIND_IC[x.kind] || ['history', ''];
      return (
        <button key={`${x.type}${x.id}${k}`} type="button" className="sa-act" onClick={() => onOpen(x)}>
          <span className={`ic ${cl}`}><Icon name={ic} size={16} /></span>
          <span className="t"><b>{sayStep(x.action)}<span className="dn">{` · ${x.docNo}`}</span></b>
            <small>{`${x.by}${x.detail ? ` · ${x.detail}` : ''}`}</small></span>
          <span className="when">{tm(x.at)}</span>
        </button>
      );
    })}</div>
  );
}

export default function PhoneActivity() {
  const qs = useStoreQs();
  const [days, setDays] = useState(7);
  const r = useApi(`/storeops/activity?${qs}&days=${days}`, [qs, days]);
  const [find, setFind] = useState('');
  const [flt, setFlt] = useState('all'); // all | kind:<k> | by:<id>
  const [open, setOpen] = useState(null);
  if (r.error) return <div className="sa"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <div className="sa"><Loading what="the store's activity" /></div>;
  const all = r.data.rows;
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = all.filter((x) => (flt.startsWith('kind:') ? x.kind === flt.slice(5) : flt.startsWith('by:') ? String(x.byId) === flt.slice(3) : true))
    .filter((x) => !words.length || words.every((w) => `${x.docNo} ${x.action} ${x.by} ${x.detail}`.toLowerCase().includes(w)));
  const groups = [];
  for (const x of rows) { const k = dayKey(x.at); if (!groups.length || groups[groups.length - 1][0] !== k) groups.push([k, [x]]); else groups[groups.length - 1][1].push(x); }
  return (
    <div className="sa">
      <header className="sa-hello"><small>{r.data.store?.name}</small><h1>Store activity</h1><span>{`Last ${days} days · who did what`}</span></header>
      <PhoneFilter find={find} setFind={setFind} ph="Search document, action or person" value={flt} onChange={setFlt} title="Show"
        options={[{ k: 'all', label: 'Everything', n: all.length },
          ...['Receive', 'Dispatch', 'Damage', 'Audit'].map((k) => ({ k: `kind:${k}`, label: k, n: all.filter((x) => x.kind === k).length })),
          ...(r.data.people || []).map((p) => ({ k: `by:${p.id}`, label: `By ${p.name}`, n: all.filter((x) => x.byId === p.id).length }))]} />
      {!groups.length ? <div className="sa-empty">{words.length || flt !== 'all' ? 'Nothing matches.' : 'Nothing done at this store in these days.'}</div>
        : groups.map(([k, xs]) => (
          <section key={k}>
            <h4 className="sa-day"><b>{dayLabel(xs[0].at)}</b><span>{`${xs.length} ${xs.length === 1 ? 'step' : 'steps'}`}</span></h4>
            <ActivityRows rows={xs} onOpen={setOpen} />
          </section>
        ))}
      {days < 30 ? <button type="button" className="sk-ibtn sa-more" onClick={() => setDays(30)}>Show the last 30 days</button> : null}
      {open ? <TrackSheet type={open.type} id={open.id} title={open.docNo} sub={open.kind} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
