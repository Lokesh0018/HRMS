import express from 'express';
import crypto from 'crypto';
import pool from '../config/db.js';
import { calculateDistanceInMeters, isUserWorkFromHome } from '../utils/geofence.js';
import { authenticateToken, getClientIp, resolveSessionUser } from '../middleware/auth.js';
import { createRateLimiter, createConnectionSlots } from '../middleware/security.js';
import { requireRoles } from '../middleware/role.js';
import { 
  sendGeofenceMismatchAlertEmail,
  getAdminHrNotificationRecipients 
} from '../services/emailService.js';
import { sendTelegramSecurityAlert } from '../services/telegramService.js';
import {
  verify1to1,
  verifyMultiFrame,
  EMBEDDING_DIMENSION,
  MODEL_NAME,
  DEFAULT_EUCLIDEAN_THRESHOLD
} from '../services/nodeFaceRecognitionService.js';
import {
  saveDailyPunchInPhoto,
  getTodayPunchInRecords,
  getPunchInPhotoPath,
  getPunchInPhotoUrl,
  addAdminSSEClient,
  getBusinessTodayStr
} from '../services/dailyPunchPhotoService.js';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config/index.js';
import { emitToRoles, emitToUser, emitToAll } from '../services/websocketService.js';
import { logAdminAction, isSystemAdministrator } from '../services/auditLogService.js';
import { ensureAttendanceAdjustColumns, resolveIsLate } from '../services/attendanceAdjustService.js';
import { refreshPayrollFor } from '../services/payrollService.js';
import { buildAttendanceWorkbook, groupRequestsByDate } from '../services/attendanceExportService.js';
import {
  getCompanyHolidaysForYear, getHolidayForDate, upsertCompanyHoliday, deleteCompanyHoliday,
  isValidDateStr, isSundayStr
} from '../utils/holidays.js';
import { 
  getActiveShiftForUser, 
  classifyAttendanceRecord
} from '../services/shiftService.js';

export function getIstTimeParts(d = new Date()) {
  try {
    const istFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    const parts = istFormatter.formatToParts(d);
    const partMap = {};
    for (const p of parts) {
      partMap[p.type] = p.value;
    }
    return {
      year: parseInt(partMap.year, 10),
      month: parseInt(partMap.month, 10),
      day: parseInt(partMap.day, 10),
      hour: parseInt(partMap.hour, 10) % 24,
      minute: parseInt(partMap.minute, 10),
      second: parseInt(partMap.second, 10),
      timeStr: `${partMap.hour.padStart(2, '0')}:${partMap.minute.padStart(2, '0')}:${partMap.second.padStart(2, '0')}`
    };
  } catch {
    return {
      year: d.getFullYear(),
      month: d.getMonth() + 1,
      day: d.getDate(),
      hour: d.getHours(),
      minute: d.getMinutes(),
      second: d.getSeconds(),
      timeStr: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
    };
  }
}

const router = express.Router();

function bearerToken(req) {
  const h = req.headers['authorization'];
  return h && h.startsWith('Bearer ') ? h.split(' ')[1] : null;
}

// Live punch-in SSE streams (Admin/HR dashboards): bounded per account and in total
const punchStreamSlots = createConnectionSlots({
  perKey: Number(process.env.SSE_MAX_PER_USER) || 6,
  total: Number(process.env.SSE_MAX_TOTAL) || 1000
});

// Each punch runs server-side face extraction on up to 3 frames: cap attempts per user
const punchLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 40,
  keyGenerator: (req) => `punch:${req.user?.id || req.ip}`,
  message: 'Too many punch attempts. Please wait a few minutes and try again.'
});

// Device fingerprint must be a plain string (a JSON object/array would break comparisons and SQL params)
function resolveClientDevice(req, bodyValue) {
  if (typeof bodyValue === 'string' && bodyValue) return bodyValue;
  const header = req.headers['x-device-fingerprint'];
  return typeof header === 'string' && header ? header : 'unknown-device';
}

