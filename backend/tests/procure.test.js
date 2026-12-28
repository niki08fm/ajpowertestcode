'use strict';
/**
 * Procurement, the way an online order works (/procure): decide each PRN
 * line (store, buy, or ask a site), the cart, an order request that goes
 * for approval with its delivery plan and places its orders when signed,
 * store requests, and stock everywhere.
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



const S = {};

describe('procurement', () => {
  test('the suggestion takes free stock first; deciding sends from the store and fills the cart', async (t) => {
    if (!live) return t.skip('no database');
    [S.a, S.b] = await itemIds(2);
    S.store = await makeStore('Central Store Buy');
    await shelve(S.store, S.a, 10);
    S.site = await siteWithBoq('Buy site', [{ itemId: S.a, qty: 100 }, { itemId: S.b, qty: 50 }]);
    S.prn = await approvedPrn(S.site, [{ itemId: S.a, qty: 30 }, { itemId: S.b, qty: 20 }]);
    const list = (await call(U.buyer)('/procure/prns')).body;
    const mine = list.todo.find((x) => x.prn.id === S.prn);
    assert.ok(mine, 'the PRN is to decide');
    const a = mine.lines.find((l) => l.itemId === S.a);
    assert.equal(a.store, 10); assert.equal(a.buy, 20);
    const one = (await call(U.buyer)(`/procure/prns/${S.prn}`)).body;
    assert.equal(one.lines.length, 2);
    const over = await call(U.buyer)(`/procure/prns/${S.prn}/decide`, { method: 'POST', body: { lines: [{ itemId: S.a, buy: 31 }] } });
    assert.equal(over.status, 409);
    const notMine = await call(U.store)(`/procure/prns/${S.prn}/decide`, { method: 'POST', body: { lines: [{ itemId: S.a, buy: 1 }] } });
    assert.equal(notMine.status, 403);
    const r = await call(U.buyer)(`/procure/prns/${S.prn}/decide`, { method: 'POST', body: { lines: [
      { itemId: S.a, store: 10, buy: 20 }, { itemId: S.b, buy: 20 }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const again = (await call(U.buyer)('/procure/prns')).body;
    assert.ok(!again.todo.some((x) => x.prn.id === S.prn), 'nothing left to decide');
    assert.ok(again.prog.some((x) => x.prn.id === S.prn), 'it is on the way');
    const cart = (await call(U.buyer)('/procure/cart')).body;
    assert.equal(cart.groups.length, 2);
    assert.deepEqual(cart.groups.map((g) => g.avail).sort(), [20, 20]);
  });

  test('the cart can be changed, but not past what the PRN still needs', async (t) => {
    if (!live) return t.skip('no database');
    const bad = await call(U.buyer)('/procure/cart/part', { method: 'PUT', body: { indentId: S.prn, itemId: S.b, qty: 25 } });
    assert.equal(bad.status, 409);
    assert.equal((await call(U.buyer)('/procure/cart/part', { method: 'PUT', body: { indentId: S.prn, itemId: S.b, qty: 15 } })).status, 200);
    const prn = (await call(U.buyer)(`/procure/prns/${S.prn}`)).body;
    assert.equal(prn.lines.find((l) => l.itemId === S.b).toDecide, 5, 'five back with Procurement');
    assert.equal((await call(U.buyer)('/procure/cart/part', { method: 'PUT', body: { indentId: S.prn, itemId: S.b, qty: 20 } })).status, 200);
  });

  test('sending the order places it at once: only the purchase order goes for approval', async (t) => {
    if (!live) return t.skip('no database');
    const s1 = (await call(U.buyer)('/suppliers', { method: 'POST', body: { name: 'Deccan Electricals Buy', termsDays: 45 } })).body;
    const s2 = (await call(U.buyer)('/suppliers', { method: 'POST', body: { name: 'Sri Balaji Cables Buy', termsDays: 30 } })).body;
    const cart = (await call(U.buyer)('/procure/cart')).body;
    const keys = cart.groups.map((g) => g.key);
    const co = (await call(U.buyer)(`/procure/checkout?keys=${keys.join(',')}`)).body;
    assert.equal(co.items.length, 2);
    assert.ok(co.terms.length >= 5 && co.terms.some((x) => /\{days\}/.test(x.text)), 'the house terms, with the credit days to fill in');
    const body = {
      items: co.items.map((it) => ({ key: it.key, qty: it.qty })),
      sups: [{ supplierId: s1.id, freight: 1000, freightGst: 18, rates: Object.fromEntries(keys.map((k) => [k, 100])) }, { supplierId: s2.id, rates: Object.fromEntries(keys.map((k) => [k, 90])) }],
      chosen: s1.id, direct: { [S.site.id]: true }, gst: {}, notes: 'Deliver before noon',
      terms: [{ title: 'Payment', text: '100% within 45 days of delivery' }, { title: 'Delivery schedule', text: 'Within 7 days of the order' }],
    };
    assert.equal((await call(U.buyer)('/procure/orders', { method: 'POST', body: { ...body, reason: 'x', terms: [{ title: 'Payment', text: '' }] } })).status, 400, 'every term needs its text');
    const why = await call(U.buyer)('/procure/orders', { method: 'POST', body });
    assert.equal(why.status, 400, 'the dearer supplier needs a reason');
    const r = await call(U.buyer)('/procure/orders', { method: 'POST', body: { ...body, reason: 'Delivers in two days' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    S.cmp = r.body.id;
    assert.equal(r.body.placed.length, 1);
    assert.match(r.body.message, /^PO\/.* to Deccan Electricals Buy sent for approval/);
    const [chains] = await pool.query(`SELECT id FROM approval_chains WHERE doc_type = 'COMPARISON' AND doc_id = ?`, [S.cmp]);
    assert.equal(chains.length, 0, 'nobody is asked to sign the rates');
    assert.equal((await call(U.buyer)('/procure/cart')).body.reqs.length, 0);
    const [pos] = await pool.query(`SELECT id, deliver_to_id, status FROM purchase_orders WHERE comparison_id = ?`, [S.cmp]);
    assert.equal(pos.length, 1, 'everything was for one site, sent straight there');
    assert.equal(pos[0].deliver_to_id, S.site.id);
    assert.equal(pos[0].status, 'SUBMITTED');
    S.po = pos[0].id;
    // the order's paper: the terms written on it, the supplier, the branch, and every location
    const paper = (await call(U.buyer)(`/procure/orders/C${S.cmp}/paper`)).body;
    assert.deepEqual(paper.terms.map((x) => x.title), ['Payment', 'Delivery schedule']);
    assert.equal(paper.supplier.name, 'Deccan Electricals Buy');
    assert.ok(paper.branch.name && paper.company.name === 'AJ Power Solutions');
    assert.equal(paper.places.length, 1); assert.equal(paper.summary.length, 2);
    // the freight carries its own GST, and the order's value is the same wherever it is read
    assert.equal(paper.places[0].freight, 1000); assert.equal(paper.places[0].freightGst, 18);
    const whole = Math.round((paper.summary.reduce((a, l) => a + l.basic + l.gst, 0) + 1180) * 100) / 100;
    assert.equal(Number((await call(U.buyer)(`/purchase-orders/${S.po}`)).body.po_value), whole, 'the order page');
    assert.equal((await call(U.buyer)('/procure/orders')).body.find((x) => x.key === `C${S.cmp}`).value, whole, 'the orders list');
    assert.equal(Number((await pool.query(`SELECT po_value FROM v_po_status WHERE po_id = ?`, [S.po]))[0][0].po_value), whole, 'every report');
    assert.equal((await call(U.site)(`/procure/orders/C${S.cmp}/paper`)).status, 403, 'a site login does not read rates');
    const empty = (await call(U.buyer)('/procure/cart')).body;
    assert.equal(empty.groups.length, 0, 'ordered lines leave the cart');
    const f = await flow(S.prn, S.b);
    assert.equal(n(f.committed_qty), 20);
    const orders = (await call(U.buyer)('/procure/orders')).body;
    const o = orders.find((x) => x.key === `C${S.cmp}`);
    assert.equal(o.stage, 'order');
    const d = await call(U.buyer)(`/procure/orders/C${S.cmp}`);
    assert.equal(d.status, 200);
    // the PRNs it supplies, each with how much of it is on this order
    assert.ok(Array.isArray(d.body.prns) && d.body.prns.length >= 1, 'the order lists its PRNs');
    for (const x of d.body.prns) assert.ok(x.docNo && x.onOrder > 0, 'each PRN has its number and its quantity on this order');
    assert.deepEqual(d.body.steps.map((x) => x.k), ['sent', 'order', 'del'], 'no step for the rates');
    // the approval sheet carries the quotes and why this supplier, dearer than the other
    const sh = (await call(U.gm || U.mgmt)(`/approvals/sheet/PO/${S.po}`)).body;
    assert.equal(sh.tables.find((x) => x.title === 'Quotes').rows.length, 2);
    assert.ok(sh.kv.some(([k, v]) => k === 'Freight' && /1,000.*18% GST/.test(v)), 'whoever signs sees the freight and its GST');
    assert.ok(sh.kv.some(([k, v]) => k === 'Why this supplier' && v === 'Delivers in two days'));
    assert.ok(sh.kv.some(([k, v]) => k === 'Lowest landed' && v === 'Sri Balaji Cables Buy'));
    // its history: oldest first, and the last line says what it waits for
    const h = d.body.history;
    assert.ok(h.length >= 2, 'the order has a history');
    assert.match(h[0].title, /sent for approval$/);
    assert.equal(h[h.length - 1].kind, 'next');
    assert.ok(h[h.length - 1].sub, 'the last line says where it stands');
    for (let i = 2; i < h.length - 1; i++) assert.ok(new Date(h[i].at) >= new Date(h[i - 1].at), 'in the order it happened');
  });

  test('sent back, Procurement corrects the rates and sends it again; cancelled, its items are to be decided again', async (t) => {
    if (!live) return t.skip('no database');
    const lines = (await call(U.buyer)(`/purchase-orders/${S.po}`)).body.lines;
    const put = (body) => call(U.buyer)(`/purchase-orders/${S.po}/rates`, { method: 'PUT', body });
    assert.equal((await put({ lines: [{ poLineId: lines[0].po_line_id, rate: 80 }] })).status, 409, 'not while it is being signed');
    const [[c]] = await pool.query(`SELECT * FROM approval_chains WHERE doc_type = 'PO' AND doc_id = ?`, [S.po]);
    const who = (await require('../src/lib/approvals').approvers(c))[0];
    assert.equal((await call(who)(`/purchase-orders/${S.po}/decide`, { method: 'POST', body: { action: 'RETURNED', note: 'Rate is too high' } })).status, 200);
    const before = await pool.query('SELECT COUNT(*) AS n FROM po_line_indents WHERE po_line_id IN (?)', [lines.map((l) => l.po_line_id)]);
    assert.equal((await put({ lines: [{ poLineId: lines[0].po_line_id, rate: 0 }] })).status, 400);
    assert.equal((await put({ lines: [{ poLineId: 999999, rate: 5 }] })).status, 400);
    const ok = await put({ lines: [{ poLineId: lines[0].po_line_id, rate: 80.5, gstRate: 12 }] });
    assert.equal(ok.body.changed, 1);
    const now = (await call(U.buyer)(`/purchase-orders/${S.po}`)).body;
    assert.equal(Number(now.lines.find((l) => l.po_line_id === lines[0].po_line_id).rate), 80.5);
    assert.ok(now.events.some((e) => e.action === 'EDITED' && /₹100 → ₹80.5, GST 18% → 12%/.test(e.note)), 'the change is in its history');
    const fr = await put({ lines: [{ poLineId: lines[0].po_line_id, rate: 80.5, gstRate: 12 }], freight: 500, freightGst: 7.5 });
    assert.equal(fr.status, 200, JSON.stringify(fr.body));
    const [[po]] = await pool.query(`SELECT freight, freight_gst FROM purchase_orders WHERE id = ?`, [S.po]);
    assert.deepEqual([Number(po.freight), Number(po.freight_gst)], [500, 7.5], 'the freight and its GST are corrected the same way');
    const after2 = await pool.query('SELECT COUNT(*) AS n FROM po_line_indents WHERE po_line_id IN (?)', [lines.map((l) => l.po_line_id)]);
    assert.equal(after2[0][0].n, before[0][0].n, 'still for the same PRNs');
    assert.equal((await call(U.buyer)(`/purchase-orders/${S.po}/submit`, { method: 'POST' })).status, 200);

    // the other supplier after all: cancelled, and Procurement decides the items again
    assert.equal((await call(U.buyer)(`/purchase-orders/${S.po}/cancel`, { method: 'POST', body: { note: 'Buying elsewhere' } })).status, 200);
    const p = (await call(U.buyer)('/procure/prns')).body;
    assert.ok(p.todo.some((x) => x.prn.id === S.prn), 'the PRN is to be decided again');
    const o = (await call(U.buyer)('/procure/orders')).body;
    assert.ok(!o.some((x) => x.key === `C${S.cmp}`), 'the old request does not come back as an order to place');
    assert.equal((await call(U.buyer)('/procure/cart')).body.reqs.length, 0);
  });

  test('a PRN signed once shows Procurement as under approval, until Management signs', async (t) => {
    if (!live) return t.skip('no database');
    const [[tape]] = await pool.query(`SELECT id FROM items WHERE code = 'CNS-0204'`);
    const r = await call(U.site)('/indents', { method: 'POST', body: { kind: 'CONSUMABLE', siteId: S.site.id, indentDate: today(), lines: [{ itemId: tape.id, qty: 3 }], send: true } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const list = async () => (await call(U.buyer)('/procure/home')).body.underApproval.find((x) => x.id === r.body.id);
    assert.equal(await list(), undefined, 'not before the first signature');
    const sign1 = async () => {
      const [[c]] = await pool.query(`SELECT * FROM approval_chains WHERE doc_type = 'PRN' AND doc_id = ?`, [r.body.id]);
      const ids = await require('../src/lib/approvals').approvers(c);
      return call(ids[ids.length - 1])(`/indents/${r.body.id}/decide`, { method: 'POST', body: { action: 'APPROVED' } });
    };
    assert.equal((await sign1()).body.status, 'SUBMITTED');
    const row = await list();
    assert.ok(row && row.signedBy && row.with, 'who approved it, and who it waits for');
    assert.ok((await call(U.buyer)('/procure/prns')).body.appr.some((x) => x.id === r.body.id));
    assert.equal((await sign1()).body.status, 'APPROVED');
    assert.equal(await list(), undefined, 'approved: it is to be decided now');
    assert.ok((await call(U.buyer)('/procure/prns')).body.todo.some((x) => x.prn.id === r.body.id));
  });

  test('one central store serves a branch with no store of its own: order, the store\'s list, the challan', async (t) => {
    if (!live) return t.skip('no database');
    // Bengaluru (branch 2) has no store; the Hyderabad central store serves it
    const [[own]] = await pool.query(`SELECT COUNT(*) AS n FROM sites WHERE branch_id = 2 AND site_type = 'STORE' AND status = 'ACTIVE'`);
    assert.equal(Number(own.n), 0, 'Bengaluru has no store of its own');
    const [c] = await itemIds(3).then((x) => x.slice(2));
    await shelve(S.store, c, 4);
    const blr = await siteWithBoq('Bengaluru site', [{ itemId: c, qty: 100 }], 2);
    const prn = await approvedPrn(blr, [{ itemId: c, qty: 10 }]);

    // Procurement sees the Hyderabad stock for it, sends 4 from there and buys 6
    const mine = (await call(U.buyer)('/procure/prns')).body.todo.find((x) => x.prn.id === prn);
    assert.equal(mine.lines[0].store, 4, 'free stock at the Hyderabad central store counts');
    const d = await call(U.buyer)(`/procure/prns/${prn}/decide`, { method: 'POST', body: { lines: [{ itemId: c, store: 4, buy: 6 }] } });
    assert.equal(d.status, 200, JSON.stringify(d.body));

    // the order is placed, delivered to the Hyderabad central store (the error was 'This branch has no store yet')
    const sup = (await call(U.buyer)('/suppliers', { method: 'POST', body: { name: 'Bengaluru Order Supplier', termsDays: 30 } })).body;
    const key = (await call(U.buyer)('/procure/cart')).body.groups.find((g) => g.parts.some((x) => x.indentId === prn)).key;
    const co = (await call(U.buyer)(`/procure/checkout?keys=${key}`)).body;
    assert.equal(co.store.id, S.store, 'checkout names the store that receives it');
    const r = await call(U.buyer)('/procure/orders', { method: 'POST', body: {
      items: co.items.map((it) => ({ key: it.key, qty: it.qty })), sups: [{ supplierId: sup.id, rates: { [key]: 50 } }],
      chosen: sup.id, direct: {}, gst: {} } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const [pos] = await pool.query(`SELECT deliver_to_id FROM purchase_orders WHERE comparison_id = ?`, [r.body.id]);
    assert.deepEqual(pos.map((p) => p.deliver_to_id), [S.store]);

    // the store sees the Bengaluru PRN, and may send it a challan
    const list = (await call(U.store)(`/store/prns?storeId=${S.store}`)).body;
    const row = list.rows.find((x) => x.indent_id === prn);
    assert.ok(row, 'the Bengaluru PRN is on the Hyderabad store\'s list');
    assert.equal(Number(row.ready_qty), 4);
    const dc = await call(U.store)('/challans', { method: 'POST', body: {
      fromSiteId: S.store, toSiteId: blr.id, dcDate: today(), dispatch: true, lines: [{ indentId: prn, itemId: c, qty: 4 }] } });
    assert.equal(dc.status, 201, JSON.stringify(dc.body));
  });

  test('a store request goes to the cart, and closing it takes it out again', async (t) => {
    if (!live) return t.skip('no database');
    const sr = await call(U.store)('/storeops/requests', { method: 'POST', body: { storeId: S.store, forWhom: 'Buffer stock', lines: [{ itemId: S.a, qty: 12 }] } });
    assert.equal(sr.status, 201, JSON.stringify(sr.body));
    assert.equal((await call(U.buyer)(`/procure/store-requests/${sr.body.id}/cart`, { method: 'POST', body: {} })).status, 200);
    const cart = (await call(U.buyer)('/procure/cart')).body;
    assert.equal(cart.groups[0].parts[0].srLineId > 0, true);
    const req = (await call(U.store)(`/storeops/requests?storeId=${S.store}`)).body.rows.find((x) => x.id === sr.body.id);
    assert.equal(req.st.k, 'cart');
    assert.equal((await call(U.buyer)(`/procure/store-requests/${sr.body.id}/close`, { method: 'POST', body: { note: 'Enough in hand' } })).status, 200);
    assert.equal((await call(U.buyer)('/procure/cart')).body.groups.length, 0);
  });

  test('stock everywhere, the counts and the home answer', async (t) => {
    if (!live) return t.skip('no database');
    const st = await call(U.buyer)('/procure/stock');
    assert.equal(st.status, 200);
    assert.ok(st.body.places.some((p) => p.id === S.store));
    const it = await call(U.buyer)(`/procure/stock/${S.a}`);
    assert.equal(it.status, 200);
    assert.equal(it.body.places.find((p) => p.id === S.store).q, 10);
    for (const p of ['/procure/counts', '/procure/home', '/procure/suppliers']) assert.equal((await call(U.buyer)(p)).status, 200, p);
  });

  /* ---------------------------------------------- a central store in every branch (6 Dec 2026) */
  test('Procurement sees every central store and chooses which sends: Pune sends to a Hyderabad site', async (t) => {
    if (!live) return t.skip('no database');
    const [d] = await itemIds(4).then((x) => x.slice(3));
    S.d = d;
    const r = await call(U.plan)('/sites/stores', { method: 'POST', body: { name: 'Pune Central Store', branchId: 3, keeperUserId: U.store } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    S.pune = r.body.id;
    await shelve(S.store, d, 2);
    await shelve(S.pune, d, 20);
    const site = await siteWithBoq('Hyderabad site, Pune stock', [{ itemId: d, qty: 100 }]);
    S.hydSite = site;
    const prn = await approvedPrn(site, [{ itemId: d, qty: 10 }]);
    S.punePrn = prn;

    // the decide sheet: every central store, its own marked, and what each has free
    const sh = (await call(U.buyer)(`/procure/prns/${prn}`)).body;
    assert.ok(sh.stores.some((x) => x.id === S.store && x.own), 'the Hyderabad store is the site\'s own');
    assert.ok(sh.stores.some((x) => x.id === S.pune && !x.own && /Pune/.test(x.branch)), 'and Pune\'s is there too');
    const at = sh.lines[0].at;
    assert.equal(at.find((x) => x.storeId === S.store).free, 2);
    assert.equal(at.find((x) => x.storeId === S.pune).free, 20);

    // more than Pune has free cannot be promised
    const over = await call(U.buyer)(`/procure/prns/${prn}/decide`, { method: 'POST', body: { lines: [{ itemId: d, from: [{ storeId: S.pune, qty: 21 }] }] } });
    assert.equal(over.status, 409);
    // nor more than the PRN still has to decide, across the stores together
    const tooMuch = await call(U.buyer)(`/procure/prns/${prn}/decide`, { method: 'POST', body: { lines: [{ itemId: d, from: [{ storeId: S.store, qty: 2 }, { storeId: S.pune, qty: 9 }] }] } });
    assert.equal(tooMuch.status, 409);

    // 2 from Hyderabad, 8 from Pune
    const ok = await call(U.buyer)(`/procure/prns/${prn}/decide`, { method: 'POST', body: { lines: [{ itemId: d, from: [{ storeId: S.store, qty: 2 }, { storeId: S.pune, qty: 8 }] }] } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.match(ok.body.message, /from Pune Central Store/);
    const [ins] = await pool.query(`SELECT store_id, qty FROM dispatch_instructions WHERE indent_id = ? ORDER BY store_id`, [prn]);
    assert.deepEqual(ins.map((x) => [x.store_id, Number(x.qty)]), [[S.store, 2], [S.pune, 8]].sort((a, b) => a[0] - b[0]));

    // the PRN is in the Pune store's own queue, ready to pack
    const q = (await call(U.store)(`/storeops/queue?storeId=${S.pune}`)).body;
    const row = (q.prns || q).find((x) => x.prn.id === prn);
    assert.ok(row, 'Pune sees the Hyderabad PRN');
    assert.equal(row.lines[0].ready, 8);

    // Pune sends to the Hyderabad site what it was told to, PRN by PRN — nothing else, and not more
    const loose = await call(U.store)('/challans', { method: 'POST', body: {
      fromSiteId: S.pune, toSiteId: site.id, dcDate: today(), dispatch: true, lines: [{ itemId: d, qty: 8 }] } });
    assert.equal(loose.status, 400, 'a line with no PRN cannot cross to another branch\'s site');
    const more = await call(U.store)('/challans', { method: 'POST', body: {
      fromSiteId: S.pune, toSiteId: site.id, dcDate: today(), dispatch: true, lines: [{ indentId: prn, itemId: d, qty: 9 }] } });
    assert.equal(more.status, 409);
    const dc = await call(U.store)('/challans', { method: 'POST', body: {
      fromSiteId: S.pune, toSiteId: site.id, dcDate: today(), dispatch: true, lines: [{ indentId: prn, itemId: d, qty: 8 }] } });
    assert.equal(dc.status, 201, JSON.stringify(dc.body));
    const [[bal]] = await pool.query(`SELECT COALESCE(SUM(qty), 0) AS q FROM stock_movements WHERE site_id = ? AND item_id = ?`, [S.pune, d]);
    assert.equal(Number(bal.q), 12, 'it left Pune');
  });

  test('one store sends to another only with Procurement\'s approval; the other store signs for it', async (t) => {
    if (!live) return t.skip('no database');
    const d = S.d;
    // more than Pune has free cannot be offered
    const big = await call(U.store)('/transfers/stores', { method: 'POST', body: {
      fromStoreId: S.pune, toStoreId: S.store, requestDate: today(), note: 'Hyderabad is short', lines: [{ itemId: d, qty: 13 }] } });
    assert.equal(big.status, 409);
    assert.equal((await call(U.store)('/transfers/stores', { method: 'POST', body: {
      fromStoreId: S.pune, toStoreId: S.pune, requestDate: today(), note: 'x', lines: [{ itemId: d, qty: 1 }] } })).status, 400, 'not to itself');

    const st = await call(U.store)('/transfers/stores', { method: 'POST', body: {
      fromStoreId: S.pune, toStoreId: S.store, requestDate: today(), neededBy: inDays(3), note: 'Hyderabad is short for the towers', lines: [{ itemId: d, qty: 5 }] } });
    assert.equal(st.status, 201, JSON.stringify(st.body));
    assert.match(st.body.docNo, /^ST\//);
    assert.equal(st.body.state, 'APPROVAL');
    assert.equal(st.body.origin, 'STORES');
    // held at Pune from now: not free to promise to a PRN
    const free = (await call(U.store)(`/transfers/stores/${S.pune}/free`)).body.items.find((x) => x.itemId === d);
    assert.equal(free.free, 7, '12 on the shelf, 5 held for the transfer');

    // nothing can leave before Procurement approves
    const early = await call(U.store)('/challans', { method: 'POST', body: {
      fromSiteId: S.pune, toSiteId: S.store, dcDate: today(), dispatch: true, lines: [{ trId: st.body.id, itemId: d, qty: 5 }] } });
    assert.equal(early.status, 409);

    // with Procurement, on its own sheet
    const inbox = (await call(U.buyer)('/approvals')).body.rows;
    assert.ok(inbox.some((x) => x.type === 'STORE_TRANSFER' && x.id === st.body.id), 'in Procurement\'s approvals');
    const sheet = (await call(U.buyer)(`/approvals/sheet/STORE_TRANSFER/${st.body.id}`)).body;
    assert.equal(sheet.can, true);
    assert.equal(sheet.typeName, 'Store transfer');
    const ap = await call(U.buyer)(`/transfers/${st.body.id}/approve`, { method: 'POST', body: { action: 'APPROVED' } });
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    assert.equal(ap.body.state, 'TO_SEND', 'approved, the store that raised it can send it');

    // store to store only against an approved transfer
    const noTr = await call(U.store)('/challans', { method: 'POST', body: {
      fromSiteId: S.pune, toSiteId: S.store, dcDate: today(), dispatch: true, lines: [{ itemId: d, qty: 5 }] } });
    assert.equal(noTr.status, 400);
    const dc = await call(U.store)('/challans', { method: 'POST', body: {
      fromSiteId: S.pune, toSiteId: S.store, dcDate: today(), dispatch: true, lines: [{ trId: st.body.id, itemId: d, qty: 5 }] } });
    assert.equal(dc.status, 201, JSON.stringify(dc.body));
    const mid = (await call(U.store)(`/transfers/${st.body.id}`)).body;
    assert.equal(mid.state, 'IN_TRANSIT');

    // the Hyderabad store signs for it, and it is on Hyderabad's shelf
    const [[line]] = await pool.query(`SELECT id FROM delivery_challan_lines WHERE dc_id = ?`, [dc.body.id]);
    const ack = await call(U.store)(`/challans/${dc.body.id}/acknowledge`, { method: 'POST', body: { ackDate: today(), lines: [{ dcLineId: line.id, qty: 5 }] } });
    assert.equal(ack.status, 201, JSON.stringify(ack.body));
    const [[h]] = await pool.query(`SELECT COALESCE(SUM(qty), 0) AS q FROM stock_movements WHERE site_id = ? AND item_id = ?`, [S.store, d]);
    assert.equal(Number(h.q), 7, 'the 2 still waiting for the site, and the 5 from Pune');
    assert.equal((await call(U.store)(`/transfers/${st.body.id}`)).body.state, 'COMPLETE');
    const mine = (await call(U.store)(`/transfers?origin=STORES&storeOf=${S.store}&show=ALL`)).body.rows;
    assert.ok(mine.some((x) => x.id === st.body.id), 'on the receiving store\'s list too');
  });

  test('Procurement may reject a store transfer, with a reason; the stock is free again', async (t) => {
    if (!live) return t.skip('no database');
    const st = await call(U.store)('/transfers/stores', { method: 'POST', body: {
      fromStoreId: S.pune, toStoreId: S.store, requestDate: today(), note: 'Spare for Hyderabad', lines: [{ itemId: S.d, qty: 4 }] } });
    assert.equal(st.status, 201);
    assert.equal((await call(U.store)(`/transfers/stores/${S.pune}/free`)).body.items.find((x) => x.itemId === S.d).free, 3);
    assert.equal((await call(U.buyer)(`/transfers/${st.body.id}/approve`, { method: 'POST', body: { action: 'REJECTED' } })).status, 400, 'a reason');
    const no = await call(U.buyer)(`/transfers/${st.body.id}/approve`, { method: 'POST', body: { action: 'REJECTED', note: 'Pune needs it for Hinjewadi' } });
    assert.equal(no.status, 200);
    assert.equal(no.body.state, 'DECLINED');
    assert.equal((await call(U.store)(`/transfers/stores/${S.pune}/free`)).body.items.find((x) => x.itemId === S.d).free, 7, 'held no more');
  });
});
