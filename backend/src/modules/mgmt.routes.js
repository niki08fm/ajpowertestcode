'use strict';
/**
 * What Management and the GM read (design/prototype: screens-mgmt.js,
 * SCR.Projects, SCR.Project, SCR.Depts):
 *
 *   GET /mgmt/months                the months the money views offer
 *   GET /mgmt/fin?month=&siteId=    one month's P&L, the month before,
 *                                   the year to date and every month
 *   GET /mgmt/money?from=&to=       billed, material and expenses over a
 *                                   period, month by month and site by site
 *   GET /mgmt/tracker               every document still open, and the
 *                                   ones that have closed
 *   GET /mgmt/material?from=&to=&place=   the store and use at the sites
 *   GET /mgmt/projects              each project's position and health
 *   GET /mgmt/projects/:id          one project: PRNs, deliveries, bills,
 *                                   the BOQ against what moved, documents
 *   GET /mgmt/depts                 the five department cards
 *
 * A GM sees only the projects they are GM of; Management sees them all.
 * Everything is worked out from the live documents and nothing is stored.
 */
const router = require('express').Router();
const { z } = require('zod');
const { many, one } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { forbidden, notFound } = require('../lib/errors');
const mg = require('../lib/mgmt');

const { N, r2, iso } = mg;
const OVER = ['Management', 'General Manager'];
const MONTH = z.string().regex(/^\d{4}-\d{2}$/);
const ID = z.coerce.number().int().positive();

router.use((req, _res, next) => {
  if (req.user && !OVER.includes(req.user.department)) return next(forbidden('Management and the GM read this'));
  return next();
});

const branchOf = (q) => (q.branchId ? Number(q.branchId) : undefined);

router.get('/months', validate(z.object({ branchId: ID.optional() }), 'query'), wrap(async (req, res) => {
  const sites = await mg.sitesFor(req.user, { branchId: branchOf(req.query) });
  res.json({ ...(await mg.months()), sites: sites.map((s) => ({ id: s.id, name: s.name, branchId: s.branch_id })) });
}));

router.get('/fin', validate(z.object({ month: MONTH.optional(), siteId: ID.optional(), branchId: ID.optional() }), 'query'),
  wrap(async (req, res) => {
    const { months, fy, now } = await mg.months();
    const m = req.query.month && months.some((x) => x.key === req.query.month) ? req.query.month : now;
    const i = months.findIndex((x) => x.key === m);
    const pm = i > 0 ? months[i - 1].key : null;
    const sites = await mg.sitesFor(req.user, { branchId: branchOf(req.query), siteId: req.query.siteId });
    const [cur, prev, ytd, all] = await Promise.all([
      mg.money(sites, m, m, months),
      pm ? mg.money(sites, pm, pm, months) : null,
      mg.money(sites, fy > m ? m : fy, m, months),
      mg.money(sites, months[0].key, now, months),
    ]);
    res.json({ months, fy, now, month: m, prevMonth: pm, cur, prev, ytd, all, sites: sites.map((s) => ({ id: s.id, name: s.name })) });
  }));

router.get('/money', validate(z.object({ from: MONTH, to: MONTH, siteId: ID.optional(), branchId: ID.optional() }), 'query'),
  wrap(async (req, res) => {
    const { months, now } = await mg.months();
    const sites = await mg.sitesFor(req.user, { branchId: branchOf(req.query), siteId: req.query.siteId });
    const out = await mg.money(sites, req.query.from, req.query.to, months);
    // the memo line: what still lies at each site today, inside the cost already
    out.atSite = req.query.to >= now ? await mg.atSite(sites.map((s) => s.id)) : null;
    res.json({ months, now, ...out, sites: sites.map((s) => ({ id: s.id, name: s.name })) });
  }));

router.get('/tracker', validate(z.object({ siteId: ID.optional(), branchId: ID.optional() }), 'query'),
  wrap(async (req, res) => {
    const rows = await mg.tracker(req.user, { branchId: branchOf(req.query), siteId: req.query.siteId });
    res.json({ types: mg.TYPES, age: mg.AGE, rows });
  }));

