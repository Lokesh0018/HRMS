import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import pool from '../config/db.js';
import { emitToRoles } from './websocketService.js';
import { getActiveShiftForUser, classifyAttendanceRecord } from './shiftService.js';
import { resolveIsLate } from './attendanceAdjustService.js';
import { UPLOAD_STORAGE_DIR } from '../config/storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Storage directory for daily punch-in photos (protected / non-public)
const DAILY_PUNCH_DIR = path.join(UPLOAD_STORAGE_DIR, 'daily_punch_in');
if (!fs.existsSync(DAILY_PUNCH_DIR)) {
  fs.mkdirSync(DAILY_PUNCH_DIR, { recursive: true });
}

// Only the current business day's punch-in photo is kept. Older photos are deleted on the
// employee's next punch-in and by a periodic sweep (covers employees who stop punching in).
const PUNCH_PHOTO_SWEEP_INTERVAL_MS = 60 * 60 * 1000;
let punchPhotoSweepTimer = null;

const PUNCH_FILE_RE = /^punch_(.+)_(\d{4}-\d{2}-\d{2})\.jpg$/;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// A punch-in photo is identified by the employee and the day alone: punch_<userId>_<YYYY-MM-DD>.jpg
function punchPhotoFilename(userId, dateStr) {
  return `punch_${userId}_${dateStr}.jpg`;
}

/**
 * Full path of an employee's punch-in photo for a day, or null when there is none.
 */
export function getPunchInPhotoPath(userId, dateStr) {
  if (!USER_ID_RE.test(String(userId || '')) || !DATE_RE.test(String(dateStr || ''))) return null;
  const fullPath = path.join(DAILY_PUNCH_DIR, punchPhotoFilename(userId, dateStr));
  return fs.existsSync(fullPath) ? fullPath : null;
}

/**
 * Protected URL of an employee's punch-in photo for a day, or null when there is none.
 */
export function getPunchInPhotoUrl(userId, dateStr) {
  return getPunchInPhotoPath(userId, dateStr) ? `/api/attendance/daily-photo/${userId}/${dateStr}` : null;
}

// Deletes punch-in photo files from before `todayDate` (optionally only one employee's)
async function deleteOldPunchPhotoFiles(todayDate, userId = null) {
  let removed = 0;
  for (const name of await fs.promises.readdir(DAILY_PUNCH_DIR)) {
    if (!name.startsWith('punch_')) continue;
    const m = name.match(PUNCH_FILE_RE);
    if (userId && (!m || m[1] !== String(userId))) continue;
    if (m && m[2] >= todayDate) continue; // today's photo is kept
    try {
      await fs.promises.unlink(path.join(DAILY_PUNCH_DIR, name));
      removed += 1;
    } catch (fileErr) {
      console.warn('⚠️ [DAILY_PUNCH_SERVICE] Warning deleting old photo file:', fileErr.message);
    }
  }
  return removed;
}

/**
 * Deletes every punch-in photo file from before the current business day.
 */
export async function purgeOldPunchInPhotos() {
  try {
    const removed = await deleteOldPunchPhotoFiles(getBusinessTodayStr());
    if (removed) console.log(`🧹 [DAILY_PUNCH_SERVICE] Removed ${removed} old punch-in photo(s).`);
  } catch (err) {
    console.warn('⚠️ [DAILY_PUNCH_SERVICE] Punch photo sweep failed:', err.message);
  }
}

function startPunchPhotoSweep() {
  if (punchPhotoSweepTimer) return;
  purgeOldPunchInPhotos();
  punchPhotoSweepTimer = setInterval(purgeOldPunchInPhotos, PUNCH_PHOTO_SWEEP_INTERVAL_MS);
  if (typeof punchPhotoSweepTimer.unref === 'function') punchPhotoSweepTimer.unref();
}

// Active Admin SSE client connections for real-time live updates
const adminSSEClients = new Set();

/**
 * Returns YYYY-MM-DD for the configured business timezone (Asia/Kolkata / IST)
 */
export function getBusinessTodayStr(d = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  } catch {
    return d.toISOString().split('T')[0];
  }
}

/**
 * Starts the hourly sweep that keeps only the current day's punch-in photos on disk.
 */
export function initDailyPunchPhotos() {
  startPunchPhotoSweep();
}

/**
 * Saves or replaces the verified punch-in camera image for Staff / Intern.
 * Does NOT run for Admin or HR.
 * Does NOT overwrite user profile avatar.
 */
