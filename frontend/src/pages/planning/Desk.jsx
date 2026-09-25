import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { canWrite, withBranch } from '../../api';
import { useApi, Loading, Status, useToast } from '../../components/ui';
import {
  STEPS, stateOf, position, describe, ACT, routeFor, prepareBoq, needsOf, deskOrder, readPins,
} from './board';

/**
 * My desk — what Planning must move today, and nothing else.
 *
 * Three parts, deliberately sparse:
 *   1. every site not yet ready for PRNs, as one track across the five
 *      steps from work order to ready;
 *   2. what needs Planning's hands (sent back, overdue), beside the
 *      sites this person has pinned;
 *   3. folded away, the live movement on Planning's documents.
 *
 * Ready sites are not listed: there is nothing for Planning to do on
 * them. Amendments due are folded behind a link, because they are
 * already in "Needs you" and would otherwise fill the track.
 */

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
const today = () => new Date().toLocaleDateString('en-GB', {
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
  const [showAmend, setShowAmend] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const { data: feed } = useApi(moreOpen ? withBranch('/progress/planning-feed', branchId) : null,
    [moreOpen, branchId]);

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
  const shown = showAmend ? active : active.filter((r) => r.k !== 'AMEND');
  const ready = rows.filter((r) => r.k === 'LOCKED').length;
  // how many sites stand at each step (ready counts the locked ones)
  const at = (n) => rows.filter((r) => (n === 4
    ? r.pos.idx === 4 && r.pos.kind === 'done'
    : r.pos.idx === n && r.pos.kind !== 'done')).length;

  const needs = needsOf(board.sites, board.boqs);
  const pins = readPins(user.id)
    .map((id) => rows.find((r) => r.s.id === id)).filter(Boolean);

  return (
    <>
      <PageHead pre={`${today()} · ${branchName}`}
        title={`${greeting()}, ${user.name.split(' ')[0]}`}
        actions={canWrite('/sites') && <Link className="btn pri" to="/sites/new">New site</Link>} />

      <div className="page-body">
        {!board.loaded ? <Loading what="your sites" /> : (
          <>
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
                          <span className="eyebrow">{label}</span>
                          <span className={`n ${c ? (n === 4 ? 'done' : 'on') : ''}`}>{c}</span>
                        </div>
                      );
                    })}
                    <span />
                  </div>

                  {shown.map((r) => <TrackRow key={r.s.id} r={r} onAct={() => act(r)} />)}
                  {!shown.length && (
                    <div className="empty left" style={{ padding: '18px 0' }}>
                      {rows.length ? 'Every site in this branch is ready for PRNs.' : 'No sites in this branch yet.'}
                    </div>
                  )}
                </div>
              </div>
              {amends.length > 0 && (
                <button type="button" className="track-more" onClick={() => setShowAmend((v) => !v)}>
                  {showAmend ? 'Hide amendments due'
                    : `Show ${amends.length} amendment${amends.length > 1 ? 's' : ''} due ›`}
                </button>
              )}
              <div className="legend">
                <span><i className="ln" style={{ background: 'var(--g)' }} />Done</span>
                <span><span className="pl">now</span>Where it is</span>
                <span><span className="pl r">!</span>Needs Planning</span>
                <span><i className="ln" style={{ background: 'var(--line)' }} />Still to come</span>
              </div>
            </section>

            <section className="desk-split">
              <div className="card needs">
                <header><h3>Needs you</h3><div className="sp" /><p>Only what is overdue or sent back</p></header>
                {needs.map((n) => (
                  <div key={`${n.k}-${n.site.id}`} className="need">
                    <i className={n.tone} />
                    <span className="t"><b>{n.title}</b><span>{n.sub}</span></span>
                    <span className="a">
                      <span className={`age ${n.tone === 'r' ? 'r' : ''}`}>{n.age}</span>
                      <button type="button" className="btn sm"
                        onClick={() => act({ s: n.site, k: n.k })}>{n.act}</button>
                    </span>
                  </div>
                ))}
                {!needs.length && (
                  <div className="empty left" style={{ borderTop: '1px solid var(--line-2)' }}>
                    Nothing is waiting on Planning in this branch.
                  </div>
                )}
              </div>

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
            </section>


            <button type="button" className="more-link" aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}>
              <span className="chev">›</span>{moreOpen ? 'Less' : 'More: live movement'}
            </button>
            {moreOpen && (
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
            )}
          </>
        )}
      </div>
    </>
  );
}

/** One site across the five steps. */
function TrackRow({ r, onAct }) {
  const { idx, text, kind, prog } = r.pos;
  return (
    <div className="track-row">
      <span className="who">
        <Link to={`/sites/${r.s.id}`}>{r.s.name}</Link>
        <small>{r.s.code} · {r.s.client?.name || 'no client'}</small>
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
                {prog != null && <span className="bar"><i style={{ width: `${Math.round(prog * 100)}%` }} /></span>}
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
