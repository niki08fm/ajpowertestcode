#!/usr/bin/env node
'use strict';
/**
 * Correct one item in a central store's opening count — the count the stock
 * sheet loaded (ref OPENING/<store code>). The item's opening lines in that
 * store are taken out and the line given goes in instead, on the count's
 * date: the item, its make, its quantity. Everything that has happened to
 * the item since stays. It stops if a make would be left below zero.
 *
 * The make is added to the item's makes. An item that now holds a real make
 * and no GENERAL anywhere — nor asks for GENERAL on a BOQ or a PRN — stops
 * offering GENERAL, as the stock loader does.
 *
 *   preview (changes nothing):
 *     node scripts/stockLine.js --store hyd --item "300X50X1.6MM THICK GI LADDER TRAY-NUT BOLT TYPE" --make TPS --qty 35
 *   apply:
 *     node scripts/stockLine.js --store hyd --item "…" --make TPS --qty 35 --confirm STOCK-<database>
 *   options: --rate 300 (default: the rate of the line it replaces, else the item's standard rate)
 *            --item may also be the item code (CTR-0071)
 */
const mysql = require('mysql2/promise');
const env = require('../src/config/env');
const { normKey } = require('../src/lib/normKey');

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const say = (s = '') => process.stdout.write(`${s}\n`);
const r3 = (n) => Math.round(n * 1000) / 1000;
const iso = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d).slice(0, 10));
const compact = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const money = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

