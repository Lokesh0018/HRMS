import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import {
  validatePhone,
  validateDesignation,
  validateFullName,
  validateDOB,
  validateBankAccountNo,
  validateIFSC,
  validateBranchName,
  validateTextLength
} from '../middleware/validation.js';
import { sendOnboardingEmail, sendAdminOnboardingNotificationEmail, getAdminHrNotificationRecipients } from '../services/emailService.js';
import { sendTelegramSecurityAlert } from '../services/telegramService.js';
import { emitToRoles, emitToUser } from '../services/websocketService.js';
import { logAdminAction, maskTail, isSystemAdministrator } from '../services/auditLogService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

import { processAndStoreSecureUpload, validateSecureUpload, removeStoredUploads } from '../services/fileSecurityService.js';

// Same allow-list for validation and storage of onboarding documents
const ONBOARDING_DOC_TYPES = ['pdf', 'doc', 'docx', 'jpg', 'png'];

// Today's birthdays — visible to EVERY signed-in user (employees + management),
// so the portal can greet the person and let everyone else wish them.
router.get('/birthdays-today', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, full_name, avatar_url, role
         FROM users
        WHERE status <> 'Terminated' AND dob IS NOT NULL
          AND DATE_FORMAT(dob, '%m-%d') = DATE_FORMAT(CURDATE(), '%m-%d')
        ORDER BY full_name`
    );
    const people = rows.map((r) => ({
      id: r.id, full_name: r.full_name, avatar_url: r.avatar_url || null, role: r.role,
      isMe: r.id === req.user.id,
    }));
    res.json({ people, isMyBirthday: people.some((p) => p.isMe) });
  } catch (err) {
    console.error('[BIRTHDAYS] today lookup failed:', err.message);
    res.json({ people: [], isMyBirthday: false });
  }
});

// Next free SHM_NNN number — a single continuous sequence across every employee,
// so IDs run SHM_001, SHM_002, ... regardless of role and never collide.
async function nextEmployeeId() {
  const [rows] = await pool.query(
    `SELECT MAX(CAST(SUBSTRING(employee_id, 5) AS UNSIGNED)) AS maxNo
     FROM users
     WHERE employee_id LIKE 'SHM\\_%' AND SUBSTRING(employee_id, 5) REGEXP '^[0-9]+$'`
  );
  const next = (Number(rows[0]?.maxNo) || 0) + 1;
  return `SHM_${String(next).padStart(3, '0')}`;
}

// Validate an admin-supplied custom employee ID (shape + uniqueness).
// Accepts letters, digits, hyphen and underscore, 2–32 chars. Returns { valid, value?, error? }.
async function validateCustomEmployeeId(raw, excludeUserId = null) {
  const v = String(raw == null ? '' : raw).trim().toUpperCase();
  if (!v) return { valid: false, error: 'Employee ID cannot be empty.' };
  if (!/^[A-Z0-9_-]{2,32}$/.test(v)) {
    return { valid: false, error: 'Employee ID may contain only letters, numbers, hyphen and underscore (2–32 characters).' };
  }
  const params = excludeUserId ? [v, excludeUserId] : [v];
  const [dupe] = await pool.query(
    `SELECT id FROM users WHERE UPPER(employee_id) = ?${excludeUserId ? ' AND id <> ?' : ''} LIMIT 1`,
    params
  );
  if (dupe.length) return { valid: false, error: `Employee ID "${v}" is already in use.` };
  return { valid: true, value: v };
}

// Multer memory storage configuration
const memoryStorage = multer.memoryStorage();
const upload = multer({
  storage: memoryStorage,
  limits: { fileSize: 10 * 1024 * 1024, files: 20 }
});

// ----------------------------------------------------------------
// 1. POST /api/employees/register
// Step 1: HR/Admin creates basic employee entry form
// ----------------------------------------------------------------
// Preview the next auto-generated Employee ID (so the Add form can show/prefill it)
router.get('/next-id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    res.json({ employeeId: await nextEmployeeId() });
  } catch (err) {
    console.error('[EMP] next-id failed:', err.message);
    res.status(500).json({ error: 'Could not generate the next Employee ID.' });
  }
});

router.post('/register', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const {
    username,
    email,
    fullName,
    phone,
    dob,
    joiningDate,
    role = 'Staff',
    designation,
    workMode = 'Onsite',
    basicPay,
    hra,
    pf,
    otherAllowances,
    employeeId: customEmployeeId
  } = req.body;

  const finalRole = ['Staff', 'Intern', 'HR', 'Admin', 'Accountant'].includes(role) ? role : 'Staff';
  // Same rule as PUT /:id — HR may not create (and so obtain) an Admin account
  if (finalRole === 'Admin' && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only Admins can assign the Admin role.' });
  }
  const finalWorkMode = ['Work From Home', 'Onsite'].includes(workMode) ? workMode : 'Onsite';

  // 1. Mandatory Fields Check
  if (!fullName || !String(fullName).trim()) {
    return res.status(400).json({ error: 'Full Legal Name is required.' });
  }
  if (!email || !String(email).trim()) {
    return res.status(400).json({ error: 'Corporate / Personal Email is required.' });
  }
  if (!phone || !String(phone).trim()) {
    return res.status(400).json({ error: 'Primary Contact Phone is required.' });
  }
  if (!designation || !String(designation).trim()) {
    return res.status(400).json({ error: 'Designation Title is required.' });
  }
  if (!dob || !String(dob).trim()) {
    return res.status(400).json({ error: 'Date of Birth is required.' });
  }
  if (!joiningDate || !String(joiningDate).trim()) {
    return res.status(400).json({ error: 'Date of Joining is required.' });
  }
  if (!role || !String(role).trim()) {
    return res.status(400).json({ error: 'Role Classification is required.' });
  }
  if (!workMode || !String(workMode).trim()) {
    return res.status(400).json({ error: 'Work Mode is required.' });
  }

  // 2. Strict Field Format Validations
  const nameCheck = validateFullName(fullName);
  if (!nameCheck.valid) {
    return res.status(400).json({ error: nameCheck.error });
  }

  const phoneCheck = validatePhone(phone);
  if (!phoneCheck.valid) {
    return res.status(400).json({ error: phoneCheck.error });
  }

  const desigCheck = validateDesignation(designation, 'Designation title');
  if (!desigCheck.valid) {
    return res.status(400).json({ error: desigCheck.error });
  }

  const dobCheck = validateDOB(dob, finalRole);
  if (!dobCheck.valid) {
    return res.status(400).json({ error: dobCheck.error });
  }

  // Derive username if not explicitly provided
  const finalUsername = (username && username.trim())
    ? username.trim()
    : email.trim().split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '_');

  try {
    // Check if user already exists with this email or username
    const [existing] = await pool.query(
      'SELECT id, username, email, status FROM users WHERE username = ? OR email = ?',
      [finalUsername, email.trim()]
    );

    if (existing.length > 0) {
      const match = existing[0];
      const matchField = match.email?.toLowerCase() === email.trim().toLowerCase() ? 'Email' : 'Username';
      return res.status(400).json({
        error: `${matchField} "${matchField === 'Email' ? email.trim() : finalUsername}" is already registered (Current Status: ${match.status}).`
      });
    }

    const userId = `usr_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    // Admin may supply a custom unique ID; otherwise auto-generate the next SHM_NNN.
    let empId;
    const wantsCustomId = customEmployeeId != null && String(customEmployeeId).trim() !== '';
    if (wantsCustomId) {
      if (req.user.role !== 'Admin') {
        return res.status(403).json({ error: 'Only Admins can set a custom Employee ID.' });
      }
      const idCheck = await validateCustomEmployeeId(customEmployeeId);
      if (!idCheck.valid) return res.status(400).json({ error: idCheck.error });
      empId = idCheck.value;
    } else {
      empId = await nextEmployeeId();
    }

    // Initial temporary placeholder password (finalized on onboarding)
    const initialTempPass = `Pass@${Math.floor(100000 + Math.random() * 900000)}`;
    const hashedPassword = await bcrypt.hash(initialTempPass, 10);

    // Sanitize dates
    const sanitizedDob = dob && String(dob).trim() ? String(dob).trim() : null;
    const sanitizedJoiningDate = joiningDate && String(joiningDate).trim() ? String(joiningDate).trim() : null;

    // Retry with the next number if a concurrent registration took the same employee ID
    for (let attempt = 0; ; attempt++) {
      try {
        await pool.query(
          `INSERT INTO users (
            id, username, email, password_hash, full_name, phone, 
            dob, joining_date, role, designation, work_mode, status, employee_id, 
            is_force_password_change, documents
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, 1, JSON_ARRAY())`,
          [
            userId,
            finalUsername,
            email.trim(),
            hashedPassword,
            fullName.trim(),
            phone && String(phone).trim() ? String(phone).trim() : null,
            sanitizedDob,
            sanitizedJoiningDate,
            finalRole,
            designation && String(designation).trim() ? String(designation).trim() : `${finalRole} Specialist`,
            finalWorkMode,
            empId
          ]
        );
        break;
      } catch (insErr) {
        const isEmpIdClash = insErr.code === 'ER_DUP_ENTRY' && /employee_id/i.test(insErr.message || '');
        if (!isEmpIdClash || attempt >= 4) throw insErr;
        // A custom ID that clashes is a real duplicate — don't silently renumber it.
        if (wantsCustomId) {
          return res.status(409).json({ error: `Employee ID "${empId}" is already in use.` });
        }
        empId = await nextEmployeeId();
      }
    }

    // Create initial salary structure
    const basic = parseInt(basicPay) || 0;
    const h = parseInt(hra) || 0;
    const p = parseInt(pf) || 0;
    const o = parseInt(otherAllowances) || 0;
    const gross = basic + h + o;

    await pool.query(
      `INSERT INTO salary_structure (user_id, basic_pay, hra, pf, other_allowances, gross_salary)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE basic_pay = VALUES(basic_pay), hra = VALUES(hra), pf = VALUES(pf), other_allowances = VALUES(other_allowances), gross_salary = VALUES(gross_salary)`,
      [userId, basic, h, p, o, gross]
    );

    notifyRoles(['Admin', 'HR'], { title: 'New Employee Registered', body: `${firstName(fullName)} was added and is pending onboarding.`, url: '/admin/onboard-employee', tag: `emp-new-${userId}`, type: 'info' }, { excludeUserId: req.user.id });

    res.status(201).json({
      message: `Employee ${fullName.trim()} added successfully with status Pending!`,
      userId,
      employeeId: empId,
      username: finalUsername,
      status: 'Pending'
    });

  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ error: 'Error registering employee.' });
  }
});

