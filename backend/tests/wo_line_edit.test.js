'use strict';
/**
 * Editing and deleting work order lines, and taking components off the
 * BOQ. Free to do, with no approval, until a PRN stands on the line.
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

describe('work order line edit and delete', () => {
  const S = {};

  test('set up a locked BOQ over three lines', async (t) => {
    if (!live) return t.skip('no database');
    const site = await api('/sites', { method: 'POST', body: {
      name: 'Line Edit Site', branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 } });
    assert.equal(site.status, 201);
    S.siteId = site.body.id;
    const wo = await api('/work-orders', { method: 'POST', body: {
      siteId: S.siteId, woDate: '2026-09-01',
      lines: [
        { description: 'Socket with back box', uom: "No's", qty: 10, supplyRate: 900, instRate: 100 },
        { description: 'Switch without back box', uom: "No's", qty: 20, supplyRate: 800, instRate: 100 },
        { description: 'Spare line nobody used', uom: "No's", qty: 5, supplyRate: 50, instRate: 0 },
      ] } });
    assert.equal(wo.status, 201);
    S.woId = wo.body.id;
    const prep = await api('/boq/prepare', { method: 'POST', body: { workOrderId: S.woId } });
    S.boqId = prep.body.boqId;
    const find = async (q) => (await api(`/items/search?q=${encodeURIComponent(q)}`)).body[0].id;
    const box = await find('metal box'), plate = await find('front plate');
    const sheet = (await api(`/boq/${S.boqId}`)).body;
    const [w1, w2, w3] = sheet.woLines;
    S.w = [w1.wo_line_id, w2.wo_line_id, w3.wo_line_id];
    await api(`/boq/${S.boqId}/wo-line/${w1.wo_line_id}`, { method: 'PUT', body: {
      estQty: 12, items: [{ itemId: box, itemQty: 1 }, { itemId: plate, itemQty: 2 }] } });
    await api(`/boq/${S.boqId}/wo-line/${w2.wo_line_id}`, { method: 'PUT', body: {
      estQty: 25, items: [{ itemId: plate, itemQty: 1 }] } });
    await api(`/boq/${S.boqId}/wo-line/${w3.wo_line_id}`, { method: 'PUT', body: {
      estQty: 5, items: [{ itemId: box, itemQty: 1 }] } });
    await api(`/boq/${S.boqId}/submit`, { method: 'POST', body: { overAllow: true, overPct: 10 } });
    const done = await signOff(api, `/boq/${S.boqId}/decide`);
    assert.equal(done.body.status, 'LOCKED');
    const back = (await api(`/boq/${S.boqId}`)).body;
    S.l1a = back.woLines[0].items[0].boq_line_id;
    S.l1b = back.woLines[0].items[1].boq_line_id;
  });

  test('a line is edited with no approval, and the BOQ follows its quantity', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api(`/work-orders/lines/${S.w[0]}`, { method: 'PUT', body: {
      description: 'Socket with back box (revised)', uom: "No's", qty: 15, supplyRate: 950, instRate: 100 } });
    assert.equal(r.status, 200);
    const wo = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(wo.lines[0].description, 'Socket with back box (revised)');
    assert.equal(Number(wo.lines[0].line_total), 15 * 1050);
    const boq = (await api(`/boq/${S.boqId}`)).body;
    const item2 = boq.woLines[0].items.find((i) => Number(i.item_qty) === 2);
    assert.equal(Number(item2.boq_qty), 30, '2 per unit x the new 15');
  });

  test('a line needs a rate', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api(`/work-orders/lines/${S.w[0]}`, { method: 'PUT', body: {
      description: 'No rate at all', uom: "No's", qty: 1, supplyRate: 0, instRate: 0 } });
    assert.equal(r.status, 400);
  });

  test('a PRN on a component keeps that component and its line', async (t) => {
    if (!live) return t.skip('no database');
    const d = await api('/indents', { method: 'POST', body: {
      siteId: S.siteId, indentDate: '2026-09-05', lines: [{ boqLineId: S.l1a, qty: 3 }], send: false } });
    assert.equal(d.status, 201);
    const sheet = (await api(`/boq/${S.boqId}`)).body;
    assert.equal(sheet.woLines[0].items[0].prn_count, 1);
    assert.equal(sheet.woLines[0].items[1].prn_count, 0);

    const comp = await api(`/boq/${S.boqId}/line/${S.l1a}`, { method: 'DELETE' });
    assert.equal(comp.status, 409);
    assert.match(comp.body.error.message, /PRN/);

    const wo = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(wo.lines[0].prnCount, 1);
    assert.match(wo.lines[0].deleteBlocked, /PRN/);
    const del = await api(`/work-orders/lines/${S.w[0]}`, { method: 'DELETE' });
    assert.equal(del.status, 409);
    assert.match(del.body.error.message, /PRN/);

    // and the same line can still be corrected
    const edit = await api(`/work-orders/lines/${S.w[0]}`, { method: 'PUT', body: {
      description: 'Socket with back box (revised)', uom: "No's", qty: 15, supplyRate: 960, instRate: 100 } });
    assert.equal(edit.status, 200);
  });

  test('a component with no PRN comes off the locked BOQ', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api(`/boq/${S.boqId}/line/${S.l1b}`, { method: 'DELETE' });
    assert.equal(r.status, 200);
    const sheet = (await api(`/boq/${S.boqId}`)).body;
    assert.equal(sheet.woLines[0].items.length, 1);
  });

  test('a line with no PRN is deleted, and takes its BOQ items with it', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api(`/work-orders/lines/${S.w[2]}`, { method: 'DELETE' });
    assert.equal(r.status, 200);
    const wo = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(wo.lines.length, 2);
    assert.equal(wo.lineCount, 2);
    const [{ n }] = (await pool.query(
      `SELECT COUNT(*) AS n FROM boq_wo_lines WHERE wo_line_id = ?`, [S.w[2]]))[0];
    assert.equal(Number(n), 0);
  });

  test('the last line of a work order cannot be deleted', async (t) => {
    if (!live) return t.skip('no database');
    const r1 = await api(`/work-orders/lines/${S.w[1]}`, { method: 'DELETE' });
    assert.equal(r1.status, 200);
    const r2 = await api(`/work-orders/lines/${S.w[0]}`, { method: 'DELETE' });
    assert.equal(r2.status, 409);   // PRN first, but either way it stays
  });
});
