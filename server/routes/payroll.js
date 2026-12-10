import express from 'express';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { sendPayslipGeneratedEmail } from '../services/emailService.js';
import { emitToUser, emitToRoles } from '../services/websocketService.js';
import { logAdminAction } from '../services/auditLogService.js';
import { notifyUsers } from '../services/pushService.js';
import {
  isValidMonth, getPolicy, updatePolicy, getRun, generatePayroll, updateItem,
  transitionRun, getAudit, buildWorkbook, ensurePayrollSchema, monthProgress, previousMonthGap, laterGeneratedMonths
} from '../services/payrollService.js';

const router = express.Router();

// ----------------------------------------------------------------
// ----------------------------------------------------------------
// 1. GET /api/payroll/employees
// Admin: gets all employees (Staff, HR, Accountant, Intern)
// HR: gets all employees EXCEPT herself
// Accountant: gets all employees (Staff, HR, Accountant, Intern) - Read Only
// ----------------------------------------------------------------
router.get('/employees', authenticateToken, requireRoles(['Admin', 'HR', 'Accountant']), async (req, res) => {
  const { month } = req.query; // YYYY-MM
  const currentUserRole = req.user.role;
  const currentUserId = req.user.id;

  try {
    let query = `
      SELECT u.id, u.username, u.email, u.full_name, u.role, u.designation, u.employee_id,
             bd.bank_account_no, bd.ifsc_code, bd.bank_branch,
             s.basic_pay, s.hra, s.pf, s.other_allowances, s.custom_components, s.gross_salary
      FROM users u
      LEFT JOIN salary_structure s ON u.id = s.user_id
      LEFT JOIN user_bank_details bd ON bd.user_id = u.id
      WHERE u.role IN ('Staff', 'HR', 'Accountant', 'Intern') AND u.status != 'Terminated'
    `;
    const params = [];

    // HR can see payroll for all employees EXCEPT herself
    if (currentUserRole === 'HR') {
      query += ` AND u.id != ?`;
      params.push(currentUserId);
    }

    query += ` ORDER BY u.role DESC, u.full_name ASC`;

    const [employees] = await pool.query(query, params);

    let payslipsMap = {};
    if (month) {
      const [payslips] = await pool.query(
        'SELECT * FROM monthly_payslips WHERE month_year = ?',
        [String(month)]
      );
      payslips.forEach(p => {
        payslipsMap[p.user_id] = p;
      });
    }

    const result = employees.map(emp => {
      let custom = [];
      try {
        custom = typeof emp.custom_components === 'string' 
          ? JSON.parse(emp.custom_components) 
          : (emp.custom_components || []);
      } catch {
        custom = [];
      }

      return {
        ...emp,
        salary_structure: {
          basic_pay: emp.basic_pay || 0,
          hra: emp.hra || 0,
          pf: emp.pf || 0,
          other_allowances: emp.other_allowances || 0,
          custom_components: custom,
          gross_salary: emp.gross_salary || 0
        },
        payslip: payslipsMap[emp.id] || null
      };
    });

    res.json({ employees: result });
  } catch (err) {
    console.error('Error fetching payroll list:', err);
    res.status(500).json({ error: 'Failed to fetch payroll list.' });
  }
});