// GPS fix confidence helpers: a single coarse fix must never lock an account.
// A fix is "confidently outside" only when its whole error circle lies beyond the perimeter.
function parseGpsAccuracy(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function isConfidentlyOutsideGeofence(distanceMeters, accuracyMeters, radiusMeters) {
  if (accuracyMeters === null) return false; // old clients: accuracy unknown -> reject, never lock
  if (accuracyMeters > radiusMeters) return false;
  return (distanceMeters - accuracyMeters) > radiusMeters;
}
function isGeofenceEnforced(geoRow) {
  // geo_config.is_active = 0 disables enforcement (location is still recorded)
  if (!geoRow || geoRow.is_active === undefined || geoRow.is_active === null) return true;
  return Number(geoRow.is_active) === 1;
}
// Overnight shifts: a session punched in yesterday may legitimately still be open after midnight (IST).
function previousDateStr(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
async function findOpenOvernightRecord(userId, todayStr, columns = 'id, check_in_time, check_out_time, status') {
  const yesterdayStr = previousDateStr(todayStr);
  const [rows] = await pool.query(
    `SELECT ${columns} FROM attendance
     WHERE user_id = ? AND date = ? AND check_in_time IS NOT NULL AND check_out_time IS NULL
     ORDER BY check_in_time DESC LIMIT 1`,
    [userId, yesterdayStr]
  );
  if (rows.length === 0) return null;
  const shift = await getActiveShiftForUser(userId, yesterdayStr);
  if (!shift || !shift.is_overnight) return null;
  return { record: rows[0], dateStr: yesterdayStr, shift };
}
function sendGpsRetry(res, { distanceMeters, accuracyMeters, radiusMeters, punchAction }) {
  const accText = accuracyMeters !== null ? ` (GPS accuracy ±${Math.round(accuracyMeters)}m)` : '';
  return res.status(422).json({
    error: `Your location could not be confirmed precisely enough${accText}: it reads ${distanceMeters}m from the office (allowed ${radiusMeters}m). Please move to an open area or near a window, wait for a better GPS signal and try again.`,
    gpsRetry: true,
    punchAction,
    distanceMeters,
    accuracy: accuracyMeters,
    allowedRadius: radiusMeters
  });
}

// Admin check-in corrections need a few audit columns on `attendance`
ensureAttendanceAdjustColumns().catch((err) => console.error('[attendance] could not add adjustment columns:', err.message));

// Distance + work-from-home rules are shared with late punch-in requests (utils/geofence.js)
export { isUserWorkFromHome };

// ----------------------------------------------------------------
// 1. POST /api/attendance/check-in
// ----------------------------------------------------------------
router.post('/check-in', authenticateToken, punchLimiter, async (req, res) => {
  const { latitude, longitude, accuracy, deviceFingerprint, image, images } = req.body;
  const userId = req.user.id;
  const clientIp = getClientIp(req);
  const clientDevice = resolveClientDevice(req, deviceFingerprint);

  try {
    // 1. Fetch authoritative user security, work_mode and biometric profile from DB
    const [userRows] = await pool.query(
      'SELECT id, bound_device_fingerprint, full_name, email, employee_id, role, is_face_enrolled, work_mode, override_code, override_code_expires_at FROM users WHERE id = ?',
      [userId]
    );
    const currentUser = userRows[0] || {};
    const isWorkFromHome = isUserWorkFromHome(currentUser.work_mode);

    // The System Administrator account has no attendance: nothing is recorded (no punch, photo, location or alert)
    if (isSystemAdministrator(currentUser)) {
      return res.status(403).json({ error: 'Attendance is not recorded for the System Administrator.', code: 'ADMIN_NO_ATTENDANCE' });
    }

    // Holidays: no punch-in on Sundays or Admin-marked company holidays
    if (currentUser.role !== 'Admin') {
      const holidayToday = await getHolidayForDate(getBusinessTodayStr());
      if (holidayToday) {
        return res.status(403).json({
          error: holidayToday.isSunday
            ? 'Today is Sunday — a weekly off. Punch-in is closed.'
            : `Today is a company holiday (${holidayToday.name}). Punch-in is closed.`,
          isHoliday: true,
          holiday: holidayToday
        });
      }
    }

    // Geolocation coordinate check for Onsite workforce
    const hasValidCoords = latitude !== undefined && longitude !== undefined && latitude !== null && longitude !== null && !isNaN(parseFloat(latitude)) && !isNaN(parseFloat(longitude));
    if (!isWorkFromHome && currentUser.role !== 'Admin' && !hasValidCoords) {
      return res.status(400).json({ error: 'Geolocation coordinates (latitude & longitude) are required for onsite attendance.' });
    }

    // 2. Strict Biometric Facial Match (Mandatory for Staff, Intern, Accountant & HR)
    if (currentUser.role !== 'Admin') {
      if (!currentUser.is_face_enrolled) {
        return res.status(400).json({
          error: 'Face ID is not registered. Please enroll your facial biometrics in Profile/Settings before punching in.',
          requiresEnrollment: true
        });
      }

      // Fetch authoritative template from face_templates table (support both -wasm and default schema model names)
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

      let storedEmbedding = null;
      if (templateRows.length > 0 && templateRows[0].embedding) {
        const raw = templateRows[0].embedding;
        if (Array.isArray(raw) && raw.length === EMBEDDING_DIMENSION) {
          storedEmbedding = raw;
        } else if (typeof raw === 'string') {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
              storedEmbedding = parsed;
            }
          } catch { /* best-effort; failure is non-fatal */ }
        } else if (Buffer.isBuffer(raw)) {
          try {
            const parsed = JSON.parse(raw.toString('utf8'));
            if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
              storedEmbedding = parsed;
            }
          } catch { /* best-effort; failure is non-fatal */ }
        }
      }


      if (!storedEmbedding) {
        return res.status(400).json({
          error: 'Enrolled biometric template is missing or requires re-enrollment. Please re-enroll your Face ID in Profile / Settings.',
          requiresEnrollment: true
        });
      }

      const punchFrames = Array.isArray(images) && images.length > 0 ? images : (image ? [image] : []);

      if (punchFrames.length === 0) {
        return res.status(400).json({ error: 'Live face camera frame is required for biometric attendance punch.' });
      }

      // Server-authoritative multi-frame biometric verification
      let verifyRes;
      if (punchFrames.length >= 3) {
        verifyRes = await verifyMultiFrame(storedEmbedding, punchFrames, DEFAULT_EUCLIDEAN_THRESHOLD, { claimedUserId: userId });
      } else {
        verifyRes = await verify1to1(storedEmbedding, punchFrames[0], DEFAULT_EUCLIDEAN_THRESHOLD, { claimedUserId: userId });
      }

      if (!verifyRes.success || !verifyRes.verified) {
        return res.status(403).json({
          error: `Biometric Identity Mismatch: ${verifyRes.error || verifyRes.reason || 'Facial verification failed'}. Only the registered employee can punch in.`,
          distance: verifyRes.distance,
          similarityScore: verifyRes.similarityScore,
          threshold: verifyRes.threshold,
          faceMismatch: true
        });
      }
    }

    // 3. Hardware Device / Saved MAC ID Binding Check (Staff, Intern & Accountant ONLY - SKIP FOR HR & ADMIN)
    const isDeviceRestrictedRole = currentUser.role === 'Staff' || currentUser.role === 'Intern' || currentUser.role === 'Accountant';
    if (isDeviceRestrictedRole) {
      if (currentUser.bound_device_fingerprint && currentUser.bound_device_fingerprint !== clientDevice) {
        const mismatchReason = `Unrecognized Device Punch Attempt: Attempted check-in from unverified machine [${clientDevice.slice(0, 12)}...]. Registered machine is [${currentUser.bound_device_fingerprint.slice(0, 12)}...].`;

        // Preserve active Admin/HR-generated code: never overwrite an unexpired override code
        const nowMs = Date.now();
        const existingCodeExpiresMs = currentUser.override_code_expires_at
          ? new Date(currentUser.override_code_expires_at).getTime() : 0;
        const hasActiveCode = Boolean(currentUser.override_code && existingCodeExpiresMs > nowMs);

        let overrideCode;

        if (hasActiveCode) {
          // Active code exists — lock account & invalidate session but DO NOT replace the code
          overrideCode = String(currentUser.override_code).trim();
          await pool.query(
            `UPDATE users 
             SET status = 'Locked', 
                 active_session_token = NULL 
             WHERE id = ?`,
            [userId]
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
            [overrideCode, userId]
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
            const [freshUser] = await pool.query('SELECT override_code FROM users WHERE id = ?', [userId]);
            overrideCode = String(freshUser[0]?.override_code || overrideCode).trim();
          }
        }

        try {
          await pool.query(
            `INSERT INTO lockout_logs (user_id, generated_code, reason) VALUES (?, ?, ?)`,
            [userId, overrideCode, mismatchReason]
          );
        } catch { /* best-effort; failure is non-fatal */ }

        await pool.query(
          `INSERT INTO security_alerts 
           (user_id, event_type, reason, attempted_ip, attempted_device, attempted_lat, attempted_lng) 
           VALUES (?, 'DEVICE_MISMATCH', ?, ?, ?, ?, ?)`,
          [userId, mismatchReason, clientIp, clientDevice, latitude, longitude]
        );

        try {
          await sendTelegramSecurityAlert({
            employeeName: currentUser.full_name || 'Staff Member',
            employeeEmail: currentUser.email || 'N/A',
            employeeId: currentUser.employee_id || 'Staff',
            employeeRole: currentUser.role || 'Staff',
            eventType: 'DEVICE_MISMATCH',
            reason: mismatchReason,
            overrideCode,
            clientIp,
            clientDevice,
            coords: latitude && longitude ? `[${parseFloat(latitude).toFixed(5)}, ${parseFloat(longitude).toFixed(5)}]` : undefined
          });
        } catch (tgErr) {
          console.warn('Telegram alert dispatch warning:', tgErr.message);
        }

        return res.status(423).json({
          error: 'Hardware Security Violation: Unregistered Device Detected',
          is_locked: true,
          userId: userId,
          reason: mismatchReason,
          eventType: 'DEVICE_MISMATCH'
        });
      } else if (!currentUser.bound_device_fingerprint) {
        // Auto-bind device on first punch if not bound yet
        await pool.query('UPDATE users SET bound_device_fingerprint = ? WHERE id = ?', [clientDevice, userId]);
      }
    }

    let lat = hasValidCoords ? parseFloat(latitude) : 0;
    let lng = hasValidCoords ? parseFloat(longitude) : 0;
    let distanceMeters = 0;
    let approvedFieldVisit = null;

    if (!isWorkFromHome && currentUser.role !== 'Admin') {
      const todayDateStr = getBusinessTodayStr();
      const istDateStr = todayDateStr;

      // 1. Fetch geoConfig for Office location
      const [geoRows] = await pool.query(
        `SELECT id, name, 
                CAST(latitude AS CHAR) as latitude, 
                CAST(longitude AS CHAR) as longitude, 
                radius_meters, is_active 
         FROM geo_config 
         WHERE id = 1 
         LIMIT 1`
      );
      const officeGeo = geoRows[0] || {
        name: 'Shm Technologies HQ',
        latitude: '17.81514200',
        longitude: '83.35707400',
        radius_meters: 200
      };

      const officeAllowedRadius = officeGeo.radius_meters || 500;
      const officeLat = parseFloat(officeGeo.latitude);
      const officeLng = parseFloat(officeGeo.longitude);
      const officeDistance = calculateDistanceInMeters(lat, lng, officeLat, officeLng);

      let isInsideGeo = false;
      let targetGeoName = officeGeo.name;
      distanceMeters = officeDistance;

      // Check A: Is employee inside the normal office geofence? (Office -> Office or Field -> Office)
      if (officeDistance <= officeAllowedRadius) {
        isInsideGeo = true;
        targetGeoName = officeGeo.name;
        distanceMeters = officeDistance;
      } else {
        // Check B: If outside office, check if there is an approved Field Visit matching current coordinates
        try {
          const [fieldRows] = await pool.query(
            `SELECT id, client_name, client_details, reason, 
                    CAST(latitude AS CHAR) as latitude, 
                    CAST(longitude AS CHAR) as longitude,
                    location_accuracy
             FROM field_visit_requests 
             WHERE user_id = ? 
               AND (
                 date = CURDATE() 
                 OR DATE(date) = CURDATE() 
                 OR date = ? 
                 OR DATE(date) = ? 
                 OR DATE_FORMAT(date, '%Y-%m-%d') = ? 
                 OR date = ?
                 OR DATE(date) = ?
                 OR DATE_FORMAT(date, '%Y-%m-%d') = ?
                 OR DATE_FORMAT(date, '%Y-%m-%d') = CURDATE()
               )
               AND status = 'Approved' 
             ORDER BY updated_at DESC`,
            [userId, todayDateStr, todayDateStr, todayDateStr, istDateStr, istDateStr, istDateStr]
          );

          for (const f of fieldRows) {
            const fLat = parseFloat(f.latitude);
            const fLng = parseFloat(f.longitude);
            if (!isNaN(fLat) && !isNaN(fLng)) {
              const fieldDist = calculateDistanceInMeters(lat, lng, fLat, fLng);
              const fieldAllowedRadius = Math.max(officeGeo.radius_meters || 500, parseFloat(f.location_accuracy) || 0, 500);
              if (fieldDist <= fieldAllowedRadius) {
                isInsideGeo = true;
                approvedFieldVisit = f;
                targetGeoName = `Approved Field Visit: ${f.client_name}`;
                distanceMeters = fieldDist;
                break;
              }
            }
          }
        } catch (fErr) {
          console.warn('Field visit query check notice on check-in:', fErr.message);
        }
      }

      // Geofence disabled by Admin/HR: record the location but do not enforce the perimeter
      if (!isInsideGeo && !isGeofenceEnforced(officeGeo)) {
        isInsideGeo = true;
      }

      if (!isInsideGeo) {
        // Imprecise / unknown-accuracy fix: ask for a retry instead of locking the account
        const fixAccuracy = parseGpsAccuracy(accuracy);
        if (!isConfidentlyOutsideGeofence(distanceMeters, fixAccuracy, officeAllowedRadius)) {
          return sendGpsRetry(res, { distanceMeters, accuracyMeters: fixAccuracy, radiusMeters: officeAllowedRadius, punchAction: 'check-in' });
        }

        const geoReason = `Out-of-Perimeter Geolocation: Attempted Punch-In from ${distanceMeters}m away from authorized perimeter (${targetGeoName}). Coordinates: [${lat.toFixed(5)}, ${lng.toFixed(5)}]`;

        // Lock account. DO NOT GENERATE CODE (code generated only after live face verification)
        await pool.query(
          `UPDATE users 
           SET status = 'Locked', 
               override_code = NULL, 
               override_code_expires_at = NULL,
               active_session_token = NULL 
           WHERE id = ?`,
          [userId]
        );

      await pool.query(
        `INSERT INTO security_alerts 
         (user_id, event_type, reason, attempted_ip, attempted_device, attempted_lat, attempted_lng) 
         VALUES (?, 'GEO_MISMATCH', ?, ?, ?, ?, ?)`,
        [userId, geoReason, clientIp, clientDevice, lat, lng]
      );

      // Notification #1: Telegram Alert (Informational Only - NO CODE)
      try {
        await sendTelegramSecurityAlert({
          employeeName: req.user.full_name || 'Staff Member',
          employeeEmail: req.user.email || 'N/A',
          employeeId: req.user.employee_id || 'Staff',
          employeeRole: req.user.role || 'Staff',
          eventType: 'GEOMISMATCH',
          reason: geoReason,
          overrideCode: null,
          clientIp,
          clientDevice,
          coords: `[${lat.toFixed(5)}, ${lng.toFixed(5)}]`
        });
      } catch (tgErr) {
        console.warn('Telegram alert dispatch warning:', tgErr.message);
      }

      // Notification #1: Email Alert (Informational Only - NO CODE)
      try {
        const adminEmails = await getAdminHrNotificationRecipients({
          roles: ['Admin', 'HR'],
          excludeUserId: userId,
          excludeEmail: req.user.email
        });

        if (adminEmails.length > 0) {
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

          await sendGeofenceMismatchAlertEmail({
            recipientEmails: adminEmails,
            employeeName: req.user.full_name || 'Staff Member',
            employeeId: req.user.employee_id || 'Staff',
            employeeRole: req.user.role,
            action: 'Punch-In',
            officeLocation: officeGeo.name || 'Shm Technologies HQ',
            allowedRadius: `${officeGeo.radius_meters}m`,
            distanceMeters,
            clientIp,
            clientDevice,
            requestDate,
            requestTime
          });
        }
      } catch (mailErr) {
        console.warn('Geofence mismatch alert email warning:', mailErr.message);
      }

      // Real-Time WebSocket Security Notifications
      try {
        emitToUser(userId, 'lockout:created', {
          userId,
          eventType: 'GEO_MISMATCH',
          isGeoMismatch: true,
          reason: geoReason,
          punchAction: 'check-in',
          distanceMeters,
          allowedRadius: officeGeo.radius_meters
        });
        emitToRoles(['Admin', 'HR'], 'security:alert', {
          userId,
          eventType: 'GEO_MISMATCH',
          employeeName: req.user.full_name,
          reason: geoReason,
          distanceMeters,
          allowedRadius: officeGeo.radius_meters
        });
      } catch (wsErr) {
        console.warn('[WEBSOCKET] Check-in geofence mismatch emission warning:', wsErr.message);
      }

      return res.status(423).json({
        error: 'Geo-Fence Security Violation: Dashboard Locked',
        is_locked: true,
        userId: userId,
        reason: geoReason,
        eventType: 'GEO_MISMATCH',
        punchAction: 'check-in',
        distanceMeters,
        allowedRadius: officeGeo.radius_meters
      });
    }
  }

    const todayStr = getBusinessTodayStr();
    const checkInLockName = `checkin_${userId}`;
    const lockConn = await pool.getConnection();
    let lockHeld = false;
    let result;
    let attendanceStatus = 'Present'; // On Time
    let approvedLateReqId = null;
    let lateRequestRaisedAt = null;
    try {
      const [[lockRow]] = await lockConn.query('SELECT GET_LOCK(?, 10) AS acquired', [checkInLockName]);
      lockHeld = Number(lockRow?.acquired) === 1;
      if (!lockHeld) {
        return res.status(409).json({ error: 'Another punch-in for your account is already being processed. Please wait a moment and refresh.' });
      }
      // Re-checked inside the per-user lock so concurrent/double punches cannot create duplicate rows.
      // One attendance session per day: calendar, payroll and the punch UI all read a single row per (user, date).
      const [existingAttendance] = await pool.query(
        'SELECT id, check_in_time, check_out_time FROM attendance WHERE user_id = ? AND date = ? ORDER BY check_in_time DESC LIMIT 1',
        [userId, todayStr]
      );

      if (existingAttendance.length > 0) {
        return res.status(400).json({
          error: existingAttendance[0].check_out_time
            ? 'You have already completed attendance (punched in and out) for today.'
            : 'You are already checked in for today.'
        });
      }

      // 4. Punch-In Timing Rules (Respects Assigned Shift's configurable timing policy or default schedule)

      // An Admin-approved Field Visit for today means the employee is working at the client:
      // always On Time, no Late Punch-In request needed (even after the cut-off).
      // Working time counts from when the field visit request was raised.
      let hasApprovedFieldVisitToday = Boolean(approvedFieldVisit);
      let fieldVisitRaisedAt = null;
      if (currentUser.role !== 'Admin') {
        try {
          const [[fv]] = await pool.query(
            `SELECT id, created_at FROM field_visit_requests
             WHERE user_id = ? AND DATE(date) = ? AND status = 'Approved'
             ORDER BY (id = ?) DESC, created_at ASC LIMIT 1`,
            [userId, todayStr, approvedFieldVisit?.id || 0]
          );
          if (fv) {
            hasApprovedFieldVisitToday = true;
            // Never later than now (guards against clock skew)
            if (fv.created_at && new Date(fv.created_at) <= new Date()) fieldVisitRaisedAt = fv.created_at;
          }
        } catch (fvErr) {
          console.warn('Field visit on-time check notice:', fvErr.message);
        }
      }

      if (currentUser.role !== 'Admin' && hasApprovedFieldVisitToday) {
        attendanceStatus = 'Present'; // On Time (approved field visit)
        lateRequestRaisedAt = fieldVisitRaisedAt; // check-in time = when the field visit request was raised
      } else if (currentUser.role !== 'Admin') {
        const activeShift = await getActiveShiftForUser(userId, todayStr);
        const evalResult = classifyAttendanceRecord(new Date(), activeShift, todayStr);

        if (evalResult.status === 'OutOfTime') {
          const [lateReqRows] = await pool.query(
            `SELECT id, status, COALESCE(raised_at, created_at) AS raised_at FROM attendance_requests 
             WHERE user_id = ? AND date = ? AND type = 'Late Punch-In' AND status = 'Approved' 
             LIMIT 1`,
            [userId, todayStr]
          );

          if (lateReqRows.length === 0) {
            const shiftLabel = activeShift ? `${activeShift.name} [${activeShift.start_time} – ${activeShift.end_time}]` : 'Standard Schedule';
            return res.status(403).json({
              error: `Normal punch-in closed after ${evalResult.cutoffTimeStr} (${shiftLabel}). Please submit a Late Punch-In Request to Admin.`,
              requiresLateRequest: true,
              shiftName: activeShift?.name || 'Standard Schedule',
              cutoffTime: evalResult.cutoffTimeStr,
              currentTime: new Date()
            });
          }

          attendanceStatus = 'Late';
          approvedLateReqId = lateReqRows[0].id;
          lateRequestRaisedAt = lateReqRows[0].raised_at; // working time counts from when the request was raised
        } else if (evalResult.status === 'Late') {
          attendanceStatus = 'Late';
        } else {
          attendanceStatus = 'Present'; // On Time
        }
      }

      const attendanceNotes = approvedFieldVisit ? `Field Visit: ${approvedFieldVisit.client_name}` : null;

      // status_override = 1 pins the field-visit "On Time" status so shift rules (calendar, payroll) don't re-mark it Late
      [result] = await pool.query(
        `INSERT INTO attendance
         (user_id, date, check_in_time, device_fingerprint, ip_address, latitude, longitude, distance_from_office, status, notes, status_override)
         VALUES (?, ?, COALESCE(?, NOW()), ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, todayStr, lateRequestRaisedAt, clientDevice, clientIp, lat, lng, distanceMeters, attendanceStatus,
         lateRequestRaisedAt
           ? [attendanceNotes, hasApprovedFieldVisitToday
               ? 'Check-in time taken from when the field visit request was raised'
               : 'Check-in time taken from approved late punch-in request'].filter(Boolean).join(' · ')
           : attendanceNotes,
         hasApprovedFieldVisitToday ? 1 : 0]
      );

      // If an approved late request was used, mark it Completed
      if (approvedLateReqId) {
        await pool.query("UPDATE attendance_requests SET status = 'Completed' WHERE id = ?", [approvedLateReqId]);
      }
    } finally {
      if (lockHeld) {
        await lockConn.query('SELECT RELEASE_LOCK(?)', [checkInLockName]).catch(() => {});
      }
      lockConn.release();
    }

    // 5. Save/Replace Live Daily Punch-In Photo for Staff, Interns, Accountant & HR (ONLY on successful check-in)
    let photoSaveRes = null;
    if (currentUser.role !== 'Admin') {
      const primaryPhoto = (Array.isArray(images) && images[0]) || image;
      if (primaryPhoto) {
        try {
          photoSaveRes = await saveDailyPunchInPhoto({
            userId,
            role: currentUser.role,
            imageBase64: primaryPhoto,
            dateStr: todayStr
          });
        } catch (photoErr) {
          console.error('Daily punch-in photo storage notice:', photoErr.message);
        }
      }
    }

    // The time actually stored (an approved late request back-dates it to when the request was raised)
    let storedCheckIn = new Date();
    try {
      const [[stored]] = await pool.query('SELECT check_in_time FROM attendance WHERE id = ?', [result.insertId]);
      if (stored?.check_in_time) storedCheckIn = new Date(stored.check_in_time);
    } catch { /* fall back to now */ }

    // Emit real-time WebSocket event AFTER DB commit and photo persistence
    try {
      const punchPhotoUrl = photoSaveRes?.photoUrl || getPunchInPhotoUrl(userId, todayStr);

      emitToRoles(['Admin', 'HR'], 'attendance:punch-in', {
        userId,
        user_id: userId,
        // Admin/HR need the record id to correct the check-in from the live feed
        attendance_id: result.insertId,
        employee_id: currentUser.employee_id,
        full_name: currentUser.full_name,
        role: currentUser.role,
        designation: currentUser.designation,
        check_in_time: storedCheckIn.toISOString(),
        punch_in_time: storedCheckIn.toISOString(),
        status: attendanceStatus,
        isLate: attendanceStatus === 'Late',
        date: todayStr,
        distance_from_office: distanceMeters,
        photo_url: punchPhotoUrl,
        daily_punch_in_photo_url: punchPhotoUrl
      });
      emitToUser(userId, 'attendance:punch-in', {
        check_in_time: storedCheckIn.toISOString(),
        punch_in_time: storedCheckIn.toISOString(),
        status: attendanceStatus,
        isLate: attendanceStatus === 'Late',
        date: todayStr
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Check-in emission notice:', wsErr.message);
    }

    res.json({
      message: `Checked in successfully! Status: ${attendanceStatus === 'Present' ? 'On Time' : 'Late'} (${distanceMeters}m from office).`,
      attendanceId: result.insertId,
      checkInTime: storedCheckIn,
      status: attendanceStatus,
      distanceMeters
    });

  } catch (err) {
    console.error('Check-in error:', err);
    res.status(500).json({ error: 'Check-in failed. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 2. POST /api/attendance/check-out
// Validates Geolocation, Device Binding, Biometrics & 8-Hour Rule
// ----------------------------------------------------------------
router.post('/check-out', authenticateToken, punchLimiter, async (req, res) => {
  const { latitude, longitude, accuracy, deviceFingerprint, image, images } = req.body;
  const userId = req.user.id;
  const clientIp = getClientIp(req);
  const clientDevice = resolveClientDevice(req, deviceFingerprint);
  const todayStr = getBusinessTodayStr();

  try {
    const [userRows] = await pool.query(
      'SELECT id, full_name, email, role, is_face_enrolled, bound_device_fingerprint, work_mode FROM users WHERE id = ?',
      [userId]
    );
    const currentUser = userRows[0] || {};

    if (isSystemAdministrator(currentUser)) {
      return res.status(403).json({ error: 'Attendance is not recorded for the System Administrator.', code: 'ADMIN_NO_ATTENDANCE' });
    }

    // 1. Device Security Verification on checkout (Staff, Intern & Accountant ONLY - SKIP FOR HR & ADMIN)
    const isDeviceRestrictedRole = currentUser.role === 'Staff' || currentUser.role === 'Intern' || currentUser.role === 'Accountant';
    if (isDeviceRestrictedRole) {
      if (currentUser.bound_device_fingerprint && currentUser.bound_device_fingerprint !== clientDevice) {
        const mismatchReason = `Unrecognized device checkout attempted [${clientDevice.slice(0, 10)}...]. Expected bound machine [${currentUser.bound_device_fingerprint?.slice(0, 10)}...].`;

        await pool.query(
          `UPDATE users 
           SET status = 'Locked', 
               active_session_token = NULL 
           WHERE id = ?`,
          [userId]
        );
        try {
          emitToUser(userId, 'lockout:created', {
            userId,
            eventType: 'DEVICE_MISMATCH',
            isDeviceMismatch: true,
            reason: mismatchReason,
            punchAction: 'check-out'
          });
          emitToRoles(['Admin', 'HR'], 'security:alert', {
            userId,
            eventType: 'DEVICE_MISMATCH',
            employeeName: currentUser.full_name,
            reason: mismatchReason
          });
        } catch (wsErr) {
          console.warn('[WEBSOCKET] Check-out device mismatch emission warning:', wsErr.message);
        }

        return res.status(423).json({
          error: 'Hardware Security Violation: Unregistered Device Detected on Check-Out',
          is_locked: true,
          userId: userId,
          reason: mismatchReason,
          eventType: 'DEVICE_MISMATCH'
        });
      }
    }

    // 2. Geolocation Validation on checkout
    const hasValidCoords = latitude !== undefined && longitude !== undefined && latitude !== null && longitude !== null && !isNaN(parseFloat(latitude)) && !isNaN(parseFloat(longitude));
    const isWorkFromHome = isUserWorkFromHome(currentUser.work_mode);

    if (!isWorkFromHome && currentUser.role !== 'Admin' && !hasValidCoords) {
      return res.status(400).json({ error: 'Geolocation coordinates (latitude & longitude) are required for onsite attendance punch-out.' });
    }

    let lat = hasValidCoords ? parseFloat(latitude) : 0;
    let lng = hasValidCoords ? parseFloat(longitude) : 0;
    let distanceMeters = 0;

    if (!isWorkFromHome && currentUser.role !== 'Admin') {
      const todayDateStr = getBusinessTodayStr();
      const istDateStr = todayDateStr;

      // 1. Fetch geoConfig for Office location
      const [geoRows] = await pool.query(
        `SELECT id, name, 
                CAST(latitude AS CHAR) as latitude, 
                CAST(longitude AS CHAR) as longitude, 
                radius_meters, is_active 
         FROM geo_config 
         WHERE id = 1 
         LIMIT 1`
      );
      const officeGeo = geoRows[0] || {
        name: 'Shm Technologies HQ',
        latitude: '17.81514200',
        longitude: '83.35707400',
        radius_meters: 200
      };

      const officeAllowedRadius = officeGeo.radius_meters || 500;
      const officeLat = parseFloat(officeGeo.latitude);
      const officeLng = parseFloat(officeGeo.longitude);
      const officeDistance = calculateDistanceInMeters(lat, lng, officeLat, officeLng);

      let isInsideGeo = false;
      let targetGeoName = officeGeo.name;
      distanceMeters = officeDistance;

      // Check A: Is employee inside the normal office geofence? (Field -> Office or Office -> Office)
      if (officeDistance <= officeAllowedRadius) {
        isInsideGeo = true;
        targetGeoName = officeGeo.name;
        distanceMeters = officeDistance;
      } else {
        // Check B: If outside office, check if there is an approved Field Visit matching current coordinates
        try {
          const [fieldRows] = await pool.query(
            `SELECT id, client_name, client_details, reason, 
                    CAST(latitude AS CHAR) as latitude, 
                    CAST(longitude AS CHAR) as longitude,
                    location_accuracy
             FROM field_visit_requests 
             WHERE user_id = ? 
               AND (
                 date = CURDATE() 
                 OR DATE(date) = CURDATE() 
                 OR date = ? 
                 OR DATE(date) = ? 
                 OR DATE_FORMAT(date, '%Y-%m-%d') = ? 
                 OR date = ?
                 OR DATE(date) = ?
                 OR DATE_FORMAT(date, '%Y-%m-%d') = ?
                 OR DATE_FORMAT(date, '%Y-%m-%d') = CURDATE()
               )
               AND status = 'Approved' 
             ORDER BY updated_at DESC`,
            [userId, todayDateStr, todayDateStr, todayDateStr, istDateStr, istDateStr, istDateStr]
          );

          for (const f of fieldRows) {
            const fLat = parseFloat(f.latitude);
            const fLng = parseFloat(f.longitude);
            if (!isNaN(fLat) && !isNaN(fLng)) {
              const fieldDist = calculateDistanceInMeters(lat, lng, fLat, fLng);
              const fieldAllowedRadius = Math.max(officeGeo.radius_meters || 500, parseFloat(f.location_accuracy) || 0, 500);
              if (fieldDist <= fieldAllowedRadius) {
                isInsideGeo = true;
                targetGeoName = `Approved Field Visit: ${f.client_name}`;
                distanceMeters = fieldDist;
                break;
              }
            }
          }
        } catch (fErr) {
          console.warn('Field visit query check notice on check-out:', fErr.message);
        }
      }

      // Geofence disabled by Admin/HR: record the location but do not enforce the perimeter
      if (!isInsideGeo && !isGeofenceEnforced(officeGeo)) {
        isInsideGeo = true;
      }

      if (!isInsideGeo) {
        // Imprecise / unknown-accuracy fix: ask for a retry instead of locking the account
        const fixAccuracy = parseGpsAccuracy(accuracy);
        if (!isConfidentlyOutsideGeofence(distanceMeters, fixAccuracy, officeAllowedRadius)) {
          return sendGpsRetry(res, { distanceMeters, accuracyMeters: fixAccuracy, radiusMeters: officeAllowedRadius, punchAction: 'check-out' });
        }

        const geoReason = `Out-of-Perimeter Geolocation on Check-Out: Attempted from ${distanceMeters}m away from authorized perimeter (${targetGeoName}). Coordinates: [${lat.toFixed(5)}, ${lng.toFixed(5)}]`;

        // Lock account. DO NOT GENERATE CODE (code generated only after live face verification)
        await pool.query(
          `UPDATE users 
           SET status = 'Locked', 
               override_code = NULL, 
               override_code_expires_at = NULL,
               active_session_token = NULL 
           WHERE id = ?`,
          [userId]
        );

        await pool.query(
          `INSERT INTO security_alerts 
           (user_id, event_type, reason, attempted_ip, attempted_device, attempted_lat, attempted_lng) 
           VALUES (?, 'GEO_MISMATCH', ?, ?, ?, ?, ?)`,
          [userId, geoReason, clientIp, clientDevice, lat, lng]
        );

        // Notification #1: Telegram Alert (Informational Only - NO CODE)
        try {
          await sendTelegramSecurityAlert({
            employeeName: currentUser.full_name || 'Staff Member',
            employeeEmail: currentUser.email || 'N/A',
            employeeId: currentUser.employee_id || 'Staff',
            employeeRole: currentUser.role || 'Staff',
            eventType: 'GEOMISMATCH',
            reason: geoReason,
            overrideCode: null,
            clientIp,
            clientDevice,
            coords: `[${lat.toFixed(5)}, ${lng.toFixed(5)}]`
          });
        } catch (tgErr) {
          console.warn('Telegram alert dispatch warning:', tgErr.message);
        }

        // Notification #1: Email Alert (Informational Only - NO CODE)
        try {
          const adminEmails = await getAdminHrNotificationRecipients({
            roles: ['Admin', 'HR'],
            excludeUserId: userId,
            excludeEmail: currentUser.email
          });

          if (adminEmails.length > 0) {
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

            await sendGeofenceMismatchAlertEmail({
              recipientEmails: adminEmails,
              employeeName: currentUser.full_name || 'Staff Member',
              employeeId: currentUser.employee_id || 'Staff',
              employeeRole: currentUser.role,
              action: 'Punch-Out',
              officeLocation: officeGeo.name || 'Shm Technologies HQ',
              allowedRadius: `${officeGeo.radius_meters}m`,
              distanceMeters,
              clientIp,
              clientDevice,
              requestDate,
              requestTime
            });
          }
        } catch (mailErr) {
          console.warn('Geofence mismatch alert email warning:', mailErr.message);
        }

        // Real-Time WebSocket Security Notifications
        try {
          emitToUser(userId, 'lockout:created', {
            userId,
            eventType: 'GEO_MISMATCH',
            isGeoMismatch: true,
            reason: geoReason,
            punchAction: 'check-out',
            distanceMeters,
            allowedRadius: officeGeo.radius_meters
          });
          emitToRoles(['Admin', 'HR'], 'security:alert', {
            userId,
            eventType: 'GEO_MISMATCH',
            employeeName: currentUser.full_name,
            reason: geoReason,
            distanceMeters,
            allowedRadius: officeGeo.radius_meters
          });
        } catch (wsErr) {
          console.warn('[WEBSOCKET] Check-out geofence mismatch emission warning:', wsErr.message);
        }

        return res.status(423).json({
          error: 'Geo-Fence Security Violation: Dashboard Locked on Check-Out',
          is_locked: true,
          userId: userId,
          reason: geoReason,
          eventType: 'GEO_MISMATCH',
          punchAction: 'check-out',
          distanceMeters,
          allowedRadius: officeGeo.radius_meters
        });
      }
    }

    // 3. Biometric verification on checkout for Staff, Intern, Accountant & HR
    if (currentUser.role !== 'Admin' && currentUser.is_face_enrolled) {
      // Fetch authoritative template from face_templates table (support both -wasm and default schema model names)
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

      let storedEmbedding = null;
      if (templateRows.length > 0 && templateRows[0].embedding) {
        const raw = templateRows[0].embedding;
        if (Array.isArray(raw) && raw.length === EMBEDDING_DIMENSION) {
          storedEmbedding = raw;
        } else if (typeof raw === 'string') {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
              storedEmbedding = parsed;
            }
          } catch { /* best-effort; failure is non-fatal */ }
        } else if (Buffer.isBuffer(raw)) {
          try {
            const parsed = JSON.parse(raw.toString('utf8'));
            if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
              storedEmbedding = parsed;
            }
          } catch { /* best-effort; failure is non-fatal */ }
        }
      }


      if (!storedEmbedding) {
        return res.status(400).json({
          error: 'Enrolled biometric template is missing or requires re-enrollment. Please re-enroll your Face ID in Profile / Settings.',
          requiresEnrollment: true
        });
      }

      const punchFrames = Array.isArray(images) && images.length > 0 ? images : (image ? [image] : []);

      if (punchFrames.length === 0) {
        return res.status(400).json({
          error: 'Live face camera frame is required for biometric checkout verification.'
        });
      }

      // Strict server-authoritative multi-frame verification on checkout
      let verifyRes;
      if (punchFrames.length >= 3) {
        verifyRes = await verifyMultiFrame(storedEmbedding, punchFrames, DEFAULT_EUCLIDEAN_THRESHOLD, { claimedUserId: userId });
      } else {
        verifyRes = await verify1to1(storedEmbedding, punchFrames[0], DEFAULT_EUCLIDEAN_THRESHOLD, { claimedUserId: userId });
      }

      if (!verifyRes.success || !verifyRes.verified) {
        return res.status(403).json({
          error: `Biometric Identity Mismatch: ${verifyRes.error || verifyRes.reason || 'Facial verification failed'}. Checkout rejected.`,
          distance: verifyRes.distance,
          similarityScore: verifyRes.similarityScore,
          threshold: verifyRes.threshold,
          faceMismatch: true
        });
      }
    }

    const [rows] = await pool.query(
      'SELECT id, check_in_time, check_out_time, status FROM attendance WHERE user_id = ? AND date = ? ORDER BY check_in_time DESC LIMIT 1',
      [userId, todayStr]
    );

    // Business date the open session belongs to (yesterday for an overnight shift checked out after midnight)
    let attendanceDateStr = todayStr;
    let record = rows[0] || null;
    if (!record || record.check_out_time) {
      const overnight = await findOpenOvernightRecord(userId, todayStr);
      if (overnight) {
        record = overnight.record;
        attendanceDateStr = overnight.dateStr;
      }
    }

    if (!record) {
      return res.status(400).json({ error: 'No active check-in record found for today.' });
    }

    if (record.check_out_time) {
      return res.status(400).json({ error: 'You have already checked out today.' });
    }

    const checkInDate = new Date(record.check_in_time);
    const now = new Date();
    const diffHours = ((now - checkInDate) / (1000 * 60 * 60)).toFixed(2);

    // 4. Shift Duration / Shift-Hours Rule for Employee / Intern / HR / Accountant
    let approvedEarlyReqId = null;
    if (currentUser.role !== 'Admin') {
      const activeShift = await getActiveShiftForUser(userId, attendanceDateStr);
      const requiredHours = activeShift ? (activeShift.duration_hours || 8) : 8;
      const eligibleCheckoutTime = new Date(checkInDate.getTime() + requiredHours * 60 * 60 * 1000);
      const isBeforeEligible = now < eligibleCheckoutTime;

      if (isBeforeEligible) {
        const [earlyReqRows] = await pool.query(
          `SELECT id, requested_time, status FROM attendance_requests 
           WHERE user_id = ? AND date = ? AND type = 'Early Check-Out' AND status = 'Approved' 
           LIMIT 1`,
          [userId, attendanceDateStr]
        );

        if (earlyReqRows.length === 0) {
          const shiftNotice = activeShift ? ` (Shift: ${activeShift.name} [${requiredHours}h])` : '';
          return res.status(403).json({
            error: `Normal checkout is available ${requiredHours} hours after check-in (${eligibleCheckoutTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})${shiftNotice}. Please submit an Early Check-Out Request to Admin.`,
            requiresEarlyRequest: true,
            eligibleCheckoutTime,
            shiftName: activeShift?.name
          });
        }

        approvedEarlyReqId = earlyReqRows[0].id;
      }
    }

    const [checkoutResult] = await pool.query(
      'UPDATE attendance SET check_out_time = NOW(), working_hours = ? WHERE id = ? AND check_out_time IS NULL',
      [diffHours, record.id]
    );
    if (checkoutResult.affectedRows === 0) {
      return res.status(400).json({ error: 'You have already checked out today.' });
    }

    if (approvedEarlyReqId) {
      await pool.query("UPDATE attendance_requests SET status = 'Completed' WHERE id = ?", [approvedEarlyReqId]);
    }

    // Emit real-time punch-out event
    try {
      emitToRoles(['Admin', 'HR'], 'attendance:punch-out', {
        userId,
        employee_id: currentUser.employee_id,
        full_name: currentUser.full_name,
        role: currentUser.role,
        check_out_time: now,
        working_hours: diffHours,
        status: record.status || 'Present',
        date: attendanceDateStr
      });
      emitToUser(userId, 'attendance:punch-out', {
        check_out_time: now,
        working_hours: diffHours,
        date: attendanceDateStr
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Check-out emission notice:', wsErr.message);
    }

    res.json({
      message: `Checked out successfully! Total working hours: ${diffHours} hrs.`,
      checkOutTime: now,
      workingHours: diffHours
    });

  } catch (err) {
    console.error('Check-out error:', err);
    res.status(500).json({ error: 'Check-out failed. Please try again later.' });
  }
});

// ----------------------------------------------------------------
// 3. GET /api/attendance/today
// ----------------------------------------------------------------
router.get('/today', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const todayStr = getBusinessTodayStr();

  try {
    const [rows] = await pool.query(
      'SELECT * FROM attendance WHERE user_id = ? AND date = ? ORDER BY check_in_time DESC LIMIT 1',
      [userId, todayStr]
    );

    // Overnight shift still open from yesterday (after midnight): show that session so it can be punched out
    let record = rows[0] || null;
    let attendanceDateStr = todayStr;
    if (!record) {
      const overnight = await findOpenOvernightRecord(userId, todayStr, '*');
      if (overnight) {
        record = overnight.record;
        attendanceDateStr = overnight.dateStr;
      }
    }

    // Fetch the session date's approved/pending attendance requests
    const [reqRows] = await pool.query(
      `SELECT * FROM attendance_requests 
       WHERE user_id = ? AND date = ? 
       ORDER BY created_at DESC`,
      [userId, attendanceDateStr]
    );

    let eligibleCheckoutTime = null;
    if (record && record.check_in_time) {
      const activeShift = await getActiveShiftForUser(userId, attendanceDateStr);
      const reqHours = activeShift ? (activeShift.duration_hours || 8) : 8;
      const checkInDate = new Date(record.check_in_time);
      eligibleCheckoutTime = new Date(checkInDate.getTime() + reqHours * 60 * 60 * 1000);
    }

    const lateRequest = reqRows.find(r => r.type === 'Late Punch-In');
    const earlyRequest = reqRows.find(r => r.type === 'Early Check-Out');

    res.json({
      attendance: record,
      attendanceDate: attendanceDateStr,
      isOvernightCarryover: attendanceDateStr !== todayStr,
      serverTime: new Date(),
      eligibleCheckoutTime,
      lateRequest: lateRequest || null,
      earlyRequest: earlyRequest || null
    });
  } catch (err) {
    console.error('Error fetching today attendance:', err);
    res.status(500).json({ error: 'Error fetching today attendance.' });
  }
});

// ----------------------------------------------------------------
// 4. GET /api/attendance/calendar
// Month summary counts for calendar format (All Staff & Interns)
// ----------------------------------------------------------------
// Admin/HR only: the only callers are AdminOverview & AttendanceLog (no employee page uses it)
router.get('/calendar', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { month } = req.query; // YYYY-MM
  const monthTarget = (typeof month === 'string' && /^\d{4}-\d{2}$/.test(month)) ? month : getBusinessTodayStr().slice(0, 7);

  try {
    const [rows] = await pool.query(
      `SELECT a.date, COUNT(DISTINCT a.user_id) as present_count
       FROM attendance a
       JOIN users u ON a.user_id = u.id
       WHERE DATE_FORMAT(a.date, '%Y-%m') = ? 
         AND (u.status != 'Terminated' OR u.status IS NULL)
         AND u.role IN ('Staff', 'Intern', 'Accountant', 'HR')
       GROUP BY a.date`,
      [monthTarget]
    );

    // Total active workforce count (All Staff, Interns, Accountant & HR - Admin excluded)
    const [userCount] = await pool.query(
      "SELECT COUNT(*) as total_active FROM users WHERE (status != 'Terminated' OR status IS NULL) AND role IN ('Staff', 'Intern', 'Accountant', 'HR')"
    );

    // Sundays and company holidays are not counted as attendance days
    const holidayDates = new Set((await getCompanyHolidaysForYear(parseInt(monthTarget.slice(0, 4), 10))).map(h => h.date));
    const calendarMap = {};
    rows.forEach(r => {
      const dateStr = typeof r.date === 'string' ? r.date : new Date(r.date).toISOString().split('T')[0];
      if (isSundayStr(dateStr) || holidayDates.has(dateStr)) return;
      calendarMap[dateStr] = r.present_count;
    });

    res.json({
      month: monthTarget,
      totalEmployees: userCount[0]?.total_active || 0,
      presenceByDate: calendarMap
    });
  } catch (err) {
    console.error('Error fetching calendar summary:', err);
    res.status(500).json({ error: 'Error fetching calendar summary.' });
  }
});

// ----------------------------------------------------------------
// ----------------------------------------------------------------
// 5. GET /api/attendance/daily-details
// Returns: Present employees with punch timestamps, device IDs, AND connected tasks/reports worked on; + Absent employees list (All Staff & Interns)
// ----------------------------------------------------------------
// Admin/HR only: exposes IP, device fingerprint, coordinates and task reports for every employee
router.get('/daily-details', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { date } = req.query; // YYYY-MM-DD
  const targetDate = (typeof date === 'string' && date) ? date : getBusinessTodayStr();

  try {
    // 1. Fetch all active workforce (All Staff, Interns, Accountant & HR - Admin excluded)
    const [allActiveUsers] = await pool.query(
      `SELECT id, full_name, email, role, designation, employee_id, avatar_url, status 
       FROM users 
       WHERE (status != 'Terminated' OR status IS NULL) 
         AND role IN ('Staff', 'Intern', 'Accountant', 'HR') 
       ORDER BY full_name ASC`
    );

    // 2. Fetch attendance logs for targetDate (All Staff, Interns, Accountant & HR)
    const [attendanceRows] = await pool.query(
      `SELECT a.*, u.full_name, u.email, u.role, u.designation, u.employee_id, u.avatar_url
       FROM attendance a
       JOIN users u ON a.user_id = u.id
       WHERE a.date = ? 
         AND (u.status != 'Terminated' OR u.status IS NULL)
         AND u.role IN ('Staff', 'Intern', 'Accountant', 'HR')
       ORDER BY a.check_in_time ASC`,
      [targetDate]
    );

    // 3. Fetch task reports / work submitted on that date
    const [taskReports] = await pool.query(
      `SELECT r.id, r.user_id, r.task_id, r.report_text, r.admin_remarks, r.created_at,
              t.title as task_title, t.priority as task_priority, t.status as task_status
       FROM task_reports r
       LEFT JOIN tasks t ON r.task_id = t.id
       WHERE DATE(r.created_at) = ?`,
      [targetDate]
    );

    // Group tasks/reports by user_id
    const userTasksMap = {};
    taskReports.forEach(tr => {
      if (!userTasksMap[tr.user_id]) userTasksMap[tr.user_id] = [];
      userTasksMap[tr.user_id].push(tr);
    });

    const presentUserIds = new Set(attendanceRows.map(a => a.user_id));
    const isPrivilegedUser = req.user && (req.user.role === 'Admin' || req.user.role === 'HR');

    // Compile present list with shift classification, connected task work & authorized punch-in image URL for Admins and HR
    const presentEmployees = await Promise.all(attendanceRows.map(async (att) => {
      const activeShift = await getActiveShiftForUser(att.user_id, targetDate);
      const classification = classifyAttendanceRecord(att.check_in_time, activeShift, targetDate);
      const isLate = resolveIsLate(att, classification);

      return {
        ...att,
        status: isLate ? 'Late' : 'Present',
        status_detail: Number(att.status_override) === 1 ? (isLate ? 'Late' : 'Present') : classification.status,
        isLate,
        isOutOfTime: classification.isOutOfTime,
        punch_in_time: att.check_in_time || null,
        // Punch-in photos are stored per employee per day, so the file is found from the record itself
        daily_punch_in_photo_url: isPrivilegedUser ? getPunchInPhotoUrl(att.user_id, targetDate) : null,
        work_done: userTasksMap[att.user_id] || []
      };
    }));

    // Compile absent list (active Staff/Interns who did not punch in)
    const absentEmployees = allActiveUsers.filter(u => !presentUserIds.has(u.id));

    // Holiday (Sunday or company holiday): attendance is not considered for this date
    const holiday = await getHolidayForDate(targetDate);
    if (holiday) {
      return res.json({
        date: targetDate,
        totalActive: allActiveUsers.length,
        presentCount: 0,
        absentCount: 0,
        isHoliday: true,
        holiday,
        ignoredCheckIns: presentEmployees.length,
        presentEmployees: presentEmployees.map(p => ({ ...p, ignoredForHoliday: true })),
        absentEmployees: []
      });
    }

    res.json({
      date: targetDate,
      totalActive: allActiveUsers.length,
      presentCount: presentEmployees.length,
      absentCount: absentEmployees.length,
      isHoliday: false,
      holiday: null,
      presentEmployees,
      absentEmployees
    });

  } catch (err) {
    console.error('Daily attendance details error:', err);
    res.status(500).json({ error: 'Error fetching daily details.' });
  }
});

// ----------------------------------------------------------------
// 6. GET /api/attendance/today-punch-ins
// Admin & HR: Fetch today's punch-in images & details across all active roles
// ----------------------------------------------------------------
router.get('/today-punch-ins', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const todayStr = getBusinessTodayStr();
    const records = await getTodayPunchInRecords(todayStr);
    const holiday = await getHolidayForDate(todayStr);
    res.json({
      date: todayStr,
      count: holiday ? 0 : records.length,
      isHoliday: Boolean(holiday),
      holiday,
      punchIns: records
    });
  } catch (err) {
    console.error('Error fetching today punch-in records:', err);
    res.status(500).json({ error: 'Error fetching today punch-in records.' });
  }
});

// ----------------------------------------------------------------
// 7b. GET /api/attendance/daily-photo/:userId/:date
// Protected: Stream live captured punch-in photo by userId & date
// Accessible by Admin, HR, or the employee themselves
// ----------------------------------------------------------------
router.get('/daily-photo/:userId/:date', async (req, res) => {
  const token = req.cookies?.shm_session || bearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Access token required to view biometric punch photo' });
  }

  try {
    const session = await resolveSessionUser(token);
    if (!session.user) {
      return res.status(session.status || 401).json({ error: session.error || 'Invalid or expired authorization token' });
    }
    if (session.user.status === 'Suspended') {
      return res.status(403).json({ error: 'Account is not active' });
    }

    const isPrivileged = session.user.role === 'Admin' || session.user.role === 'HR';
    const isOwner = String(session.user.id) === String(req.params.userId);
    if (!isPrivileged && !isOwner) {
      return res.status(403).json({ error: 'Access denied: You cannot view another employee\'s punch photo' });
    }
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authorization token' });
  }

  if (!isValidDateStr(String(req.params.date))) {
    return res.status(404).json({ error: 'Daily punch-in image not found' });
  }

  try {
    const photoPath = getPunchInPhotoPath(req.params.userId, req.params.date);
    if (!photoPath) {
      return res.status(404).json({ error: 'Daily punch-in image not found' });
    }

    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=60');
    return res.sendFile(photoPath);
  } catch (err) {
    console.error('Error serving daily punch photo:', err);
    return res.status(500).json({ error: 'Error reading daily punch photo' });
  }
});

// ----------------------------------------------------------------
// 8. GET /api/attendance/realtime-stream
// Admin-only: Server-Sent Events (SSE) stream for live punch-in events
// ----------------------------------------------------------------
router.get('/realtime-stream', async (req, res) => {
  // Cookie / Bearer only: a ?token= query parameter would leak the session into access logs and history
  const token = req.cookies?.shm_session || bearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Access token required for realtime stream' });
  }

  let streamUserId;
  try {
    const session = await resolveSessionUser(token);
    if (!session.user) {
      return res.status(session.status || 401).json({ error: session.error || 'Invalid authorization token' });
    }
    if (session.user.role !== 'Admin' && session.user.role !== 'HR') {
      return res.status(403).json({ error: 'Real-time attendance stream restricted to Admin and HR' });
    }
    if (session.user.role !== 'Admin' && (session.user.status === 'Locked' || session.user.status === 'Suspended')) {
      return res.status(423).json({ error: 'Account locked' });
    }
    streamUserId = session.user.id;
  } catch {
    return res.status(401).json({ error: 'Invalid authorization token' });
  }

  // Cap open streams per account and overall (a 429 stops EventSource from retrying; the WebSocket feed remains)
  if (res.writableEnded || res.destroyed || req.socket?.destroyed) return;
  const releaseSlot = punchStreamSlots.acquire(`u:${streamUserId}`);
  if (!releaseSlot) {
    return res.status(429).json({ error: 'Too many live attendance streams are open for this account. Close other tabs and reload.' });
  }
  res.on('close', releaseSlot);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });

  res.write(`data: ${JSON.stringify({ type: 'CONNECTED', timestamp: new Date().toISOString() })}\n\n`);
  addAdminSSEClient(res);
});

// ----------------------------------------------------------------
// 9. GET /api/attendance/logs (Legacy/Table view support)
// ----------------------------------------------------------------
router.get('/logs', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const date = typeof req.query.date === 'string' ? req.query.date : undefined;
  const userId = typeof req.query.userId === 'string' ? req.query.userId : undefined;

  try {
    let query = `
      SELECT a.id, a.user_id, a.date, a.check_in_time, a.check_out_time, 
             a.working_hours, a.device_fingerprint, a.ip_address, 
             a.latitude, a.longitude, a.distance_from_office, a.status, a.notes,
             u.full_name, u.email, u.role, u.employee_id
      FROM attendance a
      JOIN users u ON a.user_id = u.id
      WHERE u.role IN ('Staff', 'Intern')
    `;
    const params = [];

    if (date) {
      query += ` AND a.date = ?`;
      params.push(date);
    }
    if (userId) {
      query += ` AND a.user_id = ?`;
      params.push(userId);
    }

    query += ` ORDER BY a.check_in_time DESC LIMIT 200`;

    const [rows] = await pool.query(query, params);
    res.json({ logs: rows });
  } catch (err) {
    console.error('Error fetching logs:', err);
    res.status(500).json({ error: 'Error fetching logs.' });
  }
});

// ----------------------------------------------------------------
// 9B. PUT /api/attendance/:id/adjust   (Admin/HR)
// Correct a recorded check-in: punch-in time (HH:MM, IST) and/or status.
//   body: { checkInTime?: 'HH:MM', status?: 'auto' | 'Present' | 'Late', note?: string }
//   status 'auto'  -> re-classify from the employee's shift for the (new) time
//   status Present/Late -> Admin/HR override that wins over shift rules
// ----------------------------------------------------------------
router.put('/:id/adjust', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const attendanceId = parseInt(req.params.id, 10);
  const { checkInTime, status, note } = req.body || {};
  if (!Number.isInteger(attendanceId) || attendanceId <= 0) return res.status(400).json({ error: 'Invalid attendance record.' });
  if (checkInTime === undefined && status === undefined) return res.status(400).json({ error: 'Nothing to change.' });
  if (checkInTime !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(checkInTime))) return res.status(400).json({ error: 'Punch-in time must be HH:MM (24-hour).' });
  if (status !== undefined && !['auto', 'Present', 'Late'].includes(status)) return res.status(400).json({ error: 'Status must be auto, Present or Late.' });
  const cleanNote = note ? String(note).trim().slice(0, 255) : null;

  try {
    await ensureAttendanceAdjustColumns();
    const [rows] = await pool.query(
      `SELECT a.id, a.user_id, DATE_FORMAT(a.date, '%Y-%m-%d') AS date_str,
              DATE_FORMAT(a.check_in_time, '%H:%i') AS in_hm, a.check_out_time, a.status, a.status_override,
              u.role AS user_role
       FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.id = ? LIMIT 1`,
      [attendanceId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Attendance record not found.' });
    const rec = rows[0];
    if ((rec.user_role === 'HR' || rec.user_role === 'Admin') && req.user.role !== 'Admin') return res.status(403).json({ error: `Only Admins can adjust ${rec.user_role} attendance.` });
    if (rec.user_id === req.user.id) return res.status(403).json({ error: 'You can’t adjust your own attendance.' });

    const newHm = checkInTime !== undefined ? String(checkInTime) : rec.in_hm;
    const newCheckIn = `${rec.date_str} ${newHm}:00`; // IST wall-clock (DB session is +05:30)

    // Not in the future, and before any recorded check-out
    const todayStr = getBusinessTodayStr();
    if (rec.date_str === todayStr) {
      const [[{ now_hm }]] = await pool.query("SELECT DATE_FORMAT(NOW(), '%H:%i') AS now_hm");
      if (newHm > now_hm) return res.status(400).json({ error: 'Punch-in time can’t be later than now.' });
    }
    if (rec.check_out_time) {
      const [[{ out_hm }]] = await pool.query("SELECT DATE_FORMAT(?, '%H:%i') AS out_hm", [rec.check_out_time]);
      if (newHm >= out_hm) return res.status(400).json({ error: `Punch-in must be before the punch-out time (${out_hm}).` });
    }

    // Resolve status
    let finalStatus;
    let override;
    if (status === 'Present' || status === 'Late') {
      finalStatus = status;
      override = 1;
    } else if (status === 'auto' || Number(rec.status_override) !== 1) {
      const shift = await getActiveShiftForUser(rec.user_id, rec.date_str);
      const cls = classifyAttendanceRecord(new Date(`${rec.date_str}T${newHm}:00+05:30`), shift, rec.date_str);
      finalStatus = cls.isLate ? 'Late' : 'Present';
      override = 0;
    } else {
      finalStatus = rec.status; // keep an existing override when only the time changes
      override = 1;
    }

    // Admin punch-in corrections are applied with no audit trail: adjusted_by /
    // adjusted_at / adjustment_note are intentionally not written, so the record
    // is indistinguishable from an original punch everywhere, including the DB.
    await pool.query(
      `UPDATE attendance
       SET check_in_time = ?,
           status = ?,
           status_override = ?,
           working_hours = IF(check_out_time IS NULL, working_hours, ROUND(TIMESTAMPDIFF(SECOND, ?, check_out_time) / 3600, 2))
       WHERE id = ?`,
      [newCheckIn, finalStatus, override, newCheckIn, attendanceId]
    );

    const payload = { attendanceId, userId: rec.user_id, date: rec.date_str, checkInTime: newCheckIn, status: finalStatus, statusOverride: Boolean(override) };
    try {
      // Refresh the Admin/HR attendance view only. The employee is NOT notified:
      // an admin correction to a punch-in time is applied silently and shown
      // nowhere as "edited".
      emitToRoles(['Admin', 'HR'], 'attendance:adjusted', payload);
    } catch (wsErr) {
      console.error('[WEBSOCKET] attendance:adjusted emission error:', wsErr.message);
    }

    // Keep already-generated payroll in step with the corrected attendance (best-effort)
    refreshPayrollFor(rec.user_id, rec.date_str, rec.date_str, req.user)
      .catch((e) => console.error('[PAYROLL] refresh after attendance adjust failed:', e.code || e.message));
    res.json({ message: `Check-in updated to ${newHm} · ${finalStatus === 'Late' ? 'Late' : 'On time'}.`, ...payload });
  } catch (err) {
    console.error('Adjust attendance error:', err);
    res.status(500).json({ error: 'Error adjusting attendance.' });
  }
});

// ----------------------------------------------------------------
// 10. Holidays (Sunday = weekly off; other days only when Admin/HR marks them)
//   GET    /api/attendance/holidays?year=YYYY   -> company holidays for the year
//   GET    /api/attendance/holidays/today       -> today's status (for punch UI / banner)
//   POST   /api/attendance/holidays             -> { date, name }   (Admin/HR)
//   DELETE /api/attendance/holidays/:date                           (Admin/HR)
// ----------------------------------------------------------------
router.get('/holidays', authenticateToken, async (req, res) => {
  try {
    const targetYear = parseInt(req.query.year, 10) || new Date().getFullYear();
    const holidays = await getCompanyHolidaysForYear(targetYear);
    res.json({ year: targetYear, holidays, weeklyOff: ['Sunday'] });
  } catch (err) {
    console.error('Error fetching holidays:', err);
    res.status(500).json({ error: 'Error fetching holidays.' });
  }
});

router.get('/holidays/today', authenticateToken, async (req, res) => {
  try {
    const date = getBusinessTodayStr();
    const holiday = await getHolidayForDate(date);
    res.json({ date, isHoliday: Boolean(holiday), holiday });
  } catch (err) {
    console.error('Error fetching today holiday status:', err);
    res.status(500).json({ error: 'Error fetching holiday status.' });
  }
});

router.post('/holidays', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const date = String(req.body?.date || '').trim();
  const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ');
  if (!isValidDateStr(date)) return res.status(400).json({ error: 'A valid date (YYYY-MM-DD) is required.' });
  if (isSundayStr(date)) return res.status(400).json({ error: 'Sundays are already a weekly off.' });
  if (date < getBusinessTodayStr()) return res.status(400).json({ error: 'Holidays can only be marked for today or a future date.' });
  if (name.length < 2 || name.length > 120) return res.status(400).json({ error: 'Holiday name must be 2–120 characters.' });
  try {
    const holiday = await upsertCompanyHoliday(date, name, req.user.id);
    emitToAll('holidays:updated', { action: 'added', holiday });
    res.json({ message: `${date} marked as a holiday: ${name}.`, holiday });
  } catch (err) {
    console.error('Error saving holiday:', err);
    res.status(500).json({ error: 'Error saving holiday.' });
  }
});

router.delete('/holidays/:date', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const date = String(req.params.date || '').trim();
  if (!isValidDateStr(date)) return res.status(400).json({ error: 'A valid date (YYYY-MM-DD) is required.' });
  try {
    const prevHoliday = await getHolidayForDate(date).catch(() => null);
    const removed = await deleteCompanyHoliday(date);
    if (!removed) return res.status(404).json({ error: 'No holiday is marked on that date.' });
    await logAdminAction(req, 'holiday.delete', 'holiday', date, { name: prevHoliday?.name || null });
    emitToAll('holidays:updated', { action: 'removed', date });
    res.json({ message: `Holiday on ${date} removed.`, date });
  } catch (err) {
    console.error('Error removing holiday:', err);
    res.status(500).json({ error: 'Error removing holiday.' });
  }
});

// ----------------------------------------------------------------
// 11. GET /api/attendance/workforce-members
// Admin/HR only: Fetch all active Staff & Interns for employee selector
// (Admin and HR themselves are NEVER included)
// ----------------------------------------------------------------
router.get('/workforce-members', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, full_name, employee_id, role, designation, avatar_url, email, joining_date, work_mode, status
       FROM users
       WHERE (status != 'Terminated' OR status IS NULL)
         AND role IN ('Staff', 'Intern')
       ORDER BY full_name ASC`
    );
    res.json({ members: rows });
  } catch (err) {
    console.error('Error fetching workforce members:', err);
    res.status(500).json({ error: 'Error fetching workforce members.' });
  }
});

