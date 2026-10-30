import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Card, Empty, Tag, Avatar } from '../../components/proto';
import { Icon } from '../../components/icons';
import { D, M, inr, num } from '../../lib/fmt';
import { plural, clean, q, WhereSheet } from './common';

const partLabel = (pt) => (pt.sr ? `${pt.sr} · central store` : `${pt.prn} · ${pt.site}`);

/**
 * Cart (design/prototype: SCR.Cart). What you decided to buy, item by
 * item, across PRNs and store requests. Pick what to order and compare
 * quotes.
 */
export default function Cart() {
  const nav = useNavigate();
  const toast = useToast();
  const { branchId } = useApp();
  const r = useApi(`/procure/cart${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const [off, setOff] = useState({});
  const [open, setOpen] = useState({});
  const [ed, setEd] = useState({});
  const [where, setWhere] = useState(null);
  const [busy, setBusy] = useState(false);
  const head = <PageHead title="Cart" sub="What you decided to buy, item by item, across PRNs and store requests. Pick what to order and compare quotes." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the cart" /></div></>;
  const { groups, reqs } = r.data;
  const many = r.data.branches > 1;
  const act = async (fn) => {
    setBusy(true);
    try { const out = await fn(); if (out?.message) toast(out.message, 'ok'); r.reload(); return true; } catch (e) { toast(e.message, 'bad'); return false; } finally { setBusy(false); }
  };
  const setPart = (g, pt, v) => act(() => api.put('/procure/cart/part', { ...(pt.indentId ? { indentId: pt.indentId } : { srLineId: pt.srLineId }), itemId: g.itemId, qty: Number(v) || 0 }));
  const rows = groups.map((g) => ({ g, lk: g.locked, avail: g.avail, by: g.lockedBy }))
    .sort((a, b) => (b.avail > 0) - (a.avail > 0) || ((a.g.parts[0]?.need || '9') < (b.g.parts[0]?.need || '9') ? -1 : 1));
  const orderable = rows.filter((x) => x.avail > 0.0005);
  const sel = orderable.filter((x) => !off[x.g.key]);
  const est = sel.reduce((a, x) => a + x.avail * x.g.last, 0);
  const prnSet = new Set(); const srSet = new Set();
  sel.forEach((x) => x.g.parts.forEach((pt) => (pt.indentId ? prnSet.add(pt.indentId) : srSet.add(pt.srId))));
  const nPrn = prnSet.size; const nSr = srSet.size;
  const branches = new Set(sel.map((x) => x.g.branchId));
  const item = (x) => {
    const g = x.g; const k = g.key; const isOff = !!off[k]; const isOpen = !!open[k]; const fr = Math.max(0, g.free);
    const prnParts = g.parts.filter((pt) => pt.indentId);
    return (
      <article key={k} className={`ct-item${x.avail > 0.0005 && isOff ? ' off' : ''}${x.avail < 0.0005 ? ' locked' : ''}`}>
        {x.avail > 0.0005
          ? <label className="ct-check"><input type="checkbox" checked={!isOff} aria-label={`Order ${g.name}`} onChange={() => setOff({ ...off, [k]: !isOff })} /></label>
          : <span className="ct-check lockic" title="In an order request"><Icon name="clock" size={18} /></span>}
        <Avatar code={g.code} size={46} />
        <div className="ct-main">
          <div className="ct-h"><b>{g.name}</b><small className="muted">{`${g.code} · ${g.uom}${g.make ? ` · ${g.make}` : ''}${g.last ? ` · last paid ${inr(g.last)}/${g.uom}` : ''}${many ? ` · ${g.branch}` : ''}`}</small></div>
          <div className="ct-for">{g.parts.map((pt) => <span key={(pt.prn || pt.sr) + (pt.indentId || pt.srLineId)} className={`ct-pt${pt.sr ? ' sr' : ''}`} title={pt.forWhom || ''}><b>{num(pt.qty)}</b>{` for ${partLabel(pt)}`}</span>)}</div>
          {x.lk > 0.0005 ? <div className="ct-lock"><Icon name="clock" size={14} />{`${q(x.lk, g.uom)} is in ${x.by.map((c) => c.docNo).join(', ')} — ${x.by[0]?.stage[0] || ''}.${x.avail > 0.0005 ? ` The other ${q(x.avail, g.uom)} can be ordered now.` : ''}`}</div> : null}
          {fr > 0.0005 && prnParts.length && !x.lk ? (
            <div className="ct-hint">{`${q(fr, g.uom)} is free in the store now. `}<button type="button" className="btn link" disabled={busy} onClick={() => act(() => api.post('/procure/cart/to-store', { indentId: prnParts[0].indentId, itemId: g.itemId }))}>{`Send from the store instead for ${prnParts[0].prn}`}</button></div>
          ) : null}
          <div className="ct-acts">
            {!x.lk ? (
              <>
                <button type="button" className="btn link" aria-expanded={isOpen ? 'true' : 'false'} onClick={() => setOpen({ ...open, [k]: !isOpen })}>{isOpen ? 'Done changing' : 'Change quantities'}</button>
                <button type="button" className="btn link bad-t" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try {
                    for (const pt of g.parts) await api.put('/procure/cart/part', { ...(pt.indentId ? { indentId: pt.indentId } : { srLineId: pt.srLineId }), itemId: g.itemId, qty: 0 });
                    toast(`${g.name} taken out of the cart. Each PRN is back with you to decide.`, 'ok');
                  } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); r.reload(); }
                }}>Remove</button>
              </>
            ) : null}
            <button type="button" className="btn link" onClick={() => setWhere(g.itemId)}>Where it lies</button>
          </div>
          {isOpen ? (
            <div className="ct-parts">{g.parts.map((pt) => {
              const pk = `${pt.indentId || 's'}:${pt.srLineId || ''}`; const v = ed[`${k}|${pk}`] != null ? ed[`${k}|${pk}`] : String(pt.qty);
              return (
                <div key={pk} className="ct-part"><span className="t"><b>{partLabel(pt)}</b><small className="muted">{`needed ${D(pt.need)}${pt.forWhom ? ` · for ${pt.forWhom}` : ''}`}</small></span>
                  <input className="inp num" style={{ width: '96px' }} inputMode="decimal" value={v} aria-label={`Quantity for ${pt.prn || pt.sr}`} onChange={(e) => setEd({ ...ed, [`${k}|${pk}`]: clean(e.target.value) })} />
                  <Btn kind="sm" disabled={ed[`${k}|${pk}`] == null || busy} onClick={async () => { if (await setPart(g, pt, v)) { const n = { ...ed }; delete n[`${k}|${pk}`]; setEd(n); } }}>Set</Btn>
                  {pt.indentId ? <Btn kind="sm" disabled={!(fr > 0.0005) || busy} title={fr > 0.0005 ? '' : 'Nothing free in the store'} onClick={() => act(() => api.post('/procure/cart/to-store', { indentId: pt.indentId, itemId: g.itemId }))}>From store</Btn> : null}
                  <Btn kind="sm bad" disabled={busy} onClick={() => setPart(g, pt, 0)}>Remove</Btn></div>
              );
            })}</div>
          ) : null}
        </div>
        <div className="ct-q"><b>{num(x.avail > 0.0005 ? x.avail : g.total)}</b><small>{`${g.uom}${x.avail > 0.0005 ? ' to order' : ' in approval'}`}</small>{x.avail > 0.0005 && g.last ? <small className="muted">{`≈ ${M(x.avail * g.last)}`}</small> : null}</div>
      </article>
    );
  };
  const reqRow = (c) => (
    <div key={c.id} className={`ct-req ${c.stage[1]}`}>
      <span className="t"><b>{`${c.docNo}${c.supplier ? ` · ${c.supplier}` : ''}`}</b><small>{c.items.map((x) => `${q(x.qty, x.uom)} ${x.name}`).join(', ')}</small></span><Tag tone={c.stage[1]}>{c.stage[0]}</Tag>
      {c.status === 'RETURNED' ? <Btn kind="sm pri" onClick={() => nav(`/procure/checkout?cmp=${c.id}`)}>Fix and resend</Btn>
        : c.status === 'APPROVED' ? <Btn kind="sm pri" onClick={() => nav(`/procure/checkout?cmp=${c.id}`)}>Choose delivery and place</Btn>
          : <Btn kind="sm" onClick={() => nav('/procure/orders')}>Track</Btn>}
    </div>
  );
  const actReqs = reqs.filter((c) => c.status === 'RETURNED' || c.status === 'APPROVED');
  const waitReqs = reqs.filter((c) => !actReqs.includes(c));
  const lockedRows = rows.filter((x) => x.avail < 0.0005);
  if (!groups.length && !reqs.length) {
    return (<>{head}<div className="page-body"><Card><Empty title="The cart is empty">Lines you decide to buy, and store requests you add, collect here.</Empty>
      <div className="gap" style={{ justifyContent: 'center' }}><Btn kind="pri" onClick={() => nav('/procure/prns')}>Go to PRNs</Btn></div></Card></div></>);
  }
  return (
    <>
      {head}
      <div className="page-body">
        {actReqs.length ? <section className="ct-reqs">{actReqs.map(reqRow)}</section> : null}
        <div className="ct-wrap">
          <div className="ct-list">
            {orderable.length > 1 ? <div className="gap ct-bar"><span className="muted">{`${plural(orderable.length, 'item')} to order`}</span><span className="sp" style={{ flex: 1 }} /><button type="button" className="btn link" onClick={() => setOff({})}>Select all</button><button type="button" className="btn link" onClick={() => setOff(Object.fromEntries(orderable.map((x) => [x.g.key, true])))}>Clear</button></div> : null}
            {orderable.map(item)}
            {!orderable.length ? <div className="empty" style={{ textAlign: 'left' }}>Nothing new to order. Everything in the cart is already in an order request.</div> : null}
            {waitReqs.length || lockedRows.length ? (
              <details className="ct-wait"><summary><Icon name="clock" size={15} /><b>In approval</b><span className="muted">{[waitReqs.length ? plural(waitReqs.length, 'order request') : '', lockedRows.length ? `${plural(lockedRows.length, 'item')} waiting in them` : ''].filter(Boolean).join(' · ')}</span><span className="sp" style={{ flex: 1 }} /><small className="muted">Nothing to do until they are signed</small></summary>
                <div className="ct-wait-b">{waitReqs.map(reqRow)}{lockedRows.map(item)}</div></details>
            ) : null}
          </div>
          <aside className="ct-sum">
            <h3>Order summary</h3>
            <div className="ck-row"><span>Items to order</span><b>{`${sel.length} of ${orderable.length}`}</b></div>
            <div className="ck-row"><span>For</span><b>{[nPrn ? plural(nPrn, 'PRN') : '', nSr ? plural(nSr, 'store request') : ''].filter(Boolean).join(' · ') || '—'}</b></div>
            <div className="ck-row big"><span>Estimate</span><b>{M(est)}</b></div><small className="muted">At last paid rates, before GST. The real price comes from the quotes.</small>
            {branches.size > 1 ? <small className="warn-t">One order is one branch. Tick the items of one branch.</small> : null}
            <Btn kind="pri" icon="cart" disabled={!sel.length || branches.size > 1} onClick={() => nav(`/procure/checkout?keys=${encodeURIComponent(sel.map((x) => x.g.key).join(','))}`)}>Compare quotes and order</Btn>
            <ol className="ct-how"><li>Compare quotes — type them or use Excel</li><li>Choose where it goes</li><li>Review and send for approval</li></ol>
          </aside>
        </div>
      </div>
      {where ? <WhereSheet itemId={where} onClose={() => setWhere(null)} /> : null}
    </>
  );
}

