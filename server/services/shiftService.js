import pool from '../config/db.js';

/**
 * Initializes shifts and shift_assignments tables safely with all configurable timing policy columns.
 */
export async function ensureShiftTablesExist() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`shifts\` (
        \`id\` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        \`name\` VARCHAR(100) NOT NULL,
        \`start_time\` TIME NOT NULL,
        \`end_time\` TIME NOT NULL,
        \`on_time_cutoff\` TIME DEFAULT NULL,
        \`late_cutoff\` TIME DEFAULT NULL,
        \`out_of_time_cutoff\` TIME DEFAULT NULL,
        \`status\` ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
        \`created_by\` VARCHAR(36) DEFAULT NULL,
        \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_shifts_status\` (\`status\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure columns exist if table was already created in earlier versions
    const [cols] = await pool.query(`SHOW COLUMNS FROM \`shifts\``);
    const colNames = cols.map(c => c.Field);

    if (!colNames.includes('on_time_cutoff')) {
      await pool.query(`ALTER TABLE \`shifts\` ADD COLUMN \`on_time_cutoff\` TIME DEFAULT NULL AFTER \`end_time\``);
    }
    if (!colNames.includes('late_cutoff')) {
      await pool.query(`ALTER TABLE \`shifts\` ADD COLUMN \`late_cutoff\` TIME DEFAULT NULL AFTER \`on_time_cutoff\``);
    }
    if (!colNames.includes('out_of_time_cutoff')) {
      await pool.query(`ALTER TABLE \`shifts\` ADD COLUMN \`out_of_time_cutoff\` TIME DEFAULT NULL AFTER \`late_cutoff\``);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`shift_assignments\` (
        \`id\` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        \`shift_id\` INT NOT NULL,
        \`user_id\` VARCHAR(36) NOT NULL,
        \`effective_from\` DATE NOT NULL,
        \`effective_to\` DATE DEFAULT NULL,
        \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_shift_assignments_user\` (\`user_id\`),
        INDEX \`idx_shift_assignments_shift\` (\`shift_id\`),
        INDEX \`idx_shift_assignments_effective\` (\`effective_from\`, \`effective_to\`),
        CONSTRAINT \`fk_sa_shift\` FOREIGN KEY (\`shift_id\`) REFERENCES \`shifts\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_sa_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
  } catch (err) {
    console.error('⚠️ [SHIFTS] Schema initialization notice:', err.message);
  }
}

/**
 * Helper to check if a shift crosses midnight (overnight shift).
 */
export function isOvernightShift(startTime, endTime) {
  if (!startTime || !endTime) return false;
  const s = String(startTime).slice(0, 5);
  const e = String(endTime).slice(0, 5);
  return e < s;
}

/**
 * Calculates duration in hours between start and end time.
 */
export function calculateShiftDurationHours(startTime, endTime) {
  if (!startTime || !endTime) return 8;
  const [sH, sM] = String(startTime).split(':').map(Number);
  const [eH, eM] = String(endTime).split(':').map(Number);
  let startMinutes = sH * 60 + (sM || 0);
  let endMinutes = eH * 60 + (eM || 0);
  if (endMinutes < startMinutes) {
    endMinutes += 24 * 60; // Overnight
  }
  return parseFloat(((endMinutes - startMinutes) / 60).toFixed(2));
}

/**
 * Converts HH:MM or HH:MM:SS string to total minutes from 00:00.
 */
export function timeToMinutes(timeStr) {
  if (!timeStr) return 0;
  const [h, m] = String(timeStr).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Formats HH:MM or minutes into 12-hour AM/PM string.
 */
export function formatTimeAmPm(timeVal) {
  let minutes = 0;
  if (typeof timeVal === 'number') {
    minutes = timeVal % 1440;
    if (minutes < 0) minutes += 1440;
  } else {
    minutes = timeToMinutes(timeVal);
  }
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const period = h >= 12 ? 'PM' : 'AM';
  const displayH = h % 12 === 0 ? 12 : h % 12;
  return `${String(displayH).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Evaluates current IST time against a Shift's timing policy dynamically.
 * Returns: { status: 'Present' | 'Late' | 'OutOfTime', onTimeWindowStr, lateWindowStr, outOfTimeStr, cutoffTimeStr }
 */
export function evaluateShiftPunchStatus(shift, istHour, istMinute, istSecond = 0) {
  const isOvernight = shift ? isOvernightShift(shift.start_time, shift.end_time) : false;

  // Baseline fallback if no shift assigned (09:00 - 18:00, On Time: 09:05, Late: 09:15)
  const startTime = shift?.start_time ? String(shift.start_time).slice(0, 5) : '09:00';
  const endTime = shift?.end_time ? String(shift.end_time).slice(0, 5) : '18:00';

  const startMin = timeToMinutes(startTime);
  const onTimeCutoffMin = shift?.on_time_cutoff 
    ? timeToMinutes(shift.on_time_cutoff) 
    : (startMin + 5);
  const lateCutoffMin = shift?.late_cutoff 
    ? timeToMinutes(shift.late_cutoff) 
    : (startMin + 15);
  const outOfTimeMin = shift?.out_of_time_cutoff 
    ? timeToMinutes(shift.out_of_time_cutoff) 
    : lateCutoffMin;

  let currentMin = istHour * 60 + istMinute;

  // Overnight adjustment
  if (isOvernight && istHour < 12 && Math.floor(startMin / 60) >= 12) {
    currentMin += 24 * 60;
  }

  // Adjust cutoffs if overnight
  let effectiveOnTimeCutoff = onTimeCutoffMin;
  let effectiveLateCutoff = lateCutoffMin;
  let effectiveOutOfTime = outOfTimeMin;

  if (isOvernight && onTimeCutoffMin < startMin) effectiveOnTimeCutoff += 24 * 60;
  if (isOvernight && lateCutoffMin < startMin) effectiveLateCutoff += 24 * 60;
  if (isOvernight && outOfTimeMin < startMin) effectiveOutOfTime += 24 * 60;

  let status = 'Present';
  const currentSecFraction = istSecond / 60;
  const currentTotal = currentMin + currentSecFraction;

  if (currentTotal > effectiveOutOfTime) {
    status = 'OutOfTime';
  } else if (currentTotal > effectiveOnTimeCutoff) {
    status = 'Late';
  } else {
    status = 'Present'; // On Time
  }

  const lateStartMin = onTimeCutoffMin + 1;

  return {
    status,
    isOvernight,
    startTimeStr: formatTimeAmPm(startTime),
    endTimeStr: formatTimeAmPm(endTime),
    onTimeWindowStr: `${formatTimeAmPm(startTime)} – ${formatTimeAmPm(onTimeCutoffMin)}`,
    lateWindowStr: `${formatTimeAmPm(lateStartMin)} – ${formatTimeAmPm(lateCutoffMin)}`,
    outOfTimeStr: `After ${formatTimeAmPm(outOfTimeMin)}`,
    cutoffTimeStr: formatTimeAmPm(outOfTimeMin)
  };
}

export const IST_TIMEZONE = 'Asia/Kolkata';

/**
 * Parses any date/timestamp into IST year, month, day, hour, minute, second, and date/time strings.
 */
export function getISTParts(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return null;

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = formatter.formatToParts(d);
  const p = {};
  parts.forEach(part => { p[part.type] = part.value; });

  const year = parseInt(p.year, 10);
  const month = parseInt(p.month, 10);
  const day = parseInt(p.day, 10);
  let hour = parseInt(p.hour, 10);
  if (hour === 24) hour = 0;
  const minute = parseInt(p.minute, 10);
  const second = parseInt(p.second, 10);

  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;

  return {
    date: d,
    dateStr,
    timeStr,
    year,
    month,
    day,
    hour,
    minute,
    second,
    totalMinutes: hour * 60 + minute + second / 60
  };
}

/**
 * Returns current or given date string in Asia/Kolkata (YYYY-MM-DD).
 */
export function getBusinessDateIST(dateInput = new Date()) {
  const parts = getISTParts(dateInput);
  return parts ? parts.dateStr : new Date().toLocaleDateString('en-CA', { timeZone: IST_TIMEZONE });
}

/**
 * Deterministically classifies a punch-in timestamp against a shift policy in Asia/Kolkata.
 * Returns: { status: 'Present' | 'Late' | 'OutOfTime', isLate, isOutOfTime, punchTimeIST, dateStrIST, timeStrIST }
 */
export function classifyAttendanceRecord(checkInTime, shift, targetDateStr = null) {
  if (!checkInTime) {
    return {
      status: 'Absent',
      isLate: false,
      isOutOfTime: false,
      dateStrIST: targetDateStr || null,
      timeStrIST: null,
      punchTimeIST: '--'
    };
  }

  const ist = getISTParts(checkInTime);
  if (!ist) {
    return {
      status: 'Present',
      isLate: false,
      isOutOfTime: false,
      dateStrIST: targetDateStr || null,
      timeStrIST: null,
      punchTimeIST: '--'
    };
  }

  // Baseline fallback if no shift assigned (09:00 - 18:00, on_time_cutoff: 09:05, late_cutoff: 09:15)
  const startTime = shift?.start_time ? String(shift.start_time).slice(0, 5) : '09:00';
  const endTime = shift?.end_time ? String(shift.end_time).slice(0, 5) : '18:00';
  const isOvernight = shift ? isOvernightShift(startTime, endTime) : false;

  const startMin = timeToMinutes(startTime);
  const onTimeCutoffMin = shift?.on_time_cutoff
    ? timeToMinutes(shift.on_time_cutoff)
    : (startMin + 5);
  const lateCutoffMin = shift?.late_cutoff
    ? timeToMinutes(shift.late_cutoff)
    : (startMin + 15);
  const outOfTimeMin = shift?.out_of_time_cutoff
    ? timeToMinutes(shift.out_of_time_cutoff)
    : lateCutoffMin;

  const currentMin = ist.hour * 60 + ist.minute;
  const currentTotal = currentMin + (ist.second / 60);

  let effectivePunchTotal = currentTotal;
  let effectiveOnTimeCutoff = onTimeCutoffMin;
  let effectiveLateCutoff = lateCutoffMin;
  let effectiveOutOfTime = outOfTimeMin;

  if (isOvernight) {
    if (ist.hour < 12 && Math.floor(startMin / 60) >= 12) {
      effectivePunchTotal += 24 * 60;
    }
    if (onTimeCutoffMin < startMin) effectiveOnTimeCutoff += 24 * 60;
    if (lateCutoffMin < startMin) effectiveLateCutoff += 24 * 60;
    if (outOfTimeMin < startMin) effectiveOutOfTime += 24 * 60;
  }

  let status = 'Present'; // On Time
  let isLate = false;
  let isOutOfTime = false;

  if (effectivePunchTotal > effectiveOutOfTime) {
    status = 'OutOfTime';
    isLate = true;
    isOutOfTime = true;
  } else if (effectivePunchTotal > effectiveOnTimeCutoff) {
    status = 'Late';
    isLate = true;
    isOutOfTime = false;
  } else {
    status = 'Present'; // On Time
    isLate = false;
    isOutOfTime = false;
  }

  return {
    status,
    isLate,
    isOutOfTime,
    punchTimeIST: formatTimeAmPm(currentMin),
    dateStrIST: ist.dateStr,
    timeStrIST: ist.timeStr,
    shiftName: shift?.name || 'Standard Schedule',
    startTimeStr: formatTimeAmPm(startTime),
    cutoffTimeStr: formatTimeAmPm(effectiveOutOfTime % 1440)
  };
}

/**
 * Retrieves the currently active shift for a given user on a specific date (defaults to today in IST).
 */
export async function getActiveShiftForUser(userId, dateStr = null) {
  if (!userId) return null;
  await ensureShiftTablesExist();

  try {
    const targetDate = dateStr || getBusinessDateIST(new Date());

    // 1. Check for specific assignment effective on targetDate
    const [rows] = await pool.query(
      `SELECT s.id, s.name, s.start_time, s.end_time, 
              s.on_time_cutoff, s.late_cutoff, s.out_of_time_cutoff,
              s.status,
              sa.id AS assignment_id, sa.effective_from, sa.effective_to
       FROM shift_assignments sa
       JOIN shifts s ON sa.shift_id = s.id
       WHERE sa.user_id = ?
         AND s.status = 'Active'
         AND sa.effective_from <= ?
         AND (sa.effective_to IS NULL OR sa.effective_to >= ?)
       ORDER BY sa.effective_from DESC, sa.id DESC
       LIMIT 1`,
      [userId, targetDate, targetDate]
    );

    let shift = rows.length > 0 ? rows[0] : null;

    // 2. If no assignment for that specific date, check if user has any active assignment
    if (!shift) {
      const [latestRows] = await pool.query(
        `SELECT s.id, s.name, s.start_time, s.end_time, 
                s.on_time_cutoff, s.late_cutoff, s.out_of_time_cutoff,
                s.status,
                sa.id AS assignment_id, sa.effective_from, sa.effective_to
         FROM shift_assignments sa
         JOIN shifts s ON sa.shift_id = s.id
         WHERE sa.user_id = ?
           AND s.status = 'Active'
         ORDER BY sa.effective_from DESC, sa.id DESC
         LIMIT 1`,
        [userId]
      );
      if (latestRows.length > 0) {
        shift = latestRows[0];
      }
    }

    // 3. Fallback to company default active shift if user has no shift assignment
    if (!shift) {
      const [defaultShifts] = await pool.query(
        `SELECT id, name, start_time, end_time,
                on_time_cutoff, late_cutoff, out_of_time_cutoff,
                status
         FROM shifts
         WHERE status = 'Active'
         ORDER BY id ASC
         LIMIT 1`
      );
      if (defaultShifts.length > 0) {
        shift = defaultShifts[0];
      }
    }

    if (!shift) {
      return null;
    }

    const isOvernight = isOvernightShift(shift.start_time, shift.end_time);
    const durationHours = calculateShiftDurationHours(shift.start_time, shift.end_time);

    // Compute policy display strings
    const startMin = timeToMinutes(shift.start_time);
    const onTimeCutoff = shift.on_time_cutoff ? String(shift.on_time_cutoff).slice(0, 5) : null;
    const lateCutoff = shift.late_cutoff ? String(shift.late_cutoff).slice(0, 5) : null;
    const outOfTimeCutoff = shift.out_of_time_cutoff ? String(shift.out_of_time_cutoff).slice(0, 5) : null;

    const onTimeMin = onTimeCutoff ? timeToMinutes(onTimeCutoff) : (startMin + 5);
    const lateCutoffMin = lateCutoff ? timeToMinutes(lateCutoff) : (startMin + 15);
    const outOfTimeMin = outOfTimeCutoff ? timeToMinutes(outOfTimeCutoff) : lateCutoffMin;

    return {
      ...shift,
      start_time: String(shift.start_time).slice(0, 5),
      end_time: String(shift.end_time).slice(0, 5),
      on_time_cutoff: onTimeCutoff || String(Math.floor(onTimeMin / 60)).padStart(2, '0') + ':' + String(onTimeMin % 60).padStart(2, '0'),
      late_cutoff: lateCutoff || String(Math.floor(lateCutoffMin / 60)).padStart(2, '0') + ':' + String(lateCutoffMin % 60).padStart(2, '0'),
      out_of_time_cutoff: outOfTimeCutoff || String(Math.floor(outOfTimeMin / 60)).padStart(2, '0') + ':' + String(outOfTimeMin % 60).padStart(2, '0'),
      is_overnight: isOvernight,
      duration_hours: durationHours,
      policy: {
        on_time_window: `${formatTimeAmPm(shift.start_time)} – ${formatTimeAmPm(onTimeMin)}`,
        late_window: `${formatTimeAmPm(onTimeMin + 1)} – ${formatTimeAmPm(lateCutoffMin)}`,
        out_of_time_threshold: `After ${formatTimeAmPm(outOfTimeMin)}`
      }
    };
  } catch (err) {
    console.error('Error fetching active shift for user:', err.message);
    return null;
  }
}
