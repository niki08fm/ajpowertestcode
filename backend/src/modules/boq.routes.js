'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { nextDocNo } = require('../lib/docNo');
const { log } = require('../lib/audit');
const { conflict, notFound, badRequest } = require('../lib/errors');
const chain = require('../lib/approvals');
const { plural } = require('../lib/words');

/**
 * The BOQ. Each work order line prepared as items from the master.
 *
 *   BOQ qty = item qty x the work order line quantity  (calculated)
 *   Est qty = what Planning expects to procure          (typed)
 *
 * It cannot be submitted until every work order line is prepared, and
 * until it is submitted it saves as a draft. Submitting asks one
 * question — may the site indent past the estimate, and by how much —
 * and that answer governs every indent raised afterwards.
 */

/** 0 -> a, 25 -> z, 26 -> aa. Sub-line numbering under a work order line. */
function suffix(i) {
  let s = '';
  let n = i + 1;
  while (n > 0) { s = String.fromCharCode(97 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
const round3 = (n) => Math.round(Number(n) * 1000) / 1000;

async function loadBoq(boqId) {
  const boq = await one(
    `SELECT b.*, s.name AS site_name, s.code AS site_code, c.name AS client_name,
            wo.doc_no AS wo_doc_no, wo.client_wo_no, v.state, v.prepared_count,
            v.wo_line_count, v.over_line_count, v.worst_over_pct
       FROM boqs b
       JOIN sites s ON s.id = b.site_id
       LEFT JOIN clients c ON c.id = s.client_id
       JOIN work_orders wo ON wo.id = b.work_order_id
       LEFT JOIN v_boq_status v ON v.boq_id = b.id
      WHERE b.id = ?`, [boqId]
  );
  if (!boq) throw notFound('No such BOQ');
  return boq;
}

/* ------------------------------------------------------------- list */
router.get('/',
  validate(z.object({ branchId: z.coerce.number().int().positive().optional() }), 'query'),
  wrap(async (req, res) => {
  const bId = req.query.branchId;
  const rowsPromise = many(
    `SELECT b.id, b.doc_no, b.status, b.over_allow, b.over_pct, b.created_at, b.amended_on,
            s.id AS site_id, s.name AS site_name, wo.doc_no AS wo_doc_no, wo.client_wo_no,
            br.name AS branch_name,
            GREATEST(b.created_at, COALESCE(b.amended_on, b.created_at), COALESCE(ac.waiting_since, b.created_at)) AS last_change,
            v.state, v.prepared_count, v.wo_line_count, v.over_line_count, v.worst_over_pct,
            (SELECT COUNT(*) FROM boq_lines bl WHERE bl.boq_id = b.id) AS line_count,
            -- for the BOQ time report: when the work order came, when the
            -- BOQ last went for approval, and how often it was sent back
            wo.created_at AS wo_at, b.submitted_at,
            (SELECT COUNT(*) FROM approval_chain_events e
              WHERE e.chain_id = ac.id AND e.action = 'RETURNED') AS returns,
            -- where it is with its approvers, and why it came back if it
            -- did, so the list can say "with the GM" or "sent back"
            -- without opening every BOQ
            ac.status AS approval_status, ac.level AS approval_level,
            ac.waiting_since AS approval_since, gu.name AS gm_name,
            (SELECT e.note FROM approval_chain_events e
              WHERE e.chain_id = ac.id AND e.action = 'RETURNED'
              ORDER BY e.id DESC LIMIT 1) AS returned_note,
            (SELECT u.name FROM approval_chain_events e JOIN users u ON u.id = e.user_id
              WHERE e.chain_id = ac.id AND e.action = 'RETURNED'
              ORDER BY e.id DESC LIMIT 1) AS returned_by
       FROM boqs b
       JOIN sites s ON s.id = b.site_id
       JOIN work_orders wo ON wo.id = b.work_order_id
       LEFT JOIN branches br ON br.id = b.branch_id
       LEFT JOIN v_boq_status v ON v.boq_id = b.id
       LEFT JOIN approval_chains ac ON ac.doc_type = 'BOQ' AND ac.doc_id = b.id
       LEFT JOIN users gu ON gu.id = s.gm_user_id
      ${bId ? 'WHERE b.branch_id = ?' : ''} ORDER BY b.created_at DESC`,
    bId ? [bId] : []
  );
  // work orders with no BOQ yet: nothing can be indented against these
  const waitingPromise = many(
    `SELECT wo.id AS work_order_id, wo.doc_no, wo.client_wo_no, wo.created_at AS wo_at,
            s.id AS site_id, s.name AS site_name, v.line_count, v.wo_value, c.name AS client_name
       FROM work_orders wo
       JOIN sites s ON s.id = wo.site_id
       LEFT JOIN clients c ON c.id = s.client_id
       LEFT JOIN v_work_order_value v ON v.work_order_id = wo.id
       LEFT JOIN boqs b ON b.work_order_id = wo.id
      WHERE b.id IS NULL ${bId ? 'AND wo.branch_id = ?' : ''} ORDER BY s.name`,
    bId ? [bId] : []
  );
  const [rows, waiting] = await Promise.all([rowsPromise, waitingPromise]);
  res.json({ boqs: rows, awaitingPreparation: waiting });
}));

/* ---------------------------------------------------------- prepare */
/** Open (or reopen) the draft for a work order. */
router.post('/prepare',
  validate(z.object({ workOrderId: z.coerce.number().int().positive() })),
  wrap(async (req, res) => {
    const wo = await one(
      `SELECT wo.*, s.name AS site_name FROM work_orders wo
         JOIN sites s ON s.id = wo.site_id
        WHERE wo.id = ?`, [req.body.workOrderId]
    );
    if (!wo) throw notFound('No such work order');
    const existing = await one(`SELECT id, doc_no, status FROM boqs WHERE work_order_id = ?`, [wo.id]);
    if (existing) {
      if (existing.status === 'LOCKED') throw conflict(`${existing.doc_no} is already locked`, { boqId: existing.id });
      return res.json({ boqId: existing.id, docNo: existing.doc_no, resumed: true });
    }
    const out = await tx(async (conn) => {
      const docNo = await nextDocNo(conn, 'BOQ');
      const r = await run(
        `INSERT INTO boqs (doc_no, site_id, branch_id, work_order_id, status, created_by)
         VALUES (?, ?, ?, ?, 'DRAFT', ?)`,
        [docNo, wo.site_id, wo.branch_id, wo.id, req.user?.id || null], conn
      );
      await log(conn, { entity: 'BOQ', entityId: r.insertId, docNo, action: 'Started', detail: wo.site_name, user: req.user });
      return { boqId: r.insertId, docNo, resumed: false };
    });
    res.status(201).json(out);
  })
);

/** The whole sheet: every work order line, with whatever is prepared under it. */
router.get('/:id', wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);
  const woLines = await many(
    // qty is the effective quantity — contracted plus whatever an
    // amendment has moved it by — so the preparation sheet and the
    // amend sheet can never show two numbers for the same line
    `SELECT wol.id AS wo_line_id, wol.sno, wol.description, u.code AS uom,
            wol.qty AS contracted_qty,
            COALESCE(bwl.var_qty, 0) AS var_qty,
            (wol.qty + COALESCE(bwl.var_qty, 0)) AS qty,
            (SELECT a.doc_no FROM boq_amendments a WHERE a.id = wol.amendment_id) AS added_by,
            bwl.id AS boq_wo_line_id,
            COALESCE(bwl.est_qty, 0) AS contracted_est,
            (COALESCE(bwl.est_qty, 0) + COALESCE(bwl.var_qty, 0)) AS est_qty
       FROM work_order_lines wol
       JOIN uoms u ON u.id = wol.uom_id
       LEFT JOIN boq_wo_lines bwl ON bwl.wo_line_id = wol.id AND bwl.boq_id = ?
      WHERE wol.work_order_id = ? ORDER BY wol.sno`,
    [boq.id, boq.work_order_id]
  );
  const lines = await many(`SELECT * FROM v_boq_line_status WHERE boq_id = ? ORDER BY sno`, [boq.id]);
  // PRNs raised per component: a component with one cannot be removed
  const prnBy = new Map((await many(
    `SELECT il.boq_line_id, COUNT(DISTINCT il.indent_id) AS n
       FROM indent_lines il JOIN boq_lines bl ON bl.id = il.boq_line_id
      WHERE bl.boq_id = ? GROUP BY il.boq_line_id`, [boq.id]
  )).map((r) => [r.boq_line_id, Number(r.n)]));
  // the makes of each item, in order of preference
  const prefs = await many(
    `SELECT m.boq_line_id, m.make_id, m.pref, mk.name FROM boq_line_makes m
       JOIN boq_lines bl ON bl.id = m.boq_line_id JOIN makes mk ON mk.id = m.make_id
      WHERE bl.boq_id = ? ORDER BY m.boq_line_id, m.pref`, [boq.id]);
  // every make each item may come in, to choose from
  const opts = await many(
    `SELECT im.item_id, mk.id, mk.name FROM item_makes im JOIN makes mk ON mk.id = im.make_id
      WHERE im.item_id IN (SELECT item_id FROM boq_lines WHERE boq_id = ?) ORDER BY mk.name`, [boq.id]);
  const byWo = new Map();
  for (const l of lines) {
    l.prn_count = prnBy.get(l.boq_line_id) || 0;
    l.makes = prefs.filter((p) => p.boq_line_id === l.boq_line_id).map((p) => ({ id: p.make_id, name: p.name, pref: p.pref }));
    l.make_options = opts.filter((o) => o.item_id === l.item_id).map((o) => ({ id: o.id, name: o.name }));
    if (!byWo.has(l.wo_line_id)) byWo.set(l.wo_line_id, []);
    byWo.get(l.wo_line_id).push(l);
  }
  res.json({
    id: boq.id, docNo: boq.doc_no, status: boq.status, state: boq.state,
    site: { id: boq.site_id, name: boq.site_name, code: boq.site_code },
    client: boq.client_name, workOrder: { docNo: boq.wo_doc_no, clientWoNo: boq.client_wo_no },
    policy: { overAllow: !!boq.over_allow, overPct: boq.over_pct },
    prepared: boq.prepared_count, ofLines: boq.wo_line_count,
    remaining: (boq.wo_line_count || 0) - (boq.prepared_count || 0),
    overLines: boq.over_line_count, worstOverPct: boq.worst_over_pct,
    // a work order amendment with its approvers, or sent back to Planning
    openAmendment: await one(`SELECT id, doc_no AS docNo, status FROM boq_amendments WHERE boq_id = ? AND status IN ('SUBMITTED','RETURNED') ORDER BY id DESC LIMIT 1`, [boq.id]),
    amendedOn: boq.amended_on,
    woLines: woLines.map((w) => ({ ...w, items: byWo.get(w.wo_line_id) || [] })),
    // whose desk it is on and at which level, with names
    approval: await chain.trail('BOQ', boq.id, req.user?.id),
  });
}));

