# AJ Power ERP — Agent Instructions

**AJ Power ERP** is an Electrical Contracting project management system for AJ Power Solutions. It tracks the full lifecycle: client Work Orders → BOQ → Indents → Procurement → GRN → Delivery Challans → Site Issues → Expenses → RA Billing → P&L.

---

## Context Navigation

Load only what the task needs.

| File | Load when |
|------|-----------|
| `PROJECT_STATUS.md` | Checking what's built, what's pending, or planning new work |
| `DEV_ENVIRONMENT.md` | Running locally, db commands, env vars |
| `FRONTEND_ARCHITECTURE.md` | Any frontend work |
| `BACKEND_ARCHITECTURE.md` | Any backend work |
| `docs/DOMAIN_PLANNING.md` | Sites, BOQ, Work Orders, Items |
| `docs/DOMAIN_SITE.md` | Indents, Site Store, Issue/Return, Expenses |
| `docs/DOMAIN_STORE.md` | GRN, Challans, Stock |
| `docs/DOMAIN_PROCUREMENT.md` | Demand, Comparisons, Purchase Orders |
| `docs/DOMAIN_BILLING_REPORTS.md` | RA Billing, Expense report, P&L |
| `APPLICATION_WORKFLOW_AND_USER_JOURNEY.md` | Deep domain question or business rule dispute |
| `docs/API.md` | Full endpoint reference |

---

## What Is Built (full feature list in `PROJECT_STATUS.md`)

Every screen follows the redesign in `design/prototype/` (see `REDESIGN.md`).

