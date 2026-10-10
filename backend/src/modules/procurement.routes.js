'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { storeOutlook } = require('../lib/sourcing');
const { log } = require('../lib/audit');
const { instruct, centralStoreOf, freeStock } = require('../lib/dispatch');
const { validate, wrap } = require('../middleware/validate');
const { badRequest } = require('../lib/errors');

/**
 * What the buyer is handed.
 *
 * Every approved indent, with how far it has got: waiting for an order,
 * part ordered, ordered, part received, received. It stays on the queue
 * until every item on it has been fully ordered — a half-ordered indent
 * is not finished business.
 *
 * Nothing here is stored. Ordered and received are derived from the
 * purchase orders and receipts that caused them.
 */

const SORTS = {
  needed: 'i.needed_by IS NULL, i.needed_by, i.indent_date',
  raised: 'i.indent_date DESC, i.id DESC',
  site: 's.name, i.needed_by',
  value: 'p.to_order_qty DESC',
};

router.get('/queue',
  validate(z.object({
    branchId: z.coerce.number().int().positive().optional(),
    siteId: z.coerce.number().int().positive().optional(),
    q: z.string().trim().optional(),
    stage: z.enum(['AWAITING_PO', 'PART_ORDERED', 'ORDERED', 'PART_RECEIVED', 'RECEIVED', 'OPEN', 'ALL'])
      .default('OPEN'),
    sort: z.enum(['needed', 'raised', 'site', 'value']).default('needed'),
  }), 'query'),
  wrap(async (req, res) => {
    const where = [`i.status = 'APPROVED'`];
    const params = [];
    if (req.query.branchId) { where.push('i.branch_id = ?'); params.push(req.query.branchId); }
    if (req.query.siteId) { where.push('i.site_id = ?'); params.push(req.query.siteId); }
    if (req.query.q) {
      where.push('(i.doc_no LIKE ? OR s.name LIKE ? OR s.code LIKE ?)');
      const like = `%${req.query.q}%`;
      params.push(like, like, like);
    }
    // "open" is the buyer's default: anything still owing an order
    if (req.query.stage === 'OPEN') where.push('p.to_order_qty > 0.0005');
    else if (req.query.stage !== 'ALL') { where.push('p.stage = ?'); params.push(req.query.stage); }

    const rows = await many(
      `SELECT i.id, i.doc_no, i.indent_date, i.needed_by, i.branch_id,
              s.id AS site_id, s.name AS site_name, s.code AS site_code,
              b.code AS branch_code, u.name AS raised_by_name,
              p.stage, p.item_count, p.indented_qty, p.ordered_qty, p.received_qty,
              p.to_order_qty, p.to_receive_qty, p.po_count,
              (SELECT COALESCE(SUM(di.qty), 0) FROM dispatch_instructions di
                WHERE di.indent_id = i.id AND di.source = 'PROCUREMENT') AS from_stock_qty,
              (i.needed_by IS NOT NULL AND i.needed_by < CURDATE()
               AND p.to_receive_qty > 0) AS late
         FROM indents i
         JOIN sites s      ON s.id = i.site_id
         JOIN branches b   ON b.id = i.branch_id
         LEFT JOIN users u ON u.id = i.raised_by
         JOIN v_indent_pipeline p ON p.indent_id = i.id
        WHERE ${where.join(' AND ')}
        ORDER BY ${SORTS[req.query.sort]}`,
      params
    );
    res.json(rows);
  })
);

/** Which store a multi-site order is delivered to. */
async function centralStore(branchId) {
  return one(
    `SELECT id, code, name FROM sites
      WHERE branch_id = ? AND site_type = 'STORE' AND status = 'ACTIVE'
      ORDER BY is_central DESC, id LIMIT 1`, [branchId]
  );
}

/**
 * The buying sheet. Several indents in, one line per item out, with
 * what the central store already holds beside it — because the cheapest
 * way to fill a requirement is often not to buy it at all.
 */
