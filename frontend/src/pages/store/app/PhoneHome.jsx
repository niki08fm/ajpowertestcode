import { useNavigate } from 'react-router-dom';
import { useApp } from '../../../App';
import { useApi, Loading, ErrorNote } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { useStoreQs } from '../common';
import { D, todayIso, days } from '../../../lib/fmt';
import '../../../storeDash.css';
import { ActivityRows } from './PhoneActivity';
import TrackSheet from './Track';
import { useState } from 'react';
import '../../../storeApp.css';

/*
 * The store's Home on a phone: the three jobs as big tiles with what is
 * waiting, then what is late today. Everything else is a tab away.
 */
const hello = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export default function PhoneHome() {
  const nav = useNavigate();
  const { user } = useApp();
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
  const lateRows = [
    ...latePack.map((o) => ({ k: `p${o.prn.id}`, kind: 'Pack', icon: 'truck', title: o.prn.site, sub: o.prn.docNo, late: days(o.prn.need, t), go: () => nav(`/store/dispatch/${o.prn.siteId}`) })),
    ...inbound.filter((o) => o.late).map((o) => ({ k: `r${o.poId}`, kind: 'Receive', icon: 'download', title: o.supplier, sub: o.docNo, late: days(o.expected, t), go: () => nav(`/grns/receive/${o.poId}?at=${d.store.id}`) })),
  ].sort((a, b) => b.late - a.late);
  const first = String(user?.name || '').split(' ')[0];

  return (
    <div className="sa">
      <header className="sa-hello">
        <small>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}</small>
        <h1>{`${hello()}${first ? `, ${first}` : ''}`}</h1>
        <span>{d.store?.name}</span>
      </header>

      <div className="sa-tiles">
        <button type="button" className="sa-tile rcv" onClick={() => nav('/grns')}>
          <span className="ic"><Icon name="download" size={20} /></span>
          <b>{inbound.length}</b><span className="l">{inbound.length === 1 ? 'order to receive' : 'orders to receive'}</span>
          {lateIn ? <em className="bad">{`${lateIn} late`}</em> : <em>on time</em>}
        </button>
        <button type="button" className="sa-tile pack" onClick={() => nav('/store/dispatch')}>
          <span className="ic"><Icon name="truck" size={20} /></span>
          <b>{sites.size}</b><span className="l">{sites.size === 1 ? 'site to pack for' : 'sites to pack for'}</span>
          <em className={latePack.length ? 'bad' : ''}>{latePack.length ? `${latePack.length} PRN late` : `${toPack.length} PRN ready`}</em>
        </button>
        <button type="button" className="sa-tile wide road" onClick={() => nav('/store/dispatch')}>
          <span className="ic"><Icon name="flow" size={20} /></span>
          <span className="txt"><b>{(d.road || []).length}</b><span className="l">{(d.road || []).length === 1 ? 'challan on the road' : 'challans on the road'}</span></span>
          <Icon name="arrowRight" size={16} />
        </button>
        <button type="button" className="sa-tile wide dmg" onClick={() => nav('/store/losses')}>
          <span className="ic"><Icon name="alert" size={20} /></span>
          <span className="txt"><b>{(d.losses || []).length}</b><span className="l">damage notes waiting</span></span>
          <Icon name="arrowRight" size={16} />
        </button>
      </div>

      <h2 className="sa-h">{lateRows.length ? 'Late today' : 'Nothing late today'}</h2>
      {lateRows.length ? (
        <div className="sa-list">
          {lateRows.slice(0, 8).map((x) => (
            <button key={x.k} type="button" className="sa-row" onClick={x.go}>
              <span className={`ic ${x.kind === 'Pack' ? 'pack' : 'rcv'}`}><Icon name={x.icon} size={17} /></span>
              <span className="t"><b>{x.title}</b><small>{`${x.kind} · ${x.sub}`}</small></span>
              <span className="late">{`${x.late}d late`}</span>
            </button>
          ))}
        </div>
      ) : <div className="sa-empty">Every order and PRN is on time.</div>}
      <h2 className="sa-h sa-h2"><span>Today in the store</span><button type="button" className="lnk" onClick={() => nav('/store/activity')}>See all</button></h2>
      {!act.data ? null : !(act.data.rows || []).length ? <div className="sa-empty">Nothing done yet today.</div>
        : <ActivityRows rows={act.data.rows.slice(0, 5)} onOpen={setOpen} />}
      {open ? <TrackSheet type={open.type} id={open.id} title={open.docNo} sub={open.kind} onClose={() => setOpen(null)} /> : null}
      <p className="sa-foot-note">{`Updated ${D(t)}`}</p>
    </div>
  );
}
