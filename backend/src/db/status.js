'use strict';
/**
 * Which migrations this database has run, and which it has not — read
 * only: nothing is created, changed or applied. Run it before
 * `npm run db:setup` on a database with real data, to see what that would
 * add.
 *
 *   npm run db:status
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../config/env');

(async () => {
  let conn;
  try {
    conn = await mysql.createConnection({
      host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password,
      database: env.db.database,
      ...(env.db.socketPath ? { socketPath: env.db.socketPath } : {}),
      ...(env.db.ssl ? { ssl: env.db.ssl } : {}),
    });
  } catch (e) {
    console.error(`\n  Cannot reach ${env.db.database} at ${env.db.host}:${env.db.port} as "${env.db.user}".\n  (${e.message})\n`);
    process.exit(1);
  }
  const all = fs.readdirSync(path.join(__dirname, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  const [has] = await conn.query(`SHOW TABLES LIKE 'schema_migrations'`);
  const done = has.length ? new Set((await conn.query('SELECT filename FROM schema_migrations'))[0].map((r) => r.filename)) : new Set();
  const missing = all.filter((f) => !done.has(f));
  console.log(`\n  ${env.db.database} at ${env.db.host}`);
  console.log(`  ${done.size} of ${all.length} migrations applied`);
  if (missing.length) {
    console.log(`\n  Not applied yet (npm run db:setup would add these, in this order):`);
    for (const f of missing) console.log(`    ${f}`);
  } else console.log('\n  Up to date — nothing to apply.');
  console.log('');
  await conn.end();
})();
