import { getDeviceFingerprint } from './deviceFingerprint';

/** True inside the SHM HRMS mobile app (react-native-webview), which ignores <a download> on blob: URLs. */
export const isNativeApp = () => typeof window !== 'undefined' && Boolean(window.__IS_NATIVE_APP__ || window.ReactNativeWebView);

function getCsrfToken() {
  const match = typeof document !== 'undefined' ? document.cookie.match(/(?:^|;\s*)shm_csrf=([^;]*)/) : null;
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Save a file the page has built or fetched (PDF, Excel, document).
 * Browsers: a normal <a download>. Mobile app: the file is staged on the server and opened through a
 * short-lived link, so Android's download manager saves it.
 */
export async function saveBlob(blob, filename = 'download') {
  if (isNativeApp()) {
    const fd = new FormData();
    fd.append('filename', filename);
    fd.append('file', blob, filename);
    const deviceFp = await getDeviceFingerprint().catch(() => 'unknown-device');
    const csrf = getCsrfToken();
    const res = await fetch('/api/downloads/stage', {
      method: 'POST',
      credentials: 'include',
      headers: { 'x-device-fingerprint': deviceFp, 'x-requested-with': 'XMLHttpRequest', ...(csrf ? { 'x-csrf-token': csrf } : {}) },
      body: fd
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) throw new Error(data.error || 'Could not download the file. Please try again.');
    window.location.href = data.url; // attachment response -> device download manager; the page stays put
    return;
  }
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
}