router.get('/material', validate(z.object({ from: MONTH.optional(), to: MONTH.optional(), place: z.string().optional(), branchId: ID.optional() }), 'query'),
  wrap(async (req, res) => {
    const { months, now } = await mg.months();
    const from = req.query.from || months[0].key; const to = req.query.to || now;
    const place = req.query.place || 'ALL';
    const storeOnly = place === 'STORE';
    const siteId = !storeOnly && place !== 'ALL' ? Number(place) : undefined;
    const scope = req.user ? await require('../lib/access').scopeOf(req.user) : { siteIds: null };
    const sites = storeOnly ? [] : await mg.sitesFor(req.user, { branchId: branchOf(req.query), siteId });
    // a GM does not read the central store's own books; one site has none
    const store = (place === 'ALL' || storeOnly) && !scope.siteIds;
    const [mt, allM] = await Promise.all([
      mg.material(sites, from, to, months, { store }),
      mg.material(sites, months[0].key, now, months, { store }),
    ]);
    res.json({ months, now, from, to, place, ...mt, allMonths: allM.months });
  }));

router.get('/projects', validate(z.object({ branchId: ID.optional() }), 'query'), wrap(async (req, res) => {
  const rows = await mg.projects(req, { branchId: branchOf(req.query) });
  res.json({ rows });
}));

