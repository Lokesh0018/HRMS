import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { logAdminAction } from '../services/auditLogService.js';
import { validateTextLength } from '../middleware/validation.js';
import { createRateLimiter } from '../middleware/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// ---- Employee referrals: additive columns on job_applications (idempotent) ----
const REFERRER_ROLES = ['Staff', 'Intern', 'Accountant', 'HR', 'Admin'];
const REFERRAL_RELATIONSHIPS = ['Friend', 'Former colleague', 'Family', 'Classmate', 'Professional network', 'Other'];
let referralSchemaReady = null;
function ensureReferralColumns() {
  if (!referralSchemaReady) {
    referralSchemaReady = (async () => {
      const [cols] = await pool.query('SHOW COLUMNS FROM job_applications');
      const have = new Set(cols.map((c) => c.Field));
      const adds = [];
      if (!have.has('referred_by')) adds.push('ADD COLUMN referred_by VARCHAR(36) DEFAULT NULL');
      if (!have.has('referral_relationship')) adds.push('ADD COLUMN referral_relationship VARCHAR(60) DEFAULT NULL');
      if (!have.has('referral_note')) adds.push('ADD COLUMN referral_note TEXT DEFAULT NULL');
      if (adds.length) await pool.query(`ALTER TABLE job_applications ${adds.join(', ')}`);
      const [fk] = await pool.query("SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'fk_job_app_referrer'");
      if (!fk.length) await pool.query('ALTER TABLE job_applications ADD CONSTRAINT fk_job_app_referrer FOREIGN KEY (referred_by) REFERENCES users (id) ON DELETE SET NULL');
    })().catch((e) => { referralSchemaReady = null; throw e; });
  }
  return referralSchemaReady;
}
ensureReferralColumns().catch((e) => console.error('[CAREERS] referral columns:', e.message));

// Upload directory is created by config/storage.js (via fileSecurityService)

import { processAndStoreSecureUpload } from '../services/fileSecurityService.js';

import { notifyUsers, firstName } from '../services/pushService.js';
// ----------------------------------------------------------------
// Multer Memory Configuration for Resume (PDF, DOC, DOCX) & Photo (JPG, PNG)
// ----------------------------------------------------------------
const memoryStorage = multer.memoryStorage();
const upload = multer({
  storage: memoryStorage,
  // Field caps stop one anonymous request holding hundreds of MB of form text in memory
  limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 30, fieldSize: 64 * 1024, parts: 40, fieldNameSize: 100 }
});

const applicationUpload = upload.fields([
  { name: 'resume', maxCount: 1 },
  { name: 'photo', maxCount: 1 }
]);

const DEFAULT_APPLICATION_FORM_SCHEMA = [
  { id: 'full_name', label: 'Full Name', type: 'text', required: true },
  { id: 'email', label: 'Email Address', type: 'email', required: true },
  { id: 'phone', label: 'Phone Number', type: 'phone', required: true },
  { id: 'resume', label: 'Resume / CV', type: 'file', allowedFormats: ['pdf', 'doc', 'docx'], maxSizeMB: 10, required: true },
  { id: 'photo', label: 'Candidate Photo', type: 'image', allowedFormats: ['jpg', 'jpeg', 'png'], maxSizeMB: 5, required: false }
];

// experience_years is DECIMAL(4,1): accept "3", "3.5" or "3 years" (first number wins).
// Returns { value } (null when empty) or { error }.
function parseExperienceYears(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { value: null };
  const m = String(raw).match(/\d+(?:\.\d+)?/);
  if (!m) return { error: 'Years of experience must be a number (e.g. 3).' };
  const n = parseFloat(m[0]);
  if (!Number.isFinite(n) || n < 0 || n > 60) return { error: 'Years of experience must be between 0 and 60.' };
  return { value: Math.round(n * 10) / 10 };
}

// =========================================================================
// EXTERNAL CAREERS API (For future external public careers website)
// =========================================================================

