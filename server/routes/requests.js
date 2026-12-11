import express from 'express';
import multer from 'multer';
import { processAndStoreSecureUpload } from '../services/fileSecurityService.js';
import {
  ensureLeaveSchema, validateApplication, decideLeave, cancelLeave, getBalanceSummary,
  getLedger, getAllocationHistory, adjustBalance, istTodayStr, monthOf, getApprovalHistory, runMonthlyAllocation, countLeaveDays, isValidYmd, LEAVE_ROLES,
  earliestPaidLeaveDate, autoRejectExpiredPaidLeaves, istNow, PAID_LEAVE_DEADLINE_HOUR, PAID_LEAVE_APPROVAL_CUTOFF_HOUR, isPaidApprovalWindowClosed
} from '../services/leaveService.js';
import { releasePayrollLeave, refreshPayrollFor, withPayrollMonthLocks, monthsBetween, getPolicy as getPayrollPolicy } from '../services/payrollService.js';
import { checkGeofence, isUserWorkFromHome } from '../utils/geofence.js';
import { getBusinessTodayStr } from '../services/dailyPunchPhotoService.js';
import { notifyUsers, notifyRoles, firstName, shortDate } from '../services/pushService.js';
import { getHolidayForDate } from '../utils/holidays.js';
import jwt from 'jsonwebtoken';
import pool from '../config/db.js';
import { JWT_SECRET } from '../config/index.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { validateTextLength } from '../middleware/validation.js';
import { createConnectionSlots, createUserActionLimiter, createRateLimiter } from '../middleware/security.js';
import { 
  sendLeaveRequestSubmittedEmail, 
  sendLeaveRequestApprovedEmail, 
  sendLeaveRequestRejectedEmail,
  sendLatePunchInRequestEmail,
  sendEarlyCheckoutRequestEmail,
  sendAttendanceRequestDecisionEmail,
  sendFieldVisitSubmittedEmail,
  sendFieldVisitDecisionEmail,
  getAdminHrNotificationRecipients
} from '../services/emailService.js';
import { emitToUser, emitToRoles } from '../services/websocketService.js';

const router = express.Router();

// Express 4 does not catch rejected promises from async handlers: an exception thrown outside a
// handler's own try/catch (e.g. .trim() on a non-string body field) would be an unhandled rejection
// and can terminate the Node process. Wrap such handlers so any stray error becomes a 500.
const safeHandler = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    console.error('[requests] unhandled route error:', err?.message || err);
    if (!res.headersSent) res.status(500).json({ error: 'Request failed. Please try again.' });
  }
};
const optStr = (v) => v === undefined || v === null || typeof v === 'string';

/**
 * Returns YYYY-MM-DD for the configured Indian business timezone (Asia/Kolkata / IST)
 */

// Auto-initialize unified leave_requests and field_visit_requests tables
(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS leave_requests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(100) NOT NULL,
        reason TEXT NOT NULL,
        requested_from_date DATE NOT NULL,
        requested_to_date DATE NOT NULL,
        final_from_date DATE NOT NULL,
        final_to_date DATE NOT NULL,
        reporting_time VARCHAR(50) NOT NULL,
        status ENUM('Pending', 'Approved', 'Rejected') DEFAULT 'Pending',
        hr_remark TEXT NULL,
        action_by VARCHAR(100) NULL,
        decision_at DATETIME NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_user_status (user_id, status),
        INDEX idx_status (status)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS field_visit_requests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(100) NOT NULL,
        date DATE NOT NULL,
        client_name VARCHAR(255) NOT NULL,
        client_details TEXT NULL,
        reason TEXT NOT NULL,
        latitude DECIMAL(10, 8) NOT NULL,
        longitude DECIMAL(11, 8) NOT NULL,
        location_accuracy DECIMAL(8, 2) NULL,
        status ENUM('Pending', 'Approved', 'Rejected', 'Expired') NOT NULL DEFAULT 'Pending',
        admin_remarks TEXT NULL,
        reviewed_by VARCHAR(100) NULL,
        reviewed_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_fvr_user_date (user_id, date),
        INDEX idx_fvr_status (status),
        INDEX idx_fvr_date (date)
      )
    `);
  } catch (err) {
    console.error('Error initializing requests tables:', err.message);
  }
})();

// Real-Time SSE Client Registry for Instant Request Synchronization
const requestSSEClients = new Set();
const requestStreamSlots = createConnectionSlots({
  perKey: Number(process.env.SSE_MAX_PER_USER) || 6,
  total: Number(process.env.SSE_MAX_TOTAL) || 1000
});

export function addRequestsSSEClient(res, clientInfo) {
  const clientObj = { res, ...clientInfo };
  requestSSEClients.add(clientObj);
  res.on('close', () => {
    requestSSEClients.delete(clientObj);
  });
}

export function broadcastRequestEvent(eventData) {
  // Fail closed: request events carry names, reasons and locations, so an event with no explicit audience
  // goes to Admin/HR reviewers only — never to every connected employee.
  if (!eventData.targetUserId && !(Array.isArray(eventData.targetRoles) && eventData.targetRoles.length)) {
    eventData = { ...eventData, targetRoles: ['Admin', 'HR'] };
  }
  // 1. Maintain SSE stream compatibility
  const message = `data: ${JSON.stringify(eventData)}\n\n`;
  for (const client of requestSSEClients) {
    try {
      if (eventData.targetUserId) {
        if (client.userId === eventData.targetUserId || client.role === 'Admin' || client.role === 'HR') {
          client.res.write(message);
        }
      } else if (eventData.targetRoles && Array.isArray(eventData.targetRoles)) {
        if (eventData.targetRoles.includes(client.role)) {
          client.res.write(message);
        }
      }
    } catch {
      requestSSEClients.delete(client);
    }
  }

  // 2. Emit structured WebSocket events
  try {
    const wsEventName = eventData.event || (
      eventData.type === 'LEAVE_REQUEST_CREATED' ? 'leave-request:created' :
      eventData.type === 'LEAVE_REQUEST_APPROVED' ? 'leave-request:approved' :
      eventData.type === 'LEAVE_REQUEST_REJECTED' ? 'leave-request:rejected' :
      eventData.type === 'LEAVE_STATUS_UPDATED' ? 'leave-request:updated' :
      eventData.type === 'ATTENDANCE_REQUEST_CREATED' ? 'request:created' :
      eventData.type === 'ATTENDANCE_REQUEST_APPROVED' ? 'request:approved' :
      eventData.type === 'ATTENDANCE_REQUEST_REJECTED' ? 'request:rejected' :
      eventData.type === 'ATTENDANCE_STATUS_UPDATED' ? 'request:updated' :
      eventData.type === 'FIELD_VISIT_REQUEST_CREATED' ? 'field-request:created' :
      eventData.type === 'FIELD_VISIT_REQUEST_APPROVED' ? 'field-request:approved' :
      eventData.type === 'FIELD_VISIT_REQUEST_REJECTED' ? 'field-request:rejected' :
      eventData.type === 'FIELD_VISIT_STATUS_UPDATED' ? 'field-request:updated' :
      'request:updated'
    );

    if (eventData.targetUserId) {
      emitToUser(eventData.targetUserId, wsEventName, eventData);
    }
    if (eventData.targetRoles && Array.isArray(eventData.targetRoles)) {
      emitToRoles(eventData.targetRoles, wsEventName, eventData);
    }
  } catch (wsErr) {
    console.error('[WEBSOCKET] Error in broadcastRequestEvent:', wsErr.message);
  }
}

// ----------------------------------------------------------------
// 1. POST /api/requests/leave
// Employee/Intern submits a new leave request
// ----------------------------------------------------------------
const leaveDocUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('document');
const maybeLeaveDoc = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();
  leaveDocUpload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Supporting document must be 5 MB or smaller.' : 'Could not read the uploaded document.' });
    next();
  });
};

// Every new request emails + pushes all reviewers. Per-user daily caps (only successful submissions count) stop
// one account from flooding Admin/HR inboxes with submit/withdraw loops; real employees never get near them.
const DAY_MS = 24 * 60 * 60 * 1000;
const leaveSubmitLimiter = createUserActionLimiter({
  name: 'leave-submit', windowMs: DAY_MS, max: 20,
  message: 'You have submitted many leave requests today. Please contact HR if you need to submit more.'
});
const attendanceRequestLimiter = createUserActionLimiter({
  name: 'attendance-request', windowMs: DAY_MS, max: 20,
  message: 'You have submitted many attendance requests today. Please contact HR if you need to submit more.'
});
const fieldVisitLimiter = createUserActionLimiter({
  name: 'field-visit', windowMs: DAY_MS, max: 30,
  message: 'You have submitted many field visit requests today. Please contact your admin if you need to submit more.'
});
// Day preview runs one holiday lookup per day in the range; the form calls it (debounced) on date changes
const leavePreviewLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000, max: 150,
  keyGenerator: (req) => `leave-preview:${req.user?.id || req.ip}`,
  message: 'Too many leave previews. Please wait a moment.'
});

router.post('/leave', authenticateToken, leaveSubmitLimiter, maybeLeaveDoc, safeHandler(async (req, res) => {
  if (!['reason', 'fromDate', 'toDate', 'reportingTime', 'leaveType'].every((k) => optStr(req.body?.[k]))) {
    return res.status(400).json({ error: 'Invalid leave request fields.' });
  }
  const { reason, fromDate, toDate } = req.body;
  const leaveType = ['Emergency', 'Unpaid'].includes(req.body.leaveType) ? req.body.leaveType : 'Regular';
  const reportingTime = (req.body.reportingTime || '').trim().slice(0, 50) || 'Next working day'; // VARCHAR(50)

  if (!LEAVE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ error: 'Leave applications are only available to employees.' });
  }
  if (!reason || !reason.trim() || !fromDate || !toDate) {
    return res.status(400).json({ error: 'Leave type, From date, To date and Reason are required.' });
  }

  const reasonCheck = validateTextLength(reason, 1000, 'Leave reason', true);
  if (!reasonCheck.valid) {
    return res.status(400).json({ error: reasonCheck.error });
  }

  try {
    // All balance / overlap / date checks are server-side; nothing from the client is trusted
    const check = await validateApplication({ userId: req.user.id, leaveType, fromDate, toDate });
    if (!check.ok) return res.status(400).json({ error: check.error, balance: check.summary || null });
    if (leaveType === 'Emergency' && !req.file) {
      return res.status(400).json({ error: 'Emergency leave needs a supporting document (PDF, JPG, JPEG, PNG, DOC or DOCX, up to 5 MB).' });
    }

    let documentUrl = null;
    if (req.file) {
      try {
        const stored = await processAndStoreSecureUpload({
          fileBuffer: req.file.buffer, originalFilename: req.file.originalname, declaredMime: req.file.mimetype,
          prefix: 'leave', allowedTypes: ['pdf', 'jpg', 'png', 'doc', 'docx']
        });
        documentUrl = stored.fileUrl;
      } catch (upErr) {
        return res.status(400).json({ error: upErr.message || 'Supporting document was rejected.' });
      }
    }

    const [result] = await pool.query(
      `INSERT INTO leave_requests
       (user_id, reason, requested_from_date, requested_to_date, final_from_date, final_to_date, reporting_time, status,
        leave_type, leave_days, pay_status, document_url, balance_policy)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?, 'v1')`,
      [req.user.id, reason.trim(), fromDate, toDate, fromDate, toDate, reportingTime,
       leaveType, check.days, leaveType === 'Emergency' ? 'Pending' : null, documentUrl]
    );
    await pool.query(
      "INSERT INTO leave_approval_history (leave_request_id, action, actor_id, actor_role, balance_before, balance_after) VALUES (?, 'Submitted', ?, ?, ?, ?)",
      [result.insertId, req.user.id, req.user.role, check.summary.available, check.summary.available]
    );

    const newRequestId = result.insertId;

    // Fetch user details for notification
    const [uRows] = await pool.query('SELECT full_name, employee_id, role, email FROM users WHERE id = ?', [req.user.id]);
    const emp = uRows[0] || {};

    // Notify Admins (if HR submitted) or Admins & HR (if Staff/Intern/Accountant submitted)
    const targetNotifyRoles = emp.role === 'HR' ? ['Admin'] : ['Admin', 'HR'];
    const adminEmails = await getAdminHrNotificationRecipients({
      roles: targetNotifyRoles,
      excludeUserId: req.user.id,
      excludeEmail: req.user.email
    });

    if (adminEmails.length > 0) {
      sendLeaveRequestSubmittedEmail({
        recipientEmails: adminEmails,
        employeeName: emp.full_name || 'Team Member',
        employeeId: emp.employee_id || emp.role
      }).catch(emailErr => console.error('Leave submit email warning:', emailErr.message));
    }

    // Push: reviewers (Admin only for HR requests, else Admin + HR), never the requester
    notifyRoles(targetNotifyRoles, {
      title: leaveType === 'Emergency' ? 'Emergency Leave Request' : 'New Leave Request',
      body: `${firstName(emp.full_name)} has submitted a ${leaveType === 'Regular' ? '' : leaveType.toLowerCase() + ' '}leave request from ${shortDate(fromDate)}${fromDate !== toDate ? ` to ${shortDate(toDate)}` : ''}.`,
      url: '/admin/requests?category=leave', tag: `leave-new-${newRequestId}`, type: 'info'
    }, { excludeUserId: req.user.id });

    // Broadcast real-time event to Admin & HR consoles
    broadcastRequestEvent({
      type: 'LEAVE_REQUEST_CREATED',
      event: 'leave-request:created',
      requestId: newRequestId,
      request: {
        id: newRequestId,
        user_id: req.user.id,
        employee_name: emp.full_name,
        employee_id: emp.employee_id,
        employee_role: emp.role,
        reason: reason.trim(),
        requested_from_date: fromDate,
        requested_to_date: toDate,
        final_from_date: fromDate,
        final_to_date: toDate,
        reporting_time: reportingTime,
        leave_type: leaveType,
        leave_days: check.days,
        status: 'Pending',
        created_at: new Date().toISOString()
      },
      targetRoles: targetNotifyRoles
    });

    res.status(201).json({
      message: leaveType === 'Emergency'
        ? 'Emergency leave submitted. It becomes paid only if approved.'
        : leaveType === 'Unpaid'
        ? `Unpaid leave for ${check.days} day${check.days === 1 ? '' : 's'} submitted for approval. Your paid balance is not used.`
        : `Leave request for ${check.days} day${check.days === 1 ? '' : 's'} submitted for approval.`,
      requestId: newRequestId,
      days: check.days
    });
  } catch (err) {
    console.error('Leave submission error:', err);
    res.status(500).json({ error: 'Failed to submit leave request.' });
  }
}));

// ----------------------------------------------------------------
// 2. GET /api/requests/my
// Employee/Intern fetches their active & past requests
// ----------------------------------------------------------------
router.get('/my', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.*, u_act.full_name as action_by_name, u_act.role as action_by_role
       FROM leave_requests r
       LEFT JOIN users u_act ON r.action_by = u_act.id
       WHERE r.user_id = ?
       ORDER BY r.created_at DESC, r.id DESC`,
      [req.user.id]
    );

    const active = rows.filter(r => r.status === 'Pending');
    const past = rows.filter(r => r.status !== 'Pending');

    res.json({ active, past });
  } catch (err) {
    console.error('Error fetching requests:', err);
    res.status(500).json({ error: 'Failed to fetch requests.' });
  }
});

