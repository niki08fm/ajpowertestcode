'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { nextDocNo } = require('../lib/docNo');
const { log } = require('../lib/audit');
const { notFound, badRequest, conflict } = require('../lib/errors');
const chain = require('../lib/approvals');
const { makesOfItems, makeFor } = require('../lib/itemMakes');

/** "Meera Iyer (project manager)": whose desk a PRN just landed on. */
const DESK = { PM: 'project manager', GM: 'GM', MANAGEMENT: 'Management' };
async function sentTo(indentId) {
  const t = await chain.trail('PRN', indentId);
  if (!t?.waitingOn) return null;
  const who = t.waitingOnNames.join(' or ');
  return who ? `${who} (${DESK[t.waitingOn]})` : DESK[t.waitingOn];
}
const { plural } = require('../lib/words');

/**
 * Indents. A cart, then a document. Billable: raised against the BOQ.
 * Consumable (CPRN/…): items of the item master, off the BOQ.
 *
 *   DRAFT      editable, and it eats no balance. That last part
 *              matters: a site manager building a cart over three days
 *              must not be silently holding quantity nobody can see.
 *   SUBMITTED  in the queue, and now it holds quantity
 *   APPROVED   committed
 *   RETURNED   sent back, editable again
 *
 * Quantity past the BOQ line's estimate is allowed only where the BOQ
 * says so. How much is past is recorded on the line, so the flag
 * survives a later amendment moving the estimate underneath it.
 */
const round3 = (n) => Math.round(Number(n) * 1000) / 1000;
const EDITABLE = ['DRAFT', 'RETURNED'];

/** Sites with a locked BOQ — the only ones that can be indented against. */
router.get('/sites',
  validate(z.object({ branchId: z.coerce.number().int().positive().optional() }), 'query'),
  wrap(async (req, res) => {
    const bId = req.query.branchId;
    res.json(await many(
      `SELECT s.id, s.code, s.name, b.id AS boq_id, b.doc_no AS boq_doc_no,
              b.over_allow, b.over_pct, v.state, v.over_line_count, v.worst_over_pct
         FROM sites s
         JOIN boqs b ON b.site_id = s.id AND b.status = 'LOCKED'
         LEFT JOIN v_boq_status v ON v.boq_id = b.id
        WHERE s.site_type = 'SITE' AND s.status = 'ACTIVE' ${bId ? 'AND s.branch_id = ?' : ''}
        ORDER BY s.name`,
      bId ? [bId] : []
    ));
  })
);

/** Every BOQ line with the numbers the indent screen shows. */
router.get('/boq/:boqId/lines', wrap(async (req, res) => {
  const ok = await one(`SELECT id FROM boqs WHERE id = ? AND status = 'LOCKED'`, [req.params.boqId]);
  if (!ok) throw notFound('No such BOQ, or it is not locked yet');
  res.json(await many(`SELECT * FROM v_boq_line_status WHERE boq_id = ? ORDER BY sno`, [req.params.boqId]));
}));

/**
 * The same sheet the BOQ was prepared on: work order line, items
 * beneath it, a quantity typed against each. The column beside the
 * estimate is what has already been ordered for that item anywhere on
 * this BOQ — the same switch on 1a and on 2a is one switch to whoever
 * has to buy it, so a per-line balance was never the useful number.
 */
router.get('/boq/:boqId/sheet', wrap(async (req, res) => {
  const boq = await one(
    `SELECT b.*, s.id AS site_id, s.name AS site_name, s.code AS site_code,
            wo.doc_no AS wo_doc_no, wo.client_wo_no
       FROM boqs b
       JOIN sites s ON s.id = b.site_id
       JOIN work_orders wo ON wo.id = b.work_order_id
      WHERE b.id = ? AND b.status = 'LOCKED'`, [req.params.boqId]
  );
  if (!boq) throw notFound('No such BOQ, or it is not locked yet');

  const woLines = await many(
    `SELECT * FROM v_boq_wo_line WHERE boq_id = ? ORDER BY sno`, [boq.id]);
  const items = await many(
    `SELECT * FROM v_boq_line_status WHERE boq_id = ? ORDER BY sno`, [boq.id]);
  // each item's makes: the BOQ's, in its order of preference, or else the
  // item master's. Two or more and the site must choose one
  const allowed = await makesFor(items.map((i) => i.boq_line_id));
  for (const i of items) {
    const a = allowed.get(Number(i.boq_line_id));
    i.makes = a.makes;
    i.makes_from = a.from;
  }

  res.json({
    boqId: boq.id, docNo: boq.doc_no,
    site: { id: boq.site_id, name: boq.site_name, code: boq.site_code },
    workOrder: { docNo: boq.wo_doc_no, clientWoNo: boq.client_wo_no },
    policy: { overAllow: !!boq.over_allow, overPct: boq.over_pct },
    woLines: woLines.map((w) => ({
      ...w,
      items: items.filter((i) => i.boq_wo_line_id === w.boq_wo_line_id),
    })),
  });
}));

