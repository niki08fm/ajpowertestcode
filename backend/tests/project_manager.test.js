'use strict';
/**
 * The project manager, and the PRNs they sign.
 *
 * A PRN raised by anybody but the site's project manager is the
 * project manager's to approve, alone. One the project manager raises
 * themselves goes the GM and then Management, as every PRN did before,
 * and so does one on a site with no project manager. Nobody else is
 * offered an approval they cannot give.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
// these suites test the documents, not the door: act by X-User-Id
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
const as = (userId) => (path, opts = {}) =>
  fetch(base + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', 'X-User-Id': String(userId),
      ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));

// seeded people: 2 Ravi (Site — the project engineer here), 3 Imran
// (Store), 5 Anil (the GM here), 6 Deepak (Management). The project
// manager is the one the migration adds, found by email.
const RAVI = 2; const IMRAN = 3; const ANIL = 5; const DEEPAK = 6;
let PM;
const today = () => new Date().toISOString().slice(0, 10);

before(async () => {
  if (!/_test$/.test(env.db.database)) {
    throw new Error(`Refusing to run against "${env.db.database}" — it is not a test database.`);
  }
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
  const [[meera]] = await pool.query(`SELECT id FROM users WHERE email = 'projectmanager@ajpower.test'`);
  PM = Number(meera.id);
});
after(async () => { if (server) server.close(); await pool.end(); });

async function siteWithBoq(name, pmUserId, itemId) {
  const api = as(ANIL);
  const body = { name, branchId: 1, clientId: 1, headUserId: RAVI, keeperUserId: IMRAN, gmUserId: ANIL };
  if (pmUserId) body.pmUserId = pmUserId;
  const s = await api('/sites', { method: 'POST', body });
  assert.equal(s.status, 201);
  const wo = (await api('/work-orders', { method: 'POST', body: { siteId: s.body.id, woDate: today(),
    lines: [{ description: `${name} scope`, uom: "No's", qty: 50, supplyRate: 100 }] } })).body;
  const prep = (await api('/boq/prepare', { method: 'POST', body: { workOrderId: wo.id } })).body;
  const sheet = (await api(`/boq/${prep.boqId}`)).body;
  await api(`/boq/${prep.boqId}/wo-line/${sheet.woLines[0].wo_line_id}`, { method: 'PUT', body: {
    estQty: 50, items: [{ itemId, itemQty: 1 }] } });
  await api(`/boq/${prep.boqId}/submit`, { method: 'POST', body: {} });
  const line = (await api(`/indents/boq/${prep.boqId}/lines`)).body[0];
  return { id: s.body.id, boqLineId: line.boq_line_id };
}

const raise = (who, site) => as(who)('/indents', { method: 'POST', body: {
  siteId: site.id, indentDate: today(), lines: [{ boqLineId: site.boqLineId, qty: 2 }], send: true } });

describe('the project manager', () => {
  const S = {};

  test('a site names its project engineer and its project manager', async (t) => {
    if (!live) return t.skip('no database');
    const box = (await as(ANIL)('/items/search?q=metal%20box')).body[0].id;
    S.box = box;
    S.site = await siteWithBoq('Project Manager Site', PM, box);
    const r = (await as(ANIL)(`/sites/${S.site.id}`)).body;
    assert.equal(r.head.id, RAVI, 'the project engineer is still the site head underneath');
    assert.equal(r.pm.id, PM);
  });

  test('only a Project Manager login can be named project manager', async (t) => {
    if (!live) return t.skip('no database');
    const r = await as(ANIL)('/sites', { method: 'POST', body: {
      name: 'Wrong Project Manager Site', branchId: 1, clientId: 1, headUserId: RAVI,
      pmUserId: RAVI, keeperUserId: IMRAN, gmUserId: ANIL } });
    assert.equal(r.status, 400);
    assert.match(r.body.error.message, /has to be a Project Manager login/);
  });

  test('a PRN the project engineer raises goes to the project manager first, then Management', async (t) => {
    if (!live) return t.skip('no database');
    const r = await raise(RAVI, S.site);
    assert.equal(r.status, 201);
    assert.equal(r.body.sentTo, 'Meera Iyer (project manager)');
    S.prn = r.body.id;

    const seen = (await as(ANIL)(`/indents/${S.prn}`)).body.approval;
    assert.equal(seen.levels, 2);
    assert.equal(seen.waitingOn, 'PM');
    assert.deepEqual(seen.waitingOnNames, ['Meera Iyer']);
    assert.deepEqual(seen.steps.map((st) => st.role), ['Project Manager', 'Management']);
    assert.equal(seen.canApprove, false, 'the GM is not offered it');
    assert.equal((await as(PM)(`/indents/${S.prn}`)).body.approval.canApprove, true);

    const listed = (await as(RAVI)(`/indents?siteId=${S.site.id}`)).body.indents
      .find((i) => i.id === S.prn);
    assert.equal(listed.waiting_on, 'PM');
    assert.equal(listed.pm_name, 'Meera Iyer');
  });

  test('it is on nobody else\'s desk, and nobody else can approve it', async (t) => {
    if (!live) return t.skip('no database');
    const inbox = async (who) => (await as(who)('/approvals')).body.rows
      .filter((r) => r.type === 'PRN').map((r) => r.id);
    assert.deepEqual(await inbox(PM), [S.prn]);
    assert.ok(!(await inbox(ANIL)).includes(S.prn), 'not the GM');
    assert.ok(!(await inbox(DEEPAK)).includes(S.prn), 'not Management');

    for (const who of [ANIL, DEEPAK, RAVI]) {
      const r = await as(who)(`/indents/${S.prn}/decide`, { method: 'POST', body: { action: 'APPROVED' } });
      assert.equal(r.status, 409, `user ${who} cannot approve it`);
    }
    assert.equal((await as(ANIL)(`/indents/${S.prn}`)).body.status, 'SUBMITTED', 'nothing moved');
  });

  test('the project manager can correct it before approving; nobody else can', async (t) => {
    if (!live) return t.skip('no database');
    const cur = (await as(PM)(`/indents/${S.prn}`)).body;
    const l0 = cur.lines[0]; const half = Math.max(1, Math.floor(Number(l0.qty) / 2));
    const lines = [{ boqLineId: l0.boq_line_id, qty: half }];
    for (const who of [RAVI, ANIL, DEEPAK]) {
      const no = await as(who)(`/indents/${S.prn}`, { method: 'PUT', body: { lines } });
      assert.ok([403, 409].includes(no.status), `user ${who} cannot change a PRN that is with the project manager (${no.status})`);
    }
    const ok = await as(PM)(`/indents/${S.prn}`, { method: 'PUT', body: { lines } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const after = (await as(PM)(`/indents/${S.prn}`)).body;
    assert.equal(after.status, 'SUBMITTED', 'still waiting for the signature');
    assert.equal(Number(after.lines.find((x) => x.boq_line_id === l0.boq_line_id).qty), half);
    const ev = after.events.find((e) => e.action === 'EDITED');
    assert.ok(ev && /→/.test(ev.note), 'the change is in its history, old and new');
    // the same quantity again is not counted against itself
    assert.equal((await as(PM)(`/indents/${S.prn}`, { method: 'PUT', body: { lines: [{ boqLineId: l0.boq_line_id, qty: Number(l0.qty) }] } })).status, 200);
  });

  test('approved by the project manager, it goes to Management, who approves it last', async (t) => {
    if (!live) return t.skip('no database');
    const r = await as(PM)(`/indents/${S.prn}/decide`, { method: 'POST', body: { action: 'APPROVED' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.done, false);
    assert.equal(r.body.status, 'SUBMITTED');
    assert.match(r.body.message, /approved by the project manager and is now with Management/);
    const row = (await as(RAVI)(`/indents?siteId=${S.site.id}`)).body.indents.find((i) => i.id === S.prn);
    assert.equal(row.waiting_on, 'MANAGEMENT');
    const inbox = (await as(DEEPAK)('/approvals')).body.rows.find((x) => x.type === 'PRN' && x.id === S.prn);
    assert.ok(inbox, 'on Management\'s desk');
    assert.equal((await as(PM)(`/indents/${S.prn}/decide`, { method: 'POST', body: { action: 'APPROVED' } })).status, 409, 'not the project manager twice');
    const last = await as(DEEPAK)(`/indents/${S.prn}/decide`, { method: 'POST', body: { action: 'APPROVED' } });
    assert.equal(last.body.done, true);
    assert.equal(last.body.status, 'APPROVED');
    const after = (await as(ANIL)(`/indents/${S.prn}`)).body;
    assert.equal(after.status, 'APPROVED');
    assert.equal(after.approval.approvedCount, 2);
    assert.deepEqual(after.events.map((e) => e.action).filter((a) => /APPROVED/.test(a)).sort(), ['APPROVED', 'PM_APPROVED']);
  });

  test('a PRN the project manager raises goes the GM and then Management', async (t) => {
    if (!live) return t.skip('no database');
    const r = await raise(PM, S.site);
    assert.equal(r.status, 201);
    assert.equal(r.body.sentTo, 'Anil Menon (GM)');
    const seen = (await as(PM)(`/indents/${r.body.id}`)).body.approval;
    assert.equal(seen.levels, 2);
    assert.equal(seen.waitingOn, 'GM');
    assert.equal(seen.canApprove, false, 'nobody approves their own');
    const own = await as(PM)(`/indents/${r.body.id}/decide`, { method: 'POST', body: { action: 'APPROVED' } });
    assert.equal(own.status, 409);

    const done = await signOff(as(ANIL), `/indents/${r.body.id}/decide`, {}, ANIL);
    assert.equal(done.body.status, 'APPROVED', 'the GM, then Management');
  });

  test('sent back and sent again, it goes back to the project manager', async (t) => {
    if (!live) return t.skip('no database');
    const r = await raise(RAVI, S.site);
    const back = await as(PM)(`/indents/${r.body.id}/decide`, { method: 'POST',
      body: { action: 'RETURNED', note: 'split it by floor' } });
    assert.equal(back.status, 200);
    assert.equal(back.body.status, 'RETURNED');

    const again = await as(RAVI)(`/indents/${r.body.id}/submit`, { method: 'POST' });
    assert.equal(again.status, 200);
    assert.equal(again.body.sentTo, 'Meera Iyer (project manager)');
    const seen = (await as(RAVI)(`/indents/${r.body.id}`)).body.approval;
    assert.equal(seen.waitingOn, 'PM');
    assert.equal(seen.level, 1);
    assert.equal(seen.levels, 2);
  });

  test('a site with no project manager keeps the GM and then Management', async (t) => {
    if (!live) return t.skip('no database');
    const old = await siteWithBoq('Site Without A Project Manager', null, S.box);
    const r = await raise(RAVI, old);
    assert.equal(r.status, 201);
    const seen = (await as(RAVI)(`/indents/${r.body.id}`)).body.approval;
    assert.equal(seen.levels, 2);
    assert.equal(seen.waitingOn, 'GM');
  });

  test('the project manager sees the projects they manage', async (t) => {
    if (!live) return t.skip('no database');
    const { scopeOf } = require('../src/lib/access');
    const scope = await scopeOf({ id: PM, department: 'Project Manager' });
    assert.ok(scope.siteIds.has(S.site.id), 'the project they manage');
    const [[other]] = await pool.query(
      `SELECT id FROM sites WHERE name = 'Site Without A Project Manager'`);
    assert.ok(!scope.siteIds.has(Number(other.id)), 'and not one they do not');
  });
});