// ----------------------------------------------------------------
// 3. GET /api/requests/admin/active
// HR/Admin fetches all currently pending requests
// ----------------------------------------------------------------
router.get('/admin/active', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.*, 
              u.full_name as employee_name, u.employee_id, u.role as employee_role, 
              u.email as employee_email, u.designation, u.avatar_url
       FROM leave_requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.status = 'Pending'
       ORDER BY r.created_at DESC, r.id DESC`
    );

    res.json({ activeRequests: rows });
  } catch (err) {
    console.error('Error fetching active requests:', err);
    res.status(500).json({ error: 'Failed to fetch active requests.' });
  }
});

// ----------------------------------------------------------------
// 4. GET /api/requests/admin/past
// HR/Admin fetches completed requests (Approved/Rejected) with search & date filters
// ----------------------------------------------------------------
router.get('/admin/past', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { search, dateFilter, specificDate } = req.query;

  try {
    let query = `
      SELECT r.*, 
             u.full_name as employee_name, u.employee_id, u.role as employee_role, 
             u.email as employee_email, u.designation,
             u_act.full_name as action_by_name, u_act.role as action_by_role
      FROM leave_requests r
      JOIN users u ON r.user_id = u.id
      LEFT JOIN users u_act ON r.action_by = u_act.id
      WHERE r.status IN ('Approved', 'Rejected', 'Cancelled')
    `;
    const params = [];

    // Search filter by Employee Name or Employee ID
    if (search && search.trim()) {
      query += ` AND (u.full_name LIKE ? OR u.employee_id LIKE ?)`;
      params.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    // Date filters based on decision_at or created_at
    if (dateFilter === '7days') {
      query += ` AND COALESCE(r.decision_at, r.created_at) >= DATE_SUB(NOW(), INTERVAL 7 DAY)`;
    } else if (dateFilter === 'month') {
      query += ` AND COALESCE(r.decision_at, r.created_at) >= DATE_SUB(NOW(), INTERVAL 30 DAY)`;
    } else if (dateFilter === 'date' && specificDate) {
      query += ` AND DATE(COALESCE(r.decision_at, r.created_at)) = ?`;
      params.push(specificDate);
    }

    query += ` ORDER BY COALESCE(r.decision_at, r.created_at) DESC, r.id DESC LIMIT 200`;

    const [rows] = await pool.query(query, params);
    res.json({ pastRequests: rows });
  } catch (err) {
    console.error('Error fetching past requests:', err);
    res.status(500).json({ error: 'Failed to fetch past requests.' });
  }
});

// ----------------------------------------------------------------
// 5. PUT /api/requests/leave/:id/decision
// HR/Admin approves or rejects request with optional date edits & remarks
// ----------------------------------------------------------------
router.put('/leave/:id/decision', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const requestId = req.params.id;
  const { status, finalFromDate, finalToDate, reportingTime, hrRemark } = req.body;

  if (!status || (status !== 'Approved' && status !== 'Rejected')) {
    return res.status(400).json({ error: "Decision status must be either 'Approved' or 'Rejected'." });
  }

  if (hrRemark !== undefined && hrRemark !== null) {
    const remarkCheck = validateTextLength(hrRemark, 1000, 'HR remark', false);
    if (!remarkCheck.valid) {
      return res.status(400).json({ error: remarkCheck.error });
    }
  }

  try {
    // 1. Fetch current request
    const [reqRows] = await pool.query(
      `SELECT r.*, u.full_name as employee_name, u.email as employee_email, u.employee_id, u.role as employee_role
       FROM leave_requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.id = ?`,
      [requestId]
    );

    if (reqRows.length === 0) {
      return res.status(404).json({ error: 'Leave request record not found.' });
    }

    const current = reqRows[0];

    // Security Rule: HR cannot approve an HR user's leave request (including their own). HR leave is Admin-only.
    if (req.user.role === 'HR' && current.employee_role === 'HR') {
      return res.status(403).json({
        error: 'Unauthorized: HR leave requests can only be reviewed and authorized by Super Admin.'
      });
    }

    if (current.user_id === req.user.id) {
      return res.status(403).json({ error: 'You can’t decide your own leave request.' });
    }
    // Already-decided requests are rejected before any payroll release/recalculation runs
    // (decideLeave re-checks this under a row lock, so concurrent decisions still get 409 there)
    if (current.status !== 'Pending') {
      return res.status(409).json({ error: `This request is already ${String(current.status).toLowerCase()}.` });
    }
    if (status === 'Approved' && current.leave_type === 'Regular' && isPaidApprovalWindowClosed(current.final_from_date)) {
      return res.status(409).json({ error: 'Too late to approve: paid leave must be approved before 9:00 AM on the leave day. This request is rejected automatically.' });
    }
    if (reportingTime !== undefined && reportingTime !== null && (typeof reportingTime !== 'string' || reportingTime.length > 50)) {
      return res.status(400).json({ error: 'Invalid reporting time.' });
    }
    if (finalFromDate && !isValidYmd(String(finalFromDate))) return res.status(400).json({ error: 'Invalid final From date.' });
    if (finalToDate && !isValidYmd(String(finalToDate))) return res.status(400).json({ error: 'Invalid final To date.' });

    const remark = hrRemark ? hrRemark.trim() : null;
    // Paid leave already used by this month's payroll is released first, so approving the leave
    // can use it (no false "not enough leave", no day counted twice). Payroll is recalculated after.
    const fromD = String(finalFromDate || current.final_from_date || current.requested_from_date).slice(0, 10);
    const toD = String(finalToDate || current.final_to_date || current.requested_to_date).slice(0, 10);
    const rangeFrom = /^\d{4}-\d{2}-\d{2}$/.test(fromD) ? fromD : new Date(current.final_from_date).toISOString().slice(0, 10);
    const rangeTo = /^\d{4}-\d{2}-\d{2}$/.test(toD) ? toD : new Date(current.final_to_date).toISOString().slice(0, 10);
    // Release -> decide -> recalculate payroll run under the same per-month payroll locks, so a payroll
    // generation can't slip in between and the ledger and payroll rows can't disagree.
    let outcome; let payrollMonths = [];
    try {
      await withPayrollMonthLocks(monthsBetween(rangeFrom, rangeTo), async () => {
        await releasePayrollLeave(current.user_id, rangeFrom, rangeTo, req.user);
        outcome = await decideLeave({
      requestId, status, actor: req.user, remark,
      finalFrom: finalFromDate, finalTo: finalToDate, reportingTime: reportingTime ? reportingTime.trim() : null
    });
        payrollMonths = await refreshPayrollFor(current.user_id, rangeFrom, rangeTo, req.user, { lockHeld: true });
      });
    } catch (lockErr) {
      console.error('[PAYROLL] leave decision with payroll sync failed:', lockErr.code || lockErr.message);
      if (!outcome) return res.status(409).json({ error: lockErr.code === 'PAYROLL_BUSY' ? lockErr.message : 'Couldn’t sync payroll for this leave. Nothing was changed — please try again.' });
      // Leave was decided but payroll recalculation failed: report it so an admin can regenerate the month
      outcome.payrollWarning = 'Leave saved, but payroll for the month could not be recalculated. Regenerate it from Payroll.';
    }
    if (outcome.error) return res.status(outcome.code || 400).json({ error: outcome.error, balance: outcome.balance });
    if (payrollMonths.length) emitToUser(current.user_id, 'payslip:updated', { userId: current.user_id, months: payrollMonths });
    const approvedFrom = outcome.request.final_from_date;
    const approvedTo = outcome.request.final_to_date;
    const reportTime = outcome.request.reporting_time;

    // 3. Dispatch Email to Employee
    if (current.employee_email) {
      const fromStr = new Date(approvedFrom).toLocaleDateString();
      const toStr = new Date(approvedTo).toLocaleDateString();

      if (status === 'Approved') {
        sendLeaveRequestApprovedEmail({
          toEmail: current.employee_email,
          employeeName: current.employee_name,
          fromDate: fromStr,
          toDate: toStr
        }).catch(err => console.error('Leave approval email warning:', err.message));
      } else {
        sendLeaveRequestRejectedEmail({
          toEmail: current.employee_email,
          employeeName: current.employee_name,
          fromDate: fromStr,
          toDate: toStr
        }).catch(err => console.error('Leave rejection email warning:', err.message));
      }
    }

    notifyUsers([current.user_id], {
      title: `Leave ${status === 'Approved' ? 'Approved' : 'Rejected'}`,
      body: `Your leave request for ${shortDate(approvedFrom)}${String(approvedFrom).slice(0, 10) !== String(approvedTo).slice(0, 10) ? ` – ${shortDate(approvedTo)}` : ''} has been ${status.toLowerCase()}.`,
      url: '/leave-requests', tag: `leave-decision-${requestId}`, type: status === 'Approved' ? 'success' : 'error'
    });

    // Broadcast real-time decision to requesting employee
    broadcastRequestEvent({
      type: status === 'Approved' ? 'LEAVE_REQUEST_APPROVED' : 'LEAVE_REQUEST_REJECTED',
      event: status === 'Approved' ? 'leave-request:approved' : 'leave-request:rejected',
      targetUserId: current.user_id,
      requestId: Number(requestId),
      status,
      finalFromDate: approvedFrom,
      finalToDate: approvedTo,
      reportingTime: reportTime,
      hrRemark: remark,
      payStatus: outcome.request.pay_status,
      balanceAfter: outcome.balanceAfter,
      actionByName: req.user.full_name || req.user.role
    });
    emitToUser(current.user_id, 'leave:balance-updated', { balance: outcome.balanceAfter });

    // Also broadcast queue update to Admin/HR consoles
    broadcastRequestEvent({
      type: 'LEAVE_STATUS_UPDATED',
      event: 'leave-request:updated',
      requestId: Number(requestId),
      status,
      targetRoles: ['Admin', 'HR']
    });

    res.json({
      message: `Leave request ${status.toLowerCase()}.${outcome.payrollWarning ? ' ' + outcome.payrollWarning : ''}`,
      payrollWarning: outcome.payrollWarning || null,
      requestId,
      status,
      payStatus: outcome.request.pay_status,
      balanceBefore: outcome.balanceBefore,
      balanceAfter: outcome.balanceAfter
    });

  } catch (err) {
    console.error('Leave decision error:', err);
    res.status(500).json({ error: 'Failed to record decision.' });
  }
});

// =========================================================================
// LEAVE BALANCE, LEDGER, CANCELLATION, HISTORY
// =========================================================================
const canManageLeave = (actor, targetRole) => actor.role === 'Admin' || (actor.role === 'HR' && targetRole !== 'HR');

// Employee: own balance summary + allocation history + ledger
router.get('/leave/balance', authenticateToken, async (req, res) => {
  try {
    const [summary, allocations, ledger] = await Promise.all([
      getBalanceSummary(req.user.id), getAllocationHistory(req.user.id), getLedger(req.user.id, 50)
    ]);
    const now = istNow();
    // Late-arrival rule shown on the employee leave page (read-only; failure must not block the balance)
    let latePolicy = null;
    try {
      const p = await getPayrollPolicy();
      const applies = p.lateEnabled && (!p.lateRoles.length || p.lateRoles.includes(req.user.role));
      latePolicy = { enabled: Boolean(applies), threshold: p.lateThreshold, penaltyDays: p.latePenaltyDays, carryForward: p.lateCarryForward };
    } catch (policyErr) {
      console.error('Leave page late policy warning:', policyErr.message);
    }
    res.json({
      summary, allocations, ledger,
      rules: {
        today: now.date,
        earliestPaidLeaveDate: earliestPaidLeaveDate(),
        paidLeaveDeadlineHour: PAID_LEAVE_DEADLINE_HOUR,
        paidLeaveApprovalCutoffHour: PAID_LEAVE_APPROVAL_CUTOFF_HOUR,
        emergencyDocumentRequired: true,
        latePolicy
      }
    });
  } catch (err) {
    console.error('Leave balance error:', err);
    res.status(500).json({ error: 'Failed to load leave balance.' });
  }
});

// Employee: preview leave days for a range (Sundays + company holidays excluded)
router.get('/leave/preview', authenticateToken, leavePreviewLimiter, async (req, res) => {
  const { from, to } = req.query;
  if (!isValidYmd(String(from || '')) || !isValidYmd(String(to || '')) || from > to) return res.json({ days: 0 });
  // Same 366-day ceiling as a real application: longer ranges can't be applied for, so don't walk them
  if ((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000 + 1 > 366) return res.json({ days: 0 });
  try {
    const { days } = await countLeaveDays(from, to);
    res.json({ days });
  } catch { res.json({ days: 0 }); }
});

// Admin/HR: any employee's balance, allocation history, ledger and leave history
router.get('/leave/admin/employee/:userId', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [[emp]] = await pool.query('SELECT id, full_name, employee_id, role, designation, avatar_url FROM users WHERE id = ?', [req.params.userId]);
    if (!emp) return res.status(404).json({ error: 'Employee not found.' });
    const [summary, allocations, ledger, [history]] = await Promise.all([
      getBalanceSummary(emp.id), getAllocationHistory(emp.id), getLedger(emp.id, 100),
      pool.query(
        `SELECT id, leave_type, status, pay_status, leave_days, reason, hr_remark,
                DATE_FORMAT(final_from_date,'%Y-%m-%d') AS final_from_date, DATE_FORMAT(final_to_date,'%Y-%m-%d') AS final_to_date, created_at, decision_at
         FROM leave_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 200`, [emp.id])
    ]);
    res.json({ employee: emp, summary, allocations, ledger, history });
  } catch (err) {
    console.error('Admin leave employee error:', err);
    res.status(500).json({ error: 'Failed to load employee leave details.' });
  }
});

// Admin/HR: every leave of every employee + per-employee balances (Leaves page)
router.get('/leave/admin/all', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    await ensureLeaveSchema();
    // Server-side filtering + pagination (the page used to download up to 2,000 rows and filter in the browser)
    const q = req.query;
    const pageSize = Math.min(200, Math.max(1, parseInt(q.pageSize, 10) || 25));
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const where = []; const params = [];
    const search = String(q.search || '').trim();
    if (search) { where.push('(u.full_name LIKE ? OR u.employee_id LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
    if (['Staff', 'Intern', 'Accountant', 'HR'].includes(q.role)) { where.push('u.role = ?'); params.push(q.role); }
    if (['Regular', 'Emergency', 'Unpaid'].includes(q.type)) { where.push('r.leave_type = ?'); params.push(q.type); }
    if (['Pending', 'Approved', 'Rejected', 'Cancelled'].includes(q.status)) { where.push('r.status = ?'); params.push(q.status); }
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(q.month || ''))) {
      const [yy, mm] = q.month.split('-').map(Number);
      const monthEnd = `${q.month}-${String(new Date(Date.UTC(yy, mm, 0)).getUTCDate()).padStart(2, '0')}`;
      where.push('r.final_from_date <= ? AND r.final_to_date >= ?'); params.push(monthEnd, `${q.month}-01`); // overlaps the month
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM leave_requests r JOIN users u ON u.id = r.user_id ${whereSql}`, params);
    const [leaves] = await pool.query(
      `SELECT r.id, r.user_id, r.leave_type, r.status, r.pay_status, r.leave_days, r.reason, r.hr_remark, r.document_url,
              r.balance_policy, r.reporting_time,
              DATE_FORMAT(r.final_from_date,'%Y-%m-%d') AS from_date, DATE_FORMAT(r.final_to_date,'%Y-%m-%d') AS to_date,
              r.created_at, r.decision_at, r.cancelled_at,
              u.full_name AS employee_name, u.employee_id, u.role AS employee_role, u.designation, u.avatar_url, u.status AS employee_status,
              a.full_name AS action_by_name
       FROM leave_requests r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN users a ON a.id = r.action_by
       ${whereSql}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
    // Summary cards over ALL leaves (independent of filters and the current page)
    const todayStr = getBusinessTodayStr();
    const monthStart = `${todayStr.slice(0, 7)}-01`;
    const [[agg]] = await pool.query(
      `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'Pending'), 0) AS pending,
              COALESCE(SUM(CASE WHEN status = 'Approved' AND final_from_date BETWEEN ? AND LAST_DAY(?) THEN leave_days END), 0) AS paid_month
       FROM leave_requests`, [monthStart, monthStart]);
    const [onLeaveRows] = await pool.query(
      `SELECT u.full_name FROM leave_requests r JOIN users u ON u.id = r.user_id
       WHERE r.status = 'Approved' AND r.final_from_date <= ? AND r.final_to_date >= ? ORDER BY u.full_name LIMIT 50`, [todayStr, todayStr]);
    const [employees] = await pool.query(
      `SELECT u.id, u.full_name, u.employee_id, u.role, u.designation, u.avatar_url, u.status,
              COALESCE(b.available_days,0) AS available, COALESCE(b.total_allocated,0) AS total_allocated, COALESCE(b.total_used,0) AS total_used,
              COALESCE((SELECT carried_in FROM leave_allocations la WHERE la.user_id = u.id AND la.alloc_month = ?), 0) AS carried_forward,
              COALESCE((SELECT days FROM leave_allocations la WHERE la.user_id = u.id AND la.alloc_month = ?), 0) AS this_month,
              (SELECT COALESCE(SUM(days),0) FROM leave_transactions t WHERE t.user_id = u.id AND t.txn_type = 'ADJUSTMENT') AS adjustments,
              (SELECT COALESCE(SUM(leave_days),0) FROM leave_requests x WHERE x.user_id = u.id AND x.pay_status = 'Unpaid') AS unpaid_days,
              (SELECT COUNT(*) FROM leave_requests x WHERE x.user_id = u.id AND x.status = 'Pending') AS pending_count
       FROM users u LEFT JOIN leave_balances b ON b.user_id = u.id
       WHERE u.role IN (?) AND u.status IN ('Active','Locked')
       ORDER BY u.full_name`, [monthOf(istTodayStr()), monthOf(istTodayStr()), LEAVE_ROLES]);
    res.json({
      leaves, total: Number(total), page, pageSize,
      stats: { total: Number(agg.total), pending: Number(agg.pending), paidMonthDays: Number(agg.paid_month), onLeaveToday: onLeaveRows.map((x) => x.full_name) },
      employees
    });
  } catch (err) {
    console.error('Admin all leaves error:', err);
    res.status(500).json({ error: 'Failed to load leaves.' });
  }
});

// Admin/HR: manually add or remove paid leave days (audited in the ledger)
router.post('/leave/admin/employee/:userId/adjust', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!reason) return res.status(400).json({ error: 'Please give a reason for the adjustment.' });
  if (reason.length > 200) return res.status(400).json({ error: 'Reason must be 200 characters or fewer.' });
  try {
    const [[emp]] = await pool.query('SELECT id, role, status FROM users WHERE id = ?', [req.params.userId]);
    if (!emp || !LEAVE_ROLES.includes(emp.role)) return res.status(404).json({ error: 'Employee not found.' });
    if (emp.id === req.user.id) return res.status(403).json({ error: 'You can’t adjust your own leave balance.' });
    if (!canManageLeave(req.user, emp.role)) return res.status(403).json({ error: 'HR leave balances can only be adjusted by Admin.' });
    const out = await adjustBalance({ userId: emp.id, delta: req.body?.delta, reason, actor: req.user });
    if (out.error) return res.status(out.code || 400).json({ error: out.error, balance: out.balance });
    emitToUser(emp.id, 'leave:balance-updated', { balance: out.balanceAfter });
    notifyUsers([emp.id], { title: 'Leave Balance Updated', body: `${out.delta > 0 ? 'Added' : 'Removed'} ${Math.abs(out.delta)} paid leave day${Math.abs(out.delta) === 1 ? '' : 's'} on your balance.`, url: '/leave-requests', tag: `leave-adjust-${emp.id}-${Date.now()}`, type: 'info' });
    broadcastRequestEvent({ type: 'LEAVE_STATUS_UPDATED', event: 'leave-request:updated', targetRoles: ['Admin', 'HR'] });
    res.json({ message: `${out.delta > 0 ? 'Added' : 'Removed'} ${Math.abs(out.delta)} day${Math.abs(out.delta) === 1 ? '' : 's'}. New balance: ${out.balanceAfter}.`, ...out });
  } catch (err) {
    console.error('Leave adjust error:', err);
    res.status(500).json({ error: 'Failed to adjust leave balance.' });
  }
});

// Approval/audit trail of one request (owner or Admin/HR)
router.get('/leave/:id/history', authenticateToken, async (req, res) => {
  try {
    await ensureLeaveSchema();
    const [[r]] = await pool.query('SELECT user_id FROM leave_requests WHERE id = ?', [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Leave request not found.' });
    if (r.user_id !== req.user.id && !['Admin', 'HR'].includes(req.user.role)) return res.status(403).json({ error: 'Not allowed.' });
    res.json({ history: await getApprovalHistory(req.params.id) });
  } catch (err) {
    console.error('Leave history error:', err);
    res.status(500).json({ error: 'Failed to load history.' });
  }
});

// Cancel: employee withdraws own pending request; Admin/HR cancels pending or approved (restores balance)
router.post('/leave/:id/cancel', authenticateToken, async (req, res) => {
  const remark = typeof req.body?.remark === 'string' ? req.body.remark.trim().slice(0, 1000) : null;
  try {
    await ensureLeaveSchema();
    const [[target]] = await pool.query(
      `SELECT u.role, r.user_id, DATE_FORMAT(r.final_from_date,'%Y-%m-%d') f, DATE_FORMAT(r.final_to_date,'%Y-%m-%d') t
       FROM leave_requests r JOIN users u ON u.id = r.user_id WHERE r.id = ?`, [req.params.id]);
    if (!target) return res.status(404).json({ error: 'Leave request not found.' });
    const actor = ['Admin', 'HR'].includes(req.user.role) && !canManageLeave(req.user, target.role)
      ? { ...req.user, role: 'Employee' } // HR can't manage HR leave; treated as owner-only
      : req.user;
    const out = await cancelLeave({ requestId: req.params.id, actor, remark });
    if (out.error) return res.status(out.code || 400).json({ error: out.error });
    emitToUser(out.userId, 'leave:balance-updated', { balance: out.balanceAfter });
    if (out.userId !== req.user.id) {
      notifyUsers([out.userId], { title: 'Leave Cancelled', body: `Your leave for ${shortDate(target.f)} was cancelled by ${req.user.role}.${out.restored > 0 ? ' The days were returned to your balance.' : ''}`, url: '/leave-requests', tag: `leave-cancel-${req.params.id}`, type: 'info' });
    }
    broadcastRequestEvent({ type: 'LEAVE_STATUS_UPDATED', event: 'leave-request:updated', requestId: Number(req.params.id), status: 'Cancelled', targetRoles: ['Admin', 'HR'] });
    // A cancelled leave turns those days back into absences: recalculate already-generated payroll
    refreshPayrollFor(target.user_id, target.f, target.t, req.user)
      .then((m) => { if (m.length) emitToUser(target.user_id, 'payslip:updated', { userId: target.user_id, months: m }); })
      .catch((e) => console.error('[PAYROLL] refresh after leave cancel failed:', e.code || e.message));
    res.json({ message: out.restored > 0 ? `Leave cancelled. ${out.restored} day${out.restored === 1 ? '' : 's'} returned to the balance.` : 'Leave request cancelled.', restored: out.restored, balance: out.balanceAfter });
  } catch (err) {
    console.error('Leave cancel error:', err);
    res.status(500).json({ error: 'Failed to cancel leave request.' });
  }
});

// Admin: run this month's allocation now (idempotent; the scheduler does this automatically)
router.post('/leave/admin/run-allocation', authenticateToken, requireRoles(['Admin']), async (req, res) => {
  try {
    const result = await runMonthlyAllocation();
    res.json({ message: result.granted ? `Allocated ${result.granted} paid leave${result.granted === 1 ? '' : 's'} for ${result.month}.` : `Everyone already has their ${result.month} allocation.`, ...result });
  } catch (err) {
    console.error('Manual leave allocation error:', err);
    res.status(500).json({ error: 'Allocation failed.' });
  }
});

// =========================================================================
// ATTENDANCE REQUESTS (Late Punch-In & Early Check-Out)
// Admin-Only Approvals
// =========================================================================

// ----------------------------------------------------------------
// 6. POST /api/requests/attendance
// Employee/Intern submits a Late Punch-In or Early Check-Out request
// ----------------------------------------------------------------
// Late punch-in requests record where and when they were raised (location verified at request time)
let attReqColsReady = null;
function ensureAttendanceRequestLocationColumns() {
  if (!attReqColsReady) {
    attReqColsReady = (async () => {
      const [cols] = await pool.query('SHOW COLUMNS FROM attendance_requests');
      const have = new Set(cols.map((c) => c.Field));
      const adds = [];
      if (!have.has('latitude')) adds.push('ADD COLUMN latitude DECIMAL(10,8) DEFAULT NULL');
      if (!have.has('longitude')) adds.push('ADD COLUMN longitude DECIMAL(11,8) DEFAULT NULL');
      if (!have.has('location_accuracy')) adds.push('ADD COLUMN location_accuracy DECIMAL(8,2) DEFAULT NULL');
      if (!have.has('distance_from_office')) adds.push('ADD COLUMN distance_from_office INT DEFAULT NULL');
      if (!have.has('location_verified')) adds.push("ADD COLUMN location_verified VARCHAR(20) DEFAULT NULL"); // office | field | wfh
      if (!have.has('raised_at')) adds.push('ADD COLUMN raised_at DATETIME DEFAULT NULL');
      if (adds.length) await pool.query(`ALTER TABLE attendance_requests ${adds.join(', ')}`);
    })().catch((e) => { attReqColsReady = null; throw e; });
  }
  return attReqColsReady;
}
ensureAttendanceRequestLocationColumns().catch((e) => console.error('[requests] attendance request location columns:', e.message));

router.post('/attendance', authenticateToken, attendanceRequestLimiter, safeHandler(async (req, res) => {
  if (!['type', 'date', 'reason', 'requestedTime'].every((k) => optStr(req.body?.[k]))) {
    return res.status(400).json({ error: 'Invalid attendance request fields.' });
  }
  const { type, date, reason } = req.body;
  let { requestedTime } = req.body;
  const isLatePunch = type === 'Late Punch-In';
  // Late punch-in: the time is the moment the request is raised (server clock, IST) — never typed by the employee
  const todayIST = getBusinessTodayStr();
  if (isLatePunch) requestedTime = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false });

  if (!type || !date || !requestedTime || !reason || !reason.trim()) {
    return res.status(400).json({ error: 'Request type, date, requested time, and reason are required.' });
  }

  const reasonCheck = validateTextLength(reason, 500, 'Attendance request reason', true);
  if (!reasonCheck.valid) {
    return res.status(400).json({ error: reasonCheck.error });
  }

  if (type !== 'Late Punch-In' && type !== 'Early Check-Out') {
    return res.status(400).json({ error: "Type must be either 'Late Punch-In' or 'Early Check-Out'." });
  }
  if (!isValidYmd(String(date).slice(0, 10))) {
    return res.status(400).json({ error: 'Please choose a valid date.' });
  }

  // One pending early check-out per day: re-submitting would only re-notify every reviewer
  if (type === 'Early Check-Out') {
    const [[pendingEarly]] = await pool.query(
      "SELECT id FROM attendance_requests WHERE user_id = ? AND date = ? AND type = 'Early Check-Out' AND status = 'Pending' LIMIT 1",
      [req.user.id, String(date).slice(0, 10)]);
    if (pendingEarly) return res.status(409).json({ error: 'You already have a pending early check-out request for this date.' });
  }

  // requested_time is a TIME column: accept "10:30", "10:30:00", "10:30 AM", "10:30 AM IST" -> "HH:MM:SS"
  const normalizeTime = (raw) => {
    // Length guard first: the /\s*IST$/ strip below is quadratic on long runs of whitespace
    // (a 20 KB string took ~2 s; a 1 MB body would block the event loop for minutes)
    if (String(raw).length > 32) return null;
    const m = String(raw).trim().toUpperCase().replace(/\s*IST$/, '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/);
    if (!m) return null;
    let h = Number(m[1]); const min = Number(m[2]); const sec = Number(m[3] || 0);
    if (m[4]) { if (h < 1 || h > 12) return null; if (m[4] === 'PM' && h !== 12) h += 12; if (m[4] === 'AM' && h === 12) h = 0; }
    if (h > 23 || min > 59 || sec > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };
  const timeValue = normalizeTime(requestedTime);
  if (!timeValue) {
    return res.status(400).json({ error: 'Please enter a valid time, e.g. 10:30 AM.' });
  }

  let geo = null;
  if (isLatePunch) {
    if (String(date).slice(0, 10) !== todayIST) return res.status(400).json({ error: 'A late punch-in request can only be raised for today.' });
    try { await ensureAttendanceRequestLocationColumns(); } catch { return res.status(500).json({ error: 'Punch-in requests are unavailable right now.' }); }
    const [[already]] = await pool.query('SELECT id FROM attendance WHERE user_id = ? AND date = ? LIMIT 1', [req.user.id, todayIST]);
    if (already) return res.status(400).json({ error: 'You have already punched in today.' });
    const [[open]] = await pool.query(
      "SELECT id, status FROM attendance_requests WHERE user_id = ? AND date = ? AND type = 'Late Punch-In' AND status IN ('Pending','Approved') LIMIT 1",
      [req.user.id, todayIST]);
    if (open) return res.status(409).json({ error: open.status === 'Approved' ? 'Your late punch-in is already approved — punch in now.' : 'You already have a pending late punch-in request for today.' });

    // Verify the employee's current location against the geofence (WFH staff are exempt, as at punch-in)
    const lat = Number(req.body.latitude); const lng = Number(req.body.longitude);
    const accuracy = Number(req.body.accuracy);
    const [[me]] = await pool.query('SELECT work_mode FROM users WHERE id = ?', [req.user.id]);
    const wfh = isUserWorkFromHome(me?.work_mode);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return res.status(400).json({ error: 'Your current location is required to raise a punch-in request. Allow location access and try again.', requiresLocation: true });
    }
    if (wfh) {
      geo = { inside: true, distance: null, via: 'wfh', place: 'Work from home' };
    } else {
      geo = await checkGeofence(req.user.id, lat, lng, todayIST);
      if (!geo.inside) {
        return res.status(403).json({
          error: `You are ${geo.distance} m from ${geo.place} (allowed ${geo.radius} m). Move inside the office geofence to raise a punch-in request.`,
          outsideGeofence: true, distance: geo.distance, radius: geo.radius
        });
      }
    }
    geo.lat = lat; geo.lng = lng; geo.accuracy = Number.isFinite(accuracy) ? accuracy : null;
  }

  // No punch-in requests on Sundays or company holidays
  if (type === 'Late Punch-In') {
    const holiday = await getHolidayForDate(String(date).slice(0, 10));
    if (holiday) {
      return res.status(400).json({
        error: holiday.isSunday ? 'Sunday is a weekly off — punch-in requests are closed.' : `${holiday.name} is a company holiday — punch-in requests are closed.`,
        isHoliday: true,
        holiday
      });
    }
  }

  try {
    const [result] = await pool.query(
      `INSERT INTO attendance_requests (user_id, type, date, requested_time, reason, status${geo ? ', latitude, longitude, location_accuracy, distance_from_office, location_verified, raised_at' : ''})
       VALUES (?, ?, ?, ?, ?, 'Pending'${geo ? ', ?, ?, ?, ?, ?, NOW()' : ''})`,
      geo
        ? [req.user.id, type, date, timeValue, reason.trim(), geo.lat, geo.lng, geo.accuracy, geo.distance, geo.via]
        : [req.user.id, type, date, timeValue, reason.trim()]
    );

    const newRequestId = result.insertId;

    // Fetch user details for notification
    const [uRows] = await pool.query('SELECT full_name, employee_id, role, email FROM users WHERE id = ?', [req.user.id]);
    const emp = uRows[0] || {};

    // Notify Reviewers via email (Admin-only for HR requests, Admin & HR for other staff)
    const reviewerRoles = emp.role === 'HR' ? ['Admin'] : ['Admin', 'HR'];
    const recipientEmails = await getAdminHrNotificationRecipients({
      roles: reviewerRoles,
      excludeUserId: req.user.id,
      excludeEmail: req.user.email
    });

    if (recipientEmails.length > 0) {
      if (type === 'Late Punch-In') {
        sendLatePunchInRequestEmail({
          recipientEmails,
          employeeName: emp.full_name || 'Team Member'
        }).catch(err => console.error('Late punch email warning:', err.message));
      } else {
        sendEarlyCheckoutRequestEmail({
          recipientEmails,
          employeeName: emp.full_name || 'Team Member'
        }).catch(err => console.error('Early checkout email warning:', err.message));
      }
    }

    notifyRoles(reviewerRoles, {
      title: type === 'Late Punch-In' ? 'Late Punch-In Request' : 'Early Check-Out Request',
      body: `${firstName(emp.full_name)} has submitted a ${type === 'Late Punch-In' ? 'late punch-in' : 'early check-out'} request.`,
      url: '/admin/requests?category=attendance', tag: `att-new-${newRequestId}`, type: 'info'
    }, { excludeUserId: req.user.id });

    // Broadcast real-time event to Admin and HR consoles (Admin only if requester is HR)
    broadcastRequestEvent({
      type: 'ATTENDANCE_REQUEST_CREATED',
      event: 'request:created',
      requestId: newRequestId,
      request: {
        id: newRequestId,
        user_id: req.user.id,
        type,
        date,
        requested_time: requestedTime.trim(),
        reason: reason.trim(),
        status: 'Pending',
        employee_name: emp.full_name,
        employee_id: emp.employee_id,
        employee_role: emp.role,
        created_at: new Date().toISOString()
      },
      targetRoles: reviewerRoles
    });

    res.status(201).json({
      message: `${type} request submitted successfully with status Pending!`,
      requestId: newRequestId
    });
  } catch (err) {
    console.error('Attendance request error:', err);
    res.status(500).json({ error: 'Failed to submit attendance request.' });
  }
}));

// ----------------------------------------------------------------
// 7. GET /api/requests/attendance/my
// Employee/Intern fetches their active & past attendance requests (Supports Today, All Time, and Specific Date filters)
// ----------------------------------------------------------------
router.get('/attendance/my', authenticateToken, async (req, res) => {
  const { filter, date } = req.query;

  try {
    let query = `
      SELECT r.*, 
             DATE_FORMAT(r.date, '%Y-%m-%d') as date_str,
             u_act.full_name as reviewed_by_name, u_act.role as reviewed_by_role
      FROM attendance_requests r
      LEFT JOIN users u_act ON r.reviewed_by = u_act.id
      WHERE r.user_id = ?
    `;
    const params = [req.user.id];

    if (filter === 'today') {
      query += ` AND (DATE_FORMAT(r.date, '%Y-%m-%d') = CURDATE() OR r.date = CURDATE())`;
    } else if ((filter === 'specific' || filter === 'specific-date') && date) {
      query += ` AND (DATE_FORMAT(r.date, '%Y-%m-%d') = ? OR r.date = ?)`;
      params.push(date.trim(), date.trim());
    }
    // If filter === 'all' or not specified, fetch all requests for logged in user

    query += ` ORDER BY r.created_at DESC, r.id DESC`;

    const [rows] = await pool.query(query, params);

    const active = rows.filter(r => r.status === 'Pending');
    const past = rows.filter(r => r.status !== 'Pending');

    res.json({ active, past, all: rows });
  } catch (err) {
    console.error('Error fetching attendance requests:', err);
    res.status(500).json({ error: 'Failed to fetch attendance requests.' });
  }
});

// ----------------------------------------------------------------
// 8. GET /api/requests/attendance/today
// Fetch today's approved or pending attendance request for the current user (Asia/Kolkata aware)
// ----------------------------------------------------------------
router.get('/attendance/today', authenticateToken, async (req, res) => {
  const todayStr = getBusinessTodayStr();
  try {
    const [rows] = await pool.query(
      `SELECT * FROM attendance_requests 
       WHERE user_id = ? AND (date = ? OR DATE_FORMAT(date, '%Y-%m-%d') = ?) 
       ORDER BY created_at DESC, id DESC`,
      [req.user.id, todayStr, todayStr]
    );

    const lateRequest = rows.find(r => r.type === 'Late Punch-In');
    const earlyRequest = rows.find(r => r.type === 'Early Check-Out');

    res.json({
      lateRequest: lateRequest || null,
      earlyRequest: earlyRequest || null,
      requests: rows
    });
  } catch (err) {
    console.error('Error fetching today attendance requests:', err);
    res.status(500).json({ error: 'Failed to fetch today attendance requests.' });
  }
});

// ----------------------------------------------------------------
// 9. GET /api/requests/attendance/admin/active
// Admin & HR fetch all pending attendance requests
// ----------------------------------------------------------------
router.get('/attendance/admin/active', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.*, 
              u.full_name as employee_name, u.employee_id, u.role as employee_role, 
              u.email as employee_email, u.designation, u.avatar_url
       FROM attendance_requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.status = 'Pending'
       ORDER BY r.created_at DESC, r.id DESC`
    );

    res.json({ activeRequests: rows });
  } catch (err) {
    console.error('Error fetching active attendance requests:', err);
    res.status(500).json({ error: 'Failed to fetch active attendance requests.' });
  }
});

