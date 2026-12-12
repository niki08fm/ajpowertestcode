'use strict';
/**
 * Makes in order of preference: Planning picks several makes for a BOQ
 * item and they are numbered Preference 1, 2 … in the order picked.
 *
 * A PRN line for an item that comes in two or more makes — the BOQ's, or
 * when the BOQ lists none, the item master's — is refused without a make:
 * the site must choose, and nothing is chosen for it. One make is that
 * make; an item with no makes is ordered without one.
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
  // the suites' items carry no master makes (tests/reset.js); these do
  const [its] = await pool.query(`SELECT id FROM items ORDER BY id LIMIT 3`);
  const [mks] = await pool.query(`SELECT id FROM makes WHERE name REGEXP '[[:alpha:]]' ORDER BY id LIMIT 3`);
  [S.item, S.one, S.none] = its.map((r) => r.id);
  [S.m1, S.m2, S.m3] = mks.map((r) => r.id);
  await pool.query(`INSERT INTO item_makes (item_id, make_id) VALUES ?`,
    [[[S.item, S.m1], [S.item, S.m2], [S.item, S.m3], [S.one, S.m3]]]);
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('makes in order of preference', () => {
  test('Planning picks two makes; the BOQ keeps their order', async (t) => {
    if (!live) return t.skip('no database');
    const api = as(ANIL);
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

  test('two makes on the BOQ: the PRN must choose one of them', async (t) => {
    if (!live || !S.boq) return t.skip('no database');
    const api = as(ANIL);
    await api(`/boq/${S.boq}/submit`, { method: 'POST', body: {} });
    await signOff(api, `/boq/${S.boq}/decide`, {}, ANIL);
    const sheet = (await api(`/indents/boq/${S.boq}/sheet`)).body;
    const it = sheet.woLines[0].items[0];
    assert.equal(it.makes_from, 'BOQ');
    assert.deepEqual(it.makes.map((m) => m.id), [S.m2, S.m1], 'the BOQ\'s makes only, in its order');
    const raise = (extra) => api('/indents', { method: 'POST', body: { siteId: S.site, indentDate: today(), lines: [{ boqLineId: it.boq_line_id, qty: 5, ...extra }] } });
    const none = await raise({});
    assert.equal(none.status, 400, 'no make chosen is refused — Preference 1 is not taken for the site');
    assert.match(none.body.error.message, /Choose a make/);
    const check = await api('/indents/evaluate', { method: 'POST', body: { boqId: S.boq, lines: [{ boqLineId: it.boq_line_id, qty: 5 }] } });
    assert.equal(check.status, 400, 'the check says so too');
    const b = await raise({ makeId: S.m1 });
    assert.equal(b.status, 201);
    assert.equal(Number((await api(`/indents/${b.body.id}`)).body.lines[0].make_id), S.m1);
    const c = await raise({ makeId: S.m3 });
    assert.equal(c.status, 400, 'a make outside the BOQ list is refused, even one the item master has');
  });

  test('no makes on the BOQ: the item master decides', async (t) => {
    if (!live) return t.skip('no database');
    const api = as(ANIL);
    const s = (await api('/sites', { method: 'POST', body: { name: 'Master Makes Site', branchId: 1, clientId: 1, headUserId: RAVI, keeperUserId: IMRAN, gmUserId: ANIL } })).body;
    const wo = (await api('/work-orders', { method: 'POST', body: { siteId: s.id, woDate: today(), lines: [{ description: 'Cabling', uom: "No's", qty: 50, supplyRate: 100 }] } })).body;
    const prep = (await api('/boq/prepare', { method: 'POST', body: { workOrderId: wo.id } })).body;
    const sheet0 = (await api(`/boq/${prep.boqId}`)).body;
    const put = await api(`/boq/${prep.boqId}/wo-line/${sheet0.woLines[0].wo_line_id}`, { method: 'PUT', body: {
      estQty: 50, items: [{ itemId: S.item, itemQty: 1, makeIds: [] }, { itemId: S.one, itemQty: 1, makeIds: [] }, { itemId: S.none, itemQty: 1, makeIds: [] }] } });
    assert.equal(put.status, 200);
    await api(`/boq/${prep.boqId}/submit`, { method: 'POST', body: {} });
    await signOff(api, `/boq/${prep.boqId}/decide`, {}, ANIL);
    const items = (await api(`/indents/boq/${prep.boqId}/sheet`)).body.woLines[0].items;
    const by = Object.fromEntries(items.map((i) => [i.item_id, i]));
    assert.deepEqual(by[S.item].makes.map((m) => m.id).sort(), [S.m1, S.m2, S.m3].sort());
    assert.equal(by[S.item].makes_from, 'MASTER');
    assert.deepEqual(by[S.one].makes.map((m) => m.id), [S.m3]);
    assert.equal(by[S.none].makes.length, 0);
    const raise = (lines) => api('/indents', { method: 'POST', body: { siteId: s.id, indentDate: today(), lines } });
    const r1 = await raise([{ boqLineId: by[S.item].boq_line_id, qty: 2 }]);
    assert.equal(r1.status, 400, 'three makes in the master: the site must choose');
    const r2 = await raise([
      { boqLineId: by[S.item].boq_line_id, qty: 2, makeId: S.m3 },
      { boqLineId: by[S.one].boq_line_id, qty: 2 },
      { boqLineId: by[S.none].boq_line_id, qty: 2 },
    ]);
    assert.equal(r2.status, 201);
    const lines = (await api(`/indents/${r2.body.id}`)).body.lines;
    const mk = Object.fromEntries(lines.map((l) => [l.item_id, l.make_id == null ? null : Number(l.make_id)]));
    assert.deepEqual(mk, { [S.item]: S.m3, [S.one]: S.m3, [S.none]: null }, 'one make is that make; no makes is no make');
    const r3 = await raise([{ boqLineId: by[S.none].boq_line_id, qty: 2, makeId: S.m1 }]);
    assert.equal(r3.status, 400, 'an item with no makes cannot be given one');
  });
});
