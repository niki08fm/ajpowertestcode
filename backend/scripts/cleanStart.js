#!/usr/bin/env node
'use strict';
/**
 * Clean start (12 Dec 2026): empty the system except the projects you name.
 *
 * KEPT
 *   every master: users and their logins, items, makes, units, categories,
 *   clients, suppliers, branches, expense categories, the central stores
 *   the projects named by their BOQ number: the site, its team, its work
 *   order (and the work order draft), its BOQ with every line and make,
 *   and any amendment or approval trail of that BOQ
 *   the BOQ, WO and WAM number counters (so no BOQ number is used twice)
 *
 * DELETED — everything else
 *   every other project, every PRN, rate comparison, order, goods receipt,
 *   challan, transfer, store request, damage / missing note, stock audit,
 *   issue and return, expense, RA bill and reconciliation; every stock
 *   movement, so every store and site holds nothing; every other number
 *   counter (PRN, PO, DC, … start again at 0001); and the audit log.
 *
 * It refuses to run if the database has a table this script does not know,
 * so a table added later is never wiped, or kept, by accident.
 *
 * HOW TO RUN, on the live database (Railway → ajpower-api → Shell):
 *   0. Back up first: in Aiven, check the latest backup, or fork the service.
 *   1. See what it will do — changes nothing:
 *        node scripts/cleanStart.js --keep BOQ/26-27/0006,BOQ/26-27/0007,BOQ/26-27/0008
 *   2. Read the list. Then run what it prints at the end (the same line with
 *      --confirm and the database's name). One transaction: all or nothing.
 *   3. Load the real opening stock.
 */
const mysql = require('mysql2/promise');
const env = require('../src/config/env');

// ---------------------------------------------------------------- the tables
const MASTERS = ['branches', 'clients', 'expense_categories', 'item_categories', 'item_code_counters', 'item_makes', 'items',
  'makes', 'supplier_makes', 'suppliers', 'uoms', 'users', 'user_sessions', 'schema_migrations'];
// kept for the named projects (and the stores), deleted for the rest
const PER_PROJECT = ['sites', 'site_team', 'work_orders', 'work_order_lines', 'work_order_drafts', 'boqs', 'boq_lines', 'boq_wo_lines',
  'boq_line_makes', 'boq_amendments', 'boq_amendment_lines', 'boq_amendment_new_lines', 'boq_amendment_new_items',
  'approval_chains', 'approval_chain_events', 'doc_counters'];
// emptied
const EVERYTHING_ELSE = ['audit_log', 'bill_event_lines', 'bill_events', 'bill_lines', 'bill_step_qty', 'bills',
  'comparison_indents', 'comparison_items', 'comparison_quotes', 'comparison_suppliers', 'comparisons',
  'consumption_lines', 'consumptions', 'dc_acknowledgement_lines', 'dc_acknowledgements', 'dc_line_indents', 'dc_line_instructions',
  'dc_line_trs', 'delivery_challan_lines', 'delivery_challans', 'dispatch_instructions', 'goods_receipt_lines', 'goods_receipts',
  'indent_events', 'indent_lines', 'indents', 'po_events', 'po_line_indents', 'po_line_store_requests', 'procure_cart_entries',
  'purchase_order_indents', 'purchase_order_lines', 'purchase_orders', 'site_expense_events', 'site_expense_photos', 'site_expenses',
  'site_recon_events', 'site_recon_lines', 'site_recons', 'sourcing_reviews', 'stock_audits', 'stock_loss_events',
  'stock_loss_line_instructions', 'stock_loss_lines', 'stock_loss_notes', 'stock_loss_photos', 'stock_movements',
  'stock_return_lines', 'stock_returns', 'store_request_cart', 'store_request_lines', 'store_requests',
  'tr_events', 'transfer_request_lines', 'transfer_requests'];
// number series the kept documents carry: never restarted, so no number is used twice
const KEPT_SERIES = ['BOQ', 'WO', 'WAM'];

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const say = (s = '') => process.stdout.write(`${s}\n`);
const pad = (s, n) => String(s).padEnd(n);

