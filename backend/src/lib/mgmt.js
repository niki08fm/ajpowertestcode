'use strict';
/**
 * What Management and the GM read (design/prototype: mgmt.js, screens-mgmt.js):
 * money month by month, every document still open (and the ones that closed),
 * how material moved through the store and was used at the sites, and each
 * project's position. Worked out from the live documents; nothing is stored.
 * Labour joins the money view in a later stage, so every margin is before labour.
 */
const { many, one } = require('../config/db');
const { scopeOf } = require('./access');

const N = (v) => Number(v) || 0;
const r2 = (n) => Math.round(N(n) * 100) / 100;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const IN = (ids) => (ids.length ? ids : [0]);
/** 5 Nov, as the screens write a date */
const dm = (d) => { const s = iso(d); return s ? `${Number(s.slice(8, 10))} ${MON[Number(s.slice(5, 7)) - 1]}` : '—'; };

/** The months shown: from the start of the financial year (or the first activity, if earlier) to this month. */
async function months() {
  const row = await one(
    `SELECT DATE_FORMAT(CURDATE(), '%Y-%m') AS now,
            LEAST(COALESCE((SELECT MIN(bill_date) FROM bills WHERE status = 'RAISED'), CURDATE()),
                  COALESCE((SELECT MIN(moved_on) FROM stock_movements WHERE kind <> 'OPENING'), CURDATE()),
                  COALESCE((SELECT MIN(spent_on) FROM site_expenses), CURDATE())) AS first`);
  const [y, m] = row.now.split('-').map(Number);
  const fy = `${m >= 4 ? y : y - 1}-04`;
  let start = iso(row.first).slice(0, 7);
  if (start > fy) start = fy;
  const out = [];
  let [cy, cm] = start.split('-').map(Number);
  while (`${cy}-${String(cm).padStart(2, '0')}` <= row.now && out.length < 36) {
    const k = `${cy}-${String(cm).padStart(2, '0')}`;
    out.push({ key: k, label: MON[cm - 1], name: `${MONTH[cm - 1]} ${cy}` });
    cm += 1; if (cm > 12) { cm = 1; cy += 1; }
  }
  return { months: out.slice(-24), fy, now: row.now };
}

/** The projects (sites) this login sees, cut to a branch and to one site when asked. */
async function sitesFor(user, { branchId, siteId } = {}) {
  const scope = user ? (await scopeOf(user)).siteIds : null;
  const rows = await many(
    `SELECT s.id, s.code, s.name, s.branch_id, br.name AS branch, s.location, s.start_date, s.target_completion,
            s.gm_user_id, gu.name AS gm, s.pm_user_id, pu.name AS pm, c.name AS client,
            wo.id AS wo_id, wo.doc_no AS wo_no, wo.client_wo_no, b.id AS boq_id, b.doc_no AS boq_no, b.status AS boq_status
       FROM sites s JOIN branches br ON br.id = s.branch_id
       LEFT JOIN users gu ON gu.id = s.gm_user_id LEFT JOIN users pu ON pu.id = s.pm_user_id
       LEFT JOIN clients c ON c.id = s.client_id
       LEFT JOIN work_orders wo ON wo.site_id = s.id
       LEFT JOIN boqs b ON b.id = (SELECT MAX(b2.id) FROM boqs b2 WHERE b2.site_id = s.id)
      WHERE s.site_type = 'SITE' AND s.status = 'ACTIVE' ${branchId ? 'AND s.branch_id = ?' : ''} ${siteId ? 'AND s.id = ?' : ''}
      ORDER BY s.name`, [branchId, siteId].filter(Boolean));
  return rows.filter((s) => !scope || scope.has(Number(s.id)));
}

/**
 * Money. Billed: RA bills raised to the client, by bill date. Material: what
 * reached each site (a GRN there, or a challan received), at the rate it was
 * stamped with. Site expenses: approved amounts, by expense date.
 */
