import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi, Loading, ErrorNote } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { useStoreQs, DcPapers } from '../common';
import PhoneFilter from './PhoneFilter';
import TrackSheet from './Track';
import { bySite } from '../StoreHome';
import { D, todayIso, days } from '../../../lib/fmt';
import '../../../storeDash.css';
import '../../../storeApp.css';

/*
 * Pack, on the store's phone: one card per site with something ready —
 * how late, its PRNs, how much is ready — and challans on the road, in one
 * list with filter chips. A site's card opens packing for it.
 */
export default function PhonePackList() {
  const nav = useNavigate();
  const qs = useStoreQs();
  const r = useApi(`/storeops/queue?${qs}`, [qs]);
  const home = useApi(`/storeops/home?${qs}`, [qs]);
  const [find, setFind] = useState('');
  const [flt, setFlt] = useState('all'); // all | late | today | road
  const [trk, setTrk] = useState(null);
  if (r.error) return <div className="sa"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <div className="sa"><Loading what="what is ready" /></div>;
  const t = todayIso();
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (s) => !words.length || words.every((w) => s.toLowerCase().includes(w));

  const sites = bySite(r.data.prns || []).map((o) => {
    const ready = o.prns.filter((p) => p.lines.some((x) => x.ready > 0.0005));
    const items = ready.reduce((n, p) => n + p.lines.filter((x) => x.ready > 0.0005).length, 0);
    const waiting = o.prns.reduce((n, p) => n + p.lines.filter((x) => x.toSend - x.ready > 0.0005).length, 0);
    const u = o.need ? days(t, o.need) : null;
    const k = u == null ? 'none' : u < 0 ? 'late' : u === 0 ? 'today' : 'soon';
    const label = u == null ? 'No date' : u < 0 ? `${-u} ${-u === 1 ? 'day' : 'days'} late` : u === 0 ? 'Needed today' : u === 1 ? 'Needed tomorrow' : `Needed ${D(o.need)}`;
    return { ...o, ready, items, waiting, k, label };
  });
  const road = home.data?.road || [];
  const shownSites = sites.filter((s) => (flt === 'late' ? s.k === 'late' : flt === 'today' ? s.k === 'today' : flt === 'road' ? false : true))
    .filter((s) => hit(`${s.site} ${s.prns.map((p) => p.prn.docNo).join(' ')} ${s.prns.flatMap((p) => p.lines.map((x) => x.name)).join(' ')}`));
  const shownRoad = flt === 'all' || flt === 'road' ? road.filter((c) => hit(`${c.to} ${c.docNo} ${c.vehicle || ''} ${(c.what || []).join(' ')}`)) : [];

  return (
    <div className="sa">
      <PhoneFilter find={find} setFind={setFind} ph="Search site, PRN or item" value={flt} onChange={setFlt} title="Show sites"
        options={[{ k: 'all', label: 'All', n: sites.length + road.length }, { k: 'late', label: 'Late', n: sites.filter((s) => s.k === 'late').length, tone: 'bad' },
          { k: 'today', label: 'Needed today', n: sites.filter((s) => s.k === 'today').length, tone: 'warn' },
          { k: 'road', label: 'On the road', n: road.length }]} />

      {flt !== 'road' ? (
        <>
          {flt === 'all' ? <h4 className="sa-day"><b>To pack</b><span>{`${shownSites.length} ${shownSites.length === 1 ? 'site' : 'sites'}`}</span></h4> : null}
          {!shownSites.length ? <div className="sa-empty">{words.length || flt !== 'all' ? 'Nothing matches.' : 'Nothing is ready to pack.'}</div> : (
            <div className="sa-cards">{shownSites.map((s) => (
              <article key={s.id} className={`sa-order ${s.k}`}>
                <header><span className={`stt ${s.k}`}><i />{s.label}</span><span className="po plain">{`${s.prns.length} ${s.prns.length === 1 ? "PRN" : "PRNs"}`}</span></header>
                <b className="sup">{s.site}</b>
                <span className="left">{s.prns.map((p) => p.prn.docNo.replace(/^(C?PRN)\/\d\d-\d\d\//, '$1 ')).join(' · ')}</span>
                <div className="sa-pk-meter">
                  <span className="n"><b>{s.items}</b><small>{s.items === 1 ? 'item ready' : 'items ready'}</small></span>
                  {s.waiting ? <span className="n w"><b>{s.waiting}</b><small>waiting for stock</small></span> : null}
                </div>
                <button type="button" className="go" disabled={!s.items} onClick={() => nav(`/store/dispatch/${s.id}`)}>
                  <Icon name="truck" size={17} />{s.items ? 'Start packing' : 'Nothing ready yet'}<Icon name="arrowRight" size={16} /></button>
              </article>
            ))}</div>
          )}
        </>
      ) : null}

      {shownRoad.length ? (
        <>
          <h4 className="sa-day sa-sep"><b>On the road</b><span>{`${shownRoad.length} ${shownRoad.length === 1 ? 'challan' : 'challans'}`}</span></h4>
          <div className="sa-list">{shownRoad.map((c) => (
            <button key={c.id} type="button" className="sa-grn" onClick={() => setTrk(c)}>
              <span className="ic road"><Icon name="truck" size={16} /></span>
              <span className="t"><b>{c.to}</b><small>{`${c.docNo} · sent ${D(c.sentOn)}`}</small>
                <span className="tags">{c.vehicle ? <span className="tag dc">{c.vehicle}</span> : null}<span className="tag wait">Waiting for the site to sign</span></span></span>
            </button>
          ))}</div>
        </>
      ) : flt === 'road' ? <div className="sa-empty">Nothing is on the road.</div> : null}
      {trk ? (
        <TrackSheet type="dc" id={trk.id} title={trk.docNo} sub={`To ${trk.to}${trk.vehicle ? ` · ${trk.vehicle}` : ''}`} onClose={() => setTrk(null)}>
          <div className="sh-acts one"><DcPapers id={trk.id} kind="pri" label="Download the challan" /></div>
        </TrackSheet>
      ) : null}
    </div>
  );
}
