'use strict';
/**
 * Sourcing a PRN from another site, and reordering what was lent.
 *
 * Two things matter more than the happy path, and both are about not
 * counting material twice:
 *
 *   the lending site's replacement PRN must not move its BOQ or its
 *   billing ceiling, and
 *
 *   the transfer must never appear in the central store's ledger,
 *   because the material never went near the store.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
// these suites test the documents, not the door: act by X-User-Id
process.env.AUTH = 'off';

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { setup } = require('../src/db/setup');
const env = require('../src/config/env');
const { resetTransactional } = require('./reset');
const { signOff, signOnce, as, GM, MANAGEMENT } = require('./sign');

let server; let base; let live = false;
const api = (path, opts = {}) =>
  fetch(base + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

before(async () => {
  if (!/_test$/.test(env.db.database)) {
    throw new Error(`Refusing to run against "${env.db.database}" — it is not a test database.`);
  }
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
});
after(async () => { if (server) server.close(); await pool.end(); });

const today = () => new Date().toISOString().slice(0, 10);

/** A site with a work order, a locked BOQ and one item on it. */
async function siteWithBoq(name, itemId, woQty, estQty) {
  const site = (await api('/sites', { method: 'POST', body: {
    name, branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 } })).body;
  const wo = (await api('/work-orders', { method: 'POST', body: {
    siteId: site.id, woDate: today(),
    lines: [{ description: `${name} scope`, uom: "No's", qty: woQty, supplyRate: 1000 }] } })).body;
  const prep = (await api('/boq/prepare', { method: 'POST', body: { workOrderId: wo.id } })).body;
  const sheet = (await api(`/boq/${prep.boqId}`)).body;
  await api(`/boq/${prep.boqId}/wo-line/${sheet.woLines[0].wo_line_id}`, { method: 'PUT', body: {
    estQty, items: [{ itemId, itemQty: 1 }] } });
  await api(`/boq/${prep.boqId}/submit`, { method: 'POST', body: { overAllow: true, overPct: 100 } });
  await signOff(api, `/boq/${prep.boqId}/decide`);
  const lines = (await api(`/indents/boq/${prep.boqId}/lines`)).body;
  return { id: site.id, name, boqId: prep.boqId, boqLineId: lines[0].boq_line_id, woId: wo.id };
}