/** One project, everything the Project page shows. */
router.get('/projects/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const [p] = await mg.projects(req, { siteId: id, flow: true });
  if (!p) throw notFound('No such project, or it is not one of yours');
  const today = iso(new Date());
  const { prnRows } = require('./sitedesk.routes');
  const { months } = await mg.months();
  const [prns, dcs, dcLines, pos, poLines, got, grns, bills, orders, exps, boq, woFacts, money] = await Promise.all([
    prnRows({ query: { siteId: id }, access: req.access, user: req.user }, today),
    many(`SELECT dc.id, dc.doc_no, dc.status, dc.dc_date, dc.dispatched_at, f.name AS from_name
            FROM delivery_challans dc JOIN sites f ON f.id = dc.from_site_id
           WHERE dc.to_site_id = ? AND dc.status IN ('DISPATCHED','PART_ACK') ORDER BY dc.dispatched_at`, [id]),
    many(`SELECT l.dc_id, l.item_name AS name, l.uom, l.in_transit_qty AS qty, l.sent_qty
            FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id WHERE dc.to_site_id = ?`, [id]),
    many(`SELECT po.id, po.doc_no, po.expected_date, sp.name AS sup
            FROM purchase_orders po JOIN suppliers sp ON sp.id = po.supplier_id JOIN v_po_status v ON v.po_id = po.id
           WHERE po.deliver_to_id = ? AND po.status = 'APPROVED' AND v.pending_qty > 0.0005 ORDER BY po.expected_date`, [id]),
    many(`SELECT l.po_id, l.item_name AS name, l.uom, l.pending_qty AS qty FROM v_po_line_status l
            JOIN purchase_orders po ON po.id = l.po_id WHERE po.deliver_to_id = ? AND l.pending_qty > 0.0005`, [id]),
    many(`SELECT dc.id, dc.doc_no, dc.dc_date, f.name AS from_name, (SELECT MAX(a.ack_date) FROM dc_acknowledgements a WHERE a.dc_id = dc.id) AS ack
            FROM delivery_challans dc JOIN sites f ON f.id = dc.from_site_id WHERE dc.to_site_id = ? AND dc.status = 'ACKNOWLEDGED'`, [id]),
    many(`SELECT g.id, g.doc_no, g.receipt_date, po.id AS po_id, po.doc_no AS po_no, sp.name AS sup,
                 (SELECT GROUP_CONCAT(CONCAT(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(gl.qty, 3))), ' ', u.code, ' ', it.name) SEPARATOR '|')
                    FROM goods_receipt_lines gl JOIN purchase_order_lines pl ON pl.id = gl.po_line_id JOIN items it ON it.id = pl.item_id JOIN uoms u ON u.id = it.uom_id
                   WHERE gl.grn_id = g.id) AS what
            FROM goods_receipts g JOIN purchase_orders po ON po.id = g.po_id JOIN suppliers sp ON sp.id = po.supplier_id
           WHERE g.received_at = ? AND g.status = 'CONFIRMED'`, [id]),
    many(`SELECT v.bill_id AS id, v.doc_no, v.ra_no, v.status, v.bill_date, v.created_at, v.bill_value AS value, ac.status AS chain
            FROM v_bill_status v LEFT JOIN approval_chains ac ON ac.doc_type = 'BILL' AND ac.doc_id = v.bill_id
           WHERE v.site_id = ? AND v.status <> 'CANCELLED' ORDER BY v.ra_no DESC`, [id]),
    many(`SELECT DISTINCT v.po_id AS id, v.doc_no, v.supplier_name AS sup, v.deliver_to_name AS to_name, v.status, v.stage, v.overdue
            FROM v_po_status v
           WHERE v.status <> 'CANCELLED' AND (v.deliver_to_id = ? OR v.po_id IN (
                 SELECT pl.po_id FROM po_line_indents pli JOIN purchase_order_lines pl ON pl.id = pli.po_line_id
                   JOIN indents i ON i.id = pli.indent_id WHERE i.site_id = ?))
           ORDER BY v.po_id DESC`, [id, id]),
    many(`SELECT expense_id AS id, doc_no, category, description, claimed_amount, approved_amount, status, outcome
            FROM v_site_expense WHERE site_id = ? AND status <> 'DRAFT' ORDER BY spent_on DESC`, [id]),
    p.boqId ? one(`SELECT b.id, b.doc_no, b.status, b.over_allow, b.over_pct, cu.name AS by_name,
                          (SELECT COUNT(*) FROM boq_amendments a WHERE a.boq_id = b.id) AS amends,
                          u1.name AS l1, ac.level1_at AS l1_at, u2.name AS l2, ac.level2_at AS l2_at, ac.status AS chain
                     FROM boqs b LEFT JOIN users cu ON cu.id = b.created_by
                     LEFT JOIN approval_chains ac ON ac.doc_type = 'BOQ' AND ac.doc_id = b.id
                     LEFT JOIN users u1 ON u1.id = ac.level1_by LEFT JOIN users u2 ON u2.id = ac.level2_by
                    WHERE b.id = ?`, [p.boqId]) : null,
    one(`SELECT COUNT(*) AS n, SUM(COALESCE(bwl.var_qty, 0) <> 0) AS amended
           FROM work_order_lines wol JOIN work_orders wo ON wo.id = wol.work_order_id
           LEFT JOIN boq_wo_lines bwl ON bwl.wo_line_id = wol.id WHERE wo.site_id = ?`, [id]),
    p.live ? mg.money(await mg.sitesFor(req.user, { siteId: id }), months[0].key, months[months.length - 1].key, months) : null,
  ]);
  const Q = (v) => (Math.round(N(v) * 1000) / 1000).toLocaleString('en-IN');
  const itemsText = (ls) => ls.slice(0, 2).map((l) => `${Q(l.qty)} ${l.uom} ${l.name}`).join(', ') + (ls.length > 2 ? ` + ${ls.length - 2} more` : '');
  const daysTo = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 864e5);
  const coming = dcs.map((d) => {
    const ls = dcLines.filter((l) => l.dc_id === d.id && N(l.qty) > 0.0005);
    const sent = iso(d.dispatched_at || d.dc_date);
    return { key: `DC${d.id}`, id: d.doc_no, kind: `Challan from ${d.from_name}`, from: d.from_name, when: `sent ${sent}`, s: sent, what: itemsText(ls),
      st: d.status === 'PART_ACK' ? ['Part received', 'stopped'] : daysTo(sent, today) > 1 ? [`On the road · ${daysTo(sent, today)} days`, 'attention'] : ['On the road', 'info'], go: `/challans/${d.id}` };
  }).concat(pos.map((o) => {
    const ls = poLines.filter((l) => l.po_id === o.id);
    const due = iso(o.expected_date); const late = !!due && due < today;
    return { key: `PO${o.id}`, id: o.doc_no, kind: 'Order · straight from the supplier', from: o.sup, when: `due ${due || '—'}`, s: due || '9999', what: itemsText(ls),
      st: late ? [`${daysTo(due, today)} days late`, 'stopped'] : ['Due from the supplier', 'info'], go: `/purchase-orders/${o.id}` };
  })).sort((a, b) => (a.s < b.s ? -1 : 1));
  const received = got.map((d) => {
    const ls = dcLines.filter((l) => l.dc_id === d.id).map((l) => ({ ...l, qty: l.sent_qty }));
    return { key: `DC${d.id}`, id: d.doc_no, kind: 'Challan', from: d.from_name, when: d.ack ? `received ${iso(d.ack)}` : `sent ${iso(d.dc_date)}`, s: iso(d.ack || d.dc_date), what: itemsText(ls), st: ['Received in full', 'done'], go: `/challans/${d.id}` };
  }).concat(grns.map((g) => {
    const ls = String(g.what || '').split('|').filter(Boolean);
    return { key: `GRN${g.id}`, id: g.doc_no, kind: `GRN against ${g.po_no}`, from: g.sup, when: `received ${iso(g.receipt_date)}`, s: iso(g.receipt_date),
      what: ls.slice(0, 2).join(', ') + (ls.length > 2 ? ` + ${ls.length - 2} more` : ''), st: ['Received', 'done'], go: `/purchase-orders/${g.po_id}` };
  })).sort((a, b) => (a.s < b.s ? 1 : -1));
  const editable = !p.boqStatus || p.boqStatus === 'DRAFT';
  res.json({
    project: { ...p, flow: undefined },
    flow: (p.flow || []).map(({ rate, ...r }) => r),
    prns: prns.filter((r) => r.status !== 'DRAFT'),
    coming, received,
    bills: bills.map((b) => ({ id: b.id, docNo: b.doc_no, ra: b.ra_no, date: iso(b.bill_date || b.created_at), value: r2(b.value),
      status: b.status === 'DRAFT' && b.chain === 'RETURNED' ? 'RETURNED' : b.status })),
    orders: orders.map((o) => ({ id: o.id, docNo: o.doc_no, sup: o.sup, to: o.to_name, status: o.status, stage: o.stage, overdue: !!Number(o.overdue) })),
    expenses: exps.map((e) => ({ id: e.id, docNo: e.doc_no, what: `${e.category} · ${e.description}`, amount: N(e.claimed_amount), approved: e.approved_amount == null ? null : N(e.approved_amount), status: e.status, outcome: e.outcome })),
    boq: boq ? { id: boq.id, no: boq.doc_no, status: boq.status, chain: boq.chain, by: boq.by_name, l1: boq.l1 ? `${boq.l1} · ${iso(boq.l1_at)}` : null, l2: boq.l2 ? `${boq.l2} · ${iso(boq.l2_at)}` : null,
      overAllow: !!boq.over_allow, overPct: N(boq.over_pct), amends: N(boq.amends) } : null,
    wo: { lines: N(woFacts?.n), amended: N(woFacts?.amended), editable },
    money: money ? money.total : null,
  });
}));

