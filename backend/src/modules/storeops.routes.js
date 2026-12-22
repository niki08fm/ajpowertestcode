'use strict';
/**
 * The central store as a warehouse (design/prototype: screens-store.js).
 *
 *   GET  /storeops/queue?storeId=        what the store still has to send, PRN by PRN, line by line
 *   GET  /storeops/home?storeId=         the live board: going out, coming in, damage & missing, running short
 *   GET  /storeops/trends?storeId=&days= 14, 30 or 90 days: lines in and out, sent on time, waiting by age, shelf by category, sent most
 *   GET  /storeops/stock?storeId=        the shelf: on the shelf, set aside, under review, free, needed, on order
 *   GET  /storeops/stock/:itemId         one item: coming in, going out, movement with running balance, where it is
 *   GET  /storeops/losses                damage and missing notes;  GET /storeops/losses/:id
 *   POST /storeops/losses                report damaged / missing (with photos)
 *   POST /storeops/losses/:id/check      Procurement checks (or refuses)
 *   POST /storeops/losses/:id/decide     Management approves (the stock changes) or refuses
 *   GET  /storeops/audits                my count in progress and past audits
 *   PUT  /storeops/audits/draft          save the count;  POST /storeops/audits/submit
 *   GET  /storeops/requests              the store's requests to Procurement;  POST, POST /:id/withdraw
 *   GET  /storeops/request-cart          the store's draft;  PUT /:itemId (set qty), DELETE /:itemId, POST /send
 *
 * Quantities everywhere; the stock value only where the login may see it.
 */
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { nextDocNo } = require('../lib/docNo');
const { log } = require('../lib/audit');
const { lockStore, branchesServedBy } = require('../lib/dispatch');
const { srLines, srState, cartEntry } = require('../lib/procure');
const { badRequest, conflict, notFound, forbidden } = require('../lib/errors');

const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const today = () => new Date().toISOString().slice(0, 10);
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const storeQuery = z.object({
  storeId: z.coerce.number().int().positive().optional(),
  branchId: z.coerce.number().int().positive().optional(),
});
const MONEY_STOCK = ['Management', 'General Manager', 'Store', 'Procurement'];

/** The store asked about, or the branch's central store. */
async function storeOf(req) {
  const id = N(req.query.storeId || req.body?.storeId);
  const s = id
    ? await one(`SELECT id, name, code, branch_id, location FROM sites WHERE id = ? AND site_type = 'STORE'`, [id])
    : await one(`SELECT id, name, code, branch_id, location FROM sites
                  WHERE site_type = 'STORE' AND status = 'ACTIVE' ${req.query.branchId ? 'AND branch_id = ?' : ''}
                  ORDER BY is_central DESC, id LIMIT 1`, req.query.branchId ? [req.query.branchId] : []);
  if (!s) throw notFound(id ? 'No such store' : 'There is no store yet');
  return s;
}

/* ============================================================ the queue */
/**
 * Every PRN line that is the store's business: Procurement told it to
 * send from stock, a GRN released stock for it, or an order for it is
 * coming to the store. For each: asked, sent till date, to send, ready
 * now, held for review, coming in, on the road and short at site.
 */
async function queueOf(store) {
  const [ins, coming, road, shelf] = await Promise.all([
    many(`SELECT indent_id, item_id, SUM(qty) AS qty, SUM(dispatched_qty) AS sent, SUM(ready_qty) AS ready,
                 SUM(held_qty) AS aside, SUM(review_qty) AS review
            FROM v_instruction_status WHERE store_id = ? GROUP BY indent_id, item_id`, [store.id]),
    many(`SELECT pli.indent_id, pol.item_id,
                 SUM(CASE WHEN pol.qty > 0 THEN GREATEST(pol.qty - ls.received_qty, 0) * (pli.qty / pol.qty) ELSE 0 END) AS coming
            FROM po_line_indents pli
            JOIN purchase_order_lines pol ON pol.id = pli.po_line_id
            JOIN purchase_orders po ON po.id = pol.po_id
            JOIN v_po_line_status ls ON ls.po_line_id = pol.id
           WHERE po.status = 'APPROVED' AND po.deliver_to_id = ?
           GROUP BY pli.indent_id, pol.item_id`, [store.id]),
    many(`SELECT dli.indent_id, dl.item_id,
                 SUM(CASE WHEN dl.qty > 0 THEN dls.in_transit_qty * (dli.qty / dl.qty) ELSE 0 END) AS road,
                 SUM(CASE WHEN dc.status = 'PART_ACK' AND dl.qty > 0 THEN dls.in_transit_qty * (dli.qty / dl.qty) ELSE 0 END) AS short
            FROM dc_line_indents dli
            JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
            JOIN delivery_challans dc ON dc.id = dl.dc_id
            JOIN v_dc_line_status dls ON dls.dc_line_id = dl.id
           WHERE dc.from_site_id = ? AND dc.status IN ('DISPATCHED', 'PART_ACK')
           GROUP BY dli.indent_id, dl.item_id`, [store.id]),
    many(`SELECT item_id, qty FROM v_stock_balance WHERE site_id = ?`, [store.id]),
  ]);
  const key = (r) => `${r.indent_id}:${r.item_id}`;
  const lines = new Map();
  const at = (r) => { const k = key(r); if (!lines.has(k)) lines.set(k, { indentId: r.indent_id, itemId: r.item_id, qty: 0, sent: 0, ready: 0, aside: 0, review: 0, coming: 0, road: 0, short: 0 }); return lines.get(k); };
  for (const r of ins) Object.assign(at(r), { qty: N(r.qty), sent: N(r.sent), ready: N(r.ready), aside: N(r.aside), review: N(r.review) });
  for (const r of coming) if (N(r.coming) > 0.0005) at(r).coming = N(r.coming);
  for (const r of road) if (N(r.road) > 0.0005) Object.assign(at(r), { road: N(r.road), short: N(r.short) });
  if (!lines.size) return [];
  const indentIds = [...new Set([...lines.values()].map((l) => l.indentId))];
  const [prns, flow] = await Promise.all([
    many(`SELECT i.id, i.doc_no, i.site_id, s.name AS site_name, i.needed_by, i.indent_date, i.status, u.name AS raised_by
            FROM indents i JOIN sites s ON s.id = i.site_id LEFT JOIN users u ON u.id = i.raised_by
           WHERE i.id IN (?)`, [indentIds]),
    many(`SELECT f.indent_id, f.item_id, f.item_code, f.item_name, f.uom, f.make_name, f.indented_qty, it.category_id
            FROM v_indent_item_flow f JOIN items it ON it.id = f.item_id WHERE f.indent_id IN (?)`, [indentIds]),
  ]);
  const onShelf = new Map(shelf.map((s) => [s.item_id, N(s.qty)]));
  const flowOf = new Map(flow.map((f) => [key(f), f]));
  const t = today();
  const byPrn = new Map();
  for (const l of lines.values()) {
    const f = flowOf.get(`${l.indentId}:${l.itemId}`) || {};
    const x = {
      ...l, code: f.item_code, name: f.item_name, uom: f.uom, make: f.make_name, asked: N(f.indented_qty),
      toSend: r3(Math.max(0, l.qty - l.sent) + l.coming), held: l.review, on: onShelf.get(l.itemId) || 0,
    };
    x.state = x.toSend < 0.0005 ? (x.short > 0.0005 ? ['Short at site', 'stopped'] : x.road > 0.0005 ? ['On the road', 'info'] : ['Delivered', 'done'])
      : x.ready >= x.toSend - 0.0005 ? ['Ready to pack', 'done'] : x.ready > 0.0005 ? ['Part ready', 'attention']
        : x.held > 0.0005 ? ['Held for review', 'stopped'] : x.coming > 0.0005 ? ['Coming from supplier', 'info'] : ['Waiting for stock', 'attention'];
    if (!byPrn.has(l.indentId)) byPrn.set(l.indentId, []);
    byPrn.get(l.indentId).push(x);
  }
  const sum = (ls, k) => ls.reduce((a, x) => a + x[k], 0);
  return prns.map((p) => {
    const ls = (byPrn.get(p.id) || []).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const send = sum(ls, 'toSend');
    const ready = ls.filter((x) => x.ready > 0.0005);
    const keyOf = send < 0.0005 ? (sum(ls, 'road') > 0.0005 ? 'road' : 'done') : ready.length ? 'ready' : sum(ls, 'held') > 0.0005 ? 'held' : 'wait';
    const part = ls.some((x) => x.toSend > 0.0005 && x.ready < x.toSend - 0.0005);
    const short = ls.some((x) => x.short > 0.0005);
    const st = { ready: part ? ['Part ready', 'attention'] : ['Ready to send', 'done'], held: ['Held for review', 'stopped'],
      wait: ls.some((x) => x.coming > 0.0005) ? ['Coming from supplier', 'info'] : ['Waiting for stock', 'attention'],
      road: short ? ['Part received at site', 'stopped'] : ['On the road', 'info'], done: ['Delivered', 'done'] }[keyOf];
    return {
      prn: { id: p.id, docNo: p.doc_no, siteId: p.site_id, site: p.site_name, need: iso(p.needed_by), raised: iso(p.indent_date), by: p.raised_by },
      key: keyOf, st, late: !!p.needed_by && iso(p.needed_by) < t && keyOf !== 'done', lines: ls,
    };
  });
}

