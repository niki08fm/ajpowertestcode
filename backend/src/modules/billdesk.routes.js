'use strict';
/**
 * Billing's own screens (design/prototype: SCR.Billing, BillProject,
 * BillSheet, Bills, Bill and the BILL desk):
 *
 *   GET /billdesk/home                the desk: left to bill, with approval,
 *                                     drafts, raised this month; open bills
 *   GET /billdesk/projects            every project at a glance: contract,
 *                                     billed till date, left to bill, the
 *                                     state of its next RA bill
 *   GET /billdesk/projects/:siteId    one project's billing overview
 *   GET /billdesk/sheet/:siteId?billId=   the bill sheet, line by line:
 *                                     indented till date, the previous RA
 *                                     bill, billed till date, left to bill,
 *                                     and this bill
 *   GET /billdesk/bills               every RA bill and where it stands
 *
 * There is no ceiling on a bill: a line may run past the indent, or past
 * the contract, and the sheet and the approvers see it flagged. Saving
 * goes through /bills, as before.
 */
const router = require('express').Router();
const { z } = require('zod');
const { many, one } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { forbidden, notFound } = require('../lib/errors');
const chain = require('../lib/approvals');
const mg = require('../lib/mgmt');

const { N, r2, iso } = mg;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;
const ID = z.coerce.number().int().positive();
const WHO = ['Billing', 'Management', 'General Manager'];

router.use((req, _res, next) => {
  if (req.user && !WHO.includes(req.user.department)) return next(forbidden('Billing reads this'));
  return next();
});

/** Bills of these sites, with the open one's state and whose desk a pending one is on. */
async function billsOf(siteIds) {
  if (!siteIds.length) return [];
  const rows = await many(
    `SELECT v.bill_id AS id, v.doc_no, v.ra_no, v.site_id, v.site_name, v.client_name, v.status, v.bill_date, v.created_at,
            v.raised_at, v.bill_value AS value, ac.status AS chain, ac.level, ac.levels, ac.waiting_since, bb.desk, bb.prepared_by,
            (SELECT e.note FROM approval_chain_events e WHERE e.chain_id = ac.id AND e.action = 'RETURNED' ORDER BY e.id DESC LIMIT 1) AS return_note
       FROM v_bill_status v JOIN bills bb ON bb.id = v.bill_id LEFT JOIN approval_chains ac ON ac.doc_type = 'BILL' AND ac.doc_id = v.bill_id
      WHERE v.site_id IN (?) AND v.status <> 'CANCELLED' ORDER BY v.ra_no DESC`, [siteIds]);
  const out = [];
  for (const b of rows) {
    // a draft is with the site (preparing), sent back by the GM, from the site to check, or Billing's own
    const status = b.status !== 'DRAFT' ? b.status : b.desk === 'SITE' ? 'AT_SITE' : b.chain === 'RETURNED' ? 'RETURNED'
      : b.prepared_by ? 'TO_REVIEW' : 'DRAFT';
    let who = [];
    if (status === 'SUBMITTED') who = (await chain.trail('BILL', b.id))?.waitingOnNames || [];
    out.push({ id: b.id, docNo: b.doc_no, ra: b.ra_no, siteId: b.site_id, site: b.site_name, client: b.client_name, status,
      date: iso(b.bill_date || b.created_at), raisedAt: iso(b.raised_at), value: r2(b.value), who,
      level: b.level, levels: b.levels, since: iso(b.waiting_since), returnNote: status === 'RETURNED' ? b.return_note : null });
  }
  return out;
}

/** Where a project's next RA bill stands (design/prototype: billState). */
function stateOf(bills) {
  const open = bills.find((b) => ['DRAFT', 'RETURNED', 'SUBMITTED', 'AT_SITE', 'TO_REVIEW'].includes(b.status)) || null;
  const next = bills.reduce((m, b) => Math.max(m, Number(b.ra)), 0) + 1;
  const short = (b) => `RA-${b.ra}`;
  if (!open) return { k: 'ready', label: `Ready for RA-${next}`, tone: 'neutral', act: `Raise RA-${next}`, next };
  if (open.status === 'SUBMITTED') return { k: 'pending', label: `${short(open)} with approval`, tone: 'info', bill: open, act: null, next };
  if (open.status === 'AT_SITE') return { k: 'pending', label: `${short(open)} being prepared at the site`, tone: 'neutral', bill: open, act: null, next };
  if (open.status === 'TO_REVIEW') return { k: 'review', label: `${short(open)} from the site · to check`, tone: 'attention', bill: open, act: `Check ${short(open)}`, next: open.ra };
  return { k: open.status === 'RETURNED' ? 'returned' : 'draft', label: `${short(open)}${open.status === 'RETURNED' ? ' sent back' : ' draft'}`,
    tone: open.status === 'RETURNED' ? 'stopped' : 'attention', bill: open, act: `${open.status === 'RETURNED' ? 'Fix' : 'Continue'} ${short(open)}`, next: open.ra };
}

async function projectsOf(req, siteId) {
  const ps = await mg.projects(req, { siteId });
  const bills = await billsOf(ps.map((p) => p.id));
  return ps.map((p) => {
    const mine = bills.filter((b) => Number(b.siteId) === Number(p.id));
    const raised = mine.filter((b) => b.status === 'RAISED').sort((a, b) => (a.date < b.date ? 1 : -1));
    return { ...p, alerts: undefined, bills: mine, state: stateOf(mine), last: raised[0] ? { docNo: raised[0].docNo, ra: raised[0].ra, date: raised[0].date } : null, raisedCount: raised.length };
  });
}

