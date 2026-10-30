// Screenshots of every screen each login can reach, so changes can be
// looked at without running the app. Runs in CI against the data the
// flow suite leaves in ajp_erp_test; writes PNGs into ./shots.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.APP_URL || 'http://localhost:4173';
const PASS = process.env.TRIAL_PASSWORD || 'ajpower@123';
const who = (process.env.SHOT_USERS || 'management1,generalmanager,planning,site1,store,procurement,billing,projectmanager').split(',');
const only = process.env.SHOT_ONLY ? new RegExp(process.env.SHOT_ONLY) : null;
fs.mkdirSync('shots', { recursive: true });
const browser = await chromium.launch();
const report = [];
for (const u of who) {
  for (const [tag, vp] of [['d', { width: 1366, height: 900 }], ['m', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    try {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.fill('input[type=email]', `${u}@ajpower.test`);
      await page.fill('input[type=password]', PASS);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1500);
      const links = tag === 'm' ? ['/'] : [...new Set(await page.$$eval('nav a[href]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => h && h.startsWith('/'))))];
      if (!links.includes('/')) links.unshift('/');
      for (const href of links) {
        if (only && !only.test(href)) continue;
        await page.goto(BASE + href, { waitUntil: 'networkidle' }).catch(() => {});
        await page.waitForTimeout(500);
        const name = `${u}-${tag}${href.replace(/[^a-z0-9]+/gi, '_') || '_home'}.png`;
        await page.screenshot({ path: `shots/${name}`, fullPage: true, clip: undefined }).catch(() => {});
        const bad = await page.$('.banner.bad, .error');
        report.push(`${name}${bad ? '  (error banner)' : ''}`);
      }
    } catch (e) { report.push(`${u}-${tag}: ${e.message}`); }
    if (errs.length) report.push(`${u}-${tag} page errors: ${errs.slice(0, 5).join(' | ')}`);
    await ctx.close();
  }
}
fs.writeFileSync('shots/README.txt', report.join('\n') + '\n');
await browser.close();
console.log(report.join('\n'));