/**
 * Save one work order line's preparation. Replaces whatever was there.
 * The whole line goes in one transaction: a half-saved line is worse
 * than an unsaved one.
 */
router.put('/:id/wo-line/:woLineId',
  validate(z.object({
    estQty: z.coerce.number().min(0),
    items: z.array(z.object({
      itemId: z.coerce.number().int().positive(),
      makeId: z.coerce.number().int().positive().nullable().optional(),
      // makes in order of preference: the first is Preference 1
      makeIds: z.array(z.coerce.number().int().positive()).max(10).optional(),
      itemQty: z.coerce.number().positive(),
      estQty: z.coerce.number().min(0).optional(),   // set only when typed over
    })).min(1).max(200),
  })),
  wrap(async (req, res) => {
    const boq = await loadBoq(req.params.id);
    if (boq.status === 'LOCKED') throw conflict('This BOQ is locked — change it through an amendment');
    if (boq.status === 'SUBMITTED') throw conflict('This BOQ is with its approvers — it cannot change until they approve it or send it back');
    const wol = await one(
      `SELECT * FROM work_order_lines WHERE id = ? AND work_order_id = ?`,
      [req.params.woLineId, boq.work_order_id]
    );
    if (!wol) throw notFound('That line is not on this work order');
    // an RA (rate only) line has no quantity to estimate from; an
    // estimate there is optional and only counts under a hard stop
    const rateOnly = Number(wol.qty) === 0;
    if (!rateOnly && !(req.body.estQty > 0)) throw badRequest('Enter the estimated quantity on the work order line');

    const seen = new Set();
    for (const it of req.body.items) {
      if (seen.has(it.itemId)) throw badRequest('The same item is on this line twice — change its item quantity instead');
      seen.add(it.itemId);
    }

    await tx(async (conn) => {
      await run(
        `INSERT INTO boq_wo_lines (boq_id, wo_line_id, est_qty) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE est_qty = VALUES(est_qty)`,
        [boq.id, wol.id, req.body.estQty], conn
      );
      const bwl = await one(`SELECT id FROM boq_wo_lines WHERE boq_id = ? AND wo_line_id = ?`,
        [boq.id, wol.id], conn);

      await run(`DELETE FROM boq_lines WHERE boq_wo_line_id = ?`, [bwl.id], conn);

      let i = 0;
      for (const it of req.body.items) {
        const item = await one(`SELECT id, uom_id FROM items WHERE id = ? AND status = 'ACTIVE'`, [it.itemId], conn);
        if (!item) throw badRequest('One of those items is not in the master');
        const makes = [...new Set(it.makeIds || (it.makeId ? [it.makeId] : []))];
        for (const mk of makes) {
          const okMake = await one(`SELECT 1 AS ok FROM item_makes WHERE item_id = ? AND make_id = ?`,
            [it.itemId, mk], conn);
          if (!okMake) throw badRequest('That make is not approved for that item');
        }
        const boqQty = round3(it.itemQty * Number(wol.qty));
        const manual = it.estQty !== undefined && it.estQty !== null;
        const estQty = manual ? round3(it.estQty) : round3(it.itemQty * req.body.estQty);
        await run(
          `INSERT INTO boq_lines (boq_id, boq_wo_line_id, sno, item_id, make_id, uom_id,
                                  item_qty, boq_qty, est_qty, est_manual)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [boq.id, bwl.id, `${wol.sno}${suffix(i++)}`, it.itemId, makes[0] || null, item.uom_id,
           it.itemQty, boqQty, estQty, manual ? 1 : 0], conn
        );
        const lineId = (await one(`SELECT id FROM boq_lines WHERE boq_wo_line_id = ? AND item_id = ?`, [bwl.id, it.itemId], conn)).id;
        for (const [n, mk] of makes.entries()) {
          await run(`INSERT INTO boq_line_makes (boq_line_id, make_id, pref) VALUES (?, ?, ?)`, [lineId, mk, n + 1], conn);
        }
      }
      await log(conn, {
        entity: 'BOQ', entityId: boq.id, docNo: boq.doc_no, action: 'Line prepared',
        detail: `WO line ${wol.sno} · ${plural(req.body.items.length, 'item')}`, user: req.user,
      });
    });

    const status = await one(`SELECT * FROM v_boq_status WHERE boq_id = ?`, [boq.id]);
    res.json({
      ok: true,
      prepared: status.prepared_count, ofLines: status.wo_line_count,
      remaining: status.wo_line_count - status.prepared_count,
    });
  })
);

router.delete('/:id/wo-line/:woLineId', wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);
  if (boq.status === 'LOCKED') throw conflict('This BOQ is locked — change it through an amendment');
  if (boq.status === 'SUBMITTED') throw conflict('This BOQ is with its approvers — it cannot change until they approve it or send it back');
  const raised = await one(
    `SELECT COUNT(*) AS n FROM indent_lines il
       JOIN boq_lines bl ON bl.id = il.boq_line_id
       JOIN boq_wo_lines bwl ON bwl.id = bl.boq_wo_line_id
      WHERE bwl.boq_id = ? AND bwl.wo_line_id = ?`, [boq.id, req.params.woLineId]);
  if (Number(raised.n)) throw conflict('A PRN has been raised against this line, so it cannot come off the BOQ');
  await run(`DELETE FROM boq_wo_lines WHERE boq_id = ? AND wo_line_id = ?`, [boq.id, req.params.woLineId]);
  res.json({ ok: true });
}));

/**
 * Take one component (an item) off a work order line, while the BOQ is
 * being prepared or after it was sent back. A locked BOQ changes only
 * through an amendment, and a PRN stands on its BOQ line, so that stays.
 */
router.delete('/:id/line/:boqLineId', wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);
  if (boq.status === 'LOCKED') throw conflict('This BOQ is locked — change it through an amendment');
  if (boq.status === 'SUBMITTED') throw conflict('This BOQ is with its approvers — it cannot change until they approve it or send it back');
  await tx(async (conn) => {
    const bl = await one(
      `SELECT bl.*, i.name AS item_name FROM boq_lines bl JOIN items i ON i.id = bl.item_id
        WHERE bl.id = ? AND bl.boq_id = ?`, [req.params.boqLineId, boq.id], conn);
    if (!bl) throw notFound('That item is not on this BOQ');
    const prns = await one(`SELECT COUNT(DISTINCT indent_id) AS n FROM indent_lines WHERE boq_line_id = ?`, [bl.id], conn);
    if (Number(prns.n)) {
      throw conflict(`${bl.item_name} has ${Number(prns.n) === 1 ? 'a PRN' : `${prns.n} PRNs`} raised against it, so it cannot be removed`);
    }
    const used = await one(
      `SELECT (SELECT COUNT(*) FROM consumption_lines WHERE boq_line_id = ?)
            + (SELECT COUNT(*) FROM boq_amendment_lines WHERE boq_line_id = ?) AS n`, [bl.id, bl.id], conn);
    if (Number(used.n)) throw conflict(`${bl.item_name} is already used in consumption or an amendment, so it cannot be removed`);
    await run(`DELETE FROM boq_lines WHERE id = ?`, [bl.id], conn);
    await log(conn, {
      entity: 'BOQ', entityId: boq.id, docNo: boq.doc_no, action: 'Item removed',
      detail: `${bl.sno} · ${bl.item_name}`, user: req.user,
    });
  });
  res.json({ ok: true });
}));

/* ------------------------------------------------------------ submit */
router.post('/:id/submit',
  validate(z.object({
    // not said: no ceiling, the same default the send dialog offers.
    // 0 with overAllow true means no ceiling at all
    overAllow: z.boolean().default(true),
    overPct: z.coerce.number().min(0).max(500).default(0),
    note: z.string().trim().max(500).optional(),
  })),
  wrap(async (req, res) => {
    const boq = await loadBoq(req.params.id);
    if (boq.status === 'LOCKED') throw conflict('Already locked');
    if (boq.status === 'SUBMITTED') throw conflict('Already waiting for approval');
    if (boq.prepared_count !== boq.wo_line_count) {
      throw badRequest(
        (boq.wo_line_count - boq.prepared_count === 1 ? '1 work order line is not prepared yet'
          : `${boq.wo_line_count - boq.prepared_count} work order lines are not prepared yet`),
        { prepared: boq.prepared_count, ofLines: boq.wo_line_count }
      );
    }
    const { overAllow, overPct } = req.body;
    // Submitting no longer locks it. The BOQ is what every indent,
    // order and bill on this site is measured against, so it is signed
    // twice — the site's GM, then Management — and it locks on the
    // second signature. The beyond-estimate policy travels with it, so
    // what is being approved includes how far over the estimate the
    // site may go.
    await tx(async (conn) => {
      await run(
        `UPDATE boqs SET status='SUBMITTED', over_allow=?, over_pct=?, submitted_at=NOW()
          WHERE id=? AND status='DRAFT'`,
        [overAllow ? 1 : 0, overAllow ? overPct : 0, boq.id], conn
      );
      await chain.open(conn, { docType: 'BOQ', docId: boq.id, docNo: boq.doc_no,
        branchId: boq.branch_id, siteId: boq.site_id, userId: req.user?.id });
      await log(conn, {
        entity: 'BOQ', entityId: boq.id, docNo: boq.doc_no, action: 'Sent for approval',
        detail: `beyond estimate: ${overAllow ? (overPct ? `${overPct}% allowed` : 'allowed, no ceiling') : 'not allowed'}${req.body.note ? ` · note: ${req.body.note}` : ''}`,
        user: req.user,
      });
    });
    res.json({
      ok: true, docNo: boq.doc_no, status: 'SUBMITTED',
      message: `${boq.doc_no} is with the site GM for approval; it locks once Management approves too`,
      policy: { overAllow, overPct: overAllow ? overPct : 0 },
    });
  })
);

/**
 * Sign, or send back.
 *
 * A BOQ that is sent back returns to draft, because the only reason to
 * send one back is to change a line on it — and changing a line is
 * something only a draft allows.
 */
router.post('/:id/decide',
  validate(z.object({
    action: z.enum(['APPROVED', 'RETURNED']), both: z.boolean().optional(),
    note: z.string().trim().max(500).optional(),
  })),
  wrap(async (req, res) => {
    const boq = await one(`SELECT * FROM boqs WHERE id = ?`, [req.params.id]);
    if (!boq) throw notFound('No such BOQ');
    if (boq.status !== 'SUBMITTED') {
      throw conflict(`This BOQ is ${boq.status.toLowerCase()}, not waiting for approval`);
    }
    if (req.body.action === 'RETURNED' && (req.body.note || '').trim().length < 5) {
      throw badRequest('Say why it is going back');
    }
    let step;
    await tx(async (conn) => {
      step = await chain.decide(conn, { docType: 'BOQ', docId: boq.id,
        action: req.body.action, userId: req.user?.id, note: req.body.note, both: req.body.both });
      const status = req.body.action === 'RETURNED' ? 'DRAFT'
        : step.done ? 'LOCKED' : 'SUBMITTED';
      await run(`UPDATE boqs SET status = ? WHERE id = ?`, [status, boq.id], conn);
      await log(conn, { entity: 'BOQ', entityId: boq.id, docNo: boq.doc_no,
        action: req.body.action === 'RETURNED' ? 'Returned to draft'
          : step.done ? 'Approved and locked' : 'Signed by the GM',
        detail: req.body.note, user: req.user });
    });
    res.json({
      ok: true,
      status: req.body.action === 'RETURNED' ? 'DRAFT' : step.done ? 'LOCKED' : 'SUBMITTED',
      level: step.level, levels: step.levels, done: step.done,
      message: req.body.action === 'RETURNED'
        ? `${boq.doc_no} is back in draft with planning`
        : step.done
          ? `${boq.doc_no} is approved and locked — the site can raise PRNs against it`
          : `${boq.doc_no} is approved at level 1 (GM) and is now with Management`,
    });
  })
);

/* --------------------------------------------------------- amendment */
/**
 * The work order amendment (WAM, migration 050). What moves after the
 * BOQ is locked is the work order, so the amendment is typed there:
 *
 *   quantity changes  against an existing WORK ORDER LINE — one number,
 *                     and every item under it recomputes on the same
 *                     formula preparation uses:
 *                        boq_qty = item_qty x (contracted qty + amendment)
 *                        est_qty = item_qty x (contracted est + amendment)
 *   new lines         the client's new line (description, unit, qty,
 *                     rates, estimate) with its BOQ items — the BOQ
 *                     amendment — typed the way preparation types them
 *
 * Both go for approval together, as one document: the site's GM, then
 * Management. Nothing moves until the last signature; then the
 * quantities are applied and the new lines are written to the work
 * order and the BOQ. Sent back, it returns to Planning to change and
 * send again. The client's own quantity on an existing line is never
 * touched: an amendment accumulates on boq_wo_lines.var_qty, so the
 * sheet can always show what was contracted next to what it now is.
 */

/** The amendment waiting or sent back on this BOQ, with everything in it. */
async function openAmendment(boqId, conn) {
  const a = await one(`SELECT id FROM boq_amendments WHERE boq_id = ? AND status IN ('SUBMITTED','RETURNED') ORDER BY id DESC LIMIT 1`, [boqId], conn);
  return a ? amendmentOf(a.id, conn) : null;
}

/** One amendment: its quantity changes and its new lines with their items. */
async function amendmentOf(amId, conn) {
  const a = await one(
    `SELECT a.*, u.name AS by_name, b.doc_no AS boq_no, b.site_id, b.branch_id, b.work_order_id, s.name AS site_name,
            wo.doc_no AS wo_doc_no, wo.client_wo_no
       FROM boq_amendments a JOIN boqs b ON b.id = a.boq_id JOIN sites s ON s.id = b.site_id
       JOIN work_orders wo ON wo.id = b.work_order_id LEFT JOIN users u ON u.id = a.created_by
      WHERE a.id = ?`, [amId], conn);
  if (!a) throw notFound('No such amendment');
  const [qtyLines, newLines, items] = await Promise.all([
    many(`SELECT al.id, al.boq_wo_line_id, al.qty, al.from_qty, al.to_qty, v.sno, v.description, v.uom,
                 v.contracted_qty, v.var_qty, v.effective_qty, v.effective_est, v.item_count, v.supply_rate, v.inst_rate
            FROM boq_amendment_lines al JOIN v_boq_wo_line v ON v.boq_wo_line_id = al.boq_wo_line_id
           WHERE al.amendment_id = ? ORDER BY v.sno`, [amId], conn),
    many(`SELECT * FROM boq_amendment_new_lines WHERE amendment_id = ? ORDER BY pos, id`, [amId], conn),
    many(`SELECT ni.*, i.code AS item_code, i.name AS item_name, u.code AS uom
            FROM boq_amendment_new_items ni JOIN boq_amendment_new_lines nl ON nl.id = ni.new_line_id
            JOIN items i ON i.id = ni.item_id JOIN uoms u ON u.id = i.uom_id
           WHERE nl.amendment_id = ? ORDER BY ni.pos, ni.id`, [amId], conn),
  ]);
  const makeIds = [...new Set(items.flatMap((i) => (typeof i.make_ids === 'string' ? JSON.parse(i.make_ids || '[]') : i.make_ids || [])))];
  const makes = makeIds.length ? await many(`SELECT id, name FROM makes WHERE id IN (?)`, [makeIds], conn) : [];
  const opts = items.length ? await many(
    `SELECT im.item_id, m.id, m.name FROM item_makes im JOIN makes m ON m.id = im.make_id WHERE im.item_id IN (?) ORDER BY m.name`,
    [[...new Set(items.map((i) => i.item_id))]], conn) : [];
  const chainRow = await one(`SELECT status, level, levels FROM approval_chains WHERE doc_type = 'AMENDMENT' AND doc_id = ?`, [amId], conn);
  const returned = a.status === 'RETURNED'
    ? await one(`SELECT e.note, e.created_at AS at, u.name AS by_name FROM approval_chain_events e JOIN approval_chains ac ON ac.id = e.chain_id
                   LEFT JOIN users u ON u.id = e.user_id WHERE ac.doc_type = 'AMENDMENT' AND ac.doc_id = ? AND e.action = 'RETURNED' ORDER BY e.id DESC LIMIT 1`, [amId], conn)
    : null;
  return {
    id: a.id, docNo: a.doc_no || `Amendment ${a.id}`, boqId: a.boq_id, boqNo: a.boq_no, status: a.status,
    reason: a.reason, by: a.by_name, at: a.created_at, submittedAt: a.submitted_at, appliedAt: a.applied_at,
    site: { id: a.site_id, name: a.site_name }, branchId: a.branch_id, workOrderId: a.work_order_id,
    workOrder: { docNo: a.wo_doc_no, clientWoNo: a.client_wo_no },
    chain: chainRow ? { status: chainRow.status, level: Number(chainRow.level), levels: Number(chainRow.levels) } : null,
    returned: returned ? { note: returned.note, at: returned.at, by: returned.by_name } : null,
    lines: qtyLines.map((l) => ({
      id: l.id, boqWoLineId: l.boq_wo_line_id, sno: l.sno, description: l.description, uom: l.uom, qty: Number(l.qty),
      // once applied, what it was and what it became; before that, where the line stands now and where this takes it
      from: a.applied_at ? Number(l.from_qty) : Number(l.effective_qty),
      to: a.applied_at ? Number(l.to_qty) : round3(Number(l.effective_qty) + Number(l.qty)),
      items: Number(l.item_count), rate: Number(l.supply_rate) + Number(l.inst_rate),
    })),
    newLines: newLines.map((nl) => ({
      id: nl.id, description: nl.description, uom: nl.uom, qty: Number(nl.qty), supplyRate: Number(nl.supply_rate),
      instRate: Number(nl.inst_rate), estQty: Number(nl.est_qty), woLineId: nl.wo_line_id,
      value: Math.round(Number(nl.qty) * (Number(nl.supply_rate) + Number(nl.inst_rate)) * 100) / 100,
      items: items.filter((i) => i.new_line_id === nl.id).map((i) => {
        const ids = typeof i.make_ids === 'string' ? JSON.parse(i.make_ids || '[]') : i.make_ids || [];
        return {
          itemId: i.item_id, code: i.item_code, name: i.item_name, uom: i.uom, itemQty: Number(i.item_qty),
          estQty: i.est_qty == null ? null : Number(i.est_qty),
          est: i.est_qty == null ? round3(Number(i.item_qty) * Number(nl.est_qty)) : Number(i.est_qty),
          boqQty: round3(Number(i.item_qty) * Number(nl.qty)),
          makeIds: ids, makes: ids.map((id) => makes.find((m) => Number(m.id) === Number(id))).filter(Boolean),
          makeList: opts.filter((o) => o.item_id === i.item_id).map((o) => ({ id: o.id, name: o.name })),
        };
      }),
    })),
  };
}

/** The amend sheet: the BOQ exactly as preparation shows it, and the amendment open on it, if any. */
router.get('/:id/amend-sheet', wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);
  const woLines = await many(
    `SELECT * FROM v_boq_wo_line WHERE boq_id = ? ORDER BY sno`, [boq.id]);
  const items = await many(
    `SELECT s.*, bl.boq_wo_line_id, bl.est_manual
       FROM v_boq_line_status s
       JOIN boq_lines bl ON bl.id = s.boq_line_id
      WHERE s.boq_id = ? ORDER BY s.sno`, [boq.id]);

  res.json({
    boqId: boq.id, docNo: boq.doc_no, state: boq.state, status: boq.status,
    site: { id: boq.site_id, name: boq.site_name, code: boq.site_code },
    workOrder: { docNo: boq.wo_doc_no, clientWoNo: boq.client_wo_no },
    policy: { overAllow: !!boq.over_allow, overPct: boq.over_pct },
    woLines: woLines.map((w) => ({
      ...w,
      items: items.filter((i) => i.boq_wo_line_id === w.boq_wo_line_id),
    })),
    open: await openAmendment(boq.id),
  });
}));

/** Which lines have been indented past their estimate. */
router.get('/:id/over-lines', wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);
  const lines = await many(
    `SELECT * FROM v_boq_line_status WHERE boq_id = ? AND over_qty > 0 ORDER BY sno`, [boq.id]
  );
  res.json({ boqId: boq.id, docNo: boq.doc_no, state: boq.state, lines });
}));

/**
 * Preview: what the sheet becomes if these quantity changes go through.
 * Saves nothing. The screen can show the new quantities beside the
 * present ones before anyone commits to them.
 */
const qtyChange = z.object({
  boqWoLineId: z.coerce.number().int().positive(),
  // a cut is allowed; nothing is a no-op
  qty: z.coerce.number().refine((n) => n !== 0, 'A variation of nothing is not a variation'),
});
const newLine = z.object({
  description: z.string().trim().min(3, 'Type the new line as the client wrote it').max(500),
  uom: z.string().trim().min(1, 'Give the new line a unit').max(12),
  qty: z.coerce.number().min(0),                      // 0: RA, rate only
  supplyRate: z.coerce.number().min(0).default(0),
  instRate: z.coerce.number().min(0).default(0),
  estQty: z.coerce.number().min(0).default(0),
  items: z.array(z.object({
    itemId: z.coerce.number().int().positive(),
    itemQty: z.coerce.number().positive(),
    estQty: z.coerce.number().min(0).nullable().optional(),   // set only when typed over
    makeIds: z.array(z.coerce.number().int().positive()).max(10).optional(),
  })).min(1, 'A new line needs its BOQ items').max(200),
});
const amendBody = z.object({
  reason: z.string().trim().min(5).max(500),
  lines: z.array(qtyChange).default([]),
  newLines: z.array(newLine).max(100).default([]),
}).refine((b) => b.lines.length || b.newLines.length, 'Change a quantity or add a line');
const previewBody = z.object({ lines: z.array(qtyChange).min(1) });

/** Work out the new numbers. Used by the preview and by the save. */
async function projectAmendment(conn, boq, lines) {
  const out = [];
  for (const l of lines) {
    const w = await one(
      `SELECT * FROM v_boq_wo_line WHERE boq_wo_line_id = ? AND boq_id = ?`,
      [l.boqWoLineId, boq.id], conn
    );
    if (!w) throw badRequest('One of those lines is not on this BOQ');

    const newQty = round3(Number(w.effective_qty) + l.qty);
    const newEst = round3(Number(w.effective_est) + l.qty);
    if (newQty <= 0) {
      throw badRequest(
        Number(w.effective_qty) === 0
          ? `Line ${w.sno} is RA, rate only; there is no quantity to cut.`
          : `Line ${w.sno} stands at ${w.effective_qty}; a cut of ${Math.abs(l.qty)} would leave nothing.`,
        { boqWoLineId: w.boq_wo_line_id }
      );
    }

    const kids = await many(
      `SELECT s.*, bl.item_qty AS iq, bl.est_manual, bl.est_qty AS own_est
         FROM v_boq_line_status s
         JOIN boq_lines bl ON bl.id = s.boq_line_id
        WHERE bl.boq_wo_line_id = ? ORDER BY s.sno`, [l.boqWoLineId], conn
    );
    const items = kids.map((k) => {
      const iq = Number(k.iq);
      const newVar = round3(iq * (Number(w.var_qty) + l.qty));
      const newBoqQty = round3(iq * newQty);
      const newEffEst = round3(Number(k.own_est) + newVar);
      return {
        boqLineId: k.boq_line_id, sno: k.sno,
        itemCode: k.item_code, itemName: k.item_name, uom: k.uom,
        itemQty: iq, estManual: !!k.est_manual,
        boqQty: Number(k.boq_qty), newBoqQty,
        effectiveEst: Number(k.effective_est), newEffectiveEst: newEffEst,
        committed: Number(k.committed_qty),
        newVarQty: newVar,
        // a cut can leave a line holding more than it is now estimated for
        goesOver: round3(Math.max(0, Number(k.committed_qty) - newEffEst)),
      };
    });

    out.push({
      boqWoLineId: w.boq_wo_line_id, sno: w.sno, description: w.description, uom: w.uom,
      contractedQty: Number(w.contracted_qty), varQty: Number(w.var_qty),
      fromQty: Number(w.effective_qty), amendBy: l.qty, toQty: newQty,
      fromEst: Number(w.effective_est), toEst: newEst,
      items,
    });
  }
  return out;
}

router.post('/:id/amendments/preview', validate(previewBody), wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);
  if (boq.status !== 'LOCKED') throw badRequest('Only a locked BOQ can be amended');
  const lines = await projectAmendment(null, boq, req.body.lines);
  const over = lines.flatMap((w) => w.items.filter((i) => i.goesOver > 0));
  res.json({ lines, goesOver: over });
}));

/** Every new line is a real line: a unit, an estimate unless it is RA, items from the master with approved makes. */
async function checkNewLines(conn, newLines) {
  for (const [n, nl] of newLines.entries()) {
    const label = `New line ${n + 1}`;
    if (nl.qty > 0 && !(nl.estQty > 0)) throw badRequest(`${label}: type its estimate`);
    const seen = new Set();
    for (const it of nl.items) {
      if (seen.has(it.itemId)) throw badRequest(`${label}: the same item is on it twice — change its item quantity instead`);
      seen.add(it.itemId);
      const item = await one(`SELECT id, name FROM items WHERE id = ? AND status = 'ACTIVE'`, [it.itemId], conn);
      if (!item) throw badRequest(`${label}: one of its items is not in the master`);
      for (const mk of it.makeIds || []) {
        if (!(await one(`SELECT 1 AS ok FROM item_makes WHERE item_id = ? AND make_id = ?`, [it.itemId, mk], conn))) {
          throw badRequest(`${label}: that make is not approved for ${item.name}`);
        }
      }
    }
  }
}

/**
 * Send a work order amendment for approval — or send again one that was
 * sent back (its content is replaced by what is sent now). One at a time
 * on a BOQ: while one is with its approvers, another waits.
 */
router.post('/:id/amendments', validate(amendBody), wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);
  if (boq.status !== 'LOCKED') throw badRequest('Only a locked BOQ can be amended');
  const b = req.body;
  if (new Set(b.lines.map((l) => l.boqWoLineId)).size !== b.lines.length) throw badRequest('A line is changed twice — put the whole change on one row');

  const out = await tx(async (conn) => {
    await one(`SELECT id FROM boqs WHERE id = ? FOR UPDATE`, [boq.id], conn);
    const open = await one(`SELECT id, doc_no, status FROM boq_amendments WHERE boq_id = ? AND status IN ('SUBMITTED','RETURNED') ORDER BY id DESC LIMIT 1`, [boq.id], conn);
    if (open?.status === 'SUBMITTED') throw conflict(`${open.doc_no} is already with its approvers — one amendment at a time`);
    // the numbers it would come to, checked now (a cut cannot leave a line at nothing)
    const projected = await projectAmendment(conn, boq, b.lines);
    await checkNewLines(conn, b.newLines);

    let amId; let docNo;
    if (open) {
      amId = open.id; docNo = open.doc_no;
      await run(`UPDATE boq_amendments SET status = 'SUBMITTED', reason = ?, submitted_at = NOW() WHERE id = ?`, [b.reason, amId], conn);
      await run(`DELETE FROM boq_amendment_lines WHERE amendment_id = ?`, [amId], conn);
      await run(`DELETE FROM boq_amendment_new_lines WHERE amendment_id = ?`, [amId], conn);
    } else {
      docNo = await nextDocNo(conn, 'WAM');
      amId = (await run(
        `INSERT INTO boq_amendments (doc_no, boq_id, status, reason, created_by, submitted_at) VALUES (?, ?, 'SUBMITTED', ?, ?, NOW())`,
        [docNo, boq.id, b.reason, req.user?.id || null], conn)).insertId;
    }
    for (const w of projected) {
      await run(`INSERT INTO boq_amendment_lines (amendment_id, boq_wo_line_id, qty, from_qty, to_qty) VALUES (?, ?, ?, ?, ?)`,
        [amId, w.boqWoLineId, w.amendBy, w.fromQty, w.toQty], conn);
    }
    for (const [n, nl] of b.newLines.entries()) {
      const id = (await run(
        `INSERT INTO boq_amendment_new_lines (amendment_id, pos, description, uom, qty, supply_rate, inst_rate, est_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [amId, n, nl.description, nl.uom, nl.qty, nl.supplyRate, nl.instRate, nl.qty > 0 ? nl.estQty : nl.estQty || 0], conn)).insertId;
      for (const [k, it] of nl.items.entries()) {
        await run(`INSERT INTO boq_amendment_new_items (new_line_id, pos, item_id, item_qty, est_qty, make_ids) VALUES (?, ?, ?, ?, ?, ?)`,
          [id, k, it.itemId, it.itemQty, it.estQty ?? null, JSON.stringify([...new Set(it.makeIds || [])])], conn);
      }
    }
    await chain.open(conn, { docType: 'AMENDMENT', docId: amId, docNo, branchId: boq.branch_id, siteId: boq.site_id, userId: req.user?.id });
    const what = [b.lines.length ? plural(b.lines.length, 'quantity change') : null, b.newLines.length ? plural(b.newLines.length, 'new line') : null].filter(Boolean).join(' · ');
    await log(conn, { entity: 'BOQ', entityId: boq.id, docNo: boq.doc_no, action: open ? 'Amendment sent again' : 'Amendment sent for approval',
      detail: `${docNo} · ${what} · ${b.reason}`, user: req.user });
    return { id: amId, docNo, again: !!open };
  });
  res.status(201).json({
    ok: true, amendmentId: out.id, docNo: out.docNo, status: 'SUBMITTED',
    message: `${out.docNo} ${out.again ? 'sent again' : 'sent for approval'} — the site's GM, then Management. Nothing changes until both approve.`,
  });
}));

