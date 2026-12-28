#!/usr/bin/env node
'use strict';
/**
 * Erase what was recorded for one site on one day: PRNs, challans, orders,
 * goods receipts, transfers, issues, returns, expenses, RA bills, site stock
 * counts and amendments not yet applied, with the stock entries and approvals
 * they made.
 *
 *   node scripts/siteErase.js --site Molex --date 2026-12-25
 *       lists what would go and asks for a typed word before touching anything
 *   node scripts/siteErase.js --restore <backup file>
 *       puts an erased day back exactly as it was
 *
 * What is taken: a document DATED that day or ENTERED that day (India time),
 * and whatever was made from it later, since it cannot stand without it.
 *
 * What is never taken: the site, its work order, BOQ and team; the opening
 * stock; an amendment already applied to the BOQ; the audit log (one line is
 * added to it). Document numbers are not used again.
 *
 * It stops, changing nothing, when a document also serves another project or a
 * store indent, when a later RA bill stands on one, or when any stock would
 * fall below zero. Everything is saved to a file on this computer first, and
 * the erase is one transaction.
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { pool, one, many, run, tx } = require('../src/config/db');
const env = require('../src/config/env');
const { log } = require('../src/lib/audit');

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const say = (s = '') => process.stdout.write(`${s}\n`);
const stop = (s) => { const e = new Error(s); e.stop = true; throw e; };
const ask = (q) => new Promise((done) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); let said = ''; rl.on('close', () => done(said)); rl.question(q, (a) => { said = a.trim(); rl.close(); }); });

const KINDS = {
  bill: ['RA bills', 'bills', 'bill_date'], rec: ['Reconciliations', 'site_recons', 'created_at'], ind: ['PRNs', 'indents', 'indent_date'],
  cmp: ['Rate comparisons', 'comparisons', 'created_at'], po: ['Purchase orders', 'purchase_orders', 'po_date'], grn: ['Goods receipts', 'goods_receipts', 'receipt_date'],
  dc: ['Challans', 'delivery_challans', 'dc_date'], tr: ['Transfers', 'transfer_requests', 'request_date'], con: ['Issues to work', 'consumptions', 'used_on'],
  ret: ['Returns to the store', 'stock_returns', 'returned_on'], exp: ['Expense claims', 'site_expenses', 'spent_on'], sln: ['Damage and missing notes', 'stock_loss_notes', 'reported_on'],
  aud: ['Stock audits', 'stock_audits', 'counted_on'], amd: ['BOQ amendments', 'boq_amendments', 'created_at'], di: ['Store dispatch instructions', 'dispatch_instructions', 'created_at'],
};

/** Everything that goes, and every reason not to. */
async function collect(conn, site, date) {
  const s = site.id;
  const { mins } = await one(`SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS mins`, [], conn);
  const on = (col) => `DATE(${col} + INTERVAL ${330 - Number(mins)} MINUTE) = '${date}'`;
  const set = Object.fromEntries(Object.keys(KINDS).map((k) => [k, new Set()]));
  const l = (k) => (set[k].size ? [...set[k]] : [0]);
  const add = async (k, sql, params = []) => { const rows = await many(sql, params, conn); let n = 0; for (const r of rows) if (r.id != null && !set[k].has(Number(r.id))) { set[k].add(Number(r.id)); n += 1; } return n; };

  const opening = async (entity) => (await many(`SELECT entity_id AS id FROM audit_log WHERE entity = ? AND action = 'Opening' AND entity_id IS NOT NULL`, [entity], conn)).map((r) => Number(r.id)).concat(0);
  const [openInd, openDc] = [await opening('PRN'), await opening('DC')];

  // dated or entered that day
  await add('ind', `SELECT id FROM indents WHERE site_id = ? AND id NOT IN (?) AND (indent_date = ? OR ${on('created_at')})`, [s, openInd, date]);
  await add('dc', `SELECT id FROM delivery_challans WHERE (from_site_id = ? OR to_site_id = ?) AND id NOT IN (?) AND (dc_date = ? OR ${on('created_at')})`, [s, s, openDc, date]);
  await add('po', `SELECT DISTINCT p.id FROM purchase_orders p LEFT JOIN purchase_order_lines pl ON pl.po_id = p.id LEFT JOIN po_line_indents x ON x.po_line_id = pl.id LEFT JOIN indents i ON i.id = x.indent_id
                    WHERE (p.deliver_to_id = ? OR i.site_id = ?) AND (p.po_date = ? OR ${on('p.created_at')})`, [s, s, date]);
  await add('cmp', `SELECT DISTINCT c.id FROM comparisons c JOIN comparison_indents x ON x.comparison_id = c.id JOIN indents i ON i.id = x.indent_id WHERE i.site_id = ? AND ${on('c.created_at')}`, [s]);
  await add('grn', `SELECT DISTINCT g.id FROM goods_receipts g LEFT JOIN purchase_order_lines pl ON pl.po_id = g.po_id LEFT JOIN po_line_indents x ON x.po_line_id = pl.id LEFT JOIN indents i ON i.id = x.indent_id
                    WHERE (g.received_at = ? OR i.site_id = ?) AND (g.receipt_date = ? OR ${on('g.created_at')})`, [s, s, date]);
  await add('tr', `SELECT id FROM transfer_requests WHERE (from_site_id = ? OR to_site_id = ?) AND (request_date = ? OR ${on('created_at')})`, [s, s, date]);
  await add('di', `SELECT id FROM dispatch_instructions WHERE site_id = ? AND ${on('created_at')}`, [s]);
  await add('con', `SELECT id FROM consumptions WHERE site_id = ? AND (used_on = ? OR ${on('created_at')})`, [s, date]);
  await add('ret', `SELECT id FROM stock_returns WHERE site_id = ? AND (returned_on = ? OR ${on('created_at')})`, [s, date]);
  await add('exp', `SELECT id FROM site_expenses WHERE site_id = ? AND (spent_on = ? OR ${on('created_at')})`, [s, date]);
  await add('bill', `SELECT id FROM bills WHERE site_id = ? AND (bill_date = ? OR ${on('created_at')})`, [s, date]);
  await add('rec', `SELECT id FROM site_recons WHERE site_id = ? AND ${on('created_at')}`, [s]);
  await add('sln', `SELECT id FROM stock_loss_notes WHERE store_id = ? AND (reported_on = ? OR ${on('created_at')})`, [s, date]);
  await add('aud', `SELECT id FROM stock_audits WHERE store_id = ? AND ${on('created_at')}`, [s]);
  await add('amd', `SELECT a.id FROM boq_amendments a JOIN boqs b ON b.id = a.boq_id WHERE b.site_id = ? AND a.applied_at IS NULL AND ${on('a.created_at')}`, [s]);
  const roots = Object.fromEntries(Object.entries(set).map(([k, v]) => [k, new Set(v)]));

  // and what was made from them, however many steps on
  for (let more = 1; more;) {
    more = 0;
    more += await add('cmp', `SELECT comparison_id AS id FROM comparison_indents WHERE indent_id IN (?) UNION SELECT comparison_id FROM purchase_orders WHERE id IN (?)`, [l('ind'), l('po')]);
    more += await add('po', `SELECT pl.po_id AS id FROM po_line_indents x JOIN purchase_order_lines pl ON pl.id = x.po_line_id WHERE x.indent_id IN (?)
                             UNION SELECT po_id FROM purchase_order_indents WHERE indent_id IN (?) UNION SELECT id FROM purchase_orders WHERE comparison_id IN (?)`, [l('ind'), l('ind'), l('cmp')]);
    more += await add('grn', `SELECT id FROM goods_receipts WHERE po_id IN (?)`, [l('po')]);
    more += await add('tr', `SELECT id FROM transfer_requests WHERE indent_id IN (?)`, [l('ind')]);
    more += await add('di', `SELECT id FROM dispatch_instructions WHERE indent_id IN (?) OR po_id IN (?) OR grn_id IN (?)`, [l('ind'), l('po'), l('grn')]);
    more += await add('dc', `SELECT dl.dc_id AS id FROM delivery_challan_lines dl JOIN dc_line_indents x ON x.dc_line_id = dl.id WHERE x.indent_id IN (?)
                             UNION SELECT dl.dc_id FROM delivery_challan_lines dl JOIN dc_line_trs x ON x.dc_line_id = dl.id WHERE x.tr_id IN (?)
                             UNION SELECT dl.dc_id FROM delivery_challan_lines dl JOIN dc_line_instructions x ON x.dc_line_id = dl.id WHERE x.instruction_id IN (?)`, [l('ind'), l('tr'), l('di')]);
    more += await add('sln', `SELECT note_id AS id FROM stock_loss_lines WHERE indent_id IN (?)
                              UNION SELECT sl.note_id FROM stock_loss_lines sl JOIN stock_loss_line_instructions x ON x.line_id = sl.id WHERE x.instruction_id IN (?)`, [l('ind'), l('di')]);
    more += await add('sln', `SELECT loss_note_id AS id FROM stock_audits WHERE id IN (?)`, [l('aud')]);
    more += await add('aud', `SELECT id FROM stock_audits WHERE loss_note_id IN (?)`, [l('sln')]);
    more += await add('rec', `SELECT id FROM site_recons WHERE bill_id IN (?)`, [l('bill')]);
  }

  const moves = (await many(`SELECT id FROM stock_movements WHERE (ref_type = 'GRN' AND ref_id IN (?)) OR (ref_type = 'DC' AND ref_id IN (?)) OR (ref_type = 'DMG' AND ref_id IN (?))
      OR (ref_type = 'CON' AND ref_id IN (?)) OR (ref_type = 'RET' AND ref_id IN (?)) OR (ref_type = 'REC' AND ref_id IN (?))`, [l('grn'), l('dc'), l('sln'), l('con'), l('ret'), l('rec')], conn)).map((r) => Number(r.id));
  const chains = (await many(`SELECT id FROM approval_chains WHERE (doc_type = 'PRN' AND doc_id IN (?)) OR (doc_type = 'PO' AND doc_id IN (?)) OR (doc_type = 'COMPARISON' AND doc_id IN (?))
      OR (doc_type = 'BILL' AND doc_id IN (?)) OR (doc_type = 'AMENDMENT' AND doc_id IN (?))`, [l('ind'), l('po'), l('cmp'), l('bill'), l('amd')], conn)).map((r) => Number(r.id));

  // ------------------------------------------------------------ reasons to stop
  const problems = [];
  const never = async (why, sql, params) => { const rows = await many(sql, params, conn); if (rows.length) problems.push(`${why}: ${rows.map((r) => r.t).join(', ')}`); };
  if ([...set.ind].some((i) => openInd.includes(i)) || [...set.dc].some((i) => openDc.includes(i))) problems.push('the site’s opening stock would go with it');
  await never('also covers another project’s PRN', `
      SELECT DISTINCT CONCAT(p.doc_no, ' with ', i.doc_no) AS t FROM purchase_orders p JOIN purchase_order_lines pl ON pl.po_id = p.id JOIN po_line_indents x ON x.po_line_id = pl.id JOIN indents i ON i.id = x.indent_id WHERE p.id IN (?) AND i.site_id <> ?
      UNION SELECT DISTINCT CONCAT(c.doc_no, ' with ', i.doc_no) FROM comparisons c JOIN comparison_indents x ON x.comparison_id = c.id JOIN indents i ON i.id = x.indent_id WHERE c.id IN (?) AND i.site_id <> ?
      UNION SELECT DISTINCT CONCAT(d.doc_no, ' with ', i.doc_no) FROM delivery_challans d JOIN delivery_challan_lines dl ON dl.dc_id = d.id JOIN dc_line_indents x ON x.dc_line_id = dl.id JOIN indents i ON i.id = x.indent_id WHERE d.id IN (?) AND i.site_id <> ?
      UNION SELECT DISTINCT CONCAT(n.doc_no, ' with ', i.doc_no) FROM stock_loss_notes n JOIN stock_loss_lines sl ON sl.note_id = n.id JOIN indents i ON i.id = sl.indent_id WHERE n.id IN (?) AND i.site_id <> ?
      UNION SELECT DISTINCT CONCAT('a dispatch with ', i.doc_no) FROM dispatch_instructions d JOIN indents i ON i.id = d.indent_id WHERE d.id IN (?) AND i.site_id <> ?`,
  [l('po'), s, l('cmp'), s, l('dc'), s, l('sln'), s, l('di'), s]);
  await never('an order also covers a store indent', `SELECT DISTINCT CONCAT(p.doc_no, ' with ', r.doc_no) AS t FROM purchase_orders p JOIN purchase_order_lines pl ON pl.po_id = p.id JOIN po_line_store_requests x ON x.po_line_id = pl.id
      JOIN store_request_lines rl ON rl.id = x.sr_line_id JOIN store_requests r ON r.id = rl.request_id WHERE p.id IN (?)`, [l('po')]);
  await never('material moved between this project and another', `SELECT CONCAT(d.doc_no, ' ', f.name, ' → ', t.name) AS t FROM delivery_challans d JOIN sites f ON f.id = d.from_site_id JOIN sites t ON t.id = d.to_site_id
      WHERE d.id IN (?) AND f.site_type = 'SITE' AND t.site_type = 'SITE' UNION SELECT CONCAT(d.doc_no, ' to ', t.name) FROM delivery_challans d JOIN sites f ON f.id = d.from_site_id JOIN sites t ON t.id = d.to_site_id
      WHERE d.id IN (?) AND ? NOT IN (d.from_site_id, d.to_site_id)`, [l('dc'), l('dc'), s]);
  await never('a later RA bill stands on one of these', `SELECT DISTINCT b.doc_no AS t FROM bills b JOIN bills x ON x.work_order_id = b.work_order_id AND x.id < b.id WHERE x.id IN (?) AND b.id NOT IN (?)`, [l('bill'), l('bill')]);
  await never('stock would fall below zero', `
      SELECT CONCAT(st.name, ': ', it.name, ' ', ROUND(SUM(IF(m.id IN (?), 0, m.qty)), 3)) AS t FROM stock_movements m JOIN sites st ON st.id = m.site_id JOIN items it ON it.id = m.item_id
       WHERE (m.site_id, m.item_id) IN (SELECT site_id, item_id FROM stock_movements WHERE id IN (?))
       GROUP BY m.site_id, m.item_id, st.name, it.name HAVING SUM(IF(m.id IN (?), 0, m.qty)) < -0.0005 AND SUM(IF(m.id IN (?), 0, m.qty)) < SUM(m.qty) - 0.0005`,
  [moves.concat(0), moves.concat(0), moves.concat(0), moves.concat(0)]);

  // ------------------------------------------------- what else that day touched, and stays
  const stays = [];
  const stay = async (why, sql, params) => { for (const r of await many(sql, params, conn)) stays.push(`${r.t} — ${why}`); };
  await stay('an amendment already applied to the BOQ', `SELECT a.doc_no AS t FROM boq_amendments a JOIN boqs b ON b.id = a.boq_id WHERE b.site_id = ? AND a.applied_at IS NOT NULL AND ${on('a.created_at')}`, [s]);
  await stay('the work order itself', `SELECT COALESCE(client_wo_no, CONCAT('work order ', id)) AS t FROM work_orders WHERE site_id = ? AND ${on('created_at')}`, [s]);
  await stay('the BOQ itself', `SELECT doc_no AS t FROM boqs WHERE site_id = ? AND ${on('created_at')}`, [s]);
  await stay('opening stock', `SELECT CONCAT(ref_no, ', ', COUNT(*), ' lines') AS t FROM stock_movements WHERE site_id = ? AND ref_type = 'OPENING' AND (moved_on = ? OR ${on('created_at')}) GROUP BY ref_no`, [s, date]);
  await stay('an older challan that was signed for that day', `SELECT DISTINCT d.doc_no AS t FROM dc_acknowledgements a JOIN delivery_challans d ON d.id = a.dc_id WHERE (d.to_site_id = ? OR d.from_site_id = ?) AND d.id NOT IN (?) AND (a.ack_date = ? OR ${on('a.created_at')})`, [s, s, l('dc').concat(openDc), date]);
  return { set, roots, moves, chains, problems, stays, l, shift: 330 - Number(mins) };
}

