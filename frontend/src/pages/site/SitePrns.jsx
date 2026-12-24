import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarTitle, useApp } from '../../App';
import { canWrite } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Tag } from '../../components/proto';
import { HeadSearch, ListCard, useListFilter } from '../../components/ListCard';
import { D } from '../../lib/fmt';
import { reportPdf, saveFile } from '../../lib/reportFiles';
import '../../prn.css';

const KEY = (p) => (p.order === 0 || p.order === 1 ? 'draft' : p.order === 3 ? 'done' : 'open');
export const typeOf = (kind) => (kind === 'CONSUMABLE' ? 'Consumable' : 'Billable');

/**
 * The site's PRNs, billable and consumable: still to come is the working
 * list, soonest needed first; drafts and sent back need the site; received
 * in full is history. A row opens the PRN.
 */
export default function SitePrns() {
  const { site, siteId } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const r = useApi(`/sitedesk/prns${siteId ? `?siteId=${siteId}` : ''}`, [siteId]);
  const [f0, setF] = useState(null);
  const [q, setQ] = useState('');
  const all = r.data || [];
  const n = { open: 0, draft: 0, done: 0 }; all.forEach((p) => { n[KEY(p)] += 1; });
  const back = all.filter((p) => p.status === 'RETURNED').length;
  const f = f0 || (n.draft && !n.open ? 'draft' : 'open');
  const rows = useMemo(() => (r.data || []).filter((p) => KEY(p) === f), [r.data, f]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const need = (a, b) => ((a.neededBy || '9') < (b.neededBy || '9') ? -1 : 1);
  const { list, bar } = useListFilter(rows, [
    { id: 'type', label: 'Type', get: (p) => typeOf(p.kind), opts: ['Billable', 'Consumable'] },
    { id: 'st', label: 'Status', get: (p) => p.stage[0].split(' · ')[0] },
    { id: 'by', label: 'Raised by', get: (p) => p.raisedBy },
    ...(siteId ? [] : [{ id: 'site', label: 'Site', get: (p) => p.site }]),
  ], [
    f === 'done' ? ['new', 'Newest first', (a, b) => (a.raised < b.raised ? 1 : -1)] : ['need', 'Soonest needed', (a, b) => (a.order !== b.order ? a.order - b.order : need(a, b))],
    f === 'done' ? ['need', 'Soonest needed', need] : ['new', 'Newest first', (a, b) => (a.raised < b.raised ? 1 : -1)],
  ], words.length ? (p) => { const h = `${p.docNo} ${p.site} ${p.raisedBy || ''} ${p.what || ''}`.toLowerCase(); return words.every((w) => h.includes(w)); } : null);
  if (r.error) return <div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <><BarTitle title="PRNs" /><Loading what="the PRNs" /></>;
  const open = (p) => nav(p.status === 'DRAFT' || p.status === 'RETURNED' ? `/indents/${p.id}/edit` : `/indents/${p.id}`);
  const pdf = async () => {
    try {
      const cols = [{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }].concat(siteId ? [] : [{ k: 'proj', label: 'Site' }])
        .concat([{ k: 'type', label: 'Type' }, { k: 'need', label: 'Needed by' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'pct', label: 'Received', kind: 'bar' }, { k: 'pend', label: 'Still to come' }, { k: 'n', label: 'Items', al: 'r' }]);
      const out = { cols, rows: all.filter((p) => KEY(p) === 'open').map((p) => ({ id: p.docNo, raised: `raised ${D(p.raised)}`, proj: p.site, type: typeOf(p.kind), need: D(p.neededBy), needTone: p.late ? 'bad' : '', st: p.stage, pct: p.status === 'APPROVED' ? [p.pct, `${p.pct}%`] : '—', pend: p.status === 'APPROVED' ? (p.stillToCome || '—') : '—', n: p.items })) };
      const res = await saveFile(`PRN status - ${site ? site.name : 'my sites'} - ${new Date().toISOString().slice(0, 10)}.pdf`, reportPdf('PRN status · overall pending', site ? site.name : 'All your sites', out));
      if (res === 'saved') toast('PRN status downloaded.');
    } catch (e) { toast(e.message, 'bad'); }
  };
  const tab = (k, t) => <button key={k} type="button" className="btn toggle" aria-pressed={f === k ? 'true' : 'false'} onClick={() => setF(k)}>{t} <span className="n">{n[k]}</span></button>;
  const head = [{ label: 'PRN' }, ...(siteId ? [] : [{ label: 'Site' }]), { label: 'Type' }, { label: 'Needed by' }, { label: 'Status' }, { label: 'Received' }, { label: 'Items', r: true }, { label: 'Raised by' }];
  return (
    <div className="cp">
      <BarTitle title="PRNs" />
      {back ? <p className="cp-alert"><b>{`${back} ${back === 1 ? 'PRN' : 'PRNs'} sent back to the site`}</b></p> : null}
      <div className="cp-row">
        {tab('open', 'Still to come')}{tab('draft', 'Drafts and sent back')}{tab('done', 'Received in full')}
        <span className="sp" />
        <HeadSearch value={q} onChange={setQ} placeholder="Search PRN or item" />
        <Btn icon="down" title="PRN status PDF" onClick={pdf}>PDF</Btn>
        {canWrite('/indents') ? <Btn kind="pri" icon="plus" onClick={() => nav('/indents/new')}>Raise a PRN</Btn> : null}
      </div>
      <ListCard key={f} cls="cp-t" bar={bar} head={head} list={list} empty="No PRNs here" row={(p) => (
        <tr key={p.id} className="go" tabIndex={0} onClick={() => open(p)} onKeyDown={(e) => { if (e.key === 'Enter') open(p); }}>
          <td className="nmc"><span className="nm">{p.docNo}</span><span className="sub">{p.status === 'DRAFT' ? 'Not sent' : `Raised ${D(p.raised)}`}</span></td>
          {siteId ? null : <td data-l="Site">{p.site}</td>}
          <td data-l="Type">{typeOf(p.kind)}</td>
          <td data-l="Needed by">{D(p.neededBy)}{p.late ? <span className="sub" style={{ color: 'var(--red)' }}>Late</span> : null}</td>
          <td data-l="Status"><Tag tone={p.stage[1]}>{p.stage[0].split(' · ')[0]}</Tag></td>
          <td data-l="Received">{p.status === 'APPROVED' ? <span className="cp-rc"><i><u style={{ width: `${p.pct}%` }} /></i>{`${p.pct}%`}</span> : '—'}</td>
          <td className="r" data-l="Items">{p.items}</td><td data-l="Raised by">{p.raisedBy || '—'}</td>
        </tr>)} />
    </div>
  );
}