async function main() {
  const keepArg = arg('--keep');
  const confirm = arg('--confirm');
  const db = await mysql.createConnection({ ...env.db, multipleStatements: false });
  const dbName = env.db.database;
  const q = async (sql, p = []) => (await db.query(sql, p))[0];

  // every table must be one this script knows
  const tables = (await q(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE'`, [dbName])).map((r) => r.t || r.TABLE_NAME);
  const known = new Set([...MASTERS, ...PER_PROJECT, ...EVERYTHING_ELSE]);
  const unknown = tables.filter((t) => !known.has(t));
  if (unknown.length) {
    say(`STOP: this database has tables the script does not know: ${unknown.join(', ')}`);
    say('Nothing was changed. Add them to scripts/cleanStart.js (kept or emptied) first.');
    process.exit(2);
  }
  const has = new Set(tables);

  // the projects
  const sites = await q(`SELECT s.id, s.code, s.name, s.site_type, s.status, b.name AS branch,
                                (SELECT GROUP_CONCAT(CONCAT(x.doc_no, ' ', x.status) SEPARATOR ', ') FROM boqs x WHERE x.site_id = s.id) AS boqs
                           FROM sites s LEFT JOIN branches b ON b.id = s.branch_id ORDER BY s.site_type DESC, s.id`);
  const want = (keepArg || '').split(',').map((s) => s.trim()).filter(Boolean);
  const keptBoqs = want.length ? await q(`SELECT id, doc_no, site_id, status FROM boqs WHERE doc_no IN (?)`, [want]) : [];
  const missing = want.filter((d) => !keptBoqs.some((b) => b.doc_no === d));
  const keepSites = new Set(keptBoqs.map((b) => Number(b.site_id)));

  say(`Database: ${dbName} on ${env.db.host}`);
  say('');
  say('PROJECTS AND STORES');
  for (const s of sites) {
    const fate = s.site_type === 'STORE' ? 'keep (store, emptied)' : keepSites.has(Number(s.id)) ? 'KEEP' : 'delete';
    say(`  ${pad(fate, 22)} #${pad(s.id, 4)} ${pad(s.site_type, 6)} ${pad(s.branch || '', 11)} ${s.name}${s.boqs ? `  [${s.boqs}]` : ''}`);
  }
  say('');
  if (!want.length) {
    say('Name the projects to keep by their BOQ numbers: --keep BOQ/26-27/0006,BOQ/26-27/0007');
    await db.end(); return;
  }
  if (missing.length) {
    say(`STOP: no BOQ numbered ${missing.join(', ')}. Nothing was changed.`);
    process.exit(2);
  }

  // what goes, table by table
  const ids = (a) => (a.length ? a : [0]);
  const kSites = ids([...keepSites]);
  const kWos = ids((await q(`SELECT id FROM work_orders WHERE site_id IN (?)`, [kSites])).map((r) => r.id));
  const kBoqs = ids((await q(`SELECT id FROM boqs WHERE site_id IN (?)`, [kSites])).map((r) => r.id));
  const kBoqLines = ids((await q(`SELECT id FROM boq_lines WHERE boq_id IN (?)`, [kBoqs])).map((r) => r.id));
  const kAms = ids((await q(`SELECT id FROM boq_amendments WHERE boq_id IN (?)`, [kBoqs])).map((r) => r.id));
  const kNewLines = ids((await q(`SELECT id FROM boq_amendment_new_lines WHERE amendment_id IN (?)`, [kAms])).map((r) => r.id));
  const kChains = ids((await q(`SELECT id FROM approval_chains WHERE (doc_type = 'BOQ' AND doc_id IN (?)) OR (doc_type = 'AMENDMENT' AND doc_id IN (?))`, [kBoqs, kAms])).map((r) => r.id));
  const where = {
    sites: [`site_type <> 'STORE' AND id NOT IN (?)`, [kSites]],
    site_team: [`site_id NOT IN (SELECT id FROM sites WHERE site_type = 'STORE') AND site_id NOT IN (?)`, [kSites]],
    work_orders: [`id NOT IN (?)`, [kWos]],
    work_order_lines: [`work_order_id NOT IN (?)`, [kWos]],
    work_order_drafts: [`site_id IS NULL OR site_id NOT IN (?)`, [kSites]],
    boqs: [`id NOT IN (?)`, [kBoqs]],
    boq_lines: [`boq_id NOT IN (?)`, [kBoqs]],
    boq_wo_lines: [`boq_id NOT IN (?)`, [kBoqs]],
    boq_line_makes: [`boq_line_id NOT IN (?)`, [kBoqLines]],
    boq_amendments: [`id NOT IN (?)`, [kAms]],
    boq_amendment_lines: [`amendment_id NOT IN (?)`, [kAms]],
    boq_amendment_new_lines: [`amendment_id NOT IN (?)`, [kAms]],
    boq_amendment_new_items: [`new_line_id NOT IN (?)`, [kNewLines]],
    approval_chains: [`id NOT IN (?)`, [kChains]],
    approval_chain_events: [`chain_id NOT IN (?)`, [kChains]],
    doc_counters: [`doc_type NOT IN (?)`, [KEPT_SERIES]],
  };
  for (const t of EVERYTHING_ELSE) where[t] = ['1 = 1', []];

  say('WHAT GOES');
  let total = 0;
  const plan = [];
  for (const t of [...PER_PROJECT, ...EVERYTHING_ELSE]) {
    if (!has.has(t)) continue;
    const [w, p] = where[t];
    const [{ n }] = await q(`SELECT COUNT(*) AS n FROM \`${t}\` WHERE ${w}`, p);
    const [{ all }] = await q(`SELECT COUNT(*) AS \`all\` FROM \`${t}\``);
    plan.push([t, w, p]);
    total += Number(n);
    if (Number(n) || PER_PROJECT.includes(t)) say(`  ${pad(t, 30)} ${pad(`${n} of ${all}`, 16)}${Number(n) === Number(all) ? 'all' : Number(n) ? '' : 'none'}`);
  }
  say(`  ${pad('TOTAL rows', 30)} ${total}`);
  say('');
  say(`KEEP: ${keptBoqs.map((b) => `${b.doc_no} (${sites.find((s) => Number(s.id) === Number(b.site_id))?.name})`).join(' · ')}`);
  say('KEEP: every master (users, items, makes, units, clients, suppliers, branches, stores) and the BOQ / WO / WAM number counters');
  say('');

  const word = `WIPE-${dbName}`;
  if (confirm !== word) {
    say('Nothing was changed. This was the preview.');
    say('To delete, after a backup, run exactly:');
    say(`  node scripts/cleanStart.js --keep ${want.join(',')} --confirm ${word}`);
    await db.end(); return;
  }

  // the clean start: one transaction, all or nothing
  await db.beginTransaction();
  try {
    await db.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const [t, w, p] of plan) await db.query(`DELETE FROM \`${t}\` WHERE ${w}`, p);
    await db.query('SET FOREIGN_KEY_CHECKS = 1');
    // nothing kept may point at something deleted
    const orphans = await q(
      `SELECT 'site_team' AS t, COUNT(*) AS n FROM site_team st LEFT JOIN sites s ON s.id = st.site_id WHERE s.id IS NULL
        UNION ALL SELECT 'boqs', COUNT(*) FROM boqs b LEFT JOIN work_orders w ON w.id = b.work_order_id WHERE b.work_order_id IS NOT NULL AND w.id IS NULL
        UNION ALL SELECT 'boq_lines', COUNT(*) FROM boq_lines l LEFT JOIN boqs b ON b.id = l.boq_id WHERE b.id IS NULL
        UNION ALL SELECT 'work_order_lines', COUNT(*) FROM work_order_lines l LEFT JOIN work_orders w ON w.id = l.work_order_id WHERE w.id IS NULL
        UNION ALL SELECT 'work_order_lines.amendment', COUNT(*) FROM work_order_lines l LEFT JOIN boq_amendments a ON a.id = l.amendment_id WHERE l.amendment_id IS NOT NULL AND a.id IS NULL`);
    const bad = orphans.filter((o) => Number(o.n));
    if (bad.length) throw new Error(`kept rows would point at deleted ones: ${bad.map((o) => `${o.t} ${o.n}`).join(', ')}`);
    await db.query(
      `INSERT INTO audit_log (entity, entity_id, doc_no, action, detail, user_id) VALUES ('SYSTEM', 0, NULL, 'Clean start', ?, NULL)`,
      [`Everything deleted except ${keptBoqs.map((b) => b.doc_no).join(', ')} and the masters; every store and site holds nothing`]);
    await db.commit();
  } catch (e) {
    await db.rollback();
    say(`STOPPED, nothing was changed: ${e.message}`);
    process.exit(1);
  }
  say(`Done: ${total} rows deleted. Kept ${keptBoqs.map((b) => b.doc_no).join(', ')} and the masters. Every store and site now holds nothing.`);
  say('Next: load the real opening stock.');
  await db.end();
}

main().catch((e) => { say(`Failed: ${e.message}`); process.exit(1); });
