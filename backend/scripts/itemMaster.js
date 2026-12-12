#!/usr/bin/env node
'use strict';
/**
 * The item master, checked — and every item given a make.
 *
 * Preview (changes nothing): writes item-master-review.xlsx with every item
 * (code, name, category, unit, type, GST, its makes) and what looks wrong —
 * makes that are probably the same company spelt twice, items that are
 * probably the same item twice — and prints what the update would do.
 *
 * The update (--confirm GENERAL-<database>), in one transaction:
 *   a make named "-" (or blank) becomes GENERAL — every item, BOQ line and
 *   document that pointed at it now says GENERAL;
 *   every item with no make gets GENERAL as its make.
 * After it, nothing in the system is without a make: an item that comes in
 * no particular make is GENERAL, and a PRN fills that in by itself.
 *
 *   node scripts/itemMaster.js
 *   node scripts/itemMaster.js --confirm GENERAL-<database>
 */
const path = require('path');
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');
const env = require('../src/config/env');

const GENERAL = 'GENERAL';
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const say = (s = '') => process.stdout.write(`${s}\n`);
const compact = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const isNoMake = (name) => !compact(name);
// the same word spoken alike: RAGINIGANDA / RAJNIGANDHA, POWERFLEX / POWER FLEX
const soundKey = (s) => compact(s).replace(/h/g, '').replace(/[jg]/g, 'g').replace(/[aeiou]+/g, '').replace(/(.)\1+/g, '$1');

