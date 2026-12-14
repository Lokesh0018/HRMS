// =========================================================================
// Append-only audit trail for destructive / sensitive Admin & HR actions
// (permanent deletes, terminations, role / salary / bank / email changes,
// payroll regeneration, override-code issuance, ...).
//
// - The app only ever INSERTs into admin_audit_log; no route updates or deletes rows.
// - No foreign keys on purpose: deleting a user must never cascade into (or null out)
//   the record of who deleted whom.
// - logAdminAction() NEVER throws: auditing must not break the action it records.
// - Never pass secrets: keys that look like passwords / tokens / codes / OTPs are
//   redacted defensively anyway.
// =========================================================================
import pool from '../config/db.js';

let tableReady = null;

/**
 * The built-in System Administrator account is exempt from every activity / audit / security log.
 * Other Admin accounts are still recorded. Matched by role + name ("System Administrator").
 */
export const SYSTEM_ADMIN_NAME = 'system administrator';
export const isSystemAdministrator = (user) =>
  Boolean(user) && user.role === 'Admin' && String(user.full_name || '').trim().toLowerCase() === SYSTEM_ADMIN_NAME;

export function ensureAdminAuditTable() {
  if (!tableReady) {
    tableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS admin_audit_log (
        id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        actor_id    VARCHAR(36)  COLLATE utf8mb4_unicode_ci DEFAULT NULL,
        actor_role  VARCHAR(30)  COLLATE utf8mb4_unicode_ci DEFAULT NULL,
        action      VARCHAR(60)  COLLATE utf8mb4_unicode_ci NOT NULL,
        target_type VARCHAR(40)  COLLATE utf8mb4_unicode_ci DEFAULT NULL,
        target_id   VARCHAR(64)  COLLATE utf8mb4_unicode_ci DEFAULT NULL,
        details     TEXT         COLLATE utf8mb4_unicode_ci,
        ip          VARCHAR(64)  COLLATE utf8mb4_unicode_ci DEFAULT NULL,
        created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_admin_audit_target (target_type, target_id),
        KEY idx_admin_audit_actor (actor_id, created_at),
        KEY idx_admin_audit_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
      .catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

const SECRET_KEY_RE = /pass(word)?|secret|token|otp|code|hash|cookie|session|fingerprint/i;
const MAX_DETAILS = 8000;

function redact(value, depth = 0) {
  if (value == null || depth > 5) return value;
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    if (value instanceof Date) return value.toISOString();
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY_RE.test(k) ? '[redacted]' : redact(v, depth + 1);
    return out;
  }
  if (typeof value === 'string') return value.slice(0, 1000);
  return value;
}

function serialize(details) {
  if (details == null) return null;
  try {
    const s = JSON.stringify(redact(details));
    return s.length > MAX_DETAILS ? `${s.slice(0, MAX_DETAILS)}…[truncated]` : s;
  } catch {
    return null;
  }
}

/** Mask all but the last 4 characters (bank account numbers etc.). */
export function maskTail(v, keep = 4) {
  if (v == null || v === '') return v ?? null;
  const s = String(v);
  return s.length <= keep ? '*'.repeat(s.length) : `${'*'.repeat(Math.min(8, s.length - keep))}${s.slice(-keep)}`;
}

/**
 * Record an Admin/HR action. Never throws (failures are logged to the console only).
 * @param {import('express').Request|null} req  request of the acting user (req.user), or null for system actions
 */
export async function logAdminAction(req, action, targetType = null, targetId = null, details = null) {
  try {
    const user = req?.user || {};
    // Actions by the System Administrator account are not recorded
    if (isSystemAdministrator(user)) return;
    await ensureAdminAuditTable();
    const ip = req ? String(req.ip || req.socket?.remoteAddress || '').slice(0, 64) || null : null;
    await pool.query(
      `INSERT INTO admin_audit_log (actor_id, actor_role, action, target_type, target_id, details, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        user.id ? String(user.id).slice(0, 36) : null,
        user.role ? String(user.role).slice(0, 30) : null,
        String(action).slice(0, 60),
        targetType == null ? null : String(targetType).slice(0, 40),
        targetId == null ? null : String(targetId).slice(0, 64),
        serialize(details),
        ip
      ]
    );
  } catch (err) {
    console.error(`[AUDIT] could not record ${action} on ${targetType}:${targetId}:`, err.message);
  }
}
