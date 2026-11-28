/**
 * The Report center (design/prototype: Report center and Report).
 *
 *   GET /reports            the reports this login may open, by area, with
 *                           how many rows each has right now
 *   GET /reports/:id        one report: tiles, columns, rows and a footnote,
 *                           for the sites this login sees (?siteId narrows it,
 *                           ?branchId follows the branch picker)
 *
 * Every figure is worked out here from the ledger views; nothing is stored.
 * Money columns carry the kind of money they are (contract, billing, cost,
 * purchase, stock, expense) and a column this login may not see is taken
 * out on the server, with `hidden` naming what was left out. Cells are sent
 * the way the screen shows them (₹2.40 Cr, 12 Mar 2027), with `_s_` keys
 * for sorting where the shown text does not sort by itself.
 */
const router = require('express').Router();
const { z } = require('zod');
const { many } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { notFound, forbidden } = require('../lib/errors');

/* ------------------------------------------------------------ who sees what */
const ROLE = {
  Management: 'MGMT', 'General Manager': 'GM', 'Project Manager': 'PM', Planning: 'PLAN',
  Site: 'SITE', Store: 'STORE', Procurement: 'PROC', Billing: 'BILL',
};
const MONEY = {
  MGMT: ['contract', 'billing', 'cost', 'purchase', 'stock', 'expense'],
  GM: ['contract', 'billing', 'cost', 'purchase', 'stock', 'expense'],
  PM: ['expense'], PLAN: ['contract'], SITE: ['expense'], STORE: ['stock'],
  PROC: ['purchase', 'stock'], BILL: ['contract', 'billing'],
};
const roleOf = (req) => ROLE[req.user?.department] || 'SITE';

