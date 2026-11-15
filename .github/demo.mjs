// Screenshot data, CI only: the prototype's sample projects (design/prototype/data.js)
// typed in through the API as Planning, the GM and Management would, so every
// Planning stage shows on the screens. Never part of a migration or the app.
const API = process.env.API || 'http://localhost:4000/api';
const PW = process.env.TRIAL_PASSWORD || 'ajpower@123';

async function login(email) {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  if (!r.ok) throw new Error(`login ${email}: ${r.status} ${await r.text()}`);
  const { token } = await r.json();
  const call = async (method, path, body) => {
    const x = await fetch(`${API}${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    const t = await x.text();
    if (!x.ok) throw new Error(`${method} ${path}: ${x.status} ${t.slice(0, 300)}`);
    return t ? JSON.parse(t) : null;
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b) };
}
const step = async (what, fn) => { try { return await fn(); } catch (e) { console.log(`demo: ${what} — ${e.message}`); return null; } };

const plan = await login('planning@ajpower.test');
const gm = await step('GM login', () => login('generalmanager@ajpower.test'));
const mg = await step('Management login', () => login('management1@ajpower.test'));

const branches = await plan.get('/masters/branches');
const branch = branches.find((b) => /hyderabad/i.test(b.name)) || branches[0];
const users = await plan.get('/masters/users');
const of = (d) => users.filter((u) => u.department === d);
const gmUser = of('General Manager')[0];
const pmUser = of('Project Manager')[0];
const siteUsers = of('Site');

const clients = await plan.get(`/masters/clients?branchId=${branch.id}`).catch(() => []);
const client = async (name) => (clients.find((c) => c.name === name)
  || await step(`client ${name}`, () => plan.post('/masters/clients', { name, branchId: branch.id })));
const BRG = await client('Brigade Group');
const GMR = await client('GMR Infra');
const APR = await client('Aparna Constructions');

const itemsRes = await plan.get('/items?pageSize=40&type=BILLABLE').catch(() => ({ items: [] }));
const items = (itemsRes.items || itemsRes || []).slice(0, 12);

const WO = [
  ['4 core 25 sqmm armoured cable, laid in trench', 'm', 1200, 452, 38],
  ['LT panel, 800A ACB incomer, 6 outgoings', 'nos', 2, 385000, 22000],
  ['GI earthing pit with chemical compound', 'nos', 12, 8400, 1600],
  ['MCB distribution board, 12 way TPN', 'nos', 18, 6200, 700],
  ['Cable tray, 300 mm perforated, with supports', 'm', 340, 640, 90],
  ['LED street light, 90 W, with pole', 'nos', 26, 18500, 2400],
];

const PROJECTS = [
  { k: 'KOK', name: 'Kokapet towers', client: BRG, start: '2026-06-12', finish: '2027-03-31', to: 'LOCKED' },
  { k: 'MDP', name: 'Madhapur', client: GMR, start: '2026-07-01', finish: '2027-01-31', to: 'DRAFT' },
  { k: 'GCB', name: 'Gachibowli', client: APR, start: '2026-05-20', finish: '2026-12-31', to: 'RETURNED' },
  { k: 'SMB', name: 'Shamshabad', client: GMR, start: '2026-11-15', finish: '2027-06-30', to: 'NOBOQ' },
  { k: 'KDP', name: 'Kondapur', client: BRG, start: '2026-12-01', finish: '2027-08-31', to: 'NOWO' },
];

let si = 0;
for (const p of PROJECTS) {
  if (!p.client) continue;
  const head = siteUsers[si++ % Math.max(1, siteUsers.length)];
  const site = await step(`site ${p.name}`, () => plan.post('/sites', {
    name: p.name, branchId: branch.id, clientId: p.client.id, headUserId: head?.id, keeperUserId: head?.id,
    gmUserId: gmUser?.id, ...(pmUser && p.k !== 'MDP' ? { pmUserId: pmUser.id } : {}),
    location: `${p.name}, Hyderabad`, startDate: p.start, targetCompletion: p.finish, team: head ? [head.id] : [],
  }));
  if (!site || p.to === 'NOWO') continue;
  const wo = await step(`work order ${p.name}`, () => plan.post('/work-orders', {
    siteId: site.id, clientWoNo: `${p.k}/WO/26-27/01`, woDate: p.start,
    lines: WO.map(([description, uom, qty, supplyRate, instRate]) => ({ description, uom, qty, supplyRate, instRate })),
  }));
  if (!wo || p.to === 'NOBOQ' || !items.length) continue;
  const prep = await step(`BOQ ${p.name}`, () => plan.post('/boq/prepare', { workOrderId: wo.id }));
  if (!prep) continue;
  const boq = await plan.get(`/boq/${prep.boqId}`);
  const fill = p.to === 'DRAFT' ? boq.woLines.slice(0, 3) : boq.woLines;
  for (const [i, w] of fill.entries()) {
    const it = items[i % items.length];
    await step(`BOQ line ${p.name} ${w.sno}`, () => plan.put(`/boq/${prep.boqId}/wo-line/${w.wo_line_id}`, {
      estQty: Number(w.qty) || 1, items: [{ itemId: it.id, itemQty: 1 }],
    }));
  }
  if (p.to === 'DRAFT') continue;
  await step(`submit ${p.name}`, () => plan.post(`/boq/${prep.boqId}/submit`, { overAllow: true, overPct: 10 }));
  if (p.to === 'RETURNED') {
    await step(`send back ${p.name}`, () => gm.post(`/boq/${prep.boqId}/decide`, { action: 'RETURNED', note: 'Earthing pits: use 3 m electrodes as the drawing says.' }));
  } else if (p.to === 'LOCKED') {
    await step(`GM approves ${p.name}`, () => gm.post(`/boq/${prep.boqId}/decide`, { action: 'APPROVED' }));
    await step(`Management approves ${p.name}`, () => mg.post(`/boq/${prep.boqId}/decide`, { action: 'APPROVED' }));
  }
}
// ------------------------------------------------------------ the central store
// A store with stock on its shelves, an approved PRN of Kokapet that
// Procurement told the store to send, and a missing note — so the store's
// board, PRNs to fulfil, packing, stock and damage & missing all show work.
await step('central store', async () => {
  const { createRequire } = await import('node:module');
  const req = createRequire(`${process.cwd()}/package.json`);
  const mysql = req('mysql2/promise');
  const db = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME || 'ajp_erp_test', connectTimeout: 10000 });
  try {
  const storeUser = of('Store')[0];
  const [[had]] = await db.query(`SELECT id FROM sites WHERE site_type = 'STORE' AND branch_id = ? ORDER BY is_central DESC, id LIMIT 1`, [branch.id]);
  const store = had || await plan.post('/sites/stores', { name: 'Central Store — Hyderabad', branchId: branch.id, keeperUserId: storeUser?.id, location: 'Kukatpally' });
  if (storeUser) await db.query('UPDATE sites SET keeper_user_id = ? WHERE id = ?', [storeUser.id, store.id]);
  await db.query('UPDATE sites SET is_central = 1 WHERE id = ?', [store.id]);
  for (const [i, it] of items.slice(0, 8).entries()) {
    await db.query(`INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_type, ref_no, moved_on) VALUES (?, ?, ?, ?, 'OPENING', 'OPENING', 'OPENING/26-27', '2026-09-01')`,
      [store.id, it.id, [400, 60, 24, 18, 120, 30, 12, 50][i], 100]);
  }
  const [[kok]] = await db.query(`SELECT s.id, b.id AS boq_id FROM sites s JOIN boqs b ON b.site_id = s.id WHERE s.name = 'Kokapet towers' AND b.status = 'LOCKED'`);
  const lines = await plan.get(`/indents/boq/${kok.boq_id}/lines`);
  let site = null;
  for (const e of ['site1', 'site2']) { site = await step(`login ${e}`, () => login(`${e}@ajpower.test`)); if (!site) continue;
    const made = await step(`PRN by ${e}`, () => site.post('/indents', { siteId: kok.id, indentDate: new Date().toISOString().slice(0, 10), neededBy: '2026-11-20', send: true,
      lines: lines.slice(0, 4).map((l) => ({ boqLineId: l.boq_line_id, qty: Math.max(1, Math.floor(Number(l.balance ?? l.effective_est ?? 2) / 2)) })) }));
    if (made) { site.prn = made.id; break; } }
  const pm = await step('PM login', () => login('projectmanager@ajpower.test'));
  for (const who of [pm, gm, mg]) if (who) await step('approve PRN', () => who.post(`/indents/${site.prn}/decide`, { action: 'APPROVED' }));
  const buyer = await login('procurement@ajpower.test');
  const flow = await buyer.get(`/indents/${site.prn}`);
  const ls = (flow.flow || flow.lines || []).slice(0, 3);
  // the first two in full, the third in part, so the board shows ready and waiting
  await step('send from store', () => buyer.post('/procurement/instructions', { lines: ls.map((l, k) => ({ indentId: site.prn, itemId: l.item_id,
    qty: k < 2 ? Math.min(20, Number(l.indented_qty || l.qty)) : Math.max(1, Math.min(5, Math.floor(Number(l.indented_qty || l.qty) / 2))) })) }));
  const keeper = await login('store@ajpower.test');
  await step('missing note', () => keeper.post('/storeops/losses', { storeId: store.id, lines: [{ itemId: items[4].id, kind: 'MISSING', qty: 3, note: 'Not on rack C2 after the last count' }] }));
  } finally { await db.end().catch(() => {}); }
});
// ------------------------------------------------------------ procurement
// The rest of Kokapet's PRN decided on the suggestion (free stock first,
// the rest to the cart), three suppliers, a store request in the cart, one
// order request signed by Management (its order placed and signed), and
// one still with Management — so PRNs, the cart, checkout and orders all show work.
const links = [];
await step('procurement', async () => {
  const buyer = await login('procurement@ajpower.test');
  const keeper = await login('store@ajpower.test');
  const mg2 = await step('Management 2 login', () => login('management2@ajpower.test'));
  const prns = await buyer.get(`/procure/prns?branchId=${branch.id}`);
  for (const x of prns.todo.slice(0, 1)) await step(`suggest ${x.prn.docNo}`, () => buyer.post('/procure/prns/suggested', { indentId: x.prn.id }));
  const sups = [];
  for (const [name, address, termsDays] of [['Deccan Electricals', 'Ranigunj, Secunderabad', 45], ['Sri Balaji Cables', 'Afzalgunj, Hyderabad', 30], ['Hyderabad Switchgear', 'Balanagar, Hyderabad', 30]]) {
    const had = (await buyer.get('/suppliers')).find?.((x) => x.name === name);
    sups.push(had || await step(`supplier ${name}`, () => buyer.post('/suppliers', { name, address, termsDays })));
  }
  const [[storeRow]] = [[(await keeper.get(`/storeops/requests?branchId=${branch.id}`)).store]];
  const sr = await step('store request', () => keeper.post('/storeops/requests', { storeId: storeRow.id, forWhom: 'Buffer stock for the November jobs', neededBy: '2026-11-25',
    lines: items.slice(5, 7).map((it, k) => ({ itemId: it.id, qty: [40, 15][k] })) }));
  if (sr) await step('store request to cart', () => buyer.post(`/procure/store-requests/${sr.id}/cart`, {}));
  // a second store request left with Procurement to decide
  await step('store request 2', () => keeper.post('/storeops/requests', { storeId: storeRow.id, forWhom: 'Spares for the Gachibowli job', neededBy: '2026-11-30',
    lines: [{ itemId: items[7].id, qty: 10 }] }));
  const cart = await buyer.get(`/procure/cart?branchId=${branch.id}`);
  const keys = cart.groups.filter((g) => g.avail > 0).map((g) => g.key);
  if (keys.length) links.push(`/procure/checkout?keys=${encodeURIComponent(keys.join(','))}`);
  const order = async (ks, sign) => {
    const co = await buyer.get(`/procure/checkout?keys=${encodeURIComponent(ks.join(','))}`);
    const rate = (it, k) => Math.max(10, Math.round((it.last || 100) * [1, 1.04, 0.97][k]));
    const body = { items: co.items.map((it) => ({ key: it.key, qty: it.qty })), chosen: sups[2]?.id || sups[0].id, reason: 'Lands cheapest and delivers in five days',
      sups: sups.filter(Boolean).map((s, k) => ({ supplierId: s.id, disc: k === 0 ? 2 : 0, freight: k === 1 ? 1500 : 0, credit: [45, 30, 30][k], days: [5, 7, 5][k], rates: Object.fromEntries(co.items.map((it) => [it.key, rate(it, k)])) })),
      direct: Object.fromEntries((co.sites || []).slice(0, 1).map((x) => [x.id, true])), gst: {}, notes: 'Deliver between 9 am and 5 pm. Call the store keeper before arrival.' };
    const r = await buyer.post('/procure/orders', body);
    if (sign) {
      for (const who of [mg, mg2]) if (who) await step('sign rates', () => who.post(`/comparisons/${r.id}/decide-approval`, { action: 'APPROVED' }));
      const all = await buyer.get('/procure/orders');
      const o = all.find((x) => x.key === `C${r.id}`);
      for (const p of o?.pos || []) for (const who of [gm, mg, mg2]) if (who) await step(`sign ${p.docNo}`, () => who.post(`/purchase-orders/${p.id}/decide`, { action: 'APPROVED' }));
      links.push(`/procure/orders/C${r.id}`);
    }
    return r;
  };
  // one signed and placed, one with Management, and the last item left in the cart
  if (keys.length > 1) await step('order 1', () => order(keys.slice(0, Math.max(1, Math.floor((keys.length - 1) / 2))), true));
  if (keys.length > 2) await step('order 2', () => order(keys.slice(Math.max(1, Math.floor((keys.length - 1) / 2)), -1), false));
  const left = await buyer.get(`/procure/prns?branchId=${branch.id}`);
  if (left.todo[0]) links.push(`/procure/prns/${left.todo[0].prn.id}`);
  links.push(`/procure/stock/${items[0].id}`);
});
// ------------------------------------------------------------ deliveries
// The placed order received in part at the central store (a goods receipt, the
// rest still to come), one challan sent to Kokapet and signed for short, and one
// still on the road — so receipts, challans, the alerts and Management's
// documents all show work.
await step('deliveries', async () => {
  const keeper = await login('store@ajpower.test');
  const today = new Date().toISOString().slice(0, 10);
  const store = (await keeper.get(`/storeops/requests?branchId=${branch.id}`)).store;
  const biller = await login('billing@ajpower.test');
  const kok = (await biller.get('/billdesk/projects')).rows.find((x) => x.name === 'Kokapet towers');
  const pos = await keeper.get(`/purchase-orders?branchId=${branch.id}&stage=AWAITING`);
  for (const po of (pos.rows || pos).slice(0, 1)) {
    const pend = await keeper.get(`/purchase-orders/${po.po_id || po.id}/pending`);
    await step(`receive ${po.doc_no}`, () => keeper.post(`/purchase-orders/${po.po_id || po.id}/receipts`, { receiptDate: today, supplierDc: 'DC-4471',
      lines: pend.lines.map((l, k) => ({ poLineId: l.po_line_id, qty: Math.max(1, Math.floor(Number(l.pending_qty) * (k ? 1 : 0.6))) })) }));
  }
  const queue = await keeper.get(`/storeops/queue?branchId=${branch.id}`);
  const rows = (queue.prns || []).filter((x) => Number(x.prn.siteId) === Number(kok.id))
    .flatMap((x) => x.lines.filter((l) => Number(l.ready) > 0).map((l) => ({ indent_id: l.indentId, item_id: l.itemId, ready_qty: l.ready })));
  const send = async (pick, ack) => {
    if (!pick.length) return;
    const dc = await step('challan', () => keeper.post('/challans', { fromSiteId: store.id, toSiteId: kok.id, dcDate: today, dispatch: true,
      vehicleNo: 'TS 09 UB 4421', driver: 'Yadagiri', lines: pick.map((r) => ({ indentId: r.indent_id, itemId: r.item_id, qty: Number(r.ready_qty) })) }));
    if (!dc || !ack) return;
    const site = await login('site1@ajpower.test');
    const one = await site.get(`/challans/${dc.id}`);
    await step('sign for it short', () => site.post(`/challans/${dc.id}/acknowledge`, { ackDate: today, note: 'One drum short on the vehicle',
      lines: one.lines.map((l, k) => ({ dcLineId: l.dc_line_id, qty: k ? Number(l.sent_qty) : Math.max(1, Math.round(Number(l.sent_qty) * 0.95)) })) }));
  };
  await send(rows.slice(0, 1), true);
  await send(rows.slice(1, 2), false);
});

// ------------------------------------------------------------ billing and management
// RA-1 of Kokapet raised (one line billed past its indent, so the flag
// shows), RA-2 sent for approval and waiting on the GM, and an expense
// claim with its bill photo waiting too — so Billing's screens, the
// approval sheet and Management's views all show work.
const billLinks = []; const mgmtLinks = [];
await step('billing', async () => {
  const biller = await login('billing@ajpower.test');
  const mg2 = await step('Management 2 login', () => login('management2@ajpower.test'));
  const ps = await biller.get('/billdesk/projects');
  const kok = ps.rows.find((x) => x.name === 'Kokapet towers');
  if (!kok) return;
  billLinks.push(`/billing/projects/${kok.id}`);
  mgmtLinks.push(`/mgmt/projects/${kok.id}`, ...['prns', 'dlv', 'bills', 'boq', 'docs'].map((x) => `/mgmt/projects/${kok.id}?tab=${x}`), `/mgmt/fin?project=${kok.id}`);
  const sh = await biller.get(`/billdesk/sheet/${kok.id}`);
  const ind = sh.lines.filter((l) => l.ind > 0);
  const today = new Date().toISOString().slice(0, 10);
  const pick = (ind.length ? ind : sh.lines).slice(0, 3);
  const ra1 = await step('RA-1', () => biller.post('/bills', { siteId: kok.id, billDate: today, raise: true,
    lines: pick.map((l, k) => ({ woLineId: l.woLineId, qty: Math.max(1, Math.round((k === 0 ? l.ind + 2 : Math.max(l.ind, 1)) * 1000) / 1000) })) }));
  if (ra1) {
    for (const who of [gm, mg, mg2]) if (who) await step('sign RA-1', () => who.post(`/bills/${ra1.id}/decide`, { action: 'APPROVED' }));
    billLinks.push(`/billing/bills/${ra1.id}`);
  }
  const rest = (await biller.get(`/billdesk/sheet/${kok.id}`)).lines.slice(3, 6);
  const ra2 = await step('RA-2', () => biller.post('/bills', { siteId: kok.id, billDate: today, raise: true,
    lines: rest.map((l) => ({ woLineId: l.woLineId, qty: Math.max(1, Math.round((l.ind || 2) * 1000) / 1000) })) }));
  if (ra2) { billLinks.push(`/billing/bills/${ra2.id}`); mgmtLinks.push(`/approvals?open=BILL:${ra2.id}`); }
  billLinks.push(`/billing/sheet/${kok.id}`);
  // an expense claim with its bill photo, waiting on the GM
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const site = await step('site login', () => login('site1@ajpower.test'));
  const cats = site ? await site.get('/expenses/categories').catch(() => []) : [];
  const cat = (cats.rows || cats || [])[0];
  if (site && cat) {
    const ex = await step('expense', () => site.post('/expenses', { siteId: kok.id, spentOn: today, categoryId: cat.id, description: 'Tempo hire for cable drums from the store', paidTo: 'Ramu Transport', billNo: 'RT/118', amount: 2400, photos: [{ name: 'bill.png', type: 'image/png', src: png }], send: true }));
    if (ex) mgmtLinks.push(`/approvals?open=EXPENSE:${ex.id}`);
  }
  mgmtLinks.push('/approvals?tab=all', '/approvals?tab=decided', '/mgmt/fin?by=site', '/mgmt/tracker?tab=closed', '/mgmt/tracker?type=PRN',
    ...['PLAN', 'SITE', 'STORE', 'PROC', 'BILL'].map((d) => `/mgmt/depts/${d}`),
    ...['pl', 'cost', 'material', 'pending'].map((k) => `/mgmt/consol?kind=${k}`));
});
// ------------------------------------------------------------ a site store keeper
// A Site login who only keeps Kokapet's store, made through Logins and access,
// so the keeper's own menu and Home show (design/prototype: the KEEPER role).
await step('store keeper', async () => {
  if (!mg) return;
  const all = await mg.get('/admin/users').catch(() => null);
  const list = all?.rows || all?.users || all || [];
  let k = Array.isArray(list) ? list.find((u) => u.email === 'sitestore1@ajpower.test') : null;
  if (!k) k = await mg.post('/admin/users', { name: 'Sunil Yadav', email: 'sitestore1@ajpower.test', department: 'Site', password: PW });
  const ps = await plan.get('/sites');
  const kok = (ps.rows || ps || []).find((x) => x.name === 'Kokapet towers');
  if (k?.id && kok) await mg.put(`/admin/users/${k.id}/sites`, { sites: [{ siteId: kok.id, as: 'KEEPER' }] });
});
await step('links', async () => {
  const fs = await import('node:fs');
  fs.writeFileSync(`${process.env.GITHUB_WORKSPACE || '..'}/demo-links.json`, JSON.stringify({ procurement: links, billing: billLinks, mgmt: mgmtLinks }));
});
console.log('demo: done');
// an open connection must never keep the job waiting
process.exit(0);
