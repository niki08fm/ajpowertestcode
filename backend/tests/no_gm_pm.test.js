'use strict';
/**
 * A project with no GM, no project manager, or neither (migration 055):
 * whoever it does not have is skipped and the next level signs directly.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
process.env.AUTH = 'off';
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { resetTransactional } = require('./reset');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const env = require('../src/config/env');
const { setup } = require('../src/db/setup');

let server; let base; let live = false;
const U = {}; const S = {}; const I = {};
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const as = (id) => async (path, opts = {}) => {
  const res = await fetch(base + path, { ...opts, headers: { 'Content-Type': 'application/json', 'X-User-Id': String(id) },
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const post = (who, path, body = {}) => as(who)(path, { method: 'POST', body });

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
  const [us] = await pool.query('SELECT id, department FROM users WHERE is_active = 1 ORDER BY id');
  const of = (d) => us.find((u) => u.department === d).id;
  Object.assign(U, { site: of('Site'), pm: of('Project Manager'), gm: of('General Manager'), mgmt: of('Management'), plan: of('Planning'), acc: of('Accounts'), bill: of('Billing') });
  [[{ id: I.tape }]] = await pool.query(`SELECT id FROM items WHERE code = 'CNS-0204'`);
  [[{ id: I.box }]] = await pool.query(`SELECT i.id FROM items i LEFT JOIN item_makes m ON m.item_id = i.id WHERE i.item_type = 'BILLABLE' AND m.item_id IS NULL ORDER BY i.id LIMIT 1`);
  const mk = async (name, gmUserId, pmUserId) => {
    const r = await post(U.plan, '/sites', { name, branchId: 1, clientId: 1, headUserId: U.site, keeperUserId: U.site, gmUserId, pmUserId });
    assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.id;
  };
  S.none = await mk('Neither GM nor PM', null, null);
  S.pmOnly = await mk('Project manager only', null, U.pm);
  S.gmOnly = await mk('GM only', U.gm, null);
  S.both = await mk('Both of them', U.gm, U.pm);
});
after(async () => { if (server) server.close(); await pool.end(); });

const prn = async (siteId, who = U.site) => {
  const r = await post(who, '/indents', { kind: 'CONSUMABLE', siteId, indentDate: today(), lines: [{ itemId: I.tape, qty: 2 }], send: true });
  assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.id;
};
const claim = async (siteId) => {
  const r = await post(U.site, '/expenses', { siteId, categoryId: 1, spentOn: '2026-12-01', description: 'Cutting wheels', amount: 500, send: true,
    photos: [{ name: 'bill.png', type: 'image/png', src: 'data:image/png;base64,iVBORw0KGgo=' }] });
  assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.id;
};
const steps = async (id) => (await as(U.mgmt)(`/indents/${id}`)).body.approval.steps.map((s) => s.role);
const decide = (who, id) => post(who, `/indents/${id}/decide`, { action: 'APPROVED' });
const MG = 'Management'; const GM = 'General Manager'; const PM = 'Project Manager';

describe('a project with no GM or no project manager', () => {
  test('is saved with none; leaving the GM out altogether is refused', async (t) => {
    if (!live) return t.skip('no database');
    const s = (await as(U.plan)(`/sites/${S.none}`)).body;
    assert.equal(s.gm, null); assert.equal(s.pm, null);
    const r = await post(U.plan, '/sites', { name: 'GM forgotten', branchId: 1, clientId: 1, headUserId: U.site, keeperUserId: U.site });
    assert.equal(r.status, 400);
  });

  test('a PRN takes only the signatures the project has people for', async (t) => {
    if (!live) return t.skip('no database');
    assert.deepEqual(await steps(await prn(S.none)), [MG]);
    assert.deepEqual(await steps(await prn(S.pmOnly)), [PM, MG]);
    assert.deepEqual(await steps(await prn(S.gmOnly)), [GM, MG]);
    assert.deepEqual(await steps(await prn(S.both)), [PM, MG]);
    assert.deepEqual(await steps(await prn(S.pmOnly, U.pm)), [MG], 'raised by the project manager, with no GM');
  });

  test('with neither, Management signs once and it is approved', async (t) => {
    if (!live) return t.skip('no database');
    const id = await prn(S.none);
    const row = (await as(U.site)(`/indents?siteId=${S.none}`)).body.indents.find((x) => x.id === id);
    assert.equal(row.waiting_on, 'MANAGEMENT');
    assert.ok((await as(U.mgmt)('/approvals')).body.rows.some((x) => x.type === 'PRN' && x.id === id));
    assert.equal((await decide(U.gm, id)).status, 409);
    const r = await decide(U.mgmt, id);
    assert.equal(r.body.status, 'APPROVED', JSON.stringify(r.body));
  });

  test('a GM named while it waits does not take over Management\'s signature', async (t) => {
    if (!live) return t.skip('no database');
    const id = await prn(S.none);
    await as(U.plan)(`/sites/${S.none}`, { method: 'PATCH', body: { gmUserId: U.gm } });
    assert.equal((await decide(U.gm, id)).status, 409);
    assert.equal((await as(U.mgmt)(`/indents/${id}`)).body.approval.waitingOn, 'MANAGEMENT');
    assert.ok(!(await as(U.gm)('/approvals')).body.rows.some((x) => x.type === 'PRN' && x.id === id));
    assert.equal((await decide(U.mgmt, id)).body.status, 'APPROVED');
    await as(U.plan)(`/sites/${S.none}`, { method: 'PATCH', body: { gmUserId: null } });
  });

  test('taken off the project, what waited on them moves to the next', async (t) => {
    if (!live) return t.skip('no database');
    const first = await prn(S.both); const signed = await prn(S.both);
    await decide(U.pm, signed);
    await as(U.plan)(`/sites/${S.both}`, { method: 'PATCH', body: { pmUserId: null } });
    assert.deepEqual(await steps(first), [GM, MG]);
    assert.deepEqual(await steps(signed), [PM, MG], 'already signed: the signature stays the project manager\'s');
    const exp = await claim(S.both);
    const levelOf = async () => Number((await pool.query('SELECT level FROM site_expenses WHERE id = ?', [exp]))[0][0].level);
    assert.equal(await levelOf(), 1, 'with the GM');
    await as(U.plan)(`/sites/${S.both}`, { method: 'PATCH', body: { gmUserId: null } });
    assert.deepEqual(await steps(first), [MG]);
    assert.equal((await decide(U.mgmt, first)).body.status, 'APPROVED');
    assert.equal((await decide(U.mgmt, signed)).body.status, 'APPROVED');
    assert.equal(await levelOf(), 2, 'the claim is on to Accounts');
    // an edit that says nothing about them leaves them alone
    await as(U.plan)(`/sites/${S.gmOnly}`, { method: 'PATCH', body: { location: 'Hebbal' } });
    assert.equal((await as(U.plan)(`/sites/${S.gmOnly}`)).body.gm.id, U.gm);
  });

  test('an expense claim starts with Accounts, then Management', async (t) => {
    if (!live) return t.skip('no database');
    const id = await claim(S.none);
    const sheet = (await as(U.acc)(`/approvals/sheet/EXPENSE/${id}`)).body;
    assert.deepEqual(sheet.chainSteps.map((x) => x.role), ['Accounts', MG]);
    assert.equal(sheet.can, true); assert.equal(sheet.levels, 2);
    const row = (await as(U.acc)('/approvals')).body.rows.find((x) => x.type === 'EXPENSE' && x.id === id);
    assert.equal(row.stage, 'Level 1 of 2');
    assert.equal((await post(U.acc, `/expenses/${id}/decide`, { action: 'APPROVED' })).status, 200);
    assert.equal((await post(U.mgmt, `/expenses/${id}/decide`, { action: 'APPROVED' })).body.status, 'APPROVED');
  });

  test('an RA bill goes from Billing to Management, and back to Billing', async (t) => {
    if (!live) return t.skip('no database');
    const wo = (await post(U.plan, '/work-orders', { siteId: S.none, woDate: today(), lines: [{ description: 'Boxes', uom: "No's", qty: 10, supplyRate: 5 }] })).body;
    const b = (await post(U.plan, '/boq/prepare', { workOrderId: wo.id })).body.boqId;
    const sheet = (await as(U.plan)(`/boq/${b}`)).body;
    await as(U.plan)(`/boq/${b}/wo-line/${sheet.woLines[0].wo_line_id}`, { method: 'PUT', body: { estQty: 10, items: [{ itemId: I.box, itemQty: 1 }] } });
    assert.equal((await post(U.plan, `/boq/${b}/submit`)).body.status, 'LOCKED');
    const mk = await post(U.site, '/rabills', { siteId: S.none, lines: [{ woLineId: sheet.woLines[0].wo_line_id, qty: 4 }] });
    assert.ok(mk.status < 300, JSON.stringify(mk.body));
    const id = mk.body.id || mk.body.billId || mk.body.bill?.id;
    if (mk.body.stage !== 'BILLING') assert.equal((await post(U.site, `/rabills/${id}/send`)).status, 200);
    const sent = await post(U.bill, `/rabills/${id}/approve`);
    assert.equal(sent.body.stage, 'MGMT', JSON.stringify(sent.body));
    const back = await post(U.mgmt, `/rabills/${id}/back`, { note: 'Check the quantity' });
    assert.equal(back.body.stage, 'BILLING', JSON.stringify(back.body));
    assert.equal((await post(U.bill, `/rabills/${id}/approve`)).body.stage, 'MGMT');
    const done = await post(U.mgmt, `/rabills/${id}/approve`);
    assert.equal(done.body.done, true, JSON.stringify(done.body));

    // the stock audit after it: a difference goes straight to Management
    await pool.query(`INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_no, moved_on) VALUES (?, ?, 6, 10, 'GRN', 'SEED', ?)`, [S.none, I.box, today()]);
    const rec = await post(U.bill, '/recons', { siteId: S.none, billId: id });
    assert.ok(rec.status < 300, JSON.stringify(rec.body));
    const lines = (await as(U.site)(`/recons/${rec.body.id}`)).body.lines;
    const handed = await post(U.site, `/recons/${rec.body.id}/submit`, { lines: lines.map((l) => ({ lineId: l.id, counted: 1, reason: 'OTHER', note: 'Counted twice, only one box is here at the site store' })) });
    assert.equal(handed.status, 200, JSON.stringify(handed.body));
    assert.ok(handed.body.counts.mgmt > 0 && !handed.body.counts.gm && !handed.body.counts.pm, JSON.stringify(handed.body.counts));
    assert.match(handed.body.message, /to Management\.$/);

    // a work order amendment: Management's signature alone applies it
    const am = await post(U.plan, `/boq/${b}/amendments`, { reason: 'Client added two', lines: [{ boqWoLineId: sheet.woLines[0].boq_wo_line_id || (await as(U.plan)(`/boq/${b}`)).body.woLines[0].boq_wo_line_id, amendBy: 2, qty: 2 }], newLines: [] });
    assert.equal(am.status, 201, JSON.stringify(am.body));
    assert.match(am.body.message, /to Management\. Nothing/);
    assert.equal((await post(U.mgmt, `/boq/amendments/${am.body.amendmentId}/decide`, { action: 'APPROVED' })).body.done, true);
  });

  test('an order for the project delivered to the store, sent back and sent again, still needs Management once', async (t) => {
    if (!live) return t.skip('no database');
    const chain = require('../src/lib/approvals'); const { tx } = require('../src/config/db');
    const st = await post(U.plan, '/sites/stores', { name: 'Store for no GM', branchId: 1, keeperUserId: U.site });
    const doc = { docType: 'PO', docId: 990001, docNo: 'PO/TEST', branchId: 1, userId: U.plan };
    const levels = async () => { const c = await chain.trail('PO', 990001); return [c.levels, c.waitingOn]; };
    await tx((conn) => chain.open(conn, { ...doc, siteId: S.none }));
    assert.deepEqual(await levels(), [1, 'MANAGEMENT']);
    await tx((conn) => chain.decide(conn, { docType: 'PO', docId: 990001, action: 'RETURNED', userId: U.mgmt, note: 'too dear' }));
    await tx((conn) => chain.open(conn, { ...doc, siteId: st.body.id }));
    assert.deepEqual(await levels(), [1, 'MANAGEMENT']);
    await pool.query(`DELETE FROM approval_chains WHERE doc_type = 'PO' AND doc_id = 990001`);
  });

  test('a GM cannot take themselves off; only Planning changes the GM', async (t) => {
    if (!live) return t.skip('no database');
    const r = await as(U.gm)(`/sites/${S.gmOnly}`, { method: 'PATCH', body: { gmUserId: null } });
    assert.equal(r.status, 403);
  });
});
