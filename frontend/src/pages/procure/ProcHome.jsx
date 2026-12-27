import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Tiles, Stats, Legend, MiniList, useRo } from '../../components/proto';
import DataTable from '../../components/DataTable';
import Desk, { CustomizeButton } from '../../components/Desk';
import { D, M } from '../../lib/fmt';
import { q } from './common';

const clamp = (v) => Math.max(0, Math.min(100, v || 0));
const TONE = { bad: 'bad-t', good: 'good-t', warn: 'warn-t' };
const ALERT_KIND = { SHORT_DELIVERY: 'Short delivery', NOT_SIGNED: 'Not signed for', PRN_LATE: 'PRN late', PRN_NOT_ORDERED: 'PRN not ordered', PO_LATE: 'Order late', SUPPLIER_SHORT: 'Supplier delivered short' };

/** Rows of stacked bars (design/prototype: UI.Bars). */
const Bars = ({ legend, rows }) => (
  <div>
    {legend ? <div style={{ padding: '0 20px 10px' }}><Legend items={legend} /></div> : null}
    {rows.map((r, i) => {
      const inner = [<span key="a"><b>{r.label}</b>{r.sub ? <small>{r.sub}</small> : null}</span>,
        <span key="b" className="stack">{r.segs.map((s, j) => <i key={j} className={s.cls} style={{ width: `${clamp(s.w)}%` }} title={s.tip} />)}</span>,
        <span key="c" className="r"><span className={TONE[r.vcls] || ''}>{r.value}</span>{r.vsub ? <small>{r.vsub}</small> : null}</span>];
      return r.go ? <button key={i} type="button" className="brow" onClick={r.go}>{inner}</button> : <div key={i} className="brow">{inner}</div>;
    })}
  </div>
);

/**
 * Procurement's Home (design/prototype: SCR.DESKS.PROC): to do at a
 * glance, short in the store, what needs you; the stock check for every
 * open PRN, orders in flight and the buying numbers can be added.
 */
