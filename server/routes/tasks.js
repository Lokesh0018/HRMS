import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { validateTextLength } from '../middleware/validation.js';
import { createUserActionLimiter } from '../middleware/security.js';
import { sendTaskAssignedEmail, sendReportSubmittedEmail, getAdminHrNotificationRecipients } from '../services/emailService.js';
import { emitToUser, emitToRoles } from '../services/websocketService.js';

import { notifyUsers, notifyRoles, firstName, shortDate } from '../services/pushService.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();


// Task reports no longer carry file attachments: drop the column if it still exists (idempotent)
(async () => {
  try {
    const [cols] = await pool.query("SHOW COLUMNS FROM task_reports LIKE 'attachment_urls'");
    if (cols.length) {
      await pool.query('ALTER TABLE task_reports DROP COLUMN attachment_urls');
      console.log('[tasks] Dropped task_reports.attachment_urls (report attachments removed)');
    }
  } catch (err) {
    console.error('[tasks] Could not drop task_reports.attachment_urls:', err.message);
  }
})();

// Ensure DB column supports all state transitions. Runs on every boot, so it only ever WIDENS the ENUM
// (existing values are kept) and only when a required value is missing: an unconditional MODIFY with a
// shorter list would silently blank/truncate task statuses that are not in it.
(async () => {
  try {
    const REQUIRED = ['Assigned', 'In Progress', 'Under Review', 'Approved', 'Pending', 'Completed'];
    const [cols] = await pool.query("SHOW COLUMNS FROM tasks LIKE 'status'");
    if (!cols.length) return;
    const m = /^enum\((.*)\)$/i.exec(String(cols[0].Type));
    if (!m) return; // not an ENUM (e.g. VARCHAR): already accepts every status
    const existing = [...m[1].matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1].replace(/''/g, "'"));
    const missing = REQUIRED.filter((v) => !existing.includes(v));
    if (!missing.length) return;
    const all = [...existing, ...missing].map((v) => pool.escape(v)).join(', ');
    await pool.query(`ALTER TABLE tasks MODIFY COLUMN status ENUM(${all}) NOT NULL DEFAULT 'Assigned'`);
    console.log(`[tasks] Added task status value(s): ${missing.join(', ')}`);
  } catch {
    // Silently ignore if table not initialized yet
  }
})();

// General (task-less) work reports store task_id = NULL: make the column nullable on existing installs (idempotent)
(async () => {
  try {
    const [cols] = await pool.query("SHOW COLUMNS FROM task_reports LIKE 'task_id'");
    if (cols.length && cols[0].Null === 'NO') {
      await pool.query('ALTER TABLE task_reports MODIFY COLUMN task_id int unsigned NULL');
      console.log('[tasks] task_reports.task_id is now nullable (general reports)');
    }
  } catch (err) {
    console.error('[tasks] Could not make task_reports.task_id nullable:', err.message);
  }
})();

// Moves the pending ('Under Review') reports of a task out of the approval queue when the task leaves review
async function closePendingReports(taskId, reviewerId = null) {
  await pool.query(
    `UPDATE task_reports SET status = 'Rejected', remarked_by = COALESCE(?, remarked_by), remarked_at = NOW()
     WHERE task_id = ? AND status = 'Under Review'`,
    [reviewerId, taskId]
  );
}

// Updates only the most recent report of a task (historical reports keep their own status)
async function updateLatestReport(taskId, fields, params) {
  const [latest] = await pool.query(
    'SELECT id FROM task_reports WHERE task_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    [taskId]
  );
  if (latest.length === 0) return null;
  await pool.query(`UPDATE task_reports SET ${fields} WHERE id = ?`, [...params, latest[0].id]);
  return latest[0].id;
}

// Helper function to update overdue tasks to 'Pending'
async function syncOverdueTasks(userId = null) {
  try {
    const query = `
      UPDATE tasks 
      SET status = 'Pending'
      WHERE status IN ('Assigned', 'In Progress')
        AND (
          (due_date IS NOT NULL AND due_date < CURRENT_DATE())
          OR (due_date IS NULL AND created_at < DATE_SUB(NOW(), INTERVAL 1 DAY))
        )
        ${userId ? 'AND user_id = ?' : ''}
    `;
    if (userId) {
      await pool.query(query, [userId]);
    } else {
      await pool.query(query);
    }
  } catch (err) {
    console.error('Error checking overdue tasks:', err.message);
  }
}

