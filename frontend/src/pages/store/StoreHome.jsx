import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { useRo } from '../../components/proto';
import { Icon } from '../../components/icons';
import { D, todayIso } from '../../lib/fmt';
import { MarkLoss, daysSince, q, useStoreQs } from './common';
import { Pill, Kpis } from './kit';
import '../../storeDash.css';
import '../../storeV2.css';

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);


/** "2d late", "Today", "In 3d" — or nothing when the PRN gave no date. */
export const Due = ({ need }) => {
  if (!need) return <span className="sd-due n">No date</span>;
  const d = dayDiff(need, todayIso());
  return d < 0 ? <span className="sd-due late">{`${-d}d late`}</span> : d === 0 ? <span className="sd-due today">Today</span> : <span className="sd-due soon">{`In ${d}d`}</span>;
};

/** Open PRNs gathered site by site, soonest need first (shared with Pack & dispatch). */
export function bySite(prns) {
  const m = new Map();
  for (const p of prns.filter((x) => ['ready', 'wait', 'held'].includes(x.key))) {
    const o = m.get(p.prn.siteId) || { id: p.prn.siteId, site: p.prn.site, prns: [], need: null, ready: 0, part: 0, po: 0, none: 0 };
    o.prns.push(p);
    if (p.prn.need && (!o.need || p.prn.need < o.need)) o.need = p.prn.need;
    for (const x of p.lines.filter((l) => l.toSend > 0.0005)) {
      if (x.ready >= x.toSend - 0.0005) o.ready += 1; else if (x.ready > 0.0005) o.part += 1; else if (x.coming > 0.0005) o.po += 1; else o.none += 1;
    }
    m.set(o.id, o);
  }
  return [...m.values()].map((o) => ({ ...o, items: o.ready + o.part + o.po + o.none }))
    .sort((a, b) => ((a.need || '9') < (b.need || '9') ? -1 : (a.need || '9') > (b.need || '9') ? 1 : String(a.site).localeCompare(String(b.site))));
}

/** "₹" never shows here: the store works in quantities. */
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const tm = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** A small line under a number card. */
function Spark({ a }) {
  if (!a || a.length < 2 || !a.some((v) => v)) return null;
  const w = 76; const h = 26; const mx = Math.max(...a); const mn = Math.min(...a);
  const pts = a.map((v, i) => `${((i * w) / (a.length - 1)).toFixed(1)},${(h - 2 - ((v - mn) / (mx - mn || 1)) * (h - 4)).toFixed(1)}`).join(' ');
  return <svg width={w} height={h} aria-hidden="true"><polyline points={pts} fill="none" stroke="var(--brand)" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" /></svg>;
}

/** Lines received and dispatched per day, side by side; hover or tap a day for its numbers. */
export function InOut({ days }) {
  const box = useRef(null);
  const [W, setW] = useState(640);
  const [at, setAt] = useState(null);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(box.current); return () => ro.disconnect();
  }, []);
  const H = 220; const L = 34; const R = 6; const T = 10; const B = 26;
  const top = Math.max(3, Math.ceil(Math.max(...days.map((d) => Math.max(d.in, d.out))) / 3) * 3);
  const n = days.length; const gw = (W - L - R) / n; const bw = Math.max(2, Math.min(12, gw / 2 - 3));
  const Y = (v) => T + (H - T - B) * (1 - v / top);
  const every = n > 30 ? 7 : n > 14 ? 3 : 2;
  const d = at != null ? days[at] : null;
  return (
    <div className="sv-chartbox" ref={box} onMouseLeave={() => setAt(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} height={H} role="img" aria-label="Lines received and dispatched by day">
        {[0, 1, 2, 3].map((k) => { const v = (top * k) / 3; return <g key={k}><line className="gl" x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} /><text className="axis" x={L - 6} y={Y(v) + 4} textAnchor="end">{Math.round(v)}</text></g>; })}
        {days.map((x, i) => {
          const cx = L + i * gw + gw / 2;
          return (
            <g key={x.date} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)}>
              <rect x={L + i * gw} y={T} width={gw} height={H - T - B} fill="var(--soft)" opacity={at === i ? 1 : 0} />
              <rect x={cx - bw - 1} y={Y(x.in)} width={bw} height={Y(0) - Y(x.in)} rx="2.5" fill="var(--brand)" />
              <rect x={cx + 1} y={Y(x.out)} width={bw} height={Y(0) - Y(x.out)} rx="2.5" fill="oklch(0.50 0.07 250)" />
              {(n - 1 - i) % every === 0 ? <text className="axis" x={cx} y={H - 6} textAnchor="middle">{D(x.date).split(' ').slice(0, 2).join(' ')}</text> : null}
            </g>
          );
        })}
      </svg>
      {d ? (
        <div className="sv-tip" style={{ left: Math.min(W - 170, Math.max(4, L + at * gw + gw / 2 + 12)), top: 8 }}>
          <b>{D(d.date)}</b>
          {d.in + d.out ? <><div><i style={{ background: 'var(--brand)' }} />{`Received ${d.in} ${d.in === 1 ? 'line' : 'lines'}`}</div>
            <div><i style={{ background: 'oklch(0.50 0.07 250)' }} />{`Dispatched ${d.out} ${d.out === 1 ? 'line' : 'lines'}`}</div></> : <div>Nothing in or out</div>}
        </div>
      ) : null}
    </div>
  );
}

