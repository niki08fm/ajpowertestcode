'use strict';
/**
 * Who adds to the item master: Store, and Planning too — Planning meets
 * the gaps first, preparing a BOQ. Changing an existing item stays with
 * the store, and nobody else adds.
 *
 * Logins on, through the front door, as auth.test.js does.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
process.env.AUTH = 'on';

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { setup } = require('../src/db/setup');
const env = require('../src/config/env');

let server; let base; let live = false;
const call = (path, { token, ...opts } = {}) =>
  fetch(base + path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

const login = async (email) => {
  const r = await call('/auth/login', { method: 'POST', body: { email, password: env.trialPassword } });
  assert.equal(r.status, 200, `${email} signs in`);
  return r.body.token;
};

before(async () => {
  if (!/_test$/.test(env.db.database)) {
    throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  }
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  if (live) await pool.query(`DELETE FROM items WHERE name LIKE 'ACCESS TEST ITEM %'`).catch(() => {});
  if (server) server.close();
  await pool.end();
});

describe('item master: who adds', () => {
  const T = {}; const S = {};
  const body = (name) => ({ name, categoryId: S.cat, uomId: S.uom, makes: [] });

  test('the logins sign in', async (t) => {
    if (!live) return t.skip('no database');
    T.planning = await login('planning@ajpower.test');
    T.store = await login('store@ajpower.test');
    T.site = await login('site1@ajpower.test');
    S.cat = (await call('/masters/categories', { token: T.planning })).body[0].id;
    S.uom = (await call('/masters/uoms', { token: T.planning })).body[0].id;
  });

  test('Planning adds an item, and the trail says Planning did', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call('/items', { method: 'POST', token: T.planning, body: body(`ACCESS TEST ITEM P ${Date.now()}`) });
    assert.equal(r.status, 201);
    assert.ok(r.body.code);
    S.itemId = r.body.id;
    const [[row]] = await pool.query(
      `SELECT action FROM audit_log WHERE entity = 'ITEM' AND entity_id = ? ORDER BY id DESC LIMIT 1`, [S.itemId]);
    assert.equal(row.action, 'Added by Planning');
  });

  test('Store still adds one', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call('/items', { method: 'POST', token: T.store, body: body(`ACCESS TEST ITEM S ${Date.now()}`) });
    assert.equal(r.status, 201);
  });

  test('a site login does not add', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call('/items', { method: 'POST', token: T.site, body: body(`ACCESS TEST ITEM X ${Date.now()}`) });
    assert.equal(r.status, 403);
  });

  test('changing an existing item stays with the store', async (t) => {
    if (!live) return t.skip('no database');
    const p = await call(`/items/${S.itemId}`, { method: 'PATCH', token: T.planning, body: { hsn: '8536' } });
    assert.equal(p.status, 403);
    const s = await call(`/items/${S.itemId}`, { method: 'PATCH', token: T.store, body: { hsn: '8536' } });
    assert.equal(s.status, 200);
  });
});
