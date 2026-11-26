// Admin/HR corrections to a recorded check-in (punch-in time and/or status)
// ------------------------------------------------------------------
// attendance.status_override = 1  -> status was set by Admin/HR and wins over shift rules
// attendance.status_override = 0  -> status follows the shift classification (default)
// adjusted_by / adjusted_at / adjustment_note keep an audit trail of the last correction.
// ------------------------------------------------------------------
import pool from '../config/db.js';

let columnsReady = null;

export function ensureAttendanceAdjustColumns() {
  if (!columnsReady) {
    columnsReady = (async () => {
      const [cols] = await pool.query('SHOW COLUMNS FROM attendance');
      const have = new Set(cols.map((c) => c.Field));
      const add = [];
      if (!have.has('status_override')) add.push('ADD COLUMN status_override TINYINT(1) NOT NULL DEFAULT 0');
      if (!have.has('adjusted_by')) add.push('ADD COLUMN adjusted_by VARCHAR(36) DEFAULT NULL');
      if (!have.has('adjusted_at')) add.push('ADD COLUMN adjusted_at DATETIME DEFAULT NULL');
      if (!have.has('adjustment_note')) add.push('ADD COLUMN adjustment_note VARCHAR(255) DEFAULT NULL');
      if (add.length) await pool.query(`ALTER TABLE attendance ${add.join(', ')}`);
    })().catch((err) => {
      columnsReady = null; // retry next time
      throw err;
    });
  }
  return columnsReady;
}

/**
 * Single source of truth for "is this check-in late?".
 * An Admin/HR override wins; otherwise late if the shift rules say so or the stored status is Late.
 */
export function resolveIsLate(att, classification) {
  if (att && Number(att.status_override) === 1) return att.status === 'Late';
  return Boolean(classification?.isLate) || att?.status === 'Late';
}