// ----------------------------------------------------------------
// 10. GET /api/requests/attendance/admin/past
// Admin & HR fetch past attendance requests
// ----------------------------------------------------------------
router.get('/attendance/admin/past', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { search, dateFilter, specificDate, type } = req.query;

  try {
    let query = `
      SELECT r.*, 
             u.full_name as employee_name, u.employee_id, u.role as employee_role, 
             u.email as employee_email, u.designation,
             u_act.full_name as reviewed_by_name, u_act.role as reviewed_by_role
      FROM attendance_requests r
      JOIN users u ON r.user_id = u.id
      LEFT JOIN users u_act ON r.reviewed_by = u_act.id
      WHERE r.status IN ('Approved', 'Rejected', 'Completed')
    `;
    const params = [];

    if (type && (type === 'Late Punch-In' || type === 'Early Check-Out')) {
      query += ` AND r.type = ?`;
      params.push(type);
    }

    if (search && search.trim()) {
      query += ` AND (u.full_name LIKE ? OR u.employee_id LIKE ?)`;
      params.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    if (dateFilter === '7days') {
      query += ` AND COALESCE(r.reviewed_at, r.created_at) >= DATE_SUB(NOW(), INTERVAL 7 DAY)`;
    } else if (dateFilter === 'month') {
      query += ` AND COALESCE(r.reviewed_at, r.created_at) >= DATE_SUB(NOW(), INTERVAL 30 DAY)`;
    } else if (dateFilter === 'date' && specificDate) {
      query += ` AND (DATE(COALESCE(r.reviewed_at, r.created_at)) = ? OR r.date = ?)`;
      params.push(specificDate, specificDate);
    }

    query += ` ORDER BY COALESCE(r.reviewed_at, r.created_at) DESC, r.id DESC LIMIT 200`;

    const [rows] = await pool.query(query, params);
    res.json({ pastRequests: rows });
  } catch (err) {
    console.error('Error fetching past attendance requests:', err);
    res.status(500).json({ error: 'Failed to fetch past attendance requests.' });
  }
});

