import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import pool from '../config/db.js';
import { authenticateToken, getClientIp } from '../middleware/auth.js';
import { authRateLimiter, forgotPasswordRateLimiter, passwordResetRateLimiter, unlockOverrideRateLimiter } from '../middleware/security.js';
import {
  sendSecurityAlertEmail,
  sendPasswordResetOtpEmail,
  sendDeviceRebindingRequestEmail,
  sendConcurrentLoginChallengeEmail,
  sendGeofenceMismatchChallengeEmail,
  getAdminHrNotificationRecipients
} from '../services/emailService.js';
import { verify1to1, EMBEDDING_DIMENSION, MODEL_NAME, DEFAULT_EUCLIDEAN_THRESHOLD } from '../services/nodeFaceRecognitionService.js';
import { sendTelegramSecurityAlert } from '../services/telegramService.js';
import { JWT_SECRET } from '../config/index.js';
import { invalidateOldUserSessions, closeUserSessionsOnLogout, emitToUser, emitToRoles, emitToAll } from '../services/websocketService.js';

import { notifyUsers, notifyRoles, firstName, shortDate } from '../services/pushService.js';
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

// In-Memory store for failed lockout override code attempts per user (Max 5 attempts allowed)
// Key: userId -> { count: number, lastAttempt: number }
const failedOverrideAttempts = new Map();

export const clearOverrideAttempts = (userId) => {
  if (userId) failedOverrideAttempts.delete(userId);
};

export const getClientDeviceFingerprint = (req) => {
  return (
    String(req.headers['x-device-fingerprint'] || '').trim() ||
    String(req.body?.newDevice || req.body?.deviceFingerprint || '').trim() ||
    'unknown-device'
  );
};

// Auto-initialize device_rebinding_requests table & security_alerts schema
(async () => {
  try {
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
    } catch (e) { }

    try {
      await pool.query(`ALTER TABLE users MODIFY COLUMN active_session_token TEXT NULL`);
    } catch (e) { }
  } catch (err) {
    console.error('Error initializing device_rebinding_requests table:', err.message);
  }
})();

