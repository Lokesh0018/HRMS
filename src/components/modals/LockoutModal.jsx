import React, { useState, useRef, useEffect } from 'react';
import {
  ShieldAlert, KeyRound, Loader2, LogOut, AlertTriangle,
  CheckCircle, RefreshCw, ScanFace, Camera, CheckCircle2,
  RotateCw, Clock, Laptop, MapPin, Check
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { drawFaceScannerHUD } from '../../utils/faceBiometrics';
import { getDeviceFingerprint } from '../../utils/deviceFingerprint';
import { Button, IconButton, buttonClass, cn } from '../ui';

export default function LockoutModal() {
  const { 
    user, 
    lockout, 
    unlockOverride, 
    verifyConcurrentFace,
    resendSecurityCode,
    verifyRebindFace, 
    resendRebindCode, 
    confirmRebinding, 
    logout 
  } = useAuth();

  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // 1. Separate GEOMISMATCH from Device Security
  const isGeoMismatch = Boolean(
    lockout?.isGeoMismatch ||
    lockout?.eventType === 'GEO_MISMATCH' || 
    lockout?.eventType === 'GEOMISMATCH' || 
    lockout?.eventType === 'GEOFENCE_VIOLATION' ||
    lockout?.reason?.toLowerCase().includes('geolocation') ||
    lockout?.reason?.toLowerCase().includes('geo-fence')
  );

  // 2. Separate UNRECOGNIZED DEVICE from Registered Device
  const isDeviceMismatch = Boolean(
    !isGeoMismatch && (
      lockout?.isDeviceMismatch ||
      lockout?.eventType === 'NEW_DEVICE_CHALLENGE' || 
      lockout?.eventType === 'DEVICE_MISMATCH' || 
      lockout?.eventType === 'DEVICE_REBIND_REQUEST' ||
      lockout?.eventType === 'UNRECOGNIZED_DEVICE_MAC' ||
      (lockout?.reason?.toLowerCase().includes('unrecognized device') && !lockout?.isRegisteredDevice)
    )
  );

  // Active View State: 'main' | 'face_scan'
  const [viewState, setViewState] = useState('main');
  const [rebindReason] = useState('');

  // Flow A / Geomismatch: 60-Second Security Code Countdown (Strict Server Enforced)
  const [codeSecondsLeft, setCodeSecondsLeft] = useState(0);

  // Flow B: Resend Rate Limiting Cooldown
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);

  const [faceVerified, setFaceVerified] = useState(false);
  const [faceScore, setFaceScore] = useState(null);
  const [faceScanning, setFaceScanning] = useState(false);
  const [faceCapturing, setFaceCapturing] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const animFrameRef = useRef(null);

  const isLocked = Boolean(lockout?.isLocked || lockout?.is_locked || lockout?.status === 'Locked');
  // Users without Face ID enrolled can never pass Step 1: they enter the code Admin/HR issues for them instead
  const isFaceEnrolled = Boolean(lockout?.isFaceEnrolled || user?.is_face_enrolled);
  const canEnterCode = faceVerified || !isFaceEnrolled;
  const lockoutReason = lockout?.reason;
  const targetUserId = lockout?.userId || user?.id || localStorage.getItem('shm_locked_userId');

  useEffect(() => {
    if (lockout?.userId) {
      localStorage.setItem('shm_locked_userId', lockout.userId);
    }
  }, [lockout?.userId]);

  // Timer 1: 30-Second Code Expiry Countdown
  useEffect(() => {
    if (codeSecondsLeft <= 0) return;
    const timer = setInterval(() => {
      setCodeSecondsLeft(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [codeSecondsLeft]);

  // Timer 2: 30-Second Resend Cooldown
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (viewState === 'face_scan') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [viewState]);

  const startCamera = async () => {
    setError('');
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
      });
      streamRef.current = mediaStream;
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        videoRef.current.play();
      }
      setFaceScanning(true);
    } catch (err) {
      console.error('Camera error in lockout:', err);
      setError('Camera access is required for biometric facial verification. Please enable camera permissions.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }
    setFaceScanning(false);
  };

  // Face HUD Animation loop
  useEffect(() => {
    if (!faceScanning) return;

    let progress = 0;
    const animate = () => {
      progress += 1;
      if (canvasRef.current) {
        drawFaceScannerHUD(canvasRef.current, progress, faceVerified);
      }
      animFrameRef.current = requestAnimationFrame(animate);
    };
    animFrameRef.current = requestAnimationFrame(animate);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [faceScanning, faceVerified]);

  const captureFrameBase64 = () => {
    if (!videoRef.current || videoRef.current.videoWidth === 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.95);
  };

  // Step 1: Strict 1:1 Live Face Verification Gate
  const handleVerifyFace = async () => {
    if (!videoRef.current) return;
    if (videoRef.current.videoWidth === 0) {
      setError('Waiting for camera video feed to stabilize. Please try clicking again in 1 second.');
      return;
    }

    setError('');
    setFaceCapturing(true);

    try {
      const deviceFp = await getDeviceFingerprint();
      const imageBase64 = captureFrameBase64();
      if (!imageBase64) {
        throw new Error('Camera is still loading. Please try again.');
      }

      if (isDeviceMismatch) {
        // =====================================================================
        // NEW DEVICE BINDING: Create New Device Binding Request
        // =====================================================================
        const res = await verifyRebindFace(
          imageBase64, 
          rebindReason || 'Hardware Migration / Replacement Laptop', 
          targetUserId, 
          deviceFp
        );

        setFaceVerified(true);
        setFaceScore(res.similarityScore ? Math.round(res.similarityScore * 100) : 96);
        stopCamera();
        setSuccess('Face ID verified! New Device Binding Request submitted. 4-digit code dispatched to Admin/HR.');
        
        setTimeout(() => {
          setViewState('main');
        }, 1200);

      } else {
        // =====================================================================
        // GEOMISMATCH / REGISTERED DEVICE: Face verification + Single-use code
        // =====================================================================
        const res = await verifyConcurrentFace(
          imageBase64, 
          targetUserId, 
          deviceFp,
          lockout?.punchAction
        );

        setFaceVerified(true);
        setFaceScore(res.similarityScore ? Math.round(res.similarityScore * 100) : 96);
        stopCamera();
        
        setCodeSecondsLeft(res.expiresInSeconds || 1800);
        setSuccess(isGeoMismatch 
          ? 'Face ID verified! Attendance override code sent to Admin/HR via Email and Telegram.' 
          : 'Face ID verified! Security code sent to Admin/HR via Email and Telegram.');

        setTimeout(() => {
          setViewState('main');
        }, 1000);
      }

    } catch (err) {
      console.error('Face verification failed:', err);
      setError(err.data?.error || err.message || 'Face Verification Failed: Biometric identity mismatch.');
    } finally {
      setFaceCapturing(false);
    }
  };

  // Resend Security Code for Registered Device / Geomismatch
  const handleResendSecurityCode = async () => {
    if (resendCooldown > 0 || resendLoading) return;

    setResendLoading(true);
    setError('');
    setSuccess('');

    try {
      const deviceFp = await getDeviceFingerprint();
      const res = await resendSecurityCode(targetUserId, deviceFp, lockout?.punchAction);
      setSuccess(res?.message || 'Security code dispatched to Admin/HR via Email and Telegram.');
      setResendCooldown(30);
      if (res?.expiresInSeconds) {
        setCodeSecondsLeft(res.expiresInSeconds);
      }
    } catch (err) {
      if (err.status === 429) {
        const remaining = err.data?.cooldownSeconds || 30;
        setResendCooldown(remaining);
        setError(err.data?.error || `Please wait ${remaining}s before requesting code again.`);
      } else {
        setError(err.data?.error || err.response?.data?.error || err.message || 'Failed to resend security code.');
      }
    } finally {
      setResendLoading(false);
    }
  };

  // Resend Binding Code for New Device
  const handleResendBindingCode = async () => {
    if (resendCooldown > 0 || resendLoading) return;

    setResendLoading(true);
    setError('');
    setSuccess('');

    try {
      const deviceFp = await getDeviceFingerprint();
      const res = await resendRebindCode(targetUserId, deviceFp);
      setSuccess(res?.message || 'A fresh 4-digit Binding Code has been dispatched to Admin/HR via Email and Telegram.');
      setResendCooldown(30);
      setCode('');
    } catch (err) {
      if (err.status === 429) {
        const remaining = err.data?.cooldownSeconds || 30;
        setResendCooldown(remaining);
        setError(err.data?.error || `Please wait ${remaining}s before requesting a new code.`);
      } else {
        setError(err.data?.error || err.response?.data?.error || err.message || 'Failed to resend binding code.');
      }
    } finally {
      setResendLoading(false);
    }
  };

  // Step 2: Submit Code
  const handleUnlock = async (e) => {
    e.preventDefault();
    if (!code || code.length !== 4) {
      setError('Please enter the 4-digit code provided by Admin/HR.');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const deviceFp = await getDeviceFingerprint();
      let res;

      if (isDeviceMismatch) {
        // Confirm binding on new machine -> updates DB bound_device_fingerprint to deviceFp
        res = await confirmRebinding(code.trim(), targetUserId, deviceFp);
      } else {
        // Unlock existing registered machine or geomismatch (DOES NOT CHANGE bound_device_fingerprint)
        res = await unlockOverride(code.trim(), targetUserId);
      }

      setSuccess(res?.message || 'Identity verified and session unlocked! Redirecting...');
      setTimeout(() => {
        window.location.href = '/dashboard';
      }, 600);
    } catch (err) {
      setError(err.data?.error || err.response?.data?.error || err.message || 'Invalid or expired code.');
    } finally {
      setLoading(false);
    }
  };

  // Admin has NO lockout challenge modal.
  // HR has ONLY ONE modal: "Out of Office" (isGeoMismatch) during Punch-In.
  if (!isLocked || user?.role === 'Admin') return null;
  if (user?.role === 'HR' && !isGeoMismatch) return null;

  // Presentation-only: tone per challenge type (navy/danger for geo + concurrent, gold for new device)
  const challengeTone = isDeviceMismatch
    ? 'border-warning-200 bg-warning-50 text-warning-700'
    : 'border-danger-200 bg-danger-50 text-danger-700';
  return (
    <div className="fixed inset-0 z-[99999] flex items-end justify-center bg-brand-900 text-ink select-none sm:items-center sm:p-4">

      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="lockout-title"
        aria-describedby="lockout-desc"
        className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-lg sm:rounded-card"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />

        {/* Header */}
        <div className="flex shrink-0 items-start gap-4 border-b border-line px-5 py-4 sm:px-6 sm:py-5">
          <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border', challengeTone)} aria-hidden="true">
            {isGeoMismatch ? <MapPin size={22} /> : isDeviceMismatch ? <Laptop size={22} /> : <ShieldAlert size={22} />}
          </span>
          <div className="min-w-0">
            <p className={cn('text-xs font-semibold uppercase tracking-[0.08em]', isDeviceMismatch ? 'text-warning-700' : 'text-danger-700')}>
              {isGeoMismatch
                ? 'Geo-Fence Security Challenge'
                : isDeviceMismatch
                  ? 'Unrecognized Device Security Challenge'
                  : 'Concurrent Login Security Challenge'}
            </p>
            <h2 id="lockout-title" className="mt-1 font-serif text-[22px] font-normal leading-tight text-ink">
              {isGeoMismatch
                ? 'Out-of-Office Geo-Fence Challenge'
                : isDeviceMismatch
                  ? 'Unrecognized Device Detected'
                  : 'Registered Device Security Challenge'}
            </h2>
            <p id="lockout-desc" className="mt-1.5 text-[13px] leading-5 text-ink-3">
              Personnel: <strong className="font-semibold text-ink-2">{lockout?.fullName || user?.full_name || 'Staff Member'}</strong> — {isGeoMismatch
                ? 'You are attempting to punch in from outside the authorized office geofence. Biometric Face ID and Admin attendance security code required.'
                : isDeviceMismatch
                  ? 'Unrecognized machine hardware detected. Live Face ID and Admin/HR 4-digit binding code required to bind this machine.'
                  : 'Concurrent session detected on your registered machine. Biometric Face ID and single-use security code required.'}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">

          {/* Reason */}
          <div className={cn('rounded-control border px-4 py-3 text-[13px] leading-5', challengeTone)}>
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                {isGeoMismatch
                  ? 'Geofence Policy Enforcement:'
                  : isDeviceMismatch
                    ? 'Hardware Policy Enforcement:'
                    : 'Security Condition Logged:'}
              </span>
            </p>
            <p className="mt-0.5">
              {isGeoMismatch
                ? (lockoutReason || 'Out-of-Office Geolocation: You are outside the authorized geofence radius. Complete Face ID to generate attendance override code.')
                : isDeviceMismatch
                  ? (lockoutReason || 'Unrecognized machine hardware detected. You must complete Face ID and submit a New Device Binding Request.')
                  : (lockoutReason || 'Concurrent login detected on this account. Complete Face ID to generate a 30-second single-use security code.')}
            </p>
          </div>

          {/* Error / Success Messages */}
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-control border border-danger-200 bg-danger-50 px-4 py-3 text-[13px] font-medium leading-5 text-danger-700">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div role="status" className="flex items-start gap-2 rounded-control border border-success-200 bg-success-50 px-4 py-3 text-[13px] font-medium leading-5 text-success-700">
              <CheckCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{success}</span>
            </div>
          )}

          {/* ========================================================================= */}
          {/* VIEW 1: LIVE FACE SCANNER */}
          {/* ========================================================================= */}
          {viewState === 'face_scan' && (
            <div className="space-y-3">
              <div className="relative flex aspect-4/3 max-sm:max-h-[45dvh] items-center justify-center overflow-hidden rounded-card border border-line bg-brand-950">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />

                <canvas
                  ref={canvasRef}
                  width={400}
                  height={300}
                  className="absolute inset-0 w-full h-full pointer-events-none z-10"
                />

                {faceVerified && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-success-700/90 text-white">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-success-700">
                      <CheckCircle2 size={26} aria-hidden="true" />
                    </span>
                    <strong className="text-sm font-semibold">Face ID Verified! ({faceScore}%)</strong>
                    <span className="text-xs text-white/85">Dispatched security code to Admin/Telegram...</span>
                  </div>
                )}

                {!faceVerified && (
                  <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full max-sm:w-max max-sm:max-w-[calc(100%-1.5rem)] max-sm:whitespace-normal max-sm:rounded-2xl max-sm:text-center bg-brand-950/80 px-3 py-1 text-[11px] font-medium text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-brand-200" aria-hidden="true"></span>
                    <span>Align face inside the oval and click Verify</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <IconButton
                  icon={RefreshCw}
                  label="Refresh Camera"
                  variant="secondary"
                  size="lg"
                  onClick={startCamera}
                  disabled={faceCapturing || faceVerified}
                />

                <Button
                  size="lg"
                  icon={Camera}
                  loading={faceCapturing}
                  onClick={handleVerifyFace}
                  disabled={faceCapturing || faceVerified || !faceScanning}
                  className="h-11 flex-1 sm:h-10 max-sm:min-w-0 max-sm:shrink max-sm:whitespace-normal max-sm:leading-tight"
                >
                  {faceCapturing ? 'Verifying Facial Biometrics...' : 'Verify Face Biometrics'}
                </Button>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* MAIN VIEW: STEP 1 (FACE ID) & STEP 2 (CODE ENTRY + RESEND) */}
          {/* ========================================================================= */}
          {viewState === 'main' && (
            <div className="space-y-4">

              {/* Required Action Steps */}
              <ol className="divide-y divide-line overflow-hidden rounded-control border border-line">

                {/* STEP 1: Pass Live Face Recognition */}
                <li className={cn('flex items-center justify-between gap-3 px-4 py-3', faceVerified ? 'bg-success-50' : 'bg-surface')}>
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className={cn(
                        'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                        faceVerified ? 'bg-success-600 text-white' : 'bg-muted text-ink-2'
                      )}
                    >
                      {faceVerified ? <Check size={13} aria-label="Done" /> : '1'}
                    </span>
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-ink">Pass Live Face Recognition</span>
                      {faceVerified ? (
                        <span className="mt-0.5 block text-xs font-medium text-success-700">
                          Biometric Verified ({faceScore}% match) • Code dispatched to Admin/HR
                        </span>
                      ) : !isFaceEnrolled ? (
                        <span className="mt-0.5 block text-xs font-medium text-warning-700">
                          Face ID is not enrolled for this account. Ask Admin/HR for your 4-digit code.
                        </span>
                      ) : (
                        <span className="mt-0.5 block text-xs text-ink-3">
                          Strict 1:1 scan against employee profile
                        </span>
                      )}
                    </div>
                  </div>

                  {!faceVerified && isFaceEnrolled && (
                    <Button
                      variant="navy"
                      size="sm"
                      icon={ScanFace}
                      onClick={() => setViewState('face_scan')}
                    >
                      Scan Face
                    </Button>
                  )}
                </li>

                {/* STEP 2: Enter Code */}
                <li className={cn('px-4 py-3', canEnterCode ? 'bg-surface' : 'bg-subtle')}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                          canEnterCode ? 'bg-brand-500 text-white' : 'bg-muted text-ink-3'
                        )}
                      >
                        2
                      </span>
                      <span className={cn('text-sm font-semibold', canEnterCode ? 'text-ink' : 'text-ink-3')}>
                        {isDeviceMismatch
                          ? 'Enter 4-Digit Binding Code'
                          : isGeoMismatch
                            ? 'Enter 4-Digit Attendance Override Code'
                            : 'Enter 4-Digit Security Code'}
                      </span>
                    </div>

                    {/* Flow A / GeoMismatch: Live Countdown Display */}
                    {!isDeviceMismatch && faceVerified && (
                      <div className={cn('flex items-center gap-1 text-xs font-semibold tabular-nums', codeSecondsLeft > 0 ? 'text-warning-700' : 'text-danger-700')}>
                        <Clock size={13} aria-hidden="true" />
                        <span>
                          {codeSecondsLeft > 0
                            ? `Expires in ${codeSecondsLeft > 60 ? `${Math.floor(codeSecondsLeft / 60)}m ${codeSecondsLeft % 60}s` : `${codeSecondsLeft}s`}`
                            : 'Code Expired'}
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="mt-1 pl-9 text-xs leading-5 text-ink-3">
                    {faceVerified
                      ? (isDeviceMismatch
                          ? 'Binding code sent to Admin/HR via Email & Telegram. Obtain code to bind this machine.'
                          : isGeoMismatch
                            ? 'Attendance override code sent to Admin/HR via Email & Telegram. Enter code to authorize attendance.'
                            : 'One-time security code sent to Admin/HR via Email & Telegram. Obtain code to unlock session.')
                      : !isFaceEnrolled
                        ? 'Enter the 4-digit code issued to you by Admin/HR.'
                        : 'Complete Step 1 (Face ID) to generate and send the code to Admin/HR.'}
                  </p>
                </li>

              </ol>

              {/* Code Entry Form (Active once Face is Verified) */}
              <form onSubmit={handleUnlock} className="space-y-4">
                <div>
                  <label htmlFor="lockout-code" className="sr-only">4-digit code</label>
                  <input
                    id="lockout-code"
                    type="text"
                    maxLength={4}
                    required
                    disabled={!canEnterCode}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    inputMode="numeric"
                    className="h-16 w-full rounded-control border border-line-strong bg-surface text-center font-mono text-3xl font-bold tracking-[0.7em] text-ink shadow-card outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-4 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/12 disabled:cursor-not-allowed disabled:bg-subtle disabled:opacity-60"
                  />
                </div>

                {/* FLOW A / GEOMISMATCH: Resend Code Button (rate limited) */}
                {!isDeviceMismatch && canEnterCode && (
                  <div className="flex items-center justify-between gap-3 text-[13px] text-ink-3">
                    <span>Didn't receive the code?</span>
                    <button
                      type="button"
                      onClick={handleResendSecurityCode}
                      disabled={resendLoading || resendCooldown > 0}
                      className={buttonClass({ variant: 'link', className: 'gap-1 text-[13px] font-medium max-sm:min-h-10' })}
                    >
                      {resendLoading ? (
                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <RotateCw size={13} aria-hidden="true" />
                      )}
                      <span>
                        {resendCooldown > 0 ? `Resend available in ${resendCooldown}s` : 'Resend Code'}
                      </span>
                    </button>
                  </div>
                )}

                {/* FLOW B: Resend Code for New Device (rate limited) */}
                {isDeviceMismatch && faceVerified && (
                  <div className="flex items-center justify-between gap-3 text-[13px] text-ink-3">
                    <span>Didn't receive the code?</span>
                    <button
                      type="button"
                      onClick={handleResendBindingCode}
                      disabled={resendLoading || resendCooldown > 0}
                      className={buttonClass({ variant: 'link', className: 'gap-1 text-[13px] font-medium max-sm:min-h-10' })}
                    >
                      {resendLoading ? (
                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <RotateCw size={13} aria-hidden="true" />
                      )}
                      <span>
                        {resendCooldown > 0 ? `Resend available in ${resendCooldown}s` : 'Resend Code'}
                      </span>
                    </button>
                  </div>
                )}

                <div className="sticky bottom-0 z-10 -mx-5 -mb-4 flex flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:-mb-5 sm:flex-row sm:px-6">
                  <Button
                    variant="secondary"
                    size="lg"
                    icon={LogOut}
                    onClick={logout}
                    className="h-11 w-full sm:h-10 sm:w-1/2"
                  >
                    Sign Out
                  </Button>

                  <Button
                    type="submit"
                    size="lg"
                    icon={KeyRound}
                    loading={loading}
                    disabled={loading || !canEnterCode || code.length !== 4 || (!isDeviceMismatch && faceVerified && codeSecondsLeft === 0)}
                    className="h-11 w-full sm:h-10 sm:w-1/2"
                  >
                    {isDeviceMismatch
                      ? 'Verify & Bind Device'
                      : isGeoMismatch
                        ? 'Verify & Authorize Attendance'
                        : 'Verify & Unlock'}
                  </Button>
                </div>
              </form>

            </div>
          )}

        </div>
      </div>

    </div>
  );
}
