import React, { useState, useEffect } from 'react';
import { getDeviceFingerprint } from './deviceFingerprint';

// In-memory runtime cache for authorized image blob URLs (URL -> ObjectURL)
const imageBlobCache = new Map();

/**
 * Fetches a protected file with valid JWT Authorization header
 */
export async function fetchProtectedBlob(fileUrl) {
  if (!fileUrl) {
    throw new Error('File URL is required.');
  }

  // Normalize URL path
  let targetUrl = String(fileUrl);
  if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
    if (!targetUrl.startsWith('/')) {
      targetUrl = '/' + targetUrl;
    }
  }

  // Same-origin only: file URLs come from stored records, and the request carries the session
  // cookie + device credential, which must never be sent to another host ('//x', 'https://x').
  const resolved = new URL(targetUrl, window.location.origin);
  if (resolved.origin !== window.location.origin) {
    throw new Error('Refusing to fetch a file from another origin.');
  }
  targetUrl = resolved.href;

  const deviceFp = await getDeviceFingerprint().catch(() => 'unknown-device');

  const response = await fetch(targetUrl, {
    method: 'GET',
    credentials: 'include',
    headers: {
      'x-device-fingerprint': deviceFp
    }
  });

  if (!response.ok) {
    let errMsg = `Failed to retrieve protected file (HTTP ${response.status})`;
    try {
      const errJson = await response.json();
      if (errJson && errJson.error) errMsg = errJson.error;
    } catch { /* best-effort; failure is non-fatal */ }
    const err = new Error(errMsg);
    err.status = response.status;
    throw err;
  }

  const contentType = response.headers.get('content-type') || 'application/octet-stream';
  const disposition = response.headers.get('content-disposition') || '';
  let filename = '';

  // Extract filename from Content-Disposition header if present
  const filenameMatch = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
  if (filenameMatch && filenameMatch[1]) {
    try {
      filename = decodeURIComponent(filenameMatch[1]);
    } catch {
      filename = filenameMatch[1];
    }
  }

  const blob = await response.blob();
  return { blob, contentType, filename };
}

/**
 * Securely downloads a protected document with proper filename
 */
export async function downloadProtectedFile(fileUrl, fallbackFilename = 'document') {
  const { blob, filename } = await fetchProtectedBlob(fileUrl);
  const blobUrl = URL.createObjectURL(blob);
  
  const finalFilename = filename || fallbackFilename || 'document';
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = finalFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  // Revoke object URL after download trigger
  setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 1000);
}

/**
 * Securely opens a protected document/PDF/Image in a new browser tab
 */
export async function viewProtectedFile(fileUrl, fallbackFilename = 'document') {
  const { blob, contentType, filename } = await fetchProtectedBlob(fileUrl);
  
  // Office documents (.doc, .docx) cannot be rendered natively in browser tab -> download them
  const isOfficeDoc = contentType.includes('msword') || contentType.includes('wordprocessingml') || fileUrl.endsWith('.doc') || fileUrl.endsWith('.docx');
  if (isOfficeDoc) {
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename || fallbackFilename || 'document.docx';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    return;
  }

  // PDFs and raster images can be previewed in a new tab. A blob: URL runs with this app's origin,
  // so anything else (HTML, SVG, XML, unknown) is downloaded instead of rendered, so it can't script the app.
  const mime = (blob.type || contentType || '').split(';')[0].trim().toLowerCase();
  const INLINE_SAFE = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain'];
  const blobUrl = URL.createObjectURL(INLINE_SAFE.includes(mime) ? blob : new Blob([blob], { type: 'application/octet-stream' }));
  if (!INLINE_SAFE.includes(mime)) {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename || fallbackFilename || 'document';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    return;
  }
  window.open(blobUrl, '_blank', 'noopener,noreferrer');
}

/**
 * React hook to retrieve an authorized image blob URL
 */
export function useProtectedImage(src) {
  const [blobUrl, setBlobUrl] = useState(() => {
    if (!src) return null;
    if (src.startsWith('blob:') || src.startsWith('data:')) return src;
    return imageBlobCache.get(src) || null;
  });
  const [loading, setLoading] = useState(() => {
    if (!src) return false;
    if (src.startsWith('blob:') || src.startsWith('data:')) return false;
    return !imageBlobCache.has(src);
  });
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!src) {
      setBlobUrl(null);
      setLoading(false);
      setError(null);
      return;
    }

    // Direct local previews
    if (src.startsWith('blob:') || src.startsWith('data:')) {
      setBlobUrl(src);
      setLoading(false);
      setError(null);
      return;
    }

    // Check memory cache
    if (imageBlobCache.has(src)) {
      setBlobUrl(imageBlobCache.get(src));
      setLoading(false);
      setError(null);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setError(null);

    fetchProtectedBlob(src)
      .then(({ blob }) => {
        if (!isMounted) return;
        const newBlobUrl = URL.createObjectURL(blob);
        imageBlobCache.set(src, newBlobUrl);
        setBlobUrl(newBlobUrl);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        console.warn(`[useProtectedImage] Failed to load ${src}:`, err.message);
        setError(err.message);
        setBlobUrl(null);
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [src]);

  return { blobUrl, loading, error };
}

/**
 * Drop-in Component for Protected User Avatars
 */
export function ProtectedAvatar({
  src,
  alt = 'Avatar',
  fallback,
  className = 'w-full h-full object-cover rounded-2xl'
}) {
  const { blobUrl, error } = useProtectedImage(src);

  if (blobUrl && !error) {
    return <img src={blobUrl} alt={alt} className={className} />;
  }

  return (
    <span className="select-none font-black flex items-center justify-center w-full h-full">
      {fallback || alt?.charAt(0) || 'U'}
    </span>
  );
}

/**
 * Drop-in Component for General Protected Images (Punch-in photos, Candidate photos, Task proofs)
 */
export function ProtectedImage({
  src,
  alt = '',
  className = 'w-full h-full object-cover',
  fallback = null
}) {
  const { blobUrl, loading, error } = useProtectedImage(src);

  if (blobUrl && !error) {
    return <img src={blobUrl} alt={alt} className={className} />;
  }

  if (loading) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 animate-pulse ${className}`}>
        <span className="text-[10px] text-slate-400 font-mono">Loading...</span>
      </div>
    );
  }

  return fallback;
}

/**
 * Clears the image memory cache (e.g., when a user updates their profile photo)
 */
export function invalidateImageCache(srcUrl) {
  if (srcUrl) {
    const cached = imageBlobCache.get(srcUrl);
    if (cached) {
      URL.revokeObjectURL(cached);
      imageBlobCache.delete(srcUrl);
    }
  } else {
    imageBlobCache.forEach((blobUrl) => URL.revokeObjectURL(blobUrl));
    imageBlobCache.clear();
  }
}
