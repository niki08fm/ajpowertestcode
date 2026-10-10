# AJ Power ERP — Project Status

> Last updated: September 2026

---

## Overall Maturity

| Layer | Status |
|-------|--------|
| Database schema (28 migrations on disk + 029 documented) | ✅ Complete |
| Backend API — all departments | ✅ Complete (26 route modules) |
| Frontend shell & design system | ✅ Stable |
| Planning dept UI | ✅ Complete |
| Site dept UI | ✅ Complete |
| Store dept UI | ✅ Complete (+ challan PDF download via jsPDF) |
| Procure dept UI | ✅ Complete (two screens: Pending PRNs + To buy) |
| Reports dept UI | ✅ Complete |
| Billing (backend ✅, frontend ✅) | ✅ Complete |
| Transfers (site-to-site sourcing) | ✅ Complete |
| Two-level approval chain | ✅ Complete |
| Authentication / Login (scrypt sessions) | ✅ Complete — scrypt + SHA-256, no bcrypt/JWT libs |
| Admin — Users & access | ✅ Complete |
| Alerts (overdue / anomaly) | ✅ Complete — 5 kinds, computed live |
| Per-department Desk (tiles, needs, trends) | ✅ Backend complete all 6 depts; Planning Desk active in UI |
| Project Manager role | ✅ Complete (migration 029 file absent from disk — see note) |
| Pune branch | ✅ Added (migration 025) |
| Challan PDF generation | ✅ Complete — jsPDF + jspdf-autotable in `components/challanPdf.js` |
| Demo / seed data | ✅ Complete (2 seed files + idempotent user inserts in migrations) |
| Desk routes for Site/Store/Procure/Billing/Reports | ⚠️ Backend done; SPA routes redirect to home (parked) |
| Per-department separate routes/login | ❌ Not started — single SPA, single login |
| Permission / role enforcement (backend) | ✅ `lib/access.js` enforces writes + site scope |
| Accounts department | ❌ Not started |

> **Migration 029 note**: `029_project_manager.sql` is documented but does not exist on disk. The `pm_user_id` column on `sites` and the Meera Iyer user are present in the live DB (applied before the file was removed or merged earlier). Do not re-create this migration — it would fail on `ALTER TABLE sites ADD COLUMN pm_user_id` which already exists.

---

## What Is Fully Working

### Auth (`/auth`, `/admin`)
- **No bcrypt or jsonwebtoken packages** — uses Node's native `crypto` module only.
- Password storage: scrypt (64-byte key, 16-byte random salt), stored as `scrypt$<salt>$<key>`.
- Session token: 32 random bytes (64 hex chars). Only its SHA-256 digest is stored in `user_sessions`.
- `POST /auth/login` returns `{token, user, access}`. `access.writes` is the write-rule list for the frontend canWrite() pre-flight check.
- `POST /auth/logout` deletes the session row by token digest.
- `GET /auth/me` checks token, returns current user + access descriptor.
- `POST /auth/password` verifies current password, updates hash, **deletes all OTHER sessions** (keeps the current one alive).
- `PATCH /admin/users/:id` — changing password or setting `isActive=false` **purges ALL sessions** for that user.
- Admin self-protection: you cannot revoke your own Management role or disable your own account.
- For GM assignments: removing a site's GM is refused unless a replacement is given simultaneously.
- `setup.js` gives every passwordless active user the trial password (`ajpower@123`) on startup.