router.post('/demand',
  validate(z.object({
    indentIds: z.array(z.coerce.number().int().positive()).min(1).max(100),
  })),
  wrap(async (req, res) => {
    const ids = [...new Set(req.body.indentIds)];
    const marks = ids.map(() => '?').join(',');

    const indents = await many(
      `SELECT i.id, i.doc_no, i.site_id, i.branch_id, i.indent_date, i.needed_by,
              i.status, s.name AS site_name
         FROM indents i JOIN sites s ON s.id = i.site_id
        WHERE i.id IN (${marks})`, ids
    );
    if (indents.length !== ids.length) throw badRequest('One of those PRNs does not exist');
    const notApproved = indents.filter((i) => i.status !== 'APPROVED');
    if (notApproved.length) {
      throw badRequest(`${notApproved[0].doc_no} is not approved, so it cannot be ordered against`);
    }
    const branches = [...new Set(indents.map((i) => i.branch_id))];
    if (branches.length > 1) throw badRequest('Those PRNs are in different branches');

    const sites = [...new Set(indents.map((i) => i.site_id))];
    const store = await centralStore(branches[0]);

    // one line per item, summed across the indents chosen, less what has
    // already been ordered for them
    const rows = await many(
      `SELECT f.item_id, f.make_id, f.item_code, f.item_name, f.uom, f.make_name,
              i.uom_id, i.gst_rate, i.std_rate,
              SUM(f.indented_qty) AS indented_qty,
              SUM(f.ordered_qty)  AS ordered_qty,
              SUM(f.to_order_qty) AS to_order_qty
         FROM v_indent_item_flow f
         JOIN items i ON i.id = f.item_id
        WHERE f.indent_id IN (${marks})
        GROUP BY f.item_id, f.make_id
        ORDER BY f.item_name`, ids
    );

    // what the store holds, and what it last cost
    const stock = store ? await many(
      `SELECT item_id, qty, avg_rate FROM v_stock_balance WHERE site_id = ?`, [store.id]) : [];
    const byItem = Object.fromEntries(stock.map((s) => [s.item_id, s]));

    // the last rate actually paid anywhere, so the buyer is not typing
    // into a vacuum on an item the store has never held
    const lastPaid = rows.length ? await many(
      `SELECT pol.item_id,
              ROUND(SUM(pol.qty * pol.rate) / NULLIF(SUM(pol.qty), 0), 2) AS rate,
              MAX(po.po_date) AS on_date
         FROM purchase_order_lines pol
         JOIN purchase_orders po ON po.id = pol.po_id
        WHERE po.status = 'APPROVED'
          AND pol.item_id IN (${rows.map(() => '?').join(',')})
        GROUP BY pol.item_id`, rows.map((r) => r.item_id)) : [];
    const byPaid = Object.fromEntries(lastPaid.map((r) => [r.item_id, r]));

    res.json({
      indents: indents.map((i) => ({
        id: i.id, docNo: i.doc_no, site: i.site_name, siteId: i.site_id,
        indentDate: i.indent_date, neededBy: i.needed_by,
      })),
      // one site's indents may go straight there; several cannot, so
      // they land at the store and are issued on from it
      singleSite: sites.length === 1,
      deliverOptions: sites.length === 1
        ? [{ id: sites[0], name: indents[0].site_name, type: 'SITE' },
          ...(store ? [{ id: store.id, name: store.name, type: 'STORE' }] : [])]
        : (store ? [{ id: store.id, name: store.name, type: 'STORE' }] : []),
      centralStore: store || null,
      lines: rows.map((r) => {
        const st = byItem[r.item_id] || {};
        const paid = byPaid[r.item_id] || {};
        return {
          itemId: r.item_id, makeId: r.make_id,
          itemCode: r.item_code, itemName: r.item_name, uom: r.uom, uomId: r.uom_id,
          makeName: r.make_name,
          indentedQty: Number(r.indented_qty),
          orderedQty: Number(r.ordered_qty),
          toOrderQty: Number(r.to_order_qty),
          storeQty: Number(st.qty || 0),
          storeRate: Number(st.avg_rate || 0),
          lastPaidRate: Number(paid.rate || 0),
          lastPaidOn: paid.on_date || null,
          gstRate: Number(r.gst_rate),
          suggestedRate: Number(paid.rate || st.avg_rate || r.std_rate || 0),
        };
      }),
    });
  })
);

