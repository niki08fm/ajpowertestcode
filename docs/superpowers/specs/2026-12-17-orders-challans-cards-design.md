# Orders and challans as status cards: design

Approved by the user on 17 Dec 2026 from the mockup (`orders.png`, `filter.png`, `order.png`, `challans.png`, `challan.png`).

## Intent
Procurement's orders and the store's challans should read at a glance, in the spirit of Blinkit's order tracking. Each document is a card with a status tracker. There is no row of buttons: one search box and one filter icon. Rarely used actions are round icons on the document's own page.

## Scope
Four screens, UI only:
- Orders list (`/procure/orders`) and one order (`/procure/orders/:key`): `pages/procure/Orders.jsx`.
- Challans list (`/challans`, `StoreChallans` in `pages/store/ReceiveChallans.jsx`) and one challan (`/challans/:id`, `ChallanDetail` in `pages/Challans.jsx`).

## Goals
- Lists:
  - A head with the title and count, a round search box, and a filter icon showing the number of active filters.
  - A status bar: one bar coloured by status, with count chips. Tapping a colour or chip shows only those cards.
  - A grid of two-column cards. Each card has a round icon badge, the document number, who it is from and to, a status pill, a small tracker, and a meta row.
- Filter panel: status chips, where it goes, date, sort, and downloading the list. "Show N" applies the choices and "Clear all" resets them.
- One document:
  - A head box with a round badge, the number, from → to, a status pill, and a big tracker with dates and names under each step.
  - A row of round icons for the less-used actions.
  - Items as a list, each showing "received of ordered/sent" with a bar. Shorts are red.
  - A side panel with a ring chart and key facts. An order's side panel also shows its deliveries; a challan's shows the next step.

## Non-goals
- No change to backend, routes, flows, approvals or entry forms. Confirm receipt, Dispatch, Fix and resend, Send again, Cancel request, and Choose delivery all stay, with the same behaviour.
- The site's Receive deliveries screen and the GRN screens are not part of this change.
- The phone layout is not designed. The card grid drops to one column on narrow screens, and that is all.

## Anti-goals
- A challan screen showing money (site users see challans).
- Losing any download that exists today: PO PDF, order status PDF and Excel, list PDF and Excel, challan slip, DC status, site receipts.

## Approaches
1. **Restyle in place (chosen).** Add a small set of shared pieces (`components/Flow.jsx`: StatusBar, FilterButton and FilterPanel, Track, BigTrack, RoundIcons, Ring) with their own stylesheet. Rebuild the four screens' render on top of them, using the data they already fetch. This is the least risk: no API change, and the same data drives the same rules.
2. Build new screens beside the old ones behind a switch. Rejected: two versions to keep alive, for screens the user has already approved.
3. A generic "document card" framework for every document type. Rejected for now: the user asked for these two. The shared pieces can grow into that later.

## Mapping from mockup to real data (builder's calls)
- **Orders, status:**
  - Needs you (Procurement only): `group=you`.
  - Waiting for approval: `wait`.
  - Placed, nothing received: `way` with `pct=0`.
  - Part received: `way` with `pct>0`.
  - Late: `late>0`, and not delivered.
  - Delivered: `done`.
  - A late order counts under Late only.
- **Orders, tracker:** the order's own `steps` (approvals, then deliveries) as they are today.
- **Orders, opening a card:** opens the order. An order request with no PO yet opens its rate comparison. A card that needs an action shows that one button.
- **Orders, list download:** moves into the filter panel.
- **Orders, Cart button and fold/unfold:** removed. Cart is in the menu, and cards open the page.
- **One order:**
  - Round icons: PO document (view), Purchase order PDF, Order status PDF, Order status Excel, PRNs (count; opens the PRN list), Rate comparison.
  - Several delivery locations stay as location chips above the items.
  - Side panel: a received % ring, Ordered / Received / Still to come in ₹ including GST from the order lines, and its GRNs.
- **Challans, status:**
  - On the road: `IN_TRANSIT`. It is late after 3 days on the road.
  - Part received: `PART_ACK`.
  - Received: `ACKNOWLEDGED`.
  - Drafts and cancelled challans stay hidden from this list, as now.
- **Challans, card tracker:** Packed → On the road → Received at site.
- **One challan:**
  - Round icons: driver's copy, delivery status, site receipts, PRNs (count).
  - Dispatch and Confirm receipt stay as the one main button in the head, when allowed.
  - Side panel: an "items in full" ring, vehicle, driver, sent by, signed by, and the next-step note.

## Constraints
- Colours, fonts and the navy menu rail stay as they are (proto.css tokens).
- No new libraries. No TypeScript.
- Screenshots of the real screens go to the user before anything is pushed to `main`.
