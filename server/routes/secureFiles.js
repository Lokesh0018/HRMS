import express from 'express';
import path from 'path';
import fs from 'fs';
import { resolveSessionUser } from '../middleware/auth.js';
import {
  UPLOAD_STORAGE_DIR,
  decryptFileBuffer,
  verifyFileAccessPermission,
  ALLOWED_SPECS
} from '../services/fileSecurityService.js';

const router = express.Router();

/**
 * Helper to determine safe MIME type and disposition based on file extension
 */
function getSafeMimeAndDisposition(filename) {
  const ext = (path.extname(filename || '') || '').toLowerCase();
  
  if (ext === '.pdf') {
    return {
      contentType: 'application/pdf',
      disposition: 'attachment',
      isImage: false
    };
  }
  if (ext === '.doc') {
    return {
      contentType: 'application/msword',
      disposition: 'attachment',
      isImage: false
    };
  }
  if (ext === '.docx') {
    return {
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      disposition: 'attachment',
      isImage: false
    };
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return {
      contentType: 'image/jpeg',
      disposition: 'inline',
      isImage: true
    };
  }
  if (ext === '.png') {
    return {
      contentType: 'image/png',
      disposition: 'inline',
      isImage: true
    };
  }

  return {
    contentType: 'application/octet-stream',
    disposition: 'attachment',
    isImage: false
  };
}

/**
 * Core secure file serving handler
 */
export async function handleSecureFileRequest(req, res) {
  const rawFilename = req.params.filename;
  if (!rawFilename) {
    return res.status(400).json({ error: 'Filename parameter is required.' });
  }

  // 1. Sanitize filename & prevent path traversal
  const sanitizedFilename = path.basename(rawFilename);
  if (sanitizedFilename !== rawFilename || rawFilename.includes('..') || rawFilename.includes('/') || rawFilename.includes('\\')) {
    return res.status(400).json({ error: 'Invalid filename or path traversal detected.' });
  }

  // 2. Extract JWT token from HttpOnly cookie or Authorization Header
  let token = req.cookies?.shm_session || null;
  if (!token) {
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    }
  }

  if (!token) {
    return res.status(401).json({ error: 'Authentication required to access protected files.' });
  }

  // 3. Validate the session like authenticateToken: signature, not a temp token, token === users.active_session_token,
  //    not terminated — and take the CURRENT role from the DB (never the role baked into the JWT)
  let user = null;
  try {
    const session = await resolveSessionUser(token);
    if (!session.user) {
      return res.status(session.status || 401).json({ error: session.error || 'Invalid or expired authorization token.', ...(session.code ? { code: session.code } : {}) });
    }
    user = session.user;
  } catch (sessErr) {
    console.error('Secure file session check error:', sessErr.message);
    return res.status(500).json({ error: 'Error validating session.' });
  }

  // 4. Verify Authorization / Permissions (IDOR Protection)
  const authResult = await verifyFileAccessPermission(user, sanitizedFilename);
  if (!authResult.authorized) {
    return res.status(403).json({ error: authResult.reason || 'Access denied: You are not authorized to view this file.' });
  }

  // 5. Check if file exists on disk
  // Defence in depth: the resolved path must stay directly inside the storage folder
  const storageRoot = path.resolve(UPLOAD_STORAGE_DIR);
  const physicalPath = path.resolve(storageRoot, sanitizedFilename);
  if (path.dirname(physicalPath) !== storageRoot) {
    return res.status(400).json({ error: 'Invalid filename or path traversal detected.' });
  }
  if (!fs.existsSync(physicalPath)) {
    return res.status(404).json({ error: 'File not found.' });
  }

  try {
    const rawBuffer = await fs.promises.readFile(physicalPath);
    if (rawBuffer.length === 0) {
      return res.status(404).json({ error: 'File is empty or corrupted.' });
    }

    // 6. Decrypt file in-memory using AES-256-GCM
    const { buffer: decryptedBuffer } = decryptFileBuffer(rawBuffer);

    // 7. Apply Safe Security Response Headers
    const meta = getSafeMimeAndDisposition(sanitizedFilename);
    res.setHeader('Content-Type', meta.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // sandbox: even if a PDF/HTML-like upload is ever rendered directly (opened URL, browser viewer), it runs
    // in an opaque origin with no scripts, so it cannot act on the HRMS session
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    // Avatars may be cached briefly; personal documents must not linger in the browser cache after logout
    const isAvatar = sanitizedFilename.startsWith('avatar_') || sanitizedFilename.startsWith('avatar-');
    res.setHeader('Cache-Control', isAvatar ? 'private, no-transform, max-age=3600' : 'private, no-store');

    const downloadFilename = authResult.docName || sanitizedFilename;
    const isImage = meta.isImage || sanitizedFilename.startsWith('avatar_') || sanitizedFilename.startsWith('avatar-') || sanitizedFilename.startsWith('photo_') || sanitizedFilename.startsWith('photo-');
    const dispositionType = isImage ? 'inline' : 'attachment';
    res.setHeader('Content-Disposition', `${dispositionType}; filename="${encodeURIComponent(downloadFilename)}"`);

    return res.send(decryptedBuffer);

  } catch (err) {
    console.error(`Secure file decryption error for [${sanitizedFilename}]:`, err.message);
    return res.status(500).json({ error: 'Error processing secure file.' });
  }
}

router.get('/:filename', handleSecureFileRequest);

export default router;
