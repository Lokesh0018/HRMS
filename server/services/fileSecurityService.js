import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { JWT_SECRET } from '../config/index.js';
import pool from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import { UPLOAD_STORAGE_DIR, UPLOAD_IMPORT_DIR, LEGACY_UPLOAD_DIR, HOSTINGER_SITE_ROOT } from '../config/storage.js';
export { UPLOAD_STORAGE_DIR };

// ----------------------------------------------------------------
// 1. MASTER ENCRYPTION KEY MANAGEMENT (AES-256-GCM)
// ----------------------------------------------------------------
// Derived securely from process.env.FILE_ENCRYPTION_KEY or JWT_SECRET
const ENCRYPTION_ALGORITHM = 'aes-256-gcm';
const MAGIC_HEADER = Buffer.from('SHME', 'utf8'); // 4 bytes: 0x53 0x48 0x4D 0x45
const ENCRYPTION_VERSION = 0x01; // 1 byte
const IV_LENGTH = 12; // 96 bits for GCM
const AUTH_TAG_LENGTH = 16; // 128 bits for GCM

function deriveMasterKey() {
  const customKey = process.env.FILE_ENCRYPTION_KEY;
  if (customKey && customKey.trim().length >= 32) {
    return crypto.createHash('sha256').update(customKey.trim(), 'utf8').digest();
  }
  // Deterministic fallback derived from server's JWT_SECRET using SHA-256
  return crypto.createHash('sha256').update(`SHM_FILE_KEY_${JWT_SECRET}`, 'utf8').digest();
}

const MASTER_KEY = deriveMasterKey();

// ----------------------------------------------------------------
// 2. ENCRYPT & DECRYPT AT REST
// ----------------------------------------------------------------
/**
 * Encrypts a plaintext Buffer using AES-256-GCM
 * Output format: [MAGIC_HEADER (4B)] [VERSION (1B)] [IV (12B)] [AUTH_TAG (16B)] [CIPHERTEXT...]
 */
