'use strict';
/**
 * The consumables PRN (CPRN, migration 053): raised off the BOQ, one
 * approval, then Procurement, the store and the site as any PRN.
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
const as = (id) => (path, opts = {}) => fetch(base + path, { ...opts,
  headers: { 'Content-Type': 'application/json', 'X-User-Id': String(id) },
  body: opts.body ? JSON.stringify(opts.body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json() }));
const post = (id, path, body = {}) => as(id)(path, { method: 'POST', body });
const today = () => new Date().toISOString().slice(0, 10);
const U = {}; const S = {}; const I = {};

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
  const [us] = await pool.query(`SELECT id, department FROM users WHERE is_active = 1 ORDER BY id`);
  const of = (d) => us.find((u) => u.department === d).id;
  Object.assign(U, { site: of('Site'), pm: of('Project Manager'), gm: of('General Manager'), mgmt: of('Management'), store: of('Store'), buyer: of('Procurement') });
  const id = async (code) => (await pool.query(`SELECT id FROM items WHERE code = ?`, [code]))[0][0].id;
  Object.assign(I, { tape: await id('CNS-0204'), tie: await id('CNS-0090'), saddle: await id('CDT-0077') });
  [[{ id: I.bill }]] = await pool.query(`SELECT id FROM items WHERE item_type = 'BILLABLE' ORDER BY id LIMIT 1`);
  const mk = async (name, pmUserId) => {
    const r = await post(U.gm, '/sites', { name, branchId: 1, clientId: 1, headUserId: U.site, keeperUserId: U.site, gmUserId: U.gm, ...(pmUserId ? { pmUserId } : {}) });
    assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.id;
  };
  S.pm = await mk('Consumables with PM', U.pm);
  S.noPm = await mk('Consumables no PM');
  const st = await post(U.gm, '/sites/stores', { name: 'Consumables Store', branchId: 1, keeperUserId: U.store });
  S.store = st.body.id;
  await pool.query('UPDATE sites SET is_central = 1 WHERE id = ?', [S.store]);
});
after(async () => { if (server) server.close(); await pool.end(); });

const raise = (who, siteId, lines, send = true) => post(who, '/indents', { kind: 'CONSUMABLE', siteId, indentDate: today(), neededBy: today(), lines, send });

describe('consumables PRN', () => {
  test('needs no BOQ, has its own number, and carries no BOQ line', async (t) => {
    if (!live) return t.skip('no database');
    const r = await raise(U.site, S.pm, [{ itemId: I.tape, qty: 20 }, { itemId: I.tie, qty: 5 }]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.docNo, /^CPRN\/\d\d-\d\d\/0001$/);
    S.prn = r.body.id;
    const d = (await as(U.site)(`/indents/${S.prn}`)).body;
    assert.equal(d.kind, 'CONSUMABLE'); assert.equal(d.boqId, null);
    assert.deepEqual(d.lines.map((l) => [l.item_code, Number(l.qty), l.uom, l.make_name]), [['CNS-0204', 20, "No's", 'GENERAL'], ['CNS-0090', 5, 'Pkts', 'GENERAL']]);
    const row = (await as(U.site)(`/sitedesk/prns?siteId=${S.pm}`)).body.find((x) => x.id === S.prn);
    assert.equal(row.kind, 'CONSUMABLE');
    assert.ok((await as(U.site)(`/indents?siteId=${S.pm}`)).body.indents.some((x) => x.id === S.prn && x.waiting_on === 'PM'));
  });

  test('a billable item, a repeat, no item and a BOQ PRN without a BOQ are refused', async (t) => {
    if (!live) return t.skip('no database');
    assert.equal((await raise(U.site, S.pm, [{ itemId: I.bill, qty: 1 }])).status, 400);
    assert.equal((await raise(U.site, S.pm, [{ itemId: I.tape, qty: 1 }, { itemId: I.tape, qty: 2 }])).status, 400);
    assert.equal((await raise(U.site, S.pm, [{ qty: 1 }])).status, 400);
    assert.equal((await raise(U.site, S.pm, [{ itemId: I.tape, qty: 0 }])).status, 400);
    assert.equal((await post(U.site, '/indents', { siteId: S.pm, indentDate: today(), lines: [{ itemId: I.tape, qty: 1 }] })).status, 404);
  });

  test('an item with two makes asks which', async (t) => {
    if (!live) return t.skip('no database');
    const [mk] = await pool.query(`SELECT id, name FROM makes WHERE name <> 'GENERAL' ORDER BY id LIMIT 2`);
    for (const m of mk) await pool.query('INSERT INTO item_makes (item_id, make_id) VALUES (?, ?)', [I.tie, m.id]);
    assert.equal((await raise(U.site, S.pm, [{ itemId: I.tie, qty: 1 }], false)).status, 400);
    const ok = await raise(U.site, S.pm, [{ itemId: I.tie, qty: 1, makeId: mk[1].id }], false);
    assert.equal(ok.status, 201);
    assert.equal((await as(U.site)(`/indents/${ok.body.id}`)).body.lines[0].make_name, mk[1].name);
    assert.equal((await as(U.site)(`/indents/${ok.body.id}`, { method: 'DELETE' })).status, 200);
    await pool.query('DELETE FROM item_makes WHERE item_id = ?', [I.tie]);
  });

  test('the project manager signs it first, and may correct it; then Management', async (t) => {
    if (!live) return t.skip('no database');
    assert.equal((await post(U.gm, `/indents/${S.prn}/decide`, { action: 'APPROVED' })).status, 409);
    const inbox = (await as(U.pm)('/approvals')).body;
    assert.ok(JSON.stringify(inbox).includes('consumables'));
    assert.equal((await as(U.pm)(`/approvals/sheet/PRN/${S.prn}`)).status, 200);
    const e = await as(U.pm)(`/indents/${S.prn}`, { method: 'PUT', body: { lines: [{ itemId: I.tape, qty: 12 }, { itemId: I.tie, qty: 5 }] } });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    assert.equal((await post(U.pm, `/indents/${S.prn}/decide`, { action: 'APPROVED' })).body.status, 'SUBMITTED');
    const a = await post(U.mgmt, `/indents/${S.prn}/decide`, { action: 'APPROVED' });
    assert.equal(a.body.status, 'APPROVED', JSON.stringify(a.body));
    const d = (await as(U.site)(`/indents/${S.prn}`)).body;
    assert.match(d.events.find((x) => x.action === 'EDITED').note, /CNS-0204 20 → 12/);
    assert.equal(d.flow.length, 2);
  });

  test('raised by the project manager, or with none on the site: the GM first, never themselves', async (t) => {
    if (!live) return t.skip('no database');
    for (const [who, site] of [[U.pm, S.pm], [U.site, S.noPm]]) {
      const r = await raise(who, site, [{ itemId: I.tape, qty: 1 }]);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      const ap = (await as(U.gm)(`/indents/${r.body.id}`)).body.approval;
      assert.equal(ap.waitingOn, 'GM'); assert.deepEqual(ap.steps.map((x) => x.role), ['General Manager', 'Management']);
      assert.equal((await post(U.pm, `/indents/${r.body.id}/decide`, { action: 'APPROVED' })).status >= 400, true);
      const back = await post(U.gm, `/indents/${r.body.id}/decide`, { action: 'RETURNED', note: 'Too many' });
      assert.equal(back.body.status, 'RETURNED');
      assert.equal((await as(who)(`/indents/${r.body.id}`, { method: 'PUT', body: { lines: [{ itemId: I.tape, qty: 2 }] } })).status, 200);
      assert.equal((await post(who, `/indents/${r.body.id}/submit`)).status, 200);
      assert.equal((await post(U.gm, `/indents/${r.body.id}/decide`, { action: 'APPROVED' })).body.status, 'SUBMITTED');
      assert.equal((await post(U.mgmt, `/indents/${r.body.id}/decide`, { action: 'APPROVED' })).body.status, 'APPROVED');
    }
  });

  test('Procurement sends it from the store, the site receives it', async (t) => {
    if (!live) return t.skip('no database');
    await pool.query(`INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_no, moved_on) VALUES (?, ?, 50, 10, 'GRN', 'SEED', ?)`, [S.store, I.tape, today()]);
    const dec = await post(U.buyer, `/procure/prns/${S.prn}/decide`, { lines: [{ itemId: I.tape, store: 12 }, { itemId: I.tie, buy: 5 }] });
    assert.equal(dec.status, 200, JSON.stringify(dec.body));
    const dc = await post(U.store, '/challans', { fromSiteId: S.store, toSiteId: S.pm, dcDate: today(), lines: [{ indentId: S.prn, itemId: I.tape, qty: 12 }], dispatch: true });
    assert.equal(dc.status, 201, JSON.stringify(dc.body));
    const full = (await as(U.site)(`/challans/${dc.body.id}`)).body;
    const ack = await post(U.site, `/challans/${dc.body.id}/acknowledge`, { ackDate: today(), lines: full.lines.map((l) => ({ dcLineId: l.dc_line_id, qty: 12 })) });
    assert.ok(ack.status < 300, JSON.stringify(ack.body));
    const f = (await as(U.site)(`/indents/${S.prn}`)).body.flow.find((x) => x.item_id === I.tape);
    assert.equal(Number(f.at_site_qty), 12);
  });

  test('the picker shows what is at site and on order, and refuses what is on the BOQ', async (t) => {
    if (!live) return t.skip('no database');
    const often = (await as(U.site)(`/indents/consumables?siteId=${S.pm}`)).body;
    assert.ok(often.length >= 2);
    const tape = (await as(U.site)(`/indents/consumables?siteId=${S.pm}&q=insul%20black`)).body[0];
    assert.equal(tape.code, 'CNS-0204'); assert.equal(tape.atSite, 12); assert.equal(tape.onOrder, 2); assert.equal(tape.makes[0].name, 'GENERAL');
    assert.equal((await as(U.site)(`/indents/consumables?siteId=${S.pm}&ids=${I.tie}`)).body[0].onOrder, 5);
    // a BOQ that carries a consumable: that item is billable here
    const wo = (await post(U.gm, '/work-orders', { siteId: S.noPm, woDate: today(), lines: [{ description: 'Saddles', uom: "No's", qty: 10, supplyRate: 5 }] })).body;
    const b = (await post(U.gm, '/boq/prepare', { workOrderId: wo.id })).body.boqId;
    const sheet = (await as(U.gm)(`/boq/${b}`)).body;
    await as(U.gm)(`/boq/${b}/wo-line/${sheet.woLines[0].wo_line_id}`, { method: 'PUT', body: { estQty: 10, items: [{ itemId: I.saddle, itemQty: 1 }] } });
    await post(U.gm, `/boq/${b}/submit`);
    assert.equal((await as(U.site)(`/indents/consumables?siteId=${S.noPm}&q=25mm%20base%20saddle`)).body[0].onBoq, true);
    assert.equal((await raise(U.site, S.noPm, [{ itemId: I.saddle, qty: 1 }])).status, 400);
    // and nothing on a CPRN reached the BOQ
    assert.equal(Number((await as(U.site)(`/indents/boq/${b}/lines`)).body[0].committed_qty), 0);
  });
});
