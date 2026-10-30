'use strict';
/**
 * The site page (/sites/:id/overview and /sites/:id/log): the stage, the
 * setting-up facts, money only for the logins that see contract values,
 * and the site's activity from the audit log.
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

let server; let base; let live = false; let siteId;
const get = (path, user) => fetch(base + path, { headers: { 'X-User-Id': String(user) } }).then(async (r) => ({ status: r.status, body: await r.json() }));
const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-Id': '1' }, body: JSON.stringify(body) }).then((r) => r.json());

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
  siteId = (await post('/sites', { name: 'Site Page Test', branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 })).id;
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('site page', () => {
  test('a new site has no work order and nothing to count', async (t) => {
    if (!live) return t.skip('no database');
    const r = await get(`/sites/${siteId}/overview`, 1);
    assert.equal(r.status, 200);
    assert.equal(r.body.stage, 'NOWO');
    assert.equal(r.body.boq, null);
    assert.deepEqual(r.body.counts, { prns: 0, amendments: 0, boqChanges: 0 });
  });

  test('with a work order: the contract value for Planning, none for the site', async (t) => {
    if (!live) return t.skip('no database');
    await post('/work-orders', { siteId, woDate: '2026-06-01', lines: [{ description: 'Cable', uom: 'm', qty: 100, supplyRate: 400, instRate: 50 }] });
    const p = await get(`/sites/${siteId}/overview`, 1);
    assert.equal(p.body.stage, 'NOBOQ');
    assert.equal(p.body.seesMoney, true);
    assert.equal(p.body.money.contract, 45000);
    const s = await get(`/sites/${siteId}/overview`, 2);
    assert.equal(s.body.seesMoney, false);
    assert.equal(s.body.money.contract, null);
  });

  test('the activity log has the site and its work order', async (t) => {
    if (!live) return t.skip('no database');
    const r = await get(`/sites/${siteId}/log`, 1);
    assert.equal(r.status, 200);
    assert.ok(r.body.length >= 2);
    assert.ok(r.body.every((l) => ['Site', 'BOQ', 'PRN', 'Delivery', 'Expense', 'Transfer', 'Billing'].includes(l.area)));
  });

  test('no such site', async (t) => {
    if (!live) return t.skip('no database');
    assert.equal((await get('/sites/999999/overview', 1)).status, 404);
  });
});