async function money(sites, from, to, ms) {
  const ids = IN(sites.map((s) => s.id));
  const range = (col) => `${col} >= ? AND ${col} < DATE_ADD(?, INTERVAL 1 MONTH)`;
  const f = `${from}-01`; const t = `${to}-01`;
  const [bills, mat, exp] = await Promise.all([
    many(`SELECT b.site_id, DATE_FORMAT(b.bill_date, '%Y-%m') AS m, SUM(l.line_total) AS v
            FROM bills b JOIN bill_lines l ON l.bill_id = b.id
           WHERE b.status = 'RAISED' AND b.site_id IN (?) AND ${range('b.bill_date')} GROUP BY b.site_id, m`, [ids, f, t]),
    many(`SELECT site_id, DATE_FORMAT(moved_on, '%Y-%m') AS m, SUM(qty * rate) AS v
            FROM stock_movements WHERE kind IN ('GRN','DC_IN') AND qty > 0 AND site_id IN (?) AND ${range('moved_on')}
           GROUP BY site_id, m`, [ids, f, t]),
    many(`SELECT site_id, DATE_FORMAT(spent_on, '%Y-%m') AS m, COALESCE(category, 'Other') AS cat, SUM(cost_amount) AS v
            FROM v_site_expense WHERE status = 'APPROVED' AND cost_amount <> 0 AND site_id IN (?) AND ${range('spent_on')}
           GROUP BY site_id, m, cat`, [ids, f, t]),
  ]);
  const cell = () => ({ billed: 0, material: 0, expenses: 0, cats: {} });
  const keys = ms.filter((m) => m.key >= from && m.key <= to);
  const byM = Object.fromEntries(keys.map((m) => [m.key, cell()]));
  const byP = Object.fromEntries(sites.map((s) => [s.id, cell()]));
  const add = (p, m, k, v, cat) => {
    if (!byM[m] || !byP[p]) return;
    byM[m][k] += N(v); byP[p][k] += N(v);
    if (cat) { byM[m].cats[cat] = (byM[m].cats[cat] || 0) + N(v); byP[p].cats[cat] = (byP[p].cats[cat] || 0) + N(v); }
  };
  for (const r of bills) add(r.site_id, r.m, 'billed', r.v);
  for (const r of mat) add(r.site_id, r.m, 'material', r.v);
  for (const r of exp) add(r.site_id, r.m, 'expenses', r.v, r.cat);
  const fin = (x) => { x.billed = r2(x.billed); x.material = r2(x.material); x.expenses = r2(x.expenses); x.cost = r2(x.material + x.expenses); x.margin = r2(x.billed - x.cost); x.pct = x.billed ? Math.round((x.margin / x.billed) * 100) : null; return x; };
  const tot = cell();
  for (const m of keys) { const x = byM[m.key]; tot.billed += x.billed; tot.material += x.material; tot.expenses += x.expenses; for (const [c, v] of Object.entries(x.cats)) tot.cats[c] = (tot.cats[c] || 0) + v; }
  return {
    months: keys.map((m) => ({ ...fin(byM[m.key]), key: m.key, label: m.label })),
    projects: sites.map((s) => ({ ...fin(byP[s.id]), id: s.id, name: s.name })),
    total: fin(tot),
  };
}

/** The value still lying at each site today, at its latest rate. */
async function atSite(siteIds) {
  if (!siteIds.length) return {};
  const rows = await many(`SELECT site_id, SUM(GREATEST(qty, 0) * COALESCE(latest_rate, avg_rate, 0)) AS v FROM v_stock_balance WHERE site_id IN (?) GROUP BY site_id`, [siteIds]);
  return Object.fromEntries(rows.map((r) => [r.site_id, r2(r.v)]));
}

/* ------------------------------------------------------------ the tracker */
const TYPES = [['PRN', 'PRNs'], ['CMP', 'Rate comparisons'], ['PO', 'Purchase orders'], ['DC', 'Challans'], ['BILL', 'RA bills'], ['EXP', 'Expenses'], ['DMG', 'Damage and missing'], ['SR', 'Store indents'], ['TR', 'Site transfers']];
const AGE = [[0, 2, 'Up to 2 days'], [3, 7, '3 to 7 days'], [8, 14, '8 to 14 days'], [15, 99999, 'More than 2 weeks']];

/** Who a pending chain is waiting on, the way lib/approvals routes it. */
function waitingOn(c, site, mgmt) {
  if (!c) return '';
  if (c.doc_type === 'PRN' && Number(c.level) === 1 && Number(c.pm_first)) return site?.pm || site?.gm || 'Project manager';
  const gmFirst = c.doc_type !== 'COMPARISON' && Number(c.levels) !== 1;
  if (Number(c.level) === 1 && gmFirst && site?.gm) return site.gm;
  return mgmt.map((u) => u.name).join(' or ') || 'Management';
}

