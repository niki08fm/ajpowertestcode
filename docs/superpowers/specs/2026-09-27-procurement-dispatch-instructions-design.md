# Procurement decides, the Store dispatches

**Status:** design, waiting for review · **Date:** 27 Sep 2026 · **Repo:** `ajpowertestcode` (main)

## 1. In one paragraph

Today the central store picks approved PRNs by itself and sends what it
likes. From now on **Procurement decides** how each PRN item is filled:
*send it from the store's stock* or *buy it*. A decision to send from stock
becomes a **dispatch instruction** to the Store. When something bought for
a PRN arrives at the central store (a confirmed GRN), the instruction is
raised **automatically**. The Store only sends what it has been instructed
to send. It works per site, and can merge several PRNs of one site into
**one delivery challan**, with the transport details and a **PDF slip**
for the driver.

## 2. What was agreed

| # | Decision |
|---|---|
| 1 | Procurement decides **per PRN item line**, for **any quantity**. Whatever is not decided stays on Procurement's list as "still to decide", and they can decide on it again later, from stock or by buying. |
| 2 | "Send from store" creates a dispatch instruction. "Buy" sends the item to the existing buying sheet → rate comparison → PO. **To buy = requested − instructed − already on a PO.** |
| 3 | An instruction **holds** its quantity on the shelf at once. Procurement only sees **free stock** = shelf − held, and cannot instruct more than the free stock. |
| 4 | **Decisions are final.** Procurement cannot cancel or reduce an instruction (may be revisited later). |
| 5 | Once instructed, fulfilling it is **the Store's job**. The Store may send any part of what is ready on a challan; the rest stays pending on the Store's list, still held, until it is all sent. Nothing goes back to Procurement. |
| 6 | A **confirmed GRN** at the central store raises instructions for the PRNs the PO was bought for, soonest-needed first. A draft GRN releases nothing. A PO delivered **straight to the site** needs no instruction. |
| 7 | The Store sees **PRNs**, not instructions: for each PRN, what is ready to send. PRNs of one site can be merged into one challan. |
| 8 | The Site sees, on each PRN item, **where it is**, in five words (§5). |
| 9 | The challan records **transport**. The driver gets a **PDF slip**: AJ Power header, site details, transport, material. **No rates or values.** |
| 10 | Existing PRNs, POs and challans are not changed. The new rules apply to decisions made from now on. No trial data is added. |

## 3. Worked example

Site **Kokapet towers** (Hyderabad).
**PRN/0012**, needed 30 Sep: Cable 100 m, MCB 20.
**PRN/0015**, needed 5 Oct: Cable 30 m.
Hyderabad central store holds Cable 70 m, of which 10 m is already held for another site; MCB none.

**Stage 1: PRN approved (unchanged).** The GM, then Management, approve PRN/0012.
The Site sees: Cable *Waiting for Procurement 100*, MCB *Waiting for Procurement 20*.

**Stage 2: Procurement decides.** "PRNs to decide" shows:

| Item | Requested | Store free stock | Still to decide |
|---|---|---|---|
| Cable | 100 m | 60 m (70 − 10 held) | 100 m |
| MCB | 20 | 0 | 20 |

- Cable: **Send from store 60** → instruction. Free cable drops to 0 at once.
- Cable: the remaining 40 → **Buy**. MCB 20 → **Buy** (no stock).
- PRN/0015 arrives the same day. Cable 30, no free stock → **Buy**.
- The buying sheet shows only the undecided remainder: Cable 70 (40 for 0012 + 30 for 0015), MCB 20 → **PO/0021**, approved, delivered to the central store.

The Site sees: Cable *At the store 60 · Being bought 40*, MCB *Being bought 20*.

**Stage 3: Store dispatches.** "PRNs to dispatch" shows *Kokapet · PRN/0012 · ready: Cable 60*. The store in-charge opens it, sends **50** (the lorry is full), enters transport → **DC/0008** → PDF slip.
The 10 m not sent stays ready on the Store's list, still held.
The Site sees: *On the road 50 · At the store 10 · Being bought 40*; after signing for DC/0008, *Received 50*.

**Stage 4: PO/0021 arrives.** The store confirms a GRN for Cable 70 and **MCB 12** (part delivery). The system raises, soonest-needed first:
Cable 40 → PRN/0012, Cable 30 → PRN/0015, MCB 12 → PRN/0012.
(Had only 50 m of cable come, PRN/0012 would get 40 and PRN/0015 10.)
Anything bought beyond the PRNs becomes free stock. Procurement does nothing here.

**Stage 5: One challan for both PRNs.** The Store clicks *all ready for Kokapet*:

| PRN | Item | Ready | Send now |
|---|---|---|---|
| 0012 | Cable | 50 (10 left + 40 new) | 50 |
| 0012 | MCB | 12 | 12 |
| 0015 | Cable | 30 | 30 |

