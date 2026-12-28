'use strict';
const { termsFor } = require('./company');
/**
 * Procurement, the way an online order works (design/prototype:
 * screens-proc.js and logic.js — suggestions, decidePrn, cart,
 * cartLocked, planSplit, placeOrder, prnFill).
 *
 * Every function takes the caller's connection (or null) so it can run
 * inside a transaction. Nothing here stores a balance: what is in the
 * cart is the sum of its entries, what is still to decide is the PRN
 * flow less the cart and less what was asked of another site.
 */
const { many, one, run } = require('../config/db');
const { centralStoreOf, freeStock } = require('./dispatch');
const { nextDocNo } = require('./docNo');
const { log } = require('./audit');
const chain = require('./approvals');
const { badRequest, conflict } = require('./errors');

const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const keyOf = (branchId, itemId, makeId) => `${branchId}:${itemId}:${makeId || 0}`;

/** The rate last paid for each item on an approved order; the standard rate when never bought. */
async function lastPaid(conn, itemIds) {
  const ids = [...new Set(itemIds.map(Number))].filter(Boolean);
  if (!ids.length) return new Map();
  const [paid, std] = await Promise.all([
    many(`SELECT pol.item_id, pol.rate FROM purchase_order_lines pol JOIN purchase_orders po ON po.id = pol.po_id
           WHERE po.status = 'APPROVED' AND pol.item_id IN (?) ORDER BY po.po_date DESC, pol.id DESC`, [ids], conn),
    many(`SELECT id, std_rate, gst_rate FROM items WHERE id IN (?)`, [ids], conn),
  ]);
  const out = new Map();
  for (const s of std) out.set(Number(s.id), { rate: N(s.std_rate), gst: N(s.gst_rate) || 18 });
  const seen = new Set();
  for (const p of paid) {
    if (seen.has(p.item_id)) continue;
    seen.add(p.item_id);
    out.set(Number(p.item_id), { ...(out.get(Number(p.item_id)) || { gst: 18 }), rate: N(p.rate) });
  }
  return out;
}

/**
 * Every approved PRN item, with what is still to decide once the cart
 * and requests to other sites are taken off. One row per PRN item.
 */
async function prnLines(conn, { branchId, indentId, indentIds } = {}) {
  const where = [`i.status = 'APPROVED'`];
  const p = [];
  if (branchId) { where.push('i.branch_id = ?'); p.push(branchId); }
  if (indentId) { where.push('i.id = ?'); p.push(indentId); }
  if (indentIds) { if (!indentIds.length) return []; where.push('i.id IN (?)'); p.push(indentIds); }
  const rows = await many(
    `SELECT f.indent_id, ANY_VALUE(i.doc_no) AS doc_no, ANY_VALUE(i.needed_by) AS needed_by, ANY_VALUE(i.indent_date) AS indent_date,
            ANY_VALUE(i.branch_id) AS branch_id, ANY_VALUE(i.site_id) AS site_id, ANY_VALUE(s.name) AS site_name,
            ANY_VALUE(u.name) AS raised_by, f.item_id, ANY_VALUE(f.item_code) AS code, ANY_VALUE(f.item_name) AS name,
            ANY_VALUE(f.uom) AS uom, MIN(f.make_id) AS make_id, MIN(f.make_name) AS make,
            SUM(f.indented_qty) AS asked, MIN(f.to_decide_qty) AS to_decide, MIN(f.from_stock_qty) AS from_stock,
            MIN(f.committed_qty) AS committed, MIN(f.at_site_qty) AS at_site, MIN(f.in_transit_qty) AS in_transit
       FROM v_indent_item_flow f
       JOIN indents i ON i.id = f.indent_id
       JOIN sites s ON s.id = i.site_id
       LEFT JOIN users u ON u.id = i.raised_by
      WHERE ${where.join(' AND ')}
      GROUP BY f.indent_id, f.item_id
      ORDER BY MIN(i.needed_by) IS NULL, MIN(i.needed_by), f.indent_id, MIN(f.item_name)`, p, conn);
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.indent_id))];
  const [cart, xfer] = await Promise.all([
    many(`SELECT indent_id, item_id, SUM(qty) AS qty FROM v_procure_cart WHERE indent_id IN (?) GROUP BY indent_id, item_id`, [ids], conn),
    many(`SELECT r.indent_id, l.item_id, SUM(l.requested_qty) AS asked, SUM(CASE WHEN r.status IN ('SUBMITTED','ACCEPTED') THEN l.pending_qty ELSE 0 END) AS pending
            FROM transfer_requests r JOIN v_tr_line_status l ON l.tr_id = r.id
           WHERE r.indent_id IN (?) AND r.status IN ('SUBMITTED','ACCEPTED') GROUP BY r.indent_id, l.item_id`, [ids], conn),
  ]);
  const k = (r) => `${r.indent_id}:${r.item_id}`;
  const c = new Map(cart.map((r) => [k(r), N(r.qty)]));
  const x = new Map(xfer.map((r) => [k(r), { asked: N(r.asked), pending: N(r.pending) }]));
  return rows.map((r) => {
    const cartQty = c.get(k(r)) || 0;
    const xf = x.get(k(r)) || { asked: 0, pending: 0 };
    return {
      indentId: r.indent_id, docNo: r.doc_no, need: iso(r.needed_by), raised: iso(r.indent_date), branchId: r.branch_id,
      siteId: r.site_id, site: r.site_name, by: r.raised_by,
      itemId: r.item_id, makeId: r.make_id, code: r.code, name: r.name, uom: r.uom, make: r.make,
      asked: N(r.asked), fromStock: N(r.from_stock), committed: N(r.committed), cart: cartQty, xfer: xf.asked,
      atSite: N(r.at_site), inTransit: N(r.in_transit),
      toDecide: Math.max(0, r3(N(r.to_decide) - cartQty - xf.pending)),
    };
  });
}

