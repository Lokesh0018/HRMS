import express from 'express';
import crypto from 'crypto';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { emitToUser, emitToRoles } from '../services/websocketService.js';
import { logAdminAction } from '../services/auditLogService.js';

import { getTelegramConfig, verifyTelegramService, TELEGRAM_FEATURES, getTelegramLog, sendTelegramTestMessage } from '../services/telegramService.js';

import { notifyUsers } from '../services/pushService.js';
import { countUnseenAlerts, markAlertsSeen } from '../services/securityAlertService.js';
const router = express.Router();

// ----------------------------------------------------------------
// 1. GET /api/security/alerts
// ----------------------------------------------------------------
router.get('/alerts', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT s.*, s.is_resolved as resolved, 
              u.full_name as user_name, u.full_name, 
              u.email as user_email, u.email, 
              u.role, u.employee_id, u.status as user_status
       FROM security_alerts s
       LEFT JOIN users u ON s.user_id = u.id
       ORDER BY s.created_at DESC
       LIMIT 100`
    );

    const [countRows] = await pool.query(
      `SELECT 
         COUNT(*) as totalCount,
         SUM(CASE WHEN (s.is_resolved = 0 OR s.is_resolved IS NULL) AND (u.status IS NULL OR u.status <> 'Terminated') THEN 1 ELSE 0 END) as activeCount
       FROM security_alerts s
       LEFT JOIN users u ON s.user_id = u.id`
    );

    const totalCount = Number(countRows[0]?.totalCount || 0);
    const activeCount = Number(countRows[0]?.activeCount || 0);
    // Badge / bell number: open alerts this viewer hasn't seen yet (see POST /alerts/seen)
    const unseenCount = await countUnseenAlerts(req.user.id).catch(() => activeCount);

    res.json({
      alerts: rows,
      totalCount,
      activeCount,
      unseenCount
    });
  } catch (err) {
    console.error('Error fetching alerts:', err);
    res.status(500).json({ error: 'Error fetching alerts.' });
  }
});

// ----------------------------------------------------------------
// 1b. POST /api/security/alerts/seen
// The viewer opened the security log: clears their badge and bell count until an alert changes.
// Per viewer, so one admin looking doesn't hide alerts from HR.
// ----------------------------------------------------------------
router.post('/alerts/seen', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    await markAlertsSeen(req.user.id);
    try { emitToUser(req.user.id, 'security:alerts_seen', {}); } catch { /* other tabs refresh on next poll */ }
    res.json({ success: true });
  } catch (err) {
    console.error('Mark alerts seen error:', err);
    res.status(500).json({ error: 'Could not update security alerts.' });
  }
});

// ----------------------------------------------------------------
// 2. GET /api/security/locked-users
// ----------------------------------------------------------------
router.get('/locked-users', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.role, u.employee_id, 
              u.bound_ip, u.bound_device_fingerprint, u.override_code, u.override_code_expires_at,
              (SELECT reason FROM security_alerts WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1) as last_violation,
              (SELECT event_type FROM security_alerts WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1) as violation_type
       FROM users u
       WHERE u.status = 'Locked'`
    );

    res.json({ lockedUsers: rows });
  } catch (err) {
    console.error('Error fetching locked users:', err);
    res.status(500).json({ error: 'Error fetching locked users.' });
  }
});

