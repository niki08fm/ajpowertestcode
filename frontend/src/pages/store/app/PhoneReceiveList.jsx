import { useState } from 'react';
import GrnSheet, { timeOf } from './GrnSheet';
import PhoneFilter from './PhoneFilter';
import TrackSheet from './Track';
import { useNavigate } from 'react-router-dom';
import { useApi, Loading, ErrorNote } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { useStoreQs } from '../common';
import { D, todayIso, days } from '../../../lib/fmt';
import '../../../storeDash.css';
import '../../../storeApp.css';

/*
 * Receive, on the store's phone: orders waiting as cards (soonest due
 * first), and what has been received. A card opens the two-step receiving.
 */
const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export default function PhoneReceiveList() {
  const nav = useNavigate();
  const qs = useStoreQs();
  const r = useApi(`/store/desk?${qs}`, [qs]);
  const home = useApi(`/storeops/home?${qs}`, [qs]);
  const store = r.data?.store;
  const got = useApi(store ? `/grns?siteId=${store.id}&status=CONFIRMED` : null, [store?.id]);
  const [find, setFind] = useState('');
  const [open, setOpen] = useState(null);
  const [flt, setFlt] = useState('all'); // all | late | today | part
  const [trk, setTrk] = useState(null);
  if (r.error) return <div className="sa"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <div className="sa"><Loading what="the orders" /></div>;
  const t = todayIso();
  const still = new Map((home.data?.inbound || []).map((o) => [o.poId, o.still || []]));
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (s) => !words.length || words.every((w) => s.toLowerCase().includes(w));
  const stat = (x) => {
    const u = x.expected_date ? days(t, x.expected_date) : null;
    return u == null ? { k: 'none', label: 'No due date' } : u < 0 ? { k: 'late', label: `${-u} ${-u === 1 ? 'day' : 'days'} late` }
      : u === 0 ? { k: 'today', label: 'Due today' } : u === 1 ? { k: 'soon', label: 'Due tomorrow' } : { k: 'soon', label: `Due ${D(x.expected_date)}` };
  };
  const pcOf = (x) => { const o = Number(x.ordered_qty) || 0; const rc = Number(x.received_qty) || 0; return o ? (rc >= o - 0.0005 ? 100 : Math.min(99, Math.floor((rc / o) * 100))) : 0; };
  const lastIn = new Map();
  for (const g of (got.data?.rows || [])) { const d = String(g.receipt_date || '').slice(0, 10); if (!lastIn.has(g.po_id) || d > lastIn.get(g.po_id)) lastIn.set(g.po_id, d); }
  const dueAll = (r.data.toReceive || []).filter((x) => x.deliver_to_id === store?.id)
    .sort((a, b) => String(a.expected_date || '9').localeCompare(String(b.expected_date || '9')));
  const due = dueAll
    .filter((x) => (flt === 'late' ? stat(x).k === 'late' : flt === 'today' ? stat(x).k === 'today' : flt === 'part' ? Number(x.received_qty) > 0.0005 : true))
    .filter((x) => hit(`${x.supplier_name} ${x.doc_no} ${(still.get(x.po_id) || []).join(' ')}`));
  const gotAll = got.data?.rows || [];
  const done = gotAll.filter((g) => hit(`${g.supplier_name} ${g.doc_no} ${g.po_no} ${g.supplier_dc || ''}`));

  return (
    <div className="sa">
      <PhoneFilter find={find} setFind={setFind} ph="Search supplier, order or item" value={flt} onChange={setFlt} title="Show orders"
        options={[{ k: 'all', label: 'All', n: dueAll.length + gotAll.length }, { k: 'late', label: 'Late', n: dueAll.filter((x) => stat(x).k === 'late').length, tone: 'bad' },
          { k: 'today', label: 'Due today', n: dueAll.filter((x) => stat(x).k === 'today').length, tone: 'warn' },
          { k: 'part', label: 'Part received', n: dueAll.filter((x) => Number(x.received_qty) > 0.0005).length },
          { k: 'got', label: 'Received', n: gotAll.length, tone: 'ok' }]} />

      {flt !== 'got' ? (
        <>
          {flt === 'all' ? <h4 className="sa-day"><b>To receive</b><span>{`${due.length} ${due.length === 1 ? 'order' : 'orders'}`}</span></h4> : null}
          {!due.length ? <div className="sa-empty">{words.length || flt !== 'all' ? 'Nothing matches.' : 'Nothing to receive at this store.'}</div> : (
            <div className="sa-cards">{due.map((x) => {
              const s2 = stat(x); const part = Number(x.received_qty) > 0.0005; const st = still.get(x.po_id) || [];
              const last = lastIn.get(x.po_id);
              return (
                <article key={x.po_id} className={`sa-order ${s2.k}`}>
                  <header><span className={`stt ${s2.k}`}><i />{s2.label}</span>
                    <button type="button" className="trkbtn" onClick={() => setTrk({ id: x.po_id, title: x.doc_no, sub: x.supplier_name })}><Icon name="history" size={14} />{x.doc_no}</button></header>
                  <b className="sup">{x.supplier_name}</b>
                  <span className="left">{st.length ? `${st.length} ${st.length === 1 ? 'item' : 'items'} still to come` : 'Still to come'}{part ? ` · ${pcOf(x)}% received` : ''}</span>
                  <ol className="trk" aria-label="Where this order stands">
                    <li className="d"><i /><b>Ordered</b><small>{D(x.po_date)}</small></li>
                    <li className={part ? 'd' : ''}><i /><b>Part in</b><small>{part ? (last ? D(last) : 'yes') : '—'}</small></li>
                    <li><i /><b>Received</b><small>{s2.k === 'late' ? 'late' : x.expected_date ? `due ${D(x.expected_date)}` : '—'}</small></li>
                  </ol>
                  <button type="button" className="go" onClick={() => nav(`/grns/receive/${x.po_id}?at=${store.id}`)}>
                    <Icon name="download" size={17} />Receive delivery<Icon name="arrowRight" size={16} /></button>
                </article>
              );
            })}</div>
          )}
        </>
      ) : null}

      {flt === 'all' || flt === 'got' ? (
        !got.data ? <Loading what="what was received" /> : !done.length ? (flt === 'got' ? <div className="sa-empty">{words.length ? 'Nothing matches.' : 'Nothing received here yet.'}</div> : null) : (
          <>
            {flt === 'all' ? <h4 className="sa-day sa-sep"><b>Received</b><span>{`${done.length} ${done.length === 1 ? 'delivery' : 'deliveries'}`}</span></h4> : null}
          <div className="sa-feed">{byDay(done).map(([day, rows]) => (
            <section key={day}>
              <h4 className="sa-day"><b>{dayLabel(day, t)}</b><span>{`${rows.length} ${rows.length === 1 ? 'delivery' : 'deliveries'}`}</span></h4>
              <div className="sa-list">{rows.map((g) => (
                <button key={g.grn_id} type="button" className="sa-grn" onClick={() => setOpen(g.grn_id)}>
                  <span className="ic ok"><Icon name="check" size={16} /></span>
                  <span className="t">
                    <b>{g.supplier_name}</b>
                    <small>{`${g.doc_no} · ${g.line_count || '—'} ${Number(g.line_count) === 1 ? 'item' : 'items'}`}</small>
                    <span className="tags">
                      {g.supplier_dc ? <span className="tag dc">{g.supplier_dc}</span> : <span className="tag miss">No challan no.</span>}
                      {Number(g.days_late) > 0 ? <span className="tag late">{`${g.days_late}d late`}</span> : null}
                    </span>
                  </span>
                  <span className="when">{timeOf(g.created_at)}<small>{String(g.received_by_name || '').split(' ')[0]}</small></span>
                </button>
              ))}</div>
            </section>
          ))}</div>
          </>
        )
      ) : null}
      {trk ? <TrackSheet type="po" id={trk.id} title={trk.title} sub={trk.sub} onClose={() => setTrk(null)} /> : null}
      {open ? <GrnSheet id={open} onClose={() => setOpen(null)} onChanged={got.reload} /> : null}
    </div>
  );
}

/** Goods receipts by the day they came in, newest day first. */
function byDay(rows) {
  const m = new Map();
  for (const g of rows) { const d = String(g.receipt_date || '').slice(0, 10); if (!m.has(d)) m.set(d, []); m.get(d).push(g); }
  return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]))
    .map(([d, rs]) => [d, rs.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))]);
}
const dayLabel = (d, t) => {
  const n = days(d, t);
  return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
};