// ----------------------------------------------------------------
// 1. GET /api/careers/public - List published active jobs for external website
// ----------------------------------------------------------------
router.get('/public', async (req, res) => {
  try {
    const [jobs] = await pool.query(`
      SELECT id, title, department, location, work_mode, experience, salary_range, type, 
             description, responsibilities, skills_required, eligibility, openings_count, 
             application_deadline, status, application_form_schema, created_at
      FROM job_postings
      WHERE status = 'Active'
      ORDER BY created_at DESC
    `);

    res.json({ jobs: jobs || [] });
  } catch (err) {
    console.error('[CAREERS] Error fetching public jobs:', err.message); res.status(500).json({ error: 'Error fetching public jobs.' });
  }
});

// ----------------------------------------------------------------
// 2. GET /api/careers/public/:jobId - Details of single published job
// ----------------------------------------------------------------
router.get('/public/:jobId', async (req, res) => {
  try {
    const [jobs] = await pool.query(
      // Explicit public columns: SELECT * also returned created_by (the UUID of the Admin/HR who posted
      // the job) to unauthenticated callers, and user ids are what the lockout/face endpoints take
      `SELECT id, title, department, location, work_mode, experience, salary_range, type,
              description, responsibilities, skills_required, eligibility, openings_count,
              application_deadline, status, application_form_schema, created_at, updated_at
       FROM job_postings WHERE id = ? AND status = 'Active'`,
      [req.params.jobId]
    );

    if (jobs.length === 0) {
      return res.status(404).json({ error: 'Job opening not found or is no longer active.' });
    }

    res.json({ job: jobs[0] });
  } catch (err) {
    console.error('[CAREERS] Error fetching job details:', err.message); res.status(500).json({ error: 'Error fetching job details.' });
  }
});

// ----------------------------------------------------------------
// 3. GET /api/careers/public/:jobId/form-config - Form schema for specific job
// ----------------------------------------------------------------
router.get('/public/:jobId/form-config', async (req, res) => {
  try {
    const [jobs] = await pool.query(
      `SELECT id, title, department, status, application_form_schema FROM job_postings WHERE id = ? AND status <> 'Draft'`,
      [req.params.jobId]
    );

    if (jobs.length === 0) {
      return res.status(404).json({ error: 'Job opening not found.' });
    }

    const job = jobs[0];
    let schema = DEFAULT_APPLICATION_FORM_SCHEMA;
    if (job.application_form_schema) {
      try {
        schema = typeof job.application_form_schema === 'string'
          ? JSON.parse(job.application_form_schema)
          : job.application_form_schema;
      } catch {
        schema = DEFAULT_APPLICATION_FORM_SCHEMA;
      }
    }

    res.json({
      jobId: job.id,
      jobTitle: job.title,
      status: job.status,
      formSchema: schema
    });
  } catch (err) {
    console.error('[CAREERS] Error fetching form configuration:', err.message); res.status(500).json({ error: 'Error fetching form configuration.' });
  }
});