→ **DC/0011**, one PDF slip.

**Stage 6: The rest.** The last 8 MCB arrive on a later GRN → instruction → next challan.
A PRN leaves Procurement's list when every item is decided, the Store's list when everything is sent, and the Site's list when everything is received.

## 4. Screens

### Procurement: "PRNs to decide" (replaces "To buy" as the landing screen)

- One block per PRN (site, PRN number, needed by), one row per item:
  requested · already decided (from store / on PO / already sent) · **still to decide** · **store free stock**.
- Actions per item: **Send from store** (a quantity, at most the smaller of still-to-decide and free stock) and **Buy** (puts the item on the buying sheet, which already exists).
- "Send from store" on several rows at once is one save.
- Follows the branch picker. Free stock is the branch's **central store**.

### Store: "PRNs to dispatch" (replaces "PRNs to fulfil")

- Grouped by site. One row per PRN: needed by · **ready to send** · sent so far · not yet ready (still with Procurement or being bought).
- By default only PRNs with something ready are listed; a toggle shows every open PRN.
- Tick PRNs of one site, or **All ready for this site** → the dispatch sheet.
- **Dispatch sheet:** one row per PRN item that is ready: *Ready*, *Send now* (starts at Ready; can be lowered, never raised above Ready or the shelf), shelf quantity. Under each item, in small text, why it is ready, e.g. *40 m from stock (Procurement, 22 Sep) · 20 m from PO/0012 received 25 Sep*.
- Items that are not ready are not on the sheet.
- Transport fields (§6), then **Create challan** → the PDF slip downloads.

### Site: on each PRN

A **Where it is** column per item, split into up to five words:

| Word | Meaning |
|---|---|
| Waiting for Procurement | nothing decided yet |
| Being bought | on a PO, not yet received at the store (or at site, for direct POs) |
| At the store | instructed, not yet sent |
| On the road | on a dispatched challan, not yet signed for |
| Received | signed for at the site |

Example: *Received 20 · On the road 30 (DC/0008) · At the store 10 · Being bought 40 (PO/0021, due 3 Oct)*.

Management and the GM see all three screens read-only, narrowed by the branch picker, as today.

## 5. Automatic release when a PO is received

- Runs when a GRN is **confirmed**, by either existing route: receiving against a PO with *confirm*, or confirming a draft GRN. It runs in the **same transaction**. If it fails, the GRN is not confirmed.
- For each GRN line, the PRNs its PO line was bought for (`po_line_indents`) share what arrived, **soonest needed first** (`needed_by`, then PRN date). Each PRN gets at most what that PO line was buying for it, minus what earlier GRNs already released to it.
- Anything left over is ordinary free stock.
- Only for POs delivered to a **store**. A PO delivered to a site is received by the site itself; nothing is instructed.
- The instruction records the PO, the PO line and the GRN it came from.

## 6. The challan and the driver's PDF slip

**New fields on the challan:** transport *Own vehicle / Hired*, transporter name (when hired), vehicle number (exists), driver name (exists), driver phone, LR / e-way bill number.

**PDF slip** (A4 portrait, a real `.pdf` generated in the browser). It downloads when the challan is created, and again from the challan page at any time.
- Header: **AJ Power Solutions** · branch · *Delivery challan* · DC number · date.
- From: store name and location. To: site name, code, location, site head, site store keeper.
- Transport: own/hired, transporter, vehicle number, driver name and phone, LR / e-way bill number.
- Material table: Sl no · item code · description · make · unit · quantity sent · PRN number.
- Number of lines.
- Signature boxes: *Store in-charge*, *Driver*, *Received at site (name, date)*.
- **No rates or values.**

## 7. Rules the server enforces

1. An instruction's quantity ≤ the PRN item's **still to decide** and ≤ the store's **free stock** for that item.
2. Instructions are never edited or deleted.
3. A challan line for a PRN item can carry at most that item's **ready** quantity (instructed − already sent through instructions), and never more than the shelf.
4. A challan to a site can only carry PRN material that has been instructed. (Lines answering a site-to-site transfer request work as today.)
5. Instructing, releasing on GRN and creating a challan **lock the store** for the moment they run, so two people cannot promise or send the same stock.
6. Only Procurement can instruct. Only the Store can create challans and confirm GRNs (unchanged).

**Counting (per PRN item):**
- *instructed* = sum of its instructions
- *sent through instructions* = challan quantities linked to them
- *ready* = instructed − sent through instructions
- *on PO* = quantity on submitted or approved POs for it (as today)
- *sent by other means* = challan quantities for it that are not linked to an instruction (challans from before this change, or transfers)
- **still to decide** = requested − *sent from the store by Procurement* − on PO − sent by other means (never below 0). Instructions raised by a GRN, or carried over, are not subtracted again: they are already counted under "on PO".
- **being bought** = requested − still to decide − at the store − on the road − received. For new PRNs this is exactly "on a PO, not yet released by a GRN or received at site", and the five words always add up to the requested quantity.
- **held (per store, item)** = sum of *ready* over that store's instructions
- **free stock** = shelf − held

