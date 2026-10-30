'use strict';
/**
 * Makes in order of preference: Planning picks several makes for a BOQ
 * item and they are numbered Preference 1, 2 … in the order picked. A PRN
 * takes Preference 1 unless the site picks another make from the list;
 * a make outside the list is refused.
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
const as = (userId) => (path, opts = {}) => fetch(base + path, {
  ...opts,
  headers: { 'Content-Type': 'application/json', 'X-User-Id': String(userId), ...(opts.headers || {}) },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then(async (r) => ({ status: r.status, body: await r.json() }));
const RAVI = 2; const IMRAN = 3; const ANIL = 5;
const today = () => new Date().toISOString().slice(0, 10);
const S = {};

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('makes in order of preference', () => {
  test('Planning picks two makes; the BOQ keeps their order', async (t) => {
    if (!live) return t.skip('no database');
    const api = as(ANIL);
    // an item with at least three approved makes
    const [row] = (await pool.query(
      `SELECT im.item_id, GROUP_CONCAT(im.make_id ORDER BY im.make_id) AS ms FROM item_makes im
         GROUP BY im.item_id HAVING COUNT(*) >= 3 LIMIT 1`))[0];
    if (!row) return t.skip('no item with three makes in the seed');
    const ms = row.ms.split(',').map(Number);
    S.item = row.item_id; [S.m1, S.m2, S.m3] = ms;
    const s = (await api('/sites', { method: 'POST', body: { name: 'Make Pref Site', branchId: 1, clientId: 1, headUserId: RAVI, keeperUserId: IMRAN, gmUserId: ANIL } })).body;
    S.site = s.id;
    const wo = (await api('/work-orders', { method: 'POST', body: { siteId: s.id, woDate: today(), lines: [{ description: 'Cabling', uom: "No's", qty: 50, supplyRate: 100 }] } })).body;
    const prep = (await api('/boq/prepare', { method: 'POST', body: { workOrderId: wo.id } })).body;
    S.boq = prep.boqId;
    const sheet = (await api(`/boq/${prep.boqId}`)).body;
    const put = await api(`/boq/${prep.boqId}/wo-line/${sheet.woLines[0].wo_line_id}`, { method: 'PUT', body: {
      estQty: 50, items: [{ itemId: S.item, itemQty: 1, makeIds: [S.m2, S.m1] }] } });
    assert.equal(put.status, 200);
    const again = (await api(`/boq/${prep.boqId}`)).body;
    const it = again.woLines[0].items[0];
    assert.deepEqual(it.makes.map((m) => [m.id, m.pref]), [[S.m2, 1], [S.m1, 2]]);
    assert.equal(Number(it.make_id), S.m2, 'the single make is Preference 1');
  });

  test('a PRN takes Preference 1 unless another listed make is picked', async (t) => {
    if (!live || !S.boq) return t.skip('no database');
    const api = as(ANIL);
    await api(`/boq/${S.boq}/submit`, { method: 'POST', body: {} });
    await signOff(api, `/boq/${S.boq}/decide`, {}, ANIL);
    const line = (await api(`/indents/boq/${S.boq}/lines`)).body[0];
    const a = await api('/indents', { method: 'POST', body: { siteId: S.site, indentDate: today(), lines: [{ boqLineId: line.boq_line_id, qty: 5 }] } });
    assert.equal(a.status, 201);
    const prnA = (await api(`/indents/${a.body.id}`)).body;
    assert.equal(Number(prnA.lines[0].make_id), S.m2);
    const b = await api('/indents', { method: 'POST', body: { siteId: S.site, indentDate: today(), lines: [{ boqLineId: line.boq_line_id, qty: 5, makeId: S.m1 }] } });
    assert.equal(b.status, 201);
    const c = await api('/indents', { method: 'POST', body: { siteId: S.site, indentDate: today(), lines: [{ boqLineId: line.boq_line_id, qty: 5, makeId: S.m3 }] } });
    assert.equal(c.status, 400, 'a make outside the BOQ list is refused');
  });
});
