import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  Camera, ShieldCheck, CheckCircle2, AlertCircle, 
  RefreshCw, Sparkles, X, Loader2, ScanFace, LogIn, LogOut
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { drawFaceScannerHUD } from '../../utils/faceBiometrics';

export default function FaceAttendanceModal({ isOpen, mode = 'check-in', onClose, onSuccess }) {
  const { user } = useAuth();
  const { themeConfig } = useTheme();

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

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md overflow-y-auto animate-in fade-in duration-300">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 relative overflow-hidden my-auto">
        
        {/* Ambient Top Glow */}
        <div 
          className="absolute -top-12 -right-12 w-48 h-48 rounded-full blur-3xl opacity-20 pointer-events-none"
          style={{ background: isSuccess ? '#10b981' : themeConfig.primary }}
        />

        {/* Modal Header */}
        <div className="flex items-start justify-between relative z-10">
          <div className="flex items-center gap-3">
            <div 
              className="p-3 rounded-2xl shadow-xs" 
              style={{ backgroundColor: isSuccess ? '#dcfce7' : themeConfig.light, color: isSuccess ? '#15803d' : themeConfig.primary }}
            >
              {isCheckIn ? <LogIn size={22} /> : <LogOut size={22} />}
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest block" style={{ color: themeConfig.primary }}>
                Biometric Facial Recognition
              </span>
              <h3 className="text-lg font-black text-slate-950 tracking-tight">
                {isCheckIn ? 'Check-In Verification' : 'Check-Out Verification'}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              if (onClose) onClose();
            }}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Instructions */}
        <div className="p-3 bg-slate-50 border border-slate-100 rounded-2xl text-xs text-slate-600 space-y-1">
          <p className="font-bold text-slate-800 flex items-center gap-1.5">
            <ScanFace size={15} style={{ color: themeConfig.primary }} />
            <span>Facial Recognition Authentication</span>
          </p>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            {isEnrolled 
              ? 'Position your face squarely within the oval outline in good lighting. Identity will be confirmed automatically.'
              : 'Face ID is not registered. Please enroll your biometric face profile in Profile / Settings before punching in.'
            }
          </p>
        </div>

        {/* Video & Scanner HUD Viewport */}
        <div className="relative w-full aspect-[4/3] bg-slate-950 rounded-2xl overflow-hidden border-2 border-slate-800 shadow-inner flex items-center justify-center">
          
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
            <div className="absolute inset-0 border-2 border-cyan-400/30 rounded-2xl pointer-events-none flex flex-col justify-between p-3">
              <div className="flex justify-between items-center text-[10px] font-mono text-cyan-400">
                <span className="flex items-center gap-1 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
                  SCANNING
                </span>
                <span>{matchScore > 0 ? `MATCH: ${(matchScore * 100).toFixed(0)}%` : 'DETECTING...'}</span>
              </div>
              <div className="w-full bg-slate-800/80 rounded-full h-1.5 overflow-hidden">
                <div 
                  className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-150"
                  style={{ width: `${scanProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Success Overlay Confirmation */}
          {isSuccess && (
            <div className="absolute inset-0 bg-emerald-950/80 backdrop-blur-xs flex flex-col items-center justify-center text-white space-y-2 animate-in zoom-in-95 duration-200">
              <div className="w-12 h-12 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/50">
                <CheckCircle2 size={28} />
              </div>
              <p className="font-black text-sm">Identity Verified!</p>
              <p className="text-[11px] text-emerald-300 font-medium">Recording telemetry...</p>
            </div>
          )}

          {/* Error Overlay */}
          {error && (
            <div className="absolute inset-x-3 bottom-3 p-2.5 bg-rose-950/90 border border-rose-500/50 rounded-xl text-rose-200 text-xs flex items-center gap-2 backdrop-blur-xs animate-in slide-in-from-bottom-2">
              <AlertCircle size={15} className="text-rose-400 shrink-0" />
              <span className="leading-tight text-[11px] font-medium">{error}</span>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              if (onClose) onClose();
            }}
            className="w-1/3 py-3 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold text-xs text-slate-700 cursor-pointer transition-colors"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleManualCapture}
            disabled={verifying || isSuccess || !isEnrolled}
            className="w-2/3 py-3 rounded-2xl text-white font-black text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-102 active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: isSuccess ? '#10b981' : themeConfig.gradient }}
          >
            {verifying ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{verifyingText || 'Verifying Biometrics...'}</span>
              </>
            ) : isSuccess ? (
              <>
                <CheckCircle2 size={16} />
                <span>Punching Attendance...</span>
              </>
            ) : (
              <>
                <ScanFace size={16} />
                <span>Verify Face & Punch</span>
              </>
            )}
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
}