// ----------------------------------------------------------------
// 2. POST /api/employees/onboard/:id
// Step 2: Multi-document upload with custom naming & SMTP credentials dispatch
// ----------------------------------------------------------------
router.post(
  '/onboard/:id',
  authenticateToken,
  requireRoles(['Admin', 'HR']),
  upload.array('documents', 20),
  async (req, res) => {
    const userId = req.params.id;
    let { docNames } = req.body;
    const storedUploads = [];

    // docNames can be a JSON string, array, or single string
    let parsedDocNames = [];
    if (docNames) {
      if (Array.isArray(docNames)) {
        parsedDocNames = docNames;
      } else {
        try {
          parsedDocNames = JSON.parse(docNames);
        } catch {
          parsedDocNames = [docNames];
        }
      }
    }

    try {
      const [users] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
      if (users.length === 0) {
        return res.status(404).json({ error: 'Employee not found' });
      }

      const user = users[0];

      // HR may not onboard (and receive credentials for) an Admin or HR account
      if ((user.role === 'Admin' || user.role === 'HR') && req.user.role !== 'Admin') {
        return res.status(403).json({ error: `Only Admins can onboard ${user.role} accounts.` });
      }
      // Onboarding resets the password and returns it to the caller: only allowed for accounts that
      // have not been activated yet (never an active or terminated employee's account)
      if (!['Pending', 'Registered'].includes(user.status)) {
        return res.status(409).json({ error: `${user.full_name} is already ${user.status}; only pending employees can be onboarded.` });
      }

      // Parse existing documents
      let currentDocs = [];
      if (user.documents) {
        try {
          currentDocs = typeof user.documents === 'string' ? JSON.parse(user.documents) : user.documents;
        } catch {
          currentDocs = [];
        }
      }

      // Validate EVERY file before storing any, so a bad file never leaves orphans on disk
      const uploadedFiles = req.files || [];
      for (let idx = 0; idx < uploadedFiles.length; idx++) {
        const file = uploadedFiles[idx];
        try {
          validateSecureUpload({ fileBuffer: file.buffer, originalFilename: file.originalname, allowedTypes: ONBOARDING_DOC_TYPES });
        } catch (vErr) {
          const label = (String(parsedDocNames[idx] || '').trim()) || file.originalname || `Document ${idx + 1}`;
          return res.status(400).json({ error: `${label}: ${vErr.message}` });
        }
      }

      // Process and securely encrypt new uploaded files with custom names
      const newDocs = [];
      for (let idx = 0; idx < uploadedFiles.length; idx++) {
        const file = uploadedFiles[idx];
        const customName = (String(parsedDocNames[idx] || '')).trim() || file.originalname || `Document ${idx + 1}`;
        let secureDoc;
        try {
          secureDoc = await processAndStoreSecureUpload({
            fileBuffer: file.buffer,
            originalFilename: file.originalname,
            declaredMime: file.mimetype,
            prefix: 'doc',
            allowedTypes: ONBOARDING_DOC_TYPES
          });
        } catch (storeErr) {
          await removeStoredUploads(storedUploads);
          throw storeErr;
        }
        storedUploads.push(secureDoc);
        newDocs.push({
          id: `doc_${Date.now()}_${idx}`,
          name: customName,
          filename: secureDoc.originalFilename,
          url: secureDoc.fileUrl,
          uploadedAt: new Date().toISOString()
        });
      }

      const updatedDocs = [...currentDocs, ...newDocs];

      // Generate a secure temporary password
      const tempPassword = `Pass@${Math.floor(100000 + Math.random() * 900000)}`;
      const hashedTempPassword = await bcrypt.hash(tempPassword, 10);

      // Update user in DB (remove the just-written files if this fails so none are orphaned)
      try {
        await pool.query(
          `UPDATE users 
           SET status = 'Active',
               password_hash = ?,
               documents = ?,
               is_force_password_change = 1
           WHERE id = ?`,
          [hashedTempPassword, JSON.stringify(updatedDocs), userId]
        );
      } catch (dbErr) {
        await removeStoredUploads(storedUploads);
        throw dbErr;
      }

      // 1. Trigger Existing Onboarding SMTP Email to Employee (Preserved exactly as-is)
      const portalLoginUrl = process.env.CLIENT_URL || 'http://localhost:5173';
      sendOnboardingEmail({
        toEmail: user.email,
        fullName: user.full_name,
        employeeId: user.employee_id || 'Staff',
        username: user.username,
        tempPassword,
        portalUrl: `${portalLoginUrl}/auth`
      }).catch(err => console.error('Onboarding SMTP error:', err));

      // 2. Trigger Admin/HR Onboarding Success Notification Email
      try {
        const adminEmails = await getAdminHrNotificationRecipients({
          roles: ['Admin', 'HR']
        });

        const now = new Date();
        const onboardedDate = now.toLocaleDateString('en-GB', {
          timeZone: 'Asia/Kolkata',
          day: 'numeric',
          month: 'long',
          year: 'numeric'
        });
        const onboardedTime = now.toLocaleTimeString('en-US', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        });

        sendAdminOnboardingNotificationEmail({
          recipientEmails: adminEmails,
          employeeName: user.full_name,
          employeeId: user.employee_id || null,
          role: user.role || 'Staff',
          onboardedDate,
          onboardedTime
        }).catch(err => console.error('Admin onboarding notification SMTP error:', err));
      } catch (adminMailErr) {
        console.error('Error dispatching admin onboarding notification:', adminMailErr.message);
      }

      notifyUsers([userId], { title: 'Account Verified', body: 'Your onboarding is complete and your HRMS account is active. Check your email for login details.', url: '/', tag: `emp-verified-${userId}`, type: 'success' });
      notifyRoles(['Admin', 'HR'], { title: 'Onboarding Completed', body: `${firstName(user.full_name)} has been onboarded and activated.`, url: '/admin/employees', tag: `emp-onboarded-${userId}`, type: 'success' }, { excludeUserId: req.user.id });

      // tempPassword is shown once in the onboarding UI (fallback if the email is delayed); only callers
      // allowed to onboard this role reach this point (HR is refused for Admin targets above)
      res.json({
        message: `Employee ${user.full_name} successfully onboarded with ${updatedDocs.length} custom documents! Login credentials dispatched to ${user.email}.`,
        userId,
        employeeId: user.employee_id,
        username: user.username,
        tempPassword,
        documents: updatedDocs,
        status: 'Active'
      });

    } catch (err) {
      console.error('Onboard error:', err);
      if (err.isUploadRejection) {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: 'Error onboarding employee.' });
    }
  }
);

