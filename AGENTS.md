# AJ Power ERP — Agent Quick Reference

## Start Everything
```powershell
.\start.ps1
```
Starts MySQL + backend (port 4000) + frontend (port 5173) in separate windows.

## Core Commands
| Task | Command |
|------|---------|
| Backend dev (watch) | `cd backend && npm run dev` |
| Backend prod | `cd backend && npm start` |
| **DB reset (destructive)** | `cd backend && npm run db:reset` |
| Backend tests (257) | `cd backend && npm test` |
| Frontend dev | `cd frontend && npm run dev` |
| Frontend build | `cd frontend && npm run build` |

## Key URLs
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- API health: http://localhost:4000/health
- MySQL: localhost:3306 (root, no password by default)

## Default Logins (all `@ajpower.test`, password `ajpower@123`)
| Role | Email |
|------|-------|
| Management | management1@, management2@ |
| General Manager | generalmanager@ |
| Planning | planning@ |
| Project Manager | projectmanager@ |
| Site | site1@, site2@ |
| Store | store@ |
| Procurement | procurement@ |
| Billing | billing1@, billing2@ |

## Non-Negotiable Invariants
1. **No stored running balances** — all qty/value derived from ledger views
2. **Rate stamping at point of movement** — central store rate for document's date
3. **Site screens show quantities only** — no money (except `/site/expenses`)
4. **Billing ceiling = indented qty**, not contracted qty
5. **Quantities `DECIMAL(18,3)`, money `DECIMAL(18,2)`** — no floats
6. **Audit log append-only** — never UPDATE/DELETE from `audit_log`
7. **All DB writes through `tx()` and log to `audit_log`**
8. **`approved_amount` on expenses: NULL until decided, never 0**
9. **Two-level approval chain** — GM signs first, Management second; same person may not sign both. PRN exception: if raised by non-PM on PM-assigned site → PM only (1 level)
10. **Auth always on** — `AUTH=off` only for test suite

## Architecture Highlights
- **Backend**: Node/Express + MySQL 8.4 + Zod, 26 route modules in `src/routes/index.js`
- **Auth**: scrypt + SHA-256 session tokens (no bcrypt, no jsonwebtoken packages)
- **Frontend**: React 18 + Vite 5 + react-router v6, single SPA at `frontend/src/App.jsx`
- **PDF**: jsPDF 4.x + jspdf-autotable 5.x (challan download in `components/challanPdf.js`)
- **Vite proxy**: `/api` → `http://localhost:4000` (dev), `VITE_API_URL` in prod

## Procurement Two Modes
- `/procurement` → `mode="prn"` (Pending PRNs view)
- `/procurement/to-buy` → `mode="item"` (item-level buy list)
- Both render `<Procurement>` component with different `mode` prop

## Desk Routes
- Only `/desk/plan` active in UI
- `/desk/site`, `/desk/store`, `/desk/procure`, `/desk/billing`, `/desk/reports` redirect to home (backend + `pages/Desk.jsx` fully implemented, parked)

## Migration 029 Note
`029_project_manager.sql` is documented but **file does not exist on disk**. The `pm_user_id` column on `sites` and Meera Iyer user are already applied. Do NOT re-create this migration.

## Test Database
Tests use `ajp_erp_test` database — **never touches working data**. Refuses to run against DB not ending in `_test`.

## Critical Files
- `CLAUDE.md` — full context navigation, invariants, repo map
- `PROJECT_STATUS.md` — what's built, pending, debt
- `DEV_ENVIRONMENT.md` — setup, commands, env vars
- `docs/API.md` — full endpoint reference
- `backend/src/lib/access.js` — role-based write rules + site scope
- `backend/src/lib/approvals.js` — two-level approval engine
- `backend/src/lib/rates.js` — rate stamping engine
- `backend/src/db/setup.js` — migration + seed runner (idempotent)

## Backend Route Map (26 modules)
| Prefix | Module |
|--------|--------|
| `/auth` | auth.routes (public + signed-in halves) |
| `/admin` | admin.routes (Management only) |
| `/masters` | masters.routes (branches, uoms, categories, clients) |
| `/items` | items.routes (Item master) |
| `/sites` | sites.routes |
| `/work-orders` | workorders.routes |
| `/boq` | boq.routes |
| `/indents` | indents.routes |
| `/suppliers` | suppliers.routes |
| `/procurement` | procurement.routes |
| `/purchase-orders` | purchaseorders.routes |
| `/comparisons` | comparisons.routes |
| `/store` | store.routes |
| `/challans` | challans.routes |
| `/transfers` | transfers.routes |
| `/approvals` | approvals.routes (two-level chain) |
| `/desk` | desk.routes (per-dept desk data) |
| `/grns` | grn.routes |
| `/site-store` | sitestore.routes |
| `/consumption` | consumption.routes |
| `/tracking` | tracking.routes |
| `/expenses` | expenses.routes |
| `/costs` | costs.routes (Expense report + P&L) |
| `/bills` | bills.routes |
| `/alerts` | alerts.routes |

## Common Gotchas
- **CORS wide open** — `backend/src/app.js` uses `cors()` with no origin restriction
- **No rate limiting** — no `express-rate-limit`
- **Single SPA** — all departments in one app; per-dept separate routes not yet built
- **No frontend tests** — no test framework configured in frontend/
- **`VITE_API_URL` not in `.env.example`** — needed for Vercel→Render deployment