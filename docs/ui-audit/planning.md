# UI audit: Planning

Audited 1 Nov 2026 against `design/prototype/screens-plan.js` and `screens-common.js` (Planning desk).
Screens: Home (Planning desk), Sites, Site detail, New site, BOQs, BOQ sheet, Clients, Stores, Item master.
Evidence: CI screenshots on `ci-shots` at `b36a992` (desktop 1366px, phone 390px, light mode) and the code in
`frontend/src/pages/planning/`.

## Score: about 35% "vibe-coded"

A judgement against the `erp-ui-audit` checklist, not a measurement. Each area is scored out of 10 for how
finished and deliberate it looks; the "vibe" figure is how far the weighted total falls short of 10.

| Area | Weight | Score | Notes |
|------|-------:|------:|-------|
| Content and domain wording | 20% | 8 | Real ERP language throughout (WO numbers, BOQ lines, overrun rule, who signs). This is the strongest part. |
| States (loading, empty, error, unsaved work) | 15% | 8 | Every screen has loading, error with retry, empty text; closing over unsaved work asks first. |
| Consistency across screens | 20% | 5 | Toolbars, page heads, buttons and row heights differ screen to screen; 125 inline styles. |
| Generic AI styling tells | 15% | 5 | `→` on every action, `A · B · C` strings everywhere, big-number tiles that say little. |
| Tables and numbers | 15% | 6 | Document numbers wrap mid-number, names wrap to two lines, empty columns shown. |
| Phone layout (390px) | 10% | 3 | Home board is cut off on the right; "Needs you" squeezes to a narrow column. |
| Accessibility | 5% | 7 | Labels and aria-labels present; focus rings replaced properly. |

Weighted score 6.5 / 10, so roughly **35% still reads as generated**. The structure underneath is solid;
what gives it away is surface polish, not missing function.

## Summary

- The bones are good: real domain copy, proper states, an approval road that matches how the business works.
- The tells are visual habits repeated everywhere: arrows appended to links, middle-dot strings, oversized
  stat tiles, and tables whose columns are too narrow so names and document numbers break across lines.
- Each list screen lays its toolbar out differently, and buttons switch between filled and outline for the
  same kind of action, so the screens don't feel like one product.
- The phone view of the Planning home is broken: the board overflows and the "Needs you" list squeezes.
- The demo data itself looks fake (duplicate clients, every BOQ line mapped to a cable item, GSTINs full of
  zeros, empty HSN column), which makes everything around it look like a mock-up.

## Findings

Ranked by how visible each one is to a Planning user on a normal day.