/**
 * The makes a PRN line may be ordered in, per BOQ line: the BOQ's own
 * makes in its order of preference when it lists any, or else every make
 * the item master has for the item. A make named "-" is no make.
 * { makes: [{ id, name, pref }], from }.
 */
async function makesFor(boqLineIds, conn) {
  const ids = [...new Set(boqLineIds.map(Number))];
  const out = new Map(ids.map((id) => [id, { makes: [], from: null }]));
  if (!ids.length) return out;
  const boqMakes = await many(
    `SELECT m.boq_line_id, m.make_id AS id, mk.name, m.pref FROM boq_line_makes m
       JOIN makes mk ON mk.id = m.make_id
      WHERE m.boq_line_id IN (?) AND mk.name REGEXP '[[:alnum:]]' ORDER BY m.boq_line_id, m.pref`, [ids], conn);
  for (const r of boqMakes) {
    const o = out.get(Number(r.boq_line_id));
    o.makes.push({ id: r.id, name: r.name, pref: r.pref }); o.from = 'BOQ';
  }
  const rest = ids.filter((id) => !out.get(id).makes.length);
  if (rest.length) {
    const master = await many(
      `SELECT bl.id AS boq_line_id, mk.id, mk.name FROM boq_lines bl
         JOIN item_makes im ON im.item_id = bl.item_id JOIN makes mk ON mk.id = im.make_id
        WHERE bl.id IN (?) AND mk.name REGEXP '[[:alnum:]]' ORDER BY bl.id, mk.name`, [rest], conn);
    for (const r of master) {
      const o = out.get(Number(r.boq_line_id));
      o.makes.push({ id: r.id, name: r.name, pref: null }); o.from = 'MASTER';
    }
  }
  return out;
}

/* ------------------------------------------------------ consumables (migration 053)
 * Tape, cable ties, screws: used up on site and not on the BOQ. A PRN of
 * its own (CPRN/…) that names items of the item master. Nothing on it
 * counts against the BOQ or is billed. An item the site's BOQ does carry is
 * refused here: it is asked for on an ordinary PRN, or its quantity would
 * never reach the BOQ and the bill. */
const ON_BOQ = `EXISTS (SELECT 1 FROM boq_lines bl JOIN boqs b ON b.id = bl.boq_id
                         WHERE b.site_id = ? AND b.status = 'LOCKED' AND bl.item_id = it.id)`;

/**
 * Consumables to pick from, with what the site already has and what is
 * already asked for. `q` searches; `ids` are named ones (a PRN being
 * changed); neither: what this site asked for lately, most often first.
 */
router.get('/consumables',
  validate(z.object({
    siteId: z.coerce.number().int().positive(),
    q: z.string().trim().max(120).optional(),
    ids: z.string().regex(/^\d+(,\d+)*$/).optional(),
  }), 'query'),
  wrap(async (req, res) => {
    const { siteId, q, ids } = req.query;
    const cols = `it.id, it.code, it.name, u.code AS uom, ${ON_BOQ} AS on_boq`;
    let rows;
    if (ids) {
      rows = await many(`SELECT ${cols} FROM items it JOIN uoms u ON u.id = it.uom_id WHERE it.id IN (?)`,
        [siteId, ids.split(',').map(Number).slice(0, 300)]);
    } else if (q) {
      const words = q.split(/\s+/).filter(Boolean).slice(0, 6);
      rows = await many(
        `SELECT ${cols} FROM items it JOIN uoms u ON u.id = it.uom_id
          WHERE it.status = 'ACTIVE' AND it.item_type = 'CONSUMABLE'
            ${words.map(() => `AND CONCAT(it.code, ' ', it.name) LIKE ?`).join(' ')}
          ORDER BY CHAR_LENGTH(it.name), it.name LIMIT 25`, [siteId, ...words.map((w) => `%${w}%`)]);
    } else {
      rows = await many(
        `SELECT ${cols} FROM items it JOIN uoms u ON u.id = it.uom_id
           JOIN (SELECT il.item_id, COUNT(*) AS n, MAX(i.id) AS last_id FROM indent_lines il JOIN indents i ON i.id = il.indent_id
                  WHERE i.site_id = ? AND i.kind = 'CONSUMABLE' GROUP BY il.item_id) x ON x.item_id = it.id
          WHERE it.status = 'ACTIVE' AND it.item_type = 'CONSUMABLE'
          ORDER BY x.n DESC, x.last_id DESC LIMIT 8`, [siteId, siteId]);
    }
    if (!rows.length) return res.json([]);
    const IN = rows.map((r) => r.id);
    const [makes, stock, open] = await Promise.all([
      makesOfItems(null, IN),
      many(`SELECT item_id, SUM(qty) AS q FROM v_stock_balance WHERE site_id = ? AND item_id IN (?) GROUP BY item_id`, [siteId, IN]),
      many(`SELECT f.item_id, SUM(GREATEST(f.indented_qty - f.at_site_qty, 0)) AS q
              FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id
             WHERE i.site_id = ? AND i.status IN ('SUBMITTED', 'APPROVED') AND f.item_id IN (?) GROUP BY f.item_id`, [siteId, IN]),
    ]);
    const of = (list, id) => round3((list.find((x) => x.item_id === id) || {}).q || 0);
    return res.json(rows.map((r) => ({
      id: r.id, code: r.code, name: r.name, uom: r.uom, onBoq: !!Number(r.on_boq),
      makes: makes.get(r.id), atSite: of(stock, r.id), onOrder: of(open, r.id),
    })));
  })
);

