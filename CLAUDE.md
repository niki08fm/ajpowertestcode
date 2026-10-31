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

All departments have both backend routes and React frontend pages:

| Dept | Pages | Backend |
|------|-------|---------|
| Planning | Sites, BOQ, Items, Stores, Clients, Planning Desk | ✅ |
| Site | Indents, Site Store, Issue, Returns, Expenses, Tracking, Transfers | ✅ |
| Store | PRNs, GRN, Challans, Stock, Movements + **PDF challan download** | ✅ |
| Procure | Pending PRNs, To Buy, Comparisons, Purchase Orders, Suppliers | ✅ |
| Reports | Expense Report, Profit & Loss | ✅ |
| Billing | Billing sheet, Bills list | ✅ |
| Approvals | Cross-dept two-level approval chain (7 doc types) | ✅ |
| Auth | scrypt sessions (no bcrypt/JWT lib), password change | ✅ |
| Admin | Users & access management | ✅ |
| Alerts | 5 alert kinds, computed live | ✅ |
| Desk | Backend implemented for all 6 depts; Planning Desk active in UI | ✅ |

**30 backend route modules** mounted in `src/routes/index.js` (including `/procure`, `/mgmt` for Management and the GM, and `/billdesk` for Billing).
**Frontend pages** across `frontend/src/pages/` and `frontend/src/pages/planning/`.

> **Note — Procurement has two modes**: `/procurement` (Pending PRNs view) and `/procurement/to-buy` (item-level buy list). Both render `<Procurement>` with different `mode` props.

> **Note — Desk routes**: Only `/desk/plan` is active in the SPA. Routes `/desk/site`, `/desk/store`, `/desk/procure`, `/desk/billing`, `/desk/reports` all redirect to home. The backend desk API and `pages/Desk.jsx` are fully implemented for all 6 departments but are parked.

> **Note — Migrations**: 001–037. Two files share the number 029 and two share 035; the runner applies files in name order, so all of them run. `037_work_order_drafts.sql` keeps the work order Planning is typing.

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
9. **Two-level approval chain.** BOQ, PRN, Comparison, PO, Bill — GM signs first, Management second. Same person may not sign both. PRN raised by someone else on a PM-assigned site goes to the PM alone (one level).
10. **Auth is on by default.** `AUTH=off` is only for test suites. Never set it off in production.
11. **Work order and BOQ are open until the BOQ goes for approval.** While the BOQ is DRAFT (including after it is sent back) Planning may add, edit and delete work-order lines and BOQ components. SUBMITTED and LOCKED are read-only for both; a locked BOQ changes only through an amendment. A line a PRN or bill stands on is never deleted.
12. **The work order is typed into a server draft** (`work_order_drafts`, autosaved by the screen ~1.5 s after each change) and the draft is deleted when the work order is loaded.

---

## Stack Quick Reference

- **Backend**: Node.js (CommonJS) + Express 4 + MySQL 8.4 + Zod. Port 4000.
- **Auth**: Pure Node `crypto` — scrypt password hashing, 32-byte random session tokens, SHA-256 digest stored in DB. **No bcrypt, no jsonwebtoken packages.**
- **Frontend**: React 18 + Vite 5 + react-router-dom v6 + **jsPDF 4.x + jspdf-autotable 5.x** (challan PDF). No UI library, no TypeScript. Port 5173.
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
│   │   │   ├── migrations/      ← 001–037 SQL migration files
│   │   │   ├── seeds/           ← 001_reference, 002_items
│   │   │   ├── openingStock.js  ← One-time central store opening stock loader
│   │   │   └── setup.js         ← Migration + seed runner (idempotent, --fresh flag)
│   │   ├── lib/
│   │   │   ├── access.js        ← Role-based write rules + site scope enforcement
│   │   │   ├── approvals.js     ← Two-level approval chain engine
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
        │   ├── charts.jsx       ← SVG charts for Reports + Desk (shortNum, shortMoney)
        │   ├── challanPdf.js    ← PDF delivery challan generator (jsPDF + jspdf-autotable)
        │   └── StorePrn.jsx     ← PrnLink + StorePrnPeek modal (PRN with stock context)
        ├── shell/
        │   ├── Sidebar.jsx      ← Navigation rail
        │   ├── TopMenus.jsx     ← Bell (alerts + notes) + Profile menu
        │   └── CommandBar.jsx   ← Ctrl+K search/jump
        └── pages/
            ├── planning/        ← Desk (planning-specific), Sites, NewSite, SiteDetail, Stores,
            │                      Items, Clients, BoqList, BoqAmend, board.js
            ├── Alerts.jsx       ← AlertList component + Alerts page
            ├── Approvals.jsx    ← Approvals inbox + Decided (7 doc types)
            ├── Billing.jsx
            ├── Challans.jsx
            ├── Choose.jsx       ← Chooser (site/store card picker)
            ├── Comparisons.jsx
            ├── Consumption.jsx
            ├── Desk.jsx         ← Generic multi-dept desk (fully built; routes parked except /desk/plan)
            ├── Expenses.jsx
            ├── Grns.jsx
            ├── Help.jsx         ← HowWorkMoves + Glossary
            ├── IndentCart.jsx
            ├── IndentDetail.jsx
            ├── Indents.jsx
            ├── Login.jsx
            ├── Procurement.jsx  ← Two modes: mode="prn" (/procurement) + mode="item" (/procurement/to-buy)
            ├── PurchaseOrders.jsx
            ├── Reports.jsx
            ├── SiteStore.jsx
            ├── Store.jsx
            ├── Suppliers.jsx
            ├── Tracking.jsx
            ├── Transfers.jsx
            └── Users.jsx
```
