'use strict';
const { many, one, run } = require('../config/db');
const { conflict, badRequest } = require('./errors');
const { log } = require('./audit');

/**
 * Dispatch instructions: every rule in one place.
 * Spec: docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
 *
 * Procurement decides how a PRN item is filled. "Send from the store"
 * is an instruction; so is what a confirmed GRN brings in for a PRN.
 * The Store sends only what is instructed. Instructions are never
 * edited, and every function here runs inside its caller's
 * transaction, with the store row locked so that two people cannot
 * promise or send the same stock.
 */

const round3 = (n) => Math.round(Number(n) * 1000) / 1000;

/** Hold the store for the rest of the transaction. */
async function lockStore(conn, storeId) {
  const s = await one(
    `SELECT id, name, branch_id, site_type FROM sites WHERE id = ? FOR UPDATE`, [storeId], conn);
  if (!s || s.site_type !== 'STORE') throw badRequest('That is not a store');
  return s;
}

/**
 * The store that serves a branch: the branch's own store (the one marked
 * central, else the first), and for a branch with no store of its own the
 * main central store. AJ Power runs one central store, in Hyderabad, and it
 * serves the sites of every branch (12 Nov 2026).
 */
const SERVING_ORDER = `(st.branch_id = ?) DESC, st.is_central DESC, st.id`;
function centralStoreOf(conn, branchId) {
  return one(
    `SELECT st.id, st.name, st.code, st.branch_id, st.is_central FROM sites st
      WHERE st.site_type = 'STORE' AND st.status = 'ACTIVE'
      ORDER BY ${SERVING_ORDER} LIMIT 1`, [branchId], conn);
}

/** The branches a store serves: its own, and if it is the main central store every branch without a store. */
async function branchesServedBy(conn, storeId) {
  const rows = await many(
    `SELECT b.id FROM branches b
      WHERE (SELECT st.id FROM sites st WHERE st.site_type = 'STORE' AND st.status = 'ACTIVE'
              ORDER BY (st.branch_id = b.id) DESC, st.is_central DESC, st.id LIMIT 1) = ?`, [storeId], conn);
  const own = await one(`SELECT branch_id FROM sites WHERE id = ?`, [storeId], conn);
  const ids = new Set(rows.map((r) => Number(r.id)));
  if (own) ids.add(Number(own.branch_id));
  return [...ids];
}

/** SQL for "the store that serves the branch in <col>", to compare with a store id inside a query. */
const servingStoreSql = (col) => `(SELECT st.id FROM sites st WHERE st.site_type = 'STORE' AND st.status = 'ACTIVE'
  ORDER BY (st.branch_id = ${col}) DESC, st.is_central DESC, st.id LIMIT 1)`;

/** Shelf, held and free stock of some items at a store. */
async function freeStock(conn, storeId, itemIds) {
  if (!itemIds.length) return new Map();
  const rows = await many(
    `SELECT i.id AS item_id, COALESCE(b.qty, 0) AS shelf,
            COALESCE(h.held_qty, 0) + COALESCE(rv.review_qty, 0) AS held
       FROM items i
       LEFT JOIN v_stock_balance b ON b.item_id = i.id AND b.site_id = ?
       LEFT JOIN v_store_held h    ON h.item_id = i.id AND h.store_id = ?
       -- damaged or missing, waiting for approval: not free to promise
       LEFT JOIN v_store_review rv ON rv.item_id = i.id AND rv.store_id = ?
      WHERE i.id IN (?)`, [storeId, storeId, storeId, itemIds], conn);
  return new Map(rows.map((r) => [Number(r.item_id), {
    shelf: Number(r.shelf),
    held: Number(r.held),
    free: Math.max(round3(Number(r.shelf) - Number(r.held)), 0),
  }]));
}

/** Every central store that can be asked to send: one per branch, Hyderabad, Pune, Bengaluru … */
function activeStores(conn) {
  return many(
    `SELECT st.id, st.name, st.code, st.branch_id, br.name AS branch, st.is_central
       FROM sites st JOIN branches br ON br.id = st.branch_id
      WHERE st.site_type = 'STORE' AND st.status = 'ACTIVE'
      ORDER BY st.is_central DESC, br.name, st.id`, [], conn);
}

/**
 * Procurement's "send from the store". All the lines or none of them.
 * Each line may name the store that sends it (6 Dec 2026: every branch
 * has its own central store, and Procurement chooses); a line that names
 * none goes to the store serving the PRN's branch, as before. Each is
 * capped by the PRN item's still-to-decide and by that store's free stock.
 */
