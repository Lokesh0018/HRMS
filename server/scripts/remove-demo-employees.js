// Removes the demo employees created by scripts/seed-demo-employees.js.
// Deleting the users cascades (via foreign keys) to their salary, bank details, leave
// balances/allocations/transactions/requests, attendance, tasks, rewards and payroll rows.
// A payroll run is deleted only if every employee in it was a demo employee.
// Run scripts/remove-demo-seed.js first if you also seeded demo activity.
// Usage (from server/):  node scripts/remove-demo-employees.js
// Only users whose id AND email still match the manifest are deleted. In production, or with an old
// manifest that does not record its database, --confirm=<DB_NAME> is required.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { checkManifestTarget } from './_guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST = path.join(__dirname, '..', '.demo-employees-manifest.json');

if (!fs.existsSync(MANIFEST)) { console.log('No demo employees manifest found; nothing to remove.'); process.exit(0); }
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
checkManifestTarget(manifest, 'remove demo employees');
// A stale/foreign manifest must never delete a real employee who happens to have the same id
const [matching] = await pool.query('SELECT id, email FROM users WHERE id IN (?)', [manifest.users.map((u) => u.id).concat('__none__')]);
const ids = matching
  .filter((r) => manifest.users.some((u) => u.id === r.id && String(u.email || '').toLowerCase() === String(r.email || '').toLowerCase()))
  .map((r) => r.id);
const skipped = manifest.users.length - ids.length;
if (skipped) console.log(`${skipped} manifest user(s) not found or no longer matching (email changed) — left untouched.`);
if (!ids.length) { console.log('No matching demo employees found; nothing to remove.'); await pool.end(); process.exit(0); }

const conn = await pool.getConnection();
try {
  await conn.beginTransaction();
  // Payroll runs that contain only demo employees
  const [runs] = await conn.query(
    `SELECT r.id, r.month FROM payroll_runs r
     WHERE EXISTS (SELECT 1 FROM payroll_items i WHERE i.run_id = r.id)
       AND NOT EXISTS (SELECT 1 FROM payroll_items i WHERE i.run_id = r.id AND i.user_id NOT IN (?))`, [ids]);
  for (const r of runs) {
    await conn.query('DELETE FROM payroll_audit_log WHERE run_id = ?', [r.id]);
    await conn.query('DELETE FROM payroll_runs WHERE id = ?', [r.id]);
    console.log(`  payroll run ${r.month}: removed`);
  }
  await conn.query('DELETE FROM monthly_payslips WHERE user_id IN (?)', [ids]);
  const [res] = await conn.query('DELETE FROM users WHERE id IN (?)', [ids]);
  await conn.commit();
  fs.unlinkSync(MANIFEST);
  console.log(`Removed ${res.affectedRows} demo employees and all their data.`);
} catch (err) {
  await conn.rollback();
  console.error('Removal failed, rolled back:', err.code || '', err.message);
  process.exitCode = 1;
} finally {
  conn.release();
  await pool.end();
}
