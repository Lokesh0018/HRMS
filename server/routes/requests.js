import express from 'express';
import { getHolidayForDate } from '../utils/holidays.js';
import jwt from 'jsonwebtoken';
import pool from '../config/db.js';
import { JWT_SECRET } from '../config/index.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { validateTextLength } from '../middleware/validation.js';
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
import { emitToUser, emitToRoles, emitToAll } from '../services/websocketService.js';

const router = express.Router();

/**
 * Returns YYYY-MM-DD for the configured Indian business timezone (Asia/Kolkata / IST)
 */
export function getBusinessTodayStr(d = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  } catch (e) {
    return d.toISOString().split('T')[0];
  }
}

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

export function addRequestsSSEClient(res, clientInfo) {
  const clientObj = { res, ...clientInfo };
  requestSSEClients.add(clientObj);
  res.on('close', () => {
    requestSSEClients.delete(clientObj);
  });
}

export function broadcastRequestEvent(eventData) {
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
      } else {
        client.res.write(message);
      }
    } catch (e) {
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
    } else if (!eventData.targetUserId) {
      emitToAll(wsEventName, eventData);
    }
  } catch (wsErr) {
    console.error('[WEBSOCKET] Error in broadcastRequestEvent:', wsErr.message);
  }
}

// ----------------------------------------------------------------
// 1. POST /api/requests/leave
// Employee/Intern submits a new leave request
// ----------------------------------------------------------------
router.post('/leave', authenticateToken, async (req, res) => {
  const { reason, fromDate, toDate, reportingTime } = req.body;

  if (!reason || !reason.trim() || !fromDate || !toDate || !reportingTime) {
    return res.status(400).json({ error: 'Reason, From Date, To Date, and Reporting Time are all required.' });
  }

  const reasonCheck = validateTextLength(reason, 1000, 'Leave reason', true);
  if (!reasonCheck.valid) {
    return res.status(400).json({ error: reasonCheck.error });
  }

  // Validate dates
  const start = new Date(fromDate);
  const end = new Date(toDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return res.status(400).json({ error: 'Invalid date format provided.' });
  }

  if (start > end) {
    return res.status(400).json({ error: 'From Date cannot be after To Date.' });
  }

  try {
    // Insert into database
    const [result] = await pool.query(
      `INSERT INTO leave_requests 
       (user_id, reason, requested_from_date, requested_to_date, final_from_date, final_to_date, reporting_time, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [
        req.user.id,
        reason.trim(),
        fromDate,
        toDate,
        fromDate,
        toDate,
        reportingTime.trim()
      ]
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
        reporting_time: reportingTime.trim(),
        status: 'Pending',
        created_at: new Date().toISOString()
      },
      targetRoles: targetNotifyRoles
    });

    res.status(201).json({
      message: 'Leave request submitted successfully with status Pending!',
      requestId: newRequestId
    });
  } catch (err) {
    console.error('Leave submission error:', err);
    res.status(500).json({ error: 'Failed to submit leave request.' });
  }
});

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
      WHERE r.status IN ('Approved', 'Rejected')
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

    // Determine final values
    const approvedFrom = finalFromDate || current.requested_from_date;
    const approvedTo = finalToDate || current.requested_to_date;
    const reportTime = reportingTime ? reportingTime.trim() : current.reporting_time;
    const remark = hrRemark ? hrRemark.trim() : null;

    // Validate dates if modified
    const start = new Date(approvedFrom);
    const end = new Date(approvedTo);
    if (start > end) {
      return res.status(400).json({ error: 'Final From Date cannot be after Final To Date.' });
    }

    // 2. Update record
    await pool.query(
      `UPDATE leave_requests
       SET status = ?,
           final_from_date = ?,
           final_to_date = ?,
           reporting_time = ?,
           hr_remark = ?,
           action_by = ?,
           decision_at = NOW()
       WHERE id = ?`,
      [
        status,
        approvedFrom,
        approvedTo,
        reportTime,
        remark,
        req.user.id,
        requestId
      ]
    );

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
      actionByName: req.user.full_name || req.user.role
    });

    // Also broadcast queue update to Admin/HR consoles
    broadcastRequestEvent({
      type: 'LEAVE_STATUS_UPDATED',
      event: 'leave-request:updated',
      requestId: Number(requestId),
      status,
      targetRoles: ['Admin', 'HR']
    });

    res.json({
      message: `Leave request has been marked as ${status}! (Email notification dispatched)`,
      requestId,
      status
    });

  } catch (err) {
    console.error('Leave decision error:', err);
    res.status(500).json({ error: 'Failed to record decision.' });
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
router.post('/attendance', authenticateToken, async (req, res) => {
  const { type, date, requestedTime, reason } = req.body;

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
      `INSERT INTO attendance_requests (user_id, type, date, requested_time, reason, status)
       VALUES (?, ?, ?, ?, ?, 'Pending')`,
      [req.user.id, type, date, requestedTime.trim(), reason.trim()]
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
});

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

    await pool.query(
      `UPDATE attendance_requests
       SET status = ?,
           admin_remarks = ?,
           reviewed_by = ?,
           reviewed_at = NOW()
       WHERE id = ?`,
      [status, finalRemark, approverId, requestId]
    );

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
  let token = req.cookies?.shm_session || req.headers['authorization']?.split(' ')[1] || req.query.token;
  if (!token) {
    return res.status(401).json({ error: 'Access token required for requests realtime stream' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const userId = decoded.userId || decoded.id;
    const [userRows] = await pool.query('SELECT id, role, full_name, status, active_session_token FROM users WHERE id = ?', [userId]);

    if (userRows.length === 0) {
      return res.status(403).json({ error: 'User record not found' });
    }

    const currentUser = userRows[0];
    if (currentUser.role !== 'Admin') {
      if (currentUser.status === 'Locked' || currentUser.status === 'Suspended') {
        return res.status(423).json({ error: 'Account locked' });
      }

      if (currentUser.active_session_token && currentUser.active_session_token !== token) {
        return res.status(401).json({ error: 'Session invalidated by concurrent login', code: 'CONCURRENT_LOGIN' });
      }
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
      } catch (e) {
        clearInterval(keepAliveTimer);
      }
    }, 20000);

    res.on('close', () => {
      clearInterval(keepAliveTimer);
    });

    addRequestsSSEClient(res, {
      userId: currentUser.id,
      role: currentUser.role,
      fullName: currentUser.full_name
    });
  } catch (e) {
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
router.post('/field-visit', authenticateToken, requireRoles(['Staff', 'Intern', 'Accountant', 'HR']), async (req, res) => {
  const { clientName, clientDetails, reason, latitude, longitude, accuracy } = req.body;

  if (!clientName || !clientName.trim()) {
    return res.status(400).json({ error: 'Client Name is required.' });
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
      targetRoles: ['Admin', 'HR']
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
});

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
    const remark = adminRemarks ? adminRemarks.trim() : null;

    // Update database record
    await pool.query(
      `UPDATE field_visit_requests
       SET status = ?,
           admin_remarks = ?,
           reviewed_by = ?,
           reviewed_at = NOW()
       WHERE id = ?`,
      [status, remark, req.user.id, requestId]
    );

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

export default router;

