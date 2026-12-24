import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { Loading } from '../../components/ui';
import { useListFilter, ListCard, HeadSearch, personName } from '../../components/ListCard';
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
  NOWO: ['No work order', 'warn'],
  NOBOQ: ['BOQ not started', 'warn'],
  DRAFT: ['Draft', 'kind'],
  RETURNED: ['Sent back', 'bad'],
  SUBMITTED: ['With approval', 'info'],
  LOCKED: ['Approved · live', 'ok'],
  AMEND: ['Amendment due', 'warn'],
};
const ORDER = ['NOWO', 'NOBOQ', 'DRAFT', 'RETURNED', 'SUBMITTED', 'LOCKED', 'AMEND'];
const short = (d) => (d ? dmy(d).replace(/ \d{2}(\d{2})$/, ' $1') : '—');

export default function Sites() {
  const { board } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const client = params.get('client');
  // a Home card opens this list already filtered to its stage (?stage=RETURNED)
  const stage0 = params.get('stage');
  const [q, setQ] = useState('');
  const all = useMemo(() => (board.loaded ? board.sites : [])
    .filter((s) => !client || String(s.client?.id) === client)
    .map((s) => ({ s, k: describe(s).k })), [board.loaded, board.sites, client]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const { list, bar } = useListFilter(all, [
    { id: 'stage', label: 'Stage', get: (r) => (STAGE[r.k] || [r.k])[0], opts: ORDER.map((k) => STAGE[k][0]) },
    { id: 'br', label: 'Branch', get: (r) => r.s.branch?.name },
    { id: 'gm', label: 'General manager', get: (r) => r.s.gm?.name },
    { id: 'cl', label: 'Client', get: (r) => r.s.client?.name },
  ], [
    ['start', 'Newest start first', (a, b) => String(b.s.startDate || '').localeCompare(String(a.s.startDate || ''))],
    ['name', 'Name A to Z', (a, b) => a.s.name.localeCompare(b.s.name)],
    ['end', 'Target date, soonest first', (a, b) => String(a.s.targetCompletion || '9').localeCompare(String(b.s.targetCompletion || '9'))],
    ['value', 'Biggest work order first', (a, b) => (Number(b.s.workOrder?.value) || 0) - (Number(a.s.workOrder?.value) || 0)],
  ], words.length ? (r) => { const s = r.s; const h = `${s.name} ${s.code} ${s.client?.name || ''} ${s.gm?.name || ''} ${s.head?.name || ''} ${s.workOrder?.docNo || ''} ${s.workOrder?.clientWoNo || ''}`.toLowerCase(); return words.every((w) => h.includes(w)); } : null,
  stage0 && STAGE[stage0] ? { stage: [STAGE[stage0][0]] } : null);

  return (
    <>
      <PageHead title="Sites" sub={board.loaded ? `${all.length} site${all.length === 1 ? '' : 's'} · ${all.filter((r) => r.k !== 'LOCKED' && r.k !== 'AMEND').length} on the way to live` : ''}
        actions={<>
          <HeadSearch value={q} onChange={setQ} placeholder="Search site, client, GM or work order…" />
          {canWrite('/sites') ? <Link className="btn pri" to="/sites/new"><Icon name="plus" size={15} />New site</Link> : null}
        </>} />
      <div className="page-body">
        {client ? <div><Link className="fb-link" to="/sites">One client only · show every site</Link></div> : null}
        {!board.loaded ? <Loading what="sites" /> : (
          <ListCard bar={bar} list={list} empty={all.length ? 'No site matches. Reset the filters or clear the search.' : 'No sites yet. Create the first one with New site.'}
            head={[{ label: 'Site', w: '24%' }, { label: 'Stage', w: '19%' }, { label: 'BOQ lines ready', w: '16%' }, { label: 'GM', w: '14%' }, { label: 'Engineer', w: '15%' }, { label: 'Start', w: '12%' }]}
            row={({ s, k }) => {
              const lines = s.workOrder?.lineCount || 0;
              const ready = k === 'LOCKED' || k === 'AMEND' || k === 'SUBMITTED' ? lines : (s.boq?.prepared || 0);
              const st = STAGE[k] || [k, 'kind'];
              return (
                <tr key={s.id} className="go" tabIndex={0} onClick={() => nav(`/sites/${s.id}`)} onKeyDown={(e) => e.key === 'Enter' && nav(`/sites/${s.id}`)}>
                  <td title={`${s.name}\n${s.client?.name || ''}`}><span className="nm">{s.name}</span><span className="sub">{`${s.client?.name || 'no client'} · ${s.branch?.name || ''}`}</span></td>
                  <td><span className={`tag ${st[1]}`}>{k === 'DRAFT' ? `Draft · ${ready} of ${lines}` : k === 'AMEND' ? `Amendment due · ${Number(s.boq?.worstOverPct || 0) > 999 ? `${s.boq?.overLines || 0} lines` : `${Number(s.boq?.worstOverPct || 0).toFixed(1)}% over`}` : k === 'SUBMITTED' ? (Number(s.boq?.approval?.level) === 2 ? 'With Management' : `With ${(personName(s.gm) || 'the GM').split(' ')[0]} (GM)`) : st[0]}</span></td>
                  <td>{lines ? <span className="lt-prog"><span className="bar"><i style={{ width: `${Math.round((ready / lines) * 100)}%` }} /></span>{`${ready} of ${lines}`}</span> : <span className="sub">no work order</span>}</td>
                  <td title={[s.gm?.name, s.pm?.name].filter(Boolean).join('\n')}><span className="nm1">{personName(s.gm) || '—'}</span><span className="sub">{s.pm ? `PM ${personName(s.pm)}` : 'no PM'}</span></td>
                  <td title={[s.head?.name, s.keeper?.name].filter(Boolean).join('\n')}><span className="nm1">{personName(s.head) || 'no engineer'}</span><span className="sub">{s.keeper ? `keeper ${personName(s.keeper)}` : 'no keeper'}</span></td>
                  <td className="nw">{short(s.startDate)}<span className="sub">{`to ${short(s.targetCompletion)}`}</span></td>
                </tr>
              );
            }} />
        )}
      </div>
    </>
  );
}
