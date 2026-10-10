'use strict';
const mysql = require('mysql2/promise');
(async () => {
  const conn = await mysql.createConnection({ host: 'localhost', port: 3306, user: 'root', password: '', database: 'ajp_erp' });
  const [rows] = await conn.query(`
    SELECT
      it.code, it.name,
      COALESCE(SUM(CASE WHEN sm.kind IN ('OPENING','GRN','DC_IN','RETURN') THEN sm.qty
                        WHEN sm.kind IN ('DC_OUT','ISSUE') THEN -sm.qty ELSE 0 END), 0) AS stock_qty,
      (SELECT SUM(il.qty) FROM indent_lines il JOIN indents i ON i.id = il.indent_id
       WHERE il.item_id = it.id AND i.status = 'APPROVED') AS prn_demand
    FROM items it
    JOIN stock_movements sm ON sm.item_id = it.id AND sm.site_id = 1
    GROUP BY it.id, it.code, it.name
    HAVING prn_demand > 0
    ORDER BY it.name`);
  console.log('\nStock vs PRN demand in Central Store:');
  console.table(rows);
  await conn.end();
})().catch(e => console.error(e.message));
