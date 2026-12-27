'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { notFound, conflict, badRequest } = require('../lib/errors');
const { log } = require('../lib/audit');
const chain = require('../lib/approvals');

// "1 line", "3 lines": the count is cheap, so SQL simply asks for it twice
const linesOf = (count) => `${count}, IF(${count} = 1, ' line', ' lines')`;

/**
 * Everything waiting on somebody's decision, in one place.
 *
 * The engine itself is lib/approvals.js, and the documents still own
 * their own decisions — /indents/:id/decide, /boq/:id/decide,
 * /comparisons/:id/decide-approval, /purchase-orders/:id/decide,
 * /bills/:id/decide, /expenses/:id/decide, /transfers/:id/decide. This
 * module answers three questions across all of them: what is waiting
 * on me, what have I decided, and — through /decide below — lets one
 * screen act on any of them without knowing which module owns what.
 *
 * Five documents run the two-level chain from the process sheet. The
 * site's GM signs first and Management signs second, and the same
 * person may not do both:
 *
 *   BOQ              GM of the site, then Management — then it locks
 *   PRN              the site's project manager alone, when somebody
 *                    else raised it; otherwise GM of the site, then
 *                    Management (lib/approvals.js, rule 3a)
 *   rate comparison  Management twice (it belongs to a branch, not a
 *                    site, so there is no GM of it) — then a PO may
 *                    be raised off it
 *   purchase order   GM of the delivery site, then Management
 *   bill             GM of the site, then Management — then it is
 *                    raised to the client
 *
 * Two are single-signature and stay that way. An expense claim is the
 * site's own money and the GM decides it; a transfer request is one
 * site asking another for stock, and only the site being asked can
 * say yes.
 *
 * With no login yet, "me" is whoever the top bar says you are working
 * as. That makes the routing strict about what is SHOWN; it cannot stop
 * somebody switching who they are. Real enforcement arrives with login.
 *
 * Lateness is time spent waiting with the approver — from the moment
 * the document landed on their desk, not from the day it was drafted.
 */