/** One amendment, for its sheet and the approval sheet. */
router.get('/amendments/:amId', wrap(async (req, res) => {
  res.json(await amendmentOf(req.params.amId));
}));

/**
 * Write what an approved amendment says: the quantities moved, the new
 * lines put on the work order and the BOQ with their items.
 */
async function applyAmendment(conn, am, user) {
  const boq = await loadBoq(am.boqId);
  // lock the work order lines first so nothing else moves the same var_qty underneath
  for (const l of am.lines) await one(`SELECT id FROM boq_wo_lines WHERE id = ? FOR UPDATE`, [l.boqWoLineId], conn);
  const projected = await projectAmendment(conn, boq, am.lines.map((l) => ({ boqWoLineId: l.boqWoLineId, qty: l.qty })));
  for (const w of projected) {
    await run(`UPDATE boq_amendment_lines SET from_qty = ?, to_qty = ? WHERE amendment_id = ? AND boq_wo_line_id = ?`,
      [w.fromQty, w.toQty, am.id, w.boqWoLineId], conn);
    await run(`UPDATE boq_wo_lines SET var_qty = var_qty + ? WHERE id = ?`, [w.amendBy, w.boqWoLineId], conn);
    // every item under the line recomputed, not incremented, so amending the same line twice cannot drift
    for (const i of w.items) {
      await run(`UPDATE boq_lines SET boq_qty = ?, var_qty = ? WHERE id = ?`, [i.newBoqQty, i.newVarQty, i.boqLineId], conn);
    }
  }
  const added = [];
  for (const nl of am.newLines) {
    await run(`INSERT IGNORE INTO uoms (code, name) VALUES (?, ?)`, [nl.uom, nl.uom], conn);
    const last = await one(`SELECT COALESCE(MAX(sno), 0) AS n FROM work_order_lines WHERE work_order_id = ? FOR UPDATE`, [am.workOrderId], conn);
    const sno = Number(last.n) + 1;
    const wolId = (await run(
      `INSERT INTO work_order_lines (work_order_id, sno, description, uom_id, qty, supply_rate, inst_rate, amendment_id)
       VALUES (?, ?, ?, (SELECT id FROM uoms WHERE code = ?), ?, ?, ?, ?)`,
      [am.workOrderId, sno, nl.description, nl.uom, nl.qty, nl.supplyRate, nl.instRate, am.id], conn)).insertId;
    await run(`UPDATE boq_amendment_new_lines SET wo_line_id = ? WHERE id = ?`, [wolId, nl.id], conn);
    const bwlId = (await run(`INSERT INTO boq_wo_lines (boq_id, wo_line_id, est_qty) VALUES (?, ?, ?)`, [boq.id, wolId, nl.estQty], conn)).insertId;
    for (const [k, it] of nl.items.entries()) {
      const item = await one(`SELECT id, uom_id FROM items WHERE id = ?`, [it.itemId], conn);
      const r = await run(
        `INSERT INTO boq_lines (boq_id, boq_wo_line_id, sno, item_id, make_id, uom_id, item_qty, boq_qty, est_qty, est_manual)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [boq.id, bwlId, `${sno}${suffix(k)}`, it.itemId, it.makeIds[0] || null, item.uom_id, it.itemQty,
         round3(it.itemQty * nl.qty), round3(it.estQty ?? it.itemQty * nl.estQty), it.estQty == null ? 0 : 1], conn);
      for (const [n, mk] of it.makeIds.entries()) {
        await run(`INSERT INTO boq_line_makes (boq_line_id, make_id, pref) VALUES (?, ?, ?)`, [r.insertId, mk, n + 1], conn);
      }
    }
    added.push(`line ${sno} ${nl.description.slice(0, 60)}`);
  }
  await run(`UPDATE boq_amendments SET status = 'APPROVED', applied_at = NOW() WHERE id = ?`, [am.id], conn);
  await run(`UPDATE boqs SET amended_on = CURDATE() WHERE id = ?`, [boq.id], conn);
  await log(conn, {
    entity: 'BOQ', entityId: boq.id, docNo: boq.doc_no, action: 'Amended',
    detail: `${am.docNo} · ${[...projected.map((w) => `line ${w.sno} ${w.fromQty}→${w.toQty}`), ...added.map((x) => `added ${x}`)].join(', ')} · ${am.reason}`,
    user,
  });
}

/** Sign, or send back. On the last signature the amendment is applied. */
router.post('/amendments/:amId/decide',
  validate(z.object({
    action: z.enum(['APPROVED', 'RETURNED']), both: z.boolean().optional(),
    note: z.string().trim().max(500).optional(),
  })),
  wrap(async (req, res) => {
    const pre = await one(`SELECT id, status, doc_no FROM boq_amendments WHERE id = ?`, [req.params.amId]);
    if (!pre) throw notFound('No such amendment');
    if (pre.status !== 'SUBMITTED') throw conflict(`${pre.doc_no} is ${pre.status.toLowerCase()}, not waiting for approval`);
    if (req.body.action === 'RETURNED' && (req.body.note || '').trim().length < 5) throw badRequest('Say why it is going back');
    let step;
    await tx(async (conn) => {
      step = await chain.decide(conn, { docType: 'AMENDMENT', docId: pre.id, action: req.body.action,
        userId: req.user?.id, note: req.body.note, both: req.body.both, enforce: !!req.user });
      const am = await amendmentOf(pre.id, conn);
      if (req.body.action === 'RETURNED') {
        await run(`UPDATE boq_amendments SET status = 'RETURNED' WHERE id = ?`, [pre.id], conn);
        await log(conn, { entity: 'BOQ', entityId: am.boqId, docNo: am.boqNo, action: 'Amendment sent back', detail: `${am.docNo} · ${req.body.note}`, user: req.user });
      } else if (step.done) {
        await applyAmendment(conn, am, req.user);
      } else {
        await log(conn, { entity: 'BOQ', entityId: am.boqId, docNo: am.boqNo, action: 'Amendment signed by the GM', detail: am.docNo, user: req.user });
      }
    });
    const st = await one(`SELECT b.doc_no, v.state, v.over_line_count FROM boq_amendments a JOIN boqs b ON b.id = a.boq_id
                            JOIN v_boq_status v ON v.boq_id = b.id WHERE a.id = ?`, [pre.id]);
    res.json({
      ok: true, status: req.body.action === 'RETURNED' ? 'RETURNED' : step.done ? 'APPROVED' : 'SUBMITTED',
      level: step.level, levels: step.levels, done: step.done, state: st.state, overLines: Number(st.over_line_count),
      message: req.body.action === 'RETURNED' ? `${pre.doc_no} is back with Planning`
        : step.done ? `${pre.doc_no} is approved — the work order and ${st.doc_no} are amended`
          : `${pre.doc_no} is approved by the GM and is now with Management`,
    });
  }));

/** The trail: one entry per amendment, with the lines it moved. */
router.get('/:id/amendments', wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);
  const heads = await many(
    `SELECT a.id, a.doc_no, a.status, a.reason, a.created_at, a.applied_at, u.name AS by_name
       FROM boq_amendments a
       LEFT JOIN users u ON u.id = a.created_by
      WHERE a.boq_id = ? ORDER BY a.id DESC`, [boq.id]
  );
  const added = await many(
    `SELECT nl.amendment_id, nl.description, nl.uom, nl.qty, nl.wo_line_id, wol.sno,
            (SELECT COUNT(*) FROM boq_amendment_new_items ni WHERE ni.new_line_id = nl.id) AS items
       FROM boq_amendment_new_lines nl JOIN boq_amendments a ON a.id = nl.amendment_id
       LEFT JOIN work_order_lines wol ON wol.id = nl.wo_line_id
      WHERE a.boq_id = ? ORDER BY nl.pos, nl.id`, [boq.id]);
  if (!heads.length) return res.json([]);

  const rows = await many(
    `SELECT al.amendment_id, al.qty, al.from_qty, al.to_qty,
            wol.sno, wol.description, u.code AS uom,
            bl.sno AS item_sno, i.code AS item_code, i.name AS item_name
       FROM boq_amendment_lines al
       LEFT JOIN boq_wo_lines bwl     ON bwl.id = al.boq_wo_line_id
       LEFT JOIN work_order_lines wol ON wol.id = bwl.wo_line_id
       LEFT JOIN uoms u               ON u.id = wol.uom_id
       LEFT JOIN boq_lines bl         ON bl.id = al.boq_line_id
       LEFT JOIN items i              ON i.id = bl.item_id
      WHERE al.amendment_id IN (${heads.map(() => '?').join(',')})
      ORDER BY al.id`, heads.map((h) => h.id)
  );

  res.json(heads.map((h) => ({
    id: h.id, docNo: h.doc_no, status: h.status, reason: h.reason, at: h.created_at, appliedAt: h.applied_at, by: h.by_name,
    added: added.filter((x) => x.amendment_id === h.id).map((x) => ({ sno: x.sno, description: x.description, uom: x.uom, qty: Number(x.qty), items: Number(x.items) })),
    lines: rows.filter((r) => r.amendment_id === h.id).map((r) => (
      r.sno !== null
        // the shape since 004: a work order line moved
        ? { kind: 'WO_LINE', sno: r.sno, description: r.description, uom: r.uom,
            qty: r.qty, from: r.from_qty, to: r.to_qty }
        // raised before 004, when an amendment named a single item
        : { kind: 'ITEM', sno: r.item_sno, itemCode: r.item_code, itemName: r.item_name, qty: r.qty }
    )),
  })));
}));

/**
 * Everything that has happened to one BOQ, in one call: the trail of
 * what was done to it, every amendment with the lines it moved, and
 * every indent raised against it.
 */
router.get('/:id/history', wrap(async (req, res) => {
  const boq = await loadBoq(req.params.id);

  const events = await many(
    `SELECT a.action, a.detail, a.created_at, u.name AS by_name
       FROM audit_log a
       LEFT JOIN users u ON u.id = a.user_id
      WHERE a.entity = 'BOQ' AND a.entity_id = ?
      ORDER BY a.id DESC`, [boq.id]
  );

  const indents = await many(
    `SELECT i.id, i.doc_no, i.indent_date, i.needed_by, i.status, i.created_at,
            u.name AS raised_by_name,
            (SELECT COUNT(*) FROM indent_lines il WHERE il.indent_id = i.id) AS line_count,
            (SELECT COALESCE(SUM(il.qty), 0) FROM indent_lines il WHERE il.indent_id = i.id) AS total_qty,
            (SELECT COUNT(*) FROM indent_lines il WHERE il.indent_id = i.id AND il.over_qty > 0) AS over_lines,
            -- how far it has got: delivered to site, or still pending
            p.stage, p.indented_qty, p.at_site_qty, p.to_deliver_qty
       FROM indents i
       LEFT JOIN users u ON u.id = i.raised_by
       LEFT JOIN v_indent_pipeline p ON p.indent_id = i.id
      WHERE i.boq_id = ?
      ORDER BY i.created_at DESC`, [boq.id]
  );

  res.json({
    boqId: boq.id, docNo: boq.doc_no, state: boq.state,
    site: { id: boq.site_id, name: boq.site_name, code: boq.site_code },
    workOrder: { docNo: boq.wo_doc_no, clientWoNo: boq.client_wo_no },
    amendedOn: boq.amended_on,
    events,
    indents: indents.map((r) => ({
      ...r,
      severity: !r.over_lines ? 'none'
        : (boq.over_allow && Number(boq.over_pct) > 0) ? 'warn' : 'bad',
    })),
  });
}));

module.exports = router;
module.exports.amendmentOf = amendmentOf;