// ----------------------------------------------------------------
// 2. POST /api/payroll/structure
// Admin/HR: Update salary structure with dynamic custom components (Accountant prohibited)
// ----------------------------------------------------------------
router.post('/structure', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { basicPay, hra, pf, otherAllowances, customComponents } = req.body;
  // Plain string only: an array/object would be expanded by the SQL driver and slip past the self/Admin checks
  const userId = typeof req.body?.userId === 'string' || typeof req.body?.userId === 'number' ? String(req.body.userId) : '';

  if (!userId) {
    return res.status(400).json({ error: 'User ID is required' });
  }

  try {
    // Check target user role permissions
    const [targetUsers] = await pool.query('SELECT id, role, full_name FROM users WHERE id = ?', [userId]);
    if (targetUsers.length === 0) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    // Interns are included in payroll (stipend), so they get a salary structure like everyone else
    const targetRole = targetUsers[0].role;

    if (req.user.role === 'HR' && (targetRole === 'Admin' || targetUsers[0].id === req.user.id)) {
      return res.status(403).json({ error: 'HR managers cannot configure salary structure for Admin or self.' });
    }

    // Money keeps paise: parse as float and round to 2 decimals (DECIMAL(12,2) columns)
    const money = (v) => {
      const n = parseFloat(v);
      return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
    };
    const basic = money(basicPay);
    const h = money(hra);
    const p = money(pf);
    const o = money(otherAllowances);
    const customList = Array.isArray(customComponents) ? customComponents : [];
    const amounts = [basicPay, hra, pf, otherAllowances, ...customList.map((item) => item?.amount)];
    if (customList.some((item) => !item || typeof item !== 'object') || amounts.some((v) => money(v) < 0)) {
      return res.status(400).json({ error: 'Salary amounts must be 0 or more.' });
    }

    // Sum custom allowances
    let customAllowancesTotal = 0;
    customList.forEach(item => {
      if (item.type === 'allowance') {
        customAllowancesTotal += money(item.amount);
      }
    });

    const gross = Math.round((basic + h + o + customAllowancesTotal) * 100) / 100;
    const customJson = JSON.stringify(customList);

    const [prevSal] = await pool.query('SELECT basic_pay, hra, pf, other_allowances, custom_components, gross_salary FROM salary_structure WHERE user_id = ?', [userId]);
    await pool.query(
      `INSERT INTO salary_structure (user_id, basic_pay, hra, pf, other_allowances, custom_components, gross_salary)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE 
         basic_pay = VALUES(basic_pay), 
         hra = VALUES(hra), 
         pf = VALUES(pf), 
         other_allowances = VALUES(other_allowances), 
         custom_components = VALUES(custom_components),
         gross_salary = VALUES(gross_salary)`,
      [userId, basic, h, p, o, customJson, gross]
    );
    await logAdminAction(req, 'salary.structure_update', 'user', userId, {
      name: targetUsers[0].full_name,
      from: prevSal[0] || null,
      to: { basic_pay: basic, hra: h, pf: p, other_allowances: o, custom_components: customList, gross_salary: gross }
    });

    try {
      emitToRoles(['Admin', 'HR', 'Accountant'], 'employee:updated', { userId });
      emitToUser(userId, 'profile:updated', { userId });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Salary structure emission error:', wsErr.message);
    }

    res.json({ message: 'Salary structure updated successfully', grossSalary: gross });
  } catch (err) {
    console.error('Error updating salary structure:', err);
    res.status(500).json({ error: 'Failed to update salary structure.' });
  }
});

// ----------------------------------------------------------------
// 3. POST /api/payroll/generate-payslip
// Admin/HR: Generate monthly payslip (Accountant prohibited - Read Only)
// ----------------------------------------------------------------
router.post('/generate-payslip', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  // Legacy endpoint, now backed by the monthly payroll engine: working/present days are calculated
  // from attendance, leave and holidays (any workingDays/presentDays sent by the client are ignored).
  // Payslips are published to employees (with email) when the month is finalized.
  const { monthYear, month } = req.body;
  const userId = typeof req.body?.userId === 'string' || typeof req.body?.userId === 'number' ? String(req.body.userId) : '';
  const targetMonth = monthYear || month;
  if (!userId || !isValidMonth(targetMonth)) return res.status(400).json({ error: 'User ID and Month (YYYY-MM) are required' });
  if (isFutureMonth(targetMonth)) return res.status(400).json({ error: 'Payroll can’t be generated for a future month.' });
  if (await partialMonthGuard(req, res, targetMonth)) return;
  const gapLegacy = await previousMonthGap(targetMonth);
  if (gapLegacy) return res.status(409).json({ error: `Generate payroll for ${gapLegacy} first — months must be processed in order.`, previousMonth: gapLegacy });
  if (req.user.role === 'HR' && userId === req.user.id) return res.status(403).json({ error: 'HR can’t generate their own payroll.' });
  try {
    const [[target]] = await pool.query('SELECT role, full_name FROM users WHERE id = ?', [userId]);
    if (!target) return res.status(404).json({ error: 'Employee not found' });
    if (req.user.role === 'HR' && target.role === 'Admin') return res.status(403).json({ error: 'HR is not authorized to generate payroll for Admin.' });
    const out = await generatePayroll({ ym: targetMonth, actor: req.user, userIds: [userId] });
    if (out.error) return res.status(out.code || 400).json({ error: out.error });
    await logAdminAction(req, 'payroll.generate', 'payroll_run', targetMonth, { scope: 'selected', userIds: [userId], via: 'generate-payslip' });
    const data = await getRun(targetMonth);
    const item = data?.items.find((i) => i.user_id === userId) || null;
    notifyRun(targetMonth, { action: 'generated', userId });
    let emailed = await notifyPayslipsPublished(targetMonth, out.changed, out.published);
    for (const later of await laterGeneratedMonths(targetMonth)) {
      const o = await generatePayroll({ ym: later, actor: req.user, userIds: [userId] });
      if (o.ok) emailed += await notifyPayslipsPublished(later, o.changed, o.published);
    }
    res.json({
      message: `Payslip generated for ${target.full_name} (${targetMonth}). Net salary: ₹${Number(item?.net || 0).toLocaleString('en-IN')}. Published to their portal${emailed ? ' and emailed' : ' (unchanged, no new email)'}.`,
      run: data?.run || null, item, netSalary: item?.net ?? null
    });
  } catch (err) {
    console.error('[PAYROLL] generate-payslip failed:', err.code || err.message);
    res.status(500).json({ error: 'Failed to calculate payroll.' });
  }
});

