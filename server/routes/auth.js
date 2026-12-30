import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import pool from '../config/db.js';
import { authenticateToken, getClientIp, isGeoEventType } from '../middleware/auth.js';
import { authRateLimiter, forgotPasswordRateLimiter, passwordResetRateLimiter, unlockOverrideRateLimiter, createRateLimiter } from '../middleware/security.js';
import {
  sendPasswordResetOtpEmail,
  sendDeviceRebindingRequestEmail,
  sendConcurrentLoginChallengeEmail,
  sendGeofenceMismatchChallengeEmail,
  getAdminHrNotificationRecipients
} from '../services/emailService.js';
import { verify1to1, EMBEDDING_DIMENSION, MODEL_NAME, DEFAULT_EUCLIDEAN_THRESHOLD } from '../services/nodeFaceRecognitionService.js';
import { sendTelegramSecurityAlert } from '../services/telegramService.js';
import { recordSecurityAlert, ensureSecurityAlertSchema } from '../services/securityAlertService.js';
import { JWT_SECRET } from '../config/index.js';
import { invalidateOldUserSessions, closeUserSessionsOnLogout, emitToUser, emitToRoles } from '../services/websocketService.js';

import { notifyRoles, firstName } from '../services/pushService.js';
export const SESSION_EXPIRY = '24h';
export const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 86400000ms = 24 hours

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge: SESSION_MAX_AGE_MS
};

export const setSessionCookie = (res, token) => {
  res.cookie('shm_session', token, SESSION_COOKIE_OPTIONS);
  // Companion double-submit CSRF token for browser state changes
  const csrfToken = crypto.randomBytes(24).toString('hex');
  res.cookie('shm_csrf', csrfToken, {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_MS
  });
};

export const clearSessionCookie = (res) => {
  res.clearCookie('shm_session', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/'
  });
  res.clearCookie('shm_csrf', {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/'
  });
};

const router = express.Router();

// Used to spend the same bcrypt time when a login identifier does not exist (anti user-enumeration)
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

// Per-user limit on current-password checks (stops a hijacked session from brute-forcing the password)
const currentPasswordRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => `curpw:${req.user?.id || req.ip}`,
  message: 'Too many password checks. Please try again later.'
});

// ----------------------------------------------------------------
// Lockout override-code brute-force protection (persistent, survives restarts / multiple instances)
//  - users.override_failed_attempts counts wrong guesses for ONE code; users.override_attempts_ref is a keyed
//    hash of the code those attempts were counted against, so any newly written code (from any route) starts at 0
//  - after OVERRIDE_MAX_ATTEMPTS the code is invalidated; only a NEW code (resend / face re-verify / Admin) helps
//  - resends have a cooldown (users.override_code_sent_at) and a cap on fresh codes (users.override_resend_count)
// ----------------------------------------------------------------
const OVERRIDE_MAX_ATTEMPTS = 5;
const OVERRIDE_MAX_RESENDS = 5;
const OVERRIDE_RESEND_COOLDOWN_SECONDS = 30;
// One generic answer for unknown users, Admin/HR targets and accounts with no active challenge (no enumeration)
const NO_CHALLENGE_ERROR = 'No active security challenge was found for this account.';

const overrideAttemptRef = (userId, code) =>
  crypto.createHmac('sha256', JWT_SECRET).update(`override:${userId}:${String(code || '').trim()}`).digest('hex');