// ----------------------------------------------------------------
// 3. GET /api/employees
// Lists employees with tab filtering: 'active' vs 'past'
// ----------------------------------------------------------------
router.get('/', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { tab = 'active', search = '', role = '' } = req.query;

  try {
    let query = `
      SELECT u.id, u.username, u.email, u.full_name, u.phone, u.dob, u.joining_date,
             u.role, u.designation, u.work_mode, u.status, u.termination_reason, u.terminated_at,
             u.employee_id, u.bound_ip, u.bound_device_fingerprint, u.bound_at,
             u.avatar_url, u.offer_letter_url, u.pan_doc_url, u.id_proof_url, u.documents,
             u.reward_points, u.created_at, u.onboarding_reminder_sent_at,
             u.current_address, u.permanent_address, bd.bank_account_no, bd.ifsc_code, bd.bank_branch,
             u.is_face_enrolled, u.face_enrolled_at,
             s.basic_pay, s.hra, s.pf, s.other_allowances, s.gross_salary
      FROM users u
      LEFT JOIN salary_structure s ON u.id = s.user_id
      LEFT JOIN user_bank_details bd ON bd.user_id = u.id
      WHERE 1=1
    `;
    const params = [];

    if (tab === 'past' || tab === 'terminated') {
      query += ` AND u.status = 'Terminated'`;
    } else {
      query += ` AND u.status != 'Terminated'`;
    }

    if (search) {
      query += ` AND (u.full_name LIKE ? OR u.email LIKE ? OR u.username LIKE ? OR u.employee_id LIKE ?)`;
      const searchPattern = `%${String(search)}%`;
      params.push(searchPattern, searchPattern, searchPattern, searchPattern);
    }

    if (role) {
      const roleStr = String(role);
      if (roleStr === 'Admin' && req.user.role !== 'Admin') {
        return res.status(403).json({ error: 'Only Admins can list Admin accounts.' });
      }
      query += ` AND u.role = ?`;
      params.push(roleStr);
    } else {
      query += ` AND u.role IN ('Staff', 'Intern', 'Accountant', 'HR')`;
    }

    // Optional server-side pagination (opt-in with ?page=; pickers that need everyone omit it)
    const paged = req.query.page !== undefined;
    const pageSize = Math.min(200, Math.max(1, parseInt(req.query.pageSize, 10) || 25));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    let pageMeta = null;
    if (paged) {
      const [[agg]] = await pool.query(
        `SELECT COUNT(*) AS total, COALESCE(SUM(x.bound_device_fingerprint IS NOT NULL AND x.bound_device_fingerprint <> ''), 0) AS bound,
                COALESCE(SUM(x.work_mode = 'Work From Home'), 0) AS wfh, COALESCE(SUM(x.status IN ('Pending','Registered')), 0) AS pending
         FROM (${query}) x`, params);
      pageMeta = { total: Number(agg.total), page, pageSize, boundCount: Number(agg.bound), wfhCount: Number(agg.wfh), pendingCount: Number(agg.pending) };
    }

    // Past employees: most recent termination first; active roster: newest record first
    query += (tab === 'past' || tab === 'terminated') ? ` ORDER BY u.terminated_at DESC, u.created_at DESC` : ` ORDER BY u.created_at DESC`;
    if (paged) { query += ' LIMIT ? OFFSET ?'; params.push(pageSize, (page - 1) * pageSize); }

    const [rows] = await pool.query(query, params);

    // Employee self-uploaded documents — only for the employees in this response (was: every document of every user)
    const [allSelfDocs] = rows.length
      ? await pool.query('SELECT id, user_id, file_name, file_url, file_size, file_type, uploaded_at FROM user_documents WHERE user_id IN (?)', [rows.map((r) => r.id)])
      : [[]];
    const selfDocsMap = {};
    allSelfDocs.forEach(d => {
      if (!selfDocsMap[d.user_id]) selfDocsMap[d.user_id] = [];
      selfDocsMap[d.user_id].push(d);
    });

    const enriched = rows.map(r => ({
      ...r,
      employee_uploaded_docs: selfDocsMap[r.id] || []
    }));

    // Fetch independent total counts for active and past/terminated personnel
    const [counts] = await pool.query(`
      SELECT 
        SUM(CASE WHEN (status != 'Terminated' OR status IS NULL) AND role IN ('Staff', 'Intern', 'Accountant', 'HR') THEN 1 ELSE 0 END) as active_count,
        SUM(CASE WHEN status = 'Terminated' AND role IN ('Staff', 'Intern', 'Accountant', 'HR') THEN 1 ELSE 0 END) as past_count
      FROM users
    `);

    const actTotal = parseInt(counts[0]?.active_count || 0);
    const pstTotal = parseInt(counts[0]?.past_count || 0);

    res.json({
      employees: enriched,
      activeCount: actTotal,
      pastCount: pstTotal,
      active_count: actTotal,
      past_count: pstTotal,
      totalCount: actTotal + pstTotal,
      ...(pageMeta ? { pagination: pageMeta } : {})
    });

  } catch (err) {
    console.error('Fetch employees error:', err);
    res.status(500).json({ error: 'Error fetching employees.' });
  }
});

