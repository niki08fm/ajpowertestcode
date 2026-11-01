# UI audit: Planning

Audited 1 Nov 2026 against `design/prototype/screens-plan.js` and `screens-common.js` (Planning desk).
Screens: Home (Planning desk), Sites, Site detail, New site, BOQs, BOQ sheet, Clients, Stores, Item master.
Evidence: CI screenshots on `ci-shots` at `b36a992` (desktop 1366px, phone 390px, light mode) and the code in
`frontend/src/pages/planning/`.

## Score: about 35% "vibe-coded" at audit, about 20% after round 1, about 5% after the redesign (round 2)

Fixed on 1 Nov 2026 (branch `claude/magical-clarke-fe9ws6`): findings 1–14, most of 10. Left: 15 (inline
styles, done only where a screen was touched), the spec questions below, and two data gaps that are the
company's to fill, not the screen's: the item master has no HSN codes, and the seeded branch and client
GSTINs are placeholders (`…0000A1Z5`).

| Area | At audit | After fixes |
|------|---------:|------------:|
| Content and domain wording | 8 | 8.5 |
| States | 8 | 8 |
| Consistency across screens | 5 | 7 |
| Generic AI styling tells | 5 | 8 |
| Tables and numbers | 6 | 8 |
| Phone layout | 3 | 7 |
| Accessibility | 7 | 7 |

### Score at audit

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

## Round 2: redesign (1 Nov 2026)

Allowed to restyle any screen or card, Planning was given its own look instead of the generated-dashboard
defaults. The design lives in `frontend/src/theme.css` (loaded last, so it is the final word):

- **Brief:** an electrical contractor's working documents (BOQ printout, challan, drawing register), not a
  startup dashboard.
- **Type:** IBM Plex Sans for reading; IBM Plex Mono only for what people quote (document numbers, item
  codes). Quantities and counts use the text face with even figures. Inter is gone.
- **Surfaces:** white sheets with a hairline on a neutral grey desk; no shadows; 4–6 px corners.
- **Tables:** plain-case headings over a rule, like the printed BOQ. Nothing is set in capitals anywhere.
- **Status:** a coloured dot and a word (red text only when stopped), not pastel badges.
- **Filters:** stage filters are underline tabs with counts; a fixed choice (the overrun rule) is one
  segmented control.
- **Notes:** banners are a ruled note with a coloured left edge, not a tinted box.
- **Colour:** AJ Power's teal is the only accent; green only for done, amber for waiting, red for stopped.
  The site's material flow uses one colour instead of four chart colours.
- **Planning screens:** Home is titled Planning (no greeting) and states "2 of 6 sites ready for PRNs"
  in a line instead of a big number; add buttons sit in the page header; no spaced dashes in sentences;
  History has one Close and tabs; site team is a list of names.