async function instruct(conn, lines, user) {
  const ids = [...new Set(lines.map((l) => Number(l.indentId)))];
  const prns = await many(
    `SELECT id, doc_no, site_id, branch_id, status FROM indents WHERE id IN (?)`, [ids], conn);
  if (prns.length !== ids.length) throw badRequest('One of those PRNs does not exist');
  const notOk = prns.find((p) => p.status !== 'APPROVED');
  if (notOk) throw conflict(`${notOk.doc_no} is not approved`);

  // the store each line goes to: the one named, else the PRN branch's own
  const serving = new Map();
  for (const b of [...new Set(prns.map((p) => p.branch_id))]) serving.set(b, await centralStoreOf(conn, b));
  const withStore = lines.map((l) => {
    const prn = prns.find((p) => p.id === Number(l.indentId));
    const sid = l.storeId ? Number(l.storeId) : serving.get(prn.branch_id)?.id;
    if (!sid) throw badRequest('There is no store to send from yet — Planning adds one under Stores');
    return { ...l, storeId: sid };
  });

  // lock the stores in id order, so two decisions cannot deadlock or promise the same stock
  const stores = new Map();
  for (const sid of [...new Set(withStore.map((l) => l.storeId))].sort((a, b) => a - b)) {
    const st = await lockStore(conn, sid);
    const live = await one(`SELECT status FROM sites WHERE id = ?`, [sid], conn);
    if (live.status !== 'ACTIVE') throw badRequest(`${st.name} is not in use`);
    stores.set(sid, st);
  }

  // several lines for the same PRN item from the same store are one decision
  const want = new Map();
  for (const l of withStore) {
    const k = `${l.storeId}:${Number(l.indentId)}:${Number(l.itemId)}`;
    want.set(k, round3((want.get(k) || 0) + Number(l.qty)));
  }
  // and a PRN item cannot be sent more, from all stores together, than it still has to decide
  const perItem = new Map();
  for (const [k, qty] of want) {
    const ik = k.split(':').slice(1).join(':');
    perItem.set(ik, round3((perItem.get(ik) || 0) + qty));
  }
  const flowOf = new Map();
  for (const [ik, qty] of perItem) {
    const [indentId, itemId] = ik.split(':').map(Number);
    const prn = prns.find((p) => p.id === indentId);
    const f = await one(
      `SELECT item_code, item_name, MIN(make_id) AS make_id, MIN(to_decide_qty) AS to_decide_qty
         FROM v_indent_item_flow WHERE indent_id = ? AND item_id = ?
        GROUP BY item_code, item_name`, [indentId, itemId], conn);
    if (!f) throw badRequest(`That item is not on ${prn.doc_no}`);
    const room = Number(f.to_decide_qty);
    if (qty > room + 0.0005) {
      throw conflict(
        `${f.item_code} — ${f.item_name}: ${prn.doc_no} has ${round3(room)} still to decide, `
        + `so ${qty} cannot be sent from the store.`, { indentId, itemId, available: room });
    }
    flowOf.set(ik, f);
  }

  const free = new Map();
  for (const [sid] of stores) {
    free.set(sid, await freeStock(conn, sid, [...new Set(withStore.filter((l) => l.storeId === sid).map((l) => Number(l.itemId)))]));
  }
  const promised = new Map();
  const made = [];
  for (const [k, qty] of want) {
    const [storeId, indentId, itemId] = k.split(':').map(Number);
    const prn = prns.find((p) => p.id === indentId);
    const store = stores.get(storeId);
    const f = flowOf.get(`${indentId}:${itemId}`);
    const pk = `${storeId}:${itemId}`;
    const total = round3((promised.get(pk) || 0) + qty);
    const fr = free.get(storeId).get(itemId) || { free: 0 };
    if (total > fr.free + 0.0005) {
      throw conflict(
        `${f.item_code} — ${f.item_name}: ${store.name} has ${round3(fr.free)} free, `
        + `so ${total} cannot be promised.`, { storeId, itemId, available: fr.free });
    }
    promised.set(pk, total);
    const r = await run(
      `INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, make_id,
                                          qty, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PROCUREMENT', ?)`,
      [prn.branch_id, store.id, prn.site_id, indentId, itemId, f.make_id, qty, user?.id || null], conn);
    made.push({ id: r.insertId, indentId, itemId, qty, storeId });
  }
  for (const p of prns) {
    for (const [sid, st] of stores) {
      const mine = made.filter((m) => m.indentId === p.id && m.storeId === sid);
      if (mine.length) {
        await log(conn, { entity: 'PRN', entityId: p.id, docNo: p.doc_no, action: 'Sent from store',
          detail: `${mine.length} item(s) · to ${st.name}`, user });
      }
    }
  }
  const first = stores.values().next().value;
  return { store: { id: first.id, name: first.name }, stores: [...stores.values()].map((s) => ({ id: s.id, name: s.name })), made };
}