// ----------------------------------------------------------------
// 4. POST /api/employees/terminate/:id
// Terminate active employee with mandatory reason
// ----------------------------------------------------------------
router.post('/terminate/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const userId = req.params.id;
  const { reason, terminationDate } = req.body;

  if (typeof reason !== 'string' || reason.trim().length < 5) {
    return res.status(400).json({ error: 'A specific termination reason (minimum 5 characters) is mandatory.' });
  }

  // Optional last working day (YYYY-MM-DD, IST). Past dates are allowed (backdated exit); future dates are not.
  const istToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  let endDate = null;
  if (terminationDate !== undefined && terminationDate !== null && terminationDate !== '') {
    const ok = typeof terminationDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(terminationDate)
      && !Number.isNaN(Date.parse(`${terminationDate}T00:00:00Z`))
      && new Date(`${terminationDate}T00:00:00Z`).toISOString().slice(0, 10) === terminationDate;
    if (!ok) return res.status(400).json({ error: 'Termination date must be a valid date (YYYY-MM-DD).' });
    if (terminationDate > istToday) return res.status(400).json({ error: 'The termination date can’t be in the future.' });
    endDate = terminationDate;
  }

  try {
    const [users] = await pool.query("SELECT role, full_name, status, employee_id, DATE_FORMAT(joining_date, '%Y-%m-%d') AS joining_ymd FROM users WHERE id = ?", [userId]);
    if (users.length === 0) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    // Prevent terminating Super Admin
    if (users[0].role === 'Admin' && req.user.role !== 'Admin') {
      return res.status(403).json({ error: 'Only Admins can modify Admin accounts' });
    }
    if (users[0].status === 'Terminated') {
      return res.status(409).json({ error: 'This employee is already terminated.' });
    }
    if (endDate && users[0].joining_ymd && endDate < users[0].joining_ymd) {
      return res.status(400).json({ error: `The termination date can’t be before the joining date (${users[0].joining_ymd}).` });
    }

    // Today (or no date) keeps the exact time; a backdated exit is stored at the end of that day
    const backdated = endDate && endDate < istToday;
    await pool.query(
      `UPDATE users 
       SET status = 'Terminated', 
           termination_reason = ?, 
           terminated_at = ${backdated ? '?' : 'NOW()'}, 
           active_session_token = NULL 
       WHERE id = ?`,
      backdated ? [reason.trim(), `${endDate} 23:59:59`, userId] : [reason.trim(), userId]
    );
    // A terminated account's open security alerts no longer need action
    await pool.query(
      `UPDATE security_alerts SET is_resolved = 1, resolved_by = ?, resolved_at = NOW() WHERE user_id = ? AND (is_resolved = 0 OR is_resolved IS NULL)`,
      [req.user.id, userId]
    ).catch(() => {});
    await logAdminAction(req, 'employee.terminate', 'user', userId, {
      name: users[0].full_name, employeeId: users[0].employee_id, role: users[0].role,
      previousStatus: users[0].status, reason: reason.trim(), terminationDate: endDate || istToday
    });

    // Kick the terminated user off any open screen right away and refresh Admin/HR views
    try {
      const notice = 'Your account has been terminated and your access has been revoked. Please contact HR for details.';
      emitToUser(userId, 'employee:terminated', { userId, message: notice });
      // SESSION_EXPIRED is handled globally by the client (signs out and shows `message` on the login page)
      emitToUser(userId, 'SESSION_EXPIRED', { userId, reason: 'ACCOUNT_TERMINATED', message: notice });
      emitToRoles(['Admin', 'HR'], 'employee:terminated', { userId });
      emitToRoles(['Admin', 'HR'], 'security:alerts_updated', { userId });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Termination emission error:', wsErr.message);
    }

    res.json({
      success: true,
      message: `Employee ${users[0].full_name} has been terminated${backdated ? ` effective ${endDate}` : ''} and access revoked.`,
      terminationDate: endDate || istToday
    });

  } catch (err) {
    console.error('Terminate error:', err);
    res.status(500).json({ error: 'Error terminating employee.' });
  }
});

