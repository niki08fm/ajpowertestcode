/**
 * Shared parts of what Management and the GM read (design/prototype:
 * screens-mgmt.js): the visual / statement switch, a financial statement,
 * margins either side of zero, the P&L rows, the download menu, the open
 * documents by type, and the two desk cards built from them.
 */
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../App';
import { useApi, useToast } from '../../components/ui';
import { Card, Btn, Chart, Empty } from '../../components/proto';
import { Icon } from '../../components/icons';
import { DocMenu } from '../store/common';
import { reportPdf, reportXlsx, saveFile } from '../../lib/reportFiles';
import { M } from '../../lib/fmt';

export const L = (v) => Math.round((Number(v) || 0) / 1e3) / 100;
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${M(Math.abs(v))}`;
export const chg = (now, before) => {
  if (!before) return now ? 'new this month' : 'no change';
  const d = ((now - before) / Math.abs(before)) * 100;
  return `${d >= 0 ? '▲ ' : '▼ '}${Math.abs(Math.round(d))}% vs last month`;
};
export const dW = (n) => (n <= 0 ? 'today' : `${n}${n === 1 ? ' day' : ' days'}`);
export const qs = (o) => Object.entries(o).filter(([, v]) => v != null && v !== '' && v !== 'ALL').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

/** The months the money views offer, as the server counts them. */
export function useMonths() {
  const { branchId } = useApp();
  const r = useApi(`/mgmt/months${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const ms = r.data?.months || [];
  const name = (k) => ms.find((m) => m.key === k)?.name || k;
  return { ...r, months: ms, now: r.data?.now, fy: r.data?.fy, sites: r.data?.sites || [], name, branchId };
}

/* ------------------------------------------------------------ shared parts */
export const ViewSwitch = ({ value, set }) => (
  <span className="seg mg-sw" role="group" aria-label="View">
    {[['visual', 'Visual'], ['statement', 'Statement']].map((v) => (
      <button key={v[0]} type="button" className={value === v[0] ? 'on' : ''} aria-pressed={value === v[0] ? 'true' : 'false'} onClick={() => set(v[0])}>
        <Icon name={v[0] === 'visual' ? 'chart' : 'list'} size={14} />{v[1]}
      </button>
    ))}
  </span>
);

/** A financial statement: headings, indented lines, totals; numbers right-aligned in tabular figures. */
export const Statement = ({ first, cols, rows }) => (
  <div className="mg-st-wrap"><table className="mg-st">
    <thead><tr><th scope="col">{first || ''}</th>{cols.map((c, i) => <th key={i} scope="col">{c && c.go ? <button type="button" className="mg-thb" title={`Open the P&L of ${c.label}`} onClick={c.go}>{c.label}</button> : c && c.label != null ? c.label : c}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => {
      if (r.kind === 'head') return <tr key={i} className="h"><th scope="row" colSpan={cols.length + 1}>{r.label}</th></tr>;
      return (
        <tr key={i} className={(r.kind || 'line') + (r.go ? ' go' : '')} onClick={r.go || undefined} tabIndex={r.go ? 0 : undefined} onKeyDown={r.go ? (e) => { if (e.key === 'Enter') r.go(); } : undefined}>
          <th scope="row" style={{ paddingLeft: `${14 + (r.indent || 0) * 18}px` }}>{r.label}{r.sub ? <small>{r.sub}</small> : null}</th>
          {r.vals.map((v, j) => { const t = r.tones && r.tones[j]; return <td key={j} className={t ? `${t}-t` : ''}>{v}</td>; })}
        </tr>
      );
    })}</tbody>
  </table></div>
);