// One row shape for every type, so the inbox can sort them together.
// Each runs on its own, so every column is named in every query.
//
// The five chained documents are read FROM the chain: it is the chain
// that knows which level is waiting and since when, and reading the
// document's status instead would show a PRN the GM has already signed
// as though nobody had touched it.
const CHAINED = {
  BOQ: `
    SELECT 'BOQ' AS type, b.id, b.doc_no, b.site_id, s.name AS site_name, s.code AS site_code,
           b.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           DATE(b.submitted_at) AS raised_on, NULL AS needed_by,
           ac.waiting_since, v.contract_value AS amount,
           CONCAT(wo.doc_no, ' · ',
                  ${linesOf('(SELECT COUNT(*) FROM boq_lines bl WHERE bl.boq_id = b.id)')},
                  IF(b.over_allow, CONCAT(' · beyond estimate ',
                     IF(b.over_pct > 0, CONCAT(b.over_pct, '% allowed'), 'allowed, no ceiling')),
                     '')) AS summary,
           IF(b.over_allow, 1, 0) AS flags,
           s.gm_user_id AS approver_id, ac.level, ac.levels, ac.level1_by
      FROM approval_chains ac
      JOIN boqs b       ON b.id = ac.doc_id
      JOIN sites s      ON s.id = b.site_id
      JOIN branches br  ON br.id = b.branch_id
      JOIN work_orders wo ON wo.id = b.work_order_id
      LEFT JOIN users ru  ON ru.id = b.created_by
      LEFT JOIN (SELECT work_order_id, SUM(line_total) AS contract_value
                   FROM work_order_lines GROUP BY work_order_id) v
             ON v.work_order_id = b.work_order_id
     WHERE ac.doc_type = 'BOQ' AND ac.status = 'PENDING'`,

  AMENDMENT: `
    SELECT 'AMENDMENT' AS type, a.id, a.doc_no, b.site_id, s.name AS site_name, s.code AS site_code,
           b.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           DATE(a.submitted_at) AS raised_on, NULL AS needed_by,
           ac.waiting_since,
           (SELECT SUM(nl.qty * (nl.supply_rate + nl.inst_rate)) FROM boq_amendment_new_lines nl WHERE nl.amendment_id = a.id) AS amount,
           CONCAT(b.doc_no,
                  IF((SELECT COUNT(*) FROM boq_amendment_lines al WHERE al.amendment_id = a.id) > 0,
                     CONCAT(' · ', (SELECT COUNT(*) FROM boq_amendment_lines al WHERE al.amendment_id = a.id), ' quantity ',
                            IF((SELECT COUNT(*) FROM boq_amendment_lines al WHERE al.amendment_id = a.id) = 1, 'change', 'changes')), ''),
                  IF((SELECT COUNT(*) FROM boq_amendment_new_lines nl WHERE nl.amendment_id = a.id) > 0,
                     CONCAT(' · ', (SELECT COUNT(*) FROM boq_amendment_new_lines nl WHERE nl.amendment_id = a.id), ' new ',
                            IF((SELECT COUNT(*) FROM boq_amendment_new_lines nl WHERE nl.amendment_id = a.id) = 1, 'line', 'lines')), '')) AS summary,
           0 AS flags,
           s.gm_user_id AS approver_id, ac.level, ac.levels, ac.level1_by
      FROM approval_chains ac
      JOIN boq_amendments a ON a.id = ac.doc_id
      JOIN boqs b       ON b.id = a.boq_id
      JOIN sites s      ON s.id = b.site_id
      JOIN branches br  ON br.id = b.branch_id
      LEFT JOIN users ru ON ru.id = a.created_by
     WHERE ac.doc_type = 'AMENDMENT' AND ac.status = 'PENDING'`,

  PRN: `
    SELECT 'PRN' AS type, i.id, i.doc_no, i.site_id, s.name AS site_name, s.code AS site_code,
           i.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           i.indent_date AS raised_on, i.needed_by,
           ac.waiting_since, NULL AS amount,
           CONCAT(${linesOf('(SELECT COUNT(*) FROM indent_lines il WHERE il.indent_id = i.id)')},
                  CASE i.kind WHEN 'REPLACEMENT' THEN ' · replacing lent stock' WHEN 'CONSUMABLE' THEN ' · consumables' ELSE '' END) AS summary,
           (SELECT COUNT(*) FROM indent_lines il WHERE il.indent_id = i.id AND il.over_qty > 0)
             AS flags,
           -- who signs first: the project manager, or the GM
           IF(ac.pm_first = 1, COALESCE(s.pm_user_id, s.gm_user_id), s.gm_user_id) AS approver_id,
           ac.level, ac.levels, IF(ac.pm_first = 1 AND s.pm_user_id IS NOT NULL, 1, 0) AS pm_first, ac.level1_by
      FROM approval_chains ac
      JOIN indents i   ON i.id = ac.doc_id
      JOIN sites s     ON s.id = i.site_id
      JOIN branches br ON br.id = i.branch_id
      LEFT JOIN users ru ON ru.id = i.raised_by
     WHERE ac.doc_type = 'PRN' AND ac.status = 'PENDING'`,

  COMPARISON: `
    SELECT 'COMPARISON' AS type, c.id, c.doc_no, NULL AS site_id,
           NULL AS site_name, NULL AS site_code,
           c.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           DATE(c.created_at) AS raised_on, NULL AS needed_by,
           ac.waiting_since, q.landed AS amount,
           CONCAT(COALESCE(sp.name, 'a supplier'), ' chosen',
                  IF(c.decided_note IS NULL, '', CONCAT(' · ', c.decided_note))) AS summary,
           0 AS flags,
           NULL AS approver_id, ac.level, ac.levels, ac.level1_by
      FROM approval_chains ac
      JOIN comparisons c ON c.id = ac.doc_id
      JOIN branches br   ON br.id = c.branch_id
      LEFT JOIN suppliers sp ON sp.id = c.chosen_supplier_id
      LEFT JOIN users ru     ON ru.id = c.created_by
      LEFT JOIN v_comparison_supplier q
             ON q.comparison_id = c.id AND q.supplier_id = c.chosen_supplier_id
     WHERE ac.doc_type = 'COMPARISON' AND ac.status = 'PENDING'`,

  PO: `
    SELECT 'PO' AS type, po.id, po.doc_no, po.deliver_to_id AS site_id,
           d.name AS site_name, d.code AS site_code,
           po.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           po.po_date AS raised_on, po.expected_date AS needed_by,
           ac.waiting_since, v.po_value AS amount,
           CONCAT(sp.name, ' · ', ${linesOf('v.line_count')}) AS summary,
           0 AS flags,
           -- the GM of the project the order serves (the chain's site), which for
           -- an order to the store bought for one site's PRNs is that site's GM
           cs.gm_user_id AS approver_id, ac.level, ac.levels, ac.level1_by
      FROM approval_chains ac
      LEFT JOIN sites cs ON cs.id = ac.site_id
      JOIN purchase_orders po ON po.id = ac.doc_id
      JOIN v_po_status v ON v.po_id = po.id
      JOIN sites d       ON d.id = po.deliver_to_id
      JOIN branches br   ON br.id = po.branch_id
      JOIN suppliers sp  ON sp.id = po.supplier_id
      LEFT JOIN users ru ON ru.id = po.created_by
     WHERE ac.doc_type = 'PO' AND ac.status = 'PENDING'`,

  BILL: `
    SELECT 'BILL' AS type, b.id, b.doc_no, b.site_id, s.name AS site_name, s.code AS site_code,
           b.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           b.bill_date AS raised_on, NULL AS needed_by,
           ac.waiting_since, v.bill_value AS amount,
           CONCAT('RA ', b.ra_no, ' · ', COALESCE(cl.name, 'the client'),
                  IF(b.period_to IS NULL, '', CONCAT(' · to ', DATE_FORMAT(b.period_to, '%d/%m/%y')))
                 ) AS summary,
           0 AS flags,
           s.gm_user_id AS approver_id, ac.level, ac.levels, ac.level1_by
      FROM approval_chains ac
      JOIN bills b     ON b.id = ac.doc_id
      JOIN sites s     ON s.id = b.site_id
      JOIN branches br ON br.id = b.branch_id
      JOIN v_bill_status v ON v.bill_id = b.id
      LEFT JOIN clients cl ON cl.id = b.client_id
      LEFT JOIN users ru   ON ru.id = b.created_by
     WHERE ac.doc_type = 'BILL' AND ac.status = 'PENDING'`,
};