async function tracker(user, { branchId, siteId } = {}) {
  const sites = await sitesFor(user, { branchId, siteId });
  const scope = user ? (await scopeOf(user)).siteIds : null;
  const ids = IN(sites.map((s) => s.id));
  const siteOf = new Map(sites.map((s) => [Number(s.id), s]));
  const all = await many(`SELECT s.id, s.name, gu.name AS gm, pu.name AS pm FROM sites s LEFT JOIN users gu ON gu.id = s.gm_user_id LEFT JOIN users pu ON pu.id = s.pm_user_id`);
  const anySite = new Map(all.map((s) => [Number(s.id), s]));
  const storeOk = !scope && !siteId;          // a GM, or one site, does not see the store's own papers
  const b = branchId ? ' AND x.branch_id = ?' : '';
  const bp = branchId ? [branchId] : [];
  const [mgmt, chains, prns, cmps, pos, dcs, bills, exps, dmgs, srs, trs] = await Promise.all([
    many(`SELECT id, name FROM users WHERE department = 'Management' AND is_active = 1 ORDER BY id`),
    many(`SELECT * FROM approval_chains WHERE status IN ('PENDING','RETURNED')`),
    many(`SELECT x.id, x.doc_no, x.site_id, x.status, x.indent_date, x.needed_by, x.updated_at, ru.name AS by_name,
                 p.to_decide_qty, p.at_store_qty, p.in_transit_qty, p.to_deliver_qty, p.being_bought_qty,
                 (SELECT SUM(il.qty * it.std_rate) FROM indent_lines il JOIN items it ON it.id = il.item_id WHERE il.indent_id = x.id) AS v,
                 (SELECT MAX(a.ack_date) FROM dc_acknowledgements a JOIN delivery_challans dc ON dc.id = a.dc_id
                   JOIN delivery_challan_lines dl ON dl.dc_id = dc.id JOIN dc_line_indents dli ON dli.dc_line_id = dl.id WHERE dli.indent_id = x.id) AS last_ack
            FROM indents x JOIN v_indent_pipeline p ON p.indent_id = x.id LEFT JOIN users ru ON ru.id = x.raised_by
           WHERE x.status <> 'DRAFT' AND x.site_id IN (?)${b}`, [ids, ...bp]),
    storeOk ? many(`SELECT x.id, x.doc_no, x.status, x.created_at, x.decided_at, x.plan_json,
                           (SELECT MIN(po.doc_no) FROM purchase_orders po WHERE po.comparison_id = x.id AND po.status <> 'CANCELLED') AS po_no,
                           (SELECT v.landed FROM v_comparison_supplier v WHERE v.comparison_id = x.id AND v.supplier_id = x.chosen_supplier_id) AS v
                      FROM comparisons x WHERE x.status <> 'CANCELLED'${b}`, bp) : [],
    many(`SELECT x.id, x.doc_no, x.status, x.po_date, x.expected_date, x.deliver_to_id, d.site_type, d.name AS to_name, sp.name AS sup, v.po_value AS v,
                 v.received_qty, v.ordered_qty, v.pending_qty,
                 (SELECT MAX(g.receipt_date) FROM goods_receipts g WHERE g.po_id = x.id AND g.status = 'CONFIRMED') AS last_in
            FROM purchase_orders x JOIN v_po_status v ON v.po_id = x.id JOIN sites d ON d.id = x.deliver_to_id JOIN suppliers sp ON sp.id = x.supplier_id
           WHERE x.status <> 'CANCELLED'${b}`, bp),
    many(`SELECT x.id, x.doc_no, x.status, x.dc_date, x.dispatched_at, x.from_site_id, x.to_site_id, f.name AS from_name, t.name AS to_name,
                 (SELECT SUM(l.qty * l.rate) FROM delivery_challan_lines l WHERE l.dc_id = x.id) AS v,
                 (SELECT MAX(a.ack_date) FROM dc_acknowledgements a WHERE a.dc_id = x.id) AS last_ack
            FROM delivery_challans x JOIN sites f ON f.id = x.from_site_id JOIN sites t ON t.id = x.to_site_id
           WHERE x.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED') AND (x.to_site_id IN (?) OR x.from_site_id IN (?) OR ?)${b}`, [ids, ids, storeOk ? 1 : 0, ...bp]),
    many(`SELECT x.bill_id AS id, x.doc_no, x.ra_no, x.site_id, x.status, x.bill_date, x.created_at, x.raised_at, x.bill_value AS v
            FROM v_bill_status x WHERE x.status <> 'CANCELLED' AND x.site_id IN (?)${b}`, [ids, ...bp]),
    many(`SELECT x.expense_id AS id, x.doc_no, x.site_id, x.status, x.spent_on, x.submitted_at, x.decided_at, x.claimed_amount, x.cost_amount, x.raised_by_name
            FROM v_site_expense x WHERE x.status <> 'DRAFT' AND x.site_id IN (?)${b}`, [ids, ...bp]),
    storeOk ? many(`SELECT x.id, x.doc_no, x.status, x.level, x.reported_on, x.decided_at, s.name AS store,
                           (SELECT SUM(l.qty * COALESCE(b2.latest_rate, 0)) FROM stock_loss_lines l LEFT JOIN v_stock_balance b2 ON b2.site_id = x.store_id AND b2.item_id = l.item_id WHERE l.note_id = x.id) AS v
                      FROM stock_loss_notes x JOIN sites s ON s.id = x.store_id WHERE 1 = 1${b}`, bp) : [],
    storeOk ? many(`SELECT x.id, x.doc_no, x.status, x.raised_on, x.needed_by, x.for_whom, x.close_note,
                           (SELECT SUM(l.qty * it.std_rate) FROM store_request_lines l JOIN items it ON it.id = l.item_id WHERE l.request_id = x.id) AS v
                      FROM store_requests x WHERE 1 = 1${b}`, bp) : [],
    many(`SELECT x.tr_id AS id, x.doc_no, x.status, x.state, x.request_date, x.decided_at, x.proc_at, x.from_site_id, x.to_site_id, x.from_name, x.to_name, x.indent_id, x.days_late
            FROM v_tr_status x WHERE (x.to_site_id IN (?) OR x.from_site_id IN (?))${b}`, [ids, ids, ...bp]),
  ]);
  const chainOf = new Map(chains.filter((c) => c.status === 'PENDING').map((c) => [`${c.doc_type}:${c.doc_id}`, c]));
  const sentBack = new Set(chains.filter((c) => c.status === 'RETURNED').map((c) => `${c.doc_type}:${c.doc_id}`));
  const today = iso(new Date());
  const age = (d) => (d ? Math.max(0, Math.round((new Date(today) - new Date(iso(d))) / 864e5)) : 0);
  const rows = [];
  const push = (r) => rows.push({ ...r, since: iso(r.since), closed: iso(r.closed), age: r.open ? age(r.since) : 0, value: r2(r.value) });
  for (const x of prns) {
    const s = siteOf.get(Number(x.site_id)); const c = chainOf.get(`PRN:${x.id}`);
    const base = { type: 'PRN', id: x.doc_no, key: `PRN${x.id}`, where: s?.name, value: x.v, since: x.indent_date, go: `/indents/${x.id}` };
    if (x.status === 'APPROVED' && N(x.to_deliver_qty) <= 0.0005) { push({ ...base, open: false, closed: x.last_ack || x.needed_by, stage: 'Delivered in full', tone: 'done' }); continue; }
    const late = !!x.needed_by && iso(x.needed_by) < today;
    const st = x.status === 'SUBMITTED' ? ['Waiting for approval', 'info', waitingOn(c, anySite.get(Number(x.site_id)), mgmt)]
      : x.status === 'RETURNED' ? ['Sent back', 'stopped', x.by_name]
        : N(x.to_decide_qty) > 0.0005 ? ['With Procurement', 'attention', 'Procurement']
          : N(x.in_transit_qty) > 0.0005 ? ['On the way', 'info', `${s?.name}, to receive`]
            : N(x.at_store_qty) > 0.0005 ? ['At the store', 'info', 'Central store']
              : ['Being bought', 'info', 'Supplier'];
    push({ ...base, open: true, stage: late && x.status === 'APPROVED' ? `${st[0]} · late` : st[0], tone: late && x.status === 'APPROVED' ? 'stopped' : st[1], who: st[2], late: late && x.status === 'APPROVED',
      since: x.status === 'SUBMITTED' && c ? c.waiting_since : x.indent_date });
  }
  for (const x of cmps) {
    const c = chainOf.get(`COMPARISON:${x.id}`);
    const base = { type: 'CMP', id: x.doc_no, key: `CMP${x.id}`, where: 'Buying', value: x.v, since: x.created_at, go: `/comparisons/${x.id}` };
    if (x.po_no) { push({ ...base, open: false, closed: x.decided_at || x.created_at, stage: `Approved · ${x.po_no} placed`, tone: 'done' }); continue; }
    const back = x.status === 'DRAFT' && x.plan_json;
    push({ ...base, open: true, stage: x.status === 'DECIDED' ? 'Waiting for approval' : back ? 'Sent back to Procurement' : x.status === 'APPROVED' ? 'Approved · order to be placed' : 'Draft',
      tone: back ? 'stopped' : 'info', who: x.status === 'DECIDED' ? waitingOn(c, null, mgmt) : 'Procurement', since: c && x.status === 'DECIDED' ? c.waiting_since : x.created_at });
  }
  for (const x of pos) {
    const site = x.site_type === 'SITE';
    if (site && scope && !scope.has(Number(x.deliver_to_id))) continue;
    if (siteId && Number(x.deliver_to_id) !== Number(siteId)) continue;
    if (!site && !storeOk && !siteId) continue;
    const c = chainOf.get(`PO:${x.id}`);
    const base = { type: 'PO', id: x.doc_no, key: `PO${x.id}`, where: x.to_name, value: x.v, since: x.po_date, go: `/purchase-orders/${x.id}`, sup: x.sup };
    const full = x.status === 'APPROVED' && N(x.pending_qty) <= 0.0005;
    if (full) { push({ ...base, open: false, closed: x.last_in, stage: 'Received in full', tone: 'done' }); continue; }
    const late = x.status === 'APPROVED' && !!x.expected_date && iso(x.expected_date) < today;
    const pc = N(x.ordered_qty) ? Math.round((N(x.received_qty) / N(x.ordered_qty)) * 100) : 0;
    const stage = x.status === 'SUBMITTED' ? 'Waiting for approval' : x.status === 'RETURNED' ? 'Sent back' : x.status === 'DRAFT' ? 'Draft'
      : N(x.received_qty) <= 0.0005 ? (late ? 'Late · nothing received' : `Ordered · due ${dm(x.expected_date)}`) : `${pc}% received${late ? ' · late' : ''}`;
    push({ ...base, open: true, stage, tone: late ? 'stopped' : x.status === 'SUBMITTED' ? 'info' : 'attention',
      who: x.status === 'SUBMITTED' ? waitingOn(c, c?.site_id ? anySite.get(Number(c.site_id)) : null, mgmt) : x.status === 'APPROVED' ? `Supplier · ${x.sup}` : 'Procurement',
      late, since: x.status === 'SUBMITTED' && c ? c.waiting_since : x.po_date });
  }
  for (const x of dcs) {
    if (scope && !scope.has(Number(x.to_site_id)) && !scope.has(Number(x.from_site_id))) continue;
    if (siteId && Number(x.to_site_id) !== Number(siteId) && Number(x.from_site_id) !== Number(siteId)) continue;
    const base = { type: 'DC', id: x.doc_no, key: `DC${x.id}`, where: `${x.from_name} → ${x.to_name}`, value: x.v, since: x.dispatched_at || x.dc_date, go: `/challans/${x.id}` };
    if (x.status === 'ACKNOWLEDGED') { push({ ...base, open: false, closed: x.last_ack || x.dc_date, stage: 'Received in full', tone: 'done' }); continue; }
    const d = age(x.dispatched_at || x.dc_date);
    push({ ...base, open: true, stage: x.status === 'PART_ACK' ? 'Part received' : 'On the road', tone: x.status === 'PART_ACK' ? 'stopped' : d > 3 ? 'attention' : 'info', who: `${x.to_name}, to receive`, late: d > 3 || x.status === 'PART_ACK' });
  }
  for (const x of bills) {
    const s = siteOf.get(Number(x.site_id)); const c = chainOf.get(`BILL:${x.id}`);
    const base = { type: 'BILL', id: x.doc_no, key: `BILL${x.id}`, where: s?.name, value: x.v, since: x.bill_date || x.created_at, go: `/billing/bills/${x.id}` };
    if (x.status === 'RAISED') { push({ ...base, open: false, closed: x.raised_at || x.bill_date, stage: 'Raised to the client', tone: 'done' }); continue; }
    const back = x.status === 'DRAFT' && sentBack.has(`BILL:${x.id}`);
    push({ ...base, open: true, stage: x.status === 'SUBMITTED' ? 'Waiting for approval' : back ? 'Sent back to Billing' : 'Draft', tone: back ? 'stopped' : x.status === 'SUBMITTED' ? 'info' : 'neutral',
      who: x.status === 'SUBMITTED' ? waitingOn(c, anySite.get(Number(x.site_id)), mgmt) : 'Billing', since: c && x.status === 'SUBMITTED' ? c.waiting_since : x.created_at });
  }
  for (const x of exps) {
    const s = siteOf.get(Number(x.site_id));
    const base = { type: 'EXP', id: x.doc_no, key: `EXP${x.id}`, where: s?.name, value: x.status === 'APPROVED' ? x.cost_amount : x.claimed_amount, since: x.submitted_at || x.spent_on, go: x.status === 'SUBMITTED' ? `/approvals?open=EXPENSE:${x.id}` : `/mgmt/projects/${x.site_id}?tab=docs` };
    if (['APPROVED', 'REJECTED'].includes(x.status)) {
      push({ ...base, open: false, closed: x.decided_at || x.spent_on, stage: x.status === 'REJECTED' ? 'Refused' : N(x.cost_amount) < N(x.claimed_amount) ? 'Part approved' : 'Approved', tone: x.status === 'REJECTED' ? 'neutral' : 'done' });
      continue;
    }
    push({ ...base, open: true, stage: x.status === 'RETURNED' ? 'Sent back' : 'Waiting for approval', tone: 'info', who: x.status === 'RETURNED' ? x.raised_by_name : `GM · ${s?.gm || '—'}` });
  }
  for (const x of dmgs) {
    const base = { type: 'DMG', id: x.doc_no, key: `DMG${x.id}`, where: x.store, value: x.v, since: x.reported_on, go: `/store/losses/${x.id}` };
    if (x.status !== 'PENDING') { push({ ...base, open: false, closed: x.decided_at || x.reported_on, stage: x.status === 'APPROVED' ? 'Approved · stock adjusted' : 'Refused', tone: 'done' }); continue; }
    push({ ...base, open: true, stage: x.level === 1 ? 'With Procurement to check' : 'With Management to approve', tone: 'attention', who: x.level === 1 ? 'Procurement' : 'Management' });
  }
  // a store indent needs no approval; Management follows it here as Procurement moves it along
  const { srLines, srState } = require('./procure');
  const srLn = srs.length ? await srLines(null, srs.map((x) => x.id)) : [];
  for (const x of srs) {
    const base = { type: 'SR', id: x.doc_no, key: `SR${x.id}`, where: `Central store · ${x.for_whom}`, value: x.v, since: x.raised_on, go: '/store/requests' };
    if (x.status === 'CLOSED') { push({ ...base, open: false, closed: x.raised_on, stage: `Closed${x.close_note ? ` · ${x.close_note}` : ''}`, tone: 'done' }); continue; }
    const st = srState(x, srLn.filter((l) => l.requestId === x.id));
    if (st.k === 'done') { push({ ...base, open: false, closed: x.raised_on, stage: 'Received at the store', tone: 'done' }); continue; }
    const store = st.k === 'ordered' || st.k === 'part';
    push({ ...base, open: true, stage: st.label, tone: store ? 'info' : 'attention', who: store ? 'Supplier · then the store receives' : 'Procurement', late: !!x.needed_by && iso(x.needed_by) < today });
  }
  for (const x of trs) {
    if (siteId && Number(x.to_site_id) !== Number(siteId) && Number(x.from_site_id) !== Number(siteId)) continue;
    const base = { type: 'TR', id: x.doc_no, key: `TR${x.id}`, where: `${x.from_name} → ${x.to_name}`, value: 0, since: x.request_date,
      go: x.indent_id ? `/indents/${x.indent_id}` : `/site/transfers/${x.id}` };
    if (['REJECTED', 'DECLINED', 'CANCELLED', 'COMPLETE'].includes(x.state)) {
      push({ ...base, open: false, closed: x.decided_at || x.proc_at || x.request_date, tone: 'done',
        stage: { COMPLETE: 'Received there', DECLINED: 'Rejected by Procurement', CANCELLED: 'Cancelled' }[x.state] || 'Rejected' });
      continue;
    }
    push({ ...base, open: true, stage: { APPROVAL: 'With Procurement for approval', AWAITING: 'Waiting for the site to answer', TO_SEND: 'Accepted · to dispatch', PART_SENT: 'Part sent', IN_TRANSIT: 'On the road' }[x.state] || x.state,
      tone: x.state === 'AWAITING' || x.state === 'APPROVAL' ? 'attention' : 'info',
      who: x.state === 'APPROVAL' ? 'Procurement' : x.status === 'SUBMITTED' || x.state === 'TO_SEND' || x.state === 'PART_SENT' ? x.from_name : x.to_name, late: N(x.days_late) > 0 });
  }
  const tn = Object.fromEntries(TYPES);
  for (const r of rows) r.typeName = tn[r.type];
  return rows;
}