/** The lines of a consumables PRN: real consumables, each once, each with its make. */
async function consumables(conn, siteId, lines) {
  const out = [];
  for (const l of lines) {
    const it = l.itemId && await one(
      `SELECT it.id, it.code, it.name, it.item_type, it.status, ${ON_BOQ} AS on_boq FROM items it WHERE it.id = ?`, [siteId, l.itemId], conn);
    if (!it || it.status !== 'ACTIVE') throw badRequest('One of those items is not in the item master');
    const what = `${it.code} ${it.name}`;
    if (it.item_type !== 'CONSUMABLE') throw badRequest(`${what} is not a consumable. Ask for it on a billable PRN`);
    if (Number(it.on_boq)) throw badRequest(`${what} is on this site's BOQ. Ask for it on a billable PRN`);
    if (out.some((x) => x.itemId === it.id)) throw badRequest(`${what} is on this PRN twice`);
    const make = await makeFor(conn, it, l.makeId || null);
    out.push({ ...l, boqLineId: null, itemId: it.id, makeId: make?.id || null, overQty: 0, itemCode: it.code, itemName: it.name });
  }
  return out;
}

const linesSchema = z.array(z.object({
  // a BOQ line, or, on a consumables PRN, an item
  boqLineId: z.coerce.number().int().positive().optional(),
  itemId: z.coerce.number().int().positive().optional(),
  qty: z.coerce.number().positive(),
  makeId: z.coerce.number().int().positive().nullable().optional(),
  remark: z.string().trim().max(300).optional(),
})).min(1).max(300);

/**
 * Price the lines against the BOQ: how much of each is past the
 * estimate, and whether the policy permits it. One rule, used by the
 * dry run and by the save, so the screen cannot disagree with the API.
 */
async function evaluate(conn, boq, lines, own = null) {
  const out = [];
  for (const l of lines) {
    if (!l.boqLineId) throw badRequest('Every line of a billable PRN names a BOQ line');
    const st = await one(
      `SELECT * FROM v_boq_line_status WHERE boq_line_id = ? AND boq_id = ?`,
      [l.boqLineId, boq.id], conn
    );
    if (!st) throw badRequest('One of those lines is not on this BOQ');
    // the make: an item that comes in two or more makes (the BOQ's, or else
    // the item master's) is never ordered without one — the site chooses.
    // One make is that make; no makes is one item, ordered without a make
    const { makes, from } = (await makesFor([l.boqLineId], conn)).get(Number(l.boqLineId));
    const what = `${st.item_code} ${st.item_name} (BOQ line ${st.sno})`;
    if (makes.length >= 2) {
      if (!l.makeId) throw badRequest(`Choose a make for ${what}: it comes in ${makes.map((m) => m.name).join(', ')}`);
      if (!makes.some((m) => Number(m.id) === Number(l.makeId))) {
        throw badRequest(`That make is not one ${from === 'BOQ' ? 'the BOQ allows' : 'the item master has'} for ${what}`);
      }
    } else if (makes.length === 1) {
      if (l.makeId && Number(l.makeId) !== Number(makes[0].id)) throw badRequest(`${what} comes only in ${makes[0].name}`);
      l.makeId = Number(makes[0].id);
    } else if (l.makeId) {
      throw badRequest(`${what} has no makes to choose from`);
    }
    // drafts already excluded. `own` is what this very PRN already holds on
    // the line (a PRN changed by its approver is still holding it), so
    // changing a quantity is not counted against itself
    const mine = Number(own?.[l.boqLineId] || 0);
    const free = Number(st.balance) + mine;
    // RA, rate only: no quantity was agreed, so nothing on it is past
    // an estimate — unless the BOQ is a hard stop, where the rule is
    // the same as on any other line
    const rateOnly = !!Number(st.is_ra);
    const overQty = rateOnly && boq.over_allow ? 0 : round3(Math.max(0, l.qty - Math.max(free, 0)));

    if (overQty > 0) {
      if (!boq.over_allow) {
        throw conflict(
          `${st.item_code} — ${st.item_name}: the estimate is a hard stop on this BOQ. ` +
          (free > 0 ? `Only ${free} left.`
            : rateOnly ? 'This line is RA, rate only, so nothing can be indented against it.'
              : 'Nothing left on this line.'),
          { boqLineId: st.boq_line_id, available: Math.max(free, 0) }
        );
      }
      if (st.ceiling_qty !== null) {
        const room = round3(Number(st.ceiling_qty) - Number(st.committed_qty) + mine);
        if (l.qty > room) {
          throw conflict(
            `${st.item_code} — ${st.item_name}: ${boq.over_pct}% over the estimate is the ceiling, ` +
            `so ${Math.max(room, 0)} is the most that can go on this line.`,
            { boqLineId: st.boq_line_id, available: Math.max(room, 0) }
          );
        }
      }
    }
    out.push({
      ...l, itemId: st.item_id, overQty,
      overPct: st.effective_est > 0 ? round3((overQty / Number(st.effective_est)) * 100) : 0,
      itemCode: st.item_code, itemName: st.item_name,
      effectiveEst: st.effective_est, balance: st.balance,
    });
  }
  return out;
}

