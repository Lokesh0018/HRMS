// Applies schema.sql to the database configured in .env (same settings as db.js).
// Usage: node scripts/apply-schema.js (from server/)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const sql = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');

const conn = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306'),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  multipleStatements: true
});

try {
  await conn.query(sql);
  const db = process.env.DB_NAME || 'employee_portal_db';
  const [rows] = await conn.query(`SHOW TABLES FROM \`${db}\``);
  console.log(`✅ Schema applied. ${rows.length} tables in ${db}:`);
  rows.forEach(r => console.log('   -', Object.values(r)[0]));
} catch (err) {
  console.error('❌ Failed to apply schema:', err.message);
  process.exitCode = 1;
} finally {
  await conn.end();
}
