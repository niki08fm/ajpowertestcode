# AJ Power ERP — Backend Architecture

> For business rules, read `docs/DOMAIN_*.md`.
> For the full workflow narrative, read `APPLICATION_WORKFLOW_AND_USER_JOURNEY.md`.

---

## Stack

- **Node.js** (CommonJS `'use strict'`) + **Express 4**
- **MySQL 8.4** via `mysql2` connection pool
- **Zod** for request validation
- **No ORM** — raw SQL everywhere
- Port **4000**, all routes prefixed with `/api`

---

## Directory Layout

```
backend/src/
├── app.js              ← Express app, CORS, route mounting
├── index.js            ← HTTP server, graceful shutdown
├── config/
│   ├── db.js           ← MySQL pool + helpers: many, one, run, tx
│   └── env.js          ← All env vars with defaults (auth, trialPassword, sessionDays, DB_SSL)
├── db/
│   ├── migrations/     ← 001_schema.sql → 029_project_manager.sql
│   ├── seeds/          ← 001_reference (3 branches, users, clients), 002_items (2607 items)
│   ├── openingStock.js ← One-time central store opening stock loader
│   └── setup.js        ← Boot-time migration + seed runner (idempotent, --fresh flag)
├── lib/
│   ├── access.js       ← Role write rules + site scope enforcement + filterBody
│   ├── approvals.js    ← Two-level approval chain engine (BOQ/PRN/PO/BILL/COMPARISON)
│   ├── audit.js        ← Append-only audit_log writer
│   ├── docNo.js        ← Document number generator (FY-aware, row-locked)
│   ├── errors.js       ← HTTP error helpers: conflict, notFound, badRequest, forbidden, unauthorized
│   ├── normKey.js      ← String normalization for duplicate guards
│   ├── password.js     ← scrypt hash/verify + SHA-256 token digest
│   ├── rates.js        ← Rate stamping engine
│   ├── words.js        ← plural() utility
│   └── woImport.js     ← Excel/CSV Work Order parser
├── middleware/
│   ├── currentUser.js  ← JWT Bearer token auth (X-User-Id fallback when AUTH=off)
│   ├── error.js        ← Global error handler + 404 handler
│   └── validate.js     ← Zod validation wrapper + async wrap helper
├── modules/            ← 26 route controller files (one per domain)
└── routes/
    └── index.js        ← Mounts auth (public first), then currentUser, then access.enforce,
                          then all 26 prefixes
```

---

## Route Mounting Order (`routes/index.js`)

```
/auth (public)          ← login endpoint, no session needed
currentUser middleware  ← attaches req.user from JWT token
access.enforce          ← role + site scope checks (when AUTH=on)
/auth (signed-in)       ← logout, me, password change
/admin                  ← Management only
/whoami, /users         ← inline
... all other modules
```

This means every route except `POST /auth/login` requires a valid session.

---

## Database Helpers (`config/db.js`)

Always use these. Never call `pool.query` directly.

```js
const { many, one, run, tx } = require('../config/db');

const rows  = await many(`SELECT * FROM items WHERE category_id = ?`, [catId]);
const item  = await one(`SELECT * FROM items WHERE id = ?`, [id]);
const res   = await run(`INSERT INTO indents ...`, [...values]);
// res.insertId, res.affectedRows

const newId = await tx(async (conn) => {
  const r = await run(`INSERT INTO ...`, [...], conn);
  await run(`INSERT INTO audit_log ...`, [...], conn);
  return r.insertId;
});
// tx auto-commits on success, auto-rolls-back on throw
```

Pass `conn` as third arg to `many/one/run` when inside a transaction.

---

## Authentication (`lib/password.js`, `middleware/currentUser.js`)

**No bcrypt or jsonwebtoken packages.** Auth uses Node's native `crypto` module only.

```js
const { hash, verify, newToken, digest } = require('../lib/password');

// Hash a password (scrypt, 64-byte key, 16-byte random salt)
// Stored as: "scrypt$<salt hex>$<key hex>"
const h = await hash('ajpower@123');

// Verify on login (timing-safe comparison)
const ok = await verify(plain, storedHash);

// Generate a new session token (32 random bytes = 64-char hex string)
const rawToken = newToken();

// SHA-256 of the token — what is stored in user_sessions.token_hash
const tokenHash = digest(rawToken);
```

`currentUser.js` reads `Authorization: Bearer <64-hex-char token>`, computes `digest(token)`, looks up `user_sessions WHERE token_hash = ? AND expires_at > NOW() AND is_active = 1`, and attaches `req.user`. With `AUTH=off` it falls back to `X-User-Id` header (test suites only).

**Session lifecycle:**
- Login: insert into `user_sessions` (raw token sent to browser, only digest stored). Purges expired sessions.
- Logout: delete the session row by digest.
- Password change: deletes all OTHER sessions for the user (keeps current session alive).
- Admin disabling a user or changing their password: purges ALL sessions.
- Sessions expire after `SESSION_DAYS` days (default 7).

