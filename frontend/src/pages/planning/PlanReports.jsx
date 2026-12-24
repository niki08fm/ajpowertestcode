import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { api } from '../../api';
import { Loading, Status } from '../../components/ui';
import { Btn } from '../../components/proto';
import { CH } from '../../components/Charts';
import { describe, position } from './board';
import '../../storeDash.css';

/**
 * The Report center for Planning, as the prototype draws it: the five
 * reports in a list on the left, the open one on the right. Every figure
 * comes from what Planning already loads (its sites and BOQs); the
 * department and amendment reports read each site's own page data.
 */
const REPORTS = [
  ['Position', [
    ['stands', 'Where every site stands', 'How far each site is on the road to live'],
    ['depts', 'Department progress', 'Planning, Procurement, Store, Site and Billing'],
    ['wo', 'Each site’s work order', 'Contract value of each work order'],
  ]],
  ['Material', [
    ['time', 'BOQ time and send-backs', 'Days from work order to approved BOQ'],
    ['amend', 'Amendments and lines past the estimate', 'Lines the site asked past the estimate'],
  ]],
];

const lakh = (v) => {
  const n = Number(v) || 0;
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(1)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
};
const days = (a, b) => (a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5)) : null);
const dayWord = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** A CSV the spreadsheet opens, from a header and rows. */
function excel(name, head, rows) {
  const cell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const blob = new Blob([[head, ...rows].map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${name}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const siteSub = (s) => [s.client?.name, s.branch?.name].filter(Boolean).join(' · ');

export default function PlanReports() {
  const { board, branches, branchSel, setBranch } = useApp();
  const [qs, setQs] = useSearchParams();
  const at = qs.get('r') || 'stands';
  const pick = (id) => { const n = new URLSearchParams(qs); n.set('r', id); setQs(n, { replace: true }); };
  const sites = board?.sites || [];
  const boqs = board?.boqs || [];
  const boqOf = (s) => boqs.find((b) => b.site_id === s.id);
  const title = REPORTS.flatMap((g) => g[1]).find((r) => r[0] === at)?.[1] || '';

  const tabs = (
    <div className="sh2-tabs rp-br">
      {[['ALL', 'All branches'], ...(branches || []).map((b) => [b.id, b.name])].map(([v, l]) => (
        <button key={v} type="button" className={branchSel === v ? 'on' : ''} onClick={() => setBranch(v)}>{l}</button>
      ))}
    </div>
  );

  return (
    <>
      <PageHead title="Report center" sub="5 reports" actions={tabs} />
      <div className="page-body">
        <div className="rp-grid">
          <nav className="rp-nav" aria-label="Reports">
            {REPORTS.map(([g, list]) => (
              <div key={g}>
                <small>{g}</small>
                {list.map(([id, t, d]) => (
                  <button key={id} type="button" className={at === id ? 'on' : ''} aria-current={at === id ? 'true' : undefined} onClick={() => pick(id)}>
                    <b>{t}</b><span>{d}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <section className="rp-main">
            {!board?.loaded ? <Loading what="your sites" />
              : at === 'stands' ? <Stands sites={sites} boqOf={boqOf} title={title} />
                : at === 'depts' ? <Depts sites={sites} title={title} />
                  : at === 'wo' ? <WoValues sites={sites} title={title} />
                    : at === 'time' ? <BoqTime sites={sites} boqs={boqs} title={title} />
                      : <Amends sites={sites} boqs={boqs} title={title} />}
          </section>
        </div>
      </div>
    </>
  );
}

const Head = ({ title, onExcel }) => (
  <header className="rp-h"><h3>{title}</h3>{onExcel ? <Btn kind="sec" icon="download" onClick={onExcel}>Excel</Btn> : null}</header>
);

/* ------------------------------------------------ where every site stands */
function Stands({ sites, boqOf, title }) {
  const nav = useNavigate();
  const rows = sites.map((s) => ({ s, p: position(s, boqOf(s)), d: describe(s, boqOf(s)) }));
  return (
    <>
      <Head title={title} onExcel={() => excel('Where every site stands', ['Site', 'Client', 'Branch', 'Step', 'State'],
        rows.map(({ s, p, d }) => [s.name, s.client?.name, s.branch?.name, `${p.idx + 1} of 5`, d.label]))} />
      <div className="rp-list">
        {rows.map(({ s, p, d }) => (
          <button key={s.id} type="button" className="rp-row" onClick={() => nav(`/sites/${s.id}`)}>
            <span className="rp-name"><b>{s.name}</b><small>{s.client?.name || ''}</small></span>
            <span className="rp-road" aria-label={`Step ${p.idx + 1} of 5`}>
              {[0, 1, 2, 3, 4].map((i) => (
                <i key={i} className={i < p.idx || p.kind === 'done' ? 'done' : i === p.idx ? (p.kind === 'bad' ? 'bad' : 'cur') : ''} />
              ))}
            </span>
            <Status tone={d.tone} label={d.label} hint={d.hint} />
          </button>
        ))}
        {!rows.length ? <p className="muted">No sites yet.</p> : null}
      </div>
    </>
  );
}

/* ------------------------------------------------ department progress */
function useOverviews(sites) {
  const [ov, setOv] = useState({});
  const key = sites.map((s) => s.id).join(',');
  useEffect(() => {
    let live = true;
    (async () => {
      const out = {};
      for (let i = 0; i < sites.length; i += 6) {
        const part = sites.slice(i, i + 6);
        const got = await Promise.all(part.map((s) => api.get(`/sites/${s.id}/overview`).catch(() => null)));
        part.forEach((s, n) => { out[s.id] = got[n]; });
        if (live) setOv({ ...out });
      }
    })();
    return () => { live = false; };
  }, [key]);
  return ov;
}
function deptsOf(s, o) {
  if (!o) return null;
  const live = o.stage === 'LOCKED' || o.stage === 'AMEND';
  const b = s.boq; const n = b?.ofLines || 0; const ready = b?.prepared || 0;
  const dp = o.dept || {};
  return [
    live ? 100 : n ? Math.round((ready / n) * (o.stage === 'SUBMITTED' ? 90 : 80)) : 0,
    live ? dp.arranged || 0 : 0,
    live ? dp.sent || 0 : 0,
    live ? o.pct?.rx || 0 : 0,
    live ? o.pct?.billed || 0 : 0,
  ];
}
function Depts({ sites, title }) {
  const ov = useOverviews(sites);
  const NAMES = ['Planning', 'Procurement', 'Store', 'Site', 'Billing'];
  const rows = sites.map((s) => ({ s, p: deptsOf(s, ov[s.id]) }));
  return (
    <>
      <Head title={title} onExcel={() => excel('Department progress', ['Site', 'Client', ...NAMES],
        rows.map(({ s, p }) => [s.name, s.client?.name, ...(p || []).map((v) => `${v}%`)]))} />
      <div className="lc"><table className="lt">
        <thead><tr><th>Site</th>{NAMES.map((d) => <th key={d} className="r">{d}</th>)}</tr></thead>
        <tbody>{rows.map(({ s, p }) => (
          <tr key={s.id}>
            <td><b>{s.name}</b><small>{siteSub(s)}</small></td>
            {p ? p.map((v, i) => <td key={i} className="r"><span className={`rp-pct${v >= 100 ? ' full' : v > 0 ? ' some' : ''}`}>{`${v}%`}</span></td>)
              : <td colSpan={5} className="r muted">Loading…</td>}
          </tr>
        ))}</tbody>
      </table></div>
    </>
  );
}

/* ------------------------------------------------ each site's work order */
function WoValues({ sites, title }) {
  const nav = useNavigate();
  const rows = sites.filter((s) => s.workOrder).map((s) => ({ s, v: Number(s.workOrder.value) || 0 })).sort((a, b) => b.v - a.v);
  const max = Math.max(1, ...rows.map((r) => r.v));
  const tot = rows.reduce((a, r) => a + r.v, 0);
  return (
    <>
      <Head title={title} onExcel={() => excel('Each site work order', ['Site', 'Work order', 'Value'],
        rows.map(({ s, v }) => [s.name, s.workOrder.clientWoNo || s.workOrder.docNo, v]))} />
      <div className="rp-bars">
        {rows.map(({ s, v }) => (
          <button key={s.id} type="button" className="rp-bar" onClick={() => nav(`/sites/${s.id}`)}>
            <span className="rp-bl"><span>{`${s.name} · ${s.workOrder.clientWoNo || s.workOrder.docNo}`}</span><b>{lakh(v)}</b></span>
            <span className="rp-bt"><i style={{ width: `${(v / max) * 100}%` }} /></span>
          </button>
        ))}
        {!rows.length ? <p className="muted">No work order loaded yet.</p> : null}
      </div>
      {rows.length ? <p className="rp-tot">{`${lakh(tot)} across ${rows.length} work ${rows.length === 1 ? 'order' : 'orders'}`}</p> : null}
    </>
  );
}

/* ------------------------------------------------ BOQ time and send-backs */
function BoqTime({ sites, boqs, title }) {
  const now = new Date().toISOString();
  const rows = boqs.map((b) => {
    const s = sites.find((x) => x.id === b.site_id);
    const sent = b.status === 'SUBMITTED' || b.status === 'LOCKED';
    const plan = days(b.wo_at || b.created_at, sent ? b.submitted_at || b.approval_since : now);
    const appr = b.status === 'LOCKED' ? days(b.submitted_at, b.approval_since) : b.status === 'SUBMITTED' ? days(b.submitted_at || b.approval_since, now) : null;
    return { b, s, plan, appr, all: (plan || 0) + (appr || 0), open: b.status !== 'LOCKED', back: Number(b.returns) || 0 };
  }).sort((a, b) => b.all - a.all);
  const top = rows.slice(0, 10);
  const max = Math.max(4, ...top.map((r) => r.all));
  const step = Math.ceil(max / 4);
  const H = 200;
  return (
    <>
      <Head title={title} onExcel={() => excel('BOQ time and send-backs', ['Site', 'BOQ', 'Planning took (days)', 'Approval took (days)', 'In all (days)', 'Sent back'],
        rows.map((r) => [r.b.site_name, r.b.doc_no, r.plan ?? '', r.appr ?? '', r.all, r.back]))} />
      {top.length ? (
        <div className="rp-chart">
          <div className="rp-axis">{[4, 3, 2, 1, 0].map((k) => <span key={k}>{k * step}</span>)}</div>
          <div className="rp-cols" style={{ height: H }}>
            {[1, 2, 3, 4].map((k) => <i key={k} className="rp-gl" style={{ bottom: `${(k / 4) * 100}%` }} />)}
            {top.map((r) => (
              <div key={r.b.id} className="rp-col" title={`${r.b.site_name}: planning ${r.plan ?? 0} days, approval ${r.appr ?? 0} days`}>
                <span className="rp-stack" style={{ height: `${(r.all / (step * 4)) * 100}%` }}>
                  {r.appr ? <i style={{ flex: r.appr, background: CH[2] }} /> : null}
                  <i style={{ flex: r.plan || (r.appr ? 0 : 1), background: CH[0] }} />
                </span>
                <small>{(r.b.site_name || '').split(' ')[0]}</small>
              </div>
            ))}
          </div>
          <div className="ch-legend"><span><i style={{ background: CH[0] }} />Planning took</span><span><i style={{ background: CH[2] }} />Approval took</span></div>
        </div>
      ) : null}
      <div className="lc"><table className="lt">
        <thead><tr><th>Site</th><th className="r">Planning took</th><th className="r">Approval took</th><th className="r">In all</th><th className="r">Sent back</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.b.id}>
            <td><b>{r.b.site_name}</b><small>{r.s ? siteSub(r.s) : r.b.branch_name}</small></td>
            <td className="r">{r.plan == null ? '—' : dayWord(r.plan)}</td>
            <td className="r">{r.appr == null ? '—' : dayWord(r.appr)}</td>
            <td className="r"><b>{dayWord(r.all)}</b>{r.open ? <span className="muted"> so far</span> : null}</td>
            <td className="r">{r.back}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </>
  );
}

/* ------------------------------------------------ amendments */
function Amends({ sites, boqs, title }) {
  const nav = useNavigate();
  const over = useMemo(() => boqs.filter((b) => Number(b.over_line_count) > 0), [boqs]);
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.all(over.map((b) => api.get(`/boq/${b.id}`).catch(() => null))).then((all) => {
      if (!live) return;
      const out = [];
      all.forEach((d, i) => {
        if (!d) return;
        const b = over[i]; const s = sites.find((x) => x.id === b.site_id);
        for (const w of d.woLines || []) {
          for (const it of w.items || []) {
            const o = Number(it.over_qty) || 0; const est = Number(it.est_qty) || 0;
            if (o > 0) out.push({ key: `${b.id}-${it.boq_line_id}`, s, b, line: `${it.sno}. ${it.item_name}`, est, asked: est + o, pct: est ? (o / est) * 100 : null });
          }
        }
      });
      setRows(out.sort((a, b) => (b.pct || 0) - (a.pct || 0)));
    });
    return () => { live = false; };
  }, [over, sites]);
  return (
    <>
      <Head title={title} onExcel={rows?.length ? () => excel('Amendments and lines past the estimate', ['Site', 'Line', 'Estimate', 'Asked on PRNs', 'Over %'],
        rows.map((r) => [r.b.site_name, r.line, r.est, r.asked, r.pct == null ? '' : r.pct.toFixed(1)])) : null} />
      {!rows ? <Loading what="the lines" /> : !rows.length ? <p className="muted rp-empty">No site has asked past its estimate.</p> : (
        <div className="lc"><table className="lt">
          <thead><tr><th>Site</th><th>Line</th><th className="r">Estimate</th><th className="r">Asked on PRNs</th><th className="r">Over</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}>
              <td><b>{r.b.site_name}</b><small>{r.s ? siteSub(r.s) : ''}</small></td>
              <td style={{ maxWidth: 280 }}>{r.line}</td>
              <td className="r">{r.est.toLocaleString('en-IN')}</td>
              <td className="r">{r.asked.toLocaleString('en-IN')}</td>
              <td className="r" style={{ color: 'var(--st-attn)' }}>{r.pct == null ? 'RA' : `${r.pct.toFixed(1)}%`}</td>
              <td className="r"><Btn kind="sec" onClick={() => nav(`/sites/${r.b.site_id}?amend=1`)}>Amend</Btn></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}

