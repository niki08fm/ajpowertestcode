# The redesign branch

`redesign` carries the new AJ Power ERP: the screens agreed in the
prototype, running on the real backend and the real database. It is
merged into `main` once, when every department works end to end.
`main` keeps getting urgent fixes in the meantime; they are merged into
`redesign` regularly.

## How it is built

The prototype's screens are used as they are, not redrawn:
`frontend/src/next/` holds its files unchanged (classic scripts that put
`ERP`, `UI` and `SCR` on `window` and draw with React + htm).
`next/boot.js` loads them in the prototype's order after `next/globals.js`
has put React, ReactDOM and htm where they expect them. `main.jsx` just
imports `boot.js`. The old screens (`App.jsx`, `pages/`) stay in the tree,
unused, until the merge.

The prototype keeps everything in one state object `S` and works out
every figure from it in the browser (`logic.js`, `reports.js`, `mgmt.js`
…). That stays. What changes is where `S` comes from and where a change
goes:

| | Prototype | Redesign |
|---|---|---|
| Reading | `S` from sample data in `data.js`, kept in localStorage | `GET /api/next/state` builds `S` from MySQL for the signed-in login: only their projects and stores, and only the money their role may see |
| Changing | `ctx.act(fn)` runs an `ERP.*` function on a copy of `S` | `ctx.act` posts the same action to `POST /api/next/act/:name`; the server does it in one `tx()`, audit-logged, through the existing rules, and answers with the fresh `S` |
| Signing in | a person picker | the existing email + password login and sessions |

The server never trusts the browser's figures: every action is checked
again against the database (approval chains, stock on hand, site scope,
the lock rules).

## Phases

1. **The prototype inside the real frontend**, on its sample data. Same
   build, same deploy, same look. ✅
2. **Sign in for real**; `S` comes from `/api/next/state`, read-only.
   Every screen shows the real projects, documents and stock.
3. **Actions, department by department**, each on the existing routes
   and rules, with the database additions the prototype needs:
   - Planning: sites, work order drafts, BOQ with ranked makes (1, 2, 3 …),
     amendments
   - Site: PRNs (make preference 1 by default, changeable within the BOQ's
     list), receiving, site stock, issue/return, expenses, transfers
   - Store: pack and dispatch by make, PRNs to fulfil, GRN, stock audit,
     damage and missing, store requests, challans
   - Procurement: decide, cart, rate comparison, orders, stock everywhere
   - Billing: RA bills with no cap; lines past the indent are flagged
   - Management: approvals, tracker, financials with site-by-site P&L,
     material, consolidated reports
   - Report center
4. **Merge into `main`**, remove the old screens, update the docs.

Every push runs the backend tests (MySQL 8.4), the frontend build, and a
screenshot of every screen for every login (branch `shots-redesign`).