router.get('/queue', validate(storeQuery, 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  res.json({ store, prns: await queueOf(store) });
}));

/* ============================================================ the shelf */
async function stockRows(store) {
  const rows = await many(
    `SELECT it.id AS item_id, it.code, it.name, u.code AS uom, c.name AS category,
            (SELECT mk.name FROM item_makes im JOIN makes mk ON mk.id = im.make_id WHERE im.item_id = it.id ORDER BY im.make_id LIMIT 1) AS make,
            COALESCE(b.qty, 0) AS on_shelf, COALESCE(b.latest_rate, 0) AS rate,
            COALESCE(h.held_qty, 0) AS aside, COALESCE(rv.review_qty, 0) AS review,
            COALESCE(nd.need, 0) AS need, COALESCE(po.ord, 0) AS on_order, COALESCE(po.pend, 0) AS pending
       FROM items it
       JOIN uoms u ON u.id = it.uom_id
       LEFT JOIN item_categories c ON c.id = it.category_id
       LEFT JOIN v_stock_balance b ON b.item_id = it.id AND b.site_id = ?
       LEFT JOIN v_store_held h ON h.item_id = it.id AND h.store_id = ?
       LEFT JOIN v_store_review rv ON rv.item_id = it.id AND rv.store_id = ?
       LEFT JOIN (SELECT f.item_id, SUM(f.to_decide_qty) AS need FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id
                   WHERE i.status = 'APPROVED' AND i.branch_id IN (?) GROUP BY f.item_id) nd ON nd.item_id = it.id
       LEFT JOIN (SELECT pol.item_id,
                         SUM(CASE WHEN p.status = 'APPROVED' THEN GREATEST(pol.qty - ls.received_qty, 0) ELSE 0 END) AS ord,
                         SUM(CASE WHEN p.status = 'SUBMITTED' THEN pol.qty ELSE 0 END) AS pend
                    FROM purchase_order_lines pol JOIN purchase_orders p ON p.id = pol.po_id
                    JOIN v_po_line_status ls ON ls.po_line_id = pol.id
                   WHERE p.deliver_to_id = ? AND p.status IN ('APPROVED', 'SUBMITTED') GROUP BY pol.item_id) po ON po.item_id = it.id
      WHERE COALESCE(b.qty, 0) <> 0 OR COALESCE(h.held_qty, 0) > 0 OR COALESCE(rv.review_qty, 0) > 0
         OR COALESCE(nd.need, 0) > 0 OR COALESCE(po.ord, 0) > 0 OR COALESCE(po.pend, 0) > 0
      ORDER BY it.name`, [store.id, store.id, store.id, await branchesServedBy(null, store.id), store.id]);
  return rows.map((r) => {
    const on = N(r.on_shelf); const aside = N(r.aside); const rev = N(r.review); const need = N(r.need); const order = N(r.on_order);
    const free = r3(on - aside - rev); const after = r3(free + order - need);
    const st = need < 0.0005 && aside < 0.0005 ? { k: 'idle', label: 'Not needed now', tone: 'neutral' }
      : free >= need - 0.0005 ? { k: 'enough', label: 'Enough', tone: 'done' }
        : after >= -0.0005 ? { k: 'coming', label: 'Covered by orders', tone: 'info' } : { k: 'short', label: 'Short', tone: 'stopped' };
    return { itemId: r.item_id, code: r.code, name: r.name, uom: r.uom, cat: r.category, make: r.make,
      on, aside, rev, free, need, order, pending: N(r.pending), after, st, value: Math.round(on * N(r.rate) * 100) / 100 };
  });
}

router.get('/stock', validate(storeQuery, 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  const rows = await stockRows(store);
  const money = MONEY_STOCK.includes(req.user?.department);
  res.json({ store, money, rows: money ? rows : rows.map(({ value, ...r }) => r) });
}));

router.get('/stock/:itemId', validate(storeQuery.extend({ from: DAY.optional(), to: DAY.optional() }), 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  const itemId = N(req.params.itemId);
  const item = await one(
    `SELECT it.id, it.code, it.name, u.code AS uom, c.name AS category FROM items it JOIN uoms u ON u.id = it.uom_id
       LEFT JOIN item_categories c ON c.id = it.category_id WHERE it.id = ?`, [itemId]);
  if (!item) throw notFound('No such item');
  const row = (await stockRows(store)).find((r) => r.itemId === itemId)
    || { itemId, on: 0, aside: 0, rev: 0, free: 0, need: 0, order: 0, pending: 0, after: 0, st: { k: 'idle', label: 'Not needed now', tone: 'neutral' } };
  const [inc, grns, dcs, where, moves] = await Promise.all([
    many(`SELECT p.id AS po_id, p.doc_no, p.status, p.expected_date, sp.name AS supplier, pol.qty, ls.received_qty
            FROM purchase_order_lines pol JOIN purchase_orders p ON p.id = pol.po_id JOIN suppliers sp ON sp.id = p.supplier_id
            JOIN v_po_line_status ls ON ls.po_line_id = pol.id
           WHERE p.deliver_to_id = ? AND pol.item_id = ? AND p.status IN ('APPROVED', 'SUBMITTED') AND pol.qty - ls.received_qty > 0.0005
           ORDER BY p.expected_date`, [store.id, itemId]),
    many(`SELECT g.id, g.doc_no, g.receipt_date, g.po_id, sp.name AS supplier, SUM(gl.qty) AS qty
            FROM goods_receipts g JOIN goods_receipt_lines gl ON gl.grn_id = g.id
            JOIN purchase_order_lines pol ON pol.id = gl.po_line_id JOIN purchase_orders p ON p.id = g.po_id JOIN suppliers sp ON sp.id = p.supplier_id
           WHERE g.received_at = ? AND pol.item_id = ? GROUP BY g.id ORDER BY g.receipt_date DESC, g.id DESC LIMIT 5`, [store.id, itemId]),
    many(`SELECT dc.id, dc.doc_no, dc.status, t.name AS to_name, SUM(l.in_transit_qty) AS left_qty
            FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id JOIN sites t ON t.id = dc.to_site_id
           WHERE dc.from_site_id = ? AND l.item_id = ? AND dc.status IN ('DISPATCHED', 'PART_ACK') GROUP BY dc.id`, [store.id, itemId]),
    many(`SELECT s.id, s.name, s.site_type, b.qty FROM v_stock_balance b JOIN sites s ON s.id = b.site_id
           WHERE b.item_id = ? AND s.branch_id IN (?) AND (b.qty <> 0 OR s.id = ?)
           ORDER BY s.site_type = 'STORE' DESC, s.name`, [itemId, await branchesServedBy(null, store.id), store.id]),
    many(`SELECT m.id, m.moved_on, m.qty, m.kind, m.ref_type, m.ref_id, m.ref_no, m.by_name
            FROM v_stock_movement m WHERE m.site_id = ? AND m.item_id = ? ORDER BY m.moved_on, m.id`, [store.id, itemId]),
  ]);
  const outs = (await queueOf(store)).flatMap((p) => p.lines.filter((x) => x.itemId === itemId && x.toSend > 0.0005).map((x) => ({ ...x, prn: p.prn })))
    .sort((a, b) => ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : 1));
  // the ledger for a period, with the balance running from its opening
  let bal = 0; let open = 0; let tin = 0; let tout = 0;
  const led = [];
  for (const m of moves) {
    const d = iso(m.moved_on); const q = N(m.qty);
    if (req.query.to && d > req.query.to) continue;
    if (req.query.from && d < req.query.from) { bal += q; open = bal; continue; }
    bal += q; if (q > 0) tin += q; else tout -= q;
    led.push({ id: m.id, date: d, doc: m.ref_no, refType: m.ref_type, refId: m.ref_id, kind: m.kind, in: q > 0 ? q : 0, out: q < 0 ? -q : 0, bal: r3(bal), by: m.by_name });
  }
  if (!where.some((w) => w.id === store.id)) where.unshift({ id: store.id, name: store.name, site_type: 'STORE', qty: 0 });
  res.json({
    store, item, row,
    incoming: inc.map((x) => ({ poId: x.po_id, docNo: x.doc_no, status: x.status, expected: iso(x.expected_date), supplier: x.supplier, qty: N(x.qty), got: N(x.received_qty), left: r3(N(x.qty) - N(x.received_qty)) })),
    grns: grns.map((g) => ({ id: g.id, docNo: g.doc_no, date: iso(g.receipt_date), poId: g.po_id, supplier: g.supplier, qty: N(g.qty) })),
    outs, dcs: dcs.map((d) => ({ id: d.id, docNo: d.doc_no, status: d.status, to: d.to_name, left: N(d.left_qty) })),
    where: where.map((w) => ({ id: w.id, name: w.name, kind: w.site_type, qty: N(w.qty) })),
    ledger: { open: r3(open), in: r3(tin), out: r3(tout), close: r3(bal), rows: led },
  });
}));

