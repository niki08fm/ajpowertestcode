'use strict';
/**
 * The rest of the Report center (design/prototype: reports.js and the
 * registers in analytics.js): cost and margin, delays and approvals, the
 * PRN and challan registers, stock, buying, and billing.
 *
 * Each report is { id, area, title, desc, roles, filters, kinds?, options?,
 * run(req, f, sites) } — the registry in reports.routes.js adds the sites in
 * view and cuts every money column to what the login may see.
 *
 * Material cost is what reached each site at the rate it was stamped with,
 * and site expenses are the approved amounts — the same figures Financials
 * shows. Labour joins the money view in a later stage, so every margin here
 * is before labour.
 */
const { many, one } = require('../config/db');
const AN = require('../lib/analytics');
const mgmt = require('../lib/mgmt');

const { N, iso } = AN;
const ROLE = {
  Management: 'MGMT', 'General Manager': 'GM', 'Project Manager': 'PM', Planning: 'PLAN',
  Site: 'SITE', Store: 'STORE', Procurement: 'PROC', Billing: 'BILL',
};
const roleOf = (req) => ROLE[req.user?.department] || 'SITE';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const D = (d, year) => { const x = iso(d); if (!x) return '—'; const p = x.split('-'); return `${Number(p[2])} ${MON[Number(p[1]) - 1]}${year ? ` ${p[0]}` : ''}`; };
const M = (n) => {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const a = Math.abs(Number(n)); const s = Number(n) < 0 ? '−₹' : '₹';
  if (a >= 1e7) return `${s}${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}${(a / 1e5).toFixed(1)} L`;
  return s + Math.round(a).toLocaleString('en-IN');
};
const INR = (n) => (n == null ? '—' : `₹${Math.round(N(n)).toLocaleString('en-IN')}`);
const num = (v) => (Math.round(N(v) * 1000) / 1000).toLocaleString('en-IN');
const q = (v, uom) => `${num(v)}${uom ? ` ${uom}` : ''}`;
const z = (v, uom) => (N(v) > 0.0005 ? q(v, uom) : '—');
const pct = (a, b) => (N(b) ? Math.round((N(a) / N(b)) * 100) : 0);
const L = (v) => Math.round(N(v) / 1e3) / 100;              // ₹ lakh, two places
const K = (v) => Math.round(N(v) / 100) / 10;               // ₹ thousand, one place
const col = (k, label, o = {}) => ({ k, label, ...o });
const ids = (sites) => (sites.length ? sites.map((s) => Number(s.id)) : [0]);
const dW = (d) => (d <= 0 ? 'today' : d === 1 ? '1 day' : `${d} days`);
const plural = (n, one2, many2 = `${one2}s`) => `${n} ${n === 1 ? one2 : many2}`;
const inRange = (d, f) => { const x = iso(d); if (!x) return false; if (f.from && x < f.from) return false; if (f.to && x > f.to) return false; return true; };
const span = (f) => (f.from || f.to ? `${f.from ? D(f.from, true) : 'the start'} to ${f.to ? D(f.to, true) : 'today'}` : 'at any time');
const kindOk = (f, k) => !f.kind || f.kind === 'ALL' || f.kind === k;
const live = (s) => s.stage === 'LOCKED' || s.stage === 'AMEND';
const overseer = (req) => ['MGMT', 'GM'].includes(roleOf(req));
const seesStore = (req) => ['MGMT', 'GM', 'STORE', 'PROC'].includes(roleOf(req));
const scopeOpts = (req, f) => ({ branchId: f.branchId, store: seesStore(req) });
const projectGo = (req, id) => (overseer(req) ? `/mgmt/projects/${id}` : roleOf(req) === 'BILL' ? `/billing/projects/${id}` : `/sites/${id}`);
const prnGo = (req, id) => (roleOf(req) === 'PROC' ? `/procure/prns/${id}` : `/indents/${id}`);

/* ------------------------------------------------------------ shared reads */

/** Contract, indented value, billed, in a bill, billable now, and the last raised bill, per site. */
async function billing(siteIds) {
  const [lines, open, last] = await Promise.all([
    many(`SELECT site_id, SUM(contract_value) AS contract, SUM(indented_qty * rate) AS ind, SUM(billed_value) AS billed
            FROM v_billing_line WHERE site_id IN (?) GROUP BY site_id`, [siteIds]),
    many(`SELECT site_id, SUM(bill_value) AS v FROM v_bill_status WHERE status IN ('DRAFT','SUBMITTED') AND site_id IN (?) GROUP BY site_id`, [siteIds]),
    many(`SELECT b.site_id, b.doc_no, b.bill_date FROM bills b
           WHERE b.status = 'RAISED' AND b.site_id IN (?)
             AND b.id = (SELECT b2.id FROM bills b2 WHERE b2.site_id = b.site_id AND b2.status = 'RAISED' ORDER BY b2.bill_date DESC, b2.id DESC LIMIT 1)`, [siteIds]),
  ]);
  const at = (rows, id) => rows.find((r) => Number(r.site_id) === Number(id)) || {};
  return (id) => {
    const l = at(lines, id); const ob = N(at(open, id).v); const lb = at(last, id);
    const ind = N(l.ind); const billed = N(l.billed);
    return { contract: N(l.contract), ind, billed, inBill: ob, billable: Math.max(0, ind - billed - ob), last: lb.doc_no ? `${lb.doc_no} · ${D(lb.bill_date)}` : '—' };
  };
}

/** Billed, material and site expenses per project and per month, as Financials counts them. */
async function moneyOf(sites) {
  const { months } = await mgmt.months();
  return mgmt.money(sites.map((s) => ({ id: s.id, name: s.name })), months[0].key, months[months.length - 1].key, months);
}

const EXP_ST = {
  DRAFT: ['Draft', 'neutral'], SUBMITTED: ['Waiting for a decision', 'info'], REJECTED: ['Refused', 'stopped'], RETURNED: ['Sent back', 'stopped'],
  APPROVED: ['Approved', 'done'], PART_APPROVED: ['Part approved', 'done'], NIL_APPROVED: ['Nothing allowed', 'stopped'],
};

const ALERT = {
  SHORT_DELIVERY: ['Short delivery', 'Store and the site'], NOT_SIGNED: ['Not signed for', 'Site'],
  PRN_LATE: ['PRN late', 'Procurement'], PRN_NOT_ORDERED: ['Not ordered', 'Procurement'], PO_LATE: ['Order late', 'Procurement and the supplier'],
};
const TYPE = { BOQ: 'BOQ', PRN: 'PRN', COMPARISON: 'Rate comparison', PO: 'Purchase order', BILL: 'RA bill' };

/** What a PRN is waiting for now (design: ERP.prnState). */
function prnState(r) {
  if (r.status === 'DRAFT') return { key: 'draft', label: 'Draft', tone: 'neutral' };
  if (r.status === 'SUBMITTED') return { key: 'ap', label: 'With approval', tone: 'info' };
  if (r.status === 'RETURNED') return { key: 'back', label: 'Sent back', tone: 'stopped' };
  if (r.status !== 'APPROVED') return { key: 'x', label: r.status, tone: 'neutral' };
  if (N(r.to_deliver_qty) <= 0.0005) return { key: 'site', label: 'Fully at site', tone: 'done' };
  if (N(r.in_transit_qty) > 0.0005) return { key: 'road', label: 'On the way', tone: 'info' };
  if (N(r.at_store_qty) > 0.0005) return { key: 'store', label: 'At the store', tone: 'info' };
  if (N(r.being_bought_qty) > 0.0005) return { key: 'buy', label: 'Being bought', tone: 'info' };
  if (N(r.to_decide_qty) > 0.0005) return { key: 'proc', label: 'With Procurement', tone: 'attention' };
  return { key: 'part', label: 'Partly at site', tone: 'info' };
}

/** A purchase order's state (design: ERP.poState). */
function poState(p) {
  if (p.status === 'DRAFT') return ['Being prepared', 'neutral'];
  if (p.status === 'SUBMITTED') return ['With approval', 'info'];
  if (p.status === 'RETURNED') return ['Sent back', 'stopped'];
  if (p.status === 'CANCELLED') return ['Cancelled', 'neutral'];
  if (N(p.pending_qty) <= 0.0005) return ['Fully received', 'done'];
  if (Number(p.overdue)) return ['Late', 'stopped'];
  return N(p.received_qty) > 0.0005 ? ['Part received', 'attention'] : ['Ordered', 'info'];
}

/**
 * Stock everywhere (design: the stockall register): every item at every
 * place in view and on the road, with each place's share. Without stock
 * money it is counted in item lines instead.
 */
