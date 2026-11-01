// Records the prototype's data: signs in as every login, opens every screen
// that login can open (and the documents behind them), and keeps every
// answer the API gives. The prototype then runs on these answers with no
// backend at all (see src/proto/mock.js).
//
//   1. a database with the demo data, the API on :4000 and Vite on :5173
//   2. node frontend/proto/record.mjs            (from the repo root)
//   3. it writes frontend/public/proto/: index.json and one file per answer
//
// Needs Playwright (preinstalled in CI and cloud sessions) and mysql2
// (the backend's) to find the documents to open.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const mysql = createRequire(join(here, '../../backend/package.json'))('mysql2/promise');

const B = process.env.APP || 'http://localhost:5173';
const PW = process.env.TRIAL_PASSWORD || 'ajpower@123';
const OUT = join(here, '../public/proto');
const LIMIT = Number(process.env.PER_LOGIN || 400);

const db = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME || 'ajp_erp_test' });
const ids = async (sql) => (await db.query(sql))[0].map((r) => Object.values(r)[0]);

// the documents behind the screens, by kind
const D = {
  prn: await ids(`SELECT id FROM indents ORDER BY id`),
  dc: await ids(`SELECT id FROM delivery_challans ORDER BY id`),
  grn: await ids(`SELECT id FROM goods_receipts ORDER BY id`),
  po: await ids(`SELECT id FROM purchase_orders ORDER BY id`),
  cmp: await ids(`SELECT id FROM comparisons ORDER BY id`),
  bill: await ids(`SELECT id FROM bills ORDER BY id`),
  site: await ids(`SELECT id FROM sites WHERE site_type <> 'STORE' ORDER BY id`),
  boq: await ids(`SELECT id FROM boqs ORDER BY id`),
  loss: await ids(`SELECT id FROM stock_loss_notes ORDER BY id`),
  stock: await ids(`SELECT DISTINCT item_id FROM stock_movements ORDER BY item_id LIMIT 40`),
};
await db.end();

const each = (k, f) => D[k].map(f);
const SITE_DOCS = [...each('prn', (i) => `/indents/${i}`), ...each('dc', (i) => `/challans/${i}`)];
const STORE_DOCS = [...each('prn', (i) => `/store/fulfil/${i}`), ...each('loss', (i) => `/store/losses/${i}`), ...each('stock', (i) => `/stock/${i}`),
  ...each('grn', (i) => `/grns/${i}`), ...each('dc', (i) => `/challans/${i}`), ...each('site', (i) => `/store/dispatch/${i}`)];
const PROC_DOCS = [...each('prn', (i) => `/procure/prns/${i}`), ...each('cmp', (i) => `/procure/orders/C${i}`), ...each('stock', (i) => `/procure/stock/${i}`),
  ...each('cmp', (i) => `/comparisons/${i}`), ...each('po', (i) => `/purchase-orders/${i}`), ...each('prn', (i) => `/indents/${i}`)];
const BILL_DOCS = [...each('site', (i) => `/billing/projects/${i}`), ...each('site', (i) => `/billing/sheet/${i}`), ...each('site', (i) => `/billing/site/${i}`),
  ...each('bill', (i) => `/billing/bills/${i}`)];
const PLAN_DOCS = [...each('site', (i) => `/sites/${i}`), ...each('boq', (i) => `/boq?open=${i}`)];
const MGMT_DOCS = [...each('site', (i) => `/mgmt/projects/${i}`),
  ...D.site.flatMap((i) => ['prns', 'dlv', 'bills', 'boq', 'docs'].map((t) => `/mgmt/projects/${i}?tab=${t}`)),
  ...['plan', 'site', 'store', 'procure', 'billing'].map((d) => `/mgmt/depts/${d}`), '/mgmt/consol', '/report-center/trends'];