// ----------------------------------------------------------------
// 5. POST /api/employees/generate-override/:id
// Generate 4-digit manual override code to unlock a locked user
// ----------------------------------------------------------------
router.post('/generate-override/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const userId = req.params.id;

  try {
    const [users] = await pool.query('SELECT full_name, email, employee_id, role, bound_device_fingerprint FROM users WHERE id = ?', [userId]);
    if (users.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (users[0].role === 'Admin' && req.user.role !== 'Admin') {
      return res.status(403).json({ error: 'Only Admins can modify Admin accounts' });
    }

    // Check if user currently has an active DEVICE_REBINDING request
    const [rebindRows] = await pool.query(
      `SELECT * FROM device_rebinding_requests 
       WHERE user_id = ? AND status IN ('Pending', 'Approved') 
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    // Generate random 4-digit code
    const code = crypto.randomInt(1000, 10000).toString();

    // If an active device rebinding request exists, synchronize the authoritative request record
    if (rebindRows.length > 0) {
      const activeReq = rebindRows[0];
      await pool.query(
        `UPDATE device_rebinding_requests 
         SET override_code = ?, 
             code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE),
             status = 'Approved',
             action_by = ?,
             decision_at = NOW()
         WHERE id = ?`,
        [code, req.user.id, activeReq.id]
      );
    }

    // Synchronize users.override_code and 30-minute expiry
    await pool.query(
      `UPDATE users 
       SET override_code = ?, 
           override_code_expires_at = DATE_ADD(NOW(), INTERVAL 30 MINUTE) 
       WHERE id = ?`,
      [code, userId]
    );

    // Save to lockout_logs (codes issued by the System Administrator are not recorded)
    if (!isSystemAdministrator(req.user)) {
      await pool.query(
        `INSERT INTO lockout_logs (user_id, generated_code, reason) VALUES (?, ?, ?)`,
        [userId, code, `Manual Override Code issued by ${req.user.role} (${req.user.id})`]
      );
    }

    // Audit who issued an override (never the code itself)
    await logAdminAction(req, 'employee.override_issued', 'user', userId, {
      name: users[0].full_name, employeeId: users[0].employee_id, role: users[0].role,
      linkedRebindingRequestId: rebindRows[0]?.id || null
    });

    // Dispatch Telegram Alert with new code
    try {
      await sendTelegramSecurityAlert({
        employeeName: users[0].full_name,
        employeeEmail: users[0].email,
        employeeId: users[0].employee_id || 'Staff',
        employeeRole: users[0].role || 'Staff',
        eventType: 'ADMIN_MANUAL_OVERRIDE_GENERATION',
        reason: `Override code generated by Admin/HR (${req.user.role})`,
        overrideCode: code,
        clientIp: 'Admin Console',
        clientDevice: 'Admin Console'
      });
    } catch (tgErr) {
      console.warn('Telegram dispatch warning:', tgErr.message);
    }

    try {
      emitToRoles(['Admin', 'HR'], 'security:lockout_updated', { userId, status: 'Locked', overrideCode: code });
      emitToUser(userId, 'security:lockout_updated', { userId, status: 'Locked' });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Lockout override emission error:', wsErr.message);
    }

    res.json({
      success: true,
      overrideCode: code,
      expiresIn: '30 minutes',
      message: `4-Digit Override Code generated for ${users[0].full_name}: ${code} (Sent to Telegram)`
    });

  } catch (err) {
    console.error('Generate override error:', err);
    res.status(500).json({ error: 'Error generating override code.' });
  }
});

// ----------------------------------------------------------------
// 6. PUT /api/employees/:id
// Update employee details
// ----------------------------------------------------------------
router.put('/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const userId = req.params.id;
  const body = req.body || {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined;
  const str = (v) => (v === null ? '' : String(v).trim());

  // Partial update: only keys present in the body are touched.
  // camelCase body key -> users column
  const USER_FIELDS = {
    fullName: 'full_name',
    email: 'email',
    phone: 'phone',
    role: 'role',
    designation: 'designation',
    workMode: 'work_mode',
    dob: 'dob',
    joiningDate: 'joining_date',
    currentAddress: 'current_address',
    permanentAddress: 'permanent_address',
    employeeId: 'employee_id',
  };
  // Bank details live in user_bank_details (1:1), not in users
  const BANK_FIELDS = { bankAccountNo: 'bank_account_no', ifscCode: 'ifsc_code', bankBranch: 'bank_branch' };
  const bankSets = {};
  const SALARY_FIELDS = { basicPay: 'basic_pay', hra: 'hra', pf: 'pf', otherAllowances: 'other_allowances' };
  const ROLES = ['Staff', 'Intern', 'Accountant', 'HR', 'Admin'];
  const WORK_MODES = ['Onsite', 'Work From Home'];
  const fail = (status, error) => res.status(status).json({ error });

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [targetRows] = await connection.query('SELECT id, role, dob, email, full_name, employee_id, status FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (targetRows.length === 0) {
      await connection.rollback();
      return fail(404, 'Employee not found');
    }
    const target = targetRows[0];

    if (target.role === 'Admin' && req.user.role !== 'Admin') {
      await connection.rollback();
      return fail(403, 'Only Admins can modify Admin accounts');
    }
    // Same rule as POST /api/payroll/structure: HR never changes their own pay or role
    if (req.user.role === 'HR' && userId === req.user.id && (has('role') || Object.keys(SALARY_FIELDS).some(has))) {
      await connection.rollback();
      return fail(403, 'HR can’t change their own salary or role. Ask an Admin.');
    }
    // HR accounts (own or a fellow HR's): only an Admin may change the sign-in email (email + "forgot password"
    // = account takeover), role, salary or payout bank account. Own bank details go through the Profile page,
    // which asks for the current password.
    if (target.role === 'HR' && req.user.role !== 'Admin') {
      const guarded = ['role', 'email', ...Object.keys(SALARY_FIELDS), ...Object.keys(BANK_FIELDS)].filter(has);
      if (guarded.length) {
        await connection.rollback();
        return fail(403, 'Only an Admin can change the role, email, salary or bank details of an HR account.');
      }
    }
    const auditChanges = {}; // old -> new for sensitive fields (written to admin_audit_log after commit)

    // ---------- Validate & normalise every provided field ----------
    const sets = [];
    const values = [];
    const updatedFields = [];
    const push = (key, val) => { sets.push(`${USER_FIELDS[key]} = ?`); values.push(val); updatedFields.push(key); };
    const finalRole = has('role') ? str(body.role) : target.role;

    if (has('fullName')) {
      const v = str(body.fullName);
      const check = validateFullName(v);
      if (!v || !check.valid) { await connection.rollback(); return fail(400, v ? check.error : 'Full legal name is required.'); }
      push('fullName', v);
    }
    if (has('role')) {
      if (!ROLES.includes(finalRole)) { await connection.rollback(); return fail(400, 'Invalid role.'); }
      if (finalRole === 'Admin' && req.user.role !== 'Admin') { await connection.rollback(); return fail(403, 'Only Admins can assign the Admin role.'); }
      push('role', finalRole);
      if (finalRole !== target.role) auditChanges.role = { from: target.role, to: finalRole };
    }
    if (has('designation')) {
      const v = str(body.designation);
      if (v) {
        const check = validateDesignation(v, 'Designation title');
        if (!check.valid) { await connection.rollback(); return fail(400, check.error); }
      }
      push('designation', v || null);
    }
    if (has('workMode')) {
      const v = str(body.workMode);
      if (!WORK_MODES.includes(v)) { await connection.rollback(); return fail(400, 'Invalid work mode.'); }
      push('workMode', v);
    }
    if (has('employeeId')) {
      // Only Admins may change an employee's ID, and it must stay unique.
      if (req.user.role !== 'Admin') { await connection.rollback(); return fail(403, 'Only Admins can change an Employee ID.'); }
      const idCheck = await validateCustomEmployeeId(body.employeeId, userId);
      if (!idCheck.valid) { await connection.rollback(); return fail(idCheck.error.includes('already in use') ? 409 : 400, idCheck.error); }
      push('employeeId', idCheck.value);
      if (idCheck.value !== target.employee_id) auditChanges.employeeId = { from: target.employee_id, to: idCheck.value };
    }
    if (has('email')) {
      const v = str(body.email).toLowerCase();
      if (!v) { await connection.rollback(); return fail(400, 'Email is required.'); }
      if (v.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { await connection.rollback(); return fail(400, 'Please enter a valid email address.'); }
      const [dupe] = await connection.query('SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1', [v, userId]);
      if (dupe.length) { await connection.rollback(); return fail(409, 'Another account already uses this email.'); }
      push('email', v);
      if (v !== String(target.email || '').toLowerCase()) auditChanges.email = { from: target.email, to: v };
    }
    if (has('phone') || has('countryCode')) {
      const v = str(body.phone).replace(/\D/g, '');
      const cc = has('countryCode') ? str(body.countryCode) : '+91';
      if (!/^\+\d{1,4}$/.test(cc)) { await connection.rollback(); return fail(400, 'Invalid country code.'); }
      if (v) {
        const check = validatePhone(v);
        if (!check.valid) { await connection.rollback(); return fail(400, check.error); }
      }
      // Stored as "+CC 9876543210" — same format the profile page saves
      push('phone', v ? `${cc} ${v}` : null);
    }
    // DOB is checked against the role it will have after this update
    if (has('dob') || (has('role') && target.dob)) {
      const dobVal = has('dob') ? str(body.dob) : target.dob;
      if (has('dob') || dobVal) {
        const check = validateDOB(dobVal, finalRole);
        if (!check.valid) { await connection.rollback(); return fail(400, check.error); }
      }
      if (has('dob')) push('dob', str(body.dob).slice(0, 10));
    }
    if (has('joiningDate')) {
      const v = str(body.joiningDate);
      if (v && Number.isNaN(new Date(v).getTime())) { await connection.rollback(); return fail(400, 'Invalid date of joining.'); }
      push('joiningDate', v ? v.slice(0, 10) : null);
    }
    for (const [key, max, label] of [['currentAddress', 500, 'Current address'], ['permanentAddress', 500, 'Permanent address']]) {
      if (!has(key)) continue;
      const v = str(body[key]);
      const check = validateTextLength(v, max, label);
      if (!check.valid) { await connection.rollback(); return fail(400, check.error); }
      push(key, v || null);
    }
    for (const [key, validator] of [['bankAccountNo', validateBankAccountNo], ['ifscCode', validateIFSC], ['bankBranch', validateBranchName]]) {
      if (!has(key)) continue;
      const v = key === 'ifscCode' ? str(body[key]).toUpperCase() : str(body[key]);
      if (v) {
        const check = validator(v);
        if (!check.valid) { await connection.rollback(); return fail(400, check.error); }
      }
      bankSets[BANK_FIELDS[key]] = v || null;
      updatedFields.push(key);
    }
    const bankCols = Object.keys(bankSets);
    if (bankCols.length) {
      const [oldBank] = await connection.query('SELECT bank_account_no, ifsc_code, bank_branch FROM user_bank_details WHERE user_id = ?', [userId]);
      auditChanges.bank = {
        from: { account: maskTail(oldBank[0]?.bank_account_no), ifsc: oldBank[0]?.ifsc_code ?? null, branch: oldBank[0]?.bank_branch ?? null },
        to: { account: 'bank_account_no' in bankSets ? maskTail(bankSets.bank_account_no) : '(unchanged)', ifsc: bankSets.ifsc_code, branch: bankSets.bank_branch }
      };
      await connection.query(
        `INSERT INTO user_bank_details (user_id, ${bankCols.join(', ')}) VALUES (?, ${bankCols.map(() => '?').join(', ')})
         ON DUPLICATE KEY UPDATE ${bankCols.map((c) => `${c} = VALUES(${c})`).join(', ')}`,
        [userId, ...bankCols.map((c) => bankSets[c])]
      );
    }

    // Salary: merge provided components with the stored structure (never zero-out omitted ones)
    const salaryKeys = Object.keys(SALARY_FIELDS).filter(has);
    let salaryChanged = false;
    if (salaryKeys.length) {
      const [salRows] = await connection.query('SELECT basic_pay, hra, pf, other_allowances FROM salary_structure WHERE user_id = ?', [userId]);
      const current = salRows[0] || { basic_pay: 0, hra: 0, pf: 0, other_allowances: 0 };
      const next = {};
      for (const [k, col] of Object.entries(SALARY_FIELDS)) {
        if (has(k)) {
          const n = Number(body[k]);
          if (!Number.isFinite(n) || n < 0) { await connection.rollback(); return fail(400, `${k === 'pf' ? 'PF' : k === 'hra' ? 'HRA' : k === 'basicPay' ? 'Basic pay' : 'Other allowances'} must be a positive number.`); }
          next[col] = Math.round(n);
        } else {
          next[col] = Number(current[col]) || 0;
        }
      }
      const gross = next.basic_pay + next.hra + next.other_allowances;
      await connection.query(
        `INSERT INTO salary_structure (user_id, basic_pay, hra, pf, other_allowances, gross_salary)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE basic_pay = VALUES(basic_pay), hra = VALUES(hra), pf = VALUES(pf),
                                 other_allowances = VALUES(other_allowances), gross_salary = VALUES(gross_salary)`,
        [userId, next.basic_pay, next.hra, next.pf, next.other_allowances, gross]
      );
      salaryChanged = true;
      updatedFields.push(...salaryKeys);
      auditChanges.salary = {
        from: { basic_pay: Number(current.basic_pay) || 0, hra: Number(current.hra) || 0, pf: Number(current.pf) || 0, other_allowances: Number(current.other_allowances) || 0 },
        to: next
      };
    }

    if (sets.length) {
      await connection.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...values, userId]);
    }

    if (!sets.length && !salaryChanged && !bankCols.length) {
      await connection.rollback();
      return res.json({ message: 'No changes to save.', updatedFields: [] });
    }

    await connection.commit();
    await logAdminAction(req, 'employee.update', 'user', userId, {
      name: target.full_name, employeeId: target.employee_id, fields: updatedFields, changes: auditChanges
    });

    // Return the fresh record in the same shape as the directory list
    const [updatedRows] = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.dob, u.joining_date, u.role, u.designation,
              u.work_mode, u.status, u.employee_id, u.avatar_url, u.created_at,
              u.current_address, u.permanent_address, bd.bank_account_no, bd.ifsc_code, bd.bank_branch,
              s.basic_pay, s.hra, s.pf, s.other_allowances, s.gross_salary
       FROM users u LEFT JOIN salary_structure s ON s.user_id = u.id LEFT JOIN user_bank_details bd ON bd.user_id = u.id
       WHERE u.id = ?`,
      [userId]
    );
    const updatedEmp = updatedRows[0];

    // Real-time sync: the full record (salary/bank) goes to Admin/HR only; the employee just gets a "refresh" ping
    try {
      emitToRoles(['Admin', 'HR'], 'employee:updated', { employee: updatedEmp, userId, updatedFields });
      emitToUser(userId, 'employee:updated', { userId, updatedFields });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Employee update emission error:', wsErr.message);
    }

    res.json({
      message: `Updated ${updatedFields.length} field${updatedFields.length === 1 ? '' : 's'} for ${updatedEmp.full_name}.`,
      employee: updatedEmp,
      updatedFields
    });
  } catch (err) {
    if (connection) { try { await connection.rollback(); } catch { /* already closed */ } }
    console.error('Update employee error:', err);
    res.status(500).json({ error: 'Error updating employee.' });
  } finally {
    if (connection) connection.release();
  }
});

