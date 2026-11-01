# UI audit

One file per department, written by the `erp-ui-audit` skill (`.claude/skills/erp-ui-audit`).
Each lists what makes a screen look unfinished or generic, ranked by how visible it is,
with a suggested fix. Findings are struck through with the fixing commit as they are done.

Skills used (vendored in `.claude/skills/`, licences alongside):

| Skill | Source | Used for |
|-------|--------|----------|
| `erp-ui-audit` | this repo | the checklist and order of authority |
| `web-interface-guidelines` | vercel-labs/web-interface-guidelines (MIT) | accessibility and code-level UI rules |
| `frontend-design` | anthropics/skills (Apache-2.0) | spotting generic AI styling, writing for interfaces |

| Department | Status |
|------------|--------|
| Site | not started |
| Store | not started |
| Procure | not started |
| Planning | audited 1 Nov 2026 (about 35%); 14 of 15 findings fixed, now about 20% ([planning.md](planning.md)) |
| Billing | not started |
| Management / GM | not started |
| Approvals | not started |
| Report center | not started |
| Shell (sidebar, top bar, login) | not started |