/* ------------------------------------------------------------ material */
async function material(sites, from, to, ms, { store = true } = {}) {
  const ids = IN(sites.map((s) => s.id));
  const f = `${from}-01`; const t = `${to}-01`;
  const keys = ms.filter((m) => m.key >= from && m.key <= to);
  const [stores, siteMoves, storeMoves, hand, storeNow, storeLater] = await Promise.all([
    many(`SELECT id FROM sites WHERE site_type = 'STORE'`),
    many(`SELECT site_id, DATE_FORMAT(moved_on, '%Y-%m') AS m, kind, item_id, SUM(qty) AS q, SUM(qty * rate) AS v
            FROM stock_movements WHERE site_id IN (?) AND moved_on >= ? AND moved_on < DATE_ADD(?, INTERVAL 1 MONTH)
           GROUP BY site_id, m, kind, item_id`, [ids, f, t]),
    store ? many(`SELECT DATE_FORMAT(m.moved_on, '%Y-%m') AS m, m.kind, SUM(m.qty * m.rate) AS v
                    FROM stock_movements m JOIN sites s ON s.id = m.site_id
                   WHERE s.site_type = 'STORE' AND m.moved_on >= ? AND m.moved_on < DATE_ADD(?, INTERVAL 1 MONTH) GROUP BY m, m.kind`, [f, t]) : [],
    many(`SELECT site_id, SUM(GREATEST(qty, 0) * COALESCE(latest_rate, avg_rate, 0)) AS v FROM v_stock_balance WHERE site_id IN (?) GROUP BY site_id`, [ids]),
    store ? one(`SELECT COALESCE(SUM(b.qty * COALESCE(b.latest_rate, b.avg_rate, 0)), 0) AS v FROM v_stock_balance b JOIN sites s ON s.id = b.site_id WHERE s.site_type = 'STORE'`) : null,
    store ? one(`SELECT COALESCE(SUM(m.qty * m.rate), 0) AS v FROM stock_movements m JOIN sites s ON s.id = m.site_id WHERE s.site_type = 'STORE' AND m.moved_on >= DATE_ADD(?, INTERVAL 1 MONTH)`, [t]) : null,
  ]);
  void stores;
  const byM = Object.fromEntries(keys.map((m) => [m.key, { recv: 0, sent: 0, used: 0 }]));
  const st = { inV: 0, outV: 0, lossV: 0 };
  for (const r of storeMoves) {
    const v = N(r.v);
    if (r.kind === 'GRN' || r.kind === 'DC_IN') { st.inV += v; if (byM[r.m]) byM[r.m].recv += v; }
    else if (r.kind === 'DC_OUT') { st.outV -= v; if (byM[r.m]) byM[r.m].sent -= v; }
    else if (r.kind === 'ADJUST' && v < 0) st.lossV -= v;
  }
  const sm = Object.fromEntries(sites.map((s) => [s.id, { id: s.id, name: s.name, recv: 0, used: 0, out: 0, hand: 0 }]));
  const items = {};
  for (const r of siteMoves) {
    const s = sm[r.site_id]; if (!s) continue;
    const v = N(r.v);
    if (r.kind === 'GRN' || r.kind === 'DC_IN') s.recv += v;
    else if (r.kind === 'ISSUE') { s.used -= v; if (byM[r.m]) byM[r.m].used -= v; items[r.item_id] = (items[r.item_id] || { q: 0, v: 0 }); items[r.item_id].q -= N(r.q); items[r.item_id].v -= v; }
    else if (r.kind === 'RETURN') { s.used -= v; if (byM[r.m]) byM[r.m].used -= v; items[r.item_id] = (items[r.item_id] || { q: 0, v: 0 }); items[r.item_id].q -= N(r.q); items[r.item_id].v -= v; }
    else if (r.kind === 'DC_OUT') s.out -= v;
  }
  for (const h of hand) if (sm[h.site_id]) sm[h.site_id].hand = N(h.v);
  let storeOut = null;
  if (store) {
    const close = N(storeNow?.v) - N(storeLater?.v);
    storeOut = { inV: r2(st.inV), outV: r2(st.outV), lossV: r2(st.lossV), close: r2(close), open: r2(close - (st.inV - st.outV - st.lossV)) };
  }
  const ids2 = Object.keys(items).map(Number);
  const meta = ids2.length ? await many(`SELECT it.id, it.code, it.name, u.code AS uom FROM items it JOIN uoms u ON u.id = it.uom_id WHERE it.id IN (?)`, [ids2]) : [];
  const sl = Object.values(sm).map((s) => ({ ...s, recv: r2(s.recv), used: r2(s.used), out: r2(s.out), hand: r2(s.hand) }));
  const sum = (k) => r2(sl.reduce((a, s) => a + s[k], 0));
  return {
    months: keys.map((m) => ({ key: m.key, label: m.label, recv: r2(byM[m.key].recv), sent: r2(byM[m.key].sent), used: r2(byM[m.key].used) })),
    store: storeOut, sites: sl, used: sum('used'), recv: sum('recv'), hand: sum('hand'),
    topItems: Object.entries(items).filter(([, x]) => x.q > 0.0005).map(([id, x]) => { const m = meta.find((z) => z.id === Number(id)) || {}; return { itemId: Number(id), code: m.code, name: m.name, uom: m.uom, q: x.q, v: r2(x.v) }; })
      .sort((a, b) => b.v - a.v),
  };
}