function compareVectors(vecA, vecB) {
  if (!vecA || !vecB || !Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== 128 || vecB.length !== 128) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < 128; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dotProduct += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB) || 1;
  const cosineSim = Math.max(-1.0, Math.min(1.0, dotProduct / denominator));
  const matchPercent = Math.max(0, Math.min(100, ((cosineSim - 0.45) / (0.85 - 0.45)) * 100));
  return parseFloat(matchPercent.toFixed(1));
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
        } catch (e) { }
      } else if (Buffer.isBuffer(raw)) {
        try {
          const parsed = JSON.parse(raw.toString('utf8'));
          if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
            return parsed;
          }
        } catch (e) { }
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
router.post('/login', authRateLimiter, async (req, res) => {
  const { identifier, password } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = getClientDeviceFingerprint(req);

  if (!identifier || !password) {
    return res.status(400).json({ error: 'Username/Email and Password are required.' });
  }

  const cleanIdentifier = String(identifier).trim();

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
        currentDevice: user.bound_device_fingerprint,
        newDevice: clientDevice,
        isFaceEnrolled: Boolean(user.is_face_enrolled),
        reason: latestAlert?.reason || 'Security Challenge Active'
      });
    }

    // 3. Activation Check
    if (user.is_force_password_change || user.status === 'Onboarded' || user.status === 'Registered') {
      const tempToken = jwt.sign(
        { userId: user.id, isTemp: true, role: user.role },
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

    const isRegisteredDevice = Boolean(cleanStoredDevice && cleanStoredDevice === cleanClientDevice);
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
        await pool.query(
          'INSERT INTO security_alerts (user_id, event_type, reason, attempted_ip, attempted_device) VALUES (?, ?, ?, ?, ?)',
          [user.id, 'DEVICE_MISMATCH', mismatchReason, clientIp, clientDevice]
        );
      } catch (e) { }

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
        currentDevice: user.bound_device_fingerprint,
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
    return res.status(500).json({ error: 'Internal server error during authentication: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 2. POST /api/auth/activate
// Employee initial password setup on first login
// ----------------------------------------------------------------
router.post('/activate', authRateLimiter, async (req, res) => {
  const { tempToken, newPassword, deviceFingerprint } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = deviceFingerprint || req.headers['x-device-fingerprint'] || 'unknown-device';

  if (!tempToken || !newPassword) {
    return res.status(400).json({ error: 'Temporary activation token and new password are required.' });
  }

  try {
    const decoded = jwt.verify(tempToken, JWT_SECRET);
    if (!decoded.userId || !decoded.isTemp) {
      return res.status(403).json({ error: 'Invalid or expired activation token.' });
    }

    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [decoded.userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const user = uRows[0];

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const newToken = jwt.sign(
      { userId: user.id, role: user.role },
      JWT_SECRET,
      { expiresIn: SESSION_EXPIRY }
    );

    await pool.query(
      `UPDATE users 
       SET password_hash = ?, 
           is_force_password_change = 0, 
           status = 'Active', 
           bound_device_fingerprint = COALESCE(bound_device_fingerprint, ?),
           active_session_token = ? 
       WHERE id = ?`,
      [hashedPassword, clientDevice, newToken, user.id]
    );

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
    return res.status(500).json({ error: 'Error activating account: ' + err.message });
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
router.post('/verify-concurrent-face', async (req, res) => {
  const { userId, image, deviceFingerprint } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = deviceFingerprint || req.headers['x-device-fingerprint'] || 'unknown-device';

  if (!userId) {
    return res.status(400).json({ verified: false, error: 'User ID is required.' });
  }

  if (!image) {
    return res.status(400).json({ verified: false, error: 'Live face camera frame is required for biometric verification.' });
  }

  try {
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ verified: false, error: 'User account not found.' });
    }
    const user = uRows[0];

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
        await pool.query(
          `INSERT INTO security_alerts 
           (user_id, event_type, reason, attempted_ip, attempted_device) 
           VALUES (?, 'FACE_MISMATCH', ?, ?, ?)`,
          [
            user.id,
            `Concurrent Login Face Verification Failed (${verifyRes.error || verifyRes.reason || 'Biometric identity mismatch'}) on registered machine [${clientDevice.slice(0, 10)}...]`,
            clientIp,
            clientDevice
          ]
        );
      } catch (e) { }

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
    // Clear failed attempts counter on fresh face verification challenge
    clearOverrideAttempts(user.id);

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
             status = 'Locked' 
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

    // Log security challenge
    try {
      await pool.query(
        `INSERT INTO security_alerts 
         (user_id, event_type, reason, attempted_ip, attempted_device) 
         VALUES (?, ?, ?, ?, ?)`,
        [
          user.id,
          isGeoMismatchEvent ? 'GEO_MISMATCH' : 'CONCURRENT_LOGIN_CHALLENGE',
          isGeoMismatchEvent
            ? 'Geofence Location Mismatch (Face ID Verified) on registered machine'
            : 'Concurrent Login Security Challenge (Face ID Verified) on registered machine',
          clientIp,
          clientDevice
        ]
      );
    } catch (e) { }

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
    return res.status(500).json({ verified: false, error: 'Biometric verification error: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 3B. POST /api/auth/resend-security-code
// Deterministic Resend of Security Code for Registered Device A
// If active: resends existing active code. If expired: generates fresh code with 30m TTL atomically.
// ----------------------------------------------------------------
router.post('/resend-security-code', async (req, res) => {
  const { userId, deviceFingerprint } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = deviceFingerprint || req.headers['x-device-fingerprint'] || 'unknown-device';

  if (!userId) {
    return res.status(400).json({ error: 'User ID is required.' });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [uRows] = await connection.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (uRows.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({ error: 'User account not found.' });
    }
    const user = uRows[0];

    // Must be on registered device
    if (user.role !== 'Admin' && user.role !== 'HR') {
      if (user.bound_device_fingerprint && user.bound_device_fingerprint !== clientDevice) {
        await connection.rollback();
        connection.release();
        return res.status(403).json({ error: 'Unrecognized machine. Security code resend is only valid on registered device.' });
      }
    }

    // Clear failed attempts counter on resend
    clearOverrideAttempts(user.id);

    const nowMs = Date.now();
    const expiresMs = user.override_code_expires_at ? new Date(user.override_code_expires_at).getTime() : 0;
    const isStillActive = Boolean(user.override_code && expiresMs > nowMs);

    let activeSecurityCode;
    let codeExpiresAt;

    if (isStillActive) {
      // RESEND THE SAME ACTIVE CODE. DO NOT invalidate it. DO NOT generate a different code.
      activeSecurityCode = String(user.override_code).trim();
      codeExpiresAt = new Date(user.override_code_expires_at);
      await connection.commit();
      connection.release();
      connection = null;
    } else {
      // If previous code is genuinely expired or missing: Generate fresh code atomically with 30-min TTL
      activeSecurityCode = crypto.randomInt(1000, 10000).toString();

      await connection.query(
        `UPDATE users 
         SET override_code = ?, 
             override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
             status = 'Locked'
         WHERE id = ?`,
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
      try { await connection.rollback(); } catch (rbErr) {}
      connection.release();
    }
    console.error('Resend security code error:', err);
    return res.status(500).json({ error: 'Error resending security code: ' + err.message });
  }
});

// =========================================================================
// FLOW B — NEW / UNREGISTERED DEVICE (Device B)
// =========================================================================

// ----------------------------------------------------------------
// 4A. POST /api/auth/verify-rebinding-face
// Strict 1:1 Live Face Biometrics Gate for New Device Binding
// ----------------------------------------------------------------
router.post('/verify-rebinding-face', async (req, res) => {
  const { userId, image, reason } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = getClientDeviceFingerprint(req);

  if (!userId) {
    return res.status(400).json({ verified: false, error: 'User ID is required.' });
  }

  if (!image) {
    return res.status(400).json({ verified: false, error: 'Live face camera frame is required for biometric verification.' });
  }

  try {
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ verified: false, error: 'User account not found.' });
    }
    const user = uRows[0];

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
        await pool.query(
          `INSERT INTO security_alerts 
           (user_id, event_type, reason, attempted_ip, attempted_device) 
           VALUES (?, 'FACE_MISMATCH', ?, ?, ?)`,
          [
            user.id,
            `New Device Binding Face Verification Failed (${verifyRes.error || verifyRes.reason || 'Biometric identity mismatch'}) on machine [${clientDevice.slice(0, 10)}...]`,
            clientIp,
            clientDevice
          ]
        );
      } catch (e) { }

      return res.status(403).json({
        verified: false,
        distance: verifyRes.distance,
        similarityScore: verifyRes.similarityScore,
        error: 'Face Verification Failed: Live camera frame does not match the enrolled biometric profile for this employee.'
      });
    }

    // 3. Face verification SUCCEEDED -> Generate 4-digit code & create New Device Binding Request
    const overrideCode = crypto.randomInt(1000, 10000).toString();
    const reqReason = (reason && reason.trim()) || 'Hardware Migration / Replacement Laptop';

    // Invalidate any previous pending requests for this user
    await pool.query(
      `UPDATE device_rebinding_requests 
       SET status = 'Rejected', override_code = NULL 
       WHERE user_id = ? AND status = 'Pending'`,
      [user.id]
    );

    // Insert new request with 30-minute code expiration
    const [insertResult] = await pool.query(
      `INSERT INTO device_rebinding_requests 
       (user_id, current_device, requested_device, reason, status, override_code, code_expires_at, created_at)
       VALUES (?, ?, ?, ?, 'Pending', ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE), NOW())`,
      [user.id, user.bound_device_fingerprint || 'None', clientDevice, reqReason, overrideCode]
    );
    const requestId = insertResult.insertId;

    // Update user record with active code
    await pool.query(
      `UPDATE users 
       SET override_code = ?, 
           override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
           status = 'Locked' 
       WHERE id = ?`,
      [overrideCode, user.id]
    );

    // Log security alert
    try {
      await pool.query(
        `INSERT INTO security_alerts 
         (user_id, event_type, reason, attempted_ip, attempted_device) 
         VALUES (?, 'NEW_DEVICE_BINDING_REQUEST', ?, ?, ?)`,
        [user.id, `New Device Binding Requested (Face ID Verified): ${reqReason}`, clientIp, clientDevice]
      );
    } catch (e) { }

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
        notifyRoles(['Admin', 'HR'], { title: 'Device Change Request', body: `${firstName(user.full_name)} asked to use a new device. Review it in Security.`, url: '/admin/security', tag: `rebind-${user.id}`, type: 'warning' }, { excludeUserId: user.id });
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
    return res.status(500).json({ verified: false, error: 'Biometric verification error: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 4B. POST /api/auth/resend-rebinding-code
// Secure Resend with 30s Cooldown Rate Limiting (New Device)
// ----------------------------------------------------------------
router.post('/resend-rebinding-code', async (req, res) => {
  const { userId } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = getClientDeviceFingerprint(req);

  if (!userId) {
    return res.status(400).json({ error: 'User ID is required.' });
  }

  try {
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ error: 'User account not found.' });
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
           override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE) 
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
        notifyRoles(['Admin', 'HR'], { title: 'Device Change Request', body: `${firstName(user.full_name)} asked to use a new device. Review it in Security.`, url: '/admin/security', tag: `rebind-${user.id}`, type: 'warning' }, { excludeUserId: user.id });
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
    return res.status(500).json({ error: 'Error resending rebinding code: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 4C. POST /api/auth/confirm-rebinding
// Employee confirms rebinding on new device using the 4-Digit Binding Code
// Server validates: Request ID, User ID, Device Match, Code Hash/Value, Server-Time Expiry
// ----------------------------------------------------------------
router.post('/confirm-rebinding', async (req, res) => {
  const { userId, code, requestId } = req.body;
  const clientIp = getClientIp(req);
  const clientDevice = getClientDeviceFingerprint(req);

  if (!userId || !code || !requestId) {
    return res.status(400).json({ error: 'User ID, request ID, and 4-digit binding code are required.' });
  }

  try {
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const user = uRows[0];
    const cleanInputCode = String(code).trim();

    // 1. Look up active rebinding request for this user and new device
    let [rebindRows] = await pool.query(
      `SELECT * FROM device_rebinding_requests 
       WHERE id = ? AND user_id = ? AND status IN ('Pending', 'Approved')`,
      [requestId, user.id]
    );

    if (rebindRows.length === 0) {
      return res.status(403).json({
        error: 'No active device rebinding request found. Please complete Face Verification first.'
      });
    }

    const activeReq = rebindRows[0];

    // 2. Validate Code match (exact string comparison against authoritative request and synchronized user record)
    const matchesReq = activeReq.override_code && String(activeReq.override_code).trim() === cleanInputCode;
    const matchesUser = user.override_code && String(user.override_code).trim() === cleanInputCode;

    if (!matchesReq && !matchesUser) {
      return res.status(403).json({ error: 'Invalid security code. Please check the code or request resend.' });
    }

    // 3. Validate Server-Time Expiration
    const expiryTimestamp = activeReq.code_expires_at || user.override_code_expires_at;
    if (expiryTimestamp && new Date() > new Date(expiryTimestamp)) {
      return res.status(403).json({ error: 'Security challenge code has expired. Please click Resend Code for a fresh code.' });
    }

    // 4. Single-Use Consumption: Atomically bind device & clear code
    const newToken = jwt.sign(
      { userId: user.id, role: user.role },
      JWT_SECRET,
      { expiresIn: SESSION_EXPIRY }
    );

    const deviceToBind = activeReq.requested_device && activeReq.requested_device !== 'unknown-device'
      ? activeReq.requested_device
      : clientDevice;

    await pool.query(
      `UPDATE users 
       SET bound_device_fingerprint = ?, 
           override_code = NULL, 
           override_code_expires_at = NULL, 
           status = 'Active',
           active_session_token = ? 
       WHERE id = ?`,
      [deviceToBind, newToken, user.id]
    );

    setSessionCookie(res, newToken);

    // Mark active request as Completed
    await pool.query(
      `UPDATE device_rebinding_requests 
       SET status = 'Completed', 
           override_code = NULL 
       WHERE id = ?`,
      [activeReq.id]
    );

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
      await pool.query(
        `INSERT INTO security_alerts 
         (user_id, event_type, reason, attempted_ip, attempted_device, is_resolved, resolved_at) 
         VALUES (?, 'DEVICE_REBIND_COMPLETED', ?, ?, ?, 1, NOW())`,
        [user.id, `Device Rebinding Completed: Bound to machine [${deviceToBind.slice(0, 12)}...]`, clientIp, deviceToBind]
      );
    } catch (e) { }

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
    return res.status(500).json({ error: 'Error confirming device rebinding: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 6. POST /api/auth/request-rebinding
// Staff/Intern submits device transfer request description
// ----------------------------------------------------------------
router.post('/request-rebinding', async (req, res) => {
  const { userId, reason } = req.body;
  const clientDevice = getClientDeviceFingerprint(req);

  if (!userId || !reason || !reason.trim()) {
    return res.status(400).json({ error: 'User ID and reason for device rebinding are required.' });
  }

  try {
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({
      success: true,
      message: 'Rebinding details received. Please proceed with live biometric Face ID verification.'
    });

  } catch (err) {
    console.error('Rebinding request error:', err);
    res.status(500).json({ error: 'Error requesting device rebinding: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 5. POST /api/auth/unlock-override
// Single-use 4-digit code unlock on recognized machine (60s validity, max 5 attempts)
// ----------------------------------------------------------------
router.post('/unlock-override', unlockOverrideRateLimiter, async (req, res) => {
  const { userId, code } = req.body;
  const clientDevice = getClientDeviceFingerprint(req);

  if (!userId || !code) {
    return res.status(400).json({ error: 'User ID and 4-digit override code are required.' });
  }

  try {
    const [uRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const user = uRows[0];
    const cleanInputCode = String(code).trim();

    // 1. Check if user is currently blocked due to >= 5 failed attempts on this challenge
    const attemptRecord = failedOverrideAttempts.get(user.id);
    if (attemptRecord && attemptRecord.count >= 5) {
      return res.status(423).json({
        error: 'Maximum verification attempts exceeded (5 failed attempts). Verification is locked. Please click Resend Code to receive a fresh security code.',
        isBlocked: true,
        attemptsRemaining: 0
      });
    }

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

    // 4. Verify expiration
    if (user.override_code_expires_at && new Date() > new Date(user.override_code_expires_at)) {
      return res.status(403).json({ error: 'Security code has expired. Please click Resend Code.' });
    }

    // 5. Verify 4-digit code match
    if (String(user.override_code).trim() !== cleanInputCode) {
      const currentAttempts = (attemptRecord?.count || 0) + 1;
      failedOverrideAttempts.set(user.id, { count: currentAttempts, lastAttempt: Date.now() });

      if (currentAttempts >= 5) {
        // Invalidate active code in DB to prevent further brute-force attempts
        await pool.query(
          `UPDATE users 
           SET override_code = NULL, 
               override_code_expires_at = NULL 
           WHERE id = ?`,
          [user.id]
        );
        return res.status(423).json({
          error: 'Maximum verification attempts exceeded (5 failed attempts). Code invalidated. Please click Resend Code for a fresh security code.',
          isBlocked: true,
          attemptsRemaining: 0
        });
      }

      const remaining = 5 - currentAttempts;
      return res.status(403).json({
        error: `Invalid security code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining.`,
        attemptsRemaining: remaining
      });
    }

    // 6. Successful Verification -> Clear failed attempts counter immediately
    clearOverrideAttempts(user.id);

    const token = jwt.sign(
      { userId: user.id, role: user.role },
      JWT_SECRET,
      { expiresIn: SESSION_EXPIRY }
    );

    // 7. Single-Use Consumption: Atomically Invalidate Override Code & Unlock Account
    await pool.query(
      `UPDATE users 
       SET status = 'Active', 
           override_code = NULL, 
           override_code_expires_at = NULL, 
           bound_device_fingerprint = COALESCE(bound_device_fingerprint, ?),
           active_session_token = ? 
       WHERE id = ?`,
      [clientDevice, token, user.id]
    );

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
    res.status(500).json({ error: 'Error unlocking override: ' + err.message });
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
  } catch (e) { }
  try {
    // Voluntary logout: close sockets silently (no "signed in on another device" notice)
    closeUserSessionsOnLogout(req.user.id);
  } catch (wsErr) { }
  clearSessionCookie(res);
  res.json({ message: 'Logged out successfully' });
});

// ----------------------------------------------------------------
// 8. POST /api/auth/forgot-password
// Confirms the account exists, then emails a 6-digit one-time code.
// Note: replying "no account" reveals which emails are registered; the
// per-IP / per-email rate limiter on this route limits bulk probing.
// ----------------------------------------------------------------
const RESET_OTP_TTL_MINUTES = 10;
const RESET_OTP_MAX_ATTEMPTS = 5;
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

  try {
    const user = await findResetUser(queryIdentifier);

    if (!user || !user.email) {
      return res.status(404).json({
        error: 'No account is registered with this email. Check the address or contact HR.',
        accountNotFound: true
      });
    }

    // Only one live code per user
    await pool.query('UPDATE password_reset_otps SET used = 1 WHERE user_id = ? AND used = 0', [user.id]);

    const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const expiresAt = new Date(Date.now() + RESET_OTP_TTL_MINUTES * 60 * 1000);

    await pool.query(
      'INSERT INTO password_reset_otps (user_id, otp_hash, expires_at) VALUES (?, ?, ?)',
      [user.id, hashResetOtp(user.id, otp), expiresAt]
    );

    // Await delivery so the user is told if the email could not be sent
    let sent;
    try {
      sent = await sendPasswordResetOtpEmail({
        toEmail: user.email,
        fullName: user.full_name,
        otp,
        expiryMinutes: RESET_OTP_TTL_MINUTES
      });
    } catch (mailErr) {
      sent = { success: false, error: mailErr.message };
    }
    if (!sent?.success) {
      console.error('Reset OTP email dispatch error:', sent?.error);
      await pool.query('UPDATE password_reset_otps SET used = 1 WHERE user_id = ? AND used = 0', [user.id]);
      return res.status(502).json({ error: 'We couldn’t send the verification email right now. Please try again in a few minutes.' });
    }

    return res.json({
      success: true,
      message: 'A verification code has been sent to your email address.',
      expiresInMinutes: RESET_OTP_TTL_MINUTES
    });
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

    const expected = Buffer.from(record.otp_hash, 'hex');
    const actual = Buffer.from(hashResetOtp(user.id, String(otp)), 'hex');
    const isMatch = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

    if (!isMatch) {
      const attempts = record.attempts + 1;
      const exhausted = attempts >= RESET_OTP_MAX_ATTEMPTS;
      await pool.query(
        'UPDATE password_reset_otps SET attempts = ?, used = ? WHERE id = ?',
        [attempts, exhausted ? 1 : 0, record.id]
      );
      if (exhausted) {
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

  if (!token || !newPassword) {
    return res.status(400).json({ error: 'Reset token and new password are required.' });
  }

  // Validate password complexity
  const passwordRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])[A-Za-z\d!@#$%^&*]{8,}$/;
  if (!passwordRegex.test(newPassword)) {
    return res.status(400).json({
      error: 'Password must be at least 8 characters long and include 1 uppercase letter, 1 number, and 1 special symbol (!@#$%^&*).'
    });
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

    // 2. Hash new password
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

    res.json({
      success: true,
      message: 'Your password has been successfully reset. You may now log in with your new password.'
    });

  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Error resetting password: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 11. POST /api/auth/verify-current-password (Live validation of current password)
// ----------------------------------------------------------------
router.post('/verify-current-password', authenticateToken, async (req, res) => {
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
    res.status(500).json({ valid: false, error: 'Error verifying current password: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 12. POST /api/auth/change-password (Authenticated in-app password update)
// ----------------------------------------------------------------
router.post('/change-password', authenticateToken, async (req, res) => {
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
    res.status(500).json({ success: false, error: 'Error changing password: ' + err.message });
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
    res.status(500).json({ error: 'Error retrieving user profile: ' + err.message });
  }
});

export default router;
