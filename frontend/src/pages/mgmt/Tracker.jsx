import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Chips, Chart } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D, M, days, todayIso } from '../../lib/fmt';
import { useMonths, Download, TypeList, TYPES, AGE, typeName, SelProject, qs } from './common';
import { openDoc } from '../../components/DocPanel';

/**
 * The tracker (design/prototype: SCR.Tracker): everything still open
 * across the company — PRNs, comparisons, orders, challans, bills,
 * expenses — where each one is, with whom and for how long. History keeps
 * every closed one.
 */
export default function Tracker({ lead = null, inDocs = false }) {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const mo = useMonths();
  const tab = sp.get('tab') === 'closed' ? 'closed' : 'open';
  const kind = sp.get('type') || 'ALL';
  const [project, setProject] = useState('ALL');
  const set = (o) => setSp(qs({ view: inDocs ? 'pending' : '', tab, type: kind, ...o }), { replace: true });
  const b = mo.branchId ? `branchId=${mo.branchId}` : '';
  const r = useApi(`/mgmt/tracker?${[b, project !== 'ALL' ? `siteId=${project}` : ''].filter(Boolean).join('&')}`, [project, mo.branchId]);
  const head = inDocs ? <>{/* the Documents page gives the head */}</> : <PageHead title="Tracker" sub="Everything still open across the company — PRNs, comparisons, orders, challans, bills, expenses — where each one is, with whom and for how long. History keeps every closed one." />;
  if (r.error) return <>{head}<div className="page-body">{lead}<ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body">{lead}<Loading what="every open document" /></div></>;

  const all = r.data.rows;
  const open = all.filter((x) => x.open); const hist = all.filter((x) => !x.open);
  const base = tab === 'open' ? open : hist;
  const list = base.filter((x) => kind === 'ALL' || x.type === kind)
    .sort(tab === 'open' ? (a, c) => c.age - a.age : (a, c) => ((a.closed || '') < (c.closed || '') ? 1 : -1));
  const types = TYPES.filter((t) => base.some((x) => x.type === t[0]));
  const late = open.filter((x) => x.late).length;
  const ageGroups = AGE.map((a) => ({ label: a[2], values: [open.filter((x) => (kind === 'ALL' || x.type === kind) && x.age >= a[0] && x.age <= a[1]).length] }));
  const cols = tab === 'open'
    ? [{ k: 'id', label: 'Document', kind: 'code', sub: 'tn' }, { k: 'where', label: 'Where' }, { k: 'st', label: 'Where it is now', kind: 'tag' }, { k: 'who', label: 'With' }, { k: 'age', label: 'Waiting', al: 'r' }, { k: 'val', label: 'Value', al: 'r' }]
    : [{ k: 'id', label: 'Document', kind: 'code', sub: 'tn' }, { k: 'where', label: 'Where' }, { k: 'st', label: 'How it ended', kind: 'tag' }, { k: 'since', label: 'Started' }, { k: 'closed', label: 'Closed' }, { k: 'took', label: 'Took', al: 'r' }, { k: 'val', label: 'Value', al: 'r' }];
  const rows = list.map((x) => ({
    id: x.id, tn: x.typeName, where: x.where, st: [x.stage, x.tone], who: x.who || '—',
    age: x.age ? `${x.age}${x.age === 1 ? ' day' : ' days'}` : 'today', ageTone: x.age > 14 ? 'bad' : x.age > 7 ? 'warn' : '', _s_age: x.age,
    since: x.since ? D(x.since) : '—', closed: x.closed ? D(x.closed) : '—',
    took: x.closed && x.since ? `${Math.max(0, days(x.since, x.closed))} days` : '—', _s_took: x.closed && x.since ? days(x.since, x.closed) : null,
    val: x.value ? M(x.value) : '—', _s_val: x.value, _key: x.key, onClick: x.go ? () => openDoc(x.go) || nav(x.go) : undefined,
  }));
  const chip = (k, l, n) => ({ label: l, n, on: kind === k, go: () => set({ type: k }) });
  const title = `${tab === 'open' ? 'Pending documents' : 'Closed documents'} - ${todayIso()}`;
  return (
    <>
      {head}
      <div className="page-body">
        {lead}
        <div className="mg-bar">
          <span className="seg" role="group" aria-label="Open or closed">
            <button type="button" className={tab === 'open' ? 'on' : ''} onClick={() => set({ tab: 'open' })}>{`${inDocs ? 'Open now' : 'Pending'} · ${open.length}`}</button>
            <button type="button" className={tab === 'closed' ? 'on' : ''} onClick={() => set({ tab: 'closed' })}>{`${inDocs ? 'Closed' : 'History'} · ${hist.length}`}</button>
          </span>
          <SelProject value={project} set={setProject} sites={mo.sites} />
          <span className="sp" />
          <Download title={title} where={tab === 'open' ? 'Everything still open' : 'History'}
            out={{ tiles: [], cols: cols.map((c) => ({ k: c.k, label: c.label, al: c.al || '', kind: c.kind === 'tag' ? 'tag' : '' })), rows, foot: '' }} />
        </div>
        {tab === 'open' ? (
          <div className="mg-sum">
            <Card title="Open, by type" sub={`${open.length} documents · ${late} late · click a type to list only those`} flush><TypeList rows={open} picked={kind} onPick={(k) => set({ type: k })} /></Card>
            <Card title="How long it has waited" sub={kind === 'ALL' ? 'Every open document' : typeName(kind)}>
              <Chart horizontal groups={ageGroups} title="How long it has waited" max={Math.max(1, ...ageGroups.map((g) => g.values[0]))} />
            </Card>
          </div>
        ) : null}
        {tab === 'closed'
          ? <Chips items={[chip('ALL', 'All', base.length)].concat(types.map((t) => chip(t[0], t[1], base.filter((x) => x.type === t[0]).length)))} />
          : kind !== 'ALL' ? <div className="sw-pick"><span>{`Only ${typeName(kind).toLowerCase()}`}</span><button type="button" className="btn link" onClick={() => set({ type: 'ALL' })}>Show everything open</button></div> : null}
        <Card flush foot={tab === 'open' ? 'Oldest first. Click a row to open the document.' : 'Newest first: every document that has reached its end — delivered, received, raised, decided.'}>
          <DataTable key={tab + kind} cols={cols} rows={rows} tools={rows.length > 6} minw={820} empty={tab === 'open' ? 'Nothing open here.' : 'Nothing closed yet.'} />
        </Card>
      </div>
    </>
  );
}
