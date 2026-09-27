# Procurement Decides, the Store Dispatches — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Procurement decides per PRN item to send from central-store stock or buy. A decision to send from stock is a dispatch instruction to the Store. A confirmed GRN raises instructions automatically. The Store sends only what is instructed, merging PRNs of one site into one challan with transport details and a PDF slip.

**Architecture:** One new table, `dispatch_instructions`, holds every decision. A link table, `dc_line_instructions`, records which challan lines fulfilled which instruction. Views derive *ready* (for the Store), *held* and *free* stock, *still to decide* (for Procurement), and the Site's five "where it is" numbers. One library file, `lib/dispatch.js`, holds every rule: instruct, release on GRN, fulfil on a challan. The Procurement, GRN and challan routes call it inside their existing transactions.

**Tech Stack:** Node 20 + Express + mysql2 + zod (backend), `node:test` for tests. React 18 + Vite (frontend), with `jspdf` + `jspdf-autotable` for the slip. MySQL 8 migrations are plain `.sql` files applied by `backend/src/db/setup.js`.

**Spec:** `docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md`

## Global Constraints

- Work on branch `feature/dispatch-instructions`, cut from local `main` (which includes the unpushed commits `a4bb863` and `ca5883c`). Push the branch; never push `main` in this plan.
- No change to masters (items, users, branches, uoms, makes, clients) and no change to existing rows. The only inserts into existing data are the carried-over instructions of Task 1 (source `CARRIED`).
- Quantities are `DECIMAL(18,3)`. Round with `round3`, and compare with a tolerance of `0.0005`, as the codebase already does.
- **Decisions are final:** no endpoint edits or deletes an instruction.
- **The slip shows no rates or values.**
- Status words on the Site's PRN, exactly: **Waiting for Procurement**, **Being bought**, **At the store**, **On the road**, **Received**.
- Tests run against a throwaway local database only:
  `DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=root DB_PASSWORD= DB_SSL=false DB_NAME_TEST=ajp_testcode_test AUTH=off`
  (`backend/.env` points at the live Aiven database; every command here overrides it). Drop `ajp_testcode_test` when finished.
- The existing suite already fails 149 of 268 tests on untouched `main`. The new file `tests/dispatch.test.js` must pass in full, and the old failure count must not grow.
- No trial data in migrations or seeds. The trial data script (Task 8) is run by hand only.

## Review Focus

1. **Two buyers instructing the same free stock at once:** the second is refused, and free stock never goes below zero (test in Task 2).
2. **A draft challan that is then deleted:** its quantity becomes ready again (test in Task 4).
3. **The dispatch sheet opened at a store other than the one instructed:** nothing is offered, because ready is per store (test in Task 4).
4. **Material that reached the store before this change:** it is carried over as ready, and the Store can still send it (test in Task 3).
5. **The same item on two BOQ lines of one PRN:** it is one decision row, and still-to-decide is the sum (test in Task 2).

---

## File Structure

| File | Responsibility |
|---|---|
| `backend/src/db/migrations/029_dispatch_instructions.sql` (create) | Tables, transport columns, views. |
| `backend/src/db/migrations/030_carry_over_instructions.sql` (create) | One idempotent insert: carry over stock received at a store before this change. |
| `backend/src/lib/dispatch.js` (create) | Every instruction rule: lock a store, free stock, instruct, release on GRN, ready, fulfil. |
| `backend/src/modules/procurement.routes.js` (modify) | `GET /decide`, `POST /instructions`, `GET /instructions`. |
| `backend/src/modules/purchaseorders.routes.js`, `grn.routes.js` (modify) | Call `releaseForGrn` when a GRN is confirmed. |
| `backend/src/modules/store.routes.js` (modify) | `ready_qty` on `/prns`; ready lines and their sources on `/issue`. |
| `backend/src/modules/challans.routes.js` (modify) | Only instructed PRN material from a store; link lines to instructions; transport fields; slip details. |
| `backend/tests/reset.js` (modify) | Clear the two new tables. |
| `backend/tests/dispatch.test.js` (create) | Every rule in the spec. |
| `frontend/src/pages/procurement/Decide.jsx` (create) | "PRNs to decide". |
| `frontend/src/components/challanPdf.js` (create) | The driver's PDF slip. |
| `frontend/src/pages/Store.jsx` (modify) | "PRNs to dispatch", ready-only dispatch sheet, transport, slip. |
| `frontend/src/pages/Challans.jsx` (modify) | Transport rows, PDF slip button. |
| `frontend/src/pages/Indents.jsx` (modify) | The five "where it is" columns. |
| `frontend/src/pages/Procurement.jsx` (modify) | `?prns=` pre-ticks PRNs on "To buy". |
| `frontend/src/App.jsx` (modify) | Menu entries and route. |
| `backend/scripts/trial-data.mjs` (create) | Trial data through the API, run by hand. |

---

### Task 1: Tables, views and carried-over stock

**Files:**
- Create: `backend/src/db/migrations/029_dispatch_instructions.sql`
- Create: `backend/src/db/migrations/030_carry_over_instructions.sql`
- Modify: `backend/tests/reset.js` (the `TABLES` list)
- Create: `backend/tests/dispatch.test.js` (harness + first test)
- Modify: `docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md` §7, §8 (counting corrections)

**Interfaces:**
- Produces (SQL): table `dispatch_instructions(id, branch_id, store_id, site_id, indent_id, item_id, make_id, qty, source ENUM('PROCUREMENT','GRN','CARRIED'), po_id, po_line_id, grn_id, created_by, created_at)`; table `dc_line_instructions(dc_line_id, instruction_id, qty)`; `delivery_challans` columns `transport_mode ENUM('OWN','HIRED')`, `transporter`, `driver_phone`, `lr_no`.
- Produces (views): `v_instruction_status(instruction_id, branch_id, store_id, site_id, indent_id, item_id, make_id, qty, source, po_id, po_line_id, grn_id, created_by, created_at, linked_qty, dispatched_qty, ready_qty, held_qty)`; `v_store_held(store_id, item_id, held_qty)`; `v_indent_item_flow` gains `from_stock_qty, instructed_qty, ready_qty, at_store_qty, sent_other_qty, to_decide_qty, being_bought_qty` (and `to_order_qty` now equals `to_decide_qty`); `v_indent_pipeline` gains `to_decide_qty, ready_qty, at_store_qty, being_bought_qty`.
- Produces (test harness in `dispatch.test.js`): `U` (user ids by job), `call(userId)`, `sign(path)`, `siteWithBoq(name, items)`, `approvedPrn(site, wants, neededBy)`, `makeStore(name)`, `shelve(storeId, itemId, qty)`, `flow(indentId, itemId)`, `itemIds(n)`, `today()`, `inDays(n)`.

- [ ] **Step 1: Create the branch**

```bash
cd ~/Desktop/ajpowertestcode
git checkout main && git status --short   # expect nothing
git checkout -b feature/dispatch-instructions
```

- [ ] **Step 2: Add the new tables to the test reset**

In `backend/tests/reset.js`, change the start of `TABLES` from:

```js
const TABLES = [
  // the approval chain first: it points at sites, and at the documents
  // in every list below it
  'approval_chain_events', 'approval_chains',
```

to:

```js
const TABLES = [
  // the approval chain first: it points at sites, and at the documents
  // in every list below it
  'approval_chain_events', 'approval_chains',
  // dispatch instructions point at challan lines, PRNs, POs and GRNs
  'dc_line_instructions', 'dispatch_instructions',
```

- [ ] **Step 3: Write the test harness and the first failing test**

Create `backend/tests/dispatch.test.js`:

```js
'use strict';
/**
 * Procurement decides, the Store dispatches.
 * Spec: docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
 *
 * Users are found by department, not by fixed id, so the suite follows
 * whatever logins the seed holds.
 */
process.env.DB_NAME = process.env.DB_NAME_TEST || 'ajp_erp_test';
process.env.AUTH = 'off';

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { setup } = require('../src/db/setup');
const env = require('../src/config/env');
const { resetTransactional } = require('./reset');

let server; let base; let live = false;
const U = {};

const call = (userId) => (p, opts = {}) => fetch(base + p, {
  ...opts,
  headers: { 'Content-Type': 'application/json', 'X-User-Id': String(userId) },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then(async (r) => ({ status: r.status, body: await r.json() }));

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  if (!/_test$/.test(env.db.database)) {
    throw new Error(`Refusing to run against "${env.db.database}" — it is not a test database.`);
  }
  try { await setup({ quiet: true }); await pool.query('SELECT 1'); live = true; } catch { return; }
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  await resetTransactional(pool);
  const [users] = await pool.query(`SELECT id, department FROM users WHERE is_active = 1 ORDER BY id`);
  const of = (d) => users.filter((u) => u.department === d).map((u) => u.id);
  [U.plan] = of('Planning');
  [U.gm] = of('General Manager');
  [U.mgmt] = of('Management');
  [U.site, U.site2 = U.site] = of('Site');
  [U.store] = of('Store');
  [U.buyer] = of('Procurement');
});
after(async () => { if (server) server.close(); await pool.end(); });

/** Both signatures: the site's GM, then Management. */
async function sign(p) {
  const first = await call(U.gm)(p, { method: 'POST', body: { action: 'APPROVED' } });
  assert.ok(first.status < 400, `GM could not sign ${p}: ${JSON.stringify(first.body)}`);
  if (first.body && first.body.done) return first;
  const second = await call(U.mgmt)(p, { method: 'POST', body: { action: 'APPROVED' } });
  assert.ok(second.status < 400, `Management could not sign ${p}: ${JSON.stringify(second.body)}`);
  return second;
}

/** `n` distinct item ids from the master. */
async function itemIds(n) {
  const [rows] = await pool.query(`SELECT id FROM items ORDER BY id LIMIT ?`, [n]);
  return rows.map((r) => r.id);
}

/** A Hyderabad site with a locked BOQ: one work order line per item. */
async function siteWithBoq(name, items) {
  const api = call(U.plan);
  const [[client]] = await pool.query(`SELECT id FROM clients WHERE branch_id = 1 ORDER BY id LIMIT 1`);
  const site = (await api('/sites', { method: 'POST', body: {
    name, branchId: 1, clientId: client.id, headUserId: U.site, keeperUserId: U.site2, gmUserId: U.gm } })).body;
  const wo = (await api('/work-orders', { method: 'POST', body: {
    siteId: site.id, woDate: today(),
    lines: items.map((it, n) => ({ description: `${name} line ${n + 1}`, uom: "No's", qty: it.qty, supplyRate: 100 })) } })).body;
  const prep = (await api('/boq/prepare', { method: 'POST', body: { workOrderId: wo.id } })).body;
  const sheet = (await api(`/boq/${prep.boqId}`)).body;
  for (const [n, w] of sheet.woLines.entries()) {
    await api(`/boq/${prep.boqId}/wo-line/${w.wo_line_id}`, { method: 'PUT', body: {
      estQty: Number(w.qty), items: [{ itemId: items[n].itemId, itemQty: 1 }] } });
  }
  await api(`/boq/${prep.boqId}/submit`, { method: 'POST', body: { overAllow: true, overPct: 100 } });
  await sign(`/boq/${prep.boqId}/decide`);
  const lines = (await api(`/indents/boq/${prep.boqId}/lines`)).body;
  return { id: site.id, lines };
}

/** An approved PRN. `wants`: [{ itemId, qty }]. */
async function approvedPrn(site, wants, neededBy = inDays(7)) {
  const r = await call(U.site)('/indents', { method: 'POST', body: {
    siteId: site.id, indentDate: today(), neededBy, send: true,
    lines: wants.map((w) => ({
      boqLineId: site.lines.find((l) => l.item_id === w.itemId).boq_line_id, qty: w.qty })) } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await sign(`/indents/${r.body.id}/decide`);
  return r.body.id;
}

/** A store in Hyderabad. The first one made is marked central. */
async function makeStore(name, central = true) {
  const r = await call(U.plan)('/sites/stores', { method: 'POST', body: {
    name, branchId: 1, keeperUserId: U.store } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  if (central) await pool.query('UPDATE sites SET is_central = 1 WHERE id = ?', [r.body.id]);
  return r.body.id;
}

/** Put stock on a shelf directly (the opening stock is wiped by the reset). */
const shelve = (storeId, itemId, qty) => pool.query(
  `INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_no, moved_on)
   VALUES (?, ?, ?, 100, 'GRN', 'SEED', ?)`, [storeId, itemId, qty, today()]);

/** One PRN item's row of the flow view. */
async function flow(indentId, itemId) {
  const [rows] = await pool.query(
    `SELECT * FROM v_indent_item_flow WHERE indent_id = ? AND item_id = ?`, [indentId, itemId]);
  return rows[0];
}
const n = (v) => Number(v) || 0;
const whereItIs = (f) => n(f.to_decide_qty) + n(f.being_bought_qty) + n(f.at_store_qty)
  + n(f.in_transit_qty) + n(f.at_site_qty);

const S = {};   // shared state between the tests below, in order

describe('the counting', () => {
  test('an instruction lowers still-to-decide and free stock, and the five words add up', async (t) => {
    if (!live) return t.skip('no database');
    [S.cable, S.mcb, S.panel] = await itemIds(3);
    S.store = await makeStore('Central Store Test');
    await shelve(S.store, S.cable, 70);
    S.kok = await siteWithBoq('Kokapet test', [
      { itemId: S.cable, qty: 500 }, { itemId: S.mcb, qty: 500 }, { itemId: S.panel, qty: 500 }]);
    const prn = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 100 }]);

    const [[prnRow]] = await pool.query(`SELECT branch_id, site_id FROM indents WHERE id = ?`, [prn]);
    await pool.query(
      `INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, qty, source)
       VALUES (?, ?, ?, ?, ?, 60, 'PROCUREMENT')`, [prnRow.branch_id, S.store, prnRow.site_id, prn, S.cable]);

    const f = await flow(prn, S.cable);
    assert.equal(n(f.to_decide_qty), 40);
    assert.equal(n(f.to_order_qty), 40, 'the buying sheet only offers the rest');
    assert.equal(n(f.at_store_qty), 60);
    assert.equal(n(f.ready_qty), 60);
    assert.equal(whereItIs(f), 100);
    const [[held]] = await pool.query(
      `SELECT held_qty FROM v_store_held WHERE store_id = ? AND item_id = ?`, [S.store, S.cable]);
    assert.equal(n(held.held_qty), 60);
    await pool.query(`DELETE FROM dispatch_instructions WHERE indent_id = ?`, [prn]);
  });
});
```

