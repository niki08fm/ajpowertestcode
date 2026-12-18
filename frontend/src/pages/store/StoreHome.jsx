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

/** A smooth line through the points (Catmull-Rom as cubic Béziers). */
const smooth = (pts) => pts.map((p, i) => {
  if (!i) return `M${p[0]},${p[1]}`;
  const p0 = pts[i - 2] || pts[i - 1]; const p1 = pts[i - 1]; const p3 = pts[i + 1] || p;
  const c1 = [p1[0] + (p[0] - p0[0]) / 6, p1[1] + (p[1] - p0[1]) / 6]; const c2 = [p[0] - (p3[0] - p1[0]) / 6, p[1] - (p3[1] - p1[1]) / 6];
  return `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p[0].toFixed(1)},${p[1].toFixed(1)}`;
}).join(' ');

/** Lines sent or received per day, as a soft area with a marker you can move along it. */
function Area({ days, k }) {
  const [at, setAt] = useState(null);
  const W = 760; const H = 330; const L = 40; const B = 28; const T = 34; const Rr = 10;
  const vals = days.map((d) => d[k]);
  const mx = Math.max(5, ...vals);
  const step = mx <= 10 ? 2 : mx <= 25 ? 5 : mx <= 60 ? 10 : mx <= 150 ? 25 : 50;
  const top = Math.ceil(mx / step) * step;
  const x = (i) => L + (i / Math.max(1, days.length - 1)) * (W - L - Rr);
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const line = smooth(pts);
  const peak = vals.reduce((m, v, i) => (v > vals[m] ? i : m), 0);
  const show = at ?? peak;
  const every = days.length > 30 ? 15 : days.length > 14 ? 5 : 2;
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  const id = `ar-${k}`;
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setAt(Math.max(0, Math.min(days.length - 1, Math.round(((px - L) / (W - L - Rr)) * (days.length - 1)))));
  };
  return (
    <svg className="sd-chart sh-area" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Lines ${k === 'out' ? 'sent' : 'received'} per day`} onMouseMove={move} onMouseLeave={() => setAt(null)}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--brand)" stopOpacity=".22" /><stop offset="1" stopColor="var(--brand)" stopOpacity="0" /></linearGradient></defs>
      {ticks.map((v) => <g key={v}><line className="gl" x1={L} x2={W - Rr} y1={y(v)} y2={y(v)} /><text x={L - 10} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
      <path d={`${line} L${x(days.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2.2" strokeLinecap="round" />
      {days.map((d, i) => ((i % every === 0 && days.length - 1 - i > every / 2) || i === days.length - 1
        ? <text key={d.date} x={x(i)} y={H - 8} textAnchor={i === days.length - 1 ? 'end' : 'middle'}>{D(d.date)}</text> : null))}
      {vals[show] != null ? (
        <g>
          <line x1={x(show)} x2={x(show)} y1={y(vals[show])} y2={y(0)} stroke="var(--brand)" strokeDasharray="3 3" strokeOpacity=".5" />
          <circle cx={x(show)} cy={y(vals[show])} r="5" fill="var(--card)" stroke="var(--brand)" strokeWidth="2.5" />
          <g transform={`translate(${Math.min(W - Rr - 60, Math.max(L + 60, x(show)))},${y(vals[show]) - 30})`}>
            <rect x="-58" y="-16" width="116" height="24" rx="6" fill="var(--ink)" />
            <text x="0" y="0" textAnchor="middle" className="tip">{`${vals[show]} ${vals[show] === 1 ? 'line' : 'lines'} · ${D(days[show].date)}`}</text>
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

/** A number card: icon, label, the number, one line under it; the first one is dark. */
const Kpi = ({ dark, icon, label, v, unit, sub, onClick, spark }) => (
  <button type="button" className={`sh-kpi${dark ? ' dark' : ''}`} onClick={onClick}>
    <span className="ic"><Icon name={icon} size={18} /></span>
    <span className="l">{label}</span>
    <span className="v">{v}<small>{unit}</small></span>
    <span className="sub">{sub}</span>
    {spark ? <span className="sp">{spark}</span> : null}
  </button>
);
const Spark = ({ a }) => {
  if (!a || a.length < 2 || !a.some((v) => v)) return null;
  const w = 96; const h = 40; const mx = Math.max(...a, 1);
  const pts = a.map((v, i) => [(i / (a.length - 1)) * (w - 4) + 2, h - 4 - (v / mx) * (h - 10)]);
  return <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><path d={`${smooth(pts)} L${w - 2},${h} L2,${h} Z`} className="f" /><path d={smooth(pts)} className="s" /></svg>;
};
const delta = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);

/**
 * The store's Home: four numbers, how many lines went out and came in,
 * the shelf by category, then what to send next, what is on the road and
 * what is running low. Simple on purpose: one look tells the day.
 */
export default function StoreHome() {
  const ro = useRo();
  const nav = useNavigate();
  const qs = useStoreQs();
  const { user: me } = useApp();
  const [days, setDays] = useState('14');
  const [k, setK] = useState('out');
  const [mark, setMark] = useState(false);
  const r = useApi(`/storeops/home?${qs}`, [qs]);
  const tr = useApi(`/storeops/trends?${qs}${qs ? '&' : ''}days=${days}`, [qs, days]);
  const t14 = useApi(`/storeops/trends?${qs}${qs ? '&' : ''}days=14`, [qs]);
  const now = new Date();
  const hour = now.getHours();
  const hello = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${me?.name ? `, ${String(me.name).split(' ')[0]}` : ''}`;
  const head = <PageHead title={hello} sub={`${DAYS[now.getDay()]}, ${now.getDate()} ${MON[now.getMonth()]}${r.data ? ` · ${r.data.store.name}` : ''}`}
    actions={<>
      <button type="button" className="sk-ibtn" onClick={() => setMark(true)}><Icon name="alert" size={15} />Report damage</button>
      <button type="button" className="sk-ibtn dark" onClick={() => nav('/store/dispatch')}><Icon name="truck" size={15} />{'Pack & dispatch'}</button>
    </>} />;
  if (r.error) return <>{ro ? null : head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{ro ? null : head}<div className="page-body"><Loading what="the store" /></div></>;
  const d = r.data; const t = tr.data; const w = t14.data;
  const open = d.queue.filter((o) => ['ready', 'wait', 'held'].includes(o.key));
  const lines = open.reduce((a, o) => a + o.lines.filter((x) => x.toSend > 0.0005).length, 0);
  const late = open.filter((o) => o.late).length;
  const slow = d.road.filter((x) => daysSince(x.sentOn) > 3).length;
  const out = d.short.filter((x) => x.free <= 0.0005).length;
  const sum = (a, f) => a.reduce((x, y) => x + y[f], 0);
  const wk = (f) => (w ? [sum(w.days.slice(7), f), sum(w.days.slice(0, 7), f)] : [0, 0]);
  const [sentNow, sentBefore] = wk('out'); const [inNow, inBefore] = wk('in');
  const trend = (a, b) => { const p = delta(a, b); return p == null ? 'last 7 days' : <><b className={p >= 0 ? 'up' : 'down'}>{`${p >= 0 ? '↑' : '↓'} ${Math.abs(p)}%`}</b>{' vs the 7 days before'}</>; };
  const queue = [...open].sort((a, b) => ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : 1)).slice(0, 5);
  const onRoad = [...d.road.map((x) => ({ ...x, k: 'road' })), ...d.part.map((x) => ({ ...x, k: 'part' }))].slice(0, 5);
  const cats = t?.categories || [];
  const catTot = cats.reduce((a, c) => a + c.items, 0) || 1;
  return (
    <>
      {ro ? null : head}
      <div className="page-body sd sh">
        <div className="sh-kpis">
          <Kpi dark icon="clipboard" label="To send" v={open.length} unit={open.length === 1 ? 'PRN' : 'PRNs'} onClick={() => nav('/store/fulfil')}
            sub={<>{`${lines} lines`}{late ? <> · <b className="down">{`${late} late`}</b></> : null}</>} />
          <Kpi icon="truck" label="Lines sent" v={sentNow} unit="this week" onClick={() => nav('/challans')} sub={trend(sentNow, sentBefore)} spark={<Spark a={w?.days.map((x) => x.out)} />} />
          <Kpi icon="download" label="Lines received" v={inNow} unit="this week" onClick={() => nav('/grns')} sub={trend(inNow, inBefore)} spark={<Spark a={w?.days.map((x) => x.in)} />} />
          <Kpi icon="alert" label="Running low" v={d.short.length} unit="items" onClick={() => nav('/stock?flt=short')}
            sub={out ? <><b className="down">{out}</b> out of stock</> : 'free stock below what PRNs need'} />
        </div>

        <div className="sh-row">
          <section className="sh-card wide">
            <header><span className="hi"><Icon name="chart" size={16} /></span><span><h3>Lines in and out</h3><small>{`last ${days} days`}</small></span><span className="sp" />
              <span className="sh-seg">{[['out', 'Sent'], ['in', 'Received']].map(([kk, l]) => <button key={kk} type="button" className={k === kk ? 'on' : ''} onClick={() => setK(kk)}>{l}</button>)}</span>
              <select className="sh-sel" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Period"><option value="14">Last 14 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select>
            </header>
            <div className="bd">{t ? (t.days.some((x) => x[k]) ? <Area days={t.days} k={k} /> : <div className="sd-empty">{`Nothing was ${k === 'out' ? 'sent' : 'received'} in these days.`}</div>) : <Loading what="the chart" />}</div>
          </section>
          <section className="sh-card side">
            <header><span className="hi"><Icon name="cube" size={16} /></span><span><h3>Shelf by category</h3><small>items on the shelf</small></span></header>
            <div className="bd">{!t ? <Loading what="the shelf" /> : cats.length ? (
              <div className="sh-cat"><Donut cats={cats} />
                <ul>{cats.map((c, i) => <li key={c.name}><i style={{ background: DONUT[i % DONUT.length] }} /><span>{c.name}</span><b>{`${Math.round((c.items / catTot) * 100)}%`}</b></li>)}</ul>
              </div>) : <div className="sd-empty">Nothing on the shelf yet.</div>}</div>
          </section>
        </div>

        <div className="sh-row three">
          <section className="sh-card">
            <header><span className="hi"><Icon name="clipboard" size={16} /></span><h3>To send next</h3><span className="sp" /><button type="button" className="lnk" onClick={() => nav('/store/fulfil')}>{'View all →'}</button></header>
            {queue.length ? <div className="sh-list">{queue.map((o) => {
              const ls = o.lines.filter((x) => x.toSend > 0.0005); const rd = ls.filter((x) => x.ready >= x.toSend - 0.0005).length;
              return (
                <button key={o.prn.id} type="button" className="sh-li" onClick={() => nav(rd ? `/store/dispatch/${o.prn.siteId}` : `/store/fulfil/${o.prn.id}`)}>
                  <span className="av">{String(o.prn.site).split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase()}</span>
                  <span className="t"><b>{o.prn.site}</b><small>{`${o.prn.docNo} · ${rd}/${ls.length} ready`}</small></span>
                  <Due need={o.prn.need} />
                </button>
              );
            })}</div> : <div className="sd-empty">Nothing waiting to be sent.</div>}
          </section>
          <section className="sh-card">
            <header><span className="hi"><Icon name="truck" size={16} /></span><h3>On the road</h3><span className="sp" /><button type="button" className="lnk" onClick={() => nav('/challans')}>{'View all →'}</button></header>
            {onRoad.length ? <div className="sh-list">{onRoad.map((x) => {
              const dd = x.k === 'road' ? daysSince(x.sentOn) : null;
              return (
                <button key={x.id} type="button" className="sh-li" onClick={() => nav(`/challans/${x.id}`)}>
                  <span className="av blue"><Icon name="truck" size={15} /></span>
                  <span className="t"><b>{x.to}</b><small>{`${x.docNo}${x.vehicle ? ` · ${x.vehicle}` : ''}`}</small></span>
                  {x.k === 'part' ? <Pill tone="bad">Short at site</Pill> : dd > 3 ? <Pill tone="bad">{`${dd} days`}</Pill> : <Pill tone="info">{dd ? `${dd} ${dd === 1 ? 'day' : 'days'}` : 'Today'}</Pill>}
                </button>
              );
            })}</div> : <div className="sd-empty">{slow ? '' : 'Nothing on the road.'}</div>}
          </section>
          <section className="sh-card">
            <header><span className="hi"><Icon name="alert" size={16} /></span><h3>Running low</h3><span className="sp" /><button type="button" className="lnk" onClick={() => nav('/stock?flt=short')}>{'View all →'}</button></header>
            {d.short.length ? <div className="sh-list">{d.short.slice(0, 5).map((x) => (
              <button key={x.itemId} type="button" className="sh-li" onClick={() => nav(`/stock/${x.itemId}`)}>
                <span className="av red"><Icon name="box" size={15} /></span>
                <span className="t"><b>{x.name}</b><small>{`${x.code} · ${q(x.on, x.uom)} on the shelf${x.aside > 0.0005 ? `, ${q(x.aside, x.uom)} set aside` : ''}`}</small></span>
                {x.free <= 0.0005 ? <Pill tone="bad">Out</Pill> : <Pill tone="warn">{`${q(x.free, x.uom)} free`}</Pill>}
              </button>
            ))}</div> : <div className="sd-empty">Nothing is short. Procurement watches this too.</div>}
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
