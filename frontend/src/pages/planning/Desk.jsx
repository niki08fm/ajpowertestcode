import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { canWrite } from '../../api';
import { Loading, useToast } from '../../components/ui';
import Desk, { CustomizeButton } from '../../components/Desk';
import { Icon } from '../../components/icons';
import { Tiles, Stats, MiniList, useRo } from '../../components/proto';
import { M } from '../../lib/fmt';

const ISSUE_KIND = { RETURNED: 'BOQ sent back', AMEND: 'Over the BOQ', NOWO: 'No work order', NOBOQ: 'No BOQ', DRAFT: 'BOQ not finished' };
import {
  STEPS, stateOf, position, describe, ACT, routeFor, prepareBoq, needsOf, deskOrder,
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


export default function PlanningDesk() {
  const ro = useRo();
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
  const ready = rows.filter((r) => r.k === 'LOCKED' || r.k === 'AMEND').length;
  // how many sites stand at each step (ready counts the locked ones)
  const at = (n) => rows.filter((r) => (n === 4 ? r.k === 'LOCKED' || r.k === 'AMEND' : r.pos.idx === n && r.k !== 'AMEND')).length;
  const needs = needsOf(board.sites, board.boqs).filter((n) => n.k !== 'AMEND');
  const count = (...ks) => rows.filter((r) => ks.includes(r.k)).length;

  const toSites = (k) => () => nav(`/sites?stage=${k}`);
  const parts = [
    { key: 'stats', title: 'What is waiting', render: () => (
      <Stats items={[
        { label: 'No work order', value: count('NOWO'), icon: 'clipboard', tone: 'attention', sub: 'load it first', go: toSites('NOWO') },
        { label: 'BOQ to prepare', value: count('NOBOQ', 'DRAFT'), icon: 'boq', tone: 'attention', sub: count('DRAFT') ? `${count('DRAFT')} half done` : 'not started', go: () => nav('/boq') },
        { label: 'Sent back', value: count('RETURNED'), icon: 'undo', tone: 'stopped', sub: 'fix and send again', go: toSites('RETURNED') },
        { label: 'With approval', value: count('SUBMITTED'), icon: 'clock', tone: 'info', sub: 'GM, then Management', go: toSites('SUBMITTED') },
        { label: 'To amend', value: count('AMEND'), icon: 'alert', tone: 'stopped', sub: 'PRNs past the estimate', go: toSites('AMEND') },
        { label: 'Ready for PRNs', value: ready, icon: 'check', tone: 'done', sub: `of ${rows.length} ${rows.length === 1 ? 'site' : 'sites'}`, go: toSites('LOCKED') },
      ]} />
    ) },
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
    { key: 'needs', title: 'Needs you', half: true, grow: 2, render: () => (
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
    { key: 'amendDue', title: 'Amendments due', half: true, render: () => (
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
      <Tiles items={[
        { label: 'Projects', value: rows.length, sub: branchId ? `${branchName} branch` : 'all branches', go: () => nav('/sites') },
        { label: 'BOQ to prepare', value: count('NOBOQ', 'DRAFT'), tone: count('NOBOQ', 'DRAFT') ? 'attention' : '', go: () => nav('/boq') },
        { label: 'BOQ with approval', value: count('SUBMITTED'), go: () => nav('/boq') },
        { label: 'Amendment due', value: count('AMEND'), tone: count('AMEND') ? 'stopped' : '', go: () => nav('/boq') },
        { label: 'Contract value', value: M(board.sites.reduce((a, x) => a + (Number(x.workOrder?.value) || 0), 0)), sub: 'all work orders', go: () => nav('/sites') },
      ]} />
    ) },
    { key: 'issues', title: 'Issues for Planning', half: true, extra: true, render: () => {
      const iss = needsOf(board.sites, board.boqs);
      return (
        <MiniList title="Issues for Planning" sub={iss.length ? 'Worked out live from the documents' : ''} empty="No open issues"
          rows={iss.map((n) => ({
            k: `${n.k}-${n.site.id}`, t: n.title, s: `${ISSUE_KIND[n.k] || 'Planning'} · ${n.site.name}`, r: n.age,
            tone: n.tone === 'r' ? 'bad' : '', go: () => act({ s: n.site, k: n.k }),
          }))} />
      );
    } },
  ];

  return (
    <>
      {ro ? null : <PageHead
        sub={`${branchId ? `${branchName} branch, ` : ''}${rows.length} ${rows.length === 1 ? 'project' : 'projects'}, ${rows.length - ready} still on the way to PRNs`}
        title="Planning desk"
        actions={<>
          <CustomizeButton onClick={() => setCustomizing(true)} />
          {canWrite('/sites') && <Link className="btn pri" to="/sites/new"><Icon name="plus" size={15} />New site</Link>}
        </>} />}
      <div className="page-body">
        {!board.loaded ? <Loading what="your sites" />
          : <Desk uid={user.id} home="plan" parts={parts} customizing={customizing} onDone={() => setCustomizing(false)} />}
      </div>
    </>
  );
}

function TrackRow({ r, onAct }) {
  const { idx, text, kind, prog } = r.pos;
  return (
    <div className="track-row">
      <span className="who">
        <Link className="btn link site-n" to={`/sites/${r.s.id}`}>{r.s.name}</Link>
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
              <span className="pill g">ready</span>
            ) : (
              <span className={`dot ${done ? 'done' : ''}`} />
            )}
          </div>
        );
      })}
      <button type="button" className={`go ${kind === 'bad' ? 'r' : ''}`} onClick={onAct}>{ACT[r.k]}</button>
    </div>
  );
}