/** Free stock at each branch's central store, for the items asked about. */
async function freeAt(conn, lines) {
  const out = new Map(); // branchId -> { store, free: Map(itemId -> free) }
  for (const b of [...new Set(lines.map((l) => l.branchId))]) {
    const store = await centralStoreOf(conn, b);
    const items = [...new Set(lines.filter((l) => l.branchId === b).map((l) => l.itemId))];
    const f = store ? await freeStock(conn, store.id, items) : new Map();
    out.set(b, { store: store || null, free: new Map([...f].map(([id, v]) => [id, v.free])) });
  }
  return out;
}

/** The suggestion: what the store has free goes first, to the PRN needed soonest. */
async function suggestions(conn, lines) {
  const open = lines.filter((l) => l.toDecide > 0.0005);
  const at = await freeAt(conn, open);
  const left = new Map();
  const out = new Map(); // indentId -> [{...line, store, buy, free}]
  const sorted = [...open].sort((a, b) => ((a.need || '9999') < (b.need || '9999') ? -1 : (a.need || '9999') > (b.need || '9999') ? 1
    : a.indentId - b.indentId || String(a.name).localeCompare(String(b.name))));
  for (const l of sorted) {
    const k = `${l.branchId}:${l.itemId}`;
    if (!left.has(k)) left.set(k, at.get(l.branchId)?.free.get(l.itemId) || 0);
    const st = r3(Math.min(left.get(k), l.toDecide));
    left.set(k, r3(left.get(k) - st));
    if (!out.has(l.indentId)) out.set(l.indentId, []);
    out.get(l.indentId).push({ ...l, free: at.get(l.branchId)?.free.get(l.itemId) || 0, store: st, buy: r3(l.toDecide - st) });
  }
  return { byPrn: out, stores: at };
}

