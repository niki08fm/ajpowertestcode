# Store login: classic dashboard and Pack & dispatch by site — design

Approved 17 Dec 2026 from mockups `dash-a2.png` (Classic) and `pack2-board.png` (compact site cards, View more).

## Intent
The store keeper opens Home and sees, at a glance, what to send, what is ready, what is on the road, what is coming and what is short, plus how the store has been doing (lines in and out, PRNs sent on time, PRNs waiting by age, stock by category, most sent). Pack & dispatch shows every site as a small card: its PRN numbers, how much is ready, one Pack button, details behind View more.

## Scope (this round)
- Store Home (`pages/store/StoreHome.jsx`), Classic layout.
- Pack & dispatch first screen (`Pack` in `pages/store/Pack.jsx`) as compact site cards. The three pack steps (`PackTo`) keep their current screens for now.
- One read-only endpoint `GET /storeops/trends?storeId=&days=14|30|90` for the charts.

## Not in scope
- No change to how packing, dispatch, PRNs or stock work. Nothing new is stored.
- PRNs to fulfil, Stock, Receive and the rest come next in the same style.

## Decisions (the builder's calls, from what the data holds)
- KPI band: To send, Ready now, On the road, Coming in, Running low. These come from `/storeops/home`. The mockup's 7-day trend lines are left out: the system keeps no daily snapshots of these counts, and drawing them would mean inventing numbers.
- The period switch is 14 days, 30 days or 90 days, and drives the charts. "Today" is dropped: a one-day chart says nothing.
- Lines in and out: one stock row is one line. Out is the store's `DC_OUT` rows; in is its `GRN` and `DC_IN` rows. The site-opening challans (note starting "Opening") are left out of all trends, because they are history, not work.
- Sent on time: each (challan, PRN) pair from this store in the period whose PRN has a needed-by date. It is on time if the challan date is on or before that date. The average wait is the days from the PRN date to the challan date.
- Waiting by age: open PRNs in the queue, by days since the PRN date: today, 1–3, 4–7, over a week. The three waiting longest are listed below.
- Stock by category: the top 6 categories by number of items on the shelf. Each item's free, set-aside and under-review shares are averaged, because units differ within a category.
- Most sent: the top 4 items by quantity sent in the period, each with a trend line over 7 equal buckets of the period.
- Damage & missing waiting, and the Report damage action, stay on Home in a small panel, so no feature is lost.
- Pack cards:
  - Cover every site with something still to send.
  - Sort by the earliest needed-by date.
  - Show the colour strip (late, due today, soon, later), the site, the PM if known, "N days late", "due today" or "needed in N days", the PRN numbers, "x of y items ready" with a bar, View more and Pack.
  - Pack is disabled when nothing is ready.
  - View more shows four counts: ready, only part on the shelf, coming from a supplier, not in stock (held for review counts here).
  - It also shows each PRN's tracker (Approved → Ready → On the road → Received), plus the last challan to the site. There is no "Packed" step, because the system has no packed state.
- Pack screen top: search (site, PRN, item) and a Filter panel (Late, Due today, Everything ready, Waiting for stock).
