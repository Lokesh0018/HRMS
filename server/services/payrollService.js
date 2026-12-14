// =========================================================================
// Monthly payroll engine: attendance aggregation, late-penalty policy,
// paid/unpaid leave application, editable components, lifecycle, audit, Excel.
// -------------------------------------------------------------------------
// Policy decisions (confirmed with the business owner):
//  - Daily rate = monthly GROSS (basic + HRA + other + custom allowances) / divisor.
//    Default divisor: fixed 26 days (configurable: fixed N | calendar days | working days).
//  - Deductible days = absences + late-penalty days. They are covered by the paid
//    leave balance first; the rest is unpaid. Approved unpaid leave (UL) is unpaid
//    directly. Approved paid leave (PL/PEL) is never deducted (already handled by
//    the leave workflow).
//  - Paid leave used by payroll is taken from the leave balance only when the run is
//    FINALIZED, and restored if the run is reopened (ledger entries, idempotent).
//  - Interns are included. Roles: Staff, Intern, Accountant, HR.
//  - Joining / exit (terminated_at) mid-month: earnings prorated by employed calendar
//    days; days outside employment are never counted as absences.
//  - No half-day concept exists in attendance, so none is applied.
//  - Statutory items: PF uses the configured fixed amount from salary_structure. ESI,
//    Professional Tax and TDS have no configured rates in this HRMS, so they default
//    to 0 and are entered per employee by the admin (audited).
// =========================================================================
import ExcelJS from 'exceljs';
import pool from '../config/db.js';
import { isSystemAdministrator } from './auditLogService.js';
import { getCompanyHolidaysForYear } from '../utils/holidays.js';
import { getActiveShiftForUser, classifyAttendanceRecord } from './shiftService.js';
import { resolveIsLate } from './attendanceAdjustService.js';
import { ensureLeaveSchema, getLeaveMarkersForUser, istTodayStr } from './leaveService.js';

