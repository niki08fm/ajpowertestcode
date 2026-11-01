---
name: erp-ui-audit
description: Audit one AJ Power ERP department's screens (Management, Planning, Site, Store, Procure, Billing, Approvals, Reports, shell) for anything that looks unfinished, generic or "vibe-coded", and write the findings to docs/ui-audit/<dept>.md. Use when asked to audit, review or polish the look and feel of a section, one section at a time.
argument-hint: <department>
---

# ERP UI audit, one department at a time

The goal is screens that read as a dependable business tool used all day by site
engineers, store keepers, buyers, billing staff and management, not as a template
or an AI demo. An audit **finds and writes down**; it does not fix. Fixes come
afterwards, in small commits, one finding group at a time, after the user has seen
the list.

## Order of authority (when sources disagree)

1. `CLAUDE.md` invariants (for example: site screens show quantities only, no money).
2. `design/prototype/` and `REDESIGN.md`: the agreed spec for layout, wording and behaviour.
3. This skill's checklist.
4. `.claude/skills/web-interface-guidelines` (accessibility and code-level rules).
5. `.claude/skills/frontend-design` (how to spot and avoid generic AI styling).

Use `frontend-design` for its list of AI tells and its writing advice, **not** for its
"take aesthetic risk" brief: this is an ERP, so consistency and density beat novelty.
Where the prototype itself has a generic tell (for example display serif headings or
ALL-CAPS mono eyebrows), record it as a **spec question** for the user rather than
silently changing it, because the prototype was agreed.

Copy case: follow the prototype (sentence case), not the guidelines' Title Case rule.

## Steps

1. **Scope.** List the department's routes in `frontend/src/App.jsx` (SECTIONS) and the
   page files under `frontend/src/pages/<dept>/`. Note the matching prototype screen
   in `design/prototype/` (screens-*.js).
2. **Look at it.** Use screenshots: CI publishes every screen for every login on the
   `ci-shots` branch; or run the app (backend `AUTH=off` only for local test DB, frontend
   `npm run dev`) and screenshot with Playwright at 1440px and 390px, light and dark.
   Compare each screen with the prototype screen.
3. **Read the code** of each page against the checklist below and the
   web-interface-guidelines rules.
4. **Write findings** to `docs/ui-audit/<dept>.md` using the format below. Rank by how
   visible the problem is to a daily user, not by how easy it is to fix.
5. **Report** a short summary to the user and ask which groups to fix first.

## Checklist

**Consistency (the biggest tell)**
- Spacing, radius, shadow, font size and weight come from the tokens in `proto.css`;
  flag hard-coded px colours, one-off radii, inline `style={{}}` that restyles a shared part.
- Same thing looks the same everywhere: status tags, buttons, tables, page headers,
  empty states, money and quantity cells.
- Rules still coming from the old `styles.css` (the old screens' stylesheet) instead of
  `proto.css` components: note each class used.

**Numbers, money and dates**
- Number columns right aligned with `tabular-nums`; quantities to the unit's precision,
  money in ₹ with Indian grouping (`en-IN`), one formatter from `api.js`, never ad hoc.
- Dates in one format across the app; financial year where the document uses it.
- No money on site screens (except `/site/expenses`); no float rounding artefacts.

**States**
- Loading: no layout jump, no blank page, text ends with `…`.
- Empty: says what is missing and offers the next action; no bare empty table.
- Error: says what went wrong and how to fix it; never raw JSON, stack text or "Something went wrong".
- Saving: button shows progress, cannot double submit; success toast uses the button's verb.
- Destructive actions confirm or offer undo.

**Copy**
- Real domain words (PRN, GRN, challan, RA bill, BOQ) used the same way as the prototype and `vocab.js`.
- No filler or cheer ("Awesome!", "Oops", "Let's get started"), no lorem ipsum, no "Coming soon",
  no developer words (id, payload, null, undefined, NaN) visible to users.
- Buttons say what happens ("Send for approval", not "Submit").

**Generic AI styling tells** (from `frontend-design`)
- Decorative gradients, glows, glassmorphism, emoji as icons, mixed icon sets.
- Every block chopped into identical rounded cards with the same soft shadow.
- ALL-CAPS tracked labels above every heading, `→` added to buttons, `A · B · C` meta strings.
- Big-number hero tiles that say little; prefer dense tables an operator can scan.
- Fade/slide entrance animation on every section.

**Layout and responsiveness**
- Works at 390px (site staff use phones): no horizontal page scroll, tables scroll inside
  their own box, tap targets at least 40px.
- Long names (sites, items, suppliers) truncate or wrap, never break the layout.
- Dark mode: contrast holds, no white flashes, native selects and inputs themed.

**Accessibility**
- Visible keyboard focus, labels on every input, icon buttons with `aria-label`,
  `<button>` and `<a>` instead of clickable `<div>`, toasts in `aria-live`.

## Findings file format

```markdown
# UI audit: <Department>

Audited <date> against design/prototype/<screen file>. Screens: <list>.

## Summary
<3 to 5 lines: overall state and the main themes>

## Findings
| # | Screen | Where | Problem | Why it matters | Suggested fix | Size |
|---|--------|-------|---------|----------------|---------------|------|
| 1 | PRNs | `frontend/src/pages/site/SitePrns.jsx:42` | ... | ... | ... | S/M/L |

## Spec questions
<things the prototype itself does that look generic; ask before changing>
```

Keep one file per department in `docs/ui-audit/`, and tick findings off (`~~strike~~` plus
the commit) as they are fixed so the file stays the record.
