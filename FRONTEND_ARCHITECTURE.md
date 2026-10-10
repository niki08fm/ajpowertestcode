# AJ Power ERP — Frontend Architecture

> For page-level business logic, read the relevant `docs/DOMAIN_*.md`.

---

## Stack

- **React 18** — functional components and hooks only
- **Vite 5** — dev server + build
- **react-router-dom v6** — SPA routing
- **No UI library** — all components are custom (intentional)
- **No TypeScript** — plain JavaScript
- **CSS** — vanilla CSS custom properties, no Tailwind, no CSS-in-JS

---

## Entry Points

```
frontend/src/
├── main.jsx            ← ReactDOM.createRoot, mounts <App />
├── App.jsx             ← Shell, SECTIONS (9 sections, role-gated), auth state, all routes
├── api.js              ← Fetch wrapper + canWrite pre-flight + token mgmt + formatters
├── styles.css          ← Full design system (CSS custom properties)
├── download.js         ← downloadCsv() + printDoc() (HTML slip popup, separate from challanPdf)
├── vocab.js            ← Status helpers, stage maps, GLOSSARY (16 terms), withWhom()
├── components/
│   ├── ui.jsx          ← All reusable primitives
│   ├── icons.jsx       ← 47 named SVG icons (<Icon name="..." size={16} />)
│   ├── charts.jsx      ← SVG charts (Reports + Desk; exports shortNum, shortMoney too)
│   ├── challanPdf.js   ← PDF delivery challan (jsPDF + jspdf-autotable) — NEW DEPENDENCY
│   └── StorePrn.jsx    ← PrnLink button + StorePrnPeek modal (PRN with live stock context)
├── shell/
│   ├── Sidebar.jsx     ← Navigation rail; accordion groups; mini (icon-only) mode
│   ├── TopMenus.jsx    ← Bell (Planning notes OR alerts link) + Profile dropdown
│   └── CommandBar.jsx  ← Ctrl+K: screens, sites, BOQs, quick actions
└── pages/
    ├── planning/       ← Desk (planning-specific), Sites, NewSite, SiteDetail, Stores,
    │                      Items, Clients, BoqList, BoqAmend, board.js
    ├── Alerts.jsx      ← AlertList (reusable) + Alerts page; uses PrnLink for PRN alerts
    ├── Approvals.jsx   ← Approvals inbox + Decided; handles 7 doc types
    ├── Billing.jsx     ← Billing, BillingSheet, Bills
    ├── Challans.jsx    ← Challans, ChallanDetail (has PDF download button)
    ├── Choose.jsx      ← Chooser (site/store card picker with search)
    ├── Comparisons.jsx ← Comparisons, ComparisonDetail
    ├── Consumption.jsx ← IssueStock, ReturnStock
    ├── Desk.jsx        ← Generic multi-dept desk (fully built; /desk/plan only active route)
    ├── Expenses.jsx
    ├── Grns.jsx        ← Grns, GrnRegister, GrnDetail
    ├── Help.jsx        ← HowWorkMoves (visual flowmap) + Glossary (from vocab.js)
    ├── IndentCart.jsx
    ├── IndentDetail.jsx
    ├── Indents.jsx
    ├── Login.jsx       ← Sign-in form wired to POST /auth/login
    ├── Procurement.jsx ← Two modes: mode="prn" (/procurement) + mode="item" (/procurement/to-buy)
    ├── PurchaseOrders.jsx ← PurchaseOrders, PurchaseOrderDetail
    ├── Reports.jsx     ← ExpenseReport, ProfitLoss
    ├── SiteStore.jsx   ← SiteInbox, SiteStock
    ├── Store.jsx       ← Prns, IssueSheet, Stock, Movements
    ├── Suppliers.jsx
    ├── Tracking.jsx    ← Transactions, Audit, Consumed
    ├── Transfers.jsx   ← SiteTransfers, SentAndReorder, SourceFromSitePage, StoreTransfers
    └── Users.jsx       ← Admin: user list + create/edit + site assignments
```

