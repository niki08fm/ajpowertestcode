import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { useRo } from '../../components/proto';
import { Icon } from '../../components/icons';
import { D, todayIso } from '../../lib/fmt';
import { MarkLoss, daysSince, q, useStoreQs } from './common';
import { Pill } from './kit';
import '../../storeDash.css';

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

/** The same smooth line, but its curves never dip below the zero line. */
const smoothFloor = (pts, floor) => pts.map((p, i) => {
  if (!i) return `M${p[0]},${p[1]}`;
  const p0 = pts[i - 2] || pts[i - 1]; const p1 = pts[i - 1]; const p3 = pts[i + 1] || p;
  const c1 = [p1[0] + (p[0] - p0[0]) / 6, Math.min(floor, p1[1] + (p[1] - p0[1]) / 6)]; const c2 = [p[0] - (p3[0] - p1[0]) / 6, Math.min(floor, p[1] - (p3[1] - p1[1]) / 6)];
  return `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p[0].toFixed(1)},${p[1].toFixed(1)}`;
}).join(' ');

/** Lines sent and received per day: two soft areas, a guide that follows the pointer, both numbers in the tip. */
function Area2({ days }) {
  const [at, setAt] = useState(null);
  const W = 960; const H = 300; const L = 8; const B = 26; const T = 14; const Rr = 8;
  const S = [['out', 'Sent to sites', 'var(--brand)'], ['in', 'Received', 'oklch(0.58 0.09 250)']];
  const mx = Math.max(4, ...days.flatMap((d) => [d.out, d.in])) * 1.15;
  const x = (i) => L + (i / Math.max(1, days.length - 1)) * (W - L - Rr);
  const y = (v) => T + (H - T - B) * (1 - v / mx);
  const every = Math.max(1, Math.ceil(days.length / 9));
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setAt(Math.max(0, Math.min(days.length - 1, Math.round(((px - L) / (W - L - Rr)) * (days.length - 1)))));
  };
  const tipX = at == null ? 0 : Math.min(W - Rr - 150, Math.max(L, x(at) + 12));
  return (
    <svg className="sd-chart sh2-area" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Lines sent and received per day" onMouseMove={move} onMouseLeave={() => setAt(null)}>
      <defs>{S.map(([k, , c]) => <linearGradient key={k} id={`a2-${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".42" /><stop offset="1" stopColor={c} stopOpacity=".03" /></linearGradient>)}</defs>
      {[1, 2, 3].map((g) => <line key={g} className="gl" x1={L} x2={W - Rr} y1={T + ((H - T - B) * g) / 4} y2={T + ((H - T - B) * g) / 4} />)}
      {S.map(([k, , c]) => {
        const line = smoothFloor(days.map((d, i) => [x(i), y(d[k])]), y(0));
        return <g key={k}><path d={`${line} L${x(days.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={`url(#a2-${k})`} /><path d={line} fill="none" stroke={c} strokeWidth="2" /></g>;
      })}
      {days.map((d, i) => ((days.length - 1 - i) % every === 0 ? <text key={d.date} x={x(i)} y={H - 6} textAnchor={i === days.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}>{D(d.date)}</text> : null))}
      {at != null ? (
        <g>
          <line x1={x(at)} x2={x(at)} y1={T} y2={y(0)} stroke="var(--faint)" strokeDasharray="3 3" />
          {S.map(([k, , c]) => <circle key={k} cx={x(at)} cy={y(days[at][k])} r="4.5" fill="var(--card)" stroke={c} strokeWidth="2.2" />)}
          <g transform={`translate(${tipX},${T + 6})`}>
            <rect width="150" height="64" rx="8" fill="var(--ink)" />
            <text x="12" y="20" className="tip b">{D(days[at].date)}</text>
            {S.map(([k, l, c], j) => <g key={k} transform={`translate(12,${38 + j * 17})`}><rect y="-8" width="8" height="8" rx="2" fill={c} /><text x="14" y="0" className="tip">{l}</text><text x="126" y="0" textAnchor="end" className="tip">{days[at][k]}</text></g>)}
          </g>
        </g>
      ) : null}
    </svg>
  );
}

const DONUT = ['var(--brand)', 'oklch(0.50 0.15 255)', 'var(--y)', 'oklch(0.55 0.04 240)', 'oklch(0.55 0.14 310)', 'oklch(0.82 0.02 240)'];
/** The shelf by category: a ring of items per category, the total in the middle. */
function Donut({ cats }) {
  const tot = cats.reduce((a, c) => a + c.items, 0) || 1;
  const R = 70; const C = 2 * Math.PI * R; let off = 0;
  return (
    <div className="sh-donut">
      <svg viewBox="0 0 180 180" aria-hidden="true">
        <circle cx="90" cy="90" r={R} fill="none" stroke="var(--soft)" strokeWidth="24" />
        {cats.map((c, i) => {
          const len = (c.items / tot) * C; const gap = cats.length > 1 ? 2 : 0;
          const el = <circle key={c.name} cx="90" cy="90" r={R} fill="none" stroke={DONUT[i % DONUT.length]} strokeWidth="24" strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 90 90)" />;
          off += len; return el;
        })}
      </svg>
      <div className="mid"><b>{tot.toLocaleString('en-IN')}</b><small>items on the shelf</small></div>
    </div>
  );
}