const LOGINS = [
  ['planning@ajpower.test', PLAN_DOCS],
  ['site1@ajpower.test', SITE_DOCS],
  ['site2@ajpower.test', SITE_DOCS],
  ['sitestore1@ajpower.test', SITE_DOCS],
  ['projectmanager@ajpower.test', [...SITE_DOCS, '/site/progress']],
  ['store@ajpower.test', STORE_DOCS],
  ['procurement@ajpower.test', PROC_DOCS],
  ['billing@ajpower.test', BILL_DOCS],
  ['generalmanager@ajpower.test', [...MGMT_DOCS, ...SITE_DOCS, ...STORE_DOCS, ...PROC_DOCS, ...BILL_DOCS, ...PLAN_DOCS]],
  ['management1@ajpower.test', [...MGMT_DOCS, ...SITE_DOCS, ...STORE_DOCS, ...PROC_DOCS, ...BILL_DOCS, ...PLAN_DOCS]],
  ['management2@ajpower.test', MGMT_DOCS],
];

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'b'), { recursive: true });
const index = { recorded: new Date().toISOString(), logins: {}, answers: {} };
let files = 0; let bytes = 0;
const keep = (body) => {
  const h = createHash('sha1').update(body).digest('hex').slice(0, 16);
  if (!keep.seen.has(h)) { keep.seen.add(h); writeFileSync(join(OUT, 'b', `${h}.json`), body); files += 1; bytes += body.length; }
  return h;
};
keep.seen = new Set();

const browser = await chromium.launch();
for (const [email, docs] of LOGINS) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const mine = (index.answers[email] = {});
  page.on('response', async (res) => {
    const u = new URL(res.url());
    if (!u.pathname.startsWith('/api/')) return;
    const method = res.request().method();
    if (method !== 'GET' && !(method === 'POST' && u.pathname === '/api/auth/login')) return;
    if (!(res.headers()['content-type'] || '').includes('json')) return;
    try {
      const body = await res.text();
      const key = `${u.pathname.slice(4)}${u.search}`;
      if (method === 'POST') index.logins[email] = keep(body);
      else mine[key] = [res.status(), keep(body)];
    } catch { /* the page moved on before the body was read */ }
  });
  await page.goto(B, { waitUntil: 'networkidle' });
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', PW);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2500);

  // the screens in this login's menu, then the documents behind them, then
  // any link found on the way
  const nav = await page.$$eval('nav a[href], aside a[href]', (as) => as.map((a) => a.getAttribute('href')));
  const seen = new Set();
  const queue = ['/', ...nav, ...docs];
  // a login on several sites answers "which site?" first; pick the first one
  const pickSite = async () => {
    // the big project when it is on the list, else the first
    const big = page.locator('.choose-card', { hasText: 'Kokapet towers' }).first();
    const card = (await big.count()) ? big : page.locator('.choose-card').first();
    if (await card.count()) { await card.click().catch(() => {}); await page.waitForTimeout(1200); }
  };
  while (queue.length && seen.size < LIMIT) {
    const url = queue.shift();
    if (!url || !url.startsWith('/') || seen.has(url) || /logout|\/new$|\/edit$|download/.test(url)) continue;
    seen.add(url);
    try {
      await page.goto(B + url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(500);
      if (await page.locator('text=Which site are you working on?').count()) await pickSite();
      // the approvals inbox opens each document in a sheet: open them all
      if (url === '/approvals' || url === '/approvals/decided') {
        const rows = page.locator('tbody tr');
        const n = Math.min(await rows.count(), 15);
        for (let i = 0; i < n; i++) { await rows.nth(i).click().catch(() => {}); await page.waitForTimeout(900); await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
      }
      for (const h of await page.$$eval('main a[href], .page-body a[href]', (as) => as.map((a) => a.getAttribute('href')))) {
        if (h && h.startsWith('/') && !seen.has(h)) queue.push(h);
      }
    } catch (e) { console.log(`  ${email} ${url}: ${e.message.split('\n')[0]}`); }
  }
  console.log(`${email}: ${seen.size} screens, ${Object.keys(mine).length} answers`);
  await ctx.close();
}
await browser.close();
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
console.log(`${files} answer files, ${(bytes / 1048576).toFixed(1)} MB`);
