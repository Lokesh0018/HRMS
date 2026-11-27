// Creates (or resets) the first Admin account in the configured database.
// The password is read from the environment and stored only as a bcrypt hash.
//
// Usage (from the server/ folder):
//   ADMIN_PASSWORD='...' node scripts/seed-admin.js
// Optional: ADMIN_EMAIL (default admin@shmtechnologies.com), ADMIN_USERNAME (default admin),
//           ADMIN_NAME (default System Administrator)
//
// PowerShell:  $env:ADMIN_PASSWORD='...'; node scripts/seed-admin.js; Remove-Item Env:ADMIN_PASSWORD
import bcrypt from 'bcryptjs';
import pool from '../config/db.js';

const email = (process.env.ADMIN_EMAIL || 'admin@shmtechnologies.com').trim().toLowerCase();
const username = (process.env.ADMIN_USERNAME || 'admin').trim();
const fullName = (process.env.ADMIN_NAME || 'System Administrator').trim();
const password = process.env.ADMIN_PASSWORD || '';

if (password.length < 8) {
  console.error('❌ Set ADMIN_PASSWORD (8+ characters) in the environment before running this script.');
  process.exit(1);
}

try {
  const passwordHash = await bcrypt.hash(password, 10);
  const [existing] = await pool.query('SELECT id FROM users WHERE email = ? OR username = ?', [email, username]);

  if (existing.length > 0) {
    await pool.query(
      `UPDATE users
          SET email = ?, username = ?, password_hash = ?, role = 'Admin', status = 'Active',
              is_force_password_change = 0, active_session_token = NULL,
              override_code = NULL, override_code_expires_at = NULL
        WHERE id = ?`,
      [email, username, passwordHash, existing[0].id]
    );
    console.log(`✅ Reset existing admin account ${email}.`);
  } else {
    await pool.query(
      `INSERT INTO users
         (id, username, email, password_hash, full_name, role, designation, work_mode, status,
          employee_id, is_force_password_change, documents, joining_date)
       VALUES ('usr_admin_0001', ?, ?, ?, ?, 'Admin', 'Administrator', 'Onsite', 'Active',
               'SHM-ADM-001', 0, JSON_ARRAY(), CURDATE())`,
      [username, email, passwordHash, fullName]
    );
    console.log(`✅ Created admin account ${email} (username: ${username}).`);
  }

  const [rows] = await pool.query(
    'SELECT id, username, email, role, status, employee_id FROM users WHERE email = ?',
    [email]
  );
  console.table(rows);
} catch (err) {
  console.error('❌', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
