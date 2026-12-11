// =========================================================================
// Monthly attendance Excel export (Admin/HR)
// -------------------------------------------------------------------------
// One "Summary" sheet (a row per employee, linked to their sheet) plus one
// sheet per employee: month totals and a day-by-day table with check-in/out,
// late / out-of-time flags, leave, and every request raised for that day
// (leave, late punch-in, early check-out, field visit) with its reason, status,
// who decided it, when, and their remark.
// Day statuses come from buildUserMonthCalendar, so the file always matches the
// Attendance log calendar.
// =========================================================================
import ExcelJS from 'exceljs';

const NAVY = 'FF1E2A4A';
const MUTED = 'FFF5F7FA';
const BORDER = 'FFD9DEE7';
const thin = { style: 'thin', color: { argb: BORDER } };
const box = { top: thin, left: thin, bottom: thin, right: thin };
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

// Status cell colours (background, text)
const STATUS_STYLE = {
  Present: ['FFE7F6EE', 'FF065F46'],
  Late: ['FFFFF4DB', 'FF92400E'],
  'Out of time': ['FFFFE8D6', 'FF9A3412'],
  Absent: ['FFFDE8E8', 'FF991B1B'],
  Leave: ['FFE6EEFB', 'FF1E40AF'],
  Holiday: ['FFF1F0FB', 'FF5B21B6'],
  'Weekly off': ['FFF1F3F6', 'FF475569'],
  Upcoming: ['FFFFFFFF', 'FF94A3B8'],
  'Not joined': ['FFFFFFFF', 'FF94A3B8']
};

const LEAVE_LABEL = { PL: 'Paid leave', PEL: 'Emergency (paid)', UL: 'Unpaid leave' };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const monthLabel = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const fmtTime = (v) => {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(String(v).includes('T') || String(v).length > 10 ? String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : '+05:30') : NaN);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).toUpperCase();
};

const fmtDateTime = (v) => {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : '+05:30'));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
};

const fmtDate = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

/** Display status for one calendar day. */
function dayStatus(day) {
  if (day.isPresent) return day.isOutOfTime ? 'Out of time' : day.isLate ? 'Late' : 'Present';
  switch (day.status) {
    case 'Holiday': return 'Holiday';
    case 'Leave': return 'Leave';
    case 'Weekend': return 'Weekly off';
    case 'Upcoming': return 'Upcoming';
    case 'Unenrolled': return 'Not joined';
    default: return 'Absent';
  }
}

