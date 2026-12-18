import { useState } from 'react';
import GrnSheet, { timeOf } from './GrnSheet';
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
  const [tab, setTab] = useState('due');
  const [find, setFind] = useState('');
  const [open, setOpen] = useState(null);
  if (r.error) return <div className="sa"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <div className="sa"><Loading what="the orders" /></div>;
  const t = todayIso();
  const still = new Map((home.data?.inbound || []).map((o) => [o.poId, o.still || []]));
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (s) => !words.length || words.every((w) => s.toLowerCase().includes(w));
  const due = (r.data.toReceive || []).filter((x) => x.deliver_to_id === store?.id)
    .sort((a, b) => String(a.expected_date || '9').localeCompare(String(b.expected_date || '9')))
    .filter((x) => hit(`${x.supplier_name} ${x.doc_no} ${(still.get(x.po_id) || []).join(' ')}`));
  const done = (got.data?.rows || []).filter((g) => hit(`${g.supplier_name} ${g.doc_no} ${g.po_no} ${g.supplier_dc || ''}`));

  return (
    <div className="sa">
      <div className="sa-seg" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'due' ? 'true' : 'false'} className={tab === 'due' ? 'on' : ''} onClick={() => setTab('due')}>To receive <b>{(r.data.toReceive || []).filter((x) => x.deliver_to_id === store?.id).length}</b></button>
        <button type="button" role="tab" aria-selected={tab === 'got' ? 'true' : 'false'} className={tab === 'got' ? 'on' : ''} onClick={() => setTab('got')}>Received <b>{(got.data?.rows || []).length}</b></button>
      </div>
      <label className="pk-search sa-search"><Icon name="search" size={16} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search supplier, order or item" aria-label="Search" /></label>

      {tab === 'due' ? (
        !due.length ? <div className="sa-empty">{words.length ? 'Nothing matches.' : 'Nothing to receive at this store.'}</div> : (
          <div className="sa-cards">{due.map((x) => {
            const ord = Number(x.ordered_qty) || 0; const rc = Number(x.received_qty) || 0;
            const pc = ord ? (rc >= ord - 0.0005 ? 100 : Math.min(99, Math.floor((rc / ord) * 100))) : 0;
            const u = x.expected_date ? days(t, x.expected_date) : null; const st = still.get(x.po_id) || [];
            return (
              <button key={x.po_id} type="button" className="sa-card" onClick={() => nav(`/grns/receive/${x.po_id}?at=${store.id}`)}>
                <span className="hd"><span className="av">{initials(x.supplier_name)}</span>
                  <span className="t"><b>{x.supplier_name}</b><small>{`${x.doc_no} · ordered ${D(x.po_date)}`}</small></span>
                  {u == null ? <span className="pill">No date</span> : u < 0 ? <span className="pill bad">{`${-u}d late`}</span> : u === 0 ? <span className="pill warn">Today</span> : <span className="pill">{D(x.expected_date)}</span>}
                </span>
                {st.length ? <span className="still">{`${st.length} ${st.length === 1 ? 'item' : 'items'} to come · ${st[0]}${st.length > 1 ? '…' : ''}`}</span> : null}
                <span className="prog"><span className="sd-bar"><i style={{ width: `${pc}%` }} className={pc < 100 ? 'part' : ''} /></span><small>{pc ? `${pc}% in` : 'Nothing in yet'}</small>
                  <span className="go">Receive<Icon name="arrowRight" size={14} /></span></span>
              </button>
            );
          })}</div>
        )
      ) : (
        !got.data ? <Loading what="what was received" /> : !done.length ? <div className="sa-empty">{words.length ? 'Nothing matches.' : 'Nothing received here yet.'}</div> : (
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
        )
      )}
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
