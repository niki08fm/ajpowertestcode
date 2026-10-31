'use strict';
/**
 * The site store keeper (design/prototype: the KEEPER role). A Site login
 * that only keeps a site's store is told so (keeperOnly), receives, issues,
 * takes back and sends to another site — but raises no PRN and claims no
 * expense. A Site login that also runs a site keeps the full Site role.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
// logins on, through the front door, as items_access.test.js does: the rules only run then
process.env.AUTH = 'on';

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { setup } = require('../src/db/setup');
const env = require('../src/config/env');

let server; let base; let live = false;
const T = {}; const U = {}; let siteId;
const KPASS = 'keeper-pass-123';
const call = (token) => (p, opts = {}) => fetch(base + p, {
  ...opts,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const login = async (email, password = env.trialPassword) => {
  const r = await call(null)('/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, `${email} signs in: ${JSON.stringify(r.body)}`);
  return r.body.token;
};

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run against "${env.db.database}"`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  T.mgmt = await login('management1@ajpower.test');
  T.plan = await login('planning@ajpower.test');
  T.site = await login('site1@ajpower.test');
  const [[site1]] = await pool.query(`SELECT id FROM users WHERE email = 'site1@ajpower.test'`);
  const [[gm]] = await pool.query(`SELECT id FROM users WHERE department = 'General Manager' AND is_active = 1 ORDER BY id LIMIT 1`);
  const s = await call(T.plan)('/sites', { method: 'POST', body: { name: `Keeper Test Site ${Date.now()}`, branchId: 1, clientId: 1, headUserId: site1.id, keeperUserId: site1.id, gmUserId: gm.id } });
  siteId = s.body?.id;
  const email = `keeper${Date.now()}@ajpower.test`;
  const k = await call(T.mgmt)('/admin/users', { method: 'POST', body: { name: 'Sunil Yadav', email, department: 'Site', password: KPASS } });
  U.keeper = k.body?.id;
  await call(T.mgmt)(`/admin/users/${U.keeper}/sites`, { method: 'PUT', body: { sites: [{ siteId, as: 'KEEPER' }] } });
  T.keeper = await login(email, KPASS);
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('site store keeper', () => {
  test('a login that only keeps a store is told it is a keeper', async (t) => {
    if (!live) return t.skip('no database');
    assert.ok(siteId && U.keeper, 'set up');
    const me = await call(T.keeper)('/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.access.keeperOnly, true);
    assert.ok(me.body.access.keeperOf.includes(siteId));
    // the browser's write check refuses a PRN before the server is asked
    const prn = me.body.access.writes.find(([re]) => new RegExp(re).test('/indents'));
    assert.equal(prn[1], false);
  });

  test('a site head who also keeps its store keeps the full Site role', async (t) => {
    if (!live) return t.skip('no database');
    const me = await call(T.site)('/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.access.keeperOnly, false);
  });

  test('the keeper raises no PRN and claims no expense', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await call(T.keeper)('/indents', { method: 'POST', body: { siteId, indentDate: '2026-10-31', lines: [] } });
    assert.equal(prn.status, 403);
    assert.match(prn.body.error.message, /store keeper/);
    const ex = await call(T.keeper)('/expenses', { method: 'POST', body: { siteId, spentOn: '2026-10-31', amount: 100 } });
    assert.equal(ex.status, 403);
  });

  test('the keeper sees the site home, with recent slips', async (t) => {
    if (!live) return t.skip('no database');
    const h = await call(T.keeper)(`/sitedesk/home?siteId=${siteId}`);
    assert.equal(h.status, 200, JSON.stringify(h.body));
    assert.ok(Array.isArray(h.body.slips));
    assert.ok(Array.isArray(h.body.incoming));
  });
});
