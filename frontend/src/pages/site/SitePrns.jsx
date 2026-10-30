import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { canWrite } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Card, Banner, Chips } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D } from '../../lib/fmt';
import { reportPdf, saveFile } from '../../lib/reportFiles';

const KEY = (p) => (p.order === 0 || p.order === 1 ? 'draft' : p.order === 3 ? 'done' : 'open');

/**
 * PRNs (design/prototype: SCR.Prns): still to come is the working list;
 * drafts and sent back need the site; received in full is history.
 * Soonest needed first; a row opens the PRN.
 */
export default function SitePrns() {
  const { site, siteId } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const r = useApi(`/sitedesk/prns${siteId ? `?siteId=${siteId}` : ''}`, [siteId]);
  const all = r.data || [];
  const n = { open: 0, draft: 0, done: 0 }; all.forEach((p) => { n[KEY(p)] += 1; });
  const [f0, setF] = useState(null);
  const f = f0 || (n.draft && !n.open ? 'draft' : 'open');
  const back = all.filter((p) => p.status === 'RETURNED');
  const list = all.filter((p) => KEY(p) === f).sort((a, b) => (a.order !== b.order ? a.order - b.order
    : a.order === 3 ? (a.raised < b.raised ? 1 : -1) : ((a.neededBy || '') < (b.neededBy || '') ? -1 : 1)));
  const many = !siteId;
  const cols = [{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }].concat(many ? [{ k: 'proj', label: 'Site' }] : [])
    .concat([{ k: 'need', label: 'Needed by' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'pct', label: 'Received', kind: 'bar' },
      { k: 'pend', label: 'Still to come' }, { k: 'n', label: 'Items', al: 'r' }, { k: 'by', label: 'Raised by' }]);
  const rows = list.map((p) => ({
    id: p.docNo, raised: p.status === 'DRAFT' ? 'not sent' : `raised ${D(p.raised)}`, proj: p.site,
    need: `${D(p.neededBy)}${p.late ? ' · late' : ''}`, _s_need: p.neededBy, needTone: p.late ? 'bad' : '',
    st: p.stage, pct: p.status === 'APPROVED' ? [p.pct, `${p.pct}%`] : '—', pend: p.status === 'APPROVED' ? (p.stillToCome || '—') : '—',
    n: p.items, by: p.raisedBy || '—', _key: p.id,
    onClick: () => nav(p.status === 'DRAFT' || p.status === 'RETURNED' ? `/indents/${p.id}/edit` : `/indents/${p.id}`),
  }));
  const pdf = async () => {
    try {
      const open = all.filter((p) => KEY(p) === 'open');
      const out = { cols: cols.filter((c) => c.k !== 'by'), rows: open.map((p) => ({ id: p.docNo, raised: `raised ${D(p.raised)}`, proj: p.site, need: D(p.neededBy), needTone: p.late ? 'bad' : '', st: p.stage, pct: p.status === 'APPROVED' ? [p.pct, `${p.pct}%`] : '—', pend: p.stillToCome || '—', n: p.items })) };
      const name = site ? site.name : 'my sites';
      const res = await saveFile(`PRN status - ${name} - ${new Date().toISOString().slice(0, 10)}.pdf`, reportPdf('PRN status · overall pending', site ? site.name : 'All your sites', out));
      if (res === 'saved') toast('PRN status downloaded.');
    } catch (e) { toast(e.message, 'bad'); }
  };
  return (
    <>
      <PageHead back={{ to: '/', label: 'Home' }} title="PRNs" sub="Material requests from site. Follow each one from request to delivery."
        actions={canWrite('/indents') ? <Btn kind="pri" icon="plus" onClick={() => nav('/indents/new')}>Raise a PRN</Btn> : null} />
      <div className="page-body">
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the PRNs" /> : (
          <>
            {back.length ? <Banner tone="warn"><b>{`${back.length} ${back.length === 1 ? 'PRN' : 'PRNs'} sent back to the site.`}</b> Open {back.length === 1 ? 'it' : 'each one'} to see why, change it and send it again.</Banner> : null}
            <div className="gap">
              <Chips items={[{ label: 'Still to come', n: n.open, on: f === 'open', go: () => setF('open') },
                { label: 'Drafts and sent back', n: n.draft, on: f === 'draft', go: () => setF('draft') },
                { label: 'Received in full', n: n.done, on: f === 'done', go: () => setF('done') }]} />
              <span style={{ flex: 1 }} />
              <Btn kind="sm" icon="down" onClick={pdf}>PRN status PDF</Btn>
            </div>
            <Card flush foot={f === 'done' ? 'Every PRN received in full, newest first. The PRN reports in Reports have them all, item by item.' : 'Soonest needed first. Once a PRN is received in full it moves to Received in full.'}>
              <DataTable cols={cols} rows={rows} filters={['st', 'by']} empty="No PRNs here." minw={980} />
            </Card>
          </>
        )}
      </div>
    </>
  );
}
