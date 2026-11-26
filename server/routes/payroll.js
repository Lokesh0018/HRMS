import express from 'express';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { sendPayslipGeneratedEmail } from '../services/emailService.js';
import { emitToUser, emitToRoles } from '../services/websocketService.js';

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
             u.bank_account_no, u.ifsc_code, u.bank_branch,
             s.basic_pay, s.hra, s.pf, s.other_allowances, s.custom_components, s.gross_salary
      FROM users u
      LEFT JOIN salary_structure s ON u.id = s.user_id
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
        [month]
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
  const { userId, basicPay, hra, pf, otherAllowances, customComponents } = req.body;

  if (!userId) {
    return res.status(400).json({ error: 'User ID is required' });
  }

  try {
    // Check target user role permissions
    const [targetUsers] = await pool.query('SELECT id, role, full_name FROM users WHERE id = ?', [userId]);
    if (targetUsers.length === 0) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    const targetRole = targetUsers[0].role;
    if (targetRole === 'Intern') {
      return res.status(400).json({ error: 'Interns do not have a salary structure.' });
    }

    if (req.user.role === 'HR' && (targetRole === 'Admin' || targetUsers[0].id === req.user.id)) {
      return res.status(403).json({ error: 'HR managers cannot configure salary structure for Admin or self.' });
    }

    const basic = parseInt(basicPay) || 0;
    const h = parseInt(hra) || 0;
    const p = parseInt(pf) || 0;
    const o = parseInt(otherAllowances) || 0;
    const customList = Array.isArray(customComponents) ? customComponents : [];

    // Sum custom allowances
    let customAllowancesTotal = 0;
    customList.forEach(item => {
      if (item.type === 'allowance') {
        customAllowancesTotal += parseInt(item.amount) || 0;
      }
    });

    const gross = basic + h + o + customAllowancesTotal;
    const customJson = JSON.stringify(customList);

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
  const { userId, monthYear, month, workingDays, presentDays } = req.body;
  const targetMonthYear = monthYear || month;

  if (!userId || !targetMonthYear) {
    return res.status(400).json({ error: 'User ID and Month (YYYY-MM) are required' });
  }

  try {
    // 1. Verify target user
    const [targetUsers] = await pool.query('SELECT id, full_name, email, role, designation, employee_id FROM users WHERE id = ?', [userId]);
    if (targetUsers.length === 0) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    const targetUser = targetUsers[0];

    // Role enforcement
    if (targetUser.role === 'Intern') {
      return res.status(400).json({ error: 'Cannot generate payslip for Interns (Evaluation only).' });
    }

    if (req.user.role === 'HR' && (targetUser.role === 'Admin' || targetUser.id === req.user.id)) {
      return res.status(403).json({ error: 'HR Operations is not authorized to generate payslips for Admin or self.' });
    }

    // 2. Fetch salary structure
    const [structRows] = await pool.query('SELECT * FROM salary_structure WHERE user_id = ?', [userId]);
    if (structRows.length === 0 || (!structRows[0].basic_pay && !structRows[0].gross_salary)) {
      return res.status(400).json({ 
        error: `No configured salary structure found for ${targetUser.full_name}. Please configure Basic Pay & Allowances first.` 
      });
    }

    const structure = structRows[0];

    let customList = [];
    try {
      customList = typeof structure.custom_components === 'string' 
        ? JSON.parse(structure.custom_components) 
        : (structure.custom_components || []);
    } catch {
      customList = [];
    }

    const wDays = parseInt(workingDays) || 30;
    const pDays = parseInt(presentDays) !== undefined ? parseInt(presentDays) : wDays;

    const attendanceRatio = Math.min(1, Math.max(0, pDays / wDays));
    const calculatedBasic = Math.round(structure.basic_pay * attendanceRatio);
    const calculatedHra = Math.round(structure.hra * attendanceRatio);
    const calculatedOther = Math.round(structure.other_allowances * attendanceRatio);

    let customAllowances = 0;
    let customDeductions = 0;
    const calculatedCustom = customList.map(c => {
      const amt = parseInt(c.amount) || 0;
      if (c.type === 'allowance') {
        const prorated = Math.round(amt * attendanceRatio);
        customAllowances += prorated;
        return { ...c, amount: prorated };
      } else {
        customDeductions += amt;
        return { ...c, amount: amt };
      }
    });

    const grossSalary = calculatedBasic + calculatedHra + calculatedOther + customAllowances;
    const totalDeductions = structure.pf + customDeductions;
    const netSalary = Math.max(0, grossSalary - totalDeductions);

    await pool.query(
      `INSERT INTO monthly_payslips 
       (user_id, month_year, basic_pay, hra, pf, other_allowances, custom_breakdown, gross_salary, total_deductions, net_salary, working_days, present_days, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Generated')
       ON DUPLICATE KEY UPDATE
         basic_pay = VALUES(basic_pay),
         hra = VALUES(hra),
         pf = VALUES(pf),
         other_allowances = VALUES(other_allowances),
         custom_breakdown = VALUES(custom_breakdown),
         gross_salary = VALUES(gross_salary),
         total_deductions = VALUES(total_deductions),
         net_salary = VALUES(net_salary),
         working_days = VALUES(working_days),
         present_days = VALUES(present_days),
         status = 'Generated'`,
      [
        userId, targetMonthYear, calculatedBasic, calculatedHra, structure.pf,
        calculatedOther, JSON.stringify(calculatedCustom), grossSalary, totalDeductions, netSalary, wDays, pDays
      ]
    );

    // Fetch employee email to trigger payslip notification
    if (targetUser.email) {
      sendPayslipGeneratedEmail({
        toEmail: targetUser.email,
        employeeName: targetUser.full_name,
        monthYear: targetMonthYear,
        netSalary,
        grossSalary,
        deductions: totalDeductions
      }).catch(err => console.error('Payslip generated email error:', err));
    }

    try {
      emitToUser(userId, 'payslip:created', {
        userId,
        monthYear: targetMonthYear,
        netSalary,
        grossSalary,
        employeeName: targetUser.full_name
      });
      emitToRoles(['Admin', 'HR', 'Accountant'], 'payslip:created', {
        userId,
        monthYear: targetMonthYear,
        netSalary,
        grossSalary,
        employeeName: targetUser.full_name
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Payslip generation emission error:', wsErr.message);
    }

    res.json({
      message: `Payslip generated for ${targetUser.full_name} (${targetMonthYear})! Net Salary: ₹${netSalary.toLocaleString()} (Email notification dispatched)`,
      netSalary
    });

  } catch (err) {
    console.error('Generate payslip error:', err);
    res.status(500).json({ error: 'Failed to generate payslip.' });
  }
});

// ----------------------------------------------------------------
// 4. GET /api/payroll/my-payslip
// ----------------------------------------------------------------
router.get('/my-payslip', authenticateToken, async (req, res) => {
  if (req.user.role === 'Intern') {
    return res.status(403).json({ error: 'Access Denied: Interns do not have access to the Payroll section.' });
  }

  const { month } = req.query;
  const monthYear = month || new Date().toISOString().slice(0, 7);

  try {
    const [rows] = await pool.query(
      `SELECT p.*, u.full_name, u.employee_id, u.role, u.designation, 
              u.bank_account_no, u.ifsc_code, u.bank_branch
       FROM monthly_payslips p
       JOIN users u ON p.user_id = u.id
       WHERE p.user_id = ? AND p.month_year = ?`,
      [req.user.id, monthYear]
    );

    res.json({ payslip: rows[0] || null });
  } catch (err) {
    console.error('Error fetching payslip:', err);
    res.status(500).json({ error: 'Failed to fetch payslip.' });
  }
});

export default router;
