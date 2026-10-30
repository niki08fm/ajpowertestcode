import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { canWrite, withBranch } from '../../api';
import { useApi, Loading, Status, useToast } from '../../components/ui';
import Desk, { CustomizeButton } from '../../components/Desk';
import { Icon } from '../../components/icons';
import {
  STEPS, stateOf, position, describe, ACT, routeFor, prepareBoq, needsOf, deskOrder, readPins,
} from './board';

/**
 * Planning's Home (design/prototype) — what Planning must move today.
 *
 * Standard parts: every site not yet ready for PRNs as one track across
 * the five steps; what needs Planning's hands (sent back, overdue,
 * waiting); the BOQs that need an amendment. Customize adds Planning
 * numbers, pinned sites and the live movement on Planning's documents.
 * Ready sites are not on the track: there is nothing to do on them.
 */

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
const today = () => new Date().toLocaleDateString('en-IN', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});
const clock = (t) => {
  const d = new Date(t);
  const same = d.toDateString() === new Date().toDateString();
  const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return same ? hm : `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })} ${hm}`;
};
const feedTone = (a) => (/return|sent back/i.test(a) ? 'r'
  : /approved|signed|locked|created/i.test(a) ? 'g' : /amend/i.test(a) ? 'y' : '');

export default function PlanningDesk() {
  const { user, branchName, branchId, board } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const [customizing, setCustomizing] = useState(false);

  const byBoq = useMemo(() => new Map(board.boqs.map((b) => [b.id, b])), [board.boqs]);
  const rows = useMemo(() => board.sites.map((s) => {
    const boq = s.boq ? byBoq.get(s.boq.id) : null;
    return { s, boq, k: stateOf(s, boq), pos: position(s, boq) };
  }), [board.sites, byBoq]);

  const act = async (r) => {
    try {
      if (r.k === 'NOBOQ') await prepareBoq(r.s, nav);
      else nav(routeFor(r.s, r.k));
    } catch (e) { toast(e.message, 'bad'); }
  };

  const active = rows.filter((r) => r.k !== 'LOCKED').sort(deskOrder);
  const amends = active.filter((r) => r.k === 'AMEND');
  const shown = active.filter((r) => r.k !== 'AMEND');
  const ready = rows.filter((r) => r.k === 'LOCKED').length;
  // how many sites stand at each step (ready counts the locked ones)
  const at = (n) => rows.filter((r) => (n === 4
    ? r.pos.idx === 4 && r.pos.kind === 'done'
    : r.pos.idx === n && r.pos.kind !== 'done')).length;
  const needs = needsOf(board.sites, board.boqs).filter((n) => n.k !== 'AMEND');
  const count = (...ks) => rows.filter((r) => ks.includes(r.k)).length;

  const parts = [
    { key: 'track', title: 'Where every site stands', render: () => (
      <section className="card track-card">
        <div className="track-head">
          <div>
            <h2>Where every site stands</h2>
            <p>Each site's road from the client's work order to a BOQ the site can order against.</p>
          </div>
          <div className="ready"><b>{ready}</b><span>of {rows.length} ready for PRNs</span></div>
        </div>
        <div className="track-scroll">
          <div className="track">
            <div className="track-row head">
              <span />
              {STEPS.map((label, n) => {
                const c = at(n);
                return (
                  <div key={label} className="stage">
                    <span className="lbl">{label}</span>
                    <span className={`n ${c ? (n === 4 ? 'done' : 'on') : ''}`}>{c}</span>
                  </div>
                );
              })}
              <span />
            </div>
            {shown.map((r) => <TrackRow key={r.s.id} r={r} onAct={() => act(r)} />)}
            {!shown.length && (
              <div className="empty" style={{ textAlign: 'left', padding: '18px 0' }}>
                {rows.length ? 'Every site is ready for PRNs.' : 'No sites in this branch yet.'}
              </div>
            )}
          </div>
        </div>
        <div className="legend" style={{ padding: '10px 20px 14px' }}>
          <span><i style={{ background: 'var(--g)' }} />Done</span>
          <span><i style={{ background: 'var(--brand)' }} />Where it is</span>
          <span><i style={{ background: 'var(--red)' }} />Needs Planning</span>
          <span><i style={{ background: 'var(--line)' }} />Still to come</span>
        </div>
      </section>
    ) },
    { key: 'needs', title: 'Needs you', render: () => (
      <div className="card needs">
        <header className="card-h"><h3>Needs you</h3><span className="sp" /><p>Only what is sent back, overdue or waiting on Planning</p></header>
        {needs.length > 0 && <div className="need-list">{needs.map((n) => (
          <div key={`${n.k}-${n.site.id}`} className="need">
            <i className={n.tone} />
            <span className="t"><b>{n.title}</b><span>{n.sub}</span></span>
            <span className="a">
              <span className={`age ${n.tone === 'r' ? 'r' : ''}`}>{n.age}</span>
              <button type="button" className="btn sm" onClick={() => act({ s: n.site, k: n.k })}>{n.act}</button>
            </span>
          </div>
        ))}</div>}
        {!needs.length && (
          <div className="empty" style={{ textAlign: 'left', borderTop: '1px solid var(--line-2)' }}>Nothing is waiting on Planning.</div>
        )}
      </div>
    ) },
    { key: 'amendDue', title: 'Amendments due', render: () => (
      <div className="card needs">
        <header className="card-h"><h3>Amendments due</h3><span className="sp" /><p>PRNs went past the estimate; the site cannot ask for more on those lines until the BOQ is amended</p></header>
        {amends.length > 0 && <div className="need-list">{amends.map((r) => (
          <div key={r.s.id} className="need">
            <i className="r" />
            <span className="t"><b>Amendment due on {r.s.name}</b><span>{r.s.code} · {r.s.client?.name || ''} · {describe(r.s, r.boq).label}</span></span>
            <span className="a"><button type="button" className="btn sm" onClick={() => act(r)}>{ACT[r.k]}</button></span>
          </div>
        ))}</div>}
        {!amends.length && (
          <div className="empty" style={{ textAlign: 'left', borderTop: '1px solid var(--line-2)' }}>No BOQ needs an amendment.</div>
        )}
      </div>
    ) },
    { key: 'kpi', title: 'Planning numbers', extra: true, render: () => (
      <div className="tiles">
        {[['Projects', rows.length, '', '/sites'], ['BOQ to prepare', count('NOBOQ', 'DRAFT', 'RETURNED'), 'attention', '/boq'],
          ['BOQ with approval', count('SUBMITTED'), '', '/boq'], ['Amendment due', count('AMEND'), 'stopped', '/boq'],
          ['Ready for PRNs', ready, 'done', '/sites']].map(([l, v, tone, to]) => (
          <button key={l} type="button" className={`tile ${v && tone ? tone : ''}`} onClick={() => nav(to)}>
            <span className="l">{l}</span><span className="v">{v}</span><span className="s">{branchName}</span>
          </button>
        ))}
      </div>
    ) },
    { key: 'pins', title: 'Pinned sites', half: true, extra: true, render: () => <Pins uid={user.id} rows={rows} nav={nav} /> },
    { key: 'feed', title: "Movement on Planning's documents", half: true, extra: true, render: () => <Feed branchId={branchId} /> },
  ];

  return (
    <>
      <PageHead sub={`${today()} · ${branchId ? `${branchName} branch` : `All ${board.sites.length} ${board.sites.length === 1 ? 'project' : 'projects'}`}`}
        title={`${greeting()}, ${user.name.split(' ')[0]}`}
        actions={<>
          <CustomizeButton onClick={() => setCustomizing(true)} />
          {canWrite('/sites') && <Link className="btn pri" to="/sites/new"><Icon name="plus" size={15} />New site</Link>}
        </>} />
      <div className="page-body">
        {!board.loaded ? <Loading what="your sites" />
          : <Desk uid={user.id} home="plan" parts={parts} customizing={customizing} onDone={() => setCustomizing(false)} />}
      </div>
    </>
  );
}

