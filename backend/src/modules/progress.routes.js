'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { notFound } = require('../lib/errors');

/**
 * The spine, read end to end.
 *
 * Work order line -> BOQ lines -> indented -> used -> left. Four
 * numbers about one row, none of them stored anywhere.
 */
router.get('/site/:siteId', wrap(async (req, res) => {
  const site = await one(
    `SELECT s.id, s.code, s.name, s.status, c.name AS client_name,
            wo.id AS wo_id, wo.doc_no AS wo_doc_no, wo.client_wo_no,
            b.id AS boq_id, b.doc_no AS boq_doc_no, b.status AS boq_status,
            b.over_allow, b.over_pct,
            vb.state, vb.prepared_count, vb.wo_line_count, vb.over_line_count, vb.worst_over_pct,
            vp.boq_lines, vp.indented_qty,
            vw.wo_value
       FROM sites s
       LEFT JOIN clients c ON c.id = s.client_id
       LEFT JOIN work_orders wo ON wo.site_id = s.id
       LEFT JOIN v_work_order_value vw ON vw.work_order_id = wo.id
       LEFT JOIN boqs b ON b.site_id = s.id
       LEFT JOIN v_boq_status vb ON vb.boq_id = b.id
       LEFT JOIN v_site_progress vp ON vp.boq_id = b.id
      WHERE s.id = ?`, [req.params.siteId]
  );
  if (!site) throw notFound('No such site');

  const lines = site.boq_id
    ? await many(
      `SELECT sno, wo_sno, wo_description, item_code, item_name, uom, make_name,
              item_qty, boq_qty, est_qty, var_qty, effective_est,
              approved_qty, pending_qty, committed_qty, item_indented_qty, balance,
              over_qty, over_pct_actual
         FROM v_boq_line_status WHERE boq_id = ? ORDER BY sno`, [site.boq_id])
    : [];

  res.json({
    site: { id: site.id, code: site.code, name: site.name, status: site.status, client: site.client_name },
    workOrder: site.wo_id
      ? { id: site.wo_id, docNo: site.wo_doc_no, clientWoNo: site.client_wo_no, value: site.wo_value }
      : null,
    boq: site.boq_id
      ? {
        id: site.boq_id, docNo: site.boq_doc_no, status: site.boq_status, state: site.state,
        policy: { overAllow: !!site.over_allow, overPct: site.over_pct },
        prepared: site.prepared_count, ofLines: site.wo_line_count,
        overLines: site.over_line_count, worstOverPct: site.worst_over_pct,
      }
      : null,
    totals: {
      boqLines: site.boq_lines || 0,
      indented: site.indented_qty || 0,

    },
    lines,
  });
}));