---

## Access Control (`lib/access.js`)

```js
const { ROLES, canWrite, scopeOf, enforce, describe } = require('../lib/access');
```

Three things enforced on every request:

1. **Writes** — POST/PUT/PATCH/DELETE must match a `WRITES` rule for the role. First match wins (narrow rules first).
2. **Sites** — a site named in the path/query/body must be one the person can see (`scopeOf()` returns `siteIds` Set or `null` for all).
3. **Rows** — lists sent to a GM/Site/PM login drop rows of sites they cannot see (`filterBody()`).

`describe(user, scope)` returns the `access` object sent to the browser: `{role, overseer, siteIds, keeperOf, writes}`.

`access.writes` is an array of `[patternSource, allowed]` pairs — the frontend asks the same question the server will, so a button only appears to the right role.

---

## Two-Level Approval Chain (`lib/approvals.js`)

Five document types pass through it: `PRN`, `PO`, `BILL`, `COMPARISON`, `AMENDMENT`. A BOQ needs no approval; its old chains are only read. Two more types (`EXPENSE`, `TRANSFER`) use single-signature routing through their own modules — they do NOT go through `lib/approvals.js`.

```js
const { open, decide, trail, isApproved, canSign } = require('../lib/approvals');

// Inside a tx, when a document is submitted:
await open(conn, { docType: 'PRN', docId, docNo, branchId, siteId, userId, raisedBy });

// When an approver acts:
const result = await decide(conn, { docType: 'PRN', docId, action: 'APPROVED', userId, note });
// result: { done, returned, level, levels }
// done === true → the document has cleared all levels → set it to APPROVED/LOCKED/RAISED

// Read the trail for display:
const t = await trail('PRN', indentId, req.user.id);
// t: { status, level, levels, steps, waitingOn, waitingOnNames, canApprove, events }
```

**PRN routing rule** — worked out at `open()` time:
- Site has a PM and raiser is NOT the PM → 1 level (PM only).
- Otherwise → 2 levels (GM → Management).

**COMPARISON routing**: no site behind it → both levels go to Management (any two different Management users).

The module that owns the document calls `open()` on submit and `decide()` on approve/return, then checks `result.done` and sets its own status. The chain never writes document status.

**The `/approvals` route module** aggregates all pending documents into one inbox. It has NO `/decide` endpoint. The frontend `Approvals.jsx` maps each document type to its own endpoint:
```js
const ENDPOINT = {
  PRN: (id) => `/indents/${id}/decide`,
  BOQ: (id) => `/boq/${id}/decide`,
  COMPARISON: (id) => `/comparisons/${id}/decide-approval`,
  PO: (id) => `/purchase-orders/${id}/decide`,
  BILL: (id) => `/bills/${id}/decide`,
  EXPENSE: (id) => `/expenses/${id}/decide`,
  TRANSFER: (id) => `/transfers/${id}/decide`,
};
```

---

## Alerts Module (`modules/alerts.routes.js`)

No stored alerts — computed live from views on every request. Five kinds:

| Kind | Trigger |
|------|---------|
| `NOT_SIGNED` | Challan in transit for 24h+ without acknowledgement |
| `SHORT_DELIVERY` | Challan partially acknowledged (`PART_ACK`) |
| `PRN_LATE` | Approved PRN past `needed_by`, material not fully at site |
| `PRN_NOT_ORDERED` | Approved PRN past `needed_by`, some qty not on any PO |
| `PO_LATE` | Approved PO past `expected_date`, pending qty > 0 |

Role-based visibility enforced by the route: Management/GM see all; Store sees challan/PRN alerts; Procurement sees unordered/PO alerts.

`GET /alerts/count` is the badge endpoint — polled every 60 seconds by the shell.

---

## Desk Module (`modules/desk.routes.js`)

`GET /desk/:dept` — one endpoint for all 6 departments. Returns:

```js
{
  dept: 'plan',
  tiles: [{ key, label, n, tone?, money?, to }],
  needs: [{ kind, ref, title, detail, severity, late, to, amount? }],
  trends: [{
    key, title, sub, bucket, unit,
    lines: [{ key, label, tone }],
    series: [{ bucket, ...values }],
  }],
}
```

- `tiles` link to list screens; `tone: 'bad'`/`'warn'` drives the colour.
- `needs` sorted worst-first (severity bad > warn, then by days late).
- `trends` use weekly buckets for site/store/planning; monthly for procure/billing/reports.
- `unit: 'money'` vs `'count'` tells the frontend how to format the Y axis.

Site desk requires `?siteId=`, store desk requires `?storeId=`.

---

## Validation & Error Helpers

