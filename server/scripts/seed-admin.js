// Creates (or updates) the CEO admin account in the configured database.
// Usage: node scripts/seed-admin.js (from server/)
import pool from '../config/db.js';

const admin = {
  id: 'usr_admin_ceo',
  username: 'ceo',
  email: 'ceo@shmtechnologies.com',
  password_hash: '$2a$10$Yk/Ev9hxmtud4g0ydS7D4uUYdJ2YCaSdyGxhZvcIj0CABq8yi8Adi',
  full_name: 'CEO',
  role: 'Admin',
  designation: 'Chief Executive Officer',
  employee_id: 'SHM-ADM-001'
};

try {
  // Fold the schema.sql placeholder admin (admin@…) into the CEO account instead of
  // keeping two Admin rows; it also already holds the SHM-ADM-001 employee_id.
  const [placeholder] = await pool.query(
    "SELECT id FROM users WHERE email = 'admin@shmtechnologies.com' AND id = 'usr_admin_0001'"
  );
  if (placeholder.length > 0) {
    await pool.query(
      `UPDATE users SET username = ?, email = ?, full_name = ?, designation = ? WHERE id = 'usr_admin_0001'`,
      [admin.username, admin.email, admin.full_name, admin.designation]
    );
    console.log('ℹ️  Converted placeholder admin@shmtechnologies.com account into the CEO account.');
  }

  const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [admin.email]);

  if (existing.length > 0) {
    await pool.query(
      `UPDATE users SET password_hash = ?, role = 'Admin', status = 'Active',
         is_force_password_change = 0, active_session_token = NULL,
         override_code = NULL, override_code_expires_at = NULL
       WHERE email = ?`,
      [admin.password_hash, admin.email]
    );
    console.log(`✅ Updated existing account ${admin.email} (id ${existing[0].id}) with the new password hash.`);
  } else {
    await pool.query(
      `INSERT INTO users
         (id, username, email, password_hash, full_name, role, designation, work_mode, status,
          employee_id, is_force_password_change, documents, joining_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Office', 'Active', ?, 0, JSON_ARRAY(), CURDATE())`,
      [admin.id, admin.username, admin.email, admin.password_hash, admin.full_name,
       admin.role, admin.designation, admin.employee_id]
    );
    console.log(`✅ Created admin account ${admin.email} (username: ${admin.username}).`);
  }

  const [rows] = await pool.query(
    'SELECT id, username, email, role, status, employee_id FROM users WHERE email = ?', [admin.email]
  );
  console.table(rows);
} catch (err) {
  console.error('❌', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