async function main() {
  const confirm = arg('--confirm');
  const db = await mysql.createConnection({ ...env.db });
  const dbName = env.db.database;
  const q = async (sql, p = []) => (await db.query(sql, p))[0];

  const makes = await q(`SELECT mk.id, mk.name, COUNT(im.item_id) AS items FROM makes mk
                           LEFT JOIN item_makes im ON im.make_id = mk.id GROUP BY mk.id ORDER BY mk.name`);
  const items = await q(
    `SELECT i.id, i.code, i.name, i.sort_key, c.name AS category, u.code AS unit, i.item_type, i.gst_rate, i.std_rate,
            GROUP_CONCAT(CASE WHEN mk.name REGEXP '[[:alnum:]]' THEN mk.name END ORDER BY mk.name SEPARATOR ', ') AS makes,
            SUM(mk.name REGEXP '[[:alnum:]]') AS n_makes,
            (SELECT COUNT(*) FROM stock_movements sm WHERE sm.item_id = i.id) AS movements
       FROM items i
       LEFT JOIN item_categories c ON c.id = i.category_id
       LEFT JOIN uoms u ON u.id = i.uom_id
       LEFT JOIN item_makes im ON im.item_id = i.id
       LEFT JOIN makes mk ON mk.id = im.make_id
      GROUP BY i.id ORDER BY c.name, i.code`);
  const blankMakes = makes.filter((m) => isNoMake(m.name));
  const general = makes.find((m) => m.name.toUpperCase() === GENERAL);
  const noMake = items.filter((i) => !Number(i.n_makes));

  // makes that are probably one company
  const real = makes.filter((m) => !isNoMake(m.name));
  const groups = new Map();
  for (const m of real) {
    const k = soundKey(m.name);
    groups.set(k, [...(groups.get(k) || []), m]);
  }
  const makeDupes = [...groups.values()].filter((g) => g.length > 1);
  // items that are probably one item: same words, any order / spacing
  const byWords = new Map();
  for (const i of items) {
    // whole words, any order, spacing and punctuation aside — 2.5 is not 25
    const k = String(i.name).toLowerCase().replace(/(\d)\.(\d)/g, '$1p$2').split(/[^a-z0-9]+/).filter(Boolean).sort().join('|');
    byWords.set(k, [...(byWords.get(k) || []), i]);
  }
  const itemDupes = [...byWords.values()].filter((g) => g.length > 1);
  const dupOf = new Map();
  for (const g of itemDupes) for (const i of g) dupOf.set(i.id, g.filter((x) => x.id !== i.id).map((x) => x.code).join(', '));
  const makeDupOf = new Map();
  for (const g of makeDupes) for (const m of g) makeDupOf.set(m.id, g.filter((x) => x.id !== m.id).map((x) => x.name).join(', '));

  // the review workbook
  const wb = XLSX.utils.book_new();
  const byN = (n) => items.filter((i) => (n === 2 ? Number(i.n_makes) >= 2 : Number(i.n_makes || 0) === n)).length;
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Item master review', `${dbName} on ${env.db.host}`, new Date().toISOString().slice(0, 10)],
    [],
    ['Items', items.length],
    ['  with no make (get GENERAL)', byN(0)],
    ['  with one make', byN(1)],
    ['  with two or more makes (a PRN asks which)', byN(2)],
    ['Makes in the list', real.length],
    ['Makes named "-" or blank (become GENERAL)', blankMakes.length],
    ['Makes that look like one company spelt twice', makeDupes.length ? makeDupes.map((g) => g.map((m) => m.name).join(' / ')).join(' · ') : 'none'],
    ['Items that look like the same item twice', itemDupes.length],
  ]), 'Summary');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Item code', 'Item', 'Category', 'Unit', 'Type', 'GST %', 'Std rate', 'Makes now', 'No. of makes', 'After the update', 'Has stock', 'Looks like the same item as'],
    ...items.map((i) => [i.code, i.name, i.category, i.unit, i.item_type, Number(i.gst_rate), Number(i.std_rate || 0),
      i.makes || '', Number(i.n_makes || 0), Number(i.n_makes) ? i.makes : GENERAL, Number(i.movements) ? 'yes' : '', dupOf.get(i.id) || '']),
  ]), 'Items');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Make', 'Items with this make', 'Looks like the same company as'],
    ...makes.map((m) => [m.name, Number(m.items), isNoMake(m.name) ? `becomes ${GENERAL}` : makeDupOf.get(m.id) || '']),
  ]), 'Makes');
  const out = path.resolve('item-master-review.xlsx');
  XLSX.writeFile(wb, out);

  say(`Database: ${dbName} on ${env.db.host}`);
  say(`Items ${items.length}: no make ${byN(0)} · one make ${byN(1)} · two or more ${byN(2)}`);
  say(`Makes ${real.length}${blankMakes.length ? `, plus ${blankMakes.length} named "${blankMakes.map((m) => m.name).join('", "')}"` : ''}`);
  if (makeDupes.length) say(`Makes that look like one company: ${makeDupes.map((g) => g.map((m) => m.name).join(' / ')).join(' · ')}`);
  say(`Items that look like the same item twice: ${itemDupes.length}`);
  say(`The review is in ${out}`);
  say('');
  say('THE UPDATE');
  if (blankMakes.length) say(`  the make${blankMakes.length > 1 ? 's' : ''} "${blankMakes.map((m) => m.name).join('", "')}" become${blankMakes.length > 1 ? '' : 's'} ${GENERAL} (${blankMakes.reduce((s, m) => s + Number(m.items), 0)} items point at it)`);
  else if (!general) say(`  a make ${GENERAL} is added`);
  say(`  ${noMake.length} items with no make get ${GENERAL}`);
  say('');

  const word = `GENERAL-${dbName}`;
  if (confirm !== word) {
    say('Nothing was changed. This was the preview.');
    say(`To update, run exactly:\n  node scripts/itemMaster.js --confirm ${word}`);
    await db.end(); return;
  }

  await db.beginTransaction();
  try {
    let gid = general?.id;
    // every table that names a make
    const refs = await q(`SELECT table_name AS t FROM information_schema.columns
                           WHERE table_schema = ? AND column_name = 'make_id'
                             AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE')`,
    [dbName, dbName]);
    for (const m of blankMakes) {
      if (!gid) {
        await db.query(`UPDATE makes SET name = ? WHERE id = ?`, [GENERAL, m.id]);
        gid = m.id;
        continue;
      }
      // GENERAL is there already: what pointed at "-" points at GENERAL
      for (const { t, TABLE_NAME } of refs) {
        const table = t || TABLE_NAME;
        if (table === 'item_makes' || table === 'boq_line_makes' || table === 'supplier_makes') {
          const key = table === 'item_makes' ? 'item_id' : table === 'boq_line_makes' ? 'boq_line_id' : 'supplier_id';
          const extra = table === 'boq_line_makes' ? ', pref' : '';
          await db.query(`INSERT IGNORE INTO \`${table}\` (${key}, make_id${extra}) SELECT ${key}, ?${extra} FROM \`${table}\` WHERE make_id = ?`, [gid, m.id]);
          await db.query(`DELETE FROM \`${table}\` WHERE make_id = ?`, [m.id]);
        } else {
          await db.query(`UPDATE \`${table}\` SET make_id = ? WHERE make_id = ?`, [gid, m.id]);
        }
      }
      await db.query(`DELETE FROM makes WHERE id = ?`, [m.id]);
    }
    if (!gid) {
      const [r] = await db.query(`INSERT INTO makes (name) VALUES (?)`, [GENERAL]);
      gid = r.insertId;
    }
    const [r] = await db.query(
      `INSERT IGNORE INTO item_makes (item_id, make_id)
       SELECT i.id, ? FROM items i
        WHERE NOT EXISTS (SELECT 1 FROM item_makes im JOIN makes mk ON mk.id = im.make_id
                           WHERE im.item_id = i.id AND mk.name REGEXP '[[:alnum:]]')`, [gid]);
    await db.query(
      `INSERT INTO audit_log (entity, entity_id, doc_no, action, detail, user_id) VALUES ('SYSTEM', 0, NULL, 'General make', ?, NULL)`,
      [`${r.affectedRows} items with no make given ${GENERAL}${blankMakes.length ? `; "${blankMakes.map((m) => m.name).join('", "')}" is now ${GENERAL}` : ''}`]);
    await db.commit();
    say(`Done: ${r.affectedRows} items now have the make ${GENERAL}${blankMakes.length ? `, and "-" is ${GENERAL}` : ''}. Every item has a make.`);
  } catch (e) {
    await db.rollback();
    say(`STOPPED, nothing was changed: ${e.message}`);
    process.exit(1);
  }
  await db.end();
}

main().catch((e) => { say(`Failed: ${e.message}`); process.exit(1); });
