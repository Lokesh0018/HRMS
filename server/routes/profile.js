import express from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { createUserActionLimiter } from '../middleware/security.js';
import {
  validatePhone,
  validateDesignation,
  validateFullName,
  validateBankAccountNo,
  validateIFSC,
  validateBranchName,
  validateTextLength
} from '../middleware/validation.js';

import fs from 'fs';
import { processAndStoreSecureUpload, UPLOAD_STORAGE_DIR } from '../services/fileSecurityService.js';
import { emitToUser, emitToRoles } from '../services/websocketService.js';
import { logAdminAction } from '../services/auditLogService.js';
import { sendEmail, escapeHtml } from '../services/emailService.js';
import { notifyRoles, firstName } from '../services/pushService.js';

// Bank details decide where salary is paid, so changing them needs the current password (a hijacked
// session or an XSS payload cannot silently divert pay). Wrong guesses are capped per user.
const BANK_PW_MAX_FAILURES = 5;
const BANK_PW_WINDOW_MS = 15 * 60 * 1000;
const bankPwFailures = new Map(); // userId -> { count, resetAt }
const bankPwBlocked = (userId) => {
  const rec = bankPwFailures.get(userId);
  if (!rec || Date.now() > rec.resetAt) { bankPwFailures.delete(userId); return false; }
  return rec.count >= BANK_PW_MAX_FAILURES;
};
const recordBankPwFailure = (userId) => {
  const rec = bankPwFailures.get(userId);
  if (!rec || Date.now() > rec.resetAt) bankPwFailures.set(userId, { count: 1, resetAt: Date.now() + BANK_PW_WINDOW_MS });
  else rec.count += 1;
};
const maskTail = (v) => (v ? `••••${String(v).slice(-4)}` : 'none');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

const memoryStorage = multer.memoryStorage();
const upload = multer({ 
  storage: memoryStorage, 
  limits: { fileSize: 10 * 1024 * 1024, files: 10, fields: 20, fieldSize: 64 * 1024, parts: 40 }
});