// Decided outside the Management chain's own table: the expense claim
// (three desks, the GM, Accounts, then Management, kept on the claim itself) and the
// transfer request (once, by the other site).
const SINGLE = {
  EXPENSE: `
    SELECT 'EXPENSE' AS type, e.id, e.doc_no, e.site_id, s.name AS site_name, s.code AS site_code,
           e.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           e.spent_on AS raised_on, NULL AS needed_by,
           COALESCE(e.submitted_at, e.updated_at) AS waiting_since,
           e.claimed_amount AS amount,
           CONCAT(COALESCE(c.name, 'Expense'), ' · ', LEFT(e.description, 60)) AS summary,
           0 AS flags,
           s.gm_user_id AS approver_id, e.level AS level, 3 AS levels, e.level1_by AS level1_by
      FROM site_expenses e
      JOIN sites s     ON s.id = e.site_id
      JOIN branches br ON br.id = e.branch_id
      LEFT JOIN users ru ON ru.id = e.raised_by
      LEFT JOIN expense_categories c ON c.id = e.category_id
     WHERE e.status = 'SUBMITTED'`,

  TRANSFER: `
    SELECT 'TRANSFER' AS type, r.id, r.doc_no, r.from_site_id AS site_id,
           f.name AS site_name, f.code AS site_code,
           r.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           r.request_date AS raised_on, r.needed_by,
           COALESCE(r.proc_at, r.created_at) AS waiting_since,
           NULL AS amount,
           CONCAT('Send to ', t.name, COALESCE(CONCAT(' · against ', i.doc_no), ' · asked by the site')) AS summary,
           0 AS flags,
           f.head_user_id AS approver_id, 1 AS level, 1 AS levels, NULL AS level1_by
      FROM transfer_requests r
      JOIN sites f     ON f.id = r.from_site_id
      JOIN sites t     ON t.id = r.to_site_id
      LEFT JOIN indents i ON i.id = r.indent_id
      JOIN branches br ON br.id = r.branch_id
      LEFT JOIN users ru ON ru.id = r.raised_by
     WHERE r.status = 'SUBMITTED'`,

  // REC: the differences a site's count found, item by item, with the PM (level 1),
  // the GM (2) or Management (3); one row for each stage a reconciliation has items at
  RECON: `
    SELECT 'RECON' AS type, r.id, r.doc_no, r.site_id, s.name AS site_name, s.code AS site_code,
           r.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           DATE(r.created_at) AS raised_on, r.due_on AS needed_by,
           r.created_at AS waiting_since,
           NULL AS amount,
           CONCAT('Stock audit · ', COUNT(*), IF(COUNT(*) = 1, ' difference', ' differences'), ' to sign') AS summary,
           0 AS flags,
           CASE l.stage WHEN 'PM' THEN s.pm_user_id WHEN 'GM' THEN s.gm_user_id ELSE NULL END AS approver_id,
           CASE l.stage WHEN 'PM' THEN 1 WHEN 'GM' THEN 2 ELSE 3 END AS level, 1 AS levels, NULL AS level1_by
      FROM site_recons r
      JOIN site_recon_lines l ON l.recon_id = r.id AND l.stage IN ('PM', 'GM', 'MGMT')
      JOIN sites s     ON s.id = r.site_id
      JOIN branches br ON br.id = r.branch_id
      LEFT JOIN users ru ON ru.id = r.raised_by
     WHERE r.status = 'OPEN'
     GROUP BY r.id, l.stage`,

  // TI: a site asks another site for material; Procurement approves it
  // before the site asked ever sees it
  SITE_TRANSFER: `
    SELECT 'SITE_TRANSFER' AS type, r.id, r.doc_no, r.to_site_id AS site_id,
           t.name AS site_name, t.code AS site_code,
           r.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           r.request_date AS raised_on, r.needed_by,
           r.created_at AS waiting_since,
           NULL AS amount,
           CONCAT('Asks ', f.name, ' for ', (SELECT COUNT(*) FROM transfer_request_lines l WHERE l.tr_id = r.id),
                  IF((SELECT COUNT(*) FROM transfer_request_lines l WHERE l.tr_id = r.id) = 1, ' item', ' items')) AS summary,
           0 AS flags,
           NULL AS approver_id, 1 AS level, 1 AS levels, NULL AS level1_by
      FROM transfer_requests r
      JOIN sites f     ON f.id = r.from_site_id
      JOIN sites t     ON t.id = r.to_site_id
      JOIN branches br ON br.id = r.branch_id
      LEFT JOIN users ru ON ru.id = r.raised_by
     WHERE r.status = 'PENDING' AND r.origin = 'SITE'`,

  // ST: one central store sends stock to another; Procurement approves it (6 Dec 2026)
  STORE_TRANSFER: `
    SELECT 'STORE_TRANSFER' AS type, r.id, r.doc_no, r.from_site_id AS site_id,
           f.name AS site_name, f.code AS site_code,
           r.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           r.request_date AS raised_on, r.needed_by,
           r.created_at AS waiting_since,
           NULL AS amount,
           CONCAT('To ', t.name, ' · ', (SELECT COUNT(*) FROM transfer_request_lines l WHERE l.tr_id = r.id),
                  IF((SELECT COUNT(*) FROM transfer_request_lines l WHERE l.tr_id = r.id) = 1, ' item', ' items')) AS summary,
           0 AS flags,
           NULL AS approver_id, 1 AS level, 1 AS levels, NULL AS level1_by
      FROM transfer_requests r
      JOIN sites f     ON f.id = r.from_site_id
      JOIN sites t     ON t.id = r.to_site_id
      JOIN branches br ON br.id = r.branch_id
      LEFT JOIN users ru ON ru.id = r.raised_by
     WHERE r.status = 'PENDING' AND r.origin = 'STORES'`,
};

