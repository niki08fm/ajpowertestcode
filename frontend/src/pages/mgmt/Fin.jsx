import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Tiles, Banner, Btn, Empty } from '../../components/proto';
import { Icon } from '../../components/icons';
import { M } from '../../lib/fmt';
import {
  useMonths, ViewSwitch, Statement, DivBars, HBars, Download, stOut, plRows, PLChart, Waterfall, costMix, projRows, projStatement, sitePL,
  FOOT, SITE_FOOT, pct, signed, chg, SelMonth, SelProject, qs,
} from './common';

/**
 * Financials (design/prototype: SCR.Fin): profit and loss month by month —
 * billed, material, site expenses and margin, before labour — for every
 * project together, one site, or site by site. Each has a visual face and
 * a statement; one toggle switches between them.
 */
export default function Fin() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const mo = useMonths();
  const { branchName } = useApp();
  const inBranch = mo.branchId ? `${branchName} branch` : null;
  const [month, setMonth] = useState(null);
  const [view, setView] = useState('visual');
  const [period, setPeriod] = useState('YTD');
  const project = sp.get('project') ? Number(sp.get('project')) : 'ALL';
  const by = sp.get('by') === 'site' ? 'site' : 'all';
  const setProject = (v) => setSp(qs({ project: v, by: v === 'ALL' ? by : null }), { replace: true });
  const setBy = (v) => setSp(qs({ by: v === 'site' ? 'site' : null }), { replace: true });
  const openSite = (id) => { setSp(qs({ project: id }), { replace: true }); try { window.scrollTo(0, 0); } catch { /* ignore */ } };

  const m = month || mo.now;
  const bySite = by === 'site' && project === 'ALL';
  const range = (v) => (v === 'YTD' ? [mo.fy > mo.now ? mo.now : mo.fy, mo.now] : v === 'ALL' ? [mo.months[0]?.key, mo.now] : [v, v]);
  const [pf, pt] = mo.now ? range(period) : [null, null];
  const b = mo.branchId ? `&branchId=${mo.branchId}` : '';
  const fin = useApi(mo.now && !bySite ? `/mgmt/fin?month=${m}${project !== 'ALL' ? `&siteId=${project}` : ''}${b}` : null, [m, project, bySite, mo.now, mo.branchId]);
  const site = useApi(mo.now && bySite ? `/mgmt/money?from=${pf}&to=${pt}${b}` : null, [pf, pt, bySite, mo.now, mo.branchId]);

  const head = <PageHead title="Financials" sub="Profit and loss month by month — billed, material, site expenses and margin, before labour. Switch between the visual and the statement." />;
  const err = mo.error || fin.error || site.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { mo.reload(); fin.reload(); site.reload(); }} /></div></>;
  if (!mo.data || (!bySite && !fin.data) || (bySite && !site.data)) return <>{head}<div className="page-body"><Loading what="the figures" /></div></>;

  const sites = mo.sites;
  const bySw = project === 'ALL' && sites.length > 1 ? (
    <span className="seg mg-sw" role="group" aria-label="Show">
      {[['all', 'All together', 'wallet'], ['site', 'Site by site', 'building']].map((v) => (
        <button key={v[0]} type="button" className={by === v[0] ? 'on' : ''} aria-pressed={by === v[0] ? 'true' : 'false'} onClick={() => setBy(v[0])}><Icon name={v[2]} size={14} />{v[1]}</button>
      ))}
    </span>
  ) : null;

  if (bySite) {
    const PERIODS = [['YTD', 'Year to date'], ['ALL', 'Every month'], ...mo.months.slice().reverse().map((x) => [x.key, x.name])];
    const per = (PERIODS.find((x) => x[0] === period) || PERIODS[0])[1];
    const d = site.data; const today = pt >= mo.now;
    const st = sitePL(d, openSite, today ? d.atSite : null);
    const live = st.live.slice().sort((a, c) => c.margin - a.margin); const t = d.total;
    const whereS = `${inBranch || 'All sites'} · ${per}`;
    const mrows = live.map((x) => ({ label: x.name, sub: `${M(x.billed)} billed · ${M(x.cost)} cost`, v: x.margin, text: signed(x.margin) + (x.billed ? ` · ${pct(x.margin, x.billed)}%` : ' · not billed yet'), go: () => openSite(x.id) }));
    const losing = live.filter((x) => x.margin < 0);
    const mx = Math.max(1, ...live.map((x) => Math.max(x.billed, x.cost)));
    return (
      <>
        {head}
        <div className="page-body">
          <div className="mg-bar">
            <select className="inp tb-f set" aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map((x) => <option key={x[0]} value={x[0]}>{`Period: ${x[1]}`}</option>)}</select>
            {bySw}<span className="sp" /><ViewSwitch value={view} set={setView} />
            <Download title={`Profit and loss site by site - ${whereS}`} where={whereS} out={stOut('Line', st.cols, st.rows, SITE_FOOT)} />
          </div>
          <Tiles items={[{ label: 'Sites with billing or cost', value: live.length, sub: `of ${sites.length} in view · ${per}` },
            { label: 'Best margin', value: live.length ? live[0].name : '—', sub: live.length ? signed(live[0].margin) + (live[0].billed ? ` · ${pct(live[0].margin, live[0].billed)}% of billed` : '') : '', go: live.length ? () => openSite(live[0].id) : null },
            { label: 'Below zero', value: losing.length, tone: losing.length ? 'attention' : 'done', sub: losing.length ? losing.map((x) => x.name).join(', ') : 'every site is above zero' },
            { label: 'All sites, margin', value: M(t.margin), tone: t.margin < 0 ? 'stopped' : 'done', sub: t.billed ? `${pct(t.margin, t.billed)}% of billed · before labour` : 'nothing billed' }]} />
          {view === 'visual' ? (
            <>
              <div className="half">
                <Card title={`Margin by site · ${per}`} sub="Before labour · click a site for its own P&L">{mrows.length ? <DivBars rows={mrows} /> : <Empty title="Nothing billed or spent in this period" />}</Card>
                <Card title={`Billed and cost by site · ${per}`} sub="Cost is material at site plus site expenses · click a site for its own P&L">
                  {live.length ? (
                    <div className="mg-pb">
                      {live.map((x) => (
                        <button key={x.id} type="button" className="mg-pr" onClick={() => openSite(x.id)}><b>{x.name}</b>
                          <span className="mg-pbars"><span><i className="b" style={{ width: `${(x.billed / mx) * 100}%` }} /><small>{M(x.billed)}</small></span><span><i className="c" style={{ width: `${(x.cost / mx) * 100}%` }} /><small>{M(x.cost)}</small></span></span>
                        </button>
                      ))}
                      <div className="mg-pleg"><span><i className="b" />Billed</span><span><i className="c" />Cost</span></div>
                    </div>
                  ) : <Empty title="Nothing in this period" />}
                </Card>
              </div>
              {losing.some((x) => !x.billed) ? <Banner tone="info">{`${losing.filter((x) => !x.billed).map((x) => x.name).join(', ')} received material in this period but has no RA bill raised yet, so it shows a loss until its next bill.`}</Banner> : null}
            </>
          ) : (
            <Card title={`Profit and loss, site by site · ${per}`} sub="Before labour · click a site's name for its own P&L" flush foot={SITE_FOOT}><Statement first="" cols={st.cols} rows={st.rows} /></Card>
          )}
        </div>
      </>
    );
  }

  const f = fin.data;
  const name = mo.name(f.month);
  const c = f.cur.total; const p = f.prev ? f.prev.total : null; const ytd = f.ytd.total;
  const one = project !== 'ALL' ? sites.find((x) => x.id === project) : null;
  const where = `${one ? one.name : inBranch || 'All projects'} · ${name}`;
  const tiles = [{ label: `Billed in ${name.split(' ')[0]}`, value: M(c.billed), sub: chg(c.billed, p && p.billed) }, { label: 'Material at site', value: M(c.material), sub: chg(c.material, p && p.material) },
    { label: 'Site expenses', value: M(c.expenses), sub: chg(c.expenses, p && p.expenses) },
    { label: 'Margin before labour', value: M(c.margin), tone: c.margin < 0 ? 'stopped' : 'done', sub: c.billed ? `${pct(c.margin, c.billed)}% of billed · year to date ${M(ytd.margin)}` : `nothing billed this month · year to date ${M(ytd.margin)}` }];
  const cols = [name, f.prevMonth ? mo.name(f.prevMonth) : 'Previous month', 'Year to date'];
  const rows = plRows([c, p, ytd]);
  const ps = projStatement(f.cur.projects, openSite);
  const pr = projRows(f.cur.projects, openSite);
  const mix = costMix(c);
  return (
    <>
      {head}
      <div className="page-body">
        <div className="mg-bar">
          <SelMonth value={m} set={setMonth} label="Month" months={mo.months} />
          <SelProject value={project} set={setProject} all="Site: all in view" sites={sites} />
          {bySw}<span className="sp" /><ViewSwitch value={view} set={setView} />
          <Download title={`Profit and loss - ${where}`} where={where} out={stOut('Line', cols, rows.concat([{ kind: 'head' }]).concat(ps.rows.map((r) => ({ label: `Margin · ${r.label}`, vals: [r.vals[3], '', ''] }))), FOOT)} />
        </div>
        <Tiles items={tiles} />
        {view === 'visual' ? (
          <>
            <div className="half">
              <Card title={`How the margin is made · ${name}`} sub="What was billed, what each cost takes off it, and what is left">
                {c.billed || c.material || c.expenses ? <Waterfall x={c} /> : <Empty title="Nothing billed or spent this month">Pick another month on the chart below.</Empty>}
              </Card>
              <Card title={`Where the cost went · ${name}`} sub="Material at site and each kind of site expense"><HBars groups={mix.groups} title="Where the cost went" unit={mix.unit} /></Card>
            </div>
            <Card title="Billed and cost, month by month" sub="April to now · labour joins in the next stage">
              <PLChart months={f.all.months.map((x, i) => ({ ...x, key: x.key || mo.months[i]?.key, name: mo.months[i]?.name }))} picked={m} onPick={setMonth} />
            </Card>
            <div className="half">
              {project === 'ALL'
                ? <Card title={`Margin by site · ${name}`} sub="Before labour · click a site for its own P&L">{pr.length ? <DivBars rows={pr} /> : <Empty title="Nothing billed or spent this month" />}</Card>
                : (
                  <Card title="This site, month by month" sub="Margin before labour" act={<Btn kind="sm" onClick={() => nav(`/mgmt/projects/${project}`)}>Open the site</Btn>}>
                    <DivBars rows={f.all.months.filter((x) => x.billed || x.cost).map((x) => ({ label: x.label, sub: `${M(x.billed)} billed · ${M(x.cost)} cost`, v: x.margin, text: signed(x.margin) }))} />
                  </Card>
                )}
            </div>
          </>
        ) : (
          <>
            <Card title={`Profit and loss · ${name}`} sub="Before labour · this month, last month and the year to date (from April)" flush foot={FOOT}><Statement first="" cols={cols} rows={rows} /></Card>
            {project === 'ALL' ? <Card title={`By site · ${name}`} sub="Click a site for its own P&L · or switch to Site by site for every line" flush><Statement first="Site" cols={ps.cols} rows={ps.rows} /></Card> : null}
          </>
        )}
      </div>
    </>
  );
}
