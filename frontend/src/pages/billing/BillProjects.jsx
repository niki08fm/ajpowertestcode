import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Tiles, Tag, Btn, Banner, KV, MiniList } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { M, D, inr, pct } from '../../lib/fmt';
import { BillTable, BillSplit, bq, raName } from './common';

/**
 * Billing's projects (design/prototype: SCR.Billing): every project at a
 * glance — contract, billed till date and what is left to bill. Open one
 * for its bills, or raise the next RA bill.
 */
export default function BillProjects() {
  const nav = useNavigate();
  const { access } = useApp();
  const r = useApi('/billdesk/projects');
  const head = <PageHead title="Projects" sub="Every project at a glance: contract, billed till date and what is left to bill. Open one for its bills, or raise the next RA bill." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the projects" /></div></>;
  const bill = access.role === 'Billing';
  const ps = r.data.rows; const live = ps.filter((x) => x.live); const rest = ps.filter((x) => !x.live);
  const sum = (k) => live.reduce((a, x) => a + x[k], 0);
  const pend = ps.flatMap((x) => x.pending || []);
  const card = (x) => {
    const st = x.state; const open = () => nav(`/billing/projects/${x.id}`);
    return (
      <article key={x.id} className="bl-card">
        <button type="button" className="bl-top" onClick={open}><span className="t"><b>{x.name}</b><small>{`${x.client || '—'} · ${x.woNo || '—'}`}</small></span><Tag tone={st.tone}>{st.label}</Tag></button>
        <div className="bl-nums">
          <span><small>Contract</small><b>{M(x.contract)}</b></span>
          <span><small>Billed till date</small><b>{M(x.billed)}</b><em>{`${pct(x.billed, x.contract)}% of contract`}</em></span>
          <span><small>Left to bill</small><b>{M(x.billable)}</b><em>{x.inBill ? `${M(x.inBill)} more in a bill` : 'indented, not billed'}</em></span>
        </div>
        <BillSplit x={x} />
        <div className="bl-leg"><span><i className="bl-b" />{`Billed ${pct(x.billed, x.contract)}%`}</span><span><i className="bl-i" />{`Indented, not billed ${Math.max(0, pct(x.indVal - x.billed, x.contract))}%`}</span><span className="sp" />
          <span className="muted">{x.last ? `Last: RA-${x.last.ra} on ${D(x.last.date)}` : 'No bill yet'}</span></div>
        <footer className="bl-f"><Btn kind="sm" onClick={open}>Overview</Btn><span className="sp" />
          {st.k === 'pending' ? <Btn kind="sm" onClick={() => nav(`/billing/bills/${st.bill.id}`)}>{`Open ${raName(st.bill)}`}</Btn>
            : bill ? <Btn kind="sm pri" icon={st.k === 'ready' ? 'plus' : 'edit'} onClick={() => nav(`/billing/sheet/${x.id}`)}>{st.act}</Btn> : null}
        </footer>
      </article>
    );
  };
  return (
    <>
      {head}
      <div className="page-body">
        <Tiles items={[{ label: 'Contract value', value: M(sum('contract')), sub: `${live.length} projects with material moving` },
          { label: 'Billed till date', value: M(sum('billed')), sub: `${pct(sum('billed'), sum('contract'))}% of the contracts` },
          { label: 'Left to bill', value: M(sum('billable')), sub: 'indented, not billed or in a bill', tone: 'attention' },
          { label: 'With approval', value: M(pend.reduce((a, b) => a + b.value, 0)), sub: pend.map((b) => b.docNo).join(', ') || 'nothing waiting', go: () => nav('/billing/bills') }]} />
        <div className="bl-cards">{live.map(card)}</div>
        {rest.length ? <MiniList title="Not billing yet" sub="No approved BOQ, so nothing is indented yet" max={20}
          rows={rest.map((x) => ({ k: x.id, t: x.name, s: x.client || '—', r: [x.stageLabel, 'neutral'], go: () => nav(`/billing/projects/${x.id}`) }))} /> : null}
      </div>
    </>
  );
}