Planning now reads as designed rather than generated. The theme is shared, so the other departments
already pick up the type, tables, tabs and status; their own screens (greetings, pill toggles, tiles)
are left for their own audits.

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
| 1 | Home (phone) | `pages/planning/Desk.jsx`, `.track-*` in `proto.css:343-351` | ~~At 390px the "Where every site stands" board is cut off on the right (stages and actions hidden), and "Needs you" rows squeeze into a ~100px text column with the button beside it.~~ | Planning cannot act from a phone; it looks broken, the strongest "unfinished" signal there is. | **Fixed.** Phone home: each site is its name, where it is ("BOQ: 3 of 6 lines") and its button; Needs you stacks. | M |
| 2 | BOQs, Sites | `BoqList.jsx` (list columns), `Sites.jsx:53,83` | ~~Document numbers break mid-number (`BOQ/26-` / `27/0002`); GM and PM names wrap onto two lines ("Kavya / Reddy"); dates wrap ("20 May → 31 / Dec").~~ | Codes and names split across lines is the first thing that makes a table look unpolished. | **Fixed.** `nw` column option in DataTable; codes, names and dates no longer wrap. | S |
| 3 | All Planning screens | demo seed used by CI screenshots | ~~Demo data looks invented: "GMR Infra" and "GMR Infrastructure Ltd", "Brigade Group" and "Brigade Enterprises Ltd" as separate clients; every BOQ line ("LT panel", "earthing pit") mapped to a copper cable item; GSTINs `36AABCB0000A1Z5`; HSN column all "—"; same person as engineer and keeper.~~ | Anyone shown the system judges it by the data on screen; a mismatch like an LT panel built from cable reads as a mock-up. | **Fixed.** Demo uses the seed clients (no duplicates), BOQ lines built from matching items (cable, DB, conduit, tray, lights), engineer and keeper are different people. | M |
| 4 | Home | `Desk.jsx:202` | ~~Every action is text with an appended arrow ("Continue →", "Prepare →", "Fix and resend →"), while the "Needs you" list below uses real buttons for the same actions.~~ | The appended `→` is one of the commonest generated-UI tells; two styles for one action looks unplanned. | **Fixed.** Actions are outline buttons, red for sent back; no arrows. | S |
| 5 | All list screens | `Sites.jsx`, `Items.jsx`, `Clients.jsx`, `BoqList.jsx`, `DataTable` | ~~Toolbar differs per screen: Sites and Item master wrap Columns and Copy onto a second row, Clients keeps them on one; BOQs has chip filters but no search; Sites has both chips and a Stage dropdown that do the same thing.~~ | Same control in a different place on each screen is the main reason it doesn't feel like one product. | **Fixed.** Count, Sort, Group, Columns and Copy grouped and right-aligned; duplicate Stage dropdown removed (chips filter stage). | M |
| 6 | Site detail, BOQ sheet | `SiteDetail.jsx`, `BoqList.jsx` (sheet head) | ~~Big-number tiles that say little: "Entered", "50%", "Not sent", "Not yet"; BOQ sheet's four tiles "prepared 6 / still to prepare 0 / work order lines 6 / item lines 6". The step bars use four different colours (blue, orange, grey) not used elsewhere.~~ | Oversized tiles for small facts are a dashboard-template habit; the BOQ tiles repeat the same number four times. | **Fixed.** Site detail steps in the status colours at text size; BOQ sheet tiles replaced by one line. | M |
| 7 | All screens | page heads (`.page-head`), `fit.css:7` | ~~A "← Home" back link sits above every page title even though the breadcrumb at the top already says "Planning / Sites".~~ | Two ways to go back on every screen is clutter. | **Fixed.** Back to Home removed from the five Planning list screens; kept on Site detail and New site. | S |
| 8 | Sites, Clients, Items | list footers | ~~The page subtitle is repeated as a table footer ("Every project: its client, its team, and the work order it runs on." appears twice on Sites).~~ | Repeated filler text reads as generated. | **Fixed.** Repeated footers removed or replaced with a real note. | S |
| 9 | Clients | `Clients.jsx` | ~~Branch is a dropdown in two rows and plain text in the others, so row heights jump.~~ | Mixed editable and read-only cells in one column look accidental. | **Fixed.** Branch is text with a Change link while it can still change. | S |
| 10 | Throughout | many strings | ~~Middle-dot strings everywhere: "Step 1 · Work order", "WO/26-27/0003 · GMR Infra", "engineer Ravi Kumar · keeper Ravi Kumar", "Approved · locked", "Create the site · work order later".~~ | One or two are fine; on every line they are a template habit and make labels hard to read. | **Fixed.** Dots kept only for WO and client pairs; the rest use words. | M |
| 11 | BOQ sheet | `BoqList.jsx:336-470` | ~~Two "Close" buttons (header and footer); "Amend" uses a dark outline different from every other secondary button; overrun choices are a row of faint boxed words with only the selected one dark.~~ | Duplicate controls and one-off button styles look unplanned; the overrun choice is hard to read. | **Fixed.** One Close; Amend a normal button; read-only rule shown as a sentence. | S |
| 12 | Item master | `Items.jsx` | ~~HSN column is "—" for every one of 2,607 items; item names in shouting capitals next to sentence-case UI; codes look letter-spaced ("ARM - 0001").~~ | An all-empty column suggests an unfinished import; mixed case looks messy. | **Fixed.** HSN column hidden until the master has HSN codes; codes kept on one line. (Item names are left as entered.) | S |
| 13 | New site | `NewSite.jsx:305-307, 458-460` | ~~Date fields show `mm/dd/yyyy` on an en-US browser; "Choose the branch first" select is smaller than the others; "Add a person… (3)" puts a count in the placeholder; "+ New" client button looks disabled; empty Site location and Billing address have no example.~~ | Small inconsistencies on the first form a new user fills in. | **Fixed.** Step labels, placeholders, date shown as "1 Nov 2026" under each date field, select size fixed, plain button wording. | S |
| 14 | Planning code | `Items.jsx:9`, `NewSite.jsx:343` | ~~Each file defines its own `inr()` formatter instead of the one in `api.js`.~~ | Two formatters drift (rounding, ₹ L vs full figure) and money looks different between screens. | **Fixed.** Both use `money()` from `api.js`. | S |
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
4. Item codes such as `ARM-0001` look letter-spaced: Inter's tabular figures widen the hyphen. Drop tabular
   figures on codes (they still line up, the codes are all the same length)?