export const PAYROLL_ROLES = ['Staff', 'Intern', 'Accountant', 'HR'];
export const RUN_STATUSES = ['Draft', 'Generated', 'Under Review', 'Approved', 'Finalized', 'Paid'];
// Status workflow removed (approve/finalize/paid): every month stays editable; paid leave is
// deducted on generate/edit via syncPayrollLeave (delta-based, never double counted).
const EDITABLE = RUN_STATUSES;

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
export const isValidMonth = (m) => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const daysIn = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`; };
const dstr = (v) => {
  if (!v) return null;
  // Dates are read as 'YYYY-MM-DD' strings (DATE columns via dateStrings, DATETIMEs via DATE_FORMAT in SQL).
  // A Date object can still arrive from other callers: render it in IST, never in the server's local zone.
  if (v instanceof Date) return new Date(v.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};
const parseJSON = (v, fb) => { if (v == null) return fb; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return fb; } };

// ---------------- schema ----------------
let ready = null;
export function ensurePayrollSchema() {
  if (!ready) {
    ready = (async () => {
      await ensureLeaveSchema();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS payroll_policy (
          id                  TINYINT UNSIGNED NOT NULL,
          late_enabled        TINYINT(1)   NOT NULL DEFAULT 1,
          late_threshold      TINYINT UNSIGNED NOT NULL DEFAULT 3,
          late_carry_forward  TINYINT(1)   NOT NULL DEFAULT 0,
          late_roles          JSON         DEFAULT NULL,
          divisor_mode        ENUM('fixed','calendar','working') NOT NULL DEFAULT 'fixed',
          fixed_divisor       TINYINT UNSIGNED NOT NULL DEFAULT 26,
          updated_by          VARCHAR(36)  DEFAULT NULL,
          updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          CONSTRAINT fk_payroll_policy_user FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query('INSERT IGNORE INTO payroll_policy (id) VALUES (1)');
      const [pcols] = await pool.query('SHOW COLUMNS FROM payroll_policy');
      const phave = new Set(pcols.map((c) => c.Field));
      const padds = [];
      if (!phave.has('overtime_enabled')) padds.push('ADD COLUMN overtime_enabled TINYINT(1) NOT NULL DEFAULT 0');
      if (!phave.has('overtime_multiplier')) padds.push('ADD COLUMN overtime_multiplier DECIMAL(4,2) NOT NULL DEFAULT 1.50');
      if (!phave.has('half_day_enabled')) padds.push('ADD COLUMN half_day_enabled TINYINT(1) NOT NULL DEFAULT 0');
      // Salary days deducted per block of `late_threshold` lates (policy: 3 lates = half a day)
      if (!phave.has('late_penalty_days')) padds.push('ADD COLUMN late_penalty_days DECIMAL(3,1) NOT NULL DEFAULT 0.5');
      if (padds.length) await pool.query(`ALTER TABLE payroll_policy ${padds.join(', ')}`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS payroll_runs (
          id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
          month           CHAR(7)      NOT NULL,
          status          ENUM('Draft','Generated','Under Review','Approved','Finalized','Paid') NOT NULL DEFAULT 'Draft',
          policy_snapshot JSON         DEFAULT NULL,
          finalize_cycle  INT UNSIGNED NOT NULL DEFAULT 0,
          created_by      VARCHAR(36)  DEFAULT NULL,
          generated_at    DATETIME     DEFAULT NULL,
          approved_by     VARCHAR(36)  DEFAULT NULL,
          approved_at     DATETIME     DEFAULT NULL,
          finalized_by    VARCHAR(36)  DEFAULT NULL,
          finalized_at    DATETIME     DEFAULT NULL,
          paid_at         DATETIME     DEFAULT NULL,
          created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_payroll_run_month (month),
          CONSTRAINT fk_payroll_run_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
          CONSTRAINT fk_payroll_run_approver FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL,
          CONSTRAINT fk_payroll_run_finalizer FOREIGN KEY (finalized_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS payroll_items (
          id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
          run_id           INT UNSIGNED NOT NULL,
          user_id          VARCHAR(36)  NOT NULL,
          employee         JSON         NOT NULL,   -- snapshot: name, ids, role, designation, joining/exit
          structure        JSON         NOT NULL,   -- snapshot of salary_structure at generation
          attendance       JSON         NOT NULL,   -- computed attendance summary
          calculated       JSON         NOT NULL,   -- engine output before overrides
          overrides        JSON         DEFAULT NULL,
          result           JSON         NOT NULL,   -- final values after overrides
          gross            DECIMAL(12,2) NOT NULL DEFAULT 0,
          deductions       DECIMAL(12,2) NOT NULL DEFAULT 0,
          net              DECIMAL(12,2) NOT NULL DEFAULT 0,
          paid_leave_used  DECIMAL(5,1)  NOT NULL DEFAULT 0,
          unpaid_days      DECIMAL(5,1)  NOT NULL DEFAULT 0,
          late_carry_out   TINYINT UNSIGNED NOT NULL DEFAULT 0,
          remarks          TEXT          DEFAULT NULL,
          generated_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_payroll_item (run_id, user_id),
          KEY idx_payroll_item_user (user_id),
          CONSTRAINT fk_payroll_item_run FOREIGN KEY (run_id) REFERENCES payroll_runs (id) ON DELETE CASCADE,
          CONSTRAINT fk_payroll_item_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS payroll_audit_log (
          id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
          run_id       INT UNSIGNED NOT NULL,
          month        CHAR(7)      NOT NULL,
          user_id      VARCHAR(36)  DEFAULT NULL,  -- employee (NULL for run-level actions)
          actor_id     VARCHAR(36)  DEFAULT NULL,
          actor_role   VARCHAR(30)  DEFAULT NULL,
          field        VARCHAR(60)  NOT NULL,
          old_value    TEXT         DEFAULT NULL,
          new_value    TEXT         DEFAULT NULL,
          reason       VARCHAR(500) DEFAULT NULL,
          created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          KEY idx_payroll_audit_run (run_id, created_at),
          KEY idx_payroll_audit_user (user_id),
          CONSTRAINT fk_payroll_audit_run FOREIGN KEY (run_id) REFERENCES payroll_runs (id) ON DELETE CASCADE,
          CONSTRAINT fk_payroll_audit_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
          CONSTRAINT fk_payroll_audit_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      // Leave ledger: payroll consumption / restoration of paid leave (superset ENUM)
      const [[txnCol]] = await pool.query("SHOW COLUMNS FROM leave_transactions LIKE 'txn_type'");
      if (txnCol && !String(txnCol.Type).includes('PAYROLL_USE')) {
        await pool.query("ALTER TABLE leave_transactions MODIFY COLUMN txn_type ENUM('ALLOCATION','DEDUCTION','RESTORE','EMERGENCY_PAID','EMERGENCY_UNPAID','ADJUSTMENT','PAYROLL_USE','PAYROLL_RESTORE') NOT NULL");
      }
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// ---------------- policy ----------------
export async function getPolicy() {
  await ensurePayrollSchema();
  const [[p]] = await pool.query('SELECT * FROM payroll_policy WHERE id = 1');
  return {
    lateEnabled: Boolean(p.late_enabled),
    lateThreshold: Number(p.late_threshold) || 3,
    latePenaltyDays: p.late_penalty_days == null ? 0.5 : Number(p.late_penalty_days),
    lateCarryForward: Boolean(p.late_carry_forward),
    lateRoles: parseJSON(p.late_roles, []) || [],
    divisorMode: p.divisor_mode,
    fixedDivisor: Number(p.fixed_divisor) || 26,
    overtimeEnabled: Boolean(p.overtime_enabled),
    overtimeMultiplier: Number(p.overtime_multiplier) || 1.5,
    halfDayEnabled: Boolean(p.half_day_enabled)
  };
}

export async function updatePolicy(input, actor) {
  const cur = await getPolicy();
  const next = { ...cur };
  if (input.lateEnabled !== undefined) next.lateEnabled = Boolean(input.lateEnabled);
  if (input.lateThreshold !== undefined) {
    const t = Number(input.lateThreshold);
    if (!Number.isInteger(t) || t < 1 || t > 31) return { error: 'Late arrivals per penalty must be a whole number between 1 and 31.' };
    next.lateThreshold = t;
  }
  if (input.latePenaltyDays !== undefined) {
    const d = Number(input.latePenaltyDays);
    if (!Number.isFinite(d) || d < 0.5 || d > 5 || Math.round(d * 2) / 2 !== d) return { error: 'Penalty per late block must be between 0.5 and 5 days, in half-day steps.' };
    next.latePenaltyDays = d;
  }
  if (input.lateCarryForward !== undefined) next.lateCarryForward = Boolean(input.lateCarryForward);
  if (input.lateRoles !== undefined) {
    if (!Array.isArray(input.lateRoles) || input.lateRoles.some((r) => !PAYROLL_ROLES.includes(r))) return { error: 'Invalid employee categories.' };
    next.lateRoles = input.lateRoles;
  }
  if (input.divisorMode !== undefined) {
    if (!['fixed', 'calendar', 'working'].includes(input.divisorMode)) return { error: 'Invalid divisor mode.' };
    next.divisorMode = input.divisorMode;
  }
  if (input.fixedDivisor !== undefined) {
    const d = Number(input.fixedDivisor);
    if (!Number.isInteger(d) || d < 1 || d > 31) return { error: 'Fixed divisor must be a whole number between 1 and 31.' };
    next.fixedDivisor = d;
  }
  if (input.overtimeEnabled !== undefined) next.overtimeEnabled = Boolean(input.overtimeEnabled);
  if (input.overtimeMultiplier !== undefined) {
    const x = Number(input.overtimeMultiplier);
    if (!Number.isFinite(x) || x < 1 || x > 5) return { error: 'Overtime multiplier must be between 1 and 5.' };
    next.overtimeMultiplier = Math.round(x * 100) / 100;
  }
  if (input.halfDayEnabled !== undefined) next.halfDayEnabled = Boolean(input.halfDayEnabled);
  await pool.query(
    `UPDATE payroll_policy SET late_enabled=?, late_threshold=?, late_penalty_days=?, late_carry_forward=?, late_roles=?, divisor_mode=?, fixed_divisor=?,
       overtime_enabled=?, overtime_multiplier=?, half_day_enabled=?, updated_by=? WHERE id=1`,
    [next.lateEnabled ? 1 : 0, next.lateThreshold, next.latePenaltyDays, next.lateCarryForward ? 1 : 0, JSON.stringify(next.lateRoles), next.divisorMode, next.fixedDivisor,
     next.overtimeEnabled ? 1 : 0, next.overtimeMultiplier, next.halfDayEnabled ? 1 : 0, actor.id]
  );
  return { ok: true, policy: next };
}

// ---------------- attendance aggregation (reuses existing rules) ----------------
/**
 * Per-employee month summary using the same rules as the attendance calendar:
 * Sunday weekly off, company holidays, shift-based late classification with admin
 * overrides, approved leave codes (PL / PEL / UL), joining & exit dates.
 */
export async function computeAttendance(emp, ym, holidaysMap = null) {
  const [y, m] = ym.split('-').map(Number);
  const nDays = daysIn(ym);
  const first = `${ym}-01`;
  const last = `${ym}-${pad(nDays)}`;
  const today = istTodayStr();
  const joinStr = dstr(emp.joining_date) || dstr(emp.created_at);
  const exitStr = emp.status === 'Terminated' && emp.terminated_at ? dstr(emp.terminated_at) : null;

  if (!holidaysMap) {
    holidaysMap = {};
    (await getCompanyHolidaysForYear(y)).forEach((h) => { holidaysMap[h.date] = h; });
  }
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(date,'%Y-%m-%d') d, check_in_time, check_out_time, working_hours, status, status_override
     FROM attendance WHERE user_id = ? AND date BETWEEN ? AND ?`, [emp.id, first, last]);
  const att = {};
  rows.forEach((r) => { if (!att[r.d]) att[r.d] = r; });
  const markers = await getLeaveMarkersForUser(emp.id, first, last);
  const [[early]] = await pool.query(
    "SELECT COUNT(*) n FROM attendance_requests WHERE user_id = ? AND type = 'Early Check-Out' AND status = 'Completed' AND date BETWEEN ? AND ?",
    [emp.id, first, last]);

  const s = {
    calendarDays: nDays, workingDaysInMonth: 0, scheduledWorkingDays: 0, employedCalendarDays: 0,
    presentDays: 0, absentDays: 0, paidLeaveDays: 0, paidEmergencyDays: 0, unpaidLeaveDays: 0,
    holidays: 0, weeklyOffs: 0, lateArrivals: 0, earlyDepartures: Number(early.n || 0),
    upcomingDays: 0, notEmployedDays: 0, totalHours: 0, avgHours: 0, overtimeHours: 0, halfDays: 0, leaveDaysWorked: 0, shiftHours: 9,
    joiningDate: joinStr, exitDate: exitStr
  };

  for (let d = 1; d <= nDays; d++) {
    const ds = `${ym}-${pad(d)}`;
    const isSunday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
    const holiday = holidaysMap[ds];
    const employed = (!joinStr || ds >= joinStr) && (!exitStr || ds <= exitStr);
    if (!isSunday && !holiday) s.workingDaysInMonth++;
    if (!employed) { s.notEmployedDays++; continue; }
    s.employedCalendarDays++;
    if (isSunday) { s.weeklyOffs++; continue; }
    if (holiday) { s.holidays++; continue; }
    s.scheduledWorkingDays++;
    const rec = att[ds];
    const mk = markers.get(ds);
    const punched = Boolean(rec && rec.check_in_time);
    const wh = punched ? Number(rec.working_hours) || 0 : 0;
    if (mk && (mk.code === 'PL' || mk.code === 'PEL')) {
      // Approved paid leave already took a day from the balance, so the day is leave even if they punched in
      if (mk.code === 'PL') s.paidLeaveDays++; else s.paidEmergencyDays++;
      if (punched) { s.leaveDaysWorked++; s.totalHours += wh; }
    } else if (punched) {
      s.presentDays++;
      s.totalHours += wh;
      const shift = await getActiveShiftForUser(emp.id, ds);
      if (resolveIsLate(rec, classifyAttendanceRecord(rec.check_in_time, shift, ds))) s.lateArrivals++;
      const shiftH = shiftLengthHours(shift);
      s.shiftHours = shiftH;
      if (rec.check_out_time && wh > 0) {
        if (wh < shiftH / 2) s.halfDays++;              // worked less than half a shift
        else if (wh > shiftH) s.overtimeHours += wh - shiftH;
      }
    } else if (mk && mk.code === 'UL') s.unpaidLeaveDays++; // approved unpaid leave / rejected emergency absence
    else if (ds >= today) s.upcomingDays++; // today isn't an absence until the day is over
    else s.absentDays++;
  }
  s.totalHours = r2(s.totalHours);
  s.overtimeHours = r2(s.overtimeHours);
  s.avgHours = s.presentDays ? r2(s.totalHours / s.presentDays) : 0;
  return s;
}

const toMin = (t) => {
  if (!t || !/^\d{1,2}:\d{2}/.test(String(t))) return null; // no shift -> no time (empty string must not become 00:00)
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
};
/** Shift length in hours from start/end (overnight shifts wrap); 9h when no shift is assigned. */
function shiftLengthHours(shift) {
  const a = toMin(shift?.start_time); const b = toMin(shift?.end_time);
  if (a == null || b == null) return 9;
  const mins = b > a ? b - a : b + 1440 - a;
  return mins > 0 ? mins / 60 : 9;
}

// ---------------- calculation ----------------
const EARN_KEYS = ['basic', 'hra', 'da', 'special', 'other', 'overtime', 'bonus', 'otherEarnings'];
const DED_KEYS = ['unpaidLeave', 'latePenalty', 'pf', 'esi', 'pt', 'tds', 'advance', 'loan', 'other'];
export const EARN_LABELS = { basic: 'Basic Salary', hra: 'HRA', da: 'DA', special: 'Special Allowance', other: 'Other Allowances', overtime: 'Overtime Payment', bonus: 'Bonus / Incentives', otherEarnings: 'Other Earnings' };
export const DED_LABELS = { unpaidLeave: 'Unpaid Leave Deduction', latePenalty: 'Late Penalty Deduction', pf: 'Provident Fund (PF)', esi: 'ESI', pt: 'Professional Tax', tds: 'TDS', advance: 'Advance Salary', loan: 'Loan Deduction', other: 'Other Deductions' };
const ATT_KEYS = ['lateArrivals', 'penaltyDays', 'paidLeaveUsed', 'unpaidDays'];
export const OVERRIDE_FIELDS = new Set([
  ...ATT_KEYS, ...EARN_KEYS.map((k) => `earnings.${k}`), ...DED_KEYS.map((k) => `deductions.${k}`),
  'netOverride', 'customEarnings', 'customDeductions'
]);

