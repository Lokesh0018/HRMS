// =========================================================================
// Leave management: monthly paid leave, carry-forward, emergency leave
// -------------------------------------------------------------------------
// Policy
//  - Every eligible employee earns 1 paid leave per calendar month.
//  - Unused paid leave carries forward automatically (balance is cumulative).
//  - Regular leave deducts from the balance ONLY when approved.
//  - Emergency leave can be requested only when the paid balance is 0. It never
//    touches the paid balance: approved -> Paid Emergency Leave (PEL),
//    rejected -> Unpaid Leave (UL) for any day the employee was absent.
//  - Cancelling an approved regular leave restores the deducted days.
//
// Data model (all additive; existing leave_requests rows are preserved)
//  leave_balances          one row per employee; the authoritative balance, locked
//                          with SELECT ... FOR UPDATE during every balance change
//  leave_allocations       one row per employee per month (UNIQUE user+month)
//  leave_transactions      append-only ledger; UNIQUE keys stop double allocation /
//                          double deduction / double restore
//  leave_approval_history  every admin action on a leave request
//
// Eligibility (no proration invented): Active/Locked Staff, Intern, Accountant, HR
// whose joining date (fallback: created_at) is on or before the last day of the
// month. Allocation starts at go-live month (no back-fill of earlier months).
// =========================================================================
import pool from '../config/db.js';
import { getHolidayForDate, isSundayStr } from '../utils/holidays.js';

export const LEAVE_ROLES = ['Staff', 'Intern', 'Accountant', 'HR'];
const MONTHLY_ALLOCATION = 1;