describe('sourcing a PRN from another site', () => {
  const S = {};

  test('a store, a site holding stock, and a site that needs some', async (t) => {
    if (!live) return t.skip('no database');
    S.box = (await api('/items/search?q=metal%20box')).body[0].id;

    const store = await api('/sites/stores', { method: 'POST', body: {
      name: 'Central Store Hyd', branchId: 1, keeperUserId: 3 } });
    S.store = store.body.id;
    await pool.query('UPDATE sites SET is_central = 1 WHERE id = ?', [S.store]);

    S.a = await siteWithBoq('Lending Site A', S.box, 100, 100);
    S.b = await siteWithBoq('Needing Site B', S.box, 50, 50);

    // A indented 60 for its own work and it arrived; that is why it has
    // stock to lend, and why a replacement must not count twice
    const ind = await api('/indents', { method: 'POST', body: {
      siteId: S.a.id, indentDate: today(),
      lines: [{ boqLineId: S.a.boqLineId, qty: 60 }], send: true } });
    await signOff(api, `/indents/${ind.body.id}/decide`);
    await pool.query(
      `INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_no, moved_on)
       VALUES (?, ?, 60, 112, 'GRN', 'SEED', ?)`, [S.a.id, S.box, today()]);

    const boq = (await api(`/boq/${S.a.boqId}`)).body;
    S.aIndentedBefore = Number(boq.woLines[0].items[0].committed_qty);
    assert.equal(S.aIndentedBefore, 60, 'A has indented 60 against its own BOQ');
  });

  test('B raises an ordinary PRN', async (t) => {
    if (!live) return t.skip('no database');
    const ind = await api('/indents', { method: 'POST', body: {
      siteId: S.b.id, indentDate: today(), neededBy: today(),
      lines: [{ boqLineId: S.b.boqLineId, qty: 20 }], send: true } });
    await signOff(api, `/indents/${ind.body.id}/decide`);
    S.prn = ind.body.id;
    S.prnNo = ind.body.docNo;
  });

  /* ------------------------------------------- the store asks A to send */

  test('only the central store may raise a transfer request', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/transfers', { method: 'POST', body: {
      storeId: S.a.id, fromSiteId: S.a.id, indentId: S.prn, requestDate: today(),
      lines: [{ itemId: S.box, qty: 20 }] } });
    assert.equal(r.status, 400, 'a site is not a store');
  });

  test('it cannot ask for more than the sending site holds', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/transfers', { method: 'POST', body: {
      storeId: S.store, fromSiteId: S.a.id, indentId: S.prn, requestDate: today(),
      lines: [{ itemId: S.box, qty: 500 }] } });
    assert.equal(r.status, 409);
    assert.match(r.body.error.message, /holds 60/);
  });

  test('the store asks A to send against B’s PRN', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/transfers', { method: 'POST', body: {
      storeId: S.store, fromSiteId: S.a.id, indentId: S.prn, requestDate: today(),
      neededBy: today(), note: 'A has it on the shelf',
      lines: [{ itemId: S.box, qty: 20 }] } });
    assert.equal(r.status, 201);
    assert.match(r.body.docNo, /^TR\//);
    assert.equal(r.body.state, 'AWAITING');
    assert.equal(r.body.from.id, S.a.id);
    assert.equal(r.body.to.id, S.b.id, 'the receiver is whoever owns the PRN');
    assert.equal(r.body.indent.docNo, S.prnNo);
    S.tr = r.body.id;
  });

  test('it shows on the sending site’s list, with what that site holds', async (t) => {
    if (!live) return t.skip('no database');
    const list = (await api(`/transfers?fromSiteId=${S.a.id}`)).body;
    assert.equal(list.rows.length, 1);
    assert.equal(list.totals.awaiting, 1);

    const d = (await api(`/transfers/${S.tr}`)).body;
    assert.equal(d.lines[0].heldQty, 60);
    assert.equal(d.lines[0].shortBy, 0);
  });

  test('nothing may be sent before A accepts, and a refusal must say why', async (t) => {
    if (!live) return t.skip('no database');
    const early = await api('/challans', { method: 'POST', body: {
      fromSiteId: S.a.id, toSiteId: S.b.id, dcDate: today(),
      lines: [{ itemId: S.box, qty: 20, trId: S.tr }] } });
    assert.equal(early.status, 409);
    assert.match(early.body.error.message, /has not been accepted/);

    const bare = await api(`/transfers/${S.tr}/decide`, { method: 'POST', body: { action: 'REJECTED' } });
    assert.equal(bare.status, 400);
  });

  test('A accepts and sends it on an ordinary challan', async (t) => {
    if (!live) return t.skip('no database');
    const ok = await api(`/transfers/${S.tr}/decide`, { method: 'POST', body: { action: 'ACCEPTED' } });
    assert.equal(ok.body.state, 'TO_SEND');

    const over = await api('/challans', { method: 'POST', body: {
      fromSiteId: S.a.id, toSiteId: S.b.id, dcDate: today(),
      lines: [{ itemId: S.box, qty: 30, trId: S.tr }] } });
    assert.equal(over.status, 409, 'more than the request asked for');

    const dc = await api('/challans', { method: 'POST', body: {
      fromSiteId: S.a.id, toSiteId: S.b.id, dcDate: today(), dispatch: true,
      lines: [{ itemId: S.box, qty: 20, trId: S.tr }] } });
    assert.equal(dc.status, 201);
    S.dc = dc.body.id;

    const stock = (await api(`/site-store/${S.a.id}/stock`)).body;
    assert.equal(Number(stock.rows.find((r) => r.item_id === S.box).qty), 40, '60 less 20');
  });

  test('a challan nobody signs for within a day is an alert, and so is a short delivery', async (t) => {
    if (!live) return t.skip('no database');
    const mgmt = as(api, MANAGEMENT);
    const mine = async () => (await mgmt('/alerts')).body.rows.find((r) => r.key === `dc-${S.dc}`);

    assert.equal(await mine(), undefined, 'dispatched just now: not late yet');
    await pool.query(
      'UPDATE delivery_challans SET dispatched_at = NOW() - INTERVAL 2 DAY WHERE id = ?', [S.dc]);
    assert.equal((await mine())?.kind, 'NOT_SIGNED', 'a day on and nothing entered by the site');
    assert.equal((await api('/alerts')).body.count, 0, 'a Planning login gets no alerts');

    const pending = (await api(`/challans/${S.dc}/pending`)).body;
    const part = await api(`/challans/${S.dc}/acknowledge`, { method: 'POST', body: {
      ackDate: today(), lines: [{ dcLineId: pending.lines[0].dc_line_id, qty: 5 }] } });
    assert.equal(part.status, 201);
    const short = await mine();
    assert.equal(short?.kind, 'SHORT_DELIVERY', 'signed for less than was sent');
    assert.match(short.detail, /5 of 20 signed for/);
    assert.match(short.detail, /short: .+ 15 /, 'naming the item short and by how much');

    // anything received short goes to Procurement too: it is Procurement that chases or buys again
    const [[proc]] = await pool.query(`SELECT id FROM users WHERE department = 'Procurement' AND is_active = 1 ORDER BY id LIMIT 1`);
    const forProc = (await as(api, proc.id)('/alerts')).body.rows.find((r) => r.key === `dc-${S.dc}`);
    assert.equal(forProc?.kind, 'SHORT_DELIVERY', 'Procurement hears of the short delivery');
    assert.match(forProc.detail, /short: /);
  });

  test('to B it is simply its own PRN arriving', async (t) => {
    if (!live) return t.skip('no database');
    const inbox = (await api(`/site-store/${S.b.id}/inbox`)).body;
    const mine = inbox.challans.find((c) => c.dc_id === S.dc);
    assert.ok(mine, 'an ordinary challan in the ordinary inbox');
    assert.match(String(mine.prns), new RegExp(S.prnNo.replace(/\//g, '\\/')),
      'and it names the PRN it answers');

    const pending = (await api(`/challans/${S.dc}/pending`)).body;
    const ack = await api(`/challans/${S.dc}/acknowledge`, { method: 'POST', body: {
      ackDate: today(),
      lines: pending.lines.map((l) => ({ dcLineId: l.dc_line_id, qty: Number(l.in_transit_qty) })) } });
    assert.equal(ack.status, 201);
    assert.ok(!(await as(api, MANAGEMENT)('/alerts')).body.rows.some((r) => r.key === `dc-${S.dc}`),
      'received in full: the alert is gone by itself');

    // B's PRN is satisfied, exactly as if the store had sent it
    const flow = (await api(`/indents/${S.prn}`)).body;
    assert.ok(flow, 'the PRN reads back');
    const [[owed]] = await pool.query(
      'SELECT COALESCE(SUM(to_deliver_qty), 0) q FROM v_indent_item_flow WHERE indent_id = ?', [S.prn]);
    assert.equal(Number(owed.q), 0, 'nothing is still owed on it');
  });

  test('the transfer never touches the central store’s ledger', async (t) => {
    if (!live) return t.skip('no database');
    const [[n]] = await pool.query(
      'SELECT COUNT(*) n FROM stock_movements WHERE site_id = ?', [S.store]);
    assert.equal(Number(n.n), 0, 'the material never went near the store');

    const moves = (await api(`/store/movements?storeId=${S.store}`)).body;
    assert.equal(moves.rows.length, 0, 'so the store ledger shows none of it');
  });

  /* ------------------------------------------------- the history screen */

  test('A gets its transfer history, document by document', async (t) => {
    if (!live) return t.skip('no database');
    const h = (await api(`/transfers/site/${S.a.id}/history`)).body;
    assert.equal(h.docs.length, 1);
    const d = h.docs[0];
    assert.equal(d.to.id, S.b.id);
    assert.equal(d.sentQty, 20);
    assert.equal(d.ackedQty, 20, 'and what the far end actually signed for');
    assert.match(d.prns, new RegExp(S.prnNo.replace(/\//g, '\\/')));
    assert.equal(d.items.length, 1, 'with the items inside that document');
    assert.equal(d.items[0].sentQty, 20);
  });

  /* ------------------------------------------------ reordering the stock */

  test('the reorder sheet shows what was lent and what is left to ask for', async (t) => {
    if (!live) return t.skip('no database');
    const r = (await api(`/transfers/site/${S.a.id}/lent-out`)).body;
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].lentQty, 20);
    assert.equal(r.rows[0].reorderedQty, 0);
    assert.equal(r.rows[0].toReorderQty, 20);
  });

  test('a site cannot reorder more than it lent', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api(`/transfers/site/${S.a.id}/reorder`, { method: 'POST', body: {
      indentDate: today(), lines: [{ itemId: S.box, qty: 25 }] } });
    assert.equal(r.status, 409);
    assert.match(r.body.error.message, /20 is left to reorder/);
  });

  test('the reorder is an ordinary PRN to the store', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api(`/transfers/site/${S.a.id}/reorder`, { method: 'POST', body: {
      indentDate: today(), neededBy: today(), lines: [{ itemId: S.box, qty: 20 }] } });
    assert.equal(r.status, 201);
    assert.equal(r.body.kind, 'REPLACEMENT');
    S.reorder = r.body.id;

    await signOff(api, `/indents/${S.reorder}/decide`);
    const prns = (await api(`/store/prns?storeId=${S.store}&show=ALL`)).body;
    assert.ok(prns.rows.some((x) => x.indent_id === S.reorder),
      'the store has to fulfil it like any other PRN');
  });

  /* ========== the rule the whole feature rests on ========== */

  test('the reorder does NOT count again against the BOQ', async (t) => {
    if (!live) return t.skip('no database');
    const boq = (await api(`/boq/${S.a.boqId}`)).body;
    const line = boq.woLines[0].items[0];
    assert.equal(Number(line.committed_qty), S.aIndentedBefore,
      'still 60 — A indented that material once, and lending it out did not make it twice');
    assert.equal(boq.state !== 'AMENDMENT_DUE', true, 'and no spurious amendment');
  });

  test('nor against what A may invoice', async (t) => {
    if (!live) return t.skip('no database');
    const [[w]] = await pool.query(
      'SELECT indented_qty q FROM v_wo_line_indented WHERE boq_id = ?', [S.a.boqId]);
    assert.equal(Number(w.q), 60, 'the billing ceiling did not move');
  });

  test('and the reorder sheet now shows it as asked for', async (t) => {
    if (!live) return t.skip('no database');
    const r = (await api(`/transfers/site/${S.a.id}/lent-out?show=ALL`)).body;
    assert.equal(r.rows[0].reorderedQty, 20);
    assert.equal(r.rows[0].toReorderQty, 0, 'nothing left to ask for');
  });

  test('B’s own PRN did count, because that was a real requirement', async (t) => {
    if (!live) return t.skip('no database');
    const boq = (await api(`/boq/${S.b.boqId}`)).body;
    assert.equal(Number(boq.woLines[0].items[0].committed_qty), 20,
      'B asked for 20 for its own scope and that is a claim on its work order');
  });
});