/** Excel sheet names: max 31 chars, no []:*?/\ , unique (case-insensitive). */
function uniqueSheetName(raw, used) {
  const base = String(raw).replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Employee';
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

function styleHeader(row, count) {
  for (let i = 1; i <= count; i++) {
    const c = row.getCell(i);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = fill(NAVY);
    c.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
    c.border = box;
  }
  row.height = 30;
}

function titleBlock(ws, title, subtitle, width) {
  ws.mergeCells(1, 1, 1, width);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { bold: true, size: 15, color: { argb: NAVY } };
  ws.getRow(1).height = 24;
  ws.mergeCells(2, 1, 2, width);
  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = { size: 10, color: { argb: 'FF64748B' } };
}

/**
 * Requests for one employee, grouped by YYYY-MM-DD within the month.
 * Each entry: { type, reason, status, decidedBy, decidedAt, remark }.
 */
export function groupRequestsByDate({ month, leaves = [], attendanceRequests = [], fieldVisits = [] }) {
  const byDate = new Map();
  const add = (date, entry) => {
    if (!date || date.slice(0, 7) !== month) return;
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(entry);
  };
  for (const l of leaves) {
    const type = l.leave_type === 'Emergency' ? 'Emergency leave' : l.leave_type === 'Unpaid' ? 'Unpaid leave' : 'Paid leave';
    const decided = l.status !== 'Pending';
    const entry = {
      type,
      reason: l.reason || '',
      status: l.status,
      decidedBy: !decided ? '' : l.action_by_name ? `${l.action_by_name}${l.action_by_role ? ` (${l.action_by_role})` : ''}` : (l.decision_at || l.cancelled_at ? 'System' : ''),
      decidedAt: decided ? (l.decision_at || l.cancelled_at || null) : null,
      remark: l.hr_remark || ''
    };
    // One entry per day the leave covers (inside the month)
    for (let d = new Date(`${l.from_date}T00:00:00Z`); d <= new Date(`${l.to_date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      add(d.toISOString().slice(0, 10), entry);
    }
  }
  for (const r of attendanceRequests) {
    add(r.date_str, {
      type: r.type,
      reason: r.reason || '',
      status: r.status,
      decidedBy: r.status === 'Pending' ? '' : r.reviewer_name ? `${r.reviewer_name}${r.reviewer_role ? ` (${r.reviewer_role})` : ''}` : 'System',
      decidedAt: r.status === 'Pending' ? null : r.reviewed_at,
      remark: r.admin_remarks || ''
    });
  }
  for (const f of fieldVisits) {
    add(f.date_str, {
      type: 'Field visit',
      reason: [f.client_name ? `Client: ${f.client_name}` : '', f.reason || ''].filter(Boolean).join(' — '),
      status: f.status,
      decidedBy: f.status === 'Pending' ? '' : f.reviewer_name ? `${f.reviewer_name}${f.reviewer_role ? ` (${f.reviewer_role})` : ''}` : 'System',
      decidedAt: f.status === 'Pending' ? null : f.reviewed_at,
      remark: f.admin_remarks || ''
    });
  }
  return byDate;
}

/** Month totals for one employee calendar (from buildUserMonthCalendar). */
export function summarise(calendar, requestsByDate) {
  const days = Object.values(calendar.days);
  let late = 0, outOfTime = 0, hours = 0;
  for (const d of days) {
    if (d.isPresent && d.isOutOfTime) outOfTime++;
    else if (d.isPresent && d.isLate) late++;
    if (d.isPresent) hours += Number(d.working_hours) || 0;
  }
  const reqs = [...requestsByDate.values()].flat();
  const uniq = [...new Set(reqs)]; // a multi-day leave is one request
  const count = (st) => uniq.filter((r) => r.status === st).length;
  return {
    workingDays: calendar.totalWorkingDays,
    present: calendar.totalPresent,
    absent: calendar.totalAbsent,
    leaveDays: calendar.totalLeaves,
    paidLeave: calendar.totalPaidLeaves,
    paidEmergency: calendar.totalPaidEmergency,
    unpaidLeave: calendar.totalUnpaidLeaves,
    late,
    outOfTime,
    holidays: calendar.totalHolidays,
    hours: Math.round(hours * 100) / 100,
    approved: count('Approved'),
    rejected: count('Rejected') + count('Expired'),
    pending: count('Pending')
  };
}

const SUMMARY_COLS = [
  ['Employee ID', 13], ['Employee name', 26], ['Role', 11], ['Designation', 20],
  ['Working days', 10], ['Present', 9], ['Absent', 9], ['Leave days', 9], ['Paid leave', 9], ['Emergency (paid)', 11],
  ['Unpaid leave', 9], ['Late', 8], ['Out of time', 9], ['Holidays', 9], ['Hours worked', 10],
  ['Requests approved', 10], ['Requests rejected', 10], ['Requests pending', 10]
];
const SUMMARY_KEYS = ['workingDays', 'present', 'absent', 'leaveDays', 'paidLeave', 'paidEmergency', 'unpaidLeave', 'late', 'outOfTime', 'holidays', 'hours', 'approved', 'rejected', 'pending'];

const DAY_COLS = [
  ['Date', 13], ['Day', 6], ['Status', 12], ['Check-in', 10], ['Check-out', 10], ['Hours', 7], ['Late', 6], ['Out of time', 8],
  ['Leave', 15], ['Request', 18], ['Reason', 40], ['Request status', 11], ['Approved / decided by', 24], ['Decided on', 20], ['Admin remark', 32]
];

function addEmployeeSheet(wb, sheetName, month, { calendar, requestsByDate, totals }) {
  const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 7, showGridLines: false }] });
  const u = calendar.user;
  const width = DAY_COLS.length;
  titleBlock(ws, `${u.full_name}${u.employee_id ? ` (${u.employee_id})` : ''}`,
    `${[u.role, u.designation].filter(Boolean).join(' · ')} · Attendance for ${monthLabel(month)}`, width);

  // Month totals: label row + value row
  const tiles = [
    ['Working days', totals.workingDays], ['Present', totals.present], ['Absent', totals.absent], ['Leave days', totals.leaveDays],
    ['Paid leave', totals.paidLeave], ['Emergency (paid)', totals.paidEmergency], ['Unpaid leave', totals.unpaidLeave],
    ['Late', totals.late], ['Out of time', totals.outOfTime], ['Holidays', totals.holidays], ['Hours worked', totals.hours],
    ['Approved', totals.approved], ['Rejected', totals.rejected], ['Pending', totals.pending]
  ];
  tiles.forEach(([label, value], i) => {
    const l = ws.getCell(4, i + 1);
    l.value = label; l.font = { size: 9, color: { argb: 'FF64748B' } };
    l.alignment = { wrapText: true, horizontal: 'center', vertical: 'middle' }; l.fill = fill(MUTED); l.border = box;
    const v = ws.getCell(5, i + 1);
    v.value = value; v.font = { bold: true, size: 13, color: { argb: NAVY } };
    v.alignment = { horizontal: 'center' }; v.border = box;
  });
  ws.getRow(4).height = 26;
  ws.getRow(5).height = 22;

  const header = ws.getRow(7);
  DAY_COLS.forEach(([h, w], i) => { ws.getColumn(i + 1).width = w; header.getCell(i + 1).value = h; });
  styleHeader(header, width);

  const days = Object.values(calendar.days).sort((a, b) => a.dateStr.localeCompare(b.dateStr));
  days.forEach((day, idx) => {
    const status = dayStatus(day);
    const reqs = requestsByDate.get(day.dateStr) || [];
    const join = (fn) => reqs.map(fn).join('\n');
    const leaveText = day.leave_code ? LEAVE_LABEL[day.leave_code] || day.leave_code : (day.holiday ? day.holiday.name : '');
    const row = ws.getRow(8 + idx);
    row.values = [
      fmtDate(day.dateStr), DAY_NAMES[day.dayOfWeek], status,
      day.isPresent ? fmtTime(day.check_in_time) : '', day.isPresent ? fmtTime(day.check_out_time) : '',
      day.isPresent && day.working_hours != null ? Number(day.working_hours) : '',
      // Same split as the totals: an out-of-time day is counted as out of time, not also as late
      day.isPresent && day.isLate && !day.isOutOfTime ? 'Yes' : '', day.isPresent && day.isOutOfTime ? 'Yes' : '',
      leaveText,
      join((r) => r.type), join((r) => r.reason), join((r) => r.status), join((r) => r.decidedBy || '-'),
      join((r) => (r.decidedAt ? fmtDateTime(r.decidedAt) : '-')), join((r) => r.remark || '-')
    ];
    for (let i = 1; i <= width; i++) {
      const c = row.getCell(i);
      c.border = box;
      c.alignment = { vertical: 'top', wrapText: i >= 9 };
      if (idx % 2) c.fill = fill(MUTED);
    }
    row.getCell(6).numFmt = '0.00';
    const [bg, fg] = STATUS_STYLE[status] || STATUS_STYLE.Present;
    const sc = row.getCell(3);
    sc.fill = fill(bg); sc.font = { bold: true, color: { argb: fg } }; sc.alignment = { horizontal: 'center', vertical: 'top' };
    if (status === 'Weekly off' || status === 'Upcoming' || status === 'Not joined') {
      for (let i = 1; i <= width; i++) if (i !== 3) row.getCell(i).font = { color: { argb: 'FF94A3B8' } };
    }
  });

  const noteRow = 8 + days.length + 1;
  ws.mergeCells(noteRow, 1, noteRow, width);
  const note = ws.getCell(noteRow, 1);
  note.value = 'Working days exclude Sundays and company holidays. "Upcoming" days are after the export date. Times are IST.';
  note.font = { italic: true, size: 9, color: { argb: 'FF64748B' } };
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return ws;
}

/**
 * @param {object} p
 * @param {string} p.month YYYY-MM
 * @param {Array<{calendar, requestsByDate}>} p.employees
 * @param {{full_name?: string, role?: string}} p.generatedBy
 */
export async function buildAttendanceWorkbook({ month, employees, generatedBy }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SHM HRMS';
  wb.created = new Date();

  const summary = wb.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 4, xSplit: 2, showGridLines: false }] });
  titleBlock(summary, `Attendance summary — ${monthLabel(month)}`,
    `${employees.length} employee${employees.length === 1 ? '' : 's'} · Generated ${fmtDateTime(new Date())}${generatedBy?.full_name ? ` by ${generatedBy.full_name}` : ''} · Click a name to open that employee's sheet`,
    SUMMARY_COLS.length);
  const header = summary.getRow(4);
  SUMMARY_COLS.forEach(([h, w], i) => { summary.getColumn(i + 1).width = w; header.getCell(i + 1).value = h; });
  styleHeader(header, SUMMARY_COLS.length);

  const used = new Set(['summary']);
  employees.forEach((emp, idx) => {
    const u = emp.calendar.user;
    const totals = summarise(emp.calendar, emp.requestsByDate);
    const sheetName = uniqueSheetName(`${u.full_name}${u.employee_id ? ` ${u.employee_id}` : ''}`, used);
    addEmployeeSheet(wb, sheetName, month, { ...emp, totals });

    const row = summary.getRow(5 + idx);
    row.values = [u.employee_id || '-', u.full_name, u.role || '-', u.designation || '-', ...SUMMARY_KEYS.map((k) => totals[k])];
    row.getCell(2).value = { text: u.full_name, hyperlink: `#'${sheetName.replace(/'/g, "''")}'!A1` };
    row.getCell(2).font = { color: { argb: 'FF1D4ED8' }, underline: true };
    for (let i = 1; i <= SUMMARY_COLS.length; i++) {
      const c = row.getCell(i);
      c.border = box;
      if (i >= 5) c.alignment = { horizontal: 'center' };
      if (idx % 2) c.fill = fill(MUTED);
    }
    row.getCell(15).numFmt = '0.00';
    if (totals.absent > 0) row.getCell(7).font = { bold: true, color: { argb: 'FF991B1B' } };
    if (totals.late + totals.outOfTime > 0) {
      row.getCell(12).font = { bold: true, color: { argb: 'FF92400E' } };
      row.getCell(13).font = { bold: true, color: { argb: 'FF9A3412' } };
    }
  });

  if (!employees.length) {
    summary.getCell(5, 1).value = 'No employees were on the roll in this month.';
  } else {
    const noteRow = 5 + employees.length + 1;
    summary.mergeCells(noteRow, 1, noteRow, SUMMARY_COLS.length);
    const note = summary.getCell(noteRow, 1);
    note.value = 'Working days exclude Sundays and company holidays. Leave days: approved paid, emergency and unpaid leave. Unpaid leave also counts absent days covered by a rejected emergency request.';
    note.font = { italic: true, size: 9, color: { argb: 'FF64748B' } };
  }
  summary.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: SUMMARY_COLS.length } };
  return wb;
}