/** Delete what was collected, keeping every row; children before what they stand on. */
async function erase(conn, c) {
  const kept = [];
  const { l } = c;
  const del = async (table, where, ...params) => {
    const rows = await many(`SELECT * FROM ${table} WHERE ${where}`, params, conn);
    if (!rows.length) return;
    kept.push([table, rows]);
    const r = await run(`DELETE FROM ${table} WHERE ${where}`, params, conn);
    if (r.affectedRows !== rows.length) stop(`${table} changed while erasing. Run it again.`);
  };
  const under = (col, table, parent) => `${col} IN (SELECT id FROM ${table} WHERE ${parent} IN (?))`;
  const [ch, sm] = [c.chains.concat(0), c.moves.concat(0)];
  await del('approval_chain_events', 'chain_id IN (?)', ch); await del('approval_chains', 'id IN (?)', ch);
  await del('stock_movements', 'id IN (?)', sm);
  await del('site_recon_events', 'recon_id IN (?)', l('rec')); await del('site_recon_lines', 'recon_id IN (?)', l('rec')); await del('site_recons', 'id IN (?)', l('rec'));
  await del('bill_event_lines', under('event_id', 'bill_events', 'bill_id'), l('bill'));
  for (const t of ['bill_events', 'bill_step_qty', 'bill_lines']) await del(t, 'bill_id IN (?)', l('bill'));
  await del('bills', 'id IN (?)', l('bill'));
  await del('dc_acknowledgement_lines', under('ack_id', 'dc_acknowledgements', 'dc_id'), l('dc')); await del('dc_acknowledgements', 'dc_id IN (?)', l('dc'));
  for (const t of ['dc_line_indents', 'dc_line_instructions', 'dc_line_trs']) await del(t, under('dc_line_id', 'delivery_challan_lines', 'dc_id'), l('dc'));
  await del('delivery_challan_lines', 'dc_id IN (?)', l('dc')); await del('delivery_challans', 'id IN (?)', l('dc'));
  await del('stock_audits', 'id IN (?)', l('aud'));
  for (const t of ['stock_loss_line_instructions', 'stock_loss_photos']) await del(t, under('line_id', 'stock_loss_lines', 'note_id'), l('sln'));
  for (const t of ['stock_loss_lines', 'stock_loss_events']) await del(t, 'note_id IN (?)', l('sln'));
  await del('stock_loss_notes', 'id IN (?)', l('sln'));
  await del('dispatch_instructions', 'id IN (?)', l('di'));
  await del('goods_receipt_lines', 'grn_id IN (?)', l('grn')); await del('goods_receipts', 'id IN (?)', l('grn'));
  await del('po_line_indents', under('po_line_id', 'purchase_order_lines', 'po_id'), l('po'));
  for (const t of ['purchase_order_lines', 'purchase_order_indents', 'po_events']) await del(t, 'po_id IN (?)', l('po'));
  await del('purchase_orders', 'id IN (?)', l('po'));
  await del('comparison_quotes', under('comparison_item_id', 'comparison_items', 'comparison_id'), l('cmp'));
  for (const t of ['comparison_items', 'comparison_suppliers', 'comparison_indents']) await del(t, 'comparison_id IN (?)', l('cmp'));
  await del('comparisons', 'id IN (?)', l('cmp'));
  for (const t of ['tr_events', 'transfer_request_lines']) await del(t, 'tr_id IN (?)', l('tr'));
  await del('transfer_requests', 'id IN (?)', l('tr'));
  for (const t of ['procure_cart_entries', 'sourcing_reviews', 'indent_events', 'indent_lines']) await del(t, 'indent_id IN (?)', l('ind'));
  await del('indents', 'id IN (?)', l('ind'));
  await del('consumption_lines', 'consumption_id IN (?)', l('con')); await del('consumptions', 'id IN (?)', l('con'));
  await del('stock_return_lines', 'return_id IN (?)', l('ret')); await del('stock_returns', 'id IN (?)', l('ret'));
  for (const t of ['site_expense_events', 'site_expense_photos']) await del(t, 'expense_id IN (?)', l('exp'));
  await del('site_expenses', 'id IN (?)', l('exp'));
  await del('boq_amendment_new_items', under('new_line_id', 'boq_amendment_new_lines', 'amendment_id'), l('amd'));
  for (const t of ['boq_amendment_new_lines', 'boq_amendment_lines']) await del(t, 'amendment_id IN (?)', l('amd'));
  await del('boq_amendments', 'id IN (?)', l('amd'));
  return kept;
}

