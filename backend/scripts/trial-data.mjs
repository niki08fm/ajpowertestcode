#!/usr/bin/env node
/**
 * Trial data for "Procurement decides, the Store dispatches".
 *
 * Talks to a RUNNING API, with logins on, as the seeded people, so every
 * rule is applied exactly as the screens would apply it. Never run by
 * setup or on deploy.
 *
 *   API_URL=http://localhost:4000/api node scripts/trial-data.mjs
 *
 * Refuses anything but localhost unless ALLOW_REMOTE=1 is set as well.
 * Leaves: PRNs waiting for Procurement, items sent from stock, a PO part
 * received (released to the Store automatically), and one challan with
 * transport details. Safe to re-run: sites that exist are skipped.
 */
const API = process.env.API_URL;
if (!API) { console.error('Set API_URL, e.g. API_URL=http://localhost:4000/api'); process.exit(1); }
const host = new URL(API).hostname;
if (!['localhost', '127.0.0.1'].includes(host) && process.env.ALLOW_REMOTE !== '1') {
  console.error(`Refusing to write trial data to ${host}. Set ALLOW_REMOTE=1 to mean it.`);
  process.exit(1);
}
const PASSWORD = process.env.TRIAL_PASSWORD || 'ajpower@123';
const tokens = {};
async function call(who, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${who} ${method} ${path} → ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
const login = async (who, email) => {
  tokens[who] = (await call(null, 'POST', '/auth/login', { email, password: PASSWORD })).token;
};
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
// Level 1 is the site's GM, or Management when no GM is behind the
// document (a PO delivered to the central store); level 2 is another
// Management user. Try them in that order until it is fully approved.
const sign = async (path) => {
  for (const who of ['gm', 'mgmt', 'mgmt2']) {
    const r = await call(who, 'POST', path, { action: 'APPROVED' }).catch(() => null);
    if (r?.done) return;
  }
  throw new Error(`Could not approve ${path} all the way through`);
};

await login('plan', 'suresh@ajpower.test');
await login('gm', 'kavya@ajpower.test');
await login('mgmt', 'deepak@ajpower.test');
await login('mgmt2', 'anil@ajpower.test');
await login('site', 'ravi@ajpower.test');
await login('site2', 'vikram@ajpower.test');
await login('store', 'imran@ajpower.test');
await login('buyer', 'prakash@ajpower.test');
const people = await call('plan', 'GET', '/users');
const id = (email) => people.find((u) => u.email === email).id;

const stores = await call('store', 'GET', '/store/stores?branchId=1');
const central = stores.find((s) => s.is_central) || stores[0];
if (!central) throw new Error('Hyderabad has no store');
const stock = (await call('store', 'GET', `/store/stock?storeId=${central.id}`)).rows
  .filter((r) => Number(r.qty) >= 40).slice(0, 3);
if (stock.length < 3) throw new Error('The central store needs three items with at least 40 in stock');
const toBuy = [];
for (const q of ['mcb', 'panel']) {
  const hit = (await call('plan', 'GET', `/items/search?q=${q}`))
    .find((it) => !stock.some((s) => s.item_id === it.id) && !toBuy.includes(it.id));
  toBuy.push(hit.id);
}
const [s1, s2, s3] = stock.map((s) => s.item_id);
const [b1, b2] = toBuy;

const clients = await call('plan', 'GET', '/masters/clients?branchId=1');
const existing = await call('plan', 'GET', '/sites');

async function siteWithBoq(name, clientId, items, head, keeper) {
  const found = existing.find((s) => s.name === name);
  if (found) { console.log('exists', name); return null; }
  const site = await call('plan', 'POST', '/sites', {
    name, branchId: 1, clientId, headUserId: id(head), keeperUserId: id(keeper), gmUserId: id('kavya@ajpower.test'),
    location: name.split(',')[0], startDate: today(), targetCompletion: inDays(365) });
  const wo = await call('plan', 'POST', '/work-orders', {
    siteId: site.id, clientWoNo: `TRIAL/${site.code}`, woDate: today(),
    lines: items.map((itemId, n) => ({ description: `Trial scope ${n + 1}`, uom: "No's", qty: 500, supplyRate: 1000, instRate: 200 })) });
  const { boqId } = await call('plan', 'POST', '/boq/prepare', { workOrderId: wo.id });
  const sheet = await call('plan', 'GET', `/boq/${boqId}`);
  for (const [n, w] of sheet.woLines.entries()) {
    await call('plan', 'PUT', `/boq/${boqId}/wo-line/${w.wo_line_id}`, { estQty: Number(w.qty), items: [{ itemId: items[n], itemQty: 1 }] });
  }
  await call('plan', 'POST', `/boq/${boqId}/submit`, { overAllow: true, overPct: 25 });
  await sign(`/boq/${boqId}/decide`);
  const lines = await call('site', 'GET', `/indents/boq/${boqId}/lines`);
  console.log('site', site.code, name);
  return { ...site, lines };
}
async function prn(site, who, wants, neededBy) {
  const r = await call(who, 'POST', '/indents', { siteId: site.id, indentDate: today(), neededBy, send: true,
    lines: wants.map(([itemId, qty]) => ({ boqLineId: site.lines.find((l) => l.item_id === itemId).boq_line_id, qty })) });
  await sign(`/indents/${r.id}/decide`);
  console.log('PRN', r.docNo);
  return r.id;
}

const kok = await siteWithBoq('Kokapet residential towers (trial)', clients[0].id, [s1, s2, s3, b1, b2],
  'ravi@ajpower.test', 'vikram@ajpower.test');
const gac = await siteWithBoq('Gachibowli IT park, tower B (trial)', (clients[1] || clients[0]).id, [s1, s2],
  'vikram@ajpower.test', 'ravi@ajpower.test');
if (!kok || !gac) { console.log('Trial sites already exist; nothing more to do.'); process.exit(0); }

const free1 = Number(stock[0].qty);
const p1 = await prn(kok, 'site', [[s1, Math.round(free1 * 0.6) + 20], [s2, 10], [b1, 20]], inDays(4));
const p2 = await prn(kok, 'site', [[s3, 15], [b2, 2]], inDays(12));
const p3 = await prn(gac, 'site2', [[s1, 5], [s2, 5]], inDays(8));

// Procurement: part from stock, the rest to buy; PRN p2 left to decide
const made = await call('buyer', 'POST', '/procurement/instructions', { lines: [
  { indentId: p1, itemId: s1, qty: Math.round(free1 * 0.6) },
  { indentId: p1, itemId: s2, qty: 10 },
  { indentId: p3, itemId: s1, qty: 5 },
] });
console.log('sent from store', made.made.map((m) => m.ref).join(', '));

const sup = await call('buyer', 'POST', '/suppliers', { name: 'Trial Electricals Pvt Ltd', contactName: 'Anand', contactPhone: '98490 11223' })
  .catch(async () => (await call('buyer', 'GET', '/suppliers')).find((s) => s.name === 'Trial Electricals Pvt Ltd'));
const po = await call('buyer', 'POST', '/purchase-orders', {
  supplierId: sup.id, indentIds: [p1], deliverToId: central.id, poDate: today(), expectedDate: inDays(5), submit: true,
  lines: [{ itemId: s1, qty: 20, rate: 950 }, { itemId: b1, qty: 20, rate: 420 }] });
await sign(`/purchase-orders/${po.id}/decide`);
console.log('PO', po.docNo);

const pending = await call('store', 'GET', `/purchase-orders/${po.id}/pending`);
const grn = await call('store', 'POST', `/purchase-orders/${po.id}/receipts`, {
  receiptDate: today(), supplierDc: 'TE/2231', confirm: true,
  lines: pending.lines.map((l) => ({ poLineId: l.po_line_id, qty: l.item_id === b1 ? 12 : Number(l.pending_qty) })) });
console.log('GRN', grn.docNo, `released ${grn.released}`);

const sheet = await call('store', 'GET', `/store/issue?storeId=${central.id}&indentIds=${p1}`);
const dc = await call('store', 'POST', '/challans', {
  fromSiteId: central.id, toSiteId: kok.id, dcDate: today(), dispatch: true,
  transportMode: 'HIRED', transporter: 'Sri Balaji Transport', vehicleNo: 'TS09 UB 4471',
  driver: 'Ramesh', driverPhone: '98480 55120', lrNo: 'LR-2231',
  lines: sheet.lines.map((l, n) => ({ indentId: l.indentId, itemId: l.itemId,
    qty: n === 0 ? Math.max(1, Math.floor(l.readyQty / 2)) : l.readyQty })) });
console.log('Challan', dc.docNo);
console.log('Done.');