/* ============================================================ the board */
router.get('/home', validate(storeQuery, 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  const [queue, rows, inbound, out, losses] = await Promise.all([
    queueOf(store),
    stockRows(store),
    many(`SELECT v.po_id, v.doc_no, v.supplier_name, v.expected_date, v.received_qty,
                 (SELECT GROUP_CONCAT(CONCAT(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(l.pending_qty, 3))), ' ', l.uom, ' ', l.item_name) ORDER BY l.po_line_id SEPARATOR '|')
                    FROM v_po_line_status l WHERE l.po_id = v.po_id AND l.pending_qty > 0.0005) AS still
            FROM v_po_status v JOIN purchase_orders po ON po.id = v.po_id
           WHERE po.status = 'APPROVED' AND v.deliver_to_id = ? AND v.pending_qty > 0.0005
           ORDER BY v.expected_date IS NULL, v.expected_date`, [store.id]),
    many(`SELECT v.dc_id, v.doc_no, v.to_name, v.state, COALESCE(v.dispatched_at, v.dc_date) AS sent_on, v.vehicle_no, v.in_transit_qty,
                 (SELECT GROUP_CONCAT(CONCAT(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(l.sent_qty, 3))), ' ', l.uom, ' ', l.item_name) ORDER BY l.dc_line_id SEPARATOR '|')
                    FROM v_dc_line_status l WHERE l.dc_id = v.dc_id) AS what
            FROM v_dc_status v WHERE v.from_site_id = ? AND v.state IN ('IN_TRANSIT', 'PART_ACK') ORDER BY v.dc_date`, [store.id]),
    many(`SELECT n.id, n.doc_no, n.level, n.reported_on,
                 (SELECT GROUP_CONCAT(CONCAT(LOWER(l.kind), ' ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(l.qty, 3))), ' ', u.code, ' ', it.name) SEPARATOR ', ')
                    FROM stock_loss_lines l JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id WHERE l.note_id = n.id) AS what
            FROM stock_loss_notes n WHERE n.store_id = ? AND n.status = 'PENDING' ORDER BY n.id DESC`, [store.id]),
  ]);
  // store transfers (ST) that need this store: approved and still to send, or on the road to it
  const stx = await one(
    `SELECT SUM(from_site_id = ? AND state IN ('TO_SEND','PART_SENT')) AS send,
            SUM(to_site_id = ? AND state IN ('IN_TRANSIT','PART_SENT') AND sent_qty > acked_qty + 0.0005) AS recv
       FROM v_tr_status WHERE origin = 'STORES' AND (from_site_id = ? OR to_site_id = ?)`, [store.id, store.id, store.id, store.id]);
  const t = today();
  res.json({
    store, queue, transfers: { send: N(stx?.send), receive: N(stx?.recv) },
    short: rows.filter((r) => r.st.k === 'short').map(({ value, ...r }) => r),
    inbound: inbound.map((x) => ({ poId: x.po_id, docNo: x.doc_no, supplier: x.supplier_name, expected: iso(x.expected_date),
      late: !!x.expected_date && iso(x.expected_date) < t, part: N(x.received_qty) > 0.0005, still: x.still ? x.still.split('|') : [] })),
    road: out.filter((d) => d.state === 'IN_TRANSIT').map((d) => ({ id: d.dc_id, docNo: d.doc_no, to: d.to_name, sentOn: iso(d.sent_on), vehicle: d.vehicle_no, what: d.what ? d.what.split('|') : [] })),
    part: out.filter((d) => d.state === 'PART_ACK').map((d) => ({ id: d.dc_id, docNo: d.doc_no, to: d.to_name, left: N(d.in_transit_qty) })),
    losses: losses.map((l) => ({ id: l.id, docNo: l.doc_no, level: l.level, reportedOn: iso(l.reported_on), what: l.what })),
  });
}));

/* ============================================================ trends */
/**
 * How the store has been doing over the last 14, 30 or 90 days, for its
 * Home: lines in and out per day, PRNs sent by the date the site needed,
 * PRNs waiting by age, the shelf by category and what was sent most.
 * The site-opening challans (note "Opening…") are history, not work: they
 * are left out.
 */
const daysBack = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const NOT_OPENING = `NOT EXISTS (SELECT 1 FROM delivery_challans oc WHERE m.ref_type = 'DC' AND oc.id = m.ref_id AND oc.note LIKE 'Opening%')`;

/* ============================================================ tracking (read-only) */
/*
 * The store's phone app shows where each document stands and who did what
 * (19 Dec 2026). Both lists read the append-only activity log; nothing new
 * is recorded for them.
 */
const LOG_ENT = { dc: ['DC'], grn: ['GRN'], po: ['PO'], prn: ['INDENT', 'PRN'], dmg: ['DMG'], aud: ['AUD'] };
const KIND_OF = { DC: 'Dispatch', GRN: 'Receive', DMG: 'Damage', AUD: 'Audit' };
const TYPE_OF = { DC: 'dc', GRN: 'grn', DMG: 'dmg', AUD: 'aud' };
const stamp = (d) => (d instanceof Date ? d.toISOString() : d ? new Date(`${String(d).replace(' ', 'T')}Z`).toISOString() : null);

/** One document's steps, with those of the documents it hangs on, oldest first. */
router.get('/timeline/:type/:id', wrap(async (req, res) => {
  const type = req.params.type; const id = Number(req.params.id);
  if (!LOG_ENT[type] || !Number.isInteger(id) || id <= 0) throw badRequest('No such kind of document');
  const keys = LOG_ENT[type].map((e) => [e, id, true]);
  if (type === 'dc') {
    const prns = await many(`SELECT DISTINCT x.indent_id AS id FROM delivery_challan_lines l JOIN dc_line_indents x ON x.dc_line_id = l.id WHERE l.dc_id = ?`, [id]);
    for (const p of prns) keys.push(['INDENT', p.id, false]);
  } else if (type === 'grn') {
    const g = await one(`SELECT po_id FROM goods_receipts WHERE id = ?`, [id]);
    if (g) keys.push(['PO', g.po_id, false]);
  } else if (type === 'po') {
    for (const g of await many(`SELECT id FROM goods_receipts WHERE po_id = ?`, [id])) keys.push(['GRN', g.id, false]);
  } else if (type === 'prn') {
    const dcs = await many(`SELECT DISTINCT l.dc_id AS id FROM dc_line_indents x JOIN delivery_challan_lines l ON l.id = x.dc_line_id WHERE x.indent_id = ?`, [id]);
    for (const d of dcs) keys.push(['DC', d.id, false]);
  }
  const rows = await many(
    `SELECT a.id, a.entity, a.entity_id, a.doc_no, a.action, a.detail, a.created_at, u.name AS by_name
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE ${keys.map(() => '(a.entity = ? AND a.entity_id = ?)').join(' OR ')}
      ORDER BY a.created_at, a.id`, keys.flatMap(([e, i]) => [e, i]));
  const own = new Set(keys.filter((k) => k[2]).map(([e, i]) => `${e}:${i}`));
  res.json({ type, id, events: rows.map((r) => ({ at: stamp(r.created_at), by: r.by_name || 'System', docNo: r.doc_no, action: r.action,
    detail: r.detail || '', own: own.has(`${r.entity}:${r.entity_id}`) })) });
}));

