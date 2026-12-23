# The redesign

The AJ Power ERP screens are being rebuilt to the design agreed in the
prototype, directly on `main`, one step and one feature at a time. Each
feature goes the way the prototype was built:

1. the prototype screen for it is the starting point (`design/prototype`);
2. the backend route, rules and any migration are built and tested;
3. the React screen is built to match the prototype;
4. CI runs the backend tests (MySQL 8.4), builds the frontend and
   screenshots every screen for every login (branch `ci-shots`);
5. the screenshots are reviewed next to the prototype, changes are made,
   and only then does the next feature start.

## Stack (unchanged)

React 18 + Vite 5 + react-router 6 in `frontend/`, Node + Express 4 + Zod in
`backend/`, MySQL 8.4 (Aiven in production). Not MongoDB: the ERP's figures
are ledger views over DECIMAL quantities and money, written in transactions
with an append-only audit log, which is what a relational database is for.

## The prototype is the spec, not the code

`design/prototype/` is the clickable prototype exactly as it was agreed
(open `design/prototype/index.html` in a browser; it runs on sample data).
It is a reference for layout, wording, behaviour and rules. It is not
shipped: it keeps all data in the browser and works every figure out
client-side, which is fine for a prototype and wrong for production.

Production rules for every rebuilt screen:

- **JSX components and ES modules** in `frontend/src`, lazy-loaded per route
  through react-router, sharing `components/` (design system) and `api.js`.
- **The server owns data and rules.** Each screen reads from an API route that
  returns only what that login may see (site scope, money by role) and writes
  through a route that re-checks every rule in one `tx()` with an audit-log
  entry. Figures (stock, P&L, ageing) are worked out in SQL views or on the
  server, never trusted from the browser.
- **Database changes are additive migrations** (`backend/src/db/migrations`).
- **Tests**: a backend test file per department in `backend/tests`, run by CI
  against MySQL 8.4 on every push; CI also builds the frontend and screenshots
  every screen for every login (branch `shots-redesign`) to compare with the
  prototype.

## Order of work

1. **Design system and shell**: the prototype's tokens, type (Inter), cards,
   tiles, chips, tables, banners and modals as React components; the sidebar,
   top bar, breadcrumb, branch picker, bell and profile; menus by role as in
   the prototype; a Home per role.
2. **Planning**: sites, new site with work-order draft autosave, the project
   page (overview, PRNs, deliveries, bills, BOQ progress, documents with work
   order and BOQ PDF/Excel), BOQ with ranked makes (preference 1, 2, 3 …),
   amendments.
3. **Site and site store keeper**: PRNs (make preference 1 by default,
   changeable within the BOQ's list), receive, site stock, issue and take
   back, expenses, send to another site.
4. **Central store**: pack and dispatch by make (another BOQ make only with
   the PM's or GM's OK), PRNs to fulfil, receive from suppliers, stock, stock
   audit, damage and missing, request material, challans.
5. **Procurement**: PRNs to decide, cart, compare quotes and order, orders,
   stock everywhere.
6. **Billing**: projects, raise RA bill with no cap (lines past the indent are
   flagged for the approvers), RA bills.
7. **Management and GM**: approvals, tracker (pending and history),
   financials with site-by-site P&L, material, departments, consolidated
   reports.
8. **Report center**, then remove the old screens and update the docs.

## Progress

- Step 1a ✅ type (Inter) and the prototype's scale; one flat sidebar for
  every login with small-capital captions; "Department / Screen" top bar.
- Step 1b ✅ the prototype's stylesheet is the app's (`frontend/src/proto.css`,
  verbatim; the older `styles.css` keeps only what the prototype does not
  define); the shell renders the prototype's markup (menu rail, top bar with
  the branch picker, bell and profile, phone drawer); the prototype's icons;
  dialogs in the prototype's markup.
- Planning ✅ Home (track, needs, amendments, Customize), Sites, BOQs list,
  Report center with Project status, Work order register, BOQ status and
  amendments, Lines past the estimate (PDF/Excel, pins, saved versions),
  site page (flow, setting-up steps, PRNs, amendments, BOQ change log,
  activity log, site details, change the team).
