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
console.log('demo: done');
