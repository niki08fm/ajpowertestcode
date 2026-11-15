import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../App';
import { withBranch } from '../../api';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Tiles, MiniList, Bars } from '../../components/proto';
import Desk, { CustomizeButton } from '../../components/Desk';
import { M, pct } from '../../lib/fmt';
import { MonthCard, PendingCard, MonthChart, dW } from './common';
import { PortfolioTiles } from './Projects';
import { DeptCards } from './Depts';
import { ApprovalSheet, apMoney } from '../Approvals';

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const SEV = { stopped: 0, attention: 1, info: 2, neutral: 3, done: 4 };
const ALERT_KIND = { SHORT_DELIVERY: 'Short delivery', NOT_SIGNED: 'Challan not signed', PRN_LATE: 'PRN past needed-by', PRN_NOT_ORDERED: 'Not ordered', PO_LATE: 'Supplier late', SUPPLIER_SHORT: 'Supplier delivered short' };
const since = (d) => (d ? Math.max(0, Math.round((Date.now() - new Date(String(d).slice(0, 10)).getTime()) / 864e5)) : 0);

/**
 * Home for Management and the GM (design/prototype: SCR.DESKS.MGMT):
 * to do at a glance, what is waiting on you, the projects worst first, the
 * money this month and everything pending across the company. Customize
 * adds the portfolio numbers, the departments, what needs attention, where
 * approvals are waiting, and billed and cost by month. A GM sees only the
 * projects they are GM of.
 */