---

## Auth Flow (`App.jsx`)

```
App renders
  └─ getToken() present?
       ├─ Yes: setAuth({ checking: true })
       │       api.get('/auth/me') → { user, access }
       │          ├─ ok  → <Workspace key={user.id} …>
       │          └─ 401 → <Login ended />
       └─ No:  <Login />

Login.jsx
  POST /auth/login → { token, user, access }
  setToken(token)          ← stored in localStorage
  setWrites(access.writes) ← so buttons ask the same question the server will
  onSignedIn({ user, access })

signOut()
  POST /auth/logout
  setToken(null)
  setAuth({ out: true })
```

`api.js` exports `setToken` / `getToken` / `whenSignedOut` / `setWrites`.
Every `api.*` call attaches `Authorization: Bearer <token>`. On a 401 response, `whenSignedOut()` fires and the shell drops back to the login screen.

---

## App Shell (`App.jsx`)

### Global State — `AppCtx`

```js
const {
  branches,       // all branches from /masters/branches
  branchSel,      // 'ALL' or a branch id (localStorage, overseers only)
  setBranch,
  allStores,      // all stores
  storeId,        // active store id (localStorage)
  setStore,
  allSites,       // all project sites
  siteId,         // active site id (localStorage)
  setSite,
  user,           // signed-in user { id, name, email, department }
  access,         // { role, overseer, siteIds, keeperOf, writes }
  sections,       // menuFor(access) — what this login's sidebar shows
  signOut,
  desk,           // badge counts from /desk/* for this login
  approvalsWaiting, // count of docs waiting on this user
  board,          // planning board state (needsOf, stateOf)
  refreshAlerts,
  alertCount,
  branchId,       // resolved branch for the current section
  site,           // resolved site object (Site dept only)
  store,          // resolved store object (Store dept only)
} = useApp();
```

### Role-Gated Navigation — `SECTIONS` + `menuFor(access)`

`SECTIONS` defines every screen for every department. `menuFor(access)` filters it to what the signed-in role may see:

```js
import { menuFor, SECTIONS, SOON, titleOf } from '../App';

const sections = menuFor(access);
// returns only the sections and screens this role can reach
```

**Role→sections map:**
| Role | Sections shown |
|------|---------------|
| Management | Approvals, Plan (view), Site (view), Store (view), Procure, Billing, Reports, Admin, Help |
| General Manager | Same as Management minus Admin |
| Planning | Plan, Help |
| Site | Approvals, Site, Help |
| Project Manager | Approvals, Site, Help |
| Store | Store, Help |
| Procurement | Procure, Help |
| Billing | Billing, Help |

Overseers (Management/GM) see sections view-only; the screens for doing the work (raising a PRN, issuing material) are hidden from their menus but still reachable if linked from a document.

### `SOON` array

```js
export const SOON = [
  { id: 'accounts', label: 'Accounts', icon: 'wallet' },
];
```

Departments not yet built are listed here so the sidebar can show them greyed out.

---

## API Layer (`api.js`)

Never use `fetch` directly. Always use `api.*`:

```js
import { api, setToken, getToken, whenSignedOut, setWrites, canWrite,
         money, moneyShort, qty, units, dmy, today, addDays } from '../api';

api.get('/sites?branchId=1')
api.post('/indents', payload)
api.put('/comparisons/5/quotes', data)
api.patch('/sites/3', patch)
api.del('/items/10')
api.upload('/work-orders/parse', file)   // multipart

// Token management
setToken(rawToken)   // stores in localStorage as 'ajp.token'
getToken()           // returns stored token or null
whenSignedOut(fn)    // register a callback fired on any 401
setWrites(rules)     // store server's write rules for canWrite() — called after login

// Frontend write pre-flight (mirrors the server's access.js check)
canWrite('/indents')   // → true/false based on cached rules
// Every non-GET api.* call runs this before even making the request.
// A 403 is thrown locally for view-only roles without a round-trip.
// This is a UX optimisation only — the server enforces the same rules.
```

