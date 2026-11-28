import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Card, Tiles, Tag, Btn, Chips, Banner, MiniList, Steps } from '../../components/proto';
import { Icon } from '../../components/icons';
import DataTable from '../../components/DataTable';
import { BoqSheet } from '../planning/BoqList';
import { BillTable } from '../billing/common';
import { M, D, inr, num, pct, days, todayIso } from '../../lib/fmt';
import { dW } from './common';
import { DocMenu } from '../store/common';
import { woDocs, woDocsFor, boqDocsFor } from '../../lib/planDocs';
import { openDoc } from '../../components/DocPanel';

const ALERT_KIND = { SHORT_DELIVERY: 'Short delivery', NOT_SIGNED: 'Challan not signed', PRN_LATE: 'PRN past needed-by', PRN_NOT_ORDERED: 'Not ordered', PO_LATE: 'Supplier late', SUPPLIER_SHORT: 'Supplier delivered short' };
const OWNER_OF = { SHORT_DELIVERY: 'Store', NOT_SIGNED: 'Site', PRN_LATE: 'Procurement', PRN_NOT_ORDERED: 'Procurement', PO_LATE: 'Procurement', SUPPLIER_SHORT: 'Procurement' };
const sinceDays = (d) => (d ? Math.max(0, days(String(d).slice(0, 10), todayIso())) : 0);

/** Contract, billed, cost and margin across the projects in view (design/prototype: deskKpiOver). */
export function PortfolioTiles({ ps, gm }) {
  const nav = useNavigate();
  const live = ps.filter((p) => p.live);
  const b = live.reduce((a, p) => a + p.billed, 0); const c = live.reduce((a, p) => a + p.cost, 0); const lc = live.reduce((a, p) => a + p.contract, 0);
  return (
    <Tiles items={[
      { label: gm ? 'My projects' : 'Projects', value: ps.length, sub: `${live.length} moving · ${ps.length - live.length} setting up`, go: () => nav('/mgmt/projects') },
      { label: 'Contract value', value: M(ps.reduce((a, p) => a + p.contract, 0)), sub: 'work orders received', go: () => nav('/report-center/portfolio') },
      { label: 'Billed to clients', value: M(b), sub: `${pct(b, lc)}% of moving contracts`, go: () => nav('/report-center/portfolio') },
      { label: 'Cost to date', value: M(c), sub: 'material and site expenses', go: () => nav('/mgmt/fin') },
      { label: 'Margin so far', value: M(b - c), sub: `${pct(b - c, b)}% of billed`, tone: b - c < 0 ? 'stopped' : 'done', go: () => nav('/mgmt/fin') },
    ]} />
  );
}

/** Each project: health, material, billing, margin and issues (design/prototype: SCR.ProjTable). */
export function ProjTable({ ps, title, sub }) {
  const nav = useNavigate();
  const rows = ps.map((x) => ({
    name: x.name, client: `${x.client || '—'} · GM ${x.gm || '—'}`, h: [x.health.label, x.health.tone], stage: x.stageLabel,
    ind: x.live ? [x.indPct, `${x.indPct}% of BOQ indented · ${x.sitePct}% at site`] : [0, 'BOQ not approved yet'],
    bill: x.live ? [pct(x.billed, x.contract), `${M(x.billed)} of ${M(x.contract)}`] : [0, `${M(x.contract)} · nothing billed`],
    margin: x.live ? M(x.margin) : '—', mp: x.live ? `${pct(x.margin, x.billed)}% of billed` : '', marginTone: x.margin < 0 ? 'bad' : 'good',
    n: x.issues || '—', nTone: x.issues ? 'warn' : '', _s_n: x.issues, _key: x.id, onClick: () => nav(`/mgmt/projects/${x.id}`),
  }));
  const cols = [{ k: 'name', label: 'Project', sub: 'client' }, { k: 'h', label: 'Health', render: (r) => <span><Tag tone={r.h[1]}>{r.h[0]}</Tag><small>{r.stage}</small></span> }, { k: 'ind', label: 'Material', kind: 'bar' },
    { k: 'bill', label: 'Billed', kind: 'bar' }, { k: 'margin', label: 'Margin', al: 'r', sub: 'mp' }, { k: 'n', label: 'Issues', al: 'r' }];
  return <Card title={title} sub={sub} flush><DataTable cols={cols} rows={rows} minw={820} /></Card>;
}

