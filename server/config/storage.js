import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, '..');

// Where uploads lived before persistent storage: inside the server folder itself.
export const LEGACY_UPLOAD_DIR = path.join(SERVER_ROOT, 'uploads');

// Hostinger's Node.js builds run from <site>/hbuilds/versions/<build>/nodejs and every deploy gets a
// fresh folder, so files saved next to the code vanish from the app on the next deploy. On Hostinger we
// keep them in <site>/storage instead. UPLOAD_DIR overrides; anywhere else the legacy folder is used.
function hostingerSiteRoot() {
  let real = SERVER_ROOT;
  try { real = fs.realpathSync(SERVER_ROOT); } catch { /* keep unresolved path */ }
  const marker = `${path.sep}hbuilds${path.sep}`;
  const i = real.indexOf(marker);
  return i === -1 ? null : real.slice(0, i);
}

export const HOSTINGER_SITE_ROOT = hostingerSiteRoot();

function resolveUploadDir() {
  const fromEnv = (process.env.UPLOAD_DIR || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  if (HOSTINGER_SITE_ROOT) return path.join(HOSTINGER_SITE_ROOT, 'storage', 'uploads');
  return LEGACY_UPLOAD_DIR;
}

export const UPLOAD_STORAGE_DIR = resolveUploadDir();

// Files dropped here (plaintext) are encrypted into UPLOAD_STORAGE_DIR on boot — used for data imports.
export const UPLOAD_IMPORT_DIR = path.join(path.dirname(UPLOAD_STORAGE_DIR), 'import');

fs.mkdirSync(UPLOAD_STORAGE_DIR, { recursive: true });
