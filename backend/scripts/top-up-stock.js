'use strict';
/**
 * Tops up central store stock for all PRN items so the procurement
 * screen shows healthy available quantities alongside the demand.
 * Safe to re-run — adds on top of what is already there.
 */
const mysql = require('mysql2/promise');

// item_id, extra_qty, rate, name
const TOP_UPS = [
  [ 530,  120,   950, '1000W HELOGEN LIGHT'                          ],
  [1133,  100,   265, '110X110X50MM GI FLOOR JUNCTION BOX WITH COVER'],
  [1079,   20,  4200, '16A 3PIN PANEL MOUNTING SOCKET (IP-44)'       ],
  [ 558,  200,   185, '18SWG STEEL WIRE'                             ],
  [ 745,   25,  3800, '4-way VTPN DB-MCB INCOMER'                    ],
  [ 272,  300,   310, '600X75X2MM THICK GI LADDER TRAY-WELDED TYPE'  ],
];

const STORE_ID  = 1;
const KEEPER_ID = 3;
const MOVED_ON  = '2026-09-15';
const REF_NO    = 'STOCK/2026/001';

(async () => {
  const conn = await mysql.createConnection({
    host: 'localhost', port: 3306, user: 'root', password: '',
    database: 'ajp_erp',
  });

  for (const [item_id, qty, rate, name] of TOP_UPS) {
    await conn.query(
      `INSERT INTO stock_movements
         (site_id, item_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on, created_by)
       VALUES (?, ?, ?, ?, 'OPENING', 'OPENING', ?, ?, ?, ?)`,
      [STORE_ID, item_id, qty, rate, STORE_ID, REF_NO, MOVED_ON, KEEPER_ID]);
    console.log(`  +${qty}  ${name}`);
  }

  // verify final balances
  const [rows] = await conn.query(
    `SELECT item_name, item_code, uom, qty AS total_stock
     FROM v_stock_balance WHERE site_id = 1 AND item_id IN (?)
     ORDER BY item_name`, [[530, 1133, 1079, 558, 745, 272]]);
  console.log('\nFinal stock levels:');
  console.table(rows);

  await conn.end();
})().catch(e => console.error(e.message));