/** amber inside an agreed ceiling, red where none was agreed */
const severityOf = (boq, overCount) =>
  !overCount ? 'none' : (boq.over_allow && Number(boq.over_pct) > 0) ? 'warn' : 'bad';

/** Dry run, so the screen can warn before anything is committed. */
router.post('/evaluate',
  validate(z.object({ boqId: z.coerce.number().int().positive(), lines: linesSchema, indentId: z.coerce.number().int().positive().optional() })),
  wrap(async (req, res) => {
    const boq = await one(`SELECT * FROM boqs WHERE id = ? AND status = 'LOCKED'`, [req.body.boqId]);
    if (!boq) throw notFound('No such BOQ');
    const priced = await evaluate(null, boq, req.body.lines, req.body.indentId ? await holding(req.body.indentId) : null);
    const over = priced.filter((l) => l.overQty > 0);
    res.json({
      lines: priced,
      over: over.length,
      worstOverPct: over.reduce((a, l) => Math.max(a, l.overPct), 0),
      severity: severityOf(boq, over.length),
      policy: { overAllow: !!boq.over_allow, overPct: boq.over_pct },
    });
  })
);

const indentBody = z.object({
  kind: z.enum(['DEMAND', 'CONSUMABLE']).optional(),
  siteId: z.coerce.number().int().positive(),
  indentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  neededBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  lines: linesSchema,
});

/** Save the cart. `send:true` puts it straight into the queue. */
router.post('/', validate(indentBody.extend({ send: z.boolean().default(false) })),
  wrap(async (req, res) => {
    const b = req.body;
    const site = await one(
      `SELECT s.*, bq.id AS boq_id FROM sites s
         LEFT JOIN boqs bq ON bq.site_id = s.id AND bq.status = 'LOCKED'
        WHERE s.id = ? AND s.site_type = 'SITE' AND s.status = 'ACTIVE'`, [b.siteId]
    );
    // consumables need no BOQ; everything else is raised against a locked one
    const con = b.kind === 'CONSUMABLE';
    if (!site || (!con && !site.boq_id)) throw notFound('No such site, or it has no locked BOQ');
    const boq = con ? null : await one(`SELECT * FROM boqs WHERE id = ?`, [site.boq_id]);

    const out = await tx(async (conn) => {
      const priced = con ? await consumables(conn, site.id, b.lines) : await evaluate(conn, boq, b.lines);
      const docNo = await nextDocNo(conn, con ? 'CPRN' : 'PRN', b.indentDate);
      const r = await run(
        `INSERT INTO indents (doc_no, site_id, branch_id, boq_id, kind, indent_date, needed_by, status, raised_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [docNo, site.id, site.branch_id, boq?.id || null, con ? 'CONSUMABLE' : 'DEMAND', b.indentDate, b.neededBy || null,
         b.send ? 'SUBMITTED' : 'DRAFT', req.user?.id || null], conn
      );
      for (const l of priced) {
        await run(
          `INSERT INTO indent_lines (indent_id, boq_line_id, item_id, make_id, qty, over_qty, remark)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [r.insertId, l.boqLineId, l.itemId, l.makeId || null, l.qty, l.overQty, l.remark || null], conn
        );
      }
      if (b.send) {
        await run(`INSERT INTO indent_events (indent_id, action, user_id) VALUES (?, 'SUBMITTED', ?)`,
          [r.insertId, req.user?.id || null], conn);
        // raising it already sent is the same act as submitting one,
        // and it opens the same chain: the site's project manager, or —
        // when that is who raised it — the GM, then Management
        await chain.open(conn, { docType: 'PRN', docId: r.insertId, docNo,
          branchId: site.branch_id, siteId: site.id, userId: req.user?.id, consumable: con });
      }
      const over = priced.filter((l) => l.overQty > 0);
      await log(conn, {
        entity: 'INDENT', entityId: r.insertId, docNo,
        action: b.send ? 'Submitted' : 'Saved as a draft',
        detail: `${site.name} · ${con ? `${plural(priced.length, 'consumable')}` : plural(priced.length, 'line')}${over.length ? ` · ${over.length} past the estimate` : ''}`,
        user: req.user,
      });
      return { id: r.insertId, docNo, status: b.send ? 'SUBMITTED' : 'DRAFT',
               over: over.length, severity: con ? 'none' : severityOf(boq, over.length) };
    });
    res.status(201).json({ ...out, sentTo: b.send ? await sentTo(out.id) : null });
  })
);

