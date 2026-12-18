# Store phone app — design (19 Dec 2026)

## Why
The store keeper works on the floor with a phone. The computer screens carry every
store feature; on a phone they need an app-like face with only the jobs done most.

## What (agreed with the user)
- Same website, same login. When the **Store** login opens it on a phone (≤ 640px wide)
  it looks like an app: a bottom tab bar **Home · Receive · Pack · Damage** (+ **Activity**
  in step 4), the tabs only on their own pages; a flow opened from a tab has the screen to itself.
- "Add to home screen" icon (web app manifest, standalone display). No Play Store app.
- **Home**: big tiles — orders to receive (late), sites to pack for (PRNs late), challans on
  the road, damage notes waiting — then what is late today.
- **Receive**: order cards (To receive / Received) → two-step receiving (details, then one
  item at a time) already built in `ReceivePo.jsx`.
- **Pack** (step 2): site cards → tick PRNs → pick one item at a time (Packed / Short:
  Damaged with photo, Missing, Next trip) → vehicle → Dispatch. Same rules and endpoints as
  `Pack.jsx` (`POST /challans`, `POST /storeops/pack-shortfall`).
- **Damage** (step 3): notes and status; Report damage — item, qty, Damaged/Missing, photo, note.
- **Tracking** (step 4): every tab has To do / On the way / Done; a card opens its timeline
  (who and when, from `audit_log`); an Activity tab lists the store's day by person and kind.
  Read-only; nothing new is recorded.

## Non-goals
Live vehicle location. Other store screens on the phone (they stay on the computer).
No change to any store rule, approval or stock calculation.

## Approaches considered
1. Same site, app look on phones + home-screen icon — **chosen**: no second code base,
   same login and rules, ships with the normal deploy.
2. Separate Play Store app — much bigger (build, signing, listing, updates); not needed now.