// ----------------------------------------------------------------
// 12. GET /api/attendance/user-monthly-calendar
// Admin/HR only: Fetch monthly calendar attendance for a selected Staff/Intern
// ----------------------------------------------------------------
router.get('/user-monthly-calendar', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { userId, month } = req.query;
  const isPrivilegedUser = req.user && (req.user.role === 'Admin' || req.user.role === 'HR');

  if (!userId || typeof userId !== 'string') {
    return res.status(400).json({ error: 'userId is required.' });
  }

  const monthTarget = (typeof month === 'string' && month) || getBusinessTodayStr().slice(0, 7); // YYYY-MM
  const [yearStr, monthStr] = monthTarget.split('-');
  const yearNum = parseInt(yearStr, 10);
  const monthNum = parseInt(monthStr, 10);

  if (isNaN(yearNum) || isNaN(monthNum) || monthNum < 1 || monthNum > 12) {
    return res.status(400).json({ error: 'Invalid month format. Expected YYYY-MM.' });
  }

  try {
    // 1. Fetch user information (Staff, Intern, Accountant, or HR - by id, or fallback employee_id)
    const [userRows] = await pool.query(
      `SELECT id, full_name, employee_id, role, designation, avatar_url, email, 
              DATE_FORMAT(joining_date, '%Y-%m-%d') as joining_date_str,
              DATE_FORMAT(created_at, '%Y-%m-%d') as created_at_str,
              status, work_mode
       FROM users
       WHERE (id = ? OR employee_id = ?) AND role IN ('Staff', 'Intern', 'Accountant', 'HR')
       LIMIT 1`,
      [userId, userId]
    );

    if (userRows.length === 0) {
      return res.status(404).json({ error: 'Selected employee not found or is not a Staff/Intern.' });
    }

    const payload = await buildUserMonthCalendar(userRows[0], monthTarget, { isPrivilegedUser });
    res.json(payload);
  } catch (err) {
    console.error('Error fetching user monthly calendar:', err);
    res.status(500).json({ error: 'Error fetching user monthly calendar.' });
  }
});