async function main() {
  const storeArg = arg('--store'); const itemArg = arg('--item'); const makeArg = arg('--make');
  const qty = Number(arg('--qty')); const rateArg = arg('--rate'); const confirm = arg('--confirm');
  if (!storeArg || !itemArg || !makeArg || !(qty >= 0)) {
    say('Usage: node scripts/stockLine.js --store hyd --item "<name or code>" --make TPS --qty 35 [--rate 300] [--confirm STOCK-<database>]');
    process.exit(1);
  }
  const db = await mysql.createConnection({ ...env.db });
  const dbName = env.db.database;
  const q = async (sql, p) => (await db.query(sql, p))[0];
  try {
    // the store: by its name, code or branch
    const stores = await q(`SELECT s.id, s.code, s.name, b.name AS branch FROM sites s LEFT JOIN branches b ON b.id = s.branch_id WHERE s.site_type = 'STORE'`);
    const sk = compact(storeArg);
    const store = stores.find((s) => compact(s.code) === sk) || stores.find((s) => compact(s.name) === sk)
      || stores.filter((s) => compact(s.name).includes(sk) || compact(s.branch).startsWith(sk)).reduce((a, s, _, all) => (all.length === 1 ? s : a), null);
    if (!store) throw new Error(`No single central store matches "${storeArg}". Stores: ${stores.map((s) => s.name).join(', ')}`);
    // the item: by code, else by name the way the master guards duplicates
    const byCode = await q(`SELECT i.id, i.code, i.name, i.std_rate, u.code AS uom FROM items i JOIN uoms u ON u.id = i.uom_id WHERE i.code = ?`, [itemArg.trim()]);
    const byName = byCode.length ? byCode : await q(`SELECT i.id, i.code, i.name, i.std_rate, u.code AS uom FROM items i JOIN uoms u ON u.id = i.uom_id WHERE i.norm_key = ?`, [normKey(itemArg)]);
    if (byName.length !== 1) {
      const words = normKey(itemArg).split(' ').filter((w) => w.length > 1).slice(0, 6);
      const near = words.length ? await q(`SELECT code, name FROM items WHERE ${words.map(() => 'norm_key LIKE ?').join(' AND ')} ORDER BY name LIMIT 10`, words.map((w) => `%${w}%`)) : [];
      throw new Error(`${byName.length ? 'More than one item' : 'No item'} is called "${itemArg}".${near.length ? ` Nearest:\n${near.map((n) => `   ${n.code}  ${n.name}`).join('\n')}\nRun again with --item <code>.` : ''}`);
    }
    const item = byName[0];
    // the make: as written, or one letter off
    const makes = await q('SELECT id, name FROM makes');
    const mk = makes.find((m) => compact(m.name) === compact(makeArg));
    if (!mk) throw new Error(`No make is called "${makeArg}". Add it to the master first, or check the spelling.`);
    const general = makes.find((m) => compact(m.name) === 'general');

    // the count as it stands, and what has moved since
    const counted = await q(
      `SELECT sm.id, sm.make_id, sm.qty, sm.rate, sm.moved_on FROM stock_movements sm
        WHERE sm.site_id = ? AND sm.item_id = ? AND sm.kind = 'OPENING' AND sm.ref_type = 'OPENING' AND sm.ref_no = ?`,
      [store.id, item.id, `OPENING/${store.code}`]);
    const [countDay] = await q(`SELECT MAX(moved_on) AS d FROM stock_movements WHERE site_id = ? AND kind = 'OPENING' AND ref_type = 'OPENING' AND ref_no = ?`, [store.id, `OPENING/${store.code}`]);
    if (!countDay?.d) throw new Error(`${store.name} has no opening count yet. Load the stock sheet first.`);
    const date = iso(countDay.d);
    const ids = new Set(counted.map((c) => Number(c.id)));
    const since = (await q(`SELECT id, make_id, qty FROM stock_movements WHERE site_id = ? AND item_id = ?`, [store.id, item.id])).filter((m) => !ids.has(Number(m.id)));
    const name = new Map(makes.map((m) => [Number(m.id), m.name]));
    const rate = rateArg != null ? Number(rateArg) : Number(counted.find((c) => Number(c.make_id) === Number(mk.id))?.rate ?? counted[0]?.rate ?? item.std_rate ?? 0);
    const bal = (rows) => rows.reduce((m, r) => m.set(Number(r.make_id) || 0, r3((m.get(Number(r.make_id) || 0) || 0) + Number(r.qty))), new Map());
    const before = bal([...counted, ...since]);
    const after = bal([...since, { make_id: mk.id, qty }]);
    const below = [...after].filter(([, v]) => v < -0.0005);

    say(`Database: ${dbName} on ${env.db.host}`);
    say(`${store.name} (${store.code}) · count of ${date}`);
    say(`${item.code}  ${item.name}  (${item.uom})`);
    say('');
    say(`Count now:   ${counted.length ? counted.map((c) => `${name.get(Number(c.make_id)) || 'no make'} ${r3(Number(c.qty))} @ ${money(Number(c.rate))}`).join(' · ') : 'nothing'}`);
    say(`Count after: ${mk.name} ${r3(qty)} @ ${money(rate)}${rate ? '' : '   (no rate: give --rate to value it)'}`);
    say(`Moved since the count: ${since.length ? `${since.length} movement${since.length === 1 ? '' : 's'}, they stay` : 'nothing'}`);
    const fmt = (m) => ([...m].length ? [...m].map(([k, v]) => `${name.get(k) || 'no make'} ${v}`).join(' · ') : 'none');
    say(`On the shelf now:   ${fmt(before)}`);
    say(`On the shelf after: ${fmt(after)}`);
    if (below.length) { say(''); say(`STOPPED: ${below.map(([k, v]) => `${name.get(k) || 'no make'} would be ${v}`).join(', ')}. Nothing was changed.`); process.exitCode = 1; return; }

    const want = `STOCK-${dbName}`;
    if (confirm !== want) { say(''); say('Nothing was changed. This was the preview.'); say(`To apply, run the same line with:  --confirm ${want}`); return; }

    await db.beginTransaction();
    try {
      if (counted.length) await db.query(`DELETE FROM stock_movements WHERE id IN (?)`, [[...ids]]);
      if (qty > 0) {
        await db.query(
          `INSERT INTO stock_movements (site_id, item_id, make_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on)
           VALUES (?, ?, ?, ?, ?, 'OPENING', 'OPENING', ?, ?, ?)`,
          [store.id, item.id, mk.id, qty, rate, store.id, `OPENING/${store.code}`, date]);
      }
      await db.query(`INSERT IGNORE INTO item_makes (item_id, make_id) VALUES (?, ?)`, [item.id, mk.id]);
      // GENERAL goes when the item now has a real make and nothing anywhere holds or asks for GENERAL
      let dropped = false;
      if (general && Number(general.id) !== Number(mk.id)) {
        const [[g]] = await db.query(
          `SELECT (SELECT COALESCE(SUM(qty), 0) FROM stock_movements WHERE item_id = ? AND make_id = ?) AS held,
                  (SELECT COUNT(*) FROM boq_line_makes blm JOIN boq_lines bl ON bl.id = blm.boq_line_id WHERE bl.item_id = ? AND blm.make_id = ?) AS boq,
                  (SELECT COUNT(*) FROM indent_lines WHERE item_id = ? AND make_id = ?) AS prn`,
          [item.id, general.id, item.id, general.id, item.id, general.id]);
        if (Math.abs(Number(g.held)) < 0.0005 && !Number(g.boq) && !Number(g.prn)) {
          const [d] = await db.query(`DELETE FROM item_makes WHERE item_id = ? AND make_id = ?`, [item.id, general.id]);
          dropped = d.affectedRows > 0;
        }
      }
      await db.query(
        `INSERT INTO audit_log (entity, entity_id, doc_no, action, detail, user_id) VALUES ('STORE', ?, ?, 'Opening stock line corrected', ?, NULL)`,
        [store.id, `OPENING/${store.code}`, JSON.stringify({
          item: item.code, before: counted.map((c) => ({ make: name.get(Number(c.make_id)) || null, qty: Number(c.qty), rate: Number(c.rate) })),
          after: { make: mk.name, qty, rate }, date, generalDropped: dropped })]);
      await db.commit();
      say('');
      say(`Done: ${store.name} now counts ${item.code} as ${mk.name} ${r3(qty)} ${item.uom} on ${date}.${dropped ? ' GENERAL is no longer offered for this item.' : ''}`);
    } catch (e) { await db.rollback(); throw e; }
  } finally { await db.end(); }
}

main().catch((e) => { say(`STOPPED, nothing was changed: ${e.message}`); process.exit(1); });