function Pins({ uid, rows, nav }) {
  const pins = readPins(uid).map((id) => rows.find((r) => r.s.id === id)).filter(Boolean);
  return (
    <div className="pins">
      <div className="pins-head"><h2>Pinned sites</h2><span>Star a site on its page</span></div>
      {pins.map((r) => {
        const d = describe(r.s, r.boq);
        return (
          <button key={r.s.id} type="button" className="pin" onClick={() => nav(`/sites/${r.s.id}`)}>
            <span className="r1"><b>{r.s.name}</b><span className="code" style={{ color: 'var(--muted)' }}>{r.s.code}</span></span>
            <span className="r2"><Status tone={d.tone} label={d.label} /><span>{r.s.client?.name}</span></span>
          </button>
        );
      })}
      {!pins.length && <div className="none">Nothing pinned yet.</div>}
    </div>
  );
}

function Feed({ branchId }) {
  const { data: feed } = useApi(withBranch('/progress/planning-feed', branchId), [branchId]);
  return (
    <section className="card">
      <header><h3>Movement on Planning's documents</h3><div className="sp" /><span className="eyebrow">Live</span></header>
      {!feed ? <Loading /> : feed.map((e) => (
        <div key={e.id} className="feed-row">
          <time>{clock(e.created_at)}</time>
          <i className={feedTone(e.action)} />
          <span>
            {e.doc_no && <span className="code">{e.doc_no}</span>} {e.action.toLowerCase()}
            {e.site_name ? ` · ${e.site_name}` : ''}{e.by_name ? ` · ${e.by_name}` : ''}
          </span>
        </div>
      ))}
      {feed && !feed.length && <div className="empty left">Nothing has moved yet.</div>}
    </section>
  );
}

/** One site across the five steps. */
function TrackRow({ r, onAct }) {
  const { idx, text, kind, prog } = r.pos;
  return (
    <div className="track-row">
      <span className="who">
        <Link className="btn link" style={{ padding: 0, fontWeight: 600, fontSize: '14px' }} to={`/sites/${r.s.id}`}>{r.s.name}</Link>
        <small>{r.s.workOrder ? (r.s.workOrder.docNo || r.s.workOrder.clientWoNo) : 'no WO'} · {r.s.client?.name || 'no client'}</small>
      </span>
      {STEPS.map((label, n) => {
        const cur = n === idx && kind !== 'done';
        const done = n < idx || (n === idx && kind === 'done');
        const cls = ['cell', n === 0 && 'first', n === 4 && 'last', n <= idx && n > 0 && 'dl', n < idx && 'dr']
          .filter(Boolean).join(' ');
        return (
          <div key={label} className={cls}>
            {cur ? (
              <span className={`pill ${kind === 'bad' ? 'r' : ''}`}>
                {text}
                {prog != null && <span className="pbar"><i style={{ width: `${Math.round(prog * 100)}%` }} /></span>}
              </span>
            ) : n === 4 && kind === 'done' ? (
              <span className="pill" style={{ borderColor: 'var(--g)', color: 'var(--g)', background: 'var(--gbg)' }}>ready</span>
            ) : (
              <span className={`dot ${done ? 'done' : ''}`} />
            )}
          </div>
        );
      })}
      <button type="button" className={`go ${kind === 'bad' ? 'r' : ''}`} onClick={onAct}>{ACT[r.k]} →</button>
    </div>
  );
}
