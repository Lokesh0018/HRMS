import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera, CheckCircle2, AlertCircle, RefreshCw, X, ScanFace, Sun, UserRound
} from 'lucide-react';
import { api } from '../../api/client';
import { drawFaceScannerHUD } from '../../utils/faceBiometrics';
import { Button, IconButton, Badge } from '../ui';

export default function FaceEnrollmentModal({ isOpen, onClose, onSuccess }) {
  const [stream, setStream] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [, setScanProgress] = useState(0);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen]);

  const startCamera = async () => {
    setError('');
    setSuccess(false);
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
      setError('Camera access denied or unavailable. Please enable camera permissions to enroll your Face ID.');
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

  // Continuous HUD Animation loop
  useEffect(() => {
    if (!scanning) return;

    let progress = 0;
    const animate = () => {
      progress += 1;
      setScanProgress(progress);
      if (canvasRef.current) {
        drawFaceScannerHUD(canvasRef.current, progress, success);
      }
      animFrameRef.current = requestAnimationFrame(animate);
    };

    animFrameRef.current = requestAnimationFrame(animate);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [scanning, success]);

  const captureFrameBase64 = () => {
    if (!videoRef.current || videoRef.current.videoWidth === 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.95);
  };

  const handleCaptureAndEnroll = async () => {
    if (!videoRef.current) return;
    setError('');
    setCapturing(true);

    try {
      const imageBase64 = captureFrameBase64();
      if (!imageBase64) {
        throw new Error('Camera stream is not ready yet. Please wait a moment.');
      }

      // Submit image to backend -> InsightFace Buffalo_L
      const res = await api.post('/biometrics/enroll', { image: imageBase64 });

      // Verify persistence by querying status
      const statusRes = await api.get('/biometrics/status');
      if (!statusRes.isFaceEnrolled) {
        throw new Error('Database persistence verification failed. Please try again.');
      }

      setSuccess(true);
      setTimeout(() => {
        stopCamera();
        if (onSuccess) onSuccess(res);
        if (onClose) onClose();
      }, 1200);

    } catch (err) {
      console.error('Enrollment error:', err);
      setError(err.data?.error || err.message || 'Failed to capture facial biometrics. Please ensure your face is clearly visible.');
    } finally {
      setCapturing(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="face-enroll-title"
        className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-lg sm:rounded-card"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />

        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 max-sm:px-4 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500" aria-hidden="true">
              <ScanFace size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="face-enroll-title" className="font-display text-base font-semibold leading-6 text-ink">
                Biometric Face ID Enrollment
              </h2>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-3">
                Mandatory for device re-binding & dual-session security verification.
              </p>
            </div>
          </div>

          <IconButton
            icon={X}
            label="Close"
            size="sm"
            onClick={() => { stopCamera(); onClose(); }}
          />
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 max-sm:px-4 py-4">
          <ol className="grid grid-cols-1 gap-2 text-[13px] leading-5 text-ink-2 sm:grid-cols-3">
            <li className="flex items-start gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-semibold text-brand-600" aria-hidden="true">1</span>
              <span>Face the camera in good light</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-semibold text-brand-600" aria-hidden="true">2</span>
              <span>Center your face in the oval</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-semibold text-brand-600" aria-hidden="true">3</span>
              <span>Capture to register Face ID</span>
            </li>
          </ol>

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-control border border-danger-200 bg-danger-50 px-3.5 py-3 text-[13px] font-medium leading-5 text-danger-700">
              <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Video & Scanner Container */}
          <div className="relative flex aspect-4/3 max-sm:max-h-[45dvh] items-center justify-center overflow-hidden rounded-card border border-line bg-brand-950">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />

            {/* HUD Canvas Overlay */}
            <canvas
              ref={canvasRef}
              width={400}
              height={300}
              className="absolute inset-0 w-full h-full pointer-events-none z-10"
            />

            {/* Success Overlay */}
            {success && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-success-700/90 text-white">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-success-700">
                  <CheckCircle2 size={26} aria-hidden="true" />
                </span>
                <strong className="text-sm font-semibold">Face ID Enrolled Successfully!</strong>
                <span className="text-xs text-white/85">Profile updated in security database</span>
              </div>
            )}

            {/* Alignment Label */}
            {!success && (
              <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full max-sm:w-max max-sm:max-w-[calc(100%-1.5rem)] max-sm:whitespace-normal max-sm:rounded-2xl max-sm:text-center bg-brand-950/80 px-3 py-1 text-[11px] font-medium text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-200" aria-hidden="true"></span>
                <span>Center your face inside the dashed oval</span>
              </div>
            )}
          </div>

          {!error && !success && (
            <ul className="flex flex-wrap gap-2" aria-label="Capture tips">
              <li><Badge tone="neutral" icon={Sun}>Good, even lighting</Badge></li>
              <li><Badge tone="neutral" icon={UserRound}>Remove masks or dark glasses</Badge></li>
            </ul>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex shrink-0 items-center gap-2 border-t border-line bg-subtle px-5 max-sm:px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <IconButton
            icon={RefreshCw}
            label="Restart Camera"
            variant="secondary"
            size="lg"
            onClick={startCamera}
            disabled={capturing || success}
          />

          <Button
            size="lg"
            icon={Camera}
            loading={capturing}
            onClick={handleCaptureAndEnroll}
            disabled={capturing || success || !scanning}
            className="h-11 flex-1 sm:h-10 max-sm:min-w-0 max-sm:shrink max-sm:whitespace-normal max-sm:leading-tight"
          >
            {capturing ? 'Extracting Biometrics...' : 'Capture & Register Face ID'}
          </Button>
        </div>

      </div>
    </div>,
    document.body
  );
}
