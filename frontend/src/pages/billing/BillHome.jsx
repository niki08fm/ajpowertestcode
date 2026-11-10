import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Stats, MiniList, Bars, useRo } from '../../components/proto';
import Desk, { CustomizeButton } from '../../components/Desk';
import { M, D } from '../../lib/fmt';

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ST = { DRAFT: ['Draft', 'neutral'], SUBMITTED: ['With approval', 'info'], RAISED: ['Raised', 'done'], RETURNED: ['Sent back', 'stopped'] };

/** What can be billed, by project: billed, in a bill, and indented but not billed (design/prototype: SCR.BillableBars). */
export function BillableBars({ ps }) {
  const nav = useNavigate();
  return (
    <Card title="What can be billed, by project" sub="Each bar is the whole contract: what is billed, what is in a bill, and what is indented but not billed yet." flush>
      <Bars legend={[['s1', 'Billed'], ['s4', 'In a bill, not raised'], ['s3', 'Left to bill']]}
        rows={ps.filter((x) => x.live).map((x) => {
          const w = (v) => (x.contract ? (v / x.contract) * 100 : 0);
          return { label: x.name, sub: `${x.client || '—'} · contract ${M(x.contract)}`, segs: [{ cls: 's1', w: w(x.billed), tip: `Billed ${M(x.billed)}` }, { cls: 's4', w: w(x.inBill), tip: `In a bill ${M(x.inBill)}` }, { cls: 's3', w: w(x.billable), tip: `Billable ${M(x.billable)}` }],
            value: M(x.billable), vsub: 'billable now', vcls: 'warn', go: () => nav(`/billing/sheet/${x.id}`) };
        })} />
    </Card>
  );
}

/**
 * Billing's Home (design/prototype: SCR.DESKS.BILL): left to bill, with
 * approval, drafts and raised this month; what is left to bill on each
 * project and the open RA bills. The chart of what can be billed, and what
 * needs Billing, can be added.
 */
export default function BillHome() {
  const nav = useNavigate();
  const ro = useRo();
  const { user } = useApp();
  const [customizing, setCustomizing] = useState(false);
  const r = useApi('/billdesk/home');
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const head = ro ? null : (
    <div className="page-head">
      <div style={{ minWidth: 0, flex: '1 1 420px' }}><h1>{`${greet()}, ${String(user?.name || '').split(' ')[0]}`}</h1><p>{`${today} · every project`}</p></div>
      <div className="acts"><CustomizeButton onClick={() => setCustomizing(true)} /></div>
    </div>
  );
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="your home" /></div></>;
  const d = r.data;
  const sum = (xs) => xs.reduce((a, b) => a + b.value, 0);
  const [y, mo] = d.month.split('-').map(Number);
  const cues = () => (
    <Stats items={[
      { label: 'Left to bill', value: M(d.leftToBill), sub: 'indented, not yet in any bill', tone: d.leftToBill > 0 ? 'attention' : 'neutral', icon: 'rupee', go: () => nav('/billing') },
      { label: 'With approval', value: M(sum(d.pending)), sub: d.pending.map((b) => b.docNo).join(', ') || 'none', tone: d.pending.length ? 'info' : 'neutral', icon: 'clock', go: () => nav('/billing/bills') },
      { label: 'Draft bills', value: M(sum(d.drafts)), sub: d.drafts.map((b) => b.docNo).join(', ') || 'none', tone: d.drafts.length ? 'attention' : 'neutral', icon: 'draft', go: () => nav('/billing/bills') },
      { label: 'Raised this month', value: M(d.raisedMonth), sub: `${MONTHS[mo - 1]} ${y}`, tone: d.raisedMonth > 0 ? 'done' : 'neutral', icon: 'check', go: () => nav('/billing/bills?tab=raised') },
    ]} />
  );
  const billMini = () => (
    <MiniList title="Left to bill, by project" sub="Indented, not billed and not in a bill" all={() => nav('/billing')}
      rows={d.projects.filter((x) => x.live).sort((a, c) => c.billable - a.billable).map((x) => ({ k: x.id, t: x.name, s: `Billed ${M(x.billed)} of ${M(x.contract)}${x.inBill ? ` · ${M(x.inBill)} in a bill` : ''}`, r: M(x.billable), tone: x.billable > 0 ? 'warn' : '', go: () => nav(`/billing/projects/${x.id}`) }))} />
  );
  const billsMini = () => (
    <MiniList title="Open RA bills" sub="Drafts, sent back and with approval · raised bills are under RA bills" all={() => nav('/billing/bills')} empty="No bill is open — every bill is raised."
      rows={d.open.slice().sort((a, c) => ((c.date || '9') > (a.date || '9') ? 1 : -1)).map((b) => ({ k: b.id, t: `${b.docNo} · ${b.site}`, s: `${M(b.value)}${b.date ? ` · ${D(b.date)}` : ''}`, r: ST[b.status], go: () => nav(`/billing/bills/${b.id}`) }))} />
  );
  const needs = () => (
    <MiniList title="Needs you" sub={d.needs.length ? 'Worked out live from the documents' : ''} total={d.needs.length} empty="No open issues"
      rows={d.needs.map((i) => ({ k: i.key, t: i.t, s: i.s, tone: i.tone === 'stopped' ? 'bad' : '', go: () => nav(i.go) }))} />
  );
  return (
    <>
      {head}
      <div className="page-body">
        <Desk uid={user?.id} home="bill" customizing={customizing} onDone={() => setCustomizing(false)} parts={[
          { key: 'cues', title: 'To do at a glance', render: cues },
          { key: 'billable', title: 'Left to bill, by project', half: true, render: billMini },
          { key: 'bills', title: 'Open RA bills', half: true, render: billsMini },
          { key: 'bars', title: 'What can be billed (chart)', extra: true, render: () => <BillableBars ps={d.projects} /> },
          { key: 'issues', title: 'Needs you', half: true, extra: true, render: needs },
        ]} />
      </div>
    </>
  );
}