/** The desk: everything that needs someone's attention, in one call. */
router.get('/desk',
  validate(z.object({ branchId: z.coerce.number().int().positive().optional() }), 'query'),
  wrap(async (req, res) => {
    const bId = req.query.branchId;
    const w = bId ? 'AND s.branch_id = ?' : '';
    const p = bId ? [bId] : [];

    const amendmentDue = await many(
      `SELECT b.id AS boq_id, b.doc_no, s.id AS site_id, s.name AS site_name,
              v.over_line_count, v.worst_over_pct
         FROM boqs b JOIN sites s ON s.id = b.site_id
         JOIN v_boq_status v ON v.boq_id = b.id
        WHERE v.state = 'AMENDMENT_DUE' ${w}
        ORDER BY v.worst_over_pct DESC`, p);

    const awaitingBoq = await many(
      `SELECT wo.id AS work_order_id, wo.doc_no, s.id AS site_id, s.name AS site_name
         FROM work_orders wo JOIN sites s ON s.id = wo.site_id
         LEFT JOIN boqs b ON b.work_order_id = wo.id
        WHERE b.id IS NULL ${w} ORDER BY s.name`, p);

    const boqDrafts = await many(
      `SELECT b.id AS boq_id, b.doc_no, s.id AS site_id, s.name AS site_name,
              v.prepared_count, v.wo_line_count
         FROM boqs b JOIN sites s ON s.id = b.site_id
         JOIN v_boq_status v ON v.boq_id = b.id
        WHERE b.status = 'DRAFT' ${w} ORDER BY s.name`, p);

    const submitted = await many(
      `SELECT i.id, i.doc_no, s.id AS site_id, s.name AS site_name, i.indent_date,
              (SELECT COUNT(*) FROM indent_lines il WHERE il.indent_id = i.id AND il.over_qty > 0) AS over_lines
         FROM indents i JOIN sites s ON s.id = i.site_id
        WHERE i.status = 'SUBMITTED' ${w} ORDER BY i.created_at`, p);

    // claims nobody has decided. Not a cost until somebody does, so
    // they belong on a desk rather than in a report.
    const expenses = await one(
      `SELECT COUNT(*) AS n, COALESCE(SUM(claimed_amount), 0) AS amount,
              COALESCE(MAX(days_waiting), 0) AS oldest
         FROM v_site_expense WHERE (? IS NULL OR branch_id = ?) AND status = 'SUBMITTED'`,
      [bId || null, bId || null]);

    // what has come back to a site to be changed — the only PRNs and
    // claims that need the site's own hands, so the only ones its menu
    // counts. What is waiting on an approver is counted in Approvals.
    const indentsSentBack = await many(
      `SELECT i.id, i.doc_no, s.id AS site_id
         FROM indents i JOIN sites s ON s.id = i.site_id
        WHERE i.status = 'RETURNED' ${w} ORDER BY i.created_at`, p);
    const expensesSentBack = await many(
      `SELECT expense_id AS id, doc_no, site_id FROM v_site_expense
        WHERE (? IS NULL OR branch_id = ?) AND status = 'RETURNED'`,
      [bId || null, bId || null]);

    res.json({
      amendmentDue, awaitingBoq, boqDrafts, indentsWaiting: submitted,
      expensesWaiting: Number(expenses.n),
      expensesWaitingValue: Number(expenses.amount),
      expensesOldestDays: Number(expenses.oldest),
      indentsSentBack, expensesSentBack,
    });
  })
);

/**
 * What has moved on Planning's own documents — sites, work orders and
 * BOQs — newest first, for the "live movement" fold on Planning's desk.
 * Straight from the audit log, so it is exactly what History records.
 */
router.get('/planning-feed',
  validate(z.object({ branchId: z.coerce.number().int().positive().optional() }), 'query'),
  wrap(async (req, res) => {
    const bId = req.query.branchId;
    const rows = await many(
      `SELECT a.id, a.entity, a.entity_id, a.doc_no, a.action, a.detail, a.created_at,
              u.name AS by_name, COALESCE(s.name, bs.name, ws.name) AS site_name,
              COALESCE(s.id, b.site_id, w.site_id) AS site_id
         FROM audit_log a
         LEFT JOIN users u ON u.id = a.user_id
         LEFT JOIN sites s        ON a.entity = 'SITE' AND s.id = a.entity_id
         LEFT JOIN boqs b         ON a.entity = 'BOQ'  AND b.id = a.entity_id
         LEFT JOIN sites bs       ON bs.id = b.site_id
         LEFT JOIN work_orders w  ON a.entity = 'WO'   AND w.id = a.entity_id
         LEFT JOIN sites ws       ON ws.id = w.site_id
        WHERE a.entity IN ('SITE', 'WO', 'BOQ')
          ${bId ? 'AND COALESCE(s.branch_id, b.branch_id, w.branch_id) = ?' : ''}
        ORDER BY a.id DESC LIMIT 12`, bId ? [bId] : []);
    res.json(rows);
  })
);


/* ==================================================================
 *  Progress, line by line (design/prototype: SCR.Progress, siteFlow).
 *
 *  For each work order line: how much has been indented against the
 *  estimate, how much of that has been received at site, how much of
 *  what was received has been consumed, and how much of what was
 *  indented has been billed. Received and consumed follow the line's
 *  main item (its first BOQ item with a quantity per unit) and are put
 *  back into the client's units, the same item the drill-down shows.
 *  Percentages only: site screens carry no money, so the totals are
 *  weighted by value here and only the percentage leaves.
 * ================================================================== */
const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;