async function stockAll(req, f, sites, { money }) {
  const seeStore = seesStore(req);
  const siteIds = ids(sites);
  const [rows, stores] = await Promise.all([
    AN.stockEverywhere(siteIds, seeStore),
    seeStore ? many(`SELECT id, name, code, location FROM sites WHERE site_type = 'STORE' AND status = 'ACTIVE' ${f.branchId ? 'AND branch_id = ?' : ''} ORDER BY is_central DESC, name`, f.branchId ? [f.branchId] : []) : [],
  ]);
  const storeIds = new Set(stores.map((s) => Number(s.id)));
  const keep = rows.filter((r) => r.kind !== 'store' || storeIds.has(Number(r.placeId)));
  const places = stores.map((s) => ({ key: Number(s.id), kind: 'store', name: s.name, sub: s.location || s.code }))
    .concat(sites.map((s) => ({ key: Number(s.id), kind: 'site', name: s.name, sub: s.client_name || s.code })));
  const byItem = {}; for (const r of keep) byItem[r.itemId] = (byItem[r.itemId] || 0) + r.q;
  const sum = (fn) => keep.filter(fn).reduce((a, r) => a + r.val, 0);
  const T = sum(() => true); const pc = (v) => (T > 0 ? (v / T) * 100 : 0);
  const sv = sum((r) => r.kind === 'store'); const siv = sum((r) => r.kind === 'site'); const rv = sum((r) => r.kind === 'road');
  const at = places.map((pl) => { const mine = keep.filter((r) => r.kind === pl.kind && Number(r.placeId) === pl.key); return { pl, v: mine.reduce((a, r) => a + r.val, 0), n: mine.length }; });
  const siteAt = at.filter((x) => x.pl.kind === 'site' && x.v > 0.5).sort((a, b) => b.v - a.v);
  const siteNone = at.filter((x) => x.pl.kind === 'site' && x.v <= 0.5);
  const dcs = [...new Map(keep.filter((r) => r.kind === 'road').map((r) => [r.dcId, r])).values()];
  const nm = (xs) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const items = (n) => plural(n, 'item');
  const share = money ? {
    title: 'Where the stock’s value lies', sub: 'At store rates · click a place to list only its rows below', hasAny: T > 0.5,
    kinds: [{ kind: 'store', title: 'In the stores', val: M(sv), pct: pc(sv), show: seeStore }, { kind: 'site', title: 'At sites', val: M(siv), pct: pc(siv) },
      { kind: 'road', title: 'On the road', val: M(rv), pct: pc(rv), show: rv > 0.5 }],
    center: [M(T), 'stock everywhere'], legendTitle: 'Value by kind of place',
    label: `Stock value: in the stores ${Math.round(pc(sv))}%, at sites ${Math.round(pc(siv))}%, on the road ${Math.round(pc(rv))}%`,
    groups: (seeStore ? [{ kind: 'store', val: M(sv), pct: pc(sv), rows: at.filter((x) => x.pl.kind === 'store').map((x) => ({ key: x.pl.name, name: x.pl.name, sub: `${x.pl.sub || ''}${x.n ? ` · ${items(x.n)}` : ''}`, q: x.v, pct: pc(x.v), val: M(x.v) })) }] : [])
      .concat([{ kind: 'site', val: M(siv), pct: pc(siv), rows: siteAt.map((x) => ({ key: x.pl.name, name: x.pl.name, sub: `${x.pl.sub || ''} · ${items(x.n)}`, q: x.v, pct: pc(x.v), val: M(x.v) })),
        none: !siteAt.length ? 'Nothing at any site.' : siteNone.length ? `Nothing at ${nm(siteNone.map((x) => x.pl.name))}.` : '' }])
      .concat(rv > 0.5 ? [{ kind: 'road', val: M(rv), pct: pc(rv), rows: [{ key: 'On the road', name: `On ${plural(dcs.length, 'challan')}`, sub: dcs.map((d) => `${d.dcNo} to ${d.toName}`).join(' · '), q: rv, pct: pc(rv), val: M(rv) }] }] : []),
    total: T > 0.5 ? { label: 'Everywhere', val: M(T) } : null,
  } : null;
  const held = at.filter((x) => x.n > 0);
  const open = ['MGMT', 'GM', 'PROC'].includes(roleOf(req));
  return {
    rows: keep, places: at, T, sv, siv, rv,
    out: {
      tiles: money ? [{ label: 'Stock value', value: M(T), sub: 'at store rates, everywhere you can see', money: 'stock' }]
        .concat(seeStore ? [{ label: 'In the stores', value: M(sv), sub: `${Math.round(pc(sv))}% of it`, money: 'stock' }] : [],
          [{ label: 'At sites', value: M(siv), sub: `${Math.round(pc(siv))}% of it · on ${plural(siteAt.length, 'site')}`, money: 'stock' },
            { label: 'On the road', value: rv > 0.5 ? M(rv) : '—', sub: rv > 0.5 ? `${Math.round(pc(rv))}% · on ${plural(dcs.length, 'challan')}` : 'nothing in transit', money: 'stock' }])
        : [{ label: 'Item lines in hand', value: keep.filter((r) => r.kind !== 'road').length, sub: `at ${plural(held.length, 'place')}` },
          { label: 'On the road', value: keep.filter((r) => r.kind === 'road').length, sub: 'item lines on challans not received yet' }],
      share,
      chart: money || held.length < 2 ? null : { title: 'Item lines in hand by place', horizontal: true, series: ['Item lines'], groups: held.map((x) => ({ label: x.pl.name, values: [x.n] })) },
      cols: [col('item', 'Item', { sub: 'code' }), col('cat', 'Category'), col('where', 'Where'), col('q', 'Quantity', { al: 'r' }),
        col('sh', 'Share of the item', { al: 'r' }), col('val', 'Value', { al: 'r', money: 'stock' }), col('last', 'Last movement')],
      rows: keep.slice().sort((a, b) => b.val - a.val || String(a.name).localeCompare(String(b.name))).map((r) => ({
        item: r.name, code: r.code, cat: r.cat || '—', where: r.where, q: q(r.q, r.uom),
        sh: `${Math.round((r.q / byItem[r.itemId]) * 100)}%`, _s_sh: r.q / byItem[r.itemId], val: M(r.val), _s_val: money ? r.val : undefined,
        last: r.last ? D(r.last) : '—', _s_last: r.last || '',
        _go: open ? `/procure/stock/${r.itemId}` : null, _key: `${r.kind}${r.placeId || r.dcId}:${r.itemId}`,
      })),
      foot: `Store: on the shelf, including what is set aside for PRNs. Site: what reached the site less what was issued to the people working. On the road: dispatched on a challan, not received yet.${money ? ' Values at store rates.' : ''}`,
    },
  };
}