### Two-Level Approvals (`/approvals`, `lib/approvals.js`)
- **7 document types** handled in the Approvals inbox: BOQ, PRN, COMPARISON, PO, BILL (5 chained) + EXPENSE, TRANSFER (2 single-signature, not chained).
- Five chained types go through `lib/approvals.js`. Two unchained types route to their own decision endpoints.
- The `/approvals` module has NO `/decide` endpoint — the frontend maps each type to its own document endpoint (`/indents/:id/decide`, `/expenses/:id/decide`, etc.).
- Level 1: GM of the site. Level 2: any Management user who did not sign level 1.
- **PRN exception**: if raised by someone other than the site's Project Manager, goes to PM only (1 level). Raised by the PM themselves → full GM + Management chain.
- Sending back resets the chain to level 1 on resubmit.
- `GET /approvals` — documents on the signed-in user's desk (returns `{rows, totals: {waiting, byType, overTwoDays, oldestDays, value}}`).
- `GET /approvals/count` — just the badge number (polled every minute by the bell).
- `GET /approvals/decided` — documents this user has decided, last 60 days (configurable).
- Frontend `Approvals.jsx` and `Decided` cover both views.

### Planning (`/sites`, `/boq`, `/items`, `/planning/*`)
- Sites + stores with client, branch, head, project manager, keeper, GM.
- Inline client creation with duplicate guard.
- Work Order upload from Excel/CSV.
- BOQ preparation: item recipes per WO line, overrun policies.
- BOQ amendments with proportional quantity recalculation.
- BOQ approval via two-level chain (DRAFT → SUBMITTED → LOCKED).
- Item master — 2,607 pre-seeded electrical items.
- Planning Desk with board state (NOWO, NOBOQ, DRAFT, RETURNED, AMEND, LOCKED).

### Site (`/indents`, `/site/*`)
- Indent lifecycle: DRAFT → SUBMITTED → APPROVED / RETURNED.
  - On a PM-assigned site: to PM (1 level). Otherwise: GM → Management.
- BOQ rollup on approval.
- Site store inbox: acknowledge delivery challans (full or partial).
- Site stock view (quantities only, no rates).
- Issue material to named field workers (keeper only).
- Return unused material (person-based).
- Transactions, Audit (by item or person), Consumption views.
- Expenses: claim → submit → approve / reject / return / cut.
- Transfers: send material to another site; reorder what was lent.

### Store (`/store`, `/grns`, `/challans`)
- Store desk with pending action counts.
- GRN desk: receive supplier shipments, stamp unit rate from PO.
- PRN queue: approved indents needing dispatch.
- Delivery Challan creation and dispatch.
- **Challan PDF download** — `components/challanPdf.js` uses jsPDF + jspdf-autotable to generate an A4 PDF with company header, From/To/Transport columns, line-item table (no rates), and three signature lines. Saved as `{dc.doc_no}.pdf`.
- Stock and movement views.
- Site-to-site transfer requests (raised by store, answered by sending site).

### Procure (`/procurement`, `/comparisons`, `/purchase-orders`, `/suppliers`)
- **Two screens in Procurement**: `/procurement` (Pending PRNs — approved indents awaiting procurement action) and `/procurement/to-buy` (item-level buy list consolidated across sites). Both render `<Procurement>` with different `mode` props.
- Supplier quotation comparison with landed cost.
- Justification required when not selecting lowest landed cost.
- PO creation + two-level GM/Management approval workflow.
- Supplier master.

### Billing (`/billing`, `/billing/bills`)
- Billing sheet per site: contracted / indented / billed / to-bill per WO line.
- RA bill creation (DRAFT → RAISED → CANCELLED via two-level chain).
- Bills list with totals and filters.
- Revenue feeds `v_site_revenue` → P&L.

### Reports (`/reports/expense`, `/reports/pl`)
- Expense report: material consumed (rate-stamped) + labour + other.
- Statement / Charts toggle.
- P&L: gross profit from raised bills only.
- All filters shareable via URL.

### Alerts (`/alerts`)
- **5 alert kinds**, all computed live (no stored alerts):
  - `NOT_SIGNED` — challan in transit for 24h+ without site acknowledgement
  - `SHORT_DELIVERY` — challan partially acknowledged (`PART_ACK`)
  - `PRN_LATE` — approved PRN past its `needed_by` date, material not fully at site
  - `PRN_NOT_ORDERED` — approved PRN past `needed_by`, some qty not on any PO
  - `PO_LATE` — approved PO past `expected_date`, pending qty > 0
