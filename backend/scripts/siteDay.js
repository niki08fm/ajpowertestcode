#!/usr/bin/env node
'use strict';
/**
 * Everything recorded for one site on one day. It only reads: nothing is
 * changed, whatever is typed.
 *
 *   node scripts/siteDay.js --site Molex --date 2026-12-25
 *
 * A document is listed when it is DATED that day, or was ENTERED that day
 * (India time) whatever its date. Each one says which, with its status,
 * who raised it, how many lines, and what stands on it, so it can be
 * decided what goes and what stays.
 */
const { pool, one, many } = require('../src/config/db');
const env = require('../src/config/env');

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const say = (s = '') => process.stdout.write(`${s}\n`);
const day = (d) => (d ? (d instanceof Date ? new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10) : String(d).slice(0, 10)) : '—');

(async () => {
  const name = arg('--site'); const date = arg('--date');
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) { say('Usage: node scripts/siteDay.js --site Molex --date YYYY-MM-DD'); process.exit(2); }
  const sites = await many(`SELECT id, name FROM sites WHERE name LIKE ? AND site_type = 'SITE'`, [`%${name}%`]);
  if (sites.length !== 1) { say(sites.length ? `STOP: more than one site matches: ${sites.map((s) => s.name).join(', ')}` : `STOP: no site named like "${name}".`); process.exit(2); }
  const s = sites[0].id;
  say(`Database: ${env.db.database} on ${env.db.host}`);
  say(`${sites[0].name} · everything dated or entered on ${date}. This only reads.\n`);

  // the India day of a timestamp the server wrote, whatever zone the server keeps
  const { mins } = await one(`SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS mins`);
  const on = (col) => `DATE(${col} + INTERVAL ${330 - Number(mins)} MINUTE) = '${date}'`;
  let total = 0;
  const list = async (title, sql, params, line) => {
    const rows = await many(sql, params);
    total += rows.length;
    say(`${title}: ${rows.length || 'none'}`);
    for (const r of rows) say(`   ${r.doc_no || `#${r.id}`} · dated ${day(r.d)}${day(r.d) !== date ? ` (entered on ${date})` : ''} · ${r.status || ''}${r.who ? ` · by ${r.who}` : ''}${line ? ` · ${line(r)}` : ''}`);
  };
  await list('PRNs', `SELECT i.id, i.doc_no, i.indent_date AS d, CONCAT(i.kind, ' ', i.status) AS status, u.name AS who,
      (SELECT COUNT(*) FROM indent_lines l WHERE l.indent_id = i.id) AS n,
      (SELECT GROUP_CONCAT(DISTINCT dc.doc_no) FROM dc_line_indents x JOIN delivery_challan_lines dl ON dl.id = x.dc_line_id JOIN delivery_challans dc ON dc.id = dl.dc_id WHERE x.indent_id = i.id) AS dcs,
      (SELECT GROUP_CONCAT(DISTINCT p.doc_no) FROM purchase_order_indents x JOIN purchase_orders p ON p.id = x.po_id WHERE x.indent_id = i.id) AS pos
    FROM indents i LEFT JOIN users u ON u.id = i.raised_by WHERE i.site_id = ? AND (i.indent_date = ? OR ${on('i.created_at')}) ORDER BY i.id`, [s, date],
  (r) => `${r.n} lines · challans ${r.dcs || 'none'} · orders ${r.pos || 'none'}`);
  await list('Challans to or from the site', `SELECT dc.id, dc.doc_no, dc.dc_date AS d, dc.status, f.name AS f, t.name AS t, u.name AS who,
      (SELECT COUNT(*) FROM delivery_challan_lines l WHERE l.dc_id = dc.id) AS n, (SELECT COALESCE(SUM(l.qty), 0) FROM delivery_challan_lines l WHERE l.dc_id = dc.id) AS q
    FROM delivery_challans dc JOIN sites f ON f.id = dc.from_site_id JOIN sites t ON t.id = dc.to_site_id LEFT JOIN users u ON u.id = dc.created_by
    WHERE (dc.from_site_id = ? OR dc.to_site_id = ?) AND (dc.dc_date = ? OR ${on('dc.created_at')}
       OR EXISTS (SELECT 1 FROM dc_acknowledgements a WHERE a.dc_id = dc.id AND a.ack_date = ?)) ORDER BY dc.id`, [s, s, date, date],
  (r) => `${r.f} → ${r.t} · ${r.n} lines, quantity ${Number(r.q)}`);
  await list('Purchase orders delivering to the site', `SELECT p.id, p.doc_no, p.po_date AS d, p.status, u.name AS who, sp.name AS sup FROM purchase_orders p
      JOIN suppliers sp ON sp.id = p.supplier_id LEFT JOIN users u ON u.id = p.created_by
    WHERE p.deliver_to_id = ? AND (p.po_date = ? OR ${on('p.created_at')}) ORDER BY p.id`, [s, date], (r) => r.sup);
  await list('Goods received at the site', `SELECT g.id, g.doc_no, g.receipt_date AS d, g.status, u.name AS who FROM goods_receipts g LEFT JOIN users u ON u.id = g.received_by
    WHERE g.received_at = ? AND (g.receipt_date = ? OR ${on('g.created_at')}) ORDER BY g.id`, [s, date]);
  await list('Issued to work', `SELECT c.id, c.doc_no, c.used_on AS d, c.status FROM consumptions c WHERE c.site_id = ? AND (c.used_on = ? OR ${on('c.created_at')}) ORDER BY c.id`, [s, date]);
  await list('Returned to the store', `SELECT r.id, r.doc_no, r.returned_on AS d, r.status FROM stock_returns r WHERE r.site_id = ? AND (r.returned_on = ? OR ${on('r.created_at')}) ORDER BY r.id`, [s, date]);
  await list('Site transfers', `SELECT t.id, t.doc_no, t.request_date AS d, t.status FROM transfer_requests t WHERE (t.from_site_id = ? OR t.to_site_id = ?) AND (t.request_date = ? OR ${on('t.created_at')}) ORDER BY t.id`, [s, s, date]);
  await list('Expense claims', `SELECT e.id, e.doc_no, e.spent_on AS d, e.status, e.claimed_amount FROM site_expenses e WHERE e.site_id = ? AND (e.spent_on = ? OR ${on('e.created_at')}) ORDER BY e.id`, [s, date], (r) => `₹${Number(r.claimed_amount)}`);
  await list('RA bills', `SELECT b.id, b.doc_no, b.bill_date AS d, b.status FROM bills b WHERE b.site_id = ? AND (b.bill_date = ? OR ${on('b.created_at')}) ORDER BY b.id`, [s, date]);
  await list('Stock audits', `SELECT r.id, r.doc_no, r.created_at AS d, r.status FROM site_recons r WHERE r.site_id = ? AND ${on('r.created_at')} ORDER BY r.id`, [s]);
  await list('BOQ amendments', `SELECT a.id, a.doc_no, a.created_at AS d, a.status FROM boq_amendments a JOIN boqs b ON b.id = a.boq_id WHERE b.site_id = ? AND ${on('a.created_at')} ORDER BY a.id`, [s]);

  const mv = await many(`SELECT m.kind, COALESCE(m.ref_no, '—') AS ref, m.moved_on, COUNT(*) AS n, SUM(m.qty) AS q, MIN(${on('m.created_at')}) AS entered
    FROM stock_movements m WHERE m.site_id = ? AND (m.moved_on = ? OR ${on('m.created_at')}) GROUP BY m.kind, ref, m.moved_on ORDER BY MIN(m.id)`, [s, date]);
  say(`Site stock changed by: ${mv.length || 'nothing'}`);
  for (const m of mv) say(`   ${m.kind} ${m.ref} · dated ${day(m.moved_on)} · ${m.n} lines, quantity ${Number(m.q)}`);
  say(`\n${total} documents. Nothing was changed.`);
  await pool.end();
})().catch(async (e) => { say(`STOPPED: ${e.message}`); await pool.end().catch(() => {}); process.exit(1); });