// ----------------------------------------------------------------
// 4. POST /api/careers/apply/:jobId - Submit candidate application
// ----------------------------------------------------------------
// Shared by the public apply form and employee referrals. `referral` = { userId, relationship, note } or null.
function handleApplication(req, res, referral = null) {
  applicationUpload(req, res, async (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Uploaded file exceeds the maximum allowed size (10 MB).' });
      }
      return res.status(400).json({ error: 'File upload error: ' + err.message });
    } else if (err) {
      return res.status(400).json({ error: 'Could not read the uploaded application.' });
    }

    // Honeypot: a hidden "website" field real users never fill. Bots that do get a fake success and nothing is stored.
    if (String(req.body?.website || '').trim()) {
      console.warn('[CAREERS] honeypot triggered, submission discarded');
      return res.status(201).json({ message: 'Application submitted successfully!' });
    }

    const jobId = req.params.jobId;
    const body = req.body || {};
    // Multipart text fields can arrive as arrays (repeated / "name[]" fields). Calling .trim() on one
    // would throw inside this multer callback, outside any try/catch, and crash the process.
    const textFields = ['candidateName', 'email', 'phone', 'experienceYears', 'currentCompany', 'portfolioUrl', 'coverNote', 'relationship', 'referralNote'];
    if (textFields.some((k) => body[k] !== undefined && body[k] !== null && typeof body[k] !== 'string')) {
      return res.status(400).json({ error: 'Invalid application fields.' });
    }
    const { 
      candidateName, email, phone, experienceYears, 
      currentCompany, portfolioUrl, coverNote, customResponses 
    } = body;

    if (!candidateName || !candidateName.trim() || !email || !email.trim()) {
      return res.status(400).json({ error: 'Candidate Name and Email Address are required.' });
    }
    // Unauthenticated input that lands in HR's inbox: bound every free-text field
    const LIMITS = [['candidateName', 150, 'Name'], ['phone', 30, 'Phone'], ['currentCompany', 150, 'Current company'], ['coverNote', 5000, 'Cover note']];
    for (const [k, max, label] of LIMITS) {
      if (body[k] && String(body[k]).trim().length > max) {
        return res.status(400).json({ error: `${label} must be ${max} characters or fewer.` });
      }
    }
    if (customResponses !== undefined && customResponses !== null) {
      const raw = typeof customResponses === 'string' ? customResponses : (() => { try { return JSON.stringify(customResponses); } catch { return ''; } })();
      if (raw.length > 20000) return res.status(400).json({ error: 'Application answers are too long.' });
    }

    if (!req.files || !req.files.resume || req.files.resume.length === 0) {
      return res.status(400).json({ error: 'Resume file (PDF, DOC, DOCX) is required.' });
    }
    // Length check FIRST: this regex backtracks badly on long crafted input (40 KB froze the server ~28 s)
    if (email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const exp = parseExperienceYears(experienceYears);
    if (exp.error) {
      return res.status(400).json({ error: exp.error });
    }
    // Portfolio link: empty, or an http(s) URL (a bare "linkedin.com/..." gets https://). Anything else
    // (javascript:, data:, ...) is rejected so it can never become a clickable script link for HR.
    let portfolio = null;
    if (portfolioUrl && portfolioUrl.trim()) {
      let candidate = portfolioUrl.trim();
      if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) candidate = `https://${candidate}`;
      let parsed = null;
      try { parsed = new URL(candidate); } catch { parsed = null; }
      if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || candidate.length > 500) {
        return res.status(400).json({ error: 'Portfolio link must be a valid http(s) URL of 500 characters or fewer.' });
      }
      portfolio = candidate;
    }
    // Disk-fill guard for the anonymous form (per-IP limits don't stop someone rotating IPs)
    if (!referral) {
      const [[daily]] = await pool.query('SELECT COUNT(*) AS n FROM job_applications WHERE created_at > DATE_SUB(NOW(), INTERVAL 1 DAY) AND referred_by IS NULL');
      if (Number(daily.n) >= (Number(process.env.CAREERS_PUBLIC_DAILY_CAP) || 300)) {
        return res.status(429).json({ error: 'We are receiving a very high number of applications. Please try again tomorrow.' });
      }
    }
    let referralInfo = null;
    if (referral) {
      const relationship = String(req.body.relationship || '').trim();
      const note = String(req.body.referralNote || '').trim();
      if (!REFERRAL_RELATIONSHIPS.includes(relationship)) return res.status(400).json({ error: 'Please choose how you know the candidate.' });
      if (note.length < 20) return res.status(400).json({ error: 'Tell us in a sentence or two why you recommend this candidate (at least 20 characters).' });
      if (note.length > 1000) return res.status(400).json({ error: 'Recommendation must be 1000 characters or fewer.' });
      if (email.trim().toLowerCase() === String(req.user.email || '').toLowerCase()) return res.status(400).json({ error: 'You can’t refer yourself.' });
      referralInfo = { userId: referral.userId, relationship, note };
    }

    try {
      // Session time_zone is +05:30, so CURDATE() is today in IST: the deadline day itself is still open
      const [jobRows] = await pool.query(
        `SELECT id, title, status,
                (application_deadline IS NOT NULL AND application_deadline < CURDATE()) AS deadline_passed
         FROM job_postings WHERE id = ?`,
        [jobId]
      );
      if (jobRows.length === 0) {
        return res.status(404).json({ error: 'Job opening not found.' });
      }
      if (jobRows[0].status !== 'Active') {
        return res.status(400).json({ error: 'This job opening is closed and no longer accepting applications.' });
      }
      if (Number(jobRows[0].deadline_passed) === 1) {
        return res.status(400).json({ error: 'The application deadline for this opening has passed.' });
      }

      // The same candidate can't be submitted twice for the same opening
      const [dupe] = await pool.query('SELECT id, referred_by FROM job_applications WHERE job_id = ? AND LOWER(email) = LOWER(?) LIMIT 1', [jobId, email.trim()]);
      if (dupe.length) {
        return res.status(409).json({ error: referralInfo
          ? 'This candidate has already applied or been referred for this opening.'
          : 'An application with this email already exists for this opening.' });
      }

      const resumeFile = req.files.resume[0];
      const secureResume = await processAndStoreSecureUpload({
        fileBuffer: resumeFile.buffer,
        originalFilename: resumeFile.originalname,
        declaredMime: resumeFile.mimetype,
        prefix: 'resume',
        allowedTypes: ['pdf', 'doc', 'docx']
      });
      const resumeUrl = secureResume.fileUrl;

      let photoUrl = null;
      if (req.files.photo && req.files.photo.length > 0) {
        const photoFile = req.files.photo[0];
        const securePhoto = await processAndStoreSecureUpload({
          fileBuffer: photoFile.buffer,
          originalFilename: photoFile.originalname,
          declaredMime: photoFile.mimetype,
          prefix: 'photo',
          allowedTypes: ['jpg', 'png']
        });
        photoUrl = securePhoto.fileUrl;
      }

      let customJson = null;
      try {
        customJson = typeof customResponses === 'string' ? customResponses : JSON.stringify(customResponses || {});
      } catch {
        customJson = '{}';
      }

      const [result] = await pool.query(
        `INSERT INTO job_applications 
         (job_id, candidate_name, email, phone, experience_years, current_company, 
          resume_url, photo_url, portfolio_url, cover_note, custom_responses, status,
          referred_by, referral_relationship, referral_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?, ?, ?)`,
        [
          jobId,
          candidateName.trim(),
          email.trim(),
          phone ? phone.trim() : null,
          exp.value,
          currentCompany ? currentCompany.trim() : null,
          resumeUrl,
          photoUrl,
          portfolio,
          coverNote ? coverNote.trim() : null,
          customJson,
          referralInfo?.userId || null,
          referralInfo?.relationship || null,
          referralInfo?.note || null
        ]
      );

      res.status(201).json({
        message: referralInfo ? `Thanks! ${candidateName.trim()} has been referred for ${jobRows[0].title}. HR will review the profile.` : 'Application submitted successfully!',
        applicationId: result.insertId,
        resumeUrl,
        photoUrl
      });
    } catch (dbErr) {
      console.error('Application submission error:', dbErr);
      console.error('[CAREERS] Error submitting application:', dbErr.message); res.status(500).json({ error: 'Error submitting application.' });
    }
  });
}