- Planning ✅ also: the BOQ sheet with makes in order of preference
  (Preference 1, 2, 3; migration 038 — this app's own addition, the
  prototype has one make); the work order and the BOQ as documents, PDF and
  Excel, from the work-order sheet on the site page, the BOQ window when it
  is not being edited, and a project's Documents tab for Management and the
  GM (lib/planDocs.js, laid out as the prototype's woPdf, woXlsx, boqPdf and
  boqXlsx; the work order carries rates only for logins that see contract
  money); New site, Clients, Stores and Item master in the prototype's
  markup.
- Site ✅ Home; PRNs (list, the PRN page, raise and change with make
  preference 1 by default); Receive deliveries (challans and direct POs);
  Site stock with an item's ledger; Expenses with photos of the bill (a claim
  cannot be sent without one; migration 039); Send to another site (answer,
  dispatch) and Sent to other sites (reorder what was sent); Issue, Take back
  and Who holds what for the store keeper, with the printable slip; Progress
  line by line for the project manager; the site reports in the Report center
  (Pending PRNs, PRN summary by item, Received at site, Still to receive,
  Stock summary, Item history, Current stock, Consumption, Person audit) with
  the prototype's filters and charts. The Site menu is the prototype's.
- Site store keeper ✅ a Site login that only keeps site stores (it keeps
  at least one, and is not head, project manager or team on any site whose
  store it does not keep) is a store keeper: its menu is Home, Reports, then
  Site store — Store, Receive deliveries, Send to another site; its Home
  leads with Issue, Take back and Receive deliveries, with deliveries coming
  beside its recent slips; the site picker says "site store"; the profile
  says Store keeper. The server refuses it PRNs, reorders and expenses
  (lib/access.js, `keeperOnly`), as the prototype's KEEPER role does.

- Central store ✅ Home as a live board (going out, coming in, damage &
  missing, running short); PRNs to fulfil (by PRN or by item) and a PRN as
  the store sees it; Pack & dispatch site by site with the three-step pack
  (choose PRNs, pack and tick, say why anything is short with photos, the
  vehicle); Receive from suppliers with GRNs; Stock as cards or a table
  (set aside, under review, free) and an item's page with its movement;
  Stock audit (save for later, differences as one note); Damage & missing
  (Procurement checks, Management approves, then an ADJUST movement);
  Request material; Challans with slip, status report and acknowledgement
  slips; the store reports (opening to closing, item history, GRN book,
  challans sent, challan status, damage, missing). Backend: /storeops and
  migration 040 (additive).
- Store requests show "Ordered", "Part received" and "Received in full" once
  Procurement buys against them.
- Store, premium design (23 Dec 2026, branch store-redesign; reference: the
  "AJ Power ERP redesign" prototype): the Store department only, over the same
  APIs. `storeV2.css` (new `sv-*` parts, and overrides scoped to
  `.app.dept-store`, so no other department changes): number cards, one Filter
  button with the search inside (no rows of chips: chip rows read as tabs),
  clean paged tables, sites side by side on Home and Pack & dispatch, challans
  tracked like orders (Packed, On the road, At site), Stock as a paged table
  (cards still one click away), and the challan and the goods receipt read as
  paper with the status stamped on it and a rail of steps, actions and linked
  PRNs (`pages/store/Paper.jsx`). Phone: four tabs (Today, Receive, Pack,
  Report; the stock audit opens from Today), Today with your documents and
  their status and the store log, and the picker counter with −10, +10 and All.

- Documents that run to hundreds of items (24 Dec 2026, branch backup/doc-view):
  one view, `components/DocView.jsx` + `docView.css`, on Orders (`/procure/orders`)
  and Challans (`/challans`), web and phone. The list is a normal full-width table,
  each row with its status line (`DocTable`: the steps named once in the head, the
  last stretch filled with what has arrived). One opens on the full page: its head
  and tabs stay, only the items scroll, in one frame, with their own search and one
  filter symbol; an item opens under itself. It replaces the challan drawn as paper;
  the goods receipt still is, and the order signing page, PRNs and Approvals follow.
- Top bar (24 Dec 2026): only the screen's name, the branch or place picker, the bell
  and the profile. No universal search, no trail, no date. A page does not repeat the
  screen's name as a heading, and has no explanation line under a title.