/** Add to (or take from) the cart: one ledger entry. */
async function cartEntry(conn, { branchId, indentId, srLineId, itemId, makeId, qty, reason, refId, user }) {
  if (Math.abs(N(qty)) < 0.0005) return;
  await run(
    `INSERT INTO procure_cart_entries (branch_id, indent_id, sr_line_id, item_id, make_id, qty, reason, ref_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [branchId, indentId || null, srLineId || null, itemId, makeId || null, r3(qty), reason, refId || null, user?.id || null], conn);
}

/** Store-request lines: asked, in the cart, ordered and received. */
async function srLines(conn, requestIds) {
  if (!requestIds.length) return [];
  const rows = await many(
    `SELECT l.id, l.request_id, l.item_id, l.make_id, mk.name AS make, it.code, it.name, u.code AS uom, l.qty, r.status, r.branch_id,
            COALESCE((SELECT SUM(c.qty) FROM v_procure_cart c WHERE c.sr_line_id = l.id), 0) AS cart,
            COALESCE((SELECT SUM(x.qty) FROM po_line_store_requests x JOIN purchase_order_lines pol ON pol.id = x.po_line_id
                        JOIN purchase_orders po ON po.id = pol.po_id WHERE x.sr_line_id = l.id AND po.status IN ('SUBMITTED','APPROVED')), 0) AS ordered,
            COALESCE((SELECT SUM(CASE WHEN pol.qty > 0 THEN ls.received_qty * (x.qty / pol.qty) ELSE 0 END)
                        FROM po_line_store_requests x JOIN purchase_order_lines pol ON pol.id = x.po_line_id
                        JOIN purchase_orders po ON po.id = pol.po_id JOIN v_po_line_status ls ON ls.po_line_id = pol.id
                       WHERE x.sr_line_id = l.id AND po.status = 'APPROVED'), 0) AS received
       FROM store_request_lines l JOIN store_requests r ON r.id = l.request_id
       JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id LEFT JOIN makes mk ON mk.id = l.make_id
      WHERE l.request_id IN (?) ORDER BY l.id`, [requestIds], conn);
  return rows.map((l) => {
    const qty = N(l.qty); const cart = N(l.cart); const ordered = N(l.ordered); const rcv = r3(Math.min(N(l.received), ordered));
    return { lineId: l.id, requestId: l.request_id, itemId: l.item_id, makeId: l.make_id || null, make: l.make || null, code: l.code, name: l.name, uom: l.uom, qty, cart,
      ord: r3(Math.max(0, ordered - rcv)), rcv, left: l.status === 'OPEN' ? Math.max(0, r3(qty - cart - ordered)) : 0, branchId: l.branch_id };
  });
}

/** Where a store request stands, as the prototype says it (ERP.srState). */
function srState(r, lines) {
  if (r.status === 'CLOSED') return { k: 'closed', label: `Closed${r.close_note ? ` · ${r.close_note}` : ''}`, tone: 'neutral' };
  const t = (k) => lines.reduce((a, l) => a + (l[k] || 0), 0);
  if (t('rcv') > 0.0005 && t('rcv') >= t('qty') - 0.0005) return { k: 'done', label: 'Received in full', tone: 'done' };
  if (t('rcv') > 0.0005) return { k: 'part', label: 'Part received', tone: 'attention' };
  if (t('ord') > 0.0005) return { k: 'ordered', label: 'Ordered', tone: 'info' };
  if (t('cart') > 0.0005 && t('left') < 0.0005) return { k: 'cart', label: 'Being bought', tone: 'info' };
  if (t('cart') > 0.0005) return { k: 'cart', label: 'Part in the cart', tone: 'info' };
  return { k: 'open', label: 'With Procurement', tone: 'attention' };
}

/**
 * The cart: one group per branch and item (and make), with every PRN
 * line and store-request line in it, soonest needed first.
 */
async function cartGroups(conn, { branchId } = {}) {
  const rows = await many(
    `SELECT c.branch_id, c.indent_id, c.sr_line_id, c.item_id, c.make_id, c.qty,
            it.code, it.name, u.code AS uom, mk.name AS make, br.name AS branch,
            i.doc_no AS prn, i.needed_by AS prn_need, i.site_id, s.name AS site_name,
            sr.id AS sr_id, sr.doc_no AS sr_no, sr.needed_by AS sr_need, sr.for_whom
       FROM v_procure_cart c
       JOIN items it ON it.id = c.item_id JOIN uoms u ON u.id = it.uom_id
       JOIN branches br ON br.id = c.branch_id
       LEFT JOIN makes mk ON mk.id = c.make_id
       LEFT JOIN indents i ON i.id = c.indent_id LEFT JOIN sites s ON s.id = i.site_id
       LEFT JOIN store_request_lines srl ON srl.id = c.sr_line_id LEFT JOIN store_requests sr ON sr.id = srl.request_id
      ${branchId ? 'WHERE c.branch_id = ?' : ''}`, branchId ? [branchId] : [], conn);
  const groups = new Map();
  for (const r of rows) {
    const k = keyOf(r.branch_id, r.item_id, r.make_id);
    if (!groups.has(k)) {
      groups.set(k, { key: k, branchId: r.branch_id, branch: r.branch, itemId: r.item_id, makeId: r.make_id, code: r.code, name: r.name,
        uom: r.uom, make: r.make, total: 0, parts: [] });
    }
    const g = groups.get(k);
    g.total = r3(g.total + N(r.qty));
    g.parts.push(r.indent_id
      ? { indentId: r.indent_id, prn: r.prn, siteId: r.site_id, site: r.site_name, need: iso(r.prn_need), qty: N(r.qty) }
      : { srLineId: r.sr_line_id, srId: r.sr_id, sr: r.sr_no, need: iso(r.sr_need), forWhom: r.for_whom, qty: N(r.qty) });
  }
  for (const g of groups.values()) g.parts.sort((a, b) => ((a.need || '9999') < (b.need || '9999') ? -1 : 1));
  return [...groups.values()];
}

/**
 * Order requests not yet placed. Since 27 Dec 2026 an order is placed
 * the moment it is sent, so these are only older ones: sent back by
 * Management then, or ready to be placed. What they hold is locked in the cart.
 */
async function openRequests(conn, { branchId } = {}) {
  const rows = await many(
    `SELECT c.id, c.doc_no, c.branch_id, c.status, c.chosen_supplier_id, sp.name AS supplier, c.decided_note, c.plan_json,
            c.created_at, c.decided_at, ac.status AS chain_status, ac.level, ac.levels
       FROM comparisons c LEFT JOIN suppliers sp ON sp.id = c.chosen_supplier_id
       LEFT JOIN approval_chains ac ON ac.doc_type = 'COMPARISON' AND ac.doc_id = c.id
      WHERE c.status IN ('DRAFT','DECIDED','APPROVED')
        AND NOT EXISTS (SELECT 1 FROM purchase_orders po WHERE po.comparison_id = c.id AND po.status <> 'CANCELLED')
        AND (c.plan_json IS NOT NULL OR c.status = 'APPROVED')
        ${branchId ? 'AND c.branch_id = ?' : ''}
      ORDER BY c.id DESC`, branchId ? [branchId] : [], conn);
  if (!rows.length) return [];
  const items = await many(
    `SELECT ci.comparison_id, ci.item_id, ci.make_id, ci.qty, it.code, it.name, u.code AS uom
       FROM comparison_items ci JOIN items it ON it.id = ci.item_id JOIN uoms u ON u.id = it.uom_id
      WHERE ci.comparison_id IN (?) ORDER BY it.name`, [rows.map((r) => r.id)], conn);
  return rows.map((r) => {
    const back = r.status === 'DRAFT';
    const st = back ? ['Sent back · fix and resend', 'stopped'] : r.status === 'APPROVED' ? ['Ready · choose delivery and place', 'attention']
      : ['Rates with Management', 'info'];
    return { id: r.id, docNo: r.doc_no, branchId: r.branch_id, status: back ? 'RETURNED' : r.status, supplier: r.supplier, supplierId: r.chosen_supplier_id,
      reason: r.decided_note, plan: typeof r.plan_json === 'string' ? JSON.parse(r.plan_json) : r.plan_json, stage: st,
      level: r.level, levels: r.levels, on: iso(r.decided_at || r.created_at),
      items: items.filter((x) => x.comparison_id === r.id).map((x) => ({ itemId: x.item_id, makeId: x.make_id, code: x.code, name: x.name, uom: x.uom, qty: N(x.qty),
        key: keyOf(r.branch_id, x.item_id, x.make_id) })) };
  });
}

/** What of each cart group is already in an order request. */
function lockedBy(reqs) {
  const out = new Map();
  for (const r of reqs) {
    for (const x of r.items) {
      const e = out.get(x.key) || { qty: 0, by: [] };
      e.qty = r3(e.qty + x.qty); e.by.push({ id: r.id, docNo: r.docNo, stage: r.stage });
      out.set(x.key, e);
    }
  }
  return out;
}

/**
 * Where an order would deliver each item, the way the order itself will
 * be: store-request lines and PRNs not sent straight to their site go to
 * the central store; anything ordered past the cart goes there too.
 */
function planSplit(groups, qty, direct, storeId) {
  const out = new Map(); // placeId -> { items: Map(key -> qty), allocs: [] }
  const add = (pl, key, q, part) => {
    if (!out.has(pl)) out.set(pl, { items: new Map(), allocs: [] });
    const o = out.get(pl);
    o.items.set(key, r3((o.items.get(key) || 0) + q));
    o.allocs.push({ key, qty: q, part });
  };
  for (const [key, q0] of Object.entries(qty)) {
    let rem = N(q0);
    const g = groups.find((x) => x.key === key);
    for (const pt of g ? g.parts : []) {
      if (rem <= 0.0005) break;
      const take = r3(Math.min(rem, pt.qty));
      if (take <= 0) continue;
      rem = r3(rem - take);
      add(pt.srLineId ? storeId : direct && direct[pt.siteId] ? pt.siteId : storeId, key, take, pt);
    }
    if (rem > 0.0005) add(storeId, key, rem, null);
  }
  return out;
}

/**
 * Place the orders of an order request. One purchase order
 * per delivery address, each signed by the GM of the project it serves
 * (Management when it serves stock or more than one project), then
 * Management. What each order is bought for comes out of the cart.
 */
async function placeOrders(conn, cmpId, user) {
  const c = await one(`SELECT * FROM comparisons WHERE id = ? FOR UPDATE`, [cmpId], conn);
  const plan = typeof c.plan_json === 'string' ? JSON.parse(c.plan_json) : c.plan_json;
  if (!plan) throw badRequest(`${c.doc_no} has no delivery plan`);
  const store = await centralStoreOf(conn, c.branch_id);
  if (!store) throw badRequest('There is no store to receive this order yet — Planning adds one under Stores');
  const cs = await one(`SELECT * FROM comparison_suppliers WHERE comparison_id = ? AND supplier_id = ?`, [c.id, c.chosen_supplier_id], conn);
  if (!cs) throw badRequest(`${c.doc_no} has no chosen supplier`);
  const items = await many(
    `SELECT ci.id, ci.item_id, ci.make_id, ci.qty, it.uom_id, q.rate
       FROM comparison_items ci JOIN items it ON it.id = ci.item_id
       LEFT JOIN comparison_quotes q ON q.comparison_item_id = ci.id AND q.comparison_supplier_id = ?
      WHERE ci.comparison_id = ?`, [cs.id, c.id], conn);
  const groups = await cartGroups(conn, { branchId: c.branch_id });
  // a PRN's share is capped by what it is still owed, so an order never overfills it
  const owed = new Map((await many(
    `SELECT f.indent_id, f.item_id, MIN(f.to_order_qty) AS q FROM v_indent_item_flow f
      WHERE f.indent_id IN (?) GROUP BY f.indent_id, f.item_id`,
    [[0, ...new Set(groups.flatMap((g) => g.parts.filter((p) => p.indentId).map((p) => p.indentId)))]], conn))
    .map((r) => [`${r.indent_id}:${r.item_id}`, N(r.q)]));
  for (const g of groups) {
    for (const p of g.parts) if (p.indentId) p.qty = Math.min(p.qty, owed.get(`${p.indentId}:${g.itemId}`) || 0);
  }
  const qty = {};
  for (const it of items) qty[keyOf(c.branch_id, it.item_id, it.make_id)] = N(it.qty);
  const split = planSplit(groups, qty, plan.direct || {}, store.id);
  const disc = N(cs.discount_pct);
  const days = N(cs.delivery_days) || N(plan.days) || 7;
  const placed = [];
  // the store's order last, as in the prototype's list of deliveries
  const places = [...split.keys()].sort((a, b) => (a === store.id) - (b === store.id));
  let freightLeft = N(cs.freight);
  for (const place of places) {
    const o = split.get(place);
    const docNo = await nextDocNo(conn, 'PO', today());
    const prnIds = [...new Set(o.allocs.filter((a) => a.part?.indentId).map((a) => a.part.indentId))];
    const sites = [...new Set(o.allocs.filter((a) => a.part?.siteId).map((a) => a.part.siteId))];
    const po = await run(
      `INSERT INTO purchase_orders (doc_no, branch_id, supplier_id, comparison_id, deliver_to_id, po_date, expected_date,
                                    status, submitted_at, notes, terms_json, freight, freight_gst, created_by)
       VALUES (?, ?, ?, ?, ?, CURDATE(), ?, 'SUBMITTED', NOW(), ?, ?, ?, ?, ?)`,
      [docNo, c.branch_id, c.chosen_supplier_id, c.id, place, addDays(days), plan.notes || null, JSON.stringify(plan.terms || termsFor(cs.credit_days)),
        place === places[places.length - 1] ? freightLeft : 0, place === places[places.length - 1] && freightLeft ? N(cs.freight_gst) : 0, c.created_by || user?.id || null], conn);
    if (place === places[places.length - 1]) freightLeft = 0;
    for (const id of prnIds) await run(`INSERT IGNORE INTO purchase_order_indents (po_id, indent_id) VALUES (?, ?)`, [po.insertId, id], conn);
    for (const [key, q] of o.items) {
      const it = items.find((x) => keyOf(c.branch_id, x.item_id, x.make_id) === key);
      const rate = Math.round(N(it.rate) * (1 - disc / 100) * 100) / 100;
      const gst = plan.gst && plan.gst[key] != null ? N(plan.gst[key]) : 18;
      const line = await run(
        `INSERT INTO purchase_order_lines (po_id, item_id, make_id, uom_id, qty, rate, gst_rate) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [po.insertId, it.item_id, it.make_id || null, it.uom_id, r3(q), rate, gst], conn);
      for (const a of o.allocs.filter((x) => x.key === key && x.part)) {
        if (a.part.indentId) {
          await run(`INSERT INTO po_line_indents (po_line_id, indent_id, qty) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE qty = qty + VALUES(qty)`,
            [line.insertId, a.part.indentId, a.qty], conn);
          await cartEntry(conn, { branchId: c.branch_id, indentId: a.part.indentId, itemId: it.item_id, makeId: it.make_id, qty: -a.qty, reason: 'ORDERED', refId: line.insertId, user });
        } else {
          await run(`INSERT INTO po_line_store_requests (po_line_id, sr_line_id, qty) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE qty = qty + VALUES(qty)`,
            [line.insertId, a.part.srLineId, a.qty], conn);
          await cartEntry(conn, { branchId: c.branch_id, srLineId: a.part.srLineId, itemId: it.item_id, makeId: it.make_id, qty: -a.qty, reason: 'ORDERED', refId: line.insertId, user });
        }
      }
    }
    await run(`INSERT INTO po_events (po_id, action, user_id, note) VALUES (?, 'SUBMITTED', ?, ?)`, [po.insertId, user?.id || null, `Placed from ${c.doc_no}`], conn);
    // the GM of the project it serves signs first; stock, or several projects, go to Management
    await chain.open(conn, { docType: 'PO', docId: po.insertId, docNo, branchId: c.branch_id,
      siteId: place !== store.id ? place : sites.length === 1 ? sites[0] : store.id, userId: c.created_by || user?.id, raisedBy: c.created_by || user?.id });
    await log(conn, { entity: 'PO', entityId: po.insertId, docNo, action: 'Placed', detail: `from ${c.doc_no}`, user });
    placed.push({ id: po.insertId, docNo, place });
  }
  return placed;
}

module.exports = {
  N, r3, iso, today, addDays, keyOf,
  lastPaid, prnLines, freeAt, suggestions, cartEntry, srLines, srState, cartGroups, openRequests, lockedBy, planSplit, placeOrders,
};