// ----------------------------------------------------------------
// 4. GET /api/payroll/my-payslip
// ----------------------------------------------------------------
router.get('/my-payslip', authenticateToken, async (req, res) => {
  // Interns are included in payroll (policy decision), so they can view their own payslip too.
  // Only the caller's own payslip is ever returned (WHERE p.user_id = req.user.id).
  const { month } = req.query;
  const monthYear = month || new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7); // IST month

  try {
    const [rows] = await pool.query(
      `SELECT p.*, u.full_name, u.employee_id, u.role, u.designation, 
              bd.bank_account_no, bd.ifsc_code, bd.bank_branch
       FROM monthly_payslips p
       JOIN users u ON p.user_id = u.id
       LEFT JOIN user_bank_details bd ON bd.user_id = u.id
       WHERE p.user_id = ? AND p.month_year = ?`,
      [req.user.id, monthYear]
    );

    res.json({ payslip: rows[0] || null });
  } catch (err) {
    console.error('Error fetching payslip:', err);
    res.status(500).json({ error: 'Failed to fetch payslip.' });
  }
});

// =========================================================================
// ADVANCED MONTHLY PAYROLL (runs, adjustments, lifecycle, Excel)
// View: Admin / HR / Accountant. Generate & edit: Admin / HR. Approve, finalize,
// mark paid, reopen, policy: Admin only. All calculations happen server-side.
// =========================================================================
const VIEW = ['Admin', 'HR', 'Accountant'];
const EDIT = ['Admin', 'HR'];
ensurePayrollSchema().catch((e) => console.error('[PAYROLL] schema init failed:', e.message));

const monthGuard = (req, res, next) => (isValidMonth(req.params.month) ? next() : res.status(400).json({ error: 'Month must be YYYY-MM.' }));
const fail = (res, out) => res.status(out.code || 400).json({ error: out.error });
// Same rule as /employees: HR never sees (or exports) their own salary row
const visibleRun = (data, user) => {
  if (!data || user.role !== 'HR') return data;
  return { ...data, items: data.items.filter((i) => i.user_id !== user.id) };
};
const notifyRun = (month, extra = {}) => { try { emitToRoles(VIEW, 'payroll:updated', { month, ...extra }); } catch { /* realtime is best-effort */ } };
// Generating before the month ends sends payslips that will change; require an explicit confirmation
async function partialMonthGuard(req, res, month) {
  if (req.body?.confirmPartial === true) return false;
  const p = await monthProgress(month);
  if (!p.current || p.remainingWorkingDays <= 0) return false;
  res.status(409).json({
    partialMonth: true, remainingWorkingDays: p.remainingWorkingDays,
    error: `${month} isn’t over yet: ${p.remainingWorkingDays} working day${p.remainingWorkingDays === 1 ? '' : 's'} (including today) aren’t counted. Employees will get a payslip now that changes when you generate again after the month ends.`
  });
  return true;
}
// Future months have no attendance yet: generating would pay full salary for days not worked and email it
const isFutureMonth = (m) => m > new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
const asyncH = (fn) => (req, res) => fn(req, res).catch((err) => {
  if (err.code === 'PAYROLL_BUSY') return res.status(409).json({ error: err.message });
  if (err.code === 'LEAVE_SHORT') return res.status(409).json({ error: 'An employee’s leave balance changed while payroll was being calculated. Please generate again.' });
  console.error(`[PAYROLL] ${req.method} ${req.path} failed:`, err.code || err.message); // never logs salary data
  res.status(500).json({ error: 'Payroll operation failed.' });
});

