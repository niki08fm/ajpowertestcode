# Domain: Billing & Reports Departments

> Personas: **Billing Engineer** (Billing), **Finance Director / Management** (Reports)
> Frontend section: `billing` and `reports` in `SECTIONS` (App.jsx)
> For deep narrative, see: `APPLICATION_WORKFLOW_AND_USER_JOURNEY.md` §9, §10

---

## Billing Department

### Status: ✅ Fully built and working

---

## Screens & Routes

| Screen | Route | File(s) |
|--------|-------|---------|
| Bill a site | `/billing` | `pages/Billing.jsx` → `Billing` |
| Billing sheet | `/billing` (with site selected) | `pages/Billing.jsx` → `BillingSheet` |
| RA bills | `/billing/bills` | `pages/Billing.jsx` → `Bills` |

---

## Core Billing Rules

**Billing ceiling = indented qty, not contracted qty:**
```
may_bill = indented_qty − already_billed_qty
```
A line can be billed above the contracted qty if the site indented beyond it — the billing sheet marks this clearly.

**Translating indents to client units** — `v_wo_line_indented` takes the **least-provisioned item**:
- Socket point needs 1 box + 2 plates. 80 boxes indented, 60 plates → **60 points** billable.

**RA Bill sequence**: strictly RA 1, 2, 3. `uq_bill_ra (site_id, ra_no)` prevents duplicates.

**Bill lifecycle (two-level approval):**
```
DRAFT → RAISED → CANCELLED
```
- `DRAFT` — not revenue. Rates not yet stamped.
- `RAISED` — revenue. Rates stamped from WO at raise time, never repriced.
- `CANCELLED` — must cancel in reverse order (RA 3 before RA 2).
- Raising goes through the standard two-level chain (GM → Management).

---

## Key Views (migration 023)

**`v_billing_line`** — the biller's working sheet, one row per WO line:

| Column | Meaning |
|--------|---------|
| `contracted_qty` | Agreed quantity on WO |
| `var_qty` | Amendment variance |
| `boq_qty` | `contracted_qty + var_qty` (current agreed total) |
| `supply_rate`, `inst_rate`, `rate` | Client rates from WO |
| `contract_value` | `wol.line_total` — original contract value |
| `indented_qty` | Least-provisioned item translated to client units |
| `consumed_qty` | Net site consumption translated to client units |
| `billed_qty` | Cumulative raised-bill qty |
| `billed_value` | Cumulative raised-bill value |
| `to_bill_qty` | `GREATEST(boq_qty − billed_qty, 0)` |
| `to_bill_value` | `to_bill_qty × rate` |
| `billed_pct` | `billed_qty / boq_qty × 100` |

**`v_wo_line_indented`** — translates item-level indents to WO-line units via `MIN` across items.

**`v_bill_line`** — individual lines with `previous_qty` for RA "up to last · this bill · to date" format.

**`v_bill_status`** — bill header with `supply_value`, `inst_value`, `bill_value` totals.

**`v_site_revenue`** — raised bills only, grouped by site. Feeds P&L.

---

## API Endpoints

| Method | Path | What |
|--------|------|------|
| GET | `/bills/sites` | Sites with billing summary |
| GET | `/bills/sheet/:siteId` | Billing sheet (`v_billing_line`) |
| GET | `/bills/register` | All bills with filters |
| GET | `/bills/:id` | Bill detail |
| POST | `/bills` | Create draft bill |
| POST | `/bills/:id/raise` | Raise bill (opens approval chain) |
| POST | `/bills/:id/decide` | GM / Management approve |
| POST | `/bills/:id/cancel` | Cancel (with reason, reverse order enforced) |

---

## Reports Department

### Status: ✅ Fully built

---

## Screens & Routes

| Screen | Route | File(s) |
|--------|-------|---------|
| Expense report | `/reports/expense` | `pages/Reports.jsx` → `ExpenseReport` |
| Profit & loss | `/reports/pl` | `pages/Reports.jsx` → `ProfitLoss` |

---

## Expense Report (`/reports/expense`)
```
MATERIAL CONSUMED    per item — net qty + amount (rate-stamped, no rate column shown)
LABOUR               per approved claim (LABOUR kind)
OTHER EXPENSES       per approved claim (OTHER kind)
TOTAL
```
- Statement / Charts toggle (donuts, line graph, column chart).
- Unapproved claims shown separately.
- All filters in URL. CSV download available.

## Profit & Loss (`/reports/pl`)
- Revenue = raised RA bills only (`v_site_revenue`).
- Guard: refuses to show before any bill exists for the site.
```
Gross Profit  = Billed Revenue − (Material + Labour + Approved Expenses)
Gross Margin% = (Gross Profit / Billed Revenue) × 100
```

---

## API Endpoints (Reports)

| Method | Path | What |
|--------|------|------|
| GET | `/costs/expense/statement` | Full expense statement |
| GET | `/costs/expense` | Summary totals |
| GET | `/costs/expense/lines` | Item-level lines |
| GET | `/costs/pl` | P&L for a site |
