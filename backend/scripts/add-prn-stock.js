'use strict';
/**
 * Adds opening stock for the 6 items that appear in the demo PRNs,
 * so Procurement's "Pending PRNs" screen shows free stock available.
 *
 * Quantities are generous enough that Procurement can choose to send
 * part from stock and part to buy — the interesting split scenario.
 */
const mysql = require('mysql2/promise');

const ITEMS = [
  // item_id, qty,  rate,  note
  [  530,  80,   950,  '1000W HELOGEN LIGHT'                        ],  // PRN wants 60
  [ 1133,  60,   265,  '110X110X50MM GI FLOOR JUNCTION BOX'         ],  // PRN wants 50
  [ 1079,   6,  4200,  '16A 3PIN PANEL MOUNTING SOCKET (IP-44)'     ],  // PRN wants 4
  [  558, 150,   185,  '18SWG STEEL WIRE'                           ],  // PRNs want 130
  [  745,  10,  3800,  '4-way VTPN DB-MCB INCOMER'                  ],  // PRN wants 8
  [  272, 250,   310,  '600X75X2MM THICK GI LADDER TRAY-WELDED TYPE'],  // PRN wants 200
];

const STORE_ID    = 1;          // Central Store - Hyderabad (GD-0001)
const KEEPER_ID   = 3;          // store@ajpower.test
const MOVED_ON    = '2026-09-01';
const REF_NO      = 'OPENING';

(async () => {
  const conn = await mysql.createConnection({
    host: 'localhost', port: 3306, user: 'root', password: '',
    database: 'ajp_erp',
  });

  let added = 0;
  for (const [item_id, qty, rate, name] of ITEMS) {
    // skip if opening stock already exists for this item in this store
    const [[existing]] = await conn.query(
      `SELECT COUNT(*) AS n FROM stock_movements
       WHERE kind = 'OPENING' AND site_id = ? AND item_id = ?`,
      [STORE_ID, item_id]);
    if (Number(existing.n) > 0) {
      console.log(`  skip  ${name} (already has opening stock)`);
      continue;
    }
    await conn.query(
      `INSERT INTO stock_movements
         (site_id, item_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on, created_by)
       VALUES (?, ?, ?, ?, 'OPENING', 'OPENING', ?, ?, ?, ?)`,
      [STORE_ID, item_id, qty, rate, STORE_ID, REF_NO, MOVED_ON, KEEPER_ID]);
    console.log(`  added ${qty} × ${name} @ ₹${rate}`);
    added++;
  }

  console.log(`\n${added} item(s) stocked in Central Store - Hyderabad.`);
  await conn.end();
})().catch(e => console.error(e.message));
