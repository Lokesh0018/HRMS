import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Lock, Save, Loader2, CheckCircle, AlertCircle, Eye, EyeOff, KeyRound, ShieldAlert, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { api } from '../../api/client';
import { buttonClass } from '../../components/ui';
import './auth.css';

export default function UpdatePassword() {
  const [searchParams] = useSearchParams();
  const rawToken = searchParams.get('token');
  const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  
  const [verifying, setVerifying] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [targetUser, setTargetUser] = useState(null);

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const navigate = useNavigate();

  useEffect(() => {
    verifyTokenOnLoad();
  }, [token]);

  const verifyTokenOnLoad = async () => {
    if (!token) {
      setVerifying(false);
      setTokenValid(false);
      setMessage({
        type: 'error',
        text: 'Invalid or missing password reset token. Please request a new password recovery link from the login page.'
      });
      return;
    }

    setVerifying(true);
    try {
      const res = await api.get(`/auth/verify-reset-token/${encodeURIComponent(token)}`);
      if (res.valid) {
        setTokenValid(true);
        setTargetUser(res);
      } else {
        setTokenValid(false);
        setMessage({
          type: 'error',
          text: res.error || 'Password reset link is invalid or has expired.'
        });
      }
    } catch (err) {
      setTokenValid(false);
      setMessage({
        type: 'error',
        text: err.message || 'Password reset link has expired or has already been used. Please request a new reset link.'
      });
    } finally {
      setVerifying(false);
    }
  };

  const validatePassword = (pwd) => {
    const regex = /^(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])[A-Za-z\d!@#$%^&*]{8,}$/;
    return regex.test(pwd);
  };

  const handlePasswordUpdate = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage({ type: '', text: '' });

    if (password !== confirmPassword) {
      setMessage({ type: 'error', text: 'Passwords do not match! Please confirm identical passwords.' });
      setLoading(false);
      return;
    }

    if (!validatePassword(password)) {
      setMessage({ 
        type: 'error', 
        text: 'Password must be at least 8 characters long and include 1 uppercase letter, 1 number, and 1 special symbol (!@#$%^&*).' 
      });
      setLoading(false);
      return;
    }

    try {
      const res = await api.post('/auth/reset-password', {
        token,
        newPassword: password
      });

      setMessage({ type: 'success', text: res.message || 'Password updated successfully! Redirecting to login...' });
      setTimeout(() => {
        navigate('/auth');
      }, 2000);
    } catch (error) {
      setMessage({ type: 'error', text: error.message || 'Failed to update password. Please request a new reset link.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="shm-auth flex min-h-dvh flex-col overflow-x-hidden bg-canvas text-ink selection:bg-brand-500 selection:text-white">

      {/* Navy brand band */}
      <header className="shm-mhead relative overflow-hidden px-5 pb-16 pt-6 text-white sm:px-10 sm:pb-20 sm:pt-8">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="shm-bg-blob is-a" />
        </div>
        <div className="relative mx-auto flex max-w-[440px] items-center gap-3.5">
          <span className="inline-flex h-[38px] w-[38px] shrink-0 rounded-full bg-white">
            <img src="/logo.webp" alt="SHM HRMS logo" width={38} height={38} className="h-full w-full rounded-full object-contain" />
          </span>
          <div className="min-w-0 leading-none">
            <p className="shm-brand-name truncate">SHM Technologies</p>
            <p className="shm-brand-sub mt-[7px]">HRMS Portal</p>
          </div>
        </div>
      </header>

      <main className="-mt-10 flex flex-1 items-start justify-center px-4 pb-10 sm:px-10">
        <div className="shm-card shm-rise relative z-10 w-full max-w-[440px] p-5 sm:p-8">

          <span className="shm-step-icon is-blue" aria-hidden="true">
            <KeyRound size={20} />
          </span>
          <p className="shm-eyebrow text-brand-500">Account recovery</p>
          <h1 className="shm-h2 font-serif mt-2">Create new password</h1>
          <p className="shm-lede mt-2">SHM Technologies identity security</p>

          {verifying ? (
            <div className="mt-7 space-y-4" role="status" aria-live="polite">
              <div className="h-16 animate-pulse rounded-control bg-muted motion-reduce:animate-none" />
              <div className="h-[50px] animate-pulse rounded-control bg-muted motion-reduce:animate-none" />
              <div className="h-[50px] animate-pulse rounded-control bg-muted motion-reduce:animate-none" />
              <p className="flex items-center justify-center gap-2 text-[13px] font-medium text-ink-3">
                <Loader2 size={15} className="animate-spin text-brand-500 motion-reduce:animate-none" aria-hidden="true" />
                <span>Validating secure reset token...</span>
              </p>
            </div>
          ) : !tokenValid ? (
            <div className="shm-fade-in mt-7 space-y-6">
              <div role="alert" className="flex items-start gap-3 rounded-control border border-danger-200 bg-danger-50 p-4 max-sm:p-3.5">
                <ShieldAlert size={18} className="mt-0.5 shrink-0 text-danger-700" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-danger-700">Invalid or expired link</p>
                  <p className="break-words text-sm leading-relaxed text-ink-2">
                    {message.text || 'This password reset link is invalid, has expired, or has already been used.'}
                  </p>
                </div>
              </div>

              <Link
                to="/auth"
                className={buttonClass({ variant: 'secondary', size: 'lg', className: 'shm-btn' })}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>Return to Login / Request New Link</span>
              </Link>
            </div>
          ) : (
            <div className="shm-fade-in mt-7 space-y-5">
              {targetUser && (
                <div className="rounded-control border border-line bg-subtle px-4 py-3">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-4">Target account</span>
                  <p className="mt-1 break-words text-sm font-semibold text-ink">{targetUser.fullName || targetUser.email}</p>
                  <p className="break-all text-[13px] text-ink-3">{targetUser.email}</p>
                </div>
              )}

              {message.text && (
                <div
                  role={message.type === 'error' ? 'alert' : 'status'}
                  className={`flex items-start gap-2.5 rounded-control border px-3.5 py-3 text-sm leading-relaxed ${
                    message.type === 'error' ? 'border-danger-200 bg-danger-50 text-danger-700' : 'border-success-200 bg-success-50 text-success-700'
                  }`}
                >
                  {message.type === 'error' ? <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" /> : <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />}
                  <span className="min-w-0 break-words">{message.text}</span>
                </div>
              )}

              <form onSubmit={handlePasswordUpdate} className="space-y-5">
                <div className="shm-fieldwrap">
                  <label htmlFor="update-new-password" className="shm-label mb-2 block">
                    New password
                  </label>
                  <div className="relative">
                    <span className="shm-field-icon" aria-hidden="true"><Lock size={16} strokeWidth={2.1} /></span>
                    <input
                      id="update-new-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 8 chars (1 upper, 1 digit, 1 symbol)"
                      className="shm-field shm-field-lead pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="shm-focus absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[10px] text-ink-3 transition-colors duration-150 hover:bg-brand-50 hover:text-brand-900"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <div className="shm-fieldwrap">
                  <label htmlFor="update-confirm-password" className="shm-label mb-2 block">
                    Confirm new password
                  </label>
                  <div className="relative">
                    <span className="shm-field-icon" aria-hidden="true"><Lock size={16} strokeWidth={2.1} /></span>
                    <input
                      id="update-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter identical password"
                      className="shm-field shm-field-lead pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                      className="shm-focus absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[10px] text-ink-3 transition-colors duration-150 hover:bg-brand-50 hover:text-brand-900"
                    >
                      {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  aria-busy={loading || undefined}
                  className={buttonClass({ variant: 'primary', size: 'lg', className: 'shm-btn !mt-7' })}
                >
                  {loading ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Save size={18} aria-hidden="true" />}
                  <span>Save & Activate New Password</span>
                </button>
              </form>
            </div>
          )}

        </div>
      </main>

      <p className="px-5 pb-6 text-center text-[12px] text-ink-4">&copy; {new Date().getFullYear()} SHM Technologies. All rights reserved.</p>
    </div>
  );
}