/** What a PRN that is with its approvers already holds on each BOQ line. */
async function holding(indentId, conn) {
  const rows = await many(
    `SELECT il.boq_line_id, il.qty FROM indent_lines il JOIN indents i ON i.id = il.indent_id
      WHERE il.indent_id = ? AND i.status = 'SUBMITTED'`, [indentId], conn);
  const own = {};
  for (const x of rows) own[x.boq_line_id] = round3(Number(own[x.boq_line_id] || 0) + Number(x.qty));
  return own;
}

/**
 * Edit the cart, while it is still one — or, once it is sent, by the
 * project manager it is waiting on, who may correct it and then approve
 * it. That change is written into the PRN's history, line by line, so the
 * site sees what was approved is not what it asked for.
 */
// every field optional: an edit may be only the lines, or only a date
const indentPatch = indentBody.partial();
router.put('/:id', validate(indentPatch), wrap(async (req, res) => {
  const ind = await one(`SELECT * FROM indents WHERE id = ?`, [req.params.id]);
  if (!ind) throw notFound('No such PRN');
  const byApprover = ind.status === 'SUBMITTED';
  if (byApprover) {
    const t = await chain.trail('PRN', ind.id, req.user?.id);
    if (!(t.canApprove && t.waitingOn === 'PM')) {
      throw conflict('This PRN is with its approvers — only the project manager it is waiting on can change it, or the site after it is sent back');
    }
  } else if (!EDITABLE.includes(ind.status)) {
    throw conflict('This PRN is with its approvers — it can be changed only after it is sent back');
  }
  const con = ind.kind === 'CONSUMABLE';
  const boq = con ? null : await one(`SELECT * FROM boqs WHERE id = ?`, [ind.boq_id]);
  await tx(async (conn) => {
    let changes = [];
    if (req.body.lines) {
      const before = await many(
        `SELECT il.boq_line_id, il.item_id, il.qty, it.code FROM indent_lines il JOIN items it ON it.id = il.item_id WHERE il.indent_id = ?`, [ind.id], conn);
      const priced = con ? await consumables(conn, ind.site_id, req.body.lines)
        : await evaluate(conn, boq, req.body.lines, byApprover ? await holding(ind.id, conn) : null);
      // a line is its BOQ line; on a consumables PRN, its item
      const old = (x) => (con ? x.item_id : x.boq_line_id); const key = (x) => (con ? x.itemId : x.boqLineId);
      const was = Object.fromEntries(before.map((x) => [old(x), x]));
      const now = Object.fromEntries(priced.map((x) => [key(x), x]));
      changes = priced.filter((x) => !was[key(x)]).map((x) => `added ${x.itemCode} ${round3(x.qty)}`)
        .concat(priced.filter((x) => was[key(x)] && round3(Number(was[key(x)].qty)) !== round3(x.qty)).map((x) => `${x.itemCode} ${round3(Number(was[key(x)].qty))} → ${round3(x.qty)}`))
        .concat(before.filter((x) => !now[old(x)]).map((x) => `removed ${x.code} ${round3(Number(x.qty))}`));
      await run(`DELETE FROM indent_lines WHERE indent_id = ?`, [ind.id], conn);
      for (const l of priced) {
        await run(
          `INSERT INTO indent_lines (indent_id, boq_line_id, item_id, make_id, qty, over_qty, remark)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [ind.id, l.boqLineId, l.itemId, l.makeId || null, l.qty, l.overQty, l.remark || null], conn
        );
      }
    }
    await run(
      `UPDATE indents SET indent_date = COALESCE(?, indent_date), needed_by = COALESCE(?, needed_by) WHERE id = ?`,
      [req.body.indentDate ?? null, req.body.neededBy ?? null, ind.id], conn
    );
    if (byApprover) {
      const note = (changes.length ? changes.join('; ') : 'needed-by date changed').slice(0, 500);
      await run(`INSERT INTO indent_events (indent_id, action, user_id, note) VALUES (?, 'EDITED', ?, ?)`, [ind.id, req.user?.id || null, note], conn);
      await log(conn, { entity: 'INDENT', entityId: ind.id, docNo: ind.doc_no, action: 'Changed by the project manager before approval', detail: note, user: req.user });
    } else {
      await log(conn, { entity: 'INDENT', entityId: ind.id, docNo: ind.doc_no, action: 'Draft updated', user: req.user });
    }
  });
  res.json({ ok: true, byApprover });
}));

/** Cart -> queue. This is the moment it starts holding quantity. */
router.post('/:id/submit', wrap(async (req, res) => {
  const ind = await one(`SELECT * FROM indents WHERE id = ?`, [req.params.id]);
  if (!ind) throw notFound('No such PRN');
  if (!EDITABLE.includes(ind.status)) throw conflict('This PRN has already been sent for approval');
  const { n } = await one(`SELECT COUNT(*) AS n FROM indent_lines WHERE indent_id = ?`, [ind.id]);
  if (!n) throw badRequest('There is nothing on this PRN');
  await tx(async (conn) => {
    await run(`UPDATE indents SET status = 'SUBMITTED' WHERE id = ?`, [ind.id], conn);
    await run(`INSERT INTO indent_events (indent_id, action, user_id) VALUES (?, 'SUBMITTED', ?)`,
      [ind.id, req.user?.id || null], conn);
    // the site's project manager signs it, unless they raised it
    // themselves — then the GM and Management do. Whoever raised it
    // decides that, not whoever is resending it.
    await chain.open(conn, { docType: 'PRN', docId: ind.id, docNo: ind.doc_no,
      branchId: ind.branch_id, siteId: ind.site_id, userId: req.user?.id,
      raisedBy: ind.raised_by || req.user?.id, consumable: ind.kind === 'CONSUMABLE' });
    await log(conn, { entity: 'INDENT', entityId: ind.id, docNo: ind.doc_no, action: 'Submitted', user: req.user });
  });
  res.json({ ok: true, docNo: ind.doc_no, status: 'SUBMITTED', sentTo: await sentTo(ind.id) });
}));

/**
 * Sign, or send back.
 *
 * One signature or two stand between a PRN and the buy list: the
 * site's project manager alone, or — when the project manager raised
 * it — the GM, then Management. So an approval here may or may not be
 * the one that approves it. The chain says which, and the indent only
 * reaches APPROVED when the last one is in; until then it stays
 * SUBMITTED, which is what every other query in the system already
 * treats as "not yet yours to act on".
 *
 * The level-1 signature is logged as GM_APPROVED rather than APPROVED,
 * so counting approvals still counts documents rather than signatures.
 */
router.post('/:id/decide',
  validate(z.object({ action: z.enum(['APPROVED', 'RETURNED']), both: z.boolean().optional(), note: z.string().trim().max(500).optional() })),
  wrap(async (req, res) => {
    const ind = await one(`SELECT * FROM indents WHERE id = ?`, [req.params.id]);
    if (!ind) throw notFound('No such PRN');
    if (ind.status !== 'SUBMITTED') throw conflict(`This PRN is ${ind.status.toLowerCase()}, not waiting for approval`);
    let step;
    await tx(async (conn) => {
      step = await chain.decide(conn, { docType: 'PRN', docId: ind.id,
        action: req.body.action, userId: req.user?.id, note: req.body.note, both: req.body.both });
      const status = req.body.action === 'RETURNED' ? 'RETURNED'
        : step.done ? 'APPROVED' : 'SUBMITTED';
      await run(`UPDATE indents SET status = ? WHERE id = ?`, [status, ind.id], conn);
      const event = req.body.action === 'RETURNED' ? 'RETURNED'
        : step.done ? 'APPROVED' : 'GM_APPROVED';
      await run(`INSERT INTO indent_events (indent_id, action, user_id, note) VALUES (?, ?, ?, ?)`,
        [ind.id, event, req.user?.id || null, req.body.note || null], conn);
      await log(conn, { entity: 'INDENT', entityId: ind.id, docNo: ind.doc_no,
        action: event, detail: req.body.note, user: req.user });
    });
    res.json({
      ok: true,
      status: req.body.action === 'RETURNED' ? 'RETURNED'
        : step.done ? 'APPROVED' : 'SUBMITTED',
      level: step.level, levels: step.levels, done: step.done,
      message: req.body.action === 'RETURNED'
        ? `${ind.doc_no} is sent back to the site`
        : step.done
          ? `${ind.doc_no} is approved and goes to the store and Procurement`
          : `${ind.doc_no} is approved at level 1 (GM) and is now with Management`,
    });
  })
);

router.delete('/:id', wrap(async (req, res) => {
  const ind = await one(`SELECT * FROM indents WHERE id = ?`, [req.params.id]);
  if (!ind) throw notFound('No such PRN');
  if (ind.status !== 'DRAFT') throw conflict('Only a draft can be deleted');
  await run(`DELETE FROM indents WHERE id = ?`, [ind.id]);
  res.json({ ok: true });
}));

router.get('/',
  validate(z.object({
    branchId: z.coerce.number().int().positive().optional(),
    siteId: z.coerce.number().int().positive().optional(),
    boqId: z.coerce.number().int().positive().optional(),
  }), 'query'),
  wrap(async (req, res) => {
    const where = [];
    const params = [];
    if (req.query.branchId) { where.push('i.branch_id = ?'); params.push(req.query.branchId); }
    if (req.query.siteId) { where.push('i.site_id = ?'); params.push(req.query.siteId); }
    if (req.query.boqId) { where.push('i.boq_id = ?'); params.push(req.query.boqId); }
    // Two questions a PRN list has to answer, kept apart: where is the
    // paperwork (whose desk, which level), and where is the material.
    // "Approved" alone answers the first and hides the second.
    const rows = await many(
      `SELECT i.id, i.doc_no, i.kind, i.indent_date, i.needed_by, i.status, i.created_at,
              s.id AS site_id, s.name AS site_name, u.name AS raised_by_name,
              b.doc_no AS boq_doc_no, b.over_allow, b.over_pct,
              (SELECT COUNT(*) FROM indent_lines il WHERE il.indent_id = i.id) AS line_count,
              (SELECT COUNT(*) FROM indent_lines il WHERE il.indent_id = i.id AND il.over_qty > 0) AS over_lines,
              -- how much of it has reached the site, for "3 of 10 received"
              (SELECT COALESCE(SUM(f.indented_qty), 0) FROM v_indent_item_flow f WHERE f.indent_id = i.id) AS asked_qty,
              (SELECT COALESCE(SUM(f.at_site_qty), 0) FROM v_indent_item_flow f WHERE f.indent_id = i.id) AS got_qty,
              ac.level AS approval_level, ac.levels AS approval_levels, ac.gm_only, ac.status AS approval_status,
              DATEDIFF(CURDATE(), DATE(ac.waiting_since)) AS days_waiting,
              g.name AS gm_name, pm.name AS pm_name,
              (SELECT e.note FROM indent_events e
                WHERE e.indent_id = i.id AND e.action = 'RETURNED'
                ORDER BY e.id DESC LIMIT 1) AS sent_back_note,
              (SELECT su.name FROM indent_events e JOIN users su ON su.id = e.user_id
                WHERE e.indent_id = i.id AND e.action = 'RETURNED'
                ORDER BY e.id DESC LIMIT 1) AS sent_back_by,
              p.stage, p.indented_qty, p.in_transit_qty, p.at_site_qty, p.to_deliver_qty
         FROM indents i
         JOIN sites s ON s.id = i.site_id
         LEFT JOIN users u ON u.id = i.raised_by
         LEFT JOIN users g ON g.id = s.gm_user_id
         LEFT JOIN users pm ON pm.id = s.pm_user_id
         LEFT JOIN boqs b ON b.id = i.boq_id
         LEFT JOIN approval_chains ac ON ac.doc_type = 'PRN' AND ac.doc_id = i.id
         LEFT JOIN v_indent_pipeline p ON p.indent_id = i.id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY i.created_at DESC`,
      params
    );
    const decorate = (r) => ({
      ...r,
      severity: severityOf({ over_allow: r.over_allow, over_pct: r.over_pct }, r.over_lines),
      // whose desk it is on while it waits, the way lib/approvals.js
      // routes it: a one-level PRN is its project manager's; otherwise
      // the site's GM signs level 1 when the site has one, and
      // Management signs the rest
      waiting_on: r.status !== 'SUBMITTED' ? null
        : Number(r.approval_levels) === 1 && !Number(r.gm_only) && r.pm_name ? 'PM'
          : (Number(r.approval_levels) === 1 || Number(r.approval_level) === 1) && r.gm_name ? 'GM'
            : 'MANAGEMENT',
    });
    res.json({
      drafts: rows.filter((r) => r.status === 'DRAFT').map(decorate),
      indents: rows.filter((r) => r.status !== 'DRAFT').map(decorate),
    });
  })
);

router.get('/:id', wrap(async (req, res) => {
  const ind = await one(
    `SELECT i.*, s.name AS site_name, u.name AS raised_by_name,
            s.pm_user_id, pm.name AS pm_name,
            b.doc_no AS boq_doc_no, b.over_allow, b.over_pct
       FROM indents i
       JOIN sites s ON s.id = i.site_id
       LEFT JOIN users u ON u.id = i.raised_by
       LEFT JOIN users pm ON pm.id = s.pm_user_id
       LEFT JOIN boqs b ON b.id = i.boq_id
      WHERE i.id = ?`, [req.params.id]
  );
  if (!ind) throw notFound('No such PRN');
  const lines = await many(
    `SELECT il.id, il.qty, il.over_qty, il.remark, il.boq_line_id, il.item_id, il.make_id,
            bl.sno, i2.code AS item_code, i2.name AS item_name, u.code AS uom,
            mk.name AS make_name,
            st.effective_est, st.boq_qty, st.est_qty, st.var_qty, st.balance, st.committed_qty, st.is_ra,
            st.wo_sno, st.wo_description
       FROM indent_lines il
       LEFT JOIN boq_lines bl ON bl.id = il.boq_line_id
       JOIN items i2 ON i2.id = il.item_id
       JOIN uoms u ON u.id = COALESCE(bl.uom_id, i2.uom_id)
       LEFT JOIN makes mk ON mk.id = il.make_id
       LEFT JOIN v_boq_line_status st ON st.boq_line_id = bl.id
      WHERE il.indent_id = ? ORDER BY st.wo_sno, bl.sno, il.id`, [ind.id]
  );
  const events = await many(
    `SELECT e.action, e.note, e.created_at, u.name AS user_name
       FROM indent_events e LEFT JOIN users u ON u.id = e.user_id
      WHERE e.indent_id = ? ORDER BY e.id`, [ind.id]
  );
  const over = lines.filter((l) => Number(l.over_qty) > 0);

  // Once it is approved, which BOQ line a quantity came off stops
  // mattering to anyone downstream. The same item asked for on 1a and
  // on 2a is one item to buy and one heap to pick, so from here it
  // reads as one line. The breakdown stays on the record for variation.
  const rollup = await many(
    `SELECT * FROM v_indent_rollup WHERE indent_id = ? ORDER BY item_name`, [ind.id]);

  // where it has got to, and what each item is still owed
  const pipeline = await one(
    `SELECT * FROM v_indent_pipeline WHERE indent_id = ?`, [ind.id]);
  const flow = await many(
    `SELECT * FROM v_indent_item_flow WHERE indent_id = ? ORDER BY item_name`, [ind.id]);
  const orders = await many(
    `SELECT DISTINCT po.id, po.doc_no, po.po_date, po.expected_date, po.status,
            sp.name AS supplier_name, d.name AS deliver_to_name, d.site_type AS deliver_to_type,
            v.receipt_state, v.overdue
       FROM po_line_indents pli
       JOIN purchase_order_lines pol ON pol.id = pli.po_line_id
       JOIN purchase_orders po       ON po.id = pol.po_id
       JOIN suppliers sp             ON sp.id = po.supplier_id
       JOIN sites d                  ON d.id = po.deliver_to_id
       JOIN v_po_status v            ON v.po_id = po.id
      WHERE pli.indent_id = ? ORDER BY po.po_date, po.id`, [ind.id]);

  // the challans that carried any of it, with who last signed for each
  const challans = await many(
    `SELECT dc.id, dc.doc_no, dc.dc_date, dc.dispatched_at, dc.status, f.name AS from_name, t.name AS to_name,
            (SELECT COUNT(*) FROM delivery_challan_lines l2 WHERE l2.dc_id = dc.id) AS line_count,
            (SELECT COALESCE(SUM(v.in_transit_qty), 0) FROM v_dc_line_status v WHERE v.dc_id = dc.id) AS in_transit_qty,
            (SELECT CONCAT(u.name, '|', DATE_FORMAT(a.created_at, '%Y-%m-%d')) FROM dc_acknowledgements a
               LEFT JOIN users u ON u.id = a.acked_by WHERE a.dc_id = dc.id ORDER BY a.id DESC LIMIT 1) AS last_ack
       FROM delivery_challans dc
       JOIN sites f ON f.id = dc.from_site_id JOIN sites t ON t.id = dc.to_site_id
      WHERE dc.status <> 'CANCELLED' AND dc.id IN (
        SELECT l.dc_id FROM delivery_challan_lines l JOIN dc_line_indents dli ON dli.dc_line_id = l.id WHERE dli.indent_id = ?)
      ORDER BY dc.dc_date, dc.id`, [ind.id]).catch(() => []);
  res.json({
    challans,
    id: ind.id, docNo: ind.doc_no, kind: ind.kind, status: ind.status,
    rolledUp: ind.status === 'APPROVED',
    rollup,
    pipeline: pipeline || null,
    flow,
    orders,
    site: { id: ind.site_id, name: ind.site_name },
    indentDate: ind.indent_date, neededBy: ind.needed_by, raisedBy: ind.raised_by_name,
    raisedById: ind.raised_by,
    // the site's project manager, so a draft can say who will approve it
    projectManager: ind.pm_user_id ? { id: ind.pm_user_id, name: ind.pm_name } : null,
    boqId: ind.boq_id, boqDocNo: ind.boq_doc_no,
    policy: { overAllow: !!ind.over_allow, overPct: ind.over_pct },
    severity: severityOf(ind, over.length),
    overLines: over.length,
    worstOverPct: over.reduce(
      (a, l) => Math.max(a, l.effective_est > 0 ? (l.over_qty / l.effective_est) * 100 : 0), 0),
    canEdit: EDITABLE.includes(ind.status),
    // whose desk it is on and at which level, with names
    approval: await chain.trail('PRN', ind.id, req.user?.id),
    lines, events,
  });
}));

module.exports = router;