/** Pure function: same inputs -> same payroll. Overrides are applied on top of the computed values. */
export function calculatePayroll({ employee, structure, attendance, policy, leaveAvailable, carryIn = 0, overrides = {} }) {
  const ov = overrides || {};
  const has = (k) => ov[k] !== undefined && ov[k] !== null;
  const customList = parseJSON(structure?.custom_components, []) || [];
  const customAllow = customList.filter((c) => c.type === 'allowance');
  const customDed = customList.filter((c) => c.type !== 'allowance');

  const monthlyGross = r2((Number(structure?.basic_pay) || 0) + (Number(structure?.hra) || 0) + (Number(structure?.other_allowances) || 0)
    + customAllow.reduce((a, c) => a + (Number(c.amount) || 0), 0));
  const divisor = policy.divisorMode === 'calendar' ? attendance.calendarDays
    : policy.divisorMode === 'working' ? attendance.workingDaysInMonth : policy.fixedDivisor;
  const dailyRate = divisor > 0 ? monthlyGross / divisor : 0;
  const factor = attendance.calendarDays > 0 ? attendance.employedCalendarDays / attendance.calendarDays : 0;

  // Late penalty
  const applies = policy.lateEnabled && (!policy.lateRoles.length || policy.lateRoles.includes(employee.role));
  const late = has('lateArrivals') ? Number(ov.lateArrivals) : attendance.lateArrivals;
  const carry = applies && policy.lateCarryForward ? Number(carryIn) || 0 : 0;
  const totalLate = late + carry;
  // Each full block of `lateThreshold` lates deducts `latePenaltyDays` (default: 3 lates = 0.5 day).
  // Snapshots from before this setting existed used 1 full day per block.
  const perBlock = Number.isFinite(Number(policy.latePenaltyDays)) ? Number(policy.latePenaltyDays) : 1;
  const autoPenalty = applies ? Math.floor(totalLate / policy.lateThreshold) * perBlock : 0;
  const penaltyDays = has('penaltyDays') ? Number(ov.penaltyDays) : autoPenalty;
  const carryOut = applies && policy.lateCarryForward ? totalLate - Math.floor(totalLate / policy.lateThreshold) * policy.lateThreshold : 0;

  // Leave application: absences + penalties covered by paid leave first
  const halfDayDays = policy.halfDayEnabled ? 0.5 * (Number(attendance.halfDays) || 0) : 0;
  const deductible = attendance.absentDays + penaltyDays + halfDayDays;
  const available = Math.max(0, Number(leaveAvailable) || 0);
  const autoPL = Math.min(deductible, available);
  // A manual value can't take more leave than is available to this payroll
  const paidLeaveUsed = has('paidLeaveUsed') ? Math.min(Number(ov.paidLeaveUsed), available) : autoPL;
  const autoUnpaid = Math.max(0, deductible - paidLeaveUsed) + attendance.unpaidLeaveDays;
  const unpaidDays = has('unpaidDays') ? Number(ov.unpaidDays) : autoUnpaid;

  const earnings = {
    basic: r2((Number(structure?.basic_pay) || 0) * factor),
    hra: r2((Number(structure?.hra) || 0) * factor),
    da: 0, special: 0,
    other: r2((Number(structure?.other_allowances) || 0) * factor),
    overtime: policy.overtimeEnabled
      ? r2((Number(attendance.overtimeHours) || 0) * (dailyRate / (Number(attendance.shiftHours) || 9)) * (Number(policy.overtimeMultiplier) || 1.5))
      : 0,
    bonus: 0, otherEarnings: 0
  };
  const calcEarnings = { ...earnings };
  EARN_KEYS.forEach((k) => { if (has(`earnings.${k}`)) earnings[k] = r2(ov[`earnings.${k}`]); });
  const customEarnings = [
    ...customAllow.map((c) => ({ label: c.name || c.label || 'Allowance', amount: r2((Number(c.amount) || 0) * factor), source: 'structure' })),
    ...(Array.isArray(ov.customEarnings) ? ov.customEarnings.map((c) => ({ label: String(c.label), amount: r2(c.amount), source: 'manual' })) : [])
  ];
  const gross = r2(EARN_KEYS.reduce((a, k) => a + earnings[k], 0) + customEarnings.reduce((a, c) => a + c.amount, 0));

  const deductions = {
    unpaidLeave: r2(Math.min(dailyRate * unpaidDays, gross)),
    latePenalty: 0,
    pf: r2((Number(structure?.pf) || 0) * factor), // prorated for mid-month joiners/leavers like the salary
    esi: 0, pt: 0, tds: 0, advance: 0, loan: 0, other: 0
  };
  const calcDeductions = { ...deductions };
  DED_KEYS.forEach((k) => { if (has(`deductions.${k}`)) deductions[k] = r2(ov[`deductions.${k}`]); });
  const customDeductions = [
    ...customDed.map((c) => ({ label: c.name || c.label || 'Deduction', amount: r2((Number(c.amount) || 0) * factor), source: 'structure' })),
    ...(Array.isArray(ov.customDeductions) ? ov.customDeductions.map((c) => ({ label: String(c.label), amount: r2(c.amount), source: 'manual' })) : [])
  ];
  const rawDeductions = r2(DED_KEYS.reduce((a, k) => a + deductions[k], 0) + customDeductions.reduce((a, c) => a + c.amount, 0));
  const deductionShortfall = r2(Math.max(0, rawDeductions - gross)); // can't recover more than was earned this month
  const totalDeductions = r2(rawDeductions - deductionShortfall);
  const computedNet = r2(Math.max(0, gross - totalDeductions));
  const net = has('netOverride') ? r2(ov.netOverride) : computedNet;

  return {
    monthlyGross, divisor, dailyRate: r2(dailyRate), prorationFactor: Math.round(factor * 10000) / 10000,
    lateArrivals: late, lateCarryIn: carry, penaltyApplies: applies, penaltyDays, lateCarryOut: carryOut,
    deductibleDays: deductible, halfDayDays, leaveAvailable: available, paidLeaveUsed, unpaidDays,
    earnings, customEarnings, deductions, customDeductions, gross, totalDeductions, deductionShortfall, computedNet, net,
    calcEarnings, calcDeductions,
    adjustmentsTotal: r2(net - computedNet)
  };
}

