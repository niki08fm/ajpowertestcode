import { useState } from 'react';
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
          <div className="sa-list">{done.map((g) => (
            <button key={g.grn_id} type="button" className="sa-row" onClick={() => nav(`/grns/${g.grn_id}`)}>
              <span className="ic ok"><Icon name="check" size={16} /></span>
              <span className="t"><b>{g.supplier_name}</b><small>{`${g.doc_no} · ${g.po_no}${g.supplier_dc ? ` · ${g.supplier_dc}` : ''}`}</small></span>
              <span className="when">{D(g.receipt_date)}</span>
            </button>
          ))}</div>
        )
      )}
    </div>
  );
}