/* ------------------------------------------------------------ the reports */
const MORE_REPORTS = [
  /* ---------------------------------------------------------- cost and margin */
  {
    id: 'pl', area: 'Cost and margin', title: 'Profit and loss',
    desc: 'Billed against cost by project, and how both moved month by month.',
    roles: ['MGMT', 'GM'], filters: [],
    async run(req, f, sites) {
      const ps = sites.filter(live);
      const [mo, bl] = await Promise.all([moneyOf(ps), billing(ids(ps))]);
      const t = mo.total;
      const billable = ps.reduce((a, s) => a + bl(s.id).billable, 0);
      return {
        tiles: [{ label: 'Billed', value: M(t.billed), sub: 'raised bills only', money: 'billing' },
          { label: 'Cost', value: M(t.cost), sub: 'material and site expenses, before labour', money: 'cost' },
          { label: 'Gross margin', value: M(t.margin), sub: t.billed ? `${pct(t.margin, t.billed)}% of billed` : 'nothing billed yet', tone: t.margin < 0 ? 'stopped' : 'done', money: 'cost' },
          { label: 'Billable, not billed', value: M(billable), tone: 'attention', money: 'billing' }],
        chart: { title: 'Billed and cost by month', unit: '₹ lakh', series: ['Billed', 'Cost'], groups: mo.months.slice(-12).map((m) => ({ label: m.label, values: [L(m.billed), L(m.cost)] })) },
        cols: [col('name', 'Project'), col('billed', 'Billed', { al: 'r', money: 'billing' }), col('mat', 'Material', { al: 'r', money: 'cost' }),
          col('lab', 'Labour', { al: 'r', money: 'cost' }), col('oth', 'Other', { al: 'r', money: 'cost' }), col('cost', 'Total cost', { al: 'r', money: 'cost' }),
          col('margin', 'Margin', { al: 'r', money: 'cost' }), col('mp', 'Margin %', { al: 'r' })],
        rows: mo.projects.map((p) => ({
          name: p.name, billed: M(p.billed), mat: M(p.material), lab: '—', oth: M(p.expenses), cost: M(p.cost), margin: M(p.margin),
          marginTone: p.margin < 0 ? 'bad' : 'good', mp: p.billed ? `${pct(p.margin, p.billed)}%` : '—', _s_margin: p.margin,
          _go: projectGo(req, p.id), _key: p.id,
        })),
        foot: 'Material cost is what reached the site, at the rate it was stamped with. Other is approved site expenses. Labour joins in a later stage, so the margin is before labour.',
      };
    },
  },
  {
    id: 'expense', area: 'Cost and margin', title: 'Expense report',
    desc: 'Where the money went on each project: material, labour, and site expenses by category.',
    roles: ['MGMT', 'GM'], filters: [],
    async run(req, f, sites) {
      const ps = sites.filter(live);
      const [mo, cats] = await Promise.all([
        moneyOf(ps),
        many(`SELECT COALESCE(category, 'Other') AS cat, SUM(cost_amount) AS v FROM v_site_expense
               WHERE status = 'APPROVED' AND cost_amount <> 0 AND site_id IN (?) GROUP BY cat ORDER BY v DESC`, [ids(ps)]),
      ]);
      return {
        chart: cats.length ? { title: 'Approved site expenses by category', unit: '₹ thousand', series: ['Approved'], groups: cats.map((c) => ({ label: c.cat, values: [K(c.v)] })), horizontal: true } : null,
        cols: [col('name', 'Project'), col('mat', 'Material', { al: 'r', money: 'cost' }), col('lab', 'Labour', { al: 'r', money: 'cost' }),
          col('exp', 'Site expenses', { al: 'r', money: 'expense' }), col('oth', 'Other overheads', { al: 'r', money: 'cost' }), col('tot', 'Total', { al: 'r', money: 'cost' })],
        rows: mo.projects.map((p) => ({ name: p.name, mat: M(p.material), lab: '—', exp: M(p.expenses), oth: '—', tot: M(p.cost), _s_tot: p.cost, _go: projectGo(req, p.id), _key: p.id })),
        foot: 'Material is what reached the site; site expenses are the amounts approved. Labour and other overheads join in a later stage.',
      };
    },
  },
  {
    id: 'expenses', area: 'Cost and margin', title: 'Site expense register',
    desc: 'Every claim: what was asked, what was allowed, and who decided.',
    roles: ['MGMT', 'GM', 'PM', 'SITE'], filters: ['project', 'dates'],
    async run(req, f, sites) {
      const rs = (await many(
        `SELECT v.expense_id, v.doc_no, v.site_id, v.site_name, v.spent_on, v.category, v.claimed_amount, v.approved_amount,
                v.status, v.outcome, v.raised_by_name, v.decided_by_name
           FROM v_site_expense v JOIN site_expenses e ON e.id = v.expense_id
          WHERE v.site_id IN (?) AND (v.status <> 'DRAFT' OR e.raised_by = ?)
          ORDER BY v.spent_on DESC, v.expense_id DESC`, [ids(sites), req.user?.id || 0])).filter((e) => inRange(e.spent_on, f));
      return {
        tiles: [{ label: 'Claimed', value: M(rs.reduce((a, e) => a + N(e.claimed_amount), 0)), money: 'expense' },
          { label: 'Allowed', value: M(rs.filter((e) => e.status === 'APPROVED').reduce((a, e) => a + N(e.approved_amount), 0)), money: 'expense' },
          { label: 'Waiting', value: rs.filter((e) => e.status === 'SUBMITTED').length, tone: rs.some((e) => e.status === 'SUBMITTED') ? 'attention' : '' }],
        cols: [col('id', 'Claim', { kind: 'code' }), col('proj', 'Project'), col('by', 'By'), col('date', 'Date'), col('cat', 'Category'),
          col('amt', 'Claimed', { al: 'r', money: 'expense' }), col('ok', 'Allowed', { al: 'r', money: 'expense' }), col('st', 'State', { kind: 'tag' }), col('dec', 'Decided by')],
        rows: rs.map((e) => ({
          id: e.doc_no, proj: e.site_name, by: e.raised_by_name || '—', date: D(e.spent_on), _s_date: iso(e.spent_on), cat: e.category || '—',
          amt: INR(e.claimed_amount), _s_amt: N(e.claimed_amount), ok: e.approved_amount != null ? INR(e.approved_amount) : '—', _s_ok: N(e.approved_amount),
          st: EXP_ST[e.status === 'APPROVED' ? e.outcome : e.status] || [e.status, 'neutral'], dec: e.decided_by_name || '—',
          _go: ['PM', 'SITE'].includes(roleOf(req)) ? `/site/expenses?site=${e.site_id}` : null, _key: e.expense_id,
        })),
        foot: `Claims dated ${span(f)}.`,
      };
    },
  },

  /* ---------------------------------------------------------- position */
  {
    id: 'issues', area: 'Position', title: 'Delays and issues',
    desc: 'Everything late or wrong that you can see, with who has to act and for how long.',
    roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC', 'BILL'], filters: [],
    async run(req, f, sites) {
      const role = roleOf(req);
      const { alertsFor } = require('./alerts.routes');
      // the site team and Billing see what is late on their projects, as Management would
      const as = ['PM', 'SITE', 'BILL'].includes(role)
        ? await alertsFor({ user: { department: 'Management' }, access: req.access })
        : await alertsFor(req);
      const inView = new Set(ids(sites));
      const all = new Map((await many('SELECT id, name, site_type FROM sites')).map((s) => [Number(s.id), s]));
      // a place counts when it is a site in view, or a store this login may see
      const shows = (id) => inView.has(Number(id)) || (!f.siteId && seesStore(req) && all.get(Number(id))?.site_type === 'STORE');
      const t = AN.today();
      const is = as.filter((a) => (!f.branchId || !a.branchId || Number(a.branchId) === Number(f.branchId))
        && ((a.siteIds || []).length ? a.siteIds.some(shows) : seesStore(req) && !f.siteId))
        .map((a) => ({ ...a, days: a.since ? AN.days(a.since, t) : 0 }));
      const kinds = {}; for (const a of is) { const k = (ALERT[a.kind] || [a.kind])[0]; kinds[k] = (kinds[k] || 0) + 1; }
      const site = (a) => [...new Set((a.siteIds || []).filter(shows).map((id) => all.get(Number(id))?.name))].filter(Boolean).join(', ') || '—';
      return {
        tiles: [{ label: 'Open issues', value: is.length }, { label: 'Need action now', value: is.filter((a) => a.tone === 'stopped').length, tone: 'stopped' },
          { label: 'Oldest', value: is.length ? dW(Math.max(...is.map((a) => a.days))) : '—' }],
        chart: is.length ? { title: 'Open issues by kind', unit: 'issues', series: ['Issues'], groups: Object.keys(kinds).map((k) => ({ label: k, values: [kinds[k]] })), horizontal: true } : null,
        cols: [col('kind', 'Kind', { kind: 'tag' }), col('title', 'What', { sub: 'detail' }), col('where', 'Project'), col('owner', 'Who acts'), col('age', 'Age', { al: 'r' })],
        rows: is.map((a) => ({
          kind: [(ALERT[a.kind] || [a.kind])[0], a.tone], title: a.title, detail: a.detail || '', where: site(a),
          owner: (ALERT[a.kind] || [null, '—'])[1], age: dW(a.days), _s_age: a.days,
          // the site team does not open purchase orders: they carry prices
          _go: a.kind === 'PO_LATE' && ['PM', 'SITE'].includes(role) ? null : a.link || null, _key: a.key,
        })),
      };
    },
  },
  {
    id: 'approvals', area: 'Position', title: 'Approval turnaround',
    desc: 'What is waiting on whom, and how fast each person has been signing.',
    roles: ['MGMT', 'GM'], filters: [],
    async run(req, f, sites) {
      const [aps, mg, dec] = await Promise.all([
        AN.waiting(ids(sites), scopeOpts(req, f)),
        many(`SELECT id, name FROM users WHERE department = 'Management' AND is_active = 1 ORDER BY id`),
        one(`SELECT COUNT(*) AS n FROM approval_chain_events WHERE action IN ('APPROVED','RETURNED') AND created_at >= NOW() - INTERVAL 30 DAY`),
      ]);
      const t = AN.today();
      const rows = aps.map((a) => ({ a, who: mgmt.waitingOn(a, { gm: a.gm, pm: a.pm }, mg), days: AN.days(a.waiting_since, t) }));
      const by = {}; for (const r of rows) { const x = by[r.who] || (by[r.who] = { n: 0 }); x.n += 1; }
      return {
        tiles: [{ label: 'Waiting', value: rows.length, sub: 'documents' }, { label: 'Over 2 days', value: rows.filter((r) => r.days > 2).length, tone: 'attention' },
          { label: 'Decisions in 30 days', value: N(dec?.n) }],
        chart: rows.length ? { title: 'Waiting, by whose desk', unit: 'documents', series: ['Waiting'], groups: Object.keys(by).map((k) => ({ label: k, values: [by[k].n] })), horizontal: true } : null,
        cols: [col('doc', 'Document', { sub: 'type' }), col('proj', 'Project'), col('what', 'What'), col('stage', 'Stage'), col('with', 'With'), col('age', 'Waiting', { al: 'r' })],
        rows: rows.map(({ a, who, days }) => ({
          doc: a.doc_no, type: TYPE[a.doc_type] || a.doc_type, proj: a.site || (a.doc_type === 'PO' ? 'Central store' : 'Buying'),
          what: a.raised_by_name ? `Raised by ${a.raised_by_name}` : '—', stage: Number(a.levels) > 1 ? `Level ${a.level} of 2` : 'One signature',
          with: who || '—', age: dW(days), _s_age: days, ageTone: days > 2 ? 'bad' : '', _go: '/approvals?tab=all', _key: `${a.doc_type}${a.doc_id}`,
        })),
      };
    },
  },
  {
    id: 'ageing', area: 'Position', title: 'Document ageing',
    desc: 'How long each open document has waited where it is now: approvals, orders and challans.',
    roles: ['MGMT', 'GM'], filters: [],
    async run(req, f, sites) {
      const a = await AN.ageing(ids(sites), scopeOpts(req, f));
      const old = a.docs.filter((x) => x.band === 3);
      return {
        tiles: [{ label: 'Open documents', value: a.docs.length }, { label: 'Waiting over 30 days', value: old.length, tone: old.length ? 'stopped' : '' },
          { label: 'Oldest', value: a.docs[0] ? dW(a.docs[0].days) : '—', sub: a.docs[0] ? a.docs[0].id : '' }],
        chart: a.docs.length ? { title: 'Open documents by age', unit: 'documents', series: a.types, groups: a.groups } : null,
        cols: [col('id', 'Document', { kind: 'code', sub: 'what' }), col('type', 'Waiting as', { kind: 'tag' }), col('proj', 'Where'), col('since', 'Since'),
          col('age', 'Waiting', { al: 'r' }), col('band', 'Age band')],
        rows: a.docs.map((x) => ({
          id: x.id, what: x.what || '', type: [x.type, x.band === 3 ? 'stopped' : x.band === 2 ? 'attention' : 'info'], proj: x.proj || 'Central store',
          since: x.since ? D(x.since) : '—', _s_since: x.since || '', age: dW(x.days), ageTone: x.band >= 2 ? 'bad' : '', band: AN.BANDS[x.band], _s_age: x.days,
          _go: x.go, _key: x.type + x.id,
        })),
      };
    },
  },
  {
    id: 'stuck', area: 'Position', title: 'Where value is stuck',
    desc: 'Every stage where material or money is sitting still, with its value and who can move it.',
    roles: ['MGMT', 'GM'], filters: [],
    async run(req, f, sites) {
      const rs = await AN.stuck(ids(sites), scopeOpts(req, f));
      return {
        tiles: [{ label: 'Queues', value: rs.length },
          { label: 'Value sitting still', value: M(rs.filter((r) => r.owner !== 'Approvers').reduce((a, r) => a + r.v, 0)), sub: 'excluding papers waiting for a signature', money: 'cost' }],
        cols: [col('stage', 'Stage', { sub: 'by' }), col('n', 'Documents', { al: 'r' }), col('v', 'Value', { al: 'r', money: 'cost' }), col('owner', 'Who moves it')],
        rows: rs.map((r, i) => ({ stage: r.stage, by: r.by, n: r.n, v: r.v ? M(r.v) : '—', owner: r.owner, _s_v: r.v, _go: r.go, _key: i })),
        foot: 'Material is valued at store rates; unbilled work at work-order rates.',
      };
    },
  },

  /* ---------------------------------------------------------- material and PRNs */
  {
    id: 'reconcile', area: 'Material', title: 'Material reconciliation',
    desc: 'Per item: BOQ estimate, indented, reached site, issued to workers and still in hand.',
    roles: ['MGMT', 'GM', 'PM'], filters: ['project'],
    async run(req, f, sites) {
      const ps = sites.filter(live); const IN = ids(ps);
      const [est, ind, rx, used, hand] = await Promise.all([
        many(`SELECT site_id, item_id, ANY_VALUE(item_name) AS name, ANY_VALUE(item_code) AS code, ANY_VALUE(uom) AS uom, SUM(effective_est) AS est,
                     MAX(CASE WHEN ceiling_qty IS NOT NULL AND committed_qty > ceiling_qty + 0.0005 THEN 1 ELSE 0 END) AS over_n
                FROM v_boq_line_status WHERE site_id IN (?) AND boq_status = 'LOCKED' AND is_ra = 0 GROUP BY site_id, item_id`, [IN]),
        many(`SELECT i.site_id, il.item_id, SUM(il.qty) AS q FROM indent_lines il JOIN indents i ON i.id = il.indent_id
               WHERE i.status = 'APPROVED' AND i.site_id IN (?) GROUP BY i.site_id, il.item_id`, [IN]),
        many(`SELECT site_id, item_id, SUM(qty) AS q FROM stock_movements WHERE qty > 0 AND kind IN ('GRN','DC_IN') AND site_id IN (?) GROUP BY site_id, item_id`, [IN]),
        many(`SELECT site_id, item_id, consumed_qty AS q FROM v_site_consumption WHERE site_id IN (?)`, [IN]),
        many(`SELECT site_id, item_id, qty AS q, item_name AS name, item_code AS code, uom FROM v_stock_balance WHERE site_id IN (?)`, [IN]),
      ]);
      const k = (r) => `${r.site_id}:${r.item_id}`;
      const map = (rows) => new Map(rows.map((r) => [k(r), r]));
      const E = map(est); const I = map(ind); const R = map(rx); const U = map(used); const H = map(hand);
      const name = new Map(ps.map((s) => [Number(s.id), s.name]));
      const keys = [...new Set([...E.keys(), ...R.keys()])];
      const rows = keys.map((key) => {
        const e = E.get(key) || {}; const h = H.get(key) || {}; const it = e.name ? e : h;
        const [sid] = key.split(':').map(Number);
        const r = N(R.get(key)?.q); const u = Math.max(0, N(U.get(key)?.q));
        return {
          proj: name.get(sid) || '—', item: it.name || '—', code: it.code || '', est: e.name ? q(e.est, e.uom) : '—',
          ind: z(I.get(key)?.q, it.uom), indTone: Number(e.over_n) ? 'bad' : '', rx: z(r, it.uom), iss: z(u, it.uom),
          hand: q(Math.max(0, N(h.q)), it.uom), use: [pct(u, r), `${pct(u, r)}% used`], _s_use: pct(u, r), _key: key,
        };
      }).sort((a, b) => a.proj.localeCompare(b.proj) || a.item.localeCompare(b.item));
      return {
        cols: [col('proj', 'Project'), col('item', 'Item', { sub: 'code' }), col('est', 'BOQ estimate', { al: 'r' }), col('ind', 'Indented', { al: 'r' }),
          col('rx', 'Reached site', { al: 'r' }), col('iss', 'Issued', { al: 'r' }), col('hand', 'In hand', { al: 'r' }), col('use', 'Used', { kind: 'bar' })],
        rows, foot: 'Indented in red means past the BOQ estimate plus its allowance. An item with no estimate reached the site without being in the BOQ.',
      };
    },
  },
  {
    id: 'prn', area: 'PRNs', title: 'PRN register',
    desc: 'Every PRN with where it is now, how much is at site and whether it is late.',
    roles: ['MGMT', 'GM', 'PM', 'SITE', 'PROC'], filters: ['project', 'dates', 'kind'],
    kinds: [['ALL', 'All PRNs'], ['open', 'Still to receive'], ['done', 'Fully received']],
    async run(req, f, sites) {
      const t = AN.today();
      const rs = (await many(
        `SELECT i.id, i.doc_no, i.site_id, s.name AS site, i.status, i.indent_date, i.needed_by, u.name AS by_name,
                p.item_count, p.indented_qty, p.at_site_qty, p.in_transit_qty, p.to_deliver_qty, p.to_decide_qty, p.at_store_qty, p.being_bought_qty
           FROM indents i JOIN sites s ON s.id = i.site_id LEFT JOIN v_indent_pipeline p ON p.indent_id = i.id LEFT JOIN users u ON u.id = i.raised_by
          WHERE i.site_id IN (?) AND (i.status <> 'DRAFT' OR i.raised_by = ?)
          ORDER BY i.indent_date DESC, i.id DESC`, [ids(sites), req.user?.id || 0]))
        .filter((r) => inRange(r.indent_date, f))
        .map((r) => { const s = prnState(r); return { r, s, late: r.status === 'APPROVED' && s.key !== 'site' && r.needed_by && iso(r.needed_by) < t }; })
        .filter((x) => kindOk(f, x.s.key === 'site' ? 'done' : 'open'));
      return {
        tiles: [{ label: 'PRNs', value: rs.length }, { label: 'Late', value: rs.filter((x) => x.late).length, tone: 'attention' },
          { label: 'Fully at site', value: rs.filter((x) => x.s.key === 'site').length, tone: 'done' }],
        cols: [col('id', 'PRN', { kind: 'code' }), col('proj', 'Project'), col('by', 'Raised by'), col('raised', 'Raised'), col('need', 'Needed by'),
          col('lines', 'Lines', { al: 'r' }), col('st', 'Where it is', { kind: 'tag' }), col('pct', 'At site', { kind: 'bar' })],
        rows: rs.map(({ r, s, late }) => {
          const p = pct(r.at_site_qty, r.indented_qty);
          return {
            id: r.doc_no, proj: r.site, by: r.by_name || '—', raised: D(r.indent_date), _s_raised: iso(r.indent_date), need: D(r.needed_by), _s_need: iso(r.needed_by) || '',
            needTone: late ? 'bad' : '', lines: N(r.item_count) || '—', st: [s.label, s.tone], pct: [p, `${p}%`], _s_pct: p, _go: prnGo(req, r.id), _key: r.id,
          };
        }),
        foot: `Raised ${span(f)}.`,
      };
    },
  },
  {
    id: 'challans', area: 'Challans and GRNs', title: 'Delivery challan register',
    desc: 'Every challan to your sites — from the store or from another site: sent, acknowledged, short or still on the road. Each one has its slip, status report and the site’s acknowledgement slips.',
    roles: ['MGMT', 'GM', 'PM', 'SITE'], filters: ['project', 'dates'],
    async run(req, f, sites) {
      const ST = { IN_TRANSIT: ['Not received yet', 'attention'], PART_ACK: ['Part received', 'stopped'], ACKNOWLEDGED: ['Received', 'done'] };
      const rs = (await many(
        `SELECT v.dc_id, v.doc_no, v.from_name, v.to_name, v.dc_date, v.line_count, v.state,
                (SELECT CONCAT(COALESCE(u.name, '—'), '|', a.ack_date) FROM dc_acknowledgements a LEFT JOIN users u ON u.id = a.acked_by
                  WHERE a.dc_id = v.dc_id ORDER BY a.ack_date DESC, a.id DESC LIMIT 1) AS last_ack
           FROM v_dc_status v WHERE v.to_site_id IN (?) AND v.state NOT IN ('DRAFT','CANCELLED')
          ORDER BY v.dc_date DESC, v.dc_id DESC`, [ids(sites)])).filter((d) => inRange(d.dc_date, f));
      return {
        tiles: [{ label: 'Challans', value: rs.length }, { label: 'Not received yet', value: rs.filter((d) => d.state === 'IN_TRANSIT').length, tone: 'attention' },
          { label: 'Part received', value: rs.filter((d) => d.state === 'PART_ACK').length, tone: 'stopped' }],
        cols: [col('id', 'Challan', { kind: 'code' }), col('from', 'From'), col('to', 'To'), col('date', 'Sent'), col('lines', 'Lines', { al: 'r' }),
          col('st', 'State', { kind: 'tag' }), col('sign', 'Last acknowledged by')],
        rows: rs.map((d) => {
          const [who, when] = String(d.last_ack || '').split('|');
          return {
            id: d.doc_no, from: d.from_name, to: d.to_name, date: D(d.dc_date), _s_date: iso(d.dc_date), lines: N(d.line_count),
            st: ST[d.state] || [d.state, 'neutral'], sign: d.last_ack ? `${who} · ${D(when)}` : '—', _go: `/challans/${d.dc_id}`, _dc: d.dc_id, _key: d.dc_id,
          };
        }),
        foot: `Sent ${span(f)}.`,
      };
    },
  },

  /* ---------------------------------------------------------- stock */
  {
    id: 'stock', area: 'Stock', title: 'Store stock position',
    desc: 'In store, set aside for PRNs, free, on order, still needed — and what is short.',
    roles: ['MGMT', 'GM', 'PROC'], filters: [],
    async run(req, f) {
      const { storeRowsFor } = require('./procure.routes');
      const rs = (await storeRowsFor(f.branchId || null)).filter((r) => N(r.on) > 0.0005 || N(r.need) > 0.0005 || N(r.order) > 0.0005);
      const k = (key) => rs.filter((r) => r.st?.k === key).length;
      return {
        tiles: [{ label: 'Stock value', value: M(rs.reduce((a, r) => a + N(r.value), 0)), money: 'stock' }, { label: 'Items short', value: k('short'), tone: 'stopped' },
          { label: 'Covered by orders', value: k('coming') }, { label: 'Not needed now', value: k('idle') }],
        cols: [col('item', 'Item', { sub: 'code' }), col('on', 'In store', { al: 'r' }), col('aside', 'Set aside', { al: 'r' }), col('free', 'Free', { al: 'r' }),
          col('need', 'PRNs need', { al: 'r' }), col('order', 'On order', { al: 'r' }), col('after', 'After orders', { al: 'r' }), col('st', 'Status', { kind: 'tag' }),
          col('value', 'Value', { al: 'r', money: 'stock' })],
        rows: rs.map((r) => ({
          item: r.name, code: r.code, on: q(r.on, r.uom), aside: q(r.aside, r.uom), free: q(r.free, r.uom), need: q(r.need, r.uom), order: q(r.order, r.uom),
          after: `${N(r.after) > 0 ? '+' : ''}${q(r.after, r.uom)}`, afterTone: N(r.after) < 0 ? 'bad' : '', _s_after: N(r.after),
          st: r.st ? [r.st.label, r.st.tone] : ['—', 'neutral'], value: M(r.value), _s_value: N(r.value), _go: `/procure/stock/${r.itemId}`, _key: `${r.storeId}:${r.itemId}`,
        })),
        foot: 'Free = in store minus set aside. After orders = free + on order − what open PRNs still need.',
      };
    },
  },
  {
    id: 'movement', area: 'Stock', title: 'Every stock movement',
    desc: 'Everything in and out, at the store and at the sites you can see.',
    roles: ['MGMT', 'GM', 'PROC'], filters: ['place', 'dates'],
    options: {
      place: async (req, sites) => [['ALL', 'Where: everywhere you can see'], ['STORE', 'Central store']].concat(sites.map((s) => [String(s.id), s.name])),
    },
    async run(req, f, sites) {
      const where = ['(s.site_type = \'STORE\' OR s.id IN (?))']; const p = [ids(sites)];
      if (f.place === 'STORE') where.push('s.site_type = \'STORE\'');
      else if (f.place && f.place !== 'ALL') { where.push('s.id = ?'); p.push(Number(f.place)); }
      if (f.branchId) { where.push('s.branch_id = ?'); p.push(f.branchId); }
      if (f.from) { where.push('m.moved_on >= ?'); p.push(f.from); }
      if (f.to) { where.push('m.moved_on <= ?'); p.push(f.to); }
      const rs = await many(
        `SELECT m.id, m.moved_on, m.kind, m.ref_no, m.qty, s.name AS place, it.name AS item, u.code AS uom
           FROM stock_movements m JOIN sites s ON s.id = m.site_id JOIN items it ON it.id = m.item_id JOIN uoms u ON u.id = it.uom_id
          WHERE ${where.join(' AND ')} ORDER BY m.moved_on DESC, m.id DESC LIMIT 5000`, p);
      const NOTE = { GRN: 'From the supplier', DC_IN: 'Received on a challan', DC_OUT: 'Sent on a challan', ISSUE: 'Issued to a person', RETURN: 'Taken back from a person',
        ADJUST: 'Stock correction', OPENING: 'Opening stock', TRANSFER: 'Site transfer' };
      const dir = (m) => (N(m.qty) > 0 ? (m.kind === 'RETURN' ? ['Taken back', 'neutral'] : ['In', 'done']) : (m.kind === 'ISSUE' ? ['Issued', 'info'] : ['Out', 'info']));
      return {
        tiles: [{ label: 'Movements', value: rs.length, sub: rs.length >= 5000 ? 'the latest 5,000 — narrow the dates for more' : '' },
          { label: 'In', value: rs.filter((m) => N(m.qty) > 0 && m.kind !== 'RETURN').length, tone: 'done' }, { label: 'Out or issued', value: rs.filter((m) => N(m.qty) < 0).length }],
        cols: [col('date', 'Date'), col('doc', 'Document', { kind: 'code' }), col('place', 'Where'), col('dir', 'In / out', { kind: 'tag' }), col('item', 'Item'),
          col('qty', 'Qty', { al: 'r' }), col('note', 'From / to')],
        rows: rs.map((m) => ({ date: D(m.moved_on), _s_date: iso(m.moved_on), doc: m.ref_no || '—', place: m.place, dir: dir(m), item: m.item,
          qty: q(Math.abs(N(m.qty)), m.uom), _s_qty: N(m.qty), note: NOTE[m.kind] || m.kind, _key: m.id })),
        foot: `Moved ${span(f)}. Newest first.`,
      };
    },
  },
  {
    id: 'stockall', area: 'Stock', title: 'Stock everywhere',
    desc: 'What the stock is worth at every store and site you can see, and on the road: each place’s share, then every item at every place.',
    roles: ['MGMT', 'GM', 'PROC'], filters: [],
    async run(req, f, sites) { return (await stockAll(req, f, sites, { money: true })).out; },
  },
  {
    id: 'grn', area: 'Challans and GRNs', title: 'GRN register',
    desc: 'Every GRN: what each purchase order has delivered so far, at the store or straight at a site, with its value.',
    roles: ['MGMT', 'GM', 'PROC'], filters: ['dates'],
    async run(req, f, sites) {
      const inView = new Set(ids(sites));
      const gs = (await many(
        `SELECT grn_id, doc_no, po_id, po_no, supplier_name, site_id, site_name, site_type, branch_id, receipt_date, received_by_name, grn_basic
           FROM v_grn_status WHERE status = 'CONFIRMED' ORDER BY receipt_date DESC, grn_id DESC`))
        .filter((g) => (g.site_type === 'STORE' || inView.has(Number(g.site_id))) && (!f.branchId || Number(g.branch_id) === Number(f.branchId)) && inRange(g.receipt_date, f));
      const ls = gs.length ? await many(
        `SELECT gl.grn_id, gl.qty, it.name, u.code AS uom FROM goods_receipt_lines gl JOIN purchase_order_lines pl ON pl.id = gl.po_line_id
           JOIN items it ON it.id = pl.item_id JOIN uoms u ON u.id = pl.uom_id WHERE gl.grn_id IN (?) ORDER BY gl.id`, [gs.map((g) => g.grn_id)]) : [];
      return {
        tiles: [{ label: 'GRNs', value: gs.length }, { label: 'Value received', value: M(gs.reduce((a, g) => a + N(g.grn_basic), 0)), sub: 'before GST', money: 'purchase' }],
        cols: [col('doc', 'GRN', { kind: 'code' }), col('po', 'Order'), col('sup', 'Supplier'), col('place', 'Received at'), col('date', 'Date'), col('what', 'What came'),
          col('by', 'Received by'), col('value', 'Value', { al: 'r', money: 'purchase' })],
        rows: gs.map((g) => ({
          doc: g.doc_no, po: g.po_no, sup: g.supplier_name, place: g.site_name, date: D(g.receipt_date), _s_date: iso(g.receipt_date),
          what: ls.filter((l) => l.grn_id === g.grn_id).map((l) => `${q(l.qty, l.uom)} ${l.name}`).join(', '), by: g.received_by_name || '—',
          value: M(g.grn_basic), _s_value: N(g.grn_basic), _go: `/grns/${g.grn_id}`, _key: g.grn_id,
        })),
        foot: `Received ${span(f)}. Value before GST.`,
      };
    },
  },

  /* ---------------------------------------------------------- procurement */
  {
    id: 'purchase', area: 'Procurement', title: 'Purchase register',
    desc: 'Every purchase order with its value, where it delivers and how much has arrived.',
    roles: ['MGMT', 'GM', 'PROC'], filters: ['dates'],
    async run(req, f, sites) {
      const ok = AN.poScope(ids(sites), scopeOpts(req, f));
      const rs = (await many(
        `SELECT po_id, doc_no, supplier_name, po_date, expected_date, branch_id, deliver_to_id, deliver_to_name, deliver_to_type, status, ordered_qty, received_qty,
                pending_qty, po_value, overdue FROM v_po_status WHERE status <> 'CANCELLED' ORDER BY po_date DESC, po_id DESC`))
        .filter((p) => ok(p) && inRange(p.po_date, f));
      return {
        tiles: [{ label: 'Orders', value: rs.length }, { label: 'Approved value', value: M(rs.filter((p) => p.status === 'APPROVED').reduce((a, p) => a + N(p.po_value), 0)), sub: 'including GST', money: 'purchase' },
          { label: 'Waiting approval', value: rs.filter((p) => p.status === 'SUBMITTED').length }],
        cols: [col('id', 'Order', { kind: 'code' }), col('sup', 'Supplier'), col('date', 'Placed'), col('to', 'Delivers to'), col('value', 'Value incl. GST', { al: 'r', money: 'purchase' }),
          col('st', 'State', { kind: 'tag' }), col('rcv', 'Received', { kind: 'bar' })],
        rows: rs.map((p) => {
          const r = pct(p.received_qty, p.ordered_qty);
          return { id: p.doc_no, sup: p.supplier_name, date: D(p.po_date), _s_date: iso(p.po_date), to: p.deliver_to_name, value: M(p.po_value), _s_value: N(p.po_value),
            st: poState(p), rcv: [r, `${r}%`], _s_rcv: r, _go: `/purchase-orders/${p.po_id}`, _key: p.po_id };
        }),
        foot: `Placed ${span(f)}.`,
      };
    },
  },
  {
    id: 'supplier', area: 'Procurement', title: 'Supplier performance',
    desc: 'Orders, value, and how often each supplier delivered on time.',
    roles: ['MGMT', 'GM', 'PROC'], filters: [],
    async run(req, f) {
      const t = AN.today();
      const [sups, pos] = await Promise.all([
        many(`SELECT id, name FROM suppliers WHERE status = 'ACTIVE' ORDER BY name`),
        many(`SELECT v.po_id, v.supplier_id, v.supplier_name, v.branch_id, v.po_value, v.pending_qty, v.expected_date,
                     (SELECT MAX(g.receipt_date) FROM goods_receipts g WHERE g.po_id = v.po_id AND g.status = 'CONFIRMED') AS last_in
                FROM v_po_status v WHERE v.status = 'APPROVED'`),
      ]);
      const mine = pos.filter((p) => !f.branchId || Number(p.branch_id) === Number(f.branchId));
      const ids2 = new Set(sups.map((s) => Number(s.id)));
      const all = sups.concat([...new Map(mine.filter((p) => !ids2.has(Number(p.supplier_id))).map((p) => [p.supplier_id, { id: p.supplier_id, name: p.supplier_name }])).values()]);
      const rows = all.map((s) => {
        const ps = mine.filter((p) => Number(p.supplier_id) === Number(s.id));
        const full = (p) => N(p.pending_qty) <= 0.0005;
        const late = ps.filter((p) => p.expected_date && (full(p) ? p.last_in && iso(p.last_in) > iso(p.expected_date) : iso(p.expected_date) < t));
        const open = ps.filter((p) => !full(p)).length; const ot = ps.length - late.length; const v = ps.reduce((a, p) => a + N(p.po_value), 0);
        return { sup: s.name, n: ps.length, value: M(v), _s_value: v, ontime: ps.length ? [pct(ot, ps.length), `${ot} of ${ps.length} on time`] : [0, '—'],
          _s_ontime: ps.length ? pct(ot, ps.length) : -1, late: late.length || '—', lateTone: late.length ? 'bad' : '', open: open || '—', _key: s.id };
      }).sort((a, b) => b._s_value - a._s_value || a.sup.localeCompare(b.sup));
      return {
        cols: [col('sup', 'Supplier'), col('n', 'Approved orders', { al: 'r' }), col('value', 'Value', { al: 'r', money: 'purchase' }), col('ontime', 'On time', { kind: 'bar' }),
          col('late', 'Late', { al: 'r' }), col('open', 'Still open', { al: 'r' })],
        rows, foot: 'On time: received in full by the due date, or not due yet. Value including GST.',
      };
    },
  },
  {
    id: 'pending', area: 'Procurement', title: 'Orders pending and late',
    desc: 'Approved orders not fully received, and what is still to come on each.',
    roles: ['MGMT', 'GM', 'PROC', 'STORE'], filters: [],
    async run(req, f, sites) {
      const ok = AN.poScope(ids(sites), scopeOpts(req, f));
      const t = AN.today();
      const pos = (await many(
        `SELECT po_id, doc_no, supplier_name, branch_id, deliver_to_id, deliver_to_name, deliver_to_type, expected_date FROM v_po_status
          WHERE status = 'APPROVED' AND pending_qty > 0.0005 ORDER BY expected_date IS NULL, expected_date, po_id`)).filter(ok);
      const ls = pos.length ? await many(`SELECT po_id, item_name, uom, pending_qty FROM v_po_line_status WHERE po_id IN (?) AND pending_qty > 0.0005 ORDER BY po_line_id`, [pos.map((p) => p.po_id)]) : [];
      const rows = pos.map((p) => {
        const late = p.expected_date ? AN.days(p.expected_date, t) : 0;
        return { id: p.doc_no, sup: p.supplier_name, place: p.deliver_to_name, what: ls.filter((l) => l.po_id === p.po_id).map((l) => `${q(l.pending_qty, l.uom)} ${l.item_name}`).join(', '),
          due: D(p.expected_date), _s_due: iso(p.expected_date) || '', late: p.expected_date && iso(p.expected_date) < t ? dW(late) : '—', _s_late: p.expected_date && iso(p.expected_date) < t ? late : 0,
          lateTone: p.expected_date && iso(p.expected_date) < t ? 'bad' : '', _go: `/purchase-orders/${p.po_id}`, _key: p.po_id };
      });
      const lateN = rows.filter((r) => r._s_late > 0).length;
      return {
        tiles: [{ label: 'Orders still to arrive', value: rows.length }, { label: 'Late', value: lateN, tone: lateN ? 'stopped' : 'done' }],
        cols: [col('id', 'Order', { kind: 'code' }), col('sup', 'Supplier'), col('place', 'Delivers to'), col('what', 'Still to come'), col('due', 'Due'), col('late', 'Late by', { al: 'r' })],
        rows,
      };
    },
  },
  {
    // a page of its own (frontend /pending-suppliers): by item and by order, with a summary or detailed download
    id: 'supplierpending', area: 'Procurement', title: 'Pending with suppliers',
    desc: 'Every item approved orders still wait for — by item and by order, with the sites waiting — to follow up each supplier.',
    roles: ['MGMT', 'GM', 'PROC'], filters: [], page: '/pending-suppliers',
    async run(req, f, sites) {
      const ok = AN.poScope(ids(sites), scopeOpts(req, f));
      const pos = (await many(`SELECT po_id, branch_id, deliver_to_id, deliver_to_type FROM v_po_status WHERE status = 'APPROVED' AND pending_qty > 0.0005`)).filter(ok);
      return { cols: [col('id', 'Order')], rows: pos.map((p) => ({ id: p.po_id, _key: p.po_id })) };
    },
  },
  {
    id: 'spend', area: 'Procurement', title: 'Spend by project',
    desc: 'Order value bought for each project and how much of it has arrived.',
    roles: ['MGMT', 'GM', 'PROC'], filters: [],
    async run(req, f, sites) {
      const by = await many(
        `SELECT i.site_id, SUM(pli.qty * pol.rate) AS o,
                SUM(CASE WHEN pol.qty > 0 THEN ls.received_qty * (pli.qty / pol.qty) * pol.rate ELSE 0 END) AS r
           FROM po_line_indents pli JOIN purchase_order_lines pol ON pol.id = pli.po_line_id JOIN purchase_orders po ON po.id = pol.po_id
           JOIN v_po_line_status ls ON ls.po_line_id = pol.id JOIN indents i ON i.id = pli.indent_id
          WHERE po.status = 'APPROVED' AND i.site_id IN (?) GROUP BY i.site_id`, [ids(sites)]);
      const ps = sites.map((s) => ({ s, x: by.find((b) => Number(b.site_id) === Number(s.id)) })).filter((p) => p.x && N(p.x.o) > 0);
      return {
        chart: ps.length ? { title: 'Ordered and received, by project', unit: '₹ lakh', series: ['Ordered', 'Received'], groups: ps.map((p) => ({ label: p.s.name, values: [L(p.x.o), L(p.x.r)] })) } : null,
        cols: [col('proj', 'Project'), col('o', 'Ordered', { al: 'r', money: 'purchase' }), col('r', 'Received', { al: 'r', money: 'purchase' }), col('pct', 'Arrived', { kind: 'bar' })],
        rows: ps.map(({ s, x }) => ({ proj: s.name, o: M(x.o), _s_o: N(x.o), r: M(x.r), _s_r: N(x.r), pct: [pct(x.r, x.o), `${pct(x.r, x.o)}%`], _s_pct: pct(x.r, x.o), _key: s.id })),
        foot: 'Basic value, before GST. Stock top-ups for the store are not counted against any project.',
      };
    },
  },
  {
    id: 'category', area: 'Procurement', title: 'Spend by item category',
    desc: 'What has been bought so far in each category of material.',
    roles: ['MGMT', 'GM', 'PROC'], filters: [],
    async run() {
      const cs = await AN.categorySpend(); const tot = cs.reduce((a, c) => a + c.v, 0);
      return {
        tiles: [{ label: 'Bought so far', value: M(tot), sub: 'all projects and the store', money: 'purchase' },
          { label: 'Biggest category', value: cs[0] ? cs[0].cat : '—', sub: cs[0] ? `${pct(cs[0].v, tot)}% of spend` : '' }],
        chart: cs.length ? { title: 'Spend by category', unit: '₹ lakh', horizontal: true, series: ['Spend'], groups: cs.map((c) => ({ label: c.cat, values: [L(c.v)] })) } : null,
        cols: [col('cat', 'Category', { sub: 'items' }), col('n', 'Items', { al: 'r' }), col('v', 'Spend', { al: 'r', money: 'purchase' }), col('share', 'Share', { kind: 'bar' })],
        rows: cs.map((c) => ({ cat: c.cat, items: c.items.slice(0, 6).join(', ') + (c.items.length > 6 ? ` + ${c.items.length - 6} more` : ''), n: c.items.length,
          v: M(c.v), _s_v: c.v, share: [pct(c.v, tot), `${pct(c.v, tot)}%`], _key: c.cat })),
        foot: 'Everything received from suppliers, valued at store rates.',
      };
    },
  },
  {
    // 26 Nov 2026: for each item bought in the period, the dearest, the average and the cheapest
    // rate paid, against the price the system holds it at now. One item opens its every purchase.
    id: 'price', area: 'Procurement', title: 'Purchase price range',
    desc: 'For each item bought in the period: the highest, average and lowest rate paid, and its price in the system now.',
    roles: ['MGMT', 'GM', 'PROC'], filters: ['dates', 'item'],
    options: {
      item: async () => (await many(
        `SELECT DISTINCT it.id, it.code, it.name FROM purchase_order_lines pol JOIN purchase_orders po ON po.id = pol.po_id
           JOIN items it ON it.id = pol.item_id WHERE po.status = 'APPROVED' ORDER BY it.name`)).map((i) => [String(i.id), `${i.name} · ${i.code}`]),
    },
    async run(req, f) {
      const one1 = f.item && f.item !== 'ALL' ? Number(f.item) : null;
      const ls = (await many(
        `SELECT pol.item_id, it.code, it.name, u.code AS uom, po.id AS po_id, po.doc_no, po.po_date, po.branch_id, sup.name AS supplier, pol.qty, pol.rate
           FROM purchase_order_lines pol JOIN purchase_orders po ON po.id = pol.po_id
           JOIN items it ON it.id = pol.item_id JOIN uoms u ON u.id = pol.uom_id JOIN suppliers sup ON sup.id = po.supplier_id
          WHERE po.status = 'APPROVED' AND pol.rate > 0 ${one1 ? 'AND pol.item_id = ?' : ''}
          ORDER BY po.po_date DESC, pol.id DESC`, one1 ? [one1] : []))
        .filter((l) => inRange(l.po_date, f) && (!f.branchId || Number(l.branch_id) === Number(f.branchId)));
      // the price in the system now: the latest rate the item came into a store at (the central store first),
      // the same number rates.js stamps on a movement today; the item master's standard rate if it never has
      const itemIds = [...new Set(ls.map((l) => Number(l.item_id)))];
      const now = new Map();
      if (itemIds.length) {
        const ins = await many(
          `SELECT m.item_id, m.rate FROM stock_movements m JOIN sites s ON s.id = m.site_id
            WHERE s.site_type = 'STORE' AND m.qty > 0 AND m.rate > 0 AND m.item_id IN (?) ${f.branchId ? 'AND s.branch_id = ?' : ''}
            ORDER BY s.is_central DESC, m.moved_on DESC, m.id DESC`, f.branchId ? [itemIds, f.branchId] : [itemIds]);
        for (const m of ins) if (!now.has(Number(m.item_id))) now.set(Number(m.item_id), N(m.rate));
        const std = await many(`SELECT id, std_rate FROM items WHERE id IN (?)`, [itemIds]);
        for (const x of std) if (!now.has(Number(x.id)) && N(x.std_rate) > 0) now.set(Number(x.id), N(x.std_rate));
      }
      const R = (v) => (v == null ? '—' : `₹${N(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
      const vs = (cur, ref) => (cur == null || !ref ? null : Math.round(((cur - ref) / ref) * 1000) / 10);
      const vsText = (d) => (d == null ? '—' : d === 0 ? 'same' : `${d > 0 ? '+' : '−'}${Math.abs(d)}%`);

      if (one1) {
        // one item: every purchase behind the figures
        const it = ls[0];
        const cur = now.has(one1) ? now.get(one1) : null;
        const rates = ls.map((l) => N(l.rate));
        const qty = ls.reduce((a, l) => a + N(l.qty), 0);
        const avg = qty ? ls.reduce((a, l) => a + N(l.qty) * N(l.rate), 0) / qty : null;
        return {
          tiles: it ? [{ label: 'Highest', value: R(Math.max(...rates)), money: 'purchase' }, { label: 'Average', value: R(avg), sub: 'weighted by quantity', money: 'purchase' },
            { label: 'Lowest', value: R(Math.min(...rates)), money: 'purchase' }, { label: 'In the system now', value: R(cur), money: 'purchase' }] : [],
          cols: [col('date', 'Ordered on'), col('po', 'Order', { kind: 'code' }), col('sup', 'Supplier'), col('qty', 'Qty', { al: 'r' }),
            col('rate', 'Rate', { al: 'r', nosum: true, money: 'purchase' }), col('vs', 'Now vs this rate', { al: 'r', money: 'purchase' })],
          rows: ls.map((l) => {
            const d = vs(cur, N(l.rate));
            return { date: D(l.po_date, true), _s_date: iso(l.po_date), po: l.doc_no, sup: l.supplier, qty: q(l.qty, l.uom), _s_qty: N(l.qty),
              rate: R(l.rate), _s_rate: N(l.rate), vs: vsText(d), _s_vs: d ?? 0, vsTone: d > 0 ? 'bad' : d < 0 ? 'good' : '', _go: `/purchase-orders/${l.po_id}`, _key: `${l.po_id}:${l.doc_no}:${l.rate}:${l.qty}` };
          }),
          foot: it ? `${it.name} (${it.code}) bought ${span(f)}: every approved order line, rate per unit before GST.` : `Not bought ${span(f)}.`,
        };
      }

      const by = new Map();
      for (const l of ls) {
        const k = Number(l.item_id);
        const x = by.get(k) || { id: k, code: l.code, name: l.name, uom: l.uom, n: 0, qty: 0, val: 0, hi: -Infinity, lo: Infinity, last: null, sups: new Set() };
        x.n += 1; x.qty += N(l.qty); x.val += N(l.qty) * N(l.rate); x.hi = Math.max(x.hi, N(l.rate)); x.lo = Math.min(x.lo, N(l.rate)); x.sups.add(l.supplier);
        if (!x.last) x.last = { rate: N(l.rate), date: l.po_date };    // newest first
        by.set(k, x);
      }
      const items = [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
      const qs = new URLSearchParams(Object.entries({ from: f.from || '', to: f.to || '' }).filter(([, v]) => v)).toString();
      const dearer = items.filter((x) => now.has(x.id) && now.get(x.id) > x.val / x.qty + 0.005).length;
      return {
        tiles: [{ label: 'Items bought', value: items.length, sub: span(f) }, { label: 'Order lines', value: ls.length },
          { label: 'Now dearer than the average', value: dearer, sub: dearer ? 'the system price is above what was paid on average' : '', tone: dearer ? 'attention' : '' }],
        cols: [col('item', 'Item', { sub: 'code' }), col('n', 'Orders', { al: 'r' }), col('qty', 'Qty bought', { al: 'r' }),
          col('hi', 'Highest', { al: 'r', nosum: true, money: 'purchase' }), col('avg', 'Average', { al: 'r', nosum: true, money: 'purchase' }), col('lo', 'Lowest', { al: 'r', nosum: true, money: 'purchase' }),
          col('last', 'Last paid', { al: 'r', nosum: true, sub: 'lastd', money: 'purchase' }),
          col('cur', 'In the system now', { al: 'r', nosum: true, money: 'purchase' }), col('vs', 'Now vs average', { al: 'r', money: 'purchase' })],
        rows: items.map((x) => {
          const avg = x.val / x.qty; const cur = now.has(x.id) ? now.get(x.id) : null; const d = vs(cur, avg);
          return { item: x.name, code: `${x.code}${x.sups.size > 1 ? ` · ${x.sups.size} suppliers` : ''}`, n: x.n, qty: q(x.qty, x.uom), _s_qty: x.qty,
            hi: R(x.hi), _s_hi: x.hi, avg: R(avg), _s_avg: avg, lo: R(x.lo), _s_lo: x.lo,
            last: R(x.last.rate), _s_last: x.last.rate, lastd: D(x.last.date, true), cur: R(cur), _s_cur: cur ?? 0,
            vs: vsText(d), _s_vs: d ?? 0, vsTone: d > 0 ? 'bad' : d < 0 ? 'good' : '',
            _go: `/report-center/price?item=${x.id}${qs ? `&${qs}` : ''}`, _key: x.id };
        }),
        foot: `Approved purchase orders ${span(f)}. Rates per unit, before GST; the average is weighted by quantity. "In the system now" is the latest rate the item came into a store at — the price the ERP charges a movement today. Click an item for every purchase behind it.`,
      };
    },
  },
  {
    id: 'cmp', area: 'Procurement', title: 'Rate comparison history',
    desc: 'Who was chosen, whether it was the lowest landed cost, and why.',
    roles: ['MGMT', 'PROC'], filters: [],
    async run(req, f) {
      const rs = await many(
        `SELECT c.id, c.doc_no, c.status, c.decided_note, c.chosen_supplier_id, c.branch_id, cs.chosen_supplier_name, cs.best_landed_supplier_id,
                (SELECT v.landed FROM v_comparison_supplier v WHERE v.comparison_id = c.id AND v.supplier_id = c.chosen_supplier_id) AS landed,
                (SELECT GROUP_CONCAT(DISTINCT it.name ORDER BY it.name SEPARATOR ', ') FROM comparison_items ci JOIN items it ON it.id = ci.item_id WHERE ci.comparison_id = c.id) AS items,
                ac.status AS chain
           FROM comparisons c JOIN v_comparison_status cs ON cs.comparison_id = c.id
           LEFT JOIN approval_chains ac ON ac.doc_type = 'COMPARISON' AND ac.doc_id = c.id
          WHERE c.status <> 'CANCELLED' ${f.branchId ? 'AND c.branch_id = ?' : ''} ORDER BY c.id DESC`, f.branchId ? [f.branchId] : []);
      const st = (c) => (c.status === 'APPROVED' ? ['Supplier chosen', 'done'] : c.chain === 'RETURNED' ? ['Sent back', 'stopped'] : c.chain === 'PENDING' ? ['With Management', 'info']
        : c.status === 'DECIDED' ? ['Decided', 'info'] : ['Being filled in', 'neutral']);
      return {
        cols: [col('id', 'Comparison', { kind: 'code' }), col('items', 'Items'), col('chosen', 'Chosen'), col('landed', 'Landed', { al: 'r', money: 'purchase' }),
          col('low', 'Lowest?'), col('reason', 'Reason'), col('st', 'State', { kind: 'tag' })],
        rows: rs.map((c) => {
          const lowest = c.chosen_supplier_id && Number(c.chosen_supplier_id) === Number(c.best_landed_supplier_id);
          return { id: c.doc_no, items: c.items || '—', chosen: c.chosen_supplier_name || '—', landed: c.chosen_supplier_id ? M(c.landed) : '—', _s_landed: N(c.landed),
            low: c.chosen_supplier_id ? (lowest ? 'Yes' : 'No') : '—', lowTone: c.chosen_supplier_id && !lowest ? 'bad' : '', reason: c.decided_note || '—', st: st(c),
            _go: `/comparisons/${c.id}`, _key: c.id };
        }),
      };
    },
  },
  {
    id: 'unordered', area: 'Procurement', title: 'PRN lines not yet ordered',
    desc: 'Approved PRN lines still to decide or sitting in the cart, oldest need first.',
    roles: ['MGMT', 'GM', 'PROC'], filters: ['project'],
    async run(req, f, sites) {
      const t = AN.today();
      const ls = (await AN.prnFlow(ids(sites))).filter((x) => x.to_decide_qty + x.cart > 0.0005)
        .sort((a, b) => String(iso(a.needed_by) || '9999').localeCompare(String(iso(b.needed_by) || '9999')) || a.indent_id - b.indent_id);
      const paid = await require('../lib/procure').lastPaid(null, ls.map((x) => x.item_id));
      const rate = (id) => N(paid.get(Number(id))?.rate);
      const late = ls.filter((x) => x.needed_by && iso(x.needed_by) < t);
      const val = ls.reduce((a, x) => a + (x.to_decide_qty + x.cart) * rate(x.item_id), 0);
      return {
        tiles: [{ label: 'Lines waiting', value: ls.length, sub: `${ls.filter((x) => x.to_decide_qty > 0.0005).length} still to decide` },
          { label: 'Value', value: M(val), sub: 'at last paid rates', money: 'purchase' }, { label: 'Already past needed-by', value: late.length, tone: late.length ? 'stopped' : '' }],
        cols: [col('prn', 'PRN', { kind: 'code', sub: 'proj' }), col('item', 'Item'), col('need', 'Needed by'), col('td', 'To decide', { al: 'r' }), col('ct', 'In the cart', { al: 'r' }),
          col('val', 'Value', { al: 'r', money: 'purchase' })],
        rows: ls.map((x) => {
          const v = (x.to_decide_qty + x.cart) * rate(x.item_id); const isLate = x.needed_by && iso(x.needed_by) < t;
          return { prn: x.doc_no, proj: x.site, item: x.item_name, need: D(x.needed_by), _s_need: iso(x.needed_by) || '9999', needTone: isLate ? 'bad' : '',
            td: z(x.to_decide_qty, x.uom), ct: z(x.cart, x.uom), val: M(v), _s_val: v, _go: prnGo(req, x.indent_id), _key: `${x.indent_id}:${x.item_id}` };
        }),
      };
    },
  },

  /* ---------------------------------------------------------- billing */
  {
    id: 'bills', area: 'Billing', title: 'RA bill register',
    desc: 'Every RA bill: value, date and where it is.',
    roles: ['MGMT', 'GM', 'BILL'], filters: ['project'],
    async run(req, f, sites) {
      const rs = await many(
        `SELECT v.bill_id, v.doc_no, v.site_name, v.client_name, v.bill_date, v.status, v.bill_value, ac.status AS chain
           FROM v_bill_status v LEFT JOIN approval_chains ac ON ac.doc_type = 'BILL' AND ac.doc_id = v.bill_id
          WHERE v.site_id IN (?) AND v.status <> 'CANCELLED' ORDER BY v.bill_date DESC, v.bill_id DESC`, [ids(sites)]);
      const st = (b) => (b.status === 'RAISED' ? ['Raised to the client', 'done'] : b.status === 'SUBMITTED' ? ['With approval', 'info']
        : b.chain === 'RETURNED' ? ['Sent back', 'stopped'] : ['Draft', 'neutral']);
      const sum = (fn) => rs.filter(fn).reduce((a, b) => a + N(b.bill_value), 0);
      return {
        tiles: [{ label: 'Raised', value: M(sum((b) => b.status === 'RAISED')), money: 'billing' }, { label: 'With approval', value: M(sum((b) => b.status === 'SUBMITTED')), money: 'billing' },
          { label: 'Draft', value: rs.filter((b) => b.status === 'DRAFT').length }],
        cols: [col('id', 'Bill', { kind: 'code' }), col('proj', 'Project'), col('client', 'Client'), col('date', 'Date'), col('value', 'Value', { al: 'r', money: 'billing' }),
          col('st', 'State', { kind: 'tag' })],
        rows: rs.map((b) => ({ id: b.doc_no, proj: b.site_name, client: b.client_name || '—', date: D(b.bill_date), _s_date: iso(b.bill_date), value: M(b.bill_value),
          _s_value: N(b.bill_value), st: st(b), _go: `/billing/bills/${b.bill_id}`, _key: b.bill_id })),
      };
    },
  },
  {
    id: 'billable', area: 'Billing', title: 'Billable against billed',
    desc: 'For each project: what is indented and not billed yet, and what is billed.',
    roles: ['MGMT', 'GM', 'BILL'], filters: [],
    async run(req, f, sites) {
      const ps = sites.filter(live); const bl = await billing(ids(ps));
      const xs = ps.map((s) => ({ s, b: bl(s.id) }));
      const go = (id) => (roleOf(req) === 'BILL' ? `/billing/sheet/${id}` : projectGo(req, id));
      return {
        chart: xs.length ? { title: 'Billed, in a bill, and billable now', unit: '₹ lakh', series: ['Billed', 'In a bill', 'Billable now'], groups: xs.map(({ s, b }) => ({ label: s.name, values: [L(b.billed), L(b.inBill), L(b.billable)] })) } : null,
        cols: [col('name', 'Project'), col('contract', 'Contract', { al: 'r', money: 'contract' }), col('ind', 'Indented value', { al: 'r', money: 'billing' }),
          col('billed', 'Billed', { al: 'r', money: 'billing' }), col('inb', 'In a bill', { al: 'r', money: 'billing' }), col('bl', 'Billable now', { al: 'r', money: 'billing' }), col('last', 'Last bill')],
        rows: xs.map(({ s, b }) => ({ name: s.name, contract: M(b.contract), ind: M(b.ind), billed: M(b.billed), inb: M(b.inBill), bl: M(b.billable), _s_bl: b.billable,
          blTone: b.billable > 0 ? 'warn' : '', last: b.last, _go: go(s.id), _key: s.id })),
        foot: 'Billable now is the indented quantity at the contract rate, less what is billed or in a bill. A bill may go past it; such lines are flagged for the approvers.',
      };
    },
  },
  {
    id: 'wip', area: 'Billing', title: 'Used at site, not billed',
    desc: 'Material issued to workers that is not yet in any RA bill, valued at work-order rates.',
    roles: ['MGMT', 'GM', 'BILL'], filters: ['project'],
    async run(req, f, sites) {
      const ps = sites.filter(live);
      const ws = await AN.wip(ids(ps));
      const name = new Map(ps.map((s) => [Number(s.id), s.name]));
      const go = (id) => (roleOf(req) === 'BILL' ? `/billing/sheet/${id}` : projectGo(req, id));
      const tot = ws.reduce((a, w) => a + w.val, 0);
      const byP = ps.map((s) => ({ label: s.name, values: [L(ws.filter((w) => Number(w.siteId) === Number(s.id)).reduce((a, w) => a + w.val, 0))] })).filter((g) => g.values[0] > 0);
      return {
        tiles: [{ label: 'Not yet billed', value: M(tot), sub: 'at work-order rates', money: 'billing' },
          { label: 'Lines', value: ws.length, sub: plural(new Set(ws.map((w) => w.siteId)).size, 'project') }],
        chart: byP.length ? { title: 'Unbilled by project', unit: '₹ lakh', horizontal: true, series: ['Unbilled'], groups: byP } : null,
        cols: [col('proj', 'Project'), col('line', 'Work-order line', { clamp: true }), col('used', 'Used', { al: 'r' }), col('billed', 'Billed', { al: 'r' }), col('inb', 'In a bill', { al: 'r' }),
          col('q', 'Not billed', { al: 'r' }), col('val', 'Value', { al: 'r', money: 'billing' })],
        rows: ws.map((w) => ({ proj: name.get(Number(w.siteId)) || '—', line: `${w.w.ln}. ${w.w.desc}`, used: q(w.used, w.w.uom), billed: q(w.billed, w.w.uom),
          inb: z(w.inBill, w.w.uom), q: q(w.q, w.w.uom), qTone: 'warn', val: M(w.val), _s_val: w.val, _go: go(w.siteId), _key: `${w.siteId}:${w.w.woLineId}` })),
        foot: 'You can bill up to what has been indented. This list shows work already used at site that billing has not caught up with yet.',
      };
    },
  },
];


/* ------------------------------------------------------------ Charts and trends */
/**
 * The analysis page (design/prototype: screens-trends.js): Position, Cost and
 * margin, Procurement and Material. Management and GMs every tab;
 * Procurement buying and material; the Store material; the project manager
 * and the site team material at their own sites, in quantities only.
 */
const TRENDS_FOR = { MGMT: ['position', 'money', 'buying', 'material'], GM: ['position', 'money', 'buying', 'material'], PROC: ['buying', 'material'], STORE: ['material'], PM: ['material'], SITE: ['material'] };
const STOCK_MONEY = ['MGMT', 'GM', 'STORE', 'PROC'];

async function trends(req, tab, f, sites, shown) {
  const role = roleOf(req);
  const o = scopeOpts(req, f);
  if (tab === 'position') {
    const IN = ids(sites);
    const [stuck, age, spine, bl] = await Promise.all([AN.stuck(IN, o), AN.ageing(IN, o), AN.spine(IN), billing(IN)]);
    return { orderBook: sites.reduce((a, s) => a + bl(s.id).contract, 0), projects: sites.length, stuck, ageing: { types: age.types, groups: age.groups, n: age.docs.length }, spine };
  }
  if (tab === 'money') {
    const ps = sites.filter(live);
    const [mo, ws, heads] = await Promise.all([
      moneyOf(ps), AN.wip(ids(ps)),
      many(`SELECT COALESCE(category, 'Other') AS cat, SUM(cost_amount) AS v FROM v_site_expense
             WHERE status = 'APPROVED' AND cost_amount <> 0 AND site_id IN (?) GROUP BY cat ORDER BY v DESC`, [ids(ps)]),
    ]);
    const client = new Map(ps.map((s) => [Number(s.id), s.client_name]));
    return {
      total: mo.total, wip: ws.reduce((a, w) => a + w.val, 0), months: mo.months.slice(-12),
      projects: mo.projects.map((p) => ({ ...p, client: client.get(Number(p.id)) || '', go: projectGo(req, p.id) })),
      heads: heads.map((h) => ({ cat: h.cat, v: N(h.v) })),
    };
  }
  if (tab === 'buying') {
    const t = AN.today();
    const ok = AN.poScope(ids(sites), o);
    const { months } = await mgmt.months();
    const [pos, flow, cats, sups, mb] = await Promise.all([
      many(`SELECT v.po_id, v.doc_no, v.supplier_name, v.branch_id, v.deliver_to_id, v.deliver_to_name, v.deliver_to_type, v.expected_date, v.ordered_qty, v.received_qty,
                   (SELECT SUM(l.pending_qty * l.rate) FROM v_po_line_status l WHERE l.po_id = v.po_id) AS left_v
              FROM v_po_status v WHERE v.status = 'APPROVED' AND v.pending_qty > 0.0005`).then((rs) => rs.filter(ok)),
      AN.prnFlow(ids(sites)), AN.categorySpend(), AN.topSuppliers(), AN.monthlyBuying(months.slice(-6)),
    ]);
    const un = flow.filter((x) => x.to_decide_qty + x.cart > 0.0005);
    const paid = await require('../lib/procure').lastPaid(null, un.map((x) => x.item_id));
    return {
      onOrder: pos.reduce((a, p) => a + N(p.left_v), 0), open: pos.length,
      late: pos.filter((p) => p.expected_date && iso(p.expected_date) < t).length,
      unordered: { lines: un.length, value: un.reduce((a, x) => a + (x.to_decide_qty + x.cart) * N(paid.get(Number(x.item_id))?.rate), 0) },
      bought: cats.reduce((a, c) => a + c.v, 0), cats, sups: sups.filter((x) => x.v > 0), monthly: mb,
      orders: pos.sort((a, b) => String(iso(a.expected_date) || '9999').localeCompare(String(iso(b.expected_date) || '9999'))).map((p) => ({
        id: p.po_id, docNo: p.doc_no, sup: p.supplier_name, to: p.deliver_to_name, pct: pct(p.received_qty, p.ordered_qty),
        due: iso(p.expected_date), late: p.expected_date && iso(p.expected_date) < t ? AN.days(p.expected_date, t) : 0,
      })),
    };
  }
  // material
  const money = STOCK_MONEY.includes(role);
  const sa = await stockAll(req, f, sites, { money });
  const held = sa.places.filter((x) => x.n > 0);
  const inHand = sa.rows.filter((r) => r.kind !== 'road');
  const out = {
    money,
    places: held.map((x) => ({ name: x.pl.name, kind: x.pl.kind, n: x.n, v: money ? x.v : undefined })),
    table: shown(sa.out, role),
  };
  if (money) {
    const store = inHand.filter((r) => r.kind === 'store'); const site = inHand.filter((r) => r.kind === 'site');
    const big = inHand.slice().sort((a, b) => b.val - a.val).slice(0, 8);
    out.tiles = { total: sa.sv + sa.siv, store: sa.sv, storeLines: store.length, site: sa.siv, siteLines: site.length,
      sitesHeld: held.filter((x) => x.pl.kind === 'site').length, biggest: big[0] ? { v: big[0].val, item: big[0].name, where: big[0].where } : null };
    out.big = big.map((r) => ({ item: r.name, where: r.where, v: r.val }));
  } else {
    // running low: under 15% of what reached the site
    const site = inHand.filter((r) => r.kind === 'site');
    const rx = site.length ? await many(`SELECT site_id, item_id, SUM(qty) AS q FROM stock_movements WHERE qty > 0 AND kind IN ('GRN','DC_IN') AND site_id IN (?) GROUP BY site_id, item_id`, [ids(sites)]) : [];
    const R = new Map(rx.map((r) => [`${r.site_id}:${r.item_id}`, N(r.q)]));
    out.tiles = { lines: inHand.length, places: held.length,
      low: site.filter((r) => { const x = R.get(`${r.placeId}:${r.itemId}`); return x && r.q / x < 0.15; }).length };
  }
  return out;
}

module.exports = { MORE_REPORTS, TRENDS_FOR, trends, stockAll, billing, moneyOf, roleOf };
