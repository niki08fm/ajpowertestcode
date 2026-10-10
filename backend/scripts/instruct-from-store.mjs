#!/usr/bin/env node
/**
 * Creates dispatch instructions for all approved PRN items that have
 * enough free stock in the central store, so the Procurement screen
 * shows "Reserved > 0" and "Available now" reflects committed stock.
 *
 *   node scripts/instruct-from-store.mjs
 */
const API = process.env.API_URL || 'http://localhost:4000/api';
const PW  = process.env.TRIAL_PASSWORD || 'ajpower@123';

let token;
async function call(method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

// login as procurement
const auth = await call('POST', '/auth/login', { email: 'procurement@ajpower.test', password: PW });
token = auth.token;
console.log('Logged in as procurement@ajpower.test');

// get all approved PRNs
const queue = await call('GET', '/procurement/queue?branchId=1&stage=OPEN');
console.log(`\n${queue.length} approved PRNs waiting for procurement decision`);

// for each PRN get the decide data (items + free stock)
const indentIds = [...new Set(queue.map(r => r.id))];
const lines = [];

for (const indentId of indentIds) {
  const data = await call('GET', `/procurement/decide?indentId=${indentId}&show=OPEN`);
  if (!data.rows.length) continue;

  const branchId = data.rows[0].branch_id;
  const stockItems = data.stock?.[branchId]?.items || {};

  for (const row of data.rows) {
    const s = stockItems[row.item_id];
    if (!s) continue;
    const free = Number(s.free);
    const need = Number(row.to_decide_qty);
    if (free <= 0) continue;

    // send whatever we can from stock (up to what's needed)
    const qty = Math.min(free, need);
    lines.push({ indentId, itemId: row.item_id, qty });
    console.log(`  PRN ${row.doc_no}  ${row.item_name}  → send ${qty} of ${need} from stock (${free} free)`);
  }
}

if (!lines.length) {
  console.log('\nNo items to instruct from store — all either out of stock or already decided.');
  process.exit(0);
}

// send all instructions in one call
console.log(`\nCreating ${lines.length} dispatch instruction(s)...`);
const result = await call('POST', '/procurement/instructions', { lines });
console.log(`\n✓ Done.`);
console.log(`  Store: ${result.store?.name}`);
console.log(`  Instructions created: ${result.made?.length}`);
result.made?.forEach(m => console.log(`    ${m.ref}  ${m.item_name}  qty ${m.qty}`));
