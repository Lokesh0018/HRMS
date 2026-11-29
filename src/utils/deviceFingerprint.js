// Client-side Cryptographic Device Credential
// Uses standard Web Crypto API (256-bit CSPRNG) persisted in IndexedDB
// 100% decoupled from volatile display resolution, DPI scaling, GPU, and browser engine heuristics.

const IDB_DB_NAME = 'shm_device_security';
const IDB_STORE_NAME = 'device_binding';
const IDB_KEY = 'credential';
const IDB_VERSION = 1;

let inMemoryCredential = null;

function openIDB() {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      resolve(null);
      return;
    }

    // Some embedded WebViews (and private-mode browsers) expose window.indexedDB
    // but never fire success/error on open(). Guard with a timeout so the device
    // fingerprint — and therefore the first API call that gates the whole app —
    // can never hang. We fall back to localStorage-based credential storage.
    let settled = false;
    const finish = (db) => { if (!settled) { settled = true; resolve(db); } };
    const guard = setTimeout(() => finish(null), 1500);

    try {
      const request = window.indexedDB.open(IDB_DB_NAME, IDB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
      };

      request.onsuccess = (event) => {
        clearTimeout(guard);
        finish(event.target.result);
      };

      request.onerror = () => { clearTimeout(guard); finish(null); };
      request.onblocked = () => { clearTimeout(guard); finish(null); };
    } catch {
      clearTimeout(guard);
      finish(null);
    }
  });
}

async function getStoredIDBCredential() {
  const db = await openIDB();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const request = store.get(IDB_KEY);

      request.onsuccess = () => {
        const val = request.result;
        if (typeof val === 'string' && val.startsWith('DEV-') && val.length >= 16) {
          resolve(val);
        } else {
          resolve(null);
        }
      };

      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistIDBCredential(credential) {
  if (!credential) return;
  const db = await openIDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      store.put(credential, IDB_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function generateWebCryptoCredential() {
  const cryptoObj = typeof window !== 'undefined' ? (window.crypto || window.msCrypto) : (typeof crypto !== 'undefined' ? crypto : null);
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Web Crypto API (crypto.getRandomValues) is required for secure device credential generation.');
  }

  const rawBytes = new Uint8Array(32);
  cryptoObj.getRandomValues(rawBytes);

  const hexString = Array.from(rawBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `DEV-CRYPTO-${hexString.toLowerCase()}`;
}

export async function getDeviceFingerprint() {
  // 1. Fast in-memory resolution if already loaded in current page session
  if (inMemoryCredential && inMemoryCredential.startsWith('DEV-') && inMemoryCredential.length >= 16) {
    return inMemoryCredential;
  }

  // 2. Check persistent IndexedDB store
  const idbCred = await getStoredIDBCredential();
  if (idbCred) {
    inMemoryCredential = idbCred;
    try {
      localStorage.setItem('shm_device_fp', idbCred);
    } catch { /* best-effort; failure is non-fatal */ }
    return idbCred;
  }

  // 3. Legacy Migration: Check existing localStorage for bound user
  let localCred = null;
  try {
    const rawLocal = localStorage.getItem('shm_device_fp');
    if (rawLocal && rawLocal.startsWith('DEV-') && rawLocal.length >= 16) {
      localCred = rawLocal;
    }
  } catch { /* best-effort; failure is non-fatal */ }

  if (localCred) {
    inMemoryCredential = localCred;
    // Migrate into IndexedDB for persistent storage
    await persistIDBCredential(localCred);
    return localCred;
  }

  // 4. Fresh Browser Instance: Generate high-entropy 256-bit Web Crypto credential
  const newCredential = generateWebCryptoCredential();
  inMemoryCredential = newCredential;

  await persistIDBCredential(newCredential);
  try {
    localStorage.setItem('shm_device_fp', newCredential);
  } catch { /* best-effort; failure is non-fatal */ }

  return newCredential;
}

