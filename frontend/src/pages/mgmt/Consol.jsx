import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Tiles, Btn, Chart, Empty } from '../../components/proto';
import { Icon } from '../../components/icons';
import { M } from '../../lib/fmt';
import {
  ViewSwitch, Statement, DivBars, HBars, Download, stOut, plRows, MonthChart, costMix, projRows, sitePL, FOOT, SITE_FOOT, pct, L, qs, TYPES, AGE,
} from './common';
import { matStatement, siteStatement, Flow, usedBars, itemBars, MAT_FOOT } from './Material';

export const KINDS = [['pl', 'Profit and loss', 'Billed against cost, project by project and month by month'], ['cost', 'Cost', 'Material and site expenses by project, category and month'],
  ['material', 'Material movement', 'The store and use at the sites'], ['pending', 'Pending documents', 'Everything still open, by type and by how long it has waited']];

/**
 * The consolidated report's form in the Report center (design/prototype:
 * SCR.ConsolForm): one report across branches, projects and months.
 */
export function ConsolForm() {
  const nav = useNavigate();
  const { branches, branchId } = useApp();
  const r = useApi('/mgmt/months');
  const ms = r.data?.months || [];
  const [f0, setF] = useState(null);
  if (!r.data) return null;
  const f = f0 || { kind: 'pl', branch: branchId || 'ALL', project: 'ALL', from: ms[0].key, to: ms[ms.length - 1].key };
  const set = (k) => (e) => { const n = { ...f, [k]: e.target.value }; if (k === 'branch') n.project = 'ALL'; setF(n); };
  const projs = (r.data.sites || []).filter((p) => f.branch === 'ALL' || String(p.branchId) === String(f.branch));
  const bad = f.from > f.to ? 'The first month is after the last' : '';
  return (
    <section className="mg-cf">
      <div className="mg-cf-h"><span className="rc-ic"><Icon name="grid" size={18} /></span><span><b>Consolidated report</b><small>One report across branches, projects and months: pick what you need, then generate it. It opens with a visual view and a statement view.</small></span></div>
      <div className="mg-cf-k" role="radiogroup" aria-label="Report">
        {KINDS.map((k) => <button key={k[0]} type="button" role="radio" aria-checked={f.kind === k[0] ? 'true' : 'false'} className={`mg-kind${f.kind === k[0] ? ' on' : ''}`} onClick={() => setF({ ...f, kind: k[0] })}><b>{k[1]}</b><small>{k[2]}</small></button>)}
      </div>
      <div className="mg-cf-f">
        <label><span>Branch</span><select className="inp" value={f.branch} onChange={set('branch')}><option value="ALL">All branches</option>{(branches || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label><span>Project</span><select className="inp" value={f.project} onChange={set('project')}><option value="ALL">{`All ${projs.length} projects`}</option>{projs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label><span>From</span><select className="inp" value={f.from} onChange={set('from')}>{ms.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}</select></label>
        <label><span>To</span><select className="inp" value={f.to} onChange={set('to')}>{ms.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}</select></label>
        <span className="mg-cf-go">{bad ? <small className="bad-t">{bad}</small> : null}<Btn kind="pri" icon="chart" disabled={!!bad} onClick={() => nav(`/mgmt/consol?${qs(f)}`)}>Generate consolidated report</Btn></span>
      </div>
    </section>
  );
}

/**
 * A consolidated report (design/prototype: SCR.Consol): generated from the
 * Report center. Switch between the visual and the statement; download
 * either.
 */
export default function Consol() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const { branches } = useApp();
  const [view, setView] = useState('visual');
  const kind = KINDS.find((k) => k[0] === sp.get('kind')) || KINDS[0];
  const branch = sp.get('branch') || 'ALL'; const project = sp.get('project') || 'ALL';
  const mo = useApi('/mgmt/months');
  const ms = mo.data?.months || [];
  const from = sp.get('from') || ms[0]?.key; const to = sp.get('to') || mo.data?.now;
  const b = branch !== 'ALL' ? `&branchId=${branch}` : ''; const s = project !== 'ALL' ? `&siteId=${project}` : '';
  const path = !mo.data ? null : kind[0] === 'pl' || kind[0] === 'cost' ? `/mgmt/money?from=${from}&to=${to}${b}${s}`
    : kind[0] === 'material' ? `/mgmt/material?from=${from}&to=${to}&place=${project}${b}` : `/mgmt/tracker?x=1${b}${s}`;
  const r = useApi(path, [path]);
  const head = <PageHead back={{ to: '/report-center', label: 'Report center' }} title={`Consolidated ${kind[1].toLowerCase()}`} sub="Generated from the Report center. Switch between the visual and the statement; download either." />;
  const err = mo.error || r.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { mo.reload(); r.reload(); }} /></div></>;
  if (!mo.data || !r.data) return <>{head}<div className="page-body"><Loading what="the report" /></div></>;

  const name = (k) => ms.find((m) => m.key === k)?.name || k;
  const sites = (mo.data.sites || []).filter((p) => branch === 'ALL' || String(p.branchId) === String(branch));
  const sc = project !== 'ALL' ? sites.filter((p) => String(p.id) === String(project)) : sites;
  const span = name(from) + (to !== from ? ` to ${name(to)}` : '');
  const bn = (branches || []).find((x) => String(x.id) === String(branch))?.name;
  const where = project !== 'ALL' ? (sc[0]?.name || 'One project') : branch !== 'ALL' ? `${bn} branch · ${sc.length} projects` : `All branches · ${sc.length} projects`;
  const title = `Consolidated ${kind[1].toLowerCase()} - ${where} - ${span}`;
  const vis = view === 'visual';
  const openFin = (id) => nav(`/mgmt/fin?project=${id}`);
  let body = null; let out = null;

  if (kind[0] === 'pl' || kind[0] === 'cost') {
    const d = r.data; const t = d.total; const months = d.months;
    if (kind[0] === 'pl') {
      const cols = months.map((m) => m.label).concat(['Total']); const rows = plRows(months.concat([t]));
      const sst = sitePL(d, openFin, to >= mo.data.now ? d.atSite : null); const pr = projRows(d.projects, openFin); const mix = costMix(t);
      out = stOut('Line', cols, rows, FOOT);
      body = (
        <>
          <Tiles items={[{ label: 'Billed', value: M(t.billed), sub: span }, { label: 'Cost before labour', value: M(t.cost), sub: `material ${M(t.material)} · expenses ${M(t.expenses)}` },
            { label: 'Margin before labour', value: M(t.margin), tone: t.margin < 0 ? 'stopped' : 'done', sub: t.billed ? `${pct(t.margin, t.billed)}% of billed` : 'nothing billed' },
            { label: 'Projects', value: d.projects.filter((x) => x.billed || x.cost).length, sub: 'with billing or cost in the period' }]} />
          {vis ? (
            <>
              <Card title="Billed and cost, month by month"><MonthChart months={months} title="Billed and cost" /></Card>
              <div className="half">
                <Card title="Margin by project" sub="Before labour">{pr.length ? <DivBars rows={pr} /> : <Empty title="Nothing in this period" />}</Card>
                <Card title="Where the cost went" sub="Material at site and each kind of site expense"><HBars groups={mix.groups} title="Where the cost went" unit={mix.unit} /></Card>
              </div>
            </>
          ) : (
            <>
              <Card title={`Profit and loss · ${span}`} flush foot={FOOT}><Statement cols={cols} rows={rows} /></Card>
              {sst.live.length > 1 ? <Card title={`Site by site · ${span}`} sub="Before labour · click a site's name for its own P&L" flush foot={SITE_FOOT}><Statement cols={sst.cols} rows={sst.rows} /></Card> : null}
            </>
          )}
        </>
      );
    } else {
      const cats = Object.keys(t.cats || {}).filter((c) => t.cats[c]).sort((a, c) => t.cats[c] - t.cats[a]);
      const live = d.projects.filter((x) => x.cost);
      const ccols = ['Material', ...cats, 'Total cost', 'Share'];
      const crow = (x) => [M(x.material), ...cats.map((c) => M((x.cats || {})[c] || 0)), M(x.cost), `${pct(x.cost, t.cost)}%`];
      const crows = live.map((x) => ({ label: x.name, vals: crow(x), go: () => nav(`/mgmt/projects/${x.id}`) })).concat([{ label: 'All projects', kind: 'grand', vals: crow(t) }]);
      const mrows = months.map((m) => ({ label: m.label, vals: [M(m.material), M(m.expenses), M(m.cost)] })).concat([{ label: 'Total', kind: 'grand', vals: [M(t.material), M(t.expenses), M(t.cost)] }]);
      const big = live.slice().sort((a, c) => c.cost - a.cost)[0]; const mix = costMix(t);
      out = stOut('Project', ccols, crows, FOOT);
      body = (
        <>
          <Tiles items={[{ label: 'Cost before labour', value: M(t.cost), sub: span }, { label: 'Material at site', value: M(t.material), sub: `${pct(t.material, t.cost)}% of the cost` },
            { label: 'Site expenses', value: M(t.expenses), sub: `${cats.length}${cats.length === 1 ? ' category' : ' categories'}` }, { label: 'Biggest cost', value: big ? big.name : '—', sub: big ? M(big.cost) : '' }]} />
          {vis ? (
            <>
              <div className="half">
                <Card title="Cost by project" sub="₹ lakh"><HBars groups={live.map((x) => ({ label: x.name, values: [L(x.cost)] }))} title="Cost by project" /></Card>
                <Card title="Cost by type"><HBars groups={mix.groups} title="Cost by type" unit={mix.unit} /></Card>
              </div>
              <Card title="Material and site expenses, month by month" sub="₹ lakh"><Chart groups={months.map((m) => ({ label: m.label, values: [L(m.material), L(m.expenses)] }))} series={['Material at site', 'Site expenses']} cls={['s1', 's3']} unit="₹ lakh" title="Cost by month" /></Card>
            </>
          ) : (
            <>
              <Card title={`Cost by project · ${span}`} flush foot={FOOT}><Statement first="Project" cols={ccols} rows={crows} /></Card>
              <Card title="Cost by month" flush><Statement first="Month" cols={['Material', 'Site expenses', 'Total cost']} rows={mrows} /></Card>
            </>
          )}
        </>
      );
    }
  } else if (kind[0] === 'material') {
    const mt = r.data; const ss = siteStatement(mt, (id) => nav(`/report-center/consumption?project=${id}`)); const sr = matStatement(mt);
    out = stOut('Line', ['Value'], sr.concat(ss.rows.map((x) => ({ label: `${x.label} · used`, vals: [x.vals[1]] }))), MAT_FOOT);
    body = (
      <>
        <Tiles items={(mt.store ? [{ label: 'Received at the store', value: M(mt.store.inV) }, { label: 'Sent to sites', value: M(mt.store.outV) }] : []).concat([{ label: 'Used at sites', value: M(mt.used) }, { label: 'Lying at sites now', value: M(mt.hand) }])} />
        {vis ? (
          <>
            <Card title="How material moved"><Flow mt={mt} /></Card>
            <div className="half">
              <Card title="Used at each site" sub="₹ lakh"><HBars groups={usedBars(mt)} title="Used at each site" /></Card>
              <Card title="Most used items" sub="₹ lakh"><HBars groups={itemBars(mt)} title="Most used items" /></Card>
            </div>
          </>
        ) : (
          <>
            {sr.length ? <Card title={`Central store · ${span}`} flush><Statement cols={['Value']} rows={sr} /></Card> : null}
            <Card title={`Sites · ${span}`} flush foot={MAT_FOOT}><Statement first="Site" cols={ss.cols} rows={ss.rows} /></Card>
          </>
        )}
      </>
    );
  } else {
    const tr = r.data.rows.filter((x) => { const mm = (x.since || '').slice(0, 7); return x.open && (!mm || (mm >= from && mm <= to)); });
    const byT = TYPES.map((ty) => ({ t: ty, rs: tr.filter((x) => x.type === ty[0]) })).filter((x) => x.rs.length);
    const prows = [];
    byT.forEach((x) => {
      prows.push({ kind: 'head', label: `${x.t[1]} · ${x.rs.length}` });
      x.rs.sort((a, c) => c.age - a.age).forEach((y) => prows.push({ label: `${y.id} · ${y.where}`, sub: y.stage, indent: 1, vals: [y.who || '—', `${y.age} days`, y.value ? M(y.value) : '—'], tones: ['', y.age > 14 ? 'bad' : y.age > 7 ? 'warn' : '', ''], go: y.go ? () => nav(y.go) : null }));
    });
    out = stOut('Document', ['With', 'Waiting', 'Value'], prows, '');
    body = (
      <>
        <Tiles items={[{ label: 'Open documents', value: tr.length }, { label: 'Late', value: tr.filter((x) => x.late).length, tone: tr.some((x) => x.late) ? 'stopped' : '' },
          { label: 'Waiting over 2 weeks', value: tr.filter((x) => x.age > 14).length }, { label: 'Value open', value: M(tr.reduce((a, x) => a + (x.value || 0), 0)) }]} />
        {vis ? (
          <div className="half">
            <Card title="Open, by type"><HBars groups={byT.map((x) => ({ label: x.t[1], values: [x.rs.length] }))} title="Open by type" /></Card>
            <Card title="How long it has waited"><Chart horizontal groups={AGE.map((a) => ({ label: a[2], values: [tr.filter((x) => x.age >= a[0] && x.age <= a[1]).length] }))} title="How long it has waited" /></Card>
          </div>
        ) : <Card title="Everything still open" sub="Oldest first within each type · click one to open it" flush><Statement first="Document" cols={['With', 'Waiting', 'Value']} rows={prows} /></Card>}
      </>
    );
  }
  return (
    <>
      {head}
      <div className="page-body">
        <div className="mg-ch">
          <div className="mg-chips"><span><small>Report</small><b>{kind[1]}</b></span><span><small>Where</small><b>{where}</b></span><span><small>Period</small><b>{kind[0] === 'pending' ? `Open today · started ${span}` : span}</b></span></div>
          <span className="sp" /><Btn kind="sm" icon="gear" onClick={() => nav('/report-center')}>Change filters</Btn><ViewSwitch value={view} set={setView} />
          <Download title={title} where={`${where} · ${span}`} out={out} />
        </div>
        {body}
      </div>
    </>
  );
}