/**
 * A confirmed GRN releases what arrived to the PRNs its PO lines were
 * bought for: soonest needed first, each up to its share of the line,
 * less what earlier GRNs already released to it. Anything left over is
 * ordinary free stock. Only a receipt at a store releases anything; at
 * a site the material is already where it is needed.
 */
async function releaseForGrn(conn, grnId, user) {
  const g = await one(
    `SELECT g.id, g.doc_no, g.po_id, g.received_at, s.site_type, s.branch_id
       FROM goods_receipts g JOIN sites s ON s.id = g.received_at WHERE g.id = ?`, [grnId], conn);
  if (!g || g.site_type !== 'STORE') return [];
  await lockStore(conn, g.received_at);
  const lines = await many(
    `SELECT gl.po_line_id, pol.item_id, SUM(gl.qty) AS qty
       FROM goods_receipt_lines gl JOIN purchase_order_lines pol ON pol.id = gl.po_line_id
      WHERE gl.grn_id = ? GROUP BY gl.po_line_id, pol.item_id`, [grnId], conn);
  const made = [];
  for (const l of lines) {
    let left = round3(l.qty);
    const shares = await many(
      `SELECT pli.indent_id, pli.qty AS share, i.site_id, i.status,
              COALESCE((SELECT SUM(di.qty) FROM dispatch_instructions di
                         WHERE di.po_line_id = pli.po_line_id AND di.indent_id = pli.indent_id
                           AND di.source = 'GRN'), 0) AS released,
              (SELECT MIN(il.make_id) FROM indent_lines il
                WHERE il.indent_id = pli.indent_id AND il.item_id = ?) AS make_id
         FROM po_line_indents pli JOIN indents i ON i.id = pli.indent_id
        WHERE pli.po_line_id = ?
        ORDER BY i.needed_by IS NULL, i.needed_by, i.indent_date, i.id`,
      [l.item_id, l.po_line_id], conn);
    for (const s of shares) {
      if (left <= 0.0005) break;
      if (s.status !== 'APPROVED') continue;
      const take = round3(Math.min(left, Number(s.share) - Number(s.released)));
      if (take <= 0.0005) continue;
      const r = await run(
        `INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, make_id,
                                            qty, source, po_id, po_line_id, grn_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'GRN', ?, ?, ?, ?)`,
        [g.branch_id, g.received_at, s.site_id, s.indent_id, l.item_id, s.make_id, take,
         g.po_id, l.po_line_id, g.id, user?.id || null], conn);
      made.push({ id: r.insertId, indentId: s.indent_id, itemId: l.item_id, qty: take });
      left = round3(left - take);
    }
  }
  if (made.length) {
    await log(conn, { entity: 'GRN', entityId: g.id, docNo: g.doc_no, action: 'Released to the store',
      detail: `${made.length} PRN item(s) ready to dispatch`, user });
  }
  return made;
}

/** What is ready to send for one PRN item from one store. */
async function readyFor(conn, storeId, indentId, itemId) {
  const r = await one(
    `SELECT COALESCE(SUM(ready_qty), 0) AS ready FROM v_instruction_status
      WHERE store_id = ? AND indent_id = ? AND item_id = ?`, [storeId, indentId, itemId], conn);
  return Number(r.ready);
}

/** Point a challan line's quantity for one PRN at its instructions, oldest first. */
async function fulfil(conn, dcLineId, storeId, indentId, itemId, qty) {
  const open = await many(
    `SELECT instruction_id, ready_qty FROM v_instruction_status
      WHERE store_id = ? AND indent_id = ? AND item_id = ? AND ready_qty > 0.0005
      ORDER BY instruction_id`, [storeId, indentId, itemId], conn);
  let left = round3(qty);
  for (const o of open) {
    if (left <= 0.0005) break;
    const take = round3(Math.min(left, Number(o.ready_qty)));
    await run(
      `INSERT INTO dc_line_instructions (dc_line_id, instruction_id, qty) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE qty = qty + VALUES(qty)`, [dcLineId, o.instruction_id, take], conn);
    left = round3(left - take);
  }
  if (left > 0.0005) throw conflict('More than is ready cannot be sent');
}

module.exports = {
  round3, lockStore, centralStoreOf, activeStores, branchesServedBy, servingStoreSql, freeStock, instruct, releaseForGrn, readyFor, fulfil,
};