// ----------------------------------------------------------------
// 11. PUT /api/requests/attendance/:id/decision
// Admin & HR approve or reject attendance requests with strict server-side authorization matrix
// ----------------------------------------------------------------
router.put('/attendance/:id/decision', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const requestId = req.params.id;
  const { status, adminRemarks } = req.body;

  if (!status || (status !== 'Approved' && status !== 'Rejected')) {
    return res.status(400).json({ error: "Decision status must be either 'Approved' or 'Rejected'." });
  }

  if (adminRemarks !== undefined && adminRemarks !== null) {
    const remarkCheck = validateTextLength(adminRemarks, 1000, 'Decision remarks', false);
    if (!remarkCheck.valid) {
      return res.status(400).json({ error: remarkCheck.error });
    }
  }

  try {
    const [reqRows] = await pool.query(
      `SELECT r.*, u.full_name as employee_name, u.email as employee_email, u.employee_id, u.role as employee_role
       FROM attendance_requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.id = ?`,
      [requestId]
    );

    if (reqRows.length === 0) {
      return res.status(404).json({ error: 'Attendance request record not found.' });
    }

    const current = reqRows[0];
    if (current.status !== 'Pending') {
      return res.status(409).json({ error: `This request is already ${String(current.status).toLowerCase()}.` });
    }
    const requesterRole = current.employee_role;
    const approverRole = req.user.role;
    const approverId = req.user.id;
    const approverName = req.user.full_name?.trim() || (approverRole === 'Admin' ? 'Admin' : 'HR');

    // =========================================================================
    // SERVER-SIDE ATTENDANCE APPROVAL PERMISSION MATRIX
    // =========================================================================
    // 1. Self-approval is strictly forbidden for all users
    if (current.user_id === approverId) {
      return res.status(403).json({ error: 'Forbidden: You cannot approve or reject your own attendance request.' });
    }

    // 2. HR Attendance Requests MUST be approved or rejected by ADMIN ONLY
    if (requesterRole === 'HR' && approverRole !== 'Admin') {
      return res.status(403).json({ 
        error: 'Forbidden: Attendance requests submitted by HR employees can only be approved or rejected by an Admin.' 
      });
    }

    // 3. HR Approvers can ONLY approve or reject Staff, Intern, and Accountant requests
    if (approverRole === 'HR' && !['Staff', 'Intern', 'Accountant'].includes(requesterRole)) {
      return res.status(403).json({ 
        error: 'Forbidden: HR is only authorized to approve or reject Staff, Intern, and Accountant attendance requests.' 
      });
    }

    // 4. Non-privileged roles are strictly blocked
    if (approverRole !== 'Admin' && approverRole !== 'HR') {
      return res.status(403).json({ error: 'Access denied: Insufficient permissions to review attendance requests.' });
    }

    // Dynamic approver attribution (Never trust client-supplied approverName/approvedBy)
    const actionPrefix = status === 'Approved' ? `Approved by ${approverName}` : `Rejected by ${approverName}`;
    let finalRemark = actionPrefix;
    if (adminRemarks && typeof adminRemarks === 'string' && adminRemarks.trim()) {
      const cleaned = adminRemarks.trim();
      if (/^(approved|declined|rejected)\s+by\s+.*$/i.test(cleaned)) {
        finalRemark = cleaned.replace(/^(approved|declined|rejected)\s+by\s+[^.:\n]+/i, actionPrefix);
      } else {
        finalRemark = `${actionPrefix}: ${cleaned}`;
      }
    }

    // Atomic compare-and-set: only a still-Pending request can be decided (concurrent reviewers get 409)
    const [decideResult] = await pool.query(
      `UPDATE attendance_requests
       SET status = ?,
           admin_remarks = ?,
           reviewed_by = ?,
           reviewed_at = NOW()
       WHERE id = ? AND status = 'Pending'`,
      [status, finalRemark, approverId, requestId]
    );
    if (decideResult.affectedRows === 0) {
      return res.status(409).json({ error: 'This request has already been decided by another reviewer.' });
    }

    // Notify employee via concise decision email
    if (current.employee_email) {
      const dateStr = typeof current.date === 'string' ? current.date : new Date(current.date).toISOString().slice(0, 10);
      sendAttendanceRequestDecisionEmail({
        toEmail: current.employee_email,
        employeeName: current.employee_name,
        requestType: current.type,
        status,
        date: dateStr,
        requestedTime: current.requested_time
      }).catch(err => console.error('Attendance decision email error:', err.message));
    }

    {
      const kind = current.type === 'Late Punch-In' ? 'Late Punch-In' : 'Early Check-Out';
      notifyUsers([current.user_id], {
        title: `${kind} ${status === 'Approved' ? 'Approved' : 'Rejected'}`,
        body: `Your ${kind.toLowerCase()} request has been ${status.toLowerCase()}.${status === 'Approved' && kind === 'Late Punch-In' ? ' You can punch in now.' : ''}`,
        url: '/attendance', tag: `att-decision-${requestId}`, type: status === 'Approved' ? 'success' : 'error'
      });
    }

    // Broadcast real-time decision to requesting employee
    broadcastRequestEvent({
      type: status === 'Approved' ? 'ATTENDANCE_REQUEST_APPROVED' : 'ATTENDANCE_REQUEST_REJECTED',
      event: status === 'Approved' ? 'request:approved' : 'request:rejected',
      targetUserId: current.user_id,
      requestId: Number(requestId),
      status,
      adminRemarks: finalRemark,
      requestType: current.type,
      date: current.date,
      approverName,
      approverRole
    });

    // Also broadcast queue update to Admin and HR consoles
    broadcastRequestEvent({
      type: 'ATTENDANCE_STATUS_UPDATED',
      event: 'request:updated',
      requestId: Number(requestId),
      status,
      targetRoles: ['Admin', 'HR']
    });

    res.json({
      message: `Attendance request marked as ${status}! (Employee notified)`,
      requestId: Number(requestId),
      status,
      adminRemarks: finalRemark
    });
  } catch (err) {
    console.error('Attendance decision error:', err);
    res.status(500).json({ error: 'Failed to record decision.' });
  }
});