// ----------------------------------------------------------------
// 7. POST /api/employees/check-onboarding-reminders
// Manual trigger for 3-working-day pending onboarding check
// ----------------------------------------------------------------
import { checkAndDispatchPendingOnboardingReminders } from '../services/onboardingReminderService.js';

import { notifyUsers, notifyRoles, firstName } from '../services/pushService.js';
router.post('/check-onboarding-reminders', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const result = await checkAndDispatchPendingOnboardingReminders();
    res.json({
      message: `Onboarding reminder scan complete. ${result.sentCount || 0} reminders dispatched.`,
      result
    });
  } catch (err) {
    console.error('Check onboarding reminders error:', err);
    res.status(500).json({ error: 'Error running onboarding reminders check.' });
  }
});

// ----------------------------------------------------------------
// 8. DELETE /api/employees/:id
// Permanent delete. Cascades (FK ON DELETE CASCADE) to attendance, leave, payroll items,
// payslips, tasks, documents, salary and bank rows, so it is guarded:
//   - anyone without history (e.g. an onboarding mistake): Admin or HR
//   - anyone WITH attendance / leave / payroll history: Admin only, and only after the
//     employee has been Terminated (Terminate keeps every record; delete does not)
// Every delete is written to admin_audit_log with a snapshot of who was removed.
// ----------------------------------------------------------------
async function countRows(table, userId) {
  try {
    const [[r]] = await pool.query(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, [userId]);
    return Number(r.n) || 0;
  } catch {
    return 0; // table not created on this install yet -> no rows
  }
}

