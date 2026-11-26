import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon, Lock, KeyRound, ShieldCheck,
  Eye, EyeOff, Check, X, AlertCircle, CheckCircle,
  ScanFace, Cpu, Globe, RefreshCw, Loader2, Save
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { api } from '../../api/client';
import FaceEnrollmentModal from '../../components/modals/FaceEnrollmentModal';

export default function Settings() {
  const { user, refreshUser } = useAuth();
  const { themeConfig } = useTheme();
  const hasBiometrics = ['Staff', 'Intern', 'Accountant', 'HR'].includes(user?.role);

  // Password Form State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState({ type: '', text: '' });

  // Current Password Live Verification State ('idle' | 'checking' | 'valid' | 'invalid')
  const [currentStatus, setCurrentStatus] = useState('idle');
  const [currentFeedback, setCurrentFeedback] = useState('');

  // Face ID Modal State
  const [showFaceModal, setShowFaceModal] = useState(false);

  // Debounced Current Password Live Verification
  useEffect(() => {
    if (!currentPassword || !currentPassword.trim()) {
      setCurrentStatus('idle');
      setCurrentFeedback('');
      return;
    }

    setCurrentStatus('checking');
    let isCancelled = false;

    const timer = setTimeout(async () => {
      try {
        const res = await api.post('/auth/verify-current-password', {
          currentPassword
        });
        if (isCancelled) return;

        if (res && res.valid === true) {
          setCurrentStatus('valid');
          setCurrentFeedback('Current password is correct');
        } else {
          setCurrentStatus('invalid');
          setCurrentFeedback('Current password is incorrect');
        }
      } catch (err) {
        if (isCancelled) return;
        setCurrentStatus('invalid');
        setCurrentFeedback('Current password is incorrect');
      }
    }, 600);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [currentPassword]);

  // Header "Change password" shortcut: /settings#change-password scrolls to the form
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== '#change-password') return undefined;
    // Wait for the layout's scroll-to-top on route change to finish first
    const t = setTimeout(() => {
      const el = document.getElementById('change-password');
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.querySelector('input')?.focus({ preventScroll: true });
    }, 400);
    return () => clearTimeout(t);
  }, [hash]);

  // Password Requirements Checker
  const hasMinLength = newPassword.length >= 8;
  const hasUppercase = /[A-Z]/.test(newPassword);
  const hasNumber = /\d/.test(newPassword);
  const hasSpecial = /[!@#$%^&*]/.test(newPassword);
  const isPasswordValid = hasMinLength && hasUppercase && hasNumber && hasSpecial;
  const isMatch = newPassword && newPassword === confirmPassword;

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordFeedback({ type: 'error', text: 'Please fill in all password fields.' });
      return;
    }

    if (currentStatus !== 'valid') {
      setPasswordFeedback({ type: 'error', text: 'Current password is incorrect.' });
      return;
    }

    if (!isPasswordValid) {
      setPasswordFeedback({ type: 'error', text: 'New password does not meet security requirements.' });
      return;
    }

    if (!isMatch) {
      setPasswordFeedback({ type: 'error', text: 'New password and confirmation password do not match.' });
      return;
    }

    setPasswordLoading(true);
    setPasswordFeedback({ type: '', text: '' });

    try {
      const res = await api.post('/auth/change-password', {
        currentPassword,
        newPassword
      });

      setPasswordFeedback({ type: 'success', text: res.message || 'Password changed successfully!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setCurrentStatus('idle');
      setCurrentFeedback('');
    } catch (err) {
      setPasswordFeedback({ type: 'error', text: err.message || 'Failed to update password.' });
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-5xl mx-auto pb-12">

      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <div className="p-2 rounded-xl" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <SettingsIcon size={20} />
            </div>
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              System Preferences & Security
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Workspace Settings
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1">
            Reset your account password and review your security settings.
          </p>
        </div>

        <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 rounded-2xl border border-slate-200">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          <span className="text-xs font-bold text-slate-700">{user?.role} Access</span>
        </div>
      </div>

      {/* 2-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">

        {/* Left Column: Biometrics (7 Cols) — not shown for Admin */}
        {hasBiometrics && (
        <div className="lg:col-span-7 space-y-8">

          {/* SECTION 2: BIOMETRIC SECURITY & HARDWARE BINDING (Staff, Intern, Accountant & HR) */}
          {(user?.role === 'Staff' || user?.role === 'Intern' || user?.role === 'Accountant' || user?.role === 'HR') && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-100 shadow-sm space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ScanFace size={18} style={{ color: themeConfig.primary }} />
                <h2 className="text-base font-bold text-slate-900">{user?.role === 'HR' ? 'Biometrics & Security' : 'Biometrics & Hardware Binding'}</h2>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${user?.is_face_enrolled ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'
                }`}>
                {user?.is_face_enrolled ? 'Face ID Active' : 'Face ID Pending'}
              </span>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              {user?.role === 'HR'
                ? 'Your registered biometric facial scan is required for secure daily punch-in, punch-out, and attendance verification.'
                : 'Your registered biometric facial scan is required to authorize replacement hardware and unlock your account during dual-device session conflicts.'}
            </p>

            <div className="space-y-3 text-xs">
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <ScanFace size={16} className="text-cyan-600" />
                  <div>
                    <span className="font-bold text-slate-900 block">Face ID Biometric Profile</span>
                    <span className="text-[11px] text-slate-500 font-mono">
                      {user?.is_face_enrolled
                        ? `Registered on ${user?.face_enrolled_at ? new Date(user.face_enrolled_at).toLocaleDateString() : 'Active'}`
                        : 'Not yet enrolled'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowFaceModal(true)}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-cyan-300 rounded-xl text-xs font-bold cursor-pointer transition-colors shadow-xs"
                >
                  {user?.is_face_enrolled ? 'Re-Scan Face' : 'Enroll Now'}
                </button>
              </div>

              {user?.role === 'HR' ? (
                <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                  <div className="flex items-center gap-2 text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-1">
                    <Cpu size={13} />
                    <span>Hardware / Device Binding</span>
                  </div>
                  <span className="font-bold text-slate-800 text-xs block">
                    Not Required for HR
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    HR attendance is secured via Face Recognition and Geofence validation across all authorized devices.
                  </span>
                </div>
              ) : (
                <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                  <div className="flex items-center gap-2 text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-1">
                    <Cpu size={13} />
                    <span>Bound Machine Fingerprint</span>
                  </div>
                  <span className="font-mono text-slate-800 font-bold text-[11px] break-all block">
                    {user?.bound_device_fingerprint || 'Auto-Bound on Sign-in'}
                  </span>
                </div>
              )}
            </div>
          </div>
          )}

        </div>
        )}

        {/* Right Column: Change Password (5 Cols; wider when it stands alone) */}
        <div id="change-password" className={`scroll-mt-24 ${hasBiometrics ? 'lg:col-span-5' : 'lg:col-span-8 xl:col-span-7'}`}>
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-100 shadow-sm space-y-5 sticky top-20">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <KeyRound size={18} style={{ color: themeConfig.primary }} />
              <h2 className="text-base font-bold text-slate-900">Change Account Password</h2>
            </div>

            <p className="text-xs text-slate-500">
              Update your permanent login password. Once changed, your new password will be active on all subsequent sign-ins.
            </p>

            {passwordFeedback.text && (
              <div className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 ${passwordFeedback.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                }`}>
                {passwordFeedback.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle size={16} />}
                <span>{passwordFeedback.text}</span>
              </div>
            )}

            <form onSubmit={handlePasswordSubmit} className="space-y-4 text-xs">

              {/* Current Password */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Current Password *</label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      if (passwordFeedback.text) setPasswordFeedback({ type: '', text: '' });
                    }}
                    placeholder="Enter current password..."
                    className={`w-full p-3 pr-10 bg-slate-50 border rounded-xl outline-none font-semibold text-slate-900 focus:bg-white transition-all ${
                      currentStatus === 'valid'
                        ? 'border-emerald-500 focus:border-emerald-600 bg-emerald-50/20'
                        : currentStatus === 'invalid'
                        ? 'border-red-400 focus:border-red-500 bg-red-50/20'
                        : 'border-slate-200 focus:border-blue-600'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent(!showCurrent)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showCurrent ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>

                {/* Live Current Password Verification Feedback */}
                {currentStatus === 'checking' && (
                  <div className="flex items-center gap-1.5 text-slate-400 font-semibold text-[11px] mt-1.5 animate-in fade-in">
                    <Loader2 size={12} className="animate-spin text-slate-400 shrink-0" />
                    <span>Checking current password...</span>
                  </div>
                )}
                {currentStatus === 'valid' && (
                  <div className="flex items-center gap-1.5 text-emerald-600 font-bold text-[11px] mt-1.5 animate-in fade-in">
                    <Check size={13} className="text-emerald-500 stroke-[3] shrink-0" />
                    <span>✓ Current password is correct</span>
                  </div>
                )}
                {currentStatus === 'invalid' && (
                  <div className="flex items-center gap-1.5 text-red-600 font-bold text-[11px] mt-1.5 animate-in fade-in">
                    <X size={13} className="text-red-500 stroke-[3] shrink-0" />
                    <span>✕ Current password is incorrect</span>
                  </div>
                )}
              </div>

              {/* New Password */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">New Password *</label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter strong new password..."
                    className="w-full p-3 pr-10 bg-slate-50 border border-slate-200 rounded-xl outline-none font-semibold text-slate-900 focus:bg-white focus:border-blue-600 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew(!showNew)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showNew ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {/* Password Requirements Checklist */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1.5 text-[11px]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Security Criteria:</span>
                <div className={`flex items-center gap-1.5 ${hasMinLength ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${hasMinLength ? 'bg-emerald-500' : 'bg-slate-300'}`}></span>
                  <span>Minimum 8 characters</span>
                </div>
                <div className={`flex items-center gap-1.5 ${hasUppercase ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${hasUppercase ? 'bg-emerald-500' : 'bg-slate-300'}`}></span>
                  <span>At least 1 uppercase letter (A-Z)</span>
                </div>
                <div className={`flex items-center gap-1.5 ${hasNumber ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${hasNumber ? 'bg-emerald-500' : 'bg-slate-300'}`}></span>
                  <span>At least 1 number (0-9)</span>
                </div>
                <div className={`flex items-center gap-1.5 ${hasSpecial ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${hasSpecial ? 'bg-emerald-500' : 'bg-slate-300'}`}></span>
                  <span>At least 1 special character (!@#$%^&*)</span>
                </div>
              </div>

              {/* Confirm Password */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Confirm New Password *</label>
                <div className="relative">
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password..."
                    className="w-full p-3 pr-10 bg-slate-50 border border-slate-200 rounded-xl outline-none font-semibold text-slate-900 focus:bg-white focus:border-blue-600 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm(!showConfirm)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showConfirm ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {confirmPassword && !isMatch && (
                  <span className="text-[10px] text-red-500 font-bold mt-1 block">Passwords do not match</span>
                )}
              </div>

              <button
                type="submit"
                disabled={passwordLoading || currentStatus !== 'valid' || !isPasswordValid || !isMatch}
                className="w-full py-3.5 text-white font-bold rounded-2xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                style={{ backgroundColor: themeConfig.primary }}
              >
                {passwordLoading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                <span>Update Password</span>
              </button>
            </form>
          </div>
        </div>

      </div>

      {/* Biometric Face Modal (Staff, Intern, Accountant & HR) */}
      {(user?.role === 'Staff' || user?.role === 'Intern' || user?.role === 'Accountant' || user?.role === 'HR') && (
        <FaceEnrollmentModal
          isOpen={showFaceModal}
          onClose={() => setShowFaceModal(false)}
          onSuccess={() => {
            setShowFaceModal(false);
            refreshUser();
          }}
          user={user}
        />
      )}

    </div>
  );
}