/* ======================================================================
 *  A site asks another site for material itself (TI): no PRN behind it.
 *  Procurement approves first; only then does the site asked see it,
 *  and from there it is answered and sent exactly like a TR.
 * ==================================================================== */
describe('a site asks another site for material (TI)', () => {
  const T = {};
  const PROC = { id: null };

  test('two sites, one holding cable', async (t) => {
    if (!live) return t.skip('no database');
    T.box = (await api('/items/search?q=metal%20box')).body[0].id;
    T.a = await siteWithBoq('Holding Site TA', T.box, 100, 100);
    T.b = await siteWithBoq('Asking Site TB', T.box, 50, 50);
    await pool.query(
      `INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_no, moved_on)
       VALUES (?, ?, 30, 112, 'GRN', 'SEED', ?)`, [T.a.id, T.box, today()]);
    const [u] = await pool.query(
      `INSERT INTO users (emp_code, name, email, department) VALUES ('ETI1', 'Priya Procure', 'priya.ti@ajpower.test', 'Procurement')
       ON DUPLICATE KEY UPDATE department = 'Procurement'`);
    PROC.id = u.insertId || (await pool.query(`SELECT id FROM users WHERE emp_code = 'ETI1'`))[0][0].id;
  });

  test('it cannot ask for more than the other site holds, nor ask itself', async (t) => {
    if (!live) return t.skip('no database');
    const over = await api('/transfers/ask', { method: 'POST', body: {
      siteId: T.b.id, fromSiteId: T.a.id, requestDate: today(), lines: [{ itemId: T.box, qty: 31 }] } });
    assert.equal(over.status, 409);
    const self = await api('/transfers/ask', { method: 'POST', body: {
      siteId: T.b.id, fromSiteId: T.b.id, requestDate: today(), lines: [{ itemId: T.box, qty: 1 }] } });
    assert.equal(self.status, 400);
  });

  test('B asks A: a TI, waiting for Procurement, unseen by A', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/transfers/ask', { method: 'POST', body: {
      siteId: T.b.id, fromSiteId: T.a.id, requestDate: today(), neededBy: today(), note: 'for the panel room',
      lines: [{ itemId: T.box, qty: 12 }] } });
    assert.equal(r.status, 201);
    assert.match(r.body.docNo, /^TI\//);
    assert.equal(r.body.state, 'APPROVAL');
    assert.equal(r.body.origin, 'SITE');
    assert.equal(r.body.indent.id, null, 'no PRN behind it');
    T.ti = r.body.id;

    const asked = (await api(`/transfers?toSiteId=${T.b.id}&origin=SITE&show=ALL`)).body.rows;
    assert.ok(asked.some((x) => x.id === T.ti), 'the asking site follows it');
    const other = (await api(`/transfers?fromSiteId=${T.a.id}&show=ALL`)).body.rows;
    assert.ok(!other.some((x) => x.id === T.ti), 'the site asked does not see it before Procurement approves');

    const inbox = (await as(api, PROC.id)('/approvals')).body.rows;
    assert.ok(inbox.some((x) => x.type === 'SITE_TRANSFER' && x.id === T.ti), 'it is in Procurement\'s approvals');
    const sheet = (await as(api, PROC.id)(`/approvals/sheet/SITE_TRANSFER/${T.ti}`)).body;
    assert.equal(sheet.can, true);
    assert.equal(sheet.tables[0].rows.length, 1);
    const notMine = (await as(api, MANAGEMENT)('/approvals')).body.rows;
    assert.ok(!notMine.some((x) => x.type === 'SITE_TRANSFER'), 'it is Procurement\'s, not Management\'s');
  });

  test('the site asked cannot answer before Procurement approves', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api(`/transfers/${T.ti}/decide`, { method: 'POST', body: { action: 'ACCEPTED' } });
    assert.equal(r.status, 409);
  });

  test('Procurement approves; it is now with A, which accepts and sends', async (t) => {
    if (!live) return t.skip('no database');
    const ap = await as(api, PROC.id)(`/transfers/${T.ti}/approve`, { method: 'POST', body: { action: 'APPROVED' } });
    assert.equal(ap.status, 200);
    assert.equal(ap.body.state, 'AWAITING');
    assert.equal(ap.body.procBy, 'Priya Procure');
    const again = await as(api, PROC.id)(`/transfers/${T.ti}/approve`, { method: 'POST', body: { action: 'APPROVED' } });
    assert.equal(again.status, 409, 'approved once');

    const seen = (await api(`/transfers?fromSiteId=${T.a.id}`)).body.rows;
    assert.ok(seen.some((x) => x.id === T.ti && x.state === 'AWAITING'), 'now A sees it');
    const decided = (await as(api, PROC.id)('/approvals/decided')).body.rows;
    assert.ok(decided.some((x) => x.type === 'SITE_TRANSFER' && x.action === 'APPROVED'));

    const acc = await api(`/transfers/${T.ti}/decide`, { method: 'POST', body: { action: 'ACCEPTED' } });
    assert.equal(acc.status, 200);
    const dc = await api('/challans', { method: 'POST', body: {
      fromSiteId: T.a.id, toSiteId: T.b.id, dcDate: today(), dispatch: true,
      lines: [{ itemId: T.box, qty: 12, trId: T.ti }] } });
    assert.equal(dc.status, 201);
    const pending = (await api(`/challans/${dc.body.id}/pending`)).body;
    const ack = await api(`/challans/${dc.body.id}/acknowledge`, { method: 'POST', body: {
      ackDate: today(), lines: pending.lines.map((l) => ({ dcLineId: l.dc_line_id, qty: Number(l.in_transit_qty) })) } });
    assert.equal(ack.status, 201);
    const done = (await api(`/transfers/${T.ti}`)).body;
    assert.equal(done.state, 'COMPLETE');
    const [[b]] = await pool.query(`SELECT qty FROM v_stock_balance WHERE site_id = ? AND item_id = ?`, [T.b.id, T.box]);
    assert.equal(Number(b.qty), 12, 'it is in B\'s stock');
  });

  test('Procurement may reject one, with a reason; the asker may cancel one', async (t) => {
    if (!live) return t.skip('no database');
    const ask = () => api('/transfers/ask', { method: 'POST', body: {
      siteId: T.b.id, fromSiteId: T.a.id, requestDate: today(), lines: [{ itemId: T.box, qty: 2 }] } });
    const one = (await ask()).body.id;
    const bare = await as(api, PROC.id)(`/transfers/${one}/approve`, { method: 'POST', body: { action: 'REJECTED' } });
    assert.equal(bare.status, 400, 'a reason is needed');
    const no = await as(api, PROC.id)(`/transfers/${one}/approve`, { method: 'POST', body: { action: 'REJECTED', note: 'buy it' } });
    assert.equal(no.body.state, 'DECLINED');
    const two = (await ask()).body.id;
    assert.equal((await api(`/transfers/${two}/cancel`, { method: 'POST' })).status, 200);
    assert.equal((await api(`/transfers/${two}`)).body.state, 'CANCELLED');
    const open = (await api(`/transfers?toSiteId=${T.b.id}&origin=SITE`)).body.rows;
    assert.ok(!open.some((x) => [one, two].includes(x.id)), 'closed ones leave the open list');
  });
});