// Damage and missing notes from the store: Procurement checks (level 1),
// Management approves (level 2), and the same person may not do both.
const DAMAGE = {
  DAMAGE: `
    SELECT 'DAMAGE' AS type, n.id, n.doc_no, n.store_id AS site_id, s.name AS site_name, s.code AS site_code,
           n.branch_id, br.name AS branch_name, ru.name AS raised_by_name,
           n.reported_on AS raised_on, NULL AS needed_by,
           COALESCE(n.checked_at, n.created_at) AS waiting_since, NULL AS amount,
           (SELECT GROUP_CONCAT(CONCAT(LOWER(l.kind), ' ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(l.qty, 3))), ' ', u.code, ' ', it.name) SEPARATOR ', ')
              FROM stock_loss_lines l JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id WHERE l.note_id = n.id) AS summary,
           0 AS flags,
           NULL AS approver_id, n.level, 2 AS levels, n.checked_by AS level1_by
      FROM stock_loss_notes n
      JOIN sites s     ON s.id = n.store_id
      JOIN branches br ON br.id = n.branch_id
      LEFT JOIN users ru ON ru.id = n.reported_by
     WHERE n.status = 'PENDING'`,
};

const QUERIES = { ...CHAINED, ...SINGLE, ...DAMAGE };

/** Waiting with one signature to go in all: a project with nobody before Management. */
const onlyManagement = (r) => Boolean(chain.TYPES[r.type]) && Number(r.levels) === 1;