const codesMatch = (expected, given) => {
  const a = Buffer.from(String(expected || '').trim());
  const b = Buffer.from(String(given || '').trim());
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Only accept scalar ids/strings from the request body. mysql2's query() expands an object bound to `?`
// into `key` = value pairs (e.g. {"id":1} -> WHERE id = `id` = 1, which matches every row).
const bodyScalar = (v) => ((typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '');

// Atomically reserves one guess against `code` BEFORE it is compared, so parallel requests cannot all
// read a stale counter and exceed OVERRIDE_MAX_ATTEMPTS. Returns false once the code's budget is used up.
// A successful unlock resets the counters (RESET_OVERRIDE_COUNTERS_SQL).
async function reserveOverrideAttempt(user, code) {
  const ref = overrideAttemptRef(user.id, code);
  const [result] = await pool.query(
    `UPDATE users
     SET override_failed_attempts = IF(override_attempts_ref <=> ?, override_failed_attempts + 1, 1),
         override_attempts_ref = ?
     WHERE id = ? AND (NOT (override_attempts_ref <=> ?) OR override_failed_attempts < ?)`,
    [ref, ref, user.id, ref, OVERRIDE_MAX_ATTEMPTS]
  );
  return result.affectedRows > 0;
}

// Called after a reserved guess turned out wrong; invalidates the code once the limit is reached
async function recordOverrideFailure(user, code) {
  const [rows] = await pool.query('SELECT override_failed_attempts FROM users WHERE id = ?', [user.id]);
  const attempts = Number(rows[0]?.override_failed_attempts) || 0;
  const exhausted = attempts >= OVERRIDE_MAX_ATTEMPTS;
  if (exhausted) {
    await invalidateOverrideCode(user.id, code);
  }
  return { attempts, exhausted, remaining: Math.max(0, OVERRIDE_MAX_ATTEMPTS - attempts) };
}

async function invalidateOverrideCode(userId, code) {
  await pool.query(
    'UPDATE users SET override_code = NULL, override_code_expires_at = NULL WHERE id = ? AND override_code = ?',
    [userId, String(code).trim()]
  );
  await pool.query(
    `UPDATE device_rebinding_requests SET override_code = NULL
     WHERE user_id = ? AND status IN ('Pending', 'Approved') AND override_code = ?`,
    [userId, String(code).trim()]
  );
}

const RESET_OVERRIDE_COUNTERS_SQL =
  'override_failed_attempts = 0, override_attempts_ref = NULL, override_resend_count = 0, override_code_sent_at = NULL';

/**
 * Lockout challenges (resend code / unlock with code) only exist for accounts that are currently Locked.
 * Admin is never locked; HR only for the geofence punch-in challenge (HR login clears any other lock).
 */
async function isChallengeEligible(user, db = pool) {
  if (!user || user.status !== 'Locked' || user.role === 'Admin') return false;
  if (user.role === 'HR') {
    const [alerts] = await db.query(
      'SELECT event_type FROM security_alerts WHERE user_id = ? AND is_resolved = 0 ORDER BY created_at DESC LIMIT 1',
      [user.id]
    );
    return isGeoEventType(alerts[0]?.event_type);
  }
  return true;
}

/**
 * A new-device binding challenge exists only after a password-verified sign-in (or a live session) was
 * refused on THIS device: login / authenticateToken record an unresolved DEVICE_MISMATCH alert for it.
 * Without this, the unauthenticated face/code endpoints let anyone who knows a userId (leaderboards list
 * them) and has a photo of the person (avatars) lock the account and open a rebinding request for their machine.
 */
const DEVICE_CHALLENGE_WINDOW_HOURS = 24;
async function hasDeviceMismatchChallenge(user, clientDevice) {
  if (!user || !clientDevice || clientDevice === 'unknown-device') return false;
  const [rows] = await pool.query(
    // One alert row per employee: once the face check passes, NEW_DEVICE_BINDING_REQUEST replaces the
    // DEVICE_MISMATCH row for the same device, and the challenge is still open
    `SELECT 1 FROM security_alerts
     WHERE user_id = ? AND event_type IN ('DEVICE_MISMATCH', 'NEW_DEVICE_BINDING_REQUEST') AND is_resolved = 0 AND attempted_device = ?
       AND created_at > DATE_SUB(NOW(), INTERVAL ? HOUR)
     LIMIT 1`,
    [user.id, clientDevice, DEVICE_CHALLENGE_WINDOW_HOURS]
  );
  return rows.length > 0;
}

export const getClientDeviceFingerprint = (req) => {
  return (
    String(req.headers['x-device-fingerprint'] || '').trim() ||
    String(req.body?.newDevice || req.body?.deviceFingerprint || '').trim() ||
    'unknown-device'
  );
};

// Auto-initialize device_rebinding_requests table, security_alerts schema and the override-attempt columns.
// Called from index.js after the DB connection check (with retries); routes also await ensureOverrideColumns().
let overrideColumnsReady = null;
export function ensureOverrideColumns() {
  if (!overrideColumnsReady) {
    overrideColumnsReady = (async () => {
      const [cols] = await pool.query('SHOW COLUMNS FROM users');
      const have = new Set(cols.map((c) => c.Field));
      const adds = [];
      if (!have.has('override_failed_attempts')) adds.push('ADD COLUMN override_failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0');
      if (!have.has('override_attempts_ref')) adds.push('ADD COLUMN override_attempts_ref CHAR(64) DEFAULT NULL');
      if (!have.has('override_code_sent_at')) adds.push('ADD COLUMN override_code_sent_at DATETIME DEFAULT NULL');
      if (!have.has('override_resend_count')) adds.push('ADD COLUMN override_resend_count TINYINT UNSIGNED NOT NULL DEFAULT 0');
      if (adds.length) await pool.query(`ALTER TABLE users ${adds.join(', ')}`);
    })().catch((err) => { overrideColumnsReady = null; throw err; });
  }
  return overrideColumnsReady;
}

export async function initAuthTables() {
  // Throws while the DB is unreachable; index.js calls this after testConnection() and retries
  await pool.query(`
    CREATE TABLE IF NOT EXISTS device_rebinding_requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(100) NOT NULL,
      current_device VARCHAR(255) NOT NULL,
      requested_device VARCHAR(255) NOT NULL,
      reason TEXT NOT NULL,
      status ENUM('Pending', 'Approved', 'Rejected', 'Completed') DEFAULT 'Pending',
      override_code VARCHAR(10) NULL,
      code_expires_at DATETIME NULL,
      action_by VARCHAR(100) NULL,
      decision_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user_status (user_id, status)
    )
  `);

  // Reconcile stale device alerts: older builds never resolved them when Admin/HR rejected a request (or the
  // employee was terminated), which kept the Security badge lit. Only closes alerts for accounts that are not
  // Locked and have no device request still waiting. Rows stay in the log, marked resolved. Safe to rerun.
  await pool.query(`
    UPDATE security_alerts s
    JOIN users u ON u.id = s.user_id
    SET s.is_resolved = 1, s.resolved_at = NOW()
    WHERE (s.is_resolved = 0 OR s.is_resolved IS NULL)
      AND (u.status = 'Terminated' OR (
        s.event_type IN ('NEW_DEVICE_BINDING_REQUEST', 'DEVICE_MISMATCH')
        AND (u.status IS NULL OR u.status <> 'Locked')
        AND NOT EXISTS (SELECT 1 FROM device_rebinding_requests r WHERE r.user_id = s.user_id AND r.status IN ('Pending', 'Approved'))
      ))
  `).catch((err) => console.warn('[auth] stale security alert reconcile skipped:', err.message));

  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_reset_otps (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(36) NOT NULL,
      otp_hash CHAR(64) NOT NULL,
      attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      used TINYINT(1) NOT NULL DEFAULT 0,
      expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_pro_user (user_id, used)
    )
  `);

  try {
    await pool.query(`ALTER TABLE security_alerts MODIFY COLUMN event_type VARCHAR(100) NOT NULL`);
  } catch { /* best-effort; failure is non-fatal */ }

  // One alert row per employee + per-viewer "seen" marker (merges existing duplicates once)
  await ensureSecurityAlertSchema().catch((err) => console.warn('[security] alert schema upgrade deferred:', err.message));

  try {
    await pool.query(`ALTER TABLE users MODIFY COLUMN active_session_token TEXT NULL`);
  } catch { /* best-effort; failure is non-fatal */ }

  await ensureOverrideColumns();
}

async function getUserEnrolledEmbedding(userId) {
  try {
    const [templateRows] = await pool.query(
      `SELECT embedding, model_name, embedding_dimension 
       FROM face_templates 
       WHERE user_id = ? 
         AND (model_name = ? OR model_name = 'FaceRecognitionNet-128d' OR model_name LIKE 'FaceRecognitionNet-128d%') 
         AND (embedding_dimension = ? OR embedding_dimension IS NULL) 
       ORDER BY updated_at DESC 
       LIMIT 1`,
      [userId, MODEL_NAME, EMBEDDING_DIMENSION]
    );
    if (templateRows.length > 0 && templateRows[0].embedding) {
      const raw = templateRows[0].embedding;
      if (Array.isArray(raw) && raw.length === EMBEDDING_DIMENSION) {
        return raw;
      } else if (typeof raw === 'string') {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
            return parsed;
          }
        } catch { /* best-effort; failure is non-fatal */ }
      } else if (Buffer.isBuffer(raw)) {
        try {
          const parsed = JSON.parse(raw.toString('utf8'));
          if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
            return parsed;
          }
        } catch { /* best-effort; failure is non-fatal */ }
      }
    }

  } catch (err) {
    console.error('Error fetching enrolled embedding:', err);
  }
  return null;
}

// ----------------------------------------------------------------
// 1. POST /api/auth/login
// ----------------------------------------------------------------
// Login CSRF guard: a cross-site <form> can only send "simple" bodies (urlencoded / multipart / text/plain)
// and cannot add custom headers, so refuse that combination (the SPA and mobile app send JSON).
const isCrossSiteFormPost = (req) =>
  Boolean(req.is(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'])) &&
  req.headers['x-requested-with'] !== 'XMLHttpRequest' && !req.headers['x-device-fingerprint'];

router.post('/login', authRateLimiter, async (req, res) => {
  if (isCrossSiteFormPost(req)) {
    return res.status(415).json({ error: 'Unsupported request format.' });
  }
  const { identifier, password } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = getClientDeviceFingerprint(req);

  if (!identifier || !password || typeof identifier !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Username/Email and Password are required.' });
  }

  const cleanIdentifier = String(identifier).trim();
  // Native mobile clients can't read the httpOnly session cookie, so when they
  // identify themselves we also return the JWT in the body for Bearer-token auth.
  const isMobileClient = req.headers['x-client'] === 'mobile';

  try {
    const [rows] = await pool.query(
      `SELECT * FROM users WHERE LOWER(TRIM(email)) = LOWER(?) OR LOWER(TRIM(username)) = LOWER(?) OR UPPER(TRIM(employee_id)) = UPPER(?)`,
      [cleanIdentifier, cleanIdentifier, cleanIdentifier]
    );

    if (rows.length === 0) {
      if (process.env.NODE_ENV !== 'production') {
        console.log('[AUTH DIAGNOSTIC]', {
          normalizedIdentifier: cleanIdentifier.toLowerCase(),
          userFound: false,
          clientIp,
          reason: 'User not found in database'
        });
      }
      // Equalize response time with the "wrong password" path so valid usernames can't be found by timing
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = rows[0];
    const isPrivileged = user.role === 'Admin' || user.role === 'HR';

    // 1. Verify Password
    const isMatch = await bcrypt.compare(password, user.password_hash);

    if (process.env.NODE_ENV !== 'production') {
      console.log('[AUTH DIAGNOSTIC]', {
        normalizedIdentifier: cleanIdentifier.toLowerCase(),
        userFound: true,
        userId: user.id,
        role: user.role,
        accountActive: user.status !== 'Terminated',
        passwordComparison: isMatch,
        lockoutStatus: user.status === 'Locked',
        isForcePasswordChange: Boolean(user.is_force_password_change)
      });
    }

    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // 2. Check Termination
    if (user.status === 'Terminated') {
      return res.status(403).json({ error: 'Account terminated', reason: user.termination_reason });
    }

    // Check Lockout: Non-privileged users cannot bypass a biometric/security lockout via password login
    if (user.status === 'Locked' && !isPrivileged) {
      // Password verified on an unrecognized device while locked: record the device challenge so this machine
      // may start the Face ID rebinding flow (verify-rebinding-face only accepts devices recorded this way)
      const lockedBound = user.bound_device_fingerprint ? String(user.bound_device_fingerprint).trim() : '';
      if (lockedBound && clientDevice !== 'unknown-device' && lockedBound !== String(clientDevice || '').trim() && !(await hasDeviceMismatchChallenge(user, clientDevice))) {
        try {
          await recordSecurityAlert({
            userId: user.id, eventType: 'DEVICE_MISMATCH',
            reason: `Unrecognized device sign-in while locked [${String(clientDevice).slice(0, 10)}...].`,
            ip: clientIp, device: clientDevice
          });
        } catch { /* best-effort; failure is non-fatal */ }
      }

      const [alertRows] = await pool.query(
        `SELECT event_type, reason FROM security_alerts 
         WHERE user_id = ? AND is_resolved = 0 
         ORDER BY created_at DESC LIMIT 1`,
        [user.id]
      );

      const [rebindRows] = await pool.query(
        `SELECT * FROM device_rebinding_requests 
         WHERE user_id = ? AND status IN ('Pending', 'Approved') 
         ORDER BY created_at DESC LIMIT 1`,
        [user.id]
      );

      const latestAlert = alertRows[0];
      const isDeviceMismatch = latestAlert?.event_type === 'DEVICE_MISMATCH' || rebindRows.length > 0;
      const eventType = latestAlert?.event_type || (isDeviceMismatch ? 'DEVICE_MISMATCH' : 'ACCOUNT_LOCKED');

      return res.status(423).json({
        error: isDeviceMismatch
          ? 'Security Lockout: Unrecognized Device Hardware Detected'
          : 'Security Lockout: Account is locked pending biometric identity confirmation or admin override.',
        is_locked: true,
        status: 'Locked',
        userId: user.id,
        fullName: user.full_name,
        eventType: eventType,
        isDeviceMismatch: isDeviceMismatch,
        requiresFaceVerification: true,
        requiresRebinding: isDeviceMismatch,
        hasActiveRebindingRequest: rebindRows.length > 0,
        isPendingApproval: rebindRows.length > 0,
        newDevice: clientDevice,
        isFaceEnrolled: Boolean(user.is_face_enrolled),
        reason: latestAlert?.reason || 'Security Challenge Active'
      });
    }

    // Device binding is checked BEFORE activation: Staff/Intern/Accountant with an already-bound device must not
    // receive an activation token on another machine (they fall through to the device-mismatch lockout below)
    const boundDevice = user.bound_device_fingerprint ? String(user.bound_device_fingerprint).trim() : null;
    const isUnboundDeviceAttempt = !isPrivileged && Boolean(boundDevice && boundDevice !== String(clientDevice || '').trim());

    // 3. Activation Check
    if ((user.is_force_password_change || user.status === 'Onboarded' || user.status === 'Registered') && !isUnboundDeviceAttempt) {
      // `pwh` ties the token to the current password hash, so it stops working once the password is set (single-use)
      const tempToken = jwt.sign(
        { userId: user.id, isTemp: true, role: user.role, pwh: activationPasswordFingerprint(user.password_hash) },
        JWT_SECRET,
        { expiresIn: '1h' }
      );

      return res.json({
        message: 'Account activation required. Please set your permanent password.',
        requiresActivation: true,
        tempToken,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          status: user.status
        }
      });
    }

    // =========================================================================
    // ROLE: ADMIN LOGIN (Exempt from employee lockout challenges / concurrent kicks)
    // =========================================================================
    if (user.role === 'Admin') {
      const token = jwt.sign(
        { userId: user.id, role: user.role, jti: crypto.randomBytes(16).toString('hex') },
        JWT_SECRET,
        { expiresIn: SESSION_EXPIRY }
      );

      await pool.query(
        'UPDATE users SET active_session_token = ?, status = "Active", override_code = NULL, override_code_expires_at = NULL WHERE id = ?',
        [token, user.id]
      );

      // Global Single Active Session: Invalidate older active WebSocket sessions cleanly (session replacement, no lockout challenge)
      try {
        invalidateOldUserSessions(user.id, token);
      } catch (wsErr) {
        console.error('[WEBSOCKET] Admin session invalidation notice:', wsErr.message);
      }

      setSessionCookie(res, token);

      return res.json({
        ...(isMobileClient ? { token } : {}),
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          full_name: user.full_name,
          role: user.role,
          designation: user.designation,
          status: 'Active',
          employee_id: user.employee_id,
          avatar_url: user.avatar_url,
          reward_points: user.reward_points,
          is_face_enrolled: Boolean(user.is_face_enrolled)
        }
      });
    }

    // =========================================================================
    // ROLE: HR LOGIN (Privileged location/device access with existing HR lockout policy)
    // =========================================================================
    if (user.role === 'HR') {
      const token = jwt.sign(
        { userId: user.id, role: user.role, jti: crypto.randomBytes(16).toString('hex') },
        JWT_SECRET,
        { expiresIn: SESSION_EXPIRY }
      );

      await pool.query(
        'UPDATE users SET active_session_token = ?, status = IF(status = "Locked", "Active", status) WHERE id = ?',
        [token, user.id]
      );

      // Invalidate older active WebSocket sessions for HR concurrent login synchronization
      try {
        invalidateOldUserSessions(user.id, token);
      } catch (wsErr) {
        console.error('[WEBSOCKET] Session invalidation notice:', wsErr.message);
      }

      setSessionCookie(res, token);

      return res.json({
        ...(isMobileClient ? { token } : {}),
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          full_name: user.full_name,
          role: user.role,
          designation: user.designation,
          status: 'Active',
          employee_id: user.employee_id,
          avatar_url: user.avatar_url,
          reward_points: user.reward_points,
          is_face_enrolled: Boolean(user.is_face_enrolled)
        }
      });
    }

    // =========================================================================
    // STAFF & INTERN SECURITY CHECKS (Device Binding & Rebinding State Machine)
    // =========================================================================

    const cleanStoredDevice = user.bound_device_fingerprint ? String(user.bound_device_fingerprint).trim() : null;
    const cleanClientDevice = clientDevice ? String(clientDevice).trim() : '';

    const isNewDevice = Boolean(cleanStoredDevice && cleanStoredDevice !== cleanClientDevice);

    // A. Check Unrecognized / New Device -> Invalidate Active Session and Trigger Device Binding Lockout
    if (isNewDevice) {
      const mismatchReason = `Unrecognized device hardware login attempted [${clientDevice.slice(0, 10)}...]. Expected saved machine [${user.bound_device_fingerprint?.slice(0, 10)}...].`;

      // Invalidate active session across devices (Concurrent Login Protection)
      await pool.query(
        `UPDATE users 
         SET active_session_token = NULL 
         WHERE id = ?`,
        [user.id]
      );

      // Log alert
      try {
        await recordSecurityAlert({ userId: user.id, eventType: 'DEVICE_MISMATCH', reason: mismatchReason, ip: clientIp, device: clientDevice });
      } catch { /* best-effort; failure is non-fatal */ }

      // Check if there is already a pending or approved rebinding request
      const [rebindRows] = await pool.query(
        `SELECT * FROM device_rebinding_requests 
         WHERE user_id = ? AND requested_device = ? AND status IN ('Pending', 'Approved') 
         ORDER BY created_at DESC LIMIT 1`,
        [user.id, clientDevice]
      );

      const hasActiveRequest = rebindRows.length > 0;

      return res.status(423).json({
        error: 'Security Lockout: Unrecognized Device Hardware Detected',
        is_locked: true,
        requiresRebinding: true,
        isRegisteredDevice: false,
        hasActiveRebindingRequest: hasActiveRequest,
        isPendingApproval: hasActiveRequest,
        userId: user.id,
        fullName: user.full_name,
        newDevice: clientDevice,
        isDeviceMismatch: true,
        isFaceEnrolled: Boolean(user.is_face_enrolled),
        reason: mismatchReason,
        eventType: 'DEVICE_MISMATCH',
        message: 'Login attempted from an unrecognized device. Live biometric Face ID verification and Admin 4-digit binding code are required.'
      });
    }

    // B. Recognized Registered Device or First-Time Enrollment -> Normal Login (200 OK)
    const token = jwt.sign(
      { userId: user.id, role: user.role, jti: crypto.randomBytes(16).toString('hex') },
      JWT_SECRET,
      { expiresIn: SESSION_EXPIRY }
    );

    await pool.query(
      `UPDATE users 
       SET active_session_token = ?, 
           bound_device_fingerprint = COALESCE(bound_device_fingerprint, ?),
           status = IF(status = 'Locked', status, 'Active') 
       WHERE id = ?`,
      [token, clientDevice, user.id]
    );

    // Invalidate any older active WebSocket sessions for concurrent login synchronization
    try {
      invalidateOldUserSessions(user.id, token);
    } catch (wsErr) {
      console.error('[WEBSOCKET] Session invalidation notice:', wsErr.message);
    }

    setSessionCookie(res, token);

    return res.json({
      ...(isMobileClient ? { token } : {}),
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        designation: user.designation,
        status: 'Active',
        employee_id: user.employee_id,
        avatar_url: user.avatar_url,
        reward_points: user.reward_points,
        is_face_enrolled: Boolean(user.is_face_enrolled),
        face_enrolled_at: user.face_enrolled_at,
        bound_device_fingerprint: user.bound_device_fingerprint || clientDevice
      }
    });

  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Internal server error during authentication. Please try again later.' });
  }
});

// Shared password policy (reset-password, change-password and activation)
const PASSWORD_POLICY_REGEX = /^(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])[A-Za-z\d!@#$%^&*]{8,}$/;
const PASSWORD_POLICY_MESSAGE = 'Password must be at least 8 characters long and include 1 uppercase letter, 1 number, and 1 special symbol (!@#$%^&*).';

// Short keyed fingerprint of the password hash, embedded in activation tokens to make them single-use
function activationPasswordFingerprint(passwordHash) {
  return crypto.createHmac('sha256', JWT_SECRET).update(`activate:${passwordHash || ''}`).digest('hex').slice(0, 32);
}

// ----------------------------------------------------------------
// 2. POST /api/auth/activate
// Employee initial password setup on first login
// ----------------------------------------------------------------
router.post('/activate', authRateLimiter, async (req, res) => {
  const { tempToken, newPassword, deviceFingerprint } = req.body;
  const clientDevice = bodyScalar(deviceFingerprint) || bodyScalar(req.headers['x-device-fingerprint']) || 'unknown-device';

  if (!tempToken || !newPassword || typeof tempToken !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Temporary activation token and new password are required.' });
  }

  // Same password policy as reset-password / change-password
  if (!PASSWORD_POLICY_REGEX.test(String(newPassword))) {
    return res.status(400).json({ error: PASSWORD_POLICY_MESSAGE });
  }

  let decoded;
  try {
    decoded = jwt.verify(tempToken, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(403).json({ error: 'Invalid or expired activation token.' });
  }
  if (!decoded.userId || !decoded.isTemp) {
    return res.status(403).json({ error: 'Invalid or expired activation token.' });
  }

  try {
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [decoded.userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const user = uRows[0];

    // Re-check the account now (it may have changed since the token was issued)
    if (user.status === 'Terminated') {
      return res.status(403).json({ error: 'Account terminated', reason: user.termination_reason });
    }
    // Single-use: only while the account still needs activation and the password is unchanged since issue
    const stillNeedsActivation = Boolean(user.is_force_password_change) || user.status === 'Onboarded' || user.status === 'Registered';
    // `pwh` is mandatory: it is keyed by the stored bcrypt hash, so even someone holding JWT_SECRET cannot mint
    // a working activation token without reading the database (login always issues it; tokens live 1 h)
    const expectedPwh = activationPasswordFingerprint(user.password_hash);
    const sameCredential = typeof decoded.pwh === 'string' && decoded.pwh.length === expectedPwh.length &&
      crypto.timingSafeEqual(Buffer.from(decoded.pwh), Buffer.from(expectedPwh));
    if (!stillNeedsActivation || !sameCredential) {
      return res.status(403).json({ error: 'This activation session was already used or has expired. Please sign in again.' });
    }
    if (user.status === 'Locked' && user.role !== 'Admin' && user.role !== 'HR') {
      return res.status(403).json({ error: 'This account is locked. Please sign in to complete the security challenge.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const newToken = jwt.sign(
      { userId: user.id, role: user.role, jti: crypto.randomBytes(16).toString('hex') },
      JWT_SECRET,
      { expiresIn: SESSION_EXPIRY }
    );

    // Conditional on the unchanged password hash so two concurrent submissions cannot both activate
    const [actResult] = await pool.query(
      `UPDATE users 
       SET password_hash = ?, 
           is_force_password_change = 0, 
           status = 'Active', 
           bound_device_fingerprint = COALESCE(bound_device_fingerprint, ?),
           active_session_token = ? 
       WHERE id = ? AND password_hash = ? AND status <> 'Terminated'`,
      [hashedPassword, clientDevice, newToken, user.id, user.password_hash]
    );
    if (actResult.affectedRows === 0) {
      return res.status(403).json({ error: 'This activation session was already used or has expired. Please sign in again.' });
    }

    setSessionCookie(res, newToken);

    notifyRoles(['Admin', 'HR'], { title: 'Employee Activated Account', body: `${firstName(user.full_name)} has set a password and activated their account.`, url: '/admin/employees', tag: `emp-activated-${user.id}`, type: 'info' }, { excludeUserId: user.id });

    return res.json({
      message: 'Account activated successfully! Permanent password is set and device bound.',
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        designation: user.designation,
        status: 'Active',
        employee_id: user.employee_id,
        avatar_url: user.avatar_url,
        reward_points: user.reward_points,
        is_face_enrolled: Boolean(user.is_face_enrolled),
        bound_device_fingerprint: user.bound_device_fingerprint || clientDevice
      }
    });

  } catch (err) {
    console.error('Activation error:', err);
    return res.status(500).json({ error: 'Error activating account. Please try again later.' });
  }
});

// =========================================================================
// FLOW A — REGISTERED DEVICE / CONCURRENT LOGIN SECURITY CHALLENGE
// =========================================================================

// ----------------------------------------------------------------
// 3A. POST /api/auth/verify-concurrent-face
// Face ID Verification for Registered Device A
// ONLY ON SUCCESSFUL 1:1 FACE MATCH:
//  - Generates single-use 4-digit Security Code with 30-SECOND server validity
//  - Dispatches Email & Telegram alert under "Concurrent Login Security Challenge"
//  - DOES NOT create any Device Rebinding Request
// ----------------------------------------------------------------
router.post('/verify-concurrent-face', unlockOverrideRateLimiter, async (req, res) => {
  const userId = bodyScalar(req.body?.userId);
  const { image, deviceFingerprint } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = bodyScalar(deviceFingerprint) || bodyScalar(req.headers['x-device-fingerprint']) || 'unknown-device';

  if (!userId) {
    return res.status(400).json({ verified: false, error: 'User ID is required.' });
  }

  if (!image) {
    return res.status(400).json({ verified: false, error: 'Live face camera frame is required for biometric verification.' });
  }

  try {
    await ensureOverrideColumns();
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    // Admin is exempt from lockouts and never needs a challenge code
    if (uRows.length === 0 || uRows[0].role === 'Admin' || uRows[0].status === 'Terminated') {
      return res.status(403).json({ verified: false, error: NO_CHALLENGE_ERROR });
    }
    const user = uRows[0];

    // Only accounts ALREADY in a lockout challenge (geofence / registered-device lock). Without this, anyone
    // with a userId and a photo could lock an Active account (HR has no device check) and trigger code mails.
    if (!(await isChallengeEligible(user))) {
      return res.status(403).json({ verified: false, error: NO_CHALLENGE_ERROR });
    }

    // Verify machine is registered device
    if (user.role !== 'Admin' && user.role !== 'HR') {
      if (user.bound_device_fingerprint && user.bound_device_fingerprint !== clientDevice) {
        return res.status(403).json({
          verified: false,
          error: 'Unrecognized machine. This verification is reserved for your registered device.'
        });
      }
    }

    // 1. Retrieve enrolled 128D Face Embedding
    const storedEmbedding = await getUserEnrolledEmbedding(user.id);
    if (!storedEmbedding) {
      return res.status(400).json({
        verified: false,
        error: 'No enrolled Face ID profile found for this employee. Please contact HR/Admin for enrollment.'
      });
    }

    // 2. Perform Strict 1:1 Biometric Verification via Node.js Face Engine
    const verifyRes = await verify1to1(storedEmbedding, image, DEFAULT_EUCLIDEAN_THRESHOLD, { claimedUserId: user.id });

    if (!verifyRes.success || !verifyRes.verified) {
      // Log biometric security failure
      try {
        await recordSecurityAlert({
          userId: user.id, eventType: 'FACE_MISMATCH',
          reason: `Concurrent Login Face Verification Failed (${verifyRes.error || verifyRes.reason || 'Biometric identity mismatch'}) on registered machine [${clientDevice.slice(0, 10)}...]`,
          ip: clientIp, device: clientDevice
        });
      } catch { /* best-effort; failure is non-fatal */ }

      return res.status(403).json({
        verified: false,
        distance: verifyRes.distance,
        similarityScore: verifyRes.similarityScore,
        error: 'Face Verification Failed: Live camera frame does not match the enrolled biometric profile for this employee.'
      });
    }

    // Check if current active lockout was triggered by a Geofence Mismatch
    const [recentAlerts] = await pool.query(
      `SELECT event_type, reason, attempted_lat, attempted_lng 
       FROM security_alerts 
       WHERE user_id = ? AND is_resolved = 0 
       ORDER BY created_at DESC LIMIT 1`,
      [user.id]
    );

    const latestAlert = recentAlerts[0];
    const isGeoMismatchEvent = Boolean(
      latestAlert?.event_type === 'GEO_MISMATCH' ||
      latestAlert?.event_type === 'GEOFENCE_VIOLATION' ||
      latestAlert?.event_type === 'GEOMISMATCH' ||
      req.body.eventType === 'GEO_MISMATCH' ||
      req.body.eventType === 'GEOMISMATCH'
    );

    // 3. Face verification SUCCEEDED
    // Failed-attempt counters are tied to the code itself: an existing code keeps its count, a new code starts at 0
    let securityCode;
    let codeExpiresAt;
    const nowMs = Date.now();
    const currentCodeExpiresMs = user.override_code_expires_at ? new Date(user.override_code_expires_at).getTime() : 0;
    const hasActiveCode = Boolean(user.override_code && currentCodeExpiresMs > nowMs);

    if (hasActiveCode) {
      // KEEP IT. DO NOT generate another code. DO NOT overwrite it. DO NOT change its expiration.
      securityCode = String(user.override_code).trim();
      codeExpiresAt = new Date(user.override_code_expires_at);
      if (user.status !== 'Locked') {
        await pool.query(`UPDATE users SET status = 'Locked' WHERE id = ?`, [user.id]);
      }
    } else {
      // If no active override code exists: Generate ONE new cryptographically secure 4-digit code atomically (TOCTOU race protected).
      // Store server-side with 30-minute operational TTL consistent with existing lockout workflow.
      securityCode = crypto.randomInt(1000, 10000).toString();
      const [updateResult] = await pool.query(
        `UPDATE users 
         SET override_code = ?, 
             override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
             status = 'Locked',
             ${RESET_OVERRIDE_COUNTERS_SQL}
         WHERE id = ? 
           AND (override_code IS NULL OR override_code_expires_at <= NOW())`,
        [securityCode, user.id]
      );

      if (updateResult.affectedRows === 0) {
        // Another concurrent request generated/preserved an active code in this exact window. Adopt it!
        if (user.status !== 'Locked') {
          await pool.query(`UPDATE users SET status = 'Locked' WHERE id = ?`, [user.id]);
        }
        const [freshUser] = await pool.query('SELECT override_code, override_code_expires_at FROM users WHERE id = ?', [user.id]);
        securityCode = String(freshUser[0]?.override_code || securityCode).trim();
        codeExpiresAt = freshUser[0]?.override_code_expires_at ? new Date(freshUser[0].override_code_expires_at) : new Date(nowMs + 30 * 60 * 1000);
      } else {
        const [uUpdated] = await pool.query('SELECT override_code_expires_at FROM users WHERE id = ?', [user.id]);
        codeExpiresAt = uUpdated[0]?.override_code_expires_at ? new Date(uUpdated[0].override_code_expires_at) : new Date(nowMs + 30 * 60 * 1000);
      }
    }

    const remainingSeconds = Math.max(0, Math.ceil((codeExpiresAt.getTime() - Date.now()) / 1000));
    await pool.query('UPDATE users SET override_code_sent_at = NOW() WHERE id = ?', [user.id]);

    // Log security challenge
    try {
      await recordSecurityAlert({
        userId: user.id,
        eventType: isGeoMismatchEvent ? 'GEO_MISMATCH' : 'CONCURRENT_LOGIN_CHALLENGE',
        reason: isGeoMismatchEvent
          ? 'Geofence Location Mismatch (Face ID Verified) on registered machine'
          : 'Concurrent Login Security Challenge (Face ID Verified) on registered machine',
        ip: clientIp, device: clientDevice,
        // Keep the punch-in coordinates the geofence lock recorded
        ...(isGeoMismatchEvent ? { lat: latestAlert?.attempted_lat ?? null, lng: latestAlert?.attempted_lng ?? null } : {})
      });
    } catch { /* best-effort; failure is non-fatal */ }

    // Format timestamps for notifications
    const now = new Date();
    const requestDate = now.toLocaleDateString('en-US', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    const requestTime = now.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    const punchAction = req.body.punchAction === 'check-out' || req.body.punchAction === 'Punch-Out' || latestAlert?.reason?.toLowerCase().includes('check-out') ? 'Punch-Out' : 'Punch-In';

    // Dispatch Email to Admin/HR (strictly excluding employee)
    try {
      const recipientEmails = await getAdminHrNotificationRecipients({
        roles: ['Admin', 'HR'],
        excludeUserId: user.id,
        excludeEmail: user.email
      });

      if (recipientEmails.length > 0) {
        if (isGeoMismatchEvent) {
          await sendGeofenceMismatchChallengeEmail({
            recipientEmails,
            employeeName: user.full_name || 'Staff Member',
            employeeId: user.employee_id || 'N/A',
            employeeRole: user.role || 'Staff',
            action: punchAction,
            securityCode,
            codeExpiresIn: '60 Seconds',
            officeLocation: 'Shm Technologies HQ',
            allowedRadius: '200m',
            clientIp,
            clientDevice,
            requestDate,
            requestTime,
            biometricStatus: '✅ Live Face ID Verified (1:1 ArcFace)',
            deviceStatus: 'Authorized Registered Device'
          });
        } else {
          await sendConcurrentLoginChallengeEmail({
            recipientEmails,
            employeeName: user.full_name || 'Staff Member',
            employeeId: user.employee_id || 'N/A',
            employeeRole: user.role || 'Staff',
            securityCode,
            codeExpiresIn: `${Math.max(1, Math.ceil(remainingSeconds / 60))} Minutes`,
            clientIp,
            clientDevice,
            requestDate,
            requestTime
          });
        }
      }
    } catch (emailErr) {
      console.warn('⚠️ [CHALLENGE EMAIL WARNING]:', emailErr.message);
    }

    // Dispatch Telegram Alert with security code
    try {
      await sendTelegramSecurityAlert({
        employeeName: user.full_name || 'Staff Member',
        employeeEmail: user.email || 'N/A',
        employeeId: user.employee_id || 'Staff',
        employeeRole: user.role || 'Staff',
        eventType: isGeoMismatchEvent ? 'GEOMISMATCH' : 'CONCURRENT_LOGIN_CHALLENGE',
        reason: isGeoMismatchEvent
          ? `Geofence Location Mismatch (${punchAction} - Registered Device A)`
          : 'Concurrent Login Security Challenge (Registered Device A)',
        overrideCode: securityCode,
        clientIp,
        clientDevice
      });
    } catch (tgErr) {
      console.warn('⚠️ [TELEGRAM ALERT WARNING]:', tgErr.message);
    }

    return res.json({
      verified: true,
      success: true,
      expiresInSeconds: remainingSeconds,
      similarityScore: verifyRes.similarityScore,
      distance: verifyRes.distance,
      message: hasActiveCode
        ? 'Face ID verified! Active security code dispatched to Admin/HR via Email and Telegram.'
        : 'Face ID verified! A one-time security code has been dispatched to Admin/HR via Email and Telegram.'
    });

  } catch (err) {
    console.error('Verify concurrent face error:', err);
    return res.status(500).json({ verified: false, error: 'Biometric verification error. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 3B. POST /api/auth/resend-security-code
// Deterministic Resend of Security Code for Registered Device A
// If active: resends existing active code. If expired: generates fresh code with 30m TTL atomically.
// ----------------------------------------------------------------
router.post('/resend-security-code', unlockOverrideRateLimiter, async (req, res) => {
  const userId = bodyScalar(req.body?.userId);
  const { deviceFingerprint } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = bodyScalar(deviceFingerprint) || bodyScalar(req.headers['x-device-fingerprint']) || 'unknown-device';

  if (!userId) {
    return res.status(400).json({ error: 'User ID is required.' });
  }

  let connection;
  try {
    await ensureOverrideColumns();
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [uRows] = await connection.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [userId]);
    const user = uRows[0];

    // Only accounts that are ALREADY in a lockout challenge (never Admin; HR only for geofence).
    // Resend never locks an account by itself.
    if (!(await isChallengeEligible(user, connection))) {
      await connection.rollback();
      connection.release();
      return res.status(403).json({ error: NO_CHALLENGE_ERROR });
    }

    // Must be on registered device
    if (user.role !== 'Admin' && user.role !== 'HR') {
      if (user.bound_device_fingerprint && user.bound_device_fingerprint !== clientDevice) {
        await connection.rollback();
        connection.release();
        return res.status(403).json({ error: 'Unrecognized machine. Security code resend is only valid on registered device.' });
      }
    }

    // Resend cooldown (failed-attempt counters are NOT reset by a resend)
    const lastSentMs = user.override_code_sent_at ? new Date(user.override_code_sent_at).getTime() : 0;
    const sinceLastSent = Math.floor((Date.now() - lastSentMs) / 1000);
    if (lastSentMs && sinceLastSent < OVERRIDE_RESEND_COOLDOWN_SECONDS) {
      await connection.rollback();
      connection.release();
      const remaining = OVERRIDE_RESEND_COOLDOWN_SECONDS - sinceLastSent;
      return res.status(429).json({ error: `Please wait ${remaining} seconds before requesting the code again.`, cooldownSeconds: remaining });
    }

    const nowMs = Date.now();
    const expiresMs = user.override_code_expires_at ? new Date(user.override_code_expires_at).getTime() : 0;
    const isStillActive = Boolean(user.override_code && expiresMs > nowMs);

    let activeSecurityCode;
    let codeExpiresAt;

    if (isStillActive) {
      // RESEND THE SAME ACTIVE CODE. DO NOT invalidate it. DO NOT generate a different code.
      activeSecurityCode = String(user.override_code).trim();
      codeExpiresAt = new Date(user.override_code_expires_at);
      await connection.query('UPDATE users SET override_code_sent_at = NOW() WHERE id = ?', [user.id]);
      await connection.commit();
      connection.release();
      connection = null;
    } else {
      // Previous code expired, used up (too many wrong guesses) or missing: issue a NEW code, up to a cap
      if ((Number(user.override_resend_count) || 0) >= OVERRIDE_MAX_RESENDS) {
        await connection.rollback();
        connection.release();
        connection = null;
        return res.status(429).json({
          error: 'Too many security codes were requested. Please verify your Face ID again or ask Admin/HR to issue a code.',
          resendLimitReached: true
        });
      }
      activeSecurityCode = crypto.randomInt(1000, 10000).toString();

      await connection.query(
        `UPDATE users 
         SET override_code = ?, 
             override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
             override_code_sent_at = NOW(),
             override_resend_count = override_resend_count + 1,
             override_failed_attempts = 0,
             override_attempts_ref = NULL
         WHERE id = ? AND status = 'Locked'`,
        [activeSecurityCode, user.id]
      );

      const [updated] = await connection.query('SELECT override_code_expires_at FROM users WHERE id = ?', [user.id]);
      codeExpiresAt = updated[0]?.override_code_expires_at ? new Date(updated[0].override_code_expires_at) : new Date(nowMs + 30 * 60 * 1000);

      await connection.commit();
      connection.release();
      connection = null;
    }

    const remainingSeconds = Math.max(0, Math.ceil((codeExpiresAt.getTime() - Date.now()) / 1000));

    // Format timestamps for notifications
    const nowDate = new Date();
    const requestDate = nowDate.toLocaleDateString('en-US', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    const requestTime = nowDate.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    // Check if current alert is Geo Mismatch
    const [recentAlerts] = await pool.query(
      `SELECT event_type, reason FROM security_alerts 
       WHERE user_id = ? AND is_resolved = 0 
       ORDER BY created_at DESC LIMIT 1`,
      [user.id]
    );
    const isGeoMismatchEvent = Boolean(
      recentAlerts[0]?.event_type === 'GEO_MISMATCH' ||
      recentAlerts[0]?.event_type === 'GEOFENCE_VIOLATION' ||
      recentAlerts[0]?.event_type === 'GEOMISMATCH' ||
      req.body.eventType === 'GEO_MISMATCH'
    );

    const punchAction = req.body.punchAction === 'check-out' || req.body.punchAction === 'Punch-Out' || recentAlerts[0]?.reason?.toLowerCase().includes('check-out') ? 'Punch-Out' : 'Punch-In';

    // Dispatch Email to Admin/HR
    try {
      const recipientEmails = await getAdminHrNotificationRecipients({
        roles: ['Admin', 'HR'],
        excludeUserId: user.id,
        excludeEmail: user.email
      });

      if (recipientEmails.length > 0) {
        if (isGeoMismatchEvent) {
          await sendGeofenceMismatchChallengeEmail({
            recipientEmails,
            employeeName: user.full_name || 'Staff Member',
            employeeId: user.employee_id || 'N/A',
            employeeRole: user.role || 'Staff',
            action: punchAction,
            securityCode: activeSecurityCode,
            codeExpiresIn: `${Math.max(1, Math.ceil(remainingSeconds / 60))} Minutes`,
            officeLocation: 'Shm Technologies HQ',
            allowedRadius: '200m',
            clientIp,
            clientDevice,
            requestDate,
            requestTime,
            biometricStatus: '✅ Live Face ID Verified (1:1 ArcFace)',
            deviceStatus: 'Authorized Registered Device'
          });
        } else {
          await sendConcurrentLoginChallengeEmail({
            recipientEmails,
            employeeName: user.full_name || 'Staff Member',
            employeeId: user.employee_id || 'N/A',
            employeeRole: user.role || 'Staff',
            securityCode: activeSecurityCode,
            codeExpiresIn: `${Math.max(1, Math.ceil(remainingSeconds / 60))} Minutes`,
            clientIp,
            clientDevice,
            requestDate,
            requestTime
          });
        }
      }
    } catch (emailErr) {
      console.warn('⚠️ [RESEND CHALLENGE EMAIL WARNING]:', emailErr.message);
    }

    // Dispatch Telegram Alert with security code
    try {
      await sendTelegramSecurityAlert({
        employeeName: user.full_name || 'Staff Member',
        employeeEmail: user.email || 'N/A',
        employeeId: user.employee_id || 'Staff',
        employeeRole: user.role || 'Staff',
        eventType: isGeoMismatchEvent ? 'GEOMISMATCH' : 'CONCURRENT_LOGIN_CHALLENGE',
        reason: isGeoMismatchEvent
          ? `Geofence Location Mismatch (${punchAction} - Registered Device A)`
          : 'Concurrent Login Security Challenge (Registered Device A)',
        overrideCode: activeSecurityCode,
        clientIp,
        clientDevice
      });
    } catch (tgErr) {
      console.warn('⚠️ [TELEGRAM ALERT WARNING]:', tgErr.message);
    }

    return res.json({
      success: true,
      expiresInSeconds: remainingSeconds,
      message: isStillActive
        ? 'Active security code resent to Admin/HR via Email and Telegram.'
        : 'Fresh security code generated and sent to Admin/HR via Email and Telegram.'
    });

  } catch (err) {
    if (connection) {
      try { await connection.rollback(); } catch { /* best-effort; failure is non-fatal */ }
      connection.release();
    }
    console.error('Resend security code error:', err);
    return res.status(500).json({ error: 'Error resending security code. Please try again later.' });
  }
});

// =========================================================================
// FLOW B — NEW / UNREGISTERED DEVICE (Device B)
// =========================================================================

// ----------------------------------------------------------------
// 4A. POST /api/auth/verify-rebinding-face
// Strict 1:1 Live Face Biometrics Gate for New Device Binding
// ----------------------------------------------------------------
router.post('/verify-rebinding-face', unlockOverrideRateLimiter, async (req, res) => {
  const userId = bodyScalar(req.body?.userId);
  const { image, reason } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = getClientDeviceFingerprint(req);

  if (!userId) {
    return res.status(400).json({ verified: false, error: 'User ID is required.' });
  }

  if (!image) {
    return res.status(400).json({ verified: false, error: 'Live face camera frame is required for biometric verification.' });
  }

  try {
    await ensureOverrideColumns();
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    // Device binding applies to Staff/Intern/Accountant only (Admin/HR are exempt from device checks)
    if (uRows.length === 0 || uRows[0].role === 'Admin' || uRows[0].role === 'HR' || uRows[0].status === 'Terminated') {
      return res.status(403).json({ verified: false, error: NO_CHALLENGE_ERROR });
    }
    const user = uRows[0];

    // Only after a password-verified sign-in was refused on THIS device (see hasDeviceMismatchChallenge)
    if (!(await hasDeviceMismatchChallenge(user, clientDevice))) {
      return res.status(403).json({ verified: false, error: NO_CHALLENGE_ERROR });
    }

    // 1. Retrieve enrolled 128D Face Embedding
    const storedEmbedding = await getUserEnrolledEmbedding(user.id);
    if (!storedEmbedding) {
      return res.status(400).json({
        verified: false,
        error: 'No enrolled Face ID profile found for this employee. Please contact HR/Admin for enrollment.'
      });
    }

    // 2. Perform Strict 1:1 Biometric Verification via Node.js Face Engine
    const verifyRes = await verify1to1(storedEmbedding, image, DEFAULT_EUCLIDEAN_THRESHOLD, { claimedUserId: user.id });

    if (!verifyRes.success || !verifyRes.verified) {
      // Log biometric security failure
      try {
        await recordSecurityAlert({
          userId: user.id, eventType: 'FACE_MISMATCH',
          reason: `New Device Binding Face Verification Failed (${verifyRes.error || verifyRes.reason || 'Biometric identity mismatch'}) on machine [${clientDevice.slice(0, 10)}...]`,
          ip: clientIp, device: clientDevice
        });
      } catch { /* best-effort; failure is non-fatal */ }

      return res.status(403).json({
        verified: false,
        distance: verifyRes.distance,
        similarityScore: verifyRes.similarityScore,
        error: 'Face Verification Failed: Live camera frame does not match the enrolled biometric profile for this employee.'
      });
    }

    // 3. Face verification SUCCEEDED -> reuse the active code (e.g. one Admin/HR already issued or the lockout
    //    generated) or generate a new 4-digit code, then create the New Device Binding Request
    const activeCodeMs = user.override_code_expires_at ? new Date(user.override_code_expires_at).getTime() : 0;
    const reuseActiveCode = Boolean(user.override_code && activeCodeMs > Date.now());
    const overrideCode = reuseActiveCode ? String(user.override_code).trim() : crypto.randomInt(1000, 10000).toString();
    const reqReason = (typeof reason === 'string' && reason.trim().slice(0, 500)) || 'Hardware Migration / Replacement Laptop';

    // Invalidate any previous pending requests for this user
    await pool.query(
      `UPDATE device_rebinding_requests 
       SET status = 'Rejected', override_code = NULL 
       WHERE user_id = ? AND status = 'Pending'`,
      [user.id]
    );

    // Insert new request (a reused code keeps its original expiry; a new code gets 30 minutes)
    const [insertResult] = await pool.query(
      `INSERT INTO device_rebinding_requests 
       (user_id, current_device, requested_device, reason, status, override_code, code_expires_at, created_at)
       VALUES (?, ?, ?, ?, 'Pending', ?, ${reuseActiveCode ? '?' : 'DATE_ADD(NOW(), INTERVAL 30 MINUTE)'}, NOW())`,
      reuseActiveCode
        ? [user.id, user.bound_device_fingerprint || 'None', clientDevice, reqReason, overrideCode, new Date(activeCodeMs)]
        : [user.id, user.bound_device_fingerprint || 'None', clientDevice, reqReason, overrideCode]
    );
    const requestId = insertResult.insertId;
    // Live refresh for open Requests / Security pages and the Requests nav badge
    try { emitToRoles(['Admin', 'HR'], 'security:alerts_updated', { requestId, status: 'Pending' }); } catch { /* non-fatal */ }

    // Update user record with the active code (never overwrite a code that is still valid)
    if (reuseActiveCode) {
      await pool.query(`UPDATE users SET status = 'Locked', override_code_sent_at = NOW() WHERE id = ?`, [user.id]);
    } else {
      await pool.query(
        `UPDATE users 
         SET override_code = ?, 
             override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
             status = 'Locked',
             ${RESET_OVERRIDE_COUNTERS_SQL}
         WHERE id = ?`,
        [overrideCode, user.id]
      );
      await pool.query('UPDATE users SET override_code_sent_at = NOW() WHERE id = ?', [user.id]);
    }

    // Log security alert
    try {
      await recordSecurityAlert({
        userId: user.id, eventType: 'NEW_DEVICE_BINDING_REQUEST',
        reason: `New Device Binding Requested (Face ID Verified): ${reqReason}`,
        ip: clientIp, device: clientDevice
      });
    } catch { /* best-effort; failure is non-fatal */ }

    // Format timestamps for notifications
    const now = new Date();
    const requestDate = now.toLocaleDateString('en-US', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    const requestTime = now.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    // 4. Dispatch Email to Admin/HR (strictly excluding employee)
    try {
      const recipientEmails = await getAdminHrNotificationRecipients({
        roles: ['Admin', 'HR'],
        excludeUserId: user.id,
        excludeEmail: user.email
      });

      if (recipientEmails.length > 0) {
        notifyRoles(['Admin', 'HR'], { title: 'Device Change Request', body: `${firstName(user.full_name)} asked to use a new device. Review it in Requests.`, url: '/admin/requests?tab=device', tag: `rebind-${user.id}`, type: 'warning' }, { excludeUserId: user.id });
        await sendDeviceRebindingRequestEmail({
          recipientEmails,
          employeeName: user.full_name || 'Staff Member',
          employeeId: user.employee_id || 'N/A',
          employeeRole: user.role || 'Staff',
          requestDate,
          requestTime,
          reason: reqReason,
          requestId,
          overrideCode,
          codeExpiresAt: '30 Minutes',
          verificationStatus: '✅ Biometric Face ID Verified',
          oldDeviceStatus: user.bound_device_fingerprint ? 'Bound (Previously Registered)' : 'No Previous Binding',
          newDeviceStatus: clientDevice,
          clientIp,
          clientDevice
        });
      }
    } catch (emailErr) {
      console.warn('⚠️ [REBINDING EMAIL WARNING]:', emailErr.message);
    }

    // 5. Dispatch Telegram Alert with code immediately
    try {
      await sendTelegramSecurityAlert({
        employeeName: user.full_name || 'Staff Member',
        employeeEmail: user.email || 'N/A',
        employeeId: user.employee_id || 'Staff',
        employeeRole: user.role || 'Staff',
        eventType: 'NEW_DEVICE_BINDING_REQUEST',
        reason: `New Device Binding Requested (Face Verified): ${reqReason}`,
        overrideCode,
        clientIp,
        clientDevice
      });
    } catch (tgErr) {
      console.warn('⚠️ [TELEGRAM ALERT WARNING]:', tgErr.message);
    }

    return res.json({
      verified: true,
      success: true,
      requestId,
      similarityScore: verifyRes.similarityScore,
      distance: verifyRes.distance,
      message: 'Face ID verified successfully! New Device Binding Request submitted. 4-digit Binding Code has been dispatched to Admin via Email and Telegram.'
    });

  } catch (err) {
    console.error('Verify rebinding face error:', err);
    return res.status(500).json({ verified: false, error: 'Biometric verification error. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 4B. POST /api/auth/resend-rebinding-code
// Secure Resend with 30s Cooldown Rate Limiting (New Device)
// ----------------------------------------------------------------
router.post('/resend-rebinding-code', unlockOverrideRateLimiter, async (req, res) => {
  const userId = bodyScalar(req.body?.userId);
  const clientIp = getClientIp(req);
  const clientDevice = getClientDeviceFingerprint(req);

  if (!userId) {
    return res.status(400).json({ error: 'User ID is required.' });
  }

  try {
    await ensureOverrideColumns();
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0 || uRows[0].role === 'Admin' || uRows[0].role === 'HR' || uRows[0].status === 'Terminated') {
      return res.status(403).json({ error: NO_CHALLENGE_ERROR });
    }
    const user = uRows[0];

    // Find active rebinding request
    let [rebindRows] = await pool.query(
      `SELECT * FROM device_rebinding_requests 
       WHERE user_id = ? AND requested_device = ? AND status IN ('Pending', 'Approved') 
       ORDER BY created_at DESC LIMIT 1`,
      [user.id, clientDevice]
    );

    if (rebindRows.length === 0) {
      // Check if there is an active rebinding request under user_id to handle minor resolution variations safely
      const [anyActiveReqs] = await pool.query(
        `SELECT * FROM device_rebinding_requests 
         WHERE user_id = ? AND status IN ('Pending', 'Approved') 
         ORDER BY created_at DESC LIMIT 1`,
        [user.id]
      );
      if (anyActiveReqs.length > 0) {
        if (clientDevice !== 'unknown-device' && anyActiveReqs[0].requested_device !== 'unknown-device' && anyActiveReqs[0].requested_device !== clientDevice) {
          return res.status(403).json({
            error: 'Machine mismatch: Rebinding request was created for a different device.'
          });
        }
        rebindRows = anyActiveReqs;
      }
    }

    if (rebindRows.length === 0) {
      return res.status(400).json({
        error: 'No active binding request found. Please complete Face Verification first.'
      });
    }

    const activeReq = rebindRows[0];

    // Rate Limiting: 30-second cooldown since last code generation
    const lastTime = new Date(activeReq.created_at).getTime();
    const elapsedSeconds = Math.floor((Date.now() - lastTime) / 1000);
    const COOLDOWN_SECONDS = 30;

    if (elapsedSeconds < COOLDOWN_SECONDS) {
      const remaining = COOLDOWN_SECONDS - elapsedSeconds;
      return res.status(429).json({
        error: `Please wait ${remaining} seconds before requesting a new code.`,
        cooldownSeconds: remaining
      });
    }

    // Cap the number of fresh codes per lockout (each new code allows OVERRIDE_MAX_ATTEMPTS guesses)
    if ((Number(user.override_resend_count) || 0) >= OVERRIDE_MAX_RESENDS) {
      return res.status(429).json({
        error: 'Too many binding codes were requested. Please verify your Face ID again or ask Admin/HR to issue a code.',
        resendLimitReached: true
      });
    }

    // Generate fresh 4-digit code (immediately invalidating old code)
    const newOverrideCode = crypto.randomInt(1000, 10000).toString();

    await pool.query(
      `UPDATE device_rebinding_requests 
       SET override_code = ?, 
           code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
           created_at = NOW() 
       WHERE id = ?`,
      [newOverrideCode, activeReq.id]
    );

    await pool.query(
      `UPDATE users 
       SET override_code = ?, 
           override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
           override_code_sent_at = NOW(),
           override_resend_count = override_resend_count + 1,
           override_failed_attempts = 0,
           override_attempts_ref = NULL
       WHERE id = ?`,
      [newOverrideCode, user.id]
    );

    // Format timestamps for notifications
    const now = new Date();
    const requestDate = now.toLocaleDateString('en-US', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    const requestTime = now.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    // Dispatch Email to Admin/HR
    try {
      const recipientEmails = await getAdminHrNotificationRecipients({
        roles: ['Admin', 'HR'],
        excludeUserId: user.id,
        excludeEmail: user.email
      });

      if (recipientEmails.length > 0) {
        notifyRoles(['Admin', 'HR'], { title: 'Device Change Request', body: `${firstName(user.full_name)} asked to use a new device. Review it in Requests.`, url: '/admin/requests?tab=device', tag: `rebind-${user.id}`, type: 'warning' }, { excludeUserId: user.id });
        await sendDeviceRebindingRequestEmail({
          recipientEmails,
          employeeName: user.full_name || 'Staff Member',
          employeeId: user.employee_id || 'N/A',
          employeeRole: user.role || 'Staff',
          requestDate,
          requestTime,
          reason: activeReq.reason || 'Hardware Migration (Resend Requested)',
          requestId: activeReq.id,
          overrideCode: newOverrideCode,
          codeExpiresAt: '30 Minutes',
          verificationStatus: '✅ Biometric Face ID Verified',
          oldDeviceStatus: user.bound_device_fingerprint ? 'Bound (Previously Registered)' : 'No Previous Binding',
          newDeviceStatus: clientDevice,
          clientIp,
          clientDevice
        });
      }
    } catch (emailErr) {
      console.warn('⚠️ [RESEND EMAIL WARNING]:', emailErr.message);
    }

    // Dispatch Telegram Alert with new code
    try {
      await sendTelegramSecurityAlert({
        employeeName: user.full_name || 'Staff Member',
        employeeEmail: user.email || 'N/A',
        employeeId: user.employee_id || 'Staff',
        employeeRole: user.role || 'Staff',
        eventType: 'DEVICE_REBIND_RESEND',
        reason: `New Device Binding Code Resent: ${activeReq.reason || 'Hardware Migration'}`,
        overrideCode: newOverrideCode,
        clientIp,
        clientDevice
      });
    } catch (tgErr) {
      console.warn('⚠️ [RESEND TELEGRAM WARNING]:', tgErr.message);
    }

    return res.json({
      success: true,
      message: 'A fresh 4-digit Binding Code has been dispatched to Admin/HR via Email and Telegram. The previous code has been invalidated.'
    });

  } catch (err) {
    console.error('Resend rebinding code error:', err);
    return res.status(500).json({ error: 'Error resending rebinding code. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 4C. POST /api/auth/confirm-rebinding
// Employee confirms rebinding on new device using the 4-Digit Binding Code
// Server validates: Request ID, User ID, Device Match, Code Hash/Value, Server-Time Expiry
// ----------------------------------------------------------------
router.post('/confirm-rebinding', unlockOverrideRateLimiter, async (req, res) => {
  const userId = bodyScalar(req.body?.userId);
  const { code } = req.body;
  const requestId = bodyScalar(req.body?.requestId);
  const clientIp = getClientIp(req);
  const clientDevice = getClientDeviceFingerprint(req);

  // requestId is optional: when the client lost it (page reload) the user's latest open request is used
  if (!userId || !code) {
    return res.status(400).json({ error: 'User ID and 4-digit binding code are required.' });
  }

  try {
    await ensureOverrideColumns();
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0 || uRows[0].role === 'Admin' || uRows[0].role === 'HR' || uRows[0].status === 'Terminated') {
      return res.status(403).json({ error: NO_CHALLENGE_ERROR });
    }
    const user = uRows[0];
    const cleanInputCode = String(code).trim();

    // 1. Look up the active rebinding request (by id, else the latest open one — preferring this device)
    let rebindRows;
    if (requestId) {
      [rebindRows] = await pool.query(
        `SELECT * FROM device_rebinding_requests 
         WHERE id = ? AND user_id = ? AND status IN ('Pending', 'Approved')`,
        [requestId, user.id]
      );
    } else {
      [rebindRows] = await pool.query(
        `SELECT * FROM device_rebinding_requests 
         WHERE user_id = ? AND status IN ('Pending', 'Approved')
         ORDER BY (requested_device = ?) DESC, created_at DESC LIMIT 1`,
        [user.id, clientDevice]
      );
    }

    let activeReq = rebindRows[0] || null;
    const userCodeMs = user.override_code_expires_at ? new Date(user.override_code_expires_at).getTime() : 0;

    // Users without Face ID cannot create a request themselves: an Admin/HR-issued code (users.override_code)
    // then authorizes binding this machine directly
    if (!activeReq && !(!user.is_face_enrolled && user.override_code && userCodeMs > Date.now())) {
      return res.status(403).json({
        error: 'No active device rebinding request found. Please complete Face Verification first.'
      });
    }
    // Code-only binding (no Face ID request) is limited to a device that was actually refused after a
    // password-verified sign-in, so a leaked/guessed code alone cannot bind an arbitrary machine
    if (!activeReq && !(await hasDeviceMismatchChallenge(user, clientDevice))) {
      return res.status(403).json({
        error: 'No active device rebinding request found. Please sign in on this device first.'
      });
    }

    if (activeReq && activeReq.requested_device && activeReq.requested_device !== 'unknown-device'
        && clientDevice !== 'unknown-device' && activeReq.requested_device !== clientDevice) {
      return res.status(403).json({ error: 'Machine mismatch: Rebinding request was created for a different device.' });
    }

    // 2. Validate Code match against the authoritative request and the synchronized user record,
    //    with persistent failed-attempt counting (max OVERRIDE_MAX_ATTEMPTS per code)
    const refCode = (activeReq?.override_code ? String(activeReq.override_code).trim() : '') || (user.override_code ? String(user.override_code).trim() : '');
    if (!refCode) {
      return res.status(403).json({ error: 'No active binding code found or it was already used. Please click Resend Code.' });
    }
    if (!(await reserveOverrideAttempt(user, refCode))) {
      await invalidateOverrideCode(user.id, refCode);
      return res.status(403).json({
        error: `Maximum verification attempts exceeded (${OVERRIDE_MAX_ATTEMPTS} failed attempts). Code invalidated. Please click Resend Code for a fresh code.`,
        isBlocked: true,
        attemptsRemaining: 0
      });
    }

    const matchesReq = Boolean(activeReq?.override_code) && codesMatch(activeReq.override_code, cleanInputCode);
    const matchesUser = Boolean(user.override_code) && codesMatch(user.override_code, cleanInputCode);

    if (!matchesReq && !matchesUser) {
      const fail = await recordOverrideFailure(user, refCode);
      if (fail.exhausted) {
        return res.status(403).json({
          error: `Maximum verification attempts exceeded (${OVERRIDE_MAX_ATTEMPTS} failed attempts). Code invalidated. Please click Resend Code for a fresh code.`,
          isBlocked: true,
          attemptsRemaining: 0
        });
      }
      return res.status(403).json({
        error: `Invalid security code. ${fail.remaining} ${fail.remaining === 1 ? 'attempt' : 'attempts'} remaining.`,
        attemptsRemaining: fail.remaining
      });
    }

    // 3. Validate Server-Time Expiration
    const expiryTimestamp = (matchesReq ? activeReq?.code_expires_at : null) || user.override_code_expires_at;
    if (expiryTimestamp && new Date() > new Date(expiryTimestamp)) {
      return res.status(403).json({ error: 'Security challenge code has expired. Please click Resend Code for a fresh code.' });
    }

    // 4. Single-Use Consumption: Atomically bind device & clear code
    const newToken = jwt.sign(
      { userId: user.id, role: user.role, jti: crypto.randomBytes(16).toString('hex') },
      JWT_SECRET,
      { expiresIn: SESSION_EXPIRY }
    );

    const deviceToBind = activeReq?.requested_device && activeReq.requested_device !== 'unknown-device'
      ? activeReq.requested_device
      : clientDevice;

    // Atomic single-use claim of the matched code (two concurrent submissions cannot both succeed)
    const [claim] = matchesReq
      ? await pool.query(
        `UPDATE device_rebinding_requests SET status = 'Completed', override_code = NULL
         WHERE id = ? AND status IN ('Pending', 'Approved') AND override_code = ?`,
        [activeReq.id, String(activeReq.override_code).trim()]
      )
      : await pool.query(
        'UPDATE users SET override_code = NULL, override_code_expires_at = NULL WHERE id = ? AND override_code = ?',
        [user.id, String(user.override_code).trim()]
      );
    if (claim.affectedRows === 0) {
      return res.status(403).json({ error: 'This code was already used. Please request a new code.' });
    }

    await pool.query(
      `UPDATE users 
       SET bound_device_fingerprint = ?, 
           override_code = NULL, 
           override_code_expires_at = NULL, 
           status = 'Active',
           active_session_token = ?,
           ${RESET_OVERRIDE_COUNTERS_SQL}
       WHERE id = ? AND status <> 'Terminated'`,
      [deviceToBind, newToken, user.id]
    );

    setSessionCookie(res, newToken);

    // Mark the request as Completed (already done by the claim when the request code matched)
    if (activeReq && !matchesReq) {
      await pool.query(
        `UPDATE device_rebinding_requests 
         SET status = 'Completed', 
             override_code = NULL 
         WHERE id = ?`,
        [activeReq.id]
      );
    }

    // Invalidate any other open pending/approved requests for this user
    await pool.query(
      `UPDATE device_rebinding_requests 
       SET status = 'Completed', override_code = NULL 
       WHERE user_id = ? AND status IN ('Pending', 'Approved')`,
      [user.id]
    );

    // Mark outstanding security alerts as resolved
    await pool.query(
      `UPDATE security_alerts 
       SET is_resolved = 1, resolved_at = NOW() 
       WHERE user_id = ? AND is_resolved = 0`,
      [user.id]
    );

    // Log resolution to security alerts
    try {
      await recordSecurityAlert({
        userId: user.id, eventType: 'DEVICE_REBIND_COMPLETED',
        reason: `Device Rebinding Completed: Bound to machine [${deviceToBind.slice(0, 12)}...]`,
        ip: clientIp, device: deviceToBind, resolved: true
      });
    } catch { /* best-effort; failure is non-fatal */ }

    try {
      emitToRoles(['Admin', 'HR'], 'security:lockout_resolved', { userId: user.id, status: 'Active' });
      emitToRoles(['Admin', 'HR'], 'security:alerts_updated', { userId: user.id });
      emitToRoles(['Admin', 'HR'], 'employee:updated', { userId: user.id });
      emitToUser(user.id, 'security:lockout_resolved', { userId: user.id, status: 'Active' });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Confirm rebinding emission error:', wsErr.message);
    }

    return res.json({
      success: true,
      message: 'Device successfully re-bound and authorized! Redirecting to dashboard...',
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        designation: user.designation,
        status: 'Active',
        employee_id: user.employee_id,
        avatar_url: user.avatar_url,
        bound_device_fingerprint: deviceToBind
      }
    });

  } catch (err) {
    console.error('Confirm rebinding error:', err);
    return res.status(500).json({ error: 'Error confirming device rebinding. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 6. POST /api/auth/request-rebinding
// Staff/Intern submits device transfer request description
// ----------------------------------------------------------------
router.post('/request-rebinding', unlockOverrideRateLimiter, async (req, res) => {
  const userId = bodyScalar(req.body?.userId);
  const { reason } = req.body;

  if (!userId || typeof reason !== 'string' || !reason.trim()) {
    return res.status(400).json({ error: 'User ID and reason for device rebinding are required.' });
  }

  try {
    // Same answer for every account id (no lookup), so this unauthenticated route cannot enumerate users
    res.json({
      success: true,
      message: 'Rebinding details received. Please proceed with live biometric Face ID verification.'
    });

  } catch (err) {
    console.error('Rebinding request error:', err);
    res.status(500).json({ error: 'Error requesting device rebinding. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 5. POST /api/auth/unlock-override
// Single-use 4-digit code unlock on recognized machine (60s validity, max 5 attempts)
// ----------------------------------------------------------------
router.post('/unlock-override', unlockOverrideRateLimiter, async (req, res) => {
  const userId = bodyScalar(req.body?.userId);
  const { code } = req.body;
  const clientDevice = getClientDeviceFingerprint(req);

  if (!userId || !code) {
    return res.status(400).json({ error: 'User ID and 4-digit override code are required.' });
  }

  try {
    await ensureOverrideColumns();
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    const user = uRows[0];

    // 1. Only accounts currently in a lockout challenge (never Admin; HR only for the geofence challenge).
    //    Users without Face ID enrolled are accepted too — the code itself (Admin/HR-issued) is what is verified.
    if (!(await isChallengeEligible(user))) {
      return res.status(403).json({ error: NO_CHALLENGE_ERROR });
    }
    const cleanInputCode = String(code).trim();

    // 2. Prevent unrecognized device from bypassing device rebinding workflow
    if (user.role !== 'Admin' && user.role !== 'HR') {
      if (user.bound_device_fingerprint && user.bound_device_fingerprint !== clientDevice) {
        return res.status(403).json({
          error: 'Unrecognized device hardware. You must submit a Device Rebinding Request and receive Admin approval before authorizing this new machine.'
        });
      }
    }

    // 3. Verify active challenge exists
    if (!user.override_code) {
      return res.status(403).json({ error: 'No active security code found or code has already been used. Please click Resend Code.' });
    }
    const activeCode = String(user.override_code).trim();

    // 4. Persistent attempt limit for this code (stored in the DB, not reset by resend)
    if (!(await reserveOverrideAttempt(user, activeCode))) {
      await invalidateOverrideCode(user.id, activeCode);
      return res.status(423).json({
        error: `Maximum verification attempts exceeded (${OVERRIDE_MAX_ATTEMPTS} failed attempts). Code invalidated. Please click Resend Code for a fresh security code.`,
        isBlocked: true,
        attemptsRemaining: 0
      });
    }

    // 5. Verify expiration
    if (user.override_code_expires_at && new Date() > new Date(user.override_code_expires_at)) {
      return res.status(403).json({ error: 'Security code has expired. Please click Resend Code.' });
    }

    // 6. Verify 4-digit code match
    if (!codesMatch(activeCode, cleanInputCode)) {
      const fail = await recordOverrideFailure(user, activeCode);
      if (fail.exhausted) {
        return res.status(423).json({
          error: `Maximum verification attempts exceeded (${OVERRIDE_MAX_ATTEMPTS} failed attempts). Code invalidated. Please click Resend Code for a fresh security code.`,
          isBlocked: true,
          attemptsRemaining: 0
        });
      }
      return res.status(403).json({
        error: `Invalid security code. ${fail.remaining} ${fail.remaining === 1 ? 'attempt' : 'attempts'} remaining.`,
        attemptsRemaining: fail.remaining
      });
    }

    const token = jwt.sign(
      { userId: user.id, role: user.role, jti: crypto.randomBytes(16).toString('hex') },
      JWT_SECRET,
      { expiresIn: SESSION_EXPIRY }
    );

    // 7. Single-Use Consumption: Atomically Invalidate Override Code & Unlock Account (and reset counters)
    const [consume] = await pool.query(
      `UPDATE users 
       SET status = 'Active', 
           override_code = NULL, 
           override_code_expires_at = NULL, 
           bound_device_fingerprint = COALESCE(bound_device_fingerprint, ?),
           active_session_token = ?,
           ${RESET_OVERRIDE_COUNTERS_SQL}
       WHERE id = ? AND override_code = ? AND status = 'Locked'`,
      [clientDevice, token, user.id, activeCode]
    );
    if (consume.affectedRows === 0) {
      return res.status(403).json({ error: 'No active security code found or code has already been used. Please click Resend Code.' });
    }

    setSessionCookie(res, token);

    // Mark outstanding security alerts as resolved
    await pool.query(
      `UPDATE security_alerts 
       SET is_resolved = 1, resolved_at = NOW() 
       WHERE user_id = ? AND is_resolved = 0`,
      [user.id]
    );

    try {
      emitToRoles(['Admin', 'HR'], 'security:lockout_resolved', { userId: user.id, status: 'Active' });
      emitToRoles(['Admin', 'HR'], 'security:alerts_updated', { userId: user.id });
      emitToRoles(['Admin', 'HR'], 'employee:updated', { userId: user.id });
      emitToUser(user.id, 'security:lockout_resolved', { userId: user.id, status: 'Active' });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Unlock override emission error:', wsErr.message);
    }

    res.json({
      success: true,
      message: 'Account security barrier unlocked successfully!',
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        status: 'Active'
      }
    });

  } catch (err) {
    console.error('Unlock override error:', err);
    res.status(500).json({ error: 'Error unlocking override. Please try again later.' });
  }
});


// ----------------------------------------------------------------
// 6B. GET /api/auth/session-heartbeat
// Lightweight poll used by the frontend every 4s for Staff/Intern
// sessions to detect account lockouts, concurrent-login kicks, and
// device rebinding mid-session. This route was previously MISSING,
// which is why every heartbeat call was failing with a 404 in the
// browser console every 4 seconds. authenticateToken already
// performs every check the frontend needs (terminated / locked /
// concurrent-session / device-mismatch) and returns the matching
// 401/403/423 responses, so this handler only needs to run after it.
// ----------------------------------------------------------------
router.get('/session-heartbeat', authenticateToken, (req, res) => {
  res.json({
    ok: true,
    status: req.user.status,
    serverTime: new Date().toISOString()
  });
});

// ----------------------------------------------------------------
// 7. POST /api/auth/logout
// ----------------------------------------------------------------
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    await pool.query('UPDATE users SET active_session_token = NULL WHERE id = ?', [req.user.id]);
  } catch { /* best-effort; failure is non-fatal */ }
  try {
    // Voluntary logout: close sockets silently (no "signed in on another device" notice)
    closeUserSessionsOnLogout(req.user.id);
  } catch { /* best-effort; failure is non-fatal */ }
  clearSessionCookie(res);
  res.json({ message: 'Logged out successfully' });
});

// ----------------------------------------------------------------
// 8. POST /api/auth/forgot-password
// Emails a 6-digit one-time code when the identifier matches an account.
// The reply is identical whether or not the account exists, whether the
// per-account cap was hit, and whether SMTP succeeded (VAPT 2026-12-30,
// CWE-204): mail goes out after the response, so neither status, body
// nor timing tells a caller which emails are registered.
// ----------------------------------------------------------------
const RESET_OTP_TTL_MINUTES = 10;
const RESET_OTP_MAX_ATTEMPTS = 5;
const RESET_OTP_MAX_PER_DAY = 6;
const RESET_TOKEN_TTL_MINUTES = 10;

// Keyed hash so a leaked table row can't be brute-forced offline without the server secret
const hashResetOtp = (userId, otp) =>
  crypto.createHmac('sha256', JWT_SECRET).update(`${userId}:${otp}`).digest('hex');

const findResetUser = async (identifier) => {
  const [rows] = await pool.query(
    'SELECT id, username, email, full_name, role, status FROM users WHERE LOWER(TRIM(email)) = ? OR LOWER(TRIM(username)) = ? LIMIT 1',
    [identifier, identifier]
  );
  return rows[0] || null;
};

router.post('/forgot-password', forgotPasswordRateLimiter, async (req, res) => {
  const { email } = req.body;
  if (!email || typeof email !== 'string' || !email.trim()) {
    return res.status(400).json({ error: 'Valid email address or username is required.' });
  }

  const queryIdentifier = email.trim().toLowerCase();
  if (queryIdentifier.length > 254) {
    return res.status(400).json({ error: 'Valid email address or username is required.' });
  }

  // One reply for every outcome (see note above)
  const genericReply = () => res.json({
    success: true,
    message: 'If an account matches that email or username, a verification code is on its way. Check your inbox and spam folder.',
    expiresInMinutes: RESET_OTP_TTL_MINUTES
  });

  try {
    const user = await findResetUser(queryIdentifier);
    if (!user || !user.email) return genericReply();

    // Persistent per-ACCOUNT cap on fresh codes (each code allows RESET_OTP_MAX_ATTEMPTS guesses). The
    // in-memory limiter is keyed by the typed identifier, so email + username + a restart would multiply it.
    // Hitting the cap is silent: a distinct 429 here would only ever happen for real accounts.
    const [[recent]] = await pool.query(
      'SELECT COUNT(*) AS n FROM password_reset_otps WHERE user_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)',
      [user.id]
    );
    if (Number(recent?.n) >= RESET_OTP_MAX_PER_DAY) {
      console.warn(`[auth] forgot-password: daily code cap reached for user ${user.id}; no email sent`);
      return genericReply();
    }

    // Only one live code per user
    await pool.query('UPDATE password_reset_otps SET used = 1 WHERE user_id = ? AND used = 0', [user.id]);

    const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const expiresAt = new Date(Date.now() + RESET_OTP_TTL_MINUTES * 60 * 1000);

    await pool.query(
      'INSERT INTO password_reset_otps (user_id, otp_hash, expires_at) VALUES (?, ?, ?)',
      [user.id, hashResetOtp(user.id, otp), expiresAt]
    );

    // Reply first, deliver after: a 502 on SMTP failure (or a slower reply) would only ever happen for real
    // accounts. A failed send burns the code and is logged for admins.
    genericReply();
    Promise.resolve()
      .then(() => sendPasswordResetOtpEmail({
        toEmail: user.email,
        fullName: user.full_name,
        otp,
        expiryMinutes: RESET_OTP_TTL_MINUTES
      }))
      .catch((mailErr) => ({ success: false, error: mailErr.message }))
      .then(async (sent) => {
        if (sent?.success) return;
        console.error(`[auth] Reset OTP email dispatch failed for user ${user.id}:`, sent?.error);
        await pool.query('UPDATE password_reset_otps SET used = 1 WHERE user_id = ? AND used = 0', [user.id]).catch(() => {});
      });
    return;
  } catch (err) {
    console.error('Forgot password error:', err);
    return res.status(500).json({ error: 'Unable to process request. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 8b. POST /api/auth/verify-reset-otp
// Exchanges a valid code for a single-use reset token consumed by /reset-password.
// ----------------------------------------------------------------
router.post('/verify-reset-otp', passwordResetRateLimiter, async (req, res) => {
  const { email, otp } = req.body;
  const invalidMsg = 'That code is incorrect or has expired. Check the latest email or request a new code.';

  if (!email || typeof email !== 'string' || !/^\d{6}$/.test(String(otp || ''))) {
    return res.status(400).json({ error: 'Enter the 6-digit code sent to your email.' });
  }

  try {
    const user = await findResetUser(email.trim().toLowerCase());
    if (!user) {
      return res.status(400).json({ error: invalidMsg });
    }

    const [rows] = await pool.query(
      `SELECT id, otp_hash, attempts FROM password_reset_otps
       WHERE user_id = ? AND used = 0 AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1`,
      [user.id]
    );
    const record = rows[0];
    if (!record) {
      return res.status(400).json({ error: invalidMsg });
    }

    // Atomically reserve one attempt BEFORE comparing, so parallel guesses cannot exceed the limit
    const [reserve] = await pool.query(
      'UPDATE password_reset_otps SET attempts = attempts + 1 WHERE id = ? AND used = 0 AND attempts < ?',
      [record.id, RESET_OTP_MAX_ATTEMPTS]
    );
    if (reserve.affectedRows === 0) {
      await pool.query('UPDATE password_reset_otps SET used = 1 WHERE id = ?', [record.id]);
      return res.status(400).json({
        error: 'Too many incorrect attempts. Request a new code to continue.',
        codeExpired: true
      });
    }

    const expected = Buffer.from(record.otp_hash, 'hex');
    const actual = Buffer.from(hashResetOtp(user.id, String(otp)), 'hex');
    const isMatch = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

    if (!isMatch) {
      const [[fresh]] = await pool.query('SELECT attempts FROM password_reset_otps WHERE id = ?', [record.id]);
      const attempts = Number(fresh?.attempts) || RESET_OTP_MAX_ATTEMPTS;
      const exhausted = attempts >= RESET_OTP_MAX_ATTEMPTS;
      if (exhausted) {
        await pool.query('UPDATE password_reset_otps SET used = 1 WHERE id = ?', [record.id]);
        return res.status(400).json({
          error: 'Too many incorrect attempts. Request a new code to continue.',
          codeExpired: true
        });
      }
      const left = RESET_OTP_MAX_ATTEMPTS - attempts;
      return res.status(400).json({
        error: `That code is incorrect. ${left} attempt${left === 1 ? '' : 's'} left.`,
        attemptsLeft: left
      });
    }

    // Atomic claim: if two verify requests race, only one may issue a reset token
    const [claim] = await pool.query('UPDATE password_reset_otps SET used = 1 WHERE id = ? AND used = 0', [record.id]);
    if (claim.affectedRows === 0) {
      return res.status(409).json({ error: 'This code was already used. Request a new code if you still need to reset your password.' });
    }

    // Issue a short-lived reset token (re-uses the existing reset pipeline)
    await pool.query('UPDATE password_reset_tokens SET used = 1 WHERE user_id = ? AND used = 0', [user.id]);
    const resetToken = crypto.randomBytes(32).toString('hex');
    await pool.query(
      'INSERT INTO password_reset_tokens (user_id, token, expires_at, used) VALUES (?, ?, ?, 0)',
      [user.id, resetToken, new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000)]
    );

    return res.json({ success: true, resetToken, expiresInMinutes: RESET_TOKEN_TTL_MINUTES });
  } catch (err) {
    console.error('Verify reset OTP error:', err);
    return res.status(500).json({ error: 'Unable to verify the code. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 9. GET /api/auth/verify-reset-token/:token
// ----------------------------------------------------------------
router.get('/verify-reset-token/:token', async (req, res) => {
  const { token } = req.params;
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ valid: false, error: 'Password reset link is invalid or has expired.' });
  }

  try {
    const [rows] = await pool.query(
      `SELECT t.id, t.user_id, t.expires_at, t.used
       FROM password_reset_tokens t
       JOIN users u ON t.user_id = u.id
       WHERE t.token = ? AND t.used = 0 AND t.expires_at > NOW()`,
      [token.trim()]
    );

    if (rows.length === 0) {
      return res.status(400).json({ valid: false, error: 'Password reset link is invalid or has expired.' });
    }

    res.json({
      valid: true
    });
  } catch (err) {
    console.error('Verify reset token error:', err);
    res.status(500).json({ valid: false, error: 'Error validating reset link.' });
  }
});

// ----------------------------------------------------------------
// 10. POST /api/auth/reset-password
// ----------------------------------------------------------------
router.post('/reset-password', passwordResetRateLimiter, async (req, res) => {
  const { token, newPassword } = req.body;

  if (!token || !newPassword || typeof token !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Reset token and new password are required.' });
  }

  // Validate password complexity
  if (!PASSWORD_POLICY_REGEX.test(newPassword)) {
    return res.status(400).json({ error: PASSWORD_POLICY_MESSAGE });
  }

  try {
    // 1. Verify token in password_reset_tokens
    const [tokenRows] = await pool.query(
      `SELECT t.id, t.user_id, t.expires_at, t.used
       FROM password_reset_tokens t
       JOIN users u ON t.user_id = u.id
       WHERE t.token = ? AND t.used = 0 AND t.expires_at > NOW()`,
      [token.trim()]
    );

    if (tokenRows.length === 0) {
      return res.status(400).json({
        error: 'Your verification has expired or was already used. Please request a new code.',
        resetExpired: true
      });
    }

    const tokenId = tokenRows[0].id;
    const userId = tokenRows[0].user_id;

    // 2. Atomically claim the single-use token (two concurrent submissions cannot both reset)
    const [claim] = await pool.query(
      'UPDATE password_reset_tokens SET used = 1 WHERE id = ? AND used = 0 AND expires_at > NOW()',
      [tokenId]
    );
    if (claim.affectedRows === 0) {
      return res.status(400).json({
        error: 'Your verification has expired or was already used. Please request a new code.',
        resetExpired: true
      });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // 3. Update user password in database & invalidate previous active sessions
    await pool.query(
      `UPDATE users 
       SET password_hash = ?, 
           is_force_password_change = 0, 
           active_session_token = NULL 
       WHERE id = ?`,
      [hashedPassword, userId]
    );

    // 4. Mark reset token as used immediately
    await pool.query('UPDATE password_reset_tokens SET used = 1 WHERE id = ?', [tokenId]);

    // 5. Invalidate any other outstanding tokens for this user
    await pool.query('UPDATE password_reset_tokens SET used = 1 WHERE user_id = ?', [userId]);

    // Disconnect any live WebSocket of the old session (its token was just revoked above)
    try { closeUserSessionsOnLogout(userId); } catch { /* best-effort; failure is non-fatal */ }

    res.json({
      success: true,
      message: 'Your password has been successfully reset. You may now log in with your new password.'
    });

  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Error resetting password. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 11. POST /api/auth/verify-current-password (Live validation of current password)
// ----------------------------------------------------------------
router.post('/verify-current-password', authenticateToken, currentPasswordRateLimiter, async (req, res) => {
  const { currentPassword } = req.body;
  if (!currentPassword) {
    return res.status(400).json({ valid: false, error: 'Current password is required.' });
  }

  try {
    const [uRows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (uRows.length === 0) {
      return res.status(404).json({ valid: false, error: 'User not found.' });
    }

    const isMatch = await bcrypt.compare(String(currentPassword), uRows[0].password_hash || '');
    if (!isMatch) {
      return res.json({ valid: false, message: 'Current password is incorrect' });
    }

    return res.json({ valid: true, message: 'Current password is correct' });
  } catch (err) {
    console.error('Verify current password error:', err);
    res.status(500).json({ valid: false, error: 'Error verifying current password. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 12. POST /api/auth/change-password (Authenticated in-app password update)
// ----------------------------------------------------------------
router.post('/change-password', authenticateToken, currentPasswordRateLimiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ success: false, error: 'Current password and new password are required.' });
  }

  try {
    const [uRows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (uRows.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    // 1. Independent Server-Side Current Password Verification
    const isCurrentMatch = await bcrypt.compare(String(currentPassword), uRows[0].password_hash || '');
    if (!isCurrentMatch) {
      return res.status(400).json({
        success: false,
        error: 'Current password is incorrect',
        message: 'Current password is incorrect'
      });
    }

    // 2. Security Validation for New Password (Min 8 chars, 1 uppercase, 1 number, 1 special char)
    const hasMinLength = String(newPassword).length >= 8;
    const hasUppercase = /[A-Z]/.test(newPassword);
    const hasNumber = /\d/.test(newPassword);
    const hasSpecial = /[!@#$%^&*]/.test(newPassword);

    if (!hasMinLength || !hasUppercase || !hasNumber || !hasSpecial) {
      return res.status(400).json({
        success: false,
        error: 'New password does not meet security requirements.'
      });
    }

    // 3. Prevent setting the same password
    const isSamePassword = await bcrypt.compare(String(newPassword), uRows[0].password_hash || '');
    if (isSamePassword) {
      return res.status(400).json({
        success: false,
        error: 'New password cannot be the same as your current password.'
      });
    }

    // 4. Hash and Update
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hashedPassword, req.user.id]);

    res.json({ success: true, message: 'Password changed successfully!' });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ success: false, error: 'Error changing password. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 12. GET /api/auth/me (Returns the currently authenticated user's authoritative profile)
// ----------------------------------------------------------------
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, username, email, full_name, phone, dob, joining_date,
              role, designation, work_mode, status, employee_id,
              avatar_url, current_address, permanent_address,
              reward_points, is_face_enrolled, face_enrolled_at,
              is_force_password_change, created_at 
       FROM users WHERE id = ?`,
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({ user: rows[0] });
  } catch (err) {
    console.error('Error in /api/auth/me:', err);
    res.status(500).json({ error: 'Error retrieving user profile. Please try again later.' });
  }
});

export default router;
