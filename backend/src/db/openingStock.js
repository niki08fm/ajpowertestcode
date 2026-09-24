'use strict';
/**
 * The central store and what it held on the day the system started.
 *
 * Run by setup.js on every start, and does its work once: if any
 * opening stock has ever been recorded, it does nothing. So it reaches
 * every database — local, the hosted one — without a separate step,
 * and never doubles a shelf.
 *
 * Opening stock goes in the same way stock always does: one movement
 * per item into the store (kind OPENING), at the rate it was bought at.
 * From there every screen — stock, valuation, dispatch against a PRN —
 * treats it exactly like material that came in on a GRN.
 *
 * Rates are contractor purchase rates, before GST, for mainstream brands
 * (Havells / Legrand / Anchor for switchgear and wiring devices, Polycab /
 * Finolex for cable) as quoted in India in 2026, a little under MRP as a
 * dealer would sell to a contractor. Quantities are what a central store
 * serving two or three running sites would keep.
 */

const OPENING_DATE = '2026-09-01';
const REF_NO = 'OPENING/26-27';

// item code, quantity, rate (₹, before GST), unit as the master has it
const STOCK = [
  // wiring devices
  ['SWS-0004', 600, 55],    // 10A switch, white
  ['SWS-0003', 400, 62],    // 10A switch, black
  ['SWS-0016', 250, 95],    // 16A switch, white
  ['SWS-0015', 150, 105],   // 16A switch, black
  ['SWS-0048', 250, 185],   // 6/16A socket, white
  ['SWS-0047', 150, 199],   // 6/16A socket, black
  ['SWS-0010', 100, 165],   // 13A socket, white
  ['SWS-0025', 80, 420],    // 1M fan regulator, white
  ['SWS-0037', 200, 95],    // 3M front plate, white
  ['SWS-0038', 150, 110],   // 3M front plate, black
  ['SWS-0041', 150, 120],   // 4M front plate, white
  ['SWS-0050', 120, 165],   // 6M front plate, white
  ['SWS-0054', 100, 210],   // 8M front plate, white
  ['SWS-0039', 300, 48],    // 3M metal box
  ['SWS-0043', 200, 58],    // 4M metal box
  ['SWS-0052', 150, 78],    // 6M metal box
  ['SWS-0056', 100, 95],    // 8M metal box
  // protection
  ['MCB-0007', 200, 175],   // 10A SP C-curve MCB
  ['MCB-0017', 300, 175],   // 16A SP C-curve MCB
  ['MCB-0041', 200, 185],   // 32A SP C-curve MCB
  ['MCB-0013', 80, 560],    // 16A DP C-curve MCB
  ['MCB-0037', 80, 590],    // 32A DP C-curve MCB
  ['MCB-0039', 30, 1950],   // 32A FP C-curve MCB
  ['MCB-0055', 30, 2450],   // 63A FP C-curve MCB
  ['RCC-0011', 40, 1650],   // 40A DP 30mA RCCB
  ['RCC-0015', 20, 3200],   // 40A FP 30mA RCCB
  ['ISO-0006', 30, 980],    // 63A DP isolator
  ['DBM-0021', 10, 4300],   // 4-way VTPN DB
  ['DBM-0034', 15, 6200],   // 8-way VTPN DB
  ['DBM-0046', 300, 18],    // MCB dummy
  // wire and cable (per metre)
  ['FLW-0007', 1800, 26],   // 1.5 sqmm FR wire, black
  ['FLW-0009', 900, 26],    // 1.5 sqmm FR wire, green
  ['FLW-0012', 1800, 40],   // 2.5 sqmm FR wire, black
  ['FLW-0014', 1800, 40],   // 2.5 sqmm FR wire, red
  ['FLW-0013', 900, 40],    // 2.5 sqmm FR wire, green
  ['ARM-0037', 500, 115],   // 4C x 2.5 sqmm Cu armoured
  ['ARM-0049', 300, 210],   // 4C x 6 sqmm Cu armoured
  ['ARM-0035', 300, 420],   // 4C x 16 sqmm Cu armoured
  // conduit and accessories
  ['CDT-0044', 1500, 18],   // 20mm MMS conduit, white (per metre)
  ['CDT-0095', 1200, 26],   // 25mm MMS conduit, white (per metre)
  ['CDT-0032', 600, 7],     // 20mm bend, white
  ['CDT-0083', 400, 10],    // 25mm bend, white
  ['CDT-0001', 1000, 4],    // 20mm base saddle
  // termination
  ['CTM-0018', 300, 9],     // 16 sqmm ring lug, copper
  ['CTM-0032', 150, 45],    // 25mm single MS gland
  // lighting
  ['LIT-0002', 200, 330],   // 12W LED downlight
  ['LIT-0012', 60, 1150],   // 2x2 light fixture
  ['LIT-0014', 20, 1350],   // 40W flood light
];