/* ------------------------------------------------------------ each project's position */
const STAGE_OF = (s) => (!s.wo_id ? 'noWo' : !s.boq_status ? 'noBoq' : s.boq_status === 'LOCKED' ? 'live' : s.boq_status === 'SUBMITTED' ? 'boqAppr' : 'boqDraft');
const STAGE = { noWo: 'Site created · no work order', returned: 'BOQ sent back', noBoq: 'Work order in · no BOQ', boqDraft: 'BOQ being prepared', boqAppr: 'BOQ with approval', live: 'Material moving', amend: 'BOQ amendment due' };
const LATE_KINDS = ['PRN_LATE', 'PRN_NOT_ORDERED', 'PO_LATE', 'NOT_SIGNED'];
const HEALTH = { late: ['Delayed', 'stopped'], risk: ['At risk', 'attention'], ok: ['On track', 'done'], setup: ['Setting up', 'neutral'] };
const healthOf = (live, al) => {
  const k = !live ? 'setup' : al.some((a) => LATE_KINDS.includes(a.kind)) ? 'late' : al.length ? 'risk' : 'ok';
  return { key: k, label: HEALTH[k][0], tone: HEALTH[k][1] };
};

async function projects(req, { branchId, siteId, flow = false } = {}) {
  const user = req.user;
  const sites = await sitesFor(user, { branchId, siteId });
  const ids = IN(sites.map((s) => s.id));
  const [lines, open, chains, over, cost, alerts, woLines] = await Promise.all([
    many(`SELECT site_id, SUM(contract_value) AS contract, SUM(indented_qty * rate) AS ind, SUM(billed_value) AS billed
            FROM v_billing_line WHERE site_id IN (?) GROUP BY site_id`, [ids]),
    many(`SELECT site_id, SUM(bill_value) AS v FROM v_bill_status WHERE status IN ('DRAFT','SUBMITTED') AND site_id IN (?) GROUP BY site_id`, [ids]),
    many(`SELECT doc_id, status FROM approval_chains WHERE doc_type = 'BOQ'`),
    many(`SELECT site_id, COUNT(*) AS n FROM v_boq_line_status WHERE boq_status = 'LOCKED' AND over_qty > 0.0005 AND site_id IN (?) GROUP BY site_id`, [ids]),
    many(`SELECT site_id, SUM(v) AS v FROM (
            SELECT site_id, SUM(qty * rate) AS v FROM stock_movements WHERE kind IN ('GRN','DC_IN') AND qty > 0 AND site_id IN (?) GROUP BY site_id
            UNION ALL SELECT site_id, SUM(cost_amount) AS v FROM v_site_expense WHERE status = 'APPROVED' AND site_id IN (?) GROUP BY site_id) z GROUP BY site_id`, [ids, ids]),
    user ? require('../modules/alerts.routes').alertsFor(req).catch(() => []) : [],
    many(`SELECT site_id, COUNT(*) AS n FROM v_billing_line WHERE site_id IN (?) GROUP BY site_id`, [ids]),
  ]);
  const at = (rows, id) => rows.find((r) => Number(r.site_id) === Number(id)) || {};
  const chainOf = new Map(chains.map((c) => [Number(c.doc_id), c.status]));
  const { siteFlow } = require('../modules/progress.routes');
  const out = [];
  for (const s of sites) {
    const l = at(lines, s.id); const ob = N(at(open, s.id).v);
    let stage = STAGE_OF(s);
    if (stage === 'boqDraft' && chainOf.get(Number(s.boq_id)) === 'RETURNED') stage = 'returned';
    const overLines = N(at(over, s.id).n);
    if (stage === 'live' && overLines) stage = 'amend';
    const live = stage === 'live' || stage === 'amend';
    const contract = r2(l.contract); const billed = r2(l.billed); const indVal = r2(l.ind);
    let siteVal = 0; let rows = [];
    if (live) {
      rows = (await siteFlow(s.id)).rows;
      siteVal = rows.reduce((a, r) => a + r.rx * r.rate, 0);
    }
    const al = alerts.filter((a) => (a.siteIds || []).includes(Number(s.id)));
    const c = live ? r2(at(cost, s.id).v) : 0;
    out.push({
      id: s.id, name: s.name, code: s.code, client: s.client, gm: s.gm, pm: s.pm, gmId: s.gm_user_id, pmId: s.pm_user_id,
      branchId: s.branch_id, branch: s.branch, location: s.location,
      start: iso(s.start_date), finish: iso(s.target_completion), woNo: s.client_wo_no || s.wo_no, ourWo: s.wo_no, woLines: N(at(woLines, s.id).n),
      boqId: s.boq_id, boqNo: s.boq_no, boqStatus: s.boq_status,
      stage, stageLabel: STAGE[stage], live, overLines, contract, billed, indVal, inBill: r2(ob), billable: r2(Math.max(0, indVal - billed - ob)),
      siteVal: r2(siteVal), indPct: contract ? Math.round((indVal / contract) * 100) : 0, sitePct: contract ? Math.round((siteVal / contract) * 100) : 0,
      cost: c, margin: live ? r2(billed - c) : 0,
      health: healthOf(live, al), issues: al.length, alerts: al,
      flow: flow ? rows : undefined,
    });
  }
  return out;
}

module.exports = { N, r2, iso, months, sitesFor, money, atSite, tracker, TYPES, AGE, material, projects, STAGE, healthOf, waitingOn };