/** What was done at this store in the last few days, newest first: receipts, dispatches, damage, audits. */
router.get('/activity', validate(storeQuery.extend({ days: z.coerce.number().int().min(1).max(90).default(7) }), 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  const rows = await many(
    `SELECT a.id, a.entity, a.entity_id, a.doc_no, a.action, a.detail, a.created_at, a.user_id, u.name AS by_name
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.created_at >= NOW() - INTERVAL ? DAY
        AND ((a.entity = 'DC'  AND a.entity_id IN (SELECT id FROM delivery_challans WHERE from_site_id = ? OR to_site_id = ?))
          OR (a.entity = 'GRN' AND a.entity_id IN (SELECT id FROM goods_receipts WHERE received_at = ?))
          OR (a.entity = 'DMG' AND a.entity_id IN (SELECT id FROM stock_loss_notes WHERE store_id = ?))
          OR (a.entity = 'AUD' AND a.entity_id IN (SELECT id FROM stock_audits WHERE store_id = ?)))
      ORDER BY a.created_at DESC, a.id DESC LIMIT 300`,
    [req.query.days, store.id, store.id, store.id, store.id, store.id]);
  const people = [...new Map(rows.filter((r) => r.user_id).map((r) => [r.user_id, { id: r.user_id, name: r.by_name }])).values()];
  res.json({ store: { id: store.id, name: store.name }, days: Number(req.query.days), people,
    rows: rows.map((r) => ({ at: stamp(r.created_at), by: r.by_name || 'System', byId: r.user_id, kind: KIND_OF[r.entity], type: TYPE_OF[r.entity],
      id: r.entity_id, docNo: r.doc_no, action: r.action, detail: r.detail || '' })) });
}));

router.get('/trends', validate(storeQuery.extend({ days: z.enum(['14', '30', '90']).default('14') }), 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  const n = Number(req.query.days || 14);
  const from = daysBack(n - 1); const t = today();
  const [moves, pairs, sent, queue, rows] = await Promise.all([
    many(`SELECT m.moved_on AS d, SUM(m.kind = 'DC_OUT') AS out_n, SUM(m.kind IN ('GRN', 'DC_IN')) AS in_n
            FROM stock_movements m
           WHERE m.site_id = ? AND m.moved_on BETWEEN ? AND ? AND m.kind IN ('DC_OUT', 'GRN', 'DC_IN') AND ${NOT_OPENING}
           GROUP BY m.moved_on`, [store.id, from, t]),
    many(`SELECT DISTINCT dc.id AS dc_id, i.id AS indent_id, dc.dc_date, i.needed_by, i.indent_date
            FROM delivery_challans dc
            JOIN delivery_challan_lines dl ON dl.dc_id = dc.id
            JOIN dc_line_indents dli ON dli.dc_line_id = dl.id
            JOIN indents i ON i.id = dli.indent_id
           WHERE dc.from_site_id = ? AND dc.dc_date BETWEEN ? AND ? AND dc.status NOT IN ('DRAFT', 'CANCELLED')
             AND (dc.note IS NULL OR dc.note NOT LIKE 'Opening%')`, [store.id, from, t]),
    many(`SELECT m.item_id, it.code, it.name, u.code AS uom, m.moved_on AS d, -SUM(m.qty) AS qty
            FROM stock_movements m JOIN items it ON it.id = m.item_id JOIN uoms u ON u.id = it.uom_id
           WHERE m.site_id = ? AND m.kind = 'DC_OUT' AND m.moved_on BETWEEN ? AND ? AND ${NOT_OPENING}
           GROUP BY m.item_id, m.moved_on`, [store.id, from, t]),
    queueOf(store),
    stockRows(store),
  ]);
  // lines in and out, day by day, every day of the period
  const byDay = new Map(moves.map((m) => [iso(m.d), m]));
  const days = Array.from({ length: n }, (_, k) => { const d = daysBack(n - 1 - k); const m = byDay.get(d); return { date: d, out: N(m?.out_n), in: N(m?.in_n) }; });
  // sent by the date the site needed: only PRNs that say when
  const dated = pairs.filter((p) => p.needed_by);
  const dayDiff = (a, b) => Math.round((Date.parse(iso(a)) - Date.parse(iso(b))) / 864e5);
  const onTime = dated.length ? {
    on: dated.filter((p) => iso(p.dc_date) <= iso(p.needed_by)).length,
    late: dated.filter((p) => iso(p.dc_date) > iso(p.needed_by)).length,
    avgWait: Math.round((pairs.reduce((a, p) => a + Math.max(0, dayDiff(p.dc_date, p.indent_date)), 0) / pairs.length) * 10) / 10,
  } : { none: true, avgWait: pairs.length ? Math.round((pairs.reduce((a, p) => a + Math.max(0, dayDiff(p.dc_date, p.indent_date)), 0) / pairs.length) * 10) / 10 : null };
  // PRNs still waiting on the store, by days since the PRN
  const open = queue.filter((p) => ['ready', 'wait', 'held'].includes(p.key)).map((p) => ({ p, age: Math.max(0, dayDiff(t, p.prn.raised || t)) }));
  const ages = [['today', 'Today', (a) => a === 0], ['d1', '1–3 days', (a) => a >= 1 && a <= 3], ['d4', '4–7 days', (a) => a >= 4 && a <= 7], ['d8', 'Over a week', (a) => a > 7]]
    .map(([k, label, f]) => ({ k, label, n: open.filter((o) => f(o.age)).length }));
  const longest = open.sort((a, b) => b.age - a.age).slice(0, 3).map(({ p, age }) => ({
    id: p.prn.id, docNo: p.prn.docNo, site: p.prn.site, days: age,
    notReady: p.lines.filter((x) => x.toSend > 0.0005 && x.ready < x.toSend - 0.0005).length }));
  // the shelf by category: each item's shares averaged, since units differ
  const cats = new Map();
  for (const r of rows.filter((x) => x.on > 0.0005)) {
    const c = cats.get(r.cat || 'Other') || { name: r.cat || 'Other', items: 0, free: 0, aside: 0, review: 0 };
    c.items += 1; c.free += Math.max(0, r.free) / r.on; c.aside += Math.min(r.aside, r.on) / r.on; c.review += Math.min(r.rev, r.on) / r.on;
    cats.set(c.name, c);
  }
  const pct = (v, k) => Math.round((v / k) * 1000) / 10;
  const categories = [...cats.values()].sort((a, b) => b.items - a.items).slice(0, 6)
    .map((c) => ({ name: c.name, items: c.items, free: pct(c.free, c.items), aside: pct(c.aside, c.items), review: pct(c.review, c.items) }));
  // sent most, with a line over seven equal slices of the period
  const items = new Map();
  for (const s of sent) {
    const x = items.get(s.item_id) || { itemId: s.item_id, code: s.code, name: s.name, uom: s.uom, qty: 0, buckets: [0, 0, 0, 0, 0, 0, 0] };
    const k = Math.min(6, Math.floor(((n - 1 - dayDiff(t, s.d)) / n) * 7));
    x.qty = r3(x.qty + N(s.qty)); x.buckets[Math.max(0, k)] = r3(x.buckets[Math.max(0, k)] + N(s.qty));
    items.set(s.item_id, x);
  }
  const movers = [...items.values()].sort((a, b) => b.qty - a.qty).slice(0, 4);
  res.json({ store, period: n, days, onTime, ages, longest, categories, movers });
}));

/* ============================================================ damage and missing */
const photo = z.object({
  name: z.string().trim().min(1).max(160),
  type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  src: z.string().max(2.2e6).regex(/^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/, 'Not a photo or a PDF'),
});
const lossLine = z.object({
  itemId: z.coerce.number().int().positive(),
  kind: z.enum(['DAMAGED', 'MISSING', 'EXTRA']),
  qty: z.coerce.number().positive(),
  indentId: z.coerce.number().int().positive().optional(),
  note: z.string().trim().max(400).optional(),
  photos: z.array(photo).max(6).default([]),
});

