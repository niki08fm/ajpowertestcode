# Domain: Store Department (Central Store)

> Persona: **Central Storekeeper** (e.g., Imran Sheikh)
> Frontend section: `store` in `SECTIONS` (App.jsx)
> For deep narrative, see: `APPLICATION_WORKFLOW_AND_USER_JOURNEY.md` §5

---

## What the Store Does

Receives supplier shipments (GRN), maintains warehouse inventory, dispatches materials to sites via Delivery Challans, and initiates site-to-site transfers when one site has stock another needs.

---

## Screens & Routes

| Screen | Route | File(s) |
|--------|-------|---------|
| PRNs to fulfil | `/store/prns` | `pages/Store.jsx` → `Prns` |
| Receive from supplier | `/grns` | `pages/Grns.jsx` → `Grns` |
| GRN register | `/grns/register` | `pages/Grns.jsx` → `GrnRegister` |
| GRN detail | `/grns/:id` | `pages/Grns.jsx` → `GrnDetail` |
| Delivery challans | `/challans` | `pages/Challans.jsx` |
| Challan detail | `/challans/:id` | `pages/Challans.jsx` → `ChallanDetail` |
| Stock | `/stock` | `pages/Store.jsx` → `Stock` |
| Stock movement | `/movements` | `pages/Store.jsx` → `Movements` |
| Site-to-site requests | `/store/transfers` | `pages/Transfers.jsx` → `StoreTransfers` |
| Dispatch sheet (from PRN) | `/store/issue` | `pages/Store.jsx` → `IssueSheet` |
| Ask another site (from PRN) | `/store/source` | `pages/Transfers.jsx` → `SourceFromSitePage` |

---

## Key Concepts

### Store Selector
Top bar shows a store selector only when `section.id === 'store'`. `storeId` persisted in localStorage. A store login only sees stores from their branch.

### GRN (Goods Receipt Note)
Receive against an **APPROVED** PO only. On confirmation:
- `stock_movements` entry written (`GRN_IN` type).
- Unit rate stamped from the PO line at receive time.
- Rate is never repriced after this point.

### Delivery Challan
On DISPATCH:
- Qty decrements from the central store (`DC_OUT` movement).
- Challan enters **IN TRANSIT** state.
- Both store and site screens show it until the site acknowledges.

**PDF download**: `components/challanPdf.js` generates an A4 PDF (using jsPDF + jspdf-autotable) directly in the browser — no server round-trip. Contains company header, doc number, From/To/Transport columns, item table (no rates), and three signature lines (Store in-charge, Driver, Received at site). Downloaded as `{doc_no}.pdf`.

`PART_ACK` challan: site acknowledges less than dispatched; the challan stays IN TRANSIT for the remainder.

### PRN Dispatch Flow
1. Open a PRN from `/store/prns`.
2. Dispatch sheet (`/store/issue`) lets the storekeeper fill quantities per item.
3. If the store doesn't have enough of an item, `/store/source` raises a transfer request to ask another site to lend it.
4. Creating the challan fires `DC_OUT` movements and sets the challan to DISPATCHED.

### Site-to-Site Transfer Requests
Store-initiated only. The store picks a donor site; the donor accepts via their Approvals screen and writes a challan to the receiving site. The store sees all active requests on `/store/transfers`.

---

## API Endpoints

| Method | Path | What |
|--------|------|------|
| GET | `/store/prns` | PRNs queue for the selected store |
| GET | `/store/stock?storeId=` | Current stock |
| GET | `/store/movements?storeId=` | Movement ledger |
| GET | `/store/stores?branchId=` | Stores in branch |
| GET | `/grns/desk` | Approved POs ready to receive |
| GET | `/grns?storeId=` | GRN list |
| GET | `/grns/register` | GRN register (full history) |
| GET | `/grns/:id` | GRN detail |
| POST | `/purchase-orders/:id/receipts` | Create GRN (Store only) |
| POST | `/grns/:id/confirm` | Confirm GRN (writes stock_movement) |
| POST | `/challans` | Create delivery challan |
| POST | `/challans/:id/dispatch` | Dispatch (decrements stock) |
| GET | `/challans?storeId=` | Challan list |
| GET | `/challans/:id` | Challan detail |
| GET | `/transfers/store/:storeId` | Transfer requests raised by this store |
| POST | `/transfers` | Raise a site-to-site transfer request |

---

## Current State

✅ Fully built and working. Site-to-site transfers implemented.
