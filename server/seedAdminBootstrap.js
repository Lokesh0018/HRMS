// One-time admin bootstrap. If a `.admin-seed.json` file is present next to this
// module (shipped only in a specific deploy, never committed), it creates or
// resets that Admin account on startup and then DELETES the file so it can never
// run again. The database is accessed locally on the server — nothing is exposed.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import pool from './config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SEED_FILE = path.join(__dirname, '.admin-seed.json');

export async function runAdminSeedBootstrap() {
  if (!fs.existsSync(SEED_FILE)) return;

  let cfg = null;
  try {
    cfg = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
  } catch {
    try { fs.unlinkSync(SEED_FILE); } catch { /* ignore */ }
    return;
  }

  const email = String(cfg.email || '').trim().toLowerCase();
  const username = String(cfg.username || 'admin').trim();
  const fullName = String(cfg.fullName || 'System Administrator').trim();
  const password = String(cfg.password || '');

  if (!email || password.length < 8) {
    try { fs.unlinkSync(SEED_FILE); } catch { /* ignore */ }
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ? OR username = ?',
      [email, username]
    );

    if (existing.length > 0) {
      await pool.query(
        `UPDATE users
            SET email = ?, username = ?, password_hash = ?, role = 'Admin', status = 'Active',
                is_force_password_change = 0, active_session_token = NULL,
                override_code = NULL, override_code_expires_at = NULL
          WHERE id = ?`,
        [email, username, passwordHash, existing[0].id]
      );
      console.log(`✅ [SEED] Reset existing admin account ${email}.`);
    } else {
      await pool.query(
        `INSERT INTO users
           (id, username, email, password_hash, full_name, role, designation, work_mode, status,
            employee_id, is_force_password_change, documents, joining_date)
         VALUES ('usr_admin_0001', ?, ?, ?, ?, 'Admin', 'Administrator', 'Onsite', 'Active',
                 'SHM-ADM-001', 0, JSON_ARRAY(), CURDATE())`,
        [username, email, passwordHash, fullName]
      );
      console.log(`✅ [SEED] Created admin account ${email} (username: ${username}).`);
    }
  } catch (err) {
    console.error('[SEED] admin bootstrap failed:', err.message);
  } finally {
    // Always remove the one-time seed file so credentials don't linger and it never re-runs.
    try { fs.unlinkSync(SEED_FILE); console.log('[SEED] one-time admin seed file removed.'); } catch { /* ignore */ }
  }
}
