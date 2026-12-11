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

async function deletePunchPhotoRows(rows) {
  for (const old of rows) {
    try {
      if (old.image_path) {
        const oldFullPath = path.join(DAILY_PUNCH_DIR, path.basename(old.image_path));
        if (fs.existsSync(oldFullPath)) await fs.promises.unlink(oldFullPath);
      }
    } catch (fileErr) {
      console.warn('⚠️ [DAILY_PUNCH_SERVICE] Warning deleting old photo file:', fileErr.message);
    }
  }
  if (rows.length > 0) {
    await pool.query('DELETE FROM daily_punch_in_photos WHERE id IN (?)', [rows.map((o) => o.id)]);
  }
}

/**
 * Deletes every punch-in photo (DB row + file) from before the current business day,
 * plus orphaned files on disk that no longer have a DB row.
 */
export async function purgeOldPunchInPhotos() {
  const todayDate = getBusinessTodayStr();
  try {
    const [oldPhotos] = await pool.query(
      'SELECT id, image_path FROM daily_punch_in_photos WHERE date < ?',
      [todayDate]
    );
    await deletePunchPhotoRows(oldPhotos);

    // Orphaned files (e.g. rows removed earlier while the file delete failed)
    const [keepRows] = await pool.query('SELECT image_path FROM daily_punch_in_photos');
    const keep = new Set(keepRows.map((r) => path.basename(r.image_path || '')));
    let orphans = 0;
    for (const name of await fs.promises.readdir(DAILY_PUNCH_DIR)) {
      if (!name.startsWith('punch_') || keep.has(name)) continue;
      try {
        await fs.promises.unlink(path.join(DAILY_PUNCH_DIR, name));
        orphans += 1;
      } catch { /* ignore */ }
    }
    if (oldPhotos.length || orphans) {
      console.log(`🧹 [DAILY_PUNCH_SERVICE] Removed ${oldPhotos.length} old punch-in photo(s) and ${orphans} orphaned file(s).`);
    }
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
 * Ensures the daily_punch_in_photos table exists in MySQL
 */
export async function initDailyPunchTable() {
  const createTableSql = `
    CREATE TABLE IF NOT EXISTS \`daily_punch_in_photos\` (
      \`id\` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      \`user_id\` VARCHAR(36) NOT NULL,
      \`date\` DATE NOT NULL,
      \`image_path\` VARCHAR(500) NOT NULL,
      \`punch_in_timestamp\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY \`idx_daily_punch_user_date\` (\`user_id\`, \`date\`),
      INDEX \`idx_daily_punch_date\` (\`date\`),
      CONSTRAINT \`fk_daily_punch_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `;
  try {
    await pool.query(createTableSql);
    console.log('✅ [DAILY_PUNCH_SERVICE] daily_punch_in_photos table verified.');
    startPunchPhotoSweep();
  } catch (err) {
    console.error('❌ [DAILY_PUNCH_SERVICE] Error initializing daily_punch_in_photos table:', err.message);
  }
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

    // 4. Upsert into database
    const relativeImagePath = `daily_punch_in/${filename}`;
    await pool.query(
      `INSERT INTO daily_punch_in_photos (user_id, date, image_path, punch_in_timestamp)
       VALUES (?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE 
         image_path = VALUES(image_path),
         punch_in_timestamp = NOW(),
         updated_at = NOW()`,
      [userId, todayDate, relativeImagePath]
    );

    // 5. Query full user details to broadcast real-time event to Admin Dashboards
    const [userRows] = await pool.query(
      `SELECT u.id as user_id, u.full_name, u.employee_id, u.role, u.designation,
              a.id as attendance_id, a.check_in_time, a.status as attendance_status, dp.id as photo_id, dp.punch_in_timestamp
       FROM users u
       JOIN daily_punch_in_photos dp ON dp.user_id = u.id AND dp.date = ?
       LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?
       WHERE u.id = ?
       LIMIT 1`,
      [todayDate, todayDate, userId]
    );

    if (userRows.length > 0) {
      const punchData = {
        ...userRows[0],
        photo_url: `/api/attendance/punch-in-photo/${userRows[0].photo_id}`
      };
      broadcastAdminPunchInEvent({
        type: 'NEW_PUNCH_IN',
        punch: punchData,
        timestamp: new Date().toISOString()
      });
    }

    const newPhotoId = userRows.length > 0 ? userRows[0].photo_id : null;

    // 6. Keep only today's photo: delete this employee's photos from earlier days
    try {
      const [oldPhotos] = await pool.query(
        'SELECT id, image_path FROM daily_punch_in_photos WHERE user_id = ? AND date < ?',
        [userId, todayDate]
      );
      await deletePunchPhotoRows(oldPhotos);
    } catch (cleanupErr) {
      console.warn('⚠️ [DAILY_PUNCH_SERVICE] Warning during old photo cleanup:', cleanupErr.message);
    }

    return {
      success: true,
      filename,
      relativeImagePath,
      date: todayDate,
      photoId: newPhotoId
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
    `SELECT dp.id as photo_id, a.user_id, a.date, dp.image_path, dp.punch_in_timestamp,
            u.full_name, u.employee_id, u.role, u.designation, u.avatar_url,
            a.id as attendance_id, a.check_in_time, a.check_out_time, a.status as attendance_status, a.distance_from_office,
            a.status_override
     FROM attendance a
     JOIN users u ON a.user_id = u.id
     LEFT JOIN daily_punch_in_photos dp ON dp.user_id = a.user_id AND dp.date = a.date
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
    const punchTime = r.check_in_time || r.punch_in_timestamp;
    const activeShift = await getActiveShiftForUser(r.user_id, targetDate);
    const classification = classifyAttendanceRecord(punchTime, activeShift, targetDate);
    const isLate = resolveIsLate({ status: r.attendance_status, status_override: r.status_override }, classification);

    return {
      photo_id: r.photo_id,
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
      photo_url: r.photo_id ? `/api/attendance/punch-in-photo/${r.photo_id}` : null
    };
  }));

  return enrichedRows;
}

/**
 * Returns full path to the image file given a photo record ID
 */
export async function getPunchInPhotoPathById(photoId) {
  const [rows] = await pool.query(
    'SELECT image_path FROM daily_punch_in_photos WHERE id = ? LIMIT 1',
    [photoId]
  );

  if (rows.length === 0) return null;

  const rawPath = rows[0].image_path;
  const fullPath = path.isAbsolute(rawPath) ? rawPath : path.join(UPLOAD_STORAGE_DIR, rawPath);
  
  if (fs.existsSync(fullPath)) {
    return fullPath;
  }
  return null;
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