/** Margins either side of zero: blue right for profit, red left for loss, the number at the bar's end. */
export function DivBars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.v)));
  return (
    <div className="mg-div">{rows.map((r) => {
      const w = (Math.abs(r.v) / max) * 50; const neg = r.v < 0;
      const inner = [<span key="l" className="mg-dl"><b>{r.label}</b>{r.sub ? <small>{r.sub}</small> : null}</span>,
        <span key="b" className="mg-db"><i className="mg-d0" />{r.v ? <i className={`mg-dv ${neg ? 'neg' : 'pos'}`} style={{ width: `${Math.max(0.6, w)}%`, left: neg ? `${50 - w}%` : '50%' }} /> : null}</span>,
        <span key="v" className={`mg-dn ${neg ? 'bad-t' : ''}`}>{r.text}</span>];
      return r.go ? <button key={r.label} type="button" className="mg-dr" onClick={r.go}>{inner}</button> : <div key={r.label} className="mg-dr">{inner}</div>;
    })}</div>
  );
}

export const HBars = ({ groups, title, unit, empty }) => (groups.length
  ? <Chart horizontal groups={groups} title={title} unit={unit} />
  : <Empty title={empty || 'Nothing in this period'} />);

/** A report out of a statement, for the PDF and Excel downloads. */
export const stOut = (first, cols, rows, foot) => ({
  tiles: [],
  cols: [{ k: 'c0', label: first, al: '' }].concat(cols.map((c, i) => ({ k: `c${i + 1}`, label: c && c.label != null ? c.label : c, al: 'r' }))),
  rows: rows.filter((r) => r.kind !== 'head').map((r, i) => { const o = { c0: (r.indent ? '   ' : '') + r.label, _key: i }; r.vals.forEach((v, j) => { o[`c${j + 1}`] = v; }); return o; }),
  foot,
});

