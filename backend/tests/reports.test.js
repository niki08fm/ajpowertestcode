'use strict';
/**
 * The Report center (/reports): each login gets only its own reports, and
 * a report never sends money columns the login may not see.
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

let server; let base; let live = false; let testSiteId = null;
const api = (path, user) => fetch(base + path, { headers: { 'X-User-Id': String(user) } })
  .then(async (r) => ({ status: r.status, body: await r.json() }));
const PLANNING = 1; const MANAGEMENT = 5; let BILLING = 0;

before(async () => {
  if (!/_test$/.test(env.db.database)) throw new Error(`Refusing to run: "${env.db.database}" is not a test database.`);
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-Id': String(PLANNING) }, body: JSON.stringify(body) }).then((r) => r.json());
  const site = await post('/sites', { name: 'Report Test Site', branchId: 1, clientId: 1, headUserId: 2, keeperUserId: 3, gmUserId: 5 });
  testSiteId = site.id;
  BILLING = (await pool.query(`SELECT id FROM users WHERE department = 'Billing' AND is_active = 1 ORDER BY id LIMIT 1`))[0][0].id;
  await post('/work-orders', { siteId: site.id, woDate: '2026-06-01', lines: [{ description: 'LT panel', uom: 'nos', qty: 2, supplyRate: 100000, instRate: 5000 }] });
});
after(async () => { if (server) server.close(); await pool.end(); });

describe('report center', () => {
  test('Planning has one report: amendments and lines past the estimate', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports', PLANNING);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.reports.map((x) => x.id), ['amend']);
    assert.deepEqual(r.body.reports[0].filters, ['project', 'kind']);
    const a = await api('/reports/amend', PLANNING);
    assert.equal(a.status, 200);
    assert.ok(a.body.tiles.some((x) => x.label === 'Past the limit'));
    const m = await api('/reports/amend?kind=made', PLANNING);
    assert.ok(m.body.cols.some((c) => c.k === 'why'), 'the amendments made, with their reason');
    assert.equal((await api('/reports/woreg', PLANNING)).status, 403);
  });

  test('Where every site stands: the stage, who it waits on, and an overview line per site', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports/setup', MANAGEMENT);
    assert.equal(r.status, 200);
    const row = r.body.rows.find((x) => x.n === 'Report Test Site');
    assert.ok(row, 'the site is listed');
    assert.deepEqual(row.st, ['No BOQ yet', 'attention']);
    assert.equal(row.who, 'Planning');
    assert.equal(row.val, '₹2.1 L');
    const ov = r.body.overview.rows.find((x) => x.name === 'Report Test Site');
    assert.equal(ov.p, 25);
    assert.equal(ov.note, 'waiting on Planning');
    // one site only: the detail face asks with siteId
    const one = await api(`/reports/setup?siteId=${testSiteId}`, MANAGEMENT);
    assert.deepEqual(one.body.rows.map((x) => x.n), ['Report Test Site']);
  });

  test('Project status leaves out cost and margin for Billing', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports/portfolio', BILLING);
    assert.equal(r.status, 200);
    const ks = r.body.cols.map((c) => c.k);
    assert.ok(ks.includes('contract') && ks.includes('billed'));
    for (const k of ['cost', 'margin']) assert.ok(!ks.includes(k), `${k} hidden`);
    assert.deepEqual(r.body.hidden, ['cost']);
    const row = r.body.rows.find((x) => x.name === 'Report Test Site');
    assert.equal(row.stage, 'Work order in · no BOQ');
    assert.equal(row.contract, '₹2.1 L');
  });

  test('Management gets the money columns', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports/portfolio', MANAGEMENT);
    assert.equal(r.status, 200);
    assert.ok(r.body.cols.some((c) => c.k === 'margin'));
    assert.deepEqual(r.body.hidden, []);
  });

  test('the work order register lists every line', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api('/reports/woreg', MANAGEMENT);
    assert.equal(r.status, 200);
    const l = r.body.rows.find((x) => x.proj === 'Report Test Site');
    assert.equal(l.q, '2 nos');
    assert.equal(l.amt, '₹2.1 L');
    assert.ok(r.body.sites.some((s) => s.name === 'Report Test Site'), 'the project filter lists it');
  });

  test('the site team gets the site reports, in quantities, with their filters', async (t) => {
    if (!live) return t.skip('no database');
    const SITE = 2;
    const r = await api('/reports', SITE);
    assert.equal(r.status, 200);
    const got = r.body.reports.map((x) => x.id);
    for (const id of ['prnpending', 'prnitems', 'receipts', 'incoming', 'stocksum', 'ledger', 'stocknow', 'consumption', 'person']) {
      assert.ok(got.includes(id), id);
    }
    assert.ok(!got.includes('portfolio'), 'the project status is not a site report');
    assert.deepEqual(r.body.areas.slice(0, 3), ['PRNs', 'Challans and GRNs', 'Stock']);
    for (const id of got) {
      const one = await api(`/reports/${id}?from=2026-01-01&to=2030-12-31&kind=ALL&item=ALL`, SITE);
      assert.equal(one.status, 200, id);
      assert.ok(Array.isArray(one.body.rows), id);
      // the site expense register is the one place a site login sees money (its own claims)
      if (id !== 'expenses') assert.ok(!JSON.stringify(one.body).includes('₹'), `${id} carries no money`);
    }
    const p = await api('/reports/prnpending', SITE);
    assert.deepEqual(p.body.kinds.map((k) => k[0]), ['ALL', 'line']);
    assert.ok(Array.isArray(p.body.options.item));
    assert.equal(p.body.plain, true);
  });

  test('the store gets its own books', async (t) => {
    if (!live) return t.skip('no database');
    const STORE = 3;
    const r = await api('/reports', STORE);
    assert.equal(r.status, 200);
    const got = r.body.reports.map((x) => x.id);
    for (const id of ['storesum', 'storeledger', 'grnbook', 'dcbook', 'dcstatus', 'damagereg', 'missingreg', 'prnpending']) assert.ok(got.includes(id), id);
    for (const id of ['prnitems', 'stocknow', 'incoming']) assert.ok(!got.includes(id), `${id} is a site register`);
    assert.ok(r.body.areas.includes('Store'));
    for (const id of got) {
      const one = await api(`/reports/${id}?from=2026-01-01&to=2030-12-31`, STORE);
      assert.equal(one.status, 200, id);
    }
    const g = await api('/reports/grnbook', STORE);
    assert.equal(g.body.kinds[0][0], 'ALL', 'the suppliers are the kinds');
  });

  test('every report and every chart tab opens for every login, cut to its money', async (t) => {
    if (!live) return t.skip('no database');
    const [users] = await pool.query(`SELECT id, department FROM users WHERE is_active = 1 ORDER BY id`);
    const MONEY = {
      Management: ['contract', 'billing', 'cost', 'purchase', 'stock', 'expense'], 'General Manager': ['contract', 'billing', 'cost', 'purchase', 'stock', 'expense'],
      'Project Manager': ['expense'], Planning: ['contract'], Site: ['expense'], Store: ['stock'], Procurement: ['purchase', 'stock'], Billing: ['contract', 'billing'],
    };
    // every problem is listed at once, so one run shows them all
    const bad = [];
    const check = (ok, msg) => { if (!ok) bad.push(msg); };
    const seen = new Set();
    for (const dept of Object.keys(MONEY)) {
      const u = users.find((x) => x.department === dept);
      if (!u) continue;
      const list = await api('/reports', u.id);
      check(list.status === 200, `${dept}: the list answers ${list.status}`);
      for (const rep of list.body.reports || []) {
        seen.add(rep.id);
        check(rep.rows !== null, `${dept} · ${rep.id}: no row count, so the report failed`);
        const one = await api(`/reports/${rep.id}?from=2026-01-01&to=2030-12-31`, u.id);
        if (one.status !== 200) { bad.push(`${dept} · ${rep.id}: ${one.status} ${JSON.stringify(one.body).slice(0, 200)}`); continue; }
        check(Array.isArray(one.body.rows) && Array.isArray(one.body.cols), `${dept} · ${rep.id}: rows and columns`);
        for (const c of one.body.cols) check(!c.money || MONEY[dept].includes(c.money), `${dept} · ${rep.id} · ${c.k} is ${c.money}`);
        for (const tl of one.body.tiles || []) check(!tl.money || MONEY[dept].includes(tl.money), `${dept} · ${rep.id} · tile ${tl.label}`);
        if (one.body.share) check(MONEY[dept].includes('stock'), `${dept} · ${rep.id} · the share card is stock value`);
      }
      const tr = await api('/reports/trends', u.id);
      check(tr.status === 200, `${dept}: the chart tabs answer ${tr.status}`);
      for (const tab of tr.body.tabs || []) {
        const one = await api(`/reports/trends/${tab}`, u.id);
        if (one.status !== 200) { bad.push(`${dept} · trends ${tab}: ${one.status} ${JSON.stringify(one.body).slice(0, 200)}`); continue; }
        if (tab === 'material' && !MONEY[dept].includes('stock')) {
          check(one.body.money === false, `${dept} · material is in quantities`);
          check(!JSON.stringify(one.body).includes('₹'), `${dept} · material carries no money`);
        }
      }
    }
    for (const id of ['pl', 'expense', 'expenses', 'issues', 'approvals', 'ageing', 'stuck', 'reconcile', 'prn', 'challans', 'stock', 'movement',
      'stockall', 'grn', 'purchase', 'supplier', 'pending', 'spend', 'category', 'cmp', 'unordered', 'bills', 'billable', 'wip']) {
      check(seen.has(id), `${id} is open to someone`);
    }
    const ps = await api('/reports/trends/position', PLANNING);
    check(ps.status === 403, 'Planning has no charts');
    assert.deepEqual(bad, []);
  });

  test('every stock movement narrows to one place', async (t) => {
    if (!live) return t.skip('no database');
    const all = await api('/reports/movement', MANAGEMENT);
    assert.equal(all.status, 200);
    assert.equal(all.body.options.place[0][0], 'ALL');
    const st = await api('/reports/movement?place=STORE', MANAGEMENT);
    assert.equal(st.status, 200);
    assert.ok(st.body.rows.length <= all.body.rows.length);
    assert.equal((await api('/reports/movement?place=nowhere', MANAGEMENT)).status, 400);
  });

  test('the work order answers with what its document heads with', async (t) => {
    if (!live) return t.skip('no database');
    const r = await api(`/work-orders/site/${testSiteId}`, PLANNING);
    assert.equal(r.status, 200);
    assert.equal(r.body.site.name, 'Report Test Site');
    assert.ok('gm' in r.body.site && 'client' in r.body.site);
    assert.equal(r.body.lines[0].amended, 0, 'nothing amended yet');
  });

  test('purchase price range: highest, average (by quantity) and lowest rate, and one item opens its purchases', async (t) => {
    if (!live) return t.skip('no database');
    const [[buyer]] = await pool.query(`SELECT id FROM users WHERE department = 'Procurement' AND is_active = 1 ORDER BY id LIMIT 1`);
    const [[it]] = await pool.query(`SELECT id, uom_id FROM items ORDER BY id LIMIT 1`);
    const [made] = await pool.query(`INSERT INTO suppliers (code, name, norm_key, sort_key) VALUES ('SUP-PRICE', 'Price Test Supplier', 'pricetestsupplier', 'price test supplier')`);
    const sup = { id: made.insertId };
    const [[site]] = await pool.query(`SELECT id, branch_id FROM sites ORDER BY id LIMIT 1`);
    const order = async (no, date, qty, rate) => {
      const [po] = await pool.query(`INSERT INTO purchase_orders (doc_no, po_date, supplier_id, branch_id, deliver_to_id, status) VALUES (?, ?, ?, ?, ?, 'APPROVED')`,
        [no, date, sup.id, site.branch_id, site.id]);
      await pool.query(`INSERT INTO purchase_order_lines (po_id, item_id, uom_id, qty, rate, gst_rate) VALUES (?, ?, ?, ?, ?, 18)`, [po.insertId, it.id, it.uom_id, qty, rate]);
    };
    await order('PO/PRICE/1', '2026-05-10', 100, 90);
    await order('PO/PRICE/2', '2026-06-10', 300, 110);
    await order('PO/PRICE/3', '2020-01-10', 10, 500);   // outside the period
    const r = await api('/reports/price?from=2026-05-01&to=2026-06-30', buyer.id);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const row = r.body.rows.find((x) => x._key === it.id);
    assert.ok(row, 'the item is listed');
    assert.equal(row._s_hi, 110);
    assert.equal(row._s_lo, 90);
    assert.equal(row._s_avg, 105, '(100 x 90 + 300 x 110) / 400');
    const one = await api(`/reports/price?item=${it.id}&from=2026-05-01&to=2026-06-30`, buyer.id);
    assert.equal(one.body.rows.length, 2, 'its two purchases in the period');
    assert.ok((await api('/reports', buyer.id)).body.reports.some((x) => x.id === 'price'), 'Procurement has it');
    assert.ok((await api('/reports', MANAGEMENT)).body.reports.some((x) => x.id === 'price'), 'Management has it');
    assert.equal((await api('/reports/price', PLANNING)).status, 403);
  });

  test('a report that is not yours, or does not exist', async (t) => {
    if (!live) return t.skip('no database');
    assert.equal((await api('/reports/nope', PLANNING)).status, 404);
  });
});
