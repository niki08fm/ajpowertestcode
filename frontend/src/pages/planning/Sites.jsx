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
  NOWO: ['No work order yet', 'kind'],
  NOBOQ: ['No BOQ yet', 'warn'],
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
    return {
      _key: s.id,
      n: s.name, c: [s.client?.name || 'No client', s.branch?.name].filter(Boolean).join(', '),
      st: STAGE[k] || [k, 'kind'],
      prep: lines ? [Math.round((ready / lines) * 100), `${ready} of ${lines} lines`] : [0, 'no work order yet'],
      gm: s.gm?.name || '—', pm: s.pm ? `PM: ${s.pm.name}` : 'No PM',
      eng: s.head?.name || 'Not named', engTone: s.head ? '' : 'warn',
      kp: s.keeper?.name || 'Not named', kpTone: s.keeper ? '' : 'warn',
      start: short(s.startDate), _s_start: s.startDate,
      end: short(s.targetCompletion), _s_end: s.targetCompletion,
      onClick: () => nav(`/sites/${s.id}`),
    };
  });

  return (
    <>
      <PageHead title="Sites"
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
          {client && <Link className="chip" to="/sites">One client only. Show all</Link>}
        </div>
        {!board.loaded ? <Loading what="sites" /> : (
          <Card className="flush">
            <DataTable minw={900} rows={rows} empty={all.length ? 'No site in this stage.' : 'No sites yet. Create the first one with New site.'}
              cols={[
                { k: 'n', label: 'Site', sub: 'c' },
                { k: 'st', label: 'Stage', kind: 'tag', filter: false, nw: true },
                { k: 'prep', label: 'BOQ lines ready', kind: 'bar' },
                { k: 'gm', label: 'GM', sub: 'pm', nw: true },
                { k: 'eng', label: 'Engineer', nw: true, filter: false },
                { k: 'kp', label: 'Store keeper', nw: true, filter: false },
                { k: 'start', label: 'Start', nw: true },
                { k: 'end', label: 'Finish', nw: true },
              ]} />
          </Card>
        )}
      </div>
    </>
  );
}
