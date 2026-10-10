'use strict';
const mysql = require('mysql2/promise');
(async () => {
  const conn = await mysql.createConnection({ host: 'localhost', port: 3306, user: 'root', password: '', database: 'ajp_erp' });
  const [sites] = await conn.query(`
    SELECT s.id, s.code, s.name, s.site_type,
           uh.email AS head_email, uk.email AS keeper_email
    FROM sites s
    LEFT JOIN users uh ON uh.id = s.head_user_id
    LEFT JOIN users uk ON uk.id = s.keeper_user_id
    ORDER BY s.id`);
  console.table(sites);
  await conn.end();
})().catch(e => console.error(e.message));