const delta = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);

/** A number card: the label, the number, a trend badge, one strong line and one quiet line. */
const Card4 = ({ label, v, badge, up, line, sub, onClick }) => (
  <button type="button" className="sh2-card" onClick={onClick}>
    <span className="l">{label}</span>
    <span className="v">{v}</span>
    {badge != null ? <span className="bd"><Icon name={up ? 'trendUp' : 'trendDown'} size={13} />{badge}</span> : null}
    <span className="f1">{line}<Icon name={up ? 'trendUp' : 'trendDown'} size={15} /></span>
    <span className="f2">{sub}</span>
  </button>
);

/**
 * The store's Home: four number cards, one chart of lines in and out with a range switch,
 * a tabbed list (to send, on the road, running low) that shows five rows until you ask for all,
 * then the shelf by category and the sites waiting to be sent to.
 */
export default function StoreHome() {
  const ro = useRo();
  const nav = useNavigate();
  const qs = useStoreQs();
  const { user: me } = useApp();
  const [range, setRange] = useState('30');
  const [tab, setTab] = useState('send');
  const [all, setAll] = useState(false);
  const [mark, setMark] = useState(false);
  const r = useApi(`/storeops/home?${qs}`, [qs]);
  const apiDays = range === '7' ? '14' : range;
  const tr = useApi(`/storeops/trends?${qs}${qs ? '&' : ''}days=${apiDays}`, [qs, apiDays]);
  const t14 = useApi(`/storeops/trends?${qs}${qs ? '&' : ''}days=14`, [qs]);
  const now = new Date();
  const hour = now.getHours();
  const hello = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${me?.name ? `, ${String(me.name).split(' ')[0]}` : ''}`;
  const head = <PageHead title={hello} sub={`${DAYS[now.getDay()]}, ${now.getDate()} ${MON[now.getMonth()]}${r.data ? ` · ${r.data.store.name}` : ''}`}
    actions={<>
      <button type="button" className="sk-ibtn" onClick={() => setMark(true)}><Icon name="alert" size={15} />Report damage</button>
      <button type="button" className="sk-ibtn" onClick={() => nav('/grns')}><Icon name="down" size={15} />Receive</button>
      <button type="button" className="sk-ibtn dark" onClick={() => nav('/store/dispatch')}><Icon name="truck" size={15} />{'Pack & dispatch'}</button>
    </>} />;
  if (r.error) return <>{ro ? null : head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{ro ? null : head}<div className="page-body"><Loading what="the store" /></div></>;
  const d = r.data; const t = tr.data; const w = t14.data;
  const open = d.queue.filter((o) => ['ready', 'wait', 'held'].includes(o.key));
  const lines = open.reduce((a, o) => a + o.lines.filter((x) => x.toSend > 0.0005).length, 0);
  const late = open.filter((o) => o.late).length;
  const readyN = open.filter((o) => o.lines.some((x) => x.toSend > 0.0005 && x.ready > 0.0005)).length;
  const out = d.short.filter((x) => x.free <= 0.0005).length;
  const sum = (a, f) => a.reduce((x, y) => x + y[f], 0);
  const wk = (f) => (w ? [sum(w.days.slice(7), f), sum(w.days.slice(0, 7), f)] : [0, 0]);
  const [sentNow, sentBefore] = wk('out'); const [inNow, inBefore] = wk('in');
  const pct = (a, b) => { const p = delta(a, b); return p == null ? null : `${p >= 0 ? '+' : ''}${p}%`; };
  const chartDays = t ? (range === '7' ? t.days.slice(-7) : t.days) : null;
  const cats = t?.categories || [];
  const catTot = cats.reduce((a, c) => a + c.items, 0) || 1;
  const sites = bySite(d.queue);
  const maxSite = Math.max(1, ...sites.map((x) => x.items));
  const queue = [...open].sort((a, b) => ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : 1));
  const onRoad = [...d.road.map((x) => ({ ...x, k: 'road' })), ...d.part.map((x) => ({ ...x, k: 'part' }))];
  const TABS = [['send', 'To send', queue.length], ['road', 'On the road', onRoad.length], ['low', 'Running low', d.short.length]];
  let head2 = null; let rows = [];
  if (tab === 'send') {
    head2 = <tr><th>Site</th><th>PRN</th><th>Ready to send</th><th>Needed by</th><th aria-label="Action" /></tr>;
    rows = queue.map((o) => {
      const ls = o.lines.filter((x) => x.toSend > 0.0005); const rd = ls.filter((x) => x.ready >= x.toSend - 0.0005).length;
      return (
        <tr key={o.prn.id} className="go" onClick={() => nav(`/store/fulfil/${o.prn.id}`)}>
          <td><b>{o.prn.site}</b></td><td className="mono">{o.prn.docNo}</td>
          <td><span className="sh2-prog"><span className="bar"><i style={{ width: `${ls.length ? (rd / ls.length) * 100 : 0}%` }} /></span>{`${rd} of ${ls.length}`}</span></td>
          <td><Due need={o.prn.need} /></td>
          <td className="r"><button type="button" className="btn sm" onClick={(e) => { e.stopPropagation(); nav(rd ? `/store/dispatch/${o.prn.siteId}` : `/store/fulfil/${o.prn.id}`); }}>{rd ? 'Pack' : 'Open'}</button></td>
        </tr>
      );
    });
  } else if (tab === 'road') {
    head2 = <tr><th>Challan</th><th>Site</th><th>Vehicle</th><th>Status</th><th aria-label="Action" /></tr>;
    rows = onRoad.map((x) => {
      const dd = x.k === 'road' ? daysSince(x.sentOn) : null;
      return (
        <tr key={x.id} className="go" onClick={() => nav(`/challans/${x.id}`)}>
          <td className="mono">{x.docNo}</td><td><b>{x.to}</b></td><td>{x.vehicle || '—'}</td>
          <td>{x.k === 'part' ? <Pill tone="bad">Short at site</Pill> : dd > 3 ? <Pill tone="bad">{`${dd} days on the road`}</Pill> : <Pill tone="info">{dd ? `${dd} ${dd === 1 ? 'day' : 'days'} on the road` : 'Sent today'}</Pill>}</td>
          <td className="r"><button type="button" className="btn sm" onClick={(e) => { e.stopPropagation(); nav(`/challans/${x.id}`); }}>Open</button></td>
        </tr>
      );
    });
  } else {
    head2 = <tr><th>Item</th><th className="r">On the shelf</th><th className="r">Free</th><th>Status</th><th aria-label="Action" /></tr>;
    rows = d.short.map((x) => (
      <tr key={x.itemId} className="go" onClick={() => nav(`/stock/${x.itemId}`)}>
        <td><b>{x.name}</b><small>{x.code}</small></td><td className="r">{q(x.on, x.uom)}</td><td className="r">{q(Math.max(0, x.free), x.uom)}</td>
        <td>{x.free <= 0.0005 ? <Pill tone="bad">Out</Pill> : <Pill tone="warn">Running low</Pill>}</td>
        <td className="r"><button type="button" className="btn sm" onClick={(e) => { e.stopPropagation(); nav('/store/requests'); }}>Request</button></td>
      </tr>
    ));
  }
  const shown = all ? rows : rows.slice(0, 5);
  return (
    <>
      {ro ? null : head}
      <div className="page-body sd sh2">
        <div className="sh2-cards">
          <Card4 label="PRNs to send" v={open.length} badge={late ? `${late} late` : null} up={!late} onClick={() => nav('/store/fulfil')}
            line={`${readyN} ready to pack now`} sub={`${lines} ${lines === 1 ? 'line' : 'lines'} still to send`} />
          <Card4 label="Lines sent this week" v={sentNow} badge={pct(sentNow, sentBefore)} up={sentNow >= sentBefore} onClick={() => nav('/challans')}
            line={sentNow >= sentBefore ? 'More than last week' : 'Fewer than last week'} sub={`${sentBefore} the 7 days before`} />
          <Card4 label="Lines received this week" v={inNow} badge={pct(inNow, inBefore)} up={inNow >= inBefore} onClick={() => nav('/grns')}
            line={inNow >= inBefore ? 'More than last week' : 'Fewer than last week'} sub={`${inBefore} the 7 days before`} />
          <Card4 label="Running low" v={d.short.length} badge={out ? `${out} out` : null} up={!d.short.length} onClick={() => nav('/stock?flt=short')}
            line={out ? `${out} out of stock` : d.short.length ? 'Free stock below what PRNs need' : 'Nothing is short'} sub="Procurement watches this too" />
        </div>

        <section className="sh2-panel">
          <header><div><h3>Lines in and out</h3><small>{`Received from suppliers and sent to sites, ${range === '90' ? 'last 3 months' : range === '7' ? 'last 7 days' : 'last 30 days'}`}</small></div>
            <span className="sh2-tg">{[['90', 'Last 3 months'], ['30', 'Last 30 days'], ['7', 'Last 7 days']].map(([v, l]) => <button key={v} type="button" className={range === v ? 'on' : ''} onClick={() => setRange(v)}>{l}</button>)}</span>
          </header>
          <div className="sh2-legend"><span><i style={{ background: 'var(--brand)' }} />Sent to sites</span><span><i style={{ background: 'oklch(0.58 0.09 250)' }} />Received</span></div>
          {chartDays ? (chartDays.some((x) => x.out || x.in) ? <Area2 days={chartDays} /> : <div className="sd-empty">Nothing was sent or received in these days.</div>) : <Loading what="the chart" />}
        </section>

        <section>
          <div className="sh2-tbar">
            <span className="sh2-tabs">{TABS.map(([v, l, n]) => <button key={v} type="button" className={tab === v ? 'on' : ''} onClick={() => { setTab(v); setAll(false); }}>{l}{n ? <em>{n}</em> : null}</button>)}</span>
            <button type="button" className="btn" onClick={() => nav(tab === 'send' ? '/store/fulfil' : tab === 'road' ? '/challans' : '/stock?flt=short')}>Open full list</button>
          </div>
          <div className={`sh2-tbox${all ? ' all' : ''}`}><div className="sc"><table className="t"><thead>{head2}</thead><tbody>{shown.length ? shown : <tr><td colSpan={5} className="sd-empty">{tab === 'send' ? 'Nothing waiting to be sent.' : tab === 'road' ? 'Nothing on the road.' : 'Nothing is short.'}</td></tr>}</tbody></table></div></div>
          <div className="sh2-foot"><span>{`${shown.length} of ${rows.length} shown`}</span>{rows.length > 5 ? <button type="button" className="btn sm" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button> : null}</div>
        </section>

        <div className="sh2-two">
          <section className="sh2-panel">
            <header><div><h3>Shelf by category</h3><small>Items on the shelf</small></div></header>
            {!t ? <Loading what="the shelf" /> : cats.length ? (
              <div className="sh-cat"><Donut cats={cats} />
                <ul>{cats.map((c, i) => <li key={c.name}><i style={{ background: DONUT[i % DONUT.length] }} /><span>{c.name}</span><b>{`${Math.round((c.items / catTot) * 100)}%`}</b></li>)}</ul>
              </div>) : <div className="sd-empty">Nothing on the shelf yet.</div>}
          </section>
          <section className="sh2-panel">
            <header><div><h3>Sites waiting</h3><small>Items ready to send, site by site</small></div></header>
            {sites.length ? <div className="sh2-bars">{sites.slice(0, 6).map((x) => (
              <button key={x.id} type="button" onClick={() => nav(`/store/dispatch/${x.id}`)}>
                <span className="lab"><span>{x.site}</span><span>{`${x.ready} of ${x.items} ready`}</span></span>
                <span className="bar"><i style={{ width: `${(x.items / maxSite) * 100}%` }}><b style={{ width: `${x.items ? (x.ready / x.items) * 100 : 0}%` }} /></i></span>
              </button>
            ))}</div> : <div className="sd-empty">No site is waiting.</div>}
          </section>
        </div>

        {d.losses.length ? (
          <button type="button" className="sh-strip" onClick={() => nav('/store/losses')}>
            <Icon name="alert" size={16} /><span>{`${d.losses.length} damage & missing ${d.losses.length === 1 ? 'note is' : 'notes are'} waiting for approval`}</span><span className="sp" />{'Open →'}
          </button>
        ) : null}
      </div>
      {mark ? <MarkLoss onClose={() => setMark(false)} onSaved={r.reload} /> : null}
    </>
  );
}