export function encryptFileBuffer(plaintextBuffer) {
  if (!Buffer.isBuffer(plaintextBuffer) || plaintextBuffer.length === 0) {
    throw new Error('Cannot encrypt empty or non-buffer data.');
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, MASTER_KEY, iv);

  const ciphertext = Buffer.concat([cipher.update(plaintextBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const versionBuf = Buffer.from([ENCRYPTION_VERSION]);
  return Buffer.concat([MAGIC_HEADER, versionBuf, iv, authTag, ciphertext]);
}

/**
 * Decrypts an encrypted file Buffer using AES-256-GCM
 * Supports backward-compatibility for legacy plaintext files
 */
export function decryptFileBuffer(fileBuffer) {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new Error('Cannot decrypt empty or non-buffer data.');
  }

  // Check if buffer starts with SHME magic header
  const isEncrypted = fileBuffer.length >= 33 && fileBuffer.subarray(0, 4).equals(MAGIC_HEADER);

  if (!isEncrypted) {
    // Legacy plaintext file detected - return directly for backward compatibility
    return {
      buffer: fileBuffer,
      isLegacyPlaintext: true
    };
  }

  const version = fileBuffer[4];
  if (version !== ENCRYPTION_VERSION) {
    throw new Error(`Unsupported encrypted file version: ${version}`);
  }

  const iv = fileBuffer.subarray(5, 5 + IV_LENGTH);
  const authTag = fileBuffer.subarray(5 + IV_LENGTH, 5 + IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = fileBuffer.subarray(5 + IV_LENGTH + AUTH_TAG_LENGTH);

  const decipher = crypto.createDecipheriv(ENCRYPTION_ALGORITHM, MASTER_KEY, iv);
  decipher.setAuthTag(authTag);

  try {
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return {
      buffer: decrypted,
      isLegacyPlaintext: false
    };
  } catch {
    throw new Error('File integrity check failed: Ciphertext tampered or invalid encryption key.');
  }
}

// ----------------------------------------------------------------
// 3. ALLOWED FILE SPECIFICATIONS & SIZE LIMITS
// ----------------------------------------------------------------
export const ALLOWED_SPECS = {
  pdf: {
    extensions: ['.pdf'],
    mimeTypes: ['application/pdf'],
    maxSizeBytes: 10 * 1024 * 1024, // 10 MB
    label: 'PDF Document'
  },
  doc: {
    extensions: ['.doc'],
    mimeTypes: ['application/msword'],
    maxSizeBytes: 10 * 1024 * 1024, // 10 MB
    label: 'Word 97-2003 Document'
  },
  docx: {
    extensions: ['.docx'],
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    maxSizeBytes: 10 * 1024 * 1024, // 10 MB
    label: 'Word Document'
  },
  jpg: {
    extensions: ['.jpg', '.jpeg'],
    mimeTypes: ['image/jpeg'],
    maxSizeBytes: 5 * 1024 * 1024, // 5 MB
    label: 'JPEG Image'
  },
  png: {
    extensions: ['.png'],
    mimeTypes: ['image/png'],
    maxSizeBytes: 5 * 1024 * 1024, // 5 MB
    label: 'PNG Image'
  }
};

// ----------------------------------------------------------------
// 4. DEEP MAGIC-BYTE & FILE SIGNATURE VALIDATION
// ----------------------------------------------------------------
/**
 * Detects and validates actual file signature from binary buffer
 */
// The client-declared MIME type is intentionally not trusted: only the real file signature counts.
export function validateFileMagicBytes(buffer, filename) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, reason: 'File is empty or zero-byte.' };
  }

  const ext = (path.extname(filename || '') || '').toLowerCase();
  
  // 1. Explicit Disallowlist Check for Dangerous Executables & Scripts
  if (buffer.length >= 2) {
    // Windows PE / EXE / DLL header 'MZ'
    if (buffer[0] === 0x4D && buffer[1] === 0x5A) {
      return { valid: false, reason: 'Executable PE binaries (EXE/DLL) are strictly prohibited.' };
    }
    // Unix Shell Script '#!'
    if (buffer[0] === 0x23 && buffer[1] === 0x21) {
      return { valid: false, reason: 'Shell scripts are strictly prohibited.' };
    }
  }

  if (buffer.length >= 4) {
    // Unix ELF binary '\x7fELF'
    if (buffer[0] === 0x7F && buffer[1] === 0x45 && buffer[2] === 0x4C && buffer[3] === 0x46) {
      return { valid: false, reason: 'ELF binaries are strictly prohibited.' };
    }
    // RAR Archive 'Rar!'
    if (buffer[0] === 0x52 && buffer[1] === 0x61 && buffer[2] === 0x72 && buffer[3] === 0x21) {
      return { valid: false, reason: 'RAR archive files are strictly prohibited.' };
    }
    // 7-Zip Archive '7z\xBC\xAF'
    if (buffer[0] === 0x37 && buffer[1] === 0x7A && buffer[2] === 0xBC && buffer[3] === 0xAF) {
      return { valid: false, reason: '7-Zip archives are strictly prohibited.' };
    }
  }

  // Scan first 4KB for embedded script tags / polyglot injections
  const headerSample = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('latin1').toLowerCase();
  const dangerousPatterns = [
    '<?php',
    '<?=',
    '<script',
    '<html',
    '<!doctype',
    '<svg',
    'javascript:',
    'vbscript:',
    'onload=',
    'onerror='
  ];

  for (const pattern of dangerousPatterns) {
    // Only flag if it's not a legitimate DOCX or DOC containing binary strings
    if (headerSample.includes(pattern) && ext !== '.docx' && ext !== '.doc') {
      return { valid: false, reason: `File contains prohibited active content or script tag (${pattern}).` };
    }
  }

  // 2. Format-Specific Signature Validation
  // A. PDF: Must start with %PDF- (0x25 0x50 0x44 0x46)
  if (ext === '.pdf') {
    const isPdf = buffer.length >= 5 && 
                  buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46 && buffer[4] === 0x2D;
    if (!isPdf) {
      return { valid: false, reason: 'Invalid PDF signature. File content does not match genuine PDF structure.' };
    }
    if (buffer.length > ALLOWED_SPECS.pdf.maxSizeBytes) {
      return { valid: false, reason: 'PDF file exceeds maximum limit of 10MB.' };
    }
    return { valid: true, detectedType: 'pdf', mimeType: 'application/pdf' };
  }

  // B. PNG: Must start with \x89PNG\r\n\x1a\n (0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A)
  if (ext === '.png') {
    const isPng = buffer.length >= 8 &&
                  buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47 &&
                  buffer[4] === 0x0D && buffer[5] === 0x0A && buffer[6] === 0x1A && buffer[7] === 0x0A;
    if (!isPng) {
      return { valid: false, reason: 'Invalid PNG signature. File content does not match genuine PNG structure.' };
    }
    if (buffer.length > ALLOWED_SPECS.png.maxSizeBytes) {
      return { valid: false, reason: 'PNG image exceeds maximum limit of 5MB.' };
    }
    return { valid: true, detectedType: 'png', mimeType: 'image/png' };
  }

  // C. JPEG / JPG: Must start with 0xFF 0xD8 0xFF
  if (ext === '.jpg' || ext === '.jpeg') {
    const isJpeg = buffer.length >= 3 &&
                   buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF;
    if (!isJpeg) {
      return { valid: false, reason: 'Invalid JPEG signature. File content does not match genuine JPEG structure.' };
    }
    if (buffer.length > ALLOWED_SPECS.jpg.maxSizeBytes) {
      return { valid: false, reason: 'JPEG image exceeds maximum limit of 5MB.' };
    }
    return { valid: true, detectedType: 'jpg', mimeType: 'image/jpeg' };
  }

  // D. DOC: OLE2 Compound Document (0xD0 0xCF 0x11 0xE0 0xA1 0xB1 0x1A 0xE1)
  if (ext === '.doc') {
    const isDoc = buffer.length >= 8 &&
                  buffer[0] === 0xD0 && buffer[1] === 0xCF && buffer[2] === 0x11 && buffer[3] === 0xE0 &&
                  buffer[4] === 0xA1 && buffer[5] === 0xB1 && buffer[6] === 0x1A && buffer[7] === 0xE1;
    if (!isDoc) {
      return { valid: false, reason: 'Invalid DOC signature. File content does not match genuine Microsoft Word 97-2003 document.' };
    }
    if (buffer.length > ALLOWED_SPECS.doc.maxSizeBytes) {
      return { valid: false, reason: 'DOC file exceeds maximum limit of 10MB.' };
    }
    return { valid: true, detectedType: 'doc', mimeType: 'application/msword' };
  }

  // E. DOCX: OpenXML Zip Container (0x50 0x4B 0x03 0x04) with Word content markers
  if (ext === '.docx') {
    const isZip = buffer.length >= 4 &&
                  buffer[0] === 0x50 && buffer[1] === 0x4B &&
                  ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06));
    if (!isZip) {
      return { valid: false, reason: 'Invalid DOCX signature. File content is not a valid OpenXML Word package.' };
    }
    
    // Check for presence of Word document structure markers in the ZIP container
    const bufferStr = buffer.toString('latin1');
    const isWordDocx = bufferStr.includes('word/') || bufferStr.includes('[Content_Types].xml');
    if (!isWordDocx) {
      return { valid: false, reason: 'Invalid DOCX package. File does not contain standard Microsoft Word structure.' };
    }

    if (buffer.length > ALLOWED_SPECS.docx.maxSizeBytes) {
      return { valid: false, reason: 'DOCX file exceeds maximum limit of 10MB.' };
    }
    return { valid: true, detectedType: 'docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }

  return { 
    valid: false, 
    reason: `Unsupported file type "${ext}". Only PDF (.pdf), Word (.doc, .docx), and Images (.jpg, .jpeg, .png) are permitted.` 
  };
}

