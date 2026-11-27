import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon, Lock, KeyRound, ShieldCheck,
  Eye, EyeOff, Check, X, AlertCircle, CheckCircle,
  ScanFace, Cpu, Globe, RefreshCw, Loader2, Save
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import FaceEnrollmentModal from '../../components/modals/FaceEnrollmentModal';
import NotificationSettingsCard from '../../components/notifications/NotificationSettingsCard';

// Presentation-only helpers
const pwInputBase = 'h-10 w-full rounded-lg border bg-[#F8FAFC] pl-3 pr-10 text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:bg-white focus:ring-2';
const eyeBtn = 'absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-[#246BDE]';

function Requirement({ met, children }) {
  return (
    <li className={`flex items-center gap-2 ${met ? 'font-medium text-emerald-700' : 'text-slate-500'}`}>
      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${met ? 'bg-emerald-500 text-white' : 'border border-slate-300 bg-white'}`} aria-hidden="true">
        {met && <Check size={10} className="stroke-[3]" />}
      </span>
      <span>{children}</span>
      <span className="sr-only">{met ? '(met)' : '(not met)'}</span>
    </li>
  );
}

export default function Settings() {
  const { user, refreshUser } = useAuth();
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
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />

        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <SettingsIcon size={12} className="text-blue-300" aria-hidden="true" />
              My account
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Settings</h1>
            <p className="text-xs text-slate-300 lg:text-sm">Change your password and review your security settings.</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white">
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              {user?.role} access
            </span>
          </div>
        </div>
      </section>

      {/* ================= Content grid ================= */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">

        {/* Left column: biometrics — not shown for Admin */}
        {hasBiometrics && (
        <div className="flex flex-col gap-6 lg:col-span-7">

          {/* Biometric security & hardware binding (Staff, Intern, Accountant & HR) */}
          {(user?.role === 'Staff' || user?.role === 'Intern' || user?.role === 'Accountant' || user?.role === 'HR') && (
          <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <ScanFace size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">{user?.role === 'HR' ? 'Biometrics & Security' : 'Biometrics & Hardware Binding'}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">Face ID and device security</p>
                </div>
              </div>
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${user?.is_face_enrolled ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${user?.is_face_enrolled ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
                {user?.is_face_enrolled ? 'Face ID active' : 'Face ID pending'}
              </span>
            </div>

            <div className="space-y-4 p-4 sm:p-5">
              <p className="text-xs leading-relaxed text-slate-500">
                {user?.role === 'HR'
                  ? 'Your registered biometric facial scan is required for secure daily punch-in, punch-out, and attendance verification.'
                  : 'Your registered biometric facial scan is required to authorize replacement hardware and unlock your account during dual-device session conflicts.'}
              </p>

              <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-[#246BDE]">
                    <ScanFace size={19} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-[13px] font-semibold text-[#0F172A]">Face ID biometric profile</span>
                    <span className="block text-[11px] text-slate-500">
                      {user?.is_face_enrolled
                        ? `Registered on ${user?.face_enrolled_at ? new Date(user.face_enrolled_at).toLocaleDateString() : 'Active'}`
                        : 'Not yet enrolled'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowFaceModal(true)}
                  aria-haspopup="dialog"
                  className="inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] sm:w-auto"
                >
                  {user?.is_face_enrolled ? <RefreshCw size={15} aria-hidden="true" /> : <ScanFace size={15} aria-hidden="true" />}
                  {user?.is_face_enrolled ? 'Re-scan face' : 'Enroll now'}
                </button>
              </div>

              {user?.role === 'HR' ? (
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4">
                  <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <Cpu size={13} aria-hidden="true" />
                    <span>Hardware / device binding</span>
                  </div>
                  <span className="block text-[13px] font-semibold text-[#0F172A]">
                    Not required for HR
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    HR attendance is secured via Face Recognition and Geofence validation across all authorized devices.
                  </span>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4">
                  <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <Cpu size={13} aria-hidden="true" />
                    <span>Bound machine fingerprint</span>
                  </div>
                  <span className="block break-all font-mono text-[12px] font-semibold text-[#0F172A]">
                    {user?.bound_device_fingerprint || 'Auto-Bound on Sign-in'}
                  </span>
                </div>
              )}
            </div>
          </section>
          )}

        </div>
        )}

        {/* Right column: change password (wider when it stands alone) */}
        <div id="change-password" className={`scroll-mt-24 ${hasBiometrics ? 'lg:col-span-5' : 'lg:col-span-8 xl:col-span-7'}`}>
          <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:sticky lg:top-20">
            <div className="flex items-center gap-2.5 border-b border-slate-100 p-4 sm:p-5">
              <KeyRound size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">Change password</h2>
                <p className="mt-0.5 text-xs text-slate-500">Your new password will be used for all future sign-ins.</p>
              </div>
            </div>

            <div className="space-y-4 p-4 sm:p-5">
              {passwordFeedback.text && (
                <div
                  role={passwordFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${passwordFeedback.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
                >
                  {passwordFeedback.type === 'error'
                    ? <AlertCircle size={16} className="shrink-0 text-rose-600" aria-hidden="true" />
                    : <CheckCircle size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />}
                  <span>{passwordFeedback.text}</span>
                </div>
              )}

              <form onSubmit={handlePasswordSubmit} className="space-y-4">

                {/* Current password */}
                <div>
                  <label htmlFor="settings-current-password" className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-700">
                    Current password<span className="text-rose-500" aria-hidden="true">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="settings-current-password"
                      type={showCurrent ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        if (passwordFeedback.text) setPasswordFeedback({ type: '', text: '' });
                      }}
                      placeholder="Enter current password"
                      className={`${pwInputBase} ${
                        currentStatus === 'valid'
                          ? 'border-emerald-400 focus:border-emerald-500 focus:ring-emerald-500/15'
                          : currentStatus === 'invalid'
                          ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-500/15'
                          : 'border-slate-200 focus:border-[#246BDE] focus:ring-[#246BDE]/15'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrent(!showCurrent)}
                      aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                      className={eyeBtn}
                    >
                      {showCurrent ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                    </button>
                  </div>

                  {/* Live current password verification feedback */}
                  <div aria-live="polite">
                    {currentStatus === 'checking' && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                        <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden="true" />
                        <span>Checking current password...</span>
                      </div>
                    )}
                    {currentStatus === 'valid' && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                        <Check size={13} className="shrink-0 stroke-[3] text-emerald-600" aria-hidden="true" />
                        <span>Current password is correct</span>
                      </div>
                    )}
                    {currentStatus === 'invalid' && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-rose-700">
                        <X size={13} className="shrink-0 stroke-[3] text-rose-600" aria-hidden="true" />
                        <span>Current password is incorrect</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* New password */}
                <div>
                  <label htmlFor="settings-new-password" className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-700">
                    New password<span className="text-rose-500" aria-hidden="true">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="settings-new-password"
                      type={showNew ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter a strong new password"
                      className={`${pwInputBase} border-slate-200 focus:border-[#246BDE] focus:ring-[#246BDE]/15`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew(!showNew)}
                      aria-label={showNew ? 'Hide new password' : 'Show new password'}
                      className={eyeBtn}
                    >
                      {showNew ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                {/* Password requirements checklist */}
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
                  <span className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <ShieldCheck size={13} className="text-[#246BDE]" aria-hidden="true" />
                    Password requirements
                  </span>
                  <ul className="grid grid-cols-1 gap-1.5 text-[12px] sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                    <Requirement met={hasMinLength}>Minimum 8 characters</Requirement>
                    <Requirement met={hasUppercase}>At least 1 uppercase letter (A-Z)</Requirement>
                    <Requirement met={hasNumber}>At least 1 number (0-9)</Requirement>
                    <Requirement met={hasSpecial}>At least 1 special character (!@#$%^&amp;*)</Requirement>
                  </ul>
                </div>

                {/* Confirm password */}
                <div>
                  <label htmlFor="settings-confirm-password" className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-700">
                    Confirm new password<span className="text-rose-500" aria-hidden="true">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="settings-confirm-password"
                      type={showConfirm ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className={`${pwInputBase} ${confirmPassword && !isMatch ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-500/15' : 'border-slate-200 focus:border-[#246BDE] focus:ring-[#246BDE]/15'}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm(!showConfirm)}
                      aria-label={showConfirm ? 'Hide password confirmation' : 'Show password confirmation'}
                      className={eyeBtn}
                    >
                      {showConfirm ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                    </button>
                  </div>
                  {confirmPassword && !isMatch && (
                    <span className="mt-1.5 block text-[11px] font-semibold text-rose-600">Passwords do not match</span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={passwordLoading || currentStatus !== 'valid' || !isPasswordValid || !isMatch}
                  className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-[#246BDE]"
                >
                  {passwordLoading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
                  <span>Update password</span>
                </button>
              </form>
            </div>
          </section>
        </div>

      </div>

      {/* Biometric Face Modal (Staff, Intern, Accountant & HR) */}
      {/* Push alerts for this browser (everyone, incl. Admin) */}
      <NotificationSettingsCard />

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
