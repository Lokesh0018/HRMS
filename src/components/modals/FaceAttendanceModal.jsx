import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  Camera, ShieldCheck, CheckCircle2, AlertCircle,
  RefreshCw, Sparkles, X, Loader2, ScanFace, LogIn, LogOut
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { drawFaceScannerHUD } from '../../utils/faceBiometrics';

export default function FaceAttendanceModal({ isOpen, mode = 'check-in', onClose, onSuccess }) {
  const { user } = useAuth();

  const [stream, setStream] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyingText, setVerifyingText] = useState('');
  const [matchScore, setMatchScore] = useState(0);
  const [error, setError] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);
  const consecutiveMatchesRef = useRef(0);

  const isCheckIn = mode === 'check-in';
  const isEnrolled = Boolean(user?.is_face_enrolled);

  useEffect(() => {
    if (isOpen) {
      setIsSuccess(false);
      setMatchScore(0);
      setVerifying(false);
      setVerifyingText('');
      if (!isEnrolled) {
        setError('Face ID is not registered. Please enroll your biometric face profile in Profile / Settings before punching in.');
      } else {
        setError('');
      }
      startCamera();
    } else {
      stopCamera();
      setIsSuccess(false);
      setMatchScore(0);
      setVerifying(false);
      setVerifyingText('');
    }
    return () => stopCamera();
  }, [isOpen, mode, user, isEnrolled]);

  const startCamera = async () => {
    setIsSuccess(false);
    setMatchScore(0);
    consecutiveMatchesRef.current = 0;

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
      });
      setStream(mediaStream);
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        videoRef.current.play();
      }
      setScanning(true);
    } catch (err) {
      console.error('Camera access error:', err);
      setError('Camera access denied or unavailable. Please allow webcam permissions in your browser to verify your facial biometrics.');
    }
  };

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }
    setScanning(false);
  };

  const captureFrameBase64 = () => {
    if (!videoRef.current || videoRef.current.videoWidth === 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.95);
  };

  // Continuous Scan & Match Loop
  useEffect(() => {
    if (!scanning) return;

    let progress = 0;
    const loop = () => {
      progress += 1;
      setScanProgress(progress);

      if (canvasRef.current) {
        drawFaceScannerHUD(canvasRef.current, progress, isSuccess);
      }

      animFrameRef.current = requestAnimationFrame(loop);
    };

    animFrameRef.current = requestAnimationFrame(loop);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [scanning, isSuccess]);

  const handleManualCapture = async () => {
    if (!videoRef.current) return;
    setError('');

    // Pre-flight check: Unenrolled user must never call verification or enrollment
    if (!isEnrolled) {
      setError('Face ID is not registered. Please enroll your biometric face profile in Profile / Settings before punching in.');
      return;
    }

    setVerifying(true);

    try {
      const frames = [];

      // Frame 1
      setVerifyingText('Verifying face 1 of 3...');
      const f1 = captureFrameBase64();
      if (!f1) throw new Error('Camera is still loading. Please wait a moment.');
      frames.push(f1);

      await new Promise(r => setTimeout(r, 250));

      // Frame 2
      setVerifyingText('Verifying face 2 of 3...');
      const f2 = captureFrameBase64();
      if (!f2) throw new Error('Camera is still loading. Please wait a moment.');
      frames.push(f2);

      await new Promise(r => setTimeout(r, 250));

      // Frame 3
      setVerifyingText('Verifying face 3 of 3...');
      const f3 = captureFrameBase64();
      if (!f3) throw new Error('Camera is still loading. Please wait a moment.');
      frames.push(f3);

      // Server-Authoritative Multi-Frame Verification against authenticated user's enrolled template
      const res = await api.post('/biometrics/verify-face', {
        images: frames,
        image: frames[0]
      });

      if (res.verified) {
        setIsSuccess(true);
        setMatchScore(res.similarityScore ? Math.round(res.similarityScore * 100) : 90);

        setTimeout(() => {
          stopCamera();
          if (onSuccess) {
            onSuccess({ 
              faceVerified: true, 
              images: frames, 
              image: frames[0], 
              similarityScore: res.similarityScore 
            });
          }
          if (onClose) onClose();
        }, 1200);
      } else {
        setError(res.error || res.reason || 'Biometric identity could not be confirmed. Please try again.');
      }
    } catch (err) {
      console.error('Face verification error:', err);
      if (err.status === 423) {
        if (onClose) onClose();
        return;
      }
      const specificMsg = err.data?.error || err.data?.reason || err.message;
      setError(specificMsg || 'Biometric identity could not be confirmed. Please try again.');
    } finally {
      setVerifying(false);
      setVerifyingText('');
    }
  };

  if (!isOpen) return null;

  const handleClose = () => {
    stopCamera();
    if (onClose) onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="face-attendance-title"
        className="shm-menu flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl"
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 px-5 py-4 text-white sm:px-6"
          style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ring-1 ${isSuccess ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-400/30' : 'bg-white/10 text-white ring-white/15'}`}>
              {isCheckIn ? <LogIn size={18} /> : <LogOut size={18} />}
            </span>
            <div className="min-w-0">
              <h3 id="face-attendance-title" className="font-display text-lg font-bold leading-tight">
                {isCheckIn ? 'Check-in verification' : 'Check-out verification'}
              </h3>
              <p className="text-xs text-slate-300">Face recognition</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-3">
            <ScanFace size={16} className="mt-0.5 shrink-0 text-[#246BDE]" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0F172A]">Facial recognition authentication</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                {isEnrolled
                  ? 'Position your face squarely within the oval outline in good lighting. Identity will be confirmed automatically.'
                  : 'Face ID is not registered. Please enroll your biometric face profile in Profile / Settings before punching in.'
                }
              </p>
            </div>
          </div>

          {/* Video & Scanner HUD Viewport */}
          <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-xl border border-[#1E3A6E] bg-[#07152F]">

            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover -scale-x-100"
            />

            {/* Animated Biometric HUD Canvas */}
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none"
            />

            {/* Scanner Overlay HUD */}
            {scanning && !isSuccess && (
              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3">
                <div className="flex items-center justify-between text-[11px] font-semibold text-white">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#07152F]/70 px-2 py-0.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#60A5FA]"></span>
                    Scanning
                  </span>
                  <span className="rounded-full bg-[#07152F]/70 px-2 py-0.5 tabular-nums">{matchScore > 0 ? `Match: ${(matchScore * 100).toFixed(0)}%` : 'Detecting...'}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full bg-[#246BDE] transition-all duration-150"
                    style={{ width: `${scanProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Success Overlay Confirmation */}
            {isSuccess && (
              <div className="absolute inset-0 flex flex-col items-center justify-center space-y-2 bg-emerald-950/80 text-white backdrop-blur-xs">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-white">
                  <CheckCircle2 size={26} />
                </div>
                <p className="text-sm font-semibold">Identity verified</p>
                <p className="text-[11px] text-emerald-200">Recording attendance...</p>
              </div>
            )}

            {/* Error Overlay */}
            {error && (
              <div role="alert" className="absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-lg border border-rose-400/40 bg-rose-950/90 px-3 py-2.5 text-rose-100 backdrop-blur-xs">
                <AlertCircle size={15} className="shrink-0 text-rose-300" />
                <span className="text-[11px] font-medium leading-tight">{error}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#246BDE]"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleManualCapture}
            disabled={verifying || isSuccess || !isEnrolled}
            className={`inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold text-white focus-visible:outline-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-50 ${isSuccess ? 'bg-emerald-600' : 'bg-[#246BDE] hover:bg-[#1A56B7]'}`}
          >
            {verifying ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{verifyingText || 'Verifying biometrics...'}</span>
              </>
            ) : isSuccess ? (
              <>
                <CheckCircle2 size={16} />
                <span>Punching attendance...</span>
              </>
            ) : (
              <>
                <ScanFace size={16} />
                <span>Verify face & punch</span>
              </>
            )}
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
}