| Dept | Pages | Backend |
|------|-------|---------|
| Management / GM | Home, Approvals, Documents (Pending — the old Tracker — and every PRN, order, goods receipt and challan), Financials, Projects, Progress (GM), Material, Departments, Report center, Logins and access | ✅ |
| Report center | Every prototype register (44, cut by role and money kind), saved versions, PDF/Excel; Charts and trends (`/report-center/trends`) | ✅ |
| Planning | Home, Sites, BOQs (a locked BOQ changes through a work order amendment, WAM: quantity changes and new lines with their BOQ items, sent together to the GM then Management), Clients, Stores, Item master | ✅ |
| Site | Home, PRNs, Receive deliveries, Site stock, Expenses, Site transfers (ask another site · asked of us), Stock audit, RA bills (prepare and send to Billing), Progress (PM) | ✅ |
| Store | Home, Pack & dispatch, PRNs to fulfil, Receive from suppliers, Request material, Store transfers (ST: one central store sends stock to another once Procurement approves; `/store/transfers`), Stock, Stock audit, Damage & missing, Challans | ✅ |
| Procure | Home (with the PRNs under approval: signed by the PM or GM, waiting for Management), Approvals, PRNs (deciding a PRN shows every central store's free stock — Hyderabad, Bengaluru, Pune — and Procurement picks which store sends, or splits across stores and the cart), Store transfers, Cart, Orders (download: Purchase order PDF for the supplier and Order status PDF — `lib/poPdf.js` from `GET /procure/orders/:key/paper`: letterhead, summary, one page per delivery location, terms last), Pending with suppliers (`/pending-suppliers`: by item, by order, Summary/Detailed download), Invoices (each invoice shows its POs item by item), Stock everywhere, Suppliers | ✅ |
| Accounts | Expense approvals (level 2 of 3 on a site expense claim, between the GM and Management), Supplier invoices (`/invoices`: invoices, item lines at the order rates, receipts without an invoice; one invoice `/invoices/view`) | ✅ |
| Billing | Home, Projects, RA bills (one bill at `/rabills/:id`: check, change, send back or approve what the site prepared), Reconciliations (REC: `/billing/recons`, one at `/recons/:id`) | ✅ |
| Approvals | One inbox and approval sheet for 8 document types | ✅ |
| Auth | scrypt sessions (no bcrypt/JWT lib), password change | ✅ |
| Alerts | 5 alert kinds, computed live | ✅ |

**30 backend route modules** mounted in `src/routes/index.js` (including `/procure`, `/mgmt` for Management and the GM, and `/billdesk` for Billing).
**Frontend pages** across `frontend/src/pages/` and `frontend/src/pages/planning/`. A PRN, PO, challan or GRN opened from a report or list opens in a side panel (`components/DocPanel.jsx`, `openDoc(path)`, backed by `GET /docs/:type/:id`) with its linked documents stacked underneath.

> **Note — Old screens were removed** (Pending PRNs / To buy, the comparison and PO lists, the old store PRNs, issue sheet, stock and movement screens, the site ledgers, Expense report, Profit & loss, the old billing sheet, Users, the parked department desks). Their addresses redirect to the screen that replaced them. The backend routes behind them (`/procurement`, `/desk`, `/costs`, `/tracking`, …) are still mounted and tested.

> **Note — Migrations**: 001–057 (`057_freight_gst.sql`: freight on an order carries its own GST rate, `freight_gst`, chosen with the quote and correctable on a sent-back order; `v_po_status.po_value` is the whole order, lines and freight, both with GST; `056_order_without_rate_approval.sql`: a rate comparison needs no approval; `POST /procure/orders` places the purchase orders at once and only they are signed, with the quotes on the approval sheet; a sent-back order's rates are corrected with `PUT /purchase-orders/:id/rates`; `055_site_without_gm.sql`: a project may have no GM, as it may have no project manager; `054_approval_rules.sql`: a BOQ needs no approval, Planning locks it (`boqs.locked_at`, `locked_by`); every PRN ends with Management, the project manager or the GM signs first (`approval_chains.pm_first`); `053_consumable_prn.sql`: the consumables PRN, CPRN/… — `indents.kind` CONSUMABLE, no BOQ and no BOQ line, items of type CONSUMABLE that are not on the site's locked BOQ, one approval (project manager; the GM alone when the project manager raised it or there is none, `approval_chains.gm_only`), then Procurement, store and site as any PRN; `GET /indents/consumables`, `POST /indents` with `kind: 'CONSUMABLE'` and `itemId` lines; Raise a PRN asks Billable or Consumable first, `pages/site/RaisePrn.jsx`; `043_expense_two_levels.sql`: an expense is signed by the GM, then settled by Management; `044_site_transfer_requests.sql`: a site asks another site for material — TI, no PRN — Procurement approves, the other site accepts and sends; `045_supplier_invoices.sql`: the Accounts login; supplier invoices are read from the challan / invoice number typed when a delivery is acknowledged, `goods_receipts.supplier_dc`; `046_site_reconciliation.sql`: REC — after an RA bill, Billing has every item at a site counted; differences go PM → GM → Management item by item, accepted ones are written off, sent-back ones counted again; `047_site_prepared_bills.sql`: the site prepares the RA bill and sends it to Billing → GM → Management, each step's own quantity kept (`bill_step_qty`), history in `bill_events`, a send-back goes one step back; `048_po_paper.sql`: each PO keeps its terms & conditions (`purchase_orders.terms_json`, typed at checkout as a step after Delivery, starting from `lib/company.js` DEFAULT_TERMS), branches get contact name/phone/email for the paper; `049_expense_accounts.sql`: an expense claim passes three desks — the site's GM, Accounts, Management — each may approve the amount it came with, a different amount (never above the claim; a reason when it changes), reject or send back; `level2_*` keeps what Accounts allowed; anyone on the way comments, `POST /expenses/:id/comment`; `050_wo_amendments.sql`: the work order amendment WAM/… — `boq_amendments` gets doc_no and status (SUBMITTED, APPROVED, RETURNED), new lines in `boq_amendment_new_lines` with their items in `boq_amendment_new_items`; signed on the chain as AMENDMENT (GM, then Management) and applied only on the last signature: quantities to `boq_wo_lines.var_qty`, new lines to `work_order_lines` (`amendment_id`) and the BOQ; `POST /boq/:id/amendments` sends (or sends again), `POST /boq/amendments/:id/decide` signs; `051_store_transfers.sql`: one central store per branch; `transfer_requests.origin` STORES — a store transfer ST/… raised by the sending store (`POST /transfers/stores`), its stock held from the moment it is raised, approved or rejected (reason required) by Procurement (`POST /transfers/:id/approve`, approvals type STORE_TRANSFER), sent on a challan with `trId` lines and signed for by the receiving store; a store sends to a site in another branch only what Procurement instructed, PRN by PRN (`dispatch_instructions.store_id`); `052_store_request_makes.sql`: every store indent line goes with a make — the item's only make (none: GENERAL) without asking, otherwise the store picks (`store_request_cart.make_id`, one cart line per item and make; `store_request_lines.make_id`); Procurement buys that make; an item's makes are kept by Planning and the Store, `PUT /items/:id/makes`, POLY CAB / Polycab / poly-cab being one make). Two files share the number 029 and two share 035; the runner applies files in name order, so all of them run. `037_work_order_drafts.sql` keeps the work order Planning is typing; 038–042 add BOQ line makes, expense photos, the store's operations, the procurement cart and the store's indent cart (a shared draft the store places as one store indent, IND/…; no approval, Management follows it in Documents → Pending).

---

## Non-Negotiable Invariants

1. **No stored running balances.** All qty/value derived from ledger views. Never add a `qty_on_hand` column.
2. **Rate stamping at point of movement.** Stamp the central store rate for the document's date, not today.
3. **Site screens show quantities only — no money.** Exception: `/site/expenses`.
4. **Billing has no ceiling.** A line may be billed past what is indented, or past the contract; nothing is refused for it. Every save says which lines run past (`flags`), the bill sheet shows it as it is typed, and the approval sheet flags it before anyone signs (`POST /bills/check` previews it).
5. **Quantities `DECIMAL(18,3)`, money `DECIMAL(18,2)`. No floats.**
6. **Audit log is append-only.** Never UPDATE or DELETE from `audit_log`.
7. **All DB writes go through `tx()` and log to `audit_log`.**
8. **`approved_amount` on expenses: NULL until decided, never 0.**
9. **Approvals are serial.** (A BOQ needs none: Planning locks it. A rate comparison needs none.) WO amendment, PRN, PO, Bill — GM signs first, Management second; an expense claim goes GM, Accounts, Management; a stock audit PM, GM, Management; a store transfer (ST) Procurement alone. Each level sees a document only once the level below has signed — Management never signs over the GM's or Accounts' head. One person signs two levels at once only when both are theirs (the site's GM is a Management login, a rate comparison, or no GM behind it). A PRN's first signature is the project manager's; the GM's when the PM raised it or the site has none; Management signs second, consumables PRNs too. **A project may have no GM or no project manager (None): that level is skipped everywhere and the next one signs directly** (`lib/approvals.js` 3c, `skipMissing` when somebody is taken off a project); a central store's orders keep two signatures. A consumables PRN always takes one signature: the PM's, else the GM's.
10. **Auth is on by default.** `AUTH=off` is only for test suites. Never set it off in production.
11. **Work order and BOQ are open until Planning locks the BOQ.** While the BOQ is DRAFT Planning may add, edit and delete work-order lines and BOQ components. LOCKED is read-only for both; a locked BOQ changes only through a work order amendment, which applies only once the GM and Management approve it. A line a PRN or bill stands on is never deleted.
12. **The work order is typed into a server draft** (`work_order_drafts`, autosaved by the screen ~1.5 s after each change) and the draft is deleted when the work order is loaded.

---

## Stack Quick Reference

- **Backend**: Node.js (CommonJS) + Express 4 + MySQL 8.4 + Zod. Port 4000.
- **Auth**: Pure Node `crypto` — scrypt password hashing, 32-byte random session tokens, SHA-256 digest stored in DB. **No bcrypt, no jsonwebtoken packages.**
- **Frontend**: React 18 + Vite 5 + react-router-dom v6. Papers (GRN, challan, PRN and order status) are written by `lib/pdfWriter.js` + `lib/docFiles.js`, no PDF library. No UI library, no TypeScript. Port 5173.
- **Start everything**: `.\start.ps1` from project root.
- **DB reset**: `cd backend && npm run db:reset` (drops and fully reseeds).
- **Tests**: `cd backend && npm test` (uses `ajp_erp_test` DB, never touches your working data).
- **Sign in**: Everyone starts with trial password `ajpower@123`. Change via top bar.

---

## Repository Map

```
ajpowertestcode/
├── CLAUDE.md                    ← This file
├── PROJECT_STATUS.md            ← Build state, pending work, debt
├── DEV_ENVIRONMENT.md           ← Setup, commands, env vars
├── FRONTEND_ARCHITECTURE.md     ← Shell, AppCtx, pages, auth flow, design system
├── BACKEND_ARCHITECTURE.md      ← Express patterns, db helpers, audit, docNo, approvals
├── start.ps1                    ← Starts MySQL + backend + frontend
├── render.yaml                  ← Render deployment config
├── docker-compose.yml           ← Docker MySQL for local dev
├── docs/
│   ├── API.md
│   ├── DOMAIN_PLANNING.md
│   ├── DOMAIN_SITE.md
│   ├── DOMAIN_STORE.md
│   ├── DOMAIN_PROCUREMENT.md
│   └── DOMAIN_BILLING_REPORTS.md
├── APPLICATION_WORKFLOW_AND_USER_JOURNEY.md
├── backend/
│   ├── .env                     ← DB credentials (not committed)
│   ├── .env.example             ← Template for .env
│   ├── src/
│   │   ├── app.js               ← Express app, CORS, route mounting
│   │   ├── index.js             ← HTTP server (:4000)
│   │   ├── config/db.js         ← MySQL pool: many, one, run, tx
│   │   ├── config/env.js        ← Env vars with defaults (auth flag, trialPassword, sessionDays)
│   │   ├── db/
│   │   │   ├── migrations/      ← 001–057 SQL migration files
│   │   │   ├── seeds/           ← 001_reference, 002_items
│   │   │   ├── openingStock.js  ← One-time central store opening stock loader
│   │   │   └── setup.js         ← Migration + seed runner (idempotent, --fresh flag)
│   │   ├── lib/
│   │   │   ├── access.js        ← Role-based write rules + site scope enforcement
│   │   │   ├── analytics.js     ← Store rates, material flow, stuck value, ageing, unbilled work, spend
│   │   │   ├── approvals.js     ← Two-level approval chain engine
│   │   │   ├── lineFill.js      ← Received against a WO line: best split in complete sets (RA bill sheet)
│   │   │   ├── siteBooks.js     ← A site's books per item (REC, line fill)
│   │   │   ├── audit.js         ← Append-only audit_log writer
│   │   │   ├── docNo.js         ← FY-aware document number generator
│   │   │   ├── errors.js        ← HTTP error helpers
│   │   │   ├── normKey.js       ← String normalization for duplicate guards
│   │   │   ├── password.js      ← scrypt hash + verify + token digest
│   │   │   ├── rates.js         ← Rate stamping engine
│   │   │   ├── words.js         ← plural() utility
│   │   │   └── woImport.js      ← Excel/CSV Work Order parser
│   │   ├── middleware/
│   │   │   ├── currentUser.js   ← JWT Bearer auth (or X-User-Id in test mode)
│   │   │   ├── error.js         ← Global error handler + 404 handler
│   │   │   └── validate.js      ← Zod validation wrapper + async wrap helper
│   │   ├── modules/             ← 26 route controller files (one per domain)
│   │   └── routes/index.js      ← Mounts all 26 prefixes + /whoami + /users
└── frontend/
    └── src/
        ├── App.jsx              ← Shell, SECTIONS (9 sections, role-gated nav), auth state, all routes
        ├── api.js               ← Fetch wrapper + JWT token + canWrite pre-flight + formatters
        ├── styles.css           ← Design system (CSS custom properties)
        ├── download.js          ← downloadCsv() + printDoc() (HTML slip popup)
        ├── vocab.js             ← Status helpers, stage maps, GLOSSARY, withWhom()
        ├── components/
        │   ├── ui.jsx           ← Card, Field, Tag, Banner, Modal, useApi, toasts, Status
        │   ├── icons.jsx        ← 47 named SVG icons
        │   ├── proto.jsx        ← the prototype's building blocks (Card, Tiles, Chart, Sheet, ChainView…)
        │   ├── DataTable.jsx    ← the prototype's table: search, sort, filter, group, columns, copy
        │   ├── Desk.jsx         ← a Home made of parts, with Customize
        │   ├── PrnPeek.jsx      ← a PRN in a small window (from the BOQ amendment sheet)
        │   ├── SupplierForm.jsx ← add or change a supplier
        │   └── StorePrn.jsx     ← PrnLink + StorePrnPeek modal (PRN with stock context)
        ├── shell/
        │   ├── Sidebar.jsx      ← Navigation rail
        │   ├── TopMenus.jsx     ← Bell (alerts + notes) + Profile menu
        │   └── CommandBar.jsx   ← Ctrl+K search/jump
        └── pages/
            ├── mgmt/            ← Management and the GM: MgmtHome, Fin, Tracker, Material, Projects,
            │                      Depts, Consol, Access, common
            ├── planning/        ← Desk, Sites, NewSite, SiteDetail, Stores, Items, Clients, BoqList, BoqAmend
            ├── site/            ← SiteHome, SitePrns, Prn, PrnForm, Receive, SiteStock, StoreKeeper,
            │                      Expenses, Transfers, Progress
            ├── store/           ← StoreHome, Fulfil, Pack, ReceiveChallans, Requests, Stock, Audit, Losses
            ├── procure/         ← ProcHome, Decide, Cart, Checkout, Orders, Stock, Suppliers
            ├── billing/         ← BillHome, BillProjects, BillSheet, Bills
            ├── reports/         ← ReportCenter, Report, Trends (Charts and trends)
            ├── Approvals.jsx    ← Approvals inbox, decided by me, and the approval sheet
            ├── Alerts.jsx, Choose.jsx, Help.jsx, Login.jsx
            └── Challans.jsx, Comparisons.jsx, Grns.jsx, PurchaseOrders.jsx
                                 ← the single-document pages (a challan, a comparison, a GRN, a PO)
```
