# Orders and challans as status cards: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the orders list and page, and the challans list and page, as status cards with trackers, one search box and one filter icon, and round icons for the rarer actions.

**Architecture:**
- Status rules (which bucket a document is in) live in a plain module with node tests.
- The shared look lives in `components/Flow.jsx`, with its own stylesheet.
- The four screens keep their current API calls and actions, and swap only their render.

**Tech Stack:** React 18, Vite 5, plain CSS on proto.css tokens, `node --test` for the status rules, Playwright for screenshots.

**Spec:** `docs/superpowers/specs/2026-12-17-orders-challans-cards-design.md`

## Global Constraints
- UI only. No backend, route or flow changes.
- Every action and download that exists today stays reachable.
- Challan screens show no money.
- Colours and fonts come from proto.css variables. No new libraries.
- Commit locally. Push to `backup/orders-cards` only. `main` only when the user says push.

## Review Focus
- **Empty list, or a filter that matches nothing:** show an empty card saying so, not a blank grid. (Tasks 3 and 5: screenshot with a filter that matches nothing.)
- **Order request with no PO yet** (`pos.length === 0`): the card still shows its status and its action, and opens the rate comparison. (Task 1: unit test.)
- **"Needs you" is Procurement-only:** for other logins, those orders count as Waiting for approval. (Task 1: unit test.)
- **Challan with nothing received** (`acked_qty = 0`) **and an on-the-road challan over 3 days:** the first is On the road; the second is late, shown red. (Task 1: unit test.)
- **Filter panel:** closes on Escape and on a click outside. Clear all resets the count on the icon to 0. (Task 2: checked in the browser in Task 7.)

---

### Task 1: Status rules

**Files:**
- Create: `frontend/src/lib/docStatus.js`
- Test: `frontend/src/lib/docStatus.test.mjs`

**Interfaces:**
- Produces:
  - `ORDER_ST`: an ordered array of `{ k, label, tone }`. The keys are `you`, `wait`, `placed`, `part`, `late`, `done`. The labels are Needs you, Waiting for approval, Placed, Part received, Late, Delivered.
  - `orderStatus(o, isProc) -> key`.
  - `CHALLAN_ST`: keys `road`, `late`, `part`, `done`. The labels are On the road, On the road 3+ days, Part received, Received.
  - `challanStatus(d, today) -> key`.
  - `tally(list, fn) -> { [key]: count }`.
- Tones are `info`, `attn`, `bad`, `done`, `neutral`.

- [ ] **Step 1:** Write the tests in `docStatus.test.mjs` with `node:test` and `assert`:
  - `orderStatus({group:'you',pos:[],late:0,pct:0}, true) === 'you'`.
  - The same order with `isProc` set to false gives `'wait'`.
  - `{group:'way',pct:0,late:0}` gives `'placed'`, and `pct:40` gives `'part'`.
  - `{group:'way',pct:40,late:2}` gives `'late'`, and `{group:'done',late:2}` gives `'done'`.
  - `challanStatus({state:'IN_TRANSIT',dc_date:'2026-12-10'}, '2026-12-17') === 'late'`, and with `dc_date:'2026-12-16'` it gives `'road'`.
  - `PART_ACK` gives `'part'`, and `ACKNOWLEDGED` gives `'done'`.
  - `tally` counts by key.
- [ ] **Step 2:** Run `cd frontend && node --test src/lib/docStatus.test.mjs`. It should fail with a module-not-found error.
- [ ] **Step 3:** Implement the module.
- [ ] **Step 4:** Run the tests again. All should pass.
- [ ] **Step 5:** Commit: "Orders and challans: the status each card is in".

### Task 2: Shared pieces

**Files:**
- Create: `frontend/src/components/Flow.jsx`, `frontend/src/flow.css` (imported from Flow.jsx).

**Interfaces:**
- Produces:
  - `ListHead({ title, count, find, setFind, ph, filters, children })`. `children` is the filter panel's body. The icon's badge shows `filters`.
  - `StatusBar({ items:[{k,label,tone,n}], on, set, hint })`. `on` is a key or null. `set(k)` toggles.
  - `Track({ steps:[{label, st:'done'|'now'|'bad'|''}] })` is the small card tracker. `BigTrack({ steps:[{label, sub, icon, st}] })` is the one on a document's page.
  - `RoundIcons({ items:[{icon, label, onClick, n?}] })`.
  - `Ring({ pct, parts?:[{pct, tone}], big, small })`.
  - `DocCard({ icon, tone, title, sub, pill:[text,tone], onOpen, children })`.
  - `FilterPanel` (internal to `ListHead`): opens from the icon and closes on Escape or a click outside.
