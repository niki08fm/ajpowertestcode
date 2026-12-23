'use strict';
/**
 * Procurement decides, the Store dispatches.
 * Spec: docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
 *
 * Users are found by department, not by fixed id, so the suite follows
 * whatever logins the seed holds.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
process.env.AUTH = 'off';

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { setup } = require('../src/db/setup');
const env = require('../src/config/env');
const { resetTransactional } = require('./reset');

let server; let base; let live = false;
const U = {};

const call = (userId) => (p, opts = {}) => fetch(base + p, {
  ...opts,
  headers: { 'Content-Type': 'application/json', 'X-User-Id': String(userId) },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then(async (r) => ({ status: r.status, body: await r.json() }));

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  if (!/_test$/.test(env.db.database)) {
    throw new Error(`Refusing to run against "${env.db.database}" — it is not a test database.`);
  }
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
  const [users] = await pool.query(`SELECT id, department FROM users WHERE is_active = 1 ORDER BY id`);
  const of = (d) => users.filter((u) => u.department === d).map((u) => u.id);
  [U.plan] = of('Planning');
  [U.gm] = of('General Manager');
  [U.mgmt, U.mgmt2 = U.mgmt] = of('Management');
  [U.site, U.site2 = U.site] = of('Site');
  [U.store] = of('Store');
  [U.buyer] = of('Procurement');
});
after(async () => { if (server) server.close(); await pool.end(); });

/**
 * Both signatures. Level 1 is the site's GM, or Management when there is
 * no GM behind the document (a PO delivered to a central store); level 2
 * is a Management user who has not signed yet. Try them in that order.
 */
async function sign(p) {
  let last = null;
  for (const who of [U.gm, U.mgmt, U.mgmt2]) {
    const r = await call(who)(p, { method: 'POST', body: { action: 'APPROVED' } });
    if (r.status >= 400) continue;
    last = r;
    if (r.body && r.body.done) return r;
  }
  assert.ok(last && last.body.done, `could not sign ${p} all the way through`);
  return last;
}

/** `n` distinct item ids from the master. */
async function itemIds(n) {
  const [rows] = await pool.query(`SELECT id FROM items ORDER BY id LIMIT ?`, [n]);
  return rows.map((r) => r.id);
}

/** A Hyderabad site with a locked BOQ: one work order line per item. */
async function siteWithBoq(name, items, branchId = 1) {
  const api = call(U.plan);
  const [[client]] = await pool.query(`SELECT id FROM clients WHERE branch_id = ? ORDER BY id LIMIT 1`, [branchId]);
  const site = (await api('/sites', { method: 'POST', body: {
    name, branchId, clientId: client.id, headUserId: U.site, keeperUserId: U.site2, gmUserId: U.gm } })).body;
  const wo = (await api('/work-orders', { method: 'POST', body: {
    siteId: site.id, woDate: today(),
    lines: items.map((it, n) => ({ description: `${name} line ${n + 1}`, uom: "No's", qty: it.qty, supplyRate: 100 })) } })).body;
  const prep = (await api('/boq/prepare', { method: 'POST', body: { workOrderId: wo.id } })).body;
  const sheet = (await api(`/boq/${prep.boqId}`)).body;
  for (const [n, w] of sheet.woLines.entries()) {
    await api(`/boq/${prep.boqId}/wo-line/${w.wo_line_id}`, { method: 'PUT', body: {
      estQty: Number(w.qty), items: [{ itemId: items[n].itemId, itemQty: 1 }] } });
  }
  await api(`/boq/${prep.boqId}/submit`, { method: 'POST', body: { overAllow: true, overPct: 100 } });
  await sign(`/boq/${prep.boqId}/decide`);
  const lines = (await api(`/indents/boq/${prep.boqId}/lines`)).body;
  return { id: site.id, lines };
}