// ----------------------------------------------------------------
// 1. GET /api/tasks/my
// Employee / Intern active tasks & reports
// ----------------------------------------------------------------
router.get('/my', authenticateToken, async (req, res) => {
  try {
    await syncOverdueTasks(req.user.id);

    const [tasks] = await pool.query(
      `SELECT t.*, u.full_name as assigned_by_name 
       FROM tasks t
       LEFT JOIN users u ON t.assigned_by = u.id
       WHERE t.user_id = ?
       ORDER BY t.created_at DESC`,
      [req.user.id]
    );

    const [rawReports] = await pool.query(
      `SELECT r.*, r.status as report_status, 
              COALESCE(r.status, t.status, 'Under Review') as status,
              t.title as task_title, 
              COALESCE(t.status, r.status, 'Under Review') as task_status, 
              u.full_name as remarked_by_name
       FROM task_reports r
       LEFT JOIN tasks t ON r.task_id = t.id
       LEFT JOIN users u ON r.remarked_by = u.id
       WHERE r.user_id = ?
       ORDER BY r.created_at DESC`,
      [req.user.id]
    );

    const reports = rawReports.map(r => ({
      ...r,
      status: r.status || r.report_status || r.task_status || 'Under Review',
      task_status: r.task_status || r.status || 'Under Review'
    }));

    res.json({ tasks, reports });
  } catch (err) {
    console.error('Error fetching tasks:', err);
    res.status(500).json({ error: 'Error fetching tasks.' });
  }
});

// ----------------------------------------------------------------
// 2. GET /api/tasks/all
// Admin / HR overview
// ----------------------------------------------------------------
router.get('/all', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { employeeId } = req.query;

  try {
    await syncOverdueTasks(employeeId || null);

    let query = `
      SELECT t.*, u.full_name as employee_name, u.role as employee_role, u.employee_id as emp_code
      FROM tasks t
      JOIN users u ON t.user_id = u.id
      WHERE 1=1
    `;
    const params = [];

    if (employeeId) {
      query += ` AND t.user_id = ?`;
      params.push(employeeId);
    }

    query += ` ORDER BY t.created_at DESC`;

    const [tasks] = await pool.query(query, params);

    let reportQuery = `
      SELECT r.*, r.status as report_status,
             COALESCE(r.status, t.status, 'Under Review') as status,
             t.title as task_title, 
             COALESCE(t.status, r.status, 'Under Review') as task_status, 
             u.full_name as employee_name, u.role as employee_role, u.employee_id as emp_code,
             m.full_name as remarked_by_name
      FROM task_reports r
      JOIN users u ON r.user_id = u.id
      LEFT JOIN tasks t ON r.task_id = t.id
      LEFT JOIN users m ON r.remarked_by = m.id
      WHERE 1=1
    `;
    const reportParams = [];

    if (employeeId) {
      reportQuery += ` AND r.user_id = ?`;
      reportParams.push(employeeId);
    }

    reportQuery += ` ORDER BY r.created_at DESC`;

    const [rawReports] = await pool.query(reportQuery, reportParams);

    const reports = rawReports.map(r => ({
      ...r,
      status: r.status || r.report_status || r.task_status || 'Under Review',
      task_status: r.task_status || r.status || 'Under Review'
    }));

    res.json({ tasks, reports });
  } catch (err) {
    console.error('Error fetching tasks:', err);
    res.status(500).json({ error: 'Error fetching tasks.' });
  }
});