/**
 * Write a note inside the caller's transaction. Damage needs a photo;
 * nothing can be reported beyond what is on the shelf and not already
 * under review; a line on a PRN's set-aside stock is pointed at its
 * instructions, oldest first, and holds them for review.
 */
async function writeNote(conn, { store, source, refNo, lines, user }) {
  await lockStore(conn, store.id);
  for (const l of lines) {
    if (l.kind === 'DAMAGED' && !l.photos.length) throw badRequest('Add a photo of the damage');
  }
  // the shelf, less what is already under review, caps each item
  const items = [...new Set(lines.filter((l) => l.kind !== 'EXTRA').map((l) => l.itemId))];
  for (const id of items) {
    const want = r3(lines.filter((l) => l.kind !== 'EXTRA' && l.itemId === id).reduce((a, l) => a + Number(l.qty), 0));
    const s = await one(
      `SELECT it.code, it.name, u.code AS uom, COALESCE(b.qty, 0) AS on_shelf, COALESCE(rv.review_qty, 0) AS review
         FROM items it JOIN uoms u ON u.id = it.uom_id
         LEFT JOIN v_stock_balance b ON b.item_id = it.id AND b.site_id = ?
         LEFT JOIN v_store_review rv ON rv.item_id = it.id AND rv.store_id = ?
        WHERE it.id = ?`, [store.id, store.id, id], conn);
    if (!s) throw badRequest('One of those items is not in the master');
    const room = r3(N(s.on_shelf) - N(s.review));
    if (want > room + 0.0005) throw conflict(`${s.code} — ${s.name}: only ${room} ${s.uom} can be reported`, { itemId: id, available: Math.max(room, 0) });
  }
  const docNo = await nextDocNo(conn, 'DMG', today());
  const n = await run(
    `INSERT INTO stock_loss_notes (doc_no, branch_id, store_id, source, ref_no, reported_on, reported_by)
     VALUES (?, ?, ?, ?, ?, CURDATE(), ?)`, [docNo, store.branch_id, store.id, source, refNo || null, user?.id || null], conn);
  for (const l of lines) {
    const ln = await run(
      `INSERT INTO stock_loss_lines (note_id, item_id, kind, qty, indent_id, note) VALUES (?, ?, ?, ?, ?, ?)`,
      [n.insertId, l.itemId, l.kind, r3(l.qty), l.indentId || null, l.note || null], conn);
    for (const p of l.photos) {
      await run(`INSERT INTO stock_loss_photos (line_id, name, mime, data) VALUES (?, ?, ?, ?)`, [ln.insertId, p.name, p.type, p.src], conn);
    }
    if (l.indentId && l.kind !== 'EXTRA') {
      const open = await many(
        `SELECT instruction_id, ready_qty FROM v_instruction_status
          WHERE store_id = ? AND indent_id = ? AND item_id = ? AND ready_qty > 0.0005 ORDER BY instruction_id`,
        [store.id, l.indentId, l.itemId], conn);
      let left = r3(l.qty);
      for (const o of open) {
        if (left < 0.0005) break;
        const take = r3(Math.min(left, N(o.ready_qty)));
        await run(`INSERT INTO stock_loss_line_instructions (line_id, instruction_id, qty) VALUES (?, ?, ?)`, [ln.insertId, o.instruction_id, take], conn);
        left = r3(left - take);
      }
    }
  }
  await run(`INSERT INTO stock_loss_events (note_id, action, user_id) VALUES (?, 'REPORTED', ?)`, [n.insertId, user?.id || null], conn);
  await log(conn, { entity: 'DMG', entityId: n.insertId, docNo, action: 'Reported',
    detail: `${store.name} · ${lines.length} line(s) · ${source.toLowerCase()}`, user });
  return { id: n.insertId, docNo };
}

const SOURCE = (n) => ({ AUDIT: `Stock audit ${n.ref_no || ''}`.trim(), DISPATCH: `While packing ${n.ref_no || ''}`.trim(), DIRECT: 'Reported at the store' }[n.source] || '—');
const lossTag = (n) => (n.status === 'APPROVED' ? ['Approved · stock adjusted', 'done'] : n.status === 'REFUSED' ? ['Refused', 'stopped']
  : n.level === 1 ? ['With Procurement to check', 'attention'] : ['With Management to approve', 'info']);

async function noteOut(n, withPhotos) {
  const lines = await many(
    `SELECT l.id, l.item_id, it.code, it.name, u.code AS uom, l.kind, l.qty, l.indent_id, i.doc_no AS prn, l.note,
            (SELECT COUNT(*) FROM stock_loss_photos p WHERE p.line_id = l.id) AS photo_count
       FROM stock_loss_lines l JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id
       LEFT JOIN indents i ON i.id = l.indent_id WHERE l.note_id = ? ORDER BY l.id`, [n.id]);
  const photos = withPhotos && lines.length ? await many(
    `SELECT line_id, name, mime AS type, data AS src FROM stock_loss_photos WHERE line_id IN (?) ORDER BY id`, [lines.map((l) => l.id)]) : [];
  return {
    id: n.id, docNo: n.doc_no, storeId: n.store_id, store: n.store_name, source: n.source, sourceText: SOURCE(n), refNo: n.ref_no,
    status: n.status, level: n.level, tag: lossTag(n), date: iso(n.reported_on), by: n.reported_by_name,
    checkedBy: n.checked_by_name, checkedAt: iso(n.checked_at), decidedBy: n.decided_by_name, decidedAt: iso(n.decided_at), decideNote: n.decide_note,
    lines: lines.map((l) => ({ id: l.id, itemId: l.item_id, code: l.code, name: l.name, uom: l.uom, kind: l.kind, qty: N(l.qty), indentId: l.indent_id, prn: l.prn, note: l.note,
      photoCount: N(l.photo_count), photos: photos.filter((p) => p.line_id === l.id).map(({ line_id, ...p }) => p) })),
  };
}
const NOTE_SQL = `SELECT n.*, s.name AS store_name, ru.name AS reported_by_name, cu.name AS checked_by_name, du.name AS decided_by_name
                    FROM stock_loss_notes n JOIN sites s ON s.id = n.store_id
                    LEFT JOIN users ru ON ru.id = n.reported_by LEFT JOIN users cu ON cu.id = n.checked_by LEFT JOIN users du ON du.id = n.decided_by`;

router.get('/losses', validate(storeQuery.extend({ indentId: z.coerce.number().int().positive().optional() }), 'query'), wrap(async (req, res) => {
  const where = []; const p = [];
  if (req.query.storeId) { where.push('n.store_id = ?'); p.push(req.query.storeId); }
  else if (req.query.branchId) { where.push('n.branch_id = ?'); p.push(req.query.branchId); }
  if (req.query.indentId) { where.push('EXISTS (SELECT 1 FROM stock_loss_lines l WHERE l.note_id = n.id AND l.indent_id = ?)'); p.push(req.query.indentId); }
  const notes = await many(`${NOTE_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY n.id DESC LIMIT 500`, p);
  res.json(await Promise.all(notes.map((n) => noteOut(n, false))));
}));

router.get('/losses/:id', wrap(async (req, res) => {
  const n = await one(`${NOTE_SQL} WHERE n.id = ?`, [req.params.id]);
  if (!n) throw notFound('No such note');
  const events = await many(
    `SELECT e.action, e.note, e.created_at, u.name AS by_name FROM stock_loss_events e LEFT JOIN users u ON u.id = e.user_id
      WHERE e.note_id = ? ORDER BY e.id`, [n.id]);
  const role = req.user?.department;
  res.json({ ...(await noteOut(n, true)), events,
    canCheck: n.status === 'PENDING' && n.level === 1 && role === 'Procurement',
    canDecide: n.status === 'PENDING' && n.level === 2 && role === 'Management' && Number(n.checked_by) !== Number(req.user?.id) });
}));

router.post('/losses', validate(z.object({
  storeId: z.coerce.number().int().positive(),
  source: z.enum(['DIRECT', 'DISPATCH']).default('DIRECT'),
  refNo: z.string().trim().max(32).optional(),
  lines: z.array(lossLine).min(1).max(100),
})), wrap(async (req, res) => {
  const store = await storeOf(req);
  if (req.body.lines.some((l) => l.kind === 'EXTRA')) throw badRequest('Found extra stock is reported through a stock audit');
  const out = await tx((conn) => writeNote(conn, { store, source: req.body.source, refNo: req.body.refNo, lines: req.body.lines, user: req.user }));
  res.status(201).json(out);
}));