async function siteFlow(siteId) {
  const boq = await one(
    `SELECT id, status FROM boqs WHERE site_id = ? ORDER BY id DESC LIMIT 1`, [siteId]);
  if (!boq || boq.status !== 'LOCKED') return { boq, rows: [] };
  const [lines, mains, asked] = await Promise.all([
    many(`SELECT bl.wo_line_id, bl.sno, bl.description, bl.uom, bl.rate, bl.boq_qty, bl.indented_qty, bl.billed_qty,
                 (SELECT MAX(v.effective_est) FROM v_boq_wo_line v JOIN boq_wo_lines b2 ON b2.id = v.boq_wo_line_id
                   WHERE b2.boq_id = ? AND b2.wo_line_id = bl.wo_line_id) AS est
            FROM v_billing_line bl WHERE bl.site_id = ?`, [boq.id, siteId]),
    many(`SELECT bwl.wo_line_id, bl.item_id, bl.item_qty, bl.sno, it.code, it.name, u.code AS uom
            FROM boq_lines bl JOIN boq_wo_lines bwl ON bwl.id = bl.boq_wo_line_id
            JOIN items it ON it.id = bl.item_id JOIN uoms u ON u.id = it.uom_id
           WHERE bl.boq_id = ? AND bl.item_qty > 0 ORDER BY bwl.wo_line_id, bl.id`, [boq.id]),
    many(`SELECT bwl.wo_line_id, il.indent_id, il.item_id, SUM(il.qty) AS q
            FROM indent_lines il JOIN boq_lines bl ON bl.id = il.boq_line_id
            JOIN boq_wo_lines bwl ON bwl.id = bl.boq_wo_line_id JOIN indents i ON i.id = il.indent_id
           WHERE i.site_id = ? AND i.kind = 'DEMAND' AND i.status = 'APPROVED'
           GROUP BY bwl.wo_line_id, il.indent_id, il.item_id`, [siteId]),
  ]);
  const ids = [...new Set(asked.map((a) => a.indent_id))];
  const [flow, used] = await Promise.all([
    ids.length ? many(`SELECT indent_id, item_id, at_site_qty FROM v_indent_item_flow WHERE indent_id IN (?)`, [ids]) : [],
    many(`SELECT item_id, consumed_qty FROM v_site_consumption WHERE site_id = ?`, [siteId]),
  ]);
  const main = new Map();
  for (const m of mains) if (!main.has(m.wo_line_id)) main.set(m.wo_line_id, m);
  const atSite = new Map(flow.map((f) => [`${f.indent_id}:${f.item_id}`, N(f.at_site_qty)]));
  const askedOf = new Map();
  for (const a of asked) { const k = `${a.indent_id}:${a.item_id}`; askedOf.set(k, (askedOf.get(k) || 0) + N(a.q)); }
  // received of each line's main item, its share of each PRN's receipt
  const rxItem = new Map();
  for (const l of lines) {
    const m = main.get(l.wo_line_id); if (!m) continue;
    let rx = 0;
    for (const a of asked.filter((x) => x.wo_line_id === l.wo_line_id && x.item_id === m.item_id)) {
      const k = `${a.indent_id}:${a.item_id}`;
      rx += (atSite.get(k) || 0) * (askedOf.get(k) ? N(a.q) / askedOf.get(k) : 0);
    }
    rxItem.set(l.wo_line_id, rx);
  }
  const rxOfItem = new Map();
  for (const l of lines) { const m = main.get(l.wo_line_id); if (m) rxOfItem.set(m.item_id, (rxOfItem.get(m.item_id) || 0) + (rxItem.get(l.wo_line_id) || 0)); }
  const usedOf = new Map(used.map((u) => [u.item_id, Math.max(0, N(u.consumed_qty))]));
  const rows = lines.map((l) => {
    const m = main.get(l.wo_line_id);
    const iq = m ? N(m.item_qty) || 1 : 1;
    const rxI = rxItem.get(l.wo_line_id) || 0;
    const tot = m ? rxOfItem.get(m.item_id) || 0 : 0;
    const consI = m && tot > 0 ? (usedOf.get(m.item_id) || 0) * (rxI / tot) : 0;
    const est = N(l.est) || N(l.boq_qty);
    return {
      woLineId: l.wo_line_id, ln: l.sno, desc: l.description, uom: l.uom, rate: N(l.rate),
      est: r3(est), ind: r3(l.indented_qty), rx: r3(rxI / iq), cons: r3(consI / iq), billed: r3(l.billed_qty),
      over: N(l.indented_qty) > est + 0.0005,
      item: m ? { id: m.item_id, code: m.code, name: m.name, uom: m.uom } : null,
    };
  }).filter((r) => r.est > 0 || r.ind > 0)
    .sort((a, b) => String(a.ln).localeCompare(String(b.ln), undefined, { numeric: true }));
  return { boq, rows };
}