// ---------------- validation of admin edits ----------------
export function validateOverride(field, value) {
  if (!OVERRIDE_FIELDS.has(field)) return `Unknown field: ${field}`;
  if (value === null) return null; // clear override
  if (field === 'customEarnings' || field === 'customDeductions') {
    if (!Array.isArray(value) || value.length > 20) return 'Custom items must be a list (max 20).';
    for (const c of value) {
      if (!c || typeof c.label !== 'string' || !c.label.trim() || c.label.length > 60) return 'Each custom item needs a label (max 60 characters).';
      const a = Number(c.amount);
      if (!Number.isFinite(a) || a < 0 || a > 10000000) return 'Custom amounts must be between 0 and 1,00,00,000.';
    }
    return null;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 'Value must be 0 or more.';
  if (ATT_KEYS.includes(field)) {
    if (n > 31) return 'Day counts cannot exceed 31.';
    if (field === 'lateArrivals' && !Number.isInteger(n)) return 'Late arrivals must be a whole number.';
    if (field !== 'lateArrivals' && Math.round(n * 2) / 2 !== n) return 'Days must be in half-day steps.';
  } else if (n > 10000000) return 'Amount is too large.';
  return null;
}

// ---------------- helpers ----------------
async function eligibleEmployees(ym, userIds = null) {
  const first = `${ym}-01`;
  const last = `${ym}-${pad(daysIn(ym))}`;
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.employee_id, u.role, u.designation, u.status, u.joining_date,
            DATE_FORMAT(u.created_at, '%Y-%m-%d') AS created_at, DATE_FORMAT(u.terminated_at, '%Y-%m-%d') AS terminated_at,
            s.basic_pay, s.hra, s.pf, s.other_allowances, s.custom_components, s.gross_salary
     FROM users u LEFT JOIN salary_structure s ON s.user_id = u.id
     WHERE u.role IN (?)
       AND COALESCE(u.joining_date, DATE(u.created_at)) <= ?
       AND (u.status IN ('Active','Locked') OR (u.status = 'Terminated' AND u.terminated_at IS NOT NULL AND DATE(u.terminated_at) >= ?))
       ${userIds ? 'AND u.id IN (?)' : ''}
     ORDER BY u.full_name`,
    userIds ? [PAYROLL_ROLES, last, first, userIds] : [PAYROLL_ROLES, last, first]);
  return rows;
}

const empSnapshot = (e) => ({
  id: e.id, full_name: e.full_name, employee_id: e.employee_id, role: e.role, designation: e.designation,
  department: e.role, status: e.status, joining_date: dstr(e.joining_date) || dstr(e.created_at), exit_date: e.status === 'Terminated' ? dstr(e.terminated_at) : null
});
const structSnapshot = (e) => ({
  basic_pay: Number(e.basic_pay) || 0, hra: Number(e.hra) || 0, pf: Number(e.pf) || 0,
  other_allowances: Number(e.other_allowances) || 0, custom_components: parseJSON(e.custom_components, []) || [],
  configured: e.basic_pay != null
});

async function carryInFor(userId, ym) {
  const [[row]] = await pool.query(
    `SELECT i.late_carry_out FROM payroll_items i JOIN payroll_runs r ON r.id = i.run_id
     WHERE r.month = ? AND i.user_id = ?`, [prevMonth(ym), userId]); // any generated run (status workflow removed)
  return row ? Number(row.late_carry_out) : 0;
}

/** Paid leave allocated for months after `ym` (leave earned later can't cover an earlier month). */
async function allocatedAfter(conn, userId, ym) {
  const [[r]] = await conn.query(
    'SELECT COALESCE(SUM(days),0) d FROM leave_allocations WHERE user_id = ? AND alloc_month > ?', [userId, ym]);
  return Number(r?.d || 0);
}

/**
 * Paid leave a payroll for `ym` may use: the current balance plus what this run already holds,
 * minus leave allocated for later months. Without the cap, November payroll generated in December
 * would spend December's fresh allocation on November absences.
 */
async function payrollUsableLeave(conn, userId, ym, runId, balance = null) {
  // A month that isn't over yet never takes paid leave: employees can still apply for it.
  // Absences are covered by leave only when the month's payroll is generated after it ends.
  if (ym >= istTodayStr().slice(0, 7)) return 0;
  let bal = balance;
  if (bal === null) {
    const [[b]] = await conn.query('SELECT available_days FROM leave_balances WHERE user_id = ?', [userId]);
    bal = Number(b?.available_days || 0);
  }
  const pool_ = Number(bal) + await runLeaveHeld(conn, runId, userId);
  return Math.max(0, pool_ - await allocatedAfter(conn, userId, ym));
}

async function audit(conn, { run, userId = null, actor, field, oldV, newV, reason }) {
  if (isSystemAdministrator(actor)) return; // System Administrator actions are not recorded
  const enc = (v) => (v === undefined || v === null ? null : (typeof v === 'object' ? JSON.stringify(v) : String(v)));
  await conn.query(
    `INSERT INTO payroll_audit_log (run_id, month, user_id, actor_id, actor_role, field, old_value, new_value, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [run.id, run.month, userId, actor.id, actor.role, field, enc(oldV), enc(newV), reason ? String(reason).slice(0, 500) : null]);
}

/** Paid leave currently held by this run for this employee (net of payroll ledger entries). */
async function runLeaveHeld(conn, runId, userId) {
  if (!runId) return 0;
  const [[r]] = await conn.query("SELECT COALESCE(-SUM(days),0) held FROM leave_transactions WHERE user_id = ? AND dedupe_key LIKE ?", [userId, `PAY:${runId}:%`]);
  return Number(r.held) || 0;
}

/**
 * Bring the leave balance in line with the paid leave this payroll uses for the employee.
 * Appends only the difference (PAYROLL_USE / PAYROLL_RESTORE) inside the caller's transaction.
 */
async function syncPayrollLeave(conn, run, userId, used, actor) {
  const held = await runLeaveHeld(conn, run.id, userId);
  const delta = Math.round((Number(used) - held) * 2) / 2;
  if (!delta) return 0;
  // Lock existing row first; INSERT IGNORE on an existing key takes a shared lock (deadlock risk)
  let [[bal]] = await conn.query('SELECT available_days FROM leave_balances WHERE user_id = ? FOR UPDATE', [userId]);
  if (!bal) {
    await conn.query('INSERT IGNORE INTO leave_balances (user_id) VALUES (?)', [userId]);
    [[bal]] = await conn.query('SELECT available_days FROM leave_balances WHERE user_id = ? FOR UPDATE', [userId]);
  }
  if (delta > 0 && Number(bal.available_days) < delta) throw Object.assign(new Error('Leave balance changed; regenerate this employee.'), { code: 'LEAVE_SHORT' });
  await conn.query(
    `INSERT INTO leave_transactions (user_id, txn_type, days, txn_date, ref_month, description, created_by, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, delta > 0 ? 'PAYROLL_USE' : 'PAYROLL_RESTORE', -delta, istTodayStr(), run.month,
     delta > 0 ? `Payroll ${run.month}: ${delta} day(s) of absence/late penalty covered by paid leave` : `Payroll ${run.month} recalculated: ${-delta} day(s) returned`,
     actor?.id || null, `PAY:${run.id}:${userId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`]);
  await conn.query('UPDATE leave_balances SET available_days = available_days - ?, total_used = GREATEST(total_used + ?, 0) WHERE user_id = ?', [delta, delta, userId]);
  return delta;
}

async function buildItem(emp, ym, policy, holidaysMap, overrides = {}, runId = null) {
  const attendance = await computeAttendance(emp, ym, holidaysMap);
  const structure = structSnapshot(emp);
  // Leave this payroll already holds for the employee counts as available to it (avoids double use on regenerate)
  // (leave allocated for later months is excluded)
  const available = await payrollUsableLeave(pool, emp.id, ym, runId);
  const carry = await carryInFor(emp.id, ym);
  const base = { employee: empSnapshot(emp), structure, attendance, policy, leaveAvailable: available, carryIn: carry };
  const calculated = calculatePayroll(base);
  const result = Object.keys(overrides || {}).length ? calculatePayroll({ ...base, overrides }) : calculated;
  return { employee: base.employee, structure, attendance, calculated, result, leaveAvailable: available, carryIn: carry };
}

async function holidaysFor(ym) {
  const map = {};
  (await getCompanyHolidaysForYear(Number(ym.slice(0, 4)))).forEach((h) => { map[h.date] = h; });
  return map;
}

// ---------------- payslip publishing (employee portal: monthly_payslips) ----------------
const PAYSLIP_STATUS = { Draft: 'Generated', Generated: 'Generated', 'Under Review': 'Generated', Approved: 'Generated', Finalized: 'Finalized', Paid: 'Paid' };

/**
 * Upserts each employee's payslip from their payroll item so it shows in their portal.
 * Every non-zero line is included (bonus, unpaid-leave deduction, TDS, ...), so the slip adds up.
 * Returns the user ids whose payslip is new or whose amounts changed (used to decide who gets an email).
 */
export async function publishPayslips(conn, run, userIds = null) {
  const [items] = await conn.query(
    `SELECT user_id, result, attendance, gross, deductions, net FROM payroll_items WHERE run_id = ? ${userIds ? 'AND user_id IN (?)' : ''}`,
    userIds ? [run.id, userIds] : [run.id]);
  const changed = [];
  const status = PAYSLIP_STATUS[run.status] || 'Generated';
  for (const it of items) {
    const res = parseJSON(it.result, {}); const att = parseJSON(it.attendance, {});
    if (!Number(res.monthlyGross) && !Number(it.net)) { // no salary structure -> no ₹0 payslip; withdraw a stale one
      await conn.query('DELETE FROM monthly_payslips WHERE user_id = ? AND month_year = ?', [it.user_id, run.month]);
      continue;
    }
    const lines = [
      ...['da', 'special', 'overtime', 'bonus', 'otherEarnings'].filter((k) => Number(res.earnings?.[k]) > 0)
        .map((k) => ({ name: EARN_LABELS[k], amount: res.earnings[k], type: 'allowance' })),
      ...(res.customEarnings || []).map((c) => ({ name: c.label, amount: c.amount, type: 'allowance' })),
      ...['unpaidLeave', 'latePenalty', 'esi', 'pt', 'tds', 'advance', 'loan', 'other'].filter((k) => Number(res.deductions?.[k]) > 0)
        .map((k) => ({ name: k === 'unpaidLeave' ? `Unpaid leave (${res.unpaidDays} day${res.unpaidDays === 1 ? '' : 's'})` : DED_LABELS[k], amount: res.deductions[k], type: 'deduction' })),
      ...(res.customDeductions || []).map((c) => ({ name: c.label, amount: c.amount, type: 'deduction' })),
      ...(Number(res.deductionShortfall) > 0 ? [{ name: 'Not recovered this month (deductions above earnings)', amount: -Number(res.deductionShortfall), type: 'deduction' }] : [])
    ];
    const [[prev]] = await conn.query('SELECT gross_salary, total_deductions, net_salary FROM monthly_payslips WHERE user_id = ? AND month_year = ?', [it.user_id, run.month]);
    const isChanged = !prev || Number(prev.net_salary) !== Number(it.net) || Number(prev.gross_salary) !== Number(it.gross) || Number(prev.total_deductions) !== Number(it.deductions);
    await conn.query(
      `INSERT INTO monthly_payslips (user_id, month_year, basic_pay, hra, pf, other_allowances, custom_breakdown, gross_salary, total_deductions, net_salary, working_days, present_days, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE basic_pay=VALUES(basic_pay), hra=VALUES(hra), pf=VALUES(pf), other_allowances=VALUES(other_allowances),
         custom_breakdown=VALUES(custom_breakdown), gross_salary=VALUES(gross_salary), total_deductions=VALUES(total_deductions),
         net_salary=VALUES(net_salary), working_days=VALUES(working_days), present_days=VALUES(present_days), status=VALUES(status)`,
      [it.user_id, run.month, res.earnings?.basic || 0, res.earnings?.hra || 0, res.deductions?.pf || 0, res.earnings?.other || 0,
       JSON.stringify(lines), it.gross, it.deductions, it.net, Math.min(255, att.scheduledWorkingDays || 0), Math.min(255, att.presentDays || 0), status]);
    if (isChanged) changed.push(it.user_id);
  }
  return changed;
}

// ---------------- public operations ----------------
export async function previewPayroll(ym, userIds = null) {
  await ensurePayrollSchema();
  const policy = await getPolicy();
  const holidays = await holidaysFor(ym);
  const [[existingRun]] = await pool.query('SELECT id FROM payroll_runs WHERE month = ?', [ym]);
  const emps = await eligibleEmployees(ym, userIds);
  const items = [];
  for (const e of emps) {
    const it = await buildItem(e, ym, policy, holidays, {}, existingRun?.id || null);
    items.push({ user_id: e.id, ...it, overrides: {}, gross: it.result.gross, deductions: it.result.totalDeductions, net: it.result.net });
  }
  return { month: ym, policy, items, preview: true };
}

export async function getRun(ym) {
  await ensurePayrollSchema();
  const [[run]] = await pool.query('SELECT * FROM payroll_runs WHERE month = ?', [ym]);
  if (!run) return null;
  const [items] = await pool.query('SELECT * FROM payroll_items WHERE run_id = ? ORDER BY JSON_UNQUOTE(JSON_EXTRACT(employee, "$.full_name"))', [run.id]);
  return {
    run: { ...run, policy_snapshot: parseJSON(run.policy_snapshot, null) },
    items: items.map((i) => ({
      ...i, employee: parseJSON(i.employee, {}), structure: parseJSON(i.structure, {}), attendance: parseJSON(i.attendance, {}),
      calculated: parseJSON(i.calculated, {}), overrides: parseJSON(i.overrides, {}) || {}, result: parseJSON(i.result, {}),
      gross: Number(i.gross), deductions: Number(i.deductions), net: Number(i.net)
    }))
  };
}

/**
 * Generate (or regenerate) a month. One run per month (UNIQUE). The run row is locked
 * FOR UPDATE, so concurrent generate calls serialize instead of duplicating.
 * Regeneration keeps each employee's manual overrides unless resetAdjustments=true.
 */
/**
 * Month ordering: once payroll history exists, a month can't be generated while the previous
 * month (with payable employees) is missing — leave and late carry-forward must flow in order.
 */
export async function previousMonthGap(ym) {
  const [[first]] = await pool.query('SELECT MIN(month) m FROM payroll_runs r WHERE EXISTS (SELECT 1 FROM payroll_items i WHERE i.run_id = r.id)');
  if (!first?.m || ym <= first.m) return null; // first payroll month (or earlier) can always be generated
  const prev = (() => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`; })();
  const [[has]] = await pool.query('SELECT 1 x FROM payroll_runs r WHERE r.month = ? AND EXISTS (SELECT 1 FROM payroll_items i WHERE i.run_id = r.id)', [prev]);
  if (has) return null;
  const payable = (await eligibleEmployees(prev)).filter((e) => e.basic_pay != null);
  return payable.length ? prev : null;
}

/** Later months that already have payroll, in order (regenerated after an earlier month changes). */
export async function laterGeneratedMonths(ym) {
  const [rows] = await pool.query('SELECT month FROM payroll_runs r WHERE month > ? AND EXISTS (SELECT 1 FROM payroll_items i WHERE i.run_id = r.id) ORDER BY month', [ym]);
  return rows.map((r) => r.month);
}

/** Current IST month and working days still to come (used to warn before generating early). */
export async function monthProgress(ym) {
  const today = istTodayStr();
  if (ym !== today.slice(0, 7)) return { current: false, remainingWorkingDays: 0 };
  const holidays = await holidaysFor(ym);
  let remaining = 0;
  for (let d = Number(today.slice(8, 10)); d <= daysIn(ym); d++) {
    const ds = `${ym}-${pad(d)}`;
    if (new Date(`${ds}T00:00:00Z`).getUTCDay() !== 0 && !holidays[ds]) remaining++;
  }
  return { current: true, remainingWorkingDays: remaining };
}

export const monthsBetween = (fromStr, toStr) => {
  const out = []; let [y, m] = String(fromStr).slice(0, 7).split('-').map(Number);
  const [ey, em] = String(toStr).slice(0, 7).split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${pad(m)}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
};

/**
 * Give back paid leave that existing payroll runs hold for this employee in these months
 * (so a leave approval can use it instead of being refused or counting the day twice).
 */
export async function releasePayrollLeave(userId, fromStr, toStr, actor) {
  await ensurePayrollSchema();
  for (const ym of monthsBetween(fromStr, toStr)) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[run]] = await conn.query('SELECT * FROM payroll_runs WHERE month = ? FOR UPDATE', [ym]);
      if (run) await syncPayrollLeave(conn, run, userId, 0, actor);
      await conn.commit();
    } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  }
}

