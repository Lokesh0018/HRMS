// =========================================================================
// Staged downloads for the Android app's WebView.
//
// The mobile app shows the site in a react-native-webview, which ignores
// <a download> on blob: URLs, so files built in the page (payslip PDFs,
// Excel exports, protected documents) never saved. The page instead posts the
// finished file here, gets back a short-lived random link, and navigates to it:
// the WebView hands an "attachment" response to Android's download manager.
//
// - POST /stage needs a signed-in session; GET /:token needs only the token
//   (the download manager does not reliably carry the session cookie).
// - Tokens are 256-bit random, expire after 10 minutes, and files are kept in
//   the OS temp folder (shared by every process on this server), never in uploads.
// =========================================================================
import express from 'express';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { authenticateToken } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/security.js';

const router = express.Router();
const DIR = path.join(os.tmpdir(), 'shm-hrms-downloads');
const TTL_MS = 10 * 60 * 1000;
const MAX_BYTES = 15 * 1024 * 1024;
const TOKEN_RE = /^[a-f0-9]{64}$/;

// Only file types the app produces; anything else is refused
const ALLOWED = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'text/csv': 'csv'
};

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });
const stageLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 30, message: 'Too many downloads. Please wait a few minutes.' });

function ensureDir() {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
}

function cleanup() {
  try {
    const now = Date.now();
    for (const f of fs.readdirSync(DIR)) {
      const p = path.join(DIR, f);
      try { if (now - fs.statSync(p).mtimeMs > TTL_MS) fs.unlinkSync(p); } catch { /* already gone */ }
    }
  } catch { /* folder not created yet */ }
}
setInterval(cleanup, 5 * 60 * 1000).unref();

const safeName = (name, ext) => {
  const base = String(name || 'download').replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9 _.-]+/g, '_').trim().slice(0, 100) || 'download';
  return `${base}.${ext}`;
};

router.post('/stage', authenticateToken, stageLimiter, upload.single('file'), (req, res) => {
  const f = req.file;
  if (!f || !f.buffer?.length) return res.status(400).json({ error: 'No file received.' });
  const mime = String(f.mimetype || '').split(';')[0].trim().toLowerCase();
  const ext = ALLOWED[mime];
  if (!ext) return res.status(415).json({ error: 'This file type cannot be downloaded.' });
  if (mime === 'application/pdf' && f.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return res.status(400).json({ error: 'Invalid PDF file.' });
  }
  try {
    ensureDir();
    cleanup();
    const token = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(path.join(DIR, `${token}.bin`), f.buffer, { mode: 0o600 });
    fs.writeFileSync(path.join(DIR, `${token}.json`), JSON.stringify({ mime, name: safeName(req.body?.filename || f.originalname, ext), userId: req.user.id }), { mode: 0o600 });
    return res.json({ url: `/api/downloads/${token}` });
  } catch (err) {
    console.error('[DOWNLOADS] stage failed:', err.message);
    return res.status(500).json({ error: 'Could not prepare the download. Please try again.' });
  }
});

router.get('/:token', (req, res) => {
  const { token } = req.params;
  if (!TOKEN_RE.test(token)) return res.status(404).json({ error: 'Download link not found.' });
  const bin = path.join(DIR, `${token}.bin`);
  const meta = path.join(DIR, `${token}.json`);
  try {
    const st = fs.statSync(bin);
    if (Date.now() - st.mtimeMs > TTL_MS) return res.status(410).json({ error: 'This download link has expired. Tap Download again.' });
    const { mime, name } = JSON.parse(fs.readFileSync(meta, 'utf8'));
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', st.size);
    res.setHeader('Content-Disposition', `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return fs.createReadStream(bin).pipe(res);
  } catch {
    return res.status(404).json({ error: 'Download link not found or expired. Tap Download again.' });
  }
});

export default router;