/** An approved PRN. `wants`: [{ itemId, qty }]. */
async function approvedPrn(site, wants, neededBy = inDays(7)) {
  const r = await call(U.site)('/indents', { method: 'POST', body: {
    siteId: site.id, indentDate: today(), neededBy, send: true,
    lines: wants.map((w) => ({
      boqLineId: site.lines.find((l) => l.item_id === w.itemId).boq_line_id, qty: w.qty })) } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await sign(`/indents/${r.body.id}/decide`);
  return r.body.id;
}

/** A store in Hyderabad. The first one made is marked central. */
async function makeStore(name, central = true) {
  const r = await call(U.plan)('/sites/stores', { method: 'POST', body: {
    name, branchId: 1, keeperUserId: U.store } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  if (central) await pool.query('UPDATE sites SET is_central = 1 WHERE id = ?', [r.body.id]);
  return r.body.id;
}

/** Put stock on a shelf directly (the opening stock is wiped by the reset). */
const shelve = (storeId, itemId, qty) => pool.query(
  `INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_no, moved_on)
   VALUES (?, ?, ?, 100, 'GRN', 'SEED', ?)`, [storeId, itemId, qty, today()]);

/** One PRN item's row of the flow view. */
async function flow(indentId, itemId) {
  const [rows] = await pool.query(
    `SELECT * FROM v_indent_item_flow WHERE indent_id = ? AND item_id = ?`, [indentId, itemId]);
  return rows[0];
}
const n = (v) => Number(v) || 0;
const whereItIs = (f) => n(f.to_decide_qty) + n(f.being_bought_qty) + n(f.at_store_qty)
  + n(f.in_transit_qty) + n(f.at_site_qty);

const S = {};   // shared state between the tests below, in order

describe('the counting', () => {
  test('an instruction lowers still-to-decide and free stock, and the five words add up', async (t) => {
    if (!live) return t.skip('no database');
    [S.cable, S.mcb, S.panel] = await itemIds(3);
    S.store = await makeStore('Central Store Test');
    await shelve(S.store, S.cable, 70);
    S.kok = await siteWithBoq('Kokapet test', [
      { itemId: S.cable, qty: 500 }, { itemId: S.mcb, qty: 500 }, { itemId: S.panel, qty: 500 }]);
    const prn = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 100 }]);

    const [[prnRow]] = await pool.query(`SELECT branch_id, site_id FROM indents WHERE id = ?`, [prn]);
    await pool.query(
      `INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, qty, source)
       VALUES (?, ?, ?, ?, ?, 60, 'PROCUREMENT')`, [prnRow.branch_id, S.store, prnRow.site_id, prn, S.cable]);

    const f = await flow(prn, S.cable);
    assert.equal(n(f.to_decide_qty), 40);
    assert.equal(n(f.to_order_qty), 40, 'the buying sheet only offers the rest');
    assert.equal(n(f.at_store_qty), 60);
    assert.equal(n(f.ready_qty), 60);
    assert.equal(whereItIs(f), 100);
    const [[held]] = await pool.query(
      `SELECT held_qty FROM v_store_held WHERE store_id = ? AND item_id = ?`, [S.store, S.cable]);
    assert.equal(n(held.held_qty), 60);
    await pool.query(`DELETE FROM dispatch_instructions WHERE indent_id = ?`, [prn]);
  });
});

describe('Procurement sends from store', () => {
  test('the decide list shows still-to-decide and the store free stock', async (t) => {
    if (!live) return t.skip('no database');
    S.prn12 = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 100 }, { itemId: S.mcb, qty: 20 }], inDays(3));
    const r = await call(U.buyer)('/procurement/decide?branchId=1');
    assert.equal(r.status, 200);
    const row = r.body.rows.find((x) => x.indent_id === S.prn12 && x.item_id === S.cable);
    assert.equal(n(row.to_decide_qty), 100);
    assert.equal(n(r.body.stock[1].items[S.cable].free), 70);
    assert.equal(r.body.stock[1].store.id, S.store);
  });

  test('more than the free stock is refused', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.buyer)('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: S.prn12, itemId: S.cable, qty: 71 }] } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
  });

  test('more than is still to decide is refused', async (t) => {
    if (!live) return t.skip('no database');
    await shelve(S.store, S.mcb, 500);
    const r = await call(U.buyer)('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: S.prn12, itemId: S.mcb, qty: 21 }] } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    await pool.query(`DELETE FROM stock_movements WHERE site_id = ? AND item_id = ?`, [S.store, S.mcb]);
  });

  test('sending 60 from store lowers free stock and to-buy at once', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.buyer)('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: S.prn12, itemId: S.cable, qty: 60 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.made[0].ref, /^INS-\d+$/);
    const f = await flow(S.prn12, S.cable);
    assert.equal(n(f.to_decide_qty), 40);
    assert.equal(n(f.to_order_qty), 40);
    const d = (await call(U.buyer)('/procurement/decide?branchId=1')).body;
    assert.equal(n(d.stock[1].items[S.cable].free), 10);
  });

  test('two buyers promising the same stock at once: one is refused', async (t) => {
    if (!live) return t.skip('no database');
    const other = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 10 }]);
    const again = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 10 }]);
    const [a, b] = await Promise.all([
      call(U.buyer)('/procurement/instructions', { method: 'POST', body: { lines: [{ indentId: other, itemId: S.cable, qty: 10 }] } }),
      call(U.buyer)('/procurement/instructions', { method: 'POST', body: { lines: [{ indentId: again, itemId: S.cable, qty: 10 }] } }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    const [[free]] = await pool.query(
      `SELECT b.qty - COALESCE(h.held_qty, 0) AS free FROM v_stock_balance b
         LEFT JOIN v_store_held h ON h.store_id = b.site_id AND h.item_id = b.item_id
        WHERE b.site_id = ? AND b.item_id = ?`, [S.store, S.cable]);
    assert.equal(n(free.free), 0, 'never below zero');
  });

  test('the same item on two BOQ lines of one PRN is one decision', async (t) => {
    if (!live) return t.skip('no database');
    const site = await siteWithBoq('Two lines test', [{ itemId: S.panel, qty: 50 }, { itemId: S.panel, qty: 50 }]);
    const r = await call(U.site)('/indents', { method: 'POST', body: {
      siteId: site.id, indentDate: today(), neededBy: inDays(9), send: true,
      lines: site.lines.map((l) => ({ boqLineId: l.boq_line_id, qty: 5 })) } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await sign(`/indents/${r.body.id}/decide`);
    const d = (await call(U.buyer)('/procurement/decide?branchId=1')).body;
    const rows = d.rows.filter((x) => x.indent_id === r.body.id && x.item_id === S.panel);
    assert.equal(rows.length, 1);
    assert.equal(n(rows[0].to_decide_qty), 10);
  });
});

async function approvedPo(indentIds, deliverToId, lines) {
  const b = call(U.buyer);
  const sup = await b('/suppliers', { method: 'POST', body: { name: `Test Supplier ${Date.now()}${Math.random()}` } });
  assert.equal(sup.status, 201, JSON.stringify(sup.body));
  const po = await b('/purchase-orders', { method: 'POST', body: {
    supplierId: sup.body.id, indentIds, deliverToId, poDate: today(), submit: true,
    lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: 100 })) } });
  assert.equal(po.status, 201, JSON.stringify(po.body));
  await sign(`/purchase-orders/${po.body.id}/decide`);
  const pending = (await b(`/purchase-orders/${po.body.id}/pending`)).body;
  // listed in the order's own sequence, as the supplier's challan follows it
  const ids = pending.lines.map((l) => l.po_line_id);
  assert.deepEqual(ids, [...ids].sort((x, y) => x - y));
  assert.deepEqual(pending.lines.map((l) => l.item_id), lines.filter((l) => l.qty > 0).map((l) => l.itemId).slice(0, ids.length));
  return { id: po.body.id, lines: pending.lines };
}
const receive = (poId, lines, confirm = true) => call(U.store)(`/purchase-orders/${poId}/receipts`, {
  method: 'POST', body: { receiptDate: today(), confirm, lines } });