const SYSTEM_ACTOR = { id: null, role: 'System', full_name: 'System' };

/**
 * Give employees back paid leave that payroll runs hold beyond what the rules allow
 * (a month that isn't over takes none; a past month only leave allocated up to that month).
 * Each affected employee/month is recalculated, which returns the excess to the balance.
 * Idempotent: once in line, nothing is held in excess and this does nothing.
 */
export async function reconcilePayrollLeaveHolds() {
  await ensurePayrollSchema();
  const [holds] = await pool.query(
    `SELECT r.id AS run_id, r.month, t.user_id, -SUM(t.days) AS held
       FROM payroll_runs r
       JOIN leave_transactions t ON t.dedupe_key LIKE CONCAT('PAY:', r.id, ':%')
      GROUP BY r.id, r.month, t.user_id
     HAVING held > 0
      ORDER BY r.month`);
  const fixed = [];
  for (const h of holds) {
    try {
      const allowed = await payrollUsableLeave(pool, h.user_id, h.month, h.run_id);
      if (Number(h.held) <= allowed) continue;
      const out = await generatePayroll({ ym: h.month, actor: SYSTEM_ACTOR, userIds: [h.user_id] });
      if (out.ok) fixed.push(`${h.user_id}@${h.month}`);
      else {
        // Employee no longer eligible for that month (e.g. removed): just hand the leave back
        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          const [[run]] = await conn.query('SELECT * FROM payroll_runs WHERE id = ? FOR UPDATE', [h.run_id]);
          await syncPayrollLeave(conn, run, h.user_id, 0, SYSTEM_ACTOR);
          await conn.query('UPDATE payroll_items SET paid_leave_used = 0 WHERE run_id = ? AND user_id = ?', [h.run_id, h.user_id]);
          await conn.commit();
          fixed.push(`${h.user_id}@${h.month}(released)`);
        } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
      }
    } catch (err) {
      console.error(`[PAYROLL] leave reconcile failed for ${h.user_id} ${h.month}:`, err.message);
    }
  }
  if (fixed.length) console.log(`[PAYROLL] Returned paid leave held by payroll: ${fixed.join(', ')}`);
  return { checked: holds.length, fixed: fixed.length };
}

/** Recalculate this employee's payroll in every already-generated month the dates touch. */
export async function refreshPayrollFor(userId, fromStr, toStr, actor, opts = {}) {
  await ensurePayrollSchema();
  const done = [];
  // Recalculating a month also recalculates the employee's later generated months (leave + late carry-forward flow forward)
  const touched = monthsBetween(fromStr, toStr);
  const [later] = await pool.query(
    `SELECT DISTINCT r.month FROM payroll_runs r JOIN payroll_items i ON i.run_id = r.id WHERE i.user_id = ? AND r.month > ? ORDER BY r.month`,
    [userId, touched[touched.length - 1]]);
  for (const ym of [...touched, ...later.map((x) => x.month)]) {
    const [[has]] = await pool.query('SELECT 1 x FROM payroll_items i JOIN payroll_runs r ON r.id = i.run_id WHERE r.month = ? AND i.user_id = ?', [ym, userId]);
    if (!has) continue;
    const out = await generatePayroll({ ym, actor, userIds: [userId], lockHeld: Boolean(opts.lockHeld) && touched.includes(ym) });
    if (out.ok) done.push(ym);
  }
  return done;
}

/**
 * Serialise payroll work per month across connections (generation, leave decisions, attendance fixes).
 * MySQL named locks: same-name GET_LOCK from another session waits until released.
 */
