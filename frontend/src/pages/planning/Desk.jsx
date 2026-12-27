import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { canWrite, dmy } from '../../api';
import { Loading, useToast } from '../../components/ui';
import { Icon } from '../../components/icons';
import { useRo } from '../../components/proto';
import { AreaChart, CH } from '../../components/Charts';
import { M } from '../../lib/fmt';
import { stateOf, describe, routeFor, prepareBoq } from './board';
import '../../storeDash.css';

/**
 * Planning's Home (Planning prototype, 25 Dec 2026): a greeting with no line under it,
 * four number cards with trend badges, work orders in and BOQs locked week by week, and one
 * tabbed list (needs you, live) that shows five rows until you ask for all.
 */
const Card4 = ({ label, v, badge, up, line, sub, onClick }) => (
  <button type="button" className="sh2-card" onClick={onClick}>
    <span className="l">{label}</span>
    <span className="v">{v}</span>
    {badge != null ? <span className="bd"><Icon name={up ? 'trendUp' : 'trendDown'} size={13} />{badge}</span> : null}
    <span className="f1">{line}<Icon name={up ? 'trendUp' : 'trendDown'} size={15} /></span>
    <span className="f2">{sub}</span>
  </button>
);
const short = (d) => (d ? dmy(d).replace(/ \d{4}$/, '') : '—');
const weekOf = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.getTime(); };