router.delete('/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const userId = String(req.params.id);

  try {
    if (userId === req.user.id) {
      return res.status(400).json({ error: 'Cannot delete your own active account' });
    }

    const [uRows] = await pool.query(
      'SELECT id, role, full_name, email, employee_id, status, joining_date, terminated_at FROM users WHERE id = ?',
      [userId]
    );
    if (uRows.length === 0) {
      return res.status(404).json({ error: 'Employee not found.' });
    }
    const target = uRows[0];
    if (target.role === 'Admin' && req.user.role !== 'Admin') {
      return res.status(403).json({ error: 'Only Admins can delete Admin accounts' });
    }

    const history = {
      attendance: await countRows('attendance', userId),
      leaveRequests: await countRows('leave_requests', userId),
      payrollItems: await countRows('payroll_items', userId),
      payslips: await countRows('monthly_payslips', userId)
    };
    const hasHistory = Object.values(history).some((n) => n > 0);
    if (hasHistory && req.user.role !== 'Admin') {
      return res.status(403).json({
        error: `${target.full_name} has attendance, leave or payroll records. Only an Admin can permanently delete them. Use Terminate to revoke access while keeping their records.`
      });
    }
    if (hasHistory && target.status !== 'Terminated') {
      return res.status(409).json({
        error: `${target.full_name} has attendance, leave or payroll records. Terminate them first; permanent deletion is only allowed for terminated employees.`
      });
    }

    // Remove rows in dynamically-created tables that have no FK cascade to users.
    for (const t of ['push_subscriptions', 'expo_push_devices']) {
      await pool.query(`DELETE FROM ${t} WHERE user_id = ?`, [userId]).catch(() => {});
    }
    // All schema tables that hold this employee's own data cascade on this delete.
    await pool.query('DELETE FROM users WHERE id = ?', [userId]);

    await logAdminAction(req, 'employee.delete', 'user', userId, {
      name: target.full_name, email: target.email, employeeId: target.employee_id, role: target.role,
      status: target.status, joiningDate: target.joining_date, terminatedAt: target.terminated_at, history
    });

    // Refresh Admin/HR views (counts, total gross, payroll) and close the
    // deleted user's session immediately.
    try {
      emitToUser(userId, 'employee:terminated', { userId, message: 'Your account has been removed. Please contact HR for details.' });
      emitToRoles(['Admin', 'HR'], 'employee:deleted', { userId });
    } catch (wsErr) {
      console.error('[WEBSOCKET] employee:deleted emission error:', wsErr.message);
    }

    res.json({ message: `Employee record permanently deleted.` });
  } catch (err) {
    console.error('Delete employee error:', err);
    res.status(500).json({ error: 'Error deleting employee.' });
  }
});

export default router;