// ----------------------------------------------------------------
// 3. GET /api/security/rebinding-requests
// List all pending and historical device rebinding requests
// ----------------------------------------------------------------
router.get('/rebinding-requests', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT r.*, 
              u.full_name as employee_name, u.employee_id, u.role as employee_role, u.email as employee_email,
              u_act.full_name as action_by_name
       FROM device_rebinding_requests r
       JOIN users u ON r.user_id = u.id
       LEFT JOIN users u_act ON r.action_by = u_act.id
       ORDER BY r.created_at DESC`
    );

    res.json({ rebindingRequests: rows });
  } catch (err) {
    console.error('Error fetching rebinding requests:', err);
    res.status(500).json({ error: 'Error fetching rebinding requests.' });
  }
});

// ----------------------------------------------------------------
// 4. POST /api/security/rebinding/:id/approve
// Approve device rebinding (Separate action: preserves the auto-generated code, no new code generated)
// ----------------------------------------------------------------
router.post('/rebinding/:id/approve', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const reqId = req.params.id;

  try {
    const [reqRows] = await pool.query(
      `SELECT r.*, u.full_name, u.email, u.employee_id, u.role
       FROM device_rebinding_requests r
       JOIN users u ON r.user_id = u.id
       WHERE r.id = ?`,
      [reqId]
    );

    if (reqRows.length === 0) {
      return res.status(404).json({ error: 'Device rebinding request not found.' });
    }

    const rebindReq = reqRows[0];

    // Only a pending request can be approved, and never by the requester themselves
    if (String(rebindReq.user_id) === String(req.user.id)) {
      return res.status(403).json({ error: 'You cannot approve your own device rebinding request.' });
    }
    if (rebindReq.status !== 'Pending') {
      return res.status(409).json({ error: `This request is already ${String(rebindReq.status || 'closed').toLowerCase()}.` });
    }

    // Preserve the single-use code already generated upon request creation (NEVER generate a new code on approve)
    let overrideCode = rebindReq.override_code;
    let expiresAt = rebindReq.code_expires_at;

    // Fallback only if request was created prior to auto-generation migration
    if (!overrideCode) {
      overrideCode = crypto.randomInt(1000, 10000).toString();
      expiresAt = new Date(Date.now() + 30 * 60 * 1000);
      await pool.query(
        `UPDATE device_rebinding_requests 
         SET override_code = ?, code_expires_at = ? 
         WHERE id = ?`,
        [overrideCode, expiresAt, reqId]
      );
    }

    // Update request status to Approved (atomic: a concurrent approve/reject/supersede wins once)
    const [approveResult] = await pool.query(
      `UPDATE device_rebinding_requests 
       SET status = 'Approved', 
           action_by = ?, 
           decision_at = NOW() 
       WHERE id = ? AND status = 'Pending'`,
      [req.user.id, reqId]
    );
    if (approveResult.affectedRows === 0) {
      return res.status(409).json({ error: 'This request is no longer pending.' });
    }
    // The admin has dealt with this user's device issue: close their open alerts so the Security badge clears
    await pool.query(
      `UPDATE security_alerts SET is_resolved = 1, resolved_by = ?, resolved_at = NOW()
       WHERE user_id = ? AND (is_resolved = 0 OR is_resolved IS NULL) AND event_type IN ('NEW_DEVICE_BINDING_REQUEST', 'DEVICE_MISMATCH')`,
      [req.user.id, rebindReq.user_id]
    );
    await logAdminAction(req, 'device_rebinding.approve', 'user', rebindReq.user_id, {
      requestId: reqId, name: rebindReq.full_name, employeeId: rebindReq.employee_id, role: rebindReq.role
    });

    // Synchronize active code on user record
    await pool.query(
      `UPDATE users 
       SET override_code = ?, 
           override_code_expires_at = ? 
       WHERE id = ?`,
      [overrideCode, expiresAt || new Date(Date.now() + 30 * 60 * 1000), rebindReq.user_id]
    );

    try {
      emitToRoles(['Admin', 'HR'], 'security:alerts_updated', { requestId: reqId, status: 'Approved' });
      emitToUser(rebindReq.user_id, 'security:rebinding_decision', { status: 'Approved', requestId: reqId });
      notifyUsers([rebindReq.user_id], { title: 'New Device Approved', body: 'Your new device has been approved. You can sign in on it now.', url: '/', tag: `rebind-ok-${reqId}`, type: 'success' });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Rebinding approve emission error:', wsErr.message);
    }

    res.json({
      success: true,
      message: 'Device rebinding approved. Employee can now finalize with their Telegram override code and Face ID.',
      requestId: reqId
    });

  } catch (err) {
    console.error('Approve rebinding error:', err);
    res.status(500).json({ error: 'Error approving rebinding request.' });
  }
});

// ----------------------------------------------------------------
// 5. POST /api/security/rebinding/:id/reject
// ----------------------------------------------------------------
router.post('/rebinding/:id/reject', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const reqId = req.params.id;

  try {
    const [reqRows] = await pool.query(
      `SELECT * FROM device_rebinding_requests WHERE id = ?`,
      [reqId]
    );

    if (reqRows.length > 0) {
      const rebindReq = reqRows[0];
      // Invalidate override code on user record if it matches this request
      await pool.query(
        `UPDATE users 
         SET override_code = NULL, override_code_expires_at = NULL 
         WHERE id = ? AND override_code = ?`,
        [rebindReq.user_id, rebindReq.override_code]
      );
    }

    await pool.query(
      `UPDATE device_rebinding_requests 
       SET status = 'Rejected', 
           override_code = NULL, 
           action_by = ?, 
           decision_at = NOW() 
       WHERE id = ?`,
      [req.user.id, reqId]
    );
    if (reqRows.length > 0) {
      // A rejected request is a decision: its alert must not keep the Security badge lit
      await pool.query(
        `UPDATE security_alerts SET is_resolved = 1, resolved_by = ?, resolved_at = NOW()
         WHERE user_id = ? AND (is_resolved = 0 OR is_resolved IS NULL) AND event_type IN ('NEW_DEVICE_BINDING_REQUEST', 'DEVICE_MISMATCH')`,
        [req.user.id, reqRows[0].user_id]
      );
      await logAdminAction(req, 'device_rebinding.reject', 'user', reqRows[0].user_id, { requestId: reqId, previousStatus: reqRows[0].status });
    }

    try {
      emitToRoles(['Admin', 'HR'], 'security:alerts_updated', { requestId: reqId, status: 'Rejected' });
      if (reqRows.length > 0) {
        emitToUser(reqRows[0].user_id, 'security:rebinding_decision', { status: 'Rejected', requestId: reqId });
        notifyUsers([reqRows[0].user_id], { title: 'Device Change Rejected', body: 'Your request to use a new device was rejected. Contact HR if this is unexpected.', url: '/', tag: `rebind-no-${reqId}`, type: 'error' });
      }
    } catch (wsErr) {
      console.error('[WEBSOCKET] Rebinding reject emission error:', wsErr.message);
    }

    res.json({
      success: true,
      message: 'Device rebinding request rejected.'
    });
  } catch (err) {
    console.error('Reject rebinding error:', err);
    res.status(500).json({ error: 'Error rejecting rebinding request.' });
  }
});

// ----------------------------------------------------------------
// 6. POST /api/security/resolve/:id
// ----------------------------------------------------------------
router.post('/resolve/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const alertId = req.params.id;

  try {
    await pool.query(
      `UPDATE security_alerts 
       SET is_resolved = 1, resolved_by = ?, resolved_at = NOW() 
       WHERE id = ?`,
      [req.user.id, alertId]
    );

    try {
      emitToRoles(['Admin', 'HR'], 'security:alerts_updated', { alertId: Number(alertId) });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Security resolve emission error:', wsErr.message);
    }

    res.json({ message: 'Security alert marked as resolved' });
  } catch (err) {
    console.error('Resolve alert error:', err);
    res.status(500).json({ error: 'Error resolving alert.' });
  }
});

// =========================================================================
// TELEGRAM BOT OVERVIEW (Admin only): config status, features, override codes, delivery log
// Codes unlock accounts, so this is restricted to Admin and never cached.
// =========================================================================
router.get('/telegram', authenticateToken, requireRoles(['Admin']), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const cfg = getTelegramConfig();
    const verify = cfg.token ? await verifyTelegramService() : { configured: false };
    const [activeCodes] = await pool.query(
      `SELECT id, full_name, employee_id, role, override_code, override_code_expires_at
       FROM users WHERE override_code IS NOT NULL AND (override_code_expires_at IS NULL OR override_code_expires_at > NOW())
       ORDER BY override_code_expires_at DESC`);
    const [codeHistory] = await pool.query(
      `SELECT l.id, l.generated_code, l.reason, l.created_at, u.full_name, u.employee_id, u.role
       FROM lockout_logs l JOIN users u ON u.id = l.user_id
       ORDER BY l.created_at DESC, l.id DESC LIMIT 300`);
    const deliveries = await getTelegramLog(300);
    res.json({
      config: {
        configured: cfg.isConfigured, tokenSet: Boolean(cfg.token), chatCount: cfg.chatIds.length,
        verified: Boolean(verify.verified), botUsername: verify.botUsername || null, error: verify.error || verify.reason || null
      },
      features: TELEGRAM_FEATURES,
      activeCodes, codeHistory, deliveries
    });
  } catch (err) {
    console.error('Telegram overview error:', err.message);
    res.status(500).json({ error: 'Failed to load Telegram overview.' });
  }
});

router.post('/telegram/test', authenticateToken, requireRoles(['Admin']), async (req, res) => {
  try {
    const out = await sendTelegramTestMessage(req.user.full_name || 'Admin');
    if (!out.success) return res.status(400).json({ error: out.reason === 'Configuration missing' ? 'Telegram isn’t configured: set TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_CHAT_IDS in server/.env.' : `Telegram rejected the message: ${out.error || 'unknown error'}` });
    res.json({ message: `Test message delivered to ${out.delivered} of ${out.total} chat${out.total === 1 ? '' : 's'}.` });
  } catch (err) {
    console.error('Telegram test error:', err.message);
    res.status(500).json({ error: 'Failed to send test message.' });
  }
});

export default router;
