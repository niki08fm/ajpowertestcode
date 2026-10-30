'use strict';
/** The site's Home and PRN list (/sitedesk): shapes, and quantities only. */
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
const get = (path, user = 2) => fetch(base + path, { headers: { 'X-User-Id': String(user) } }).then(async (r) => ({ status: r.status, body: await r.json() }));
before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('site desk', () => {
  test('home answers with deliveries, open PRNs, sent back and drafts', async (t) => {
    if (!live) return t.skip('no database');
    const r = await get('/sitedesk/home');
    assert.equal(r.status, 200);
    for (const k of ['incoming', 'open', 'returned', 'drafts']) assert.ok(Array.isArray(r.body[k]), k);
  });
  test('the PRN list carries no money', async (t) => {
    if (!live) return t.skip('no database');
    const r = await get('/sitedesk/prns');
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body));
    assert.ok(!JSON.stringify(r.body).includes('₹'));
  });
});