/** Projects (design/prototype: SCR.Projects): health, progress and money for each project in view. */
export default function Projects() {
  const { branchId, access } = useApp();
  const r = useApi(`/mgmt/projects${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const head = <PageHead title="Projects" sub="Health, progress and money for each project in your view." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the projects" /></div></>;
  const ps = r.data.rows;
  return (
    <>
      {head}
      <div className="page-body">
        <PortfolioTiles ps={ps} gm={access.role === 'General Manager'} />
        <ProjTable ps={ps} title={`${ps.length} projects`} sub="Click a project for its detail." />
      </div>
    </>
  );
}

/** The client's work order, line by line. */
function WoSheet({ siteId, onClose }) {
  const r = useApi(`/work-orders/site/${siteId}`);
  const toast = useToast();
  return (
    <Modal wide title={r.data ? `Work order ${r.data.clientWoNo || r.data.docNo}` : 'Work order'} sub={r.data ? `Ours ${r.data.docNo} · ${r.data.lineCount} lines · ${M(r.data.value)}` : ''} onClose={onClose}
      footer={r.data ? <><DocMenu kind="" label="Download" items={woDocs(r.data, true, toast)} /><span className="sp" /><Btn onClick={onClose}>Close</Btn></> : null}>
      {r.error ? <ErrorNote error={r.error} /> : !r.data ? <Loading what="the work order" /> : (
        <DataTable tools={r.data.lines.length > 8} minw={640}
          cols={[{ k: 'sno', label: 'Sl no' }, { k: 'd', label: 'Description', clamp: true }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'r', label: 'Rate', al: 'r', sub: 'rs' }, { k: 'v', label: 'Value', al: 'r' }]}
          rows={r.data.lines.map((l) => ({ sno: l.sno, d: l.description, q: `${num(l.qty)} ${l.uom}`, r: inr(Number(l.supply_rate) + Number(l.inst_rate)), rs: `supply ${inr(l.supply_rate)} · install ${inr(l.inst_rate)}`, v: inr(l.line_total), _key: l.id }))} />
      )}
    </Modal>
  );
}

const PRN_COLS = [{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }, { k: 'st', label: 'Where it is', kind: 'tag' }, { k: 'pct', label: 'At site', kind: 'bar' }, { k: 'left', label: 'Still to come' }, { k: 'need', label: 'Needed by', sub: 'needSub' }];
const DLV_COLS = [{ k: 'id', label: 'Document', kind: 'code', sub: 'kind' }, { k: 'what', label: 'What' }, { k: 'when', label: 'When' }, { k: 'st', label: 'State', kind: 'tag' }];
const BOQ_WORD = { DRAFT: 'draft', SUBMITTED: 'with approval', RETURNED: 'sent back', LOCKED: 'approved' };

/**
 * One project, for the GM and Management (design/prototype: SCR.Project):
 * a short head (where it stands, the work order and the BOQ), four numbers,
 * then tabs. Each tab opens on what is still moving; what is finished sits
 * one chip away.
 */
export function Project() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { branches } = useApp();
  const r = useApi(`/mgmt/projects/${id}`, [id]);
  const toast = useToast();
  const [doc, setDoc] = useState(null);
  const [prS, setPr] = useState('open');
  const [dcS, setDc] = useState('coming');
  const [blS, setBl] = useState('open');
  const head0 = (t, s) => <PageHead back={{ to: '/mgmt/projects', label: 'Projects' }} title={t} sub={s} />;
  if (r.error) return <>{head0('Project')}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head0('Project')}<div className="page-body"><Loading what="the project" /></div></>;
  const d = r.data; const x = d.project; const today = todayIso();
  const go = (k) => setSp(k === 'overview' ? {} : { tab: k }, { replace: true });
  const prnOpen = d.prns.filter((p) => !p.full).sort((a, b) => ((a.neededBy || '9') < (b.neededBy || '9') ? -1 : 1));
  const prnDone = d.prns.filter((p) => p.full).sort((a, b) => ((a.raised || '') < (b.raised || '') ? 1 : -1));
  const pLate = prnOpen.filter((p) => p.status === 'APPROVED' && p.neededBy && p.neededBy < today);
  const leftOf = (p) => (p.status !== 'APPROVED' ? 'waits for approval' : p.stillToCome || 'everything is at site');
  const bOpen = d.bills.filter((b) => b.status !== 'RAISED');
  const bFin = d.bills.filter((b) => b.status === 'RAISED').sort((a, b) => (a.date < b.date ? 1 : -1));
  const lastBill = bFin[0] || null;
  const mo = d.money;
  const span = x.finish && x.start ? Math.max(1, days(x.start, x.finish)) : 0;
  const gone = span ? Math.max(0, Math.min(span, days(x.start, today))) : 0;
  const iss = x.alerts || [];
  const boqWord = d.boq ? (d.boq.status === 'DRAFT' && d.boq.chain === 'RETURNED' ? 'RETURNED' : d.boq.status) : null;

  const tiles = [
    { label: 'Contract value', value: M(x.contract), sub: `${x.woLines} work-order lines` },
    { label: 'Billed', value: M(x.billed), sub: `${pct(x.billed, x.contract)}% of contract · ${M(x.billable)} left to bill`, go: () => go('bills') },
    { label: 'Margin before labour', value: x.live && mo ? M(mo.margin) : '—', tone: !x.live || !mo ? '' : mo.margin < 0 ? 'stopped' : 'done', sub: mo && mo.billed ? `${pct(mo.margin, mo.billed)}% of billed · cost ${M(mo.cost)}` : 'nothing billed yet', go: () => nav(`/mgmt/fin?project=${x.id}`) },
    { label: 'Material at site', value: `${x.sitePct}%`, sub: `of the BOQ · ${x.indPct}% indented`, go: () => go('boq') },
  ];
  const steps = [
    { label: 'Work order', sub: x.woNo ? `${x.woNo} · received` : 'not entered', cls: x.woNo ? 'done' : 'now' },
    { label: 'BOQ', sub: `${x.boqNo || 'not started'} · ${!boqWord ? 'not started' : boqWord === 'LOCKED' && x.overLines ? 'amendment due' : BOQ_WORD[boqWord]}`, cls: x.stage === 'live' ? 'done' : x.stage === 'amend' ? 'bad' : x.woNo ? 'now' : '' },
    { label: 'PRNs', sub: x.live ? `${prnOpen.length} still to deliver` : 'not yet', cls: x.live ? 'done' : '' },
    { label: 'Material at site', sub: x.live ? `${x.sitePct}% of the BOQ` : 'not yet', cls: x.live ? (x.health.key === 'late' ? 'now' : 'done') : '' },
    { label: 'Billing', sub: lastBill ? `RA-${lastBill.ra} · ${D(lastBill.date)}` : 'not started', cls: lastBill ? 'done' : '' },
  ];
  const TABS = [['overview', 'Overview'], ['prns', 'PRNs', prnOpen.length], ['dlv', 'Deliveries', d.coming.length], ['bills', 'Bills', bOpen.length], ['boq', 'BOQ progress'], ['docs', 'Documents']];
  const tab = TABS.some((t) => t[0] === sp.get('tab')) ? sp.get('tab') : 'overview';
  const chips = (st, set, items) => <Chips items={items.map((c) => ({ label: c[1], n: c[2], on: st === c[0], go: () => set(c[0]) }))} />;
  const prnRows = (list) => list.map((p) => {
    const late = p.status === 'APPROVED' && p.neededBy && p.neededBy < today && !p.full;
    return { id: p.docNo, raised: `raised ${D(p.raised)}`, st: p.stage, pct: [p.pct, `${p.pct}%`], left: leftOf(p), need: D(p.neededBy), needSub: late ? `${dW(days(p.neededBy, today))} late` : '', _key: p.id, onClick: () => openDoc(`/indents/${p.id}`) };
  });
  const dlvRows = (list) => list.map((v) => ({ id: v.id, kind: v.kind, what: v.what, when: v.when, st: v.st, _key: v.key, onClick: () => nav(v.go) }));
  const docCard = (o) => (
    <article className="pj-doc">
      <div className="pj-doc-h"><span className="pj-doc-ic"><Icon name={o.icon} size={20} /></span><span className="t"><b>{o.title}</b><small>{o.no}</small></span><Tag tone={o.tone}>{o.state}</Tag></div>
      <dl className="pj-doc-f">{o.facts.map((f) => <div key={f[0]}><dt>{f[0]}</dt><dd>{f[1]}</dd></div>)}</dl>
      <div className="pj-doc-a">{o.open ? <Btn kind="sm pri" icon="eye" onClick={o.open}>Open</Btn> : null}{o.dl ? <DocMenu label="Download" items={o.dl} /> : null}{o.empty ? <span className="muted" style={{ fontSize: '13px' }}>{o.empty}</span> : null}</div>
    </article>
  );
  const branch = (branches || []).find((b) => b.id === x.branchId);
  const PO_ST = (o) => (o.status === 'SUBMITTED' ? ['Waiting for signature', 'info'] : o.status === 'RETURNED' ? ['Sent back', 'stopped'] : o.status === 'DRAFT' ? ['Draft', 'neutral']
    : o.stage === 'RECEIVED' ? ['Received', 'done'] : o.overdue ? ['Late', 'stopped'] : o.stage === 'PARTIAL' ? ['Part received', 'attention'] : ['Ordered', 'info']);
  const EXP_ST = (e) => ({ SUBMITTED: ['With the GM', 'info'], RETURNED: ['Sent back', 'stopped'], REJECTED: ['Refused', 'neutral'] }[e.status]
    || (e.outcome === 'PART_APPROVED' ? ['Part approved', 'attention'] : e.outcome === 'NIL_APPROVED' ? ['Nothing allowed', 'neutral'] : ['Approved', 'done']));

  return (
    <>
      {head0(x.name, `${x.client || '—'} · GM ${x.gm || '—'}${x.pm ? ` · PM ${x.pm}` : ''}`)}
      <div className="page-body">
        <section className="pj-hero">
          <div className="pj-meta"><Tag tone={x.health.tone}>{x.health.label}</Tag>
            <span><small>Work order</small><b>{x.woNo || 'Not entered'}</b></span>
            <span><small>BOQ</small><b>{(x.boqNo || 'Not started') + (boqWord && boqWord !== 'LOCKED' ? ` · ${BOQ_WORD[boqWord]}` : '')}</b></span>
            <span><small>Branch</small><b>{branch ? branch.name : x.branch || '—'}</b></span>
            {span ? <span className="pj-time"><small>{x.start > today ? `Starts ${D(x.start)}` : `Day ${gone} of ${span}`}</small><span className="bar"><i style={{ width: `${pct(gone, span)}%` }} /></span></span> : null}
          </div>
          <div className="pj-acts">
            {x.woNo ? <Btn icon="list" onClick={() => setDoc('wo')}>Work order</Btn> : null}
            {x.boqId ? <Btn icon="grid" onClick={() => setDoc('boq')}>BOQ</Btn> : null}
            <Btn icon="wallet" onClick={() => nav(`/mgmt/fin?project=${x.id}`)}>Profit and loss</Btn>
          </div>
        </section>
        <Tiles items={tiles} />
        <div className="tabbar pj-tabs" role="tablist" aria-label="Project">
          {TABS.map((t) => <button key={t[0]} type="button" role="tab" aria-selected={tab === t[0] ? 'true' : 'false'} onClick={() => go(t[0])}>{t[1]}{t[2] ? <span className="pj-tn">{t[2]}</span> : null}</button>)}
        </div>

        {tab === 'overview' ? (
          <>
            <Card title="Where the project is"><Steps steps={steps} /></Card>
            <div className="pj-ov">
              <MiniList title="Still to reach the site" sub="Open PRNs, the soonest needed first" all={() => go('prns')} total={prnOpen.length} empty="Every PRN is at site."
                rows={prnOpen.map((p) => { const late = p.status === 'APPROVED' && p.neededBy && p.neededBy < today; return { k: p.id, t: `${p.docNo} · needed ${D(p.neededBy)}`, s: p.status !== 'APPROVED' ? 'Waits for approval' : p.stillToCome || 'Everything is at site', r: [late ? `${dW(days(p.neededBy, today))} late` : p.stage[0], late ? 'stopped' : p.stage[1]], go: () => openDoc(`/indents/${p.id}`) }; })} />
              <div className="pj-col">
                <MiniList title="Needs attention" sub="Worked out live from the documents" all={() => nav('/alerts')} total={iss.length} empty="Nothing needs attention."
                  rows={iss.map((i) => ({ k: i.key, t: i.title, s: `${ALERT_KIND[i.kind] || i.kind} · ${OWNER_OF[i.kind] || 'Management'} acts`, r: [dW(sinceDays(i.since)), i.tone], go: i.link ? () => nav(i.link) : null }))} />
                <MiniList title="Coming to the site" sub="Challans on the road and supplier orders due" all={() => go('dlv')} total={d.coming.length} empty="Nothing is on the way."
                  rows={d.coming.map((v) => ({ k: v.key, t: `${v.id} · ${v.from}`, s: v.what, r: v.st, go: () => nav(v.go) }))} />
              </div>
            </div>
          </>
        ) : null}

        {tab === 'prns' ? (
          <>
            {chips(prS, setPr, [['open', 'Still to deliver', prnOpen.length], ['done', 'Delivered in full', prnDone.length], ['all', 'All', d.prns.length]])}
            {prS === 'open' && pLate.length ? <Banner tone="warn">{`${pLate.length}${pLate.length === 1 ? ' PRN is' : ' PRNs are'} past the needed-by date: ${pLate.map((p) => p.docNo).join(', ')}.`}</Banner> : null}
            <div className="card"><DataTable cols={PRN_COLS} rows={prnRows(prS === 'open' ? prnOpen : prS === 'done' ? prnDone : prnOpen.concat(prnDone))} empty="Nothing here." minw={720} /></div>
            <p className="muted pj-note">{prS === 'open' ? 'The soonest needed first. A PRN moves to Delivered in full once the site has received everything on it.' : 'Newest first. Click a PRN for its lines, the challans and orders that carried it.'}</p>
          </>
        ) : null}

        {tab === 'dlv' ? (
          <>
            {chips(dcS, setDc, [['coming', 'Coming', d.coming.length], ['got', 'Received', d.received.length]])}
            <div className="card"><DataTable cols={DLV_COLS} rows={dlvRows(dcS === 'coming' ? d.coming : d.received)} empty={dcS === 'coming' ? 'Nothing is on the way to this site.' : 'Nothing received yet.'} minw={680} /></div>
            <p className="muted pj-note">{dcS === 'coming' ? 'Challans from the store that are not received in full, and supplier orders delivering straight to this site — the soonest first.' : 'Every challan received in full and every supplier delivery (GRN) at this site, newest first.'}</p>
          </>
        ) : null}

        {tab === 'bills' ? (
          <>
            <div className="pj-billsum">
              {[['Contract', M(x.contract)], ['Billed', M(x.billed)], ['In a bill, not raised', M(x.inBill || 0)], ['Left to bill', M(x.billable)]].map((m) => <div key={m[0]}><small>{m[0]}</small><b>{m[1]}</b></div>)}
              <span className="pj-bbar"><i className="b" style={{ width: `${pct(x.billed, x.contract)}%` }} /><i className="p" style={{ width: `${pct(x.inBill || 0, x.contract)}%` }} /><i className="l" style={{ width: `${pct(x.billable, x.contract)}%` }} /></span>
            </div>
            {chips(blS, setBl, [['open', 'Open', bOpen.length], ['done', 'Raised to the client', bFin.length]])}
            <div className="card"><BillTable list={blS === 'open' ? bOpen : bFin} site={x.name} /></div>
          </>
        ) : null}

        {tab === 'boq' ? (
          <Card title="BOQ against what moved" sub={`${x.boqNo || 'No BOQ'} · allowance ${d.boq?.overAllow ? (d.boq.overPct ? `${d.boq.overPct}%` : 'no limit') : '0%'} over the estimate`} flush
            act={x.boqId ? <Btn kind="sm" icon="grid" onClick={() => setDoc('boq')}>Open the BOQ</Btn> : null}>
            <DataTable minw={760} empty="The BOQ is not prepared yet."
              cols={[{ k: 'd', label: 'Line', clamp: true }, { k: 'est', label: 'Estimate', al: 'r' }, { k: 'ind', label: 'Indented', al: 'r' }, { k: 'rx', label: 'At site', al: 'r' }, { k: 'iss', label: 'Issued', al: 'r' }, { k: 'use', label: 'Indented vs estimate', kind: 'bar' }]}
              rows={d.flow.map((l) => ({ d: `${l.ln}. ${l.desc}`, est: `${num(l.est)} ${l.uom}`, ind: `${num(l.ind)} ${l.uom}`, indTone: l.over ? 'bad' : '', rx: `${num(l.rx)} ${l.uom}`, iss: `${num(l.cons)} ${l.uom}`, use: [pct(l.ind, l.est), `${pct(l.ind, l.est)}%${l.over ? ' · over' : ''}`], _key: l.woLineId }))} />
          </Card>
        ) : null}

        {tab === 'docs' ? (
          <>
            <div className="pj-docs">
              {docCard({ icon: 'list', title: 'Work order', no: x.woNo ? `${x.woNo} · ours ${x.ourWo || '—'}` : 'Not entered yet', state: !x.woNo ? 'Not entered' : d.wo.editable ? 'Can be corrected' : 'Locked', tone: !x.woNo ? 'neutral' : d.wo.editable ? 'attention' : 'done',
                facts: [['Client', x.client || '—'], ['Lines', String(d.wo.lines)], ['Contract value', M(x.contract)], ['Amended lines', String(d.wo.amended)]],
                open: x.woNo ? () => setDoc('wo') : null, dl: x.woNo ? woDocsFor(x.id, true, toast) : null, empty: x.woNo ? '' : 'Planning enters it from the client’s work order.' })}
              {docCard({ icon: 'grid', title: 'BOQ', no: d.boq ? `${d.boq.no} · against ${x.woNo || '—'}` : 'Not started yet', state: !boqWord ? 'Not started' : boqWord === 'LOCKED' ? 'Approved' : BOQ_WORD[boqWord].replace(/^./, (c) => c.toUpperCase()),
                tone: { LOCKED: 'done', SUBMITTED: 'info', RETURNED: 'stopped', DRAFT: 'neutral' }[boqWord] || 'neutral',
                facts: [['Prepared by', d.boq?.by || '—'], ['Level 1 · GM', d.boq?.l1 || '—'], ['Level 2 · Management', d.boq?.l2 || '—'], ['Allowance · amendments', `${d.boq ? (d.boq.overAllow ? (d.boq.overPct ? `${d.boq.overPct}%` : 'No limit') : 'Hard stop') : '—'} · ${d.boq?.amends || 0}`]],
                open: d.boq ? () => setDoc('boq') : null, dl: d.boq && x.boqId ? boqDocsFor(x.boqId, toast) : null, empty: d.boq ? '' : 'Planning prepares it once the work order is in.' })}
            </div>
            <div className="half">
              <Card title="Purchase orders for this project" flush>
                <DataTable minw={420} empty="No orders." cols={[{ k: 'id', label: 'Order', kind: 'code', sub: 'sup' }, { k: 'to', label: 'Delivers to' }, { k: 'st', label: 'State', kind: 'tag' }]}
                  rows={d.orders.map((o) => ({ id: o.docNo, sup: o.sup, to: o.to, st: PO_ST(o), _key: o.id, onClick: () => openDoc(`/purchase-orders/${o.id}`) }))} />
              </Card>
              <Card title="Expense claims" flush>
                <DataTable minw={420} empty="No claims." cols={[{ k: 'id', label: 'Claim', kind: 'code' }, { k: 'what', label: 'What' }, { k: 'amt', label: 'Amount', al: 'r' }, { k: 'st', label: 'State', kind: 'tag' }]}
                  rows={d.expenses.map((e) => ({ id: e.docNo, what: e.what, amt: inr(e.amount), st: EXP_ST(e), _key: e.id }))} />
              </Card>
            </div>
          </>
        ) : null}
      </div>
      {doc === 'wo' ? <WoSheet siteId={x.id} onClose={() => setDoc(null)} /> : null}
      {doc === 'boq' && x.boqId ? <BoqSheet boqId={x.boqId} onClose={() => setDoc(null)} /> : null}
    </>
  );
}
