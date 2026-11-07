// Geolocation helper and Haversine distance calculator

/**
 * Acquire GPS location with bounded accuracy refinement.
 * Fast-locks if an accurate fix (<= desiredAccuracy) is received immediately.
 * Briefly refines (up to maxRefineTime) if initial fix is coarse (e.g. > 20m),
 * selecting the best valid recent fix.
 *
 * @param {Object} [options]
 * @param {number} [options.timeout=10000] - Overall timeout in ms
 * @param {number} [options.maxRefineTime=3500] - Max bounded time to wait for a better fix if first fix is coarse
 * @param {number} [options.desiredAccuracy=20] - Accuracy in meters considered high quality for immediate lock
 * @param {Function} [options.onProgress] - Optional callback (currentBestFix) => void
 * @returns {Promise<{latitude: number, longitude: number, accuracy: number, timestamp: number}>}
 */
export function getCurrentPosition(options = {}) {
  const {
    timeout = 10000,
    maxRefineTime = 3500,
    desiredAccuracy = 20,
    onProgress = null
  } = options;

  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser.'));
      return;
    }

    let watchId = null;
    let overallTimeoutId = null;
    let refineTimeoutId = null;
    let bestFix = null;
    let isFinished = false;

    const cleanup = () => {
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch (e) {
          // ignore cleanup errors
        }
        watchId = null;
      }
      if (overallTimeoutId !== null) {
        clearTimeout(overallTimeoutId);
        overallTimeoutId = null;
      }
      if (refineTimeoutId !== null) {
        clearTimeout(refineTimeoutId);
        refineTimeoutId = null;
      }
    };

    const finishWithFix = (fix) => {
      if (isFinished) return;
      isFinished = true;
      cleanup();
      resolve(fix);
    };

    const finishWithError = (err) => {
      if (isFinished) return;
      isFinished = true;
      cleanup();
      reject(err);
    };

    // Overall safety timeout
    overallTimeoutId = setTimeout(() => {
      if (bestFix) {
        finishWithFix(bestFix);
      } else {
        finishWithError(new Error('Location request timed out. Please try again.'));
      }
    }, timeout);

    const geoOptions = {
      enableHighAccuracy: true,
      timeout: timeout,
      maximumAge: 0
    };

    const onPosSuccess = (position) => {
      if (isFinished) return;

      const currentFix = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: position.timestamp || Date.now()
      };

      // Keep the fix with the best (lowest) accuracy radius
      if (!bestFix || currentFix.accuracy < bestFix.accuracy) {
        bestFix = currentFix;
      }

      if (typeof onProgress === 'function') {
        try {
          onProgress({ ...bestFix });
        } catch (cbErr) {
          // Ignore consumer callback error
        }
      }

      // Fast path: If accuracy is already high quality (e.g. <= 20m), lock immediately
      if (bestFix.accuracy <= desiredAccuracy) {
        finishWithFix(bestFix);
        return;
      }

      // If initial fix was coarse, start bounded refinement timer if not already running
      if (!refineTimeoutId) {
        refineTimeoutId = setTimeout(() => {
          if (bestFix) {
            finishWithFix(bestFix);
          }
        }, maxRefineTime);
      }
    };

    const onPosError = (error) => {
      if (isFinished) return;

      // If we already obtained a fix, use it rather than failing
      if (bestFix) {
        finishWithFix(bestFix);
        return;
      }

      let msg = 'Unable to retrieve location.';
      if (error && error.code === error.PERMISSION_DENIED) {
        msg = 'Location permission denied. You must allow location access to proceed.';
      } else if (error && error.code === error.POSITION_UNAVAILABLE) {
        msg = 'Location information is unavailable. Please ensure GPS/Location is enabled.';
      } else if (error && error.code === error.TIMEOUT) {
        msg = 'Location request timed out. Please try again.';
      } else if (error && error.message) {
        msg = error.message;
      }
      finishWithError(new Error(msg));
    };

    try {
      watchId = navigator.geolocation.watchPosition(
        onPosSuccess,
        onPosError,
        geoOptions
      );
    } catch (e) {
      finishWithError(new Error('Failed to start geolocation: ' + e.message));
    }
  });
}

export function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // Earth's radius in meters
  const φ1 = (Number(lat1) * Math.PI) / 180;
  const φ2 = (Number(lat2) * Math.PI) / 180;
  const Δφ = ((Number(lat2) - Number(lat1)) * Math.PI) / 180;
  const Δλ = ((Number(lon2) - Number(lon1)) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c);
}