export default function MgmtHome() {
  const nav = useNavigate();
  const { user, access, branchId, branchName, refreshApprovals } = useApp();
  const [customizing, setCustomizing] = useState(false);
  const [openAp, setOpenAp] = useState(null);
  const gm = access.role === 'General Manager';
  const b = branchId ? `?branchId=${branchId}` : '';
  const mine = useApi(withBranch('/approvals', branchId), [branchId]);
  const every = useApi(withBranch('/approvals?all=1', branchId), [branchId]);
  const ps = useApi(`/mgmt/projects${b}`, [branchId]);
  const fin = useApi(`/mgmt/fin${b}`, [branchId]);
  const tr = useApi(`/mgmt/tracker${b}`, [branchId]);
  const depts = useApi(`/mgmt/depts${b}`, [branchId]);
  const al = useApi(withBranch('/alerts', branchId), [branchId]);
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const head = (
    <div className="page-head">
      <div style={{ minWidth: 0, flex: '1 1 420px' }}><h1>{`${greet()}, ${String(user?.name || '').split(' ')[0]}`}</h1><p>{`${today} · ${branchId ? `${branchName} branch` : 'All branches'}`}</p></div>
      <div className="acts"><CustomizeButton onClick={() => setCustomizing(true)} /></div>
    </div>
  );
  const err = mine.error || ps.error || fin.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { mine.reload(); ps.reload(); fin.reload(); }} /></div></>;
  if (!mine.data || !ps.data || !fin.data) return <>{head}<div className="page-body"><Loading what="your home" /></div></>;

  const list = mine.data.rows; const projects = ps.data.rows;
  const live = projects.filter((p) => p.live);
  const old = Math.max(0, ...list.map((a) => a.daysWaiting));
  const bad = projects.filter((p) => ['stopped', 'attention'].includes(p.health.tone));
  const ytd = fin.data.ytd.total;
  const money = apMoney(access.role);
  const iss = al.data?.rows || [];

  const cues = () => (
    <Tiles items={[
      { label: 'To sign', value: list.length, sub: list.length ? `oldest waiting ${dW(old)}` : 'nothing waiting on you', tone: old > 2 ? 'stopped' : list.length ? 'attention' : '', go: () => nav('/approvals') },
      { label: 'Projects needing attention', value: `${bad.length} of ${projects.length}`, sub: bad.map((p) => p.name).join(', ') || 'all on track', tone: bad.length ? 'attention' : 'done', go: () => nav('/mgmt/projects') },
      { label: 'Left to bill', value: M(live.reduce((a, p) => a + p.billable, 0)), sub: 'indented, not billed or in a bill', go: () => nav('/mgmt/projects') },
      { label: 'Margin this year, before labour', value: M(ytd.margin), sub: `${pct(ytd.margin, ytd.billed)}% of billed since April`, tone: ytd.margin < 0 ? 'stopped' : 'done', go: () => nav('/mgmt/fin') },
    ]} />
  );
  const mineMini = () => (
    <MiniList title="Waiting on you" sub="Oldest first · opens to read and sign" all={() => nav('/approvals')} empty="Nothing needs your signature"
      rows={list.map((a) => ({ k: `${a.type}:${a.id}`, t: `${a.docNo} · ${a.site?.name || a.branch?.name}`, s: `${money(a) && a.amount != null ? `${M(a.amount)} · ` : ''}${a.summary}`, r: dW(a.daysWaiting), tone: a.daysWaiting > 2 ? 'bad' : '', go: () => setOpenAp(`${a.type}:${a.id}`) }))} />
  );
  const projMini = () => (
    <MiniList title={gm ? 'My projects' : 'Projects'} sub="Worst first · opens the project" all={() => nav('/mgmt/projects')}
      rows={projects.slice().sort((a, c) => SEV[a.health.tone] - SEV[c.health.tone]).map((x) => ({ k: x.id, t: x.name, s: `${x.stageLabel}${x.live ? ` · ${x.indPct}% of BOQ indented` : ''} · GM ${x.gm || '—'}`, r: [x.health.label, x.health.tone], go: () => nav(`/mgmt/projects/${x.id}`) }))} />
  );
  const attention = () => (
    <MiniList title="Needs attention" sub={iss.length ? 'Worked out live from the documents' : ''} all={() => nav('/alerts')} total={iss.length} empty="No open issues"
      rows={iss.map((i) => ({ k: i.key, t: i.title, s: `${ALERT_KIND[i.kind] || i.kind}${i.detail ? ` · ${i.detail}` : ''}`, r: dW(since(i.since)), tone: i.tone === 'stopped' ? 'bad' : '', go: i.link ? () => nav(i.link) : null }))} />
  );
  const desks = () => {
    const rows = every.data?.rows || []; const by = {};
    for (const a of rows) { const key = (a.with?.who || []).join('|'); const x = by[key] || (by[key] = { who: (a.with?.who || []).join(' or ') || '—', role: a.with?.role, n: 0, old: 0 }); x.n += 1; x.old = Math.max(x.old, a.daysWaiting); }
    const ls = Object.values(by).sort((a, c) => c.old - a.old); const max = Math.max(1, ...ls.map((x) => x.n));
    return (
      <Card title="Where approvals are waiting" sub={`${rows.length} documents · whose desk each one is on`} flush>
        <Bars legend={[['s1', 'All within 2 days'], ['s2', 'Something older than 2 days']]} rows={ls.map((x) => ({ label: x.who, sub: x.role, segs: [{ cls: x.old > 2 ? 's2' : 's1', w: (x.n / max) * 100, tip: `${x.n} waiting` }], value: `${x.n} waiting`, vsub: `oldest ${dW(x.old)}`, vcls: x.old > 2 ? 'bad' : '', go: () => nav('/approvals?tab=all') }))} />
      </Card>
    );
  };
  const moneyCard = () => (
    <Card title="Billed and cost by month" sub={`Lakh rupees, ${fin.data.all.months[0]?.label || ''} to ${fin.data.all.months[fin.data.all.months.length - 1]?.label || ''} · billing arrives in RA bills, cost every month`}>
      <MonthChart months={fin.data.all.months} title="Billed and cost by month" />
    </Card>
  );
  return (
    <>
      {head}
      <div className="page-body">
        <Desk uid={user?.id} home="mgmt" customizing={customizing} onDone={() => setCustomizing(false)} parts={[
          { key: 'cues', title: 'To do at a glance', render: cues },
          { key: 'mine', title: 'Waiting on you', half: true, render: mineMini },
          { key: 'projects', title: 'Projects, worst first', half: true, render: projMini },
          { key: 'month', title: 'Money this month', half: true, render: () => <MonthCard fin={fin.data} /> },
          { key: 'pending', title: 'Pending across the company', half: true, render: () => (tr.data ? <PendingCard rows={tr.data.rows} /> : <Card title="Pending across the company"><Loading what="the tracker" /></Card>) },
          { key: 'numbers', title: 'Portfolio numbers', extra: true, render: () => <PortfolioTiles ps={projects} gm={gm} /> },
          { key: 'depts', title: 'Departments', extra: true, render: () => (depts.data ? <DeptCards cards={depts.data.cards} /> : <Card title="Departments"><Loading what="the departments" /></Card>) },
          { key: 'attention', title: 'Needs attention', half: true, extra: true, render: attention },
          { key: 'desks', title: 'Where approvals are waiting', half: true, extra: true, render: desks },
          { key: 'money', title: 'Billed and cost by month', extra: true, render: moneyCard },
        ]} />
      </div>
      {openAp ? <ApprovalSheet k={openAp} onClose={() => setOpenAp(null)} onDone={() => { setOpenAp(null); mine.reload(); every.reload(); refreshApprovals?.(); }} onOpen={(to) => { setOpenAp(null); nav(to); }} /> : null}
    </>
  );
}
