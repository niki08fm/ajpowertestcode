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
 * four number cards with trend badges, BOQs started and approved week by week, and one
 * tabbed list (needs you, with approval, live) that shows five rows until you ask for all.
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

  // work-order lines loaded and BOQ lines approved, as running totals by week
  const weeks = useMemo(() => {
    const now = weekOf(new Date());
    const list = Array.from({ length: range }, (_, i) => now - (range - 1 - i) * 7 * 864e5);
    const end = (t) => t + 7 * 864e5;
    const loads = board.boqs.map((b) => [b.wo_at || b.created_at, Number(b.wo_line_count) || 0])
      .concat((board.waiting || []).map((w) => [w.wo_at, Number(w.line_count) || 0]));
    const apps = board.boqs.filter((b) => b.status === 'LOCKED' && b.approval_since).map((b) => [b.approval_since, Number(b.wo_line_count) || 0]);
    const upTo = (pairs, t) => pairs.reduce((a, [d, n]) => a + (d && Date.parse(d) < end(t) ? n : 0), 0);
    return {
      labels: list.map((t) => short(new Date(t + 12 * 36e5).toISOString().slice(0, 10))),
      loaded: list.map((t) => upTo(loads, t)), approved: list.map((t) => upTo(apps, t)),
    };
  }, [board.boqs, board.waiting, board.sites, range]);

  const hour = new Date().getHours();
  const hello = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${user?.name ? `, ${String(user.name).split(' ')[0]}` : ''}`;
  const head = ro ? null : <PageHead title={hello}
    actions={canWrite('/sites') ? <Link className="btn pri" to="/sites/new"><Icon name="plus" size={15} />New site</Link> : null} />;
  if (!board.loaded) return <>{head}<div className="page-body"><Loading what="your sites" /></div></>;

  const live = count('LOCKED', 'AMEND');
  const onWay = rows.length - live;
  const value = board.sites.reduce((a, x) => a + (Number(x.workOrder?.value) || 0), 0);
  const withAppr = rows.filter((r) => r.k === 'SUBMITTED');
  const gmN = withAppr.filter((r) => Number(r.s.boq?.approval?.level) !== 2).length;
  const amend = rows.filter((r) => r.k === 'AMEND');
  const overLines = amend.reduce((a, r) => a + (Number(r.s.boq?.overLines) || 0), 0);
  const worst = amend.reduce((a, r) => Math.max(a, Number(r.s.boq?.worstOverPct) || 0), 0);
  const lastWk = board.boqs.filter((b) => Date.parse(b.wo_at || b.created_at) > Date.now() - 30 * 864e5).length;
  const daysSince = (d) => { const n = d ? Math.max(0, Math.floor((Date.now() - Date.parse(d)) / 864e5)) : null; return n === null ? '—' : n === 0 ? 'today' : `${n} ${n === 1 ? 'day' : 'days'}`; };
  const NEED = {
    DRAFT: (r) => ['bad', `Draft, ${r.s.boq?.prepared || 0} of ${r.s.boq?.ofLines || 0} lines prepared`, `Last change ${daysSince(r.boq?.last_change)} ago`.replace('today ago', 'today'), 'Carry on'],
    AMEND: (r) => ['bad', 'Amendment due', `${r.s.boq?.overLines || 0} ${Number(r.s.boq?.overLines) === 1 ? 'line' : 'lines'} past the estimate`, 'Amend BOQ'],
    RETURNED: (r) => ['bad', `Sent back by ${r.boq?.returned_by || 'the approver'}`, r.boq?.returned_note || 'Change it and send it again', 'Fix and resend'],
    NOBOQ: (r) => ['warn', 'BOQ not started', `${r.s.workOrder?.lineCount || 0} work-order lines waiting`, 'Prepare BOQ'],
    NOWO: (r) => ['warn', 'No work order yet', r.s.startDate ? `Starts ${dmy(r.s.startDate)}` : 'No start date yet', 'Load work order'],
  };
  const needs = rows.filter((r) => NEED[r.k]).sort((a, b) => ['DRAFT', 'AMEND', 'RETURNED', 'NOBOQ', 'NOWO'].indexOf(a.k) - ['DRAFT', 'AMEND', 'RETURNED', 'NOBOQ', 'NOWO'].indexOf(b.k))
    .map((r) => { const [tone, pill, why, verb] = NEED[r.k](r); return { r, tone, pill, why, verb, since: daysSince(r.boq?.last_change || r.boq?.created_at) }; });
  const STAGES = [
    ['No work order', ['NOWO'], 'oklch(.82 .02 240)', 'NOWO'], ['BOQ to prepare', ['NOBOQ', 'DRAFT'], CH[3], 'DRAFT'],
    ['Sent back', ['RETURNED'], 'oklch(.68 .15 25)', 'RETURNED'], ['With approval', ['SUBMITTED'], CH[2], 'SUBMITTED'], ['Live', ['LOCKED', 'AMEND'], CH[0], 'LOCKED'],
  ].map(([l, ks, c, q]) => ({ l, n: count(...ks), c, q }));
  const liveRows = rows.filter((r) => r.k === 'LOCKED');
  const TABS = [['needs', 'Needs you', needs.length], ['appr', 'With approval', withAppr.length], ['live', 'Live', liveRows.length]];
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
    const list = tab === 'appr' ? withAppr : liveRows;
    thead = <tr><th>Site</th><th>BOQ</th><th>{tab === 'appr' ? 'With' : 'Contract value'}</th><th aria-label="Action" /></tr>;
    trs = list.map((r) => (
      <tr key={r.s.id} className="go" onClick={() => nav(`/sites/${r.s.id}`)}>
        <td><b>{r.s.name}</b><small>{r.s.client?.name || ''}</small></td>
        <td className="mono">{r.s.boq?.docNo || '—'}</td>
        <td>{tab === 'appr' ? describe(r.s, r.boq).hint : M(Number(r.s.workOrder?.value) || 0)}</td>
        <td className="r"><button type="button" className="btn sm sec" onClick={(e) => { e.stopPropagation(); nav(`/sites/${r.s.id}`); }}>Open</button></td>
      </tr>));
  }
  const shown = all ? trs : trs.slice(0, 5);
  return (
    <>
      {head}
      <div className="page-body sd sh2">
        <div className="sh2-cards">
          <Card4 label="Projects" v={rows.length} badge={lastWk ? `+${lastWk}` : null} up onClick={() => nav('/sites')}
            line={`${onWay} on the way to live`} sub={`${M(value)} in work orders`} />
          <Card4 label="BOQs to prepare" v={count('NOWO', 'NOBOQ', 'DRAFT')} badge={count('RETURNED') ? `${count('RETURNED')} sent back` : null} up={!count('RETURNED')}
            onClick={() => nav('/sites?stage=DRAFT')} line={`${count('NOWO', 'NOBOQ')} not started yet`} sub={`${count('DRAFT')} ${count('DRAFT') === 1 ? 'draft' : 'drafts'} in progress`} />
          <Card4 label="With approval" v={withAppr.length} badge={null} up onClick={() => nav('/sites?stage=SUBMITTED')}
            line={withAppr.length ? `${gmN} with the GM` : 'Nothing waiting'} sub={`${withAppr.length - gmN} with Management`} />
          <Card4 label="Amendments due" v={amend.length} badge={amend.length ? (worst > 999 ? `${overLines} ${overLines === 1 ? 'line' : 'lines'}` : `+${worst.toFixed(1)}%`) : null} up={!amend.length} onClick={() => nav('/sites?stage=AMEND')}
            line={amend.length ? 'Past the estimate' : 'Nothing past the estimate'} sub={amend.length ? `${overLines} ${overLines === 1 ? 'line' : 'lines'} held at site` : 'All within limits'} />
        </div>
        <section className="sh2-panel">
          <header><div><h3>Work orders in, BOQs approved</h3></div>
            <div className="sd-seg">{[[24, '6 months'], [12, '3 months'], [4, '4 weeks']].map(([n, l]) => (
              <button key={n} type="button" className={range === n ? 'on' : ''} onClick={() => setRange(n)}>{l}</button>))}</div></header>
          <div className="ch-legend"><span><i style={{ background: CH[0] }} />Work-order lines loaded</span><span><i style={{ background: CH[1] }} />BOQ lines approved</span></div>
          <AreaChart labels={weeks.labels} series={[{ name: 'Work-order lines loaded', color: CH[0], v: weeks.loaded }, { name: 'BOQ lines approved', color: CH[1], v: weeks.approved }]} />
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
            <button key={x.l} type="button" style={{ flex: x.n, background: x.c }} title={`${x.l}: ${x.n}`} onClick={() => nav(`/sites?stage=${x.q}`)}>{x.n}</button>))}
            {!rows.length ? <span className="muted">No sites yet.</span> : null}</div>
          <div className="ch-legend">{STAGES.map((x) => <span key={x.l}><i style={{ background: x.c }} />{x.l}</span>)}</div>
        </section>
      </div>
    </>
  );
}