/* ========================================================= by item */
/**
 * The same queue, turned round: one row per item across every approved
 * PRN that still has some of it to order. The buyer negotiates per item,
 * not per PRN — thirty metres of cable wanted by three sites is one
 * purchase — so this is the view that says what to buy, in total.
 *
 * Only APPROVED PRNs count: a PRN reaches the buyer after both levels of
 * approval, never before.
 */
const itemFilters = z.object({
  branchId: z.coerce.number().int().positive().optional(),
  siteId: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(120).optional(),
  sort: z.enum(['item', 'qty', 'prns', 'needed']).default('item'),
});

const itemWhere = (q) => {
  const where = [`i.status = 'APPROVED'`, 'f.to_order_qty > 0'];
  const params = [];
  if (q.branchId) { where.push('s.branch_id = ?'); params.push(q.branchId); }
  if (q.siteId) { where.push('i.site_id = ?'); params.push(q.siteId); }
  if (q.q) {
    where.push('(f.item_name LIKE ? OR f.item_code LIKE ?)');
    params.push(`%${q.q}%`, `%${q.q}%`);
  }
  return { where: where.join(' AND '), params };
};

router.get('/items', validate(itemFilters, 'query'), wrap(async (req, res) => {
  const { where, params } = itemWhere(req.query);
  const order = {
    item: 'item_name', qty: 'to_order_qty DESC', prns: 'prns DESC, item_name',
    needed: 'first_needed IS NULL, first_needed, item_name',
  }[req.query.sort];
  const rows = await many(
    `SELECT f.item_id, f.make_id, f.item_code, f.item_name, f.uom, f.make_name,
            ROUND(SUM(f.indented_qty), 3) AS indented_qty,
            ROUND(SUM(f.ordered_qty), 3)  AS ordered_qty,
            ROUND(SUM(f.pending_gm_qty), 3) AS pending_gm_qty,
            ROUND(SUM(f.to_order_qty), 3) AS to_order_qty,
            COUNT(DISTINCT i.id)          AS prns,
            COUNT(DISTINCT i.site_id)     AS sites,
            MIN(i.needed_by)              AS first_needed,
            GROUP_CONCAT(DISTINCT s.name ORDER BY s.name SEPARATOR ', ') AS site_names,
            -- the PRNs behind the total, so an order raised from this row
            -- can be split back across them
            GROUP_CONCAT(DISTINCT i.id ORDER BY i.id) AS indent_ids,
            GROUP_CONCAT(DISTINCT s.branch_id) AS branch_ids
       FROM v_indent_item_flow f
       JOIN indents i ON i.id = f.indent_id
       JOIN sites s   ON s.id = i.site_id
      WHERE ${where}
      GROUP BY f.item_id, f.make_id, f.item_code, f.item_name, f.uom, f.make_name
      ORDER BY ${order}`, params);

  // what the central store of each branch these PRNs belong to already
  // holds — the cheapest way to fill a PRN is often not to buy it
  const branchIds = [...new Set(rows.flatMap((r) => String(r.branch_ids || '').split(',')
    .filter(Boolean).map(Number)))];
  const stores = {};
  for (const b of branchIds) {
    const st = await centralStore(b);
    if (st) stores[b] = st;
  }
  const storeIds = Object.values(stores).map((st) => st.id);
  const stock = storeIds.length && rows.length ? await many(
    `SELECT site_id, item_id, qty FROM v_stock_balance
      WHERE site_id IN (?) AND item_id IN (?)`,
    [storeIds, [...new Set(rows.map((r) => r.item_id))]]) : [];
  for (const r of rows) {
    const mine = String(r.branch_ids || '').split(',').filter(Boolean)
      .map((b) => stores[b]?.id).filter(Boolean);
    r.store_qty = stock.filter((x) => x.item_id === r.item_id && mine.includes(x.site_id))
      .reduce((t, x) => t + Number(x.qty), 0);
    r.short_qty = Math.max(Number(r.to_order_qty) - r.store_qty, 0);
    r.store_names = mine.map((id) => Object.values(stores).find((st) => st.id === id)?.name).join(', ');
    delete r.branch_ids;
  }

  res.json({
    rows,
    totals: {
      items: rows.length,
      toOrder: rows.reduce((t, r) => t + Number(r.to_order_qty), 0),
    },
  });
}));

