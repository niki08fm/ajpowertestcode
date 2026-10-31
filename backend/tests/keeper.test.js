'use strict';
/**
 * The site store keeper (design/prototype: the KEEPER role). A Site login
 * that only keeps a site's store is told so (keeperOnly), receives, issues,
 * takes back and sends to another site — but raises no PRN and claims no
 * expense. A Site login that also runs a site keeps the full Site role.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
process.env.AUTH = 'off';

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { setup } = require('../src/db/setup');
const env = require('../src/config/env');

let server; let base; let live = false;
const U = {}; let siteId;
const call = (userId) => (p, opts = {}) => fetch(base + p, {
  ...opts,
  headers: { 'Content-Type': 'application/json', 'X-User-Id': String(userId) },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run against "${env.db.database}"`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  const [users] = await pool.query(`SELECT id, department FROM users WHERE is_active = 1 ORDER BY id`);
  const of = (d) => users.filter((u) => u.department === d).map((u) => u.id);
  [U.mgmt] = of('Management'); [U.plan] = of('Planning'); [U.site] = of('Site'); [U.gm] = of('General Manager');
  const s = await call(U.plan)('/sites', { method: 'POST', body: { name: `Keeper Test Site ${Date.now()}`, branchId: 1, clientId: 1, headUserId: U.site, keeperUserId: U.site, gmUserId: U.gm } });
  siteId = s.body?.id;
  const email = `keeper${Date.now()}@ajpower.test`;
  const k = await call(U.mgmt)('/admin/users', { method: 'POST', body: { name: 'Sunil Yadav', email, department: 'Site', password: 'trial-pass-123' } });
  U.keeper = k.body?.id;
  await call(U.mgmt)(`/admin/users/${U.keeper}/sites`, { method: 'PUT', body: { sites: [{ siteId, as: 'KEEPER' }] } });
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('site store keeper', () => {
  test('a login that only keeps a store is told it is a keeper', async (t) => {
    if (!live) return t.skip('no database');
    assert.ok(siteId && U.keeper, 'set up');
    const me = await call(U.keeper)('/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.access.keeperOnly, true);
    assert.ok(me.body.access.keeperOf.includes(siteId));
    // the browser's write check refuses a PRN before the server is asked
    const prn = me.body.access.writes.find(([re]) => new RegExp(re).test('/indents'));
    assert.equal(prn[1], false);
  });

  test('a site head who also keeps its store keeps the full Site role', async (t) => {
    if (!live) return t.skip('no database');
    const me = await call(U.site)('/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.access.keeperOnly, false);
  });

  test('the keeper raises no PRN and claims no expense', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await call(U.keeper)('/indents', { method: 'POST', body: { siteId, indentDate: '2026-10-31', lines: [] } });
    assert.equal(prn.status, 403);
    assert.match(prn.body.error.message, /store keeper/);
    const ex = await call(U.keeper)('/expenses', { method: 'POST', body: { siteId, spentOn: '2026-10-31', amount: 100 } });
    assert.equal(ex.status, 403);
  });

  test('the keeper sees the site home, with recent slips', async (t) => {
    if (!live) return t.skip('no database');
    const h = await call(U.keeper)(`/sitedesk/home?siteId=${siteId}`);
    assert.equal(h.status, 200, JSON.stringify(h.body));
    assert.ok(Array.isArray(h.body.slips));
    assert.ok(Array.isArray(h.body.incoming));
  });
});
