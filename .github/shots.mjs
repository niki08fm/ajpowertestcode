// Screenshots of every screen each login can reach, so changes can be
// looked at without running the app. Writes PNGs into ./shots.
// Works with both sign-in screens: the email form (live app) and the
// redesign's person picker, until the redesign signs in for real.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.APP_URL || 'http://localhost:4173';
const PASS = process.env.TRIAL_PASSWORD || 'ajpower@123';
const EMAILS = (process.env.SHOT_USERS || 'management1,generalmanager,planning,site1,sitestore1,store,procurement,billing,projectmanager').split(',');
const PEOPLE = (process.env.SHOT_PEOPLE || 'Anil Menon,Kavya Reddy,Suresh Rao,Ravi Kumar,Sunil Yadav,Imran Sheikh,Prakash Jain,Lakshmi Devi,Meera Iyer').split(',');
fs.mkdirSync('shots', { recursive: true });
const browser = await chromium.launch();
const report = [];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const probe = await browser.newPage();
await probe.goto(BASE, { waitUntil: 'networkidle' });
const picker = !!(await probe.$('.pick'));
await probe.close();
const who = picker ? PEOPLE : EMAILS;

for (const u of who) {
  for (const [tag, vp] of [['d', { width: 1366, height: 900 }], ['m', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
    const shot = async (label) => {
      await page.waitForTimeout(400);
      const name = `${slug(u)}-${tag}-${label}.png`;
      await page.screenshot({ path: `shots/${name}`, fullPage: true }).catch(() => {});
      const bad = await page.$('.banner.bad, .error');
      report.push(name + (bad ? '  (error banner)' : ''));
    };
    try {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      if (picker) {
        await page.click(`.pick:has(b:text-is("${u}"))`);
        await page.waitForTimeout(800);
        if (tag === 'm') { await shot('home'); }
        else {
          const n = await page.$$eval('.nav button.nav-item', (b) => b.length);
          for (let i = 0; i < n; i++) {
            const btn = (await page.$$('.nav button.nav-item'))[i];
            const label = await btn.evaluate((b) => (b.querySelector('.label') || b).textContent.trim());
            await btn.click();
            await shot(String(i).padStart(2, '0') + '-' + slug(label));
          }
        }
      } else {
        await page.fill('input[type=email]', `${u}@ajpower.test`);
        await page.fill('input[type=password]', PASS);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1500);
        const links = tag === 'm' ? ['/'] : [...new Set(await page.$$eval('nav a[href]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => h && h.startsWith('/'))))];
        if (!links.includes('/')) links.unshift('/');
        // one site page too (Planning's track links each site)
        if (tag === 'd') {
          await page.goto(BASE + '/', { waitUntil: 'networkidle' }).catch(() => {});
          const one = await page.$$eval('a[href^="/sites/"]', (as) => as.map((a) => a.getAttribute('href')).find((h) => /^\/sites\/\d+$/.test(h))).catch(() => null);
          if (one) links.push(one);
          if (links.includes('/sites')) links.push('/sites/new');
        }
        // the site screens reached from other pages, and two site reports
        if (tag === 'd' && links.includes('/store/fulfil')) {
          links.push('/report-center/storesum', '/report-center/dcbook', '/report-center/damagereg');
        }
        // Procurement's pages reached from other pages (the demo wrote their links)
        if (tag === 'd' && links.includes('/procure/prns')) {
          try { const x = JSON.parse(fs.readFileSync(`${process.env.GITHUB_WORKSPACE || '..'}/demo-links.json`, 'utf8')); links.push(...(x.procurement || [])); } catch { /* no demo */ }
          links.push('/procure/prns?tab=sr', '/procure/prns?tab=prog', '/report-center');
        }
        // Management's and Billing's pages reached from other pages (the demo wrote their links)
        if (tag === 'd' && (links.includes('/mgmt/fin') || links.includes('/billing/bills'))) {
          try {
            const x = JSON.parse(fs.readFileSync(`${process.env.GITHUB_WORKSPACE || '..'}/demo-links.json`, 'utf8'));
            links.push(...(links.includes('/mgmt/fin') ? (x.mgmt || []) : (x.billing || [])));
          } catch { /* no demo */ }
        }
        // the Report center's registers and Charts and trends
        if (tag === 'd' && links.includes('/mgmt/fin')) {
          links.push('/report-center/trends?tab=position', '/report-center/trends?tab=money', '/report-center/trends?tab=buying', '/report-center/trends?tab=material',
            '/report-center/pl', '/report-center/stuck', '/report-center/ageing', '/report-center/issues', '/report-center/approvals', '/report-center/stockall', '/report-center/movement');
        }
        if (tag === 'd' && links.includes('/procure/prns')) links.push('/report-center/trends', '/report-center/stockall', '/report-center/unordered', '/report-center/purchase');
        if (tag === 'd' && links.includes('/billing/bills')) links.push('/report-center/wip', '/report-center/billable', '/report-center/bills');
        if (tag === 'd' && links.includes('/site/stock')) links.push('/report-center/prn', '/report-center/challans', '/report-center/expenses', '/report-center/trends');
        if (tag === 'd' && links.includes('/site/stock')) {
          links.push('/site/sent', '/site/people', '/site/issue', '/site/returns', '/indents/new', '/report-center/prnpending', '/report-center/stocksum', '/report-center/person');
        }
        for (const href of links) {
          await page.goto(BASE + href, { waitUntil: 'networkidle' }).catch(() => {});
          // a site or store chooser: pick the first place, as a person would
          const pickPlace = await page.$('.choose-card');
          if (pickPlace) { await pickPlace.click(); await page.waitForTimeout(800); }
          await shot(slug(href) || 'home');
          // the material flow as rendered, with what the browser made of its bars
          if (href.startsWith('/report-center/trends')) {
            const sp = await page.$eval('.spine', (e) => {
              const b = e.querySelector('.sp-bar'); const i = b && b.querySelector('i');
              const cs = (x) => (x ? ['display', 'height', 'width', 'background-color'].map((k) => `${k}=${getComputedStyle(x).getPropertyValue(k)}`).join('; ') : 'none');
              return `${e.outerHTML.slice(0, 1500)}\nbar: ${cs(b)}\nfill: ${cs(i)}\n`;
            }).catch(() => null);
            if (sp) fs.appendFileSync('shots/spine.txt', `${tag} ${href}\n${sp}\n`);
          }
          if (tag === 'm') {
            const hb = await page.$('.topbtn.hamb');
            if (hb) { await hb.click(); await shot('menu-open'); }
          }
          // a BOQ opened from the list, and the site page's BOQ and Work order buttons
          if (tag === 'd' && (href === '/boq' || /^\/sites\/\d+$/.test(href))) {
            const row = href === '/boq' ? await page.$('table.t tr.go') : await page.$('button:has-text("BOQ")');
            if (row) { await row.click(); await page.waitForTimeout(1500); await shot(`${slug(href)}-boq-open`); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
          }
          // the statement face of Management's views
          const stmt = tag === 'd' && await page.$('.mg-sw button:has-text("Statement"):visible');
          if (stmt) { await stmt.click(); await shot(`${slug(href) || 'home'}-statement`); }
          // the add dialogs, as the prototype draws them
          for (const label of ['Add an item', 'Add a client', 'New store', 'New expense claim', 'Report damaged or missing stock', 'New request', 'Where it lies', 'Add a supplier', 'Close…', 'Add a login']) {
            const b = tag === 'd' && await page.$(`button:has-text("${label}"):visible`);
            if (b) { await b.click(); await shot(`${slug(href) || 'home'}-${slug(label)}`); await page.keyboard.press('Escape'); }
          }
          // a Home with Customize: the dialog, and the home with every part on
          const cz = tag === 'd' && await page.$('button:has-text("Customize")');
          if (cz) {
            await cz.click();
            await shot((slug(href) || 'home') + '-customize');
            for (const box of await page.$$('label.check input:not(:checked)')) await box.click();
            await page.click('button:has-text("Done")').catch(() => {});
            await shot((slug(href) || 'home') + '-all-parts');
            await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ajp.home.')).forEach((k) => localStorage.removeItem(k)));
          }
        }
      }
    } catch (e) { report.push(`${u}-${tag}: ${e.message}`); }
    if (errs.length) report.push(`${u}-${tag} PAGE ERRORS: ${errs.slice(0, 5).join(' | ')}`);
    await ctx.close();
  }
}
fs.writeFileSync('shots/README.txt', report.join('\n') + '\n');
await browser.close();
console.log(report.join('\n'));