- Shown to Management, General Manager, Store, and Procurement (role-filtered).
- `GET /alerts` — full list with `branchId` filter.
- `GET /alerts/count` — count only; polled every 60 seconds by the bell.

### Desk (`/desk/:dept`)
- Backend: `GET /desk/:dept` supports `plan`, `site`, `store`, `procure`, `billing`, `reports`.
- Returns `{tiles, needs, trends}`:
  - `tiles` — counts (and money totals) linking to the relevant list screen
  - `needs` — specific documents needing action, sorted worst/latest first
  - `trends` — time-series (weekly or monthly) for chart rendering
- **Active in UI**: only `/desk/plan` renders the Planning Desk. Routes `/desk/site`, `/desk/store`, `/desk/procure`, `/desk/billing`, `/desk/reports` redirect to home (parked — the backend and `pages/Desk.jsx` are fully implemented).
- `pages/Desk.jsx` is a rich generic implementation with tiles, Waffle, Gauge, Histogram, Treemap, RadialBars, StackedBars, HeatStrip, Funnel, Bullet, and a documents needs table.

---

## Roles & What Each Sees

| Role | Email (trial) | Access |
|------|---------------|--------|
| Management | management1@, management2@ | Every dept, view-only. Signs level 2. Makes logins. |
| General Manager | generalmanager@ | Same, but only their GM sites. Signs level 1. |
| Planning | planning@ | Sites, BOQ, clients, stores, item master. |
| Project Manager | projectmanager@ | Site dept on their projects. Approves PRNs raised there (sole approver). |
| Site | site1@, site2@ | Their own sites. Issue material only as store keeper. |
| Store | store@ | PRNs, GRNs, challans, stock, movement. |
| Procurement | procurement1@, procurement2@ | To buy, comparisons, orders, suppliers. |
| Billing | billing1@, billing2@ | Billing sheets and bills. |

All emails are `@ajpower.test`.

---

## Database Migration State

| # | File | What it adds |
|---|------|-------------|
| 001 | schema.sql | Core tables: branches, users, clients, sites, work_orders, BOQ, items |
| 002 | views.sql | Initial derived views |
| 003 | consumption.sql | stock_movements, issues, returns |
| 004 | amend_at_wo_line.sql | BOQ amendment tracking at WO line level |
| 005 | site_gm.sql | GM enforcement CHECK constraint on sites |
| 006 | indent_sheet.sql | Indent flow views |
| 007 | rollup_fix.sql | BOQ rollup deduplication |
| 008 | procurement.sql | suppliers, stock_movements, comparisons, purchase_orders, GRN |
| 009 | procurement_views.sql | Procurement derived views |
| 010 | po_approval.sql | PO approval workflow + po_events |
| 011 | comparison_views.sql | Landed cost comparison views |
| 012 | store.sql | Central store tables, delivery_challans |
| 013 | store_views.sql | Stock balance views |
| 014 | grn.sql | Goods Receipt Note tables |
| 015 | flow_rounding.sql | DECIMAL precision fixes |
| 016 | issue_return.sql | consumptions + stock_returns reshape |
| 017 | issue_return_views.sql | Consumption event views |
| 018 | return_by_person.sql | Dropped consumption_id FK from stock_returns |
| 019 | expenses.sql | site_expenses, expense_categories |
| 020 | expense_views.sql | v_site_expense, v_cost_event |
| 021 | expense_kind.sql | LABOUR / OTHER kind on categories |
| 022 | billing.sql | bills, bill_lines tables |
| 023 | billing_views.sql | v_billing_line, v_bill_line, v_bill_status, v_site_revenue |
| 024 | transfers.sql | site-to-site transfer requests (store-initiated) |
| 025 | pune_branch.sql | Pune branch (idempotent INSERT) |
| 026 | two_level_approval.sql | approval_chains + approval_chain_events tables; BOQ LOCKED status |
| 027 | second_management_user.sql | Deepak Shetty (E006) — second Management signatory |
| 028 | logins.sql | password_hash + last_login_at on users; user_sessions table |
| 029 | project_manager.sql | pm_user_id on sites; Meera Iyer (Project Manager) seed user |