// ---------------- date helpers (pure, timezone-safe on YYYY-MM-DD) ----------------
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parseDay = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00Z`);
export const monthOf = (dateStr) => String(dateStr).slice(0, 7);
export const lastDayOfMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
};
export const istTodayStr = () => {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  return ymd(ist);
};
/** Current IST date (YYYY-MM-DD) and minutes since IST midnight. */
export const istNow = () => {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  return { date: ymd(ist), minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes() };
};
export const addDaysStr = (s, n) => {
  const d = parseDay(s);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
};

// ---------------- paid leave timing rules (IST) ----------------
// - Paid (Regular) leave must be requested by 5:00 PM IST on the day before the leave starts,
//   so leave for today (or any past day) can't be raised as paid leave.
// - A paid leave still Pending at 9:00 AM IST on its first day is rejected automatically.
export const PAID_LEAVE_DEADLINE_HOUR = 17;
export const PAID_LEAVE_APPROVAL_CUTOFF_HOUR = 9;
export const AUTO_REJECT_REMARK = 'Automatically rejected: not approved before 9:00 AM on the leave day.';

/** Earliest start date a paid leave can be requested for right now. */
export function earliestPaidLeaveDate() {
  const { date, minutes } = istNow();
  return addDaysStr(date, minutes < PAID_LEAVE_DEADLINE_HOUR * 60 ? 1 : 2);
}

/** Latest leave start date whose approval window has already closed (9:00 AM IST on that day). */
function lastClosedApprovalDate() {
  const { date, minutes } = istNow();
  return minutes >= PAID_LEAVE_APPROVAL_CUTOFF_HOUR * 60 ? date : addDaysStr(date, -1);
}
export const isPaidApprovalWindowClosed = (fromStr) => String(fromStr).slice(0, 10) <= lastClosedApprovalDate();

// Calendar span of one request (inclusive). Bounded so a request like 0001-01-01..9999-12-31 can't be stored
// (per-day loops over approved ranges, e.g. getLeaveMarkersForUser, would otherwise iterate millions of days).
const MAX_LEAVE_SPAN_DAYS = 366;
const spanDays = (fromStr, toStr) => Math.round((parseDay(toStr) - parseDay(fromStr)) / 86400000) + 1;
export const isValidYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(parseDay(s)) === s;

/** Leave days between two dates (inclusive), excluding Sundays and company holidays. */
export async function countLeaveDays(fromStr, toStr) {
  let days = 0;
  const dates = [];
  for (let d = parseDay(fromStr); d <= parseDay(toStr); d.setUTCDate(d.getUTCDate() + 1)) {
    const s = ymd(d);
    if (isSundayStr(s)) continue;
    if (await getHolidayForDate(s)) continue;
    days += 1;
    dates.push(s);
    if (dates.length > 400) break; // safety
  }
  return { days, dates };
}

// ---------------- schema (idempotent, additive) ----------------
let schemaReady = null;
export function ensureLeaveSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      // Extend existing leave_requests without touching existing data
      const [cols] = await pool.query('SHOW COLUMNS FROM leave_requests');
      const have = new Set(cols.map((c) => c.Field));
      const adds = [];
      if (!have.has('leave_type')) adds.push("ADD COLUMN leave_type ENUM('Regular','Emergency','Unpaid') NOT NULL DEFAULT 'Regular'");
      if (!have.has('leave_days')) adds.push('ADD COLUMN leave_days DECIMAL(5,1) DEFAULT NULL');
      if (!have.has('pay_status')) adds.push("ADD COLUMN pay_status ENUM('Pending','Paid','Unpaid') DEFAULT NULL");
      if (!have.has('document_url')) adds.push('ADD COLUMN document_url VARCHAR(500) DEFAULT NULL');
      if (!have.has('balance_policy')) adds.push("ADD COLUMN balance_policy ENUM('legacy','v1') NOT NULL DEFAULT 'legacy'");
      if (!have.has('cancelled_at')) adds.push('ADD COLUMN cancelled_at DATETIME DEFAULT NULL');
      if (adds.length) await pool.query(`ALTER TABLE leave_requests ${adds.join(', ')}`);
      // Existing installs: widen leave_type to include Unpaid (superset, non-destructive)
      const typeCol = cols.find((c) => c.Field === 'leave_type');
      if (typeCol && !String(typeCol.Type).includes('Unpaid')) {
        await pool.query("ALTER TABLE leave_requests MODIFY COLUMN leave_type ENUM('Regular','Emergency','Unpaid') NOT NULL DEFAULT 'Regular'");
      }

      // Status: superset of the old ENUM (non-destructive)
      const statusCol = cols.find((c) => c.Field === 'status');
      if (statusCol && !String(statusCol.Type).includes('Cancelled')) {
        await pool.query("ALTER TABLE leave_requests MODIFY COLUMN status ENUM('Pending','Approved','Rejected','Cancelled') NOT NULL DEFAULT 'Pending'");
      }
      const [idx] = await pool.query("SHOW INDEX FROM leave_requests WHERE Key_name = 'idx_leave_user_range'");
      if (!idx.length) await pool.query('ALTER TABLE leave_requests ADD INDEX idx_leave_user_range (user_id, final_from_date, final_to_date)');

      await pool.query(`
        CREATE TABLE IF NOT EXISTS leave_balances (
          user_id          VARCHAR(36)  NOT NULL,
          available_days   DECIMAL(6,1) NOT NULL DEFAULT 0,
          total_allocated  DECIMAL(6,1) NOT NULL DEFAULT 0,
          total_used       DECIMAL(6,1) NOT NULL DEFAULT 0,
          updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (user_id),
          CONSTRAINT chk_leave_balance_nonneg CHECK (available_days >= 0),
          CONSTRAINT fk_leave_bal_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS leave_allocations (
          id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
          user_id       VARCHAR(36)  NOT NULL,
          alloc_month   CHAR(7)      NOT NULL,                 -- YYYY-MM
          days          DECIMAL(5,1) NOT NULL DEFAULT 1,
          carried_in    DECIMAL(6,1) NOT NULL DEFAULT 0,       -- balance carried forward into this month
          created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_leave_alloc_user_month (user_id, alloc_month),
          KEY idx_leave_alloc_month (alloc_month),
          CONSTRAINT fk_leave_alloc_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS leave_transactions (
          id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
          user_id          VARCHAR(36)  NOT NULL,
          txn_type         ENUM('ALLOCATION','DEDUCTION','RESTORE','EMERGENCY_PAID','EMERGENCY_UNPAID','ADJUSTMENT') NOT NULL,
          days             DECIMAL(5,1) NOT NULL,               -- signed effect on paid balance (0 for emergency)
          txn_date         DATE         NOT NULL,
          ref_month        CHAR(7)      NOT NULL,
          leave_request_id INT UNSIGNED DEFAULT NULL,
          description      VARCHAR(255) DEFAULT NULL,
          created_by       VARCHAR(36)  DEFAULT NULL,
          dedupe_key       VARCHAR(80)  NOT NULL,               -- e.g. ALLOC:2026-11, DED:42, RST:42
          created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_leave_txn_dedupe (user_id, dedupe_key),
          KEY idx_leave_txn_user (user_id, txn_date),
          KEY idx_leave_txn_request (leave_request_id),
          CONSTRAINT fk_leave_txn_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
          CONSTRAINT fk_leave_txn_request FOREIGN KEY (leave_request_id) REFERENCES leave_requests (id) ON DELETE SET NULL,
          CONSTRAINT fk_leave_txn_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      // Existing installs: widen txn_type to include ADJUSTMENT (superset, non-destructive)
      const [[txnCol]] = await pool.query("SHOW COLUMNS FROM leave_transactions LIKE 'txn_type'");
      if (txnCol && !String(txnCol.Type).includes('ADJUSTMENT')) {
        // Include the payroll values too (payrollService adds them): a narrower list here could race with that
        // migration on first boot and drop PAYROLL_USE / PAYROLL_RESTORE from the ENUM.
        await pool.query("ALTER TABLE leave_transactions MODIFY COLUMN txn_type ENUM('ALLOCATION','DEDUCTION','RESTORE','EMERGENCY_PAID','EMERGENCY_UNPAID','ADJUSTMENT','PAYROLL_USE','PAYROLL_RESTORE') NOT NULL");
      }

      await pool.query(`
        CREATE TABLE IF NOT EXISTS leave_approval_history (
          id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
          leave_request_id INT UNSIGNED NOT NULL,
          action           ENUM('Submitted','Approved','Rejected','Cancelled') NOT NULL,
          actor_id         VARCHAR(36)  DEFAULT NULL,
          actor_role       VARCHAR(30)  DEFAULT NULL,
          remark           TEXT         DEFAULT NULL,
          pay_status       VARCHAR(10)  DEFAULT NULL,
          balance_before   DECIMAL(6,1) DEFAULT NULL,
          balance_after    DECIMAL(6,1) DEFAULT NULL,
          created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          KEY idx_leave_hist_request (leave_request_id),
          CONSTRAINT fk_leave_hist_request FOREIGN KEY (leave_request_id) REFERENCES leave_requests (id) ON DELETE CASCADE,
          CONSTRAINT fk_leave_hist_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    })().catch((err) => { schemaReady = null; throw err; });
  }
  return schemaReady;
}

// ---------------- balance primitives (run inside a transaction) ----------------
async function lockBalance(conn, userId) {
  // Lock the existing row first (exclusive). INSERT IGNORE on an existing key takes a shared lock,
  // and two transactions upgrading shared -> exclusive on the same row deadlock each other.
  let [[row]] = await conn.query('SELECT * FROM leave_balances WHERE user_id = ? FOR UPDATE', [userId]);
  if (!row) {
    await conn.query('INSERT IGNORE INTO leave_balances (user_id) VALUES (?)', [userId]);
    [[row]] = await conn.query('SELECT * FROM leave_balances WHERE user_id = ? FOR UPDATE', [userId]);
  }
  return row;
}

/** Retry a whole transaction once if MySQL picked it as a deadlock victim (safe: it was rolled back). */
async function withDeadlockRetry(fn) {
  try { return await fn(); } catch (err) {
    if (err?.code !== 'ER_LOCK_DEADLOCK' && err?.errno !== 1213) throw err;
    await new Promise((r) => setTimeout(r, 50 + Math.random() * 100));
    return fn();
  }
}

/** Insert a ledger row; returns false if this dedupe key already exists (idempotent). */
async function addTxn(conn, { userId, type, days, date, refMonth, requestId = null, description, createdBy = null, dedupeKey }) {
  const [r] = await conn.query(
    `INSERT IGNORE INTO leave_transactions
       (user_id, txn_type, days, txn_date, ref_month, leave_request_id, description, created_by, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, type, days, date, refMonth, requestId, description, createdBy, dedupeKey]
  );
  return r.affectedRows === 1;
}

// ---------------- monthly allocation ----------------
export async function allocateForMonth(ym, { onlyUserId = null } = {}) {
  await ensureLeaveSchema();
  const monthEnd = lastDayOfMonth(ym);
  const [users] = await pool.query(
    `SELECT id FROM users
     WHERE status IN ('Active','Locked') AND role IN (?)
       AND COALESCE(joining_date, DATE(created_at)) <= ?
       ${onlyUserId ? 'AND id = ?' : ''}`,
    onlyUserId ? [LEAVE_ROLES, monthEnd, onlyUserId] : [LEAVE_ROLES, monthEnd]
  );
  let granted = 0;
  for (const u of users) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const bal = await lockBalance(conn, u.id);
      const [ins] = await conn.query(
        'INSERT IGNORE INTO leave_allocations (user_id, alloc_month, days, carried_in) VALUES (?, ?, ?, ?)',
        [u.id, ym, MONTHLY_ALLOCATION, bal.available_days]
      );
      if (ins.affectedRows === 1) {
        await addTxn(conn, {
          userId: u.id, type: 'ALLOCATION', days: MONTHLY_ALLOCATION, date: `${ym}-01`, refMonth: ym,
          description: `Monthly paid leave for ${ym}`, dedupeKey: `ALLOC:${ym}`
        });
        await conn.query(
          'UPDATE leave_balances SET available_days = available_days + ?, total_allocated = total_allocated + ? WHERE user_id = ?',
          [MONTHLY_ALLOCATION, MONTHLY_ALLOCATION, u.id]
        );
        granted += 1;
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      console.error(`[LEAVE] allocation failed for ${u.id} (${ym}):`, err.message);
    } finally {
      conn.release();
    }
  }
  return { month: ym, eligible: users.length, granted };
}

/** Allocate the current IST month (safe to call any number of times). */
export const runMonthlyAllocation = () => allocateForMonth(monthOf(istTodayStr()));

export function startLeaveAllocationScheduler() {
  const run = () => runMonthlyAllocation()
    .then((r) => { if (r.granted) console.log(`[LEAVE] Allocated ${r.granted}/${r.eligible} paid leaves for ${r.month}`); })
    .catch((err) => console.error('[LEAVE] monthly allocation error:', err.message));
  setTimeout(run, 4000);
  return setInterval(run, 6 * 60 * 60 * 1000); // re-check every 6h; month rollover picked up within 6h
}

// ---------------- balance summary ----------------
export async function getBalanceSummary(userId) {
  await ensureLeaveSchema();
  const ym = monthOf(istTodayStr());
  const [[bal]] = await pool.query('SELECT * FROM leave_balances WHERE user_id = ?', [userId]);
  const [[alloc]] = await pool.query('SELECT days, carried_in FROM leave_allocations WHERE user_id = ? AND alloc_month = ?', [userId, ym]);
  const [[used]] = await pool.query(
    `SELECT COALESCE(-SUM(CASE WHEN txn_type='DEDUCTION' THEN days END),0) AS deducted,
            COALESCE(SUM(CASE WHEN txn_type='RESTORE' THEN days END),0) AS restored,
            COALESCE(SUM(CASE WHEN txn_type='ADJUSTMENT' THEN days END),0) AS adjusted,
            COALESCE(-SUM(CASE WHEN txn_type IN ('PAYROLL_USE','PAYROLL_RESTORE') THEN days END),0) AS payroll
     FROM leave_transactions WHERE user_id = ?`, [userId]);
  const [[emer]] = await pool.query(
    `SELECT COUNT(*) AS total,
            SUM(status='Pending') AS pending,
            SUM(status='Approved') AS approved,
            SUM(status='Rejected') AS rejected
     FROM leave_requests WHERE user_id = ? AND leave_type = 'Emergency'`, [userId]);
  const [[unpaid]] = await pool.query(
    "SELECT COALESCE(SUM(leave_days),0) AS days FROM leave_requests WHERE user_id = ? AND pay_status = 'Unpaid'", [userId]);
  return {
    month: ym,
    available: Number(bal?.available_days || 0),
    currentMonthAllocation: Number(alloc?.days || 0),
    carriedForward: Number(alloc?.carried_in ?? Math.max(0, Number(bal?.available_days || 0) - Number(alloc?.days || 0))),
    totalAllocated: Number(bal?.total_allocated || 0),
    // Approved leave requests plus paid leave payroll used to cover absences / late penalties
    paidUsed: Number(used.deducted) - Number(used.restored) + Math.max(0, Number(used.payroll)),
    payrollUsed: Math.max(0, Number(used.payroll)),
    adjustments: Number(used.adjusted),
    emergency: {
      total: Number(emer.total || 0), pending: Number(emer.pending || 0),
      approved: Number(emer.approved || 0), rejected: Number(emer.rejected || 0)
    },
    unpaidDays: Number(unpaid.days || 0)
  };
}

/**
 * Admin manual adjustment (+/- days) to an employee's paid balance. Locked + audited.
 * Cannot take the balance below 0.
 */
export async function adjustBalance({ userId, delta, reason, actor }) {
  return withDeadlockRetry(() => adjustBalanceOnce({ userId, delta, reason, actor }));
}

async function adjustBalanceOnce({ userId, delta, reason, actor }) {
  await ensureLeaveSchema();
  const d = Math.round(Number(delta) * 2) / 2; // half-day steps
  if (!Number.isFinite(d) || d === 0 || Math.abs(d) > 60) return { error: 'Adjustment must be between -60 and 60 days (not 0).', code: 400 };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const bal = await lockBalance(conn, userId);
    const before = Number(bal.available_days);
    if (before + d < 0) { await conn.rollback(); return { error: `Can’t remove ${Math.abs(d)} — the employee only has ${before} available.`, code: 409, balance: before }; }
    const today = istTodayStr();
    await addTxn(conn, {
      userId, type: 'ADJUSTMENT', days: d, date: today, refMonth: monthOf(today), createdBy: actor.id,
      description: `${d > 0 ? 'Added' : 'Removed'} ${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} by ${actor.role}: ${reason}`.slice(0, 255),
      dedupeKey: `ADJ:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`
    });
    await conn.query('UPDATE leave_balances SET available_days = available_days + ? WHERE user_id = ?', [d, userId]);
    await conn.commit();
    return { ok: true, balanceBefore: before, balanceAfter: before + d, delta: d };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function getLedger(userId, limit = 100) {
  await ensureLeaveSchema();
  const [rows] = await pool.query(
    `SELECT id, txn_type, days, DATE_FORMAT(txn_date,'%Y-%m-%d') AS txn_date, ref_month, leave_request_id, description, created_at
     FROM leave_transactions WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`, [userId, limit]);
  return rows;
}

export async function getAllocationHistory(userId) {
  await ensureLeaveSchema();
  const [rows] = await pool.query(
    'SELECT alloc_month, days, carried_in, created_at FROM leave_allocations WHERE user_id = ? ORDER BY alloc_month DESC', [userId]);
  return rows;
}

// ---------------- application validation (used by POST /requests/leave) ----------------
/**
 * Server-side checks for a new leave application. Returns { ok, error?, days, dates }.
 * Never trusts any balance sent by the client.
 */
export async function validateApplication({ userId, leaveType, fromDate, toDate }) {
  await ensureLeaveSchema();
  if (!['Regular', 'Emergency', 'Unpaid'].includes(leaveType)) return { ok: false, error: 'Leave type must be Regular, Emergency or Unpaid.' };
  if (!isValidYmd(fromDate) || !isValidYmd(toDate)) return { ok: false, error: 'Please choose valid From and To dates.' };
  if (fromDate > toDate) return { ok: false, error: 'From date cannot be after To date.' };
  if (spanDays(fromDate, toDate) > MAX_LEAVE_SPAN_DAYS) return { ok: false, error: `A single leave request can cover at most ${MAX_LEAVE_SPAN_DAYS} days.` };
  // Emergency/Unpaid may be for today or past days (reviewed by Admin/HR as usual).
  // Paid leave must be requested by 5:00 PM IST the day before it starts.
  if (leaveType === 'Regular') {
    const earliest = earliestPaidLeaveDate();
    if (fromDate < earliest) {
      return { ok: false, error: `Paid leave must be requested by 5:00 PM the day before. The earliest date you can apply for now is ${earliest}. For today, apply for emergency or unpaid leave.` };
    }
  }

  const { days, dates } = await countLeaveDays(fromDate, toDate);
  if (days <= 0) return { ok: false, error: 'The selected dates are all Sundays or company holidays — no leave is needed.' };

  const [overlap] = await pool.query(
    `SELECT id, DATE_FORMAT(final_from_date,'%Y-%m-%d') f, DATE_FORMAT(final_to_date,'%Y-%m-%d') t, status FROM leave_requests
     WHERE user_id = ? AND status IN ('Pending','Approved')
       AND final_from_date <= ? AND final_to_date >= ? LIMIT 1`,
    [userId, toDate, fromDate]
  );
  if (overlap.length) {
    const o = overlap[0];
    return { ok: false, error: `These dates overlap your ${o.status.toLowerCase()} leave (${o.f} to ${o.t}).` };
  }

  const summary = await getBalanceSummary(userId);
  // Pending regular requests are not deducted yet, but they can't be double-booked against the same balance
  const [[pend]] = await pool.query(
    "SELECT COALESCE(SUM(leave_days),0) d FROM leave_requests WHERE user_id = ? AND status = 'Pending' AND leave_type = 'Regular' AND balance_policy = 'v1'",
    [userId]);
  const free = Math.max(0, summary.available - Number(pend.d || 0));
  if (leaveType === 'Regular') {
    if (days > free) {
      return {
        ok: false,
        error: `You have ${summary.available} paid leave${summary.available === 1 ? '' : 's'} available${Number(pend.d) ? ` (${Number(pend.d)} already requested and pending)` : ''}, but this request needs ${days}.`,
        days, summary
      };
    }
  } else if (leaveType === 'Unpaid') {
    // Unpaid leave: always allowed (needs approval), never touches the paid balance
  } else if (free > 0) {
    // Emergency: allowed once the paid balance is used up OR fully reserved by pending regular requests
    return { ok: false, error: `Emergency leave is only available once your paid leave is used up. You still have ${free} unreserved paid leave${free === 1 ? '' : 's'} — please apply for regular leave.`, days, summary };
  }
  return { ok: true, days, dates, summary };
}

// ---------------- decisions (used by PUT /requests/leave/:id/decision) ----------------
/**
 * Apply an approval/rejection with balance effects inside one DB transaction.
 * Locks the request row and the employee's balance row, so concurrent approvals
 * can't spend the same balance twice.
 */
export async function decideLeave({ requestId, status, actor, remark, finalFrom, finalTo, reportingTime }) {
  return withDeadlockRetry(() => decideLeaveOnce({ requestId, status, actor, remark, finalFrom, finalTo, reportingTime }));
}

async function decideLeaveOnce({ requestId, status, actor, remark, finalFrom, finalTo, reportingTime }) {
  await ensureLeaveSchema();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[reqRow]] = await conn.query('SELECT * FROM leave_requests WHERE id = ? FOR UPDATE', [requestId]);
    if (!reqRow) { await conn.rollback(); return { error: 'Leave request record not found.', code: 404 }; }
    if (reqRow.status !== 'Pending') { await conn.rollback(); return { error: `This request is already ${reqRow.status.toLowerCase()}.`, code: 409 }; }
    if (reqRow.user_id === actor.id) { await conn.rollback(); return { error: 'You can’t decide your own leave request.', code: 403 }; }
    if (status === 'Approved' && reqRow.leave_type === 'Regular' && isPaidApprovalWindowClosed(reqRow.final_from_date)) {
      await conn.rollback();
      return { error: 'Too late to approve: paid leave must be approved before 9:00 AM on the leave day. This request is rejected automatically.', code: 409 };
    }

    const from = String(finalFrom || reqRow.final_from_date || reqRow.requested_from_date).slice(0, 10);
    const to = String(finalTo || reqRow.final_to_date || reqRow.requested_to_date).slice(0, 10);
    const fromStr = from.length === 10 ? from : ymd(new Date(reqRow.final_from_date));
    const toStr = to.length === 10 ? to : ymd(new Date(reqRow.final_to_date));
    if (fromStr > toStr) { await conn.rollback(); return { error: 'Final From Date cannot be after Final To Date.', code: 400 }; }
    if (spanDays(fromStr, toStr) > MAX_LEAVE_SPAN_DAYS) { await conn.rollback(); return { error: `A single leave can cover at most ${MAX_LEAVE_SPAN_DAYS} days.`, code: 400 }; }

    // Final dates may be edited on approval: they must not overlap the employee's other Pending/Approved leave
    if (status === 'Approved') {
      const [overlap] = await conn.query(
        `SELECT id, DATE_FORMAT(final_from_date,'%Y-%m-%d') f, DATE_FORMAT(final_to_date,'%Y-%m-%d') t, status FROM leave_requests
         WHERE user_id = ? AND id != ? AND status IN ('Pending','Approved')
           AND final_from_date <= ? AND final_to_date >= ? LIMIT 1`,
        [reqRow.user_id, reqRow.id, toStr, fromStr]
      );
      if (overlap.length) {
        const o = overlap[0];
        await conn.rollback();
        return { error: `These dates overlap the employee's ${o.status.toLowerCase()} leave (${o.f} to ${o.t}).`, code: 409 };
      }
    }

    const { days } = await countLeaveDays(fromStr, toStr);
    const isV1 = reqRow.balance_policy === 'v1' || reqRow.leave_type !== 'Regular';
    const bal = await lockBalance(conn, reqRow.user_id);
    const before = Number(bal.available_days);
    let after = before;
    let payStatus = null;
    const today = istTodayStr();

    if (status === 'Approved' && reqRow.leave_type === 'Regular' && isV1) {
      if (days > before) {
        await conn.rollback();
        return { error: `Not enough paid leave: the employee has ${before} available but this needs ${days}.`, code: 409, balance: before };
      }
      const inserted = await addTxn(conn, {
        userId: reqRow.user_id, type: 'DEDUCTION', days: -days, date: today, refMonth: monthOf(fromStr), requestId: reqRow.id,
        description: `Paid leave ${fromStr} to ${toStr}`, createdBy: actor.id, dedupeKey: `DED:${reqRow.id}`
      });
      if (inserted) {
        await conn.query('UPDATE leave_balances SET available_days = available_days - ?, total_used = total_used + ? WHERE user_id = ?', [days, days, reqRow.user_id]);
        after = before - days;
      }
      payStatus = 'Paid';
    } else if (reqRow.leave_type === 'Unpaid') {
      payStatus = status === 'Approved' ? 'Unpaid' : null; // rejected unpaid request: employee is expected at work
    } else if (reqRow.leave_type === 'Emergency') {
      payStatus = status === 'Approved' ? 'Paid' : 'Unpaid';
      await addTxn(conn, {
        userId: reqRow.user_id, type: status === 'Approved' ? 'EMERGENCY_PAID' : 'EMERGENCY_UNPAID', days: 0, date: today, refMonth: monthOf(fromStr),
        requestId: reqRow.id, createdBy: actor.id, dedupeKey: `EMG:${reqRow.id}`,
        description: `Emergency leave ${fromStr} to ${toStr} (${days} day${days === 1 ? '' : 's'}) ${status === 'Approved' ? 'approved as paid' : 'rejected — unpaid if absent'}`
      });
    } else if (status === 'Approved') {
      payStatus = 'Paid'; // legacy request approved without balance effect
    }

    await conn.query(
      `UPDATE leave_requests
       SET status = ?, final_from_date = ?, final_to_date = ?, reporting_time = ?, hr_remark = ?,
           action_by = ?, decision_at = NOW(), leave_days = ?, pay_status = ?
       WHERE id = ?`,
      [status, fromStr, toStr, reportingTime || reqRow.reporting_time, remark || null, actor.id, days, payStatus, reqRow.id]
    );
    await conn.query(
      `INSERT INTO leave_approval_history (leave_request_id, action, actor_id, actor_role, remark, pay_status, balance_before, balance_after)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [reqRow.id, status, actor.id, actor.role, remark || null, payStatus, before, after]
    );
    await conn.commit();
    return { ok: true, request: { ...reqRow, status, final_from_date: fromStr, final_to_date: toStr, leave_days: days, pay_status: payStatus }, balanceBefore: before, balanceAfter: after };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Reject every paid (Regular) leave still Pending after 9:00 AM IST on its first day.
 * Idempotent: each row is re-checked under a lock. Returns the rejected requests.
 */
export async function autoRejectExpiredPaidLeaves() {
  await ensureLeaveSchema();
  const cutoff = lastClosedApprovalDate();
  const [candidates] = await pool.query(
    "SELECT id FROM leave_requests WHERE status = 'Pending' AND leave_type = 'Regular' AND final_from_date <= ? ORDER BY id LIMIT 500",
    [cutoff]);
  const rejected = [];
  for (const { id } of candidates) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[r]] = await conn.query('SELECT * FROM leave_requests WHERE id = ? FOR UPDATE', [id]);
      if (!r || r.status !== 'Pending' || r.leave_type !== 'Regular' || String(r.final_from_date).slice(0, 10) > cutoff) {
        await conn.rollback();
        continue;
      }
      const [[bal]] = await conn.query('SELECT available_days FROM leave_balances WHERE user_id = ?', [r.user_id]);
      const balance = bal ? Number(bal.available_days) : null;
      await conn.query(
        `UPDATE leave_requests SET status = 'Rejected', hr_remark = ?, action_by = NULL, decision_at = NOW(), pay_status = NULL
         WHERE id = ?`, [AUTO_REJECT_REMARK, id]);
      await conn.query(
        `INSERT INTO leave_approval_history (leave_request_id, action, actor_id, actor_role, remark, balance_before, balance_after)
         VALUES (?, 'Rejected', NULL, 'System', ?, ?, ?)`, [id, AUTO_REJECT_REMARK, balance, balance]);
      await conn.commit();
      rejected.push({ ...r, status: 'Rejected', hr_remark: AUTO_REJECT_REMARK, balance });
    } catch (err) {
      await conn.rollback();
      console.error(`[LEAVE] auto-reject failed for request ${id}:`, err.message);
    } finally {
      conn.release();
    }
  }
  return rejected;
}

/** Cancel a request. Employee: own Pending only. Admin/HR: Pending or Approved (restores deducted days). */
export async function cancelLeave({ requestId, actor, remark }) {
  return withDeadlockRetry(() => cancelLeaveOnce({ requestId, actor, remark }));
}

async function cancelLeaveOnce({ requestId, actor, remark }) {
  await ensureLeaveSchema();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[r]] = await conn.query('SELECT * FROM leave_requests WHERE id = ? FOR UPDATE', [requestId]);
    if (!r) { await conn.rollback(); return { error: 'Leave request not found.', code: 404 }; }
    const privileged = actor.role === 'Admin' || actor.role === 'HR';
    const own = r.user_id === actor.id;
    if (!privileged && !own) { await conn.rollback(); return { error: 'Not allowed.', code: 403 }; }
    if (!privileged && r.status !== 'Pending') { await conn.rollback(); return { error: 'Only pending requests can be withdrawn. Ask HR to cancel an approved leave.', code: 409 }; }
    if (privileged && own && r.status === 'Approved') { await conn.rollback(); return { error: 'You can’t cancel your own approved leave.', code: 403 }; }
    if (!['Pending', 'Approved'].includes(r.status)) { await conn.rollback(); return { error: `This request is already ${r.status.toLowerCase()}.`, code: 409 }; }

    const bal = await lockBalance(conn, r.user_id);
    const before = Number(bal.available_days);
    let after = before;
    if (r.status === 'Approved' && r.leave_type === 'Regular') {
      const [[ded]] = await conn.query("SELECT days FROM leave_transactions WHERE user_id = ? AND dedupe_key = ?", [r.user_id, `DED:${r.id}`]);
      if (ded) {
        const restore = Math.abs(Number(ded.days));
        const inserted = await addTxn(conn, {
          userId: r.user_id, type: 'RESTORE', days: restore, date: istTodayStr(), refMonth: monthOf(ymd(new Date(r.final_from_date))),
          requestId: r.id, createdBy: actor.id, dedupeKey: `RST:${r.id}`, description: `Cancelled leave #${r.id} — ${restore} day${restore === 1 ? '' : 's'} restored`
        });
        if (inserted) {
          await conn.query('UPDATE leave_balances SET available_days = available_days + ?, total_used = GREATEST(total_used - ?, 0) WHERE user_id = ?', [restore, restore, r.user_id]);
          after = before + restore;
        }
      }
    }
    await conn.query("UPDATE leave_requests SET status = 'Cancelled', cancelled_at = NOW(), pay_status = NULL WHERE id = ?", [r.id]);
    await conn.query(
      `INSERT INTO leave_approval_history (leave_request_id, action, actor_id, actor_role, remark, balance_before, balance_after)
       VALUES (?, 'Cancelled', ?, ?, ?, ?, ?)`, [r.id, actor.id, actor.role, remark || null, before, after]);
    await conn.commit();
    return { ok: true, userId: r.user_id, restored: after - before, balanceAfter: after };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function getApprovalHistory(requestId) {
  await ensureLeaveSchema();
  const [rows] = await pool.query(
    `SELECT h.action, h.remark, h.pay_status, h.balance_before, h.balance_after, h.created_at, h.actor_role, u.full_name AS actor_name
     FROM leave_approval_history h LEFT JOIN users u ON u.id = h.actor_id
     WHERE h.leave_request_id = ? ORDER BY h.created_at ASC, h.id ASC`, [requestId]);
  return rows;
}