const decision = z.object({ action: z.enum(['APPROVE', 'REFUSE']), note: z.string().trim().max(400).optional() });

/** Procurement checks: set-aside stock on it goes back to the PRN, to be filled again. */
router.post('/losses/:id/check', validate(decision), wrap(async (req, res) => {
  const n = await one(`SELECT * FROM stock_loss_notes WHERE id = ?`, [req.params.id]);
  if (!n) throw notFound('No such note');
  if (req.user?.department !== 'Procurement') throw forbidden('Procurement checks damage and missing notes');
  if (n.status !== 'PENDING' || n.level !== 1) throw conflict('This note is not waiting for Procurement');
  if (req.body.action === 'REFUSE' && !req.body.note) throw badRequest('Say why it is refused');
  await tx(async (conn) => {
    if (req.body.action === 'APPROVE') {
      await run(`UPDATE stock_loss_notes SET level = 2, checked_by = ?, checked_at = NOW() WHERE id = ?`, [req.user?.id || null, n.id], conn);
    } else {
      await run(`UPDATE stock_loss_notes SET status = 'REFUSED', decided_by = ?, decided_at = NOW(), decide_note = ? WHERE id = ?`,
        [req.user?.id || null, req.body.note, n.id], conn);
    }
    await run(`INSERT INTO stock_loss_events (note_id, action, user_id, note) VALUES (?, ?, ?, ?)`,
      [n.id, req.body.action === 'APPROVE' ? 'CHECKED' : 'REFUSED', req.user?.id || null, req.body.note || null], conn);
    await log(conn, { entity: 'DMG', entityId: n.id, docNo: n.doc_no, action: req.body.action === 'APPROVE' ? 'Checked by Procurement' : 'Refused by Procurement', detail: req.body.note, user: req.user });
  });
  res.json({ ok: true });
}));

/** Management approves: the stock changes now, at the store's rate for the day. */
router.post('/losses/:id/decide', validate(decision), wrap(async (req, res) => {
  const n = await one(`SELECT * FROM stock_loss_notes WHERE id = ?`, [req.params.id]);
  if (!n) throw notFound('No such note');
  if (req.user?.department !== 'Management') throw forbidden('Management approves damage and missing notes');
  if (n.status !== 'PENDING' || n.level !== 2) throw conflict('This note is not waiting for Management');
  if (Number(n.checked_by) === Number(req.user?.id)) throw forbidden('The same person may not check and approve a note');
  if (req.body.action === 'REFUSE' && !req.body.note) throw badRequest('Say why it is refused');
  await tx(async (conn) => {
    if (req.body.action === 'APPROVE') {
      await lockStore(conn, n.store_id);
      const lines = await many(`SELECT * FROM stock_loss_lines WHERE note_id = ?`, [n.id], conn);
      for (const l of lines) {
        const sign = l.kind === 'EXTRA' ? 1 : -1;
        if (sign < 0) {
          const b = await one(`SELECT COALESCE(SUM(qty), 0) AS q FROM stock_movements WHERE site_id = ? AND item_id = ?`, [n.store_id, l.item_id], conn);
          if (N(b.q) < N(l.qty) - 0.0005) throw conflict('The shelf no longer holds what this note takes off. Count it again.');
        }
        const rate = await one(`SELECT COALESCE(latest_rate, 0) AS r FROM v_stock_balance WHERE site_id = ? AND item_id = ?`, [n.store_id, l.item_id], conn);
        await run(
          `INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on, created_by)
           VALUES (?, ?, ?, ?, 'ADJUST', 'DMG', ?, ?, CURDATE(), ?)`,
          [n.store_id, l.item_id, sign * N(l.qty), N(rate?.r), n.id, n.doc_no, req.user?.id || null], conn);
      }
      await run(`UPDATE stock_loss_notes SET status = 'APPROVED', decided_by = ?, decided_at = NOW(), decide_note = ? WHERE id = ?`,
        [req.user?.id || null, req.body.note || null, n.id], conn);
    } else {
      await run(`UPDATE stock_loss_notes SET status = 'REFUSED', decided_by = ?, decided_at = NOW(), decide_note = ? WHERE id = ?`,
        [req.user?.id || null, req.body.note, n.id], conn);
    }
    await run(`INSERT INTO stock_loss_events (note_id, action, user_id, note) VALUES (?, ?, ?, ?)`,
      [n.id, req.body.action === 'APPROVE' ? 'APPROVED' : 'REFUSED', req.user?.id || null, req.body.note || null], conn);
    await log(conn, { entity: 'DMG', entityId: n.id, docNo: n.doc_no, action: req.body.action === 'APPROVE' ? 'Approved · stock adjusted' : 'Refused by Management', detail: req.body.note, user: req.user });
  });
  res.json({ ok: true });
}));

/* ============================================================ packing shortfalls */
/** What was short at packing: damaged and missing become one note, with Procurement. */
router.post('/pack-shortfall', validate(z.object({
  storeId: z.coerce.number().int().positive(),
  refNo: z.string().trim().max(32).optional(),
  lines: z.array(lossLine).min(1).max(100),
})), wrap(async (req, res) => {
  const store = await storeOf(req);
  const out = await tx((conn) => writeNote(conn, { store, source: 'DISPATCH', refNo: req.body.refNo, lines: req.body.lines, user: req.user }));
  res.status(201).json(out);
}));

/* ============================================================ stock audits */
const auditLine = z.object({
  counted: z.string().max(20).default(''),
  damaged: z.string().max(20).default(''),
  missing: z.string().max(20).default(''),
  note: z.string().max(400).default(''),
  photos: z.array(photo).max(6).default([]),
});
const auditBody = z.object({ storeId: z.coerce.number().int().positive(), lines: z.record(auditLine) });

router.get('/audits', validate(storeQuery, 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  const rows = await many(
    `SELECT a.*, u.name AS counted_by_name, n.doc_no AS note_no, n.status AS note_status, n.level AS note_level
       FROM stock_audits a LEFT JOIN users u ON u.id = a.counted_by LEFT JOIN stock_loss_notes n ON n.id = a.loss_note_id
      WHERE a.store_id = ? ORDER BY a.id DESC LIMIT 200`, [store.id]);
  const parse = (j) => (typeof j === 'string' ? JSON.parse(j) : j) || {};
  const draft = rows.find((a) => a.status === 'DRAFT' && Number(a.counted_by) === Number(req.user?.id));
  res.json({
    store,
    draft: draft ? { id: draft.id, docNo: draft.doc_no, lines: parse(draft.lines_json) } : null,
    past: rows.filter((a) => a.status === 'SUBMITTED').map((a) => ({ id: a.id, docNo: a.doc_no, date: iso(a.counted_on), by: a.counted_by_name,
      lines: parse(a.lines_json).final || [], noteId: a.loss_note_id, noteNo: a.note_no,
      noteTag: a.note_no ? lossTag({ status: a.note_status, level: a.note_level }) : null })),
  });
}));

router.put('/audits/draft', validate(auditBody), wrap(async (req, res) => {
  const store = await storeOf(req);
  const out = await tx(async (conn) => {
    const d = await one(`SELECT id, doc_no FROM stock_audits WHERE store_id = ? AND status = 'DRAFT' AND counted_by = ? FOR UPDATE`, [store.id, req.user?.id || 0], conn);
    if (d) {
      await run(`UPDATE stock_audits SET lines_json = ?, counted_on = CURDATE() WHERE id = ?`, [JSON.stringify(req.body.lines), d.id], conn);
      return { id: d.id, docNo: d.doc_no };
    }
    const docNo = await nextDocNo(conn, 'AUD', today());
    const r = await run(`INSERT INTO stock_audits (doc_no, store_id, counted_by, counted_on, lines_json) VALUES (?, ?, ?, CURDATE(), ?)`,
      [docNo, store.id, req.user?.id || null, JSON.stringify(req.body.lines)], conn);
    await log(conn, { entity: 'AUD', entityId: r.insertId, docNo, action: 'Count started', detail: store.name, user: req.user });
    return { id: r.insertId, docNo };
  });
  res.json(out);
}));

/**
 * Submit the count. Each counted item is compared with the books (on the
 * shelf less what is already under review): short is split into damaged
 * and missing, more is found extra. The differences become one note.
 */