// Anonymous public form: 5 applications per hour per IP
const publicApplyLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 5, message: 'Too many applications from this network. Please try again in an hour.' });
// Employee referrals: 15 per hour per employee
const referralLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 15, keyGenerator: (req) => `refer:${req.user?.id || 'anon'}`, message: 'Too many referrals in a short time. Please try again later.' });

router.post('/apply/:jobId', publicApplyLimiter, (req, res) => handleApplication(req, res, null));

// Employee portal: refer a candidate for an open role (resume required, recommendation required)
router.post('/refer/:jobId', authenticateToken, requireRoles(REFERRER_ROLES), referralLimiter, async (req, res) => {
  try { await ensureReferralColumns(); } catch { return res.status(500).json({ error: 'Referrals are not available right now.' }); }
  handleApplication(req, res, { userId: req.user.id });
});

// Employee portal: my referrals and their progress (no HR feedback or other candidates exposed)
router.get('/my-referrals', authenticateToken, requireRoles(REFERRER_ROLES), async (req, res) => {
  try {
    await ensureReferralColumns();
    const [rows] = await pool.query(
      `SELECT a.id, a.candidate_name, a.email, a.status, a.referral_relationship, a.created_at,
              j.id AS job_id, j.title AS job_title, j.department AS job_department, j.location AS job_location, j.status AS job_status
       FROM job_applications a JOIN job_postings j ON j.id = a.job_id
       WHERE a.referred_by = ? ORDER BY a.created_at DESC`, [req.user.id]);
    res.json({ referrals: rows, relationships: REFERRAL_RELATIONSHIPS });
  } catch (err) {
    console.error('My referrals error:', err.message);
    res.status(500).json({ error: 'Failed to load your referrals.' });
  }
});

