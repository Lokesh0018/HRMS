import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2, AlertCircle, X, ScanFace, LogIn, LogOut, Sun, UserRound
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { drawFaceScannerHUD } from '../../utils/faceBiometrics';
import { Button, IconButton, Badge, cn } from '../ui';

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
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="face-attendance-title"
        className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-md sm:rounded-card"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 max-sm:px-4 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                isSuccess ? 'bg-success-50 text-success-700' : 'bg-brand-50 text-brand-500'
              )}
              aria-hidden="true"
            >
              {isCheckIn ? <LogIn size={18} /> : <LogOut size={18} />}
            </span>
            <div className="min-w-0">
              <h2 id="face-attendance-title" className="font-display text-base font-semibold leading-6 text-ink">
                {isCheckIn ? 'Check-in verification' : 'Check-out verification'}
              </h2>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-3">Face recognition</p>
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={handleClose} />
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 max-sm:px-4 py-4">
          <div className="flex items-start gap-3">
            <ScanFace size={16} className="mt-0.5 shrink-0 text-brand-500" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">Facial recognition authentication</p>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-3">
                {isEnrolled
                  ? 'Position your face squarely within the oval outline in good lighting. Identity will be confirmed automatically.'
                  : 'Face ID is not registered. Please enroll your biometric face profile in Profile / Settings before punching in.'
                }
              </p>
            </div>
          </div>

          {/* Video & Scanner HUD Viewport */}
          <div className="relative flex aspect-[4/3] w-full max-sm:max-h-[45dvh] items-center justify-center overflow-hidden rounded-card border border-line bg-brand-950">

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
                <div className="flex items-center justify-between text-[11px] font-medium text-white">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-950/75 px-2 py-0.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-brand-200" aria-hidden="true"></span>
                    Scanning
                  </span>
                  <span className="rounded-full bg-brand-950/75 px-2 py-0.5 tabular-nums">{matchScore > 0 ? `Match: ${(matchScore * 100).toFixed(0)}%` : 'Detecting...'}</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-brand-500 transition-all duration-150"
                    style={{ width: `${scanProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Success Overlay Confirmation */}
            {isSuccess && (
              <div className="absolute inset-0 flex flex-col items-center justify-center space-y-2 bg-success-700/90 text-white">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-success-700">
                  <CheckCircle2 size={26} aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold">Identity verified</p>
                <p className="text-xs text-white/85">Recording attendance...</p>
              </div>
            )}
          </div>

          {/* Error */}
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-control border border-danger-200 bg-danger-50 px-3.5 py-3 text-[13px] font-medium leading-5 text-danger-700">
              <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Tips */}
          {isEnrolled && !error && (
            <ul className="flex flex-wrap gap-2" aria-label="Scanning tips">
              <li><Badge tone="neutral" icon={Sun}>Good, even lighting</Badge></li>
              <li><Badge tone="neutral" icon={UserRound}>Face inside the oval</Badge></li>
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 max-sm:px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&>*]:h-11 [&>*]:w-full sm:[&>*]:h-9 sm:[&>*]:w-auto">
          <Button variant="secondary" onClick={handleClose}>
            Cancel
          </Button>

          <Button
            variant={isSuccess ? 'success' : 'primary'}
            icon={isSuccess ? CheckCircle2 : ScanFace}
            loading={verifying}
            onClick={handleManualCapture}
            disabled={verifying || isSuccess || !isEnrolled}
          >
            {verifying
              ? (verifyingText || 'Verifying biometrics...')
              : isSuccess
                ? 'Punching attendance...'
                : 'Verify face & punch'}
          </Button>
        </div>

      </div>
    </div>,
    document.body
  );
}