const pack = (rows) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? { $date: v.toISOString() } : Buffer.isBuffer(v) ? { $bin: v.toString('base64') } : v && typeof v === 'object' ? { $json: v } : v])));
const unpack = (v) => (v && typeof v === 'object' ? (v.$date ? new Date(v.$date) : v.$bin != null ? Buffer.from(v.$bin, 'base64') : JSON.stringify(v.$json)) : v);

async function restore(file) {
  const b = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (b.database !== env.db.database) stop(`that file is from ${b.database}, and this is ${env.db.database}.`);
  const n = b.tables.reduce((a, [, r]) => a + r.length, 0);
  say(`${b.site}, ${b.date}: ${n} rows erased on ${b.erasedAt}. This puts them back.`);
  if (await ask('Type RESTORE to go ahead: ') !== 'RESTORE') return say('Nothing was changed.');
  await tx(async (conn) => {
    for (const [table, rows] of b.tables.slice().reverse()) {
      // a column the database works out for itself is not written
      const made = (await many(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND generation_expression <> ''`, [table], conn)).map((x) => x.c);
      for (const r of rows) { const k = Object.keys(r).filter((x) => !made.includes(x)); await run(`INSERT INTO ${table} (${k.map((x) => `\`${x}\``).join(', ')}) VALUES (${k.map(() => '?').join(', ')})`, k.map((x) => unpack(r[x])), conn); }
    }
    await log(conn, { entity: 'SITE', entityId: b.siteId, action: 'Erased day put back', detail: `${b.date}: ${n} rows`, user: null });
  });
  return say(`Done: ${n} rows are back.`);
}

async function main() {
  say(`Database: ${env.db.database} on ${env.db.host}`);
  if (arg('--restore')) return restore(arg('--restore'));
  const name = arg('--site'); const date = arg('--date');
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) stop('Usage: node scripts/siteErase.js --site Molex --date YYYY-MM-DD');
  const sites = await many(`SELECT id, name, code FROM sites WHERE name LIKE ? AND site_type = 'SITE'`, [`%${name}%`]);
  if (sites.length !== 1) stop(sites.length ? `more than one site matches: ${sites.map((x) => x.name).join(', ')}` : `no site is named like "${name}".`);
  const site = sites[0];

  const c = await collect(null, site, date);
  const docs = {};
  say(`\n${site.name} · ${date}\n\nTHIS GOES:`);
  let n = 0;
  for (const [k, [title, table, col]] of Object.entries(KINDS)) {
    if (!c.set[k].size) continue;
    if (k === 'di') { say(`  ${title}: ${c.set[k].size}`); n += c.set[k].size; continue; }
    const rows = await many(`SELECT t.id, t.doc_no, t.${col} AS d, t.status FROM ${table} t WHERE t.id IN (?) ORDER BY t.id`, [c.l(k)]);
    docs[k] = rows.map((r) => r.doc_no); n += rows.length;
    say(`  ${title}: ${rows.length}`);
    for (const r of rows) { const d = r.d instanceof Date ? new Date(r.d.getTime() + c.shift * 6e4).toISOString().slice(0, 10) : r.d; say(`     ${r.doc_no || `#${r.id}`} · ${d} · ${r.status}${c.roots[k].has(Number(r.id)) ? '' : ' · made from one of the above'}`); }
  }
  if (!n) { say('  nothing'); }
  say(`  with ${c.moves.length} stock entries and ${c.chains.length} approvals`);
  const st = await many(`SELECT st.name AS store, it.name AS item, u.code AS uom, ROUND(-SUM(m.qty), 3) AS q FROM stock_movements m JOIN sites st ON st.id = m.site_id JOIN items it ON it.id = m.item_id JOIN uoms u ON u.id = it.uom_id
      WHERE m.id IN (?) GROUP BY m.site_id, m.item_id, st.name, it.name, u.code HAVING ABS(SUM(m.qty)) > 0.0005 ORDER BY st.name, it.name`, [c.moves.concat(0)]);
  if (st.length) { say('\nSTOCK AFTER IT:'); for (const r of st) say(`     ${r.store} · ${r.item} · ${Number(r.q) > 0 ? '+' : ''}${Number(r.q)} ${r.uom}`); }
  if (c.stays.length) { say('\nTHIS STAYS:'); for (const x of c.stays) say(`     ${x}`); }
  if (!n) return say('\nThere is nothing to erase. Nothing was changed.');
  if (c.problems.length) { say('\nIT CANNOT GO YET:'); for (const x of c.problems) say(`     ${x}`); return say('\nNothing was changed.'); }

  if (await ask(`\nCheck the list. Type ERASE to delete all of it, or press Enter to stop: `) !== 'ERASE') return say('Stopped. Nothing was changed.');
  const file = path.resolve(`erased-${site.code}-${date}-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.json`);
  await tx(async (conn) => {
    // looked at again inside the transaction: someone may have worked meanwhile
    const now = await collect(conn, site, date);
    const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    if (now.problems.length || !same(now.moves, c.moves) || Object.keys(KINDS).some((k) => !same([...now.set[k]], [...c.set[k]]))) stop('something changed while you were reading. Run it again.');
    const kept = await erase(conn, now);
    fs.writeFileSync(file, JSON.stringify({ database: env.db.database, siteId: site.id, site: site.name, date, erasedAt: new Date().toISOString(), tables: kept.map(([t, r]) => [t, pack(r)]) }));
    await log(conn, { entity: 'SITE', entityId: site.id, docNo: site.code, action: 'Day erased', detail: `${date}: ${Object.values(docs).flat().filter(Boolean).join(', ')}`, user: null });
  });
  say(`\nDone: ${n} records erased. Everything is saved in ${file}`);
  return say(`To undo: node scripts/siteErase.js --restore ${file}`);
}

if (require.main === module) {
  main().then(() => pool.end()).catch(async (e) => { say(`STOPPED: ${e.message}${e.stop ? '' : ' (nothing was changed)'}`); await pool.end().catch(() => {}); process.exit(1); });
}
module.exports = { collect, erase };