const instructionsOf = async (indentId, itemId) => {
  const [rows] = await pool.query(
    `SELECT * FROM v_instruction_status WHERE indent_id = ? AND item_id = ? ORDER BY instruction_id`,
    [indentId, itemId]);
  return rows;
};

describe('a confirmed GRN releases to the PRNs', () => {
  test('soonest needed first, capped at each PRN share', async (t) => {
    if (!live) return t.skip('no database');
    S.prn15 = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 30 }], inDays(10));
    // PRN/0012 still has 40 cable to decide; PRN/0015 has 30
    S.po = await approvedPo([S.prn12, S.prn15], S.store, [{ itemId: S.cable, qty: 70 }, { itemId: S.mcb, qty: 20 }]);
    const cableLine = S.po.lines.find((l) => l.item_id === S.cable);
    const r = await receive(S.po.id, [{ poLineId: cableLine.po_line_id, qty: 50 }]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const a = (await instructionsOf(S.prn12, S.cable)).filter((x) => x.source === 'GRN');
    const b = (await instructionsOf(S.prn15, S.cable)).filter((x) => x.source === 'GRN');
    assert.equal(n(a[0].qty), 40, 'PRN/0012 is needed first and gets its whole share');
    assert.equal(n(b[0].qty), 10, 'PRN/0015 gets what is left');
    const f = await flow(S.prn15, S.cable);
    assert.equal(n(f.being_bought_qty), 20);
    assert.equal(whereItIs(f), 30);
  });

  test('a draft GRN releases nothing until it is confirmed', async (t) => {
    if (!live) return t.skip('no database');
    const cableLine = S.po.lines.find((l) => l.item_id === S.cable);
    const r = await receive(S.po.id, [{ poLineId: cableLine.po_line_id, qty: 20 }], false);
    assert.equal(r.status, 201);
    assert.equal((await instructionsOf(S.prn15, S.cable)).filter((x) => x.source === 'GRN').length, 1);
    const c = await call(U.store)(`/grns/${r.body.id}/confirm`, { method: 'POST' });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const b = (await instructionsOf(S.prn15, S.cable)).filter((x) => x.source === 'GRN');
    assert.equal(b.reduce((s, x) => s + n(x.qty), 0), 30);
  });

  test('a PO delivered straight to the site releases nothing', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 5 }]);
    const po = await approvedPo([prn], S.kok.id, [{ itemId: S.panel, qty: 5 }]);
    const r = await call(U.site)(`/purchase-orders/${po.id}/receipts`, { method: 'POST', body: {
      receiptDate: today(), confirm: true, lines: [{ poLineId: po.lines[0].po_line_id, qty: 5 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await instructionsOf(prn, S.panel)).length, 0);
    assert.equal(n((await flow(prn, S.panel)).at_site_qty), 5);
  });

  test('stock received before this change is carried over', async (t) => {
    if (!live) return t.skip('no database');
    // MCB 12 of PRN/0012 arrives; then pretend it arrived before instructions existed
    const mcbLine = S.po.lines.find((l) => l.item_id === S.mcb);
    await receive(S.po.id, [{ poLineId: mcbLine.po_line_id, qty: 12 }]);
    await pool.query(`DELETE FROM dispatch_instructions WHERE indent_id = ? AND item_id = ?`, [S.prn12, S.mcb]);
    const sql = fs.readFileSync(
      path.join(__dirname, '../src/db/migrations/030_carry_over_instructions.sql'), 'utf8');
    await pool.query(sql);
    const c = await instructionsOf(S.prn12, S.mcb);
    assert.equal(c.length, 1);
    assert.equal(c[0].source, 'CARRIED');
    assert.equal(n(c[0].qty), 12);
    await pool.query(sql);   // idempotent
    assert.equal((await instructionsOf(S.prn12, S.mcb)).length, 1);
  });
});