router.get('/policy', authenticateToken, requireRoles(VIEW), asyncH(async (req, res) => res.json({ policy: await getPolicy() })));

router.put('/policy', authenticateToken, requireRoles(['Admin']), asyncH(async (req, res) => {
  const before = await getPolicy();
  const out = await updatePolicy(req.body || {}, req.user);
  if (out.error) return fail(res, out);
  await logAdminAction(req, 'payroll.policy_update', 'payroll_policy', 1, { from: before, to: out.policy });
  res.json({ message: 'Payroll policy saved. It applies the next time payroll is generated.', policy: out.policy });
}));

router.get('/runs/:month', authenticateToken, requireRoles(VIEW), monthGuard, asyncH(async (req, res) => {
  const data = visibleRun(await getRun(req.params.month), req.user);
  res.json(data || { run: null, items: [] });
}));

router.post('/runs/:month/generate', authenticateToken, requireRoles(EDIT), monthGuard, asyncH(async (req, res) => {
  const ids = Array.isArray(req.body?.userIds) && req.body.userIds.length ? req.body.userIds.map(String) : null;
  if (req.user.role === 'HR' && ids?.includes(req.user.id)) return res.status(403).json({ error: 'HR can’t generate their own payroll.' });
  if (isFutureMonth(req.params.month)) return res.status(400).json({ error: 'Payroll can’t be generated for a future month.' });
  if (await partialMonthGuard(req, res, req.params.month)) return;
  const gap = await previousMonthGap(req.params.month);
  if (gap) return res.status(409).json({ error: `Generate payroll for ${gap} first — months must be processed in order so leave and late carry-forward are correct.`, previousMonth: gap });
  const out = await generatePayroll({ ym: req.params.month, actor: req.user, userIds: ids, resetAdjustments: req.body?.resetAdjustments === true, useCurrentSalary: req.body?.useCurrentSalary === true, excludeUserId: req.user.role === 'HR' ? req.user.id : null });
  if (out.error) return fail(res, out);
  await logAdminAction(req, 'payroll.generate', 'payroll_run', req.params.month, {
    scope: ids ? 'selected' : 'all', userIds: ids, resetAdjustments: req.body?.resetAdjustments === true,
    count: out.count, preserved: out.preserved, confirmPartial: req.body?.confirmPartial === true, useCurrentSalary: req.body?.useCurrentSalary === true
  });
  notifyRun(req.params.month, { action: 'generated' });
  let emailed = await notifyPayslipsPublished(req.params.month, out.changed, out.published);
  // Later months already generated depend on this one (leave balance, late carry-forward): recalculate them in order
  const cascaded = [];
  for (const later of await laterGeneratedMonths(req.params.month)) {
    const o = await generatePayroll({ ym: later, actor: req.user, userIds: ids, excludeUserId: req.user.role === 'HR' ? req.user.id : null });
    if (o.ok) { cascaded.push(later); emailed += await notifyPayslipsPublished(later, o.changed, o.published); notifyRun(later, { action: 'generated' }); }
  }
  res.json({
    message: `Payroll generated for ${out.count} employee${out.count === 1 ? '' : 's'}${out.preserved ? ` (${out.preserved} with manual adjustments kept)` : ''}. Payslips published to the employee portal${emailed ? `; ${emailed} email${emailed === 1 ? '' : 's'} sent` : ' (no changes, so no new emails)'}.${cascaded.length ? ` Later months recalculated: ${cascaded.join(', ')}.` : ''}`,
    ...out, emailed, cascaded
  });
}));

router.put('/runs/:month/items/:userId', authenticateToken, requireRoles(EDIT), monthGuard, asyncH(async (req, res) => {
  if (req.user.role === 'HR' && req.params.userId === req.user.id) return res.status(403).json({ error: 'HR can’t edit their own payroll.' });
  const out = await updateItem({ ym: req.params.month, userId: req.params.userId, changes: req.body?.changes, reason: req.body?.reason, remarks: req.body?.remarks, actor: req.user });
  if (out.error) return fail(res, out);
  notifyRun(req.params.month, { action: 'edited', userId: req.params.userId });
  await notifyPayslipsPublished(req.params.month, [], [req.params.userId]);
  res.json({ message: 'Payroll updated. The employee’s payslip in their portal is updated too.', ...out });
}));