export default function PlanningDesk() {
  const ro = useRo();
  const { user, board } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState('needs');
  const [range, setRange] = useState(12);
  const [all, setAll] = useState(false);

  const byBoq = useMemo(() => new Map(board.boqs.map((b) => [b.id, b])), [board.boqs]);
  const rows = useMemo(() => board.sites.map((s) => {
    const boq = s.boq ? byBoq.get(s.boq.id) : null;
    return { s, boq, k: stateOf(s, boq) };
  }), [board.sites, byBoq]);
  const count = (...ks) => rows.filter((r) => ks.includes(r.k)).length;
  const act = async (s, k) => {
    try { if (k === 'NOBOQ') await prepareBoq(s, nav); else nav(routeFor(s, k)); }
    catch (e) { toast(e.message, 'bad'); }
  };

  // work-order lines loaded and BOQ lines locked, as running totals by week
  const weeks = useMemo(() => {
    const now = weekOf(new Date());
    const list = Array.from({ length: range }, (_, i) => now - (range - 1 - i) * 7 * 864e5);
    const end = (t) => t + 7 * 864e5;
    const loads = board.boqs.map((b) => [b.wo_at || b.created_at, Number(b.wo_line_count) || 0])
      .concat((board.waiting || []).map((w) => [w.wo_at, Number(w.line_count) || 0]));
    const apps = board.boqs.filter((b) => b.status === 'LOCKED' && b.approval_since).map((b) => [b.approval_since, Number(b.wo_line_count) || 0]);
    const started = board.boqs.map((b) => [b.created_at, Number(b.wo_line_count) || 0]);
    const upTo = (pairs, t) => pairs.reduce((a, [d, n]) => a + (d && Date.parse(d) < end(t) ? n : 0), 0);
    const share = (pairs, t) => { const all = upTo(loads, t); return all ? Math.min(100, Math.round((upTo(pairs, t) / all) * 100)) : 0; };
    return {
      labels: list.map((t) => short(new Date(t + 12 * 36e5).toISOString().slice(0, 10))),
      started: list.map((t) => share(started, t)), approved: list.map((t) => share(apps, t)),
    };
  }, [board.boqs, board.waiting, board.sites, range]);

  const hour = new Date().getHours();
  const hello = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${user?.name ? `, ${String(user.name).split(' ')[0]}` : ''}`;
  const head = ro ? null : <PageHead title={hello}
    actions={canWrite('/sites') ? <Link className="btn pri" to="/sites/new"><Icon name="plus" size={15} />New site</Link> : null} />;
  if (!board.loaded) return <>{head}<div className="page-body"><Loading what="your sites" /></div></>;

  const live = count('LOCKED', 'AMEND');
  const value = board.sites.reduce((a, x) => a + (Number(x.workOrder?.value) || 0), 0);
  const amend = rows.filter((r) => r.k === 'AMEND');
  const overLines = amend.reduce((a, r) => a + (Number(r.s.boq?.overLines) || 0), 0);
  const worst = amend.reduce((a, r) => Math.max(a, Number(r.s.boq?.worstOverPct) || 0), 0);
  // every figure as a percentage (client, 27 Dec 2026)
  const pc = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const N = rows.length;
  const liveValue = rows.filter((r) => ['LOCKED', 'AMEND'].includes(r.k)).reduce((a, r) => a + (Number(r.s.workOrder?.value) || 0), 0);
  const woLines = rows.reduce((a, r) => a + (Number(r.s.workOrder?.lineCount) || 0), 0);
  const prepLines = rows.reduce((a, r) => a + (['LOCKED', 'AMEND'].includes(r.k) ? Number(r.s.workOrder?.lineCount) || 0 : Number(r.s.boq?.prepared) || 0), 0);
  const drafts = rows.filter((r) => r.k === 'DRAFT');
  const draftPct = drafts.length ? Math.round(drafts.reduce((a, r) => a + pc(Number(r.s.boq?.prepared) || 0, Number(r.s.boq?.ofLines) || Number(r.s.workOrder?.lineCount) || 0), 0) / drafts.length) : 0;
  const withWo = rows.filter((r) => r.s.workOrder).length;
  const liveLines = rows.filter((r) => ['LOCKED', 'AMEND'].includes(r.k)).reduce((a, r) => a + (Number(r.s.workOrder?.lineCount) || 0), 0);
  const overPct = pc(overLines, liveLines);
  const daysSince = (d) => { const n = d ? Math.max(0, Math.floor((Date.now() - Date.parse(d)) / 864e5)) : null; return n === null ? '—' : n === 0 ? 'today' : `${n} ${n === 1 ? 'day' : 'days'}`; };
  const NEED = {
    DRAFT: (r) => ['bad', `Draft, ${pc(Number(r.s.boq?.prepared) || 0, Number(r.s.boq?.ofLines) || 0)}% prepared`, `Last change ${daysSince(r.boq?.last_change)} ago`.replace('today ago', 'today'), 'Carry on'],
    AMEND: (r) => ['bad', 'Amendment due', 'Lines past the estimate', 'Amend work order'],
    RETURNED: (r) => ['bad', `Sent back by ${r.boq?.returned_by || 'the approver'}`, r.boq?.returned_note || 'Change it and lock it', 'Fix and lock'],
    NOBOQ: () => ['warn', 'BOQ not started', 'Work order waiting for a BOQ', 'Prepare BOQ'],
    NOWO: (r) => ['warn', 'No work order yet', r.s.startDate ? `Starts ${dmy(r.s.startDate)}` : 'No start date yet', 'Load work order'],
  };
  const needs = rows.filter((r) => NEED[r.k]).sort((a, b) => ['DRAFT', 'AMEND', 'RETURNED', 'NOBOQ', 'NOWO'].indexOf(a.k) - ['DRAFT', 'AMEND', 'RETURNED', 'NOBOQ', 'NOWO'].indexOf(b.k))
    .map((r) => { const [tone, pill, why, verb] = NEED[r.k](r); return { r, tone, pill, why, verb, since: daysSince(r.boq?.last_change || r.boq?.created_at) }; });
  const STAGES = [
    ['No work order', ['NOWO'], 'oklch(.82 .02 240)', 'NOWO'], ['BOQ to prepare', ['NOBOQ', 'DRAFT'], CH[3], 'DRAFT'],
    ['Sent back', ['RETURNED'], 'oklch(.68 .15 25)', 'RETURNED'], ['Live', ['LOCKED', 'AMEND'], CH[0], 'LOCKED'],
  ].map(([l, ks, c, q]) => ({ l, n: count(...ks), c, q }));
  const liveRows = rows.filter((r) => r.k === 'LOCKED');
  const TABS = [['needs', 'Needs you', needs.length], ['live', 'Live', liveRows.length]];
  let thead; let trs;
  if (tab === 'needs') {
    thead = <tr><th>Site</th><th>What is needed</th><th>Since</th><th aria-label="Action" /></tr>;
    trs = needs.map((n) => (
      <tr key={n.r.s.id} className="go" onClick={() => nav(`/sites/${n.r.s.id}`)}>
        <td><b>{n.r.s.name}</b><small>{[n.r.s.client?.name, n.r.s.branch?.name].filter(Boolean).join(' · ')}</small></td>
        <td><span className={`dk-pill ${n.tone}`}><i />{n.pill}</span><small>{n.why}</small></td>
        <td>{n.since}</td>
        <td className="r"><button type="button" className="btn sm sec" onClick={(e) => { e.stopPropagation(); act(n.r.s, n.r.k); }}>{n.verb}</button></td>
      </tr>));
  } else {
    thead = <tr><th>Site</th><th>BOQ</th><th>Contract value</th><th aria-label="Action" /></tr>;
    trs = liveRows.map((r) => (
      <tr key={r.s.id} className="go" onClick={() => nav(`/sites/${r.s.id}`)}>
        <td><b>{r.s.name}</b><small>{r.s.client?.name || ''}</small></td>
        <td className="mono">{r.s.boq?.docNo || '—'}</td>
        <td>{M(Number(r.s.workOrder?.value) || 0)}</td>
        <td className="r"><button type="button" className="btn sm sec" onClick={(e) => { e.stopPropagation(); nav(`/sites/${r.s.id}`); }}>Open</button></td>
      </tr>));
  }
  const shown = all ? trs : trs.slice(0, 5);
  return (
    <>
      {head}
      <div className="page-body sd sh2">
        <div className="sh2-cards">
          <Card4 label="Sites live" v={`${pc(live, N)}%`} badge={null} up onClick={() => nav('/sites?stage=LOCKED')}
            line={`${100 - pc(live, N)}% still on the way`} sub={`${pc(liveValue, value)}% of work order value is live`} />
          <Card4 label="BOQ lines prepared" v={`${pc(prepLines, woLines)}%`} badge={count('RETURNED') ? 'Sent back' : null} up={!count('RETURNED')}
            onClick={() => nav('/sites?stage=DRAFT')} line={drafts.length ? `Drafts are ${draftPct}% done` : 'No drafts open'} sub={`${pc(count('NOBOQ'), N)}% of sites not started`} />
          <Card4 label="Work orders loaded" v={`${pc(withWo, N)}%`} badge={null} up={pc(withWo, N) >= 80} onClick={() => nav('/sites?stage=NOWO')}
            line={`${100 - pc(withWo, N)}% of sites waiting for one`} sub={`${pc(count('NOBOQ'), withWo)}% of work orders have no BOQ`} />
          <Card4 label="Within the estimate" v={`${100 - overPct}%`} badge={overLines ? `${overPct}% past` : null} up={!overLines} onClick={() => nav('/sites?stage=AMEND')}
            line={overLines ? `${overPct}% of live lines past it` : 'Nothing past the estimate'} sub={amend.length ? (worst > 999 ? 'A line is far past it' : `Worst line ${worst.toFixed(1)}% over`) : 'All within limits'} />
        </div>
        <section className="sh2-panel">
          <header><div><h3>Work order lines turned into a BOQ</h3></div>
            <div className="sd-seg">{[[24, '6 months'], [12, '3 months'], [4, '4 weeks']].map(([n, l]) => (
              <button key={n} type="button" className={range === n ? 'on' : ''} onClick={() => setRange(n)}>{l}</button>))}</div></header>
          <div className="ch-legend"><span><i style={{ background: CH[0] }} />In a BOQ</span><span><i style={{ background: CH[1] }} />Locked</span></div>
          <AreaChart pct labels={weeks.labels} series={[{ name: 'In a BOQ', color: CH[0], v: weeks.started }, { name: 'Locked', color: CH[1], v: weeks.approved }]} />
        </section>
        <div className="ph-tabrow">
          <div className="sh2-tabs">{TABS.map(([k, l, n]) => (
            <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setAll(false); }}>{l}<em>{n}</em></button>))}</div>
          <span className="sp" />
          <button type="button" className="btn sec" onClick={() => nav('/sites')}>Open all sites</button>
        </div>
        <div className="sh2-tbox"><div className="sc"><table className="t"><thead>{thead}</thead>
          <tbody>{shown.length ? shown : <tr><td colSpan={4} className="empty">{tab === 'needs' ? 'Nothing is waiting on Planning.' : 'Nothing here.'}</td></tr>}</tbody></table></div>
        </div>
        {trs.length > 5 ? <div className="dk-more"><span>{`${shown.length} of ${trs.length} shown`}</span><button type="button" className="btn sm sec" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${trs.length}`}</button></div> : null}
        <section className="sh2-panel dk-stage">
          <header><div><h3>Sites by stage</h3></div></header>
          <div className="dk-bar">{STAGES.filter((x) => x.n).map((x) => (
            <button key={x.l} type="button" style={{ flex: x.n, background: x.c }} title={`${x.l}: ${pc(x.n, N)}%`} onClick={() => nav(`/sites?stage=${x.q}`)}>{`${pc(x.n, N)}%`}</button>))}
            {!rows.length ? <span className="muted">No sites yet.</span> : null}</div>
          <div className="ch-legend">{STAGES.map((x) => <span key={x.l}><i style={{ background: x.c }} />{`${x.l} ${pc(x.n, N)}%`}</span>)}</div>
        </section>
      </div>
    </>
  );
}
