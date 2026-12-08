import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Lock, Save, Loader2, CheckCircle, AlertCircle, Eye, EyeOff, KeyRound, ShieldAlert, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { api } from '../../api/client';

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
    <div className="flex min-h-screen bg-slate-950 font-sans items-center justify-center p-4 relative overflow-hidden">
      
      {/* Ambient background glow */}
      <div className="absolute -top-40 -left-40 w-96 h-96 rounded-full bg-brand-500/15 blur-3xl pointer-events-none"></div>
      <div className="absolute -bottom-40 -right-40 w-96 h-96 rounded-full bg-brand-400/15 blur-3xl pointer-events-none"></div>

      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-2xl text-white relative z-10">
        
        <div className="flex items-center gap-3 mb-6">
          <div className="p-3 bg-brand-400/10 border border-brand-400/30 rounded-2xl text-brand-300">
            <KeyRound size={24} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">Create New Password</h2>
            <p className="text-xs text-slate-400">Shm Technologies Identity Security</p>
          </div>
        </div>

        {verifying ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-400 text-xs font-semibold">
            <Loader2 size={24} className="animate-spin text-brand-300" />
            <span>Validating secure reset token...</span>
          </div>
        ) : !tokenValid ? (
          <div className="space-y-6 animate-in fade-in">
            <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-400 flex items-start gap-3">
              <ShieldAlert size={18} className="shrink-0 mt-0.5 text-red-400" />
              <div className="space-y-1">
                <p className="font-bold text-sm text-red-300">Invalid or Expired Link</p>
                <p className="text-slate-300 font-normal leading-relaxed">
                  {message.text || 'This password reset link is invalid, has expired, or has already been used.'}
                </p>
              </div>
            </div>

            <Link
              to="/auth"
              className="w-full py-3.5 bg-slate-800 hover:bg-slate-700 text-brand-300 font-bold rounded-2xl text-xs flex items-center justify-center gap-2 border border-slate-700 transition-all cursor-pointer"
            >
              <ArrowLeft size={16} />
              <span>Return to Login / Request New Link</span>
            </Link>
          </div>
        ) : (
          <div className="space-y-5 animate-in fade-in">
            {targetUser && (
              <div className="p-3 bg-slate-800/80 rounded-2xl border border-slate-700/80 text-xs space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">Target Account</span>
                <p className="font-bold text-brand-200">{targetUser.fullName || targetUser.email}</p>
                <p className="text-[11px] text-slate-400 font-mono">{targetUser.email}</p>
              </div>
            )}

            {message.text && (
              <div className={`p-4 rounded-2xl text-xs font-bold flex items-start gap-2.5 ${
                message.type === 'error' ? 'bg-red-500/10 text-red-400 border border-red-500/30' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
              }`}>
                {message.type === 'error' ? <AlertCircle size={16} className="shrink-0 mt-0.5" /> : <CheckCircle2 size={16} className="shrink-0 mt-0.5" />}
                <span>{message.text}</span>
              </div>
            )}

            <form onSubmit={handlePasswordUpdate} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-300 uppercase tracking-wider mb-2 text-[10px]">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" size={18} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 8 chars (1 upper, 1 digit, 1 symbol)"
                    className="w-full bg-slate-800 border border-slate-700 focus:border-brand-400 rounded-2xl pl-11 pr-11 py-3.5 text-sm outline-none text-white placeholder:text-slate-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-300 uppercase tracking-wider mb-2 text-[10px]">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" size={18} />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter identical password"
                    className="w-full bg-slate-800 border border-slate-700 focus:border-brand-400 rounded-2xl pl-11 pr-11 py-3.5 text-sm outline-none text-white placeholder:text-slate-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-gradient-to-r from-brand-500 to-brand-600 hover:from-brand-400 hover:to-brand-400 disabled:opacity-50 text-white font-bold rounded-2xl text-sm flex items-center justify-center gap-2 shadow-lg shadow-brand-950/50 cursor-pointer transition-all mt-2"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                <span>Save & Activate New Password</span>
              </button>
            </form>
          </div>
        )}

      </div>
    </div>
  );
}