export async function withPayrollMonthLocks(months, fn) {
  const list = [...new Set(months)].sort();
  const conn = await pool.getConnection();
  const held = [];
  try {
    for (const m of list) {
      const [[r]] = await conn.query('SELECT GET_LOCK(?, 20) AS ok', [`shm_payroll_${m}`]);
      if (Number(r.ok) !== 1) throw Object.assign(new Error(`Payroll for ${m} is busy; try again.`), { code: 'PAYROLL_BUSY' });
      held.push(m);
    }
    return await fn();
  } finally {
    for (const m of held) await conn.query('SELECT RELEASE_LOCK(?)', [`shm_payroll_${m}`]).catch(() => {});
    conn.release();
  }
}

export async function generatePayroll(opts) {
  if (opts.lockHeld) return generatePayrollUnlocked(opts);
  return withPayrollMonthLocks([opts.ym], () => generatePayrollUnlocked(opts));
}

async function generatePayrollUnlocked({ ym, actor, userIds = null, resetAdjustments = false, excludeUserId = null, useCurrentSalary = false }) {
  await ensurePayrollSchema();
  const policy = await getPolicy();
  const holidays = await holidaysFor(ym);
  await pool.query('INSERT IGNORE INTO payroll_runs (month, status, created_by) VALUES (?, ?, ?)', [ym, 'Draft', actor.id]);
  // A one-employee recalculation (leave decision, attendance fix, row regenerate) must use the policy the
  // month was generated with, so other employees aren't silently recalculated with a changed policy later.
  let runPolicy = policy;
  if (userIds) {
    const [[saved]] = await pool.query('SELECT policy_snapshot FROM payroll_runs WHERE month = ?', [ym]);
    const snap = parseJSON(saved?.policy_snapshot, null);
    // Months generated before latePenaltyDays existed keep their original rule (1 day per block)
    if (snap) runPolicy = { ...policy, latePenaltyDays: 1, ...snap };
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[run]] = await conn.query('SELECT * FROM payroll_runs WHERE month = ? FOR UPDATE', [ym]);
    if (!EDITABLE.includes(run.status)) { await conn.rollback(); return { error: `Payroll for ${ym} is ${run.status}. Reopen it before regenerating.`, code: 409 }; }

    const emps = (await eligibleEmployees(ym, userIds)).filter((e) => e.id !== excludeUserId);
    if (userIds && !emps.length) { await conn.rollback(); return { error: 'No eligible employee found for this month.', code: 404 }; }
    const [existing] = await conn.query('SELECT user_id, overrides, structure FROM payroll_items WHERE run_id = ?', [run.id]);
    const prevOv = new Map(existing.map((x) => [x.user_id, parseJSON(x.overrides, {}) || {}]));
    // Data-integrity guard: a month that is already over keeps the salary it was generated with. Otherwise any
    // recalculation of a past month (attendance fix, leave decision, cascade from an earlier month) would silently
    // re-price that month's already-issued payslip at TODAY's salary. Pass useCurrentSalary to re-price on purpose.
    const pastMonth = ym < istTodayStr().slice(0, 7);
    const prevStruct = new Map(existing.map((x) => [x.user_id, parseJSON(x.structure, null)]));
    let preserved = 0;
    for (const e0 of emps) {
      const snap = prevStruct.get(e0.id);
      const e = (pastMonth && !useCurrentSalary && snap && snap.configured)
        ? { ...e0, basic_pay: snap.basic_pay, hra: snap.hra, pf: snap.pf, other_allowances: snap.other_allowances, custom_components: JSON.stringify(snap.custom_components || []) }
        : e0;
      const ov = resetAdjustments ? {} : (prevOv.get(e.id) || {});
      if (Object.keys(ov).length) preserved++;
      const it = await buildItem(e, ym, runPolicy, holidays, ov, run.id);
      // P2: no salary structure -> no payslip, so don't take paid leave either (and give back any held)
      await syncPayrollLeave(conn, run, e.id, it.structure.configured ? it.result.paidLeaveUsed : 0, actor);
      await conn.query(
        `INSERT INTO payroll_items (run_id, user_id, employee, structure, attendance, calculated, overrides, result, gross, deductions, net, paid_leave_used, unpaid_days, late_carry_out)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE employee=VALUES(employee), structure=VALUES(structure), attendance=VALUES(attendance), calculated=VALUES(calculated),
           overrides=VALUES(overrides), result=VALUES(result), gross=VALUES(gross), deductions=VALUES(deductions), net=VALUES(net),
           paid_leave_used=VALUES(paid_leave_used), unpaid_days=VALUES(unpaid_days), late_carry_out=VALUES(late_carry_out), generated_at=NOW()`,
        [run.id, e.id, JSON.stringify(it.employee), JSON.stringify(it.structure), JSON.stringify(it.attendance), JSON.stringify(it.calculated),
         JSON.stringify(ov), JSON.stringify(it.result), it.result.gross, it.result.totalDeductions, it.result.net,
         it.result.paidLeaveUsed, it.result.unpaidDays, it.result.lateCarryOut]);
      if (resetAdjustments && prevOv.get(e.id) && Object.keys(prevOv.get(e.id)).length) {
        await audit(conn, { run, userId: e.id, actor, field: 'overrides', oldV: prevOv.get(e.id), newV: {}, reason: 'Regenerated with adjustments reset' });
      }
    }
    if (userIds) await conn.query("UPDATE payroll_runs SET status = 'Generated' WHERE id = ?", [run.id]);
    else await conn.query("UPDATE payroll_runs SET status = 'Generated', policy_snapshot = ?, generated_at = NOW() WHERE id = ?", [JSON.stringify(policy), run.id]);
    // Publish payslips to the employees' portal right away (email is sent by the route for changed ones)
    const [[freshRun]] = await conn.query('SELECT * FROM payroll_runs WHERE id = ?', [run.id]);
    const changed = await publishPayslips(conn, freshRun, emps.map((e) => e.id));
    await audit(conn, { run, actor, field: 'generate', newV: { employees: emps.length, scope: userIds ? 'selected' : 'all', resetAdjustments, preserved, payslipsPublished: emps.length, salarySource: pastMonth && !useCurrentSalary ? 'kept from previous generation' : 'current salary structure' } });
    await conn.commit();
    return { ok: true, count: emps.length, preserved, published: emps.map((e) => e.id), changed };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Apply admin edits to one employee: { field: value|null }, with reason. Audited per field. */
export async function updateItem({ ym, userId, changes, reason, remarks, actor }) {
  await ensurePayrollSchema();
  if (!changes || typeof changes !== 'object') return { error: 'No changes provided.', code: 400 };
  if (!reason || !String(reason).trim()) return { error: 'A reason is required for payroll adjustments.', code: 400 };
  for (const [f, v] of Object.entries(changes)) { const e = validateOverride(f, v); if (e) return { error: e, code: 400 }; }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[run]] = await conn.query('SELECT * FROM payroll_runs WHERE month = ? FOR UPDATE', [ym]);
    if (!run) { await conn.rollback(); return { error: 'Generate payroll for this month first.', code: 404 }; }
    if (!EDITABLE.includes(run.status)) { await conn.rollback(); return { error: `Payroll is ${run.status} and locked. Reopen it to make changes.`, code: 409 }; }
    const [[item]] = await conn.query('SELECT * FROM payroll_items WHERE run_id = ? AND user_id = ? FOR UPDATE', [run.id, userId]);
    if (!item) { await conn.rollback(); return { error: 'This employee is not in the payroll for this month.', code: 404 }; }

    const employee = parseJSON(item.employee, {});
    const structure = parseJSON(item.structure, {});
    const attendance = parseJSON(item.attendance, {});
    const calculated = parseJSON(item.calculated, {});
    const before = parseJSON(item.result, {});
    const overrides = { ...(parseJSON(item.overrides, {}) || {}) };
    const policy = parseJSON(run.policy_snapshot, null) || await getPolicy();

    for (const [f, v] of Object.entries(changes)) {
      const old = overrides[f] !== undefined ? overrides[f] : null;
      if (v === null) delete overrides[f]; else overrides[f] = (f === 'customEarnings' || f === 'customDeductions') ? v.map((c) => ({ label: c.label.trim(), amount: r2(c.amount) })) : Number(v);
      await audit(conn, { run, userId, actor, field: f, oldV: old ?? '(calculated)', newV: v === null ? '(calculated)' : overrides[f], reason });
    }
    // P4: current balance (locked) + what this payroll already holds — not the value from generation time
    // Lock existing row first; INSERT IGNORE on an existing key takes a shared lock (deadlock risk)
    let [[balRow]] = await conn.query('SELECT available_days FROM leave_balances WHERE user_id = ? FOR UPDATE', [userId]);
    if (!balRow) {
      await conn.query('INSERT IGNORE INTO leave_balances (user_id) VALUES (?)', [userId]);
      [[balRow]] = await conn.query('SELECT available_days FROM leave_balances WHERE user_id = ? FOR UPDATE', [userId]);
    }
    const freshAvailable = await payrollUsableLeave(conn, userId, ym, run.id, Number(balRow?.available_days || 0));
    const result = calculatePayroll({ employee, structure, attendance, policy, leaveAvailable: freshAvailable, carryIn: calculated.lateCarryIn, overrides });
    if (structure.configured === false) result.paidLeaveUsed = 0; // P2: no structure, no leave taken
    if (result.paidLeaveUsed > freshAvailable) { await conn.rollback(); return { error: `Paid leave used can't exceed the ${freshAvailable} day(s) available.`, code: 400 }; }
    if (result.paidLeaveUsed > result.deductibleDays) { await conn.rollback(); return { error: `Paid leave used can't exceed the ${result.deductibleDays} deductible day(s).`, code: 400 }; }

    await syncPayrollLeave(conn, run, userId, structure.configured === false ? 0 : result.paidLeaveUsed, actor);
    const newRemarks = remarks !== undefined ? String(remarks).slice(0, 1000) : item.remarks;
    if (remarks !== undefined && newRemarks !== item.remarks) await audit(conn, { run, userId, actor, field: 'remarks', oldV: item.remarks, newV: newRemarks, reason });
    await conn.query(
      `UPDATE payroll_items SET overrides=?, result=?, gross=?, deductions=?, net=?, paid_leave_used=?, unpaid_days=?, late_carry_out=?, remarks=? WHERE id=?`,
      [JSON.stringify(overrides), JSON.stringify(result), result.gross, result.totalDeductions, result.net, result.paidLeaveUsed, result.unpaidDays, result.lateCarryOut, newRemarks, item.id]);
    // Admin edits are trusted (no approval round); HR edits put the payroll under review for Admin
    const [[freshRun]] = await conn.query('SELECT * FROM payroll_runs WHERE id = ?', [run.id]);
    await publishPayslips(conn, freshRun, [userId]); // portal payslip reflects the edit immediately
    await conn.commit();
    return { ok: true, before, result, overrides };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

const ALLOW_STATUS_WORKFLOW = false; // approve / finalize / paid / reopen removed from the product
const TRANSITIONS = {
  review: { from: ['Generated'], to: 'Under Review' },
  approve: { from: ['Generated', 'Under Review'], to: 'Approved', adminOnly: true },
  finalize: { from: ['Generated', 'Under Review', 'Approved'], to: 'Finalized', adminOnly: true }, // Admin can finalize without a separate approval
  paid: { from: ['Finalized'], to: 'Paid', adminOnly: true },
  reopen: { from: ['Approved', 'Finalized'], to: 'Under Review', adminOnly: true, needsReason: true }
};

/**
 * Lifecycle transitions. Finalize: deducts paid leave used (ledger, idempotent per cycle)
 * and publishes payslips. Reopen: restores that paid leave and unlocks editing.
 */
export async function transitionRun({ ym, action, actor, reason }) {
  await ensurePayrollSchema();
  if (!ALLOW_STATUS_WORKFLOW) return { error: 'The payroll status workflow is turned off. Generate or edit payroll for the month; payslips are sent on generate.', code: 410 };
  const t = TRANSITIONS[action];
  if (!t) return { error: 'Unknown action.', code: 400 };
  if (t.adminOnly && actor.role !== 'Admin') return { error: 'Only Admin can do this.', code: 403 };
  if (t.needsReason && (!reason || !String(reason).trim())) return { error: 'A reason is required to reopen payroll.', code: 400 };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[run]] = await conn.query('SELECT * FROM payroll_runs WHERE month = ? FOR UPDATE', [ym]);
    if (!run) { await conn.rollback(); return { error: 'No payroll for this month yet.', code: 404 }; }
    if (!t.from.includes(run.status)) { await conn.rollback(); return { error: `Can't ${action} payroll that is ${run.status}.`, code: 409 }; }
    const [items] = await conn.query('SELECT id, user_id, paid_leave_used, gross, deductions, net, attendance, structure, result FROM payroll_items WHERE run_id = ?', [run.id]);
    if (!items.length && action !== 'reopen') { await conn.rollback(); return { error: 'This payroll has no employees.', code: 409 }; }

    let cycle = Number(run.finalize_cycle);
    const today = istTodayStr();
    if (action === 'finalize') {
      cycle += 1;
      const short = [];
      for (const it of items) {
        const used = Number(it.paid_leave_used);
        if (used <= 0) continue;
        await conn.query('INSERT IGNORE INTO leave_balances (user_id) VALUES (?)', [it.user_id]);
        const [[bal]] = await conn.query('SELECT available_days FROM leave_balances WHERE user_id = ? FOR UPDATE', [it.user_id]);
        if (Number(bal.available_days) < used) { short.push(it.user_id); continue; }
        const [ins] = await conn.query(
          `INSERT IGNORE INTO leave_transactions (user_id, txn_type, days, txn_date, ref_month, description, created_by, dedupe_key)
           VALUES (?, 'PAYROLL_USE', ?, ?, ?, ?, ?, ?)`,
          [it.user_id, -used, today, ym, `Payroll ${ym}: ${used} day(s) of absence/late penalty covered by paid leave`, actor.id, `PAYUSE:${run.id}:${cycle}`]);
        if (ins.affectedRows) await conn.query('UPDATE leave_balances SET available_days = available_days - ?, total_used = total_used + ? WHERE user_id = ?', [used, used, it.user_id]);
      }
      if (short.length) {
        await conn.rollback();
        const [names] = await pool.query('SELECT full_name FROM users WHERE id IN (?)', [short]);
        return { error: `Leave balance changed since generation for: ${names.map((n) => n.full_name).join(', ')}. Regenerate those employees before finalizing.`, code: 409 };
      }
      await conn.query("UPDATE payroll_runs SET status='Finalized', finalize_cycle=?, finalized_by=?, finalized_at=NOW() WHERE id=?", [cycle, actor.id, run.id]);
      await publishPayslips(conn, { ...run, status: 'Finalized' });
    } else if (action === 'reopen') {
      if (run.status === 'Finalized') {
        const [uses] = await conn.query("SELECT user_id, days FROM leave_transactions WHERE dedupe_key = ? AND txn_type = 'PAYROLL_USE'", [`PAYUSE:${run.id}:${cycle}`]);
        for (const u of uses) {
          const days = Math.abs(Number(u.days));
          await conn.query('SELECT available_days FROM leave_balances WHERE user_id = ? FOR UPDATE', [u.user_id]);
          const [ins] = await conn.query(
            `INSERT IGNORE INTO leave_transactions (user_id, txn_type, days, txn_date, ref_month, description, created_by, dedupe_key)
             VALUES (?, 'PAYROLL_RESTORE', ?, ?, ?, ?, ?, ?)`,
            [u.user_id, days, today, ym, `Payroll ${ym} reopened: ${days} day(s) restored`, actor.id, `PAYRST:${run.id}:${cycle}`]);
          if (ins.affectedRows) await conn.query('UPDATE leave_balances SET available_days = available_days + ?, total_used = GREATEST(total_used - ?, 0) WHERE user_id = ?', [days, days, u.user_id]);
        }
        await conn.query("UPDATE monthly_payslips SET status = 'Generated' WHERE month_year = ? AND status = 'Finalized'", [ym]);
      }
      await conn.query("UPDATE payroll_runs SET status='Under Review' WHERE id=?", [run.id]);
    } else if (action === 'approve') {
      await conn.query("UPDATE payroll_runs SET status='Approved', approved_by=?, approved_at=NOW() WHERE id=?", [actor.id, run.id]);
    } else if (action === 'paid') {
      await conn.query("UPDATE payroll_runs SET status='Paid', paid_at=NOW() WHERE id=?", [run.id]);
      await conn.query("UPDATE monthly_payslips SET status = 'Paid' WHERE month_year = ? AND status = 'Finalized'", [ym]);
    } else {
      await conn.query('UPDATE payroll_runs SET status=? WHERE id=?', [t.to, run.id]);
    }
    await audit(conn, { run, actor, field: 'status', oldV: run.status, newV: t.to, reason });
    await conn.commit();
    return { ok: true, status: t.to, employees: items.length };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function getAudit(ym, userId = null) {
  await ensurePayrollSchema();
  const [rows] = await pool.query(
    `SELECT a.id, a.user_id, a.field, a.old_value, a.new_value, a.reason, a.created_at, a.actor_role,
            u.full_name AS actor_name, e.full_name AS employee_name, e.employee_id
     FROM payroll_audit_log a
     LEFT JOIN users u ON u.id = a.actor_id
     LEFT JOIN users e ON e.id = a.user_id
     WHERE a.month = ? ${userId ? 'AND a.user_id = ?' : ''}
     ORDER BY a.created_at DESC, a.id DESC LIMIT 500`, userId ? [ym, userId] : [ym]);
  return rows;
}

// ---------------- Excel ----------------
const NAVY = 'FF0B1B3A'; const BLUE = 'FF246BDE'; const MUTED = 'FFF8FAFC'; const BORDER = 'FFE2E8F0'; const GREEN = 'FFE8F7EE';
const INR = '"₹"#,##,##0.00';
const thin = { style: 'thin', color: { argb: BORDER } };
const box = { top: thin, left: thin, bottom: thin, right: thin };
const monthLabel = (ym) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Unique, Excel-safe sheet names (<= 31 chars, no []:*?/\). */
export function sheetNameFor(item, used) {
  const clean = (s) => String(s || '').replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim();
  const id = clean(item.employee.employee_id) || item.user_id.slice(0, 6);
  let base = `${clean(item.employee.full_name)}`.slice(0, Math.max(1, 31 - id.length - 3));
  let name = `${base} (${id})`.slice(0, 31);
  let n = 2;
  while (used.has(name.toLowerCase())) { const sfx = ` ${n++}`; name = `${base.slice(0, 31 - id.length - 3 - sfx.length)}${sfx} (${id})`.slice(0, 31); }
  used.add(name.toLowerCase());
  return name;
}

function titleBlock(ws, title, sub, width) {
  ws.mergeCells(1, 1, 1, width); ws.mergeCells(2, 1, 2, width);
  const a = ws.getCell(1, 1); a.value = 'SHM Technologies'; a.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
  a.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; a.alignment = { vertical: 'middle', indent: 1 };
  const b = ws.getCell(2, 1); b.value = `${title} · ${sub}`; b.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  b.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } }; b.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 26; ws.getRow(2).height = 20;
}

