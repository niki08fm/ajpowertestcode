# Domain: Site Department

> Personas: **Site Engineer / Project Manager** (raises indents, expenses), **Site Storekeeper** (inbox, issues, returns)
> Frontend section: `site` in `SECTIONS` (App.jsx)
> For deep narrative, see: `APPLICATION_WORKFLOW_AND_USER_JOURNEY.md` §3, §6, §7, §8

---

## What Site Does

Site covers everything at the physical job site: requesting materials, receiving deliveries, issuing to field workers, accepting returns, and claiming operational expenses.

**Critical rule**: Site screens show **quantities only — no rates, no rupee values.** The only exception is `/site/expenses`.

---

## Screens & Routes

| Screen | Route | File(s) |
|--------|-------|---------|
| Material indents (PRNs) | `/indents` | `pages/Indents.jsx` |
| Indent cart (new/edit) | `/indents/new`, `/indents/:id/edit` | `pages/IndentCart.jsx` |
| Indent detail | `/indents/:id` | `pages/IndentDetail.jsx` |
| Site inbox | `/site/inbox` | `pages/SiteStore.jsx` → `SiteInbox` |
| Site stock | `/site/stock` | `pages/SiteStore.jsx` → `SiteStock` |
| Issue material | `/site/issue` | `pages/Consumption.jsx` → `IssueStock` |
| Material returns | `/site/returns` | `pages/Consumption.jsx` → `ReturnStock` |
| Transactions | `/site/transactions` | `pages/Tracking.jsx` → `Transactions` |
| Audit | `/site/audit` | `pages/Tracking.jsx` → `Audit` |
| Consumption | `/site/consumption` | `pages/Tracking.jsx` → `Consumed` |
| Site expenses | `/site/expenses` | `pages/Expenses.jsx` |
| Send to another site | `/site/transfers` | `pages/Transfers.jsx` → `SiteTransfers` |
| Sent to other sites | `/site/sent` | `pages/Transfers.jsx` → `SentAndReorder` |

---

## Key Concepts

### Indents (PRNs) — lifecycle and approval routing

```
DRAFT → SUBMITTED → APPROVED → FULFILLED
             ↓
          RETURNED (with note) → back to DRAFT
```

**Approval routing** (decided when submitted, fixed until the next resubmit):
- Site has a **Project Manager** AND the raiser is **not** the PM → **PM only** (1 level, no GM/Management needed).
- Otherwise → **GM → Management** (2 levels).

This means a PM approves everyone else's PRNs on their projects. Their own PRNs go through the full chain (so nobody approves their own).

Pre-check (`POST /indents/evaluate`): classifies each item as `none` / `warn` / `bad` (stock availability check).

On approval: **rollup** merges duplicate items across BOQ lines, updating `indent_items` in place.

The indent is also the **billing ceiling** — `indented_qty` is what can be billed.

### Consumables PRN (CPRN)

Raise a PRN asks first: Billable (against the BOQ, as above) or Consumable. A consumables PRN names items of the item master (type Consumable) that are not on the site's BOQ, needs no locked BOQ, has no estimate and never reaches the BOQ or a bill. One approval: the site's project manager, or the GM alone when the project manager raised it or the site has none. After that it is a PRN like any other.

### Site Inbox
IN TRANSIT challans appear here. The storekeeper (or PM/Site person) verifies and acknowledges (full or `PART_ACK`). Acknowledging writes a `DC_IN` movement to `stock_movements`.

### Issue Material
- Worker names are **typed free-text** (field labour are not system users).
- Rate stamped silently at central store rate for the document date.
- Stock constraint enforced inside the DB transaction.
- **Only the site's designated store keeper** may issue material (`keeper_user_id` on the site).

### Material Returns
- **Person is selected**, never typed — only people currently holding something appear.
- Not linked to a specific issue slip (migration 018 removed that FK).
- Cost reversal at central store rate on the return date.

### Site Expenses — lifecycle
```
DRAFT → SUBMITTED → APPROVED / REJECTED / RETURNED
```
- `approved_amount` is NULL until decided, never 0.
- Partial approval: both figures on one document. `PART_APPROVED` is a derived state.
- Approving more than claimed is refused by DB constraint.
- A cut/refusal/return requires a reason.
- Approval goes through the standard two-level chain (GM → Management).

### Site-to-Site Transfers
When the store cannot fill a PRN but another site holds the material:
1. Store raises a transfer request targeting the donor site.
2. Donor site accepts (via Approvals or site/transfers screen) and writes an ordinary challan.
3. Receiving site acknowledges the challan as normal (DC_IN movement).
4. Donor site sees what it lent on `/site/sent` and can reorder from the store — a real PRN that does NOT count against the BOQ a second time.

---

## API Endpoints

### Indents
| Method | Path | What |
|--------|------|------|
| GET | `/indents?branchId=&siteId=&status=` | List |
| POST | `/indents/evaluate` | Dry-run qty check |
| POST | `/indents` | Create |
| GET | `/indents/:id` | Detail |
| PATCH | `/indents/:id` | Update draft |
| POST | `/indents/:id/decide` | Approve / Return (PM, GM or Management depending on routing) |

### Site Store & Consumption
| Method | Path | What |
|--------|------|------|
| GET | `/site-store/:siteId/inbox` | Inbound challans |
| POST | `/challans/:id/acknowledge` | Sign for delivery |
| GET | `/site-store/:siteId/stock` | Current site stock |
| GET | `/consumption/issuable/:siteId` | Items available to issue |
| GET | `/consumption/returnable/:siteId` | Person + items to return |
| GET | `/consumption/people/:siteId` | Names used at this site |
| POST | `/consumption/issues` | Record issue (store keeper only) |
| POST | `/consumption/returns` | Record return |

### Tracking
| Method | Path | What |
|--------|------|------|
| GET | `/tracking/transactions` | Movement ledger |
| GET | `/tracking/audit/item/:itemId` | Item history at a site |
| GET | `/tracking/audit/person` | Person audit |
| GET | `/tracking/consumed` | Net consumption |

### Expenses
| Method | Path | What |
|--------|------|------|
| GET | `/expenses?siteId=&status=` | List |
| POST | `/expenses` | Create |
| PATCH | `/expenses/:id` | Edit draft |
| POST | `/expenses/:id/decide` | Approve / Reject / Return |
| GET | `/expenses/categories` | Category list |

### Transfers
| Method | Path | What |
|--------|------|------|
| GET | `/transfers/site/:siteId/outgoing` | What this site has been asked to send |
| POST | `/transfers/:id/decide` | Accept or decline a transfer request |
| GET | `/transfers/site/:siteId/sent` | What this site has lent out |
| POST | `/transfers/site/:siteId/reorder` | Raise a reorder PRN for lent material |

---

## Current State

✅ All Site screens fully built and working. Project Manager approval routing implemented.