- [ ] **Step 4: Run it and see it fail**

```bash
cd ~/Desktop/ajpowertestcode/backend
DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=root DB_PASSWORD= DB_SSL=false DB_NAME_TEST=ajp_testcode_test AUTH=off \
  node --test --test-concurrency=1 tests/dispatch.test.js
```

Expected: FAIL, with `Table 'ajp_testcode_test.dc_line_instructions' doesn't exist` (from the reset).

- [ ] **Step 5: Write migration 029**

Create `backend/src/db/migrations/029_dispatch_instructions.sql`:

```sql
-- =====================================================================
--  Procurement decides, the Store dispatches.
--  Spec: docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
--
--  An instruction says: send this much of this item, for this PRN, from
--  this store. Procurement raises one to send from stock; a confirmed
--  GRN raises one for what arrived; migration 030 carries over what had
--  already arrived before this change. Instructions are never edited.
--
--  ready = instructed − on any challan that is not cancelled (drafts
--          included, so two drafts cannot claim the same quantity)
--  held  = instructed − on dispatched challans (a draft leaves the stock
--          on the shelf, so it is still held)
-- =====================================================================

CREATE TABLE dispatch_instructions (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  branch_id   INT UNSIGNED  NOT NULL,
  store_id    INT UNSIGNED  NOT NULL,
  site_id     INT UNSIGNED  NOT NULL,
  indent_id   INT UNSIGNED  NOT NULL,
  item_id     INT UNSIGNED  NOT NULL,
  make_id     INT UNSIGNED  NULL,
  qty         DECIMAL(18,3) NOT NULL,
  source      ENUM('PROCUREMENT','GRN','CARRIED') NOT NULL,
  po_id       INT UNSIGNED  NULL,
  po_line_id  INT UNSIGNED  NULL,
  grn_id      INT UNSIGNED  NULL,
  created_by  INT UNSIGNED  NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_di_store_item (store_id, item_id),
  KEY ix_di_indent_item (indent_id, item_id),
  KEY ix_di_poline (po_line_id, indent_id),
  CONSTRAINT fk_di_br    FOREIGN KEY (branch_id)  REFERENCES branches (id),
  CONSTRAINT fk_di_store FOREIGN KEY (store_id)   REFERENCES sites (id),
  CONSTRAINT fk_di_site  FOREIGN KEY (site_id)    REFERENCES sites (id),
  CONSTRAINT fk_di_ind   FOREIGN KEY (indent_id)  REFERENCES indents (id),
  CONSTRAINT fk_di_item  FOREIGN KEY (item_id)    REFERENCES items (id),
  CONSTRAINT fk_di_make  FOREIGN KEY (make_id)    REFERENCES makes (id),
  CONSTRAINT fk_di_po    FOREIGN KEY (po_id)      REFERENCES purchase_orders (id),
  CONSTRAINT fk_di_pol   FOREIGN KEY (po_line_id) REFERENCES purchase_order_lines (id),
  CONSTRAINT fk_di_grn   FOREIGN KEY (grn_id)     REFERENCES goods_receipts (id),
  CONSTRAINT fk_di_by    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT ck_di_qty   CHECK (qty > 0)
) ENGINE=InnoDB;

CREATE TABLE dc_line_instructions (
  dc_line_id     INT UNSIGNED  NOT NULL,
  instruction_id INT UNSIGNED  NOT NULL,
  qty            DECIMAL(18,3) NOT NULL,
  PRIMARY KEY (dc_line_id, instruction_id),
  KEY ix_dcx_ins (instruction_id),
  CONSTRAINT fk_dcx_line FOREIGN KEY (dc_line_id)     REFERENCES delivery_challan_lines (id) ON DELETE CASCADE,
  CONSTRAINT fk_dcx_ins  FOREIGN KEY (instruction_id) REFERENCES dispatch_instructions (id),
  CONSTRAINT ck_dcx_qty  CHECK (qty > 0)
) ENGINE=InnoDB;

-- how the lorry travels; vehicle_no and driver already exist
ALTER TABLE delivery_challans
  ADD COLUMN transport_mode ENUM('OWN','HIRED') NULL AFTER driver,
  ADD COLUMN transporter    VARCHAR(120) NULL AFTER transport_mode,
  ADD COLUMN driver_phone   VARCHAR(20)  NULL AFTER transporter,
  ADD COLUMN lr_no          VARCHAR(40)  NULL AFTER driver_phone;

CREATE OR REPLACE VIEW v_instruction_status AS
SELECT
  di.id AS instruction_id, di.branch_id, di.store_id, di.site_id, di.indent_id,
  di.item_id, di.make_id, di.qty, di.source, di.po_id, di.po_line_id, di.grn_id,
  di.created_by, di.created_at,
  ROUND(COALESCE(SUM(CASE WHEN dc.status <> 'CANCELLED' THEN x.qty END), 0), 3) AS linked_qty,
  ROUND(COALESCE(SUM(CASE WHEN dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
                          THEN x.qty END), 0), 3) AS dispatched_qty,
  GREATEST(ROUND(di.qty - COALESCE(SUM(CASE WHEN dc.status <> 'CANCELLED' THEN x.qty END), 0), 3), 0)
    AS ready_qty,
  GREATEST(ROUND(di.qty - COALESCE(SUM(CASE WHEN dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
                                            THEN x.qty END), 0), 3), 0)
    AS held_qty
FROM dispatch_instructions di
LEFT JOIN dc_line_instructions x    ON x.instruction_id = di.id
LEFT JOIN delivery_challan_lines dl ON dl.id = x.dc_line_id
LEFT JOIN delivery_challans dc      ON dc.id = dl.dc_id
GROUP BY di.id;

CREATE OR REPLACE VIEW v_store_held AS
SELECT store_id, item_id, ROUND(SUM(held_qty), 3) AS held_qty
FROM v_instruction_status
GROUP BY store_id, item_id;

-- ------------------------------------------- the PRN item, once more
-- to_decide    = requested − sent from stock by Procurement − on a PO
--                − sent by other means (challans not linked to an
--                instruction: before this change, or transfers)
-- to_order     = to_decide: the buying sheet offers only what is undecided
-- at_store     = held for this PRN at a store (instructed, not dispatched)
-- being_bought = what is left once every measured part is taken away:
--                requested − to_decide − at_store − on the road − received.
--                For new PRNs this equals "on a PO, not yet released by a
--                GRN or received at site", and the five always add up.
CREATE OR REPLACE VIEW v_indent_item_flow AS
SELECT f.*,
  GREATEST(ROUND(f.indented_qty - f.to_decide_qty - f.at_store_qty
                 - f.in_transit_qty - f.at_site_qty, 3), 0) AS being_bought_qty
FROM (
  SELECT
    r.indent_id, r.item_id, r.make_id,
    r.item_code, r.item_name, r.uom, r.make_name,
    r.qty AS indented_qty,
    COALESCE(o.committed_qty, 0)  AS committed_qty,
    COALESCE(o.ordered_qty, 0)    AS ordered_qty,
    COALESCE(o.pending_gm_qty, 0) AS pending_gm_qty,
    COALESCE(o.received_qty, 0)   AS received_qty,
    COALESCE(d.sent_qty, 0)       AS issued_qty,
    ROUND(COALESCE(o.direct_qty, 0) + COALESCE(d.acked_qty, 0), 3) AS at_site_qty,
    COALESCE(d.in_transit_qty, 0) AS in_transit_qty,
    COALESCE(x.from_stock_qty, 0) AS from_stock_qty,
    COALESCE(x.instructed_qty, 0) AS instructed_qty,
    COALESCE(x.ready_qty, 0)      AS ready_qty,
    COALESCE(x.held_qty, 0)       AS at_store_qty,
    GREATEST(ROUND(COALESCE(d.sent_qty, 0) - COALESCE(x.dispatched_qty, 0), 3), 0) AS sent_other_qty,
    GREATEST(ROUND(r.qty - COALESCE(o.committed_qty, 0) - COALESCE(x.from_stock_qty, 0)
                   - GREATEST(COALESCE(d.sent_qty, 0) - COALESCE(x.dispatched_qty, 0), 0), 3), 0)
      AS to_decide_qty,
    GREATEST(ROUND(r.qty - COALESCE(o.committed_qty, 0) - COALESCE(x.from_stock_qty, 0)
                   - GREATEST(COALESCE(d.sent_qty, 0) - COALESCE(x.dispatched_qty, 0), 0), 3), 0)
      AS to_order_qty,
    GREATEST(ROUND(r.qty - COALESCE(o.received_qty, 0), 3), 0) AS to_receive_qty,
    GREATEST(ROUND(r.qty - COALESCE(o.direct_qty, 0) - COALESCE(d.acked_qty, 0), 3), 0)
      AS to_deliver_qty
  FROM v_indent_rollup r
  LEFT JOIN (
    SELECT
      pli.indent_id, pol.item_id,
      SUM(CASE WHEN po.status IN ('SUBMITTED','APPROVED') THEN pli.qty ELSE 0 END) AS committed_qty,
      SUM(CASE WHEN po.status = 'APPROVED'  THEN pli.qty ELSE 0 END) AS ordered_qty,
      SUM(CASE WHEN po.status = 'SUBMITTED' THEN pli.qty ELSE 0 END) AS pending_gm_qty,
      ROUND(SUM(CASE WHEN po.status = 'APPROVED' AND pol.qty > 0
               THEN ls.received_qty * (pli.qty / pol.qty) ELSE 0 END), 3) AS received_qty,
      ROUND(SUM(CASE WHEN po.status = 'APPROVED' AND pol.qty > 0 AND d2.site_type = 'SITE'
               THEN ls.received_qty * (pli.qty / pol.qty) ELSE 0 END), 3) AS direct_qty
    FROM po_line_indents pli
    JOIN purchase_order_lines pol ON pol.id = pli.po_line_id
    JOIN purchase_orders po       ON po.id  = pol.po_id
    JOIN sites d2                 ON d2.id  = po.deliver_to_id
    JOIN v_po_line_status ls      ON ls.po_line_id = pol.id
    WHERE po.status IN ('SUBMITTED','APPROVED')
    GROUP BY pli.indent_id, pol.item_id
  ) o ON o.indent_id = r.indent_id AND o.item_id = r.item_id
  LEFT JOIN (
    SELECT
      dli.indent_id, dl.item_id,
      SUM(dli.qty) AS sent_qty,
      ROUND(SUM(CASE WHEN dl.qty > 0
                THEN dls.acked_qty * (dli.qty / dl.qty) ELSE 0 END), 3) AS acked_qty,
      ROUND(SUM(CASE WHEN dl.qty > 0
                THEN dls.in_transit_qty * (dli.qty / dl.qty) ELSE 0 END), 3) AS in_transit_qty
    FROM dc_line_indents dli
    JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
    JOIN delivery_challans dc      ON dc.id = dl.dc_id
    JOIN v_dc_line_status dls      ON dls.dc_line_id = dl.id
    WHERE dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
    GROUP BY dli.indent_id, dl.item_id
  ) d ON d.indent_id = r.indent_id AND d.item_id = r.item_id
  LEFT JOIN (
    SELECT indent_id, item_id,
      ROUND(SUM(CASE WHEN source = 'PROCUREMENT' THEN qty ELSE 0 END), 3) AS from_stock_qty,
      ROUND(SUM(qty), 3)            AS instructed_qty,
      ROUND(SUM(ready_qty), 3)      AS ready_qty,
      ROUND(SUM(held_qty), 3)       AS held_qty,
      ROUND(SUM(dispatched_qty), 3) AS dispatched_qty
    FROM v_instruction_status
    GROUP BY indent_id, item_id
  ) x ON x.indent_id = r.indent_id AND x.item_id = r.item_id
) f;

CREATE OR REPLACE VIEW v_indent_pipeline AS
SELECT
  i.id AS indent_id, i.doc_no, i.site_id, i.branch_id, i.status,
  i.indent_date, i.needed_by,
  COUNT(f.item_id)                    AS item_count,
  COALESCE(SUM(f.indented_qty), 0)    AS indented_qty,
  COALESCE(SUM(f.committed_qty), 0)   AS committed_qty,
  COALESCE(SUM(f.ordered_qty), 0)     AS ordered_qty,
  COALESCE(SUM(f.pending_gm_qty), 0)  AS pending_gm_qty,
  COALESCE(SUM(f.received_qty), 0)    AS received_qty,
  COALESCE(SUM(f.issued_qty), 0)      AS issued_qty,
  COALESCE(SUM(f.at_site_qty), 0)     AS at_site_qty,
  COALESCE(SUM(f.in_transit_qty), 0)  AS in_transit_qty,
  COALESCE(SUM(f.to_order_qty), 0)    AS to_order_qty,
  COALESCE(SUM(f.to_receive_qty), 0)  AS to_receive_qty,
  COALESCE(SUM(f.to_deliver_qty), 0)  AS to_deliver_qty,
  COALESCE(SUM(f.to_decide_qty), 0)   AS to_decide_qty,
  COALESCE(SUM(f.ready_qty), 0)       AS ready_qty,
  COALESCE(SUM(f.at_store_qty), 0)    AS at_store_qty,
  COALESCE(SUM(f.being_bought_qty), 0) AS being_bought_qty,
  (SELECT COUNT(DISTINCT poi.po_id) FROM purchase_order_indents poi
     JOIN purchase_orders p2 ON p2.id = poi.po_id
    WHERE poi.indent_id = i.id AND p2.status <> 'CANCELLED') AS po_count,
  CASE
    WHEN i.status <> 'APPROVED' THEN 'NOT_APPROVED'
    WHEN COALESCE(SUM(f.at_site_qty), 0) > 0
     AND COALESCE(SUM(f.to_deliver_qty), 0) <= 0.0005 THEN 'AT_SITE'
    WHEN COALESCE(SUM(f.at_site_qty), 0) > 0          THEN 'PART_AT_SITE'
    WHEN COALESCE(SUM(f.in_transit_qty), 0) > 0.0005  THEN 'IN_TRANSIT'
    WHEN COALESCE(SUM(f.received_qty), 0) > 0
     AND COALESCE(SUM(f.to_receive_qty), 0) <= 0.0005 THEN 'AT_STORE'
    WHEN COALESCE(SUM(f.received_qty), 0) > 0         THEN 'PART_RECEIVED'
    WHEN COALESCE(SUM(f.ordered_qty), 0) > 0
     AND COALESCE(SUM(f.to_order_qty), 0) <= 0.0005   THEN 'ORDERED'
    WHEN COALESCE(SUM(f.ordered_qty), 0) > 0          THEN 'PART_ORDERED'
    WHEN COALESCE(SUM(f.pending_gm_qty), 0) > 0       THEN 'PO_WITH_GM'
    ELSE 'AWAITING_PO'
  END COLLATE utf8mb4_unicode_ci AS stage
FROM indents i
LEFT JOIN v_indent_item_flow f ON f.indent_id = i.id
GROUP BY i.id;
```