/** One item: which PRNs want it, and on which BOQ lines of each. */
router.get('/items/:itemId',
  validate(itemFilters.extend({ makeId: z.coerce.number().int().positive().optional() }), 'query'),
  wrap(async (req, res) => {
    const { where, params } = itemWhere(req.query);
    const make = req.query.makeId ? 'AND f.make_id = ?' : 'AND f.make_id IS NULL';
    const args = [...params, req.params.itemId, ...(req.query.makeId ? [req.query.makeId] : [])];
    const prns = await many(
      `SELECT i.id, i.doc_no, i.indent_date, i.needed_by, i.site_id, s.name AS site_name,
              s.branch_id, b.name AS branch_name,
              f.indented_qty, f.ordered_qty, f.pending_gm_qty, f.to_order_qty,
              f.from_stock_qty, f.committed_qty
         FROM v_indent_item_flow f
         JOIN indents i  ON i.id = f.indent_id
         JOIN sites s    ON s.id = i.site_id
         JOIN branches b ON b.id = s.branch_id
        WHERE ${where} AND f.item_id = ? ${make}
        ORDER BY i.needed_by IS NULL, i.needed_by, i.id`, args);
    const lines = prns.length ? await many(
      `SELECT il.indent_id, bl.sno, il.qty
         FROM indent_lines il JOIN boq_lines bl ON bl.id = il.boq_line_id
        WHERE il.indent_id IN (?) AND il.item_id = ?
          AND ${req.query.makeId ? 'il.make_id = ?' : 'il.make_id IS NULL'}
        ORDER BY bl.sno`,
      [prns.map((p) => p.id), req.params.itemId, ...(req.query.makeId ? [req.query.makeId] : [])]) : [];
    res.json({
      prns: prns.map((p) => ({
        ...p,
        lines: lines.filter((l) => l.indent_id === p.id).map((l) => ({ sno: l.sno, qty: l.qty })),
      })),
    });
  })
);

/* ==================================================================
   Deciding: send from the store, or buy.
   Spec: docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
   ================================================================== */

