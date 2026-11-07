/**
 * Indian Standard Time (IST / Asia/Kolkata / UTC+05:30) Utility Module
 * Standardizes time calculation, formatting, and date grouping across SHM Technologies HRMS.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns YYYY-MM-DD for the Indian Standard Timezone (Asia/Kolkata)
 */
export function getIndianTodayStr(d = new Date()) {
  try {
    const dateObj = typeof d === 'string' ? new Date(d) : d;
    return new Intl.DateTimeFormat('en-CA', { timeZone: IST_TIMEZONE }).format(dateObj);
  } catch (e) {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Formats a date or timestamp string into localized Indian Date (e.g., "06 Sep 2026")
 */
export function formatISTDate(d, options = {}) {
  if (!d) return '—';
  try {
    const dateObj = typeof d === 'string' ? new Date(d) : d;
    if (isNaN(dateObj.getTime())) return String(d);
    
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: IST_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      ...options
    }).format(dateObj);
  } catch (e) {
    return String(d);
  }
}

/**
 * Formats a timestamp string into Indian Standard Time (e.g., "09:42 AM IST")
 */
export function formatISTTime(d, options = {}) {
  if (!d) return '—';
  try {
    const formatted12h = formatISTTime12h(d);
    if (formatted12h === '--:--' || formatted12h === '—') return '—';
    return `${formatted12h} IST`;
  } catch (e) {
    return String(d);
  }
}

/**
 * Standardized 12-hour Indian Standard Time (IST / Asia/Kolkata) Formatter (e.g., "04:55 PM", "09:00 AM")
 * Handles ISO UTC strings, MySQL local datetime strings, time-only strings, and Date objects.
 */
export function formatISTTime12h(d) {
  if (!d) return '--:--';
  try {
    if (typeof d === 'string') {
      const trimmed = d.trim();
      if (!trimmed) return '--:--';

      // 1. Already formatted 12h time string (e.g. '04:55 PM', '4:55 pm')
      const ampmMatch = trimmed.match(/^(0?[1-9]|1[0-2]):([0-5][0-9])(?::[0-5][0-9])?\s*(AM|PM)$/i);
      if (ampmMatch) {
        const h = ampmMatch[1].padStart(2, '0');
        const m = ampmMatch[2];
        const p = ampmMatch[3].toUpperCase();
        return `${h}:${m} ${p}`;
      }

      // 2. Raw time string (e.g. '16:55', '16:55:00', '09:05')
      const timeOnlyMatch = trimmed.match(/^([01]?[0-9]|2[0-3]):([0-5][0-9])(?::[0-5][0-9])?$/);
      if (timeOnlyMatch) {
        const h = parseInt(timeOnlyMatch[1], 10);
        const m = timeOnlyMatch[2];
        const p = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${String(h12).padStart(2, '0')}:${m} ${p}`;
      }

      // 3. Datetime string
      let dateObj;
      if (trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed)) {
        // Explicit timezone / UTC ISO
        dateObj = new Date(trimmed);
      } else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(trimmed)) {
        // Raw MySQL datetime string without timezone - represents IST in SHM system
        dateObj = new Date(trimmed.replace(' ', 'T') + '+05:30');
      } else {
        dateObj = new Date(trimmed);
      }

      if (isNaN(dateObj.getTime())) return String(d);
      return formatWithIntlIST(dateObj);
    }

    if (d instanceof Date) {
      if (isNaN(d.getTime())) return '--:--';
      return formatWithIntlIST(d);
    }

    return String(d);
  } catch (e) {
    return String(d);
  }
}

function formatWithIntlIST(dateObj) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  const parts = formatter.formatToParts(dateObj);
  const hour = (parts.find(p => p.type === 'hour')?.value || '12').padStart(2, '0');
  const minute = (parts.find(p => p.type === 'minute')?.value || '00').padStart(2, '0');
  const dayPeriod = (parts.find(p => p.type === 'dayPeriod')?.value || 'AM').toUpperCase();
  return `${hour}:${minute} ${dayPeriod}`;
}

/**
 * Formats full Date & Time in IST (e.g., "06 Sep 2026, 09:42 AM IST")
 */
export function formatISTDateTime(d) {
  if (!d) return '—';
  try {
    const dateObj = typeof d === 'string' ? new Date(d) : d;
    if (isNaN(dateObj.getTime())) return String(d);

    const datePart = formatISTDate(dateObj);
    const timePart = formatISTTime(dateObj);
    return `${datePart}, ${timePart}`;
  } catch (e) {
    return String(d);
  }
}

/**
 * Computes leave day duration between two dates (inclusive)
 */
export function calculateLeaveDays(fromDate, toDate) {
  if (!fromDate || !toDate) return 0;
  try {
    const start = new Date(fromDate);
    const end = new Date(toDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return 0;
    
    // Difference in days (inclusive)
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    return diffDays;
  } catch (e) {
    return 0;
  }
}
