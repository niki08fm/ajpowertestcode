import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import {
  Card, Empty, Loading, Meter, Status, useToast,
} from '../../components/ui';
import { moneyShort, dmy, canWrite } from '../../api';
import { describe, routeFor, prepareBoq } from './board';

/** The chips over the list: every state a site's BOQ can be in. */
const FILTERS = [
  ['All', null], ['No work order', 'NOWO'], ['BOQ not prepared', 'NOBOQ'], ['Draft', 'DRAFT'],
  ['Sent back', 'RETURNED'], ['Awaiting approval', 'SUBMITTED'], ['Amendment due', 'AMEND'], ['Locked', 'LOCKED'],
];

/** The one thing to do on a site, and whether it is Planning's to do. */
const ACTION = {
  NOWO: ['Load work order', true], NOBOQ: ['Prepare BOQ', true], DRAFT: ['Continue', true],
  RETURNED: ['Fix and resend', true], AMEND: ['Record amendment', true],
  SUBMITTED: ['Open BOQ', false], LOCKED: ['Open BOQ', false],
};

export default function Sites() {
  const { board } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const client = params.get('client');
  const [filter, setFilter] = useState(null);
  // the board already knows each site's BOQ and where it is with its
  // approvers, so the list reads it rather than fetching its own
  const data = board.loaded ? board.sites : null;
  const loading = !board.loaded;

  const all = (data || [])
    .filter((s) => !client || String(s.client?.id) === client)
    .map((s) => ({ s, d: describe(s) }));
  const rows = all.filter((r) => !filter || r.d.k === filter);

  // overseers see the list; only Planning gets Planning's verbs
  const planner = canWrite('/boq/prepare');
  const act = async (s, k) => {
    if (!planner) { nav(s.boq ? `/boq?open=${s.boq.id}` : `/sites/${s.id}`); return; }
    try {
      if (k === 'NOBOQ') await prepareBoq(s, nav);
      else if (k === 'LOCKED' || k === 'SUBMITTED') nav(`/boq?open=${s.boq.id}`);
      else nav(routeFor(s, k));
    } catch (e) { toast(e.message, 'bad'); }
  };

  return (
    <>
      <PageHead
        title="Sites"
        sub="Every project: its client, its team, and the work order it runs on."
        actions={canWrite('/sites') && <Link className="btn pri" to="/sites/new">New site</Link>}
      />
      <div className="page-body">
        <div className="fchips" role="group" aria-label="Show sites by BOQ state">
          {FILTERS.map(([label, k]) => {
            const n = k ? all.filter((r) => r.d.k === k).length : all.length;
            // a state nobody is in is left off, unless it is the one chosen
            if (k && !n && filter !== k) return null;
            return (
              <button key={label} type="button" className="fchip" aria-pressed={filter === k}
                onClick={() => setFilter(k)}>
                <span>{label}</span><span className="n">{n}</span>
              </button>
            );
          })}
          {client && <Link className="fchip" to="/sites">One client only · show all</Link>}
        </div>

        {loading && !data ? <Loading what="sites" /> : (
          <Card>
            <div className="tw">
              <table style={{ minWidth: 960 }}>
                <thead>
                  <tr>
                    <th>Site</th><th>Branch</th><th>Project engineer</th><th>Period</th>
                    <th className="rt">Work order</th><th>BOQ</th><th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ s, d }) => {
                    const [verb, mine] = planner ? ACTION[d.k] : [s.boq ? 'Open BOQ' : 'View', false];
                    return (
                      <tr key={s.id} className="click" onClick={() => nav(`/sites/${s.id}`)}>
                        <td style={{ maxWidth: 320 }}>
                          {s.name}
                          <small className="code" style={{ fontSize: 11 }}>{s.code} · {s.client?.name || 'no client'}</small>
                        </td>
                        <td>{s.branch.name}</td>
                        <td>
                          {s.head?.name || '—'}
                          <small>
                            {s.pm ? `PM: ${s.pm.name} · ` : ''}
                            {s.keeper ? `store: ${s.keeper.name}` : 'no store keeper'}
                            {s.teamCount ? ` · +${s.teamCount} on the team` : ''}
                          </small>
                        </td>
                        <td className="mono">
                          {dmy(s.startDate)}
                          <small>{s.targetCompletion ? `to ${dmy(s.targetCompletion)}` : 'no end date'}</small>
                        </td>
                        <td className="rt mono">
                          {s.workOrder ? moneyShort(s.workOrder.value) : '—'}
                          <small>{s.workOrder
                            ? `${s.workOrder.lineCount} lines · ${s.workOrder.clientWoNo || s.workOrder.docNo}`
                            : 'not loaded'}</small>
                        </td>
                        <td style={{ minWidth: 170 }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <Status tone={d.tone} label={d.label} hint={d.hint} />
                            {d.k === 'DRAFT' && (
                              <Meter value={s.boq.prepared} max={s.boq.ofLines} label="BOQ lines prepared" />
                            )}
                          </div>
                        </td>
                        <td className="rt" onClick={(e) => e.stopPropagation()}>
                          <button type="button" className={`btn sm ${mine ? 'pri' : ''}`}
                            onClick={() => act(s, d.k)}>{verb}</button>
                        </td>
                      </tr>
                    );
                  })}
                  {!loading && !rows.length && (
                    <tr><td colSpan={7}>
                      {all.length ? (
                        <Empty title="No site in this state" />
                      ) : (
                        <Empty title="No sites in this branch yet">
                          A site is where work happens and cost is booked.{' '}
                          <Link to="/sites/new" className="linkish">Create the first one</Link>.
                        </Empty>
                      )}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
