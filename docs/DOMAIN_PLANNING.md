# Domain: Planning Department

> Persona: **Planning Engineer** (e.g., Suresh Rao)
> Frontend section: `plan` in `SECTIONS` (App.jsx)
> For deep narrative, see: `APPLICATION_WORKFLOW_AND_USER_JOURNEY.md` §1–§2

---

## What Planning Does

Planning is the project foundation. It sets up sites, ingests client contracts, and prepares the technical breakdown that all downstream departments (Site, Store, Procure, Billing) operate against.

---

## Screens & Routes

| Screen | Route | File |
|--------|-------|------|
| Planning desk | `/desk/plan` | `pages/planning/Desk.jsx` |
| Sites list | `/sites` | `pages/planning/Sites.jsx` |
| Create new site | `/sites/new` | `pages/planning/NewSite.jsx` |
| Site detail / WO | `/sites/:id` | `pages/planning/SiteDetail.jsx` |
| BOQ list + preparation | `/boq` | `pages/planning/BoqList.jsx` + `BoqAmend.jsx` |
| Item master | `/items` | `pages/planning/Items.jsx` |
| Stores management | `/stores` | `pages/planning/Stores.jsx` |
| Clients | `/clients` | `pages/planning/Clients.jsx` |

---

## Key Concepts

### Site
The atomic unit of work. Every downstream document belongs to a site.

Requires **five role assignments** (DB-enforced):
- Branch (commercial entity)
- Site Head / Project Engineer (`head_user_id`)
- Project Manager (`pm_user_id`) — optional; if set, that person approves PRNs alone
- Site Storekeeper (`keeper_user_id`)
- General Manager (`gm_user_id`, `ck_site_gm` constraint)

### Client
Created inline via `ClientPicker`. Duplicate names return `409 + { clientId }` so the picker selects the existing one rather than erroring. A client belongs to one branch; sites may only use a client from their own branch. The Clients screen lets the branch be corrected up until the client has its first site.

### Work Order (WO)
Client's legal agreement. Uploaded as Excel/CSV → `POST /work-orders/parse`. **Permanently LOCKED** once created — scope changes go through BOQ amendments only.

### BOQ (Bill of Quantities)
Technical breakdown: which items make up one unit of each WO line, and how many.

`boq_qty = item_qty × contracted_qty`

**Overrun policies** at submission:
- `overAllow: false` — hard stop.
- `overAllow: true, overPct: 10` — warn up to 10%.
- `overAllow: true, overPct: 0` — unlimited.

**BOQ lifecycle (two-level approval):**
```
DRAFT → SUBMITTED → LOCKED
            ↓
         RETURNED (with note) → back to DRAFT
```
Level 1 = GM of the site. Level 2 = any Management user who didn't sign level 1.

### BOQ Amendment
Raised against the **WO line**, not individual items. System recalculates component quantities proportionally. Original contracted qty is preserved. An amendment does not raise the billing ceiling — material still needs to be indented.

### Items (Item Master)
2,607 pre-seeded electrical items. Duplicate prevention via `norm_key` + `sort_key`. Adding a new item: code is assigned from the category automatically. Store department is the only one who can add items.

### Planning Board (`pages/planning/board.js`)
`usePlanningBoard(active, branchId)` — loads site and BOQ state, returns arrays. `stateOf(site)` returns a key (`NOWO`, `NOBOQ`, `DRAFT`, `SUBMITTED`, `RETURNED`, `AMEND`, `LOCKED`). Used for desk badge counts and the bell icon.

---

## API Endpoints

| Method | Path | What |
|--------|------|------|
| GET | `/sites?branchId=` | List sites |
| POST | `/sites` | Create site |
| PATCH | `/sites/:id` | Update site |
| GET | `/sites/stores/list` | Stores for site picker |
| GET | `/masters/clients?branchId=` | Client list |
| POST | `/masters/clients` | Create client (409 + clientId on duplicate) |
| PATCH | `/masters/clients/:id` | Update client (branch correction) |
| GET | `/masters/branches` | All branches |
| GET | `/masters/users?department=` | Users (for pickers) |
| POST | `/work-orders/parse` | Parse Excel/CSV upload |
| POST | `/work-orders` | Create WO |
| GET | `/work-orders/site/:id` | WO for a site |
| POST | `/boq/prepare` | Prepare BOQ (create recipe) |
| PUT | `/boq/:id/wo-line/:woLineId` | Update component recipe |
| POST | `/boq/:id/submit` | Submit BOQ (opens approval chain) |
| POST | `/boq/:id/decide` | GM / Management approve or return |
| GET | `/boq/:id/amend-sheet` | Amendment sheet |
| POST | `/boq/:id/amendments` | Submit amendments |
| GET | `/items` | Item list (paged, server-side search) |
| GET | `/items/search?q=` | Token-based typeahead |
| POST | `/items` | Create item (Store only) |
| PATCH | `/items/:id` | Update item |

---

## Current State

✅ Fully built and working. Two-level BOQ approval chain implemented.
