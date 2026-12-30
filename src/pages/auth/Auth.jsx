import React, { useState, useEffect, useRef, useId } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  Eye, EyeOff, ArrowRight, ArrowLeft, Loader2,
  ShieldCheck, AlertCircle, KeyRound, CheckCircle2, ArrowBigUp,
  Mail, MailCheck, RotateCw, Check, LockKeyhole, UserRound, Lock,
  ShieldAlert, ShieldX, TimerOff, MonitorSmartphone, LifeBuoy, Users,
  UserPlus, CalendarClock, ListChecks, BadgeCheck, Wallet, Route
} from 'lucide-react';
import { api } from '../../api/client';
import { buttonClass } from '../../components/ui';
import LockoutModal from '../../components/modals/LockoutModal';
import { getTranslation } from '../../utils/translations';
import './auth.css';


const HR_CONTACT = `mailto:info@shmtechnologies.com?subject=${encodeURIComponent('HRMS portal access help')}`;
const REMEMBER_KEY = 'shm_remember_id';

const PASSWORD_RULES = [
  { id: 'len', label: 'At least 8 characters', test: (v) => v.length >= 8 },
  { id: 'upper', label: 'One uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { id: 'num', label: 'One number', test: (v) => /\d/.test(v) },
  { id: 'sym', label: 'One symbol (!@#$%^&*)', test: (v) => /[!@#$%^&*]/.test(v) }
];
const STRONG_PASSWORD = /^(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])[A-Za-z\d!@#$%^&*]{8,}$/;
const OTP_LENGTH = 6;
const RESEND_SECONDS = 60;
// OTP is stored as a fixed-position string where ' ' marks an empty box
const isCompleteOtp = (v) => /^\d{6}$/.test(v);

function maskEmail(value) {
  const [name, domain] = value.split('@');
  if (!domain) return value;
  const visible = name.slice(0, Math.min(2, name.length));
  return `${visible}${'•'.repeat(Math.max(1, name.length - visible.length))}@${domain}`;
}

function readRemembered() {
  try { return localStorage.getItem(REMEMBER_KEY) || ''; } catch { return ''; }
}

// Session / access notices arrive via ?notice=… or sessionStorage (set by AuthContext)
function readInitialNotice() {
  try {
    const notice = new URLSearchParams(window.location.search).get('notice');
    const stored = sessionStorage.getItem('shm_session_notice');
    if (notice === 'access_denied') return { kind: 'denied', message: '' };
    if (notice === 'session_replaced') {
      return { kind: 'replaced', message: stored || 'Your session was ended because this account was signed in on another device.' };
    }
    if (notice === 'session_expired' || stored) {
      return { kind: 'expired', message: stored || 'Your session was ended because this account reached its session time limit.' };
    }
  } catch {
    // sessionStorage may be unavailable (private mode); notices are optional
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Form building blocks                                                */
/* ------------------------------------------------------------------ */

function Notice({ tone, children }) {
  const tones = {
    info: 'bg-brand-50 border-brand-100 text-brand-900',
    error: 'bg-danger-50 border-danger-200 text-danger-700',
    success: 'bg-success-50 border-success-200 text-success-700'
  };
  const Icon = tone === 'success' ? CheckCircle2 : AlertCircle;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`shm-fade-in flex items-start gap-2.5 rounded-control border px-3.5 py-3 text-sm leading-relaxed ${tones[tone]}`}>
      <Icon size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

function FieldError({ id, children }) {
  return (
    <p id={id} className="shm-fade-in mt-1.5 flex items-center gap-1.5 text-[13px] font-medium text-danger-700">
      <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

// Error / Caps Lock line under a field. With `reserve`, the line's height is
// always kept so a message appearing never pushes the form around.
function FieldMessages({ id, error, capsOn = false, reserve = false }) {
  const body = error ? (
    <FieldError id={`${id}-error`}>{error}</FieldError>
  ) : capsOn ? (
    <p id={`${id}-caps`} className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-warning-700">
      <ArrowBigUp size={14} aria-hidden="true" /> Caps Lock is on
    </p>
  ) : null;
  return reserve ? <div className="shm-msg-slot">{body}</div> : body;
}

// Eye icon that cross-fades between states
function VisibilityIcon({ visible }) {
  return (
    <span className={`shm-eye ${visible ? 'is-visible' : ''}`} aria-hidden="true">
      <Eye size={18} className="shm-eye-open" />
      <EyeOff size={18} className="shm-eye-closed" />
    </span>
  );
}

// Password input with show/hide toggle and Caps Lock warning
function PasswordField({ id, label, value, onChange, autoComplete, placeholder, visible, onToggle, describedBy, action, error, disabled, autoFocus, reserve = false }) {
  const [capsOn, setCapsOn] = useState(false);
  const detectCaps = (e) => {
    if (typeof e.getModifierState === 'function') setCapsOn(e.getModifierState('CapsLock'));
  };
  return (
    <div className="shm-fieldwrap">
      <div className="mb-2 flex items-center justify-between">
        <label htmlFor={id} className="shm-label">{label}</label>
        {action}
      </div>
      <div className="relative">
        <span className="shm-field-icon" aria-hidden="true"><Lock size={16} strokeWidth={2.1} /></span>
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          required
          autoFocus={autoFocus}
          value={value}
          onChange={onChange}
          onKeyDown={detectCaps}
          onKeyUp={detectCaps}
          onBlur={() => setCapsOn(false)}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? `${id}-error` : null, capsOn ? `${id}-caps` : null, describedBy].filter(Boolean).join(' ') || undefined}
          className={`shm-field shm-field-lead ${onToggle ? 'pr-12' : 'pr-4'}`}
        />
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            disabled={disabled}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            className="shm-focus absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[10px] text-ink-3 transition-colors duration-150 hover:bg-brand-50 hover:text-brand-900 cursor-pointer disabled:cursor-not-allowed"
          >
            <VisibilityIcon visible={visible} />
          </button>
        )}
      </div>
      <FieldMessages id={id} error={error} capsOn={capsOn} reserve={reserve} />
    </div>
  );
}

// 3-step progress for the reset flow
function ResetSteps({ current }) {
  const steps = ['Email', 'Verify', 'New password'];
  return (
    <ol className="mb-7 flex items-center gap-2" aria-label="Password reset progress">
      {steps.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'active' : 'todo';
        return (
          <li key={label} className="flex flex-1 flex-col gap-2" aria-current={state === 'active' ? 'step' : undefined}>
            <span className={`shm-step-bar ${state !== 'todo' ? 'is-on' : ''}`} />
            <span className={`text-[11px] font-semibold uppercase tracking-[0.08em] ${state === 'todo' ? 'text-ink-4' : 'text-brand-500'}`}>
              <span className="sr-only">Step {i + 1}: </span>{label}
              {state === 'done' && <span className="sr-only"> (completed)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function BackLink({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shm-focus group -ml-2 mb-5 inline-flex h-11 items-center gap-1.5 rounded-[10px] px-2 text-sm font-semibold text-ink-3 transition-colors duration-150 hover:text-brand-900 cursor-pointer"
    >
      <ArrowLeft size={16} className="transition-transform duration-200 group-hover:-translate-x-0.5" aria-hidden="true" />
      {children}
    </button>
  );
}

function Eyebrow({ children, tone = 'blue' }) {
  const color = { blue: 'text-brand-500', amber: 'text-warning-700', red: 'text-danger-700' }[tone];
  return <p className={`shm-eyebrow ${color}`}>{children}</p>;
}

function StepIcon({ children, tone = 'blue' }) {
  return <span className={`shm-step-icon is-${tone}`} aria-hidden="true">{children}</span>;
}

function PrimaryButton({ loading, loadingText, children, disabled, className = '', type = 'submit', onClick, success }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={loading || disabled || success}
      aria-busy={loading}
      className={buttonClass({ variant: 'primary', size: 'lg', className: `shm-btn group ${success ? 'is-success' : ''} ${className}` })}
    >
      {success ? (
        <span className="shm-fade-in inline-flex items-center gap-2" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          Signed in
        </span>
      ) : loading ? (
        <>
          <Loader2 size={18} className="animate-spin" aria-hidden="true" />
          <span>{loadingText}</span>
        </>
      ) : children}
    </button>
  );
}

const ArrowIcon = <ArrowRight size={17} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />;

// Six single-digit boxes: auto-advance, backspace, arrows, paste and SMS/email autofill
function OtpInput({ value, onChange, onComplete, disabled, invalid, describedBy }) {
  const refs = useRef([]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, i) => (value[i] || '').trim());
  const serialize = (arr) => arr.map((d) => d || ' ').join('').trimEnd();

  const focusAt = (i) => refs.current[Math.max(0, Math.min(OTP_LENGTH - 1, i))]?.focus();

  const commit = (next) => {
    onChange(next);
    if (isCompleteOtp(next)) onComplete?.(next);
  };

  const fillFrom = (index, raw) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) return;
    const arr = digits.slice();
    for (let k = 0; k < clean.length && index + k < OTP_LENGTH; k++) arr[index + k] = clean[k];
    commit(serialize(arr));
    focusAt(Math.min(index + clean.length, OTP_LENGTH - 1));
  };

  const handleKeyDown = (i, e) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const arr = digits.slice();
      if (arr[i]) {
        arr[i] = '';
      } else if (i > 0) {
        arr[i - 1] = '';
        focusAt(i - 1);
      }
      onChange(serialize(arr));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault(); focusAt(i - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault(); focusAt(i + 1);
    }
  };

  return (
    <div className="flex justify-between gap-2 sm:gap-2.5" role="group" aria-label="Verification code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={i === 0 ? OTP_LENGTH : 1}
          value={d}
          disabled={disabled}
          autoFocus={i === 0}
          aria-label={`Digit ${i + 1} of ${OTP_LENGTH}`}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          onFocus={(e) => e.target.select()}
          onChange={(e) => fillFrom(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={(e) => { e.preventDefault(); fillFrom(0, e.clipboardData.getData('text')); }}
          className={`shm-field shm-otp-cell ${d ? 'is-filled' : ''}`}
        />
      ))}
    </div>
  );
}

function PasswordChecklist({ value, id = 'reset-rules' }) {
  return (
    <ul id={id} className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5" aria-label="Password requirements">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(value);
        return (
          <li key={r.id} className={`flex items-center gap-1.5 text-xs font-medium transition-colors duration-200 ${ok ? 'text-success-700' : 'text-ink-3'}`}>
            <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors duration-200 ${ok ? 'bg-success-600 text-white' : 'border border-line-strong'}`} aria-hidden="true">
              {ok && <Check size={11} strokeWidth={3} />}
            </span>
            {r.label}
            <span className="sr-only">{ok ? ' — met' : ' — not met'}</span>
          </li>
        );
      })}
    </ul>
  );
}

// Shared layout for locked / session / access screens
function StatusScreen({ tone, icon, eyebrow, title, children, actions }) {
  return (
    <div>
      <StepIcon tone={tone}>{icon}</StepIcon>
      <Eyebrow tone={tone}>{eyebrow}</Eyebrow>
      <h2 className="shm-h2 font-serif font-serif mt-2">{title}</h2>
      <div className="shm-lede mt-2">{children}</div>
      <div className="mt-8 space-y-3">{actions}</div>
    </div>
  );
}

function HrLink({ className = '', children = 'Contact HR' }) {
  return (
    <a href={HR_CONTACT} className={`shm-link shm-focus rounded ${className}`}>
      {children}
    </a>
  );
}

/* ------------------------------------------------------------------ */
/* Brand panel                                                          */
/* ------------------------------------------------------------------ */

function LogoMark({ size = 40 }) {
  return (
    <span className="inline-flex shrink-0 rounded-full bg-white" style={{ width: size, height: size }}>
      <img src="/logo.webp" alt="SHM HRMS logo" width={size} height={size} className="h-full w-full rounded-full object-contain" />
    </span>
  );
}

// The logo's curved swoosh, drawn as a soft decorative arc
function Swoosh() {
  const uid = useId().replace(/:/g, '');
  return (
    <svg className="shm-swoosh" viewBox="0 0 600 400" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${uid}-fill`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#0C62B4" stopOpacity="0" />
          <stop offset="0.45" stopColor="#0C62B4" stopOpacity="0.55" />
          <stop offset="1" stopColor="#0F77D2" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id={`${uid}-line`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#0F77D2" stopOpacity="0" />
          <stop offset="1" stopColor="#0F77D2" stopOpacity="0.7" />
        </linearGradient>
      </defs>
      <path d="M10 372 C 150 214, 352 104, 596 54 C 404 128, 214 236, 64 396 Z" fill={`url(#${uid}-fill)`} />
      <path d="M40 398 C 196 250, 392 150, 598 112" stroke={`url(#${uid}-line)`} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function BrandLockup({ size = 40 }) {
  return (
    <div className="flex min-w-0 items-center gap-3.5">
      <LogoMark size={size} />
      <div className="min-w-0 leading-none">
        <p className="shm-brand-name truncate">SHM Technologies</p>
        <p className="shm-brand-sub mt-[7px]">HRMS Portal</p>
      </div>
    </div>
  );
}

// Employee lifecycle: five real stages of the app on one rail. A progress
// light runs left to right on a loop and each stage lights up as it's reached.
const LIFECYCLE = [
  { label: 'Onboarding', icon: <UserPlus size={17} /> },
  { label: 'Attendance', icon: <CalendarClock size={17} /> },
  { label: 'Tasks', icon: <ListChecks size={17} /> },
  { label: 'Approvals', icon: <BadgeCheck size={17} /> },
  { label: 'Payroll', icon: <Wallet size={17} /> }
];

function LifecycleVisual() {
  return (
    <div className="shm-life" aria-hidden="true">
      <div className="shm-life-head">
        <span className="shm-life-badge"><Route size={14} /></span>
        <div className="min-w-0">
          <p className="shm-life-title">Employee lifecycle</p>
          <p className="shm-life-sub">Every stage, one connected workflow</p>
        </div>
        <span className="shm-life-count">{LIFECYCLE.length} stages</span>
      </div>

      <div className="shm-life-body">
        {/* rail: faint track with ruler ticks + the running progress light */}
        <div className="shm-life-rail">
          <span className="shm-life-track" />
          <span className="shm-life-clip"><span className="shm-life-run" /></span>
        </div>
        <ol className="shm-life-stages">
          {LIFECYCLE.map((st, k) => (
            <li key={st.label} className={`shm-stage is-${k}`} style={{ '--k': k }}>
              <span className="shm-stage-node">{st.icon}</span>
              <span className="shm-stage-num">{String(k + 1).padStart(2, '0')}</span>
              <span className="shm-stage-label">{st.label}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function BrandPanel({ year }) {
  return (
    <aside className="shm-brand relative hidden min-h-0 grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden text-white lg:grid" aria-label="SHM Technologies HRMS Portal">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="shm-bg-grid absolute inset-0" />
        <div className="shm-bg-blob is-a" />
        <div className="shm-bg-blob is-b" />
        <Swoosh />
        <div className="shm-bg-vignette absolute inset-0" />
      </div>

      <header style={{ '--d': '0ms' }} className="shm-rise shm-brand-x relative z-10 pt-9 shm-short:pt-6">
        <BrandLockup size={42} />
      </header>

      <div className="shm-brand-x shm-auth-hero relative z-10">
        <p style={{ '--d': '100ms' }} className="shm-rise shm-brand-eyebrow">SHM Technologies <span aria-hidden="true">/</span> Workforce Management</p>
        <h2 style={{ '--d': '180ms' }} className="shm-rise shm-h1">
          Your people.
          <br />
          Your operations.
          <br />
          <span className="text-brand-300">One platform.</span>
        </h2>
        <p style={{ '--d': '260ms' }} className="shm-rise shm-hero-copy">
          A connected workspace to manage your workforce, streamline everyday operations and empower every SHM team.
        </p>
      </div>

      <div style={{ '--d': '340ms' }} className="shm-rise shm-brand-x shm-visual-row relative z-10 min-h-0">
        <LifecycleVisual />
      </div>

      <footer style={{ '--d': '420ms' }} className="shm-rise shm-brand-x relative z-10 pb-8 shm-short:pb-5">
        <p className="shm-brand-tagline">
          <span>Secure access</span><span aria-hidden="true">·</span>
          <span>Connected operations</span><span aria-hidden="true">·</span>
          <span>Workforce management</span>
        </p>
        <p className="mt-2.5 text-[12px] text-white/55">&copy; {year} SHM Technologies. All rights reserved.</p>
      </footer>
    </aside>
  );
}

// Compact brand strip for phones and tablets
function MobileBrand() {
  return (
    <header className="shm-mhead relative overflow-hidden px-5 pb-16 pt-6 text-white sm:px-10 lg:hidden">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="shm-bg-blob is-a" />
        <Swoosh />
      </div>
      <div className="relative mx-auto max-w-[440px]">
        <BrandLockup size={38} />
        <p className="shm-h1-mobile mt-5 shm-short:hidden">
          Your people. Your operations. <span className="text-brand-300">One platform.</span>
        </p>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export default function Auth() {
  const { login, activate } = useAuth();
  const navigate = useNavigate();

  const [initialNotice] = useState(readInitialNotice);
  const [rememberedId] = useState(readRemembered);

  // Views: login | forgot | otp | reset | done | locked | session | denied
  const [authCardView, setAuthCardView] = useState(() => {
    if (initialNotice?.kind === 'denied') return 'denied';
    if (initialNotice) return 'session';
    return 'login';
  });
  const [identifier, setIdentifier] = useState(rememberedId);
  const [rememberMe, setRememberMe] = useState(Boolean(rememberedId));
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [lockInfo, setLockInfo] = useState({ kind: 'locked', reason: '' });
  const [fieldErrors, setFieldErrors] = useState({ identifier: '', password: '' });
  const [loginDone, setLoginDone] = useState(false);
  const cardBodyRef = useRef(null);

  // One-shot horizontal shake on the form after a failed sign-in
  const shakeCard = () => {
    const el = cardBodyRef.current;
    if (!el) return;
    el.classList.remove('shm-shake');
    void el.offsetWidth; // restart the animation
    el.classList.add('shm-shake');
  };

  // Notices are one-shot: clear them once read so a refresh shows the sign-in form
  useEffect(() => {
    try {
      sessionStorage.removeItem('shm_session_notice');
      if (new URLSearchParams(window.location.search).get('notice')) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch {
      // sessionStorage unavailable; nothing to clear
    }
  }, []);

  // Login Page is English-only
  const t = getTranslation('en');

  // Forgot Password flow: 'forgot' (email) -> 'otp' -> 'reset' -> 'done'
  const [slideDir, setSlideDir] = useState('fwd'); // drives the enter animation direction
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMessage, setForgotMessage] = useState({ type: '', text: '' });
  const [otp, setOtp] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [resetToken, setResetToken] = useState('');
  const inFlight = useRef(false); // sync guard: state updates are too late to stop a double submit
  const [resetPass, setResetPass] = useState({ next: '', confirm: '', show: false });
  const [resetErrors, setResetErrors] = useState({ next: '', confirm: '' });

  // Resend countdown
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  // Forced Activation Modal State
  const [activationState, setActivationState] = useState({
    isOpen: false,
    tempToken: '',
    user: null,
    newPassword: '',
    confirmPassword: '',
    showNewPass: false
  });

  const goTo = (view, dir = 'fwd') => {
    setSlideDir(dir);
    setAuthCardView(view);
    setForgotMessage({ type: '', text: '' });
  };

  // Remember-me keeps only the sign-in ID on this device (never the password)
  const persistRemembered = (id) => {
    try {
      if (rememberMe) localStorage.setItem(REMEMBER_KEY, id);
      else localStorage.removeItem(REMEMBER_KEY);
    } catch {
      // storage unavailable; remember-me is best effort
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loading) return;

    const nextErrors = {
      identifier: identifier.trim() ? '' : 'Enter your employee ID, email or username.',
      password: password ? '' : 'Enter your password.'
    };
    if (nextErrors.identifier || nextErrors.password) {
      setFieldErrors(nextErrors);
      setError('');
      document.getElementById(nextErrors.identifier ? 'identifier' : 'password')?.focus();
      return;
    }
    setFieldErrors({ identifier: '', password: '' });

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const res = await login(identifier.trim(), password);
      persistRemembered(identifier.trim());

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

      // Brief success state on the button before entering the app (routing by role happens at '/')
      setLoginDone(true);
      setTimeout(() => navigate('/'), 700);
    } catch (err) {
      if (err.status === 423) {
        setLockInfo({ kind: 'locked', reason: err.data?.reason || 'Account locked due to a security mismatch.' });
        setPassword('');
        goTo('locked');
        return;
      }
      if (err.status === 429) {
        setLockInfo({ kind: 'throttled', reason: err.data?.message || err.message || 'Too many failed login attempts. Please wait 15 minutes before trying again.' });
        setPassword('');
        goTo('locked');
        return;
      }
      shakeCard();
      setPassword('');
      setTimeout(() => document.getElementById('password')?.focus(), 0);
      if (err.status === 401) {
        setError('That email or password isn’t right. Check them and try again.');
      } else {
        setError(err.data?.error || err.message || 'We couldn’t sign you in. Please try again.');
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

    if (!STRONG_PASSWORD.test(newPassword)) {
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

  const requestCode = async () => {
    const email = forgotEmail.trim();
    setForgotLoading(true);
    setForgotMessage({ type: '', text: '' });
    try {
      await api.post('/auth/forgot-password', { email });
      setResendIn(RESEND_SECONDS);
      return true;
    } catch (err) {
      setForgotMessage({ type: 'error', text: err.message || 'We couldn’t send the code. Please try again.' });
      return false;
    } finally {
      setForgotLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    if (forgotLoading) return;
    if (!forgotEmail.trim()) {
      setForgotMessage({ type: 'error', text: t.enterEmailToReset || 'Enter your registered email address.' });
      document.getElementById('forgot-email')?.focus();
      return;
    }
    if (await requestCode()) {
      setOtp('');
      goTo('otp');
    }
  };

  const handleResend = async () => {
    if (resendIn > 0 || forgotLoading) return;
    if (await requestCode()) {
      setOtp('');
      setForgotMessage({ type: 'success', text: 'A new code is on its way. Earlier codes no longer work.' });
    }
  };

  const handleVerifyOtp = async (e, codeOverride) => {
    e?.preventDefault();
    const code = codeOverride ?? otp;
    if (inFlight.current) return;
    if (!isCompleteOtp(code)) {
      setForgotMessage({ type: 'error', text: 'Enter all 6 digits of the code.' });
      return;
    }
    inFlight.current = true;
    setForgotLoading(true);
    setForgotMessage({ type: '', text: '' });
    try {
      const res = await api.post('/auth/verify-reset-otp', { email: forgotEmail.trim(), otp: code });
      setResetToken(res.resetToken);
      setResetPass({ next: '', confirm: '', show: false });
      setResetErrors({ next: '', confirm: '' });
      goTo('reset');
    } catch (err) {
      setOtp('');
      if (err.data?.codeExpired) setResendIn(0);
      setForgotMessage({ type: 'error', text: err.message || 'That code didn’t work. Try again.' });
    } finally {
      inFlight.current = false;
      setForgotLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (inFlight.current) return;
    const nextErrors = {
      next: STRONG_PASSWORD.test(resetPass.next) ? '' : 'Meet all the requirements below.',
      confirm: resetPass.confirm && resetPass.confirm === resetPass.next ? '' : 'Passwords don’t match.'
    };
    if (nextErrors.next || nextErrors.confirm) {
      setResetErrors(nextErrors);
      document.getElementById(nextErrors.next ? 'reset-new' : 'reset-confirm')?.focus();
      return;
    }
    setResetErrors({ next: '', confirm: '' });
    inFlight.current = true;
    setForgotLoading(true);
    setForgotMessage({ type: '', text: '' });
    try {
      await api.post('/auth/reset-password', { token: resetToken, newPassword: resetPass.next });
      setResetToken('');
      setResetPass({ next: '', confirm: '', show: false });
      goTo('done');
    } catch (err) {
      if (err.data?.resetExpired) {
        // Token is dead: send the user back to request a fresh code
        setResetToken('');
        setOtp('');
        setResendIn(0);
        goTo('forgot', 'back');
        setForgotMessage({ type: 'error', text: err.message });
      } else {
        setForgotMessage({ type: 'error', text: err.message || 'We couldn’t update your password. Please try again.' });
      }
    } finally {
      inFlight.current = false;
      setForgotLoading(false);
    }
  };

  const goToForgot = () => {
    setError('');
    setSuccess('');
    setOtp('');
    setForgotEmail(identifier.includes('@') ? identifier.trim() : '');
    goTo('forgot', 'fwd');
  };

  const goToLogin = () => {
    const fromDone = authCardView === 'done';
    if (fromDone && forgotEmail.includes('@')) setIdentifier(forgotEmail.trim());
    if (fromDone) setPassword('');
    setOtp('');
    setResetToken('');
    setError('');
    goTo('login', 'back');
  };

  const year = new Date().getFullYear();
  const isStatusView = authCardView === 'locked' || authCardView === 'session' || authCardView === 'denied';
  const enterClass = slideDir === 'back' ? 'shm-slide-back' : authCardView === 'login' || isStatusView ? 'shm-fade-in' : 'shm-slide-fwd';

  return (
    <div className="shm-auth relative flex min-h-dvh flex-col overflow-x-hidden bg-canvas text-ink lg:grid lg:h-dvh lg:grid-cols-[53fr_47fr] lg:overflow-hidden selection:bg-brand-500 selection:text-white">

      {/* Global Security Lockout Modal */}
      <LockoutModal />

      <BrandPanel year={year} />
      <MobileBrand />

      {/* ---------------- Authentication workspace ---------------- */}
      <main className="shm-pane relative z-10 flex flex-1 flex-col text-ink lg:min-h-0 lg:overflow-y-auto">
        <div className="shm-pane-body -mt-10 flex flex-1 items-start justify-center px-4 pb-8 sm:px-10 lg:mt-0 lg:items-center lg:px-14 lg:py-10">
          <div ref={cardBodyRef} style={{ '--d': '120ms' }} className="shm-rise shm-card w-full max-w-[440px] p-5 sm:p-8">

            <div key={authCardView} className={enterClass} aria-live="polite">

              {/* ---------- SIGN IN ---------- */}
              {authCardView === 'login' && (
                <>
                  <div className="flex items-center gap-3">
                    <span className="shm-step-icon is-blue is-sm" aria-hidden="true"><ShieldCheck size={18} strokeWidth={2.1} /></span>
                    <Eyebrow>Secure account access</Eyebrow>
                  </div>
                  <h1 className="shm-h2 font-serif mt-5">Welcome back</h1>
                  <p className="shm-lede mt-2">Sign in to continue to your SHM workspace.</p>

                  {(error || success) && (
                    <div className="mt-6 space-y-3">
                      {error && <Notice tone="error">{error}</Notice>}
                      {success && <Notice tone="success">{success}</Notice>}
                    </div>
                  )}

                  <form onSubmit={handleLogin} className="shm-login-form mt-7 space-y-1.5" noValidate>
                    <div className="shm-fieldwrap">
                      <label htmlFor="identifier" className="shm-label mb-2 block">Employee ID, email or username</label>
                      <div className="relative">
                        <span className="shm-field-icon" aria-hidden="true"><UserRound size={16} strokeWidth={2.1} /></span>
                        <input
                          id="identifier"
                          name="username"
                          type="text"
                          autoComplete="username"
                          autoCapitalize="none"
                          spellCheck="false"
                          required
                          autoFocus={!rememberedId}
                          disabled={loading || loginDone}
                          value={identifier}
                          onChange={(e) => {
                            setIdentifier(e.target.value);
                            if (fieldErrors.identifier) setFieldErrors((f) => ({ ...f, identifier: '' }));
                          }}
                          placeholder="e.g. SHM_001 or your email"
                          aria-invalid={fieldErrors.identifier ? true : undefined}
                          aria-describedby={fieldErrors.identifier ? 'identifier-error' : undefined}
                          className="shm-field shm-field-lead pr-4"
                        />
                      </div>
                      <FieldMessages id="identifier" error={fieldErrors.identifier} reserve />
                    </div>

                    <PasswordField
                      id="password"
                      label={t.password || 'Password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: '' }));
                      }}
                      error={fieldErrors.password}
                      disabled={loading || loginDone}
                      autoFocus={Boolean(rememberedId)}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      visible={showPassword}
                      onToggle={() => setShowPassword(!showPassword)}
                      reserve
                    />

                    <div className="flex items-center justify-between gap-3 max-sm:flex-wrap max-sm:gap-y-0">
                      <label className="shm-check-label group inline-flex cursor-pointer select-none min-h-11 items-center gap-2.5 text-ink-2">
                        <input
                          type="checkbox"
                          className="shm-check shm-focus"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          disabled={loading || loginDone}
                          aria-describedby="remember-hint"
                        />
                        Remember me
                        <span id="remember-hint" className="sr-only">Keeps your sign-in ID on this device. Your password is never stored.</span>
                      </label>
                      <button
                        type="button"
                        onClick={goToForgot}
                        className="shm-link shm-focus inline-flex min-h-11 items-center rounded text-[14px] !font-medium cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>

                    <PrimaryButton loading={loading} loadingText="Signing in…" success={loginDone} className="!mt-6 shm-short:!mt-5">
                      <span>Sign in</span>
                      {ArrowIcon}
                    </PrimaryButton>
                  </form>

                  <div className="shm-divider mt-7 pt-5 text-center shm-short:mt-5 shm-short:pt-4">
                    <p className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-ink-2">
                      <Users size={14} className="text-brand-500" aria-hidden="true" />
                      All authorized roles sign in here.
                    </p>
                    <p className="mt-1.5 text-[13.5px] text-ink-3">
                      Need assistance? <HrLink />.
                    </p>
                  </div>
                </>
              )}

              {/* ---------- FORGOT ---------- */}
              {authCardView === 'forgot' && (
                <>
                  <BackLink onClick={goToLogin}>{t.backToSignIn || 'Back to sign in'}</BackLink>
                  <ResetSteps current={0} />
                  <StepIcon><Mail size={20} /></StepIcon>
                  <Eyebrow>Account recovery</Eyebrow>
                  <h2 className="shm-h2 font-serif mt-2">Forgot your password?</h2>
                  <p className="shm-lede mt-2">
                    Enter the email linked to your account. We'll send a 6-digit code to verify it's you.
                  </p>

                  {forgotMessage.text && (
                    <div className="mt-6"><Notice tone={forgotMessage.type === 'error' ? 'error' : 'success'}>{forgotMessage.text}</Notice></div>
                  )}

                  <form onSubmit={handleForgotPassword} className="mt-7 space-y-6" noValidate>
                    <div className="shm-fieldwrap">
                      <label htmlFor="forgot-email" className="shm-label mb-2 block">Email address</label>
                      <div className="relative">
                        <span className="shm-field-icon" aria-hidden="true"><Mail size={16} strokeWidth={2.1} /></span>
                        <input
                          id="forgot-email"
                          type="email"
                          autoComplete="email"
                          autoCapitalize="none"
                          spellCheck="false"
                          required
                          autoFocus
                          value={forgotEmail}
                          onChange={(e) => {
                            setForgotEmail(e.target.value);
                            if (forgotMessage.type === 'error') setForgotMessage({ type: '', text: '' });
                          }}
                          placeholder="name@shmtechnologies.com"
                          aria-invalid={forgotMessage.type === 'error' ? true : undefined}
                          className="shm-field shm-field-lead pr-4"
                        />
                      </div>
                    </div>
                    <PrimaryButton loading={forgotLoading} loadingText="Sending code…">
                      <span>Send verification code</span>
                      {ArrowIcon}
                    </PrimaryButton>
                  </form>
                </>
              )}

              {/* ---------- OTP ---------- */}
              {authCardView === 'otp' && (
                <>
                  <BackLink onClick={() => goTo('forgot', 'back')}>Change email</BackLink>
                  <ResetSteps current={1} />
                  <StepIcon><MailCheck size={20} /></StepIcon>
                  <Eyebrow>Verify it's you</Eyebrow>
                  <h2 className="shm-h2 font-serif mt-2">Check your email</h2>
                  <p className="shm-lede mt-2">
                    If <span className="font-semibold text-ink break-all">{maskEmail(forgotEmail.trim())}</span> belongs to an account, we've sent it a 6-digit code. It expires in 10 minutes. Not there after a minute? Check spam, or contact HR.
                  </p>

                  {forgotMessage.text && (
                    <div className="mt-6"><Notice tone={forgotMessage.type === 'error' ? 'error' : 'success'}>{forgotMessage.text}</Notice></div>
                  )}

                  <form onSubmit={handleVerifyOtp} className="mt-7 space-y-6" noValidate>
                    <OtpInput
                      value={otp}
                      onChange={(v) => {
                        setOtp(v);
                        if (forgotMessage.type === 'error') setForgotMessage({ type: '', text: '' });
                      }}
                      onComplete={(code) => handleVerifyOtp(null, code)}
                      disabled={forgotLoading}
                      invalid={forgotMessage.type === 'error'}
                    />
                    <PrimaryButton loading={forgotLoading} loadingText="Verifying…" disabled={!isCompleteOtp(otp)}>
                      <ShieldCheck size={18} aria-hidden="true" />
                      <span>Verify code</span>
                    </PrimaryButton>
                  </form>

                  <div className="mt-5 flex flex-wrap items-center justify-center gap-x-1.5 text-[13px] text-ink-3">
                    <span>Didn't get it? Check spam, or</span>
                    {resendIn > 0 ? (
                      <span className="inline-flex h-11 items-center font-semibold text-ink-3 tabular-nums" aria-live="off">
                        resend in 0:{String(resendIn).padStart(2, '0')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={forgotLoading}
                        className="shm-focus inline-flex h-11 items-center gap-1 rounded px-1 font-semibold text-brand-500 transition-colors duration-150 hover:text-brand-900 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <RotateCw size={13} aria-hidden="true" /> resend code
                      </button>
                    )}
                  </div>
                </>
              )}

              {/* ---------- RESET ---------- */}
              {authCardView === 'reset' && (
                <>
                  <ResetSteps current={2} />
                  <StepIcon><LockKeyhole size={20} /></StepIcon>
                  <Eyebrow>Verified</Eyebrow>
                  <h2 className="shm-h2 font-serif mt-2">Set a new password</h2>
                  <p className="shm-lede mt-2">
                    Choose a strong password you haven't used before.
                  </p>

                  {forgotMessage.text && (
                    <div className="mt-6"><Notice tone="error">{forgotMessage.text}</Notice></div>
                  )}

                  <form onSubmit={handleResetPassword} className="mt-7 space-y-5" noValidate>
                    {/* Hidden username helps password managers save the right account */}
                    <input type="text" name="username" autoComplete="username" value={forgotEmail.trim()} readOnly hidden />
                    <div>
                      <PasswordField
                        id="reset-new"
                        label="New password"
                        value={resetPass.next}
                        onChange={(e) => {
                          setResetPass((p) => ({ ...p, next: e.target.value }));
                          if (resetErrors.next) setResetErrors((r) => ({ ...r, next: '' }));
                        }}
                        error={resetErrors.next}
                        autoComplete="new-password"
                        placeholder="Create a strong password"
                        visible={resetPass.show}
                        onToggle={() => setResetPass((p) => ({ ...p, show: !p.show }))}
                        describedBy="reset-rules"
                        autoFocus
                      />
                      <PasswordChecklist value={resetPass.next} />
                    </div>
                    <PasswordField
                      id="reset-confirm"
                      label="Confirm new password"
                      value={resetPass.confirm}
                      onChange={(e) => {
                        setResetPass((p) => ({ ...p, confirm: e.target.value }));
                        if (resetErrors.confirm) setResetErrors((r) => ({ ...r, confirm: '' }));
                      }}
                      error={resetErrors.confirm}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      visible={resetPass.show}
                    />
                    <PrimaryButton loading={forgotLoading} loadingText="Updating…" className="!mt-7">
                      <KeyRound size={18} aria-hidden="true" />
                      <span>Update password</span>
                    </PrimaryButton>
                  </form>
                </>
              )}

              {/* ---------- RESET DONE ---------- */}
              {authCardView === 'done' && (
                <div className="text-center">
                  <span className="shm-success-badge mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-success-50 text-success-600 ring-8 ring-success-50/60">
                    <CheckCircle2 size={32} aria-hidden="true" />
                  </span>
                  <h2 className="shm-h2 font-serif">Password updated</h2>
                  <p className="shm-lede mx-auto mt-2 max-w-[320px]">
                    You've been signed out of other devices. Sign in with your new password to continue.
                  </p>
                  <PrimaryButton type="button" onClick={goToLogin} className="mt-8">
                    <span>{t.backToSignIn || 'Back to sign in'}</span>
                    {ArrowIcon}
                  </PrimaryButton>
                </div>
              )}

              {/* ---------- ACCOUNT LOCKED / TOO MANY ATTEMPTS ---------- */}
              {authCardView === 'locked' && (lockInfo.kind === 'throttled' ? (
                <StatusScreen
                  tone="amber"
                  icon={<ShieldAlert size={22} />}
                  eyebrow="Sign-in paused"
                  title="Too many attempts"
                  actions={(
                    <>
                      <PrimaryButton type="button" onClick={goToForgot}>
                        <KeyRound size={18} aria-hidden="true" />
                        <span>Reset password</span>
                      </PrimaryButton>
                      <button type="button" onClick={goToLogin} className={buttonClass({ variant: 'secondary', size: 'lg', className: 'shm-btn' })}>Back to sign in</button>
                    </>
                  )}
                >
                  <p>{lockInfo.reason}</p>
                  <p className="mt-3">This protects your account from password guessing. Wait a few minutes, or reset your password now.</p>
                </StatusScreen>
              ) : (
                <StatusScreen
                  tone="red"
                  icon={<LockKeyhole size={22} />}
                  eyebrow="Account protection"
                  title="Account locked"
                  actions={(
                    <>
                      <a href={HR_CONTACT} className={buttonClass({ variant: 'primary', size: 'lg', className: 'shm-btn group' })}>
                        <LifeBuoy size={18} aria-hidden="true" />
                        <span>Contact HR</span>
                      </a>
                      <button type="button" onClick={goToLogin} className={buttonClass({ variant: 'secondary', size: 'lg', className: 'shm-btn' })}>Back to sign in</button>
                    </>
                  )}
                >
                  <p className="rounded-control border border-danger-200 bg-danger-50 px-3.5 py-3 text-sm font-medium text-danger-700">{lockInfo.reason}</p>
                  <p className="mt-4">For your security, access to this account is paused. HR can unlock it once your identity is verified.</p>
                </StatusScreen>
              ))}

              {/* ---------- SESSION ENDED ---------- */}
              {authCardView === 'session' && (
                <StatusScreen
                  tone="blue"
                  icon={initialNotice?.kind === 'replaced' ? <MonitorSmartphone size={22} /> : <TimerOff size={22} />}
                  eyebrow="Session ended"
                  title={initialNotice?.kind === 'replaced' ? 'Signed in on another device' : 'Your session has expired'}
                  actions={(
                    <PrimaryButton type="button" onClick={() => goTo('login', 'fwd')}>
                      <span>Sign in again</span>
                      {ArrowIcon}
                    </PrimaryButton>
                  )}
                >
                  <p>{initialNotice?.message}</p>
                  {initialNotice?.kind === 'replaced' && (
                    <p className="mt-3">
                      Wasn't you?{' '}
                      <button type="button" onClick={goToForgot} className="shm-focus inline-flex min-h-11 items-center rounded font-semibold text-brand-500 transition-colors duration-150 hover:text-brand-900 cursor-pointer">Reset your password</button>
                    </p>
                  )}
                </StatusScreen>
              )}

              {/* ---------- ACCESS DENIED ---------- */}
              {authCardView === 'denied' && (
                <StatusScreen
                  tone="red"
                  icon={<ShieldX size={22} />}
                  eyebrow="Restricted area"
                  title="Access denied"
                  actions={(
                    <>
                      <PrimaryButton type="button" onClick={() => goTo('login', 'fwd')}>
                        <span>Sign in with another account</span>
                        {ArrowIcon}
                      </PrimaryButton>
                      <a href={HR_CONTACT} className={buttonClass({ variant: 'secondary', size: 'lg', className: 'shm-btn' })}>
                        <LifeBuoy size={17} aria-hidden="true" /> Contact HR
                      </a>
                    </>
                  )}
                >
                  <p>Your account doesn't have permission to open that page. Sign in with an authorized account, or ask HR to update your access.</p>
                </StatusScreen>
              )}
            </div>
          </div>
        </div>

        {/* Copyright on phones/tablets (desktop shows it in the brand panel) */}
        <p className="px-5 pb-6 text-center text-[12px] text-ink-4 lg:hidden">&copy; {year} SHM Technologies. All rights reserved.</p>
      </main>

      {/* ============================================================ */}
      {/* FORCED INITIAL ACTIVATION MODAL                               */}
      {/* ============================================================ */}
      {activationState.isOpen && createPortal(
        <div className="shm-auth fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="activation-title">
          <div className="shm-sheet max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-[24px] border border-line bg-surface p-6 max-sm:p-5 max-sm:pb-[max(1.25rem,var(--sab))] text-ink shadow-pop sm:max-w-[440px] sm:rounded-card sm:p-8">
            <StepIcon><KeyRound size={20} /></StepIcon>
            <Eyebrow>Account activation</Eyebrow>
            <h3 id="activation-title" className="shm-h2 font-serif mt-2">Set your password</h3>
            <p className="shm-lede mt-2">
              Welcome, <span className="break-words font-semibold text-ink">{activationState.user?.fullName || 'Employee'}</span>. Create a permanent password to activate your account. This device will be bound to your profile.
            </p>

            {(error || success) && (
              <div className="mt-5 space-y-3" aria-live="polite">
                {error && <Notice tone="error">{error}</Notice>}
                {success && <Notice tone="success">{success}</Notice>}
              </div>
            )}

            <form onSubmit={handleActivationSubmit} className="mt-6 space-y-5">
              <div>
                <PasswordField
                  id="new-password"
                  label="New password"
                  value={activationState.newPassword}
                  onChange={(e) => setActivationState({ ...activationState, newPassword: e.target.value })}
                  autoComplete="new-password"
                  placeholder="Create a strong password"
                  visible={activationState.showNewPass}
                  onToggle={() => setActivationState({ ...activationState, showNewPass: !activationState.showNewPass })}
                  describedBy="password-rules"
                />
                <PasswordChecklist value={activationState.newPassword} id="password-rules" />
              </div>

              <PasswordField
                id="confirm-password"
                label="Confirm password"
                value={activationState.confirmPassword}
                onChange={(e) => setActivationState({ ...activationState, confirmPassword: e.target.value })}
                autoComplete="new-password"
                placeholder="Re-enter your password"
                visible={activationState.showNewPass}
              />

              <PrimaryButton loading={loading} loadingText="Activating…" className="!mt-7">
                <ShieldCheck size={18} aria-hidden="true" />
                <span>Activate account</span>
              </PrimaryButton>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