router.post('/runs/:month/status', authenticateToken, requireRoles(EDIT), monthGuard, asyncH(async (req, res) => {
  const action = String(req.body?.action || '');
  const out = await transitionRun({ ym: req.params.month, action, actor: req.user, reason: req.body?.reason });
  if (out.error) return fail(res, out);
  notifyRun(req.params.month, { action, status: out.status });
  if (['finalize', 'paid', 'reopen'].includes(action)) {
    const data = await getRun(req.params.month);
    await notifyPayslipsPublished(req.params.month, [], (data?.items || []).map((i) => i.user_id)); // payslips were emailed at generation
  }
  res.json({ message: `Payroll is now ${out.status}.`, ...out });
}));

router.get('/runs/:month/audit', authenticateToken, requireRoles(VIEW), monthGuard, asyncH(async (req, res) => {
  const audit = await getAudit(req.params.month, req.query.userId ? String(req.query.userId) : null);
  res.json({ audit: req.user.role === 'HR' ? audit.filter((a) => a.user_id !== req.user.id) : audit });
}));

// Generated payslips -> email + live notification to each employee (best-effort, never blocks).
// Only employees whose payslip is new or changed are emailed, so regenerating doesn't spam.
async function notifyPayslipsPublished(month, emailUserIds = [], refreshUserIds = []) {
  if (emailUserIds.length) {
    const label = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    notifyUsers(emailUserIds, { title: 'Payslip Ready', body: `Your payslip for ${label} is available.`, url: '/pay', tag: `payslip-${month}`, type: 'success' }); // no amounts in the push
  }
  for (const id of refreshUserIds) { try { emitToUser(id, 'payslip:updated', { userId: id, monthYear: month }); } catch { /* best-effort */ } }
  if (!emailUserIds.length) return 0;
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.full_name, i.net, i.gross, i.deductions
     FROM payroll_items i JOIN payroll_runs r ON r.id = i.run_id JOIN users u ON u.id = i.user_id
     WHERE r.month = ? AND u.id IN (?)`, [month, emailUserIds]);
  const label = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  let sent = 0;
  for (const r of rows) {
    try { emitToUser(r.id, 'payslip:created', { userId: r.id, monthYear: month }); } catch { /* realtime best-effort */ }
    if (!r.email) continue;
    try {
      const result = await sendPayslipGeneratedEmail({ toEmail: r.email, employeeName: r.full_name, monthYear: label });
      if (result?.success !== false) sent++;
      else console.error('[PAYROLL] payslip email not sent for one employee:', result?.error);
    } catch (err) {
      console.error('[PAYROLL] payslip email failed for one employee:', err.message);
    }
  }
  try { emitToRoles(VIEW, 'payslip:created', { monthYear: month, count: rows.length }); } catch { /* best-effort */ }
  return sent;
}

const sendWorkbook = async (res, wb, filename) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  await wb.xlsx.write(res);
  res.end();
};

router.get('/runs/:month/export', authenticateToken, requireRoles(VIEW), monthGuard, asyncH(async (req, res) => {
  const data = visibleRun(await getRun(req.params.month), req.user);
  if (!data || !data.items.length) return res.status(404).json({ error: 'Generate payroll for this month before exporting.' });
  await sendWorkbook(res, await buildWorkbook(data), `Payroll_${req.params.month}.xlsx`);
}));

router.get('/runs/:month/items/:userId/export', authenticateToken, requireRoles(VIEW), monthGuard, asyncH(async (req, res) => {
  const data = visibleRun(await getRun(req.params.month), req.user);
  const item = data?.items.find((i) => i.user_id === req.params.userId);
  if (!item) return res.status(404).json({ error: 'No payroll for this employee and month.' });
  const safe = String(item.employee.employee_id || 'employee').replace(/[^A-Za-z0-9_-]/g, '_');
  await sendWorkbook(res, await buildWorkbook({ run: data.run, items: [item] }), `Paysheet_${safe}_${req.params.month}.xlsx`);
}));

export default router;
