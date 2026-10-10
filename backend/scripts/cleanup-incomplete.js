'use strict';
const mysql = require('mysql2/promise');
(async () => {
  const conn = await mysql.createConnection({ host: 'localhost', port: 3306, user: 'root', password: '' });
  await conn.query('DELETE FROM ajp_erp.boq_lines WHERE boq_id IN (SELECT id FROM ajp_erp.boqs WHERE site_id = 2)');
  await conn.query('DELETE FROM ajp_erp.boq_wo_lines WHERE boq_id IN (SELECT id FROM ajp_erp.boqs WHERE site_id = 2)');
  await conn.query('DELETE FROM ajp_erp.boqs WHERE site_id = 2');
  await conn.query('DELETE FROM ajp_erp.work_order_lines WHERE work_order_id IN (SELECT id FROM ajp_erp.work_orders WHERE site_id = 2)');
  await conn.query('DELETE FROM ajp_erp.work_orders WHERE site_id = 2');
  await conn.query('DELETE FROM ajp_erp.site_team WHERE site_id = 2');
  await conn.query('DELETE FROM ajp_erp.sites WHERE id = 2');
  // reset counters so codes are reused cleanly
  await conn.query(`UPDATE ajp_erp.doc_counters SET last_no = 0 WHERE doc_type IN ('SITE','WO','BOQ')`);
  console.log('cleaned up incomplete site');
  await conn.end();
})().catch(e => console.error(e.message));