router.get('/home', wrap(async (req, res) => {
  const ps = await projectsOf(req);
  const bills = ps.flatMap((p) => p.bills);
  const month = iso(new Date()).slice(0, 7);
  const live = ps.filter((p) => p.live);
  const flagsAt = await many(
    `SELECT b.id, COUNT(*) AS n FROM bills b JOIN bill_lines l ON l.bill_id = b.id JOIN v_billing_line v ON v.wo_line_id = l.wo_line_id
      WHERE b.status IN ('DRAFT','SUBMITTED') AND v.billed_qty + l.qty > v.indented_qty + 0.0005 GROUP BY b.id`);
  // what needs Billing: a bill sent back, a project with something to bill and no bill open
  const needs = [
    ...bills.filter((b) => b.status === 'RETURNED').map((b) => ({ key: `RB${b.id}`, t: `${b.docNo} sent back`, s: `RA bill · ${b.site}${b.returnNote ? ` · “${b.returnNote}”` : ''}`, tone: 'stopped', go: `/billing/sheet/${b.siteId}` })),
    ...bills.filter((b) => flagsAt.some((f) => Number(f.id) === Number(b.id))).map((b) => ({ key: `FB${b.id}`, t: `${b.docNo} runs past the indent`, s: `RA bill · ${b.site} · the approvers see it flagged`, tone: 'attention', go: `/billing/bills/${b.id}` })),
  ];
  res.json({
    leftToBill: r2(live.reduce((a, p) => a + p.billable, 0)),
    pending: bills.filter((b) => b.status === 'SUBMITTED'),
    drafts: bills.filter((b) => b.status === 'DRAFT' || b.status === 'RETURNED'),
    raisedMonth: r2(bills.filter((b) => b.status === 'RAISED' && String(b.date).slice(0, 7) === month).reduce((a, b) => a + b.value, 0)),
    month,
    open: bills.filter((b) => b.status !== 'RAISED'),
    projects: ps.map((p) => ({ id: p.id, name: p.name, client: p.client, live: p.live, contract: p.contract, billed: p.billed, inBill: p.inBill, billable: p.billable, indVal: p.indVal })),
    needs,
  });
}));

router.get('/projects', wrap(async (req, res) => {
  res.json({ rows: (await projectsOf(req)).map(({ bills, ...p }) => ({ ...p, pending: bills.filter((b) => b.status === 'SUBMITTED') })) });
}));

/** The bill sheet: one row per work-order line (design/prototype: ERP.billSheet). */
async function sheetOf(siteId, billId) {
  const wo = await one(`SELECT id FROM work_orders WHERE site_id = ?`, [siteId]);
  if (!wo) return null;
  const all = await billsOf([siteId]);
  const bill = billId ? all.find((b) => Number(b.id) === Number(billId)) || null
    : all.find((b) => b.status === 'DRAFT' || b.status === 'RETURNED') || null;
  const raised = all.filter((b) => b.status === 'RAISED' && (!bill || b.ra < bill.ra)).sort((a, b) => a.ra - b.ra);
  const prev = raised[raised.length - 1] || null;
  const pending = all.find((b) => b.status === 'SUBMITTED' && (!bill || b.id !== bill.id)) || null;
  const ra = bill ? bill.ra : all.reduce((m, b) => Math.max(m, Number(b.ra)), 0) + 1;
  const ids = [...raised.map((b) => b.id), bill?.id].filter(Boolean);
  const [lines, bl] = await Promise.all([
    many(`SELECT wo_line_id, sno, description, uom, rate, boq_qty, indented_qty FROM v_billing_line WHERE work_order_id = ? ORDER BY sno`, [wo.id]),
    ids.length ? many(`SELECT bill_id, wo_line_id, SUM(qty) AS qty FROM bill_lines WHERE bill_id IN (?) GROUP BY bill_id, wo_line_id`, [ids]) : [],
  ]);
  const qOf = (b, wl) => (b ? N(bl.find((x) => Number(x.bill_id) === Number(b.id) && Number(x.wo_line_id) === Number(wl))?.qty) : 0);
  return {
    workOrderId: wo.id, bill, prev, pending, ra, raised,
    lines: lines.map((l) => {
      const till = r3(raised.reduce((a, b) => a + qOf(b, l.wo_line_id), 0));
      return { woLineId: l.wo_line_id, ln: l.sno, desc: l.description, unit: l.uom, rate: N(l.rate), contract: r3(l.boq_qty), ind: r3(l.indented_qty),
        prev: r3(qOf(prev, l.wo_line_id)), till, left: r3(N(l.indented_qty) - till), cur: r3(qOf(bill, l.wo_line_id)) };
    }).sort((a, b) => String(a.ln).localeCompare(String(b.ln), undefined, { numeric: true })),
  };
}

router.get('/projects/:siteId', wrap(async (req, res) => {
  const [p] = await projectsOf(req, Number(req.params.siteId));
  if (!p) throw notFound('No such project, or it is not one of yours');
  const sheet = await sheetOf(p.id);
  res.json({ project: p, lines: sheet ? sheet.lines : [] });
}));

router.get('/sheet/:siteId', validate(z.object({ billId: ID.optional() }), 'query'), wrap(async (req, res) => {
  const [p] = await projectsOf(req, Number(req.params.siteId));
  if (!p) throw notFound('No such project, or it is not one of yours');
  const sheet = await sheetOf(p.id, req.query.billId);
  if (!sheet) throw notFound(`${p.name} has no work order to bill against`);
  res.json({ project: { id: p.id, name: p.name, client: p.client, woNo: p.woNo, live: p.live }, ...sheet });
}));

router.get('/bills', wrap(async (req, res) => {
  const ps = await mg.sitesFor(req.user);
  res.json({ rows: await billsOf(ps.map((s) => s.id)) });
}));

module.exports = router;
module.exports.sheetOf = sheetOf;
