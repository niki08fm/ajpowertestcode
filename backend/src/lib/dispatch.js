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

/** The branch's central store: the one marked central, else the first. */
function centralStoreOf(conn, branchId) {
  return one(
    `SELECT id, name, branch_id FROM sites
      WHERE branch_id = ? AND site_type = 'STORE' AND status = 'ACTIVE'
      ORDER BY is_central DESC, id LIMIT 1`, [branchId], conn);
}

/** Shelf, held and free stock of some items at a store. */
async function freeStock(conn, storeId, itemIds) {
  if (!itemIds.length) return new Map();
  const rows = await many(
    `SELECT i.id AS item_id, COALESCE(b.qty, 0) AS shelf, COALESCE(h.held_qty, 0) AS held
       FROM items i
       LEFT JOIN v_stock_balance b ON b.item_id = i.id AND b.site_id = ?
       LEFT JOIN v_store_held h    ON h.item_id = i.id AND h.store_id = ?
      WHERE i.id IN (?)`, [storeId, storeId, itemIds], conn);
  return new Map(rows.map((r) => [Number(r.item_id), {
    shelf: Number(r.shelf),
    held: Number(r.held),
    free: Math.max(round3(Number(r.shelf) - Number(r.held)), 0),
  }]));
}

/**
 * Procurement's "send from the store". All the lines or none of them.
 * Each is capped by the PRN item's still-to-decide and by the central
 * store's free stock.
 */
async function instruct(conn, lines, user) {
  const ids = [...new Set(lines.map((l) => Number(l.indentId)))];
  const prns = await many(
    `SELECT id, doc_no, site_id, branch_id, status FROM indents WHERE id IN (?)`, [ids], conn);
  if (prns.length !== ids.length) throw badRequest('One of those PRNs does not exist');
  const notOk = prns.find((p) => p.status !== 'APPROVED');
  if (notOk) throw conflict(`${notOk.doc_no} is not approved`);
  const branches = [...new Set(prns.map((p) => p.branch_id))];
  if (branches.length > 1) throw badRequest('Those PRNs are in different branches');
  const central = await centralStoreOf(conn, branches[0]);
  if (!central) throw badRequest('This branch has no store yet');
  const store = await lockStore(conn, central.id);

  // several lines for the same PRN item are one decision
  const want = new Map();
  for (const l of lines) {
    const k = `${Number(l.indentId)}:${Number(l.itemId)}`;
    want.set(k, round3((want.get(k) || 0) + Number(l.qty)));
  }
  const free = await freeStock(conn, store.id, [...new Set(lines.map((l) => Number(l.itemId)))]);
  const promised = new Map();
  const made = [];
  for (const [k, qty] of want) {
    const [indentId, itemId] = k.split(':').map(Number);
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
    const total = round3((promised.get(itemId) || 0) + qty);
    const fr = free.get(itemId) || { free: 0 };
    if (total > fr.free + 0.0005) {
      throw conflict(
        `${f.item_code} — ${f.item_name}: ${store.name} has ${round3(fr.free)} free, `
        + `so ${total} cannot be promised.`, { itemId, available: fr.free });
    }
    promised.set(itemId, total);
    const r = await run(
      `INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, make_id,
                                          qty, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PROCUREMENT', ?)`,
      [prn.branch_id, store.id, prn.site_id, indentId, itemId, f.make_id, qty, user?.id || null], conn);
    made.push({ id: r.insertId, indentId, itemId, qty });
  }
  for (const p of prns) {
    const mine = made.filter((m) => m.indentId === p.id);
    if (mine.length) {
      await log(conn, { entity: 'PRN', entityId: p.id, docNo: p.doc_no, action: 'Sent from store',
        detail: `${mine.length} item(s) · to ${store.name}`, user });
    }
  }
  return { store: { id: store.id, name: store.name }, made };
}

module.exports = { round3, lockStore, centralStoreOf, freeStock, instruct };