// ----------------------------------------------------------------
// 1. GET /api/profile
// Fetch complete logged-in user profile & documents
// ----------------------------------------------------------------
router.get('/', authenticateToken, async (req, res) => {
  try {
    const [uRows] = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.dob, u.joining_date,
              u.role, u.designation, u.work_mode, u.status, u.employee_id, u.bound_ip, u.bound_device_fingerprint,
              u.avatar_url, u.current_address, u.permanent_address, bd.bank_account_no,
              bd.ifsc_code, bd.bank_branch, u.reward_points, u.is_face_enrolled, u.face_enrolled_at, u.created_at 
       FROM users u LEFT JOIN user_bank_details bd ON bd.user_id = u.id WHERE u.id = ?`,
      [req.user.id]
    );

    if (uRows.length === 0) {
      return res.status(404).json({ error: 'User profile not found' });
    }

    const [docs] = await pool.query(
      'SELECT id, user_id, file_name, file_url, file_size, file_type, uploaded_at FROM user_documents WHERE user_id = ? ORDER BY uploaded_at DESC',
      [req.user.id]
    );

    res.json({
      profile: uRows[0],
      documents: docs
    });
  } catch (err) {
    console.error('Error fetching profile:', err);
    res.status(500).json({ error: 'Failed to fetch profile.' });
  }
});

// ----------------------------------------------------------------
// 2. GET /api/profile/documents
// List all uploaded documents for the user
// ----------------------------------------------------------------
router.get('/documents', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM user_documents WHERE user_id = ? ORDER BY uploaded_at DESC',
      [req.user.id]
    );
    res.json({ documents: rows });
  } catch (err) {
    console.error('Error fetching documents:', err);
    res.status(500).json({ error: 'Failed to fetch documents.' });
  }
});

// ----------------------------------------------------------------
// 2. POST /api/profile/documents
// Upload multiple documents with deep validation & AES-256-GCM encryption
// ----------------------------------------------------------------
// Storage-fill guards for personal documents
const docUploadLimiter = createUserActionLimiter({ name: 'profile-docs', windowMs: 60 * 60 * 1000, max: 20, message: 'Too many document uploads. Please try again later.' });
const MAX_DOCS_PER_USER = 50;
const MAX_DOC_BYTES_PER_USER = 200 * 1024 * 1024;

router.post('/documents', authenticateToken, docUploadLimiter, upload.array('files', 10), async (req, res) => {
  const userId = req.user.id;
  const files = req.files || [];

  if (files.length === 0) {
    return res.status(400).json({ error: 'No files provided.' });
  }

  try {
    const [[quota]] = await pool.query('SELECT COUNT(*) AS n, COALESCE(SUM(file_size), 0) AS b FROM user_documents WHERE user_id = ?', [userId]);
    const incoming = files.reduce((sum, f) => sum + (f.size || 0), 0);
    if (Number(quota.n) + files.length > MAX_DOCS_PER_USER) {
      return res.status(413).json({ error: `You can keep at most ${MAX_DOCS_PER_USER} documents. Delete some before uploading more.` });
    }
    if (Number(quota.b) + incoming > MAX_DOC_BYTES_PER_USER) {
      return res.status(413).json({ error: 'Your document storage is full (200 MB). Delete some files before uploading more.' });
    }
  } catch (quotaErr) {
    console.error('Document quota check failed:', quotaErr.message);
    return res.status(500).json({ error: 'Could not upload documents right now. Please try again.' });
  }

  try {
    for (const file of files) {
      const secureStored = await processAndStoreSecureUpload({
        fileBuffer: file.buffer,
        originalFilename: file.originalname,
        declaredMime: file.mimetype,
        prefix: 'doc',
        allowedTypes: ['pdf', 'doc', 'docx', 'jpg', 'png']
      });

      await pool.query(
        'INSERT INTO user_documents (user_id, file_name, file_url, file_size, file_type) VALUES (?, ?, ?, ?, ?)',
        [userId, secureStored.originalFilename, secureStored.fileUrl, secureStored.fileSize, secureStored.mimeType]
      );
    }

    const [updatedDocs] = await pool.query(
      'SELECT * FROM user_documents WHERE user_id = ? ORDER BY uploaded_at DESC',
      [userId]
    );

    try {
      emitToUser(userId, 'document:updated', { userId, documents: updatedDocs });
      emitToRoles(['Admin', 'HR'], 'employee:document_updated', { userId, documents: updatedDocs });
      emitToRoles(['Admin', 'HR'], 'employee:updated', { userId });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Document upload emission error:', wsErr.message);
    }

    res.status(201).json({
      message: `${files.length} document(s) uploaded and encrypted successfully!`,
      documents: updatedDocs
    });
  } catch (err) {
    console.error('Document upload security error:', err);
    const isSafeMsg = err.message && (err.message.startsWith('Upload rejected') || err.message.includes('validation') || err.message.includes('not allowed'));
    res.status(400).json({ error: isSafeMsg ? err.message : 'Error processing document upload.' });
  }
});

// ----------------------------------------------------------------
// 3. DELETE /api/profile/documents/:id
// Delete document
// ----------------------------------------------------------------
router.delete('/documents/:id', authenticateToken, async (req, res) => {
  const docId = req.params.id;
  const userId = req.user.id;

  try {
    const [docRows] = await pool.query('SELECT file_url FROM user_documents WHERE id = ? AND user_id = ?', [docId, userId]);
    await pool.query('DELETE FROM user_documents WHERE id = ? AND user_id = ?', [docId, userId]);

    // Remove the encrypted file as well (only a plain filename inside the storage folder, never another path)
    const storedName = path.basename(String(docRows[0]?.file_url || ''));
    if (storedName && storedName.startsWith('doc_')) {
      const storageRoot = path.resolve(UPLOAD_STORAGE_DIR);
      const filePath = path.resolve(storageRoot, storedName);
      if (path.dirname(filePath) === storageRoot) {
        fs.promises.unlink(filePath).catch(() => { /* already gone */ });
      }
    }

    try {
      emitToUser(userId, 'document:updated', { userId, deletedDocId: Number(docId) });
      emitToRoles(['Admin', 'HR'], 'employee:document_updated', { userId, deletedDocId: Number(docId) });
      emitToRoles(['Admin', 'HR'], 'employee:updated', { userId });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Document delete emission error:', wsErr.message);
    }

    res.json({ message: 'Document deleted' });
  } catch (err) {
    console.error('Error deleting document:', err);
    res.status(500).json({ error: 'Failed to delete document.' });
  }
});

// ----------------------------------------------------------------
// ----------------------------------------------------------------
// 4. PUT /api/profile
// Update user profile & avatar
// ----------------------------------------------------------------
router.put('/', authenticateToken, upload.single('avatar'), async (req, res) => {
  const { fullName, phone, countryCode, currentAddress, permanentAddress, bankAccountNo, ifscCode, bankBranch, designation, currentPassword } = req.body;
  const userId = req.user.id;

  try {
    const [userRows] = await pool.query(
      `SELECT u.*, bd.bank_account_no, bd.ifsc_code, bd.bank_branch
       FROM users u LEFT JOIN user_bank_details bd ON bd.user_id = u.id WHERE u.id = ?`, [userId]);
    if (userRows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const currentProfile = userRows[0];

    // 1. Full Legal Name (Admin & HR only)
    let newFullName = currentProfile.full_name;
    if (fullName !== undefined && (req.user.role === 'Admin' || req.user.role === 'HR')) {
      if (fullName && String(fullName).trim()) {
        const nCheck = validateFullName(fullName);
        if (!nCheck.valid) {
          return res.status(400).json({ error: nCheck.error });
        }
        newFullName = String(fullName).trim();
      }
    }

    // 2. Designation (User editable with validation)
    let newDesignation = currentProfile.designation;
    if (designation !== undefined) {
      if (designation && String(designation).trim()) {
        const dCheck = validateDesignation(designation, 'Designation');
        if (!dCheck.valid) {
          return res.status(400).json({ error: dCheck.error });
        }
        newDesignation = String(designation).trim();
      } else {
        newDesignation = null;
      }
    }

    // 3. Phone Number (User editable)
    // Stored as "+CC 9876543210" — same format the admin employee edit saves
    let newPhone = currentProfile.phone;
    if (phone !== undefined) {
      if (phone && String(phone).trim()) {
        const rawPhone = String(phone).trim();
        // Accept either a bare local number (+ separate countryCode) or an already formatted "+CC NNNNNNNNNN"
        const embedded = rawPhone.match(/^(\+\d{1,4})\s+(.+)$/);
        const storedCc = String(currentProfile.phone || '').trim().match(/^(\+\d{1,4})\s/)?.[1];
        const cc = (countryCode && String(countryCode).trim()) || embedded?.[1] || storedCc || '+91';
        const localPart = (embedded ? embedded[2] : rawPhone).replace(/[\s-]/g, '');
        if (!/^\+\d{1,4}$/.test(cc)) {
          return res.status(400).json({ error: 'Invalid country code.' });
        }
        const pCheck = validatePhone(localPart);
        if (!pCheck.valid) {
          return res.status(400).json({ error: pCheck.error });
        }
        newPhone = `${cc} ${localPart}`;
      } else {
        newPhone = null;
      }
    }

    // 4. Current & Permanent Address (User editable)
    let newCurrentAddress = currentProfile.current_address;
    if (currentAddress !== undefined) {
      if (currentAddress && String(currentAddress).trim()) {
        const addrCheck = validateTextLength(currentAddress, 500, 'Current address', false);
        if (!addrCheck.valid) {
          return res.status(400).json({ error: addrCheck.error });
        }
        newCurrentAddress = String(currentAddress).trim();
      } else {
        newCurrentAddress = null;
      }
    }

    let newPermanentAddress = currentProfile.permanent_address;
    if (permanentAddress !== undefined) {
      if (permanentAddress && String(permanentAddress).trim()) {
        const addrCheck = validateTextLength(permanentAddress, 500, 'Permanent address', false);
        if (!addrCheck.valid) {
          return res.status(400).json({ error: addrCheck.error });
        }
        newPermanentAddress = String(permanentAddress).trim();
      } else {
        newPermanentAddress = null;
      }
    }

    // 5. Banking Information (User editable for Direct Deposit)
    let newBankAcc = currentProfile.bank_account_no;
    if (bankAccountNo !== undefined) {
      if (bankAccountNo && String(bankAccountNo).trim()) {
        const bCheck = validateBankAccountNo(bankAccountNo);
        if (!bCheck.valid) {
          return res.status(400).json({ error: bCheck.error });
        }
        newBankAcc = String(bankAccountNo).trim();
      } else {
        newBankAcc = null;
      }
    }

    let newIfsc = currentProfile.ifsc_code;
    if (ifscCode !== undefined) {
      if (ifscCode && String(ifscCode).trim()) {
        const iCheck = validateIFSC(ifscCode);
        if (!iCheck.valid) {
          return res.status(400).json({ error: iCheck.error });
        }
        newIfsc = String(ifscCode).trim().toUpperCase();
      } else {
        newIfsc = null;
      }
    }

    let newBranch = currentProfile.bank_branch;
    if (bankBranch !== undefined) {
      if (bankBranch && String(bankBranch).trim()) {
        const brCheck = validateBranchName(bankBranch);
        if (!brCheck.valid) {
          return res.status(400).json({ error: brCheck.error });
        }
        newBranch = String(bankBranch).trim();
      } else {
        newBranch = null;
      }
    }

    // 5b. A real change to the payout account requires the current password, and is notified
    const norm = (v) => String(v ?? '').trim();
    const bankChanged = norm(newBankAcc) !== norm(currentProfile.bank_account_no)
      || norm(newIfsc) !== norm(currentProfile.ifsc_code)
      || norm(newBranch) !== norm(currentProfile.bank_branch);
    if (bankChanged) {
      if (bankPwBlocked(userId)) {
        return res.status(429).json({ error: 'Too many incorrect password attempts. Please try again later.' });
      }
      if (typeof currentPassword !== 'string' || !currentPassword) {
        return res.status(400).json({ error: 'Enter your current password to change bank details.', requiresCurrentPassword: true });
      }
      const pwOk = await bcrypt.compare(currentPassword, currentProfile.password_hash || '');
      if (!pwOk) {
        recordBankPwFailure(userId);
        return res.status(400).json({ error: 'Current password is incorrect. Bank details were not changed.', requiresCurrentPassword: true });
      }
      bankPwFailures.delete(userId);
    }

    // 6. Avatar Upload
    let avatarUrl = currentProfile.avatar_url;
    if (req.file) {
      try {
        const secureAvatar = await processAndStoreSecureUpload({
          fileBuffer: req.file.buffer,
          originalFilename: req.file.originalname,
          declaredMime: req.file.mimetype,
          prefix: 'avatar',
          allowedTypes: ['jpg', 'png']
        });
        avatarUrl = secureAvatar.fileUrl;
      } catch (uploadErr) {
        // A rejected image is the client's input, not a server fault: say why
        console.warn('Avatar upload rejected:', uploadErr.message);
        return res.status(400).json({ error: `Profile photo rejected: ${uploadErr.message}` });
      }
    }

    // Execute SQL UPDATE
    await pool.query(
      `UPDATE users 
       SET full_name = ?,
           phone = ?,
           current_address = ?,
           permanent_address = ?,
           designation = ?,
           avatar_url = ?
       WHERE id = ?`,
      [
        newFullName,
        newPhone,
        newCurrentAddress,
        newPermanentAddress,
        newDesignation,
        avatarUrl,
        userId
      ]
    );
    // Bank details are stored in user_bank_details (1:1)
    await pool.query(
      `INSERT INTO user_bank_details (user_id, bank_account_no, ifsc_code, bank_branch) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE bank_account_no = VALUES(bank_account_no), ifsc_code = VALUES(ifsc_code), bank_branch = VALUES(bank_branch)`,
      [userId, newBankAcc || null, newIfsc || null, newBranch || null]
    );

    const [updatedUser] = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.dob, u.joining_date,
              u.role, u.designation, u.work_mode, u.status, u.employee_id, u.bound_ip, u.bound_device_fingerprint,
              u.avatar_url, u.current_address, u.permanent_address, bd.bank_account_no,
              bd.ifsc_code, bd.bank_branch, u.reward_points, u.is_face_enrolled, u.face_enrolled_at, u.created_at 
       FROM users u LEFT JOIN user_bank_details bd ON bd.user_id = u.id WHERE u.id = ?`,
      [userId]
    );

    if (bankChanged) {
      await logAdminAction(req, 'bank.self_update', 'user', userId, {
        from: { account: maskTail(currentProfile.bank_account_no), ifsc: currentProfile.ifsc_code || null, branch: currentProfile.bank_branch || null },
        to: { account: maskTail(newBankAcc), ifsc: newIfsc || null, branch: newBranch || null }
      });
      // Out-of-band notice to the account owner and to payroll reviewers (best-effort, never blocks the save)
      const who = currentProfile.full_name || 'An employee';
      if (currentProfile.email) {
        sendEmail({
          to: currentProfile.email,
          subject: 'Your salary bank details were changed',
          html: `<p>Hello ${escapeHtml(who)},</p><p>The bank account used for your salary payouts was just changed in the SHM HRMS portal
            (account ${escapeHtml(maskTail(newBankAcc))}, IFSC ${escapeHtml(newIfsc || 'none')}).</p>
            <p>If you did not make this change, contact HR immediately and change your password.</p>`
        }).catch(() => {});
      }
      notifyRoles(['Admin', 'HR'], {
        title: 'Bank Details Changed',
        body: `${firstName(who)} changed their salary bank account (now ${maskTail(newBankAcc)}).`,
        url: '/admin/employees',
        tag: `bank-changed-${userId}`,
        type: 'warning'
      }, { excludeUserId: userId });
    }

    try {
      // Only the owner and Admin/HR receive the record (it contains bank details); never broadcast to every socket
      emitToUser(userId, 'profile:updated', { user: updatedUser[0], userId });
      emitToRoles(['Admin', 'HR'], 'employee:updated', { employee: updatedUser[0], userId });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Profile update emission error:', wsErr.message);
    }

    res.json({
      message: 'Profile updated successfully!',
      user: updatedUser[0],
      profile: updatedUser[0]
    });

  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

export default router;