router.post('/audits/submit', validate(auditBody), wrap(async (req, res) => {
  const store = await storeOf(req);
  const out = await tx(async (conn) => {
    await lockStore(conn, store.id);
    const counted = Object.entries(req.body.lines).filter(([, v]) => v.counted !== '');
    if (!counted.length) throw badRequest('Count at least one item');
    const ids = counted.map(([k]) => Number(k));
    const books = await many(
      `SELECT it.id, it.code, it.name, GREATEST(COALESCE(b.qty, 0) - COALESCE(rv.review_qty, 0), 0) AS book
         FROM items it LEFT JOIN v_stock_balance b ON b.item_id = it.id AND b.site_id = ?
         LEFT JOIN v_store_review rv ON rv.item_id = it.id AND rv.store_id = ? WHERE it.id IN (?)`, [store.id, store.id, ids], conn);
    const final = []; const loss = [];
    for (const [k, v] of counted) {
      const b = books.find((x) => x.id === Number(k));
      if (!b) throw badRequest('One of those items is not in the master');
      const c = N(v.counted); const book = r3(b.book); const diff = r3(c - book);
      const line = { itemId: b.id, code: b.code, name: b.name, book, counted: c, damaged: 0, missing: 0, extra: 0, note: v.note || '' };
      if (diff > 0.0005) { line.extra = diff; loss.push({ itemId: b.id, kind: 'EXTRA', qty: diff, note: v.note || undefined, photos: [] }); }
      if (diff < -0.0005) {
        const dm = N(v.damaged); const ms = v.missing === '' ? r3(-diff - dm) : N(v.missing);
        if (dm < 0 || ms < 0 || Math.abs(dm + ms + diff) > 0.0005) throw badRequest(`${b.code} — ${b.name}: damaged and missing must add up to ${-diff}`);
        if (dm > 0.0005 && !(v.photos || []).length) throw badRequest(`${b.code} — ${b.name}: add a photo of the damage`);
        line.damaged = dm; line.missing = ms;
        if (dm > 0.0005) loss.push({ itemId: b.id, kind: 'DAMAGED', qty: dm, note: v.note || undefined, photos: v.photos || [] });
        if (ms > 0.0005) loss.push({ itemId: b.id, kind: 'MISSING', qty: ms, note: v.note || undefined, photos: [] });
      }
      final.push(line);
    }
    let a = await one(`SELECT id, doc_no FROM stock_audits WHERE store_id = ? AND status = 'DRAFT' AND counted_by = ? FOR UPDATE`, [store.id, req.user?.id || 0], conn);
    if (!a) {
      const docNo = await nextDocNo(conn, 'AUD', today());
      const r = await run(`INSERT INTO stock_audits (doc_no, store_id, counted_by, counted_on, lines_json) VALUES (?, ?, ?, CURDATE(), '{}')`,
        [docNo, store.id, req.user?.id || null], conn);
      a = { id: r.insertId, doc_no: docNo };
    }
    const note = loss.length ? await writeNote(conn, { store, source: 'AUDIT', refNo: a.doc_no, lines: loss, user: req.user }) : null;
    await run(`UPDATE stock_audits SET status = 'SUBMITTED', counted_on = CURDATE(), lines_json = ?, loss_note_id = ? WHERE id = ?`,
      [JSON.stringify({ final }), note ? note.id : null, a.id], conn);
    await log(conn, { entity: 'AUD', entityId: a.id, docNo: a.doc_no, action: 'Submitted',
      detail: `${final.length} item(s) counted${note ? ` · differences on ${note.docNo}` : ' · everything matched'}`, user: req.user });
    return { id: a.id, docNo: a.doc_no, note };
  });
  res.json(out);
}));

/* ============================================================ store requests */
router.get('/requests', validate(storeQuery, 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  const reqs = await many(
    `SELECT r.*, u.name AS raised_by_name FROM store_requests r LEFT JOIN users u ON u.id = r.raised_by
      WHERE r.store_id = ? ORDER BY r.id DESC LIMIT 300`, [store.id]);
  // in the cart, ordered and received, as Procurement moves it along
  const lines = await srLines(null, reqs.map((r) => r.id));
  res.json({
    store,
    rows: reqs.map((r) => {
      const ls = lines.filter((l) => l.requestId === r.id);
      return { id: r.id, docNo: r.doc_no, date: iso(r.raised_on), need: iso(r.needed_by), forWhom: r.for_whom, note: r.note,
        status: r.status, closeNote: r.close_note, by: r.raised_by_name, st: srState(r, ls),
        lines: ls.map((l) => ({ itemId: l.itemId, makeId: l.makeId, make: l.make, code: l.code, name: l.name, uom: l.uom, qty: l.qty, cart: l.cart, ord: l.ord, rcv: l.rcv })) };
    }),
  });
}));

router.post('/requests', validate(z.object({
  storeId: z.coerce.number().int().positive(),
  forWhom: z.string().trim().min(2, 'Say what it is for').max(200),
  neededBy: DAY.nullish(),
  note: z.string().trim().max(400).optional(),
  lines: z.array(z.object({ itemId: z.coerce.number().int().positive(), makeId: z.coerce.number().int().positive().nullish(), qty: z.coerce.number().positive() })).min(1).max(100),
})), wrap(async (req, res) => {
  const store = await storeOf(req);
  const b = req.body;
  const out = await tx(async (conn) => {
    // every line goes with a make: the one picked, or the item's only make
    for (const l of b.lines) {
      const it = await one(`SELECT id, code, name FROM items WHERE id = ?`, [l.itemId], conn);
      if (!it) throw notFound('No such item');
      l.makeId = (await makeFor(conn, it, l.makeId)).id;
    }
    const docNo = await nextDocNo(conn, 'IND', today());
    const r = await run(
      `INSERT INTO store_requests (doc_no, branch_id, store_id, for_whom, needed_by, note, raised_by, raised_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURDATE())`, [docNo, store.branch_id, store.id, b.forWhom, b.neededBy || null, b.note || null, req.user?.id || null], conn);
    for (const l of b.lines) await run(`INSERT INTO store_request_lines (request_id, item_id, make_id, qty) VALUES (?, ?, ?, ?)`, [r.insertId, l.itemId, l.makeId, r3(l.qty)], conn);
    await log(conn, { entity: 'SRQ', entityId: r.insertId, docNo, action: 'Asked of Procurement', detail: `${b.lines.length} item(s) · ${b.forWhom}`, user: req.user });
    return { id: r.insertId, docNo };
  });
  res.status(201).json(out);
}));

/* ============================================================ the request cart
 * A draft the store team builds up: add an item, change how much, remove
 * it, then send the lot to Procurement as one store request. Shared by the
 * store; every change is in the audit log. */
async function cartLines(store) {
  const rows = await many(
    `SELECT c.item_id, c.make_id, mk.name AS make, c.qty, c.note, c.updated_at, u.name AS by_name, it.code, it.name, um.code AS uom
       FROM store_request_cart c JOIN items it ON it.id = c.item_id JOIN uoms um ON um.id = it.uom_id
       LEFT JOIN makes mk ON mk.id = c.make_id LEFT JOIN users u ON u.id = c.updated_by
      WHERE c.store_id = ? ORDER BY c.make_id IS NULL DESC, it.name, mk.name`, [store.id]);
  const stock = new Map((await stockRows(store)).map((x) => [x.itemId, x]));
  const choices = await makesOfItems(null, [...new Set(rows.map((r) => r.item_id))]);
  return rows.map((r) => { const s = stock.get(r.item_id) || {};
    return { itemId: r.item_id, makeId: r.make_id || null, make: r.make || null, makes: choices.get(r.item_id),
      code: r.code, name: r.name, uom: r.uom, qty: N(r.qty), note: r.note || '', by: r.by_name, at: r.updated_at,
      free: s.free || 0, need: s.need || 0, order: s.order || 0 }; });
}

/**
 * The makes each item comes in, [{ id, name }] by item id. An item with no
 * make in the master is GENERAL, so every item has at least one.
 */
async function makesOfItems(conn, itemIds) {
  const out = new Map();
  if (!itemIds.length) return out;
  const rows = await many(
    `SELECT im.item_id, mk.id, mk.name FROM item_makes im JOIN makes mk ON mk.id = im.make_id
      WHERE im.item_id IN (?) ORDER BY mk.name`, [itemIds], conn);
  let general = null;
  for (const id of itemIds) {
    const ms = rows.filter((r) => r.item_id === id).map((r) => ({ id: r.id, name: r.name }));
    if (!ms.length) {
      general = general || await one(`SELECT id, name FROM makes WHERE name = 'GENERAL'`, [], conn);
      if (general) ms.push({ id: general.id, name: general.name });
    }
    out.set(id, ms);
  }
  return out;
}