/**
 * Is this row routed to this person, at the level it is waiting at?
 *
 * The same rules as the chain itself, and deliberately the same words:
 * level 1 of a site document is one named person — its GM, or for a
 * PRN sent to its project manager, that project manager (the query
 * above puts the right one in approver_id); every other level is
 * Management, the one who signed level 1 included (lib/approvals.js, rule 4).
 */
function mine(row, me) {
  if (!me) return false;
  const level = Number(row.level || 1);
  if (row.type === 'SITE_TRANSFER' || row.type === 'STORE_TRANSFER') return me.department === 'Procurement';
  if (row.type === 'RECON') {
    if (level === 1) return Number(row.approver_id) === Number(me.id);
    if (level === 2) return Number(row.approver_id) === Number(me.id);
    return me.department === 'Management';
  }
  // an expense claim: the site's GM, then Accounts, then Management
  if (row.type === 'EXPENSE') {
    if (level === 1) return row.approver_id ? Number(row.approver_id) === Number(me.id) : me.department === 'Management';
    if (level === 2) return me.department === 'Accounts';
    return me.department === 'Management';
  }
  if (row.type === 'DAMAGE') {
    return level === 1 ? me.department === 'Procurement'
      : me.department === 'Management' && Number(row.level1_by || 0) !== Number(me.id);
  }
  const firstIsGm = chain.TYPES[row.type] ? chain.TYPES[row.type].firstLevel === 'GM' : true;

  // level 1 of a site document is its GM — unless there is no GM
  // behind it (a central store has none), in which case it falls
  // through to Management exactly as the chain itself does
  if (level === 1 && firstIsGm && !onlyManagement(row) && row.approver_id) {
    return Number(row.approver_id) === Number(me.id);
  }
  // a Management level: anyone in Management
  return me.department === 'Management';
}

const shape = (r) => {
  // measured by the database, on the same clock that stamped it; doing
  // the subtraction in Node puts the server's timezone offset into it
  const days = Math.max(0, Math.floor(Number(r.hours_waiting || 0) / 24));
  // an expense claim on a project with no GM: Accounts is the first of two
  const skipped = r.type === 'EXPENSE' && !r.approver_id && Number(r.level) > 1 ? 1 : 0;
  const level = Number(r.level || 1) - skipped;
  const levels = Number(r.levels || 1) - skipped;
  return {
    type: r.type, id: r.id, docNo: r.doc_no,
    site: { id: r.site_id, name: r.site_name, code: r.site_code },
    branch: { id: r.branch_id, name: r.branch_name },
    raisedBy: r.raised_by_name, raisedOn: r.raised_on, neededBy: r.needed_by,
    waitingSince: r.waiting_since, daysWaiting: days,
    amount: r.amount === null ? null : Number(r.amount),
    summary: r.summary, flags: Number(r.flags || 0),
    // where in the chain it is, so the inbox can say "second signature"
    // rather than leaving somebody to wonder who else has seen it
    level,
    levels,
    stage: levels < 2 ? null : `Level ${level} of ${levels}`,
    signedFirstBy: r.level1_by ? Number(r.level1_by) : null,
  };
};

// Management and the GM see every branch; the branch picker narrows
// what they are shown to one. It only ever narrows: who may see and
// decide what is still settled by the routing above.
const branchOf = (q) => (q.branchId ? Number(q.branchId) : null);