## 8. Data (one migration, `029_dispatch_instructions.sql`)

No existing table loses a column. No existing rows are changed. No masters are touched.

**`dispatch_instructions`**: `id`, `branch_id`, `store_id` (the store that sends), `site_id`, `indent_id`, `item_id`, `make_id` (from the PRN line), `qty` (> 0), `source` (`PROCUREMENT` or `GRN`), `po_id`, `po_line_id`, `grn_id` (for `GRN` only), `created_by`, `created_at`. Shown to people as `INS-` + id.

`source` has a third value, `CARRIED`: migration `030_carry_over_instructions.sql` runs once and releases whatever had already been received at a store for an approved PRN, but not yet sent, before this change. Without it, the Store could not send that stock.

**`dc_line_instructions`**: `dc_line_id`, `instruction_id`, `qty` (> 0). Which instructions each challan line fulfilled.

**`delivery_challans`, new nullable columns**: `transport_mode` (`OWN` or `HIRED`), `transporter`, `driver_phone`, `lr_no`.

**Views**
- `v_instruction_status`: per instruction, qty, sent, ready.
- `v_store_held`: held quantity per store and item.
- `v_indent_item_flow` gains `instructed_qty`, `ready_qty`, `sent_other_qty`, `to_decide_qty`. `to_order_qty` becomes `to_decide_qty`, so the existing buying sheet and "To buy" automatically stop offering what was sent from stock.
- `v_indent_pipeline` gains the PRN-level sums of the same.

## 9. API

| Method | Path | What |
|---|---|---|
| GET | `/procurement/decide` | PRN items with requested, decided so far, still to decide, central store free stock. Filters: `branchId`, `siteId`, `q`. |
| POST | `/procurement/instructions` | `{ lines: [{ indentId, itemId, qty }] }` → instructions against the branch central store. 409 if over still-to-decide or free stock. |
| GET | `/procurement/instructions` | By `indentId` or `siteId`: the instructions and where they came from (for the "why ready" line). |
| GET | `/store/prns` | Adds `ready_qty`. `show=READY` (default) or `ALL`. |
| GET | `/store/issue` | Only ready lines, with `readyQty` and their sources. |
| POST | `/challans` | Lines for PRN items are filled from their ready instructions, oldest first. Refused over ready or without instructions. Accepts the transport fields. |
| GET | `/indents/:id` | Per item: waiting for Procurement, being bought, at the store, on the road, received. |
| (existing) | `POST /purchase-orders/:id/receipts`, `POST /grns/:id/confirm` | Call the release step (§5) when confirming. |

The release logic lives in one new file, `backend/src/lib/dispatch.js`, used by both GRN routes and by the challan route.

## 10. Frontend

| Screen | File |
|---|---|
| PRNs to decide | `pages/Procurement.jsx` (new screen, first under Procurement) |
| PRNs to dispatch, dispatch sheet | `pages/Store.jsx` (`Prns`, `IssueSheet`) |
| Challan transport fields, PDF slip | `pages/Store.jsx`, `pages/Challans.jsx`, new `components/challanPdf.js` |
| Where it is | `pages/Indents.jsx` (`IndentDetail`, list) |
| Menu labels | `App.jsx` (`SECTIONS`) |

New frontend dependency for the PDF: `jspdf` and `jspdf-autotable`, bundled (no CDN).

## 11. Not changing

- The PRN approval chain, POs and their approval, rate comparisons, GRN entry, site acknowledgement of challans, returns, transfers between sites, billing.
- The Store's "Ask another site" sourcing stays a Store action as today; what it sends counts as *sent by other means*.
- Rates: challans still stamp the store rate of the day; the slip just does not print it.
- Challans already created before the change.

## 12. Testing

Backend tests (`backend/tests/dispatch.test.js`):
- Instructing more than free stock, or more than still to decide, is refused. Two instructions cannot together exceed the shelf.
- An instruction lowers free stock and "to buy" at once.
- A confirmed GRN releases to PRNs soonest-needed first, capped at each PRN's share of the PO line; the rest stays free. A draft GRN releases nothing. A direct-to-site PO releases nothing.
- A challan cannot exceed ready or the shelf; a partial challan leaves the rest ready and held.
- Several PRNs of one site on one challan are split back to the right instructions.
- The "where it is" split adds up to the requested quantity.

Then an end-to-end run in the browser on a temporary local database (the example in §3), deleted afterwards. No trial data is committed.