- CSS follows the mockup's classes in `/tmp/mock/index.html`, renamed with an `fl-` prefix.

- [ ] **Step 1:** Write both files.
- [ ] **Step 2:** Run `npm run build`. It should succeed with no errors.
- [ ] **Step 3:** Commit: "Shared pieces for status cards".

### Task 3: Orders list (`Orders` in `pages/procure/Orders.jsx`)

- **Head:** `ListHead` with the search, plus a filter body:
  - status chips (`ORDER_ST`);
  - delivers to: Central stores or Sites, from `pos[].placeKind`;
  - placed: This week, This month, All;
  - sort: Newest, Due soonest, Value;
  - download this list: PDF and Excel. Keep `dlList`, and title the download with the active status label.
- **Status bar:** `StatusBar` over `tally(all, orderStatus)`. "Needs you" shows only for Procurement.
- **Cards:** `DocCard` with the cart icon, the order number, `supplier → to`, and the status pill.
  - The tracker is `Track` from `o.steps`, mapped to its labels.
  - The meta row has items, a received bar with %, the due date or "N days late" in red, and the value.
  - The card's existing `acts` button shows when present, and its click must not open the card.
  - Clicking the card opens `/procure/orders/:key`, or `/comparisons/:id` when there is no PO.
- **Removed:** the Cart button, fold/unfold, and the tabs.
- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the build.
- [ ] **Step 3:** Commit.

### Task 4: One order (`OrderDetail`)

- **Head box:** the badge, the order number, `supplier → places`, and a pill with `tag` plus %.
  - `BigTrack` from `o.steps`. Each step's `sub` is its date, or who it's waiting with.
- **RoundIcons:** PO document (opens `PoPaper`); `docs(o)` entries (PO PDF, Status PDF, Status Excel); PRNs (with count; toggles the existing PRN table below); Rate comparison (when `o.cmp`).
- **Locations:** with more than one, keep the location chips (as `sel`).
- **Items:** list rows with "rcv of qty uom", a bar, and red when short with nothing left to come.
- **Side panel:**
  - `Ring(pct)`.
  - Ordered, Received and Still to come in ₹. Received = Σ min(rcv, qty) × total / qty per line.
  - Deliveries from `o.grns`. Each row opens `openDoc('/grns/:id')` if the id exists; otherwise it is a plain row.
- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the build.
- [ ] **Step 3:** Commit.

### Task 5: Challans list (`StoreChallans`)

- **Head and status bar:** `ListHead` and `StatusBar` over `tally(mine, d => challanStatus(d, today()))`.
- **Filter body:** status chips; sent this week, this month or all; sort newest or oldest.
- **Cards:** `DocCard` with the truck icon, the number, "N lines · for PRNs · date", the pill, `from_name → to_name`, and `Track` (Packed, On the road, Received at site).
  - The meta row has vehicle and driver, plus "N not received" in red for part-received challans.
  - Clicking opens `/challans/:id`.
  - Papers move to the challan's page.
- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the build.
- [ ] **Step 3:** Commit.

### Task 6: One challan (`ChallanDetail`)

- **Head box:** the badge, the number, `from → to`, the pill (`dcState`), and `BigTrack` from `dcSteps`.
  - The main button stays: Dispatch or Confirm receipt, when allowed.
- **RoundIcons:**
  - Driver's copy and Delivery status (lift the two `save` calls out of `DcPapers` into an exported `useDcPapers(id)` in `store/common.jsx`).
  - Site receipts, through a small menu when there are several.
  - PRNs (with count; toggles the PRN table).
- **Items:** rows with "acked of sent uom", a bar, and red "N not received".
- **Side panel:** `Ring` of lines in full, with the short ones red; vehicle, driver, sent by, signed by; the existing next-step note.
- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the build.
- [ ] **Step 3:** Commit.

### Task 7: Check on real data

- [ ] **Step 1:** Start MySQL, the backend (`AUTH` on) and Vite on a local database with orders and challans.
- [ ] **Step 2:** Take Playwright screenshots of the four screens, the filter open, a status tapped, and a filter that matches nothing.
  - Check by eye: no overlap, no clipped labels, actions present, no money on challans.
  - Check that Escape closes the panel.
- [ ] **Step 3:** Fix anything found, re-shoot, commit, and push to `backup/orders-cards`.
