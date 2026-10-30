---
inclusion: auto
name: AJ Power ERP Agent Instructions
description: Core instructions and context navigation guide for any coding task on the AJ Power ERP project. Auto-loaded for all sessions.
---

# AJ Power ERP — Agent Steering File

This project is an **Electrical Contracting ERP** (AJ Power Solutions). Before writing any code, orient yourself using the context system described below.

---

## Context Navigation

Load only what the task needs.

### Always available (repo root)

| File | When to read |
|------|-------------|
| `CLAUDE.md` | Every session — invariants, conventions, repo map |
| `PROJECT_STATUS.md` | What's built vs. pending |
| `DEV_ENVIRONMENT.md` | Dev setup, commands, env vars |
| `FRONTEND_ARCHITECTURE.md` | Any frontend work |
| `BACKEND_ARCHITECTURE.md` | Any backend work |

### Domain context (load for that department)

| File | Department |
|------|-----------|
| `docs/DOMAIN_PLANNING.md` | Sites, BOQ, Work Orders, Items |
| `docs/DOMAIN_SITE.md` | Indents, Site Store, Issue/Return, Expenses, Transfers |
| `docs/DOMAIN_STORE.md` | GRN, Challans, Stock |
| `docs/DOMAIN_PROCUREMENT.md` | Demand, Comparisons, Purchase Orders |
| `docs/DOMAIN_BILLING_REPORTS.md` | RA Billing, Expense report, P&L |

### Deep reference (only when needed)

| File | When |
|------|------|
| `APPLICATION_WORKFLOW_AND_USER_JOURNEY.md` | Deep domain question or business rule dispute |
| `docs/API.md` | Full endpoint reference |

---

## Non-Negotiable Rules

1. **No stored running balances.** All quantities derived from ledger views. Never add a `qty_on_hand` column.
2. **Site screens — quantities only, no money.** Exception: `/site/expenses`. Challan PDF also shows no rates.
3. **Rate stamping** — stamp central store rate for the document's date, not today.
4. **Billing ceiling = indented qty**, not contracted qty.
5. **`approved_amount` on expenses: NULL until decided, never 0.**
6. **Audit log is append-only.** Never UPDATE or DELETE from `audit_log`.
7. **All DB writes go through `tx()` and log to `audit_log`.**
8. **Quantities `DECIMAL(18,3)`, money `DECIMAL(18,2)`. No floats.**
9. **Two-level approval chain** — BOQ, PRN, Comparison, PO, Bill go through `lib/approvals.js`. GM signs level 1, Management signs level 2. A PRN on a PM-assigned site goes to the PM only (1 level) unless the PM raised it themselves. The `/approvals` route has NO `/decide` endpoint — each doc type routes to its own module.
10. **Auth is always on** — Bearer token required on every route except `POST /auth/login`. Never set `AUTH=off` except in tests. Auth uses Node `crypto` only — **no bcrypt, no jsonwebtoken packages**.

---

## Stack Quick Reference

- **Backend**: Node.js (CommonJS) + Express 4 + MySQL 8.4 + Zod. Port 4000.
- **Frontend**: React 18 + Vite 5 + react-router-dom v6 + **jsPDF + jspdf-autotable** (challan PDF). Port 5173. No UI library, no TypeScript.
- **Start everything**: `.\start.ps1` from the `ajpowertestcode/` root.
- **DB reset**: `cd backend; npm run db:reset` (destructive — drops and reseeds).
- **Tests**: `cd backend; npm test` (uses `ajp_erp_test` DB — never touches working data).
- **Route index**: `backend/src/routes/index.js` — 26 modules mounted.
- **Sign in**: any `@ajpower.test` email, password `ajpower@123`.

---

## What Is Already Built (as of September 2026)

Everything is complete and working:

- Auth (scrypt sessions via Node crypto, no bcrypt/jwt libs), password change, admin user management
- Two-level approval chain (BOQ, PRN, Comparison, PO, Bill) + single-sig (Expense, Transfer)
- All 6 departments: Planning, Site, Store, Procurement, Billing, Reports
- Approvals screen (cross-dept, 7 doc types), Alerts (5 kinds), per-dept Desk backend, Help
- Project Manager role (approves PRNs on their projects, 1-level chain)
- Site-to-site transfers
- Challan PDF download (`components/challanPdf.js`)
- 28 migration files on disk (029 applied but file absent — do NOT re-create it)

See `PROJECT_STATUS.md` for the full breakdown.

---

## Key Architecture Facts

- **Backend route modules** are in `backend/src/modules/` — one file per domain.
- **Access control** lives entirely in `backend/src/lib/access.js` — write rules and site scope.
- **Approval chain** lives entirely in `backend/src/lib/approvals.js` — `open()`, `decide()`, `trail()`.
- **Frontend navigation** is role-filtered via `menuFor(access)` in `App.jsx` — 9 sections in `SECTIONS`, gated via `MENU` map.
- **`canWrite(path)`** in `api.js` mirrors the server's access rules client-side for UX pre-flight — the server always re-enforces.
- **All pages** under `frontend/src/pages/`; Planning-specific pages under `frontend/src/pages/planning/`.
- **Shell components** (sidebar, top bar, command bar) are in `frontend/src/shell/`.
- **Procurement has two screens**: `/procurement` (Pending PRNs) and `/procurement/to-buy` (item list).
- **Parked desk routes**: only `/desk/plan` is active; all other `/desk/*` routes redirect to home.