const dcLine = (indentId, itemId, qty) => ({ indentId, itemId, qty });
const challan = (lines, extra = {}) => call(U.store)('/challans', { method: 'POST', body: {
  fromSiteId: S.store, toSiteId: S.kok.id, dcDate: today(), dispatch: true, lines, ...extra } });

describe('the Store sends only what is ready', () => {
  test('PRN material nobody instructed cannot leave a store', async (t) => {
    if (!live) return t.skip('no database');
    const r = await challan([{ itemId: S.cable, qty: 1 }]);
    assert.equal(r.status, 400, JSON.stringify(r.body));
  });

  test('more than is ready is refused', async (t) => {
    if (!live) return t.skip('no database');
    // PRN/0012 cable: 60 from stock + 40 from the GRN = 100 ready
    const r = await challan([dcLine(S.prn12, S.cable, 101)]);
    assert.equal(r.status, 409, JSON.stringify(r.body));
  });

  test('a partial challan leaves the rest ready and held, with transport', async (t) => {
    if (!live) return t.skip('no database');
    const r = await challan([dcLine(S.prn12, S.cable, 50)], {
      transportMode: 'HIRED', transporter: 'Sri Balaji Transport', vehicleNo: 'TS09 AB 1234',
      driver: 'Ramesh', driverPhone: '98480 12345', lrNo: 'LR-4471' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const f = await flow(S.prn12, S.cable);
    assert.equal(n(f.ready_qty), 50);
    assert.equal(n(f.at_store_qty), 50);
    assert.equal(n(f.in_transit_qty), 50);
    assert.equal(whereItIs(f), 100);
    const dc = (await call(U.store)(`/challans/${r.body.id}`)).body;
    assert.ok(dc.lines.every((l) => l.category), 'each line of a challan says its category');
    assert.equal(dc.transporter, 'Sri Balaji Transport');
    assert.equal(dc.lr_no, 'LR-4471');
    assert.equal(dc.to_code !== undefined, true);
  });

  test('two PRNs of one site on one challan split back to their instructions', async (t) => {
    if (!live) return t.skip('no database');
    const r = await challan([dcLine(S.prn12, S.cable, 50), dcLine(S.prn15, S.cable, 30),
      dcLine(S.prn12, S.mcb, 12)]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(n((await flow(S.prn12, S.cable)).ready_qty), 0);
    assert.equal(n((await flow(S.prn15, S.cable)).ready_qty), 0);
    assert.equal(n((await flow(S.prn12, S.mcb)).ready_qty), 0);
  });

  test('a draft claims what is ready; deleting it gives it back', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 4 }]);
    await shelve(S.store, S.panel, 4);
    await call(U.buyer)('/procurement/instructions', { method: 'POST', body: { lines: [{ indentId: prn, itemId: S.panel, qty: 4 }] } });
    const d = await challan([dcLine(prn, S.panel, 4)], { dispatch: false });
    assert.equal(d.status, 201, JSON.stringify(d.body));
    assert.equal(n((await flow(prn, S.panel)).ready_qty), 0);
    assert.equal(n((await flow(prn, S.panel)).at_store_qty), 4, 'still held: it has not left');
    assert.equal((await challan([dcLine(prn, S.panel, 1)])).status, 409);
    await call(U.store)(`/challans/${d.body.id}`, { method: 'DELETE' });
    assert.equal(n((await flow(prn, S.panel)).ready_qty), 4);
  });

  test('another store has nothing ready for these PRNs', async (t) => {
    if (!live) return t.skip('no database');
    const other = await makeStore('Transit Yard Test', false);
    const r = await call(U.store)(`/store/issue?storeId=${other}&indentIds=${S.prn12}`);
    assert.equal(r.status, 400, JSON.stringify(r.body));
  });

  test('the Store list shows ready and the sheet shows where it came from', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 2 }]);
    await shelve(S.store, S.panel, 2);
    await call(U.buyer)('/procurement/instructions', { method: 'POST', body: { lines: [{ indentId: prn, itemId: S.panel, qty: 2 }] } });
    const list = (await call(U.store)(`/store/prns?storeId=${S.store}`)).body;
    const row = list.rows.find((x) => x.indent_id === prn);
    assert.equal(n(row.ready_qty), 2);
    const sheet = (await call(U.store)(`/store/issue?storeId=${S.store}&indentIds=${prn}`)).body;
    assert.equal(sheet.lines[0].readyQty, 2);
    assert.equal(sheet.lines[0].sources[0].source, 'PROCUREMENT');
  });
});