| # | Screen | Where | Problem | Why it matters | Suggested fix | Size |
|---|--------|-------|---------|----------------|---------------|------|
| 1 | Home (phone) | `pages/planning/Desk.jsx`, `.track-*` in `proto.css:343-351` | At 390px the "Where every site stands" board is cut off on the right (stages and actions hidden), and "Needs you" rows squeeze into a ~100px text column with the button beside it. | Planning cannot act from a phone; it looks broken, the strongest "unfinished" signal there is. | Below 700px stack each site as a card: name and WO on top, one-line stage ("BOQ · 3 of 6 lines") and the action button underneath; stack need rows (text, then tag and button). | M |
| 2 | BOQs, Sites | `BoqList.jsx` (list columns), `Sites.jsx:53,83` | Document numbers break mid-number (`BOQ/26-` / `27/0002`); GM and PM names wrap onto two lines ("Kavya / Reddy"); dates wrap ("20 May → 31 / Dec"). | Codes and names split across lines is the first thing that makes a table look unpolished. | `white-space: nowrap` on code, name and date cells; give BOQ no., GM and dates fixed min widths; let the long text column (At site, Past the estimate) take the wrap instead. | S |
| 3 | All Planning screens | demo seed used by CI screenshots | Demo data looks invented: "GMR Infra" and "GMR Infrastructure Ltd", "Brigade Group" and "Brigade Enterprises Ltd" as separate clients; every BOQ line ("LT panel", "earthing pit") mapped to a copper cable item; GSTINs `36AABCB0000A1Z5`; HSN column all "—"; same person as engineer and keeper. | Anyone shown the system judges it by the data on screen; a mismatch like an LT panel built from cable reads as a mock-up. | Write one realistic demo dataset (real-looking clients, BOQ items that match their lines, HSN codes on items, plausible GSTINs, distinct people). | M |
| 4 | Home | `Desk.jsx:202` | Every action is text with an appended arrow ("Continue →", "Prepare →", "Fix and resend →"), while the "Needs you" list below uses real buttons for the same actions. | The appended `→` is one of the commonest generated-UI tells; two styles for one action looks unplanned. | Use the same small outline button as "Needs you" (or a plain link without the arrow). | S |
| 5 | All list screens | `Sites.jsx`, `Items.jsx`, `Clients.jsx`, `BoqList.jsx`, `DataTable` | Toolbar differs per screen: Sites and Item master wrap Columns and Copy onto a second row, Clients keeps them on one; BOQs has chip filters but no search; Sites has both chips and a Stage dropdown that do the same thing. | Same control in a different place on each screen is the main reason it doesn't feel like one product. | One toolbar layout in `DataTable`: search, filters, then Sort, Group, Columns, Copy right-aligned on one row (overflow menu when narrow). Drop the Stage dropdown where chips already filter stage. | M |
| 6 | Site detail, BOQ sheet | `SiteDetail.jsx`, `BoqList.jsx` (sheet head) | Big-number tiles that say little: "Entered", "50%", "Not sent", "Not yet"; BOQ sheet's four tiles "prepared 6 / still to prepare 0 / work order lines 6 / item lines 6". The step bars use four different colours (blue, orange, grey) not used elsewhere. | Oversized tiles for small facts are a dashboard-template habit; the BOQ tiles repeat the same number four times. | Replace with one compact stepper line (Work order ✓ · BOQ 3/6 · Approval · Live) using the app's status colours; on the BOQ sheet show one line "6 of 6 lines prepared · 6 item lines". | M |
| 7 | All screens | page heads (`.page-head`), `fit.css:7` | A "← Home" back link sits above every page title even though the breadcrumb at the top already says "Planning / Sites". | Two ways to go back on every screen is clutter. | Keep the breadcrumb; show a back link only on detail pages that are not in the sidebar (Site detail, New site). | S |
| 8 | Sites, Clients, Items | list footers | The page subtitle is repeated as a table footer ("Every project: its client, its team, and the work order it runs on." appears twice on Sites). | Repeated filler text reads as generated. | Remove the footer or use it only for a real note (e.g. "One client belongs to one branch"). | S |
| 9 | Clients | `Clients.jsx` | Branch is a dropdown in two rows and plain text in the others, so row heights jump. | Mixed editable and read-only cells in one column look accidental. | Show branch as text everywhere; edit it from a row action or the client's edit dialog, with a note when it can no longer change. | S |
| 10 | Throughout | many strings | Middle-dot strings everywhere: "Step 1 · Work order", "WO/26-27/0003 · GMR Infra", "engineer Ravi Kumar · keeper Ravi Kumar", "Approved · locked", "Create the site · work order later". | One or two are fine; on every line they are a template habit and make labels hard to read. | Keep dots only for real metadata pairs (WO no · client). Use words or layout elsewhere: "Step 1: Work order", "Create site, add work order later", separate Engineer and Keeper columns. | M |
| 11 | BOQ sheet | `BoqList.jsx:336-470` | Two "Close" buttons (header and footer); "Amend" uses a dark outline different from every other secondary button; overrun choices are a row of faint boxed words with only the selected one dark. | Duplicate controls and one-off button styles look unplanned; the overrun choice is hard to read. | One Close (footer); Amend as a normal secondary button; overrun rule as a proper segmented control or a select with the sentence beside it. | S |
| 12 | Item master | `Items.jsx` | HSN column is "—" for every one of 2,607 items; item names in shouting capitals next to sentence-case UI; codes look letter-spaced ("ARM - 0001"). | An all-empty column suggests an unfinished import; mixed case looks messy. | Hide HSN until the data is loaded (or load it); keep the item text as entered but set codes in tabular figures without tracking. | S |
| 13 | New site | `NewSite.jsx:305-307, 458-460` | Date fields show `mm/dd/yyyy` on an en-US browser; "Choose the branch first" select is smaller than the others; "Add a person… (3)" puts a count in the placeholder; "+ New" client button looks disabled; empty Site location and Billing address have no example. | Small inconsistencies on the first form a new user fills in. | Show the chosen date beside the field as "1 Jul 2026" (or a dd/mm/yyyy text input); same select size; "Add a person (3 available)"; give the New button a normal enabled style; add example placeholders. | S |
| 14 | Planning code | `Items.jsx:9`, `NewSite.jsx:343` | Each file defines its own `inr()` formatter instead of the one in `api.js`. | Two formatters drift (rounding, ₹ L vs full figure) and money looks different between screens. | Import the formatter from `api.js`. | S |
| 15 | Planning code | `BoqList.jsx` 33, `NewSite.jsx` 32, `BoqAmend.jsx` 26, `SiteDetail.jsx` 22, `Desk.jsx` 11 inline styles | 125 inline `style={{}}` blocks set widths, gaps and margins per screen. | This is how spacing drifts between screens (finding 5, 9). | Move repeated ones into named classes in `proto.css` as each screen is touched; leave one-off table column widths. | M |

## Spec questions

These come from the prototype, so they need your call before changing:

1. **ALL-CAPS tracked labels** on table headers, the sidebar group ("PLANNING") and form section labels
   ("SITE TEAM"). Common in enterprise tables, but also a known generated-UI tell. Keep for table
   headers only, and use sentence case elsewhere?
2. **"Good morning, Suresh"** greeting as the Home title. Friendly, but most business tools title the page by
   what it is ("Planning"). Keep it?
3. The heading serif (Playfair Display) has already been replaced by the sans in `proto.css:1034`; only the
   printed slip (`.paper h2`, `proto.css:543`) still asks for Playfair, which is never loaded, so it prints in
   Georgia. Use the sans there too?