/** Download: the same view as a PDF or an Excel sheet. */
export function Download({ title, where, out }) {
  const toast = useToast();
  const name = title.replace(/[\\/:*?"<>|]/g, '-');
  const go = async (ext, make) => {
    try { const r = await saveFile(`${name}${ext}`, make()); if (r === 'saved') toast(`${title} downloaded.`, 'ok'); } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  return <DocMenu kind="" label="Download" items={[['PDF', () => go('.pdf', () => reportPdf(title, where, out, []))], ['Excel', () => go('.xlsx', () => reportXlsx(title, out, where, []))]]} />;
}

/* ------------------------------------------------------------ money: a P&L and its pictures */
export const FOOT = 'Billed: RA bills raised to the client, by bill date. Material: what reached each site, at the store rate, on the day it arrived. Site expenses: approved amounts, by expense date. Labour joins in the next stage, so the margin here is before labour.';
export const SITE_FOOT = 'A site that has received material but has no RA bill raised yet shows a loss until its next bill. That is timing, not a real loss; the memo line shows how much of the cost is still lying at the site, unused. Labour joins in the next stage, so every margin here is before labour.';

const catsOf = (cells) => {
  const t = {};
  for (const x of cells) if (x && x.cats) for (const [c, v] of Object.entries(x.cats)) t[c] = (t[c] || 0) + v;
  return Object.keys(t).filter((c) => t[c]).sort((a, b) => t[b] - t[a]);
};
/** cells: [{ billed, material, expenses, cats, cost, margin }] one per column */
export function plRows(cells) {
  const cats = catsOf(cells);
  const v = (f, tone) => ({ vals: cells.map((x) => (x == null ? '' : f(x))), tones: tone ? cells.map((x) => (x == null ? '' : tone(x))) : null });
  return [{ kind: 'head', label: 'Income' }, { label: 'RA bills raised to clients', indent: 1, ...v((x) => M(x.billed)) },
    { kind: 'head', label: 'Cost' }, { label: 'Material received at site', sub: 'at the store rate', indent: 1, ...v((x) => M(x.material)) },
    { label: 'Site expenses', sub: 'approved claims', indent: 1, ...v((x) => M(x.expenses)) },
    ...cats.map((c) => ({ label: c, indent: 2, kind: 'sub', ...v((x) => M((x.cats || {})[c] || 0)) })),
    { label: 'Labour', sub: 'joins in the next stage', indent: 1, kind: 'sub', vals: cells.map(() => '—') },
    { label: 'Total cost', kind: 'total', ...v((x) => M(x.cost)) },
    { label: 'Margin after material and expenses', kind: 'grand', ...v((x) => M(x.margin), (x) => (x.margin < 0 ? 'bad' : '')) },
    { label: 'Margin as % of billed', kind: 'pct', ...v((x) => (x.billed ? `${pct(x.margin, x.billed)}%` : '—')) }];
}
export const sumCells = (xs) => {
  const t = { billed: 0, material: 0, expenses: 0, cats: {}, cost: 0, margin: 0 };
  for (const x of xs) { t.billed += x.billed; t.material += x.material; t.expenses += x.expenses; t.cost += x.cost; t.margin += x.margin; for (const [c, v] of Object.entries(x.cats || {})) t.cats[c] = (t.cats[c] || 0) + v; }
  return t;
};
export const MonthChart = ({ months, title }) => (
  <Chart groups={months.map((m) => ({ label: m.label, values: [L(m.billed), L(m.cost)] }))} series={['Billed', 'Cost']} cls={['s1', 's2']} unit="₹ lakh" title={title} />
);

const niceTop = (v) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
/**
 * Billed against cost, month by month, to point at and click: each month
 * shows its figures when the pointer (or the keyboard) is on it, and
 * clicking one makes it the month the whole page is about.
 */
export function PLChart({ months, picked, onPick }) {
  const top = niceTop(Math.max(0, ...months.map((m) => Math.max(m.billed, m.cost))));
  const ticks = [1, 0.75, 0.5, 0.25, 0];
  return (
    <div className="plc">
      <div className="plc-plot">
        <div className="plc-y" aria-hidden="true">{ticks.map((t) => <span key={t}>{t ? M(top * t) : '0'}</span>)}</div>
        <div className="plc-ms">
          {months.map((m, i) => {
            const on = m.key === picked; const empty = !m.billed && !m.cost;
            return (
              <button key={m.key || m.label} type="button" className={`plc-m${on ? ' on' : ''}`} aria-pressed={on ? 'true' : 'false'} onClick={() => onPick && m.key && onPick(m.key)}
                aria-label={`${m.label}: billed ${M(m.billed)}, cost ${M(m.cost)}, margin ${signed(m.margin)}`}>
                <span className="plc-bars"><i className="b" style={{ height: `${(m.billed / top) * 100}%` }} /><i className="c" style={{ height: `${(m.cost / top) * 100}%` }} /></span>
                <span className="plc-l">{m.label}</span>
                <span className={`plc-tip${i > months.length / 2 ? ' r' : ''}`} role="presentation">
                  <b>{m.name || m.label}</b>
                  {empty ? <small>Nothing billed or spent</small> : (
                    <>
                      <span><i className="b" />Billed<em>{M(m.billed)}</em></span>
                      <span><i className="c" />Cost<em>{M(m.cost)}</em></span>
                      <span className="t">Margin<em className={m.margin < 0 ? 'bad-t' : ''}>{`${signed(m.margin)}${m.billed ? ` · ${pct(m.margin, m.billed)}%` : ''}`}</em></span>
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="plc-f"><span className="plc-leg"><span><i className="b" />Billed</span><span><i className="c" />Cost (material at site + site expenses)</span></span><small className="muted">Point at a month for its figures · click to open it</small></div>
    </div>
  );
}

/**
 * How the margin is made: what was billed, what each cost takes off it,
 * and what is left. Each step starts where the one before ended.
 */
export function Waterfall({ x }) {
  const cats = Object.entries(x.cats || {}).filter(([, v]) => v > 0);
  const steps = [{ k: 'b', label: 'Billed to the client', v: x.billed, from: 0, to: x.billed }];
  let run = x.billed;
  const take = (label, v) => { steps.push({ k: 'c', label, v: -v, from: run - v, to: run }); run -= v; };
  if (x.material > 0) take('Material at site', x.material);
  if (cats.length && cats.length <= 4) cats.forEach(([c, v]) => take(`Site expenses · ${c}`, v)); else if (x.expenses > 0) take('Site expenses', x.expenses);
  steps.push({ k: x.margin < 0 ? 'n' : 'm', label: 'Margin before labour', v: x.margin, from: Math.min(0, x.margin), to: Math.max(0, x.margin) });
  const lo = Math.min(0, ...steps.map((s) => s.from)); const hi = Math.max(1, ...steps.map((s) => s.to)); const span = hi - lo;
  const at = (v) => ((v - lo) / span) * 100;
  return (
    <div className="wf">
      {steps.map((s) => (
        <div key={s.label} className={`wf-r ${s.k}`}>
          <span className="wf-l">{s.label}</span>
          <span className="wf-t">{lo < 0 ? <i className="z" style={{ left: `${at(0)}%` }} /> : null}<i className="v" style={{ left: `${at(s.from)}%`, width: `${Math.max(0.6, at(s.to) - at(s.from))}%` }} /></span>
          <span className="wf-n"><b className={s.k === 'n' ? 'bad-t' : ''}>{s.k === 'c' ? `−${M(-s.v)}` : s.k === 'b' ? M(s.v) : signed(s.v)}</b><small>{x.billed ? (s.k === 'b' ? '100%' : `${pct(Math.abs(s.v), x.billed)}% of billed`) : ''}</small></span>
        </div>
      ))}
    </div>
  );
}
export const costMix = (x) => {
  const parts = [['Material at site', x.material], ...Object.entries(x.cats || {}).map(([c, v]) => [`Expenses · ${c}`, v])].filter((p) => p[1] > 0);
  const big = Math.max(0, ...parts.map((p) => p[1])) >= 1e5;
  return { groups: parts.map((p) => ({ label: p[0], values: [big ? L(p[1]) : Math.round(p[1] / 100) / 10] })), unit: big ? '₹ lakh' : '₹ thousand' };
};
export const projRows = (ps, open) => ps.filter((x) => x.billed || x.cost).sort((a, b) => b.margin - a.margin)
  .map((x) => ({ label: x.name, sub: `${M(x.billed)} billed · ${M(x.cost)} cost`, v: x.margin, text: signed(x.margin) + (x.billed ? ` · ${pct(x.margin, x.billed)}%` : ''), go: () => open(x.id) }));
export const projStatement = (ps, open) => {
  const live = ps.filter((x) => x.billed || x.cost); const t = sumCells(live);
  return { cols: ['Billed', 'Material', 'Site expenses', 'Margin', 'Margin %'],
    rows: live.map((x) => ({ label: x.name, vals: [M(x.billed), M(x.material), M(x.expenses), M(x.margin), x.billed ? `${pct(x.margin, x.billed)}%` : '—'], tones: ['', '', '', x.margin < 0 ? 'bad' : '', ''], go: () => open(x.id) }))
      .concat([{ label: 'All projects', kind: 'grand', vals: [M(t.billed), M(t.material), M(t.expenses), M(t.margin), t.billed ? `${pct(t.margin, t.billed)}%` : '—'] }]) };
};
/** The P&L with one column per site and a total: the lines run down, the sites run across. */
export function sitePL(mo, open, atSite) {
  const live = mo.projects.filter((x) => x.billed || x.cost);
  const cols = live.map((x) => ({ label: x.name, go: open ? () => open(x.id) : null })).concat(['All sites']);
  let rows = plRows(live.concat([mo.total]));
  if (atSite) {
    const hv = live.map((x) => atSite[x.id] || 0);
    rows = rows.concat([{ label: 'Memo · material still lying at the site today', sub: 'at the store rate · already inside the cost above', kind: 'sub', vals: hv.concat([hv.reduce((a, b) => a + b, 0)]).map(M) }]);
  }
  return { cols, rows, live };
}

/* ------------------------------------------------------------ open documents by type */
export const TYPES = [['PRN', 'PRNs'], ['CMP', 'Rate comparisons'], ['PO', 'Purchase orders'], ['DC', 'Challans'], ['BILL', 'RA bills'], ['EXP', 'Expenses'], ['DMG', 'Damage and missing'], ['SR', 'Store indents'], ['TR', 'Site transfers']];
export const AGE = [[0, 2, 'Up to 2 days'], [3, 7, '3 to 7 days'], [8, 14, '8 to 14 days'], [15, 99999, 'More than 2 weeks']];
export const typeName = (k) => (TYPES.find((t) => t[0] === k) || [k, k])[1];

/** Open documents by type, one row each: the count, how many are late, the oldest. Click a row to filter. */
export function TypeList({ rows: open, picked, onPick, ro }) {
  const ts = TYPES.filter((t) => open.some((r) => r.type === t[0]));
  if (!ts.length) return <Empty title="Nothing open" />;
  return (
    <div className="mg-tl">{ts.map((t) => {
      const n = open.filter((r) => r.type === t[0]); const nl = n.filter((r) => r.late).length; const old = Math.max(...n.map((r) => r.age)); const on = picked === t[0];
      return (
        <button key={t[0]} type="button" className={`mg-tr${on ? ' on' : ''}`} aria-pressed={on ? 'true' : 'false'} disabled={ro} onClick={() => onPick(on ? 'ALL' : t[0])}>
          <span className="n">{t[1]}</span>{nl ? <span className="tag stopped">{`${nl} late`}</span> : <span />}<span className="o">{`oldest ${dW(old)}`}</span><b>{n.length}</b>
        </button>
      );
    })}</div>
  );
}

/* ------------------------------------------------------------ desk cards for Management and the GM */
export function MonthCard({ fin, ro, wide }) {
  const nav = useNavigate();
  if (!fin) return null;
  const c = fin.cur.total; const b = fin.prev ? fin.prev.total : null;
  const name = fin.months.find((m) => m.key === fin.month)?.name || fin.month;
  return (
    <Card title={`Money this month · ${name}`} sub="Before labour" act={ro ? null : <Btn kind="sm" onClick={() => nav('/mgmt/fin')}>Financials</Btn>}>
      <div className={`mg-mc${wide ? ' wide' : ''}`}>
        <div className="mg-mc-n">{[['Billed', c.billed, b && b.billed], ['Cost', c.cost, b && b.cost], ['Margin', c.margin, b && b.margin]].map((x) => (
          <span key={x[0]}><small>{x[0]}</small><b className={x[0] === 'Margin' && x[1] < 0 ? 'bad-t' : ''}>{M(x[1])}</b><em>{chg(x[1], x[2])}</em></span>
        ))}</div>
        {wide ? <PLChart months={fin.all.months.map((x, i) => ({ ...x, name: fin.months[i]?.name }))} picked={fin.month} onPick={ro ? null : () => nav('/mgmt/fin')} />
          : <MonthChart months={fin.all.months} title="Billed and cost by month" />}
      </div>
    </Card>
  );
}
export function PendingCard({ rows, ro }) {
  const nav = useNavigate();
  const open = (rows || []).filter((r) => r.open);
  return (
    <Card flush title="Pending across the company" sub={`${open.length} documents open · ${open.filter((r) => r.late).length} late`} act={ro ? null : <Btn kind="sm" onClick={() => nav('/mgmt/docs?view=pending')}>See all</Btn>}>
      <TypeList rows={open} ro={ro} onPick={(t) => nav(`/mgmt/docs?view=pending&type=${t}`)} />
    </Card>
  );
}

/** A project picker in the bar above a view. */
export function SelProject({ value, set, all, sites }) {
  return (
    <select className={`inp tb-f ${value !== 'ALL' ? 'set' : ''}`} aria-label="Project" value={value} onChange={(e) => set(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}>
      <option value="ALL">{all || 'Project: all in view'}</option>
      {sites.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}
export function SelMonth({ value, set, label, withAll, months }) {
  return (
    <select className="inp tb-f set" aria-label={label || 'Month'} value={value} onChange={(e) => set(e.target.value)}>
      {withAll ? <option value="ALL">All months</option> : null}
      {months.slice().reverse().map((m) => <option key={m.key} value={m.key}>{`${label ? `${label}: ` : ''}${m.name}`}</option>)}
    </select>
  );
}

/** Where the scope bar's branch sits, for the titles of downloads. */
export function useWhere() {
  const { branchId, branchName } = useApp();
  return branchId ? `${branchName} branch` : null;
}