export default function ProcHome() {
  const ro = useRo();
  const nav = useNavigate();
  const { user, branchId, branchName } = useApp();
  const [customizing, setCustomizing] = useState(false);
  const r = useApi(`/procure/home${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const al = useApi(`/alerts${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const head = (
    <div className="page-head">
      <div style={{ minWidth: 0, flex: '1 1 420px' }}><h1>Procurement desk</h1><p>{`${today} · ${branchId ? `${branchName} branch` : 'All branches'}`}</p></div>
      <div className="acts"><CustomizeButton onClick={() => setCustomizing(true)} /></div>
    </div>
  );
  if (r.error) return <>{ro ? null : head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{ro ? null : head}<div className="page-body"><Loading what="your home" /></div></>;
  const d = r.data;
  const iss = (al.data?.rows || []);
  const cues = () => (
    <Stats items={[
      { label: 'In approval', value: d.underApproval.length, sub: 'PRNs', tone: 'info', icon: 'clock', go: () => nav('/procure/prns?tab=appr') },
      { label: 'To decide', value: d.toDecide, sub: `lines on ${d.prns} PRNs`, tone: 'attention', icon: 'clipboard', go: () => nav('/procure/prns') },
      { label: 'In the cart', value: d.cart, sub: 'items to order', tone: 'info', icon: 'cart', go: () => nav('/procure/cart') },
      { label: 'To be signed', value: d.wait, sub: 'purchase orders', tone: 'info', icon: 'clock', go: () => nav('/procure/orders') },
      { label: 'Items short', value: d.short.length, sub: 'in the store', tone: 'stopped', icon: 'alert', go: () => nav('/procure/stock?flt=short') },
      { label: 'Orders late', value: d.late, sub: 'chase the supplier', tone: 'stopped', icon: 'truck', go: () => nav('/procure/orders') }]} />
  );
  const numbers = () => (
    <Tiles items={[
      { label: 'PRN lines to decide', value: d.toDecide, sub: `on ${d.prns} PRNs · store or buy`, tone: d.toDecide ? 'attention' : '', go: () => nav('/procure/prns') },
      { label: 'In the cart', value: d.cart, sub: 'items to order', go: () => nav('/procure/cart') },
      { label: 'Items short', value: d.short.length, sub: 'not covered by stock or orders', tone: d.short.length ? 'stopped' : '', go: () => nav('/procure/stock?flt=short') },
      { label: 'Orders in approval', value: d.wait, sub: 'orders to be signed', go: () => nav('/procure/orders') },
      { label: 'Orders late', value: d.late, sub: 'chase the supplier', tone: d.late ? 'stopped' : '', go: () => nav('/procure/orders') },
      { label: 'Ordered this month', value: M(d.month), sub: 'approved orders, incl. GST', go: () => nav('/report-center') }]} />
  );
  const appr = () => (
    <MiniList title="PRNs under approval" sub="With Management" all={() => nav('/procure/prns?tab=appr')} empty="No PRN is waiting for Management"
      rows={d.underApproval.map((x) => ({ k: x.id, t: `${x.docNo} · ${x.site}`, s: `${x.signedBy ? `Approved by ${x.signedBy} · ` : ''}waiting for ${x.with}`, r: x.days ? `${x.days} ${x.days === 1 ? 'day' : 'days'}` : 'today', tone: x.days >= 2 ? 'bad' : '', go: () => nav(`/indents/${x.id}`) }))} />
  );
  const shortMini = () => (
    <MiniList title="Short in the store" sub="Not covered by the shelf or by orders" all={() => nav('/procure/stock?flt=short')} empty="Nothing is short"
      rows={d.short.map((x) => ({ k: x.itemId, t: x.name, s: `${q(x.need, x.uom)} needed · ${q(Math.max(0, x.free), x.uom)} free · ${q(x.order, x.uom)} on order`, r: `${q(-x.after, x.uom)} short`, tone: 'bad', go: () => nav(`/procure/stock/${x.itemId}`) }))} />
  );
  const needs = () => {
    const list = iss;
    return (
      <MiniList title="Needs you" sub={list.length ? 'Worked out live from the documents' : ''} all={() => nav('/alerts')} total={list.length} empty="No open issues"
        rows={list.map((i) => ({ k: i.key, t: i.title, s: `${ALERT_KIND[i.kind] || i.kind} · ${i.detail || ''}`, r: i.since ? D(String(i.since).slice(0, 10)) : '', tone: i.tone === 'stopped' ? 'bad' : '', go: i.link ? () => nav(i.link) : null }))} />
    );
  };
  const stockCheck = () => (
    <Card title="Stock check for open PRNs" sub="For every item an open PRN still needs: what the store can give now, what is coming on orders, what is still short." flush foot="Click an item for where it is, what is coming and which PRNs want it.">
      <Bars legend={[['s3', 'Free in the store'], ['s1', 'Coming on orders'], ['s2', 'Still short']]} rows={d.stockCheck.map((x) => {
        const need = x.need; const fr = Math.max(0, Math.min(x.free, need)); const od = Math.min(x.order, need - fr); const sh = Math.max(0, need - fr - od);
        return { label: x.name, sub: `${q(need, x.uom)} needed by open PRNs`, segs: [{ cls: 's3', w: (fr / need) * 100, tip: `${q(fr, x.uom)} free in store` }, { cls: 's1', w: (od / need) * 100, tip: `${q(od, x.uom)} coming on orders` }, { cls: 's2', w: (sh / need) * 100, tip: `${q(sh, x.uom)} short` }],
          value: x.st.label, vsub: sh > 0.0005 ? `${q(sh, x.uom)} short` : 'nothing short', vcls: x.st.k === 'short' ? 'bad' : x.st.k === 'enough' ? 'good' : '', go: () => nav(`/procure/stock/${x.itemId}`) };
      })} />
    </Card>
  );
  const orders = () => (
    <Card title="Orders in flight" sub="Newest first" flush>
      <DataTable minw={680} tools={false} empty="No orders."
        cols={[{ k: 'id', label: 'Order', kind: 'code', sub: 'sup' }, { k: 'to', label: 'Delivers to', sub: 'val' }, { k: 'due', label: 'Due' }, { k: 'rcv', label: 'Received', kind: 'bar' }, { k: 'st', label: 'State', kind: 'tag' }]}
        rows={d.orders.map((o) => ({ id: o.docNo, sup: o.supplier, to: o.to, val: M(o.value), due: D(o.due), rcv: [o.pct, `${o.pct}% received`],
          st: o.status === 'SUBMITTED' ? ['Waiting for signature', 'info'] : o.pct >= 100 ? ['Delivered', 'done'] : o.late ? ['Late', 'stopped'] : o.pct ? ['Partly delivered', 'attention'] : ['Placed', 'info'], _key: o.id, onClick: () => nav('/procure/orders') }))} />
    </Card>
  );
  return (
    <>
      {ro ? null : head}
      <div className="page-body">
        <Desk uid={user?.id} home="proc" customizing={customizing} onDone={() => setCustomizing(false)} parts={[
          { key: 'cues', title: 'To do at a glance', render: cues },
          { key: 'appr', title: 'PRNs under approval', half: true, render: appr },
          { key: 'short', title: 'Short in the store', half: true, render: shortMini },
          { key: 'needs', title: 'Needs you', render: needs },
          { key: 'stockcheck', title: 'Stock check for every open PRN', extra: true, render: stockCheck },
          { key: 'orders', title: 'Orders in flight', extra: true, render: orders },
          { key: 'numbers', title: 'Buying numbers', extra: true, render: numbers },
        ]} />
      </div>
    </>
  );
}