/* ======================================================================
 *  Site reconciliation and stock audit (REC): after a bill, Billing has
 *  every item counted; differences go up item by item, Management's
 *  acceptance writes them off, and what is sent back is counted again.
 * ==================================================================== */
describe('site reconciliation and stock audit', () => {
  const R = {};
  const SITE_HEAD = 2; const PM = 10; const REAL_GM = 7;

  test('a site with stock, and no bill yet: nothing to reconcile', async (t) => {
    if (!live) return t.skip('no database');
    R.box = (await api('/items/search?q=metal%20box')).body[0].id;
    [R.other, R.third] = (await pool.query(`SELECT id FROM items WHERE id <> ? ORDER BY id LIMIT 2`, [R.box]))[0].map((x) => x.id);
    R.s = await siteWithBoq('Recon Site', R.box, 100, 100);
    await pool.query(`INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_no, moved_on) VALUES (?, ?, 50, 112, 'GRN', 'SEED', ?), (?, ?, -10, 112, 'ISSUE', 'SEED', ?), (?, ?, 5, 40, 'GRN', 'SEED', ?),
      (?, ?, 10, 25, 'GRN', 'SEED', ?), (?, ?, -3, 25, 'ISSUE', 'SEED', ?)`,
      [R.s.id, R.box, today(), R.s.id, R.box, today(), R.s.id, R.other, today(), R.s.id, R.third, today(), R.s.id, R.third, today()]);
    const none = await api('/recons', { method: 'POST', body: { siteId: R.s.id } });
    assert.equal(none.status, 409, 'a reconciliation follows a bill');
  });

  test('after a bill, Billing raises it: the books for every item, all to count', async (t) => {
    if (!live) return t.skip('no database');
    const [[wl]] = await pool.query(`SELECT id FROM work_order_lines WHERE work_order_id = ? ORDER BY id LIMIT 1`, [R.s.woId]);
    const bill = await api('/bills', { method: 'POST', body: { siteId: R.s.id, billDate: today(), raise: true, lines: [{ woLineId: wl.id, qty: 30 }] } });
    assert.equal(bill.status, 201, JSON.stringify(bill.body));
    await signOff(api, `/bills/${bill.body.id}/decide`);
    // from here on the site has its own PM and a GM who is not in Management
    await pool.query(`UPDATE sites SET gm_user_id = ?, pm_user_id = ? WHERE id = ?`, [REAL_GM, PM, R.s.id]);
    const r = await api('/recons', { method: 'POST', body: { siteId: R.s.id, dueOn: today() } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.docNo, /^REC\//);
    R.id = r.body.id;
    const box = r.body.lines.find((l) => l.item.id === R.box);
    assert.equal(box.received, 50);
    assert.equal(box.billedUse, 30, '30 billed x 1 box per unit');
    assert.equal(box.shouldBe, 20);
    assert.equal(box.system, 40);
    assert.equal(box.booksAgree, false);
    assert.equal(r.body.counts.count, 3, 'every item is counted, matching or not');
    const again = await api('/recons', { method: 'POST', body: { siteId: R.s.id } });
    assert.equal(again.status, 409, 'one open at a time');
    const alerts = (await as(api, SITE_HEAD)('/alerts')).body.rows;
    assert.ok(alerts.some((a) => a.kind === 'STOCK_AUDIT'), 'the site is told');
  });

  test('the site counts against the books: a difference needs its reason; what agrees is done', async (t) => {
    if (!live) return t.skip('no database');
    const doc = (await api(`/recons/${R.id}`)).body;
    const box = doc.lines.find((l) => l.item.id === R.box); const oth = doc.lines.find((l) => l.item.id === R.other);
    const thd = doc.lines.find((l) => l.item.id === R.third);
    assert.equal(thd.shouldBe, 10); assert.equal(thd.system, 7);
    R.boxLine = box.id;
    R.thdLine = thd.id;
    // the third: 10 came, nothing billed, 3 issued; 7 are there — the shelf agrees with the system, but 3 went out over the bill
    const counts = (why) => [{ lineId: box.id, counted: 38, ...why }, { lineId: oth.id, counted: 5 }, { lineId: thd.id, counted: 7, ...why }];
    const bare = await as(api, SITE_HEAD)(`/recons/${R.id}/submit`, { method: 'POST', body: { lines: counts({}) } });
    assert.equal(bare.status, 400, 'no reason for the difference');
    assert.match(bare.body.error.message, /should be at the site, the system holds/);
    const vague = await as(api, SITE_HEAD)(`/recons/${R.id}/submit`, { method: 'POST', body: { lines: counts({ reason: 'OVER_ISSUED', note: 'used' }) } });
    assert.equal(vague.status, 400, 'over-consumption needs a clear explanation');
    assert.match(vague.body.error.message, /3 more was issued than billed/);
    const ok = await as(api, SITE_HEAD)(`/recons/${R.id}/submit`, { method: 'POST', body: { lines: counts({ reason: 'OVER_ISSUED', note: 'issued to the gang, not billed' }) } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.counts.done, 1, 'only the item where books, system and count agree');
    const b = ok.body.lines.find((l) => l.id === box.id);
    assert.equal(b.overUse, -20, 'books 20, system 40: 20 fewer issued than billed');
    assert.equal(b.missing, 2, 'system 40, counted 38');
    const t3 = ok.body.lines.find((l) => l.id === thd.id);
    assert.equal(t3.overUse, 3, 'consumed 3 over the bill'); assert.equal(t3.missing, 0, 'nothing missing from the system');
    assert.equal(t3.stage, 'PM', 'over-consumption goes up even though the shelf matches the system');
    assert.equal(ok.body.counts.pm, 2, 'the PM checks them first');
    const inbox = (await as(api, PM)('/approvals')).body.rows;
    assert.ok(inbox.some((x) => x.type === 'RECON' && x.id === R.id && x.mine), 'it is in the PM\'s approvals');
    const passed = await as(api, PM)(`/recons/${R.id}/decide`, { method: 'POST', body: { stage: 'PM', lines: [{ lineId: R.boxLine, ok: true }, { lineId: R.thdLine, ok: true }] } });
    assert.equal(passed.status, 200, JSON.stringify(passed.body));
    assert.equal(passed.body.counts.gm, 2, 'then the GM');
  });

  test('the GM sends it back with a note; the site counts again (round 2)', async (t) => {
    if (!live) return t.skip('no database');
    const bare = await as(api, REAL_GM)(`/recons/${R.id}/decide`, { method: 'POST', body: { stage: 'GM', lines: [{ lineId: R.boxLine, ok: false }] } });
    assert.equal(bare.status, 400, 'sent back without a note');
    const back = await as(api, REAL_GM)(`/recons/${R.id}/decide`, { method: 'POST', body: { stage: 'GM', lines: [{ lineId: R.boxLine, ok: false, note: 'check the second rack' }] } });
    assert.equal(back.status, 200);
    const line = back.body.lines.find((l) => l.id === R.boxLine);
    assert.equal(line.stage, 'COUNT'); assert.equal(line.round, 2); assert.equal(line.backNote, 'check the second rack');
    const sub = await as(api, SITE_HEAD)(`/recons/${R.id}/submit`, { method: 'POST', body: { lines: [{ lineId: R.boxLine, counted: 39, reason: 'MISSING' }] } });
    assert.equal(sub.status, 200, JSON.stringify(sub.body));
    assert.equal((await as(api, PM)(`/recons/${R.id}/decide`, { method: 'POST', body: { stage: 'PM', lines: [{ lineId: R.boxLine, ok: true }] } })).status, 200);
  });

  test('the GM passes it, Management accepts: written off, and the reconciliation closes', async (t) => {
    if (!live) return t.skip('no database');
    const notYet = await as(api, REAL_GM)(`/recons/${R.id}/decide`, { method: 'POST', body: { stage: 'MGMT', lines: [{ lineId: R.boxLine, ok: true }] } });
    assert.equal(notYet.status, 403, 'the GM does not sign Management\'s level');
    const both = [{ lineId: R.boxLine, ok: true }, { lineId: R.thdLine, ok: true }];
    assert.equal((await as(api, REAL_GM)(`/recons/${R.id}/decide`, { method: 'POST', body: { stage: 'GM', lines: both } })).status, 200);
    const fin = await as(api, MANAGEMENT)(`/recons/${R.id}/decide`, { method: 'POST', body: { stage: 'MGMT', lines: both } });
    assert.equal(fin.status, 200, JSON.stringify(fin.body));
    assert.equal(fin.body.status, 'CLOSED');
    const [[b]] = await pool.query(`SELECT SUM(qty) AS q FROM stock_movements WHERE site_id = ? AND item_id = ?`, [R.s.id, R.box]);
    assert.equal(Number(b.q), 39, 'the site stock now reads the count');
    const [[adj]] = await pool.query(`SELECT qty FROM stock_movements WHERE ref_type = 'REC' AND ref_id = ? AND item_id = ?`, [R.id, R.box]);
    assert.equal(Number(adj.qty), -1);
    const [[s3]] = await pool.query(`SELECT SUM(qty) AS q FROM stock_movements WHERE site_id = ? AND item_id = ?`, [R.s.id, R.third]);
    assert.equal(Number(s3.q), 7, 'the shelf matched the system: nothing to write off, the over-use is on record');
  });
});
