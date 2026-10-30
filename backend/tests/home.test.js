'use strict';
/**
 * Management's Home (/desk/mgmt): projects with stage and health, money
 * by month, left to bill and every open document by type — for the
 * people who oversee, and nobody else.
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
const api = (path, user = 5) => fetch(base + path, { headers: { 'X-User-Id': String(user) } })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('management home', () => {
  test('answers Management with projects, money and open documents', async (t) => {
    if (!live) return t.skip('no database');
    const site = await fetch(`${base}/sites`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Home Test Site', branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 }) });
    assert.equal(site.status, 201);
    const r = await api('/desk/mgmt');
    assert.equal(r.status, 200);
    const p = r.body.projects.find((x) => x.name === 'Home Test Site');
    assert.ok(p, 'the new site is listed');
    assert.equal(p.stage, 'NOWO');
    assert.equal(p.health, 'setup');
    assert.equal(r.body.monthly.length, 6);
    assert.deepEqual(r.body.pending.map((x) => x.type), ['PRN', 'CMP', 'PO', 'DC', 'BILL', 'EXP', 'TR']);
    assert.equal(typeof r.body.leftToBill, 'number');
    assert.ok(r.body.ytd && 'margin' in r.body.ytd);
  });

  test('a Planning login does not get it', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/desk/mgmt', 1);
    assert.equal(r.status, 403);
  });
});