// =========================================================================
// REAL-TIME SSE STREAM FOR INSTANT REQUEST NOTIFICATIONS
// =========================================================================
router.get('/realtime-stream', async (req, res) => {
  // Cookie / Bearer only: a ?token= query parameter would leak the session into proxy access logs and history
  // (the web app never sends one)
  let token = req.cookies?.shm_session || req.headers['authorization']?.split(' ')[1];
  if (typeof token !== 'string' || token.length > 4096) token = null;
  if (!token) {
    return res.status(401).json({ error: 'Access token required for requests realtime stream' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    // Same session rules as authenticateToken: no activation (temp) tokens, token must be the
    // user's current active session (logged-out / replaced sessions are rejected for every role)
    if (!decoded?.userId || decoded.isTemp) {
      return res.status(401).json({ error: 'Invalid or expired authorization token' });
    }
    const userId = decoded.userId;
    const [userRows] = await pool.query('SELECT id, role, full_name, status, active_session_token FROM users WHERE id = ?', [userId]);

    if (userRows.length === 0) {
      return res.status(403).json({ error: 'User record not found' });
    }

    const currentUser = userRows[0];
    if (currentUser.status === 'Terminated') {
      return res.status(403).json({ error: 'Account has been terminated', code: 'ACCOUNT_TERMINATED' });
    }
    if (!currentUser.active_session_token || currentUser.active_session_token !== token) {
      return res.status(401).json({ error: 'Session invalidated by concurrent login', code: 'CONCURRENT_LOGIN' });
    }
    if (currentUser.role !== 'Admin') {
      if (currentUser.status === 'Locked' || currentUser.status === 'Suspended') {
        return res.status(423).json({ error: 'Account locked' });
      }
    }

    // Each open stream holds a socket + timer: cap them per user and overall. A 429 makes EventSource stop
    // (it does not auto-retry non-200 responses), so extra tabs simply fall back to the WebSocket feed.
    if (res.writableEnded || res.destroyed || req.socket?.destroyed) return;
    const releaseSlot = requestStreamSlots.acquire(`u:${currentUser.id}`);
    if (!releaseSlot) {
      return res.status(429).json({ error: 'Too many live request streams are open for this account. Close other tabs and reload.' });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    const keepAliveTimer = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAliveTimer);
      }
    }, 20000);

    res.on('close', () => {
      clearInterval(keepAliveTimer);
      releaseSlot();
    });

    addRequestsSSEClient(res, {
      userId: currentUser.id,
      role: currentUser.role,
      fullName: currentUser.full_name
    });
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authorization token' });
  }
});

