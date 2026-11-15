'use strict';
/**
 * What Management, the GM and Billing read (/mgmt, /billdesk, and the
 * overseers' view of /approvals): every endpoint answers, in the shape
 * the screens draw, and a role that does not oversee is kept out.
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
const U = {};
const call = (userId) => (p, opts = {}) => fetch(base + p, {
  ...opts,
  headers: { 'Content-Type': 'application/json', 'X-User-Id': String(userId) },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then(async (r) => ({ status: r.status, body: await r.json() }));

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run against "${env.db.database}"`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  const [users] = await pool.query(`SELECT id, department FROM users WHERE is_active = 1 ORDER BY id`);
  const of = (d) => users.filter((u) => u.department === d).map((u) => u.id);
  [U.mgmt] = of('Management');
  [U.gm] = of('General Manager');
  [U.bill] = of('Billing');
  [U.site] = of('Site');
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('management', () => {
  test('the months run from April to this month', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.mgmt)('/mgmt/months');
    assert.equal(r.status, 200);
    assert.ok(r.body.months.length >= 1);
    assert.equal(r.body.months[r.body.months.length - 1].key, r.body.now);
  });

  test('financials: one month, the month before, the year and every month', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.mgmt)('/mgmt/fin');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    for (const k of ['cur', 'ytd', 'all']) {
      const x = r.body[k].total;
      assert.equal(Math.round((x.billed - x.material - x.expenses) * 100), Math.round(x.margin * 100), `${k}: margin is billed less cost`);
    }
    const m = await call(U.mgmt)(`/mgmt/money?from=${r.body.months[0].key}&to=${r.body.now}`);
    assert.equal(m.status, 200);
    assert.ok(Array.isArray(m.body.projects));
  });

  test('the tracker, material, projects and departments answer', async (t) => {
    if (!live) return t.skip('no database');
    const tr = await call(U.mgmt)('/mgmt/tracker');
    assert.equal(tr.status, 200, JSON.stringify(tr.body));
    assert.ok(Array.isArray(tr.body.rows));
    for (const row of tr.body.rows) assert.ok(row.type && row.id && 'open' in row);
    const mt = await call(U.mgmt)('/mgmt/material');
    assert.equal(mt.status, 200, JSON.stringify(mt.body));
    assert.ok(mt.body.store, 'Management reads the central store too');
    const ps = await call(U.mgmt)('/mgmt/projects');
    assert.equal(ps.status, 200, JSON.stringify(ps.body));
    for (const p of ps.body.rows) assert.ok(p.health && p.stageLabel);
    if (ps.body.rows[0]) {
      const one = await call(U.mgmt)(`/mgmt/projects/${ps.body.rows[0].id}`);
      assert.equal(one.status, 200, JSON.stringify(one.body));
      assert.ok(Array.isArray(one.body.prns) && Array.isArray(one.body.coming));
    }
    const d = await call(U.mgmt)('/mgmt/depts');
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.deepEqual(d.body.cards.map((c) => c.k), ['PLAN', 'SITE', 'STORE', 'PROC', 'BILL']);
  });

  test('a GM reads the same views for their projects, and a site login is kept out', async (t) => {
    if (!live) return t.skip('no database');
    if (U.gm) {
      const g = await call(U.gm)('/mgmt/material');
      assert.equal(g.status, 200);
      assert.equal(g.body.store, null, 'a GM does not read the central store\'s books');
    }
    if (U.site) assert.equal((await call(U.site)('/mgmt/fin')).status, 403);
  });

  test('the document registers: four kinds, tabs with counts, rows that open', async (t) => {
    if (!live) return t.skip('no database');
    for (const kind of ['PRN', 'PO', 'GRN', 'DC']) {
      const r = await call(U.mgmt)(`/mgmt/documents?kind=${kind}`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.kind, kind);
      assert.deepEqual(r.body.kinds.map((x) => x.k), ['PRN', 'PO', 'GRN', 'DC']);
      assert.ok(r.body.tabs.length >= 2, `${kind} has tabs`);
      const tabs = new Set(r.body.tabs.map((x) => x.k));
      for (const x of r.body.tabs) assert.equal(x.n, r.body.rows.filter((row) => row.k === x.k).length, `${kind}/${x.k} count matches its rows`);
      for (const row of r.body.rows) {
        assert.ok(tabs.has(row.k), `${kind} row sits under a tab`);
        assert.ok(row.doc && /^\//.test(row.go), 'a row has a number and an address');
      }
    }
    assert.equal((await call(U.mgmt)('/mgmt/documents?kind=NOPE')).status, 400);
    if (U.site) assert.equal((await call(U.site)('/mgmt/documents?kind=GRN')).status, 403);
    if (U.gm) assert.equal((await call(U.gm)('/mgmt/documents?kind=DC')).status, 200);
  });

  test('everything waiting, with whose desk it is on', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.mgmt)('/approvals?all=1');
    assert.equal(r.status, 200);
    for (const row of r.body.rows) assert.ok(row.with && Array.isArray(row.with.who));
  });
});

describe('billing desk', () => {
  test('home, projects and bills answer', async (t) => {
    if (!live) return t.skip('no database');
    const who = U.bill || U.mgmt;
    const h = await call(who)('/billdesk/home');
    assert.equal(h.status, 200, JSON.stringify(h.body));
    assert.ok('leftToBill' in h.body && Array.isArray(h.body.open));
    const p = await call(who)('/billdesk/projects');
    assert.equal(p.status, 200, JSON.stringify(p.body));
    for (const x of p.body.rows) assert.ok(x.state && x.state.label);
    const b = await call(who)('/billdesk/bills');
    assert.equal(b.status, 200);
    const live1 = p.body.rows.find((x) => x.woNo);
    if (live1) {
      const s = await call(who)(`/billdesk/sheet/${live1.id}`);
      assert.equal(s.status, 200, JSON.stringify(s.body));
      for (const l of s.body.lines) assert.equal(Math.round((l.ind - l.till) * 1000), Math.round(l.left * 1000));
    }
  });
});