/**
 * Per-date leave markers for attendance views: PL (approved regular), PEL (approved emergency),
 * UL (rejected emergency). Returns Map dateStr -> { code, requestId }.
 */
export async function getLeaveMarkersForUser(userId, fromStr, toStr) {
  await ensureLeaveSchema();
  const [rows] = await pool.query(
    `SELECT id, leave_type, status, DATE_FORMAT(final_from_date,'%Y-%m-%d') f, DATE_FORMAT(final_to_date,'%Y-%m-%d') t
     FROM leave_requests
     WHERE user_id = ? AND final_from_date <= ? AND final_to_date >= ?
       AND (status = 'Approved' OR (status = 'Rejected' AND leave_type = 'Emergency'))`,
    [userId, toStr, fromStr]);
  const map = new Map();
  for (const r of rows) {
    const code = r.status === 'Approved' ? (r.leave_type === 'Emergency' ? 'PEL' : r.leave_type === 'Unpaid' ? 'UL' : 'PL') : 'UL';
    for (let d = parseDay(r.f); d <= parseDay(r.t); d.setUTCDate(d.getUTCDate() + 1)) {
      const s = ymd(d);
      if (s < fromStr || s > toStr) continue;
      if (!map.has(s) || code !== 'UL') map.set(s, { code, requestId: r.id });
    }
  }
  return map;
}