/** The five department cards (design/prototype: SCR.DeptCards). */
router.get('/depts', validate(z.object({ branchId: ID.optional() }), 'query'), wrap(async (req, res) => {
  const ps = await mg.projects(req, { branchId: branchOf(req.query) });
  const ids = ps.length ? ps.map((p) => p.id) : [0];
  const scope = req.access?.siteIds || null;
  const [prn, dcs, ready, due, decide, poWait] = await Promise.all([
    one(`SELECT SUM(status = 'SUBMITTED') AS waiting, SUM(status = 'RETURNED') AS back FROM indents WHERE kind = 'DEMAND' AND site_id IN (?)`, [ids]),
    one(`SELECT SUM(status IN ('DISPATCHED','PART_ACK')) AS to_sign, SUM(status = 'PART_ACK') AS short FROM delivery_challans WHERE to_site_id IN (?)`, [ids]),
    one(`SELECT COUNT(*) AS n FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id WHERE i.status = 'APPROVED' AND f.ready_qty > 0.0005 AND i.site_id IN (?)`, [ids]),
    one(`SELECT COUNT(*) AS n, SUM(v.overdue) AS late FROM v_po_status v WHERE v.status = 'APPROVED' AND v.pending_qty > 0.0005
           ${scope ? 'AND v.deliver_to_id IN (?)' : ''}`, scope ? [ids] : []),
    one(`SELECT COUNT(*) AS n FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id WHERE i.status = 'APPROVED' AND f.to_decide_qty > 0.0005 AND i.site_id IN (?)`, [ids]),
    one(`SELECT COUNT(*) AS n FROM purchase_orders WHERE status = 'SUBMITTED' ${scope ? 'AND deliver_to_id IN (?)' : ''}`, scope ? [ids] : []),
  ]);
  let short = 0;
  try {
    const { stockRows } = require('./storeops.routes');
    const store = await one(`SELECT * FROM sites WHERE site_type = 'STORE' ORDER BY is_central DESC, id LIMIT 1`);
    if (store) short = (await stockRows(store)).filter((r) => r.st?.k === 'short' || N(r.short) > 0.0005).length;
  } catch { short = 0; }
  const st = (k) => ps.filter((p) => p.stage === k).length;
  const al = ps.flatMap((p) => p.alerts);
  const OWNER = { NOT_SIGNED: 'SITE', SHORT_DELIVERY: 'STORE', PRN_LATE: 'PROC', PRN_NOT_ORDERED: 'PROC', PO_LATE: 'PROC' };
  const seen = new Set();
  const own = (k) => al.filter((a) => { const key = `${k}:${a.key}`; if (OWNER[a.kind] !== k || seen.has(key)) return false; seen.add(key); return true; });
  const tone = (list, extra = 0) => (list.some((a) => a.tone === 'stopped') ? ['Needs action', 'stopped'] : list.length || extra ? ['Watch', 'attention'] : ['On track', 'done']);
  const sum = (k) => r2(ps.reduce((a, p) => a + N(p[k]), 0));
  res.json({ cards: [
    { k: 'PLAN', t: 'Planning', tn: tone([], st('amend') + st('returned')), sub: 'Work orders and BOQs', lines: [['BOQ to prepare', st('noWo') + st('noBoq') + st('boqDraft') + st('returned')], ['BOQ with approval', st('boqAppr')], ['Amendment due', st('amend'), st('amend') ? 'bad-t' : '']] },
    { k: 'SITE', t: 'Site', tn: tone(own('SITE')), sub: 'PRNs, deliveries, expenses', lines: [['PRNs waiting approval', N(prn?.waiting)], ['PRNs sent back', N(prn?.back), N(prn?.back) ? 'warn-t' : ''], ['Deliveries to receive', N(dcs?.to_sign), N(dcs?.to_sign) ? 'warn-t' : '']] },
    { k: 'STORE', t: 'Store', tn: tone(own('STORE')), sub: 'Dispatch, GRN, stock', lines: [['Lines ready to dispatch', N(ready?.n), N(ready?.n) ? 'warn-t' : ''], ['Supplier deliveries due', `${N(due?.n)}${N(due?.late) ? ` · ${N(due.late)} late` : ''}`], ['Short deliveries', N(dcs?.short)]] },
    { k: 'PROC', t: 'Procurement', tn: tone(own('PROC')), sub: 'Buying and stock', lines: [['PRN lines to decide', N(decide?.n)], ['Items short in store', short, short ? 'bad-t' : ''], ['Orders waiting approval', N(poWait?.n)]] },
    { k: 'BILL', t: 'Billing', tn: ['On track', 'done'], sub: 'RA bills', lines: [['Left to bill', sum('billable'), 'warn-t', 'money'], ['In a bill, not raised', sum('inBill'), '', 'money'], ['Raised to date', sum('billed'), '', 'money']] },
  ] });
}));

module.exports = router;
