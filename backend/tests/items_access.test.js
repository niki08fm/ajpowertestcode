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

  test('Planning and the store change an existing item; a site login does not', async (t) => {
    if (!live) return t.skip('no database');
    const p = await call(`/items/${S.itemId}`, { method: 'PATCH', token: T.planning, body: { hsn: '8536' } });
    assert.equal(p.status, 200);
    const x = await call(`/items/${S.itemId}`, { method: 'PATCH', token: T.site, body: { hsn: '8536' } });
    assert.equal(x.status, 403);
    const s = await call(`/items/${S.itemId}`, { method: 'PATCH', token: T.store, body: { hsn: '8536' } });
    assert.equal(s.status, 200);
  });
});

describe('item master: makes', () => {
  const T = {}; const S = {};
  const makesOf = async (id) => (await call(`/items/${id}`, { token: T.planning })).body.makes;

  test('an item to change', async (t) => {
    if (!live) return t.skip('no database');
    T.planning = await login('planning@ajpower.test');
    T.store = await login('store@ajpower.test');
    T.site = await login('site1@ajpower.test');
    const cat = (await call('/masters/categories', { token: T.planning })).body[0].id;
    const uom = (await call('/masters/uoms', { token: T.planning })).body[0].id;
    const r = await call('/items', { method: 'POST', token: T.planning, body: { name: `ACCESS TEST ITEM M ${Date.now()}`, categoryId: cat, uomId: uom, makes: [] } });
    assert.equal(r.status, 201);
    S.id = r.body.id;
    assert.deepEqual(await makesOf(S.id), ['GENERAL']);
  });

  test('Planning adds makes to an item, and a new make name is created once', async (t) => {
    if (!live) return t.skip('no database');
    const name = `Testmake ${Date.now()}`;
    const r = await call(`/items/${S.id}/makes`, { method: 'PUT', token: T.planning, body: { makes: ['GENERAL', name] } });
    assert.equal(r.status, 200);
    assert.deepEqual((await makesOf(S.id)).sort(), ['GENERAL', name].sort());
    assert.deepEqual(r.body.makes.sort(), ['GENERAL', name].sort(), 'the reply carries the new list');
    // typed again in other letters, it is the same make, not a second one
    const again = await call(`/items/${S.id}/makes`, { method: 'PUT', token: T.planning, body: { makes: [name.toUpperCase()] } });
    assert.equal(again.status, 200);
    const [[n]] = await pool.query(`SELECT COUNT(*) AS n FROM makes WHERE name = ?`, [name]);
    assert.equal(Number(n.n), 1);
    assert.deepEqual(await makesOf(S.id), [name], 'GENERAL taken off, the make kept in its first spelling');
    S.make = name;
  });

  test('the trail says what was added and what was taken off', async (t) => {
    if (!live) return t.skip('no database');
    const [[row]] = await pool.query(
      `SELECT action, detail FROM audit_log WHERE entity = 'ITEM' AND entity_id = ? ORDER BY id DESC LIMIT 1`, [S.id]);
    assert.equal(row.action, 'Makes changed');
    assert.match(row.detail, /removed GENERAL/);
  });

  test('a make written with other spaces or dots is the make already there', async (t) => {
    if (!live) return t.skip('no database');
    const base = `Spaced Make ${Date.now()}`;
    await call(`/items/${S.id}/makes`, { method: 'PUT', token: T.planning, body: { makes: [S.make, base] } });
    const r = await call(`/items/${S.id}/makes`, { method: 'PUT', token: T.planning, body: { makes: [S.make, base.replace(/ /g, '').toLowerCase() + '.'] } });
    assert.equal(r.status, 200);
    assert.ok(r.body.makes.includes(base), 'kept in its first spelling');
    const [[n]] = await pool.query(`SELECT COUNT(*) AS n FROM makes WHERE REGEXP_REPLACE(LOWER(name), '[^a-z0-9]', '') = ?`, [base.replace(/ /g, '').toLowerCase()]);
    assert.equal(Number(n.n), 1, 'no second make');
    await call(`/items/${S.id}/makes`, { method: 'PUT', token: T.planning, body: { makes: [S.make, 'GENERAL'] } });
  });

  test('taking every make off leaves the item GENERAL', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(`/items/${S.id}/makes`, { method: 'PUT', token: T.planning, body: { makes: [] } });
    assert.equal(r.status, 200);
    assert.deepEqual(await makesOf(S.id), ['GENERAL']);
  });

  test('the store changes makes too; a site login does not', async (t) => {
    if (!live) return t.skip('no database');
    const s = await call(`/items/${S.id}/makes`, { method: 'PUT', token: T.store, body: { makes: [S.make] } });
    assert.equal(s.status, 200);
    const x = await call(`/items/${S.id}/makes`, { method: 'PUT', token: T.site, body: { makes: ['GENERAL'] } });
    assert.equal(x.status, 403);
  });

  test('no such item is a 404', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call('/items/999999999/makes', { method: 'PUT', token: T.planning, body: { makes: ['GENERAL'] } });
    assert.equal(r.status, 404);
  });
});

describe('stores: Planning edits a store', () => {
  const T = {};
  test('name, location and store keeper change; other logins cannot', async (t) => {
    if (!live) return t.skip('no database');
    T.planning = await login('planning@ajpower.test');
    T.store = await login('store@ajpower.test');
    const list = (await call('/sites/stores/list', { token: T.planning })).body;
    const st = list[0];
    const was = st.location || '';
    const r = await call(`/sites/stores/${st.id}`, { method: 'PATCH', token: T.planning, body: { location: 'Test yard, gate 2' } });
    assert.equal(r.status, 200);
    const after = (await call('/sites/stores/list', { token: T.planning })).body.find((x) => x.id === st.id);
    assert.equal(after.location, 'Test yard, gate 2');
    const no = await call(`/sites/stores/${st.id}`, { method: 'PATCH', token: T.store, body: { location: 'x' } });
    assert.equal(no.status, 403);
    await call(`/sites/stores/${st.id}`, { method: 'PATCH', token: T.planning, body: { location: was } });
  });
});
