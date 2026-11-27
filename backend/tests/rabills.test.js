'use strict';
/**
 * RA bills prepared by the site: received against a line (the best
 * split, in complete sets), and the bill going site -> Billing -> GM ->
 * Management, each with their own quantity, sending back one step.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
process.env.AUTH = 'off';

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { setup } = require('../src/db/setup');
const env = require('../src/config/env');
const { resetTransactional } = require('./reset');
const { signOff, as, MANAGEMENT } = require('./sign');
const { fill } = require('../src/lib/lineFill');

let server; let base; let live = false;
const api = (path, opts = {}) =>
  fetch(base + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run against "${env.db.database}"`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
});
after(async () => { if (server) server.close(); await pool.end(); });

const today = () => new Date().toISOString().slice(0, 10);
const SITE = 2; const GMU = 7; const BILLING = 9;

describe('the best split, on its own', () => {
  const run = (lines, pool, way) => fill(lines, new Map(Object.entries(pool)), new Map(Object.entries(way || {})));

  test('a scarce item goes where it makes the most billing, not to the first line', () => {
    const f = run([
      { key: 1, weight: 100, indented: 1, billed: 0, whole: true, comp: [['A', 2], ['B', 1]] },
      { key: 2, weight: 80, indented: 1, billed: 0, whole: true, comp: [['A', 1], ['C', 1]] },
      { key: 3, weight: 80, indented: 1, billed: 0, whole: true, comp: [['A', 1], ['D', 1]] },
    ], { A: 2, B: 1, C: 1, D: 1 });
    assert.deepEqual([1, 2, 3].map((k) => f.lines.get(k).sets), [0, 1, 1], '₹160 beats ₹100');
    assert.deepEqual(f.lines.get(1).waiting, [{ itemId: 'A', qty: 2 }], 'line 1 holds its B and waits for 2 A');
  });

  test('only complete sets count; every item is allotted to a line', () => {
    const f = run([
      { key: 1, weight: 50, indented: 5, billed: 0, whole: true, comp: [['A', 2], ['B', 2], ['C', 1]] },
    ], { A: 4, B: 4, C: 1 });
    const o = f.lines.get(1);
    assert.equal(o.sets, 1, 'C runs out after one set');
    assert.deepEqual(Object.fromEntries(o.allot), { A: 4, B: 4, C: 1 }, 'the rest waits on the line, nothing left over');
    assert.deepEqual(o.waiting, [{ itemId: 'C', qty: 1 }]);
  });

  test('billed quantities keep their material first; billing past it is named', () => {
    const f = run([
      { key: 1, weight: 10, indented: 50, billed: 60, whole: true, comp: [['A', 1]] },
      { key: 2, weight: 99, indented: 50, billed: 0, whole: true, comp: [['A', 1]] },
    ], { A: 70 });
    assert.equal(f.lines.get(1).backed, 60);
    assert.equal(f.lines.get(1).aheadBy, 0);
    assert.equal(f.lines.get(2).sets, 10, 'what is left after the billed line');
    const g = run([{ key: 1, weight: 10, indented: 50, billed: 60, whole: true, comp: [['A', 1]] }], { A: 40 });
    assert.equal(g.lines.get(1).aheadBy, 20);
  });

  test('metres may be fractional; pieces are whole', () => {
    const f = run([
      { key: 1, weight: 10, indented: 100, billed: 0, whole: false, comp: [['CAB', 12]] },
      { key: 2, weight: 10, indented: 100, billed: 0, whole: true, comp: [['BOX', 2]] },
    ], { CAB: 50, BOX: 5 });
    assert.equal(f.lines.get(1).sets, 4.166);
    assert.equal(f.lines.get(2).sets, 2);
  });

  test('on the way: what the coming material adds', () => {
    const f = run([{ key: 1, weight: 10, indented: 10, billed: 0, whole: true, comp: [['A', 1], ['B', 1]] }], { A: 5, B: 2 }, { B: 6 });
    assert.equal(f.lines.get(1).sets, 2);
    assert.equal(f.lines.get(1).onWay, 3, 'B arriving makes 3 more (A runs out at 5)');
  });
});

const R = {};   // the site, its lines and its PRN, shared by the two suites below

describe('an RA bill from the site to Management', () => {

  test('a site, two lines sharing an item, a PRN and deliveries', async (t) => {
    if (!live) return t.skip('no database');
    const [[a], [b]] = [(await pool.query(`SELECT id FROM items ORDER BY id LIMIT 1`))[0], (await pool.query(`SELECT id FROM items ORDER BY id LIMIT 1 OFFSET 1`))[0]];
    R.box = a.id; R.plate = b.id;
    const site = (await api('/sites', { method: 'POST', body: { name: 'Bill Site', branchId: 1, clientId: 1, headUserId: SITE, keeperUserId: 3, gmUserId: GMU } })).body;
    R.site = site.id;
    const wo = (await api('/work-orders', { method: 'POST', body: { siteId: site.id, woDate: today(), lines: [
      { description: 'Light point', uom: "No's", qty: 20, supplyRate: 1000 },
      { description: 'Box only', uom: "No's", qty: 20, supplyRate: 300 }] } })).body;
    const prep = (await api('/boq/prepare', { method: 'POST', body: { workOrderId: wo.id } })).body;
    const sheet = (await api(`/boq/${prep.boqId}`)).body;
    const [w1, w2] = sheet.woLines;
    R.l1 = w1.wo_line_id; R.l2 = w2.wo_line_id;
    await api(`/boq/${prep.boqId}/wo-line/${w1.wo_line_id}`, { method: 'PUT', body: { estQty: 20, items: [{ itemId: R.box, itemQty: 1 }, { itemId: R.plate, itemQty: 2 }] } });
    await api(`/boq/${prep.boqId}/wo-line/${w2.wo_line_id}`, { method: 'PUT', body: { estQty: 20, items: [{ itemId: R.box, itemQty: 1 }] } });
    await api(`/boq/${prep.boqId}/submit`, { method: 'POST', body: { overAllow: true, overPct: 100 } });
    assert.equal((await signOff(api, `/boq/${prep.boqId}/decide`, {}, GMU)).status, 200);
    const bl = (await api(`/indents/boq/${prep.boqId}/lines`)).body;
    const lineOf = (wl, item) => bl.find((x) => Number(x.wo_line_id) === Number(wl) && Number(x.item_id) === Number(item)).boq_line_id;
    const prn = await as(api, SITE)('/indents', { method: 'POST', body: { siteId: site.id, indentDate: today(), send: true, lines: [
      { boqLineId: lineOf(R.l1, R.box), qty: 10 }, { boqLineId: lineOf(R.l1, R.plate), qty: 20 }, { boqLineId: lineOf(R.l2, R.box), qty: 10 }] } });
    assert.equal(prn.status, 201, JSON.stringify(prn.body));
    R.prn = prn.body.id;
    assert.equal((await signOff(api, `/indents/${prn.body.id}/decide`, {}, GMU)).status, 200);
    // 12 boxes and 14 plates reached the site
    await pool.query(`INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_no, moved_on) VALUES (?, ?, 12, 50, 'GRN', 'SEED', ?), (?, ?, 14, 20, 'GRN', 'SEED', ?)`,
      [site.id, R.box, today(), site.id, R.plate, today()]);
  });

  test('the sheet: received in complete sets, split for the most billing; no money for the site', async (t) => {
    if (!live) return t.skip('no database');
    const sh = (await as(api, SITE)(`/rabills/sheet/${R.site}`)).body;
    const [l1, l2] = [sh.lines.find((l) => l.woLineId === R.l1), sh.lines.find((l) => l.woLineId === R.l2)];
    assert.equal(l1.ind, 10); assert.equal(l2.ind, 10);
    assert.equal(l1.rec, 7, '14 plates make 7 light points (2 each)');
    assert.equal(l2.rec, 5, 'the 5 boxes left over go to the box-only line');
    assert.equal(l1.left, 7); assert.equal(l1.rate, undefined, 'the site sees no money');
    assert.ok(sh.can.prepare);
    assert.ok((await as(api, BILLING)(`/rabills/sheet/${R.site}`)).body.lines[0].rate > 0, 'Billing does');
  });

  test('the site prepares it at what is left, changes a line, and sends it', async (t) => {
    if (!live) return t.skip('no database');
    const p = await as(api, SITE)('/rabills', { method: 'POST', body: { siteId: R.site } });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    R.bill = p.body.id;
    let b = (await as(api, SITE)(`/rabills/${R.bill}`)).body;
    assert.equal(b.stage, 'SITE');
    assert.equal(b.lines.find((l) => l.woLineId === R.l1).cur, 7);
    assert.equal((await as(api, BILLING)(`/rabills/${R.bill}/lines`, { method: 'PUT', body: { lines: [{ woLineId: R.l1, qty: 1 }] } })).status, 403, 'not Billing’s yet');
    const s = await as(api, SITE)(`/rabills/${R.bill}/lines`, { method: 'PUT', body: { lines: [{ woLineId: R.l2, qty: 4 }] } });
    assert.equal(s.body.changed, 1);
    assert.equal((await as(api, SITE)(`/rabills/${R.bill}/send`, { method: 'POST', body: {} })).status, 200);
    b = (await as(api, BILLING)(`/rabills/${R.bill}`)).body;
    assert.equal(b.stage, 'BILLING');
    assert.deepEqual(b.lines.find((l) => l.woLineId === R.l2).marks, { SITE: 4 });
  });

  test('Billing changes a line, approves; the GM sends it back to Billing; Billing approves again', async (t) => {
    if (!live) return t.skip('no database');
    await as(api, BILLING)(`/rabills/${R.bill}/lines`, { method: 'PUT', body: { lines: [{ woLineId: R.l1, qty: 6 }] } });
    assert.equal((await as(api, BILLING)(`/rabills/${R.bill}/approve`, { method: 'POST', body: {} })).body.stage, 'GM');
    assert.equal((await as(api, GMU)(`/rabills/${R.bill}/back`, { method: 'POST', body: { note: 'x' } })).status, 400, 'a send-back needs a reason');
    const back = await as(api, GMU)(`/rabills/${R.bill}/back`, { method: 'POST', body: { note: 'Line 1 is 5 on the measurement sheet' } });
    assert.equal(back.body.stage, 'BILLING');
    assert.equal((await as(api, BILLING)(`/rabills/${R.bill}/approve`, { method: 'POST', body: {} })).body.stage, 'GM');
  });

  test('the GM changes a line and approves; Management sends it back to the GM; then it is raised', async (t) => {
    if (!live) return t.skip('no database');
    await as(api, GMU)(`/rabills/${R.bill}/lines`, { method: 'PUT', body: { lines: [{ woLineId: R.l1, qty: 5 }] } });
    assert.equal((await as(api, GMU)(`/rabills/${R.bill}/approve`, { method: 'POST', body: {} })).body.stage, 'MGMT');
    const back = await as(api, MANAGEMENT)(`/rabills/${R.bill}/back`, { method: 'POST', body: { note: 'Attach the measurement sheet' } });
    assert.equal(back.body.stage, 'GM', 'one step back: Management to the GM');
    assert.equal((await as(api, GMU)(`/rabills/${R.bill}/approve`, { method: 'POST', body: {} })).body.stage, 'MGMT');
    const done = await as(api, MANAGEMENT)(`/rabills/${R.bill}/approve`, { method: 'POST', body: {} });
    assert.equal(done.body.done, true);
    const b = (await as(api, BILLING)(`/rabills/${R.bill}`)).body;
    assert.equal(b.bill.status, 'RAISED');
    assert.deepEqual(b.lines.find((l) => l.woLineId === R.l1).marks, { SITE: 7, BILLING: 6, GM: 5, MGMT: 5 }, 'each step’s own quantity');
    assert.deepEqual(b.history.map((h) => h.action),
      ['PREPARED', 'SAVED', 'SENT', 'SAVED', 'APPROVED', 'SENT_BACK', 'APPROVED', 'SAVED', 'APPROVED', 'SENT_BACK', 'APPROVED', 'APPROVED', 'RAISED']);
    const gmSave = b.history.filter((h) => h.action === 'SAVED')[2];
    assert.deepEqual(gmSave.lines.map((l) => [l.from, l.to]), [[6, 5]]);
  });

  test('the next bill: previous RA, billed till date, and left to bill from what is received', async (t) => {
    if (!live) return t.skip('no database');
    const sh = (await as(api, SITE)(`/rabills/sheet/${R.site}`)).body;
    assert.equal(sh.ra, 2);
    const l1 = sh.lines.find((l) => l.woLineId === R.l1);
    assert.equal(l1.prev, 5); assert.equal(l1.till, 5);
    assert.equal(l1.rec, 7, 'the billed 5 keep their material; the split is unchanged');
    assert.equal(l1.left, 2);
  });
});

describe('documents in a side panel, invoices against orders, and what suppliers still owe', () => {
  const P = {};

  test('an order for the PRN, part received on an invoice', async (t) => {
    if (!live) return t.skip('no database');
    const [sup] = await pool.query(`INSERT INTO suppliers (code, name, norm_key, sort_key) VALUES ('SUP-PEND', 'Pending Test Supplier', 'pendingtestsupplier', 'pending test supplier')`);
    P.sup = sup.insertId;
    const [[box]] = await pool.query(`SELECT uom_id FROM items WHERE id = ?`, [R.box]);
    const [po] = await pool.query(`INSERT INTO purchase_orders (doc_no, branch_id, supplier_id, deliver_to_id, po_date, expected_date, status) VALUES ('PO/T/0001', 1, ?, ?, ?, '2000-01-10', 'APPROVED')`,
      [P.sup, R.site, '2000-01-01']);
    P.po = po.insertId;
    const [pl] = await pool.query(`INSERT INTO purchase_order_lines (po_id, item_id, uom_id, qty, rate, gst_rate) VALUES (?, ?, ?, 20, 50, 18)`, [P.po, R.box, box.uom_id]);
    await pool.query(`INSERT INTO po_line_indents (po_line_id, indent_id, qty) VALUES (?, ?, 20)`, [pl.insertId, R.prn]);
    await pool.query(`INSERT INTO purchase_order_indents (po_id, indent_id) VALUES (?, ?)`, [P.po, R.prn]);
    const [g] = await pool.query(`INSERT INTO goods_receipts (doc_no, po_id, received_at, receipt_date, supplier_dc, status) VALUES ('GRN/T/0001', ?, ?, ?, 'INV-77', 'CONFIRMED')`, [P.po, R.site, today()]);
    P.grn = g.insertId;
    await pool.query(`INSERT INTO goods_receipt_lines (grn_id, po_line_id, qty) VALUES (?, ?, 6)`, [P.grn, pl.insertId]);
  });

  test('a PRN opens with its orders and goods receipts underneath; a site sees no money', async (t) => {
    if (!live) return t.skip('no database');
    const d = (await as(api, SITE)(`/docs/prn/${R.prn}`)).body;
    assert.deepEqual(d.linked.map((g) => g.label), ['Challans', 'Goods receipts', 'Purchase orders']);
    assert.equal(d.linked[2].rows[0].docNo, 'PO/T/0001');
    assert.equal(d.linked[1].rows[0].path, `/grns/${P.grn}`);
    const po = (await as(api, SITE)(`/docs/po/${P.po}`)).body;
    assert.equal(po.money, false); assert.ok(!po.cols.some((c) => c.money));
    assert.equal(po.rows[0].pend, 14);
    assert.ok((await as(api, 8)(`/docs/po/${P.po}`)).body.cols.some((c) => c.money), 'Procurement sees the rates');
  });

  test('the invoice names its order, item by item', async (t) => {
    if (!live) return t.skip('no database');
    const v = (await as(api, 11)(`/invoices/one?supplierId=${P.sup}&no=INV-77`)).body;
    assert.deepEqual(v.orders.map((o) => o.docNo), ['PO/T/0001']);
    assert.deepEqual((({ ordered, before, onInvoice, receivedTillNow, pending }) => ({ ordered, before, onInvoice, receivedTillNow, pending }))(v.orders[0].items[0]),
      { ordered: 20, before: 0, onInvoice: 6, receivedTillNow: 6, pending: 14 });
  });

  test('pending with suppliers: by item, by order, the PRN and site waiting, and the filters', async (t) => {
    if (!live) return t.skip('no database');
    const d = (await as(api, 8)(`/supplier-pending?supplierId=${P.sup}`)).body;
    assert.equal(d.items.length, 1); assert.equal(d.items[0].pending, 14);
    assert.ok(d.items[0].lateDays > 0, 'due in 2000');
    assert.deepEqual(d.orders[0].items[0].waiting.map((w) => [w.prnId, w.qty]), [[R.prn, 14]]);
    assert.equal(d.tiles.value, 700);
    assert.equal((await as(api, 8)(`/supplier-pending?supplierId=${P.sup}&siteId=999999`)).body.items.length, 0);
    assert.equal((await as(api, SITE)('/supplier-pending')).status, 403, 'not a site screen');
  });
});
