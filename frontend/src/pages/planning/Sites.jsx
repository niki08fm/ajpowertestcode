import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { Card, Loading } from '../../components/ui';
import DataTable from '../../components/DataTable';
import { dmy, canWrite } from '../../api';
import { Icon } from '../../components/icons';
import { describe } from './board';

/**
 * Sites (design/prototype): every project with where it stands, how much
 * of its BOQ is prepared, who answers for it and who is at site. Chips
 * over the list narrow it by stage; the table searches, sorts, groups and
 * copies. A row opens the site.
 */
export const STAGE = {
  NOWO: ['Site created · no work order', 'kind'],
  NOBOQ: ['Work order in · no BOQ', 'warn'],
  DRAFT: ['BOQ being prepared', 'warn'],
  RETURNED: ['BOQ sent back', 'bad'],
  SUBMITTED: ['BOQ with approval', 'info'],
  LOCKED: ['Material moving', 'ok'],
  AMEND: ['BOQ amendment due', 'bad'],
};
const ORDER = ['NOWO', 'NOBOQ', 'DRAFT', 'RETURNED', 'SUBMITTED', 'LOCKED', 'AMEND'];
const short = (d) => (d ? dmy(d).replace(/ \d{4}$/, '') : '—');

export default function Sites() {
  const { board } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const client = params.get('client');
  const [filter, setFilter] = useState('all');

  const all = (board.loaded ? board.sites : [])
    .filter((s) => !client || String(s.client?.id) === client)
    .map((s) => ({ s, k: describe(s).k }));
  const n = {}; all.forEach((r) => { n[r.k] = (n[r.k] || 0) + 1; });
  const chips = [['all', 'All', all.length]].concat(ORDER.filter((k) => n[k]).map((k) => [k, STAGE[k][0], n[k]]));
  const list = all.filter((r) => filter === 'all' || r.k === filter);

  const rows = list.map(({ s, k }) => {
    const lines = s.workOrder?.lineCount || 0;
    const ready = k === 'LOCKED' || k === 'AMEND' || k === 'SUBMITTED' ? lines : (s.boq?.prepared || 0);
    const team = [s.head ? `engineer ${s.head.name}` : null, s.keeper ? `keeper ${s.keeper.name}` : null].filter(Boolean).join(' · ');
    return {
      _key: s.id,
      n: s.name, c: `${s.client?.name || 'no client'} · ${s.branch?.name || ''}`,
      st: STAGE[k] || [k, 'kind'],
      prep: lines ? [Math.round((ready / lines) * 100), `${ready} of ${lines} lines`] : [0, 'no work order yet'],
      gm: s.gm?.name || '—', pm: s.pm ? `PM ${s.pm.name}` : 'no PM',
      team: team || 'nobody named yet', teamTone: team ? '' : 'warn',
      when: `${short(s.startDate)} → ${short(s.targetCompletion)}`, _s_when: s.startDate,
      onClick: () => nav(`/sites/${s.id}`),
    };
  });

  return (
    <>
      <PageHead back={{ to: '/', label: 'Home' }} title="Sites"
        sub="Every project: its client, its team, and the work order it runs on." />
      <div className="page-body">
        {canWrite('/sites') && (
          <div><Link className="btn pri" to="/sites/new"><Icon name="plus" size={15} /> New site</Link></div>
        )}
        <div className="chiprow" role="group" aria-label="Show sites by stage">
          {chips.map(([k, label, c]) => (
            <button key={k} type="button" className={`chip ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label}<span className="n">{c}</span>
            </button>
          ))}
          {client && <Link className="chip" to="/sites">One client only · show all</Link>}
        </div>
        {!board.loaded ? <Loading what="sites" /> : (
          <Card className="flush">
            <DataTable minw={900} rows={rows} empty={all.length ? 'No site in this stage.' : 'No sites yet. Create the first one with New site.'}
              cols={[
                { k: 'n', label: 'Site', sub: 'c' },
                { k: 'st', label: 'Stage', kind: 'tag' },
                { k: 'prep', label: 'BOQ lines ready', kind: 'bar' },
                { k: 'gm', label: 'GM', sub: 'pm' },
                { k: 'team', label: 'At site' },
                { k: 'when', label: 'Start → finish' },
              ]} />
            <div className="card-f">Every project: its client, its team, and the work order it runs on. Click one for its work order, BOQ, amendments and team.</div>
          </Card>
        )}
      </div>
    </>
  );
}