/* ------------------------------------------------------------ formatting */
const N = (v) => Number(v) || 0;
const M = (n) => {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const a = Math.abs(Number(n)); const s = Number(n) < 0 ? '−₹' : '₹';
  if (a >= 1e7) return `${s}${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}${(a / 1e5).toFixed(1)} L`;
  return s + Math.round(a).toLocaleString('en-IN');
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const D = (d, year) => { const x = iso(d); if (!x) return '—'; const p = x.split('-'); return `${Number(p[2])} ${MON[Number(p[1]) - 1]}${year ? ` ${p[0]}` : ''}`; };
const Q = (v) => (Math.round(N(v) * 1000) / 1000).toLocaleString('en-IN');
const pct = (a, b) => (N(b) ? Math.round((N(a) / N(b)) * 100) : 0);
const projectGo = (req, id) => {
  const r = roleOf(req);
  return r === 'MGMT' || r === 'GM' ? `/mgmt/projects/${id}` : r === 'BILL' ? `/billing/projects/${id}` : `/sites/${id}`;
};
const col = (k, label, o = {}) => ({ k, label, ...o });

const STAGE = {
  NOWO: 'Site created · no work order', NOBOQ: 'Work order in · no BOQ', DRAFT: 'BOQ being prepared',
  RETURNED: 'BOQ sent back', SUBMITTED: 'BOQ with approval', LOCKED: 'Material moving', AMEND: 'BOQ amendment due',
};
const policyText = (b) => (!b || b.over_allow == null ? '—'
  : !Number(b.over_allow) ? 'Hard stop at the estimate'
    : !N(b.over_pct) ? 'No limit' : `Warn, up to ${N(b.over_pct)}% over the estimate`);

/* ------------------------------------------------------------ the sites in view */
async function sitesFor(req, f) {
  const scope = req.access?.siteIds || null;
  const where = [`s.site_type = 'SITE'`, `s.status <> 'CLOSED'`];
  const p = [];
  if (f.branchId) { where.push('s.branch_id = ?'); p.push(f.branchId); }
  if (f.siteId) { where.push('s.id = ?'); p.push(f.siteId); }
  const rows = await many(
    `SELECT s.id, s.name, s.code, s.branch_id, s.start_date, s.target_completion, c.name AS client_name,
            wo.id AS wo_id, wo.doc_no AS wo_no, wo.client_wo_no,
            b.id AS boq_id, b.doc_no AS boq_no, b.status AS boq_status, b.over_allow, b.over_pct,
            v.state AS boq_state, v.over_line_count, v.worst_over_pct, v.wo_line_count,
            ac.status AS approval_status
       FROM sites s
       LEFT JOIN clients c ON c.id = s.client_id
       LEFT JOIN work_orders wo ON wo.site_id = s.id
       LEFT JOIN boqs b ON b.work_order_id = wo.id
       LEFT JOIN v_boq_status v ON v.boq_id = b.id
       LEFT JOIN approval_chains ac ON ac.doc_type = 'BOQ' AND ac.doc_id = b.id
      WHERE ${where.join(' AND ')} ORDER BY s.name`, p);
  return rows.filter((s) => !scope || scope.has(Number(s.id))).map((s) => ({
    ...s,
    stage: !s.wo_id ? 'NOWO' : !s.boq_id ? 'NOBOQ'
      : s.boq_state === 'AMENDMENT_DUE' ? 'AMEND'
        : s.boq_status === 'LOCKED' ? 'LOCKED'
          : s.boq_status === 'SUBMITTED' ? 'SUBMITTED'
            : s.approval_status === 'RETURNED' ? 'RETURNED' : 'DRAFT',
  }));
}
const ids = (sites) => (sites.length ? sites.map((s) => Number(s.id)) : [0]);

/* ------------------------------------------------------------ the reports */
const REPORTS = [
  {
    id: 'portfolio', area: 'Position', title: 'Project status',
    desc: 'Every project: stage, health, material, billing, margin and open issues.',
    // the site team and the project manager get the site reports instead (design: site-reports.js);
    // Planning gets Where every site stands and Department progress (planReports.js)
    roles: ['MGMT', 'GM', 'BILL'], filters: [],
    async run(req, f) {
      const sites = await sitesFor(req, f);
      const IN = ids(sites);
      const [lines, flow, cost, alerts] = await Promise.all([
        many(`SELECT site_id, SUM(contract_value) AS contract, SUM(LEAST(indented_qty, boq_qty) * rate) AS indented,
                     SUM(billed_value) AS billed
                FROM v_billing_line WHERE site_id IN (?) GROUP BY site_id`, [IN]),
        many(`SELECT i.site_id, SUM(f.indented_qty) AS indented, SUM(f.at_site_qty) AS at_site
                FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id
               WHERE i.site_id IN (?) AND i.status = 'APPROVED' AND i.kind = 'DEMAND' GROUP BY i.site_id`, [IN]),
        // cost as Financials counts it: material that reached the site, and approved site expenses
        many(`SELECT site_id, SUM(v) AS cost FROM (
                SELECT site_id, SUM(qty * rate) AS v FROM stock_movements WHERE kind IN ('GRN','DC_IN') AND qty > 0 AND site_id IN (?) GROUP BY site_id
                UNION ALL SELECT site_id, SUM(cost_amount) AS v FROM v_site_expense WHERE status = 'APPROVED' AND site_id IN (?) GROUP BY site_id) z
              GROUP BY site_id`, [IN, IN]),
        // health is the project's, not the viewer's: every kind of alert counts,
        // within the sites this login sees
        require('./alerts.routes').alertsFor({ user: { department: 'Management' }, access: req.access }).catch(() => []),
      ]);
      const by = (rows) => new Map(rows.map((r) => [Number(r.site_id), r]));
      const L = by(lines); const F = by(flow); const C = by(cost);
      const LATE = ['PRN_LATE', 'PRN_NOT_ORDERED', 'PO_LATE', 'NOT_SIGNED'];
      const ps = sites.map((s) => {
        const l = L.get(Number(s.id)) || {}; const fl = F.get(Number(s.id)) || {};
        const al = alerts.filter((a) => (a.siteIds || []).includes(Number(s.id)));
        const live = s.stage === 'LOCKED' || s.stage === 'AMEND';
        const h = !live ? ['Setting up', 'neutral', 'setup']
          : al.some((a) => LATE.includes(a.kind) || a.tone === 'stopped') ? ['Delayed', 'stopped', 'late']
            : al.length ? ['At risk', 'attention', 'risk'] : ['On track', 'done', 'ok'];
        const indPct = pct(l.indented, l.contract);
        const sitePct = N(fl.indented) ? Math.round(indPct * Math.min(1, N(fl.at_site) / N(fl.indented))) : 0;
        const c = N(C.get(Number(s.id))?.cost); const margin = N(l.billed) - c;
        return {
          s, h, live, indPct, sitePct, contract: N(l.contract), billed: N(l.billed), cost: c, margin, iss: al.length,
        };
      });
      const sum = (k) => ps.reduce((a, p) => a + p[k], 0);
      const mg = sum('margin');
      return {
        tiles: [
          { label: 'Projects', value: ps.length, sub: `${ps.filter((p) => p.live).length} with material moving` },
          { label: 'Contract value', value: M(sum('contract')), money: 'contract' },
          { label: 'Billed', value: M(sum('billed')), money: 'billing' },
          { label: 'Margin so far', value: M(mg), money: 'cost', tone: mg < 0 ? 'stopped' : 'done' },
          { label: 'Delayed', value: ps.filter((p) => p.h[2] === 'late').length, tone: 'stopped' },
        ],
        cols: [col('name', 'Project', { sub: 'client' }), col('health', 'Health', { kind: 'tag' }), col('stage', 'Stage'),
          col('ind', 'Material indented', { kind: 'bar' }), col('site', 'At site', { kind: 'bar' }),
          col('contract', 'Contract', { al: 'r', money: 'contract' }), col('billed', 'Billed', { al: 'r', money: 'billing' }),
          col('cost', 'Cost', { al: 'r', money: 'cost' }), col('margin', 'Margin', { al: 'r', money: 'cost' }),
          col('iss', 'Issues', { al: 'r' }), col('finish', 'Finish')],
        rows: ps.map((p) => ({
          name: p.s.name, client: p.s.client_name || '', health: [p.h[0], p.h[1]], stage: STAGE[p.s.stage],
          ind: [p.indPct, `${p.indPct}% of BOQ`], site: [p.sitePct, `${p.sitePct}%`],
          contract: M(p.contract), billed: M(p.billed), cost: p.live ? M(p.cost) : '—', margin: p.live ? M(p.margin) : '—',
          marginTone: p.margin < 0 ? 'bad' : 'good', iss: p.iss || '—', finish: D(p.s.target_completion, true),
          _s_finish: iso(p.s.target_completion), _s_margin: p.margin, _go: projectGo(req, p.s.id), _key: p.s.id,
        })),
        foot: 'Material indented and at site are shares of the contract value at work-order rates. Cost is material that reached the site and approved site expenses, before labour.',
      };
    },
  },
  {
    id: 'woreg', area: 'Position', title: 'Work order register',
    desc: 'Every work-order line on every site: contract quantity, amendments, rates, and what has been indented and billed.',
    // Planning downloads a site's work order from the site page
    roles: ['MGMT', 'GM', 'BILL'], filters: ['project'],
    async run(req, f) {
      const sites = (await sitesFor(req, f)).filter((s) => s.wo_id);
      const lines = await many(
        `SELECT site_id, sno, description, uom, contracted_qty, var_qty, supply_rate, inst_rate, contract_value,
                indented_qty, billed_qty, original_value
           FROM v_billing_line WHERE site_id IN (?) ORDER BY site_id, sno`, [ids(sites)]);
      const S = new Map(sites.map((s) => [Number(s.id), s]));
      let val = 0;
      const rows = lines.map((w) => {
        const s = S.get(Number(w.site_id)); const ra = !N(w.contracted_qty) && !N(w.var_qty);
        val += N(w.contract_value);
        return {
          proj: s.name, wo: `${s.client_wo_no || s.wo_no} · line ${w.sno}`, d: w.description,
          q: N(w.contracted_qty) ? `${Q(w.contracted_qty)} ${w.uom}` : 'RA',
          am: N(w.var_qty) ? `${N(w.var_qty) > 0 ? '+' : ''}${Q(w.var_qty)}` : '—',
          sr: M(w.supply_rate), ir: M(w.inst_rate), amt: ra ? 'RA' : M(w.contract_value),
          ind: N(w.indented_qty) ? `${Q(w.indented_qty)} ${w.uom}` : '—',
          bil: N(w.billed_qty) ? `${Q(w.billed_qty)} ${w.uom}` : '—',
          _go: `/sites/${s.id}`, _key: `${s.id}:${w.sno}`,
        };
      });
      return {
        overview: PLAN.woregOverview(sites, rows, lines),
        tiles: [{ label: 'Work-order lines', value: rows.length }, { label: 'Contract value', value: M(val), money: 'contract' },
          { label: 'Sites with a work order', value: sites.length }, { label: 'RA lines', value: lines.filter((w) => !N(w.contracted_qty) && !N(w.var_qty)).length, sub: 'billed as measured' }],
        cols: [col('proj', 'Project', { sub: 'wo' }), col('d', 'Description'), col('q', 'Contract qty', { al: 'r' }),
          col('am', 'Amended', { al: 'r' }), col('sr', 'Supply rate', { al: 'r', money: 'contract' }),
          col('ir', 'Installation rate', { al: 'r', money: 'contract' }), col('amt', 'Amount', { al: 'r', money: 'contract' }),
          col('ind', 'Indented', { al: 'r' }), col('bil', 'Billed', { al: 'r' })],
        rows,
      };
    },
  },
  {
    id: 'boq', area: 'Material', title: 'BOQ status and amendments',
    desc: 'Every BOQ, where it is, and the lines indented past their estimate.',
    roles: ['MGMT', 'GM', 'PM', 'BILL'], filters: [],
    async run(req, f) {
      const sites = (await sitesFor(req, f)).filter((s) => s.wo_id);
      const am = await many(
        `SELECT boq_id, COUNT(*) AS n FROM boq_amendments WHERE boq_id IN (?) GROUP BY boq_id`,
        [sites.map((s) => s.boq_id).filter(Boolean).concat([0])]);
      const A = new Map(am.map((r) => [Number(r.boq_id), N(r.n)]));
      const ST = {
        NOBOQ: ['Not started', 'attention'], DRAFT: ['Draft', 'attention'], RETURNED: ['Sent back', 'attention'],
        SUBMITTED: ['With approval', 'info'], AMEND: ['Amendment due', 'stopped'], LOCKED: ['Approved · locked', 'done'],
      };
      return {
        cols: [col('boq', 'BOQ'), col('proj', 'Project'), col('st', 'State', { kind: 'tag' }), col('lines', 'Lines', { al: 'r' }),
          col('allow', 'Past the estimate'), col('am', 'Amendments', { al: 'r' }), col('over', 'Lines over', { al: 'r' }),
          col('worst', 'Worst', { al: 'r' })],
        rows: sites.map((s) => ({
          boq: s.boq_no || '—', proj: s.name, st: ST[s.stage], lines: N(s.wo_line_count) || '—',
          allow: s.boq_id ? policyText(s) : '—', am: A.get(Number(s.boq_id)) || '—',
          over: N(s.over_line_count) || '—', worst: N(s.worst_over_pct) ? `+${Math.round(N(s.worst_over_pct))}%` : '—',
          _go: s.boq_id ? `/boq?open=${s.boq_id}` : `/sites/${s.id}`, _key: s.id,
        })),
      };
    },
  },
  {
    id: 'overest', area: 'Material', title: 'Lines past the estimate',
    desc: 'Every BOQ item indented past its estimate, and whether it is still inside the allowance.',
    roles: ['MGMT', 'GM', 'PM'], filters: ['project'],
    async run(req, f) {
      const sites = (await sitesFor(req, f)).filter((s) => s.boq_status === 'LOCKED');
      const S = new Map(sites.map((s) => [Number(s.id), s]));
      const lines = await many(
        `SELECT site_id, boq_id, wo_sno, sno, wo_description, item_name, uom, effective_est, committed_qty, ceiling_qty,
                over_allow, over_pct, over_pct_actual
           FROM v_boq_line_status
          WHERE site_id IN (?) AND is_ra = 0 AND committed_qty > effective_est + 0.0005
          ORDER BY over_pct_actual DESC`, [ids(sites)]);
      const rows = lines.map((c) => {
        const s = S.get(Number(c.site_id));
        const hard = c.ceiling_qty != null && N(c.committed_qty) > N(c.ceiling_qty) + 0.0005;
        return {
          proj: s.name, line: `${c.wo_sno}.${c.sno} · ${c.wo_description}`, item: c.item_name,
          est: `${Q(c.effective_est)} ${c.uom}`, ind: `${Q(c.committed_qty)} ${c.uom}`,
          past: `+${Q(N(c.committed_qty) - N(c.effective_est))} ${c.uom}`, pct: `+${Math.round(N(c.over_pct_actual))}%`,
          st: hard || !Number(c.over_allow) ? ['Past the limit · amend', 'stopped'] : ['Inside the allowance', 'attention'],
          pol: policyText(c), _s_pct: N(c.over_pct_actual), _go: `/boq?open=${c.boq_id}`, _key: `${c.boq_id}:${c.wo_sno}:${c.sno}`,
        };
      });
      const hard = rows.filter((r) => r.st[1] === 'stopped').length;
      return {
        tiles: [{ label: 'Items past the estimate', value: rows.length },
          { label: 'Past the limit', value: hard, sub: 'Planning must amend these', tone: hard ? 'stopped' : '' }],
        cols: [col('proj', 'Project'), col('line', 'BOQ line', { sub: 'item', clamp: true }), col('est', 'Estimate', { al: 'r' }),
          col('ind', 'Indented', { al: 'r' }), col('past', 'Past by', { al: 'r' }), col('pct', '%', { al: 'r' }),
          col('st', 'State', { kind: 'tag' }), col('pol', 'Rule')],
        rows,
        foot: 'Compared on quantities only — the BOQ carries estimated quantities, not estimated rates.',
      };
    },
  },
];
// the site and site-store reports, worked out from the documents in quantities
for (const r of require('./siteReports').SITE_REPORTS) {
  REPORTS.push({ ...r, run: async (req, f) => r.run(req, f, await sitesFor(req, f)) });
}
// the central store's books; a store login sees those, not the site registers
for (const r of require('./storeReports').STORE_REPORTS) {
  REPORTS.push({ ...r, run: async (req, f) => r.run(req, f, await sitesFor(req, f)) });
}
// Planning's own reports, each with an overview and a detail face
const PLAN = require('./planReports');
for (const r of PLAN.PLAN_REPORTS.slice().reverse()) {
  REPORTS.unshift({ ...r, run: async (req, f) => r.run(req, f, await sitesFor(req, f)) });
}
// cost and margin, delays, the PRN and challan registers, stock, buying and billing
const MORE = require('./moreReports');
for (const r of MORE.MORE_REPORTS) {
  REPORTS.push({ ...r, run: async (req, f) => r.run(req, f, await sitesFor(req, f)) });
}
for (const id of ['prnitems', 'stocknow', 'incoming']) {
  const r = REPORTS.find((x) => x.id === id);
  if (r) r.roles = r.roles.filter((x) => x !== 'STORE');
}
const AREAS = ['PRNs', 'Challans and GRNs', 'Stock', 'Store', 'Position', 'Material', 'Procurement', 'Cost and margin', 'Billing'];

/* ------------------------------------------------------------ routes */
const forRole = (role) => REPORTS.filter((r) => r.roles.includes(role));
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const query = z.object({
  branchId: z.coerce.number().int().positive().optional(),
  siteId: z.coerce.number().int().positive().optional(),
  storeId: z.coerce.number().int().positive().optional(),
  from: DAY.optional(),
  to: DAY.optional(),
  item: z.string().trim().regex(/^(ALL|\d+)$/).optional(),
  person: z.string().trim().max(160).optional(),
  kind: z.string().trim().max(20).optional(),
  place: z.string().trim().regex(/^(ALL|STORE|\d+)$/).optional(),
});

/** Take out what this login may not see, and say what was taken out. */
function shown(out, role) {
  const sees = MONEY[role] || [];
  const hidden = [...new Set([...(out.cols || []), ...(out.tiles || [])]
    .filter((c) => c.money && !sees.includes(c.money)).map((c) => c.money))];
  const cols = (out.cols || []).filter((c) => !c.money || sees.includes(c.money));
  const keep = new Set(cols.map((c) => c.k).concat(cols.map((c) => c.sub).filter(Boolean)));
  // a sort key goes with its column: a hidden money column leaves no figure behind
  const rows = (out.rows || []).map((r) => Object.fromEntries(Object.entries(r)
    .filter(([k, v]) => v !== undefined && (k.startsWith('_s_') ? keep.has(k.slice(3)) : k.startsWith('_') || keep.has(k) || keep.has(k.replace(/Tone$/, ''))))));
  // an overview line keeps its bar, but not a figure this login may not see
  const overview = out.overview ? { ...out.overview, rows: out.overview.rows.map((r) => (r.money && !sees.includes(r.money) ? { ...r, value: '' } : r)) } : undefined;
  return { ...out, overview, tiles: (out.tiles || []).filter((t) => !t.money || sees.includes(t.money)), cols, rows, hidden };
}

router.get('/', validate(query, 'query'), wrap(async (req, res) => {
  const role = roleOf(req);
  const list = forRole(role);
  const runs = await Promise.all(list.map((r) => r.run(req, req.query).catch(() => null)));
  const counts = runs.map((o) => (o ? o.rows.length : null));
  res.json({
    areas: AREAS.filter((a) => list.some((r) => r.area === a)),
    reports: list.map((r, i) => ({ id: r.id, area: r.area, title: r.title, desc: r.desc, filters: r.filters, rows: counts[i], overview: !!runs[i]?.overview, page: r.page || null })),
  });
}));

/** Charts and trends (design/prototype: screens-trends.js): the tabs this login has, and one tab's figures. */
router.get('/trends', wrap(async (req, res) => {
  res.json({ tabs: MORE.TRENDS_FOR[roleOf(req)] || [] });
}));
router.get('/trends/:tab', validate(query, 'query'), wrap(async (req, res) => {
  const tabs = MORE.TRENDS_FOR[roleOf(req)] || [];
  if (!tabs.includes(req.params.tab)) throw forbidden('This chart is not part of your login');
  const sites = await sitesFor(req, req.query);
  res.json({ tab: req.params.tab, tabs, ...(await MORE.trends(req, req.params.tab, req.query, sites, shown)) });
}));

router.get('/:id', validate(query, 'query'), wrap(async (req, res) => {
  const rep = REPORTS.find((r) => r.id === req.params.id);
  if (!rep) throw notFound('No such report');
  const role = roleOf(req);
  if (!rep.roles.includes(role)) throw forbidden('This report is not part of your login');
  const out = await rep.run(req, req.query);
  const inView = await sitesFor(req, { branchId: req.query.branchId });
  const sites = rep.filters.includes('project') ? inView.map((s) => ({ id: Number(s.id), name: s.name })) : [];
  // the choices a filter offers, from the sites this login sees
  const options = {};
  for (const [k, fn] of Object.entries(rep.options || {})) {
    options[k] = await fn(req, req.query.siteId ? inView.filter((s) => Number(s.id) === Number(req.query.siteId)) : inView);
  }
  const kinds = typeof rep.kinds === 'function' ? await rep.kinds(req) : rep.kinds || null;
  res.json({ id: rep.id, area: rep.area, title: rep.title, desc: rep.desc, filters: rep.filters, kinds,
    options, plain: !!rep.plain, sites, ...shown(out, role) });
}));

module.exports = router;
module.exports.REPORTS = REPORTS;
