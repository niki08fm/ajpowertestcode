import { lazy, Suspense } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Tag, Banner, RoCtx } from '../../components/proto';
import { M } from '../../lib/fmt';

const PlanningDesk = lazy(() => import('../planning/Desk'));
const SiteHome = lazy(() => import('../site/SiteHome'));
const StoreHome = lazy(() => import('../store/StoreHome'));
const ProcHome = lazy(() => import('../procure/ProcHome'));
const BillHome = lazy(() => import('../billing/BillHome'));

export const DEPT_NAMES = { PLAN: 'Planning', SITE: 'Site', STORE: 'Store', PROC: 'Procurement', BILL: 'Billing' };

/** The five departments at a glance (design/prototype: SCR.DeptCards). */
export function DeptCards({ cards, ro }) {
  const nav = useNavigate();
  return (
    <Card title="Departments" sub="Each opens that department’s own desk, read-only. The tag comes from the issues the department owns.">
      <div className="cards">{cards.map((c) => {
        const inner = [<span key="h" className="h"><b>{c.t}</b><Tag tone={c.tn[1]}>{c.tn[0]}</Tag></span>, <small key="s" className="muted">{c.sub}</small>]
          .concat(c.lines.map((l, i) => <span key={i} className="l"><span>{l[0]}</span><span className={l[2] || ''}>{l[3] === 'money' ? M(l[1]) : l[1]}</span></span>));
        return ro ? <div key={c.k} className="dcard">{inner}</div> : <button key={c.k} type="button" className="dcard" onClick={() => nav(`/mgmt/depts/${c.k}`)}>{inner}</button>;
      })}</div>
    </Card>
  );
}

/** Departments (design/prototype: SCR.Depts). */
export default function Depts() {
  const { branchId } = useApp();
  const r = useApi(`/mgmt/depts${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const head = <PageHead title="Departments" sub="Each department at a glance. Open one to see its own desk, read-only." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the departments" /></div></>;
  return <>{head}<div className="page-body"><DeptCards cards={r.data.cards} /></div></>;
}

/** One department's own desk, read-only (design/prototype: SCR.Dept). */
export function Dept() {
  const { dept } = useParams();
  const { access } = useApp();
  const name = DEPT_NAMES[dept];
  const Home = { PLAN: PlanningDesk, SITE: SiteHome, STORE: StoreHome, PROC: ProcHome, BILL: BillHome }[dept];
  const head = <PageHead back={{ to: '/mgmt/depts', label: 'Departments' }} title={name ? `${name} department` : 'Department'} />;
  if (!Home) return <>{head}<div className="page-body"><Banner tone="warn">No such department.</Banner></div></>;
  return (
    <>
      {head}
      <div className="page-body">
        <Banner tone="info">{`This is the ${name} department’s own My desk${access.role === 'General Manager' ? ', narrowed to your projects' : ''}. You see the same numbers they do; the buttons that do the work are not shown to you.`}</Banner>
        <div className="ro-desk">
          <RoCtx.Provider value>
            <Suspense fallback={<Loading what="the desk" />}><Home /></Suspense>
          </RoCtx.Provider>
        </div>
      </div>
    </>
  );
}