router.get('/site/:siteId/flow', wrap(async (req, res) => {
  const site = await one(`SELECT id, name FROM sites WHERE id = ?`, [req.params.siteId]);
  if (!site) throw notFound('No such site');
  const { boq, rows } = await siteFlow(site.id);
  const v = (k) => rows.reduce((t, r) => t + r[k] * r.rate, 0);
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);
  const T = { est: v('est'), ind: v('ind'), rx: v('rx'), cons: v('cons'), billed: v('billed') };
  res.json({
    site, ready: !!boq && boq.status === 'LOCKED',
    totals: { ind: pct(T.ind, T.est), rx: pct(T.rx, T.ind), cons: pct(T.cons, T.rx), billed: pct(T.billed, T.ind) },
    rows: rows.map(({ rate, ...r }) => r),
  });
}));

/** The documents behind one stage of one line. */
router.get('/site/:siteId/flow/:woLineId/:stage', wrap(async (req, res) => {
  const siteId = Number(req.params.siteId); const wl = Number(req.params.woLineId);
  const { rows } = await siteFlow(siteId);
  const row = rows.find((r) => r.woLineId === wl);
  if (!row) throw notFound('That line is not on this site');
  const it = row.item?.id || 0;
  let docs = [];
  if (req.params.stage === 'ind') {
    docs = await many(
      `SELECT i.id, i.doc_no, i.indent_date, i.status, it.name AS item_name, u.code AS uom, il.qty, ru.name AS by_name
         FROM indent_lines il JOIN boq_lines bl ON bl.id = il.boq_line_id
         JOIN boq_wo_lines bwl ON bwl.id = bl.boq_wo_line_id JOIN indents i ON i.id = il.indent_id
         JOIN items it ON it.id = il.item_id JOIN uoms u ON u.id = it.uom_id LEFT JOIN users ru ON ru.id = i.raised_by
        WHERE i.site_id = ? AND bwl.wo_line_id = ? AND i.kind = 'DEMAND' AND i.status <> 'DRAFT'
        ORDER BY i.indent_date DESC, i.id DESC`, [siteId, wl]);
  } else if (req.params.stage === 'rx') {
    docs = await many(
      `SELECT m.id, m.moved_on, m.ref_no, m.qty, m.kind, m.by_name,
              COALESCE(f.name, g.supplier_name) AS from_name
         FROM v_stock_movement m
         LEFT JOIN delivery_challans dc ON m.ref_type = 'DC' AND dc.id = m.ref_id
         LEFT JOIN sites f ON f.id = dc.from_site_id
         LEFT JOIN v_grn_status g ON m.ref_type = 'GRN' AND g.grn_id = m.ref_id
        WHERE m.site_id = ? AND m.item_id = ? AND m.qty > 0 AND m.kind IN ('GRN', 'DC_IN')
        ORDER BY m.moved_on DESC, m.id DESC`, [siteId, it]);
  } else if (req.params.stage === 'cons') {
    docs = await many(
      `SELECT e.source, e.doc_id, e.doc_no, e.event_date, e.person, e.qty, u.name AS by_name
         FROM v_consumption_event e LEFT JOIN users u ON u.id = e.recorded_by
        WHERE e.site_id = ? AND e.item_id = ? ORDER BY e.event_date DESC, e.doc_id DESC`, [siteId, it]);
  } else if (req.params.stage === 'billed') {
    docs = await many(
      `SELECT b.id, b.doc_no, b.bill_date, b.status, SUM(l.qty) AS qty
         FROM bill_lines l JOIN bills b ON b.id = l.bill_id
        WHERE l.wo_line_id = ? AND b.status <> 'CANCELLED'
        GROUP BY b.id ORDER BY b.bill_date DESC, b.id DESC`, [wl]);
  } else throw notFound('No such stage');
  res.json({ row, docs });
}));

module.exports = router;
module.exports.siteFlow = siteFlow;