// =========================================================================
// FIELD VISIT ATTENDANCE REQUESTS
// Staff, Intern & Accountant Workflows + Admin Review
// =========================================================================

// ----------------------------------------------------------------
// 12. POST /api/requests/field-visit
// Staff / Intern / Accountant / HR submits a new Field Visit attendance request
// ----------------------------------------------------------------
router.post('/field-visit', authenticateToken, requireRoles(['Staff', 'Intern', 'Accountant', 'HR']), fieldVisitLimiter, safeHandler(async (req, res) => {
  if (!['clientName', 'clientDetails', 'reason'].every((k) => optStr(req.body?.[k]))) {
    return res.status(400).json({ error: 'Invalid field visit request fields.' });
  }
  const { clientName, clientDetails, reason, latitude, longitude, accuracy } = req.body;

  if (!clientName || !clientName.trim()) {
    return res.status(400).json({ error: 'Client Name is required.' });
  }
  if (clientName.trim().length > 255) {
    return res.status(400).json({ error: 'Client Name must not exceed 255 characters.' });
  }

  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: 'Reason for Field Visit is required.' });
  }

  const reasonCheck = validateTextLength(reason, 1000, 'Field visit reason', true);
  if (!reasonCheck.valid) {
    return res.status(400).json({ error: reasonCheck.error });
  }

  if (clientDetails !== undefined && clientDetails !== null) {
    const detailsCheck = validateTextLength(clientDetails, 1000, 'Client details', false);
    if (!detailsCheck.valid) {
      return res.status(400).json({ error: detailsCheck.error });
    }
  }

  const latNum = parseFloat(latitude);
  const lngNum = parseFloat(longitude);
  const accNum = accuracy !== undefined && accuracy !== null ? parseFloat(accuracy) : null;

  if (isNaN(latNum) || isNaN(lngNum)) {
    return res.status(400).json({ error: 'Valid captured device geolocation coordinates (latitude and longitude) are required.' });
  }

  // Today's business date (IST)
  const todayStr = getBusinessTodayStr();

  try {
    // 1. Prevent duplicate pending requests for the exact same client on the same day
    const [existingRows] = await pool.query(
      `SELECT id, status FROM field_visit_requests 
       WHERE user_id = ? AND (date = CURDATE() OR DATE(date) = CURDATE() OR date = ?) AND status = 'Pending' AND LOWER(client_name) = LOWER(?)
       LIMIT 1`,
      [req.user.id, todayStr, clientName.trim()]
    );

    if (existingRows.length > 0) {
      return res.status(400).json({
        error: `You already have a Pending Field Visit request for "${clientName.trim()}" today.`
      });
    }

    // 2. Insert into field_visit_requests
    const [insertResult] = await pool.query(
      `INSERT INTO field_visit_requests 
       (user_id, date, client_name, client_details, reason, latitude, longitude, location_accuracy, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [
        req.user.id,
        todayStr,
        clientName.trim(),
        clientDetails ? clientDetails.trim() : null,
        reason.trim(),
        latNum,
        lngNum,
        accNum
      ]
    );

    const newRequestId = insertResult.insertId;

    // 3. Fetch user details for notification & real-time broadcast
    const [uRows] = await pool.query('SELECT full_name, employee_id, role, email FROM users WHERE id = ?', [req.user.id]);
    const emp = uRows[0] || {};

    const now = new Date();
    const requestDate = now.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
    const requestTime = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

    // 4. Notify Admin ONLY via Email (HR strictly prohibited)
    const adminEmails = await getAdminHrNotificationRecipients({
      roles: ['Admin'],
      excludeUserId: req.user.id,
      excludeEmail: req.user.email
    });

    if (adminEmails.length > 0) {
      sendFieldVisitSubmittedEmail({
        recipientEmails: adminEmails,
        employeeName: emp.full_name || req.user.full_name || 'Team Member',
        employeeId: emp.employee_id || 'Staff',
        employeeRole: emp.role || req.user.role || 'Staff',
        clientName: clientName.trim(),
        clientDetails: clientDetails ? clientDetails.trim() : '',
        reason: reason.trim(),
        requestDate,
        requestTime,
        latitude: latNum,
        longitude: lngNum,
        accuracy: accNum,
        requestId: newRequestId
      }).catch(err => console.error('Field visit notification email warning:', err.message));
    }

    notifyRoles(['Admin'], {
      title: 'Field Visit Request', body: `${firstName(emp.full_name)} has requested a field visit for today.`,
      url: '/admin/requests?category=field', tag: `field-new-${newRequestId}`, type: 'info'
    }, { excludeUserId: req.user.id });

    // 5. Broadcast real-time event to connected Admin / HR consoles
    broadcastRequestEvent({
      type: 'FIELD_VISIT_REQUEST_CREATED',
      requestId: newRequestId,
      request: {
        id: newRequestId,
        user_id: req.user.id,
        employee_name: emp.full_name,
        employee_id: emp.employee_id,
        employee_role: emp.role,
        client_name: clientName.trim(),
        client_details: clientDetails ? clientDetails.trim() : null,
        reason: reason.trim(),
        date: todayStr,
        latitude: latNum,
        longitude: lngNum,
        location_accuracy: accNum,
        status: 'Pending',
        created_at: new Date().toISOString()
      },
      targetRoles: ['Admin'] // field visits are Admin-only (HR may not see client/location details)
    });

    res.status(201).json({
      message: 'Field Visit request submitted successfully with status Pending!',
      requestId: newRequestId,
      status: 'Pending'
    });

  } catch (err) {
    console.error('Field visit submission error:', err);
    res.status(500).json({ error: 'Failed to submit Field Visit request.' });
  }
}));

// ----------------------------------------------------------------
// 13. GET /api/requests/field-visit/today
// Fetch today's Field Visit request for authenticated employee (Asia/Kolkata aware)
// ----------------------------------------------------------------
router.get('/field-visit/today', authenticateToken, async (req, res) => {
  const todayStr = getBusinessTodayStr();
  try {
    const [rows] = await pool.query(
      `SELECT r.*, 
              DATE_FORMAT(r.date, '%Y-%m-%d') as date_str,
              u_act.full_name as reviewed_by_name
       FROM field_visit_requests r
       LEFT JOIN users u_act ON r.reviewed_by = u_act.id
       WHERE r.user_id = ? 
         AND (
           r.date = CURDATE() 
           OR DATE(r.date) = CURDATE() 
           OR r.date = ? 
           OR DATE(r.date) = ? 
           OR DATE_FORMAT(r.date, '%Y-%m-%d') = ?
           OR DATE_FORMAT(r.date, '%Y-%m-%d') = CURDATE()
         )
       ORDER BY r.created_at DESC, r.id DESC LIMIT 1`,
      [req.user.id, todayStr, todayStr, todayStr]
    );

    res.json({ request: rows[0] || null });
  } catch (err) {
    console.error('Error fetching today field visit request:', err);
    res.status(500).json({ error: 'Failed to fetch today field visit request.' });
  }
});

// ----------------------------------------------------------------
// 14. GET /api/requests/field-visit/my
// Employee/Intern fetches all their Field Visit requests
// ----------------------------------------------------------------
router.get('/field-visit/my', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.*, 
              DATE_FORMAT(r.date, '%Y-%m-%d') as date_str,
              u_act.full_name as reviewed_by_name
       FROM field_visit_requests r
       LEFT JOIN users u_act ON r.reviewed_by = u_act.id
       WHERE r.user_id = ?
       ORDER BY r.created_at DESC, r.id DESC`,
      [req.user.id]
    );

    const active = rows.filter(r => r.status === 'Pending');
    const past = rows.filter(r => r.status !== 'Pending');

    res.json({ active, past, all: rows });
  } catch (err) {
    console.error('Error fetching my field visit requests:', err);
    res.status(500).json({ error: 'Failed to fetch field visit requests.' });
  }
});

