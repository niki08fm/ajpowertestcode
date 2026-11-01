# The prototype branch

This branch is an exact copy of `main` that runs **without a backend**. Every
screen, every login and every document is main's own code. The data comes from
answers recorded from the real API, which the screens read as if the server
were there.

Use it to try design changes on real-looking data, then carry the ones that
work back to `main`, or into the new repository forked from here.

## Run it

```bash
cd frontend && npm install && npm run dev
```

Open http://localhost:5173. The sign-in screen lists every demo login: click
one, and any password works. Nothing you change is saved. A save works the way
it would, then a note says so.

Deployed (Vercel), the branch's preview is the prototype as well: there is no
API to set up.

To run the same screens against the real API instead:

```bash
cd frontend && VITE_PROTO=0 npm run dev
```

## The data

| | |
|---|---|
| Kokapet towers | **100 work-order lines**, each made of **5 to 7 BOQ items** (608 in all), every item with **1 to 3 approved makes** in order of preference; BOQ approved and locked; a PRN, store dispatch, orders, GRN, challan and RA bills on it |
| Madhapur | BOQ in draft (3 lines prepared) |
| Gachibowli | BOQ sent back by the GM |
| Shamshabad | Work order, no BOQ yet |
| Kondapur | No work order yet |
| Central store | Opening stock, a PRN to send, a missing-stock note, store indents |
| Procurement | Three suppliers, orders signed and waiting, a cart |
| Billing | RA-1 raised, RA-2 waiting for the GM, an expense claim |

The big project comes from `.github/demo-big.mjs`. It is seeded, so every run
builds the same project from the real item master.

## Record it again

The data files are `frontend/public/proto/`: `index.json` (which answer goes
with which login and address), plus one file per answer in `b/`. To refresh
them after the screens or the data change:

1. Set up a database with the demo data:
   ```bash
   cd backend && npm run db:reset
   ```
   Then start the API and run `node ../.github/demo.mjs` (see `.github/workflows` for the exact steps).
2. Start the frontend against the real API:
   ```bash
   cd frontend && VITE_PROTO=0 npm run dev
   ```
3. Run the recorder from the repo root:
   ```bash
   node frontend/proto/record.mjs
   ```
   It signs in as every login, opens every screen in its menu and the documents behind them, and writes the files again.

An address that was never recorded answers with the nearest recorded one of
the same kind: the same screen for another site, for example. When nothing
fits, the screen says the prototype has no data for it.

## What the 100-line project showed

Measured on main with this data (1440 × 900 screen):

| Screen | How long the page is | What it is like |
|---|---|---|
| Raise a PRN (Site) | **51,000 px**, about 57 screens | All 608 BOQ items in one list. No search, no way to show only one tower or one kind of work. The site needs 10 items and scrolls past 600. |
| BOQ window (Planning) | **39,000 px** inside the window | Every line open at once; no search, no collapse, no jump to a line. |
| RA bill sheet (Billing) | **12,700 px** | 100 lines with the client's full wording, 4–6 lines of text each; no search, no "only lines with work this month". |
| Billing project page | 9,500 px | The same lines again. |
| Progress (PM) | 6,700 px | Has "Find a line"; the long wording still makes each row tall. |
| Management BOQ progress | fits | Search, sort, columns: this one copes. |

Every screen loads in about 2 seconds, so speed is not the problem. Length is.

## Design ideas for the next stage

1. **Find, don't scroll.** Every long list gets the same tools: search, filters
   (tower or area, kind of work, category, make), and "only what needs me". The
   Management BOQ table already does this; the PRN form, the BOQ window and the
   bill sheet need it most.
2. **Raise a PRN like the store's indent cart.** Browse or search the BOQ, add
   items to the PRN with − and + steppers, and see the PRN on the right as it
   grows. The full 608-line list becomes something you search, not something
   you scroll.
3. **Group by work-order line, closed by default.** Show a line as one row
   (its short name, unit, quantity, progress) and open it to see its 5–7 items.
   A 100-line BOQ becomes 100 rows, not 708.
4. **Short descriptions.** Keep the client's wording, but show two lines and
   open the rest on click, or let Planning give each line a short name
   ("A-tower riser, 3.5C×240 Al").
5. **Sections.** Most work orders come in sections (towers, basements,
   external). A section filter or a side index lets Billing bill one tower and
   lets the site raise PRNs for one floor.
6. **Sticky summary bars.** On the PRN form and the bill sheet, keep a bar at
   the bottom that always shows "12 items · ₹4.3 L this bill · 3 past
   estimate" with Send.
7. **Excel stays first-class.** The PRN form already downloads and uploads a
   sheet. At 600 items many people will prefer it: make it the obvious second
   way in, on the bill sheet as well.
