import { useNavigate } from 'react-router-dom';
import { useApi, Loading, ErrorNote } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { useStoreQs } from '../common';
import { D, todayIso } from '../../../lib/fmt';
import '../../../storeDash.css';
import { ActivityRows } from './PhoneActivity';
import TrackSheet from './Track';
import { useState } from 'react';
import '../../../storeApp.css';
import '../../../storeV2.css';
import { Pill } from '../kit';

/*
 * The store's Home on a phone, "Today" (premium design, 23 Dec 2026): what to
 * receive and pack, every document with its status (to do, on the way, done),
 * the store log of who did what, and the stock audit. Tap a challan for its timeline.
 */
const hello = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export default function PhoneHome() {
  const nav = useNavigate();
  const qs = useStoreQs();
  const r = useApi(`/storeops/home?${qs}`, [qs]);
  const act = useApi(`/storeops/activity?${qs}&days=1`, [qs]);
  const [open, setOpen] = useState(null);
  if (r.error) return <div className="sa"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <div className="sa"><Loading what="your store" /></div>;
  const d = r.data; const t = todayIso();
  const toPack = (d.queue || []).filter((o) => o.lines.some((x) => x.ready > 0.0005));
  const sites = new Set(toPack.map((o) => o.prn.siteId));
  const inbound = d.inbound || [];
  const lateIn = inbound.filter((o) => o.late).length;
  const latePack = toPack.filter((o) => o.prn.need && o.prn.need < t);

  const docs = [
    ...inbound.map((o) => ({ k: `r${o.poId}`, no: o.docNo, sub: `${o.supplier}${o.expected ? ` · due ${D(o.expected)}` : ''}`, st: o.late ? ['Late', 'bad'] : o.part ? ['Part received', 'warn'] : ['To do', 'warn'], go: () => nav(`/grns/receive/${o.poId}?at=${d.store.id}`) })),
    ...toPack.map((o) => ({ k: `p${o.prn.id}`, no: o.prn.docNo, sub: `Pack for ${o.prn.site}`, st: o.prn.need && o.prn.need < t ? ['Late', 'bad'] : ['To do', 'warn'], go: () => nav(`/store/dispatch/${o.prn.siteId}`) })),
    ...(d.road || []).map((x) => ({ k: `d${x.id}`, no: x.docNo, sub: x.to, st: ['On the way', 't'], go: () => setOpen({ type: 'dc', id: x.id, docNo: x.docNo, kind: 'Challan' }) })),
    ...(d.part || []).map((x) => ({ k: `s${x.id}`, no: x.docNo, sub: `${x.to} · ${x.left} not received`, st: ['Short', 'bad'], go: () => setOpen({ type: 'dc', id: x.id, docNo: x.docNo, kind: 'Challan' }) })),
    ...(d.losses || []).map((x) => ({ k: `l${x.id}`, no: x.docNo, sub: x.what, st: ['Waiting', 'info'], go: () => nav('/store/losses') })),
  ];
  return (
    <div className="sa">
      <header className="sa-mh">
        <div><small>{d.store?.name}</small><h2>Today</h2></div>
        <small>{new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</small>
      </header>
      <div className="sa-mk">
        <button type="button" className="sv-kpi" onClick={() => nav('/grns')}><span className="l"><span>To receive</span>{lateIn ? <span className="sv-d dn">{`${lateIn} late`}</span> : null}</span>
          <span className="v">{inbound.length}</span><span className="s">{inbound.length ? inbound.slice(0, 2).map((o) => o.supplier).join(', ') : 'Nothing due'}</span></button>
        <button type="button" className="sv-kpi" onClick={() => nav('/store/dispatch')}><span className="l"><span>To pack</span>{latePack.length ? <span className="sv-d dn">{`${latePack.length} late`}</span> : null}</span>
          <span className="v">{toPack.length}</span><span className="s">{`For ${sites.size} ${sites.size === 1 ? 'site' : 'sites'}`}</span></button>
      </div>

      <section className="sa-card">
        <header><h3>Your documents</h3><small className="muted">{docs.length}</small></header>
        {docs.length ? <div className="sv-rows">{docs.slice(0, 8).map((x) => (
          <button key={x.k} type="button" className="sv-r" onClick={x.go}>
            <span className="t"><b>{x.no}</b><small>{x.sub}</small></span><Pill tone={x.st[1]}>{x.st[0]}</Pill>
          </button>
        ))}</div> : <div className="sa-empty">Nothing to receive, pack or follow up.</div>}
      </section>

      <section className="sa-card">
        <header><h3>Store log</h3><button type="button" className="sv-more" onClick={() => nav('/store/activity')}>See all</button></header>
        {!act.data ? <div className="sa-empty">Loading…</div> : !(act.data.rows || []).length ? <div className="sa-empty">Nothing done yet today.</div>
          : <ActivityRows rows={act.data.rows.slice(0, 5)} onOpen={setOpen} />}
      </section>

      <section className="sa-card">
        <div className="sv-rows" style={{ paddingTop: 6 }}>
          <button type="button" className="sv-r" onClick={() => nav('/store/audit')}><span className="sv-tag teal"><Icon name="check" size={16} /></span><span className="t"><b>Stock audit</b><small>Count the shelves, one item at a time</small></span><Icon name="chevronRight" size={16} /></button>
          <button type="button" className="sv-r" onClick={() => nav('/store/activity')}><span className="sv-tag b"><Icon name="history" size={16} /></span><span className="t"><b>Who did what</b><small>Every receipt, pack and report, by person</small></span><Icon name="chevronRight" size={16} /></button>
        </div>
      </section>
      {open ? <TrackSheet type={open.type} id={open.id} title={open.docNo} sub={open.kind} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
