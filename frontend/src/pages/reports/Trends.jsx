import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Btn, Card, Tiles, Chart, Empty, MiniList, Spine } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { withBranch } from '../../api';
import { D, M } from '../../lib/fmt';

/**
 * Charts and trends (design/prototype: SCR.Trends): Position, Cost and
 * margin, Procurement and Material, worked out from the live documents.
 * Each tab reads top to bottom: the headline numbers, the picture, then
 * the rows behind it; every chart and row opens what is behind it.
 * Management and GMs get every tab; Procurement buying and material; the
 * Store material; the project manager and the site team material at their
 * own sites, in quantities only — the server decides.
 */
const TABS = { position: 'Position', money: 'Cost and margin', buying: 'Procurement', material: 'Material' };
const L = (v) => Math.round((Number(v) || 0) / 1e3) / 100;          // ₹ lakh
const K = (v) => Math.round((Number(v) || 0) / 100) / 10;           // ₹ thousand
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

export default function Trends() {
  const { branchId } = useApp();
  const [sp, setSp] = useSearchParams();
  const t = useApi('/reports/trends');
  const tabs = t.data?.tabs || [];
  const tab = tabs.includes(sp.get('tab')) ? sp.get('tab') : tabs[0];
  const head = (
    <PageHead back={{ to: '/report-center', label: 'Report center' }} title="Charts and trends"
      sub="Position, cost and margin, procurement and material — worked out from the live documents. Click any chart or row for what is behind it." />
  );
  if (t.error) return <>{head}<div className="page-body"><ErrorNote error={t.error} onRetry={t.reload} /></div></>;
  if (!t.data) return <>{head}<div className="page-body"><Loading what="the charts" /></div></>;
  if (!tabs.length) return <>{head}<div className="page-body"><Card><Empty title="No charts for this login" /></Card></div></>;
  return (
    <>
      {head}
      <div className="page-body">
        {tabs.length > 1 ? (
          <div className="tabbar" role="tablist" aria-label="Analysis">{tabs.map((x) => (
            <button key={x} type="button" role="tab" aria-selected={tab === x ? 'true' : 'false'} onClick={() => setSp({ tab: x }, { replace: true })}>{TABS[x]}</button>
          ))}</div>
        ) : null}
        <Tab key={`${tab}:${branchId || ''}`} tab={tab} branchId={branchId} />
      </div>
    </>
  );
}

function Tab({ tab, branchId }) {
  const nav = useNavigate();
  const r = useApi(withBranch(`/reports/trends/${tab}`, branchId), [tab, branchId]);
  if (r.error) return <ErrorNote error={r.error} onRetry={r.reload} />;
  if (!r.data) return <Loading what={TABS[tab].toLowerCase()} />;
  const go = (path) => () => nav(path);
  const rep = (id) => go(`/report-center/${id}`);
  const Body = { position: Position, money: Money, buying: Buying, material: Material }[tab];
  return <Body d={r.data} go={go} rep={rep} nav={nav} />;
}

const withGo = (nav, rows) => rows.map((x) => (x._go ? { ...x, onClick: () => nav(x._go) } : x));

function Position({ d, go, rep, nav }) {
  const val = (stage) => d.stuck.find((x) => x.stage === stage)?.v || 0;
  return (
    <>
      <Tiles items={[
        { label: 'Order book', value: M(d.orderBook), sub: `${d.projects} ${d.projects === 1 ? 'project' : 'projects'} · work orders in hand`, go: rep('portfolio') },
        { label: 'Used at site, not billed', value: M(val('Used at site, not billed')), sub: 'at work-order rates', tone: val('Used at site, not billed') > 0 ? 'attention' : '', go: rep('wip') },
        { label: 'Approved, not ordered', value: M(val('Approved, not decided') + val('In the cart, not ordered')), sub: 'PRN lines still with Procurement', go: rep('unordered') },
        { label: 'Ordered, not received', value: M(val('Ordered, not received')), sub: 'with suppliers', go: rep('pending') },
      ]} />
      <Card title="Material flow" sub="Every rupee of material moves left to right, valued at store rates. A big drop between two stages is material or money sitting still. Click a stage for its register.">
        <Spine steps={d.spine.map((s) => ({ ...s, go: go(s.go) }))} fmt={M} />
      </Card>
      <div className="half">
        <Card title="How long documents have waited" sub="Open approvals, orders and challans, by age" act={<Btn kind="sm" onClick={rep('ageing')}>See all</Btn>}>
          {d.ageing.n ? <Chart groups={d.ageing.groups} series={d.ageing.types} unit="documents" title="Open documents by age" /> : <Empty title="Nothing is waiting" />}
        </Card>
        <Card title="Where value is stuck" sub="Each row is a queue someone can move today" flush>
          <DataTable tools={false} cols={[{ k: 'stage', label: 'Stage', sub: 'owner' }, { k: 'n', label: 'Docs', al: 'r' }, { k: 'v', label: 'Value', al: 'r' }]}
            rows={withGo(nav, d.stuck.map((x, i) => ({ stage: x.stage, owner: x.owner, n: x.n, v: x.v ? M(x.v) : '—', _go: x.go, _key: i })))} empty="Nothing is stuck." />
        </Card>
      </div>
    </>
  );
}