/** Every approved PRN item still to decide, with the store's free stock. */
router.get('/decide',
  validate(z.object({
    branchId: z.coerce.number().int().positive().optional(),
    siteId: z.coerce.number().int().positive().optional(),
    // one PRN, for its own page on Pending PRNs
    indentId: z.coerce.number().int().positive().optional(),
    indentIds: z.string().regex(/^\d+(,\d+)*$/).transform((value) => [...new Set(value.split(',').map(Number))])
      .pipe(z.array(z.number().int().positive()).min(1).max(100)).optional(),
    q: z.string().trim().optional(),
    show: z.enum(['OPEN', 'ALL']).default('OPEN'),
  }), 'query'),
  wrap(async (req, res) => {
    const where = [`i.status = 'APPROVED'`];
    const params = [];
    if (req.query.branchId) { where.push('i.branch_id = ?'); params.push(req.query.branchId); }
    if (req.query.siteId) { where.push('i.site_id = ?'); params.push(req.query.siteId); }
    if (req.query.indentId) { where.push('i.id = ?'); params.push(req.query.indentId); }
    if (req.query.indentIds) {
      const selected = await many('SELECT id, branch_id, status FROM indents WHERE id IN (?)', [req.query.indentIds]);
      if (selected.length !== req.query.indentIds.length || selected.some((i) => i.status !== 'APPROVED')) {
        throw badRequest('Select approved PRNs to request from Store');
      }
      if (new Set(selected.map((i) => i.branch_id)).size > 1) throw badRequest('Select PRNs from one branch to request from Store');
      where.push('i.id IN (?)'); params.push(req.query.indentIds);
    }
    if (req.query.q) {
      where.push('(i.doc_no LIKE ? OR s.name LIKE ? OR f.item_name LIKE ? OR f.item_code LIKE ?)');
      const like = `%${req.query.q}%`;
      params.push(like, like, like, like);
    }
    if (req.query.show === 'OPEN') where.push('f.to_decide_qty > 0.0005');
    const rows = await many(
      `SELECT f.indent_id, ANY_VALUE(i.doc_no) AS doc_no, ANY_VALUE(i.indent_date) AS indent_date,
              ANY_VALUE(i.needed_by) AS needed_by, ANY_VALUE(i.branch_id) AS branch_id,
              ANY_VALUE(s.id) AS site_id, ANY_VALUE(s.name) AS site_name, ANY_VALUE(s.code) AS site_code,
              f.item_id, ANY_VALUE(f.item_code) AS item_code, ANY_VALUE(f.item_name) AS item_name,
              ANY_VALUE(f.uom) AS uom, MIN(f.make_name) AS make_name,
              SUM(f.indented_qty) AS indented_qty, MIN(f.from_stock_qty) AS from_stock_qty,
              MIN(f.committed_qty) AS committed_qty, MIN(f.sent_other_qty) AS sent_other_qty,
              MIN(f.to_decide_qty) AS to_decide_qty
         FROM v_indent_item_flow f
         JOIN indents i ON i.id = f.indent_id
         JOIN sites s   ON s.id = i.site_id
        WHERE ${where.join(' AND ')}
        GROUP BY f.indent_id, f.item_id
        ORDER BY MIN(i.needed_by) IS NULL, MIN(i.needed_by), MIN(i.indent_date), f.indent_id, MIN(f.item_name)`,
      params);
    const stock = {};
    for (const b of [...new Set(rows.map((r) => r.branch_id))]) {
      const store = await centralStoreOf(null, b);
      const items = [...new Set(rows.filter((r) => r.branch_id === b).map((r) => r.item_id))];
      const free = store ? await freeStock(null, store.id, items) : new Map();
      stock[b] = { store: store || null,
        items: store ? await storeOutlook(store.id, items, free) : {} };
    }
    const offers = req.query.indentId ? await many(`
      SELECT ci.item_id, ci.make_id, mk.name AS make_name, ci.qty AS quote_qty, c.id AS comparison_id, c.doc_no, c.status,
             q.rate, vs.supplier_name, vs.basic, vs.landed, vs.quoted_lines, vs.total_lines,
             vs.discount_pct, vs.freight, cs.delivery_days, cs.delivery_destination,
             cs.quote_date, cs.valid_until
        FROM comparison_indents link
        JOIN comparisons c ON c.id = link.comparison_id
        JOIN comparison_items ci ON ci.comparison_id = c.id
        LEFT JOIN makes mk ON mk.id = ci.make_id
        JOIN comparison_quotes q ON q.comparison_item_id = ci.id
        JOIN comparison_suppliers cs ON cs.id = q.comparison_supplier_id
        JOIN v_comparison_supplier vs ON vs.comparison_supplier_id = cs.id
       WHERE link.indent_id = ? ORDER BY ci.item_id, c.id DESC, vs.landed`, [req.query.indentId]) : [];
    const reviews = req.query.indentId ? await many(`
      SELECT r.*, u.name AS by_name FROM sourcing_reviews r JOIN users u ON u.id = r.created_by
       WHERE r.indent_id = ? AND r.id = (
         SELECT MAX(latest.id) FROM sourcing_reviews latest
          WHERE latest.indent_id = r.indent_id AND latest.item_id = r.item_id)`, [req.query.indentId]) : [];
    const demandLines = req.query.indentId ? await many(`SELECT item_id, make_id, SUM(to_order_qty) AS qty
      FROM v_indent_item_flow WHERE indent_id = ? AND to_order_qty > 0.0005
      GROUP BY item_id, make_id`, [req.query.indentId]) : [];
    res.json({ rows, stock, offers, reviews, demandLines });
  })
);