- Procurement ✅ Home (to do at a glance, short in the store, needs you;
  stock check, orders in flight and buying numbers under Customize); PRNs
  (to decide with the suggestion — free stock first, soonest needed first —
  line by line from the store, buy, split or ask a site; store requests to
  the cart or closed with a reason; decided PRNs followed to site with the
  fill bar); Cart (item by item across PRNs and store requests, change or
  remove a part, send from the store instead, locked while in an order
  request); Checkout (compare quotes with Excel out and back, delivery per
  site, review and send); Orders (every order from the moment it is sent,
  its steps and locations, status PDF/Excel; one order in full with the PO
  document); Stock everywhere (places, heat grid or cards, one item's ring);
  Suppliers (performance, add and edit); Damage & missing in Approvals.
  Backend: /procure, lib/procure.js, migration 041 (additive).
- How an order is placed: Management signs the order request's rates twice;
  the orders then place themselves, one purchase order per delivery
  address (the prototype draws one order with several addresses), each
  signed by the GM of the project it serves, then Management.

- Management and the GM ✅ Home (to do at a glance, waiting on you, projects
  worst first, money this month, pending across the company; portfolio
  numbers, departments, needs attention, where approvals are waiting, and
  billed and cost by month under Customize); Approvals (waiting on me,
  everything waiting, decided by me, and the approval sheet for all eight
  kinds of paper); Tracker (pending and history, by type and by age);
  Financials (month, site, site by site, visual and statement, PDF/Excel);
  Projects and one project (overview, PRNs, deliveries, bills, BOQ
  progress, documents); Progress for the GM; Material (the store and the
  sites); Departments with each department's own desk read-only; Report
  center with the consolidated report (P&L, cost, material, pending);
  Logins and access (switch a login on or off, add a login, the role
  matrix). Backend: /mgmt, lib/mgmt.js, /approvals?all=1 and
  /approvals/sheet, lib/apsheet.js.
- Billing ✅ Home (left to bill, with approval, drafts, raised this month;
  left to bill by project, open RA bills; the chart and needs you under
  Customize); Projects (a card per project with its next RA bill); one
  project's billing overview; the bill sheet (indented till date, previous
  RA bill, billed till date, left to bill, this bill, with flags); RA bills
  and one bill with its approval. Billing has no ceiling: a line past the
  indent or the contract is flagged, never refused (CLAUDE.md invariant 4).
  Backend: /billdesk, POST /bills/check.
- Not yet: the role matrix is read from the rules in lib/access.js and is
  not edited on the screen (the prototype's Save only showed a message).

- Old screens removed: Pending PRNs and To buy, the rate comparison and
  purchase order lists, the old store screens (PRNs to dispatch, dispatch
  sheet, ask another site, site-to-site requests, the non-store stock and
  movement screens, the GRN register), the site ledgers (transactions,
  audit trail, consumption), Expense report and Profit & loss, the old
  billing sheet, Users, Management's first Home and the parked department
  desks. Each old address redirects to the screen that replaced it. The
  pages for one challan, comparison, GRN or purchase order stay, because
  PRNs, projects, Approvals and alerts open them.

- Report center ✅ every register in the prototype, each open only to the
  logins the prototype names and cut to the money each may see: Profit and
  loss, Expense report, Site expense register; Delays and issues, Approval
  turnaround, Document ageing, Where value is stuck; Material
  reconciliation; the PRN register (open or fully received) and the
  delivery challan register with each challan's papers; Store stock
  position, Every stock movement (with the Where filter), Stock everywhere
  (with the share card: stores, sites, on the road), the GRN register;
  Purchase register, Supplier performance, Orders pending and late, Spend
  by project, Spend by item category, Rate comparison history, PRN lines
  not yet ordered; RA bill register, Billable against billed, Used at site
  not billed. Charts and trends (Position, Cost and margin, Procurement,
  Material) at /report-center/trends, reached from the Report center by
  Procurement as in the prototype (Management and the GM have all four
  tabs at the same address). Backend: modules/moreReports.js,
  lib/analytics.js, GET /reports/trends/:tab.
- Money in the reports is counted the way Financials counts it: material is
  what reached the site at its stamped rate, site expenses the approved
  amounts, and every margin is before labour (labour is not in the system
  yet, so its column shows a dash). Project status now counts cost the same
  way. Material sitting in a queue (Where value is stuck, the material
  flow) is valued at store rates: the last rate it came into a store at,
  else the last price paid, else the item's standard rate.