- [ ] **Step 6: Write migration 030 (carried-over stock)**

Create `backend/src/db/migrations/030_carry_over_instructions.sql`:

```sql
-- =====================================================================
--  Carrying over what already reached a store.
--
--  Before instructions existed, the store sent whatever it liked. An
--  approved PRN whose purchase order had already been received at a
--  store, but not yet sent on, would otherwise be stuck: the Store may
--  now only send what is instructed, and Procurement has nothing left
--  to decide on it. This releases exactly that quantity, once, as a
--  CARRIED instruction. On a fresh database it inserts nothing.
--
--  Idempotent: a PRN item that already has any instruction is skipped.
-- =====================================================================
INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, qty, source)
SELECT i.branch_id, r.store_id, i.site_id, r.indent_id, r.item_id,
       ROUND(r.received_store_qty - COALESCE(s.sent_qty, 0), 3), 'CARRIED'
FROM (
  SELECT pli.indent_id, pol.item_id, MAX(po.deliver_to_id) AS store_id,
         SUM(CASE WHEN pol.qty > 0 THEN ls.received_qty * (pli.qty / pol.qty) ELSE 0 END)
           AS received_store_qty
  FROM po_line_indents pli
  JOIN purchase_order_lines pol ON pol.id = pli.po_line_id
  JOIN purchase_orders po       ON po.id  = pol.po_id
  JOIN sites d                  ON d.id   = po.deliver_to_id AND d.site_type = 'STORE'
  JOIN v_po_line_status ls      ON ls.po_line_id = pol.id
  WHERE po.status = 'APPROVED'
  GROUP BY pli.indent_id, pol.item_id
) r
JOIN indents i ON i.id = r.indent_id AND i.status = 'APPROVED'
LEFT JOIN (
  SELECT dli.indent_id, dl.item_id, SUM(dli.qty) AS sent_qty
  FROM dc_line_indents dli
  JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
  JOIN delivery_challans dc      ON dc.id = dl.dc_id
  WHERE dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
  GROUP BY dli.indent_id, dl.item_id
) s ON s.indent_id = r.indent_id AND s.item_id = r.item_id
WHERE r.received_store_qty - COALESCE(s.sent_qty, 0) > 0.0005
  AND NOT EXISTS (SELECT 1 FROM dispatch_instructions di
                   WHERE di.indent_id = r.indent_id AND di.item_id = r.item_id);
```

- [ ] **Step 7: Run the test and see it pass**

Same command as Step 4. Expected: `# pass 1`, `# fail 0`.

- [ ] **Step 8: Correct the spec's counting to match**

In the spec, §7 "Counting", replace the line
`- **still to decide** = requested − instructed − on PO − sent by other means (never below 0)`
with:

```markdown
- **still to decide** = requested − *sent from the store by Procurement* − on PO − sent by other means (never below 0). Instructions raised by a GRN, or carried over, are not subtracted again: they are already counted under "on PO".
- **being bought** = requested − still to decide − at the store − on the road − received. For new PRNs this is exactly "on a PO, not yet released by a GRN or received at site", and the five words always add up to the requested quantity.
```

In §8, after the `dispatch_instructions` paragraph, add:

```markdown
`source` has a third value, `CARRIED`: migration `030_carry_over_instructions.sql` runs once and releases whatever had already been received at a store for an approved PRN, but not yet sent, before this change. Without it, the Store could not send that stock.
```

- [ ] **Step 9: Commit**

```bash
git add backend/src/db/migrations/029_dispatch_instructions.sql backend/src/db/migrations/030_carry_over_instructions.sql \
  backend/tests/reset.js backend/tests/dispatch.test.js docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
git commit -m "Dispatch instructions: tables, views and carried-over stock"
```

---

### Task 2: Procurement sends from store

**Files:**
- Create: `backend/src/lib/dispatch.js`
- Modify: `backend/src/modules/procurement.routes.js` (imports at top; new routes before `module.exports`)
- Test: `backend/tests/dispatch.test.js` (append)

**Interfaces:**
- Consumes: the Task 1 views.
- Produces (`lib/dispatch.js`):
  - `round3(n) → number`
  - `lockStore(conn, storeId) → {id, name, branch_id, site_type}` (throws 400 if not a store)
  - `centralStoreOf(conn, branchId) → {id, name, branch_id} | undefined`
  - `freeStock(conn, storeId, itemIds[]) → Map<itemId, {shelf, held, free}>`
  - `instruct(conn, lines[{indentId, itemId, qty}], user) → {store, made[{id, indentId, itemId, qty}]}`
  - `releaseForGrn(conn, grnId, user) → made[]` (Task 3)
  - `readyFor(conn, storeId, indentId, itemId) → number` (Task 4)
  - `fulfil(conn, dcLineId, storeId, indentId, itemId, qty) → void` (Task 4)
- Produces (HTTP):
  - `GET /api/procurement/decide?branchId&siteId&q&show=OPEN|ALL` → `{ rows[{indent_id, doc_no, indent_date, needed_by, branch_id, site_id, site_name, site_code, item_id, item_code, item_name, uom, make_name, indented_qty, from_stock_qty, committed_qty, sent_other_qty, to_decide_qty}], stock: {[branchId]: {store, items: {[itemId]: {shelf, held, free}}}} }`
  - `POST /api/procurement/instructions {lines[{indentId, itemId, qty}]}` → 201 `{store, made[{id, ref, indentId, itemId, qty}]}`; 409 over still-to-decide or over free stock.
  - `GET /api/procurement/instructions?indentId|siteId` → instruction rows with `ref`, `doc_no`, `item_code`, `item_name`, `store_name`, `po_no`, `grn_no`, `by_name`.

- [ ] **Step 1: Append the failing tests**

Append to `backend/tests/dispatch.test.js`:

```js
describe('Procurement sends from store', () => {
  test('the decide list shows still-to-decide and the store free stock', async (t) => {
    if (!live) return t.skip('no database');
    S.prn12 = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 100 }, { itemId: S.mcb, qty: 20 }], inDays(3));
    const r = await call(U.buyer)('/procurement/decide?branchId=1');
    assert.equal(r.status, 200);
    const row = r.body.rows.find((x) => x.indent_id === S.prn12 && x.item_id === S.cable);
    assert.equal(n(row.to_decide_qty), 100);
    assert.equal(n(r.body.stock[1].items[S.cable].free), 70);
    assert.equal(r.body.stock[1].store.id, S.store);
  });

  test('more than the free stock is refused', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.buyer)('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: S.prn12, itemId: S.cable, qty: 71 }] } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
  });

  test('more than is still to decide is refused', async (t) => {
    if (!live) return t.skip('no database');
    await shelve(S.store, S.mcb, 500);
    const r = await call(U.buyer)('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: S.prn12, itemId: S.mcb, qty: 21 }] } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    await pool.query(`DELETE FROM stock_movements WHERE site_id = ? AND item_id = ?`, [S.store, S.mcb]);
  });

  test('sending 60 from store lowers free stock and to-buy at once', async (t) => {
    if (!live) return t.skip('no database');
    const r = await call(U.buyer)('/procurement/instructions', { method: 'POST', body: {
      lines: [{ indentId: S.prn12, itemId: S.cable, qty: 60 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.made[0].ref, /^INS-\d+$/);
    const f = await flow(S.prn12, S.cable);
    assert.equal(n(f.to_decide_qty), 40);
    assert.equal(n(f.to_order_qty), 40);
    const d = (await call(U.buyer)('/procurement/decide?branchId=1')).body;
    assert.equal(n(d.stock[1].items[S.cable].free), 10);
  });

  test('two buyers promising the same stock at once: one is refused', async (t) => {
    if (!live) return t.skip('no database');
    const other = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 10 }]);
    const again = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 10 }]);
    const [a, b] = await Promise.all([
      call(U.buyer)('/procurement/instructions', { method: 'POST', body: { lines: [{ indentId: other, itemId: S.cable, qty: 10 }] } }),
      call(U.buyer)('/procurement/instructions', { method: 'POST', body: { lines: [{ indentId: again, itemId: S.cable, qty: 10 }] } }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    const [[free]] = await pool.query(
      `SELECT b.qty - COALESCE(h.held_qty, 0) AS free FROM v_stock_balance b
         LEFT JOIN v_store_held h ON h.store_id = b.site_id AND h.item_id = b.item_id
        WHERE b.site_id = ? AND b.item_id = ?`, [S.store, S.cable]);
    assert.equal(n(free.free), 0, 'never below zero');
  });

  test('the same item on two BOQ lines of one PRN is one decision', async (t) => {
    if (!live) return t.skip('no database');
    const site = await siteWithBoq('Two lines test', [{ itemId: S.panel, qty: 50 }, { itemId: S.panel, qty: 50 }]);
    const r = await call(U.site)('/indents', { method: 'POST', body: {
      siteId: site.id, indentDate: today(), neededBy: inDays(9), send: true,
      lines: site.lines.map((l) => ({ boqLineId: l.boq_line_id, qty: 5 })) } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await sign(`/indents/${r.body.id}/decide`);
    const d = (await call(U.buyer)('/procurement/decide?branchId=1')).body;
    const rows = d.rows.filter((x) => x.indent_id === r.body.id && x.item_id === S.panel);
    assert.equal(rows.length, 1);
    assert.equal(n(rows[0].to_decide_qty), 10);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Same command. Expected: the new tests fail with `404` (routes missing). The Task 1 test still passes.

- [ ] **Step 3: Write `lib/dispatch.js` (the instruct half)**

Create `backend/src/lib/dispatch.js`:

```js
'use strict';
const { many, one, run } = require('../config/db');
const { conflict, badRequest } = require('./errors');
const { log } = require('./audit');

/**
 * Dispatch instructions: every rule in one place.
 * Spec: docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
 *
 * Procurement decides how a PRN item is filled. "Send from the store"
 * is an instruction; so is what a confirmed GRN brings in for a PRN.
 * The Store sends only what is instructed. Instructions are never
 * edited, and every function here runs inside its caller's
 * transaction, with the store row locked so that two people cannot
 * promise or send the same stock.
 */

const round3 = (n) => Math.round(Number(n) * 1000) / 1000;

/** Hold the store for the rest of the transaction. */
async function lockStore(conn, storeId) {
  const s = await one(
    `SELECT id, name, branch_id, site_type FROM sites WHERE id = ? FOR UPDATE`, [storeId], conn);
  if (!s || s.site_type !== 'STORE') throw badRequest('That is not a store');
  return s;
}

/** The branch's central store: the one marked central, else the first. */
function centralStoreOf(conn, branchId) {
  return one(
    `SELECT id, name, branch_id FROM sites
      WHERE branch_id = ? AND site_type = 'STORE' AND status = 'ACTIVE'
      ORDER BY is_central DESC, id LIMIT 1`, [branchId], conn);
}

/** Shelf, held and free stock of some items at a store. */
async function freeStock(conn, storeId, itemIds) {
  if (!itemIds.length) return new Map();
  const rows = await many(
    `SELECT i.id AS item_id, COALESCE(b.qty, 0) AS shelf, COALESCE(h.held_qty, 0) AS held
       FROM items i
       LEFT JOIN v_stock_balance b ON b.item_id = i.id AND b.site_id = ?
       LEFT JOIN v_store_held h    ON h.item_id = i.id AND h.store_id = ?
      WHERE i.id IN (?)`, [storeId, storeId, itemIds], conn);
  return new Map(rows.map((r) => [Number(r.item_id), {
    shelf: Number(r.shelf),
    held: Number(r.held),
    free: Math.max(round3(Number(r.shelf) - Number(r.held)), 0),
  }]));
}

/**
 * Procurement's "send from the store". All the lines or none of them.
 * Each is capped by the PRN item's still-to-decide and by the central
 * store's free stock.
 */
