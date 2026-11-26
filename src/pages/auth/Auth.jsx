import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  Lock, Eye, EyeOff, ArrowRight, Loader2,
  ShieldCheck, AlertCircle, KeyRound, CheckCircle, Mail,
  Globe, ChevronDown, Check, Shield
} from 'lucide-react';
import { api } from '../../api/client';
import ThreeDLogo from '../../components/common/ThreeDLogo';
import LockoutModal from '../../components/modals/LockoutModal';
import { SUPPORTED_LANGUAGES, getTranslation } from '../../utils/translations';

export default function Auth() {
  const { login, activate } = useAuth();
  const navigate = useNavigate();

  // Form State
  const [authCardView, setAuthCardView] = useState('login'); // 'login' | 'forgot'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [sessionNotice, setSessionNotice] = useState('');

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const noticeParam = params.get('notice');
      const storedNotice = sessionStorage.getItem('shm_session_notice');

      if (noticeParam === 'session_replaced' || noticeParam === 'session_expired' || storedNotice) {
        let message = storedNotice;
        if (!message) {
          if (noticeParam === 'session_expired') {
            message = 'Your session was ended because this account reached its session time limit.';
          } else if (noticeParam === 'session_replaced') {
            message = 'Your session was ended because this account was signed in on another device.';
          }
        }
        if (message) {
          setSessionNotice(message);
        }
        sessionStorage.removeItem('shm_session_notice');
        if (noticeParam) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    } catch (_) {}
  }, []);

  // Login Page is English-only
  const currentLang = 'en';
  const t = getTranslation('en');
  const selectedLangObj = SUPPORTED_LANGUAGES[0];

  // Forgot Password State
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMessage, setForgotMessage] = useState({ type: '', text: '' });

  // Forced Activation Modal State
  const [activationState, setActivationState] = useState({
    isOpen: false,
    tempToken: '',
    user: null,
    newPassword: '',
    confirmPassword: '',
    showNewPass: false
  });

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!identifier.trim() || !password) {
      setError(t.enterBothFields);
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const res = await login(identifier.trim(), password);

      if (res.requiresActivation) {
        setActivationState({
          isOpen: true,
          tempToken: res.tempToken,
          user: res.user,
          newPassword: '',
          confirmPassword: '',
          showNewPass: false
        });
        return;
      }

      navigate('/');
    } catch (err) {
      if (err.status === 423) {
        setError(err.data?.reason || 'Account Locked due to security mismatch');
      } else if (err.status === 429) {
        setError(err.data?.message || err.message || 'Too many failed login attempts. Please wait 15 minutes before trying again.');
      } else {
        setError(err.data?.error || err.message || 'Invalid credentials');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleActivationSubmit = async (e) => {
    e.preventDefault();
    const { newPassword, confirmPassword, tempToken } = activationState;

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match!');
      return;
    }

    const strongRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])[A-Za-z\d!@#$%^&*]{8,}$/;
    if (!strongRegex.test(newPassword)) {
      setError('Password must be 8+ chars, include 1 uppercase, 1 number, and 1 special char.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await activate(tempToken, newPassword);
      setSuccess('Account activated & hardware bound! Redirecting...');
      setTimeout(() => {
        navigate('/');
      }, 1000);
    } catch (err) {
      setError(err.message || 'Activation failed');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    if (!forgotEmail.trim()) {
      setForgotMessage({ type: 'error', text: t.enterEmailToReset });
      return;
    }

    setForgotLoading(true);
    setForgotMessage({ type: '', text: '' });

    try {
      await api.post('/auth/forgot-password', { email: forgotEmail.trim() });
      setForgotMessage({
        type: 'success',
        text: `${t.resetLinkSent} ${forgotEmail.trim()}. ${t.checkInbox}`
      });
    } catch (err) {
      setForgotMessage({ type: 'error', text: err.message || 'Failed to dispatch reset link.' });
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="flex flex-col lg:flex-row min-h-screen w-full bg-[#030d22] font-sans text-slate-900 relative overflow-x-hidden selection:bg-blue-500 selection:text-white">

      {/* Global Security Lockout Modal */}
      <LockoutModal />

      {/* ========================================================= */}
      {/* 1. LEFT BRANDING PANEL (Desktop: Left ~53% | Mobile: Top) */}
      {/* ========================================================= */}
      <div className="relative w-full lg:w-[53%] xl:w-[52%] lg:min-h-screen bg-gradient-to-b from-[#020b1e] via-[#051433] to-[#030d24] flex flex-col justify-between pt-4 pb-3 px-4 sm:p-8 lg:p-14 overflow-hidden z-0 shrink-0 lg:shrink">

        {/* Diagonal Angled Facet Divider (Desktop Only) */}
        <div
          className="hidden lg:block absolute -top-10 -bottom-10 right-0 w-24 xl:w-32 bg-[#f8fafc] pointer-events-none z-20 shadow-2xl"
          style={{
            clipPath: 'polygon(100% 0%, 100% 100%, 0% 100%, 65% 50%, 0% 0%)'
          }}
        />
        {/* Subtle Cyan Edge Accent on Seam */}
        <div
          className="hidden lg:block absolute -top-10 -bottom-10 right-0 w-24 xl:w-32 pointer-events-none z-20"
          style={{
            clipPath: 'polygon(100% 0%, 100% 100%, 0% 100%, 65% 50%, 0% 0%)',
            boxShadow: 'inset 2px 0 15px rgba(56, 189, 248, 0.35)'
          }}
        />

        {/* Atmospheric Glow Aura behind 3D Canvas */}
        <div className="absolute top-[20%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[260px] sm:w-[420px] lg:w-[540px] h-[260px] sm:h-[420px] lg:h-[540px] rounded-full bg-radial from-sky-500/25 via-blue-600/10 to-transparent blur-3xl pointer-events-none z-0" />
        <div className="absolute top-[35%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[200px] sm:w-[300px] h-[200px] sm:h-[300px] rounded-full bg-cyan-400/15 blur-2xl pointer-events-none z-0" />

        {/* Orbit Rings & Particle Accents */}
        <div className="absolute top-[38%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[220px] sm:w-[340px] lg:w-[400px] h-[220px] sm:h-[340px] lg:h-[400px] rounded-full border border-sky-400/20 pointer-events-none animate-spin-slow z-0" />
        <div className="absolute top-[38%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[260px] sm:w-[390px] lg:w-[460px] h-[260px] sm:h-[390px] lg:h-[460px] rounded-full border border-blue-500/15 border-dashed pointer-events-none animate-spin-slow-reverse z-0" />

        {/* Header spacer / top container */}
        <div className="relative z-10 w-full" />

        {/* Center Hero: 3D Interactive Logo + Typography */}
        <div className="relative z-10 flex flex-col items-center justify-center my-auto w-full max-w-lg mx-auto text-center py-1 sm:py-4 lg:py-6">

          {/* Live 3D WebGL Canvas */}
          <div className="w-full h-[125px] sm:h-[200px] lg:h-[380px] flex items-center justify-center relative mb-1.5 sm:mb-3 lg:mb-4">
            <ThreeDLogo className="w-full h-full" />
          </div>

          {/* Typography Hierarchy matching Reference */}
          <div className="space-y-1 sm:space-y-2 relative z-10">
            <h1 className="text-2xl sm:text-3xl lg:text-[42px] font-black text-white tracking-tight leading-none drop-shadow-md">
              Shm Technologies
            </h1>

            {/* HRMS PORTAL Sub-Header with glowing cyan lines */}
            <div className="flex items-center justify-center gap-2.5 sm:gap-3 pt-0.5 sm:pt-1">
              <span className="w-5 sm:w-8 h-[2px] bg-gradient-to-r from-transparent to-sky-400 rounded-full" />
              <span className="text-[11px] sm:text-xs lg:text-sm font-extrabold text-[#38bdf8] uppercase tracking-[0.3em] sm:tracking-[0.35em] drop-shadow-[0_0_12px_rgba(56,189,248,0.6)]">
                H R M S &nbsp; P O R T A L
              </span>
              <span className="w-5 sm:w-8 h-[2px] bg-gradient-to-l from-transparent to-sky-400 rounded-full" />
            </div>

            {/* Tagline */}
            <p className="text-[11px] sm:text-xs lg:text-sm font-medium text-slate-300/90 tracking-wide pt-0.5">
              {t.tagline}
            </p>
          </div>

        </div>

        {/* Futuristic City Skyline Silhouette & Luminous Waves */}
        <div className="absolute bottom-0 left-0 right-0 h-20 sm:h-36 lg:h-52 pointer-events-none overflow-hidden select-none z-0">

          {/* City Skyline SVG Silhouette */}
          <svg className="absolute bottom-0 left-0 w-full h-16 sm:h-28 lg:h-40 opacity-35" viewBox="0 0 1000 200" preserveAspectRatio="none">
            <defs>
              <linearGradient id="cityGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#0a2550" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#020b1e" stopOpacity="0.95" />
              </linearGradient>
            </defs>
            {/* Background skyline buildings */}
            <path d="M0,200 L0,110 L25,110 L25,85 L45,85 L45,130 L70,130 L70,70 L95,70 L95,140 L120,140 L120,60 L140,60 L140,40 L145,30 L150,40 L150,145 L180,145 L180,90 L210,90 L210,150 L240,150 L240,75 L270,75 L270,120 L300,120 L300,50 L315,35 L330,50 L330,135 L360,135 L360,80 L390,80 L390,140 L420,140 L420,65 L445,65 L445,150 L480,150 L480,95 L510,95 L510,55 L525,40 L540,55 L540,145 L570,145 L570,75 L600,75 L600,130 L630,130 L630,85 L660,85 L660,150 L700,150 L700,60 L720,60 L725,45 L730,60 L750,60 L750,140 L780,140 L780,90 L810,90 L810,135 L840,135 L840,70 L870,70 L870,145 L900,145 L900,80 L930,80 L930,120 L960,120 L960,95 L1000,95 L1000,200 Z" fill="url(#cityGrad)" />
            {/* Foreground crisp skyline */}
            <path d="M0,200 L0,140 L35,140 L35,100 L60,100 L60,155 L90,155 L90,110 L115,110 L115,160 L155,160 L155,95 L175,95 L175,80 L185,80 L185,165 L225,165 L225,115 L255,115 L255,150 L285,150 L285,90 L320,90 L320,160 L350,160 L350,120 L380,120 L380,170 L430,170 L430,105 L460,105 L460,155 L500,155 L500,85 L530,85 L530,165 L565,165 L565,110 L595,110 L595,160 L640,160 L640,95 L675,95 L675,150 L710,150 L710,105 L740,105 L740,170 L790,170 L790,115 L825,115 L825,160 L860,160 L860,100 L895,100 L895,165 L940,165 L940,130 L1000,130 L1000,200 Z" fill="#030e24" />
          </svg>

          {/* Luminous Light Waves Floating across bottom */}
          <svg className="absolute bottom-0 left-0 w-full h-14 sm:h-24 lg:h-36 opacity-75 animate-wave-flow" viewBox="0 0 1000 150" preserveAspectRatio="none">
            <defs>
              <linearGradient id="waveGrad1" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#0066ff" stopOpacity="0" />
                <stop offset="30%" stopColor="#00d2ff" stopOpacity="0.8" />
                <stop offset="70%" stopColor="#38bdf8" stopOpacity="0.9" />
                <stop offset="100%" stopColor="#0066ff" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="waveGrad2" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
                <stop offset="50%" stopColor="#0088ff" stopOpacity="0.6" />
                <stop offset="100%" stopColor="#00d2ff" stopOpacity="0.8" />
              </linearGradient>
            </defs>
            <path d="M0,100 C180,60 320,130 500,85 C680,40 820,110 1000,75" fill="none" stroke="url(#waveGrad1)" strokeWidth="2.5" />
            <path d="M0,115 C200,80 350,145 530,95 C710,50 850,125 1000,90" fill="none" stroke="url(#waveGrad2)" strokeWidth="1.8" />
            <path d="M0,130 C220,95 380,155 560,110 C740,65 880,135 1000,105" fill="none" stroke="url(#waveGrad1)" strokeWidth="1.2" opacity="0.5" />
          </svg>
        </div>

        {/* Bottom Security Statement (Desktop View) */}
        <div className="relative z-10 hidden lg:flex items-center gap-2 text-xs font-medium text-slate-300/75">
          <ShieldCheck size={16} className="text-[#38bdf8] shrink-0" />
          <span>{t.secureStatement}</span>
        </div>

      </div>

      {/* ========================================================= */}
      {/* 2. RIGHT LOGIN PANEL (Desktop: Right ~47% | Mobile: Bottom) */}
      {/* ========================================================= */}
      <div className="relative w-full lg:w-[47%] xl:w-[48%] bg-[#f8fafc] flex flex-col justify-between px-4 pt-3 pb-4 sm:p-8 lg:p-12 z-10 rounded-t-[28px] sm:rounded-t-[32px] lg:rounded-t-none shadow-2xl lg:shadow-none flex-1 lg:min-h-screen">

        {/* Top Header Row: English Language Indicator */}
        <div className="w-full flex justify-end items-center relative z-30 mb-2 sm:mb-3 lg:mb-0">
          <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-xs font-semibold text-slate-600 bg-white border border-slate-200/80 shadow-2xs select-none">
            <Globe size={13} className="text-slate-400" />
            <span>English</span>
          </div>
        </div>

        {/* Centered Login & Forgot Password Form Container */}
        <div className="w-full max-w-[420px] sm:max-w-[440px] mx-auto my-auto relative py-1 sm:py-4 lg:py-6">

          {/* ------------------------------------------------------- */}
          {/* A. EMPLOYEE SIGN IN CARD */}
          {/* ------------------------------------------------------- */}
          <div
            className={`w-full bg-white rounded-2xl sm:rounded-[28px] lg:rounded-[32px] p-5 sm:p-8 lg:p-10 border border-slate-100 shadow-[0_10px_30px_rgba(8,112,184,0.06)] sm:shadow-[0_20px_50px_rgba(8,112,184,0.06)] space-y-4 sm:space-y-6 transition-all duration-500 ease-in-out transform ${authCardView === 'login'
              ? 'translate-x-0 opacity-100 relative z-10 scale-100'
              : '-translate-x-full opacity-0 absolute inset-0 pointer-events-none z-0 scale-95'
              }`}
          >
            {/* Heading & Subtitle */}
            <div>
              <h2 className="text-xl sm:text-2xl lg:text-[28px] font-black text-slate-900 tracking-tight">
                {t.signInTitle}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5 sm:mt-1">
                {t.signInSubtitle}
              </p>
              {/* Short Blue Accent Line */}
              <div className="w-8 sm:w-10 h-1 bg-blue-600 rounded-full mt-2 sm:mt-3.5" />
            </div>

            {/* Session Replaced Notice */}
            {sessionNotice && (
              <div className="p-3 sm:p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs sm:text-sm font-semibold flex items-start gap-2 sm:gap-2.5 animate-in fade-in">
                <AlertCircle size={16} className="shrink-0 text-blue-600 mt-0.5" />
                <span>{sessionNotice}</span>
              </div>
            )}

            {/* Error & Feedback Alerts */}
            {error && (
              <div className="p-3 sm:p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-semibold flex items-start gap-2 sm:gap-2.5 animate-in fade-in">
                <AlertCircle size={16} className="shrink-0 text-red-600 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="p-3 sm:p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs sm:text-sm font-semibold flex items-start gap-2 sm:gap-2.5 animate-in fade-in">
                <CheckCircle size={16} className="shrink-0 text-emerald-600 mt-0.5" />
                <span>{success}</span>
              </div>
            )}

            {/* Sign In Form */}
            <form onSubmit={handleLogin} className="space-y-3 sm:space-y-4 pt-0.5 sm:pt-1">
              {/* Corporate Email */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 sm:mb-1.5">
                  {t.corporateEmail}
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={t.emailPlaceholder}
                    className="w-full bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100/70 rounded-xl pl-10 sm:pl-11 pr-4 py-2.5 sm:py-3.5 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 outline-none transition-all shadow-2xs"
                  />
                </div>
              </div>

              {/* Password */}
              <div>
                <div className="flex items-center justify-between mb-1 sm:mb-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    {t.password}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthCardView('forgot');
                      setError('');
                      setSuccess('');
                      setForgotMessage({ type: '', text: '' });
                    }}
                    className="text-[11px] sm:text-xs font-semibold text-blue-600 hover:text-blue-700 transition-colors cursor-pointer hover:underline"
                  >
                    {t.forgotPassword}
                  </button>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100/70 rounded-xl pl-10 sm:pl-11 pr-10 sm:pr-11 py-2.5 sm:py-3.5 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 outline-none transition-all shadow-2xs font-mono tracking-wider"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 sm:right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {/* Sign In CTA Button */}
              <button
                type="submit"
                disabled={loading}
                className="w-full mt-1.5 sm:mt-2 flex items-center justify-center gap-2 bg-gradient-to-r from-blue-700 via-blue-600 to-blue-600 hover:from-blue-600 hover:to-blue-500 disabled:opacity-50 text-white font-bold py-3 sm:py-4 rounded-xl shadow-lg shadow-blue-600/25 hover:shadow-blue-600/35 active:scale-[0.99] transition-all cursor-pointer disabled:cursor-not-allowed text-xs sm:text-base"
              >
                {loading ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <>
                    <span>{t.signInButton}</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>

            {/* OR Divider */}
            <div className="relative flex items-center justify-center pt-0.5 sm:pt-1">
              <div className="border-t border-slate-200 w-full" />
              <span className="bg-white px-2.5 sm:px-3 text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-widest absolute">
                {t.or}
              </span>
            </div>

            {/* Secure Corporate Authentication Card */}
            <div className="p-2.5 sm:p-3.5 rounded-xl bg-slate-50/90 border border-slate-100 flex items-center gap-2.5 sm:gap-3">
              <div className="p-1.5 sm:p-2 rounded-lg bg-slate-200/80 text-slate-600 shrink-0">
                <Shield size={16} />
              </div>
              <div className="text-left">
                <span className="text-[11px] sm:text-xs font-bold text-slate-800 block">
                  {t.secureAuth}
                </span>
                <span className="text-[10px] sm:text-[11px] text-slate-500 font-medium block">
                  {t.dataEncrypted}
                </span>
              </div>
            </div>

          </div>

          {/* ------------------------------------------------------- */}
          {/* B. FORGOT PASSWORD CARD (Slides in from Right) */}
          {/* ------------------------------------------------------- */}
          <div
            className={`w-full bg-white rounded-2xl sm:rounded-[28px] lg:rounded-[32px] p-5 sm:p-8 lg:p-10 border border-slate-100 shadow-[0_10px_30px_rgba(8,112,184,0.06)] sm:shadow-[0_20px_50px_rgba(8,112,184,0.06)] space-y-4 sm:space-y-6 transition-all duration-500 ease-in-out transform ${authCardView === 'forgot'
              ? 'translate-x-0 opacity-100 relative z-10 scale-100'
              : 'translate-x-full opacity-0 absolute inset-0 pointer-events-none z-0 scale-95'
              }`}
          >
            <div>
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mb-2 sm:mb-3">
                <KeyRound size={18} />
              </div>
              <h2 className="text-xl sm:text-2xl lg:text-[26px] font-black text-slate-900 tracking-tight">
                {t.resetPasswordTitle}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5 sm:mt-1">
                {t.resetPasswordSubtitle}
              </p>
              <div className="w-8 sm:w-10 h-1 bg-blue-600 rounded-full mt-2 sm:mt-3.5" />
            </div>

            {forgotMessage.text && (
              <div className={`p-3 sm:p-3.5 rounded-xl text-xs sm:text-sm font-semibold flex items-start gap-2 sm:gap-2.5 ${forgotMessage.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                }`}>
                {forgotMessage.type === 'error' ? <AlertCircle size={16} className="shrink-0 text-red-600 mt-0.5" /> : <CheckCircle size={16} className="shrink-0 text-emerald-600 mt-0.5" />}
                <span className="leading-relaxed">{forgotMessage.text}</span>
              </div>
            )}

            {forgotMessage.type === 'success' ? (
              <div className="space-y-3 sm:space-y-4 pt-1 sm:pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAuthCardView('login');
                    setForgotMessage({ type: '', text: '' });
                    setForgotEmail('');
                  }}
                  className="w-full py-3 sm:py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs sm:text-sm cursor-pointer shadow-md transition-all flex items-center justify-center gap-2"
                >
                  <span>{t.backToSignIn}</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotPassword} className="space-y-3 sm:space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 sm:mb-1.5">
                    {t.corporateEmailAddress}
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                    <input
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="e.g. employee@shmtech.com"
                      className="w-full bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100 rounded-xl pl-10 sm:pl-11 pr-4 py-2.5 sm:py-3.5 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 outline-none transition-all shadow-2xs"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2.5 sm:gap-3 pt-1 sm:pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthCardView('login');
                      setForgotMessage({ type: '', text: '' });
                    }}
                    className="w-1/3 py-3 sm:py-3.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-700 cursor-pointer transition-colors"
                  >
                    {t.back}
                  </button>
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className="w-2/3 py-3 sm:py-3.5 bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-600 hover:to-blue-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all"
                  >
                    {forgotLoading ? <Loader2 size={16} className="animate-spin" /> : <span>{t.sendResetLink}</span>}
                  </button>
                </div>
              </form>
            )}
          </div>

        </div>

        {/* Footer (Right Side / Mobile Bottom) */}
        <div className="w-full text-center py-2 relative z-10">
          <p className="text-[11px] sm:text-xs text-slate-400 font-medium">
            &copy; 2026 <span className="text-blue-600 font-semibold">Shm Technologies</span> Ltd. {t.copyright}
          </p>
        </div>

      </div>

      {/* ========================================================= */}
      {/* 3. FORCED INITIAL ACTIVATION MODAL (PRESERVED FUNCTIONALITY) */}
      {/* ========================================================= */}
      {activationState.isOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md overflow-y-auto animate-in fade-in duration-300">
          <div className="w-full max-w-lg bg-white border border-slate-100 rounded-3xl p-6 sm:p-8 shadow-2xl text-slate-900 relative my-auto">
            <div className="flex items-center gap-3 mb-6">
              <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl">
                <KeyRound size={26} />
              </div>
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-700">
                  Initial Activation
                </span>
                <h3 className="text-xl font-extrabold text-slate-900 mt-0.5">
                  Set Permanent Password
                </h3>
              </div>
            </div>

            <p className="text-slate-600 text-xs sm:text-sm mb-6 leading-relaxed">
              Welcome, <strong>{activationState.user?.fullName || 'Employee'}</strong>! Please create your new permanent password. Your current hardware device and IP will be permanently bound.
            </p>

            <form onSubmit={handleActivationSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                  New Strong Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type={activationState.showNewPass ? 'text' : 'password'}
                    required
                    value={activationState.newPassword}
                    onChange={(e) => setActivationState({ ...activationState, newPassword: e.target.value })}
                    placeholder="Min 8 chars, 1 uppercase, 1 number, 1 special char"
                    className="w-full bg-white border border-slate-300 focus:border-blue-600 focus:ring-4 focus:ring-blue-100 rounded-xl pl-11 pr-11 py-3.5 text-sm font-semibold text-slate-900 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setActivationState({ ...activationState, showNewPass: !activationState.showNewPass })}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {activationState.showNewPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="password"
                    required
                    value={activationState.confirmPassword}
                    onChange={(e) => setActivationState({ ...activationState, confirmPassword: e.target.value })}
                    placeholder="Confirm new password"
                    className="w-full bg-white border border-slate-300 focus:border-blue-600 focus:ring-4 focus:ring-blue-100 rounded-xl pl-11 pr-4 py-3.5 text-sm font-semibold text-slate-900 outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-xl text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
                <span>Activate Account & Bind Device</span>
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}