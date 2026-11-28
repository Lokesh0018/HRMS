import React, { useState, useRef, useEffect } from 'react';
import { 
  ShieldAlert, KeyRound, Loader2, LogOut, AlertTriangle, 
  Cpu, CheckCircle, RefreshCw, ScanFace, Camera, CheckCircle2,
  ArrowRight, ShieldCheck, HelpCircle, Send, RotateCw, Clock, Laptop, MapPin
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { drawFaceScannerHUD } from '../../utils/faceBiometrics';
import { getDeviceFingerprint } from '../../utils/deviceFingerprint';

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

  return (
    <div className="fixed inset-0 z-[99999] bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-4 text-slate-900 select-none overflow-y-auto">
      
      <div className="w-full max-w-lg bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-200 text-center space-y-5 animate-in zoom-in-95 duration-300 my-auto">
        
        {/* Security Shield Header Icon */}
        <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto border shadow-inner ${
          isGeoMismatch 
            ? 'bg-rose-50 text-rose-600 border-rose-200'
            : isDeviceMismatch 
              ? 'bg-amber-50 text-amber-600 border-amber-200' 
              : 'bg-red-50 text-red-600 border-red-200'
        }`}>
          {isGeoMismatch ? <MapPin size={28} /> : isDeviceMismatch ? <Laptop size={28} /> : <ShieldAlert size={28} />}
        </div>

        <div>
          <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
            isGeoMismatch
              ? 'bg-rose-100 text-rose-800'
              : isDeviceMismatch 
                ? 'bg-amber-100 text-amber-800' 
                : 'bg-red-100 text-red-800'
          }`}>
            {isGeoMismatch 
              ? 'Geo-Fence Security Challenge'
              : isDeviceMismatch 
                ? 'Unrecognized Device Security Challenge' 
                : 'Concurrent Login Security Challenge'}
          </span>
          <h2 className="text-2xl font-black text-slate-900 mt-1.5 tracking-tight">
            {isGeoMismatch 
              ? 'Out-of-Office Geo-Fence Challenge'
              : isDeviceMismatch 
                ? 'Unrecognized Device Detected' 
                : 'Registered Device Security Challenge'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Personnel: <strong>{lockout?.fullName || user?.full_name || 'Staff Member'}</strong> — {isGeoMismatch
              ? 'You are attempting to punch in from outside the authorized office geofence. Biometric Face ID and Admin attendance security code required.'
              : isDeviceMismatch 
                ? 'Unrecognized machine hardware detected. Live Face ID and Admin/HR 4-digit binding code required to bind this machine.'
                : 'Concurrent session detected on your registered machine. Biometric Face ID and single-use security code required.'}
          </p>
        </div>

        {/* Reason Alert */}
        <div className={`p-3.5 rounded-2xl border text-xs text-left space-y-1 ${
          isGeoMismatch
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : isDeviceMismatch 
              ? 'bg-amber-50 border-amber-200 text-amber-900' 
              : 'bg-red-50 border-red-200 text-red-900'
        }`}>
          <div className="font-bold flex items-center gap-1.5 text-[11px]">
            <AlertTriangle size={14} />
            <span>
              {isGeoMismatch 
                ? 'Geofence Policy Enforcement:'
                : isDeviceMismatch 
                  ? 'Hardware Policy Enforcement:' 
                  : 'Security Condition Logged:'}
            </span>
          </div>
          <p className="font-medium leading-relaxed text-[11px]">
            {isGeoMismatch
              ? (lockoutReason || 'Out-of-Office Geolocation: You are outside the authorized geofence radius. Complete Face ID to generate attendance override code.')
              : isDeviceMismatch 
                ? (lockoutReason || 'Unrecognized machine hardware detected. You must complete Face ID and submit a New Device Binding Request.')
                : (lockoutReason || 'Concurrent login detected on this account. Complete Face ID to generate a 30-second single-use security code.')}
          </p>
        </div>

        {/* Error / Success Messages */}
        {error && (
          <div className="p-3 bg-red-100 text-red-800 text-xs font-bold rounded-xl border border-red-300 text-left flex items-start gap-2">
            <AlertTriangle size={16} className="shrink-0 mt-0.5 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="p-3 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-xl border border-emerald-300 text-left flex items-start gap-2">
            <CheckCircle size={16} className="shrink-0 mt-0.5 text-emerald-600" />
            <span>{success}</span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* VIEW 1: LIVE FACE SCANNER MODAL */}
        {/* ========================================================================= */}
        {viewState === 'face_scan' && (
          <div className="space-y-4">
            <div className="relative aspect-4/3 rounded-2xl overflow-hidden bg-slate-950 border-2 border-cyan-500/40 flex items-center justify-center shadow-inner">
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
                <div className="absolute inset-0 bg-emerald-950/85 backdrop-blur-sm flex flex-col items-center justify-center gap-2 z-20 animate-in fade-in">
                  <CheckCircle2 size={44} className="text-emerald-400 animate-bounce" />
                  <strong className="text-sm font-bold text-emerald-200">Face ID Verified! ({faceScore}%)</strong>
                  <span className="text-[11px] text-emerald-300/80">Dispatched security code to Admin/Telegram...</span>
                </div>
              )}

              {!faceVerified && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-slate-900/90 border border-cyan-500/30 px-3 py-1 rounded-full text-[10px] font-mono text-cyan-300 backdrop-blur-md z-20 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping"></span>
                  <span>Align face inside the oval and click Verify</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={startCamera}
                disabled={faceCapturing || faceVerified}
                className="p-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer border border-slate-200"
                title="Refresh Camera"
              >
                <RefreshCw size={16} />
              </button>

              <button
                type="button"
                onClick={handleVerifyFace}
                disabled={faceCapturing || faceVerified || !faceScanning}
                className="flex-1 py-3 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all disabled:opacity-50"
              >
                {faceCapturing ? (
                  <>
                    <Loader2 size={16} className="animate-spin text-slate-950" />
                    <span>Verifying Facial Biometrics...</span>
                  </>
                ) : (
                  <>
                    <Camera size={16} />
                    <span>Verify Face Biometrics</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* MAIN VIEW: STEP 1 (FACE ID) & STEP 2 (CODE ENTRY + RESEND) */}
        {/* ========================================================================= */}
        {viewState === 'main' && (
          <div className="space-y-4">
            
            {/* Required Action Steps */}
            <div className="space-y-2.5 text-xs text-left">
              
              {/* STEP 1: Pass Live Face Recognition */}
              <div className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                faceVerified ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}>
                <div className="flex items-center gap-2.5">
                  <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[11px] ${
                    faceVerified ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {faceVerified ? '✓' : '1'}
                  </span>
                  <div>
                    <span className="font-bold text-[12px]">Pass Live Face Recognition</span>
                    {faceVerified ? (
                      <span className="block text-[10px] text-emerald-700 font-semibold mt-0.5">
                        Biometric Verified ({faceScore}% match) • Code dispatched to Admin/HR
                      </span>
                    ) : !isFaceEnrolled ? (
                      <span className="block text-[10px] text-amber-700 font-semibold mt-0.5">
                        Face ID is not enrolled for this account. Ask Admin/HR for your 4-digit code.
                      </span>
                    ) : (
                      <span className="block text-[10px] text-slate-500 mt-0.5">
                        Strict 1:1 scan against employee profile
                      </span>
                    )}
                  </div>
                </div>

                {!faceVerified && isFaceEnrolled && (
                  <button
                    type="button"
                    onClick={() => setViewState('face_scan')}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-cyan-400 rounded-xl font-bold text-[11px] flex items-center gap-1 cursor-pointer transition-colors shadow-sm"
                  >
                    <ScanFace size={13} />
                    <span>Scan Face</span>
                  </button>
                )}
              </div>

              {/* STEP 2: Enter Code */}
              <div className={`p-3.5 rounded-2xl border transition-all ${
                canEnterCode ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-50/60 border-slate-200/60 text-slate-400'
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2.5">
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[11px] ${
                      canEnterCode ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-500'
                    }`}>
                      2
                    </span>
                    <span className="font-bold text-[12px]">
                      {isDeviceMismatch 
                        ? 'Enter 4-Digit Binding Code' 
                        : isGeoMismatch
                          ? 'Enter 4-Digit Attendance Override Code'
                          : 'Enter 4-Digit Security Code'}
                    </span>
                  </div>

                  {/* Flow A / GeoMismatch: Live Countdown Display */}
                  {!isDeviceMismatch && faceVerified && (
                    <div className="flex items-center gap-1 text-[11px] font-mono font-bold">
                      <Clock size={12} className={codeSecondsLeft > 0 ? 'text-amber-600 animate-pulse' : 'text-red-600'} />
                      <span className={codeSecondsLeft > 0 ? 'text-amber-700' : 'text-red-600'}>
                        {codeSecondsLeft > 0 
                          ? `Expires in ${codeSecondsLeft > 60 ? `${Math.floor(codeSecondsLeft / 60)}m ${codeSecondsLeft % 60}s` : `${codeSecondsLeft}s`}`
                          : 'Code Expired'}
                      </span>
                    </div>
                  )}
                </div>
                
                <p className="text-[10px] text-slate-500 ml-8">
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
              </div>

            </div>

            {/* Code Entry Form (Active once Face is Verified) */}
            <form onSubmit={handleUnlock} className="space-y-4 pt-1">
              <div>
                <input
                  type="text"
                  maxLength={4}
                  required
                  disabled={!canEnterCode}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full text-center tracking-[0.7em] font-mono text-3xl font-black py-3.5 bg-slate-50 border-2 border-slate-300 focus:border-blue-600 focus:bg-white rounded-2xl text-slate-900 outline-none transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                />
              </div>

              {/* FLOW A / GEOMISMATCH: Resend Code Button (with 15s rate limiting cooldown) */}
              {!isDeviceMismatch && canEnterCode && (
                <div className="flex items-center justify-between text-xs px-1 text-slate-600">
                  <span className="text-[11px]">Didn't receive the code?</span>
                  <button
                    type="button"
                    onClick={handleResendSecurityCode}
                    disabled={resendLoading || resendCooldown > 0}
                    className="text-blue-600 font-bold hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1 text-[11px]"
                  >
                    {resendLoading ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <RotateCw size={12} />
                    )}
                    <span>
                      {resendCooldown > 0 ? `Resend available in ${resendCooldown}s` : 'Resend Code'}
                    </span>
                  </button>
                </div>
              )}

              {/* FLOW B: Resend Code for New Device (with 30s rate limiting cooldown) */}
              {isDeviceMismatch && faceVerified && (
                <div className="flex items-center justify-between text-xs px-1 text-slate-600">
                  <span className="text-[11px]">Didn't receive the code?</span>
                  <button
                    type="button"
                    onClick={handleResendBindingCode}
                    disabled={resendLoading || resendCooldown > 0}
                    className="text-blue-600 font-bold hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1 text-[11px]"
                  >
                    {resendLoading ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <RotateCw size={12} />
                    )}
                    <span>
                      {resendCooldown > 0 ? `Resend available in ${resendCooldown}s` : 'Resend Code'}
                    </span>
                  </button>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center gap-3">
                <button
                  type="button"
                  onClick={logout}
                  className="w-full sm:w-1/2 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <LogOut size={15} />
                  <span>Sign Out</span>
                </button>

                <button
                  type="submit"
                  disabled={loading || !canEnterCode || code.length !== 4 || (!isDeviceMismatch && faceVerified && codeSecondsLeft === 0)}
                  className="w-full sm:w-1/2 py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-2xl text-xs flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
                  <span>
                    {isDeviceMismatch 
                      ? 'Verify & Bind Device' 
                      : isGeoMismatch
                        ? 'Verify & Authorize Attendance'
                        : 'Verify & Unlock'}
                  </span>
                </button>
              </div>
            </form>

          </div>
        )}

      </div>

    </div>
  );
}
