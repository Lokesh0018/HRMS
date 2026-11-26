import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  Eye, EyeOff, ArrowRight, ArrowLeft, Loader2,
  ShieldCheck, AlertCircle, KeyRound, CheckCircle2,
  ScanFace, MapPin, Fingerprint, ArrowBigUp, ReceiptText, Download, Users,
  Mail, MailCheck, RotateCw, Check, LockKeyhole, UserRound, Lock
} from 'lucide-react';
import '@fontsource-variable/plus-jakarta-sans';
import { api } from '../../api/client';
import LockoutModal from '../../components/modals/LockoutModal';
import { getTranslation } from '../../utils/translations';
import './auth.css';

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

function Notice({ tone, children }) {
  const tones = {
    info: 'bg-[#EEF4FC] border-[#CFDDF2] text-[#0A1B3D]',
    error: 'bg-[#FEF3F2] border-[#FBD5D1] text-[#9A2617]',
    success: 'bg-[#ECFDF3] border-[#BBEBCD] text-[#086B3A]'
  };
  const Icon = tone === 'success' ? CheckCircle2 : AlertCircle;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`shm-fade-in flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm leading-relaxed ${tones[tone]}`}>
      <Icon size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

function FieldError({ id, children }) {
  return (
    <p id={id} className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium text-[#C4321C]">
      <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

// Password input with show/hide toggle and Caps Lock warning
function PasswordField({ id, label, value, onChange, autoComplete, placeholder, visible, onToggle, describedBy, action, error, disabled }) {
  const [capsOn, setCapsOn] = useState(false);
  const detectCaps = (e) => {
    if (typeof e.getModifierState === 'function') setCapsOn(e.getModifierState('CapsLock'));
  };
  return (
    <div className="shm-fieldwrap">
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className="shm-label">{label}</label>
        {action}
      </div>
      <div className="relative">
        <Lock className="shm-field-icon" size={17} aria-hidden="true" />
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          required
          value={value}
          onChange={onChange}
          onKeyDown={detectCaps}
          onKeyUp={detectCaps}
          onBlur={() => setCapsOn(false)}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? `${id}-error` : null, capsOn ? `${id}-caps` : null, describedBy].filter(Boolean).join(' ') || undefined}
          className="shm-field pl-11 pr-12"
        />
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            className="shm-focus absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#5B6B86] transition-colors duration-200 hover:bg-[#EEF4FC] hover:text-[#0A1B3D] cursor-pointer"
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      {capsOn && (
        <p id={`${id}-caps`} className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[#B54708]">
          <ArrowBigUp size={14} aria-hidden="true" /> Caps Lock is on
        </p>
      )}
    </div>
  );
}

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

// 3-step progress for the reset flow
function ResetSteps({ current }) {
  const steps = ['Email', 'Verify', 'New password'];
  return (
    <ol className="mb-6 flex items-center gap-2" aria-label="Password reset progress">
      {steps.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'active' : 'todo';
        return (
          <li key={label} className="flex flex-1 flex-col gap-1.5" aria-current={state === 'active' ? 'step' : undefined}>
            <span className={`shm-step-bar ${state !== 'todo' ? 'is-on' : ''}`} />
            <span className={`text-[11px] font-semibold ${state === 'todo' ? 'text-[#667085]' : 'text-[#0A1B3D]'}`}>
              <span className="sr-only">Step {i + 1}: </span>{label}
              {state === 'done' && <span className="sr-only"> (completed)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Back link used at the top of every reset step
function BackLink({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shm-focus -ml-2 mb-4 inline-flex h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-[#5B6B86] transition-colors duration-200 hover:text-[#0A1B3D] cursor-pointer"
    >
      <ArrowLeft size={16} aria-hidden="true" />
      {children}
    </button>
  );
}

function StepIcon({ children }) {
  return (
    <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-[#E6ECF5] bg-[#F7F9FC] text-[#1560D0]">
      {children}
    </span>
  );
}

function PrimaryButton({ loading, loadingText, children, disabled, className = '' }) {
  return (
    <button
      type="submit"
      disabled={loading || disabled}
      aria-busy={loading}
      className={`shm-btn-primary shm-focus group flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      {loading ? (
        <>
          <Loader2 size={18} className="animate-spin" aria-hidden="true" />
          <span>{loadingText}</span>
        </>
      ) : children}
    </button>
  );
}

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
          <li key={r.id} className={`flex items-center gap-1.5 text-xs font-medium transition-colors duration-200 ${ok ? 'text-[#086B3A]' : 'text-[#5B6B86]'}`}>
            <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors duration-200 ${ok ? 'bg-[#12B76A] text-white' : 'border border-[#C3CEDF]'}`} aria-hidden="true">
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

// Decorative product preview (attendance + previous payslip) for the brand side.
// Shift 9:00 AM – 5:00 PM; checked in 9:02 AM; 6h 41m of 8h worked (≈84%).
function ProductPreview() {
  const now = new Date();
  const today = now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
  const prevMonthLabel = prevMonthEnd.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const paidOn = prevMonthEnd.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  return (
    <div className="shm-glass w-full max-w-[440px] rounded-[22px]" aria-hidden="true">
      {/* Attendance */}
      <div className="p-5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-[#9FB4D6]">Today · {today}</p>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/12 px-2.5 py-1 text-[12px] font-semibold text-emerald-300 ring-1 ring-emerald-400/25">
            <span className="shm-live-dot relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Checked in
          </span>
        </div>

        <div className="mt-3.5 flex items-end justify-between">
          <p className="flex items-baseline gap-1.5 leading-none text-white">
            <span className="text-[32px] font-semibold tracking-tight tabular-nums">9:02</span>
            <span className="text-sm font-medium text-[#9FB4D6]">AM</span>
          </p>
          <p className="text-right text-xs text-[#9FB4D6]">
            <span className="block text-sm font-semibold text-white tabular-nums">6h 41m</span>
            of 8h today
          </p>
        </div>

        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className="shm-bar-fill shm-bar-shimmer relative h-full w-[84%] overflow-hidden rounded-full bg-gradient-to-r from-[#1E6FE0] to-[#6BB0F2]" />
        </div>
        <div className="mt-2 flex justify-between text-[12px] font-medium text-[#8FA5CA] tabular-nums">
          <span>9:00 AM</span>
          <span>Shift 9 – 5</span>
          <span>5:00 PM</span>
        </div>

        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-[12px] font-medium text-[#C3D3EC]">
          <span className="inline-flex items-center gap-1.5"><ScanFace size={13} className="text-[#6BB0F2]" /> Face verified</span>
          <span className="inline-flex items-center gap-1.5"><MapPin size={13} className="text-[#6BB0F2]" /> Inside geofence</span>
          <span className="inline-flex items-center gap-1.5"><Fingerprint size={13} className="text-[#6BB0F2]" /> Device bound</span>
        </div>
      </div>

      {/* Previous payslip */}
      <div className="flex items-center gap-3.5 border-t border-white/[0.08] px-5 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1560D0]/30 text-[#A9D2FA] ring-1 ring-[#6BB0F2]/20">
          <ReceiptText size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-white">Payslip · {prevMonthLabel}</p>
          <p className="mt-0.5 text-[12px] text-[#9FB4D6]">Credited {paidOn} · Net pay <span className="tracking-widest">₹ ••••••</span></p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/[0.08] px-2.5 py-1 text-[12px] font-semibold text-white ring-1 ring-white/10">
          <Download size={12} /> PDF
        </span>
      </div>
    </div>
  );
}

// Compact attendance card for the phone hero (decorative)
function MobilePreview() {
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <div className="shm-glass rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <p className="text-[12px] font-medium text-[#9FB4D6]">Today · {today}</p>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/12 px-2.5 py-1 text-[12px] font-semibold text-emerald-300 ring-1 ring-emerald-400/25">
          <span className="shm-live-dot relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Checked in
        </span>
      </div>
      <div className="mt-3 flex items-end justify-between">
        <p className="flex items-baseline gap-1.5 leading-none text-white">
          <span className="text-[28px] font-semibold tracking-tight tabular-nums">9:02</span>
          <span className="text-[13px] font-medium text-[#9FB4D6]">AM</span>
        </p>
        <p className="text-right text-[12px] text-[#9FB4D6]">
          <span className="block text-[14px] font-semibold text-white tabular-nums">6h 41m</span>
          of 8h today
        </p>
      </div>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div className="shm-bar-fill shm-bar-shimmer relative h-full w-[84%] overflow-hidden rounded-full bg-gradient-to-r from-[#1E6FE0] to-[#6BB0F2]" />
      </div>
      <div className="mt-2 flex justify-between text-[12px] font-medium text-[#8FA5CA] tabular-nums">
        <span>9:00 AM</span>
        <span>Shift 9 – 5</span>
        <span>5:00 PM</span>
      </div>
    </div>
  );
}

// One-line attendance status used on short laptop screens
function CompactStatus({ short = false }) {
  return (
    <div className="shm-glass inline-flex items-center gap-x-3 whitespace-nowrap rounded-full px-4 py-2.5 text-[13px] text-[#C3D3EC]">
      <span className="inline-flex items-center gap-2 font-semibold text-emerald-300">
        <span className="shm-live-dot relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Checked in 9:02 AM
      </span>
      <span className="text-white/25">|</span>
      <span>Shift 9 – 5</span>
      {!short && (
        <>
          <span className="text-white/25">|</span>
          <span className="tabular-nums">6h 41m worked</span>
        </>
      )}
    </div>
  );
}

// Logo-style pixel squares that drift upward and fade (fixed layout, staggered timing)
const PIXELS = [
  { left: '6%', size: 16, dur: 14, delay: 0 },
  { left: '14%', size: 12, dur: 18, delay: 4 },
  { left: '22%', size: 20, dur: 16, delay: 9 },
  { left: '31%', size: 14, dur: 20, delay: 2 },
  { left: '39%', size: 12, dur: 15, delay: 11 },
  { left: '47%', size: 18, dur: 19, delay: 6 },
  { left: '56%', size: 14, dur: 17, delay: 13 },
  { left: '64%', size: 16, dur: 21, delay: 3 },
  { left: '72%', size: 12, dur: 16, delay: 8 },
  { left: '81%', size: 18, dur: 18, delay: 1 },
  { left: '89%', size: 14, dur: 15, delay: 10 },
  { left: '95%', size: 12, dur: 20, delay: 5 }
];

function PixelDrift() {
  return (
    <div className="absolute inset-0">
      {PIXELS.map((px, i) => (
        <span
          key={i}
          className={`shm-pixel ${i % 2 ? 'hidden sm:block' : ''}`}
          style={{
            left: px.left,
            width: px.size,
            height: px.size,
            animationDuration: `${px.dur}s`,
            animationDelay: `-${px.delay}s`,
            background: i % 3 === 0 ? '#2B8BE6' : '#6BB0F2'
          }}
        />
      ))}
    </div>
  );
}

// Decorative backdrop: faint grid, film grain and a slowly breathing brand glow
function Backdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="shm-grid absolute inset-0" />
      <div className="shm-scan absolute inset-x-0 top-0" />
      <PixelDrift />
      <div className="shm-glow absolute right-[-20%] top-1/2 h-[110vh] w-[110vh] -translate-y-1/2 lg:right-[0%]" />
      <div className="shm-grain absolute inset-0" />
      <div className="shm-vignette absolute inset-0" />
    </div>
  );
}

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
  const [fieldErrors, setFieldErrors] = useState({ identifier: '', password: '' });
  const [loginDone, setLoginDone] = useState(false);
  const cardBodyRef = useRef(null);

  // One-shot horizontal shake on the card after a failed sign-in
  const shakeCard = () => {
    const el = cardBodyRef.current;
    if (!el) return;
    el.classList.remove('shm-shake');
    void el.offsetWidth; // restart the animation
    el.classList.add('shm-shake');
  };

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
    } catch {
      // sessionStorage may be unavailable (private mode); notice is optional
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

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loading) return;

    const nextErrors = {
      identifier: identifier.trim() ? '' : 'Enter your email, username or employee ID.',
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

      // Brief success state on the button before entering the app
      setLoginDone(true);
      setTimeout(() => navigate('/'), 700);
    } catch (err) {
      shakeCard();
      if (err.status !== 423 && err.status !== 429) {
        setPassword('');
        setTimeout(() => document.getElementById('password')?.focus(), 0);
      }
      if (err.status === 423) {
        setError(err.data?.reason || 'Account Locked due to security mismatch');
      } else if (err.status === 429) {
        setError(err.data?.message || err.message || 'Too many failed login attempts. Please wait 15 minutes before trying again.');
      } else if (err.status === 401) {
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

  const goTo = (view, dir = 'fwd') => {
    setSlideDir(dir);
    setAuthCardView(view);
    setForgotMessage({ type: '', text: '' });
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
    goTo('login', 'back');
  };

  const year = new Date().getFullYear();

  return (
    <div className="shm-auth shm-backdrop relative flex min-h-dvh flex-col text-white lg:h-dvh lg:overflow-hidden selection:bg-[#1560D0] selection:text-white">

      {/* Global Security Lockout Modal */}
      <LockoutModal />

      <Backdrop />

      {/* ---------------- Top bar ---------------- */}
      <header style={{ '--d': '0ms' }} className="shm-rise shm-frame relative z-10 flex h-[76px] w-full shrink-0 items-center justify-between px-6 sm:px-10 lg:h-[84px] lg:px-14 shm-short:lg:h-16">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 rounded-full bg-white p-0.5 ring-1 ring-white/20 lg:h-12 lg:w-12 lg:ring-4 lg:ring-white/10">
            <img src="/logo.webp" alt="SHM Technologies logo" className="h-full w-full rounded-full object-contain" />
          </span>
          <div className="leading-tight">
            <p className="text-[15px] font-bold tracking-tight lg:text-[18px]">SHM Technologies</p>
            <p className="text-xs font-medium tracking-wide text-[#9FB4D6] lg:text-[13px]">HRMS Portal</p>
          </div>
        </div>
      </header>

      {/* ---------------- Main ---------------- */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col lg:items-center lg:justify-center">
        <div className="shm-stage flex w-full max-w-[1200px] flex-1 flex-col lg:grid lg:flex-none lg:grid-cols-[minmax(0,1fr)_440px] lg:items-start lg:gap-16 lg:px-14 xl:gap-24">

          {/* Brand story — desktop only */}
          <section className="hidden lg:block" aria-label="About the SHM HRMS portal">
            <p style={{ '--d': '120ms' }} className="shm-rise text-xs font-semibold uppercase tracking-[0.2em] text-[#6BB0F2]">HRMS Portal</p>
            <h1 style={{ '--d': '200ms' }} className="shm-rise shm-h1 mt-4 max-w-[520px]">
              Your workday, <span className="shm-gradient-text">simplified.</span>
            </h1>
            <p style={{ '--d': '280ms' }} className="shm-rise mt-4 max-w-[420px] text-[15px] leading-relaxed text-[#9FB4D6]">
              Attendance, tasks, payroll and requests for every SHM team member — secured with face and device verification.
            </p>
            <div style={{ '--d': '380ms' }} className="shm-rise mt-9 shm-short:hidden">
              <div className="shm-tilt">
                <ProductPreview />
              </div>
            </div>
            <div style={{ '--d': '380ms' }} className="shm-rise mt-7 hidden shm-short:block" aria-hidden="true">
              <CompactStatus />
            </div>
          </section>

          {/* Brand headline — phones & tablets only (hidden on short screens) */}
          <section style={{ '--d': '100ms' }} className="shm-rise flex flex-1 flex-col justify-end px-6 pb-8 pt-4 sm:mx-auto sm:w-full sm:max-w-[480px] sm:px-10 sm:box-content lg:hidden shm-short:hidden" aria-label="About the SHM HRMS portal">
            {/* Tall phones: compact live attendance card */}
            <div className="mb-6 hidden [@media(min-height:880px)]:block" aria-hidden="true">
              <MobilePreview />
            </div>
            {/* Medium phones: one-line status pill */}
            <div className="mb-5 hidden [@media(min-height:780px)_and_(max-height:879.98px)]:block" aria-hidden="true">
              <CompactStatus short />
            </div>
            <h1 className="shm-h1-mobile">
              Your workday, <span className="shm-gradient-text">simplified.</span>
            </h1>
            <p className="mt-2.5 max-w-[340px] text-[14px] leading-relaxed text-[#9FB4D6] [@media(max-height:820px)]:hidden [@media(min-width:640px)_and_(min-height:880px)]:hidden">
              Attendance, tasks, payroll and requests — in one secure place.
            </p>
          </section>

          {/* Sign-in card: bottom sheet on mobile, floating card on desktop */}
          <section className="shm-card shm-card-in relative mt-auto flex flex-none shm-short:flex-1 flex-col rounded-t-[28px] bg-white px-6 pt-8 pb-6 text-[#0A1B3D] sm:px-10 lg:mt-0 lg:flex-none lg:rounded-[28px] lg:p-10 shm-short:lg:p-8">
            <div ref={cardBodyRef} className="mx-auto flex w-full max-w-[400px] flex-1 flex-col lg:max-w-none">
              <div className="my-auto">
                {authCardView === 'login' ? (
                  /* ---------- SIGN IN ---------- */
                  <div key="login" className={slideDir === 'back' ? 'shm-slide-back' : 'shm-fade-in'}>
                    <h2 className="shm-h2">Welcome back</h2>
                    <p className="mt-1.5 text-[15px] text-[#5B6B86]">Sign in to your SHM workspace.</p>

                    {(sessionNotice || error || success) && (
                      <div className="mt-5 space-y-3" aria-live="polite">
                        {sessionNotice && <Notice tone="info">{sessionNotice}</Notice>}
                        {error && <Notice tone="error">{error}</Notice>}
                        {success && <Notice tone="success">{success}</Notice>}
                      </div>
                    )}

                    <form onSubmit={handleLogin} className="mt-7 space-y-4 shm-short:mt-5" noValidate>
                      <div className="shm-fieldwrap">
                        <label htmlFor="identifier" className="shm-label mb-1.5 block">Email, username or employee ID</label>
                        <div className="relative">
                        <UserRound className="shm-field-icon" size={17} aria-hidden="true" />
                        <input
                          id="identifier"
                          name="username"
                          type="text"
                          autoComplete="username"
                          autoCapitalize="none"
                          spellCheck="false"
                          required
                          autoFocus
                          disabled={loading || loginDone}
                          value={identifier}
                          onChange={(e) => {
                            setIdentifier(e.target.value);
                            if (fieldErrors.identifier) setFieldErrors((f) => ({ ...f, identifier: '' }));
                          }}
                          placeholder="name@shmtechnologies.com"
                          aria-invalid={fieldErrors.identifier ? true : undefined}
                          aria-describedby={fieldErrors.identifier ? 'identifier-error' : undefined}
                          className="shm-field pl-11 pr-4"
                        />
                        </div>
                        {fieldErrors.identifier && <FieldError id="identifier-error">{fieldErrors.identifier}</FieldError>}
                      </div>

                      <PasswordField
                        id="password"
                        label={t.password}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: '' }));
                        }}
                        error={fieldErrors.password}
                        disabled={loading || loginDone}
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        visible={showPassword}
                        onToggle={() => setShowPassword(!showPassword)}
                        action={
                          <button
                            type="button"
                            onClick={goToForgot}
                            className="shm-focus rounded text-[13px] font-medium text-[#1560D0] transition-colors duration-200 hover:text-[#0A1B3D] cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        }
                      />

                      <button
                        type="submit"
                        disabled={loading || loginDone}
                        aria-busy={loading}
                        className={`shm-btn-primary shm-focus group !mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-white cursor-pointer disabled:cursor-not-allowed ${loginDone ? 'is-success' : 'disabled:opacity-70'}`}
                      >
                        {loginDone ? (
                          <span className="shm-fade-in inline-flex items-center gap-2" role="status">
                            <CheckCircle2 size={18} aria-hidden="true" />
                            Signed in
                          </span>
                        ) : loading ? (
                          <>
                            <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                            <span>Signing in…</span>
                          </>
                        ) : (
                          <>
                            <span>Sign in</span>
                            <ArrowRight size={17} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </form>

                    <p className="mt-5 flex items-center justify-center gap-1.5 whitespace-nowrap text-[13px] text-[#5B6B86]">
                      <Users size={15} className="hidden shrink-0 text-[#1560D0] min-[380px]:block" aria-hidden="true" />
                      <span>All roles sign in here</span>
                      <span aria-hidden="true" className="text-[#C3CEDF]">·</span>
                      <span>Locked out? <span className="font-medium text-[#0A1B3D]">Contact HR</span></span>
                    </p>
                  </div>
                ) : (
                  /* ---------- RESET FLOW ---------- */
                  <div
                    key={authCardView}
                    className={slideDir === 'back' ? 'shm-slide-back' : 'shm-slide-fwd'}
                    aria-live="polite"
                  >
                    {authCardView === 'forgot' && (
                      <>
                        <BackLink onClick={goToLogin}>{t.backToSignIn || 'Back to sign in'}</BackLink>
                        <ResetSteps current={0} />
                        <StepIcon><Mail size={20} aria-hidden="true" /></StepIcon>
                        <h2 className="shm-h2">Forgot your password?</h2>
                        <p className="mt-1.5 text-[15px] leading-relaxed text-[#5B6B86]">
                          Enter the email linked to your account. We'll send a 6-digit code to verify it's you.
                        </p>

                        {forgotMessage.text && (
                          <div className="mt-5"><Notice tone={forgotMessage.type === 'error' ? 'error' : 'success'}>{forgotMessage.text}</Notice></div>
                        )}

                        <form onSubmit={handleForgotPassword} className="mt-6 space-y-5" noValidate>
                          <div className="shm-fieldwrap">
                            <label htmlFor="forgot-email" className="shm-label mb-1.5 block">Email address</label>
                            <div className="relative">
                            <Mail className="shm-field-icon" size={17} aria-hidden="true" />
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
                              className="shm-field pl-11 pr-4"
                            />
                            </div>
                          </div>
                          <PrimaryButton loading={forgotLoading} loadingText="Sending code…">
                            <span>Send verification code</span>
                            <ArrowRight size={17} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
                          </PrimaryButton>
                        </form>
                      </>
                    )}

                    {authCardView === 'otp' && (
                      <>
                        <BackLink onClick={() => goTo('forgot', 'back')}>Change email</BackLink>
                        <ResetSteps current={1} />
                        <StepIcon><MailCheck size={20} aria-hidden="true" /></StepIcon>
                        <h2 className="shm-h2">Check your email</h2>
                        <p className="mt-1.5 text-[15px] leading-relaxed text-[#5B6B86]">
                          We sent a 6-digit code to <span className="font-semibold text-[#0A1B3D] break-all">{maskEmail(forgotEmail.trim())}</span>. It expires in 10 minutes.
                        </p>

                        {forgotMessage.text && (
                          <div className="mt-5"><Notice tone={forgotMessage.type === 'error' ? 'error' : 'success'}>{forgotMessage.text}</Notice></div>
                        )}

                        <form onSubmit={handleVerifyOtp} className="mt-6 space-y-5" noValidate>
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

                        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-1.5 text-[13px] text-[#5B6B86]">
                          <span>Didn't get it? Check spam, or</span>
                          {resendIn > 0 ? (
                            <span className="inline-flex h-11 items-center font-medium text-[#5B6B86] tabular-nums" aria-live="off">
                              resend in 0:{String(resendIn).padStart(2, '0')}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={handleResend}
                              disabled={forgotLoading}
                              className="shm-focus inline-flex h-11 items-center gap-1 rounded px-1 font-semibold text-[#1560D0] transition-colors duration-200 hover:text-[#0A1B3D] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <RotateCw size={13} aria-hidden="true" /> resend code
                            </button>
                          )}
                        </div>
                      </>
                    )}

                    {authCardView === 'reset' && (
                      <>
                        <ResetSteps current={2} />
                        <StepIcon><LockKeyhole size={20} aria-hidden="true" /></StepIcon>
                        <h2 className="shm-h2">Set a new password</h2>
                        <p className="mt-1.5 text-[15px] leading-relaxed text-[#5B6B86]">
                          You're verified. Choose a strong password you haven't used before.
                        </p>

                        {forgotMessage.text && (
                          <div className="mt-5"><Notice tone="error">{forgotMessage.text}</Notice></div>
                        )}

                        <form onSubmit={handleResetPassword} className="mt-6 space-y-4" noValidate>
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
                          <PrimaryButton loading={forgotLoading} loadingText="Updating…" className="!mt-6">
                            <KeyRound size={18} aria-hidden="true" />
                            <span>Update password</span>
                          </PrimaryButton>
                        </form>
                      </>
                    )}

                    {authCardView === 'done' && (
                      <div className="text-center">
                        <span className="shm-success-badge mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[#ECFDF3] text-[#12B76A] ring-8 ring-[#ECFDF3]/60">
                          <CheckCircle2 size={32} aria-hidden="true" />
                        </span>
                        <h2 className="shm-h2">Password updated</h2>
                        <p className="mx-auto mt-1.5 max-w-[320px] text-[15px] leading-relaxed text-[#5B6B86]">
                          You've been signed out of other devices. Sign in with your new password to continue.
                        </p>
                        <button
                          type="button"
                          onClick={goToLogin}
                          autoFocus
                          className="shm-btn-primary shm-focus group mt-7 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-white cursor-pointer"
                        >
                          <span>{t.backToSignIn || 'Back to sign in'}</span>
                          <ArrowRight size={17} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Card footer */}
              <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-[#EDF1F7] pt-4 text-xs lg:hidden text-[#5B6B86] sm:mt-8 sm:pt-5 shm-short:mt-5 shm-short:pt-3.5 shm-short:lg:mt-6 shm-short:lg:pt-4">
                <ShieldCheck size={13} className="text-[#1560D0]" aria-hidden="true" />
                <span>{t.secureAuth}</span>
                <span className="lg:hidden">· &copy; {year} SHM</span>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* ---------------- Bottom bar (desktop) ---------------- */}
      <footer style={{ '--d': '500ms' }} className="shm-rise shm-frame relative z-10 hidden h-14 w-full shrink-0 items-center justify-between px-14 text-xs text-[#7F95BB] lg:flex shm-short:lg:h-11">
        <span>&copy; {year} SHM Technologies. All rights reserved.</span>
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck size={14} className="text-[#6BB0F2]" aria-hidden="true" />
          {t.secureAuth}
        </span>
      </footer>

      {/* ============================================================ */}
      {/* FORCED INITIAL ACTIVATION MODAL                               */}
      {/* ============================================================ */}
      {activationState.isOpen && createPortal(
        <div className="shm-auth fixed inset-0 z-[9999] flex items-center justify-center overflow-y-auto bg-[#050E22]/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="activation-title">
          <div className="shm-fade-in my-auto w-full max-w-[440px] rounded-[24px] bg-white p-7 sm:p-9 text-[#0A1B3D] shadow-[0_24px_64px_-16px_rgba(5,14,34,0.45)]">
            <span className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-[#E6ECF5] bg-[#F7F9FC] text-[#1560D0]">
              <KeyRound size={20} aria-hidden="true" />
            </span>
            <h3 id="activation-title" className="shm-h2">Set your password</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-[#5B6B86]">
              Welcome, <span className="font-medium text-[#0A1B3D]">{activationState.user?.fullName || 'Employee'}</span>. Create a permanent password to activate your account. This device will be bound to your profile.
            </p>

            {(error || success) && (
              <div className="mt-5 space-y-3" aria-live="polite">
                {error && <Notice tone="error">{error}</Notice>}
                {success && <Notice tone="success">{success}</Notice>}
              </div>
            )}

            <form onSubmit={handleActivationSubmit} className="mt-6 space-y-4">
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

              <button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="shm-btn-primary shm-focus !mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-70"
              >
                {loading ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={18} aria-hidden="true" />}
                <span>Activate account</span>
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