describe('the PRN stage follows the decision', () => {
  test('a PRN sent wholly from the store is at the store, not awaiting a PO', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 3 }]);
    await shelve(S.store, S.panel, 3);
    const r = await call(U.buyer)('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: prn, itemId: S.panel, qty: 3 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const [[p]] = await pool.query(`SELECT stage FROM v_indent_pipeline WHERE indent_id = ?`, [prn]);
    assert.equal(p.stage, 'AT_STORE');
    const q = (await call(U.buyer)('/procurement/queue?branchId=1')).body;
    assert.equal(q.some((x) => x.id === prn), false, 'nothing is left to buy on it');
  });
});

describe('Pending PRNs and To buy show the same numbers', () => {
  test('one PRN can be asked for on its own, with the store free stock', async (t) => {
    if (!live) return t.skip('no database');
    S.pend = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 6 }]);
    await shelve(S.store, S.panel, 2);
    const r = await call(U.buyer)(`/procurement/decide?indentId=${S.pend}&show=ALL`);
    assert.equal(r.status, 200);
    assert.deepEqual([...new Set(r.body.rows.map((x) => x.indent_id))], [S.pend]);
    assert.equal(n(r.body.rows[0].to_decide_qty), 6);
    assert.equal(n(r.body.stock[1].items[S.panel].free), 2);
  });

  test('the item breakdown names the PRN and line, and counts what was sent from store', async (t) => {
    if (!live) return t.skip('no database');
    await call(U.buyer)('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: S.pend, itemId: S.panel, qty: 2 }] } });
    const r = await call(U.buyer)(`/procurement/items/${S.panel}?branchId=1`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = r.body.prns.find((x) => x.id === S.pend);
    assert.ok(p.doc_no && p.lines.length, 'PRN number and its lines');
    assert.equal(n(p.from_stock_qty), 2);
    assert.equal(n(p.to_order_qty), 4);
  });
});