/** Whose desk a row is on, by name (design/prototype: ERP.desk). */
function withWhom(r, users) {
  const name = (id) => users.find((u) => Number(u.id) === Number(id))?.name;
  const level = Number(r.level || 1);
  if (r.type === 'DAMAGE') {
    const dept = level === 1 ? 'Procurement' : 'Management';
    return { role: dept, who: users.filter((u) => u.department === dept && (level === 1 || Number(u.id) !== Number(r.level1_by || 0))).map((u) => u.name) };
  }
  if (r.type === 'TRANSFER') return { role: 'The other site', who: [r.site_name] };
  if (r.type === 'RECON') {
    if (level === 1) return { role: 'Project Manager', who: [name(r.approver_id) || 'the project manager'] };
    if (level === 2) return { role: 'General Manager', who: [name(r.approver_id) || 'the GM'] };
    return { role: 'Management', who: users.filter((u) => u.department === 'Management').map((u) => u.name) };
  }
  if (r.type === 'SITE_TRANSFER' || r.type === 'STORE_TRANSFER') return { role: 'Procurement', who: users.filter((u) => u.department === 'Procurement').map((u) => u.name) };
  if (r.type === 'EXPENSE' && level === 1 && r.approver_id) return { role: 'General Manager', who: [name(r.approver_id) || 'the GM'] };
  if (r.type === 'EXPENSE' && level === 2) return { role: 'Accounts', who: users.filter((u) => u.department === 'Accounts').map((u) => u.name) };
  const firstIsGm = chain.TYPES[r.type] ? chain.TYPES[r.type].firstLevel === 'GM' : true;
  if (r.type === 'PRN' && level === 1 && Number(r.pm_first)) return { role: 'Project Manager', who: [name(r.approver_id) || 'the project manager'] };
  if (level === 1 && firstIsGm && !onlyManagement(r) && r.approver_id) return { role: 'General Manager', who: [name(r.approver_id)] };
  return { role: 'Management', who: users.filter((u) => u.department === 'Management').map((u) => u.name) };
}

async function pending(me, type, { all = false, scope = null } = {}) {
  const types = type ? [type] : Object.keys(QUERIES);
  // the four document types are independent: ask for them together
  const [rows, users] = await Promise.all([
    Promise.all(types.map((t) => many(
      `SELECT q.*, TIMESTAMPDIFF(HOUR, q.waiting_since, NOW()) AS hours_waiting
         FROM (${QUERIES[t]}) q`))).then((x) => x.flat()),
    many(`SELECT id, name, department FROM users WHERE is_active = 1`),
  ]);
  // everything waiting, for the people who oversee: a GM sees what waits on their projects
  const inView = (r) => !scope || (r.site_id && scope.has(Number(r.site_id)) && !['COMPARISON', 'DAMAGE'].includes(r.type))
    || Number(r.approver_id) === Number(me?.id);
  return rows.filter((r) => (all ? inView(r) : mine(r, me)))
    .map((r) => ({ ...shape(r), with: withWhom(r, users), mine: mine(r, me) }))
    // oldest on the desk first: that is the one somebody is chasing
    .sort((a, b) => b.daysWaiting - a.daysWaiting
      || String(a.waitingSince).localeCompare(String(b.waitingSince)));
}

router.get('/',
  validate(z.object({
    type: z.enum(Object.keys(QUERIES)).optional(),
    branchId: z.coerce.number().int().positive().optional(),
    all: z.coerce.boolean().optional(),
  }), 'query'),
  wrap(async (req, res) => {
    const me = req.user ? { id: req.user.id, name: req.user.name, department: req.user.department } : null;
    const bId = branchOf(req.query);
    const over = !me || ['Management', 'General Manager'].includes(me.department);
    const all = !!req.query.all && over;
    const rows = (await pending(me, req.query.type, { all, scope: all ? (req.access?.siteIds || null) : null }))
      .filter((r) => !bId || Number(r.branch.id) === bId);
    const byType = {};
    for (const r of rows) byType[r.type] = (byType[r.type] || 0) + 1;
    res.json({
      me,
      rows,
      totals: {
        waiting: rows.length,
        byType,
        overTwoDays: rows.filter((r) => r.daysWaiting > 2).length,
        oldestDays: rows.reduce((m, r) => Math.max(m, r.daysWaiting), 0),
        value: rows.reduce((t, r) => t + (r.amount || 0), 0),
      },
    });
  })
);

/** One document as the approval sheet shows it: facts, lines, flags, signatures. */
router.get('/sheet/:type/:id',
  validate(z.object({ type: z.enum(Object.keys(QUERIES)), id: z.coerce.number().int().positive() }), 'params'),
  wrap(async (req, res) => {
    res.json(await require('../lib/apsheet').sheet(req.params.type, req.params.id, req.user));
  }));

/** The rail badge: just the count, cheaply. */
router.get('/count',
  validate(z.object({ branchId: z.coerce.number().int().positive().optional() }), 'query'),
  wrap(async (req, res) => {
    const me = req.user ? { id: req.user.id, name: req.user.name, department: req.user.department } : null;
    const bId = branchOf(req.query);
    res.json({ waiting: (await pending(me)).filter((r) => !bId || Number(r.branch.id) === bId).length });
  }));