function Money({ d, rep, nav }) {
  const t = d.total;
  let rb = 0; let rc = 0;
  const cum = d.months.map((m) => { rb += m.billed; rc += m.cost; return { label: m.label, values: [L(rb), L(rc)] }; });
  const live = d.projects;
  return (
    <>
      <Tiles items={[
        { label: 'Billed to clients', value: M(t.billed), sub: 'raised RA bills', go: rep('bills') },
        { label: 'Cost to date', value: M(t.cost), sub: 'material and site expenses, before labour', go: rep('pl') },
        { label: 'Margin so far', value: M(t.margin), sub: t.billed ? `${pct(t.margin, t.billed)}% of billed` : 'nothing billed yet', tone: t.margin < 0 ? 'stopped' : 'done', go: rep('pl') },
        { label: 'Used at site, not billed', value: M(d.wip), sub: 'billing to catch up', go: rep('wip') },
      ]} />
      <div className="half">
        <Card title="Billed and cost by month" sub="Billing arrives in RA bills; cost every month">
          <Chart groups={d.months.map((m) => ({ label: m.label, values: [L(m.billed), L(m.cost)] }))} series={['Billed', 'Cost']} unit="₹ lakh" title="Billed and cost by month" />
        </Card>
        <Card title="Running totals" sub="When cost runs above billing, the projects are funding the client">
          <Chart groups={cum} series={['Billed so far', 'Cost so far']} unit="₹ lakh" title="Running totals" />
        </Card>
      </div>
      <Card title="Margin by project" sub="Before labour · click a project for its detail" flush>
        <DataTable tools={false} minw={720} empty="No project has material moving yet."
          cols={[{ k: 'n', label: 'Project', sub: 'c' }, { k: 'b', label: 'Billed', al: 'r' }, { k: 'mat', label: 'Material', al: 'r' }, { k: 'lab', label: 'Labour', al: 'r' },
            { k: 'oth', label: 'Other', al: 'r' }, { k: 'm', label: 'Margin', al: 'r', sub: 'mp' }]}
          rows={withGo(nav, live.map((p) => ({ n: p.name, c: p.client, b: M(p.billed), mat: M(p.material), lab: '—', oth: M(p.expenses), m: M(p.margin), mTone: p.margin < 0 ? 'bad' : 'good',
            mp: p.billed ? `${pct(p.margin, p.billed)}% of billed` : 'nothing billed', _go: p.go, _key: p.id })))} />
      </Card>
      <div className="half">
        <Card title="Where the cost went" sub="All live projects, ₹ lakh · labour joins in a later stage">
          <Chart horizontal groups={[{ label: 'Material', values: [L(t.material)] }, { label: 'Site expenses', values: [L(t.expenses)] }]} title="Where the cost went" />
        </Card>
        <Card title="Site expenses by head" sub="Approved claims, ₹ thousand" act={<Btn kind="sm" onClick={rep('expenses')}>See all</Btn>}>
          {d.heads.length ? <Chart horizontal groups={d.heads.map((h) => ({ label: h.cat, values: [K(h.v)] }))} title="Site expenses by head" /> : <Empty title="No approved expenses yet" />}
        </Card>
      </div>
    </>
  );
}