async function instruct(conn, lines, user) {
  const ids = [...new Set(lines.map((l) => Number(l.indentId)))];
  const prns = await many(
    `SELECT id, doc_no, site_id, branch_id, status FROM indents WHERE id IN (?)`, [ids], conn);
  if (prns.length !== ids.length) throw badRequest('One of those PRNs does not exist');
  const notOk = prns.find((p) => p.status !== 'APPROVED');
  if (notOk) throw conflict(`${notOk.doc_no} is not approved`);
  const branches = [...new Set(prns.map((p) => p.branch_id))];
  if (branches.length > 1) throw badRequest('Those PRNs are in different branches');
  const central = await centralStoreOf(conn, branches[0]);
  if (!central) throw badRequest('This branch has no store yet');
  const store = await lockStore(conn, central.id);

  // several lines for the same PRN item are one decision
  const want = new Map();
  for (const l of lines) {
    const k = `${Number(l.indentId)}:${Number(l.itemId)}`;
    want.set(k, round3((want.get(k) || 0) + Number(l.qty)));
  }
  const free = await freeStock(conn, store.id, [...new Set(lines.map((l) => Number(l.itemId)))]);
  const promised = new Map();
  const made = [];
  for (const [k, qty] of want) {
    const [indentId, itemId] = k.split(':').map(Number);
    const prn = prns.find((p) => p.id === indentId);
    const f = await one(
      `SELECT item_code, item_name, MIN(make_id) AS make_id, MIN(to_decide_qty) AS to_decide_qty
         FROM v_indent_item_flow WHERE indent_id = ? AND item_id = ?
        GROUP BY item_code, item_name`, [indentId, itemId], conn);
    if (!f) throw badRequest(`That item is not on ${prn.doc_no}`);
    const room = Number(f.to_decide_qty);
    if (qty > room + 0.0005) {
      throw conflict(
        `${f.item_code} — ${f.item_name}: ${prn.doc_no} has ${round3(room)} still to decide, `
        + `so ${qty} cannot be sent from the store.`, { indentId, itemId, available: room });
    }
    const total = round3((promised.get(itemId) || 0) + qty);
    const fr = free.get(itemId) || { free: 0 };
    if (total > fr.free + 0.0005) {
      throw conflict(
        `${f.item_code} — ${f.item_name}: ${store.name} has ${round3(fr.free)} free, `
        + `so ${total} cannot be promised.`, { itemId, available: fr.free });
    }
    promised.set(itemId, total);
    const r = await run(
      `INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, make_id,
                                          qty, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PROCUREMENT', ?)`,
      [prn.branch_id, store.id, prn.site_id, indentId, itemId, f.make_id, qty, user?.id || null], conn);
    made.push({ id: r.insertId, indentId, itemId, qty });
  }
  for (const p of prns) {
    const mine = made.filter((m) => m.indentId === p.id);
    if (mine.length) {
      await log(conn, { entity: 'PRN', entityId: p.id, docNo: p.doc_no, action: 'Sent from store',
        detail: `${mine.length} item(s) · to ${store.name}`, user });
    }
  }
  return { store: { id: store.id, name: store.name }, made };
}

module.exports = { round3, lockStore, centralStoreOf, freeStock, instruct };
```

- [ ] **Step 4: Add the three Procurement routes**

In `backend/src/modules/procurement.routes.js`, change the imports at the top from:

```js
const { many, one } = require('../config/db');
```

to:

```js
const { many, one, tx } = require('../config/db');
const { instruct, centralStoreOf, freeStock } = require('../lib/dispatch');
```

Then, immediately before `module.exports = router;`, add:

```js
/* ==================================================================
   Deciding: send from the store, or buy.
   Spec: docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
   ================================================================== */

/** Every approved PRN item still to decide, with the store's free stock. */
router.get('/decide',
  validate(z.object({
    branchId: z.coerce.number().int().positive().optional(),
    siteId: z.coerce.number().int().positive().optional(),
    q: z.string().trim().optional(),
    show: z.enum(['OPEN', 'ALL']).default('OPEN'),
  }), 'query'),
  wrap(async (req, res) => {
    const where = [`i.status = 'APPROVED'`];
    const params = [];
    if (req.query.branchId) { where.push('i.branch_id = ?'); params.push(req.query.branchId); }
    if (req.query.siteId) { where.push('i.site_id = ?'); params.push(req.query.siteId); }
    if (req.query.q) {
      where.push('(i.doc_no LIKE ? OR s.name LIKE ? OR f.item_name LIKE ? OR f.item_code LIKE ?)');
      const like = `%${req.query.q}%`;
      params.push(like, like, like, like);
    }
    if (req.query.show === 'OPEN') where.push('f.to_decide_qty > 0.0005');
    const rows = await many(
      `SELECT f.indent_id, ANY_VALUE(i.doc_no) AS doc_no, ANY_VALUE(i.indent_date) AS indent_date,
              ANY_VALUE(i.needed_by) AS needed_by, ANY_VALUE(i.branch_id) AS branch_id,
              ANY_VALUE(s.id) AS site_id, ANY_VALUE(s.name) AS site_name, ANY_VALUE(s.code) AS site_code,
              f.item_id, ANY_VALUE(f.item_code) AS item_code, ANY_VALUE(f.item_name) AS item_name,
              ANY_VALUE(f.uom) AS uom, MIN(f.make_name) AS make_name,
              SUM(f.indented_qty) AS indented_qty, MIN(f.from_stock_qty) AS from_stock_qty,
              MIN(f.committed_qty) AS committed_qty, MIN(f.sent_other_qty) AS sent_other_qty,
              MIN(f.to_decide_qty) AS to_decide_qty
         FROM v_indent_item_flow f
         JOIN indents i ON i.id = f.indent_id
         JOIN sites s   ON s.id = i.site_id
        WHERE ${where.join(' AND ')}
        GROUP BY f.indent_id, f.item_id
        ORDER BY MIN(i.needed_by) IS NULL, MIN(i.needed_by), MIN(i.indent_date), f.indent_id, MIN(f.item_name)`,
      params);
    const stock = {};
    for (const b of [...new Set(rows.map((r) => r.branch_id))]) {
      const store = await centralStoreOf(null, b);
      const items = [...new Set(rows.filter((r) => r.branch_id === b).map((r) => r.item_id))];
      const free = store ? await freeStock(null, store.id, items) : new Map();
      stock[b] = { store: store || null, items: Object.fromEntries(free) };
    }
    res.json({ rows, stock });
  })
);

/** Send from the store: instructions the Store must fulfil. Final. */
router.post('/instructions',
  validate(z.object({
    lines: z.array(z.object({
      indentId: z.coerce.number().int().positive(),
      itemId: z.coerce.number().int().positive(),
      qty: z.coerce.number().positive(),
    })).min(1).max(300),
  })),
  wrap(async (req, res) => {
    const out = await tx((conn) => instruct(conn, req.body.lines, req.user));
    res.status(201).json({
      store: out.store,
      made: out.made.map((m) => ({ ...m, ref: `INS-${m.id}` })),
    });
  })
);

/** The instructions behind a PRN or a site, and where each came from. */
router.get('/instructions',
  validate(z.object({
    indentId: z.coerce.number().int().positive().optional(),
    siteId: z.coerce.number().int().positive().optional(),
  }), 'query'),
  wrap(async (req, res) => {
    if (!req.query.indentId && !req.query.siteId) throw badRequest('Name a PRN or a site');
    const rows = await many(
      `SELECT v.*, CONCAT('INS-', v.instruction_id) AS ref, i.doc_no,
              it.code AS item_code, it.name AS item_name, st.name AS store_name,
              po.doc_no AS po_no, g.doc_no AS grn_no, u.name AS by_name
         FROM v_instruction_status v
         JOIN indents i    ON i.id = v.indent_id
         JOIN items it     ON it.id = v.item_id
         JOIN sites st     ON st.id = v.store_id
         LEFT JOIN purchase_orders po ON po.id = v.po_id
         LEFT JOIN goods_receipts g   ON g.id = v.grn_id
         LEFT JOIN users u            ON u.id = v.created_by
        WHERE ${req.query.indentId ? 'v.indent_id = ?' : 'v.site_id = ?'}
        ORDER BY v.instruction_id`, [req.query.indentId || req.query.siteId]);
    res.json(rows);
  })
);
```

- [ ] **Step 5: Run the tests and see them pass**

Same command. Expected: all tests in the two describes pass.

- [ ] **Step 6: Commit**

```bash
git add backend/src/lib/dispatch.js backend/src/modules/procurement.routes.js backend/tests/dispatch.test.js
git commit -m "Procurement: PRNs to decide, and send from store as an instruction"
```

---

### Task 3: A confirmed GRN releases to the PRNs

**Files:**
- Modify: `backend/src/lib/dispatch.js` (add `releaseForGrn`, export it)
- Modify: `backend/src/modules/purchaseorders.routes.js` (receipts route)
- Modify: `backend/src/modules/grn.routes.js` (confirm route)
- Test: `backend/tests/dispatch.test.js` (append)

**Interfaces:**
- Consumes: `lockStore`, `round3` (Task 2).
- Produces: `releaseForGrn(conn, grnId, user) → made[{id, indentId, itemId, qty}]`. `POST /purchase-orders/:id/receipts` response gains `released: number`.

- [ ] **Step 1: Append the failing tests**

```js
async function approvedPo(indentIds, deliverToId, lines) {
  const b = call(U.buyer);
  const sup = await b('/suppliers', { method: 'POST', body: { name: `Test Supplier ${Date.now()}${Math.random()}` } });
  assert.equal(sup.status, 201, JSON.stringify(sup.body));
  const po = await b('/purchase-orders', { method: 'POST', body: {
    supplierId: sup.body.id, indentIds, deliverToId, poDate: today(), submit: true,
    lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: 100 })) } });
  assert.equal(po.status, 201, JSON.stringify(po.body));
  await sign(`/purchase-orders/${po.body.id}/decide`);
  const pending = (await b(`/purchase-orders/${po.body.id}/pending`)).body;
  return { id: po.body.id, lines: pending.lines };
}
const receive = (poId, lines, confirm = true) => call(U.store)(`/purchase-orders/${poId}/receipts`, {
  method: 'POST', body: { receiptDate: today(), confirm, lines } });
const instructionsOf = async (indentId, itemId) => {
  const [rows] = await pool.query(
    `SELECT * FROM v_instruction_status WHERE indent_id = ? AND item_id = ? ORDER BY instruction_id`,
    [indentId, itemId]);
  return rows;
};

