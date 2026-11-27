import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import pool from '../config/db.js';
import { sendTelegramSecurityAlert } from '../services/telegramService.js';
import { sendSecurityAlertEmail, getAdminHrNotificationRecipients } from '../services/emailService.js';
import { JWT_SECRET } from '../config/index.js';
import { emitToUser, emitToRoles } from '../services/websocketService.js';

export const getClientIp = (req) => {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || req.ip || '127.0.0.1';
};

export const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const headerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  const token = req.cookies?.shm_session || headerToken;
  const clientIp = getClientIp(req);
  const clientDevice = req.headers['x-device-fingerprint'] || req.body?.deviceFingerprint || 'unknown-device';

  if (!token) {
    return res.status(401).json({ error: 'Authentication session required' });
  }

  // Explicit CSRF Protection for Cookie-Authenticated State-Changing Operations
  if (req.cookies?.shm_session && !headerToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const csrfHeader = req.headers['x-csrf-token'];
    const csrfCookie = req.cookies?.shm_csrf;
    const requestedWith = req.headers['x-requested-with'];
    const hasCustomHeader = Boolean(req.headers['x-device-fingerprint'] || requestedWith === 'XMLHttpRequest');

    if (csrfCookie && csrfHeader && csrfCookie !== csrfHeader) {
      return res.status(403).json({ error: 'CSRF token validation failed.' });
    }

    if (!csrfHeader && !hasCustomHeader) {
      return res.status(403).json({ error: 'Missing required CSRF / custom request security headers.' });
    }
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    
    // Fetch user from DB
    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.dob, u.joining_date,
              u.role, u.designation, u.work_mode, u.status, u.employee_id, u.bound_ip, u.bound_device_fingerprint,
              u.avatar_url, u.current_address, u.permanent_address, bd.bank_account_no,
              bd.ifsc_code, bd.bank_branch, u.reward_points, u.is_face_enrolled, u.face_enrolled_at,
              u.termination_reason, u.active_session_token, u.created_at,
              u.override_code, u.override_code_expires_at
       FROM users u LEFT JOIN user_bank_details bd ON bd.user_id = u.id WHERE u.id = ?`,
      [decoded.userId]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'User account not found or removed' });
    }

    const user = rows[0];
    const isPrivileged = user.role === 'Admin' || user.role === 'HR';

    // 1. Check if account terminated
    if (user.status === 'Terminated') {
      return res.status(403).json({ 
        error: 'Account has been terminated', 
        reason: user.termination_reason || 'Administrative termination' 
      });
    }

    // 2. Check if account is locked (Super Admin exempt)
    if (user.status === 'Locked') {
      if (user.role === 'Admin') {
        // Auto-heal: Admin is strictly exempt from account lockouts
        pool.query('UPDATE users SET status = "Active", override_code = NULL WHERE id = ?', [user.id]).catch(() => {});
        user.status = 'Active';
      } else {
        const [alerts] = await pool.query(
          'SELECT event_type, reason, created_at FROM security_alerts WHERE user_id = ? AND is_resolved = 0 ORDER BY created_at DESC LIMIT 1',
          [user.id]
        );
        const isDeviceMismatch = Boolean(user.bound_device_fingerprint && user.bound_device_fingerprint !== clientDevice);

        return res.status(423).json({ 
          error: 'Account locked due to security policy violation',
          is_locked: true,
          userId: user.id,
          fullName: user.full_name,
          isDeviceMismatch,
          isFaceEnrolled: Boolean(user.is_face_enrolled),
          reason: alerts[0]?.reason || 'Security Lockout Triggered. Admin/HR override code required.',
          eventType: alerts[0]?.event_type || 'SECURITY_MISMATCH'
        });
      }
    }

    // 3. Global single active session enforcement (Applies to ALL roles)
    // Concurrent login is pure session replacement (HTTP 401 Unauthorized), NEVER a lockout challenge
    if (!user.active_session_token || user.active_session_token !== token) {
      if (user.active_session_token && user.active_session_token !== token) {
        return res.status(401).json({ 
          error: 'Your session was ended because this account was signed in on another device.',
          code: 'SESSION_REPLACED',
          isRevoked: true,
          isSessionReplaced: true
        });
      }

      return res.status(401).json({ 
        error: 'Session expired or logged out. Please log in again.',
        code: 'UNAUTHENTICATED',
        isRevoked: true 
      });
    }

    // 4. Strict Device Check for Staff & Interns (Skip for Admin & HR)
    if (!isPrivileged && user.status === 'Active') {
      const isDeviceMismatch = Boolean(user.bound_device_fingerprint && user.bound_device_fingerprint !== clientDevice);

      if (isDeviceMismatch) {
        const mismatchReason = `Unrecognized device hardware [${clientDevice.slice(0, 10)}...]. Expected saved machine [${user.bound_device_fingerprint?.slice(0, 10)}...].`;

        // Preserve active Admin/HR-generated code: never overwrite an unexpired override code
        const nowMs = Date.now();
        const existingCodeExpiresMs = user.override_code_expires_at
          ? new Date(user.override_code_expires_at).getTime() : 0;
        const hasActiveCode = Boolean(user.override_code && existingCodeExpiresMs > nowMs);

        let overrideCode;

        if (hasActiveCode) {
          // Active code exists — lock account & invalidate session but DO NOT replace the code
          overrideCode = String(user.override_code).trim();
          await pool.query(
            `UPDATE users 
             SET status = 'Locked', 
                 active_session_token = NULL 
             WHERE id = ?`,
            [user.id]
          );
        } else {
          // No active code — generate a fresh one atomically (TOCTOU race protected)
          overrideCode = crypto.randomInt(1000, 10000).toString();
          const [updateResult] = await pool.query(
            `UPDATE users 
             SET status = 'Locked', 
                 override_code = ?, 
                 override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
                 active_session_token = NULL 
             WHERE id = ? 
               AND (override_code IS NULL OR override_code_expires_at <= NOW())`,
            [overrideCode, user.id]
          );

          if (updateResult.affectedRows === 0) {
            // An active code was generated concurrently in this exact window. Preserve it!
            await pool.query(
              `UPDATE users 
               SET status = 'Locked', 
                   active_session_token = NULL 
               WHERE id = ?`,
              [user.id]
            );
            const [freshUser] = await pool.query('SELECT override_code FROM users WHERE id = ?', [user.id]);
            overrideCode = String(freshUser[0]?.override_code || overrideCode).trim();
          }
        }

        try {
          await pool.query(
            'INSERT INTO lockout_logs (user_id, generated_code, reason) VALUES (?, ?, ?)',
            [user.id, overrideCode, mismatchReason]
          );
        } catch { /* best-effort; failure is non-fatal */ }

        await pool.query(
          'INSERT INTO security_alerts (user_id, event_type, reason, attempted_ip, attempted_device) VALUES (?, ?, ?, ?, ?)',
          [user.id, 'DEVICE_MISMATCH', mismatchReason, clientIp, clientDevice]
        );

        // Dispatch Telegram security alert immediately
        try {
          await sendTelegramSecurityAlert({
            employeeName: user.full_name || 'Staff Member',
            employeeEmail: user.email || 'N/A',
            employeeId: user.employee_id || 'Staff',
            employeeRole: user.role || 'Staff',
            eventType: 'DEVICE_MISMATCH',
            reason: mismatchReason,
            overrideCode,
            clientIp,
            clientDevice
          });
        } catch (tgErr) {
          console.warn('⚠️ [TELEGRAM NOTIFICATION FAILED SAFELY]:', tgErr.message);
        }

        // Dispatch Email alert to Admin/HR immediately (strictly excluding the locked user)
        try {
          const recipientEmails = await getAdminHrNotificationRecipients({
            roles: ['Admin', 'HR'],
            excludeUserId: user.id,
            excludeEmail: user.email
          });

          if (recipientEmails.length > 0) {
            await sendSecurityAlertEmail({
              recipientEmails,
              employeeName: user.full_name || 'Staff Member',
              employeeId: user.employee_id || 'Staff',
              employeeRole: user.role || 'Staff',
              eventType: 'DEVICE_MISMATCH',
              reason: mismatchReason,
              clientIp,
              clientDevice
            });
          }
        } catch (emailErr) {
          console.warn('⚠️ [ADMIN SECURITY EMAIL WARNING]:', emailErr.message);
        }

        // Real-Time WebSocket Security Notifications
        try {
          emitToUser(user.id, 'lockout:created', {
            userId: user.id,
            eventType: 'DEVICE_MISMATCH',
            isDeviceMismatch: true,
            reason: mismatchReason,
            fullName: user.full_name
          });
          emitToRoles(['Admin', 'HR'], 'security:alert', {
            userId: user.id,
            eventType: 'DEVICE_MISMATCH',
            employeeName: user.full_name,
            reason: mismatchReason
          });
        } catch (wsErr) {
          console.warn('[WEBSOCKET] Device mismatch emission warning:', wsErr.message);
        }

        return res.status(423).json({
          error: 'Security Lockout: Hardware Mismatch Detected',
          is_locked: true,
          userId: user.id,
          fullName: user.full_name,
          isDeviceMismatch: true,
          isFaceEnrolled: Boolean(user.is_face_enrolled),
          reason: mismatchReason,
          eventType: 'DEVICE_MISMATCH'
        });
      }
    }

    req.user = user;
    req.clientIp = clientIp;
    req.clientDevice = clientDevice;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ 
        error: 'Your session was ended because this account reached its session time limit.',
        code: 'SESSION_EXPIRED',
        isSessionExpired: true
      });
    }
    return res.status(403).json({ error: 'Invalid token: ' + err.message, code: 'INVALID_TOKEN' });
  }
};

export const authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ 
        error: 'Access denied: Insufficient permissions for this operational role.' 
      });
    }
    next();
  };
};

export default { authenticateToken, authorizeRoles, getClientIp };