// ----------------------------------------------------------------
// 15. GET /api/requests/field-visit/admin/active
// Admin fetches pending Field Visit requests (ADMIN ONLY - HR prohibited)
// ----------------------------------------------------------------
router.get('/field-visit/admin/active', authenticateToken, requireRoles(['Admin']), async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.*, 
              DATE_FORMAT(r.date, '%Y-%m-%d') as date_str,
              u.full_name as employee_name, u.employee_id, u.role as employee_role, 
              u.email as employee_email, u.designation, u.avatar_url
       FROM field_visit_requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.status = 'Pending'
       ORDER BY r.created_at DESC, r.id DESC`
    );

    res.json({ activeRequests: rows });
  } catch (err) {
    console.error('Error fetching active field visit requests:', err);
    res.status(500).json({ error: 'Failed to fetch active field visit requests.' });
  }
});

// ----------------------------------------------------------------
// 16. GET /api/requests/field-visit/admin/past
// Admin fetches past Field Visit requests (ADMIN ONLY - HR prohibited)
// ----------------------------------------------------------------
router.get('/field-visit/admin/past', authenticateToken, requireRoles(['Admin']), async (req, res) => {
  const { search, dateFilter, specificDate } = req.query;

  try {
    let query = `
      SELECT r.*, 
             DATE_FORMAT(r.date, '%Y-%m-%d') as date_str,
             u.full_name as employee_name, u.employee_id, u.role as employee_role, 
             u.email as employee_email, u.designation,
             u_act.full_name as reviewed_by_name, u_act.role as reviewed_by_role
      FROM field_visit_requests r
      JOIN users u ON r.user_id = u.id
      LEFT JOIN users u_act ON r.reviewed_by = u_act.id
      WHERE r.status IN ('Approved', 'Rejected', 'Expired')
    `;
    const params = [];

    if (search && search.trim()) {
      query += ` AND (u.full_name LIKE ? OR u.employee_id LIKE ? OR r.client_name LIKE ?)`;
      const q = `%${search.trim()}%`;
      params.push(q, q, q);
    }

    if (dateFilter === '7days') {
      query += ` AND COALESCE(r.reviewed_at, r.created_at) >= DATE_SUB(NOW(), INTERVAL 7 DAY)`;
    } else if (dateFilter === 'month') {
      query += ` AND COALESCE(r.reviewed_at, r.created_at) >= DATE_SUB(NOW(), INTERVAL 30 DAY)`;
    } else if (dateFilter === 'date' && specificDate) {
      query += ` AND (r.date = ? OR DATE(COALESCE(r.reviewed_at, r.created_at)) = ?)`;
      params.push(specificDate, specificDate);
    }

    query += ` ORDER BY COALESCE(r.reviewed_at, r.created_at) DESC, r.id DESC LIMIT 200`;

    const [rows] = await pool.query(query, params);
    res.json({ pastRequests: rows });
  } catch (err) {
    console.error('Error fetching past field visit requests:', err);
    res.status(500).json({ error: 'Failed to fetch past field visit requests.' });
  }
});

// ----------------------------------------------------------------
// 17. PUT /api/requests/field-visit/:id/decision
// Admin approves or rejects a Field Visit request (ADMIN ONLY - HR prohibited)
// ----------------------------------------------------------------
router.put('/field-visit/:id/decision', authenticateToken, requireRoles(['Admin']), async (req, res) => {
  const requestId = req.params.id;
  const { status, adminRemarks } = req.body;

  if (!status || (status !== 'Approved' && status !== 'Rejected')) {
    return res.status(400).json({ error: "Decision status must be either 'Approved' or 'Rejected'." });
  }

  if (adminRemarks !== undefined && adminRemarks !== null) {
    const remarkCheck = validateTextLength(adminRemarks, 1000, 'Decision remarks', false);
    if (!remarkCheck.valid) {
      return res.status(400).json({ error: remarkCheck.error });
    }
  }

  try {
    const [reqRows] = await pool.query(
      `SELECT r.*, u.full_name as employee_name, u.email as employee_email, u.employee_id, u.role as employee_role
       FROM field_visit_requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.id = ?`,
      [requestId]
    );

    if (reqRows.length === 0) {
      return res.status(404).json({ error: 'Field Visit request not found.' });
    }

    const current = reqRows[0];
    if (current.status !== 'Pending') {
      return res.status(409).json({ error: `This request is already ${String(current.status).toLowerCase()}.` });
    }
    const remark = adminRemarks ? adminRemarks.trim() : null;

    // Update database record — atomic compare-and-set so concurrent decisions cannot both apply
    const [decideResult] = await pool.query(
      `UPDATE field_visit_requests
       SET status = ?,
           admin_remarks = ?,
           reviewed_by = ?,
           reviewed_at = NOW()
       WHERE id = ? AND status = 'Pending'`,
      [status, remark, req.user.id, requestId]
    );
    if (decideResult.affectedRows === 0) {
      return res.status(409).json({ error: 'This request has already been decided by another reviewer.' });
    }

    const dateStr = typeof current.date === 'string' ? current.date : new Date(current.date).toISOString().slice(0, 10);

    // Dispatch decision notification email to employee
    if (current.employee_email) {
      sendFieldVisitDecisionEmail({
        toEmail: current.employee_email,
        employeeName: current.employee_name,
        clientName: current.client_name,
        reason: current.reason,
        status,
        approvedDate: dateStr,
        latitude: current.latitude,
        longitude: current.longitude,
        adminRemarks: remark,
        requestId: Number(requestId)
      }).catch(err => console.error('Field visit decision email warning:', err.message));
    }

    notifyUsers([current.user_id], {
      title: `Field Visit ${status === 'Approved' ? 'Approved' : 'Rejected'}`,
      body: `Your field visit request has been ${status.toLowerCase()}.${status === 'Approved' ? ' You can punch in from the client location.' : ''}`,
      url: '/attendance', tag: `field-decision-${requestId}`, type: status === 'Approved' ? 'success' : 'error'
    });

    // Real-time broadcast to requesting employee
    broadcastRequestEvent({
      type: status === 'Approved' ? 'FIELD_VISIT_REQUEST_APPROVED' : 'FIELD_VISIT_REQUEST_REJECTED',
      targetUserId: current.user_id,
      requestId: Number(requestId),
      status,
      adminRemarks: remark,
      clientName: current.client_name,
      date: dateStr,
      latitude: current.latitude,
      longitude: current.longitude
    });

    // Also broadcast queue update to Admin/HR consoles
    broadcastRequestEvent({
      type: 'FIELD_VISIT_STATUS_UPDATED',
      requestId: Number(requestId),
      status,
      targetRoles: ['Admin', 'HR']
    });

    res.json({
      message: `Field Visit request marked as ${status}! (Employee notified)`,
      requestId: Number(requestId),
      status
    });

  } catch (err) {
    console.error('Field visit decision error:', err);
    res.status(500).json({ error: 'Failed to record field visit decision.' });
  }
});

/**
 * Background job: reject paid leaves still pending at 9:00 AM IST on the leave day,
 * then tell each employee and refresh the Admin/HR queues.
 */
export async function runLeaveAutoRejectJob() {
  const rejected = await autoRejectExpiredPaidLeaves();
  for (const r of rejected) {
    const from = String(r.final_from_date).slice(0, 10);
    const to = String(r.final_to_date).slice(0, 10);
    notifyUsers([r.user_id], {
      title: 'Leave Rejected',
      body: `Your paid leave request for ${shortDate(from)}${from !== to ? ` – ${shortDate(to)}` : ''} was not approved before 9:00 AM and has been rejected automatically.`,
      url: '/leave-requests', tag: `leave-decision-${r.id}`, type: 'error'
    });
    broadcastRequestEvent({
      type: 'LEAVE_REQUEST_REJECTED',
      event: 'leave-request:rejected',
      targetUserId: r.user_id,
      requestId: Number(r.id),
      status: 'Rejected',
      finalFromDate: from,
      finalToDate: to,
      reportingTime: r.reporting_time,
      hrRemark: r.hr_remark,
      payStatus: null,
      balanceAfter: r.balance,
      actionByName: 'System'
    });
    broadcastRequestEvent({
      type: 'LEAVE_STATUS_UPDATED', event: 'leave-request:updated',
      requestId: Number(r.id), status: 'Rejected', targetRoles: ['Admin', 'HR']
    });
    try {
      const [[u]] = await pool.query('SELECT full_name, email FROM users WHERE id = ?', [r.user_id]);
      if (u?.email) {
        sendLeaveRequestRejectedEmail({
          toEmail: u.email, employeeName: u.full_name,
          fromDate: new Date(from).toLocaleDateString(), toDate: new Date(to).toLocaleDateString()
        }).catch((err) => console.error('Leave auto-reject email warning:', err.message));
      }
    } catch (err) {
      console.error('Leave auto-reject email lookup warning:', err.message);
    }
  }
  return { rejected: rejected.length };
}

export default router;