/** A site's card: how much is ready, the first PRN numbers, the rest behind "view more". */
export function SiteCard({ o, onOpen }) {
  const [more, setMore] = useState(false);
  const p = pct(o.ready, o.items);
  const st = p >= 100 ? ['Ready to pack', 'ok'] : o.ready + o.part ? ['Part ready', 't'] : ['Waiting stock', 'warn'];
  const late = o.need && o.need < todayIso();
  return (
    <div className={`sv-site${late ? ' late' : ''}`} role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}>
      <div className="top2"><b title={o.site}>{o.site}</b><Pill tone={st[1]}>{st[0]}</Pill></div>
      <div><span className="big">{`${p}%`}</span> <small>{`ready · ${o.ready} of ${o.items} ${o.items === 1 ? 'item' : 'items'}`}</small></div>
      <span className="sv-bar"><i style={{ width: `${p}%` }} className={p < 50 ? 'y' : ''} /></span>
      <div className="sv-chips">{o.prns.slice(0, 3).map((x) => <span key={x.prn.id} className="sv-chip">{`PRN ${String(x.prn.docNo).split('/').pop()}`}</span>)}</div>
      <div className="foot">
        <small>{`${o.prns.length} ${o.prns.length === 1 ? 'PRN' : 'PRNs'}`}{o.need ? ` · ${late ? 'late, needed' : 'needed'} ${D(o.need)}` : ''}</small>
        <button type="button" className="sv-more" onClick={(e) => { e.stopPropagation(); setMore(!more); }} aria-expanded={more ? 'true' : 'false'}>{more ? 'Less' : 'View more'}</button>
      </div>
      {more ? (
        <div className="more-l" onClick={(e) => e.stopPropagation()} role="presentation">
          {o.prns.map((x) => { const ls = x.lines.filter((l) => l.toSend > 0.0005); const rd = ls.filter((l) => l.ready >= l.toSend - 0.0005).length;
            return <span key={x.prn.id}><span>{x.prn.docNo}</span><span>{`${rd}/${ls.length} ready`}</span></span>; })}
          {o.part ? <span><span>Part ready</span><span>{o.part}</span></span> : null}
          {o.po ? <span><span>Waiting for a supplier</span><span>{o.po}</span></span> : null}
          {o.none ? <span><span>Not in the store</span><span>{o.none}</span></span> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The store's Home (premium design, Dec 2026): what to send out today and what
 * is coming in. Number cards, the sites side by side, lines in and out, what is
 * running low and the store log of who did what. One look tells the day.
 */
export default function StoreHome() {
  const ro = useRo();
  const nav = useNavigate();
  const qs = useStoreQs();
  const [days, setDays] = useState('14');
  const [mark, setMark] = useState(false);
  const r = useApi(`/storeops/home?${qs}`, [qs]);
  const tr = useApi(`/storeops/trends?${qs}${qs ? '&' : ''}days=${days}`, [qs, days]);
  const t14 = useApi(`/storeops/trends?${qs}${qs ? '&' : ''}days=14`, [qs]);
  const act = useApi(`/storeops/activity?${qs}${qs ? '&' : ''}days=2`, [qs]);
  const head = <PageHead title={r.data ? r.data.store.name : 'Central store'} sub="What to send out today, and what is coming in"
    actions={<>
      <button type="button" className="sv-ibtn" title="Report damaged or missing stock" aria-label="Report damaged or missing stock" onClick={() => setMark(true)}><Icon name="alert" size={17} /></button>
      <button type="button" className="sv-btn" onClick={() => nav('/grns')}><Icon name="download" size={16} />Receive delivery</button>
      <button type="button" className="sv-btn pri" onClick={() => nav('/store/dispatch')}><Icon name="truck" size={16} />{'Pack & dispatch'}</button>
    </>} />;
  if (r.error) return <>{ro ? null : head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{ro ? null : head}<div className="page-body"><Loading what="the store" /></div></>;
  const d = r.data; const w = t14.data;
  const open = d.queue.filter((o) => ['ready', 'wait', 'held'].includes(o.key));
  const late = open.filter((o) => o.late).length;
  const sites = bySite(d.queue);
  const slow = d.road.filter((x) => daysSince(x.sentOn) > 1).length;
  const sum = (a, f) => a.reduce((x, y) => x + y[f], 0);
  const sentNow = w ? sum(w.days.slice(7), 'out') : 0; const sentBefore = w ? sum(w.days.slice(0, 7), 'out') : 0;
  const dl = sentBefore ? Math.round(((sentNow - sentBefore) / sentBefore) * 100) : null;
  const dueToday = d.inbound.filter((x) => x.expected === todayIso()).length;
  const lateIn = d.inbound.filter((x) => x.late).length;
  const log = (act.data?.rows || []).slice(0, 6);
  return (
    <>
      {ro ? null : head}
      <div className="page-body sv">
        <Kpis items={[
          { k: 'f', label: 'PRNs to fulfil', v: open.length, sub: open.length ? `For ${sites.length} ${sites.length === 1 ? 'site' : 'sites'}` : 'Nothing waiting', d: late ? `${late} late` : null, dc: 'dn', go: () => nav('/store/fulfil') },
          { k: 'i', label: 'Deliveries due', v: d.inbound.length, sub: d.inbound.length ? `${dueToday} expected today` : 'No orders to receive', d: lateIn ? `${lateIn} late` : null, dc: 'w', go: () => nav('/grns') },
          { k: 'o', label: 'On the road', v: d.road.length + d.part.length, sub: d.part.length ? `${d.part.length} signed for short at site` : 'Challans not yet signed at site', d: slow ? `${slow} over a day` : null, dc: 'w', go: () => nav('/challans') },
          { k: 's', label: 'Lines sent this week', v: sentNow, sub: 'To sites, last 7 days', d: dl == null ? null : `${dl >= 0 ? '+' : '−'}${Math.abs(dl)}%`, dc: dl >= 0 ? 'up' : 'dn', spark: <Spark a={w?.days.map((x) => x.out)} />, go: () => nav('/challans') },
        ]} />

        <section className="sv-panel">
          <header><span><h3>Send to sites</h3><small>Tap a site to start packing</small></span><button type="button" className="sv-more" onClick={() => nav('/store/fulfil')}>All PRNs</button></header>
          {sites.length ? <div className="sv-sites">{sites.map((o) => (
            <SiteCard key={o.id} o={o} onOpen={() => nav(o.ready + o.part ? `/store/dispatch/${o.id}` : '/store/fulfil')} />
          ))}</div> : <div className="sv-empty">Nothing to send. When Procurement tells the store to send something, the site shows here.</div>}
        </section>

        <div className="sv-grid2">
          <section className="sv-panel">
            <header><span><h3>In and out</h3><small>{`Lines received from suppliers and lines sent to sites, last ${days} days`}</small></span>
              <span style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <span className="sv-legend"><span><i style={{ background: 'var(--brand)' }} />Received</span><span><i style={{ background: 'oklch(0.50 0.07 250)' }} />Dispatched</span></span>
                <span className="sv-seg">{[['14', '14 days'], ['30', '30 days']].map(([k, l]) => <button key={k} type="button" className={days === k ? 'on' : ''} onClick={() => setDays(k)}>{l}</button>)}</span>
              </span></header>
            {tr.data ? <InOut days={tr.data.days} /> : <Loading what="the chart" />}
          </section>
          <section className="sv-panel">
            <header><h3>Running low</h3><button type="button" className="sv-more" onClick={() => nav('/store/requests')}>Request stock</button></header>
            {d.short.length ? <div className="sv-rows">{d.short.slice(0, 5).map((x) => {
              const want = Math.max(x.need || 0, x.on || 0, 1); const p = Math.min(100, (Math.max(0, x.free) / want) * 100);
              return (
                <button key={x.itemId} type="button" className="sv-r" onClick={() => nav(`/stock/${x.itemId}`)}>
                  <span className="t"><b>{x.name}</b><small>{`${x.make || x.code} · ${q(Math.max(0, x.free), x.uom)} free of ${q(x.need, x.uom)} the PRNs need`}</small>
                    <span className="sv-bar" style={{ marginTop: 7 }}><i className={p < 25 ? 'r' : 'y'} style={{ width: `${Math.max(2, p)}%` }} /></span></span>
                  {x.free <= 0.0005 ? <Pill tone="bad">Out</Pill> : null}
                </button>
              );
            })}{d.short.length > 5 ? <button type="button" className="sv-more" style={{ alignSelf: 'center' }} onClick={() => nav('/stock?flt=short')}>{`View all ${d.short.length}`}</button> : null}</div>
              : <div className="sv-empty">Nothing is short. Procurement watches this too.</div>}
          </section>
        </div>

        <div className="sv-grid2">
          <section className="sv-panel">
            <header><span><h3>Store log</h3><small>Who did what, today and yesterday</small></span><button type="button" className="sv-more" onClick={() => nav('/store/activity')}>Full log</button></header>
            {log.length ? <ul className="sv-tl">{log.map((x, i) => (
              <li key={i}><i /><div><b>{`${x.by} · ${x.action.toLowerCase()} ${x.docNo}`}</b><small>{`${tm(x.at)}${x.detail ? ` · ${x.detail}` : ''}`}</small></div></li>
            ))}</ul> : <div className="sv-empty">{act.data ? 'Nothing done at the store today yet.' : 'Loading the log…'}</div>}
          </section>
          <section className="sv-panel">
            <header><h3>On the road</h3><button type="button" className="sv-more" onClick={() => nav('/challans')}>All challans</button></header>
            {d.road.length + d.part.length ? <div className="sv-rows">{[...d.part.map((x) => ({ ...x, k: 'part' })), ...d.road].slice(0, 5).map((x) => {
              const dd = x.k === 'part' ? null : daysSince(x.sentOn);
              return (
                <button key={x.id} type="button" className="sv-r" onClick={() => nav(`/challans/${x.id}`)}>
                  <span className="sv-tag b"><Icon name="truck" size={15} /></span>
                  <span className="t"><b>{x.to}</b><small>{`${x.docNo}${x.vehicle ? ` · ${x.vehicle}` : ''}`}</small></span>
                  {x.k === 'part' ? <Pill tone="bad">Short at site</Pill> : <Pill tone={dd > 1 ? 'warn' : 't'}>{dd ? `${dd} ${dd === 1 ? 'day' : 'days'}` : 'Sent today'}</Pill>}
                </button>
              );
            })}</div> : <div className="sv-empty">Nothing on the road.</div>}
            {d.losses.length ? (
              <button type="button" className="sv-r" style={{ margin: '0 6px 8px', width: 'auto' }} onClick={() => nav('/store/losses')}>
                <span className="sv-tag y"><Icon name="alert" size={15} /></span>
                <span className="t"><b>{`${d.losses.length} damage & missing ${d.losses.length === 1 ? 'note' : 'notes'} waiting`}</b><small>Procurement checks, Management approves</small></span>
                <Icon name="chevronRight" size={16} />
              </button>
            ) : null}
          </section>
        </div>
      </div>
      {mark ? <MarkLoss onClose={() => setMark(false)} onSaved={r.reload} /> : null}
    </>
  );
}