const { normKey, sortKey } = require('../lib/normKey');

async function openingStock(conn, say = () => {}) {
  const q = async (sql, params = []) => (await conn.query(sql, params))[0];

  // once, and only once
  const [done] = await q(`SELECT COUNT(*) AS n FROM stock_movements WHERE kind = 'OPENING'`);
  if (Number(done.n) > 0) return;

  // the item master has to be there to put anything on a shelf
  const [items] = await q(`SELECT COUNT(*) AS n FROM items`);
  if (!Number(items.n)) return;

  const [branch] = await q(`SELECT id FROM branches WHERE code = 'HYD'`);
  if (!branch) return;

  // all or nothing: half an opening stock would never be completed,
  // because the check above would call it done
  await conn.beginTransaction();
  try {
  // the branch's central store: the one marked central, or a new one
  let [store] = await q(
    `SELECT id, name, code FROM sites
      WHERE branch_id = ? AND site_type = 'STORE' AND is_central = 1 ORDER BY id LIMIT 1`,
    [branch.id]);
  const name = 'Central Store - Hyderabad';
  if (!store) {
    // a store already called this (made by hand, say) becomes the central one
    [store] = await q(`SELECT id, name, code FROM sites WHERE norm_key = ? AND branch_id = ?`,
      [normKey(name), branch.id]);
    if (store) await q(`UPDATE sites SET is_central = 1 WHERE id = ?`, [store.id]);
  }
  if (!store) {
    await q(`INSERT INTO item_code_counters (category_code, last_no) VALUES ('GD', 0)
             ON DUPLICATE KEY UPDATE last_no = last_no`);
    // the counter may lag behind codes already used; never reuse one
    const [used] = await q(
      `SELECT COALESCE(MAX(CAST(SUBSTRING(code, 4) AS UNSIGNED)), 0) AS n
         FROM sites WHERE code REGEXP '^GD-[0-9]+$'`);
    const [ctr] = await q(`SELECT last_no FROM item_code_counters WHERE category_code = 'GD'`);
    const next = Math.max(Number(ctr.last_no), Number(used.n)) + 1;
    await q(`UPDATE item_code_counters SET last_no = ? WHERE category_code = 'GD'`, [next]);
    const code = `GD-${String(next).padStart(4, '0')}`;
    const [keeper] = await q(`SELECT id FROM users WHERE email = 'imran@ajpower.test'`);
    const r = await q(
      `INSERT INTO sites (code, name, norm_key, sort_key, site_type, is_central, branch_id,
                          keeper_user_id, location)
       VALUES (?, ?, ?, ?, 'STORE', 1, ?, ?, 'Hyderabad')`,
      [code, name, normKey(name), sortKey(name), branch.id, keeper?.id || null]);
    store = { id: r.insertId, name, code };
  }

  let lines = 0;
  let value = 0;
  for (const [itemCode, qty, rate] of STOCK) {
    const [it] = await q(`SELECT id FROM items WHERE code = ?`, [itemCode]);
    if (!it) continue;
    await q(
      `INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on)
       VALUES (?, ?, ?, ?, 'OPENING', 'OPENING', ?, ?, ?)`,
      [store.id, it.id, qty, rate, store.id, REF_NO, OPENING_DATE]);
    lines += 1;
    value += qty * rate;
  }
  await conn.commit();
  say(`  opening stock: ${lines} items into ${store.name} (${store.code}), ₹${value.toLocaleString('en-IN')}`);
  } catch (e) {
    await conn.rollback();
    throw e;
  }
}

module.exports = { openingStock, STOCK, REF_NO };
