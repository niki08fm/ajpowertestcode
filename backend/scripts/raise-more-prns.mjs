#!/usr/bin/env node
/**
 * Raises 4 more approved PRNs across both sites.
 * Quantities are deliberately chosen so some need POs (demand > free stock).
 */
const API = process.env.API_URL || 'http://localhost:4000/api';
const PW  = process.env.TRIAL_PASSWORD || 'ajpower@123';

const tokens = {};
async function call(who, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json',
      ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${who} ${method} ${path} → ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
const login = async (who, email) => {
  tokens[who] = (await call(null, 'POST', '/auth/login', { email, password: PW })).token;
};
const sign = async (path) => {
  for (const who of ['gm', 'mgmt']) {
    try { const r = await call(who, 'POST', path, { action: 'APPROVED' }); if (r?.done) return; }
    catch { /* try next level */ }
  }
};
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const today  = () => new Date().toISOString().slice(0, 10);

await login('site1', 'site1@ajpower.test');
await login('site2', 'site2@ajpower.test');
await login('gm',    'generalmanager@ajpower.test');
await login('mgmt',  'management1@ajpower.test');

// BOQ lines still available (from DB check):
// Kokapet (site 2):  boqLineId 3 → 18SWG (70 left), 4 → MCB (12 left), 5 → Ladder Tray (300 left), 6 → Light (90 left)
// Gachibowli (site 3): boqLineId 7 → Panel Socket (6 left), 8 → Conduit (800 left), 9 → Junction Box (70 left)
const SITES = {
  kokapet:    { id: 3, who: 'site1' },
  gachibowli: { id: 4, who: 'site2' },
};

async function prn(siteName, lines, neededBy) {
  const site = SITES[siteName];
  const r = await call(site.who, 'POST', '/indents', {
    siteId: site.id, indentDate: today(),
    neededBy, lines, send: true,
  });
  await sign(`/indents/${r.id}/decide`);
  console.log(`  ✓ ${r.docNo}  (${siteName})  ${lines.length} line/s  needed by ${neededBy}`);
  return r;
}

console.log('\nRaising new PRNs...\n');

// PRN 6 — Kokapet: needs full ladder tray restock + more light fittings (plenty of stock → store can send)
await prn('kokapet', [
  { boqLineId: 5, qty: 100 },   // Ladder Tray — 550 in stock, 130 committed → 420 free → sends from stock
  { boqLineId: 6, qty: 90 },   // Halogen Light — 200 in stock, 60 committed → 140 free → sends from stock
], inDays(5));

// PRN 7 — Kokapet: more wire + MCBs (stock available but MCBs almost used up → partial store, partial buy)
await prn('kokapet', [
  { boqLineId: 3, qty: 70 },   // Wire — 350 in stock, 130 committed → 220 free ✓
  { boqLineId: 4, qty: 12 },   // MCB — 35 in stock, 8 committed → 27 free ✓
], inDays(10));

// PRN 8 — Gachibowli: conduit (800 BOQ remaining) + junction boxes
await prn('gachibowli', [
  { boqLineId: 8, qty: 400 },  // 20MM GI Conduit — 300 in stock → 100 short → needs PO for 100
  { boqLineId: 9, qty: 70 },   // Junction Box — 140 in stock, 50 committed → 90 free ✓
], inDays(8));

// PRN 9 — Gachibowli: panel sockets (remaining 6) — small top-up
await prn('gachibowli', [
  { boqLineId: 7, qty: 6 },    // Panel Socket — 26 in stock, 4 committed → 22 free ✓
  { boqLineId: 9, qty: 0 },    // skip — already used in PRN 8
].filter(l => l.qty > 0), inDays(15));

console.log('\nDone. Refresh Procurement → Pending PRNs.');
