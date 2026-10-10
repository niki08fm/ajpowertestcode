#!/usr/bin/env node
/**
 * Seeds demo data so the Procurement department has something to work with.
 *
 * Creates:
 *   - 2 project sites with work orders and approved BOQs
 *   - 5 PRNs (indents) in APPROVED state — visible in procurement's
 *     "Pending PRNs" and "Items to buy" screens
 *
 *   API_URL=http://localhost:4000/api node scripts/seed-procurement-demo.mjs
 */
const API = process.env.API_URL || 'http://localhost:4000/api';
const PW  = process.env.TRIAL_PASSWORD || 'ajpower@123';

const tokens = {};
async function call(who, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${who} ${method} ${path} → ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
const login = async (who, email) => {
  tokens[who] = (await call(null, 'POST', '/auth/login', { email, password: PW })).token;
  console.log(`  logged in as ${email}`);
};

// Sign a document all the way through the two-level chain
const sign = async (path) => {
  for (const who of ['gm', 'mgmt']) {
    try {
      const r = await call(who, 'POST', path, { action: 'APPROVED' });
      if (r?.done) return;
    } catch { /* already signed or wrong level — try next */ }
  }
};

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// ── login ────────────────────────────────────────────────────────────────────
console.log('\n→ Signing in...');
await login('plan',  'planning@ajpower.test');
await login('gm',    'generalmanager@ajpower.test');
await login('mgmt',  'management1@ajpower.test');
await login('site1', 'site1@ajpower.test');
await login('site2', 'site2@ajpower.test');
await login('buyer', 'procurement@ajpower.test');

// ── look up users & branch ────────────────────────────────────────────────────
const users   = await call('plan', 'GET', '/users');
const uid     = (email) => users.find(u => u.email === email)?.id;
const clients = await call('plan', 'GET', '/masters/clients?branchId=1');
const client  = clients[0];
if (!client) throw new Error('No clients in branch 1 — run db:reset first');

const PLAN  = uid('planning@ajpower.test');
const GM    = uid('generalmanager@ajpower.test');
const S1    = uid('site1@ajpower.test');
const S2    = uid('site2@ajpower.test');

// ── helper: build a site with an approved BOQ ─────────────────────────────────
async function makeSite(name, head, keeper, woLines) {
  // skip if already exists
  const existing = await call('plan', 'GET', '/sites');
  const found = existing.find(s => s.name === name);
  if (found) {
    console.log(`  site "${name}" already exists (${found.code})`);
    // return BOQ lines so PRNs can still be raised
    const wos = await call('plan', 'GET', `/work-orders?siteId=${found.id}`);
    if (!wos.length) return null;
    const boqs = await call('plan', 'GET', `/boq?siteId=${found.id}`);
    const boq  = boqs.find(b => b.status === 'LOCKED');
    if (!boq) return null;
    const lines = await call('site1', 'GET', `/indents/boq/${boq.id}/lines`);
    return { ...found, boqId: boq.id, lines };
  }

  // create site
  const site = await call('plan', 'POST', '/sites', {
    name, branchId: 1, clientId: client.id,
    headUserId: head, keeperUserId: keeper, gmUserId: GM,
    location: name.split(' ')[0],
    startDate: today(), targetCompletion: inDays(365),
  });
  console.log(`  site ${site.code} — ${name}`);

  // work order
  const wo = await call('plan', 'POST', '/work-orders', {
    siteId: site.id, clientWoNo: `WO/${site.code}/2026`, woDate: today(),
    lines: woLines,
  });

  // prepare BOQ
  const { boqId } = await call('plan', 'POST', '/boq/prepare', { workOrderId: wo.id });

  // fill each BOQ WO-line with items from the item master
  const sheet = await call('plan', 'GET', `/boq/${boqId}`);
  for (const [i, wl] of sheet.woLines.entries()) {
    const itemSearch = await call('plan', 'GET', `/items/search?q=${woLines[i].searchQ}`);
    const item = itemSearch[0];
    if (!item) throw new Error(`No item found for "${woLines[i].searchQ}"`);
    await call('plan', 'PUT', `/boq/${boqId}/wo-line/${wl.wo_line_id}`, {
      estQty: woLines[i].qty,
      items: [{ itemId: item.id, itemQty: 1 }],
    });
  }

  // submit & approve
  await call('plan', 'POST', `/boq/${boqId}/submit`, { overAllow: true, overPct: 25 });
  await sign(`/boq/${boqId}/decide`);
  console.log(`  BOQ ${boqId} approved`);

  const lines = await call('site1', 'GET', `/indents/boq/${boqId}/lines`);
  return { ...site, boqId, lines };
}

// ── helper: raise and approve a PRN ──────────────────────────────────────────
async function makePRN(who, site, wants, neededBy) {
  // wants: [{ searchQ, qty }]
  const indentLines = [];
  for (const w of wants) {
    const line = site.lines.find(l => {
      const q = w.searchQ.toLowerCase();
      return l.item_name?.toLowerCase().includes(q);
    });
    if (!line) { console.log(`  ⚠ no BOQ line matching "${w.searchQ}" — skipping`); continue; }
    indentLines.push({ boqLineId: line.boq_line_id, qty: w.qty });
  }
  if (!indentLines.length) return null;

  const r = await call(who, 'POST', '/indents', {
    siteId: site.id, indentDate: today(),
    neededBy, lines: indentLines, send: true,
  });
  await sign(`/indents/${r.id}/decide`);
  console.log(`  PRN ${r.docNo} approved (${indentLines.length} line/s)`);
  return r;
}

// ── create sites ──────────────────────────────────────────────────────────────
console.log('\n→ Creating sites & BOQs...');

const kokapet = await makeSite(
  'Kokapet Residential Towers',
  S1, S2,
  [
    { description: 'Wiring for power points',  uom: "No's", qty: 200, supplyRate: 850,  instRate: 150, searchQ: '18SWG' },
    { description: 'MCB distribution boards',  uom: "No's", qty:  20, supplyRate: 4500, instRate: 500, searchQ: '4-way VTPN' },
    { description: 'Cable tray installation',  uom: 'Mtr',  qty: 500, supplyRate: 320,  instRate:  80, searchQ: 'LADDER TRAY' },
    { description: 'Light fittings',           uom: "No's", qty: 150, supplyRate: 1200, instRate: 200, searchQ: '1000W HELOGEN' },
  ]
);

const gachibowli = await makeSite(
  'Gachibowli IT Park Tower B',
  S2, S1,
  [
    { description: 'Panel boards supply & fix', uom: "No's", qty:  10, supplyRate: 12000, instRate: 1500, searchQ: '16A 3PIN PANEL' },
    { description: 'Conduit laying',            uom: 'Mtr',  qty: 800, supplyRate: 180,   instRate:  40,  searchQ: '20MM CONDUIT' },
    { description: 'Junction boxes',            uom: "No's", qty: 120, supplyRate: 280,   instRate:  60,  searchQ: '110X110X50MM' },
  ]
);

// ── raise PRNs ────────────────────────────────────────────────────────────────
console.log('\n→ Raising and approving PRNs...');

if (kokapet) {
  await makePRN('site1', kokapet, [
    { searchQ: '18SWG',      qty: 80 },
    { searchQ: '4-way VTPN', qty: 8  },
  ], inDays(7));

  await makePRN('site1', kokapet, [
    { searchQ: 'LADDER TRAY',  qty: 200 },
    { searchQ: '1000W HELOGEN', qty: 60  },
  ], inDays(14));

  await makePRN('site1', kokapet, [
    { searchQ: '18SWG', qty: 50 },
  ], inDays(21));
}

if (gachibowli) {
  await makePRN('site2', gachibowli, [
    { searchQ: '16A 3PIN PANEL', qty: 4   },
    { searchQ: '20MM CONDUIT',   qty: 300 },
  ], inDays(10));

  await makePRN('site2', gachibowli, [
    { searchQ: '110X110X50MM', qty: 50 },
  ], inDays(18));
}

// ── verify ────────────────────────────────────────────────────────────────────
console.log('\n→ Verifying procurement queue...');
const queue = await call('buyer', 'GET', '/procurement/queue?branchId=1&stage=OPEN');
console.log(`  ${queue.length} item-lines waiting for procurement decision`);
const prns = await call('buyer', 'GET', '/indents?branchId=1&status=APPROVED');
console.log(`  ${prns?.indents?.length ?? prns?.length ?? '?'} approved PRNs visible to buyer`);

console.log('\n✓ Done. Log in as procurement@ajpower.test to see the data.\n');
