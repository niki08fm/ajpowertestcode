import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { useRo } from '../../components/proto';
import { Icon } from '../../components/icons';
import { D, todayIso } from '../../lib/fmt';
import { MarkLoss, ageText, daysSince, q, useStoreQs } from './common';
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

function Bars({ days }) {
  const W = 760; const H = 230; const L = 34; const B = 26; const T = 12;
  const mx = Math.max(10, ...days.map((d) => Math.max(d.out, d.in)));
  const step = mx <= 20 ? 5 : mx <= 60 ? 20 : mx <= 200 ? 50 : 100;
  const top = Math.ceil(mx / step) * step;
  const cw = (W - L - 8) / days.length;
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const every = days.length > 30 ? 14 : days.length > 14 ? 5 : 1;
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  const peak = days.reduce((a, d, i) => (d.out > days[a].out ? i : a), 0);
  return (
    <svg className="sd-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Lines sent and received per day">
      {ticks.map((v) => <g key={v}><line className="gl" x1={L} x2={W - 6} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
      {days.map((d, i) => {
        const x = L + i * cw + cw * 0.16; const bw = Math.max(2, cw * 0.32);
        return (
          <g key={d.date}>
            <rect x={x} y={y(d.out)} width={bw} height={Math.max(0, y(0) - y(d.out))} rx={Math.min(3, bw / 2)} fill="var(--brand)"><title>{`${D(d.date)} · ${d.out} lines sent`}</title></rect>
            <rect x={x + bw + 1} y={y(d.in)} width={bw} height={Math.max(0, y(0) - y(d.in))} rx={Math.min(3, bw / 2)} fill="oklch(0.72 0.05 240)"><title>{`${D(d.date)} · ${d.in} lines received`}</title></rect>
            {(i % every === 0 && days.length - 1 - i >= every / 2) || i === days.length - 1 ? <text x={i === days.length - 1 && days.length > 14 ? W - 6 : L + i * cw + cw / 2} y={H - 8} textAnchor={i === days.length - 1 && days.length > 14 ? 'end' : 'middle'} className={i === days.length - 1 ? 'now' : ''}>{days.length > 14 ? D(d.date) : Number(d.date.slice(8))}</text> : null}
          </g>
        );
      })}
      {days[peak].out ? <text x={L + peak * cw + cw * 0.16 + Math.max(2, cw * 0.32) / 2} y={y(days[peak].out) - 6} textAnchor="middle" className="now">{days[peak].out}</text> : null}
      <line className="ax" x1={L} x2={W - 6} y1={y(0)} y2={y(0)} />
    </svg>
  );
}

function Gauge({ p }) {
  const r = 70; const cx = 90; const cy = 86; const a = Math.PI * (1 - p);
  const x = cx + r * Math.cos(a); const y = cy - r * Math.sin(a);
  return (
    <svg viewBox="0 0 180 96" className="sd-gauge-svg" aria-hidden="true">
      <path d="M20 86 A70 70 0 0 1 160 86" fill="none" stroke="var(--soft)" strokeWidth="14" strokeLinecap="round" />
      {p > 0.001 ? <path d={`M20 86 A70 70 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`} fill="none" stroke={p >= 0.8 ? 'var(--g)' : p >= 0.5 ? 'var(--y)' : 'var(--red)'} strokeWidth="14" strokeLinecap="round" /> : null}
    </svg>
  );
}

const Spark = ({ a }) => {
  const w = 90; const h = 26; const mx = Math.max(...a, 1);
  const pts = a.map((v, i) => `${(i / (a.length - 1)) * (w - 4) + 2},${h - 3 - (v / mx) * (h - 6)}`);
  const last = pts[pts.length - 1].split(',');
  return <svg className="sd-spark" viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><polyline points={pts.join(' ')} fill="none" /><circle cx={last[0]} cy={last[1]} r="2.6" /></svg>;
};

/**
 * The store's Home: what to send, what is ready, on the road, coming in
 * and running low; then how the store has been doing — lines in and out,
 * PRNs sent on time, PRNs waiting by age, the shelf by category and what
 * was sent most. Damage and missing waiting for approval stays here too.
 */
export default function StoreHome() {
  const ro = useRo();
  const nav = useNavigate();
  const qs = useStoreQs();
  const { user: me } = useApp();
  const [days, setDays] = useState('14');
  const [mark, setMark] = useState(false);
  const r = useApi(`/storeops/home?${qs}`, [qs]);
  const tr = useApi(`/storeops/trends?${qs}${qs ? '&' : ''}days=${days}`, [qs, days]);
  const now = new Date();
  const hour = now.getHours();
  const hello = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${me?.name ? `, ${String(me.name).split(' ')[0]}` : ''}`;
  const head = <PageHead title={hello} sub={`${DAYS[now.getDay()]}, ${now.getDate()} ${MON[now.getMonth()]}${r.data ? ` · ${r.data.store.name}` : ''}`}
    actions={<div className="sd-seg" role="group" aria-label="Period">{[['14', '14 days'], ['30', '30 days'], ['90', '90 days']].map(([k, l]) => <button key={k} type="button" className={days === k ? 'on' : ''} aria-pressed={days === k ? 'true' : 'false'} onClick={() => setDays(k)}>{l}</button>)}</div>} />;
  if (r.error) return <>{ro ? null : head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{ro ? null : head}<div className="page-body"><Loading what="the store" /></div></>;
  const d = r.data; const t = tr.data;
  const open = d.queue.filter((o) => ['ready', 'wait', 'held'].includes(o.key));
  const lines = open.reduce((a, o) => a + o.lines.filter((x) => x.toSend > 0.0005).length, 0);
  const late = open.filter((o) => o.late).length;
  const readyAll = open.filter((o) => o.lines.filter((x) => x.toSend > 0.0005).every((x) => x.ready >= x.toSend - 0.0005)).length;
  const slow = d.road.filter((x) => daysSince(x.sentOn) > 3).length;
  const dueToday = d.inbound.filter((x) => x.expected === todayIso()).length;
  const lateIn = d.inbound.filter((x) => x.late).length;
  const out = d.short.filter((x) => x.free <= 0.0005).length;
  const sites = bySite(d.queue);
  const queue = [...open].sort((a, b) => ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : 1)).slice(0, 8);
  const kpi = (k, label, v, unit, color, sub, go) => (
    <button key={k} type="button" className="sd-k" onClick={go}><span className="l"><i style={{ background: color }} />{label}</span><span className="v">{v}<small>{unit}</small></span><span className="sub">{sub}</span></button>
  );
  const ageTone = (i) => (i === 3 ? 'var(--red)' : i === 2 ? 'var(--y)' : 'var(--brand)');
  const ageMax = t ? Math.max(1, ...t.ages.map((a) => a.n)) : 1;
  const ot = t?.onTime; const otP = ot && !ot.none ? ot.on / Math.max(1, ot.on + ot.late) : 0;
  return (
    <>
      {ro ? null : head}
      <div className="page-body sd">
        <div className="sd-band">
          {kpi('send', 'To send', open.length, open.length === 1 ? 'PRN' : 'PRNs', 'var(--brand)', <>{`${lines} lines`}{late ? <> · <b className="bad">{`${late} late`}</b></> : null}</>, () => nav('/store/fulfil'))}
          {kpi('ready', 'Ready now', readyAll, readyAll === 1 ? 'PRN' : 'PRNs', 'var(--g)', 'everything on the shelf', () => nav('/store/dispatch'))}
          {kpi('road', 'On the road', d.road.length + d.part.length, 'challans', 'oklch(0.50 0.15 255)', <>{d.part.length ? <><b className="bad">{d.part.length}</b> part received · </> : null}{slow ? <><b className="bad">{slow}</b> over 3 days</> : 'none over 3 days'}</>, () => nav('/challans'))}
          {kpi('in', 'Coming in', d.inbound.length, d.inbound.length === 1 ? 'order' : 'orders', 'oklch(0.55 0.04 240)', <>{dueToday ? `${dueToday} due today` : 'none due today'}{lateIn ? <> · <b className="bad">{`${lateIn} late`}</b></> : null}</>, () => nav('/grns'))}
          {kpi('low', 'Running low', d.short.length, 'items', 'var(--red)', out ? `${out} out of stock` : 'free stock below what PRNs need', () => nav('/stock?flt=short'))}
        </div>

        <section className="sd-pane">
          <header><h3>Ready to pack</h3><small>site by site · one challan each</small><button type="button" className="lnk" onClick={() => nav('/store/dispatch')}>{'Pack & dispatch →'}</button></header>
          {sites.length ? (
            <div className="sd-tiles">{sites.slice(0, 4).map((s) => (
              <button key={s.id} type="button" className="sd-tile" onClick={() => nav(s.ready ? `/store/dispatch/${s.id}` : '/store/dispatch')}>
                <span className="a"><b>{s.site}</b><Due need={s.need} /></span>
                <span className="m">{`${s.prns.length} ${s.prns.length === 1 ? 'PRN' : 'PRNs'} · ${s.items} ${s.items === 1 ? 'item' : 'items'}`}</span>
                <span className="r"><span className="sd-bar"><i style={{ width: `${s.items ? (s.ready / s.items) * 100 : 0}%` }} className={s.ready < s.items ? 'part' : ''} /></span>{`${s.ready}/${s.items} ready`}</span>
                <span className="go">{s.ready ? `Pack for ${s.site.split(/[·,]/)[0].trim()} →` : 'Waiting for stock'}</span>
              </button>))}
            </div>
          ) : <div className="sd-empty">Nothing to send. PRNs Procurement gives the store show here, site by site.</div>}
        </section>

        <div className="sd-grid">
          <section className="sd-pane s8">
            <header><h3>Lines in and out</h3><small>{`last ${days} days`}</small><span className="sd-lg"><span><i style={{ background: 'var(--brand)' }} />Sent to sites</span><span><i style={{ background: 'oklch(0.72 0.05 240)' }} />Received from suppliers</span></span></header>
            <div className="bd">{t ? (t.days.some((x) => x.out || x.in) ? <Bars days={t.days} /> : <div className="sd-empty">Nothing went in or out in these days.</div>) : <Loading what="the chart" />}</div>
          </section>
          <section className="sd-pane s4">
            <header><h3>PRNs sent on time</h3><small>{`last ${days} days`}</small></header>
            <div className="bd">{!t ? <Loading what="the figure" /> : ot.none ? <div className="sd-empty">No PRNs with a needed-by date were sent in these days.</div> : (
              <>
                <div className="sd-gauge"><Gauge p={otP} /><b>{`${Math.round(otP * 100)}%`}</b><small>sent by the date the site needed</small></div>
                <div className="sd-mini3"><div><b>{ot.on}</b>sent on time</div><div><b>{ot.late}</b>sent late</div><div><b>{ot.avgWait != null ? `${ot.avgWait} d` : '—'}</b>average wait</div></div>
              </>
            )}</div>
          </section>

          <section className="sd-pane s8">
            <header><h3>To send next</h3><small>oldest need first</small><button type="button" className="lnk" onClick={() => nav('/store/fulfil')}>{`All ${open.length} PRNs →`}</button></header>
            {queue.length ? (
              <table className="sd-t">
                <thead><tr><th>PRN</th><th>Site</th><th>Needed</th><th className="r">Ready on shelf</th><th /></tr></thead>
                <tbody>{queue.map((o) => {
                  const ls = o.lines.filter((x) => x.toSend > 0.0005); const rd = ls.filter((x) => x.ready >= x.toSend - 0.0005).length;
                  return (
                    <tr key={o.prn.id} onClick={() => nav(`/store/fulfil/${o.prn.id}`)}>
                      <td className="no">{o.prn.docNo}</td><td>{o.prn.site}</td><td><Due need={o.prn.need} /></td>
                      <td className="r"><span className="rb"><span className="sd-bar w"><i style={{ width: `${ls.length ? (rd / ls.length) * 100 : 0}%` }} className={rd < ls.length ? 'part' : ''} /></span>{`${rd}/${ls.length}`}</span></td>
                      <td className="r">{rd ? <button type="button" className="lnk" onClick={(e) => { e.stopPropagation(); nav(`/store/dispatch/${o.prn.siteId}`); }}>{'Pack →'}</button> : <span className="muted">waiting</span>}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            ) : <div className="sd-empty">Nothing waiting to be sent.</div>}
          </section>
          <section className="sd-pane s4">
            <header><h3>PRNs waiting, by age</h3><small>since the PRN date</small></header>
            <div className="bd">{!t ? <Loading what="the ages" /> : (
              <>
                <div className="sd-ages">{t.ages.map((a, i) => (
                  <div key={a.k} className="row"><span>{a.label}</span><span className="track"><i style={{ width: `${(a.n / ageMax) * 100}%`, background: ageTone(i) }} /></span><b>{a.n}</b></div>))}
                </div>
                {t.longest.length ? <><div className="sd-sec">Waiting longest</div>{t.longest.map((x) => (
                  <button key={x.id} type="button" className="sd-mv two" onClick={() => nav(`/store/fulfil/${x.id}`)}>
                    <span><b>{x.docNo}</b><small>{`${x.site}${x.notReady ? ` · ${x.notReady} ${x.notReady === 1 ? 'line' : 'lines'} not on the shelf` : ' · all on the shelf'}`}</small></span>
                    <span className={`n${x.days > 7 ? ' bad' : ''}`}>{x.days === 0 ? 'today' : `${x.days} ${x.days === 1 ? 'day' : 'days'}`}</span></button>))}</> : null}
              </>
            )}</div>
          </section>

          <section className="sd-pane s6">
            <header><h3>Stock by category</h3><small>share of each item, averaged</small><span className="sd-lg"><span><i style={{ background: 'var(--g)' }} />Free</span><span><i style={{ background: 'oklch(0.50 0.15 255)' }} />Set aside</span><span><i style={{ background: 'var(--y)' }} />Under review</span></span></header>
            <div className="bd">{!t ? <Loading what="the shelf" /> : t.categories.length ? t.categories.map((c) => (
              <div key={c.name} className="sd-hb"><span title={`${c.items} items`}>{c.name}</span>
                <span className="bar3"><i style={{ flex: c.free, background: 'var(--g)' }} /><i style={{ flex: c.aside, background: 'oklch(0.50 0.15 255)' }} /><i style={{ flex: c.review, background: 'var(--y)' }} /></span>
                <span>{`${Math.round(c.free)}% free`}</span></div>)) : <div className="sd-empty">Nothing on the shelf yet.</div>}</div>
          </section>
          <section className="sd-pane s6">
            <header><h3>Sent most</h3><small>{`by quantity · last ${days} days`}</small><button type="button" className="lnk" onClick={() => nav('/stock')}>{'Stock →'}</button></header>
            <div className="bd">{!t ? <Loading what="the list" /> : t.movers.length ? t.movers.map((x) => (
              <button key={x.itemId} type="button" className="sd-mv" onClick={() => nav(`/stock/${x.itemId}`)}>
                <span><b>{x.name}</b><small>{x.code}</small></span><Spark a={x.buckets} /><span className="n">{q(x.qty, x.uom)}</span></button>)) : <div className="sd-empty">Nothing was sent in these days.</div>}</div>
          </section>

          <section className="sd-pane s12">
            <header><h3>Damage &amp; missing waiting</h3><small>Procurement checks, Management approves, then the stock changes</small><button type="button" className="lnk" onClick={() => setMark(true)}>Report damage</button></header>
            {d.losses.length ? (
              <div className="bd sd-loss">{d.losses.map((x) => (
                <button key={x.id} type="button" className="sd-mv two" onClick={() => nav(`/store/losses/${x.id}`)}>
                  <span><b>{`${x.docNo} · ${x.what || ''}`}</b><small>{`${x.level === 1 ? 'With Procurement to check' : 'With Management to approve'} · reported ${ageText(x.reportedOn)}`}</small></span>
                  <Icon name="chevronRight" size={16} /></button>))}</div>
            ) : <div className="sd-empty">Nothing waiting for approval.</div>}
          </section>
        </div>
      </div>
      {mark ? <MarkLoss onClose={() => setMark(false)} onSaved={r.reload} /> : null}
    </>
  );
}


