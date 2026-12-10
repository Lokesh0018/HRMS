// Removes every row created by scripts/seed-demo-activity.js, using the ids
// recorded in server/.demo-seed-manifest.json. Nothing else is touched.
// Usage (from server/):  node scripts/remove-demo-seed.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { checkManifestTarget } from './_guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST = path.join(__dirname, '..', '.demo-seed-manifest.json');

if (!fs.existsSync(MANIFEST)) {
  console.log('No demo seed manifest found; nothing to remove.');
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
// Row ids are auto-increment numbers: on another database they would be REAL rows. Refuse foreign manifests.
checkManifestTarget(manifest, 'remove the demo seed');
// Children before parents (shift_assignments reference shifts)
const order = ['daily_punch_in_photos', 'attendance', 'leave_requests', 'attendance_requests',
  'field_visit_requests', 'tasks', 'security_alerts', 'shift_assignments', 'shifts', 'company_holidays'];

const conn = await pool.getConnection();
try {
  await conn.beginTransaction();
  for (const table of order) {
    const ids = manifest[table] || [];
    if (!ids.length) continue;
    const [res] = await conn.query(`DELETE FROM \`${table}\` WHERE id IN (?)`, [ids]);
    console.log(`  ${table}: removed ${res.affectedRows}`);
  }
  await conn.commit();
  fs.unlinkSync(MANIFEST);
  console.log('Demo seed removed.');
} catch (err) {
  await conn.rollback();
  console.error('Removal failed, rolled back:', err.code || '', err.message);
  process.exitCode = 1;
} finally {
  conn.release();
  await pool.end();
}