```js
const { validate, wrap } = require('../middleware/validate');
const { z } = require('zod');
const { conflict, notFound, badRequest, forbidden, unauthorized } = require('../lib/errors');

router.post('/items',
  validate(z.object({
    name: z.string().trim().min(2),
    categoryId: z.coerce.number().int().positive(),
  })),
  wrap(async (req, res) => {
    if (exists) throw conflict('Already exists', { existingId: 5 }); // 409
    throw notFound('Not found');      // 404
    throw badRequest('qty must > 0'); // 400
    throw forbidden('Not your site'); // 403
    throw unauthorized();             // 401
  })
);

// For query params:
validate(z.object({ branchId: z.coerce.number().optional() }), 'query')
```

---

## Audit Logging (`lib/audit.js`)

Every write must log to `audit_log`. The table is append-only — never UPDATE or DELETE it.

```js
const { log } = require('../lib/audit');

await tx(async (conn) => {
  const r = await run(`INSERT INTO indents ...`, [...], conn);
  await log(conn, {
    entity: 'INDENT', entityId: r.insertId,
    docNo: 'IND/25-26/0001',
    action: 'Created',
    detail: 'Raised against BOQ/25-26/0001',
    user: req.user,
  });
  return r.insertId;
});
```

---

## Document Numbering (`lib/docNo.js`)

```js
const { nextDocNo, fyOf } = require('../lib/docNo');

// Must be called inside a transaction — uses FOR UPDATE row lock
const docNo = await nextDocNo(conn, 'IND', new Date());
// → "IND/25-26/0007"

fyOf('2026-08-01')  // → '26-27'
fyOf('2025-02-01')  // → '24-25'
```

Format: `{TYPE}/{FY}/{####}` — FY resets at April 1, sequence is per doc_type per FY.

---

## Route Module Pattern

```js
'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { log } = require('../lib/audit');
const { notFound } = require('../lib/errors');

router.get('/', wrap(async (req, res) => {
  res.json(await many(`SELECT * FROM ...`));
}));

router.post('/',
  validate(z.object({ name: z.string().min(1) })),
  wrap(async (req, res) => {
    const id = await tx(async (conn) => {
      const r = await run(`INSERT INTO ...`, [...], conn);
      await log(conn, { entity: 'X', entityId: r.insertId, action: 'Created', user: req.user });
      return r.insertId;
    });
    res.status(201).json({ id });
  })
);

module.exports = router;
```

To add a new module: create the file in `modules/`, then add `router.use('/prefix', require('../modules/myfeature.routes'))` to `src/routes/index.js`.

---

## Migration System

- `setup.js` reads `db/migrations/` in filename order, tracks applied files in `schema_migrations`.
- `--fresh` drops the DB and starts clean (used by `npm run db:reset`).
- Seeds run when the items table is empty; demo user inserts in migrations 027/029 are idempotent.
- `setup.js` also assigns the trial password to any active user with `password_hash IS NULL`.

**Writing a new migration:**
1. Create `db/migrations/030_my_feature.sql`.
2. Start with `SET FOREIGN_KEY_CHECKS = 0;`, end with `SET FOREIGN_KEY_CHECKS = 1;`.
3. Use `CREATE TABLE IF NOT EXISTS` and `CREATE OR REPLACE VIEW`.
4. Never edit an existing migration — always add a new numbered file.

---

## Key Database Views

| View | What it answers |
|------|----------------|
| `v_stock_balance` | Current qty and avg_rate at any store/site |
| `v_stock_movement` | Human-readable movement ledger |
| `v_boq_line_status` | est_qty / indented / consumed / balance per BOQ line |
| `v_indent_item_flow` | ordered / received / in-transit / at-site per indent item |
| `v_indent_pipeline` | Stage summary per indent (AWAITING_PO → AT_SITE) |
| `v_po_line_status` | Ordered vs received per PO line |
| `v_po_status` | PO header with stage and delivery state |
| `v_dc_status` | Challan state: DISPATCHED / IN_TRANSIT / ACKNOWLEDGED |
| `v_consumption_event` | Issues (+) and returns (−) as signed ledger |
| `v_person_outstanding` | What each named person currently holds |
| `v_site_expense` | Expense with `outcome`, `cost_amount`, `disallowed_amount` |
| `v_cost_event` | Material + approved expenses on one cost ledger |
| `v_billing_line` | contracted / indented / billed / billable / to-bill per WO line |
| `v_bill_line` | Bill lines with `previous_qty` for RA format |
| `v_bill_status` | Bill header + supply/inst/total values |
| `v_site_revenue` | Raised bills only — revenue side of P&L |

---

## Key Tables Added Since Old Repo

| Table | Migration | Purpose |
|-------|-----------|---------|
| `approval_chains` | 026 | One row per document in the approval workflow |
| `approval_chain_events` | 026 | Append-only event log per chain (SUBMITTED / APPROVED / RETURNED) |
| `user_sessions` | 028 | Active login sessions (token_hash stored, never raw token) |
| `sites.pm_user_id` | 029 | Project Manager assignment per site |
| `users.password_hash` | 028 | scrypt hash of the user's password |
| `users.last_login_at` | 028 | Timestamp of most recent sign-in |
| `boqs.status LOCKED` | 026 | Added LOCKED to the BOQ status enum |
