'use strict';
/**
 * Editing the work order and the BOQ.
 *
 * Both are open while the BOQ is being prepared, and open again when
 * the approvers send it back. While the BOQ is with its approvers, and
 * after it is locked, neither changes: a locked BOQ changes only through
 * an amendment. A line a PRN stands on stays. The work order is typed
 * into a draft the server keeps, which becomes the work order on load.
 *
 * Same database rules as flow.test.js: its own _test database, emptied
 * before it runs.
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
const { signOff } = require('./sign');

let server; let base; let live = false;
const api = (path, opts = {}) =>
  fetch(base + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));
const asGm = (path, opts = {}) => api(path, { ...opts, headers: { ...(opts.headers || {}), 'X-User-Id': '5' } });

before(async () => {
  if (!/_test$/.test(env.db.database)) {
    throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  }
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('work order and BOQ: open until locked', () => {
  const S = {};
  const line = (description, qty, supplyRate, instRate = 0) => ({ description, uom: "No's", qty, supplyRate, instRate });

  test('the work order is typed into a draft the server keeps', async (t) => {
    if (!live) return t.skip('no database');
    const site = await api('/sites', { method: 'POST', body: {
      name: 'Line Edit Site', branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 } });
    assert.equal(site.status, 201);
    S.siteId = site.body.id;
    const d1 = await api('/work-orders/drafts', { method: 'PUT', body: {
      siteId: S.siteId, clientWoNo: 'CL/1', lines: [{ description: 'Socket with back box', uom: "No's", qty: '10' }] } });
    assert.equal(d1.status, 200);
    const d2 = await api('/work-orders/drafts', { method: 'PUT', body: {
      siteId: S.siteId, clientWoNo: 'CL/1', lines: [{ description: 'Socket with back box', uom: "No's", qty: '10', supplyRate: '900' },
        { description: 'Switch', uom: "No's", qty: 'RA' }] } });
    assert.equal(d2.body.id, d1.body.id, 'one draft per site, saved over');
    const back = (await api(`/work-orders/drafts/current?siteId=${S.siteId}`)).body;
    assert.equal(back.lines.length, 2);
    assert.equal(back.lines[1].qty, 'RA');
    S.draftId = back.id;
  });

  test('loading the work order uses up the draft', async (t) => {
    if (!live) return t.skip('no database');
    const wo = await api('/work-orders', { method: 'POST', body: {
      siteId: S.siteId, woDate: '2026-09-01', draftId: S.draftId,
      lines: [line('Socket with back box', 10, 900, 100), line('Switch without back box', 20, 800, 100), line('Spare line nobody used', 5, 50)] } });
    assert.equal(wo.status, 201);
    S.woId = wo.body.id;
    const gone = (await api(`/work-orders/drafts/current?siteId=${S.siteId}`)).body;
    assert.equal(gone, null);
  });

  test('while the BOQ is a draft, lines are edited, added and deleted with no approval', async (t) => {
    if (!live) return t.skip('no database');
    const prep = await api('/boq/prepare', { method: 'POST', body: { workOrderId: S.woId } });
    S.boqId = prep.body.boqId;
    const find = async (q) => (await api(`/items/search?q=${encodeURIComponent(q)}`)).body[0].id;
    S.box = await find('metal box'); S.plate = await find('front plate');
    const sheet = (await api(`/boq/${S.boqId}`)).body;
    S.w = sheet.woLines.map((w) => w.wo_line_id);
    await api(`/boq/${S.boqId}/wo-line/${S.w[0]}`, { method: 'PUT', body: {
      estQty: 12, items: [{ itemId: S.box, itemQty: 1 }, { itemId: S.plate, itemQty: 2 }] } });

    const wo0 = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(wo0.editable, true);
    const r = await api(`/work-orders/lines/${S.w[0]}`, { method: 'PUT', body: line('Socket with back box (revised)', 15, 950, 100) });
    assert.equal(r.status, 200);
    const boq = (await api(`/boq/${S.boqId}`)).body;
    const item2 = boq.woLines[0].items.find((i) => Number(i.item_qty) === 2);
    assert.equal(Number(item2.boq_qty), 30, '2 per unit x the new 15');

    const add = await api(`/work-orders/${S.woId}/lines`, { method: 'POST', body: line('Extra earthing pit', 2, 4000, 500) });
    assert.equal(add.status, 201);
    assert.equal(add.body.sno, 4);
    const del = await api(`/work-orders/lines/${add.body.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    const rate = await api(`/work-orders/lines/${S.w[0]}`, { method: 'PUT', body: line('No rate at all', 1, 0, 0) });
    assert.equal(rate.status, 400);
  });

  test('a component comes off a draft BOQ', async (t) => {
    if (!live) return t.skip('no database');
    const sheet = (await api(`/boq/${S.boqId}`)).body;
    const r = await api(`/boq/${S.boqId}/line/${sheet.woLines[0].items[1].boq_line_id}`, { method: 'DELETE' });
    assert.equal(r.status, 200);
    await api(`/boq/${S.boqId}/wo-line/${S.w[0]}`, { method: 'PUT', body: {
      estQty: 15, items: [{ itemId: S.box, itemQty: 1 }, { itemId: S.plate, itemQty: 2 }] } });
    await api(`/boq/${S.boqId}/wo-line/${S.w[1]}`, { method: 'PUT', body: { estQty: 25, items: [{ itemId: S.plate, itemQty: 1 }] } });
    await api(`/boq/${S.boqId}/wo-line/${S.w[2]}`, { method: 'PUT', body: { estQty: 5, items: [{ itemId: S.box, itemQty: 1 }] } });
  });

  test('while the BOQ is with its approvers, nothing changes', async (t) => {
    if (!live) return t.skip('no database');
    const sub = await api(`/boq/${S.boqId}/submit`, { method: 'POST', body: { overAllow: true, overPct: 10 } });
    assert.equal(sub.status, 200);
    const wo = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(wo.editable, false);
    assert.match(wo.lockedBecause, /approvers/);
    const e = await api(`/work-orders/lines/${S.w[0]}`, { method: 'PUT', body: line('Changed while waiting', 15, 950, 100) });
    assert.equal(e.status, 409);
    const a = await api(`/work-orders/${S.woId}/lines`, { method: 'POST', body: line('Added while waiting', 1, 10) });
    assert.equal(a.status, 409);
    const b = await api(`/boq/${S.boqId}/wo-line/${S.w[1]}`, { method: 'PUT', body: { estQty: 30, items: [{ itemId: S.plate, itemQty: 1 }] } });
    assert.equal(b.status, 409);
  });

  test('sent back, both open again', async (t) => {
    if (!live) return t.skip('no database');
    const back = await asGm(`/boq/${S.boqId}/decide`, { method: 'POST', body: { action: 'RETURNED', note: 'Split line 2 by floor please' } });
    assert.equal(back.status, 200);
    const wo = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(wo.editable, true);
    const e = await api(`/work-orders/lines/${S.w[1]}`, { method: 'PUT', body: line('Switch without back box, ground floor', 20, 800, 100) });
    assert.equal(e.status, 200);
    const b = await api(`/boq/${S.boqId}/wo-line/${S.w[1]}`, { method: 'PUT', body: { estQty: 22, items: [{ itemId: S.plate, itemQty: 1 }] } });
    assert.equal(b.status, 200);
  });

  test('once locked, the work order and the BOQ are closed', async (t) => {
    if (!live) return t.skip('no database');
    await api(`/boq/${S.boqId}/submit`, { method: 'POST', body: { overAllow: true, overPct: 10 } });
    const done = await signOff(api, `/boq/${S.boqId}/decide`);
    assert.equal(done.body.status, 'LOCKED');
    const wo = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(wo.editable, false);
    assert.match(wo.lockedBecause, /amendment/);
    const e = await api(`/work-orders/lines/${S.w[0]}`, { method: 'PUT', body: line('Changed after lock', 15, 950, 100) });
    assert.equal(e.status, 409);
    const d = await api(`/work-orders/lines/${S.w[2]}`, { method: 'DELETE' });
    assert.equal(d.status, 409);
    const a = await api(`/work-orders/${S.woId}/lines`, { method: 'POST', body: line('Added after lock', 1, 10) });
    assert.equal(a.status, 409);
    const sheet = (await api(`/boq/${S.boqId}`)).body;
    const c = await api(`/boq/${S.boqId}/line/${sheet.woLines[0].items[1].boq_line_id}`, { method: 'DELETE' });
    assert.equal(c.status, 409);
    assert.match(c.body.error.message, /amendment/);
  });

  test('a PRN on a line still shows why it stays', async (t) => {
    if (!live) return t.skip('no database');
    const sheet = (await api(`/boq/${S.boqId}`)).body;
    const d = await api('/indents', { method: 'POST', body: {
      siteId: S.siteId, indentDate: '2026-09-05', lines: [{ boqLineId: sheet.woLines[0].items[0].boq_line_id, qty: 3 }], send: false } });
    assert.equal(d.status, 201);
    const wo = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(wo.lines[0].prnCount, 1);
    assert.match(wo.lines[0].deleteBlocked, /PRN/);
  });
});
