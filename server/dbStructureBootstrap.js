// Idempotent database structure sync. Runs on every boot but only acts when the
// live structure differs from what the app expects, so it is safe to leave in place.
// The database is accessed locally on the server — nothing is exposed.
//
// It currently ensures:
//   1. users.employee_id exists as varchar(50) with the UNIQUE key `uq_users_employee_id`
//      (the unique key backs the sequential / custom Employee-ID feature — without it,
//       duplicate IDs could slip past the application-level checks).
//   2. The attendance audit columns (adjusted_by / adjusted_at / adjustment_note) are
//      removed, so an admin's punch-in time edits leave no trace anywhere, including the DB.
//   3. The unused daily_punch_in_photos table is dropped. Punch-in photos are files named
//      punch_<userId>_<date>.jpg and are found from the employee and date alone.
import pool from './config/db.js';

const DB = process.env.DB_NAME || 'employee_portal_db';

async function columnExists(table, column) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [DB, table, column]
  );
  return rows.length > 0;
}

async function indexExists(table, indexName) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [DB, table, indexName]
  );
  return rows.length > 0;
}

export async function runDbStructureBootstrap() {
  try {
    // 1a. Ensure the employee_id column exists.
    if (!(await columnExists('users', 'employee_id'))) {
      await pool.query(
        "ALTER TABLE `users` ADD COLUMN `employee_id` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL"
      );
      console.log('🛠️  [DB] Added users.employee_id column.');
    }

    // 1b. Ensure the UNIQUE key on employee_id exists (only if the data is already unique).
    if (!(await indexExists('users', 'uq_users_employee_id'))) {
      const [dups] = await pool.query(
        `SELECT employee_id FROM users
          WHERE employee_id IS NOT NULL AND employee_id <> ''
          GROUP BY employee_id HAVING COUNT(*) > 1 LIMIT 1`
      );
      if (dups.length > 0) {
        console.warn('⚠️  [DB] Cannot add unique key — duplicate employee_id values exist:', dups[0].employee_id);
      } else {
        await pool.query('ALTER TABLE `users` ADD UNIQUE KEY `uq_users_employee_id` (`employee_id`)');
        console.log('🛠️  [DB] Added UNIQUE key uq_users_employee_id on users.employee_id.');
      }
    }

    // 2. Drop the attendance audit columns so edits leave no trace in the DB.
    for (const col of ['adjusted_by', 'adjusted_at', 'adjustment_note']) {
      if (await columnExists('attendance', col)) {
        await pool.query(`ALTER TABLE \`attendance\` DROP COLUMN \`${col}\``);
        console.log(`🛠️  [DB] Dropped attendance.${col} column.`);
      }
    }

    // 3. Drop the unused punch-in photo index table (the photo files themselves are kept).
    const [punchTbl] = await pool.query(
      `SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'daily_punch_in_photos' LIMIT 1`,
      [DB]
    );
    if (punchTbl.length > 0) {
      await pool.query('DROP TABLE IF EXISTS `daily_punch_in_photos`');
      console.log('🛠️  [DB] Dropped unused daily_punch_in_photos table.');
    }
  } catch (err) {
    console.error('[DB] structure bootstrap failed:', err.message);
  }
}
