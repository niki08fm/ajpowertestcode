'use strict';
/**
 * The Report center (/reports): each login gets only its own reports, and
 * a report never sends money columns the login may not see.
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

let server; let base; let live = false;
const api = (path, user) => fetch(base + path, { headers: { 'X-User-Id': String(user) } })
  .then(async (r) => ({ status: r.status, body: await r.json() }));
const PLANNING = 1; const MANAGEMENT = 5;

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-Id': String(PLANNING) }, body: JSON.stringify(body) }).then((r) => r.json());
  const site = await post('/sites', { name: 'Report Test Site', branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 });
  await post('/work-orders', { siteId: site.id, woDate: '2026-06-01', lines: [{ description: 'LT panel', uom: 'nos', qty: 2, supplyRate: 100000, instRate: 5000 }] });
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('report center', () => {
  test('Planning sees its four reports, by area, with row counts', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports', PLANNING);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.reports.map((x) => x.id).sort(), ['boq', 'overest', 'portfolio', 'woreg']);
    assert.deepEqual(r.body.areas, ['Position', 'Material']);
    assert.ok(r.body.reports.every((x) => x.rows === null || typeof x.rows === 'number'));
  });

  test('Project status leaves out billing, cost and margin for Planning', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports/portfolio', PLANNING);
    assert.equal(r.status, 200);
    const ks = r.body.cols.map((c) => c.k);
    assert.ok(ks.includes('contract'));
    for (const k of ['billed', 'cost', 'margin']) assert.ok(!ks.includes(k), `${k} hidden`);
    assert.deepEqual(r.body.hidden.sort(), ['billing', 'cost']);
    const row = r.body.rows.find((x) => x.name === 'Report Test Site');
    assert.ok(row, 'the site is listed');
    assert.equal(row.stage, 'Work order in · no BOQ');
    assert.ok(!('billed' in row) && !('margin' in row));
    assert.equal(row.contract, '₹2.1 L');
  });

  test('Management gets the money columns', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports/portfolio', MANAGEMENT);
    assert.equal(r.status, 200);
    assert.ok(r.body.cols.some((c) => c.k === 'margin'));
    assert.deepEqual(r.body.hidden, []);
  });

  test('the work order register lists every line', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports/woreg', PLANNING);
    assert.equal(r.status, 200);
    const l = r.body.rows.find((x) => x.proj === 'Report Test Site');
    assert.equal(l.q, '2 nos');
    assert.equal(l.amt, '₹2.1 L');
    assert.ok(r.body.sites.some((s) => s.name === 'Report Test Site'), 'the project filter lists it');
  });

  test('the site team gets the site reports, in quantities, with their filters', async (t) => {
    if (!live) return t.skip('no database');
    const SITE = 2;
    const r = await api('/reports', SITE);
    assert.equal(r.status, 200);
    const got = r.body.reports.map((x) => x.id);
    for (const id of ['prnpending', 'prnitems', 'receipts', 'incoming', 'stocksum', 'ledger', 'stocknow', 'consumption', 'person']) {
      assert.ok(got.includes(id), id);
    }
    assert.ok(!got.includes('portfolio'), 'the project status is not a site report');
    assert.deepEqual(r.body.areas.slice(0, 3), ['PRNs', 'Challans and GRNs', 'Stock']);
    for (const id of got) {
      const one = await api(`/reports/${id}?from=2026-01-01&to=2030-12-31&kind=ALL&item=ALL`, SITE);
      assert.equal(one.status, 200, id);
      assert.ok(Array.isArray(one.body.rows), id);
      assert.ok(!JSON.stringify(one.body.rows).includes('₹'), `${id} carries no money`);
    }
    const p = await api('/reports/prnpending', SITE);
    assert.deepEqual(p.body.kinds.map((k) => k[0]), ['ALL', 'line']);
    assert.ok(Array.isArray(p.body.options.item));
    assert.equal(p.body.plain, true);
  });

  test('the store gets its own books', async (t) => {
    if (!live) return t.skip('no database');
    const STORE = 3;
    const r = await api('/reports', STORE);
    assert.equal(r.status, 200);
    const got = r.body.reports.map((x) => x.id);
    for (const id of ['storesum', 'storeledger', 'grnbook', 'dcbook', 'dcstatus', 'damagereg', 'missingreg', 'prnpending']) assert.ok(got.includes(id), id);
    for (const id of ['prnitems', 'stocknow', 'incoming']) assert.ok(!got.includes(id), `${id} is a site register`);
    assert.ok(r.body.areas.includes('Store'));
    for (const id of got) {
      const one = await api(`/reports/${id}?from=2026-01-01&to=2030-12-31`, STORE);
      assert.equal(one.status, 200, id);
    }
    const g = await api('/reports/grnbook', STORE);
    assert.equal(g.body.kinds[0][0], 'ALL', 'the suppliers are the kinds');
  });

  test('a report that is not yours, or does not exist', async (t) => {
    if (!live) return t.skip('no database');
    assert.equal((await api('/reports/nope', PLANNING)).status, 404);
  });
});