function Buying({ d, go, rep }) {
  return (
    <>
      <Tiles items={[
        { label: 'On order now', value: M(d.onOrder), sub: `${d.open} ${d.open === 1 ? 'order' : 'orders'} still to arrive`, go: rep('pending') },
        { label: 'Orders late', value: d.late, sub: d.late ? 'chase the supplier' : 'all on time', tone: d.late ? 'stopped' : 'done', go: rep('pending') },
        { label: 'Approved, not ordered', value: `${d.unordered.lines} ${d.unordered.lines === 1 ? 'line' : 'lines'}`, sub: `${M(d.unordered.value)} at last paid`, go: rep('unordered') },
        { label: 'Bought so far', value: M(d.bought), sub: 'all projects and the store', go: rep('category') },
      ]} />
      <div className="half">
        <Card title="Ordered and received by month" sub="Basic value before GST">
          <Chart groups={d.monthly} series={['Ordered', 'Received']} unit="₹ lakh" title="Ordered and received by month" />
        </Card>
        <Card title="Spend by category" sub="What has been bought, ₹ lakh" act={<Btn kind="sm" onClick={rep('category')}>See all</Btn>}>
          {d.cats.length ? <Chart horizontal groups={d.cats.map((c) => ({ label: c.cat, values: [L(c.v)] }))} title="Spend by category" /> : <Empty title="Nothing bought yet" />}
        </Card>
      </div>
      <div className="half">
        <Card title="Suppliers by value received" sub="Approved orders, ₹ thousand" act={<Btn kind="sm" onClick={rep('supplier')}>See all</Btn>}>
          {d.sups.length ? <Chart horizontal groups={d.sups.map((s) => ({ label: s.name, values: [K(s.v)] }))} title="Suppliers by value received" /> : <Empty title="Nothing received yet" />}
        </Card>
        <MiniList title="Orders still to arrive" sub="Soonest due first" all={rep('pending')} empty="Nothing on order"
          rows={d.orders.map((o) => ({ k: o.id, t: `${o.docNo} · ${o.sup}`, s: `${o.pct}% received · to ${o.to}`, r: o.late ? `${o.late} ${o.late === 1 ? 'day' : 'days'} late` : o.due ? `due ${D(o.due)}` : 'no due date',
            tone: o.late ? 'bad' : '', go: go(`/purchase-orders/${o.id}`) }))} />
      </div>
    </>
  );
}

function Material({ d, nav }) {
  const [pick, setPick] = useState(null);
  const tl = d.tiles;
  const tiles = d.money ? [
    { label: 'Stock value', value: M(tl.total), sub: 'everything in hand, at store rates' },
    { label: 'In the stores', value: M(tl.store), sub: `${tl.storeLines} item lines` },
    { label: 'At sites', value: M(tl.site), sub: `${tl.siteLines} item lines on ${tl.sitesHeld} ${tl.sitesHeld === 1 ? 'site' : 'sites'}` },
    { label: 'Biggest single holding', value: tl.biggest ? M(tl.biggest.v) : '—', sub: tl.biggest ? `${tl.biggest.item} · ${tl.biggest.where}` : '' },
  ] : [
    { label: 'Item lines in hand', value: tl.lines, sub: `at ${tl.places} ${tl.places === 1 ? 'place' : 'places'}` },
    { label: 'Items running low', value: tl.low, sub: 'under 15% of what arrived' },
  ];
  const tb = d.table;
  return (
    <>
      <Tiles items={tiles} />
      {d.places.length > 1 ? (
        <div className="half">
          <Card title="Where the material is" sub={`${d.money ? 'Value in hand by place, ₹ lakh' : 'Item lines in hand by place'} · click a place to list only its stock below`}>
            <Chart horizontal groups={d.places.map((p) => ({ label: p.name, values: [d.money ? L(p.v) : p.n] }))} title="Where the material is" picked={pick} onPick={setPick} />
          </Card>
          {d.money ? (
            <Card title="Biggest holdings" sub="Item at a place, ₹ lakh">
              <Chart horizontal groups={d.big.map((b) => ({ label: b.item, sub: b.where, values: [L(b.v)] }))} title="Biggest holdings" />
            </Card>
          ) : <span />}
        </div>
      ) : null}
      <Card title="Stock everywhere" sub="Every item at every place you can see. Search an item to find where it is and how much." flush foot={tb.foot}>
        <DataTable cols={tb.cols} rows={withGo(nav, tb.rows)} tools visual pick={pick} minw={720} empty="No stock in hand." />
      </Card>
    </>
  );
}