/** One project, for billing: where the money stands, every RA bill, and line by line how far billing has got. */
export function BillProject() {
  const { siteId } = useParams();
  const nav = useNavigate();
  const { access } = useApp();
  const r = useApi(`/billdesk/projects/${siteId}`, [siteId]);
  const head0 = (t) => <PageHead back={{ to: '/billing', label: 'Projects' }} title={t} sub="Billing overview" />;
  if (r.error) return <>{head0('Project')}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head0('Project')}<div className="page-body"><Loading what="the project" /></div></>;
  const x = r.data.project; const st = x.state; const lines = r.data.lines;
  const act = access.role === 'Billing' && x.live && st.act ? <Btn kind="pri" icon={st.k === 'ready' ? 'plus' : 'edit'} onClick={() => nav(`/billing/sheet/${x.id}`)}>{st.act}</Btn> : null;
  return (
    <>
      {head0(x.name)}
      <div className="page-body">
        <div className="bl-head"><KV items={[['Client', x.client || '—'], ['Work order', x.woNo || '—'], ['GM', x.gm || '—'], ['Site', x.location || '—']]} />{act}</div>
        {st.k === 'pending' ? <Banner tone="info" act={<Btn kind="sm" onClick={() => nav(`/billing/bills/${st.bill.id}`)}>Open it</Btn>}><b>{st.bill.docNo}</b>{st.bill.status === 'AT_SITE' ? ' is being prepared at the site. It comes to Billing when the site sends it.' : ` is with ${(st.bill.who || []).join(' or ') || 'its approvers'}. The next bill can be raised once it is approved or sent back.`}</Banner> : null}
        <Tiles items={[{ label: 'Contract', value: M(x.contract), sub: `${x.woLines} work-order lines` }, { label: 'Indented till date', value: M(x.indVal), sub: `${x.indPct}% of the contract` },
          { label: 'Billed till date', value: M(x.billed), sub: `${pct(x.billed, x.contract)}% · ${x.raisedCount}${x.raisedCount === 1 ? ' bill raised' : ' bills raised'}` },
          { label: 'Left to bill', value: M(x.billable), sub: x.inBill ? `${M(x.inBill)} more is in an open bill` : 'indented, not billed yet', tone: 'attention' }]} />
        {x.live ? (
          <Card title="Billing so far" sub="The whole contract; dark is billed, light is indented but not billed yet">
            <div className="bl-wide"><BillSplit x={x} />
              <div className="bl-leg"><span><i className="bl-b" />{`Billed ${M(x.billed)}`}</span><span><i className="bl-i" />{`Indented, not billed ${M(Math.max(0, x.indVal - x.billed))}`}</span><span><i className="bl-n" />{`Not indented yet ${M(Math.max(0, x.contract - x.indVal))}`}</span></div></div>
          </Card>
        ) : null}
        <Card title="RA bills" sub="Newest first. Click one for its lines and approvals." flush><BillTable list={x.bills} site={x.name} /></Card>
        {x.live ? (
          <Card title="Line by line" sub="Quantities, in each line's own unit" flush>
            <DataTable tools={false} minw={760}
              cols={[{ k: 'd', label: 'Line', sub: 'u', clamp: true }, { k: 'c', label: 'Contract', al: 'r' }, { k: 'i', label: 'Indented till date', al: 'r' }, { k: 't', label: 'Billed till date', al: 'r' }, { k: 'l', label: 'Left to bill', al: 'r' }]}
              rows={lines.map((l) => ({ d: `${l.ln}. ${l.desc}`, u: `${l.unit} · ${inr(l.rate)} a ${l.unit}`, c: bq(l.contract), i: bq(l.ind), t: bq(l.till),
                l: l.left > 0.0005 ? bq(l.left) : l.left < -0.0005 ? `${bq(-l.left)} over` : '—', lTone: l.left < -0.0005 ? 'bad' : l.left > 0.0005 ? 'warn' : '', _key: l.woLineId }))} />
          </Card>
        ) : null}
      </div>
    </>
  );
}