function addEmployeeSheet(wb, item, run, name) {
  const ws = wb.addWorksheet(name, { views: [{ showGridLines: false }] });
  ws.columns = [{ width: 32 }, { width: 22 }, { width: 4 }, { width: 32 }, { width: 22 }];
  const e = item.employee; const a = item.attendance; const r = item.result;
  titleBlock(ws, 'Salary Statement', monthLabel(run.month), 5);
  let row = 4;
  const section = (col, title) => {
    const c = ws.getCell(row, col); ws.mergeCells(row, col, row, col + 1);
    c.value = title; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    c.alignment = { indent: 1 };
  };
  const kv = (rr, col, k, v, fmt, bold) => {
    const kc = ws.getCell(rr, col); const vc = ws.getCell(rr, col + 1);
    kc.value = k; vc.value = v; kc.border = box; vc.border = box; kc.font = { color: { argb: 'FF475569' } };
    if (fmt) vc.numFmt = fmt; vc.alignment = { horizontal: typeof v === 'number' ? 'right' : 'left' };
    if (bold) { kc.font = { bold: true }; vc.font = { bold: true }; }
    if ((rr - row) % 2 === 0) { kc.fill = vc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: MUTED } }; }
  };
  section(1, 'EMPLOYEE DETAILS'); section(4, 'ATTENDANCE DETAILS'); row++;
  const empRows = [['Employee Name', e.full_name], ['Employee ID', e.employee_id || '-'], ['Department', e.department || '-'], ['Designation', e.designation || '-'],
    ['Joining Date', e.joining_date ? new Date(`${e.joining_date}T00:00:00Z`) : '-', 'dd-mmm-yyyy'], ['Exit Date', e.exit_date ? new Date(`${e.exit_date}T00:00:00Z`) : '-', 'dd-mmm-yyyy'],
    ['Salary Month', monthLabel(run.month)]];
  const attRows = [['Total Working Days', a.scheduledWorkingDays], ['Present Days', a.presentDays], ['Absent Days', a.absentDays],
    ['Paid Leaves (approved PL + PEL)', (a.paidLeaveDays || 0) + (a.paidEmergencyDays || 0)], ['Paid Leave used by payroll', r.paidLeaveUsed], ['Unpaid Leaves', r.unpaidDays],
    ['Holidays', a.holidays], ['Weekly Offs', a.weeklyOffs], ['Late Arrivals', r.lateArrivals], ['Penalty Leave Days', r.penaltyDays],
    ['Early Departures', a.earlyDepartures], ['Total Working Hours', a.totalHours], ['Average Working Hours', a.avgHours], ['Overtime Hours', a.overtimeHours]];
  const start = row;
  for (let i = 0; i < Math.max(empRows.length, attRows.length); i++) {
    if (empRows[i]) kv(start + i, 1, empRows[i][0], empRows[i][1], empRows[i][2]);
    if (attRows[i]) kv(start + i, 4, attRows[i][0], attRows[i][1], typeof attRows[i][1] === 'number' && !Number.isInteger(attRows[i][1]) ? '0.00' : null);
  }
  row = start + Math.max(empRows.length, attRows.length) + 1;

  section(1, 'EARNINGS'); section(4, 'DEDUCTIONS'); row++;
  const earn = [...Object.keys(EARN_LABELS).map((k) => [EARN_LABELS[k], r.earnings[k]]), ...(r.customEarnings || []).map((c) => [c.label, c.amount])];
  const ded = [...Object.keys(DED_LABELS).map((k) => [DED_LABELS[k], r.deductions[k]]), ...(r.customDeductions || []).map((c) => [c.label, c.amount])];
  const s2 = row;
  for (let i = 0; i < Math.max(earn.length, ded.length); i++) {
    if (earn[i]) kv(s2 + i, 1, earn[i][0], earn[i][1], INR);
    if (ded[i]) kv(s2 + i, 4, ded[i][0], ded[i][1], INR);
  }
  row = s2 + Math.max(earn.length, ded.length);
  kv(row, 1, 'Gross Earnings', r.gross, INR, true); kv(row, 4, 'Total Deductions', r.totalDeductions, INR, true);
  row += 2;

  section(1, 'FINAL SALARY'); row++;
  kv(row++, 1, 'Gross Earnings', r.gross, INR);
  kv(row++, 1, 'Total Deductions', r.totalDeductions, INR);
  kv(row++, 1, 'Admin Adjustments (net override)', r.adjustmentsTotal, INR);
  const netK = ws.getCell(row, 1); const netV = ws.getCell(row, 2);
  netK.value = 'NET PAYABLE SALARY'; netV.value = r.net; netV.numFmt = INR;
  [netK, netV].forEach((c) => { c.font = { bold: true, size: 12, color: { argb: 'FF065F46' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }; c.border = box; });
  row++;
  kv(row++, 1, 'Payroll Status', run.status);
  kv(row++, 1, 'Daily Rate (gross ÷ divisor)', r.dailyRate, INR);
  kv(row++, 1, 'Payroll Divisor', r.divisor);
  if (item.remarks) kv(row++, 1, 'Remarks', item.remarks);
  ws.getColumn(2).alignment = { horizontal: 'right' };
  return ws;
}

