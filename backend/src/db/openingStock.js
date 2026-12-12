'use strict';
/**
 * The central store and what it held on the day the system started.
 *
 * Run by setup.js on every start, and does its work once per item: an
 * item the central store already has opening stock for is left alone,
 * one it has none for gets it. So it reaches every database — local,
 * the hosted one — without a separate step, never doubles a shelf, and
 * items added to the list below later are picked up on the next start.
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

  // ── added later: the rest of what a store serving running sites keeps ──
  // protection
  ['MCB-0025', 150, 175],   // 20a sp c curve mcb
  ['MCB-0033', 100, 175],   // 25a sp c curve mcb
  ['MCB-0049', 60, 230],    // 40a sp c curve mcb
  ['MCB-0057', 40, 260],    // 63a sp c curve mcb
  ['MCB-0003', 40, 560],    // 10a dp c curve mcb
  ['MCB-0021', 40, 560],    // 20a dp c curve mcb
  ['MCB-0045', 30, 740],    // 40a dp c curve mcb
  ['MCB-0053', 30, 830],    // 63a dp c curve mcb
  ['MCB-0019', 20, 1400],   // 16a tp c curve mcb
  ['MCB-0043', 20, 1400],   // 32a tp c curve mcb
  ['MCB-0059', 15, 2080],   // 63a tp c curve mcb
  ['MCB-0015', 20, 1925],   // 16a fp c curve mcb
  ['MCB-0031', 20, 1925],   // 25a fp c curve mcb
  ['MCB-0047', 20, 2530],   // 40a fp c curve mcb
  ['MCB-0069', 10, 4200],   // 80a fp c curve mcb
  ['MCB-0001', 8, 5200],    // 100a fp mcb
  ['MCB-0011', 6, 6400],    // 125a fp mcb
  ['RCC-0003', 30, 1550],   // 25a dp 30ma rccb
  ['RCC-0020', 20, 2300],   // 63a dp 30ma rccb
  ['RCC-0007', 15, 3000],   // 25a fp 30ma rccb
  ['RCC-0023', 8, 4000],    // 63a fp 300ma rccb
  ['RCB-0007', 20, 2350],   // 16a dp 30ma rcbo
  ['RCB-0015', 20, 2350],   // 25a dp 30ma rcbo
  ['RCB-0023', 10, 2550],   // 40a dp 30ma rcbo
  ['ISO-0003', 20, 780],    // 40a dp mcb type isolator
  ['ISO-0008', 10, 1650],   // 63a tp mcb type isolator
  ['ISO-0004', 10, 1700],   // 40a fp mcb type isolator
  ['ISO-0007', 10, 2050],   // 63a fp mcb type isolator
  ['ISO-0001', 5, 3200],    // 100a fp mcb type isolator
  ['ISO-0002', 4, 4300],    // 125a fp mcb type isolator
  ['ENC-0004', 40, 120],    // 2p pvc mcb encloser-white
  ['ENC-0008', 30, 180],    // 4p pvc mcb encloser-white
  ['DBM-0028', 10, 5200],   // 6-way vtpn db-mcb incomer
  ['DBM-0004', 8, 8200],    // 12-way vtpn db-mcb incomer
  ['DBM-0047', 200, 40],    // sp mcb link
  ['DBM-0043', 100, 60],    // dp mcb link
  ['DBM-0039', 30, 120],    // db lock
  // wiring devices
  ['SWS-0014', 100, 160],   // 16a switch with indicator -white
  ['SWS-0046', 150, 120],   // 6/10a socket - white
  ['SWS-0026', 150, 60],    // 1m front plate - white
  ['SWS-0035', 150, 75],    // 2m front plate - white
  ['SWS-0005', 40, 310],    // 12m front plate - white
  ['SWS-0020', 30, 420],    // 18m front plate - white
  ['SWS-0001', 300, 38],    // 1-2m metal box
  ['SWS-0007', 40, 130],    // 12m metal box
  ['SWS-0034', 40, 520],    // 2m fan regulator- white
  ['SWS-0009', 60, 230],    // 13a multi pin socket- white
  ['SWS-0049', 100, 45],    // 6a 3 pin plugtop-anchor
  ['SWS-0012', 100, 85],    // 16a 3 pin plugtop-anchor
  ['ISK-0001', 30, 650],    // 16a 3pin industrial socket with plug top(ip-44)
  ['ISK-0009', 20, 950],    // 16a 5pin industrial socket with plug top(ip-44)
  ['ISK-0017', 15, 950],    // 32a 3pin industrial socket with plug top(ip-44)
  ['ISK-0025', 15, 1450],   // 32a 5pin industrial socket with plug top(ip-44)
  // wire and cable (per metre)
  ['FLW-0001', 900, 18],    // 1 sqmm wire black (fr)
  ['FLW-0008', 900, 26],    // 1.5 sqmm wire blue (fr)
  ['FLC-0009', 300, 150],   // 1c x 10 sqmm cu flex. cable(frlsh)-black
  ['FLC-0034', 300, 235],   // 1c x 16 sqmm cu flex. cable(frlsh)-black
  ['FLC-0035', 200, 235],   // 1c x 16 sqmm cu flex. cable(frlsh)-green
  ['FLC-0053', 200, 360],   // 1c x 25 sqmm cu flex. cable(frlsh)-black
  ['FLC-0065', 150, 500],   // 1c x 35 sqmm cu flex. cable(frlsh)-black
  ['FLC-0071', 100, 700],   // 1c x 50 sqmm cu flex. cable(frlsh)-black
  ['FLC-0076', 100, 980],   // 1c x 70 sqmm cu flex. cable(frlsh)-black
  ['FLC-0083', 500, 45],    // 2c x 1 sqmm cu flex. cable(frlsh)- black
  ['FLC-0085', 500, 62],    // 2c x 1.5 sqmm cu flex. cable(frlsh)- black
  ['FLC-0088', 300, 98],    // 2c x 2.5 sqmm cu flex. cable(frlsh)- black
  ['ARM-0002', 300, 42],    // 2c x 1.5 sq mm copper ar cable
  ['ARM-0003', 300, 54],    // 2c x 2.5 sq mm copper ar cable
  ['ARM-0018', 300, 480],   // 3.5c x 95 sq mm aluminium ar cable
  ['ARM-0028', 300, 142],   // 3c x 6 sq mm copper ar cable
  ['ARM-0042', 200, 874],   // 4c x 35 sq mm copper ar cable
  ['ARM-0032', 150, 120],   // 4c x 10 sq mm aluminium ar cable
  ['ARM-0038', 100, 210],   // 4c x 25 sq mm aluminium ar cable
  ['ARM-0040', 100, 638],   // 4c x 25 sq mm copper ar cable
  ['ARM-0010', 100, 558],   // 3.5c x 25 sq mm copper ar cable
  ['ARM-0013', 100, 765],   // 3.5c x 35 sq mm copper ar cable
  // conduit and accessories
  ['CDT-0147', 600, 40],    // 32mm conduit-mms -white
  ['CDT-0200', 200, 82],    // 50mm conduit-mms-white
  ['CDT-0041', 900, 22],    // 20mm conduit-hms -white
  ['CDT-0093', 600, 32],    // 25mm conduit-hms -white
  ['CDT-0049', 300, 95],    // 20mm gi conduit
  ['CDT-0101', 200, 130],   // 25mm gi conduit
  ['CDT-0151', 150, 175],   // 32mm gi conduit
  ['CDT-0130', 200, 16],    // 32mm bend -grey
  ['CDT-0077', 800, 5],     // 25mm base saddle
  ['CDT-0127', 400, 6],     // 32mm base saddle
  ['CDT-0028', 200, 45],    // 20mm bend - gi
  ['CDT-0078', 150, 60],    // 25mm bend - gi
  // lugs and glands
  ['CTM-0070', 500, 4],     // 6sqmm ring type lugs-copper
  ['CTM-0005', 500, 6],     // 10sqmm ring type lugs-copper
  ['CTM-0036', 300, 14],    // 25sqmm ring type lugs-copper
  ['CTM-0049', 200, 19],    // 35sqmm ring type lugs-copper
  ['CTM-0063', 200, 28],    // 50sqmm ring type lugs-copper
  ['CTM-0075', 100, 38],    // 70sqmm ring type lugs-copper
  ['CTM-0079', 100, 52],    // 95sqmm ring type lugs-copper
  ['CTM-0008', 80, 66],     // 120sqmm ring type lugs-copper
  ['CTM-0003', 500, 6],     // 10sqmm pin type lugs-copper
  ['CTM-0035', 200, 6],     // 25sqmm ring type lugs-aluminium
  ['CTM-0023', 150, 35],    // 19mm single ms gland
  ['CTM-0038', 100, 55],    // 28mm single ms gland
  ['CTM-0043', 80, 65],     // 32mm single ms gland
  ['CTM-0052', 60, 85],     // 38mm single ms gland
  ['CTM-0057', 40, 115],    // 45mm single ms gland
  ['CTM-0030', 60, 72],     // 25mm double msgland
  ['CTM-0042', 40, 104],    // 32mm double ms gland
  ['CTM-0009', 200, 14],    // 13.5mm pg gland
  ['CTM-0024', 150, 26],    // 21mm pg gland
  // junction boxes, tray and raceway (tray and raceway per metre)
  ['JBX-0001', 40, 420],    // 110x110x50mm gi floor junction box with cover
  ['JBX-0003', 30, 650],    // 160x160x50mm gi floor junction box with cover
  ['JBX-0005', 20, 850],    // 210x210x50mm gi floor junction box with cover
  ['CTR-0003', 120, 420],   // 100x50x1.6mm thick gi perforated tray
  ['CTR-0018', 120, 520],   // 150x50x1.6mm thick gi perforated tray
  ['CTR-0034', 90, 640],    // 200x50x1.6mm thick gi perforated tray
  ['CTR-0017', 60, 780],    // 150x50x1.6mm thick gi ladder tray-welded type
  ['CTR-0033', 40, 930],    // 200x50x1.6mm thick gi ladder tray-welded type
  ['RWY-0010', 60, 650],    // 100x50x1.6mm thick gi ceiling raceway
  ['RWY-0006', 40, 780],    // 100x40x1.6mm thick gi floor raceway with 2 mm thick cover welded
  // earthing
  ['EAR-0017', 10, 4800],   // 40mm dia-earth electrode
  ['EAR-0034', 6, 8500],    // 80mm dia-earth electrode
  ['EAR-0014', 10, 950],    // 350x150x250mm white earth box
  ['EAR-0036', 200, 6],     // black l-type db insulator
  // lighting
  ['LIT-0007', 120, 420],   // 15w led downlight
  ['LIT-0010', 100, 520],   // 18w led downlight
  ['LIT-0003', 80, 480],    // 12w surface downlight
  ['LIT-0005', 40, 950],    // 15w cylindrical light- white
  ['LIT-0013', 20, 1650],   // 36w cylindrical light
  ['LIT-0009', 40, 950],    // 18w 1 x 1 led
  ['LIT-0011', 40, 1250],   // 2 x 2 grid light fixture
  ['LIT-0015', 100, 390],   // 7w sky cob tilt led
  // consumables
  ['CNS-0204', 200, 22],    // insulation tape - black
  ['CNS-0055', 100, 55],    // 150mm cable tie (black)
  ['CNS-0090', 60, 85],     // 200mm cable tie (black)
  ['CNS-0160', 1000, 2],    // 6mm ancher fastnor
  ['CNS-0200', 20, 950],    // emergency light
  ['CNS-0192', 100, 40],    // celing rose-anchor
  // safety
  ['SAF-0004', 40, 180],    // blue helmet
  ['SAF-0005', 200, 25],    // cotton hand gloves - blue
  ['SAF-0016', 40, 180],    // rubber hand gloves
  ['SAF-0002', 6, 1450],    // 11kv rubber heand gloves
  ['SAF-0024', 20, 950],    // safety shoes no - 08
  ['SAF-0020', 40, 120],    // safety goggles - black
  ['SAF-0013', 40, 180],    // green jacket
  ['SAF-0018', 10, 1800],   // safety belt
  ['SAF-0011', 5, 850],     // first aid box
  ['SAF-0019', 20, 350],    // safety cone
  // tools
  ['TLS-0022', 10, 350],    // 15m measurement tape
  ['TLS-0019', 100, 60],    // 14 cutting wheel
  ['TLS-0007', 40, 60],     // 1/4 drill bit(6mm)
  ['TLS-0015', 20, 180],    // 12mm hammering bit
  ['TLS-0001', 6, 1200],    // 0-10sqmm star cripping tools
  ['TLS-0003', 2, 14500],   // 0-400 sqmm hydraulic cripping tool
];

const { normKey, sortKey } = require('../lib/normKey');

async function openingStock(conn, say = () => {}) {
  const q = async (sql, params = []) => (await conn.query(sql, params))[0];

  // the item master has to be there to put anything on a shelf
  const [items] = await q(`SELECT COUNT(*) AS n FROM items`);
  if (!Number(items.n)) return;

  const [branch] = await q(`SELECT id FROM branches WHERE code = 'HYD'`);
  if (!branch) return;

  // after a clean start (scripts/cleanStart.js) the shelves hold only the
  // real stock that was counted and loaded: the sample list never comes back
  const [clean] = await q(`SELECT id FROM audit_log WHERE entity = 'SYSTEM' AND action = 'Clean start' LIMIT 1`);
  if (clean) return;

  // all or nothing, so a failed start leaves nothing half-shelved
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
    const [keeper] = await q(`SELECT id FROM users WHERE email = 'store@ajpower.test'`);
    const r = await q(
      `INSERT INTO sites (code, name, norm_key, sort_key, site_type, is_central, branch_id,
                          keeper_user_id, location)
       VALUES (?, ?, ?, ?, 'STORE', 1, ?, ?, 'Hyderabad')`,
      [code, name, normKey(name), sortKey(name), branch.id, keeper?.id || null]);
    store = { id: r.insertId, name, code };
  }

  // once per item: what already has its opening stock is left as it is
  const had = new Set((await q(
    `SELECT DISTINCT item_id FROM stock_movements WHERE kind = 'OPENING' AND site_id = ?`,
    [store.id])).map((r) => Number(r.item_id)));

  let lines = 0;
  let value = 0;
  for (const [itemCode, qty, rate] of STOCK) {
    const [it] = await q(`SELECT id FROM items WHERE code = ?`, [itemCode]);
    if (!it || had.has(Number(it.id))) continue;
    await q(
      `INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on)
       VALUES (?, ?, ?, ?, 'OPENING', 'OPENING', ?, ?, ?)`,
      [store.id, it.id, qty, rate, store.id, REF_NO, OPENING_DATE]);
    lines += 1;
    value += qty * rate;
  }
  await conn.commit();
  if (lines) say(`  opening stock: ${lines} items into ${store.name} (${store.code}), ₹${value.toLocaleString('en-IN')}`);
  } catch (e) {
    await conn.rollback();
    throw e;
  }
}

module.exports = { openingStock, STOCK, REF_NO };
