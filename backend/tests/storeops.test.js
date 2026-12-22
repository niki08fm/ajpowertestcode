'use strict';
/**
 * The central store as a warehouse: the queue, the shelf, damage and
 * missing (Procurement checks, Management approves), stock audits and
 * requests to Procurement (/storeops).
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


const S = {};
const PH = { name: 'damage.jpg', type: 'image/jpeg', src: 'data:image/jpeg;base64,/9j/4AAQ' };

describe('the central store', () => {
  test('trends on a store with nothing yet: empty days, no on-time figure, nobody waiting', async (t) => {
    if (!live) return t.skip('no database');
    const empty = await makeStore('Empty Trends Store', false);
    const r = await call(U.store)(`/storeops/trends?storeId=${empty}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.days.length, 14);
    assert.ok(r.body.days.every((d) => d.out === 0 && d.in === 0));
    assert.equal(r.body.onTime.none, true);
    assert.equal(r.body.ages.reduce((a, x) => a + x.n, 0), 0);
    assert.deepEqual(r.body.categories, []);
    assert.deepEqual(r.body.movers, []);
    const bad = await call(U.store)(`/storeops/trends?storeId=${empty}&days=7`);
    assert.equal(bad.status, 400);
  });

  test('a PRN line Procurement told the store to send is ready to pack, and the shelf says so', async (t) => {
    if (!live) return t.skip('no database');
    [S.cable, S.mcb] = await itemIds(2);
    S.store = await makeStore('Central Store Ops');
    await shelve(S.store, S.cable, 50);
    await shelve(S.store, S.mcb, 10);
    S.site = await siteWithBoq('Ops site', [{ itemId: S.cable, qty: 100 }, { itemId: S.mcb, qty: 20 }]);
    S.prn = await approvedPrn(S.site, [{ itemId: S.cable, qty: 30 }]);
    await pool.query(
      `INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, qty, source)
       VALUES (1, ?, ?, ?, ?, 30, 'PROCUREMENT')`, [S.store, S.site.id, S.prn, S.cable]);
    const q = (await call(U.store)(`/storeops/queue?storeId=${S.store}`)).body;
    const p = q.prns.find((x) => x.prn.id === S.prn);
    assert.equal(p.key, 'ready');
    assert.equal(p.lines[0].ready, 30);
    assert.equal(p.lines[0].toSend, 30);
    const st = (await call(U.store)(`/storeops/stock?storeId=${S.store}`)).body;
    const row = st.rows.find((r) => r.itemId === S.cable);
    assert.equal(row.on, 50); assert.equal(row.aside, 30); assert.equal(row.free, 20);
    const home = await call(U.store)(`/storeops/home?storeId=${S.store}`);
    assert.equal(home.status, 200);
    const item = await call(U.store)(`/storeops/stock/${S.cable}?storeId=${S.store}`);
    assert.equal(item.status, 200);
    assert.equal(item.body.ledger.close, 50);
  });

  test('trends count what came in today, the open PRN by its age, and the shelf by category', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.store)(`/storeops/trends?storeId=${S.store}&days=30`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.days.length, 30);
    assert.equal(r.body.days[29].date, today());
    assert.ok(r.body.days[29].in >= 2, 'the two shelved rows came in today');
    assert.equal(r.body.ages.find((a) => a.k === 'today').n >= 1, true);
    assert.ok(r.body.longest.some((x) => x.id === S.prn));
    const [[cat]] = await pool.query(`SELECT c.name FROM items it JOIN item_categories c ON c.id = it.category_id WHERE it.id = ?`, [S.cable]);
    const c = r.body.categories.find((x) => x.name === cat.name);
    assert.ok(c, 'the cable category is listed');
    assert.ok(c.free + c.aside + c.review <= 100.5);
  });

  test('damage found while packing holds the set-aside stock for review; it needs a photo', async (t) => {
    if (!live) return t.skip('no database');
    const noPhoto = await call(U.store)('/storeops/pack-shortfall', { method: 'POST', body: {
      storeId: S.store, lines: [{ itemId: S.cable, kind: 'DAMAGED', qty: 5, indentId: S.prn }] } });
    assert.equal(noPhoto.status, 400);
    const r = await call(U.store)('/storeops/pack-shortfall', { method: 'POST', body: {
      storeId: S.store, lines: [{ itemId: S.cable, kind: 'DAMAGED', qty: 5, indentId: S.prn, photos: [PH] }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    S.note = r.body.id;
    const q = (await call(U.store)(`/storeops/queue?storeId=${S.store}`)).body;
    const l = q.prns.find((x) => x.prn.id === S.prn).lines[0];
    assert.equal(l.ready, 25, 'five held for review');
    assert.equal(l.held, 5);
    const row = (await call(U.store)(`/storeops/stock?storeId=${S.store}`)).body.rows.find((x) => x.itemId === S.cable);
    assert.equal(row.rev, 5); assert.equal(row.aside, 25); assert.equal(row.free, 20);
  });

  test('Procurement checks — the five go back to the PRN — and Management approves: the stock changes', async (t) => {
    if (!live) return t.skip('no database');
    assert.equal((await call(U.store)(`/storeops/losses/${S.note}/check`, { method: 'POST', body: { action: 'APPROVE' } })).status, 403);
    assert.equal((await call(U.buyer)(`/storeops/losses/${S.note}/check`, { method: 'POST', body: { action: 'APPROVE' } })).status, 200);
    const f = await flow(S.prn, S.cable);
    assert.equal(n(f.to_decide_qty), 5, 'Procurement has the five to fill again');
    assert.equal((await call(U.mgmt)(`/storeops/losses/${S.note}/decide`, { method: 'POST', body: { action: 'APPROVE' } })).status, 200);
    const row = (await call(U.store)(`/storeops/stock?storeId=${S.store}`)).body.rows.find((x) => x.itemId === S.cable);
    assert.equal(row.on, 45); assert.equal(row.rev, 0); assert.equal(row.aside, 25);
    const one = (await call(U.store)(`/storeops/losses/${S.note}`)).body;
    assert.equal(one.status, 'APPROVED');
    assert.equal(one.lines[0].photos.length, 1);
  });

  test('an audit compares the count with the books; differences become one note', async (t) => {
    if (!live) return t.skip('no database');
    const lines = { [S.mcb]: { counted: '8', damaged: '', missing: '' } };
    const d = await call(U.store)('/storeops/audits/draft', { method: 'PUT', body: { storeId: S.store, lines } });
    assert.equal(d.status, 200);
    const got = (await call(U.store)(`/storeops/audits?storeId=${S.store}`)).body;
    assert.equal(got.draft.lines[S.mcb].counted, '8');
    const s = await call(U.store)('/storeops/audits/submit', { method: 'POST', body: { storeId: S.store, lines } });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.ok(s.body.note, 'two missing goes for approval');
    const note = (await call(U.store)(`/storeops/losses/${s.body.note.id}`)).body;
    assert.deepEqual(note.lines.map((l) => [l.kind, l.qty]), [['MISSING', 2]]);
    const past = (await call(U.store)(`/storeops/audits?storeId=${S.store}`)).body;
    assert.equal(past.draft, null);
    assert.equal(past.past[0].lines[0].missing, 2);
  });

  test('a document\'s timeline lists each step from the activity log: who and when, oldest first', async (t) => {
    if (!live) return t.skip('no database');
    const dm = await call(U.store)(`/storeops/timeline/dmg/${S.note}`);
    assert.equal(dm.status, 200, JSON.stringify(dm.body));
    const steps = dm.body.events.map((e) => e.action);
    assert.equal(steps[0], 'Reported');
    assert.ok(steps.length >= 3, `reported, checked, decided: ${steps}`);
    assert.ok(dm.body.events.every((e) => e.at && e.by && e.docNo), 'each step has when, who and the document');
    assert.ok(dm.body.events.every((e, k, a) => !k || a[k - 1].at <= e.at), 'oldest first');
    const prn = await call(U.store)(`/storeops/timeline/prn/${S.prn}`);
    assert.equal(prn.status, 200);
    assert.ok(prn.body.events.length >= 1, 'the PRN was raised and approved');
    assert.equal((await call(U.store)(`/storeops/timeline/nope/${S.prn}`)).status, 400);
    assert.equal((await call(U.store)(`/storeops/timeline/dmg/999999`)).status, 200, 'nothing logged is an empty timeline');
  });

  test('the store\'s activity: what was done at this store, newest first, by whom', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.store)(`/storeops/activity?storeId=${S.store}&days=7`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const kinds = new Set(r.body.rows.map((x) => x.kind));
    assert.ok(kinds.has('Damage'), 'the damage note is there');
    assert.ok(kinds.has('Audit'), 'the audit is there');
    assert.ok(r.body.rows.every((x) => x.at && x.docNo && x.action && x.type && x.id), 'each row says what, which and when');
    assert.ok(r.body.rows.every((x, k, a) => !k || a[k - 1].at >= x.at), 'newest first');
    assert.ok(r.body.people.length >= 1, 'who did things, for the filter');
    const other = await makeStore('Quiet Store', false);
    const q = await call(U.store)(`/storeops/activity?storeId=${other}&days=7`);
    assert.equal(q.body.rows.length, 0, 'another store sees nothing of this one');
    assert.equal((await call(U.store)(`/storeops/activity?storeId=${S.store}&days=400`)).status, 400);
  });

  test('the store asks Procurement for stock, and can withdraw it', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.store)('/storeops/requests', { method: 'POST', body: { storeId: S.store, forWhom: 'Buffer stock', lines: [{ itemId: S.mcb, qty: 40 }] } });
    assert.equal(r.status, 201);
    assert.equal((await call(U.store)(`/storeops/requests/${r.body.id}/withdraw`, { method: 'POST', body: {} })).status, 200);
    const list = (await call(U.store)(`/storeops/requests?storeId=${S.store}`)).body.rows;
    assert.equal(list[0].status, 'CLOSED');
  });

  test('the store builds a request cart, changes it, and sends it as one request', async (t) => {
    if (!live) return t.skip('no database');
    const put = (itemId, qty, who = U.store) => call(who)(`/storeops/request-cart/${itemId}`, { method: 'PUT', body: { storeId: S.store, qty } });
    // only the store team writes to it (the rule the API enforces when sign-in is on)
    const { canWrite } = require('../src/lib/access');
    assert.equal(canWrite('Store', `/storeops/request-cart/${S.cable}`), true);
    assert.equal(canWrite('Procurement', `/storeops/request-cart/${S.cable}`), false);
    assert.equal(canWrite('Site', '/storeops/request-cart/send'), false);
    assert.equal((await put(S.cable, 50)).status, 200);
    assert.equal((await put(S.mcb, 10)).status, 200);
    const more = await put(S.cable, 80);
    assert.deepEqual(more.body.lines.map((l) => [l.itemId, l.qty]).sort(), [[S.cable, 80], [S.mcb, 10]].sort());
    assert.equal((await put(S.cable, 0)).status, 400, 'zero is refused; remove the line instead');
    assert.equal((await call(U.store)(`/storeops/request-cart/${S.mcb}?storeId=${S.store}`, { method: 'DELETE' })).status, 200);
    const cart = (await call(U.store)(`/storeops/request-cart?storeId=${S.store}`)).body;
    assert.deepEqual(cart.lines.map((l) => [l.itemId, l.qty]), [[S.cable, 80]]);
    const sent = await call(U.store)('/storeops/request-cart/send', { method: 'POST', body: { storeId: S.store, forWhom: 'November buffer' } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal(sent.body.lines, 1);
    assert.equal((await call(U.store)(`/storeops/request-cart?storeId=${S.store}`)).body.lines.length, 0, 'the cart empties once sent');
    const reqs = (await call(U.store)(`/storeops/requests?storeId=${S.store}`)).body.rows;
    const mine = reqs.find((x) => x.id === sent.body.id);
    assert.deepEqual(mine.lines.map((l) => [l.itemId, l.qty]), [[S.cable, 80]]);
    assert.equal((await call(U.store)('/storeops/request-cart/send', { method: 'POST', body: { storeId: S.store, forWhom: 'Again' } })).status, 400, 'an empty cart cannot be sent');
  });

  test('every store indent line goes with a make: asked when the item has more than one', async (t) => {
    if (!live) return t.skip('no database');
    const [mA, mB] = await Promise.all(['SR MAKE A', 'SR MAKE B'].map(async (nm) => {
      await pool.query(`INSERT IGNORE INTO makes (name) VALUES (?)`, [nm]);
      const [[r]] = await pool.query(`SELECT id FROM makes WHERE name = ?`, [nm]); return r.id;
    }));
    await pool.query(`DELETE FROM item_makes WHERE item_id IN (?, ?)`, [S.cable, S.mcb]);
    await pool.query(`INSERT INTO item_makes (item_id, make_id) VALUES (?, ?), (?, ?)`, [S.cable, mA, S.cable, mB]);
    const put = (itemId, body) => call(U.store)(`/storeops/request-cart/${itemId}`, { method: 'PUT', body: { storeId: S.store, ...body } });
    const cart = async () => (await call(U.store)(`/storeops/request-cart?storeId=${S.store}`)).body.lines;

    // two makes, none picked: refused, and told which makes there are
    const ask = await put(S.cable, { qty: 10 });
    assert.equal(ask.status, 400);
    assert.match(ask.body.error.message, /make/i);
    assert.equal((await put(S.cable, { qty: 10, makeId: 999999 })).status, 400, 'a make the item does not come in is refused');
    // picked: the same item in two makes is two lines
    assert.equal((await put(S.cable, { qty: 10, makeId: mA })).status, 200);
    assert.equal((await put(S.cable, { qty: 5, makeId: mB })).status, 200);
    // one make (here GENERAL, the item has none): taken without asking
    const one = await put(S.mcb, { qty: 4 });
    assert.equal(one.status, 200, JSON.stringify(one.body));
    let ls = await cart();
    assert.deepEqual(ls.map((l) => [l.itemId, l.make, l.qty]).sort(), [[S.cable, 'SR MAKE A', 10], [S.cable, 'SR MAKE B', 5], [S.mcb, 'GENERAL', 4]].sort());
    assert.deepEqual(ls.find((l) => l.makeId === mA).makes.map((m) => m.name).sort(), ['SR MAKE A', 'SR MAKE B'], 'each line carries the makes to choose from');

    // a line from before makes were asked (no make) holds the indent back until one is picked
    await pool.query(`INSERT INTO store_request_cart (store_id, item_id, make_id, qty) VALUES (?, ?, NULL, 3)`, [S.store, S.cable]);
    const held = await call(U.store)('/storeops/request-cart/send', { method: 'POST', body: { storeId: S.store, forWhom: 'Makes' } });
    assert.equal(held.status, 400);
    assert.match(held.body.error.message, /make/i);
    // picking its make moves it onto that make's line
    assert.equal((await put(S.cable, { qty: 3, makeId: mA, was: 0 })).status, 200);
    ls = await cart();
    assert.equal(ls.filter((l) => l.itemId === S.cable && !l.makeId).length, 0);
    assert.equal(ls.find((l) => l.makeId === mA).qty, 13);
    // a line is removed by item and make
    assert.equal((await call(U.store)(`/storeops/request-cart/${S.cable}?storeId=${S.store}&makeId=${mB}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual((await cart()).map((l) => [l.make, l.qty]).sort(), [['GENERAL', 4], ['SR MAKE A', 13]]);

    const sent = await call(U.store)('/storeops/request-cart/send', { method: 'POST', body: { storeId: S.store, forWhom: 'Makes' } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const mine = (await call(U.store)(`/storeops/requests?storeId=${S.store}`)).body.rows.find((x) => x.id === sent.body.id);
    assert.deepEqual(mine.lines.map((l) => [l.itemId, l.make]).sort(), [[S.cable, 'SR MAKE A'], [S.mcb, 'GENERAL']].sort());

    // Procurement buys the make the store asked for
    const dec = await call(U.buyer)(`/procure/store-requests/${sent.body.id}/cart`, { method: 'POST', body: {} });
    assert.equal(dec.status, 200, JSON.stringify(dec.body));
    const [rows] = await pool.query(
      `SELECT c.item_id, c.make_id FROM procure_cart_entries c JOIN store_request_lines l ON l.id = c.sr_line_id WHERE l.request_id = ?`, [sent.body.id]);
    assert.deepEqual(rows.find((r) => r.item_id === S.cable).make_id, mA);
    // and the direct way of raising a store indent asks the same
    const direct = (lines) => call(U.store)('/storeops/requests', { method: 'POST', body: { storeId: S.store, forWhom: 'Direct', lines } });
    assert.equal((await direct([{ itemId: S.cable, qty: 2 }])).status, 400);
    assert.equal((await direct([{ itemId: S.cable, qty: 2, makeId: mB }])).status, 201);
    await pool.query(`DELETE FROM item_makes WHERE item_id = ?`, [S.cable]);
  });
});