// =========================================================================
// ADMIN & HR INTERNAL MANAGEMENT ENDPOINTS
// =========================================================================

// ----------------------------------------------------------------
// 5. GET /api/careers - Admin/HR List all jobs with applicant counts
// ----------------------------------------------------------------
router.get('/', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [jobs] = await pool.query(`
      SELECT j.*, COUNT(a.id) as applicants_count
      FROM job_postings j
      LEFT JOIN job_applications a ON j.id = a.job_id
      GROUP BY j.id
      ORDER BY j.created_at DESC
    `);

    res.json({ jobs: jobs || [] });
  } catch (err) {
    console.error('[CAREERS] Error fetching job postings:', err.message); res.status(500).json({ error: 'Error fetching job postings.' });
  }
});

// ----------------------------------------------------------------
// 6. GET /api/careers/applications - Admin/HR List all real applications
// ----------------------------------------------------------------
router.get('/applications', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { jobId, status } = req.query;

  try {
    let jobQuery = 'SELECT * FROM job_postings ORDER BY created_at DESC';
    let jobParams = [];
    if (jobId) {
      jobQuery = 'SELECT * FROM job_postings WHERE id = ?';
      jobParams = [jobId];
    }
    const [jobs] = await pool.query(jobQuery, jobParams);

    let appQuery = `
      SELECT a.*, j.title as job_title, j.department as job_department, j.location as job_location,
             r.full_name AS referred_by_name, r.employee_id AS referred_by_employee_id
      FROM job_applications a
      JOIN job_postings j ON a.job_id = j.id
      LEFT JOIN users r ON r.id = a.referred_by
      WHERE 1=1
    `;
    const appParams = [];
    if (jobId && jobId !== 'all') {
      appQuery += ' AND a.job_id = ?';
      appParams.push(jobId);
    }
    if (status && status !== 'all') {
      appQuery += ' AND a.status = ?';
      appParams.push(status);
    }
    appQuery += ' ORDER BY a.created_at DESC';

    const [applications] = await pool.query(appQuery, appParams);

    // Group applications by jobId for nested accordion views
    const nested = jobs.map(j => ({
      ...j,
      applicants: applications.filter(a => a.job_id === j.id)
    }));

    res.json({ jobs: nested, allApplications: applications || [] });
  } catch (err) {
    console.error('[CAREERS] Error fetching applications:', err.message); res.status(500).json({ error: 'Error fetching applications.' });
  }
});

