import pool from '../config/db.js';

/*
 * Security alerts keep ONE row per employee: a new event for someone replaces their previous alert (and
 * re-opens it) instead of adding a row, and `occurrences` counts how many events that row has absorbed.
 *
 * Follow-up events (a failed face check while a lockout / device challenge is still open) refresh the open
 * row without changing its event_type, device or coordinates. Those fields are the challenge's state:
 * hasDeviceMismatchChallenge() matches the DEVICE_MISMATCH device, and the geofence unlock paths read
 * GEO_MISMATCH. Overwriting them would stop the employee from retrying and stop HR from unlocking.
 *
 * "Seen" is per Admin/HR viewer (users.security_alerts_seen_at): the Security badge and the bell count open
 * alerts that changed since that viewer last opened the security log.
 */

const FOLLOW_UP_EVENTS = new Set(['FACE_MISMATCH']);
const UNIQUE_KEY = 'uq_security_alerts_user';

let schemaReady = null;

async function collapseDuplicates() {
  // Latest row per employee survives (ids are monotonic) and inherits the total event count
  await pool.query(`
    UPDATE security_alerts s
    JOIN (SELECT user_id, MAX(id) AS keep_id, COUNT(*) AS n FROM security_alerts GROUP BY user_id) k ON k.keep_id = s.id
    SET s.occurrences = GREATEST(s.occurrences, k.n)
  `);
  const [del] = await pool.query(`
    DELETE s FROM security_alerts s
    JOIN (SELECT user_id, MAX(id) AS keep_id FROM security_alerts GROUP BY user_id) k
      ON k.user_id = s.user_id AND s.id <> k.keep_id
  `);
  return del.affectedRows || 0;
}

export function ensureSecurityAlertSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const [cols] = await pool.query('SHOW COLUMNS FROM security_alerts');
      if (!cols.some((c) => c.Field === 'occurrences')) {
        await pool.query('ALTER TABLE security_alerts ADD COLUMN occurrences INT UNSIGNED NOT NULL DEFAULT 1 AFTER resolved_at');
      }

      const [ucols] = await pool.query("SHOW COLUMNS FROM users LIKE 'security_alerts_seen_at'");
      if (!ucols.length) {
        await pool.query('ALTER TABLE users ADD COLUMN security_alerts_seen_at DATETIME DEFAULT NULL');
      }

      const [idx] = await pool.query('SHOW INDEX FROM security_alerts WHERE Key_name = ?', [UNIQUE_KEY]);
      if (!idx.length) {
        // A login can insert between the cleanup and the ALTER; retry the pair a few times
        let removed = 0;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          removed += await collapseDuplicates();
          try {
            await pool.query(`ALTER TABLE security_alerts ADD UNIQUE KEY ${UNIQUE_KEY} (user_id)`);
            break;
          } catch (err) {
            if (err.code !== 'ER_DUP_ENTRY' || attempt === 3) throw err;
          }
        }
        console.log(`[security] security_alerts now keeps one row per employee (${removed} older rows merged)`);
      }
    })().catch((err) => { schemaReady = null; throw err; });
  }
  return schemaReady;
}

/**
 * Record a security event for an employee, replacing their previous alert.
 * Returns the alert row id.
 */
export async function recordSecurityAlert({
  userId, eventType, reason = null, ip = null, device = null, lat = null, lng = null, resolved = false
}, db = pool) {
  await ensureSecurityAlertSchema();
  const followUp = FOLLOW_UP_EVENTS.has(eventType) ? 1 : 0;
  const isResolved = resolved ? 1 : 0;
  const latVal = lat === undefined || lat === '' ? null : lat;
  const lngVal = lng === undefined || lng === '' ? null : lng;

  // Assignments run left to right and see earlier ones, so every IF() reading the OLD is_resolved comes
  // before is_resolved is overwritten.
  const [result] = await db.query(
    `INSERT INTO security_alerts
       (user_id, event_type, reason, attempted_ip, attempted_device, attempted_lat, attempted_lng,
        is_resolved, resolved_at, occurrences, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, IF(? = 1, NOW(), NULL), 1, NOW())
     ON DUPLICATE KEY UPDATE
       id = LAST_INSERT_ID(id),
       event_type = IF(is_resolved = 0 AND ? = 1, event_type, ?),
       attempted_device = IF(is_resolved = 0 AND ? = 1, attempted_device, ?),
       attempted_lat = IF(is_resolved = 0 AND ? = 1, attempted_lat, ?),
       attempted_lng = IF(is_resolved = 0 AND ? = 1, attempted_lng, ?),
       reason = ?,
       attempted_ip = ?,
       occurrences = occurrences + 1,
       resolved_by = NULL,
       resolved_at = IF(? = 1, NOW(), NULL),
       is_resolved = ?,
       created_at = NOW()`,
    [
      userId, eventType, reason, ip, device, latVal, lngVal, isResolved, isResolved,
      followUp, eventType,
      followUp, device,
      followUp, latVal,
      followUp, lngVal,
      reason,
      ip,
      isResolved,
      isResolved
    ]
  );
  return result.insertId;
}

/** Open alerts (non-terminated employees) that changed since this viewer last opened the security log. */
export async function countUnseenAlerts(viewerId, db = pool) {
  await ensureSecurityAlertSchema();
  const [[row]] = await db.query(
    `SELECT COUNT(*) AS n
       FROM security_alerts s
       JOIN users u ON u.id = s.user_id
      WHERE (s.is_resolved = 0 OR s.is_resolved IS NULL)
        AND u.status <> 'Terminated'
        AND s.created_at > COALESCE((SELECT v.security_alerts_seen_at FROM users v WHERE v.id = ?), '1970-01-01')`,
    [viewerId]
  );
  return Number(row?.n || 0);
}

export async function markAlertsSeen(viewerId, db = pool) {
  await ensureSecurityAlertSchema();
  await db.query('UPDATE users SET security_alerts_seen_at = NOW() WHERE id = ?', [viewerId]);
}