describe('source decision visibility', () => {
  test('Store can see a newly approved PRN but cannot dispatch it without a request', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 5 }]);
    const list = await call(U.store)(`/store/prns?storeId=${S.store}&show=PENDING`);
    assert.equal(list.status, 200);
    assert.equal(n(list.body.rows.find((r) => r.indent_id === prn).ready_qty), 0);
    const attempt = await challan([dcLine(prn, S.panel, 1)]);
    assert.equal(attempt.status, 409);
  });

  test('refill review is audited and keeps the requirement undecided', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 5 }]);
    const note = 'Review after the existing refill is confirmed';
    const saved = await call(U.buyer)('/procurement/reviews', { method: 'POST', body: {
      indentId: prn, itemId: S.panel, note } });
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    const details = await call(U.buyer)(`/procurement/decide?indentId=${prn}&show=ALL`);
    assert.equal(details.body.reviews[0].note, note);
    assert.equal(n(details.body.rows[0].to_decide_qty), 5);
    const [[audit]] = await pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE entity_id = ? AND action = 'Review after refill'", [prn]);
    assert.equal(n(audit.n), 1);
    assert.equal((await call(U.buyer)('/procurement/reviews', { method: 'POST', body: {
      indentId: prn, itemId: S.panel, note: ' ' } })).status, 400);
  });

  test('a partial refill reports remaining allocated stock without increasing free stock prematurely', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 8 }]);
    const po = await approvedPo([prn], S.store, [{ itemId: S.panel, qty: 8 }]);
    await pool.query('UPDATE purchase_orders SET created_at = DATE_SUB(CURRENT_DATE(), INTERVAL 3 DAY) WHERE id = ?', [po.id]);
    const read = async () => (await call(U.buyer)(`/procurement/decide?indentId=${prn}&show=ALL`)).body.stock[1].items[S.panel];
    const before = await read();
    const refill = before.refills.find((r) => r.po_id === po.id);
    assert.ok(refill.raised_at);
    assert.equal(n(refill.days_since_raised), 3);
    assert.equal(refill.status, 'APPROVED');
    assert.equal(n(refill.outstanding_qty), 8);
    assert.equal(n(refill.allocated_qty), 8);
    assert.equal(before.afterReceipt, before.shelf + before.incoming);
    const line = po.lines.find((l) => l.item_id === S.panel);
    const receipt = await receive(po.id, [{ poLineId: line.po_line_id, qty: 3 }], false);
    assert.equal(receipt.status, 201);
    assert.equal((await read()).shelf, before.shelf, 'draft GRN is not physical stock');
    assert.equal((await call(U.store)(`/grns/${receipt.body.id}/confirm`, { method: 'POST' })).status, 200);
    const after = await read();
    const partial = after.refills.find((r) => r.po_id === po.id);
    assert.equal(n(partial.received_qty), 3);
    assert.equal(n(partial.outstanding_qty), 5);
    assert.equal(n(partial.allocated_qty), 5);
    assert.equal(after.free, before.free, 'received material is reserved for its existing PRN');
    await receive(po.id, [{ poLineId: line.po_line_id, qty: 5 }]);
    const completed = (await read()).refills.find((r) => r.po_id === po.id);
    assert.ok(completed, 'completed refills remain visible');
    assert.equal(n(completed.received_qty), 8);
    assert.equal(n(completed.outstanding_qty), 0);
  });

  test('supplier delivery terms and costs appear beside the PRN and can be cleared', async (t) => {
    if (!live) return t.skip('no database');
    const buyer = call(U.buyer);
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 5 }]);
    const supplier = await buyer('/suppliers', { method: 'POST', body: { name: `Sourcing supplier ${Date.now()}` } });
    assert.equal(supplier.status, 201);
    const comparison = await buyer('/comparisons', { method: 'POST', body: {
      indentIds: [prn], items: [{ itemId: S.panel, qty: 5 }], supplierIds: [supplier.body.id] } });
    assert.equal(comparison.status, 201, JSON.stringify(comparison.body));
    const id = comparison.body.id;
    const detail = (await buyer(`/comparisons/${id}`)).body;
    const cs = detail.suppliers[0].comparison_supplier_id;
    assert.equal((await buyer(`/comparisons/${id}/suppliers/${cs}`, { method: 'PATCH', body: {
      deliveryDays: 4, deliveryDestination: 'SITE', quoteDate: today(), validUntil: inDays(7),
      discountPct: 10, freight: 20 } })).status, 200);
    const quote = await buyer(`/comparisons/${id}/quotes`, { method: 'PUT', body: {
      quotes: [{ comparisonItemId: detail.items[0].id, comparisonSupplierId: cs, rate: 100 }] } });
    assert.equal(quote.status, 200, JSON.stringify(quote.body));
    const decision = await buyer(`/procurement/decide?indentId=${prn}&show=ALL`);
    assert.equal(decision.status, 200, JSON.stringify(decision.body));
    const offer = decision.body.offers[0];
    assert.equal(offer.delivery_days, 4);
    assert.equal(offer.delivery_destination, 'SITE');
    assert.equal(n(offer.landed), 470);
    assert.equal((await buyer(`/comparisons/${id}/suppliers/${cs}`, { method: 'PATCH', body: { deliveryDays: -1 } })).status, 400);
    assert.equal((await buyer(`/comparisons/${id}/suppliers/${cs}`, { method: 'PATCH', body: { validUntil: '2000-01-01' } })).status, 400);
    assert.equal((await buyer(`/comparisons/${id}/suppliers/${cs}`, { method: 'PATCH', body: { quoteDate: '2026-02-30' } })).status, 400);
    const cleared = await buyer(`/comparisons/${id}/suppliers/${cs}`, { method: 'PATCH', body: { deliveryDays: null, deliveryDestination: null } });
    assert.equal(cleared.body.delivery_days, null);
    assert.equal(cleared.body.delivery_destination, null);
  });
});

