# Store dashboard and Pack by site: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Classic store Home with charts, and Pack & dispatch as compact site cards.
**Architecture:**
- One read-only endpoint gives the trends.
- Home combines `/storeops/home` and `/storeops/trends`.
- Pack combines `/storeops/queue` and the store's challans.
- Charts are hand-drawn SVG.
- Styles go in `frontend/src/storeDash.css`.

**Tech Stack:** Express and MySQL (node:test), React 18 and Vite.
**Spec:** `docs/superpowers/specs/2026-12-17-store-dashboard-pack-design.md`

## Global Constraints
- Read-only. No migration and nothing new stored.
- Opening challans (note `Opening%`) are left out of the trends.
- No new libraries.
- Commit locally. Push to `backup/store-dashboard` only.

## Review Focus
- **A new store with no movements:** charts show empty states, and nothing divides by zero. (Task 1 test: trends on an empty store.)
- **A site whose PRNs are all waiting for stock:** its card shows 0 ready and Pack is disabled. (Task 3: checked in a screenshot.)
- **No PRN has a needed-by date:** sent-on-time shows "No PRNs with a needed-by date yet", not 0%. (Task 1 test.)
- **The 90-day period:** buckets stay at 7 for the trend lines and the axis labels don't overlap. (Task 2: checked in a screenshot.)
- **A long site name:** it is cut with an ellipsis and doesn't push the card wider. (Task 3: checked in a screenshot.)

### Task 1: `GET /storeops/trends`
**Files:** Modify `backend/src/modules/storeops.routes.js`. Test: `backend/tests/storeops.test.js`.
**Produces:** `{ store, days:[{date,out,in}], onTime:{on,late,avgWait}|{none:true}, ages:[{k,label,n}], longest:[{id,docNo,site,days,notReady}], categories:[{name,items,free,aside,review}], movers:[{itemId,code,name,uom,qty,buckets:[7 numbers]}] }`. `free`, `aside` and `review` are percentages from 0 to 100.
- [ ] Add tests:
  - On a fresh store: `days.length === 14`, every out and in is 0, `onTime.none === true`, and the sum of `ages` n is 0.
  - After the first store test: today's `in` is at least 2 (two shelved rows), the open PRN counts in the `today` age bucket, and the cable's category is listed.
- [ ] Run `npm test -- tests/storeops.test.js`. Expect the new tests to fail with 404.
- [ ] Implement the endpoint. `days` is validated to 14, 30 or 90 (default 14).
- [ ] Run the tests again. Expect them to pass.
- [ ] Commit.

### Task 2: Store Home (Classic)
**Files:** Rewrite `frontend/src/pages/store/StoreHome.jsx`. Create `frontend/src/storeDash.css`.
- [ ] Build these parts, using the mockup's classes renamed with an `sd-` prefix:
  - greeting, date and store;
  - the KPI band;
  - Ready to pack (site tiles, the first 4);
  - Lines in and out (grouped bars);
  - PRNs sent on time (gauge);
  - To send next (table, 8 rows);
  - PRNs waiting by age, plus the three waiting longest;
  - Stock by category;
  - Most sent;
  - Damage & missing waiting, with Report damage (`MarkLoss`).
- [ ] Run `npm run build`. Expect it to pass.
- [ ] Commit.

### Task 3: Pack & dispatch by site
**Files:** Modify `frontend/src/pages/store/Pack.jsx` (only the default export `Pack`). Use `storeDash.css`.
- [ ] Build these parts:
  - group the queue by site (the `ready`, `wait` and `held` keys);
  - card counts per line: ready when `ready >= toSend`, part when `ready > 0`, po when `coming > 0`, none otherwise;
  - the last challan per site, from `/challans?fromSiteId=&state=ALL`;
  - search and the Filter panel;
  - View more as a panel over the cards below;
  - Pack goes to `/store/dispatch/:siteId`.
- [ ] Run `npm run build`. Expect it to pass.
- [ ] Commit.

### Task 4: Check on data
- [ ] Load a local database with a store, PRNs ready and waiting, challans and GRNs.
- [ ] Take Playwright screenshots of Home (14 and 90 days), Pack (one card open, a filter on) and an empty store.
- [ ] Fix anything found.
- [ ] Commit and push to `backup/store-dashboard`.
