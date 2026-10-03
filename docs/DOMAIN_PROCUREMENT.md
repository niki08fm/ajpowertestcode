# Domain: Procurement Department

> Persona: **Procurement Officer** (e.g., Prakash Nair) + **GM** and **Management** for PO approval
> Frontend section: `procure` in `SECTIONS` (App.jsx)
> For deep narrative, see: `APPLICATION_WORKFLOW_AND_USER_JOURNEY.md` §4

---

## What Procurement Does

Consolidates approved site demands, gets supplier quotes, compares landed costs, and raises Purchase Orders that go through the two-level approval chain (GM → Management).

---

## Screens & Routes

| Screen | Route | File(s) |
|--------|-------|---------|
| Pending PRNs | `/procurement` | `pages/Procurement.jsx` (`mode="prn"`) |
| To buy (item list) | `/procurement/to-buy` | `pages/Procurement.jsx` (`mode="item"`) |
| Rate comparisons | `/comparisons` | `pages/Comparisons.jsx` |
| Comparison detail | `/comparisons/:id` | `pages/Comparisons.jsx` → `ComparisonDetail` |
| Purchase orders | `/purchase-orders` | `pages/PurchaseOrders.jsx` |
| PO detail | `/purchase-orders/:id` | `pages/PurchaseOrders.jsx` → `PurchaseOrderDetail` |
| Suppliers | `/suppliers` | `pages/Suppliers.jsx` |

> **Two Procurement screens**: `/procurement` shows pending PRNs (approved indents waiting for procurement action, grouped by site). `/procurement/to-buy` shows the consolidated item-level buy list across all sites. Both render `<Procurement>` with a different `mode` prop. The old `/procurement/decide` route redirects to `/procurement`.

---

## Key Concepts

### Landed Cost Formula
```
Basic Amount = Σ (Rate × Qty)
Landed Cost  = Basic Amount − (Basic Amount × Discount%) + Freight
```
Selecting a non-lowest supplier requires an explicit justification (stored in audit trail).

### Rate Comparison Approval
A comparison belongs to a **branch** rather than a single site, so its first approval level is Management directly (not GM). This is the one case where level 1 is Management, not the site GM. See `lib/approvals.js` — `COMPARISON` type has `firstLevel: 'MANAGEMENT'`.

### PO Lifecycle (two-level approval)
```
DRAFT → SUBMITTED → APPROVED
             ↓
          RETURNED → back to DRAFT
```
- Level 1 = GM of the site behind the indent.
- Level 2 = any Management user who didn't sign level 1.
- `SUBMITTED` holds qty (prevents double-ordering) but store cannot receive yet.
- Only `APPROVED` POs enable GRN creation.

---

## API Endpoints

| Method | Path | What |
|--------|------|------|
| GET | `/procurement/queue` | Open approved indents needing procurement |
| POST | `/procurement/demand` | Buying sheet with stock-on-hand check |
| GET | `/comparisons?branchId=` | Comparison list |
| POST | `/comparisons` | Create comparison |
| GET | `/comparisons/:id` | Comparison detail |
| PUT | `/comparisons/:id/quotes` | Update supplier quotes |
| POST | `/comparisons/:id/decide` | Select supplier + justification if needed |
| POST | `/comparisons/:id/decide-approval` | GM/Management approve comparison |
| GET | `/purchase-orders?branchId=&status=` | PO list |
| POST | `/purchase-orders` | Create PO from approved comparison |
| GET | `/purchase-orders/:id` | PO detail |
| POST | `/purchase-orders/:id/decide` | GM / Management approve or return |
| GET | `/suppliers` | Supplier list |
| POST | `/suppliers` | Create supplier |
| PATCH | `/suppliers/:id` | Update supplier |

---

## Current State

✅ Fully built and working. Two-level PO approval chain implemented.