// ----------------------------------------------------------------
// 12b. GET /api/attendance/my-calendar?month=YYYY-MM
//      GET /api/attendance/my-trend?months=6
// Employee self-service dashboard: the signed-in user's OWN month calendar
// (present / late / absent / leave / holiday per day + hours worked) and a
// month-by-month trend. Always scoped to req.user.id: no userId parameter.
// Device, IP, location, notes and photo fields are never returned here.
// ----------------------------------------------------------------
const SELF_ROLES = ['Staff', 'Intern', 'Accountant', 'HR'];

const myDashboardLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: (req) => `my-dashboard:${req.user?.id || req.ip}`,
  message: 'Too many dashboard requests. Please wait a moment and try again.'
});

async function loadSelfCalendarUser(userId) {
  const [rows] = await pool.query(
    `SELECT id, full_name, employee_id, role, designation, avatar_url, email,
            DATE_FORMAT(joining_date, '%Y-%m-%d') as joining_date_str,
            DATE_FORMAT(created_at, '%Y-%m-%d') as created_at_str,
            status, work_mode
     FROM users
     WHERE id = ? AND role IN ('Staff', 'Intern', 'Accountant', 'HR')
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

const shiftHoursOf = (shift) => {
  const n = Number(shift?.duration_hours);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 8;
};

// Hours for one day: stored working_hours, else punch-out minus punch-in,
// else (today, still punched in) time worked so far.
function hoursForDay(day, todayStr, nowMs) {
  const stored = Number(day.working_hours);
  if (day.working_hours !== null && day.working_hours !== undefined && Number.isFinite(stored)) {
    return { hours: Math.max(0, stored), inProgress: false };
  }
  const inMs = day.check_in_time ? new Date(day.check_in_time).getTime() : NaN;
  if (Number.isNaN(inMs)) return { hours: 0, inProgress: false };
  const outMs = day.check_out_time ? new Date(day.check_out_time).getTime() : NaN;
  if (!Number.isNaN(outMs)) return { hours: Math.max(0, (outMs - inMs) / 3600000), inProgress: false };
  if (day.dateStr === todayStr) return { hours: Math.max(0, (nowMs - inMs) / 3600000), inProgress: true };
  return { hours: 0, inProgress: false };
}

async function buildSelfMonth(user, monthTarget) {
  const cal = await buildUserMonthCalendar(user, monthTarget, { isPrivilegedUser: false, includeTasks: false });
  const todayStr = getBusinessTodayStr();
  const nowMs = Date.now();
  let totalHours = 0;
  let totalLate = 0;
  let totalOutOfTime = 0;
  let elapsedWorkingDays = 0;
  const days = {};
  for (const [dateStr, d] of Object.entries(cal.days)) {
    const { hours, inProgress } = d.isPresent ? hoursForDay(d, todayStr, nowMs) : { hours: 0, inProgress: false };
    totalHours += hours;
    if (d.isPresent && d.isLate) totalLate++;
    if (d.isPresent && d.isOutOfTime) totalOutOfTime++;
    // Scheduled working days that have already started (and the employee had joined)
    if (!d.isWeekend && !d.holiday && dateStr <= todayStr && d.status !== 'Unenrolled') elapsedWorkingDays++;
    days[dateStr] = {
      dateStr,
      dayNumber: d.dayNumber,
      dayOfWeek: d.dayOfWeek,
      isWeekend: d.isWeekend,
      status: d.status,
      isPresent: d.isPresent,
      isAbsent: d.isAbsent,
      isLate: d.isLate,
      isOutOfTime: d.isOutOfTime,
      holiday: d.holiday,
      leave: d.leave ? { type: d.leave.type, code: d.leave.code } : null,
      leave_code: d.leave_code,
      check_in_time: d.check_in_time,
      check_out_time: d.check_out_time,
      hours: Math.round(hours * 100) / 100,
      inProgress
    };
  }
  return {
    month: cal.month,
    joiningDate: cal.user.joining_date || null,
    totals: {
      present: cal.totalPresent,
      late: totalLate,
      outOfTime: totalOutOfTime,
      onTime: Math.max(0, cal.totalPresent - totalLate),
      absent: cal.totalAbsent,
      leaves: cal.totalLeaves,
      paidLeaves: cal.totalPaidLeaves,
      paidEmergency: cal.totalPaidEmergency,
      unpaidLeaves: cal.totalUnpaidLeaves,
      holidays: cal.totalHolidays,
      workingDays: cal.totalWorkingDays,
      elapsedWorkingDays,
      hours: Math.round(totalHours * 100) / 100
    },
    days
  };
}

const shiftMonth = (ym, delta) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

router.get('/my-calendar', authenticateToken, requireRoles(SELF_ROLES), myDashboardLimiter, async (req, res) => {
  const currentMonth = getBusinessTodayStr().slice(0, 7);
  const month = typeof req.query.month === 'string' ? req.query.month : currentMonth;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: 'Invalid month format. Expected YYYY-MM.' });
  }
  if (month > currentMonth) {
    return res.status(400).json({ error: 'Future months have no attendance yet.' });
  }
  try {
    const user = await loadSelfCalendarUser(req.user.id);
    if (!user) return res.status(404).json({ error: 'Attendance dashboard is not available for this account.' });
    const [payload, shift] = await Promise.all([
      buildSelfMonth(user, month),
      getActiveShiftForUser(user.id).catch(() => null)
    ]);
    res.json({
      ...payload,
      shift: shift ? { name: shift.name, start_time: shift.start_time, end_time: shift.end_time } : null,
      targetHours: shiftHoursOf(shift),
      today: getBusinessTodayStr()
    });
  } catch (err) {
    console.error('Error fetching own monthly calendar:', err);
    res.status(500).json({ error: 'Error fetching your attendance calendar.' });
  }
});

router.get('/my-trend', authenticateToken, requireRoles(SELF_ROLES), myDashboardLimiter, async (req, res) => {
  const count = Math.min(12, Math.max(1, parseInt(req.query.months, 10) || 6));
  const currentMonth = getBusinessTodayStr().slice(0, 7);
  try {
    const user = await loadSelfCalendarUser(req.user.id);
    if (!user) return res.status(404).json({ error: 'Attendance dashboard is not available for this account.' });
    const joinMonth = (user.joining_date_str || user.created_at_str || '').slice(0, 7);
    const months = [];
    for (let i = count - 1; i >= 0; i--) {
      const m = shiftMonth(currentMonth, -i);
      if (!joinMonth || m >= joinMonth) months.push(m);
    }
    const out = [];
    for (const m of months) { // sequential: keeps the DB pool free for other requests
      const { totals } = await buildSelfMonth(user, m);
      out.push({ month: m, ...totals });
    }
    res.json({ months: out });
  } catch (err) {
    console.error('Error fetching own attendance trend:', err);
    res.status(500).json({ error: 'Error fetching your attendance trend.' });
  }
});


// ----------------------------------------------------------------
// 13. GET /api/attendance/export?month=YYYY-MM
// Admin/HR only: Excel workbook — a Summary sheet plus one sheet per employee
// (working days, present, absent, leave, late, out of time, and every request
// for each day with its reason, status, approver and remark).
// ----------------------------------------------------------------
const exportLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000, max: 10,
  keyGenerator: (req) => `attendance-export:${req.user?.id || req.ip}`,
  message: 'Too many exports. Please wait a few minutes and try again.'
});

router.get('/export', authenticateToken, requireRoles(['Admin', 'HR']), exportLimiter, async (req, res) => {
  const month = typeof req.query.month === 'string' ? req.query.month : '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: 'Choose a month in YYYY-MM format.' });
  }
  const [y, m] = month.split('-').map(Number);
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  if (monthStart > getBusinessTodayStr()) {
    return res.status(400).json({ error: 'That month has not started yet.' });
  }

  try {
    // Everyone on the roll at some point in the month
    const [users] = await pool.query(
      `SELECT id, full_name, employee_id, role, designation, avatar_url, email,
              DATE_FORMAT(joining_date, '%Y-%m-%d') AS joining_date_str,
              DATE_FORMAT(created_at, '%Y-%m-%d') AS created_at_str,
              status, work_mode
       FROM users
       WHERE role IN ('Staff', 'Intern', 'Accountant', 'HR')
         AND COALESCE(joining_date, DATE(created_at)) <= ?
         AND (status IS NULL OR status != 'Terminated' OR (terminated_at IS NOT NULL AND DATE(terminated_at) >= ?))
       ORDER BY full_name ASC`,
      [monthEnd, monthStart]
    );
    const ids = users.map((u) => u.id);

    let leaves = [], attReqs = [], visits = [];
    if (ids.length) {
      [[leaves], [attReqs], [visits]] = await Promise.all([
        pool.query(
          `SELECT r.user_id, r.leave_type, r.reason, r.status, r.hr_remark, r.decision_at, r.cancelled_at,
                  DATE_FORMAT(r.final_from_date, '%Y-%m-%d') AS from_date, DATE_FORMAT(r.final_to_date, '%Y-%m-%d') AS to_date,
                  a.full_name AS action_by_name, a.role AS action_by_role
           FROM leave_requests r LEFT JOIN users a ON a.id = r.action_by
           WHERE r.user_id IN (?) AND r.final_from_date <= ? AND r.final_to_date >= ?
           ORDER BY r.created_at ASC`, [ids, monthEnd, monthStart]),
        pool.query(
          `SELECT r.user_id, r.type, r.reason, r.status, r.admin_remarks, r.reviewed_at,
                  DATE_FORMAT(r.date, '%Y-%m-%d') AS date_str, a.full_name AS reviewer_name, a.role AS reviewer_role
           FROM attendance_requests r LEFT JOIN users a ON a.id = r.reviewed_by
           WHERE r.user_id IN (?) AND r.date BETWEEN ? AND ?
           ORDER BY r.created_at ASC`, [ids, monthStart, monthEnd]),
        pool.query(
          `SELECT r.user_id, r.client_name, r.reason, r.status, r.admin_remarks, r.reviewed_at,
                  DATE_FORMAT(r.date, '%Y-%m-%d') AS date_str, a.full_name AS reviewer_name, a.role AS reviewer_role
           FROM field_visit_requests r LEFT JOIN users a ON a.id = r.reviewed_by
           WHERE r.user_id IN (?) AND r.date BETWEEN ? AND ?
           ORDER BY r.created_at ASC`, [ids, monthStart, monthEnd]).catch(() => [[]]) // table is created lazily
      ]);
    }
    const byUser = (rows) => rows.reduce((map, r) => map.set(r.user_id, [...(map.get(r.user_id) || []), r]), new Map());
    const leavesBy = byUser(leaves), attBy = byUser(attReqs), visitsBy = byUser(visits);

    const employees = [];
    for (const u of users) {
      const calendar = await buildUserMonthCalendar(u, month, { includeTasks: false });
      const requestsByDate = groupRequestsByDate({
        month, leaves: leavesBy.get(u.id) || [], attendanceRequests: attBy.get(u.id) || [], fieldVisits: visitsBy.get(u.id) || []
      });
      employees.push({ calendar, requestsByDate });
    }

    const wb = await buildAttendanceWorkbook({ month, employees, generatedBy: req.user });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Attendance_${month}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Attendance export error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Could not build the attendance Excel file.' });
    else res.end();
  }
});

/**
 * Day-by-day attendance for one employee in one month (same rules the Attendance log calendar shows).
 * `targetUser` needs: id, full_name, employee_id, role, designation, avatar_url, email,
 * joining_date_str, created_at_str, status, work_mode. Used by the calendar view and the Excel export.
 */
export async function buildUserMonthCalendar(targetUser, monthTarget, { isPrivilegedUser = false, includeTasks = true } = {}) {
    const [yearStr, monthStr] = monthTarget.split('-');
    const yearNum = parseInt(yearStr, 10);
    const monthNum = parseInt(monthStr, 10);
    const resolvedUserId = targetUser.id;

    // 2. Fetch attendance logs for this user for the specified month (using SQL DATE_FORMAT for exact YYYY-MM-DD)
    const [attendanceRows] = await pool.query(
      `SELECT a.id, a.user_id, 
              DATE_FORMAT(a.date, '%Y-%m-%d') as date_str,
              a.check_in_time, a.check_out_time, a.working_hours,
              a.device_fingerprint, a.ip_address, a.latitude, a.longitude, a.distance_from_office,
              a.status, a.notes, a.status_override
       FROM attendance a
       WHERE a.user_id = ? AND DATE_FORMAT(a.date, '%Y-%m') = ?
       ORDER BY a.date ASC, a.check_in_time ASC`,
      [resolvedUserId, monthTarget]
    );

    // Map attendance records by date YYYY-MM-DD (exact string without timezone shift)
    const attendanceMap = {};
    attendanceRows.forEach(att => {
      if (att.date_str) {
        attendanceMap[att.date_str] = att;
      }
    });

    // 3. Fetch approved leaves for this user in this month
    const [leaveRows] = await pool.query(
      `SELECT id, reason, 
              DATE_FORMAT(final_from_date, '%Y-%m-%d') as from_date_str, 
              DATE_FORMAT(final_to_date, '%Y-%m-%d') as to_date_str, 
              reporting_time, status, hr_remark, leave_type
       FROM leave_requests
       WHERE user_id = ?
         AND (status = 'Approved' OR (status = 'Rejected' AND leave_type = 'Emergency'))
         AND (
           DATE_FORMAT(final_from_date, '%Y-%m') = ? OR
           DATE_FORMAT(final_to_date, '%Y-%m') = ? OR
           (final_from_date <= ? AND final_to_date >= ?)
         )`,
      // Real last day of the month (e.g. 2026-11-30) — '-31' is an invalid DATE in 30-day months and Feb
      [resolvedUserId, monthTarget, monthTarget, `${monthTarget}-${String(new Date(yearNum, monthNum, 0).getDate()).padStart(2, '0')}`, `${monthTarget}-01`]
    );

    // 4. Fetch task reports / work done for this user in this month
    const [taskReports] = !includeTasks ? [[]] : await pool.query(
      `SELECT r.id, r.user_id, r.task_id, r.report_text, r.admin_remarks, 
              DATE_FORMAT(r.created_at, '%Y-%m-%d') as report_date_str,
              r.created_at,
              t.title as task_title, t.priority as task_priority, t.status as task_status
       FROM task_reports r
       LEFT JOIN tasks t ON r.task_id = t.id
       WHERE r.user_id = ? AND DATE_FORMAT(r.created_at, '%Y-%m') = ?`,
      [resolvedUserId, monthTarget]
    );

    const tasksByDate = {};
    taskReports.forEach(tr => {
      const dStr = tr.report_date_str;
      if (dStr) {
        if (!tasksByDate[dStr]) tasksByDate[dStr] = [];
        tasksByDate[dStr].push(tr);
      }
    });

    // 5. Company holidays (Admin-marked). Sundays are handled as weekly off below.
    const holidaysList = await getCompanyHolidaysForYear(yearNum);
    const holidaysMap = {};
    holidaysList.forEach(h => {
      holidaysMap[h.date] = h;
    });

    // 6. Build calendar day-by-day structure
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    const todayStr = getBusinessTodayStr(); // YYYY-MM-DD in IST
    
    // Effective joining date string
    const joiningDateStr = targetUser.joining_date_str || targetUser.created_at_str || null;

    const daysMap = {};
    let totalPresent = 0;
    let totalAbsent = 0;
    let totalLeaves = 0;
    let totalPaidLeaves = 0;
    let totalPaidEmergency = 0;
    let totalUnpaidLeaves = 0;
    let totalHolidays = 0;
    let totalWorkingDays = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayOfWeek = new Date(yearNum, monthNum - 1, d).getDay(); // 0=Sun, 6=Sat
      const isWeekend = dayOfWeek === 0; // Sunday only (Mon-Sat are working days)
      const holiday = holidaysMap[dateStr] || null;

      // Check if date falls in any approved leave range
      // Approved leave wins over a rejected-emergency marker on the same date
      const inRange = (l) => l.from_date_str && l.to_date_str && dateStr >= l.from_date_str && dateStr <= l.to_date_str;
      const leave = leaveRows.find(l => l.status === 'Approved' && inRange(l)) || null;
      const rejectedEmergency = leave ? null : (leaveRows.find(l => l.status === 'Rejected' && inRange(l)) || null);
      // PL = approved regular, PEL = approved emergency, UL = rejected emergency and absent
      const leaveCode = leave ? (leave.leave_type === 'Emergency' ? 'PEL' : leave.leave_type === 'Unpaid' ? 'UL' : 'PL') : null;

      const attRecord = attendanceMap[dateStr] || null;
      const isFuture = dateStr > todayStr;
      const isBeforeJoining = joiningDateStr ? dateStr < joiningDateStr : false;

      if (!isWeekend && !holiday) {
        totalWorkingDays++;
      }
      if (holiday) {
        totalHolidays++;
      }

      let dayStatus = 'Absent';
      let isPresent = false;
      let isAbsent = false;
      let isLate = false;
      let isOutOfTime = false;

      if (attRecord && !holiday && !isWeekend) {
        isPresent = true;
        totalPresent++;
        const activeShift = await getActiveShiftForUser(resolvedUserId, dateStr);
        const classification = classifyAttendanceRecord(attRecord.check_in_time, activeShift, dateStr);
        isLate = resolveIsLate(attRecord, classification);
        isOutOfTime = Number(attRecord.status_override) === 1 ? false : classification.isOutOfTime;
        dayStatus = isLate ? 'Late' : (classification.status === 'Present' ? 'Present' : (attRecord.status || 'Present'));
      } else if (holiday) {
        dayStatus = 'Holiday';
      } else if (leave) {
        dayStatus = 'Leave';
        totalLeaves++;
        if (leaveCode === 'PEL') totalPaidEmergency++; else if (leaveCode === 'UL') totalUnpaidLeaves++; else totalPaidLeaves++;
      } else if (isWeekend) {
        dayStatus = 'Weekend';
      } else if (isFuture) {
        dayStatus = 'Upcoming';
      } else if (isBeforeJoining) {
        dayStatus = 'Unenrolled';
      } else {
        // Scheduled working day, on or before today, with no punch and no approved leave
        dayStatus = 'Absent';
        isAbsent = true;
        totalAbsent++;
        if (rejectedEmergency) totalUnpaidLeaves++;
      }
      const dayLeaveCode = leaveCode || (isAbsent && rejectedEmergency ? 'UL' : null);

      daysMap[dateStr] = {
        dateStr,
        dayNumber: d,
        dayOfWeek,
        isWeekend,
        status: dayStatus,
        isPresent,
        isAbsent,
        isLate,
        isOutOfTime,
        holiday: holiday ? { name: holiday.name, type: holiday.type } : null,
        leave: leave ? { reason: leave.reason, reporting_time: leave.reporting_time, type: leave.leave_type || 'Regular', code: leaveCode } : null,
        leave_code: dayLeaveCode,
        check_in_time: attRecord?.check_in_time || null,
        punch_in_time: attRecord?.check_in_time || null,
        check_out_time: attRecord?.check_out_time || null,
        working_hours: attRecord?.working_hours || null,
        status_detail: isOutOfTime ? 'OutOfTime' : (isLate ? 'Late' : (attRecord?.status || dayStatus)),
        notes: attRecord?.notes || null,
        device_fingerprint: attRecord?.device_fingerprint || null,
        ip_address: attRecord?.ip_address || null,
        distance_from_office: attRecord?.distance_from_office || null,
        daily_punch_in_photo_url: (isPrivilegedUser && attRecord) ? getPunchInPhotoUrl(attRecord.user_id, dateStr) : null,
        work_done: tasksByDate[dateStr] || []
      };
    }

    return {
      user: {
        id: targetUser.id,
        full_name: targetUser.full_name,
        employee_id: targetUser.employee_id,
        role: targetUser.role,
        designation: targetUser.designation,
        avatar_url: targetUser.avatar_url,
        email: targetUser.email,
        joining_date: targetUser.joining_date_str,
        work_mode: targetUser.work_mode,
        status: targetUser.status
      },
      month: monthTarget,
      totalPresent,
      totalAbsent,
      totalLeaves,
      totalPaidLeaves,
      totalPaidEmergency,
      totalUnpaidLeaves,
      totalHolidays,
      totalWorkingDays,
      days: daysMap
    };
}

export default router;