export async function buildWorkbook({ run, items }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SHM HRMS'; wb.created = new Date();
  const ws = wb.addWorksheet('Payroll Summary', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
  const cols = [
    ['Employee ID', 14], ['Employee Name', 26], ['Department', 14], ['Designation', 22], ['Basic Salary', 14, INR], ['Gross Salary', 14, INR],
    ['Working Days', 10], ['Present Days', 10], ['Absent Days', 10], ['Paid Leaves', 10], ['Unpaid Leaves', 10], ['Late Arrivals', 10],
    ['Late Penalty Leaves', 12], ['Total Working Hours', 12, '0.00'], ['Overtime Hours', 10, '0.00'], ['Total Earnings', 15, INR],
    ['Total Deductions', 15, INR], ['Net Salary', 15, INR], ['Payroll Status', 14]
  ];
  titleBlock(ws, 'Monthly Payroll Summary', `${monthLabel(run.month)} · ${run.status}`, cols.length);
  const header = ws.getRow(4);
  cols.forEach(([h, w], i) => {
    ws.getColumn(i + 1).width = w;
    const c = header.getCell(i + 1); c.value = h;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    c.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; c.border = box;
  });
  header.height = 32;
  items.forEach((it, idx) => {
    const r = it.result; const a = it.attendance; const e = it.employee;
    const row = ws.getRow(5 + idx);
    row.values = [e.employee_id || '-', e.full_name, e.department || '-', e.designation || '-', r.earnings.basic, r.monthlyGross,
      a.scheduledWorkingDays, a.presentDays, a.absentDays, (a.paidLeaveDays || 0) + (a.paidEmergencyDays || 0) + (r.paidLeaveUsed || 0),
      r.unpaidDays, r.lateArrivals, r.penaltyDays, a.totalHours, a.overtimeHours, r.gross, r.totalDeductions, r.net, run.status];
    cols.forEach(([, , fmt], i) => {
      const c = row.getCell(i + 1); c.border = box; if (fmt) c.numFmt = fmt;
      if (idx % 2) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: MUTED } };
    });
    const net = row.getCell(18); net.font = { bold: true, color: { argb: 'FF065F46' } };
  });
  const totalRow = ws.getRow(5 + items.length);
  totalRow.getCell(2).value = 'TOTAL';
  [5, 6, 16, 17, 18].forEach((ci) => {
    const L = ws.getColumn(ci).letter;
    totalRow.getCell(ci).value = items.length ? { formula: `SUM(${L}5:${L}${4 + items.length})`, result: items.reduce((s, it) => s + (ci === 5 ? it.result.earnings.basic : ci === 6 ? it.result.monthlyGross : ci === 16 ? it.result.gross : ci === 17 ? it.result.totalDeductions : it.result.net), 0) } : 0;
    totalRow.getCell(ci).numFmt = INR;
  });
  totalRow.eachCell((c) => { c.font = { bold: true }; c.border = box; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }; });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + Math.max(1, items.length), column: cols.length } };

  const used = new Set(['payroll summary']);
  items.forEach((it) => addEmployeeSheet(wb, it, run, sheetNameFor(it, used)));
  return wb;
}
