// Normalises every table in the configured database to utf8mb4_unicode_ci and sets
// that as the database default. Fixes:
//   "Illegal mix of collations (utf8mb4_unicode_ci,IMPLICIT) and (utf8mb4_0900_ai_ci,IMPLICIT)"
// which happens when tables the app creates at runtime without an explicit COLLATE
// inherit MySQL 8's utf8mb4_0900_ai_ci default and can no longer join on users.id.
// Usage: node scripts/fix-collation.js (from server/)
import pool from '../config/db.js';

const db = process.env.DB_NAME || 'employee_portal_db';
const target = 'utf8mb4_unicode_ci';

try {
  await pool.query(`ALTER DATABASE \`${db}\` DEFAULT CHARSET utf8mb4 COLLATE ${target}`);
  console.log(`✅ Database default collation set to ${target}`);

  const [tables] = await pool.query(
    'SELECT TABLE_NAME n, TABLE_COLLATION c FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_COLLATION <> ?',
    [db, target]
  );
  if (tables.length === 0) console.log('✅ All tables already use', target);
  for (const { n, c } of tables) {
    await pool.query(`ALTER TABLE \`${n}\` CONVERT TO CHARACTER SET utf8mb4 COLLATE ${target}`);
    console.log(`✅ ${n}: ${c} -> ${target}`);
  }

  await pool.query('SELECT u.id FROM users u LEFT JOIN birthday_wishes_log b ON b.user_id = u.id LIMIT 1');
  console.log('✅ users <-> birthday_wishes_log join works');
} catch (err) {
  console.error('❌', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