// ----------------------------------------------------------------
// 3. POST /api/tasks
// Create / Assign new task -> Status starts at 'Assigned'
// ----------------------------------------------------------------
router.post('/', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { userId, title, description, dueDate, priority } = req.body;

  if (!userId || !title) {
    return res.status(400).json({ error: 'User ID and Task Title are required' });
  }

  const titleCheck = validateTextLength(title, 150, 'Task title', true);
  if (!titleCheck.valid) {
    return res.status(400).json({ error: titleCheck.error });
  }

  if (description !== undefined && description !== null) {
    const descCheck = validateTextLength(description, 2000, 'Task description', false);
    if (!descCheck.valid) {
      return res.status(400).json({ error: descCheck.error });
    }
  }

  try {
    const [assignee] = await pool.query('SELECT id FROM users WHERE id = ?', [userId]);
    if (assignee.length === 0) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    const [result] = await pool.query(
      `INSERT INTO tasks (user_id, assigned_by, title, description, due_date, priority, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Assigned')`,
      [userId, req.user.id, title.trim(), description || null, dueDate || null, priority || 'Medium']
    );

    // Fetch employee details to trigger email
    const [userRows] = await pool.query('SELECT email, full_name FROM users WHERE id = ?', [userId]);
    if (userRows.length > 0) {
      sendTaskAssignedEmail({
        toEmail: userRows[0].email,
        employeeName: userRows[0].full_name,
        taskTitle: title.trim(),
        description,
        dueDate,
        priority: priority || 'Medium',
        assignedByName: req.user.full_name || 'Management'
      }).catch(err => console.error('Task assigned email error:', err));
    }

    notifyUsers([userId], { title: 'New Task Assigned', body: `${firstName(req.user.full_name)} assigned you “${title.trim().slice(0, 60)}”${dueDate ? ` · due ${shortDate(dueDate)}` : ''}.`, url: '/tasks', tag: `task-new-${result.insertId}`, type: 'info' }, { excludeUserId: req.user.id });

    try {
      emitToUser(userId, 'task:assigned', {
        taskId: result.insertId,
        title: title.trim(),
        userId,
        dueDate,
        priority: priority || 'Medium',
        assignedBy: req.user.full_name || 'Management'
      });
      emitToRoles(['Admin', 'HR'], 'task:created', {
        taskId: result.insertId,
        userId,
        title: title.trim()
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Task assign emission error:', wsErr.message);
    }

    res.status(201).json({
      message: 'Task assigned successfully (Email notification dispatched)',
      taskId: result.insertId
    });
  } catch (err) {
    console.error('Error assigning task:', err);
    res.status(500).json({ error: 'Error assigning task.' });
  }
});

// ----------------------------------------------------------------
// 4. PUT /api/tasks/:id/status
// Explicit state updates: Assigned -> In Progress -> Under Review -> Approved / Pending
// ----------------------------------------------------------------
router.put('/:id/status', authenticateToken, async (req, res) => {
  const taskId = req.params.id;
  const { status } = req.body;

  const validStatuses = ['Assigned', 'In Progress', 'Under Review', 'Approved', 'Pending', 'Completed'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
  }

  try {
    const [existing] = await pool.query('SELECT * FROM tasks WHERE id = ?', [taskId]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // If not Admin or HR, check if the task belongs to the authenticated user.
    // Admin/HR acting on a task assigned to THEMSELVES follow the employee rules (no self-approval).
    if ((req.user.role !== 'Admin' && req.user.role !== 'HR') || existing[0].user_id === req.user.id) {
      if (existing[0].user_id !== req.user.id) {
        return res.status(403).json({ error: 'Unauthorized to update this task' });
      }
      // Staff/Interns can only start work (Assigned/Pending -> In Progress).
      // 'Under Review' is set by submitting a report; reviewed tasks are locked for employees.
      if (status !== 'In Progress') {
        return res.status(403).json({ error: 'Employees may only set status to In Progress. Submit a work report to send a task for review.' });
      }
      if (['Approved', 'Completed', 'Under Review'].includes(existing[0].status)) {
        return res.status(403).json({ error: `This task is ${existing[0].status.toLowerCase()} and can no longer be changed.` });
      }
    }

    if (status === 'Under Review') {
      const [[{ cnt }]] = await pool.query('SELECT COUNT(*) AS cnt FROM task_reports WHERE task_id = ?', [taskId]);
      if (!cnt) {
        return res.status(400).json({ error: 'A work report must be submitted before the task can be put under review.' });
      }
    }

    await pool.query('UPDATE tasks SET status = ? WHERE id = ?', [status, taskId]);

    // Keep associated task_reports in sync: only the latest report follows review outcomes,
    // and leaving review takes pending reports out of the approval queue.
    if (status === 'Approved' || status === 'Completed' || status === 'Under Review') {
      await updateLatestReport(taskId, 'status = ?', [status === 'Under Review' ? 'Under Review' : 'Approved']);
    } else if (existing[0].status === 'Under Review') {
      await closePendingReports(taskId, req.user.role === 'Admin' || req.user.role === 'HR' ? req.user.id : null);
    }

    {
      const targetUserId = existing[0].user_id;
      if (req.user.id === targetUserId) {
        // Employee moved their own task (e.g. completed) -> task creator, else Admin/HR
        if (existing[0].assigned_by) notifyUsers([existing[0].assigned_by], { title: 'Task Updated', body: `${firstName(req.user.full_name)} marked a task as ${String(status).toLowerCase()}.`, url: '/admin/tasks', tag: `task-status-${taskId}-${status}`, type: 'info' }, { excludeUserId: req.user.id });
        else notifyRoles(['Admin', 'HR'], { title: 'Task Updated', body: `${firstName(req.user.full_name)} marked a task as ${String(status).toLowerCase()}.`, url: '/admin/tasks', tag: `task-status-${taskId}-${status}`, type: 'info' }, { excludeUserId: req.user.id });
      } else {
        notifyUsers([targetUserId], { title: 'Task Status Changed', body: `One of your tasks is now ${String(status).toLowerCase()}.`, url: '/tasks', tag: `task-status-${taskId}-${status}`, type: 'info' });
      }
    }
    try {
      const targetUserId = existing[0].user_id;
      emitToUser(targetUserId, 'task:status_updated', { taskId: Number(taskId), status, userId: targetUserId });
      emitToRoles(['Admin', 'HR'], 'task:status_updated', { taskId: Number(taskId), status, userId: targetUserId });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Task status emission error:', wsErr.message);
    }

    res.json({ message: 'Task status updated to ' + status, taskId: Number(taskId), status });
  } catch (err) {
    console.error('Error updating status:', err);
    res.status(500).json({ error: 'Error updating status.' });
  }
});

// ----------------------------------------------------------------
// 5. POST /api/tasks/:id/report
// Submit task report -> Sets status to 'Under Review' (NO performance points added!)
// ----------------------------------------------------------------
// Each report emails + pushes every Admin/HR reviewer: cap successful submissions per user (burst + daily).
// Far above real use (a few reports a day), it only stops one account from flooding reviewers.
const reportBurstLimiter = createUserActionLimiter({
  name: 'task-report-burst', windowMs: 10 * 60 * 1000, max: 15,
  message: 'You have submitted several reports in the last few minutes. Please wait a little before submitting another.'
});
const reportDailyLimiter = createUserActionLimiter({
  name: 'task-report-day', windowMs: 24 * 60 * 60 * 1000, max: 60,
  message: 'Daily report limit reached. Please contact your admin if you need to submit more today.'
});

router.post('/:id/report', authenticateToken, reportBurstLimiter, reportDailyLimiter, async (req, res) => {
  const taskId = req.params.id;
  const { reportText } = req.body;
  const userId = req.user.id;

  if (typeof reportText !== 'string' || !reportText.trim()) {
    return res.status(400).json({ error: 'Task description / work summary is required' });
  }

  const reportCheck = validateTextLength(reportText, 5000, 'Report text', true);
  if (!reportCheck.valid) {
    return res.status(400).json({ error: reportCheck.error });
  }

  try {
    // Validate the target task (existence + ownership) BEFORE storing anything
    let taskTitle = 'General Deliverable Report';
    if (taskId !== 'general') {
      if (!/^\d+$/.test(String(taskId))) {
        return res.status(404).json({ error: 'Target task not found.' });
      }
      const [tRows] = await pool.query('SELECT user_id, title, status FROM tasks WHERE id = ?', [taskId]);
      if (tRows.length === 0) {
        return res.status(404).json({ error: 'Target task not found.' });
      }
      const task = tRows[0];
      if (req.user.role !== 'Admin' && req.user.role !== 'HR' && task.user_id !== userId) {
        return res.status(403).json({ error: 'Access denied: You cannot submit deliverables for another employee\'s task.' });
      }
      if (task.status === 'Approved' || task.status === 'Completed') {
        return res.status(409).json({ error: 'This task has already been approved.' });
      }
      taskTitle = task.title;
    }

    const [insertResult] = await pool.query(
      `INSERT INTO task_reports (task_id, user_id, report_text, status)
       VALUES (?, ?, ?, 'Under Review')`,
      [taskId === 'general' ? null : taskId, userId, reportText.trim()]
    );

    if (taskId !== 'general') {
      await pool.query("UPDATE tasks SET status = 'Under Review' WHERE id = ?", [taskId]);
    }

    // Fetch HR and Admin emails to dispatch review notification (strictly excluding requester)
    const recipientEmails = await getAdminHrNotificationRecipients({
      roles: ['Admin', 'HR'],
      excludeUserId: req.user.id,
      excludeEmail: req.user.email
    });

    if (recipientEmails.length > 0) {
      sendReportSubmittedEmail({
        recipientEmails,
        employeeName: req.user.full_name,
        employeeId: req.user.employee_id || 'Staff',
        taskTitle,
        reportText
      }).catch(err => console.error('Report submitted email error:', err));
    }

    notifyRoles(req.user.role === 'HR' ? ['Admin'] : ['Admin', 'HR'], { title: 'Work Report Submitted', body: `${firstName(req.user.full_name)} submitted a report${taskTitle ? ` for “${String(taskTitle).slice(0, 50)}”` : ''}.`, url: '/admin/tasks', tag: `task-report-${insertResult.insertId}`, type: 'info' }, { excludeUserId: req.user.id });

    try {
      emitToRoles(['Admin', 'HR'], 'task:submission_created', {
        taskId: taskId === 'general' ? null : Number(taskId),
        reportId: insertResult.insertId,
        userId,
        taskTitle,
        status: 'Under Review'
      });
      emitToRoles(['Admin', 'HR'], 'task:status_updated', {
        taskId: taskId === 'general' ? null : Number(taskId),
        status: 'Under Review',
        userId
      });
      emitToUser(userId, 'task:submitted', {
        taskId: taskId === 'general' ? null : Number(taskId),
        reportId: insertResult.insertId,
        status: 'Under Review'
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Report submission emission error:', wsErr.message);
    }

    res.status(201).json({
      message: 'Task report submitted successfully! Status updated to Under Review.',
      reportId: insertResult.insertId,
      status: 'Under Review'
    });
  } catch (err) {
    console.error('Error submitting report:', err);
    res.status(500).json({ error: 'Error submitting report.' });
  }
});

// ----------------------------------------------------------------
// 6. PUT /api/tasks/reports/:reportId/approve
// Dedicated endpoint to approve a submitted report and its associated task
// ----------------------------------------------------------------
router.put('/reports/:reportId/approve', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const reportId = req.params.reportId;
  const { remark } = req.body || {};

  try {
    const [reports] = await pool.query('SELECT * FROM task_reports WHERE id = ?', [reportId]);
    if (reports.length === 0) {
      return res.status(404).json({ error: 'Report submission not found' });
    }
    const report = reports[0];

    if (report.user_id === req.user.id) {
      return res.status(403).json({ error: 'You cannot approve your own work report.' });
    }

    if (report.status === 'Rejected') {
      return res.status(409).json({ error: 'This report is no longer pending review.' });
    }

    if (remark && remark.trim() !== '') {
      await pool.query(
        `UPDATE task_reports 
         SET status = 'Approved', admin_remarks = ?, remarked_by = ?, remarked_at = NOW() 
         WHERE id = ?`,
        [remark.trim(), req.user.id, reportId]
      );
    } else {
      await pool.query(
        `UPDATE task_reports 
         SET status = 'Approved', remarked_by = ?, remarked_at = NOW() 
         WHERE id = ?`,
        [req.user.id, reportId]
      );
    }

    // General reports (task_id NULL) have no task to update
    if (report.task_id) {
      await pool.query("UPDATE tasks SET status = 'Approved' WHERE id = ?", [report.task_id]);
    }

    notifyUsers([report.user_id], { title: 'Report Approved', body: 'Your work report has been approved.', url: '/tasks', tag: `task-report-ok-${reportId}`, type: 'success' }, { excludeUserId: req.user.id });

    try {
      emitToUser(report.user_id, 'task:submission_reviewed', {
        reportId: Number(reportId),
        taskId: report.task_id || null,
        status: 'Approved',
        remark: remark?.trim() || null,
        remarkedBy: req.user.full_name || 'Management'
      });
      emitToUser(report.user_id, 'task:status_updated', {
        taskId: report.task_id || null,
        status: 'Approved'
      });
      emitToRoles(['Admin', 'HR'], 'task:submission_updated', {
        reportId: Number(reportId),
        taskId: report.task_id || null,
        status: 'Approved',
        userId: report.user_id
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Task approval emission error:', wsErr.message);
    }

    res.json({
      message: 'Deliverable approved successfully! Status is now Approved.',
      reportId: Number(reportId),
      taskId: report.task_id || null,
      status: 'Approved'
    });
  } catch (err) {
    console.error('Error approving submission:', err);
    res.status(500).json({ error: 'Error approving submission.' });
  }
});

// ----------------------------------------------------------------
// 7. POST /api/tasks/reports/:reportId/remark
// Save supervisory feedback and update report / task status
// ----------------------------------------------------------------
router.post('/reports/:reportId/remark', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const reportId = req.params.reportId;
  const { remark, taskStatus } = req.body;

  if (!remark && !taskStatus) {
    return res.status(400).json({ error: 'Remark or task status is required' });
  }
  if (remark !== undefined && remark !== null && typeof remark !== 'string') {
    return res.status(400).json({ error: 'Review remark must be text.' });
  }
  if (taskStatus && !['Assigned', 'In Progress', 'Under Review', 'Approved', 'Pending', 'Completed'].includes(taskStatus)) {
    return res.status(400).json({ error: 'Invalid task status.' });
  }

  if (remark !== undefined && remark !== null && String(remark).trim() !== '') {
    const remarkCheck = validateTextLength(remark, 1000, 'Review remark', false);
    if (!remarkCheck.valid) {
      return res.status(400).json({ error: remarkCheck.error });
    }
  }

  try {
    const [rRows] = await pool.query('SELECT task_id, user_id, status FROM task_reports WHERE id = ?', [reportId]);
    if (rRows.length === 0) {
      return res.status(404).json({ error: 'Report not found' });
    }
    if (rRows[0].user_id === req.user.id) {
      return res.status(403).json({ error: 'You cannot review your own work report.' });
    }

    const newStatus = taskStatus || rRows[0].status || 'Under Review';

    if (remark !== undefined && remark !== null && remark.trim() !== '') {
      await pool.query(
        `UPDATE task_reports 
         SET admin_remarks = ?, status = ?, remarked_by = ?, remarked_at = NOW() 
         WHERE id = ?`,
        [remark.trim(), newStatus, req.user.id, reportId]
      );
    } else if (taskStatus) {
      await pool.query(
        `UPDATE task_reports 
         SET status = ?, remarked_by = ?, remarked_at = NOW() 
         WHERE id = ?`,
        [newStatus, req.user.id, reportId]
      );
    }

    if (taskStatus && rRows[0].task_id) {
      await pool.query('UPDATE tasks SET status = ? WHERE id = ?', [taskStatus, rRows[0].task_id]);
    }

    notifyUsers([rRows[0].user_id], { title: 'New Remark on Your Report', body: 'Admin/HR added a remark to your work report.', url: '/tasks', tag: `task-remark-${reportId}-${Date.now()}`, type: 'info' }, { excludeUserId: req.user.id });

    try {
      emitToUser(rRows[0].user_id, 'task:submission_reviewed', {
        reportId: Number(reportId),
        taskId: rRows[0].task_id || null,
        status: newStatus,
        remark: remark?.trim() || null,
        remarkedBy: req.user.full_name || 'Management'
      });
      emitToUser(rRows[0].user_id, 'task:status_updated', {
        taskId: rRows[0].task_id || null,
        status: newStatus
      });
      emitToRoles(['Admin', 'HR'], 'task:submission_updated', {
        reportId: Number(reportId),
        taskId: rRows[0].task_id || null,
        status: newStatus,
        userId: rRows[0].user_id
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Task remark emission error:', wsErr.message);
    }

    res.json({ 
      message: 'Supervisory review saved successfully', 
      reportId: Number(reportId),
      status: newStatus 
    });
  } catch (err) {
    console.error('Error saving remark:', err);
    res.status(500).json({ error: 'Error saving remark.' });
  }
});

// ----------------------------------------------------------------
// 8. PUT /api/tasks/:id/review
// Direct Admin/HR approval / rejection endpoint for task by taskId
// ----------------------------------------------------------------
router.put('/:id/review', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const taskId = req.params.id;
  const { status, remarks } = req.body;

  const validReviewStatuses = ['Approved', 'Pending', 'Under Review', 'In Progress', 'Assigned'];
  if (!validReviewStatuses.includes(status)) {
    return res.status(400).json({ error: `Invalid review status. Must be one of: ${validReviewStatuses.join(', ')}` });
  }

  if (remarks !== undefined && remarks !== null && String(remarks).trim() !== '') {
    const remarkCheck = validateTextLength(remarks, 1000, 'Review remark', false);
    if (!remarkCheck.valid) {
      return res.status(400).json({ error: remarkCheck.error });
    }
  }

  try {
    const [tRows] = await pool.query('SELECT user_id, status FROM tasks WHERE id = ?', [taskId]);
    if (tRows.length === 0) {
      return res.status(404).json({ error: 'Task not found' });
    }
    const targetUserId = tRows[0].user_id;
    if (targetUserId === req.user.id) {
      return res.status(403).json({ error: 'You cannot review your own task.' });
    }

    if (status === 'Under Review') {
      const [[{ cnt }]] = await pool.query('SELECT COUNT(*) AS cnt FROM task_reports WHERE task_id = ?', [taskId]);
      if (!cnt) {
        return res.status(400).json({ error: 'A work report must be submitted before the task can be put under review.' });
      }
    }

    await pool.query('UPDATE tasks SET status = ? WHERE id = ?', [status, taskId]);

    const hasRemark = Boolean(remarks && remarks.trim() !== '');
    if (status === 'Approved' || status === 'Under Review') {
      // Only the latest report reflects the review outcome
      if (hasRemark) {
        await updateLatestReport(taskId, 'status = ?, admin_remarks = ?, remarked_by = ?, remarked_at = NOW()', [status, remarks.trim(), req.user.id]);
      } else {
        await updateLatestReport(taskId, 'status = ?, remarked_by = ?, remarked_at = NOW()', [status, req.user.id]);
      }
    } else {
      // Task sent back (In Progress / Pending / Assigned): pending reports leave the approval queue
      if (hasRemark) {
        await updateLatestReport(taskId, 'admin_remarks = ?, remarked_by = ?, remarked_at = NOW()', [remarks.trim(), req.user.id]);
      }
      await closePendingReports(taskId, req.user.id);
    }

    notifyUsers([targetUserId], { title: `Task ${status}`, body: `Your task submission was ${String(status).toLowerCase()}.`, url: '/tasks', tag: `task-review-${taskId}-${status}`, type: status === 'Approved' ? 'success' : status === 'Rejected' ? 'error' : 'info' }, { excludeUserId: req.user.id });

    try {
      emitToUser(targetUserId, 'task:status_updated', { taskId: Number(taskId), status, userId: targetUserId });
      emitToUser(targetUserId, 'task:submission_reviewed', { taskId: Number(taskId), status, remark: remarks?.trim() || null });
      emitToRoles(['Admin', 'HR'], 'task:status_updated', { taskId: Number(taskId), status, userId: targetUserId });
      emitToRoles(['Admin', 'HR'], 'task:submission_updated', { taskId: Number(taskId), status, userId: targetUserId });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Task review emission error:', wsErr.message);
    }

    res.json({ message: `Task marked as ${status}`, taskId: Number(taskId), status });
  } catch (err) {
    console.error('Error reviewing task:', err);
    res.status(500).json({ error: 'Error reviewing task.' });
  }
});

export default router;