// ----------------------------------------------------------------
// 5. SECURE FILENAME HANDLING & SANITIZATION
// ----------------------------------------------------------------
/**
 * Sanitizes original filename for metadata display only
 */
export function sanitizeOriginalFilename(rawName) {
  if (!rawName || typeof rawName !== 'string') return 'document';
  
  return rawName
    .replace(/[/\\]/g, '_')                 // Remove path separators
    .replace(/\.\.+/g, '.')                 // Remove path traversal '..'
    // eslint-disable-next-line no-control-regex -- intentionally strips null bytes & control characters
    .replace(/[\x00-\x1f\x7f-\x9f]/g, '')   // Remove null bytes & control chars
    .replace(/[<>:"|?*]/g, '_')             // Remove illegal filesystem chars
    .trim()
    .slice(0, 150) || 'document';
}

/**
 * Generates a cryptographically secure, random storage filename
 * Example: doc_3f8b1c9a4e2d7f01a5b6c8d9e0f1a2b3.pdf
 */
export function generateSecureStorageFilename(originalName, prefix = 'doc') {
  const ext = (path.extname(originalName || '') || '').toLowerCase();
  const safeExt = ['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png'].includes(ext) ? ext : '.pdf';
  const randomHex = crypto.randomBytes(16).toString('hex');
  return `${prefix}_${randomHex}${safeExt}`;
}

// ----------------------------------------------------------------
// 6. PROCESS & STORE SECURE UPLOAD
// ----------------------------------------------------------------
// Errors raised for a rejected file are the client's fault: tag them so routes answer 400, not 500
const uploadRejection = (message) => {
  const err = new Error(message);
  err.status = 400;
  err.isUploadRejection = true;
  return err;
};

/**
 * Validates a file buffer without storing it. Throws a 400-tagged error (err.isUploadRejection) when rejected.
 * Use it to check every file of a multi-file upload before writing any of them to disk.
 */
export function validateSecureUpload({
  fileBuffer,
  originalFilename,
  allowedTypes = ['pdf', 'doc', 'docx', 'jpg', 'png']
}) {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw uploadRejection('Upload rejected: File is empty or missing.');
  }

  const validation = validateFileMagicBytes(fileBuffer, originalFilename);
  if (!validation.valid) {
    throw uploadRejection(validation.reason || 'File security validation failed.');
  }

  if (!allowedTypes.includes(validation.detectedType)) {
    throw uploadRejection(`Upload rejected: File type "${validation.detectedType}" is not allowed in this upload context.`);
  }
  return validation;
}

/**
 * Best-effort removal of files written by processAndStoreSecureUpload (e.g. when a later step fails)
 */
export async function removeStoredUploads(storedList = []) {
  await Promise.all(storedList.map((st) => (st?.physicalPath
    ? fs.promises.unlink(st.physicalPath).catch(() => { /* already gone */ })
    : null)));
}

/**
 * Validates, encrypts with AES-256-GCM, and saves a file buffer to disk.
 * Callers may still pass `declaredMime`; it is ignored (the file signature is authoritative).
 */
export async function processAndStoreSecureUpload({
  fileBuffer,
  originalFilename,
  prefix = 'doc',
  allowedTypes = ['pdf', 'doc', 'docx', 'jpg', 'png']
}) {
  // 1. Deep Signature Validation
  const validation = validateSecureUpload({ fileBuffer, originalFilename, allowedTypes });

  // 2. Encrypt at rest using AES-256-GCM
  const encryptedBuffer = encryptFileBuffer(fileBuffer);

  // 3. Generate safe storage filename and write to disk
  const storageFilename = generateSecureStorageFilename(originalFilename, prefix);
  const physicalPath = path.join(UPLOAD_STORAGE_DIR, storageFilename);

  await fs.promises.writeFile(physicalPath, encryptedBuffer);

  return {
    storageFilename,
    fileUrl: `/uploads/${storageFilename}`,
    originalFilename: sanitizeOriginalFilename(originalFilename),
    fileSize: fileBuffer.length,
    mimeType: validation.mimeType,
    detectedType: validation.detectedType,
    physicalPath
  };
}

// ----------------------------------------------------------------
// 6b. BOOT-TIME STORAGE UPKEEP
// ----------------------------------------------------------------
// Copy every file under `src` into `dest` that `dest` does not have yet (never overwrites).
async function copyMissingFiles(src, dest) {
  let copied = 0;
  let entries;
  try { entries = await fs.promises.readdir(src, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const from = path.join(src, e.name);
    const to = path.join(dest, e.name);
    if (e.isDirectory()) {
      await fs.promises.mkdir(to, { recursive: true });
      copied += await copyMissingFiles(from, to);
    } else if (e.isFile() && !fs.existsSync(to)) {
      await fs.promises.copyFile(from, to);
      copied++;
    }
  }
  return copied;
}

/**
 * Run once on server start:
 *  1. When uploads live outside the code folder, recover files that earlier deploys left inside their own
 *     build folders (Hostinger: <site>/hbuilds/versions/*\/nodejs/uploads) or in this build's folder.
 *  2. Encrypt any plaintext files dropped into the import folder and move them into storage.
 */
export async function prepareUploadStorage() {
  if (path.resolve(UPLOAD_STORAGE_DIR) !== path.resolve(LEGACY_UPLOAD_DIR)) {
    const sources = [LEGACY_UPLOAD_DIR];
    if (HOSTINGER_SITE_ROOT) {
      const versionsDir = path.join(HOSTINGER_SITE_ROOT, 'hbuilds', 'versions');
      try {
        for (const v of await fs.promises.readdir(versionsDir)) sources.push(path.join(versionsDir, v, 'nodejs', 'uploads'));
      } catch { /* no versions folder */ }
    }
    let recovered = 0;
    for (const src of sources) {
      if (path.resolve(src) === path.resolve(UPLOAD_STORAGE_DIR)) continue;
      try { recovered += await copyMissingFiles(src, UPLOAD_STORAGE_DIR); } catch (e) { console.warn('[STORAGE] copy from', src, 'failed:', e.message); }
    }
    console.log(`[STORAGE] uploads at ${UPLOAD_STORAGE_DIR}${recovered ? ` (recovered ${recovered} file(s) from earlier builds)` : ''}`);
  }

  let imported = 0;
  let entries = [];
  try { entries = await fs.promises.readdir(UPLOAD_IMPORT_DIR, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (!e.isFile()) continue;
    const name = path.basename(e.name);
    const from = path.join(UPLOAD_IMPORT_DIR, name);
    const to = path.join(UPLOAD_STORAGE_DIR, name);
    try {
      if (!fs.existsSync(to)) {
        const buf = await fs.promises.readFile(from);
        const isEncrypted = buf.length >= 33 && buf.subarray(0, 4).equals(MAGIC_HEADER);
        await fs.promises.writeFile(to, isEncrypted ? buf : encryptFileBuffer(buf));
        imported++;
      }
      await fs.promises.unlink(from);
    } catch (err) {
      console.warn('[STORAGE] import of', name, 'failed:', err.message);
    }
  }
  if (imported) console.log(`[STORAGE] imported and encrypted ${imported} file(s)`);
}

// ----------------------------------------------------------------
// 7. AUTHORIZATION CHECKER FOR DOWNLOAD & VIEW (IDOR PROTECTION)
// ----------------------------------------------------------------
/**
 * Verifies if the authenticated user has permission to download/view the target file
 */
export async function verifyFileAccessPermission(user, filename) {
  if (!user || !user.id || !user.role) {
    return { authorized: false, reason: 'Authentication required.' };
  }

  const sanitizedFilename = path.basename(filename);
  const targetUrl = `/uploads/${sanitizedFilename}`;
  // Escape LIKE wildcards so a requested name like "%" or "_" can't match some other record
  const likeName = `%${sanitizedFilename.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  // 1. Avatars: All authenticated users can view employee avatars
  if (sanitizedFilename.startsWith('avatar_') || sanitizedFilename.startsWith('avatar-')) {
    return { authorized: true, category: 'avatar', isPublicToAuth: true };
  }

  // 2. Admin & HR have global access to all HRMS documents
  if (user.role === 'Admin' || user.role === 'HR') {
    return { authorized: true, category: 'privileged', role: user.role };
  }

  // 3. Self-uploaded user documents in `user_documents` table
  const [docRows] = await pool.query(
    'SELECT user_id, file_name, file_type FROM user_documents WHERE file_url LIKE ? OR file_url = ? LIMIT 1',
    [likeName, targetUrl]
  );

  if (docRows.length > 0) {
    const isOwner = docRows[0].user_id === user.id;
    return {
      authorized: isOwner,
      reason: isOwner ? null : 'Unauthorized: You do not have permission to access another employee\'s document.',
      category: 'user_document',
      docName: docRows[0].file_name,
      fileType: docRows[0].file_type
    };
  }

  // 4. Employee onboarding documents in `users.documents` JSON column
  const [userRows] = await pool.query(
    'SELECT id, full_name, documents FROM users WHERE documents LIKE ? LIMIT 1',
    [likeName]
  );

  if (userRows.length > 0) {
    const isOwner = userRows[0].id === user.id;
    return {
      authorized: isOwner,
      reason: isOwner ? null : 'Unauthorized: You do not have permission to access this employee document.',
      category: 'onboarding_document'
    };
  }

  // 5. Leave supporting documents: only the applicant (Admin/HR handled above)
  try {
    const [leaveRows] = await pool.query('SELECT user_id FROM leave_requests WHERE document_url = ? LIMIT 1', [targetUrl]);
    if (leaveRows.length > 0) {
      const isOwner = leaveRows[0].user_id === user.id;
      return {
        authorized: isOwner,
        reason: isOwner ? null : 'Unauthorized: You do not have permission to access this leave document.',
        category: 'leave_document'
      };
    }
  } catch { /* document_url column not migrated yet */ }

  // 6. Job Applications: Only Admin & HR can view candidate resumes / photos
  const [jobRows] = await pool.query(
    'SELECT id FROM job_applications WHERE resume_url LIKE ? OR photo_url LIKE ? LIMIT 1',
    [likeName, likeName]
  );

  if (jobRows.length > 0) {
    return {
      authorized: false,
      reason: 'Unauthorized: Candidate application materials can only be accessed by Admin and HR.',
      category: 'job_application'
    };
  }

  // If file exists on disk but is unassociated, deny access for non-admin users
  return { authorized: false, reason: 'File access denied.' };
}
