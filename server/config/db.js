import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envCandidates = [
  path.join(__dirname, '..', '.env'),
  path.join(__dirname, '..', '..', '.env'),
  path.join(process.cwd(), '.env'),
  path.join(process.cwd(), 'server', '.env')
];
for (const p of envCandidates) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    break;
  }
}
dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

if (isProduction && (!process.env.DB_USER || !process.env.DB_NAME)) {
  console.error('❌ FATAL: Database credentials (DB_USER, DB_NAME) missing in production environment!');
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || (isProduction ? 'localhost' : '127.0.0.1'),
  port: parseInt(process.env.DB_PORT || (isProduction ? '3306' : '3307')),
  user: process.env.DB_USER || (isProduction ? '' : 'root'),
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || (isProduction ? '' : 'employee_portal_db'),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  timezone: '+05:30',
  dateStrings: ['DATE'],
  // A JS object bound to a ? placeholder becomes a quoted string instead of `key` = value pairs, so an
  // object smuggled in through JSON/qs (e.g. ?role[role]=1) can't turn a WHERE filter into match-all
  stringifyObjects: true
});

// Explicitly ensure every pooled MySQL connection sets its session timezone to Asia/Kolkata (+05:30)
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+05:30'");
});

// Helper for testing database connection
export async function testConnection() {
  try {
    const connection = await pool.getConnection();
    console.log('✅ Connected to local XAMPP MySQL database:', process.env.DB_NAME || 'employee_portal_db');
    connection.release();
    return true;
  } catch (err) {
    console.error('❌ Database connection error:', err.message);
    console.log('👉 Please make sure XAMPP MySQL service is started and schema.sql has been imported.');
    return false;
  }
}

export default pool;