describe('Request Store for selected PRNs', () => {
  test('only selected demand is shown, shared stock is requested once, and PO demand is the remainder', async (t) => {
    if (!live) return t.skip('no database');
    const itemId = (await itemIds(4))[3];
    const site = await siteWithBoq('Batch Store request', [{ itemId, qty: 100 }]);
    const first = await approvedPrn(site, [{ itemId, qty: 20 }], inDays(2));
    const second = await approvedPrn(site, [{ itemId, qty: 10 }], inDays(6));
    const unselected = await approvedPrn(site, [{ itemId, qty: 5 }]);
    await shelve(S.store, itemId, 15);
    const buyer = call(U.buyer);
    const options = await buyer(`/procurement/decide?indentIds=${first},${second}&show=OPEN`);
    assert.equal(options.status, 200, JSON.stringify(options.body));
    assert.deepEqual(options.body.rows.map((r) => r.indent_id), [first, second]);
    const { groupStoreDemand, planStoreRequest } = await import('./support/storeRequestModel.mjs');
    const groups = groupStoreDemand(options.body);
    assert.equal(groups[0].need, 30);
    assert.equal(groups[0].stock.free, 15);
    const plan = planStoreRequest(groups, { [groups[0].key]: '15' });
    assert.equal((await buyer('/procurement/instructions', { method: 'POST', body: { lines: plan.lines } })).status, 201);
    const queue = (await buyer('/procurement/queue?branchId=1')).body;
    const row = queue.find((r) => r.id === first);
    assert.equal(n(row.indented_qty), 20, 'original approved quantity is preserved');
    assert.equal(n(row.from_stock_qty), 15);
    assert.equal(n(row.to_order_qty), 5);
    assert.equal(n(queue.find((r) => r.id === second).to_order_qty), 10);
    assert.equal(n(queue.find((r) => r.id === unselected).to_order_qty), 5);
    const demand = await buyer('/procurement/demand', { method: 'POST', body: { indentIds: [first, second] } });
    assert.equal(demand.status, 200);
    assert.equal(demand.body.lines[0].toOrderQty, 15);
    await shelve(S.store, itemId, 5);
    assert.equal((await buyer('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: first, itemId, qty: 5 }] } })).status, 201);
    assert.equal((await buyer('/procurement/queue?branchId=1')).body.some((r) => r.id === first), false);
    assert.equal((await buyer(`/procurement/decide?indentIds=${first},${second}&show=OPEN`)).body.rows.length, 1);
  });

  test('a Store request selection must contain approved PRNs from one branch', async (t) => {
    if (!live) return t.skip('no database');
    const itemId = (await itemIds(4))[3];
    const otherSite = await siteWithBoq('Other branch batch', [{ itemId, qty: 20 }], 2);
    const otherPrn = await approvedPrn(otherSite, [{ itemId, qty: 5 }]);
    const localPrn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 5 }]);
    const buyer = call(U.buyer);
    assert.equal((await buyer(`/procurement/decide?indentIds=${otherPrn},${localPrn}`)).status, 400);
    assert.equal((await buyer(`/procurement/decide?indentIds=${localPrn},999999999`)).status, 400);
    assert.equal((await buyer('/procurement/decide?indentIds=invalid')).status, 400);
  });
});

