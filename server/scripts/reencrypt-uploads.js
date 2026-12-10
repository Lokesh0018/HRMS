// Reports which encryption key every stored upload needs, and (with --apply) re-encrypts files that only
// open with a legacy key (e.g. the key derived from JWT_SECRET) under the current FILE_ENCRYPTION_KEY.
// Run this BEFORE rotating JWT_SECRET or FILE_ENCRYPTION_KEY.
//
// Usage (from server/, with the same environment variables as the app):
//   node scripts/reencrypt-uploads.js            report only (read-only, the default)
//   node scripts/reencrypt-uploads.js --apply    re-encrypt legacy-key files under the primary key
//
// Safety: before a file is replaced its original bytes are copied into a backup folder next to the
// uploads folder (uploads-reencrypt-backup-<timestamp>); the new file is decrypted and compared with
// the original plaintext before it is written, and is written to a temp file then renamed into place.
// Plaintext files and files no configured key can open are never modified.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  scanStoredFileKeys, encryptFileBuffer, decryptFileBuffer, UPLOAD_STORAGE_DIR, FILE_KEY_SOURCE
} from '../services/fileSecurityService.js';

const APPLY = process.argv.includes('--apply');

if (!FILE_KEY_SOURCE.startsWith('FILE_ENCRYPTION_KEY')) {
  console.error(`Primary file key comes from "${FILE_KEY_SOURCE}". Set FILE_ENCRYPTION_KEY (32+ chars) first; re-encrypting under a JWT_SECRET-derived key would not help.`);
  if (APPLY) process.exit(1);
}

const backupDir = path.join(path.dirname(UPLOAD_STORAGE_DIR), `uploads-reencrypt-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`);
let rewritten = 0;
let failed = 0;

const summary = await scanStoredFileKeys({
  onFile: async (file, info, plain) => {
    if (!APPLY || info.status !== 'legacy' || !plain) return;
    try {
      const original = await fs.promises.readFile(file);
      const fresh = encryptFileBuffer(plain);
      const check = decryptFileBuffer(fresh);
      if (check.keyIndex !== 0 || !crypto.timingSafeEqual(check.buffer, plain)) throw new Error('verification failed');
      const backup = path.join(backupDir, path.relative(UPLOAD_STORAGE_DIR, file));
      await fs.promises.mkdir(path.dirname(backup), { recursive: true });
      await fs.promises.writeFile(backup, original, { flag: 'wx' });
      const tmp = `${file}.reenc-${process.pid}.tmp`;
      await fs.promises.writeFile(tmp, fresh, { flag: 'wx' });
      await fs.promises.rename(tmp, file);
      rewritten++;
    } catch (err) {
      failed++;
      console.error(`  ! ${path.relative(UPLOAD_STORAGE_DIR, file)}: ${err.message}`);
    }
  }
});

console.log(`Uploads folder: ${UPLOAD_STORAGE_DIR}`);
console.log(`Primary key:    ${FILE_KEY_SOURCE}`);
console.log(`Files: ${summary.total} · primary key ${summary.primary} · legacy key ${summary.legacy} · plaintext ${summary.plaintext} · unreadable ${summary.undecryptable}`);
for (const [src, n] of Object.entries(summary.bySource)) console.log(`  ${n.toString().padStart(6)}  ${src}`);
if (summary.undecryptable) {
  console.log('Unreadable with every configured key (left untouched):');
  summary.undecryptableFiles.slice(0, 50).forEach((f) => console.log(`  - ${f}`));
}
if (APPLY) {
  console.log(`Re-encrypted ${rewritten} file(s) under the primary key${failed ? `, ${failed} failed` : ''}.${rewritten ? ` Originals backed up in ${backupDir}` : ''}`);
  if (failed) process.exitCode = 1;
} else if (summary.legacy) {
  console.log(`${summary.legacy} file(s) depend on a legacy key. Re-run with --apply before rotating JWT_SECRET / FILE_ENCRYPTION_KEY.`);
}
