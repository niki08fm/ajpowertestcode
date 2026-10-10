'use strict';
const mysql = require('mysql2/promise');
(async () => {
  const conn = await mysql.createConnection({ host: 'localhost', port: 3306, user: 'root', password: '' });
  const [rows] = await conn.query(`
    SELECT il.item_id, it.name, it.code, SUM(il.qty) as total_qty
    FROM ajp_erp.indent_lines il
    JOIN ajp_erp.items it ON it.id = il.item_id
    GROUP BY il.item_id, it.name, it.code
    ORDER BY it.name`);
  console.log('\nItems in PRNs:');
  console.table(rows);

  const [store] = await conn.query('SELECT id, code, name FROM ajp_erp.sites WHERE is_central = 1');
  console.log('\nCentral store:', store);

  const [stock] = await conn.query(`
    SELECT sm.item_id, it.name, SUM(CASE WHEN sm.direction='IN' THEN sm.qty ELSE -sm.qty END) as qty
    FROM ajp_erp.stock_movements sm
    JOIN ajp_erp.items it ON it.id = sm.item_id
    WHERE sm.site_id = ?
    GROUP BY sm.item_id, it.name
    HAVING qty > 0`, [store[0]?.id]);
  console.log('\nCurrent stock for PRN items:');
  console.table(stock.filter(s => rows.some(r => r.item_id === s.item_id)));

  await conn.end();
})().catch(e => console.error(e.message));