describe('a confirmed GRN releases to the PRNs', () => {
  test('soonest needed first, capped at each PRN share', async (t) => {
    if (!live) return t.skip('no database');
    S.prn15 = await approvedPrn(S.kok, [{ itemId: S.cable, qty: 30 }], inDays(10));
    // PRN/0012 still has 40 cable to decide; PRN/0015 has 30
    S.po = await approvedPo([S.prn12, S.prn15], S.store, [{ itemId: S.cable, qty: 70 }, { itemId: S.mcb, qty: 20 }]);
    const cableLine = S.po.lines.find((l) => l.item_id === S.cable);
    const r = await receive(S.po.id, [{ poLineId: cableLine.po_line_id, qty: 50 }]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const a = (await instructionsOf(S.prn12, S.cable)).filter((x) => x.source === 'GRN');
    const b = (await instructionsOf(S.prn15, S.cable)).filter((x) => x.source === 'GRN');
    assert.equal(n(a[0].qty), 40, 'PRN/0012 is needed first and gets its whole share');
    assert.equal(n(b[0].qty), 10, 'PRN/0015 gets what is left');
    const f = await flow(S.prn15, S.cable);
    assert.equal(n(f.being_bought_qty), 20);
    assert.equal(whereItIs(f), 30);
  });

  test('a draft GRN releases nothing until it is confirmed', async (t) => {
    if (!live) return t.skip('no database');
    const cableLine = S.po.lines.find((l) => l.item_id === S.cable);
    const r = await receive(S.po.id, [{ poLineId: cableLine.po_line_id, qty: 20 }], false);
    assert.equal(r.status, 201);
    assert.equal((await instructionsOf(S.prn15, S.cable)).filter((x) => x.source === 'GRN').length, 1);
    const c = await call(U.store)(`/grns/${r.body.id}/confirm`, { method: 'POST' });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const b = (await instructionsOf(S.prn15, S.cable)).filter((x) => x.source === 'GRN');
    assert.equal(b.reduce((s, x) => s + n(x.qty), 0), 30);
  });

  test('a PO delivered straight to the site releases nothing', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 5 }]);
    const po = await approvedPo([prn], S.kok.id, [{ itemId: S.panel, qty: 5 }]);
    const r = await call(U.site)(`/purchase-orders/${po.id}/receipts`, { method: 'POST', body: {
      receiptDate: today(), confirm: true, lines: [{ poLineId: po.lines[0].po_line_id, qty: 5 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await instructionsOf(prn, S.panel)).length, 0);
    assert.equal(n((await flow(prn, S.panel)).at_site_qty), 5);
  });

  test('stock received before this change is carried over', async (t) => {
    if (!live) return t.skip('no database');
    // MCB 12 of PRN/0012 arrives; then pretend it arrived before instructions existed
    const mcbLine = S.po.lines.find((l) => l.item_id === S.mcb);
    await receive(S.po.id, [{ poLineId: mcbLine.po_line_id, qty: 12 }]);
    await pool.query(`DELETE FROM dispatch_instructions WHERE indent_id = ? AND item_id = ?`, [S.prn12, S.mcb]);
    const sql = fs.readFileSync(
      path.join(__dirname, '../src/db/migrations/030_carry_over_instructions.sql'), 'utf8');
    await pool.query(sql);
    const c = await instructionsOf(S.prn12, S.mcb);
    assert.equal(c.length, 1);
    assert.equal(c[0].source, 'CARRIED');
    assert.equal(n(c[0].qty), 12);
    await pool.query(sql);   // idempotent
    assert.equal((await instructionsOf(S.prn12, S.mcb)).length, 1);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Expected: the first test fails with `a[0]` undefined (nothing released).

- [ ] **Step 3: Add `releaseForGrn` to `lib/dispatch.js`**

Before `module.exports`, add:

```js
/**
 * A confirmed GRN releases what arrived to the PRNs its PO lines were
 * bought for: soonest needed first, each up to its share of the line,
 * less what earlier GRNs already released to it. Anything left over is
 * ordinary free stock. Only a receipt at a store releases anything; at
 * a site the material is already where it is needed.
 */
async function releaseForGrn(conn, grnId, user) {
  const g = await one(
    `SELECT g.id, g.doc_no, g.po_id, g.received_at, s.site_type, s.branch_id
       FROM goods_receipts g JOIN sites s ON s.id = g.received_at WHERE g.id = ?`, [grnId], conn);
  if (!g || g.site_type !== 'STORE') return [];
  await lockStore(conn, g.received_at);
  const lines = await many(
    `SELECT gl.po_line_id, pol.item_id, SUM(gl.qty) AS qty
       FROM goods_receipt_lines gl JOIN purchase_order_lines pol ON pol.id = gl.po_line_id
      WHERE gl.grn_id = ? GROUP BY gl.po_line_id, pol.item_id`, [grnId], conn);
  const made = [];
  for (const l of lines) {
    let left = round3(l.qty);
    const shares = await many(
      `SELECT pli.indent_id, pli.qty AS share, i.site_id, i.status,
              COALESCE((SELECT SUM(di.qty) FROM dispatch_instructions di
                         WHERE di.po_line_id = pli.po_line_id AND di.indent_id = pli.indent_id
                           AND di.source = 'GRN'), 0) AS released,
              (SELECT MIN(il.make_id) FROM indent_lines il
                WHERE il.indent_id = pli.indent_id AND il.item_id = ?) AS make_id
         FROM po_line_indents pli JOIN indents i ON i.id = pli.indent_id
        WHERE pli.po_line_id = ?
        ORDER BY i.needed_by IS NULL, i.needed_by, i.indent_date, i.id`,
      [l.item_id, l.po_line_id], conn);
    for (const s of shares) {
      if (left <= 0.0005) break;
      if (s.status !== 'APPROVED') continue;
      const take = round3(Math.min(left, Number(s.share) - Number(s.released)));
      if (take <= 0.0005) continue;
      const r = await run(
        `INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, make_id,
                                            qty, source, po_id, po_line_id, grn_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'GRN', ?, ?, ?, ?)`,
        [g.branch_id, g.received_at, s.site_id, s.indent_id, l.item_id, s.make_id, take,
         g.po_id, l.po_line_id, g.id, user?.id || null], conn);
      made.push({ id: r.insertId, indentId: s.indent_id, itemId: l.item_id, qty: take });
      left = round3(left - take);
    }
  }
  if (made.length) {
    await log(conn, { entity: 'GRN', entityId: g.id, docNo: g.doc_no, action: 'Released to the store',
      detail: `${made.length} PRN item(s) ready to dispatch`, user });
  }
  return made;
}
```

and change the export line to:

```js
module.exports = { round3, lockStore, centralStoreOf, freeStock, instruct, releaseForGrn };
```

- [ ] **Step 4: Call it from both GRN routes**

In `backend/src/modules/purchaseorders.routes.js`, add near the other requires:

```js
const { releaseForGrn } = require('../lib/dispatch');
```

In the `/:id/receipts` handler, change

```js
      await log(conn, {
        entity: 'GRN', entityId: grn.insertId, docNo,
        action: req.body.confirm ? 'Received' : 'Drafted',
        detail: `against ${po.doc_no} · ${plural(req.body.lines.length, 'line')}`, user: req.user,
      });
      return { id: grn.insertId, docNo };
```

to

```js
      await log(conn, {
        entity: 'GRN', entityId: grn.insertId, docNo,
        action: req.body.confirm ? 'Received' : 'Drafted',
        detail: `against ${po.doc_no} · ${plural(req.body.lines.length, 'line')}`, user: req.user,
      });
      // what arrived for PRNs is ready for the Store to dispatch, now
      const released = req.body.confirm ? await releaseForGrn(conn, grn.insertId, req.user) : [];
      return { id: grn.insertId, docNo, released: released.length };
```

In `backend/src/modules/grn.routes.js`, add the require:

```js
const { releaseForGrn } = require('../lib/dispatch');
```

and in `router.post('/:id/confirm'`, change

```js
    await log(conn, { entity: 'GRN', entityId: g.id, docNo: g.doc_no,
      action: 'Confirmed', detail: `${plural(lines.length, 'line')} on the shelf`, user: req.user });
  });
```

to

```js
    await log(conn, { entity: 'GRN', entityId: g.id, docNo: g.doc_no,
      action: 'Confirmed', detail: `${plural(lines.length, 'line')} on the shelf`, user: req.user });
    await releaseForGrn(conn, g.id, req.user);
  });
```

- [ ] **Step 5: Run the tests and see them pass**

Expected: every test so far passes.

- [ ] **Step 6: Commit**

```bash
git add backend/src/lib/dispatch.js backend/src/modules/purchaseorders.routes.js backend/src/modules/grn.routes.js backend/tests/dispatch.test.js
git commit -m "GRN: a confirmed receipt releases bought material to its PRNs"
```

---

### Task 4: The Store sends only what is ready

**Files:**
- Modify: `backend/src/lib/dispatch.js` (add `readyFor`, `fulfil`)
- Modify: `backend/src/modules/challans.routes.js` (`writeLines`, POST, PUT, GET `/:id`)
- Modify: `backend/src/modules/store.routes.js` (`/prns`, `/issue`)
- Test: `backend/tests/dispatch.test.js` (append)

**Interfaces:**
- Consumes: `lockStore`, `round3`.
- Produces:
  - `readyFor(conn, storeId, indentId, itemId) → number`
  - `fulfil(conn, dcLineId, storeId, indentId, itemId, qty) → void`
  - `GET /store/prns` rows gain `ready_qty`, `ready_items`; `show` is `READY` (default), `PENDING` or `ALL`; totals gain `ready`.
  - `GET /store/issue` lines gain `readyQty` and `sources[{ref, source, qty, poNo, grnNo, at, by}]`, and include only lines with something ready.
  - `POST /challans` and `PUT /challans/:id` accept `transportMode ('OWN'|'HIRED')`, `transporter`, `driverPhone`, `lrNo`.
  - `GET /challans/:id` adds `transport_mode, transporter, driver_phone, lr_no, branch_name, from_location, to_location, to_code, head_name, keeper_name`.

- [ ] **Step 1: Append the failing tests**

```js
const dcLine = (indentId, itemId, qty) => ({ indentId, itemId, qty });
const challan = (lines, extra = {}) => call(U.store)('/challans', { method: 'POST', body: {
  fromSiteId: S.store, toSiteId: S.kok.id, dcDate: today(), dispatch: true, lines, ...extra } });

describe('the Store sends only what is ready', () => {
  test('PRN material nobody instructed cannot leave a store', async (t) => {
    if (!live) return t.skip('no database');
    const r = await challan([{ itemId: S.cable, qty: 1 }]);
    assert.equal(r.status, 400, JSON.stringify(r.body));
  });

  test('more than is ready is refused', async (t) => {
    if (!live) return t.skip('no database');
    // PRN/0012 cable: 60 from stock + 40 from the GRN = 100 ready
    const r = await challan([dcLine(S.prn12, S.cable, 101)]);
    assert.equal(r.status, 409, JSON.stringify(r.body));
  });

  test('a partial challan leaves the rest ready and held, with transport', async (t) => {
    if (!live) return t.skip('no database');
    const r = await challan([dcLine(S.prn12, S.cable, 50)], {
      transportMode: 'HIRED', transporter: 'Sri Balaji Transport', vehicleNo: 'TS09 AB 1234',
      driver: 'Ramesh', driverPhone: '98480 12345', lrNo: 'LR-4471' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const f = await flow(S.prn12, S.cable);
    assert.equal(n(f.ready_qty), 50);
    assert.equal(n(f.at_store_qty), 50);
    assert.equal(n(f.in_transit_qty), 50);
    assert.equal(whereItIs(f), 100);
    const dc = (await call(U.store)(`/challans/${r.body.id}`)).body;
    assert.equal(dc.transporter, 'Sri Balaji Transport');
    assert.equal(dc.lr_no, 'LR-4471');
    assert.equal(dc.to_code !== undefined, true);
  });

  test('two PRNs of one site on one challan split back to their instructions', async (t) => {
    if (!live) return t.skip('no database');
    const r = await challan([dcLine(S.prn12, S.cable, 50), dcLine(S.prn15, S.cable, 30),
      dcLine(S.prn12, S.mcb, 12)]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(n((await flow(S.prn12, S.cable)).ready_qty), 0);
    assert.equal(n((await flow(S.prn15, S.cable)).ready_qty), 0);
    assert.equal(n((await flow(S.prn12, S.mcb)).ready_qty), 0);
  });

  test('a draft claims what is ready; deleting it gives it back', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 4 }]);
    await shelve(S.store, S.panel, 4);
    await call(U.buyer)('/procurement/instructions', { method: 'POST', body: { lines: [{ indentId: prn, itemId: S.panel, qty: 4 }] } });
    const d = await challan([dcLine(prn, S.panel, 4)], { dispatch: false });
    assert.equal(d.status, 201, JSON.stringify(d.body));
    assert.equal(n((await flow(prn, S.panel)).ready_qty), 0);
    assert.equal(n((await flow(prn, S.panel)).at_store_qty), 4, 'still held: it has not left');
    assert.equal((await challan([dcLine(prn, S.panel, 1)])).status, 409);
    await call(U.store)(`/challans/${d.body.id}`, { method: 'DELETE' });
    assert.equal(n((await flow(prn, S.panel)).ready_qty), 4);
  });

  test('another store has nothing ready for these PRNs', async (t) => {
    if (!live) return t.skip('no database');
    const other = await makeStore('Transit Yard Test', false);
    const r = await call(U.store)(`/store/issue?storeId=${other}&indentIds=${S.prn12}`);
    assert.equal(r.status, 400, JSON.stringify(r.body));
  });

  test('the Store list shows ready and the sheet shows where it came from', async (t) => {
    if (!live) return t.skip('no database');
    const prn = await approvedPrn(S.kok, [{ itemId: S.panel, qty: 2 }]);
    await shelve(S.store, S.panel, 2);
    await call(U.buyer)('/procurement/instructions', { method: 'POST', body: { lines: [{ indentId: prn, itemId: S.panel, qty: 2 }] } });
    const list = (await call(U.store)(`/store/prns?storeId=${S.store}`)).body;
    const row = list.rows.find((x) => x.indent_id === prn);
    assert.equal(n(row.ready_qty), 2);
    const sheet = (await call(U.store)(`/store/issue?storeId=${S.store}&indentIds=${prn}`)).body;
    assert.equal(sheet.lines[0].readyQty, 2);
    assert.equal(sheet.lines[0].sources[0].source, 'PROCUREMENT');
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Expected: the first test gets 201 instead of 400.

- [ ] **Step 3: Add `readyFor` and `fulfil` to `lib/dispatch.js`**

Before `module.exports`, add:

```js
/** What is ready to send for one PRN item from one store. */
async function readyFor(conn, storeId, indentId, itemId) {
  const r = await one(
    `SELECT COALESCE(SUM(ready_qty), 0) AS ready FROM v_instruction_status
      WHERE store_id = ? AND indent_id = ? AND item_id = ?`, [storeId, indentId, itemId], conn);
  return Number(r.ready);
}

/** Point a challan line's quantity for one PRN at its instructions, oldest first. */
async function fulfil(conn, dcLineId, storeId, indentId, itemId, qty) {
  const open = await many(
    `SELECT instruction_id, ready_qty FROM v_instruction_status
      WHERE store_id = ? AND indent_id = ? AND item_id = ? AND ready_qty > 0.0005
      ORDER BY instruction_id`, [storeId, indentId, itemId], conn);
  let left = round3(qty);
  for (const o of open) {
    if (left <= 0.0005) break;
    const take = round3(Math.min(left, Number(o.ready_qty)));
    await run(
      `INSERT INTO dc_line_instructions (dc_line_id, instruction_id, qty) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE qty = qty + VALUES(qty)`, [dcLineId, o.instruction_id, take], conn);
    left = round3(left - take);
  }
  if (left > 0.0005) throw conflict('More than is ready cannot be sent');
}
```

and change the export line to:

```js
module.exports = {
  round3, lockStore, centralStoreOf, freeStock, instruct, releaseForGrn, readyFor, fulfil,
};
```

- [ ] **Step 4: Enforce it in the challan writer**

In `backend/src/modules/challans.routes.js`, add near the requires:

```js
const { lockStore, readyFor, fulfil } = require('../lib/dispatch');
```

At the start of `async function writeLines(conn, dcId, fromSiteId, toSiteId, lines) {`, before the `const owed = await many(` line, insert:

```js
  // From a store, only what Procurement released may go, and never
  // more than is ready (spec §7, rules 3-5). A site sending to another
  // site against a transfer request works as before.
  const sender = await one(`SELECT site_type FROM sites WHERE id = ?`, [fromSiteId], conn);
  const fromStore = sender?.site_type === 'STORE';
  if (fromStore) {
    await lockStore(conn, fromSiteId);
    if (lines.some((l) => !l.indentId && !l.trId)) {
      throw badRequest('Only what Procurement has released can go to a site: every line needs its PRN');
    }
    const asked = new Map();
    for (const l of lines.filter((x) => x.indentId)) {
      const k = `${l.indentId}:${l.itemId}`;
      asked.set(k, round3((asked.get(k) || 0) + Number(l.qty)));
    }
    for (const [k, q] of asked) {
      const [indentId, itemId] = k.split(':').map(Number);
      const ready = await readyFor(conn, fromSiteId, indentId, itemId);
      if (q > ready + 0.0005) {
        const it = await one(
          `SELECT i.code, i.name, n.doc_no FROM items i JOIN indents n ON n.id = ? WHERE i.id = ?`,
          [indentId, itemId], conn);
        throw conflict(
          `${it.code} — ${it.name}: ${round3(ready)} of ${it.doc_no} is ready to send, `
          + `so ${q} cannot go.`, { indentId, itemId, available: ready });
      }
    }
  }
```

In the `if (l.prns.length) {` block, after the `INSERT INTO dc_line_indents ... VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE qty = qty + VALUES(qty)` statement for each `p`, add:

```js
        if (fromStore) await fulfil(conn, line.insertId, fromSiteId, p.indentId, l.itemId, p.qty);
```

(Read the lines just after the `if (p.qty > room + 0.0005)` check. The `await run(... dc_line_indents ...)` for `p` sits there; put the new line directly after it, still inside the `for (const p of l.prns)` loop.)

- [ ] **Step 5: Transport fields on create and edit**

In `router.post('/'`'s zod object, after `driver: z.string().trim().max(120).optional(),`, add:

```js
    transportMode: z.enum(['OWN', 'HIRED']).optional(),
    transporter: z.string().trim().max(120).optional(),
    driverPhone: z.string().trim().max(20).optional(),
    lrNo: z.string().trim().max(40).optional(),
```

and change its insert from

```js
        `INSERT INTO delivery_challans (doc_no, branch_id, from_site_id, to_site_id, dc_date,
                                        status, vehicle_no, driver, note, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [docNo, from.branch_id, from.id, to.id, b.dcDate, b.dispatch ? 'DISPATCHED' : 'DRAFT',
         b.vehicleNo || null, b.driver || null, b.note || null, req.user?.id || null], conn);
```

to

```js
        `INSERT INTO delivery_challans (doc_no, branch_id, from_site_id, to_site_id, dc_date,
                                        status, vehicle_no, driver, transport_mode, transporter,
                                        driver_phone, lr_no, note, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [docNo, from.branch_id, from.id, to.id, b.dcDate, b.dispatch ? 'DISPATCHED' : 'DRAFT',
         b.vehicleNo || null, b.driver || null, b.transportMode || null, b.transporter || null,
         b.driverPhone || null, b.lrNo || null, b.note || null, req.user?.id || null], conn);
```

In `router.put('/:id'`'s zod object, add the same four fields, and change its update to:

```js
      await run(
        `UPDATE delivery_challans SET dc_date = COALESCE(?, dc_date),
                vehicle_no = COALESCE(?, vehicle_no), driver = COALESCE(?, driver),
                transport_mode = COALESCE(?, transport_mode), transporter = COALESCE(?, transporter),
                driver_phone = COALESCE(?, driver_phone), lr_no = COALESCE(?, lr_no),
                note = COALESCE(?, note) WHERE id = ?`,
        [b.dcDate ?? null, b.vehicleNo ?? null, b.driver ?? null, b.transportMode ?? null,
         b.transporter ?? null, b.driverPhone ?? null, b.lrNo ?? null, b.note ?? null, dc.id], conn);
```

- [ ] **Step 6: The slip's details on `GET /challans/:id`**

In `router.get('/:id'`, after `if (!dc) throw notFound('No such challan');`, add:

```js
  // what the driver's slip needs beyond the challan itself
  const slip = await one(
    `SELECT dc.transport_mode, dc.transporter, dc.driver_phone, dc.lr_no,
            b.name AS branch_name, f.location AS from_location,
            t.location AS to_location, t.code AS to_code,
            hu.name AS head_name, ku.name AS keeper_name
       FROM delivery_challans dc
       JOIN branches b ON b.id = dc.branch_id
       JOIN sites f    ON f.id = dc.from_site_id
       JOIN sites t    ON t.id = dc.to_site_id
       LEFT JOIN users hu ON hu.id = t.head_user_id
       LEFT JOIN users ku ON ku.id = t.keeper_user_id
      WHERE dc.id = ?`, [dc.dc_id]);
```

and change `res.json({ ...dc, lines, acks, prns, events,` to `res.json({ ...dc, ...slip, lines, acks, prns, events,`.

- [ ] **Step 7: Ready on the Store's list and sheet**

In `backend/src/modules/store.routes.js`, `router.get('/prns'`:
- change `show: z.enum(['PENDING', 'ALL']).default('PENDING'),` to `show: z.enum(['READY', 'PENDING', 'ALL']).default('READY'),`
- change `if (req.query.show === 'PENDING') where.push('p.to_deliver_qty > 0.0005');` to:

```js
    if (req.query.show === 'PENDING') where.push('p.to_deliver_qty > 0.0005');
    if (req.query.show === 'READY') where.push('COALESCE(rd.ready_qty, 0) > 0.0005');
```

- in the SELECT, after the `can_send_qty` subquery's closing `AS can_send_qty`, add a comma and:

```sql
              COALESCE(rd.ready_qty, 0) AS ready_qty, COALESCE(rd.ready_items, 0) AS ready_items
```

- change `FROM v_indent_pipeline p\n         JOIN sites s ON s.id = p.site_id` to:

```sql
         FROM v_indent_pipeline p
         JOIN sites s ON s.id = p.site_id
         LEFT JOIN (SELECT indent_id, SUM(ready_qty) AS ready_qty,
                           COUNT(DISTINCT CASE WHEN ready_qty > 0.0005 THEN item_id END) AS ready_items
                      FROM v_instruction_status WHERE store_id = ? GROUP BY indent_id) rd
           ON rd.indent_id = p.indent_id
```

- change the params `[store.id, ...params]` to `[store.id, store.id, ...params]`
- in `totals`, add `ready: rows.reduce((t, r) => t + Number(r.ready_qty), 0),`

In `router.get('/issue'`:
- in the `siteId` branch, change `WHERE p.site_id = ? AND p.status = 'APPROVED' AND p.to_deliver_qty > 0.0005` to:

```sql
          WHERE p.site_id = ? AND p.status = 'APPROVED'
            AND EXISTS (SELECT 1 FROM v_instruction_status v
                         WHERE v.indent_id = p.indent_id AND v.store_id = ? AND v.ready_qty > 0.0005)
```

  and its params `[req.query.siteId]` to `[req.query.siteId, store.id]`.
- change `if (!prns.length) throw badRequest('Nothing is outstanding on those PRNs');` to `if (!prns.length) throw badRequest('Nothing is ready to send on those PRNs');`
- replace the `const lines = await many(` query with:

```js
    const lines = await many(
      `SELECT f.indent_id, i.doc_no, i.needed_by,
              f.item_id, f.make_id, f.item_code, f.item_name, f.uom, f.make_name,
              f.indented_qty, f.issued_qty, f.in_transit_qty, f.at_site_qty, f.to_deliver_qty,
              rd.ready_qty
         FROM v_indent_item_flow f
         JOIN indents i ON i.id = f.indent_id
         JOIN (SELECT indent_id, item_id, SUM(ready_qty) AS ready_qty FROM v_instruction_status
                WHERE store_id = ? GROUP BY indent_id, item_id) rd
           ON rd.indent_id = f.indent_id AND rd.item_id = f.item_id
        WHERE f.indent_id IN (?) AND rd.ready_qty > 0.0005
        ORDER BY f.item_name, i.needed_by IS NULL, i.needed_by, i.doc_no`,
      [store.id, prns.map((p) => p.indent_id)]);
    if (!lines.length) throw badRequest('Nothing is ready to send on those PRNs');
    const sources = await many(
      `SELECT v.instruction_id, v.indent_id, v.item_id, v.source, v.ready_qty, v.created_at,
              po.doc_no AS po_no, g.doc_no AS grn_no, u.name AS by_name
         FROM v_instruction_status v
         LEFT JOIN purchase_orders po ON po.id = v.po_id
         LEFT JOIN goods_receipts g   ON g.id = v.grn_id
         LEFT JOIN users u            ON u.id = v.created_by
        WHERE v.store_id = ? AND v.indent_id IN (?) AND v.ready_qty > 0.0005
        ORDER BY v.instruction_id`, [store.id, prns.map((p) => p.indent_id)]);
```

- in the `lines.map((l) => {` return object, after `toDeliverQty: Number(l.to_deliver_qty),`, add:

```js
          readyQty: Number(l.ready_qty),
          sources: sources
            .filter((s) => s.indent_id === l.indent_id && s.item_id === l.item_id)
            .map((s) => ({ ref: `INS-${s.instruction_id}`, source: s.source, qty: Number(s.ready_qty),
              poNo: s.po_no, grnNo: s.grn_no, at: s.created_at, by: s.by_name })),
```

- [ ] **Step 8: Run the whole file and see it pass**

Expected: `# fail 0`.

- [ ] **Step 9: Confirm the old suite did not get worse**

```bash
DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=root DB_PASSWORD= DB_SSL=false DB_NAME_TEST=ajp_testcode_test AUTH=off npm test 2>&1 | grep -E "^# (pass|fail)"
```

Expected: `# fail` ≤ 149 (the pre-existing failures). If it is higher, compare `node --test tests/<file>` for the store, flow and transfers suites against `main` and fix any regression caused here before committing.

- [ ] **Step 10: Commit**

```bash
git add backend/src/lib/dispatch.js backend/src/modules/challans.routes.js backend/src/modules/store.routes.js backend/tests/dispatch.test.js
git commit -m "Store: dispatch only what is ready, merge PRNs of a site, transport on the challan"
```

---

### Task 5: Procurement screen, "PRNs to decide"

**Files:**
- Create: `frontend/src/pages/procurement/Decide.jsx`
- Modify: `frontend/src/App.jsx` (import, `SECTIONS.procure`, route)
- Modify: `frontend/src/pages/Procurement.jsx` (`?prns=` pre-ticks)

**Interfaces:**
- Consumes: `GET /procurement/decide`, `POST /procurement/instructions` (Task 2).
- Produces: route `/procurement/decide`; menu entry "PRNs to decide", first under Procurement.

- [ ] **Step 1: Write the screen**

Create `frontend/src/pages/procurement/Decide.jsx`:

```jsx
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { api, qty, dmy, withBranch, canWrite, plural } from '../../api';
import { useApi, Card, Empty, Loading, ErrorNote, Code, useToast } from '../../components/ui';
import { PrnLink } from '../../components/StorePrn';

/**
 * PRNs to decide: Procurement's daily review.
 *
 * For every approved PRN item still undecided, send it from the central
 * store's free stock (an instruction the Store must fulfil, and final),
 * or buy it (the buying sheet, as before). Free stock is what is on the
 * shelf less what earlier instructions already hold, so the same stock
 * can never be promised twice.
 */
export default function Decide() {
  const { branchId } = useApp();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [send, setSend] = useState({});
  const [busy, setBusy] = useState(false);
  const path = withBranch(`/procurement/decide${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`, branchId);
  const { data, error, loading, reload } = useApi(path, [path]);
  const may = canWrite('/procurement/instructions');

  const rows = data?.rows || [];
  const key = (r) => `${r.indent_id}:${r.item_id}`;
  const prns = useMemo(() => {
    const by = new Map();
    for (const r of rows) {
      const p = by.get(r.indent_id) || { ...r, items: [] };
      p.items.push(r);
      by.set(r.indent_id, p);
    }
    return [...by.values()];
  }, [rows]);

  const stockOf = (r) => data?.stock?.[r.branch_id]?.items?.[r.item_id] || { shelf: 0, held: 0, free: 0 };
  const storeOf = (r) => data?.stock?.[r.branch_id]?.store;
  const typedFor = (r) => rows.filter((x) => x.item_id === r.item_id && x.branch_id === r.branch_id)
    .reduce((t, x) => t + (Number(send[key(x)]) || 0), 0);
  // the most this row can take: its own still-to-decide, and whatever
  // free stock the other rows on the page have not already taken
  const room = (r) => Math.max(0, Math.min(Number(r.to_decide_qty),
    stockOf(r).free - (typedFor(r) - (Number(send[key(r)]) || 0))));
  const lines = rows.filter((r) => Number(send[key(r)]) > 0)
    .map((r) => ({ indentId: r.indent_id, itemId: r.item_id, qty: Number(send[key(r)]) }));
  const bad = rows.find((r) => Number(send[key(r)]) > room(r) + 0.0005);

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post('/procurement/instructions', { lines });
      toast(`${plural(r.made.length, 'item')} sent to ${r.store.name}. It is the Store's to dispatch now.`, 'ok');
      setSend({});
      reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };

  return (
    <>
      <PageHead title="PRNs to decide"
        sub="For each item: send it from the store's free stock, or buy it. What is sent from the store becomes the Store's to dispatch, and cannot be taken back."
        actions={may && (
          <button className="btn pri" disabled={busy || !lines.length || !!bad} onClick={save}>
            {lines.length ? `Send ${plural(lines.length, 'item')} from store` : 'Send from store'}
          </button>
        )} />
      <div className="page-body">
        {error && <ErrorNote error={error} onRetry={reload} />}
        <div className="searchbar">
          <input className="inp" type="search" placeholder="PRN, site or item" value={q}
            onChange={(e) => setQ(e.target.value)} />
          {data && <span className="n">{plural(prns.length, 'PRN')} to decide</span>}
        </div>
        {bad && (
          <div className="banner bad">
            <b>{bad.item_name}</b>: more than the free stock or the PRN's still-to-decide is typed.
          </div>
        )}
        {loading && !data ? <Loading what="PRNs" /> : !prns.length ? (
          <Card><Empty icon="check" title="Nothing to decide">
            Every approved PRN item is either sent from the store or on a purchase order.
          </Empty></Card>
        ) : prns.map((p) => (
          <Card key={p.indent_id}
            title={<><PrnLink id={p.indent_id}><Code>{p.doc_no}</Code></PrnLink> · {p.site_name}</>}
            sub={`${p.needed_by ? `Needed by ${dmy(p.needed_by)}` : 'No needed-by date'} · raised ${dmy(p.indent_date)}`
              + (storeOf(p) ? ` · free stock is ${storeOf(p).name}'s` : ' · this branch has no store')}
            actions={may && (
              <Link className="btn sm" to={`/procurement?prns=${p.indent_id}`}>Buy the rest</Link>
            )}>
            <div className="tw">
              <table style={{ minWidth: 820 }}>
                <thead>
                  <tr>
                    <th>Item</th><th className="rt">Asked for</th><th className="rt">Sent from store</th>
                    <th className="rt">On PO</th><th className="rt">Still to decide</th>
                    <th className="rt">Store free</th><th className="rt" style={{ width: 170 }}>Send from store</th>
                  </tr>
                </thead>
                <tbody>
                  {p.items.map((r) => {
                    const free = stockOf(r).free;
                    const max = room(r);
                    return (
                      <tr key={key(r)}>
                        <td>{r.item_name}<small><Code>{r.item_code}</Code> · {r.uom}{r.make_name ? ` · ${r.make_name}` : ''}</small></td>
                        <td className="rt mono">{qty(r.indented_qty)}</td>
                        <td className="rt mono">{Number(r.from_stock_qty) ? qty(r.from_stock_qty) : '—'}</td>
                        <td className="rt mono">{Number(r.committed_qty) ? qty(r.committed_qty) : '—'}</td>
                        <td className="rt mono"><b>{qty(r.to_decide_qty)}</b></td>
                        <td className="rt mono" style={{ color: free > 0 ? undefined : 'var(--faint)' }}>
                          {free > 0 ? qty(free) : 'None'}
                        </td>
                        <td className="rt">
                          {may && free > 0 ? (
                            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                              <input className="inp rt" type="number" min="0" step="any" inputMode="decimal"
                                style={{ width: 90 }} placeholder="0" value={send[key(r)] ?? ''}
                                aria-label={`Send ${r.item_name} from store for ${r.doc_no}`}
                                onChange={(e) => setSend((s) => ({ ...s, [key(r)]: e.target.value }))} />
                              <button type="button" className="btn sm ghost" disabled={max <= 0}
                                onClick={() => setSend((s) => ({ ...s, [key(r)]: String(Math.round(max * 1000) / 1000) }))}>
                                All {qty(max)}
                              </button>
                            </span>
                          ) : <span style={{ color: 'var(--faint)' }}>Buy</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
```

- [ ] **Step 2: Menu entry and route**

In `frontend/src/App.jsx`:
- add after `import Procurement from './pages/Procurement';`: `import Decide from './pages/procurement/Decide';`
- in `SECTIONS`, section `procure`, change `{ to: '/procurement', icon: 'cart', label: 'To buy' },` to:

```js
      { to: '/procurement/decide', icon: 'flow', label: 'PRNs to decide', end: true },
      { to: '/procurement', icon: 'cart', label: 'To buy', end: true },
```

- after `<Route path="/procurement" element={<Procurement />} />`, add `<Route path="/procurement/decide" element={<Decide />} />`

- [ ] **Step 3: "Buy the rest" pre-ticks the PRN on To buy**

In `frontend/src/pages/Procurement.jsx`, change `const [picked, setPicked] = useState([]);` to:

```js
  // "Buy the rest" from PRNs to decide arrives with ?prns=12,15 ticked
  const [picked, setPicked] = useState(() => (new URLSearchParams(window.location.search).get('prns') || '')
    .split(',').map(Number).filter(Boolean));
```

- [ ] **Step 4: Build**

```bash
cd ~/Desktop/ajpowertestcode/frontend && npx vite build 2>&1 | grep -E "error|✓ built"
```

Expected: `✓ built`.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/procurement/Decide.jsx frontend/src/App.jsx frontend/src/pages/Procurement.jsx
git commit -m "Procurement: PRNs to decide screen"
```

---

### Task 6: Store screens, transport and the PDF slip

**Files:**
- Create: `frontend/src/components/challanPdf.js`
- Modify: `frontend/package.json` (dependencies `jspdf`, `jspdf-autotable`)
- Modify: `frontend/src/pages/Store.jsx` (`Prns`, `IssueSheet`)
- Modify: `frontend/src/pages/Challans.jsx` (detail: slip button, transport rows)
- Modify: `frontend/src/App.jsx` (label "PRNs to dispatch")

**Interfaces:**
- Consumes: `/store/prns` `ready_qty` and `ready_items`; `/store/issue` `readyQty` and `sources`; `POST /challans` transport fields; `GET /challans/:id` slip fields (Task 4).
- Produces: `downloadChallanPdf(dcId: number) → Promise<void>` (saves `<doc no with / as ->.pdf`).

- [ ] **Step 1: Install the PDF library**

```bash
cd ~/Desktop/ajpowertestcode/frontend && npm install jspdf jspdf-autotable
```

- [ ] **Step 2: Write the slip**

Create `frontend/src/components/challanPdf.js`:

```js
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { api, dmy, qty } from '../api';

/**
 * The delivery challan the driver carries, as a PDF: who sent it, where
 * it is going, how it travels, what is on the lorry, and three places to
 * sign. No rates or values. Spec §6.
 */
export async function downloadChallanPdf(dcId) {
  const dc = await api.get(`/challans/${dcId}`);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 14;
  const ink = () => pdf.setTextColor(20);
  const muted = () => pdf.setTextColor(110);

  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); ink();
  pdf.text('AJ Power Solutions', M, 18);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); muted();
  pdf.text(`${dc.branch_name || ''} branch`, M, 23);
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13); ink();
  pdf.text('DELIVERY CHALLAN', W - M, 18, { align: 'right' });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10);
  pdf.text(`${dc.doc_no}   ${dmy(dc.dc_date)}`, W - M, 23, { align: 'right' });
  pdf.setDrawColor(40); pdf.line(M, 27, W - M, 27);

  const col = (W - 2 * M) / 3;
  const block = (x, title, rows) => {
    let y = 34;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); muted();
    pdf.text(title.toUpperCase(), x, y);
    y += 5;
    for (const [label, value] of rows) {
      if (!value) continue;
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); muted();
      pdf.text(label, x, y);
      pdf.setFontSize(9.5); ink();
      const wrapped = pdf.splitTextToSize(String(value), col - 26);
      pdf.text(wrapped, x + 24, y);
      y += 5 * wrapped.length;
    }
    return y;
  };
  const y1 = block(M, 'From', [['Store', dc.from_name], ['Location', dc.from_location]]);
  const y2 = block(M + col, 'To', [
    ['Site', `${dc.to_name}${dc.to_code ? ` (${dc.to_code})` : ''}`], ['Location', dc.to_location],
    ['Site head', dc.head_name], ['Store keeper', dc.keeper_name]]);
  const y3 = block(M + 2 * col, 'Transport', [
    ['Mode', dc.transport_mode === 'HIRED' ? 'Hired' : dc.transport_mode === 'OWN' ? 'Own vehicle' : ''],
    ['Transporter', dc.transporter], ['Vehicle', dc.vehicle_no], ['Driver', dc.driver],
    ['Phone', dc.driver_phone], ['LR / e-way', dc.lr_no]]);

  autoTable(pdf, {
    startY: Math.max(y1, y2, y3) + 4,
    head: [['Sl', 'Item code', 'Description', 'Make', 'Unit', 'Qty', 'For PRN']],
    body: dc.lines.map((l, i) => [i + 1, l.item_code, l.item_name, l.make_name || '', l.uom,
      qty(l.sent_qty), (l.against || '').replace(/: [\d.,]+/g, '')]),
    styles: { fontSize: 9, cellPadding: 2 },
    headStyles: { fillColor: [31, 42, 58] },
    columnStyles: { 0: { cellWidth: 9 }, 5: { halign: 'right' } },
    margin: { left: M, right: M },
  });

  let y = pdf.lastAutoTable.finalY + 6;
  pdf.setFontSize(9); ink();
  pdf.text(`${dc.lines.length} line${dc.lines.length === 1 ? '' : 's'}`, M, y);
  if (dc.note) { y += 5; pdf.text(pdf.splitTextToSize(`Note: ${dc.note}`, W - 2 * M), M, y); }

  let sy = Math.max(y + 24, H - 40);
  if (sy > H - 20) { pdf.addPage(); sy = 40; }
  const sw = (W - 2 * M - 16) / 3;
  ['Store in-charge', 'Driver', 'Received at site (name, date)'].forEach((t, i) => {
    const x = M + i * (sw + 8);
    pdf.line(x, sy, x + sw, sy);
    pdf.setFontSize(8); muted(); pdf.text(t, x, sy + 4); ink();
  });
  pdf.save(`${dc.doc_no.replace(/\//g, '-')}.pdf`);
}
```

- [ ] **Step 3: "PRNs to dispatch" list**

In `frontend/src/App.jsx`, change `{ to: '/store/prns', icon: 'inbox', label: 'PRNs to fulfil' },` to `{ to: '/store/prns', icon: 'inbox', label: 'PRNs to dispatch' },`.

In `frontend/src/pages/Store.jsx`, `Prns()`:
- change `useState({ q: '', siteId: '', show: 'PENDING', sort: 'needed' })` to `useState({ q: '', siteId: '', show: 'READY', sort: 'needed' })`
- change `<PageHead title="PRNs to fulfil"` and its `sub` to:

```jsx
      <PageHead title="PRNs to dispatch"
        sub={data ? `What Procurement has released to ${data.store.name}, PRN by PRN. Tick PRNs of one site to put what is ready on one challan.` : ''}
```

- change the Show `<select>` options to:

```jsx
                <option value="READY">Something ready to send</option>
                <option value="PENDING">Not delivered in full</option>
                <option value="ALL">Include delivered in full</option>
```

- in the stats, change the `canSend` Stat to:

```jsx
            <Stat n={qty(data.totals.ready)} label="units ready to send" one="unit ready to send" />
```

- in the table head, change `<th className="rt">Still to deliver</th>` and `<th className="rt">In stock to send</th>` to `<th className="rt">Ready to send</th>` and `<th className="rt">Not yet ready</th>`.
- in each row, make the checkbox `disabled={!Number(r.ready_qty)}`, and replace the two cells showing `to_deliver_qty` and `can_send_qty` with:

```jsx
                        <td className="rt mono">
                          {Number(r.ready_qty) ? <b>{qty(r.ready_qty)}</b> : '—'}
                          {Number(r.ready_items) > 0 && <small>{plural(r.ready_items, 'item')}</small>}
                        </td>
                        <td className="rt mono" style={{ color: 'var(--muted)' }}>
                          {Math.max(Number(r.to_deliver_qty) - Number(r.in_transit_qty) - Number(r.ready_qty), 0) > 0.0005
                            ? qty(Math.max(Number(r.to_deliver_qty) - Number(r.in_transit_qty) - Number(r.ready_qty), 0))
                            : '—'}
                        </td>
```

- change the row's `Dispatch` link to render only when `Number(r.ready_qty) > 0`.
- change the "Dispatch these" banner text `{qty(chosen.reduce((t, r) => t + Number(r.to_deliver_qty), 0))} units still to deliver between them.` to `{qty(chosen.reduce((t, r) => t + Number(r.ready_qty), 0))} units ready between them.`
- change the empty state title and text to `No PRN has anything ready` / `When Procurement sends an item from the store, or a purchase order arrives, it appears here.`

- [ ] **Step 4: The dispatch sheet: ready only, transport, slip**

In `IssueSheet()`:
- add the import at the top of `Store.jsx`: `import { downloadChallanPdf } from '../components/challanPdf';`
- change `useState({ dcDate: today(), vehicleNo: '', driver: '', note: '' })` to:

```js
useState({ dcDate: today(), transportMode: 'OWN', transporter: '', vehicleNo: '', driver: '', driverPhone: '', lrNo: '', note: '' })
```

- in `save`, add to the posted body after `driver: head.driver || undefined,`:

```js
        transportMode: head.transportMode,
        transporter: head.transportMode === 'HIRED' ? head.transporter || undefined : undefined,
        driverPhone: head.driverPhone || undefined,
        lrNo: head.lrNo || undefined,
```

  and before `nav(`/challans/${r.id}`);` add:

```js
      if (dispatch) await downloadChallanPdf(r.id).catch(() => toast('The challan is saved; download the slip from its page', ''));
```

- in `fillAll`, change `const take = Math.min(l.toDeliverQty, left[l.itemId]);` to `const take = Math.min(l.readyQty, left[l.itemId]);`
- add a guard beside `over`: `const beyond = (data?.lines || []).filter((l) => Number(send[key(l)]) > l.readyQty + 0.0005);` and disable both save buttons when `beyond.length > 0`, with a banner `<Banner kind="bad">More than is ready is typed for {beyond.map((l) => `${l.itemCode} on ${l.prnNo}`).join(', ')}.</Banner>`.
- in the table head, change `Still to deliver` to `Ready`, and in the row change `<td className="rt mono"><b>{qty(l.toDeliverQty)}</b></td>` to:

```jsx
                          <td className="rt mono"><b>{qty(l.readyQty)}</b>
                            <small style={{ whiteSpace: 'normal' }}>
                              {l.sources.map((s) => (s.source === 'PROCUREMENT'
                                ? `${qty(s.qty)} from stock (Procurement${s.by ? `, ${s.by}` : ''}, ${dmy(s.at)})`
                                : s.source === 'GRN' ? `${qty(s.qty)} from ${s.poNo} received ${dmy(s.at)}`
                                  : `${qty(s.qty)} carried over`)).join(' · ')}
                            </small>
                          </td>
```

- replace the vehicle/driver/note rows of the header card (the `DateField` row and the two `row2` rows after it) with:

```jsx
            <div className="row2">
              <DateField label="Dispatch date" value={head.dcDate}
                onChange={(e) => setHead((h) => ({ ...h, dcDate: e.target.value }))} />
              <Field label="Transport">
                <select className="inp" value={head.transportMode}
                  onChange={(e) => setHead((h) => ({ ...h, transportMode: e.target.value }))}>
                  <option value="OWN">Own vehicle</option>
                  <option value="HIRED">Hired</option>
                </select>
              </Field>
            </div>
            <div className="row2">
              {head.transportMode === 'HIRED' ? (
                <Field label="Transporter">
                  <input className="inp" value={head.transporter}
                    onChange={(e) => setHead((h) => ({ ...h, transporter: e.target.value }))} />
                </Field>
              ) : <div />}
              <Field label="Vehicle number">
                <input className="inp code" value={head.vehicleNo} placeholder="e.g. TS09 AB 1234" spellCheck={false} autoComplete="off"
                  onChange={(e) => setHead((h) => ({ ...h, vehicleNo: e.target.value }))} />
              </Field>
            </div>
            <div className="row2">
              <Field label="Driver's name">
                <input className="inp" value={head.driver}
                  onChange={(e) => setHead((h) => ({ ...h, driver: e.target.value }))} />
              </Field>
              <Field label="Driver's phone">
                <input className="inp" type="tel" inputMode="tel" value={head.driverPhone}
                  onChange={(e) => setHead((h) => ({ ...h, driverPhone: e.target.value }))} />
              </Field>
            </div>
            <div className="row2">
              <Field label="LR / e-way bill number">
                <input className="inp code" value={head.lrNo}
                  onChange={(e) => setHead((h) => ({ ...h, lrNo: e.target.value }))} />
              </Field>
              <Field label="Note">
                <input className="inp" value={head.note}
                  onChange={(e) => setHead((h) => ({ ...h, note: e.target.value }))} />
              </Field>
            </div>
```

- change the banner text under the PRN chips to: `Only what Procurement has released is here. Each PRN keeps its own row; rows for the same item draw on one shelf. What you do not send now stays ready for the next challan.`
- change the back button label `PRNs to fulfil` to `PRNs to dispatch`, and `Fill from stock` to `Fill what is ready`.
- change the empty-state title to `Nothing is ready on those PRNs`.
- change the PRN chip line `· {qty(p.to_deliver_qty)} still to deliver` to `· PRN`.

- [ ] **Step 5: The challan page**

In `frontend/src/pages/Challans.jsx`:
- add `import { downloadChallanPdf } from '../components/challanPdf';`
- change `<button className="btn" onClick={dcSlip}><Icon name="print" size={14} />Print challan</button>` to:

```jsx
            <button className="btn" onClick={() => downloadChallanPdf(data.dc_id).catch((e) => toast(e.message, 'bad'))}>
              <Icon name="download" size={14} />Driver's slip (PDF)
            </button>
```

  (If `toast` is not already defined in that component, add `const toast = useToast();` at its top; `useToast` is already imported.)
- delete the now-unused `dcSlip` function and remove `printDoc` from the `download` import only if nothing else in the file uses it (`ackSlip` and `slip` do, so keep it).
- after the `Driver` row in the details table, add:

```jsx
                    {data.driver_phone && (
                      <tr><td style={{ color: 'var(--muted)' }}>Driver's phone</td><td className="mono">{data.driver_phone}</td></tr>
                    )}
                    {data.transport_mode && (
                      <tr><td style={{ color: 'var(--muted)' }}>Transport</td>
                        <td>{data.transport_mode === 'HIRED' ? `Hired${data.transporter ? ` · ${data.transporter}` : ''}` : 'Own vehicle'}</td></tr>
                    )}
                    {data.lr_no && (
                      <tr><td style={{ color: 'var(--muted)' }}>LR / e-way bill</td><td><Code>{data.lr_no}</Code></td></tr>
                    )}
```

- [ ] **Step 6: Build**

```bash
cd ~/Desktop/ajpowertestcode/frontend && npx vite build 2>&1 | grep -E "error|✓ built"
```

Expected: `✓ built`.

- [ ] **Step 7: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/components/challanPdf.js \
  frontend/src/pages/Store.jsx frontend/src/pages/Challans.jsx frontend/src/App.jsx
git commit -m "Store: PRNs to dispatch, ready-only sheet, transport and the driver's PDF slip"
```

---

### Task 7: Site sees where it is

**Files:**
- Modify: `frontend/src/pages/Indents.jsx` (`FLOW` and the `PrnItems` row cells)

**Interfaces:**
- Consumes: `v_indent_item_flow` columns in `GET /indents/:id` → `flow` (Task 1).

- [ ] **Step 1: Five words, five columns**

In `frontend/src/pages/Indents.jsx`, change

```js
const FLOW = [
  ['ordered_qty', 'PO raised'], ['received_qty', 'Received at central store'],
  ['in_transit_qty', 'On the road'], ['at_site_qty', 'Received at site'],
  ['to_deliver_qty', 'Pending'],
];
```

to

```js
// where each item is, in five words that add up to what was asked for
// (spec §4): waiting for Procurement, being bought, at the store, on the
// road, received
const FLOW = [
  ['to_decide_qty', 'Waiting for Procurement'], ['being_bought_qty', 'Being bought'],
  ['at_store_qty', 'At the store'], ['in_transit_qty', 'On the road'], ['at_site_qty', 'Received'],
];
```

In `PrnItems`, replace the whole `{sent && ( <> ... </> )}` block inside the item row (the five `<td>` cells starting with `{cell(it.f.ordered_qty)}` and ending with the `to_deliver_qty` cell) with:

```jsx
                  {sent && FLOW.map(([k]) => (
                    <td key={k} className="rt mono">{n(it.f[k]) ? <b>{qty(it.f[k])}</b> : '—'}</td>
                  ))}
```

- [ ] **Step 2: Build**

```bash
cd ~/Desktop/ajpowertestcode/frontend && npx vite build 2>&1 | grep -E "error|✓ built"
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/Indents.jsx
git commit -m "PRN: where each item is, in five words"
```

---

### Task 8: Trial data, end-to-end check, push

**Files:**
- Create: `backend/scripts/trial-data.mjs`

**Interfaces:**
- Consumes: the whole API with logins on.

- [ ] **Step 1: Write the trial data script**

Create `backend/scripts/trial-data.mjs`:

```js
#!/usr/bin/env node
/**
 * Trial data for "Procurement decides, the Store dispatches".
 *
 * Talks to a RUNNING API, with logins on, as the seeded people, so every
 * rule is applied exactly as the screens would apply it. Never run by
 * setup or on deploy.
 *
 *   API_URL=http://localhost:4000/api node scripts/trial-data.mjs
 *
 * Refuses anything but localhost unless ALLOW_REMOTE=1 is set as well.
 * Leaves: PRNs waiting for Procurement, items sent from stock, a PO part
 * received (released to the Store automatically), and one challan with
 * transport details. Safe to re-run: sites that exist are skipped.
 */
const API = process.env.API_URL;
if (!API) { console.error('Set API_URL, e.g. API_URL=http://localhost:4000/api'); process.exit(1); }
const host = new URL(API).hostname;
if (!['localhost', '127.0.0.1'].includes(host) && process.env.ALLOW_REMOTE !== '1') {
  console.error(`Refusing to write trial data to ${host}. Set ALLOW_REMOTE=1 to mean it.`);
  process.exit(1);
}
const PASSWORD = process.env.TRIAL_PASSWORD || 'ajpower@123';
const tokens = {};
async function call(who, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${who} ${method} ${path} → ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
const login = async (who, email) => {
  tokens[who] = (await call(null, 'POST', '/auth/login', { email, password: PASSWORD })).token;
};
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const sign = async (path) => {
  const a = await call('gm', 'POST', path, { action: 'APPROVED' });
  if (!a.done) await call('mgmt', 'POST', path, { action: 'APPROVED' });
};

await login('plan', 'suresh@ajpower.test');
await login('gm', 'kavya@ajpower.test');
await login('mgmt', 'deepak@ajpower.test');
await login('site', 'ravi@ajpower.test');
await login('site2', 'vikram@ajpower.test');
await login('store', 'imran@ajpower.test');
await login('buyer', 'prakash@ajpower.test');
const people = await call('plan', 'GET', '/users');
const id = (email) => people.find((u) => u.email === email).id;

const stores = await call('store', 'GET', '/store/stores?branchId=1');
const central = stores.find((s) => s.is_central) || stores[0];
if (!central) throw new Error('Hyderabad has no store');
const stock = (await call('store', 'GET', `/store/stock?storeId=${central.id}`)).rows
  .filter((r) => Number(r.qty) >= 40).slice(0, 3);
if (stock.length < 3) throw new Error('The central store needs three items with at least 40 in stock');
const toBuy = [];
for (const q of ['mcb', 'panel']) {
  const hit = (await call('plan', 'GET', `/items/search?q=${q}`))
    .find((it) => !stock.some((s) => s.item_id === it.id) && !toBuy.includes(it.id));
  toBuy.push(hit.id);
}
const [s1, s2, s3] = stock.map((s) => s.item_id);
const [b1, b2] = toBuy;

const clients = await call('plan', 'GET', '/masters/clients?branchId=1');
const existing = await call('plan', 'GET', '/sites');

async function siteWithBoq(name, clientId, items, head, keeper) {
  const found = existing.find((s) => s.name === name);
  if (found) { console.log('exists', name); return null; }
  const site = await call('plan', 'POST', '/sites', {
    name, branchId: 1, clientId, headUserId: id(head), keeperUserId: id(keeper), gmUserId: id('kavya@ajpower.test'),
    location: name.split(',')[0], startDate: today(), targetCompletion: inDays(365) });
  const wo = await call('plan', 'POST', '/work-orders', {
    siteId: site.id, clientWoNo: `TRIAL/${site.code}`, woDate: today(),
    lines: items.map((itemId, n) => ({ description: `Trial scope ${n + 1}`, uom: "No's", qty: 500, supplyRate: 1000, instRate: 200 })) });
  const { boqId } = await call('plan', 'POST', '/boq/prepare', { workOrderId: wo.id });
  const sheet = await call('plan', 'GET', `/boq/${boqId}`);
  for (const [n, w] of sheet.woLines.entries()) {
    await call('plan', 'PUT', `/boq/${boqId}/wo-line/${w.wo_line_id}`, { estQty: Number(w.qty), items: [{ itemId: items[n], itemQty: 1 }] });
  }
  await call('plan', 'POST', `/boq/${boqId}/submit`, { overAllow: true, overPct: 25 });
  await sign(`/boq/${boqId}/decide`);
  const lines = await call('site', 'GET', `/indents/boq/${boqId}/lines`);
  console.log('site', site.code, name);
  return { ...site, lines };
}
async function prn(site, who, wants, neededBy) {
  const r = await call(who, 'POST', '/indents', { siteId: site.id, indentDate: today(), neededBy, send: true,
    lines: wants.map(([itemId, qty]) => ({ boqLineId: site.lines.find((l) => l.item_id === itemId).boq_line_id, qty })) });
  await sign(`/indents/${r.id}/decide`);
  console.log('PRN', r.docNo);
  return r.id;
}

const kok = await siteWithBoq('Kokapet residential towers (trial)', clients[0].id, [s1, s2, s3, b1, b2],
  'ravi@ajpower.test', 'vikram@ajpower.test');
const gac = await siteWithBoq('Gachibowli IT park, tower B (trial)', (clients[1] || clients[0]).id, [s1, s2],
  'vikram@ajpower.test', 'ravi@ajpower.test');
if (!kok || !gac) { console.log('Trial sites already exist; nothing more to do.'); process.exit(0); }

const free1 = Number(stock[0].qty);
const p1 = await prn(kok, 'site', [[s1, Math.round(free1 * 0.6) + 20], [s2, 10], [b1, 20]], inDays(4));
const p2 = await prn(kok, 'site', [[s3, 15], [b2, 2]], inDays(12));
const p3 = await prn(gac, 'site2', [[s1, 5], [s2, 5]], inDays(8));

// Procurement: part from stock, the rest to buy; PRN p2 left to decide
const made = await call('buyer', 'POST', '/procurement/instructions', { lines: [
  { indentId: p1, itemId: s1, qty: Math.round(free1 * 0.6) },
  { indentId: p1, itemId: s2, qty: 10 },
  { indentId: p3, itemId: s1, qty: 5 },
] });
console.log('sent from store', made.made.map((m) => m.ref).join(', '));

const sup = await call('buyer', 'POST', '/suppliers', { name: 'Trial Electricals Pvt Ltd', contactName: 'Anand', contactPhone: '98490 11223' })
  .catch(async () => (await call('buyer', 'GET', '/suppliers')).find((s) => s.name === 'Trial Electricals Pvt Ltd'));
const po = await call('buyer', 'POST', '/purchase-orders', {
  supplierId: sup.id, indentIds: [p1], deliverToId: central.id, poDate: today(), expectedDate: inDays(5), submit: true,
  lines: [{ itemId: s1, qty: 20, rate: 950 }, { itemId: b1, qty: 20, rate: 420 }] });
await sign(`/purchase-orders/${po.id}/decide`);
console.log('PO', po.docNo);

const pending = await call('store', 'GET', `/purchase-orders/${po.id}/pending`);
const grn = await call('store', 'POST', `/purchase-orders/${po.id}/receipts`, {
  receiptDate: today(), supplierDc: 'TE/2231', confirm: true,
  lines: pending.lines.map((l) => ({ poLineId: l.po_line_id, qty: l.item_id === b1 ? 12 : Number(l.pending_qty) })) });
console.log('GRN', grn.docNo, `released ${grn.released}`);

const sheet = await call('store', 'GET', `/store/issue?storeId=${central.id}&indentIds=${p1}`);
const dc = await call('store', 'POST', '/challans', {
  fromSiteId: central.id, toSiteId: kok.id, dcDate: today(), dispatch: true,
  transportMode: 'HIRED', transporter: 'Sri Balaji Transport', vehicleNo: 'TS09 UB 4471',
  driver: 'Ramesh', driverPhone: '98480 55120', lrNo: 'LR-2231',
  lines: sheet.lines.map((l, n) => ({ indentId: l.indentId, itemId: l.itemId,
    qty: n === 0 ? Math.max(1, Math.floor(l.readyQty / 2)) : l.readyQty })) });
console.log('Challan', dc.docNo);
console.log('Done.');
```

- [ ] **Step 2: Run everything end to end on a scratch database**

```bash
cd ~/Desktop/ajpowertestcode/backend
export DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=root DB_PASSWORD= DB_SSL=false DB_NAME=ajp_testcode_ui PORT=4000
node src/db/setup.js && (node src/index.js &) && sleep 3
API_URL=http://localhost:4000/api node scripts/trial-data.mjs
cd ../frontend && npx vite --port 5173 &
```

Expected script output ends with `Challan DC/…` and `Done.`. Then check in a browser at http://localhost:5173:
- as `prakash@ajpower.test`: "PRNs to decide" lists the undecided PRN, with free stock;
- as `imran@ajpower.test`: "PRNs to dispatch" shows ready quantities, the sheet shows "from stock" / "from PO … received" lines, the challan page shows transport, and "Driver's slip (PDF)" downloads a PDF with the AJ Power header, To, Transport, material, and no rates;
- as `ravi@ajpower.test`: the PRN shows the five words, adding up per item.

Stop both servers and drop the scratch databases afterwards:

```bash
kill $(lsof -tiTCP:4000 -sTCP:LISTEN) $(lsof -tiTCP:5173 -sTCP:LISTEN)
mysql -u root -e "DROP DATABASE IF EXISTS ajp_testcode_ui; DROP DATABASE IF EXISTS ajp_testcode_test;"
```

- [ ] **Step 3: Commit and push the branch**

```bash
cd ~/Desktop/ajpowertestcode
git add backend/scripts/trial-data.mjs
git commit -m "Trial data for the dispatch flow, run by hand against a local API"
git push -u origin feature/dispatch-instructions
```

---

## Self-review

- **Spec coverage.** §2 decisions 1–3: Tasks 1–2. Decision 4 (final): no edit or delete route exists. Decision 5: Task 4. Decision 6: Task 3. Decision 7: Tasks 4 and 6. Decision 8: Tasks 1 and 7. Decision 9: Tasks 4 and 6. Decision 10: migration 030 plus the Global Constraints. §5: Task 3. §7 rules 1–6: Tasks 2 and 4. §8 data: Task 1. §9 API: Tasks 2–4. §10 frontend: Tasks 5–7. §12 testing: the tests in Tasks 1–4, plus Task 8 Step 2.
- **Placeholders.** None. Every code step has its code; two edits in existing files are described by their exact surrounding code where the file is long (Task 4 Step 4, Task 6 Steps 3–5).
- **Names across tasks.** `readyQty`, `sources`, `ready_qty`, `ready_items`, `to_decide_qty`, `at_store_qty`, `being_bought_qty` and `downloadChallanPdf` are used identically wherever they appear.
- **Review Focus.** Each of the five lines has its test: two buyers (Task 2), draft deleted (Task 4), another store (Task 4), carried over (Task 3), the same item on two lines (Task 2).