// A review note does not reserve future stock or remove demand from the buy list.
router.post('/reviews', validate(z.object({
  indentId: z.coerce.number().int().positive(), itemId: z.coerce.number().int().positive(),
  note: z.string().trim().min(1).max(500),
})), wrap(async (req, res) => {
  const b = req.body;
  const id = await tx(async (conn) => {
    const indent = await one('SELECT id, doc_no, status FROM indents WHERE id = ? FOR UPDATE', [b.indentId], conn);
    if (!indent || indent.status !== 'APPROVED') throw badRequest('Choose an approved PRN');
    const line = await one('SELECT MIN(to_decide_qty) AS remaining FROM v_indent_item_flow WHERE indent_id = ? AND item_id = ?',
      [b.indentId, b.itemId], conn);
    if (!(Number(line?.remaining) > 0.0005)) throw badRequest('This item has no quantity left to decide');
    const r = await run('INSERT INTO sourcing_reviews (indent_id, item_id, note, created_by) VALUES (?, ?, ?, ?)',
      [b.indentId, b.itemId, b.note, req.user.id], conn);
    await log(conn, { entity: 'PRN', entityId: indent.id, docNo: indent.doc_no,
      action: 'Review after refill', detail: b.note, user: req.user });
    return r.insertId;
  });
  res.status(201).json({ id });
}));

/** Send from the store: instructions the Store must fulfil. Final. */
router.post('/instructions',
  validate(z.object({
    lines: z.array(z.object({
      indentId: z.coerce.number().int().positive(),
      itemId: z.coerce.number().int().positive(),
      qty: z.coerce.number().positive(),
    })).min(1).max(300),
  })),
  wrap(async (req, res) => {
    const out = await tx((conn) => instruct(conn, req.body.lines, req.user), { readCommitted: true });
    res.status(201).json({
      store: out.store,
      made: out.made.map((m) => ({ ...m, ref: `INS-${m.id}` })),
    });
  })
);

/** The instructions behind a PRN or a site, and where each came from. */
router.get('/instructions',
  validate(z.object({
    indentId: z.coerce.number().int().positive().optional(),
    siteId: z.coerce.number().int().positive().optional(),
  }), 'query'),
  wrap(async (req, res) => {
    if (!req.query.indentId && !req.query.siteId) throw badRequest('Name a PRN or a site');
    const rows = await many(
      `SELECT v.*, CONCAT('INS-', v.instruction_id) AS ref, i.doc_no,
              it.code AS item_code, it.name AS item_name, st.name AS store_name,
              po.doc_no AS po_no, g.doc_no AS grn_no, u.name AS by_name
         FROM v_instruction_status v
         JOIN indents i    ON i.id = v.indent_id
         JOIN items it     ON it.id = v.item_id
         JOIN sites st     ON st.id = v.store_id
         LEFT JOIN purchase_orders po ON po.id = v.po_id
         LEFT JOIN goods_receipts g   ON g.id = v.grn_id
         LEFT JOIN users u            ON u.id = v.created_by
        WHERE ${req.query.indentId ? 'v.indent_id = ?' : 'v.site_id = ?'}
        ORDER BY v.instruction_id`, [req.query.indentId || req.query.siteId]);
    res.json(rows);
  })
);

module.exports = router;