// ----------------------------------------------------------------
// 7. POST /api/careers - Admin/HR Create new Job Posting
// ----------------------------------------------------------------
router.post('/', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { 
    title, department, location, workMode, experience, salaryRange, type, 
    description, responsibilities, skillsRequired, eligibility, openingsCount, 
    applicationDeadline, status, applicationFormSchema 
  } = req.body;

  if (!title || !title.trim() || !description || !description.trim()) {
    return res.status(400).json({ error: 'Job Title and Job Description are required.' });
  }

  const descCheck = validateTextLength(description, 10000, 'Job description', true);
  if (!descCheck.valid) {
    return res.status(400).json({ error: descCheck.error });
  }

  if (responsibilities) {
    const respCheck = validateTextLength(responsibilities, 10000, 'Job responsibilities', false);
    if (!respCheck.valid) {
      return res.status(400).json({ error: respCheck.error });
    }
  }

  try {
    const initialSchema = applicationFormSchema ? JSON.stringify(applicationFormSchema) : JSON.stringify(DEFAULT_APPLICATION_FORM_SCHEMA);

    const [result] = await pool.query(
      `INSERT INTO job_postings 
       (title, department, location, work_mode, experience, salary_range, type, 
        description, responsibilities, skills_required, eligibility, openings_count, 
        application_deadline, status, application_form_schema, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title.trim(),
        department || 'Engineering',
        location || 'Bangalore, India',
        workMode || 'Hybrid',
        experience || '2-4 Years',
        salaryRange ? salaryRange.trim() : null,
        type || 'Full-Time',
        description.trim(),
        responsibilities ? responsibilities.trim() : null,
        skillsRequired ? skillsRequired.trim() : null,
        eligibility ? eligibility.trim() : null,
        openingsCount ? parseInt(openingsCount) : 1,
        applicationDeadline || null,
        status || 'Active',
        initialSchema,
        req.user.id
      ]
    );

    res.status(201).json({ message: 'Job opening created successfully!', jobId: result.insertId });
  } catch (err) {
    console.error('[CAREERS] Error creating job opening:', err.message); res.status(500).json({ error: 'Error creating job opening.' });
  }
});

// ----------------------------------------------------------------
// 8. PUT /api/careers/:id - Admin/HR Update Job Posting details
// ----------------------------------------------------------------
router.put('/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const jobId = req.params.id;
  const { 
    title, department, location, workMode, experience, salaryRange, type, 
    description, responsibilities, skillsRequired, eligibility, openingsCount, 
    applicationDeadline, status, applicationFormSchema 
  } = req.body;

  if (description !== undefined && description !== null) {
    const descCheck = validateTextLength(description, 10000, 'Job description', true);
    if (!descCheck.valid) {
      return res.status(400).json({ error: descCheck.error });
    }
  }

  if (responsibilities !== undefined && responsibilities) {
    const respCheck = validateTextLength(responsibilities, 10000, 'Job responsibilities', false);
    if (!respCheck.valid) {
      return res.status(400).json({ error: respCheck.error });
    }
  }

  // undefined = not sent (keep current value); '' / null = sent empty (clear optional fields to NULL)
  const isEmpty = (v) => v === null || (typeof v === 'string' && v.trim() === '');
  const sets = [];
  const params = [];
  const textField = (column, value, { required = false, label } = {}) => {
    if (value === undefined) return null;
    if (isEmpty(value)) {
      if (required) return `${label} cannot be empty.`;
      sets.push(`${column} = NULL`);
      return null;
    }
    sets.push(`${column} = ?`);
    params.push(typeof value === 'string' ? value.trim() : value);
    return null;
  };

  const errors = [
    textField('title', title, { required: true, label: 'Job Title' }),
    textField('department', department),
    textField('location', location),
    textField('work_mode', workMode),
    textField('experience', experience),
    textField('salary_range', salaryRange),
    textField('type', type),
    textField('description', description, { required: true, label: 'Job Description' }),
    textField('responsibilities', responsibilities),
    textField('skills_required', skillsRequired),
    textField('eligibility', eligibility),
    textField('status', status, { required: true, label: 'Status' })
  ].filter(Boolean);
  if (errors.length) {
    return res.status(400).json({ error: errors[0] });
  }

  if (openingsCount !== undefined && !isEmpty(openingsCount)) {
    const n = Number(openingsCount);
    if (!Number.isInteger(n) || n < 1 || n > 1000) {
      return res.status(400).json({ error: 'Number of openings must be a whole number between 1 and 1000.' });
    }
    sets.push('openings_count = ?');
    params.push(n);
  }

  if (applicationDeadline !== undefined) {
    if (isEmpty(applicationDeadline)) {
      sets.push('application_deadline = NULL');
    } else {
      const d = String(applicationDeadline).trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(new Date(`${d}T00:00:00Z`).getTime())) {
        return res.status(400).json({ error: 'Application deadline must be a valid date (YYYY-MM-DD).' });
      }
      sets.push('application_deadline = ?');
      params.push(d);
    }
  }

  if (applicationFormSchema !== undefined && applicationFormSchema !== null) {
    sets.push('application_form_schema = ?');
    params.push(JSON.stringify(applicationFormSchema));
  }

  try {
    if (sets.length) {
      await pool.query(`UPDATE job_postings SET ${sets.join(', ')} WHERE id = ?`, [...params, jobId]);
    }

    res.json({ message: 'Job opening updated successfully!' });
  } catch (err) {
    console.error('[CAREERS] Error updating job opening:', err.message); res.status(500).json({ error: 'Error updating job opening.' });
  }
});

// ----------------------------------------------------------------
// 9. PUT /api/careers/:id/form-config - Admin/HR Save independent per-job form configuration
// ----------------------------------------------------------------
router.put('/:id/form-config', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const jobId = req.params.id;
  const { formSchema } = req.body;

  if (!Array.isArray(formSchema)) {
    return res.status(400).json({ error: 'formSchema must be a valid array of form field objects.' });
  }

  try {
    const schemaJson = JSON.stringify(formSchema);
    await pool.query('UPDATE job_postings SET application_form_schema = ? WHERE id = ?', [schemaJson, jobId]);

    res.json({ message: 'Application form configuration saved for this job!', jobId, formSchema });
  } catch (err) {
    console.error('[CAREERS] Error saving form configuration:', err.message); res.status(500).json({ error: 'Error saving form configuration.' });
  }
});

// ----------------------------------------------------------------
// 10. PUT /api/careers/:id/status - Quick Toggle Status (Active / Draft / Closed)
// ----------------------------------------------------------------
router.put('/:id/status', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const jobId = req.params.id;
  const { status } = req.body;

  if (!status || !['Active', 'Draft', 'Closed'].includes(status)) {
    return res.status(400).json({ error: "Valid status ('Active', 'Draft', 'Closed') is required." });
  }

  try {
    await pool.query('UPDATE job_postings SET status = ? WHERE id = ?', [status, jobId]);
    res.json({ message: `Job status updated to ${status}.` });
  } catch (err) {
    console.error('[CAREERS] Error updating job status:', err.message); res.status(500).json({ error: 'Error updating job status.' });
  }
});

// ----------------------------------------------------------------
// 11. PUT /api/careers/applications/:id/status - Update Applicant Pipeline Stage
// ----------------------------------------------------------------
router.put('/applications/:id/status', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const appId = req.params.id;
  const { status, hrFeedback } = req.body;
  if (status !== undefined && status !== null && (typeof status !== 'string' || !status.trim() || status.length > 30)) {
    return res.status(400).json({ error: 'Invalid application status.' });
  }
  if (hrFeedback !== undefined && hrFeedback !== null && (typeof hrFeedback !== 'string' || hrFeedback.length > 5000)) {
    return res.status(400).json({ error: 'HR feedback must be text of 5000 characters or fewer.' });
  }

  try {
    await pool.query(
      `UPDATE job_applications 
       SET status = COALESCE(?, status),
           hr_feedback = COALESCE(?, hr_feedback)
       WHERE id = ?`,
      [status, hrFeedback, appId]
    );

    // Referrer gets a heads-up when their referral moves on (no HR feedback or candidate details beyond first name)
    if (status) {
      const [[app]] = await pool.query('SELECT a.referred_by, a.candidate_name, j.title FROM job_applications a JOIN job_postings j ON j.id = a.job_id WHERE a.id = ?', [appId]);
      if (app?.referred_by) {
        const label = { New: 'is under review', Shortlisted: 'was shortlisted', Hired: 'was hired', Rejected: 'was not selected' }[status] || `is now ${String(status).toLowerCase()}`;
        notifyUsers([app.referred_by], { title: 'Referral Update', body: `${firstName(app.candidate_name)} ${label} for ${String(app.title).slice(0, 50)}.`, url: '/careers', tag: `referral-${appId}-${status}`, type: status === 'Hired' ? 'success' : 'info' }, { excludeUserId: req.user.id });
      }
    }
    res.json({ message: 'Candidate application status updated!' });
  } catch (err) {
    console.error('[CAREERS] Error updating application status:', err.message); res.status(500).json({ error: 'Error updating application status.' });
  }
});

// ----------------------------------------------------------------
// 12. DELETE /api/careers/:id - Delete Job Posting & Associated Applications
// ----------------------------------------------------------------
router.delete('/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const jobId = req.params.id;
  try {
    // Snapshot before delete: job_applications (candidate records) cascade with the posting
    const [[job]] = await pool.query('SELECT id, title, status, created_by, created_at FROM job_postings WHERE id = ?', [jobId]);
    if (!job) return res.status(404).json({ error: 'Job opening not found.' });
    const [[apps]] = await pool.query('SELECT COUNT(*) AS n FROM job_applications WHERE job_id = ?', [jobId]);
    await pool.query('DELETE FROM job_postings WHERE id = ?', [jobId]);
    await logAdminAction(req, 'career.delete', 'job_posting', jobId, {
      title: job.title, status: job.status, createdBy: job.created_by, createdAt: job.created_at, applicationsDeleted: Number(apps.n) || 0
    });
    res.json({ message: 'Job opening deleted successfully.' });
  } catch (err) {
    console.error('[CAREERS] Error deleting job opening:', err.message); res.status(500).json({ error: 'Error deleting job opening.' });
  }
});

export default router;
