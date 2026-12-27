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

### Rate comparison: no approval
A comparison needs no approval (27 Dec 2026). Sending an order (`POST /procure/orders`) keeps the comparison and places the purchase orders at once; the GM and Management sign the order, and its approval sheet shows the quotes and why this supplier. Sent back: `PUT /purchase-orders/:id/rates`, then submit again; another supplier means cancelling it.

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
| GET | `/purchase-orders?branchId=&status=` | PO list |
| POST | `/purchase-orders` | Create PO from a decided comparison |
| GET | `/purchase-orders/:id` | PO detail |
| POST | `/purchase-orders/:id/decide` | GM / Management approve or return |
| GET | `/suppliers` | Supplier list |
| POST | `/suppliers` | Create supplier |
| PATCH | `/suppliers/:id` | Update supplier |

---

## Current State

✅ Fully built and working. Two-level PO approval chain implemented.