/** The make a store indent line goes with: the one picked, or the item's only make. More than one and none picked is refused. */
async function makeFor(conn, it, makeId) {
  const ms = (await makesOfItems(conn, [it.id])).get(it.id);
  if (makeId) {
    const m = ms.find((x) => x.id === makeId);
    if (!m) throw badRequest(`${it.code} does not come in that make. Pick one of: ${ms.map((x) => x.name).join(', ')}`);
    return m;
  }
  if (ms.length === 1) return ms[0];
  throw badRequest(`Pick a make for ${it.code} ${it.name}: ${ms.map((x) => x.name).join(', ')}`, { itemId: it.id, makes: ms });
}

router.get('/request-cart', validate(storeQuery, 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  res.json({ store, lines: await cartLines(store) });
}));

/**
 * Set how much of an item, in a make, is in the cart (adds the line if it
 * is not there). `was` names the make of a line being moved to another
 * make (0: a line with no make yet); its quantity joins that make's line.
 */
router.put('/request-cart/:itemId', validate(z.object({
  storeId: z.coerce.number().int().positive(),
  qty: z.coerce.number().positive('Type a quantity more than 0').max(1e9),
  makeId: z.coerce.number().int().positive().nullish(),
  was: z.coerce.number().int().min(0).nullish(),
  note: z.string().trim().max(400).optional(),
})), wrap(async (req, res) => {
  const store = await storeOf(req);
  const b = req.body;
  const it = await one(`SELECT id, code, name FROM items WHERE id = ?`, [req.params.itemId]);
  if (!it) throw notFound('No such item');
  await tx(async (conn) => {
    const mk = await makeFor(conn, it, b.makeId);
    const lineOf = (makeId) => one(`SELECT id, qty FROM store_request_cart WHERE store_id = ? AND item_id = ? AND make_id ${makeId ? '= ?' : 'IS NULL'} FOR UPDATE`,
      makeId ? [store.id, it.id, makeId] : [store.id, it.id], conn);
    const moving = b.was != null && b.was !== mk.id;
    const from = moving ? await lineOf(b.was) : null;
    if (moving && !from) throw notFound('That line is not in the cart');
    const had = await lineOf(mk.id);
    const qty = r3(moving ? b.qty + N(had?.qty) : b.qty);
    if (from) await run(`DELETE FROM store_request_cart WHERE id = ?`, [from.id], conn);
    if (had) await run(`UPDATE store_request_cart SET qty = ?, note = COALESCE(?, note), updated_by = ? WHERE id = ?`, [qty, b.note ?? null, req.user?.id || null, had.id], conn);
    else await run(`INSERT INTO store_request_cart (store_id, item_id, make_id, qty, note, updated_by) VALUES (?, ?, ?, ?, ?, ?)`,
      [store.id, it.id, mk.id, qty, b.note ?? null, req.user?.id || null], conn);
    await log(conn, { entity: 'SRC', entityId: store.id, docNo: store.code,
      action: moving ? 'Make picked' : had ? 'Cart changed' : 'Added to the cart',
      detail: `${it.code} ${it.name} (${mk.name}): ${had && !moving ? `${N(had.qty)} to ` : ''}${qty}`, user: req.user });
  });
  res.json({ lines: await cartLines(store) });
}));

/** Take a line out of the cart: the item in that make (no makeId: the line with no make yet). */
router.delete('/request-cart/:itemId', validate(storeQuery.extend({ makeId: z.coerce.number().int().min(0).optional() }), 'query'), wrap(async (req, res) => {
  const store = await storeOf(req);
  const makeId = req.query.makeId || null;
  await tx(async (conn) => {
    const ls = await many(`SELECT c.id, c.make_id, c.qty, it.code, it.name, mk.name AS make FROM store_request_cart c JOIN items it ON it.id = c.item_id
                            LEFT JOIN makes mk ON mk.id = c.make_id WHERE c.store_id = ? AND c.item_id = ? FOR UPDATE`, [store.id, req.params.itemId], conn);
    // no make named: the line with no make yet, or the item's only line
    const had = makeId ? ls.find((l) => l.make_id === makeId) : ls.find((l) => !l.make_id) || (ls.length === 1 ? ls[0] : null);
    if (!had) throw notFound(ls.length > 1 ? 'Say which make to take out' : 'That item is not in the cart');
    await run(`DELETE FROM store_request_cart WHERE id = ?`, [had.id], conn);
    await log(conn, { entity: 'SRC', entityId: store.id, docNo: store.code, action: 'Removed from the cart', detail: `${had.code} ${had.name}${had.make ? ` (${had.make})` : ''}: ${N(had.qty)}`, user: req.user });
  });
  res.json({ lines: await cartLines(store) });
}));

/** Send the cart: it becomes one store request to Procurement and the cart is emptied. Every line needs its make first. */
router.post('/request-cart/send', validate(z.object({
  storeId: z.coerce.number().int().positive(),
  forWhom: z.string().trim().min(2, 'Say what it is for').max(200),
  neededBy: DAY.nullish(),
  note: z.string().trim().max(400).optional(),
})), wrap(async (req, res) => {
  const store = await storeOf(req);
  const b = req.body;
  const out = await tx(async (conn) => {
    const lines = await many(`SELECT c.item_id, c.make_id, c.qty, it.code FROM store_request_cart c JOIN items it ON it.id = c.item_id
                               WHERE c.store_id = ? FOR UPDATE`, [store.id], conn);
    if (!lines.length) throw badRequest('The cart is empty. Add what the store needs first.');
    if (lines.length > 100) throw badRequest('A request takes up to 100 items. Send part of the cart first.');
    const open = lines.filter((l) => !l.make_id);
    if (open.length) throw badRequest(`Pick a make for ${open.map((l) => l.code).join(', ')} before placing the indent`, { itemIds: open.map((l) => l.item_id) });
    const docNo = await nextDocNo(conn, 'IND', today());
    const r = await run(
      `INSERT INTO store_requests (doc_no, branch_id, store_id, for_whom, needed_by, note, raised_by, raised_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURDATE())`, [docNo, store.branch_id, store.id, b.forWhom, b.neededBy || null, b.note || null, req.user?.id || null], conn);
    for (const l of lines) await run(`INSERT INTO store_request_lines (request_id, item_id, make_id, qty) VALUES (?, ?, ?, ?)`, [r.insertId, l.item_id, l.make_id, r3(l.qty)], conn);
    await run(`DELETE FROM store_request_cart WHERE store_id = ?`, [store.id], conn);
    await log(conn, { entity: 'SRQ', entityId: r.insertId, docNo, action: 'Asked of Procurement', detail: `${lines.length} item(s) from the cart · ${b.forWhom}`, user: req.user });
    return { id: r.insertId, docNo, lines: lines.length };
  });
  res.status(201).json(out);
}));

router.post('/requests/:id/withdraw', validate(z.object({ note: z.string().trim().max(400).optional() })), wrap(async (req, res) => {
  const r = await one(`SELECT * FROM store_requests WHERE id = ?`, [req.params.id]);
  if (!r) throw notFound('No such request');
  if (r.status !== 'OPEN') throw conflict('This request is already closed');
  const ls = await srLines(null, [r.id]);
  if (ls.some((l) => l.ord + l.rcv > 0.0005)) throw conflict('Part of it is on an order already. It closes itself when that arrives.');
  await tx(async (conn) => {
    for (const l of ls) {
      if (l.cart > 0.0005) await cartEntry(conn, { branchId: r.branch_id, srLineId: l.lineId, itemId: l.itemId, makeId: l.makeId, qty: -l.cart, reason: 'CLOSED', user: req.user });
    }
    await run(`UPDATE store_requests SET status = 'CLOSED', close_note = ? WHERE id = ?`, [req.body.note || 'Withdrawn by the store', r.id], conn);
    await log(conn, { entity: 'SRQ', entityId: r.id, docNo: r.doc_no, action: 'Withdrawn', detail: req.body.note, user: req.user });
  });
  res.json({ ok: true });
}));

module.exports = router;
module.exports.queueOf = queueOf;
module.exports.stockRows = stockRows;