/**
 * What I have decided.
 *
 * The five chained documents are read from the chain's own log, which
 * is the only place that knows a first signature from a second one.
 * The two unchained ones are read from their own event tables, as
 * before. Either way it is read back from what was written at the
 * moment of the decision, so this screen can never drift from the
 * document it is describing.
 */
router.get('/decided',
  validate(z.object({
    days: z.coerce.number().int().min(1).max(365).default(60),
    branchId: z.coerce.number().int().positive().optional(),
  }), 'query'),
  wrap(async (req, res) => {
    if (!req.user) return res.json({ rows: [] });
    const me = req.user.id;
    const days = req.query.days;

    const chained = await many(
      `SELECT ac.doc_type AS type, ac.doc_id AS id, ac.doc_no,
              COALESCE(s.name, br.name) AS site_name, ac.branch_id,
              e.action, e.note, e.level, ac.levels, e.created_at,
              NULL AS amount
         FROM approval_chain_events e
         JOIN approval_chains ac ON ac.id = e.chain_id
         LEFT JOIN sites s    ON s.id = ac.site_id
         JOIN branches br     ON br.id = ac.branch_id
        WHERE e.user_id = ? AND e.action IN ('APPROVED','RETURNED')
          AND e.created_at >= NOW() - INTERVAL ? DAY`, [me, days]);

    const single = await many(
      `SELECT * FROM (
         SELECT 'EXPENSE' AS type, x.id, x.doc_no, s.name AS site_name, s.branch_id,
                IF(e.action LIKE 'LEVEL_', 'APPROVED', e.action) AS action, e.note,
                IF(e.action LIKE 'LEVEL_', CAST(RIGHT(e.action, 1) AS UNSIGNED), 3) AS level, 3 AS levels, e.amount, e.created_at
           FROM site_expense_events e JOIN site_expenses x ON x.id = e.expense_id
           JOIN sites s ON s.id = x.site_id
          WHERE e.user_id = ? AND e.action IN ('APPROVED','REJECTED','RETURNED','PARTIAL','LEVEL1','LEVEL2')
            AND e.created_at >= NOW() - INTERVAL ? DAY
         UNION ALL
         SELECT 'TRANSFER', r.id, r.doc_no, f.name, f.branch_id, e.action, e.note,
                1, 1, NULL, e.created_at
           FROM tr_events e JOIN transfer_requests r ON r.id = e.tr_id
           JOIN sites f ON f.id = r.from_site_id
          WHERE e.user_id = ? AND e.action IN ('ACCEPTED','REJECTED')
            AND e.created_at >= NOW() - INTERVAL ? DAY
         UNION ALL
         SELECT IF(r.origin = 'STORES', 'STORE_TRANSFER', 'SITE_TRANSFER'), r.id, r.doc_no,
                IF(r.origin = 'STORES', f2.name, t.name), t.branch_id, IF(e.action = 'DECLINED', 'REJECTED', e.action), e.note,
                1, 1, NULL, e.created_at
           FROM tr_events e JOIN transfer_requests r ON r.id = e.tr_id
           JOIN sites t ON t.id = r.to_site_id
           JOIN sites f2 ON f2.id = r.from_site_id
          WHERE e.user_id = ? AND e.action IN ('APPROVED','DECLINED')
            AND e.created_at >= NOW() - INTERVAL ? DAY
       ) x`, [me, days, me, days, me, days]);

    const bId = branchOf(req.query);
    const rows = [...chained, ...single]
      .filter((r) => !bId || Number(r.branch_id) === bId)
      .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))
      .slice(0, 200);

    res.json({
      rows: rows.map((r) => ({
        type: r.type, id: r.id, docNo: r.doc_no, site: r.site_name,
        action: r.action, note: r.note,
        // which of the two it was, so "I approved that" and "I approved
        // that, and somebody else has to as well" do not read alike
        level: Number(r.level), levels: Number(r.levels),
        stage: Number(r.levels) < 2 ? null
          : Number(r.level) === 1 ? 'Level 1 of 2' : 'Level 2 of 2',
        amount: r.amount === null || r.amount === undefined ? null : Number(r.amount),
        at: r.created_at,
      })),
    });
  })
);

module.exports = router;
