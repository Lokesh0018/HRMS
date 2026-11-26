import crypto from 'crypto';
import pool from '../config/db.js';
import { sendTelegramSecurityAlert } from './telegramService.js';

/**
 * Generates a cryptographically secure 4-digit numeric override code
 * (Uniformly distributed between 1000 and 9999)
 */
export function generateSecurityOverrideCode() {
  return crypto.randomInt(1000, 10000).toString();
}

/**
 * Default override code expiration duration in minutes
 */
export const OVERRIDE_EXPIRATION_MINUTES = 30;

/**
 * Computes an expiration Date object (30 minutes from now)
 */
export function getOverrideExpirationDate(minutes = OVERRIDE_EXPIRATION_MINUTES) {
  return new Date(Date.now() + minutes * 60 * 1000);
}

/**
 * Creates a security lockout event for a user:
 * 1. Generates a secure single-use override code
 * 2. Locks user account and stores code with expiration in `users` table
 * 3. Invalidates previous active sessions
 * 4. Logs to `lockout_logs`
 * 5. Logs to `security_alerts`
 * 6. Dispatches Telegram security alert safely
 *
 * @returns {Promise<{ overrideCode: string, expiresAt: Date }>}
 */
export async function triggerSecurityLockout({
  userId,
  user,
  eventType,
  reason,
  clientIp = 'Unknown',
  clientDevice = 'unknown-device',
  latitude = null,
  longitude = null
}) {
  // Preserve active Admin/HR-generated code: never overwrite an unexpired override code
  const [existingRows] = await pool.query(
    'SELECT override_code, override_code_expires_at FROM users WHERE id = ?',
    [userId]
  );
  const existing = existingRows[0];
  const nowMs = Date.now();
  const existingCodeExpiresMs = existing?.override_code_expires_at
    ? new Date(existing.override_code_expires_at).getTime() : 0;
  const hasActiveCode = Boolean(existing?.override_code && existingCodeExpiresMs > nowMs);

  let overrideCode;
  let expiresAt;

  if (hasActiveCode) {
    // Active code exists — lock account & invalidate session but DO NOT replace the code
    overrideCode = String(existing.override_code).trim();
    expiresAt = new Date(existing.override_code_expires_at);
    await pool.query(
      `UPDATE users 
       SET status = 'Locked', 
           active_session_token = NULL 
       WHERE id = ?`,
      [userId]
    );
  } else {
    // No active code — generate a fresh one atomically (TOCTOU race protected)
    overrideCode = generateSecurityOverrideCode();
    expiresAt = getOverrideExpirationDate();
    const [updateResult] = await pool.query(
      `UPDATE users 
       SET status = 'Locked', 
           override_code = ?, 
           override_code_expires_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
           active_session_token = NULL 
       WHERE id = ? 
         AND (override_code IS NULL OR override_code_expires_at <= NOW())`,
      [overrideCode, OVERRIDE_EXPIRATION_MINUTES, userId]
    );

    if (updateResult.affectedRows === 0) {
      // An active code was generated concurrently in this exact window. Preserve it!
      await pool.query(
        `UPDATE users 
         SET status = 'Locked', 
             active_session_token = NULL 
         WHERE id = ?`,
        [userId]
      );
      const [freshUser] = await pool.query('SELECT override_code, override_code_expires_at FROM users WHERE id = ?', [userId]);
      overrideCode = String(freshUser[0]?.override_code || overrideCode).trim();
      if (freshUser[0]?.override_code_expires_at) {
        expiresAt = new Date(freshUser[0].override_code_expires_at);
      }
    }
  }

  // 2. Insert into lockout_logs
  try {
    await pool.query(
      `INSERT INTO lockout_logs (user_id, generated_code, reason) VALUES (?, ?, ?)`,
      [userId, overrideCode, reason]
    );
  } catch (logErr) {
    console.warn('⚠️ [LOCKOUT_LOGS INSERT WARNING]:', logErr.message);
  }

  // 3. Insert into security_alerts
  try {
    await pool.query(
      `INSERT INTO security_alerts 
       (user_id, event_type, reason, attempted_ip, attempted_device, attempted_lat, attempted_lng) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, eventType, reason, clientIp, clientDevice, latitude, longitude]
    );
  } catch (alertErr) {
    console.warn('⚠️ [SECURITY_ALERTS INSERT WARNING]:', alertErr.message);
  }

  // 4. Safely dispatch Telegram alert
  try {
    const coordsStr = latitude !== null && longitude !== null 
      ? `[${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}]` 
      : undefined;

    await sendTelegramSecurityAlert({
      employeeName: user?.full_name || 'Staff Member',
      employeeEmail: user?.email || 'N/A',
      employeeId: user?.employee_id || 'Staff',
      employeeRole: user?.role || 'Staff',
      eventType,
      reason,
      overrideCode,
      clientIp,
      clientDevice,
      coords: coordsStr
    });
  } catch (tgErr) {
    console.warn('⚠️ [TELEGRAM NOTIFICATION FAILED SAFELY]:', tgErr.message);
  }

  return { overrideCode, expiresAt };
}