export async function saveDailyPunchInPhoto({ userId, role, imageBase64, dateStr }) {
  // Apply to Staff, Intern, Accountant, and HR roles (Admin excluded)
  if (role === 'Admin') {
    return { skipped: true, reason: 'Role excluded from daily punch photo' };
  }

  if (!userId || !imageBase64) {
    return { skipped: true, reason: 'Missing userId or image frame' };
  }

  const todayDate = dateStr || getBusinessTodayStr();

  try {
    // 1. Decode base64 frame
    if (typeof imageBase64 !== 'string') {
      throw new Error('Image frame must be a base64 string');
    }
    let cleanB64 = imageBase64;
    if (cleanB64.includes(',')) {
      cleanB64 = cleanB64.split(',')[1];
    }
    const rawBuffer = Buffer.from(cleanB64, 'base64');
    if (!rawBuffer || rawBuffer.length === 0) {
      throw new Error('Image frame buffer is empty');
    }

    // 2. Compress and optimize via Sharp (Reasonable resolution, clear face, small file footprint)
    // limitInputPixels rejects decompression bombs (camera frames are far below 4096x4096)
    const optimizedBuffer = await sharp(rawBuffer, { limitInputPixels: 4096 * 4096 })
      .resize({
        width: 640,
        height: 640,
        fit: 'inside',
        withoutEnlargement: true
      })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();

    // 3. Save deterministically (replacing any previous capture for the same employee on the same day)
    const filename = `punch_${userId}_${todayDate}.jpg`;
    const fullPath = path.join(DAILY_PUNCH_DIR, filename);

    await fs.promises.writeFile(fullPath, optimizedBuffer);

    const photoUrl = getPunchInPhotoUrl(userId, todayDate);

    // 4. Query full user details to broadcast real-time event to Admin Dashboards
    const [userRows] = await pool.query(
      `SELECT u.id as user_id, u.full_name, u.employee_id, u.role, u.designation,
              a.id as attendance_id, a.check_in_time, a.status as attendance_status
       FROM users u
       LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?
       WHERE u.id = ?
       ORDER BY a.check_in_time ASC
       LIMIT 1`,
      [todayDate, userId]
    );

    if (userRows.length > 0) {
      const punchData = {
        ...userRows[0],
        punch_in_time: userRows[0].check_in_time,
        photo_url: photoUrl
      };
      broadcastAdminPunchInEvent({
        type: 'NEW_PUNCH_IN',
        punch: punchData,
        timestamp: new Date().toISOString()
      });
    }

    // 5. Keep only today's photo: delete this employee's photos from earlier days
    try {
      await deleteOldPunchPhotoFiles(todayDate, userId);
    } catch (cleanupErr) {
      console.warn('⚠️ [DAILY_PUNCH_SERVICE] Warning during old photo cleanup:', cleanupErr.message);
    }

    return {
      success: true,
      filename,
      date: todayDate,
      photoUrl
    };

  } catch (err) {
    console.error('❌ [DAILY_PUNCH_SERVICE] Error saving daily punch-in photo:', err);
    // Return failure info without throwing so attendance record is NOT rolled back
    return { success: false, error: err.message };
  }
}

/**
 * Fetches all Staff/Intern punch-ins for the specified day (defaults to business today)
 */
export async function getTodayPunchInRecords(dateStr) {
  const targetDate = dateStr || getBusinessTodayStr();

  // Driven by attendance (the source of truth for who punched in) so an employee whose
  // photo failed to save still appears; the photo is optional.
  const [attRows] = await pool.query(
    `SELECT a.user_id, a.date,
            u.full_name, u.employee_id, u.role, u.designation, u.avatar_url,
            a.id as attendance_id, a.check_in_time, a.check_out_time, a.status as attendance_status, a.distance_from_office,
            a.status_override
     FROM attendance a
     JOIN users u ON a.user_id = u.id
     WHERE a.date = ?
       AND a.check_in_time IS NOT NULL
       AND u.role IN ('Staff', 'Intern', 'Accountant', 'HR')
       AND (u.status != 'Terminated' OR u.status IS NULL)
     ORDER BY a.check_in_time ASC`,
    [targetDate]
  );

  // Legacy duplicate attendance rows (same user/date): keep the first punch-in only
  const seenUsers = new Set();
  const rows = attRows.filter((r) => {
    if (seenUsers.has(r.user_id)) return false;
    seenUsers.add(r.user_id);
    return true;
  }).reverse(); // most recent punch-in first (previous ordering)

  const enrichedRows = await Promise.all(rows.map(async (r) => {
    const punchTime = r.check_in_time;
    const activeShift = await getActiveShiftForUser(r.user_id, targetDate);
    const classification = classifyAttendanceRecord(punchTime, activeShift, targetDate);
    const isLate = resolveIsLate({ status: r.attendance_status, status_override: r.status_override }, classification);

    return {
      attendance_id: r.attendance_id,
      user_id: r.user_id,
      date: r.date,
      full_name: r.full_name,
      employee_id: r.employee_id,
      role: r.role,
      designation: r.designation,
      punch_in_time: punchTime,
      status: isLate ? 'Late' : 'Present',
      // An Admin/HR override replaces the shift classification everywhere it's shown
      status_detail: Number(r.status_override) === 1 ? (isLate ? 'Late' : 'Present') : classification.status,
      isLate,
      check_out_time: r.check_out_time || null,
      status_override: Number(r.status_override) === 1,
      distance_from_office: r.distance_from_office,
      photo_url: getPunchInPhotoUrl(r.user_id, targetDate)
    };
  }));

  return enrichedRows;
}

/**
 * Subscribes an Admin SSE response stream for real-time punch-in notifications
 */
export function addAdminSSEClient(res) {
  adminSSEClients.add(res);
  res.on('close', () => {
    adminSSEClients.delete(res);
  });
}

/**
 * Broadcasts punch-in event payload to all connected Admin dashboards
 */
export function broadcastAdminPunchInEvent(data) {
  // SSE stream
  const message = `data: ${JSON.stringify(data)}\n\n`;
  for (const client of adminSSEClients) {
    try {
      client.write(message);
    } catch {
      adminSSEClients.delete(client);
    }
  }

  // WebSocket broadcast
  try {
    emitToRoles(['Admin', 'HR'], 'attendance:punch-in', data);
  } catch (wsErr) {
    console.error('[WEBSOCKET] Error in broadcastAdminPunchInEvent:', wsErr.message);
  }
}