---

## Backend Route Map

All 26 modules mounted in `src/routes/index.js`:

| Prefix | Module | Notes |
|--------|--------|-------|
| `/auth` | `auth.routes` (public + signed-in halves) | Login, logout, me, password |
| `/admin` | `admin.routes` | Management only: user CRUD, site assignments |
| `/whoami` | inline | Who the token says you are |
| `/users` | inline | Active user list for pickers |
| `/masters` | `masters.routes` | branches, uoms, categories, clients |
| `/items` | `items.routes` | Item master |
| `/sites` | `sites.routes` | |
| `/work-orders` | `workorders.routes` | |
| `/boq` | `boq.routes` | |
| `/indents` | `indents.routes` | |
| `/progress` | `progress.routes` | BOQ line status |
| `/suppliers` | `suppliers.routes` | |
| `/procurement` | `procurement.routes` | |
| `/purchase-orders` | `purchaseorders.routes` | |
| `/comparisons` | `comparisons.routes` | |
| `/store` | `store.routes` | |
| `/challans` | `challans.routes` | |
| `/transfers` | `transfers.routes` | |
| `/approvals` | `approvals.routes` | Two-level chain reads + decide |
| `/desk` | `desk.routes` | Per-department desk data |
| `/grns` | `grn.routes` | |
| `/site-store` | `sitestore.routes` | |
| `/consumption` | `consumption.routes` | |
| `/tracking` | `tracking.routes` | |
| `/expenses` | `expenses.routes` | |
| `/costs` | `costs.routes` | Expense report + P&L |
| `/bills` | `bills.routes` | |
| `/alerts` | `alerts.routes` | |

---

## Seed Data

`npm run db:reset` drops and rebuilds, then loads two seed files:

| Seed file | Contents |
|-----------|----------|
| `001_reference.sql` | 3 branches (HYD, BLR, Pune), users, clients |
| `002_items.sql` | 2,607 electrical items |

Trial users and demo project data are seeded via migrations 027 (Deepak Shetty) and idempotent INSERTs in migration 028 (Kavya/Prakash/Lakshmi). Migration 029 (`project_manager.sql`) is documented but the file is absent from disk — `pm_user_id` and Meera Iyer are already present in the DB.

`setup.js` also runs the opening stock loader (`openingStock.js`) idempotently on every start — ~150 electrical items for the Hyderabad central store with `kind='OPENING'` movements dated `2026-09-01`.

---

## Known Technical Debt

| Item | Location | Notes |
|------|----------|-------|
| CORS wide open | `backend/src/app.js` | `cors()` with no origin restriction |
| No rate limiting | `app.js` | No `express-rate-limit` |
| No HTTPS | `index.js` | Local dev only; Render handles TLS in prod |
| `multer` v1 lts fork | `package.json` | `1.4.5-lts.1` |
| `xlsx` library | `package.json` | Only used for WO import |
| Single SPA | `App.jsx` | All departments in one app; per-dept separate routes not yet built |
| No frontend tests | `frontend/` | No test framework configured |
| Parked desk routes | `App.jsx` | 5 of 6 dept desks implemented but routes redirect to home |
| Migration 029 missing | `db/migrations/` | File absent; changes already applied to live DB — do not re-create |
| `VITE_API_URL` not in `.env.example` | `frontend/` | Needed for Vercel → Render deployment, currently undocumented in env template |

---

## Test Coverage

- Backend tests in `backend/tests/` — Node built-in test runner, `--test-concurrency=1`.
- Tests use `ajp_erp_test` database; never touch working data.
- Run: `cd backend && npm test`
- No frontend tests.

---

## Next Goals

1. **Per-department separate login routes** — each dept gets its own shell and login redirect.
2. **Accounts department** — not started.
3. **GSTIN for Pune branch** — placeholder `NULL` in migration 025.
