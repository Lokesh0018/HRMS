import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera, ShieldCheck, CheckCircle2, AlertCircle,
  RefreshCw, Sparkles, X, Loader2, ScanFace
} from 'lucide-react';
import { api } from '../../api/client';
import { extractFaceVector, averageFaceVectors, drawFaceScannerHUD } from '../../utils/faceBiometrics';

export default function FaceEnrollmentModal({ isOpen, onClose, onSuccess, user }) {
  const [stream, setStream] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);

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
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-300">
      <div className="bg-slate-900 border border-cyan-500/30 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-6 relative overflow-hidden text-white my-auto">

        {/* Ambient Glow */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl -z-10 pointer-events-none"></div>

        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
              <ScanFace size={24} />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight text-slate-100 flex items-center gap-2">
                <span>Biometric Face ID Enrollment</span>
                <Sparkles size={16} className="text-cyan-400" />
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Mandatory for device re-binding & dual-session security verification.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => { stopCamera(); onClose(); }}
            className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-2xl text-xs text-red-400 flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Video & Scanner Container */}
        <div className="relative aspect-4/3 rounded-2xl overflow-hidden bg-slate-950 border border-cyan-500/20 flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover scale-x-[-1]"
          />

          {/* Futuristic HUD Canvas Overlay */}
          <canvas
            ref={canvasRef}
            width={400}
            height={300}
            className="absolute inset-0 w-full h-full pointer-events-none z-10"
          />

          {/* Success Overlay */}
          {success && (
            <div className="absolute inset-0 bg-emerald-950/80 backdrop-blur-sm flex flex-col items-center justify-center gap-2 z-20 animate-in fade-in">
              <CheckCircle2 size={48} className="text-emerald-400 animate-bounce" />
              <strong className="text-sm font-bold text-emerald-200">Face ID Enrolled Successfully!</strong>
              <span className="text-[11px] text-emerald-300/80">Profile updated in security database</span>
            </div>
          )}

          {/* Alignment Label */}
          {!success && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-slate-900/90 border border-cyan-500/30 px-3 py-1 rounded-full text-[10px] font-mono text-cyan-300 backdrop-blur-md z-20 flex items-center gap-1.5 shadow-lg">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping"></span>
              <span>Center your face inside the dashed oval</span>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={startCamera}
            disabled={capturing || success}
            className="p-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer border border-slate-700"
            title="Restart Camera"
          >
            <RefreshCw size={18} />
          </button>

          <button
            type="button"
            onClick={handleCaptureAndEnroll}
            disabled={capturing || success || !scanning}
            className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-lg shadow-cyan-500/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {capturing ? (
              <>
                <Loader2 size={16} className="animate-spin text-slate-950" />
                <span>Extracting Biometrics...</span>
              </>
            ) : (
              <>
                <Camera size={16} />
                <span>Capture & Register Face ID</span>
              </>
            )}
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
}
