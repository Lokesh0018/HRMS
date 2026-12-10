// Applies database/schema.sql to the database named by DB_NAME in server/.env.
//
// Usage (from the server/ folder):
//   node scripts/apply-schema.js           create any missing tables (safe, non-destructive)
//   node scripts/apply-schema.js --fresh --confirm=<DB_NAME>
//                                          DROP the whole database, recreate it, then apply
//
// --fresh permanently deletes every table and row. Take a backup first, e.g.
//   mysqldump -u root -p --databases <DB_NAME> > database/backups/<DB_NAME>-<date>.sql
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { requireConfirm } from './_guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const fresh = process.argv.includes('--fresh');
const dbName = process.env.DB_NAME || 'employee_portal_db';
if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
  console.error(`❌ Refusing to run: DB_NAME "${dbName}" contains unexpected characters.`);
  process.exit(1);
}

// --fresh deletes everything: only with --confirm=<DB_NAME> naming the exact database being dropped
if (fresh) requireConfirm(dbName, 'DROP and recreate the whole database (--fresh)');

const sql = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');

const conn = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  multipleStatements: true
});

try {
  if (fresh) {
    console.log(`⚠️  --fresh: dropping database \`${dbName}\`...`);
    await conn.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
  }
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${dbName}\` DEFAULT CHARSET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  // Keep the default collation consistent so runtime-created tables can join on users.id
  await conn.query(`ALTER DATABASE \`${dbName}\` DEFAULT CHARSET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.query(`USE \`${dbName}\``);
  await conn.query(sql);

  const [rows] = await conn.query(
    `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name`,
    [dbName]
  );
  console.log(`✅ Schema applied to \`${dbName}\` — ${rows.length} tables:`);
  rows.forEach((r) => console.log('   -', r.t));
} catch (err) {
  console.error('❌ Failed to apply schema:', err.message);
  process.exitCode = 1;
} finally {
  await conn.end();
}
