import React, { useState, useEffect } from 'react';
import {
  KeyRound, ShieldCheck, Eye, EyeOff, Check, X, AlertCircle, CheckCircle,
  ScanFace, Cpu, RefreshCw, Loader2, Save, UserRound
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/client';
import FaceEnrollmentModal from '../../components/modals/FaceEnrollmentModal';
import NotificationSettingsCard from '../../components/notifications/NotificationSettingsCard';
import {
  PageHeader, Card, CardHeader, CardBody, Button, Badge, Callout, FormSection, DescriptionList, notify, FIELD, cn
} from '../../components/ui';

// Presentation-only helpers
const pwInputBase =
  'h-9 w-full max-sm:h-11 max-sm:pr-11 rounded-control border bg-surface pl-3 pr-10 text-sm text-ink shadow-card outline-none ' +
  'transition-[border-color,box-shadow] duration-150 placeholder:text-ink-4 focus:ring-4';
const pwNeutral = 'border-line-strong hover:border-ink-4 focus:border-brand-400 focus:ring-brand-500/12';
const pwValid = 'border-success-600 focus:border-success-600 focus:ring-success-600/12';
const pwInvalid = 'border-danger-600 focus:border-danger-600 focus:ring-danger-600/12';
const eyeBtn = 'absolute right-1 top-1/2 inline-flex h-7 w-7 max-sm:h-9 max-sm:w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500';

function Requirement({ met, children }) {
  return (
    <li className={cn('flex items-center gap-2', met ? 'font-medium text-success-700' : 'text-ink-3')}>
      <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded-full', met ? 'bg-success-600 text-white' : 'border border-line-strong bg-surface')} aria-hidden="true">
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
  const [, setCurrentFeedback] = useState('');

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
      } catch {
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
      notify.success('Password updated');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setCurrentStatus('idle');
      setCurrentFeedback('');
    } catch (err) {
      setPasswordFeedback({ type: 'error', text: err.message || 'Failed to update password.' });
      notify.error('Couldn’t update password', err.message);
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">

      <PageHeader
        eyebrow="My account"
        title="Settings"
        description="Change your password and review your security settings."
        meta={(
          <Badge tone="success" dot>{user?.role} access</Badge>
        )}
      />

      <div className="flex w-full max-w-5xl flex-col gap-6">

        {/* ================= Account ================= */}
        <Card>
          <CardHeader
            icon={UserRound}
            title="Account"
            description="The details you sign in with"
          />
          <CardBody>
            <FormSection title="Profile" description="Managed by HR. Contact them to change these details." columns={1}>
              <DescriptionList
                columns={3}
                items={[
                  { label: 'Name', value: user?.full_name || '—' },
                  { label: 'Email', value: user?.email || '—' },
                  { label: 'Role', value: user?.role || '—' },
                ]}
              />
            </FormSection>
          </CardBody>
        </Card>

        {/* ================= Change password ================= */}
        <div id="change-password" className="scroll-mt-24">
          <Card>
            <CardHeader
              icon={KeyRound}
              title="Security"
              description="Your new password will be used for all future sign-ins."
            />

            <form onSubmit={handlePasswordSubmit}>
              <CardBody className="flex flex-col gap-5">
                {passwordFeedback.text && (
                  <Callout
                    tone={passwordFeedback.type === 'error' ? 'danger' : 'success'}
                    icon={passwordFeedback.type === 'error' ? AlertCircle : CheckCircle}
                  >
                    {passwordFeedback.text}
                  </Callout>
                )}

                <FormSection title="Change password" description="Confirm your current password, then choose a new one." columns={1}>
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div className="flex min-w-0 flex-col gap-4">
                      {/* Current password */}
                      <div className="min-w-0">
                        <label htmlFor="settings-current-password" className={FIELD.label}>
                          Current password<span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>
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
                            className={cn(
                              pwInputBase,
                              currentStatus === 'valid' ? pwValid : currentStatus === 'invalid' ? pwInvalid : pwNeutral
                            )}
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
                            <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-ink-3">
                              <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden="true" />
                              <span>Checking current password...</span>
                            </div>
                          )}
                          {currentStatus === 'valid' && (
                            <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-success-700">
                              <Check size={13} className="shrink-0 stroke-[3]" aria-hidden="true" />
                              <span>Current password is correct</span>
                            </div>
                          )}
                          {currentStatus === 'invalid' && (
                            <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-danger-700">
                              <X size={13} className="shrink-0 stroke-[3]" aria-hidden="true" />
                              <span>Current password is incorrect</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* New password */}
                      <div className="min-w-0">
                        <label htmlFor="settings-new-password" className={FIELD.label}>
                          New password<span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>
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
                            className={cn(pwInputBase, pwNeutral)}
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

                      {/* Confirm password */}
                      <div className="min-w-0">
                        <label htmlFor="settings-confirm-password" className={FIELD.label}>
                          Confirm new password<span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>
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
                            className={cn(pwInputBase, confirmPassword && !isMatch ? pwInvalid : pwNeutral)}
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
                          <span className={cn(FIELD.error, 'block')}>Passwords do not match</span>
                        )}
                      </div>
                    </div>

                    {/* Password requirements checklist */}
                    <div className="h-fit rounded-control border border-line bg-subtle p-4">
                      <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-ink-3">
                        <ShieldCheck size={13} className="text-brand-500" aria-hidden="true" />
                        Password requirements
                      </p>
                      <ul className="flex flex-col gap-2 text-[13px]">
                        <Requirement met={hasMinLength}>Minimum 8 characters</Requirement>
                        <Requirement met={hasUppercase}>At least 1 uppercase letter (A-Z)</Requirement>
                        <Requirement met={hasNumber}>At least 1 number (0-9)</Requirement>
                        <Requirement met={hasSpecial}>At least 1 special character (!@#$%^&amp;*)</Requirement>
                      </ul>
                    </div>
                  </div>
                </FormSection>
              </CardBody>

              {/* Save bar: stays pinned to the bottom of the viewport while the form is on screen */}
              <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-card border-t border-line bg-surface/95 px-5 py-3 max-sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[13px] text-ink-3">You’ll stay signed in on this device.</p>
                <Button
                  type="submit"
                  icon={Save}
                  loading={passwordLoading}
                  disabled={passwordLoading || currentStatus !== 'valid' || !isPasswordValid || !isMatch}
                  className="h-11 w-full sm:h-9 sm:w-auto"
                >
                  Update password
                </Button>
              </div>
            </form>
          </Card>
        </div>

        {/* ================= Biometrics & device (not shown for Admin) ================= */}
        {hasBiometrics && (user?.role === 'Staff' || user?.role === 'Intern' || user?.role === 'Accountant' || user?.role === 'HR') && (
          <Card>
            <CardHeader
              icon={ScanFace}
              title={user?.role === 'HR' ? 'Biometrics & Security' : 'Biometrics & Hardware Binding'}
              description="Face ID and device security"
              badge={(
                <Badge tone={user?.is_face_enrolled ? 'success' : 'warning'} dot>
                  {user?.is_face_enrolled ? 'Face ID active' : 'Face ID pending'}
                </Badge>
              )}
            />
            <CardBody>
              <FormSection
                title="Face ID biometric profile"
                icon={ScanFace}
                description={user?.is_face_enrolled
                  ? `Registered on ${user?.face_enrolled_at ? new Date(user.face_enrolled_at).toLocaleDateString() : 'Active'}`
                  : 'Not yet enrolled'}
                columns={1}
              >
                <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="max-w-xl text-[13px] leading-5 text-ink-3">
                    {user?.role === 'HR'
                      ? 'Your registered biometric facial scan is required for secure daily punch-in, punch-out, and attendance verification.'
                      : 'Your registered biometric facial scan is required to authorize replacement hardware and unlock your account during dual-device session conflicts.'}
                  </p>
                  <Button
                    variant={user?.is_face_enrolled ? 'secondary' : 'primary'}
                    icon={user?.is_face_enrolled ? RefreshCw : ScanFace}
                    onClick={() => setShowFaceModal(true)}
                    aria-haspopup="dialog"
                    className="h-11 w-full sm:h-9 sm:w-auto"
                  >
                    {user?.is_face_enrolled ? 'Re-scan face' : 'Enroll now'}
                  </Button>
                </div>
              </FormSection>

              {user?.role === 'HR' ? (
                <FormSection title="Hardware / device binding" icon={Cpu} description="Not required for HR" columns={1}>
                  <p className="text-[13px] leading-5 text-ink-3">
                    HR attendance is secured via Face Recognition and Geofence validation across all authorized devices.
                  </p>
                </FormSection>
              ) : (
                <FormSection title="Bound machine fingerprint" icon={Cpu} description="The device this account is locked to." columns={1}>
                  <p className="break-all rounded-control border border-line bg-subtle px-3 py-2 font-mono text-xs text-ink-2">
                    {user?.bound_device_fingerprint || 'Auto-Bound on Sign-in'}
                  </p>
                </FormSection>
              )}
            </CardBody>
          </Card>
        )}

        {/* ================= Notifications: push alerts for this browser (everyone, incl. Admin) ================= */}
        <NotificationSettingsCard />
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
