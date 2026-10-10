'use strict';
/**
 * RA, rate only: a work order line with a rate and no quantity.
 *
 * It loads as a quantity of 0, its BOQ needs no estimate for it, and
 * the site indents against it as the work needs — never "over" — unless
 * the BOQ is a hard stop, where the rule is the same as on any line.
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

describe('rate only lines', () => {
  const S = {};

  test('a work order takes RA (0) as a quantity, not a negative', async (t) => {
    if (!live) return t.skip('no database');
    const site = await api('/sites', { method: 'POST', body: {
      name: 'Rate Only Site', branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 } });
    assert.equal(site.status, 201);
    S.siteId = site.body.id;

    const neg = await api('/work-orders', { method: 'POST', body: {
      siteId: S.siteId, woDate: '2026-09-01',
      lines: [{ description: 'Negative line', uom: "No's", qty: -1, supplyRate: 10 }] } });
    assert.equal(neg.status, 400);

    const r = await api('/work-orders', { method: 'POST', body: {
      siteId: S.siteId, woDate: '2026-09-01',
      lines: [
        { description: '1No 6/16A Socket with Back Box', uom: "No's", qty: 10, supplyRate: 900, instRate: 100 },
        { description: 'Additional sockets as required', uom: "No's", qty: 0, supplyRate: 800, instRate: 100 },
      ] } });
    assert.equal(r.status, 201);
    assert.equal(Number(r.body.value), 10 * 1000, 'an RA line adds nothing to the value');
    S.woId = r.body.id;

    const wo = (await api(`/work-orders/site/${S.siteId}`)).body;
    assert.equal(Number(wo.lines[1].qty), 0);
  });

  test('a work order line keeps the client\'s wording however long it is', async (t) => {
    if (!live) return t.skip('no database');
    const site = await api('/sites', { method: 'POST', body: {
      name: 'Long Lines Site', branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 } });
    const long = `Supply, installation, testing and commissioning of ${'cable and accessories, '.repeat(150)}complete.`;
    assert.ok(long.length > 3000);
    const r = await api('/work-orders', { method: 'POST', body: {
      siteId: site.body.id, woDate: '2026-09-01',
      lines: [{ description: long, uom: "No's", qty: 1, supplyRate: 10 }] } });
    assert.equal(r.status, 201);
    const wo = (await api(`/work-orders/site/${site.body.id}`)).body;
    assert.equal(wo.lines[0].description, long);
  });

  test('the BOQ needs no estimate on an RA line, and still does on the others', async (t) => {
    if (!live) return t.skip('no database');
    S.boqId = (await api('/boq/prepare', { method: 'POST', body: { workOrderId: S.woId } })).body.boqId;
    const [w1, w2] = (await api(`/boq/${S.boqId}`)).body.woLines;
    const sock = (await api(`/items/search?q=${encodeURIComponent('6/16a socket')}`)).body[0].id;

    const noEst = await api(`/boq/${S.boqId}/wo-line/${w1.wo_line_id}`, { method: 'PUT', body: {
      estQty: 0, items: [{ itemId: sock, itemQty: 1 }] } });
    assert.equal(noEst.status, 400, 'a line with a quantity still needs its estimate');

    await api(`/boq/${S.boqId}/wo-line/${w1.wo_line_id}`, { method: 'PUT', body: {
      estQty: 10, items: [{ itemId: sock, itemQty: 1 }] } });
    const ra = await api(`/boq/${S.boqId}/wo-line/${w2.wo_line_id}`, { method: 'PUT', body: {
      estQty: 0, items: [{ itemId: sock, itemQty: 1 }] } });
    assert.equal(ra.status, 200);

    const sheet = (await api(`/boq/${S.boqId}`)).body;
    assert.equal(sheet.remaining, 0);
    const raItem = sheet.woLines[1].items[0];
    assert.equal(Number(raItem.boq_qty), 0);
    assert.equal(Number(raItem.is_ra), 1);
    assert.equal(Number(sheet.woLines[0].items[0].is_ra), 0);
    S.raLine = raItem.boq_line_id;
    S.qtyLine = sheet.woLines[0].items[0].boq_line_id;

    await api(`/boq/${S.boqId}/submit`, { method: 'POST', body: { overAllow: true, overPct: 10 } });
    const done = await signOff(api, `/boq/${S.boqId}/decide`);
    assert.equal(done.body.status, 'LOCKED');
  });

  test('under a percentage policy an RA line is indented freely, and is never over', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/indents/evaluate', { method: 'POST', body: {
      boqId: S.boqId, lines: [{ boqLineId: S.raLine, qty: 500 }] } });
    assert.equal(r.status, 200);
    assert.equal(r.body.over, 0);
    assert.equal(r.body.severity, 'none');

    // the ceiling still holds on the line that has a quantity
    const capped = await api('/indents/evaluate', { method: 'POST', body: {
      boqId: S.boqId, lines: [{ boqLineId: S.qtyLine, qty: 50 }] } });
    assert.equal(capped.status, 409);

    const sent = await api('/indents', { method: 'POST', body: {
      siteId: S.siteId, indentDate: '2026-09-05',
      lines: [{ boqLineId: S.raLine, qty: 500 }], send: true } });
    assert.equal(sent.status, 201);
    const line = (await api(`/indents/boq/${S.boqId}/lines`)).body.find((l) => l.boq_line_id === S.raLine);
    assert.equal(Number(line.committed_qty), 500);
    assert.equal(Number(line.over_qty), 0, 'committed against RA is not over');
    assert.equal(line.ceiling_qty, null);
    const boq = (await api(`/boq/${S.boqId}`)).body;
    assert.notEqual(boq.state, 'AMENDMENT_DUE', 'RA indents do not call for an amendment');
  });

  test('under a hard stop an RA line takes nothing, the same rule as any line', async (t) => {
    if (!live) return t.skip('no database');
    await pool.query('UPDATE boqs SET over_allow = 0, over_pct = 0 WHERE id = ?', [S.boqId]);
    const r = await api('/indents/evaluate', { method: 'POST', body: {
      boqId: S.boqId, lines: [{ boqLineId: S.raLine, qty: 1 }] } });
    assert.equal(r.status, 409);
    assert.match(r.body.error.message, /hard stop/);
    assert.match(r.body.error.message, /RA, rate only/);
  });
});