/* ======================================================================
 *  Supplier invoices: the challan / invoice number typed on a goods receipt, read
 *  by Procurement and Accounts with the items at the order's rates.
 * ==================================================================== */
describe('supplier invoices', () => {
  const I = {};
  test('an invoice typed when the goods come in is listed with its items and rates', async (t) => {
    if (!live) return t.skip('no database');
    const [[acct]] = await pool.query(`SELECT id FROM users WHERE department = 'Accounts' AND is_active = 1 LIMIT 1`);
    assert.ok(acct, 'the Accounts login exists');
    I.acct = acct.id;
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 4 }]);
    I.po = await approvedPo([prn], S.store, [{ itemId: S.panel, qty: 4 }]);
    const r = await call(U.store)(`/purchase-orders/${I.po.id}/receipts`, { method: 'POST', body: {
      receiptDate: today(), supplierDc: 'INV-77', confirm: true,
      lines: [{ poLineId: I.po.lines[0].po_line_id, qty: 3 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    I.grn1 = r.body.id;
    const list = (await call(U.buyer)(`/invoices?from=${today()}&to=${today()}`)).body;
    const inv = list.rows.find((x) => x.invoiceNo === 'INV-77');
    assert.ok(inv, 'Procurement sees the invoice');
    assert.equal(inv.lines, 1);
    assert.equal(inv.basic, 300, '3 at the order rate of 100');
    I.key = inv.key; I.sup = inv.supplier.id;
    const byOther = (await call(U.buyer)(`/invoices?supplierId=${I.sup + 100000}`)).body;
    assert.ok(!byOther.rows.some((x) => x.invoiceNo === 'INV-77'), 'the supplier filter holds');
    const lines = (await call(I.acct)(`/invoices/lines?supplierId=${I.sup}`)).body.rows;
    assert.equal(lines.length, 1);
    assert.equal(lines[0].rate, 100);
    assert.equal(lines[0].qty, 3);
  });

  test('a receipt without an invoice waits under missing until the invoice is added', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.store)(`/purchase-orders/${I.po.id}/receipts`, { method: 'POST', body: {
      receiptDate: today(), confirm: true, lines: [{ poLineId: I.po.lines[0].po_line_id, qty: 1 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    let list = (await call(I.acct)(`/invoices?supplierId=${I.sup}`)).body;
    assert.ok(list.missing.some((m) => m.id === r.body.id), 'it is listed as received without an invoice');
    const add = await call(I.acct)(`/grns/${r.body.id}/invoice`, { method: 'POST', body: { invoiceNo: 'INV-77' } });
    assert.equal(add.status, 200, JSON.stringify(add.body));
    list = (await call(I.acct)(`/invoices?supplierId=${I.sup}`)).body;
    assert.ok(!list.missing.some((m) => m.id === r.body.id));
    const one = (await call(I.acct)(`/invoices/one?supplierId=${I.sup}&no=INV-77`)).body;
    assert.equal(one.receipts.length, 2, 'one invoice covers both deliveries');
    assert.equal(one.basic, 400);
    assert.equal(one.items.length, 2);
  });

  test('a site login does not read the invoices', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.site)('/invoices');
    assert.equal(r.status, 403);
  });
});