**Formatters:**
```js
money(n)           // ₹1,23,456.78  (always 2 dp)
moneyShort(n)      // ₹42.36 L  /  ₹2.90 Cr  /  ₹84,500  (for headlines)
qty(n)             // 10 or 12.500  (drops trailing zeros, Indian grouping)
units(n)           // "1 unit" / "60 units"
dmy(d)             // "22 Sep 2026"  (full month name, unambiguous)
today()            // "2026-09-28"
addDays(d, n)      // date string n days from d
```

---

## Data Fetching — `useApi`

```jsx
import { useApi } from '../components/ui';

const { data, error, loading, reload } = useApi(
  branchId ? `/sites?branchId=${branchId}` : null,
  [branchId]   // re-fetches when these change
);
```

- Pass `null` to skip the fetch (used when required params aren't ready yet).
- Always render `<Loading />` while loading and `<ErrorNote error={error} onRetry={reload} />` on error.

---

## Component Library (`components/ui.jsx`)

| Export | Purpose |
|--------|---------|
| `useApi(path, deps)` | Data fetching hook |
| `useToast()` → `toast(msg, kind)` | Toast notifications. kinds: `''`, `'ok'`, `'bad'` |
| `ToastHost` | Mount once at app root |
| `DialogHost` | Mount once at app root |
| `Card` | White card. Props: `title`, `sub`, `actions` |
| `Field` | Form field wrapper. Props: `label`, `hint`, `bad` |
| `Tag` | Status chip. Props: `kind` → `''` / `'ok'` / `'warn'` / `'bad'` |
| `Status` | Inline status badge with icon and hint tooltip |
| `Banner` | Info strip. Props: `kind` → `'info'` / `'warn'` / `'bad'`, `action` |
| `Empty` | Empty-state block. Props: `title` |
| `Loading` | Full-area spinner. Props: `what` |
| `ErrorNote` | Error display + retry button |
| `Stat` | Large metric for dashboards |
| `Meter` | Progress bar. Props: `value`, `max` |
| `Modal` | Dialog wrapper. Props: `title`, `sub`, `onClose`, `footer` |
| `PageHead` | Page header (exported from `App.jsx`). Props: `title`, `sub`, `actions`, `back`, `pre` |

Every page starts with `<PageHead title="..." sub="..." actions={...} />`.

---

## Icons (`components/icons.jsx`)

47 named SVG icons at `viewBox="0 0 24 24"`, `strokeWidth="1.75"`, `fill="none"`. Provides `aria-label` when `label` prop present, `aria-hidden` otherwise.

```jsx
import { Icon } from '../components/icons';
<Icon name="inbox" size={18} />
<Icon name="inbox" size={18} label="My inbox" />  // accessible
```

Common names: `inbox`, `check`, `clipboard`, `building`, `boq`, `people`, `warehouse`, `cube`, `helmet`, `truck`, `box`, `person`, `undo`, `wallet`, `send`, `flow`, `receipt`, `chart`, `download`, `store`, `cart`, `book`, `history`, `refresh`, `home`, `lock`, `eye`, `users`, `help`, `bell`, `alert`, `stop`, `draft`, `pin`, `rupee`, `moon`, `sun`, `search`, `plus`, `arrowRight`, `arrowLeft`, `info`, `logout`, `key`, `x`, `edit`, `print`, `calendar`, `chevronRight`, `chevronDown`, `star`.

---

## Challan PDF (`components/challanPdf.js`)

**New production dependency**: `jspdf` + `jspdf-autotable`.

```js
import { downloadChallanPdf } from '../components/challanPdf';

await downloadChallanPdf(dcId);
// Fetches GET /challans/:dcId, generates an A4 PDF and triggers browser download.
```

Generates: company header + branch, challan number + date, three-column block (From store / To site / Transport details), item table (Sl, Item code, Description, Make, Unit, Qty, For PRN — **no rates**), signature lines (Store in-charge, Driver, Received at site). Saved as `{doc_no}.pdf`.

**Challan data contract** (`GET /challans/:id` must return):
`branch_name, doc_no, dc_date, from_name, from_location, to_name, to_code, to_location, head_name, keeper_name, transport_mode (HIRED/OWN), transporter, vehicle_no, driver, driver_phone, lr_no, lines[], note`

---

## Print/Slip Generation (`download.js`)

Two separate print mechanisms exist:

1. **`downloadCsv(name, rows)`** — exports table data as CSV.
2. **`printDoc(opts)`** — generates a full standalone HTML page (with embedded CSS), opens it in a new popup window and auto-calls `window.print()`. Falls back to downloading the HTML if popups are blocked. Used for issue slips, receipt slips, and similar paper documents. This is **separate** from `challanPdf.js` — printDoc uses the browser's print dialog, challanPdf downloads a real PDF file.

---

## Charts (`components/charts.jsx`)

Hand-rolled SVG, reads the same CSS variables as the design system. Only used in `Reports.jsx`.

| Component | Props |
|-----------|-------|
| `DonutChart` | `segments=[{label, value, color}]` |
| `LineChart` | `series=[{label, points:[{x,y}]}]` |
| `TrendChart` | `data=[{date, value}]` |
| `RankBars` | `items=[{label, value}]` |

---

## `vocab.js` — Status Helpers

Centralises all label/status/stage logic so pages don't hardcode strings:

```js
import { prnApproval, prnStage, poStage, dcState, expenseStatus,
         billStatus, transferState, eventWord, eventTone,
         withWhom, GLOSSARY } from '../vocab';

// Status tag props for a PRN
const { label, kind } = prnApproval(indent);  // → { label: 'With GM', kind: 'warn' }

// Human-readable stage in the pipeline
prnStage('AWAITING_GRN')   // → "Goods receipt pending"

// Approval trail description
withWhom(approval)  // → "With Kavya Reddy (General Manager) · Level 1 of 2"
```

`GLOSSARY` — 16 domain term definitions used by `Help.jsx → Glossary`.

---

## `StorePrn.jsx` Component

Two exports used across Store and Approvals:

```jsx
import { PrnLink, StorePrnPeek } from '../components/StorePrn';

// A button that opens the PRN in a modal without navigating away
<PrnLink id={prn.id}>IND/25-26/0003</PrnLink>
<PrnLink id={prn.id} className="chip">3 lines</PrnLink>

// The modal itself (used internally by PrnLink, or standalone)
<StorePrnPeek id={id} onClose={handleClose} />
```

`StorePrnPeek` fetches both `/indents/:id` and the current store stock, then shows per item: asked qty, sent, in transit, at site, left to send, and "in store now" with a can-send indicator.

---

## Shell Components

### `Sidebar.jsx`
- Single-dept logins: flat list with dept label as caption; daily screens first, then "more" screens under a small caption.
- Multi-dept logins: accordion groups (opening one closes the last).
- Collapsed **mini mode** (icon rail): group buttons show flyout panels on hover. Toggle persists to `localStorage`.
- Footer: password change button, dark/light toggle.

### `TopMenus.jsx` — `Bell` and `Profile`
- **Bell** has two modes:
  - **Planning logins**: shows planning board notes (sent-back BOQs, amendments due, sites with no WO) as a notification list. Seen keys stored in `localStorage`.
  - **Alerted roles** (Management, GM, Store, Procurement): renders as a `NavLink` to `/alerts` with a live count badge (refreshed every 60s).
- **Profile**: initials avatar → dropdown with role description, dark/light toggle, password change, sign out.

### `CommandBar.jsx` (Ctrl+K / ⌘K)
Four result groups:
1. **Actions** — "New site", "Add a client" (Planning + write access only)
2. **Screens** — every non-hidden screen across all sections, filtered by query
3. **Sites** — filtered by code, name, client name from planning board data
4. **BOQs** — filtered with "amend" keyword support; links to `/boq?amend=ID` or `/boq?open=ID`

Words match in any order (`"kok boq"` finds Kokapet BOQ). Enter opens first result, ↑↓ navigate, Escape closes.

---

## Procurement Two Modes

`Procurement.jsx` handles two distinct screens via the same component:

| Route | Mode prop | What it shows |
|-------|-----------|---------------|
| `/procurement` | `mode="prn"` | Pending PRNs — approved indents awaiting procurement action, grouped by site |
| `/procurement/to-buy` | `mode="item"` | To buy — item-level consolidated buy list across all sites |

Both are in `SECTIONS` under the `procure` section as separate nav entries.

---

## Desk Pages — Two Files, One Active

There are **two `Desk.jsx` files**:

| File | Route | Status |
|------|-------|--------|
| `pages/planning/Desk.jsx` | `/desk/plan` | **Active** — Planning dept's own desk with board stats |
| `pages/Desk.jsx` | `/desk/site`, `/desk/store`, etc. | **Parked** — routes redirect to home |

`pages/Desk.jsx` is a fully implemented generic desk with tiles, Waffle chart, Gauge, Histogram, Treemap, RadialBars, StackedBars, HeatStrip, Funnel, and Bullet charts. The backend `GET /desk/:dept` supports all 6 departments. To activate a dept's desk: add its route in `App.jsx` and a screen entry in its `SECTIONS` group.

---

## Routes with Redirects

Notable redirects in `App.jsx` (for backward compatibility and parked features):

| From | To | Reason |
|------|-----|--------|
| `/desk/site`, `/desk/store`, `/desk/procure`, `/desk/billing`, `/desk/reports` | home | Parked dept desks |
| `/reports` | `/reports/expense` | Old direct link |
| `/reports/consumption`, `/reports/transactions`, `/reports/audit` | their new `/site/*` paths | Moved under Site |
| `/procurement/decide` | `/procurement` | Folded into Pending PRNs screen |
| `/challans/new` | `/store/prns` | Create challan starts from PRN |



| File | Key exports | Routes |
|------|-------------|--------|
| `planning/Desk.jsx` | `default PlanningDesk` | `/desk/plan` (active) |
| `planning/Sites.jsx` | `default Sites` | `/sites` |
| `planning/NewSite.jsx` | `default NewSite` | `/sites/new` |
| `planning/SiteDetail.jsx` | `default SiteDetail` | `/sites/:id` |
| `planning/Stores.jsx` | `default Stores` | `/stores` |
| `planning/Items.jsx` | `default Items` | `/items` |
| `planning/Clients.jsx` | `default Clients` | `/clients` |
| `planning/BoqList.jsx` | `default BoqList` | `/boq` |
| `planning/BoqAmend.jsx` | `AmendSheet`, `BoqHistory` | Modals inside BoqList |
| `planning/board.js` | `usePlanningBoard`, `needsOf`, `stateOf`, `describe` | Planning board data hook |
| `Login.jsx` | `default Login` | Shown when not authenticated |
| `Approvals.jsx` | `Approvals`, `Decided` | `/approvals`, `/approvals/decided` |
| `Alerts.jsx` | `AlertList`, `default Alerts` | `/alerts` |
| `Choose.jsx` | `Chooser` | Shown when Site/Store section has no site/store selected |
| `Desk.jsx` | `default Desk` | `/desk/site` etc. — **all parked, redirect to home** |
| `Indents.jsx` | `default Indents` | `/indents` |
| `IndentCart.jsx` | `default IndentCart` | `/indents/new`, `/indents/:id/edit` |
| `IndentDetail.jsx` | `default IndentDetail` | `/indents/:id` |
| `SiteStore.jsx` | `SiteInbox`, `SiteStock` | `/site/inbox`, `/site/stock` |
| `Consumption.jsx` | `IssueStock`, `ReturnStock` | `/site/issue`, `/site/returns` |
| `Tracking.jsx` | `Transactions`, `Audit`, `Consumed` | `/site/transactions`, `/site/audit`, `/site/consumption` |
| `Expenses.jsx` | `default Expenses` | `/site/expenses` |
| `Transfers.jsx` | `SiteTransfers`, `SentAndReorder`, `SourceFromSitePage`, `StoreTransfers` | `/site/transfers`, `/site/sent`, `/store/source`, `/store/transfers` |
| `Store.jsx` | `Prns`, `IssueSheet`, `Stock`, `Movements` | `/store/prns`, `/store/issue`, `/stock`, `/movements` |
| `Grns.jsx` | `Grns`, `GrnRegister`, `GrnDetail` | `/grns`, `/grns/register`, `/grns/:id` |
| `Challans.jsx` | `Challans`, `ChallanDetail` | `/challans`, `/challans/:id` |
| `Procurement.jsx` | `default Procurement` | `/procurement` (`mode="prn"`) + `/procurement/to-buy` (`mode="item"`) |
| `Comparisons.jsx` | `Comparisons`, `ComparisonDetail` | `/comparisons`, `/comparisons/:id` |
| `PurchaseOrders.jsx` | `PurchaseOrders`, `PurchaseOrderDetail` | `/purchase-orders`, `/purchase-orders/:id` |
| `Suppliers.jsx` | `default Suppliers` | `/suppliers` |
| `Billing.jsx` | `Billing`, `BillingSheet`, `Bills` | `/billing`, `/billing/site/:siteId`, `/billing/bills` |
| `Reports.jsx` | `ExpenseReport`, `ProfitLoss` | `/reports/expense`, `/reports/pl` |
| `Users.jsx` | `default Users` | `/admin/users` |
| `Help.jsx` | `HowWorkMoves`, `Glossary` | `/help`, `/help/glossary` |

---

## Design System (CSS Custom Properties)

```css
--brand: #00877B       /* teal */
--navy: #061D2B        /* sidebar bg */
--canvas: #F6F9FB      /* page bg */
--card: #FFFFFF
--ink: #0F172A
--muted: #64748B
--ok: #0E9F6E
--warn: #B45309
--bad: #DC2626
--rail: 92px
--top: 56px
```

Key CSS classes: `.shell`, `.shell.mini` (collapsed sidebar), `.main`, `.page`, `.page-body`, `.page-head`, `.card`, `.tw` (table wrapper), `.btn`, `.btn.pri`, `.btn.sm`, `.btn.ghost`, `.inp`, `.tag`, `.field`, `.banner`, `.click`, `.mono`, `.rt`, `.row2`, `.stats`, `.grid2`, `.scope`, `.crumb`, `.sep`, `.skip`, `.kbd`

---

## URL-Based Filters

All filterable list pages store filters in the URL so views are shareable:

```jsx
const [params, setParams] = useSearchParams();
const set = (patch) => setParams((p) => {
  for (const [k, v] of Object.entries(patch)) {
    if (!v || v === 'ALL') p.delete(k); else p.set(k, String(v));
  }
  return p;
}, { replace: true });
```

---

## Adding a New Page

1. Create `frontend/src/pages/MyPage.jsx`.
2. Add a `<Route>` in `App.jsx`.
3. Add the screen to the relevant `screens` array in `SECTIONS`.
4. Use `PageHead`, `useApp`, `useApi`, `Card`, `Tag` from the existing library.
5. Use `api.get/post` — never raw `fetch`.
6. Put filters in URL params if the view is filterable.
7. Check role visibility: if only certain roles should see the screen, mark it `hidden: true` in SECTIONS for others or ensure `menuFor` won't include it.
