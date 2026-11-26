// Company holidays
// ------------------------------------------------------------------
// - Every Sunday is a weekly off (no punch-in).
// - Any other day becomes a holiday only when Admin/HR marks it
//   (stored in `company_holidays`). No predefined/national list.
// ------------------------------------------------------------------
import pool from '../config/db.js';

let tableReady = null;

export function ensureHolidayTable() {
  if (!tableReady) {
    tableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS company_holidays (
        id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
        holiday_date  DATE         NOT NULL,
        name          VARCHAR(120) NOT NULL,
        created_by    VARCHAR(36)  DEFAULT NULL,
        created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_company_holiday_date (holiday_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `).catch((err) => {
      tableReady = null; // retry on next call
      throw err;
    });
  }
  return tableReady;
}

// Strict YYYY-MM-DD that is a real calendar date (rejects 2026-02-30)
export const isValidDateStr = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

// Calendar-date weekday, independent of server timezone
export const isSundayStr = (dateStr) => new Date(`${dateStr}T00:00:00Z`).getUTCDay() === 0;

const toHoliday = (row) => ({ date: row.date, name: row.name, type: 'Company Holiday', isCustom: true });

/** Admin-marked holidays for a calendar year (Sundays are NOT included; clients treat them as weekly off). */
export async function getCompanyHolidaysForYear(year = new Date().getFullYear()) {
  await ensureHolidayTable();
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(holiday_date, '%Y-%m-%d') AS date, name
     FROM company_holidays
     WHERE holiday_date BETWEEN ? AND ?
     ORDER BY holiday_date`,
    [`${year}-01-01`, `${year}-12-31`]
  );
  return rows.map(toHoliday);
}

/**
 * Holiday status for one date: Sunday (weekly off) or an Admin-marked holiday, else null.
 * Used to block punch-in and to show the employee holiday banner.
 */
export async function getHolidayForDate(dateStr) {
  if (!isValidDateStr(dateStr)) return null;
  if (isSundayStr(dateStr)) return { date: dateStr, name: 'Sunday', type: 'Weekly Off', isSunday: true };
  await ensureHolidayTable();
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(holiday_date, '%Y-%m-%d') AS date, name FROM company_holidays WHERE holiday_date = ? LIMIT 1`,
    [dateStr]
  );
  return rows[0] ? toHoliday(rows[0]) : null;
}

export async function upsertCompanyHoliday(dateStr, name, userId) {
  await ensureHolidayTable();
  await pool.query(
    `INSERT INTO company_holidays (holiday_date, name, created_by) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE name = VALUES(name), created_by = VALUES(created_by)`,
    [dateStr, name, userId || null]
  );
  return { date: dateStr, name, type: 'Company Holiday', isCustom: true };
}

export async function deleteCompanyHoliday(dateStr) {
  await ensureHolidayTable();
  const [result] = await pool.query('DELETE FROM company_holidays WHERE holiday_date = ?', [dateStr]);
  return result.affectedRows > 0;
}
