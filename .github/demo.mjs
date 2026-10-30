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
console.log('demo: done');
// an open connection must never keep the job waiting
process.exit(0);
