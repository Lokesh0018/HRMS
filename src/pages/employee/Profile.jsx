import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  User, Mail, Phone, ShieldCheck, MapPin, CreditCard, Award, Camera, Save,
  AlertCircle, CheckCircle2, FileText, FileImage, Upload, Trash2, Download, Paperclip,
  ScanFace, Globe, Edit3, Briefcase, Home, Shield, X, Crown, Eye, EyeOff, Lock
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import FaceEnrollmentModal from '../../components/modals/FaceEnrollmentModal';
import PhotoAdjusterModal from '../../components/modals/PhotoAdjusterModal';
import {
  ProtectedAvatar,
  downloadProtectedFile,
  viewProtectedFile,
  invalidateImageCache
} from '../../utils/fileClient';
import {
  validatePhone,
  validateDesignation,
  validateFullName,
  validateBankAccountNo,
  validateIFSC,
  validateBranchName,
  sanitizePhone,
  sanitizeFullName,
  sanitizeDesignation,
  sanitizeBankAccount,
  sanitizeIFSC,
  sanitizeBranchName
} from '../../utils/validation';
import { COUNTRY_CODES, parsePhoneWithCountry } from '../../utils/countryCodes';
import {
  Card, CardHeader, CardBody, Button, IconButton, Badge, Callout,
  DescriptionList, EmptyState, Skeleton, RowActions, FIELD, notify, cn
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Presentation-only constants & helpers                               */
/* ------------------------------------------------------------------ */
const inputCls = FIELD.input;
const textareaCls = cn(FIELD.textarea, 'resize-none');
const readOnlyCls = 'h-9 max-sm:h-11 w-full cursor-not-allowed rounded-control border border-line bg-subtle px-3 text-sm text-ink-3 outline-none';
// Control skin without width/padding so layout-specific sizes below never fight FIELD's w-full/px-3.
const ctrlSkin = 'rounded-control border border-line-strong bg-surface text-sm text-ink shadow-card outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-4 hover:border-ink-4 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/12';
const selectCls = `h-9 w-[112px] max-sm:h-11 max-sm:w-[100px] shrink-0 cursor-pointer px-2 ${ctrlSkin}`;
const phoneCls = `h-9 max-sm:h-11 min-w-0 flex-1 px-3 font-mono ${ctrlSkin}`;
const labelCls = cn(FIELD.label, 'flex items-center gap-1');
const reqMark = <span className="text-danger-600" aria-hidden="true">*</span>;
const revealBtn = 'inline-flex cursor-pointer items-center gap-1 rounded max-sm:-my-2 max-sm:min-h-9 max-sm:px-2 text-xs font-medium text-brand-500 transition-colors hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-brand-500';
const inlineEyeBtn = 'absolute right-1 top-1/2 inline-flex h-7 w-7 max-sm:h-9 max-sm:w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-muted hover:text-ink';
const docActionBtn = 'inline-flex h-8 w-8 max-sm:h-11 max-sm:w-11 cursor-pointer items-center justify-center rounded-control text-ink-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500';

function FeedbackAlert({ message }) {
  if (!message.text) return null;
  const isError = message.type === 'error';
  return (
    <Callout tone={isError ? 'danger' : 'success'} icon={isError ? AlertCircle : CheckCircle2}>
      {message.text}
    </Callout>
  );
}

/** Titled group of fields (FormSection style, stacked so it fits the two-thirds column). */
function FormGroup({ icon, title, description, action, first = false, children }) {
  const Icon = icon;
  return (
    <section className={cn('flex min-w-0 flex-col gap-4', !first && 'border-t border-line pt-6')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            {Icon && <Icon size={16} className="text-brand-500" aria-hidden="true" />}{title}
          </h3>
          {description && <p className="mt-1 text-[13px] leading-5 text-ink-3">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Large avatar with the camera upload control. */
function ProfileAvatar({ src, name, fallback, onChange, inputId }) {
  return (
    <div className="relative shrink-0">
      <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-brand-50 font-serif text-3xl text-brand-600 ring-4 ring-brand-50 sm:h-24 sm:w-24">
        <ProtectedAvatar src={src} alt={name} fallback={fallback} className="h-full w-full object-cover" />
      </div>
      <label
        htmlFor={inputId}
        className="absolute bottom-0 right-0 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-surface text-ink-2 shadow-raised transition-colors hover:bg-subtle hover:text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500"
        title="Upload Profile Photo"
      >
        <Camera size={14} aria-hidden="true" />
        <span className="sr-only">Upload profile photo</span>
        <input id={inputId} type="file" accept=".jpg,.jpeg,.png" onChange={onChange} className="sr-only" />
      </label>
    </div>
  );
}

/** Profile page header: avatar, name (the page's only <h1>), designation, badges, ID well, contact meta. */
function ProfileHeader({ avatar, name, designation, badges, employeeId, contact, aside, actions }) {
  return (
    <Card as="header" className="relative overflow-hidden p-5 sm:p-6">
      {/* Decorative swoosh in the logo blue */}
      <svg viewBox="0 0 400 120" className="pointer-events-none absolute -right-10 -top-6 hidden h-40 w-[420px] text-brand-100 sm:block" aria-hidden="true">
        <path d="M10 110 C120 30 260 6 395 24" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" />
      </svg>
      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
          {avatar}
          <div className="min-w-0">
            <p className="mb-1.5 text-xs font-medium uppercase tracking-[0.08em] text-ink-4">My account</p>
            <h1 className="break-words font-serif text-[28px] font-normal leading-tight text-ink sm:text-[32px]">{name}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <p className="text-sm text-ink-3">{designation}</p>
              {badges}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-ink-2">
              <span className="inline-flex items-center gap-2 rounded-control border border-line bg-subtle px-2.5 py-1">
                <span className="text-xs text-ink-4">Employee ID</span>
                <span className="font-mono text-[13px] font-semibold tabular-nums text-ink">{employeeId}</span>
              </span>
              {contact}
            </div>
          </div>
        </div>
        {(aside || actions) && (
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center">
            {aside}
            {actions}
          </div>
        )}
      </div>
    </Card>
  );
}

function ContactItem({ icon, label, children, title }) {
  const Icon = icon;
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5" aria-label={label} title={title}>
      <Icon size={14} className="shrink-0 text-ink-3" aria-hidden="true" />
      {children}
    </span>
  );
}

function CountryChip({ code, name }) {
  return (
    <span className="inline-flex h-5 items-center rounded-md border border-line bg-subtle px-1.5 font-sans text-[11px] font-semibold tabular-nums text-ink-2" title={name}>{code}</span>
  );
}

function StatusOk({ children }) {
  return <Badge tone="success" dot>{children}</Badge>;
}

const MonoValue = ({ children }) => <span className="break-all font-mono text-[13px] font-medium text-ink">{children}</span>;

// File-type presentation for the documents list (derived from the file name only).
function docType(name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  const isImage = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
  return { ext: ext && ext !== String(name || '').toLowerCase() ? ext.toUpperCase() : 'FILE', icon: isImage ? FileImage : FileText };
}

export default function Profile() {
  const { user, refreshUser, updateUser } = useAuth();

  const [profileData, setProfileData] = useState(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [, setFetchError] = useState('');

  const [formData, setFormData] = useState({
    fullName: '',
    countryCode: '+91',
    phone: '',
    currentAddress: '',
    permanentAddress: '',
    designation: '',
    bankAccountNo: '',
    ifscCode: '',
    bankBranch: ''
  });

  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(null);
  const [rawImageForCrop, setRawImageForCrop] = useState(null);
  const [showPhotoAdjuster, setShowPhotoAdjuster] = useState(false);
  const [documents, setDocuments] = useState([]);
  const [uploadingDocs, setUploadingDocs] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState([]);

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [showFaceModal, setShowFaceModal] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Bank details masking states (Default: MASKED)
  const [showAccountNo, setShowAccountNo] = useState(false);
  const [showIfsc, setShowIfsc] = useState(false);
  const [isAccountFocused, setIsAccountFocused] = useState(false);
  const [isIfscFocused, setIsIfscFocused] = useState(false);
  // Changing the salary account requires the current password (server-enforced)
  const [bankPassword, setBankPassword] = useState('');

  // Helper functions for masking sensitive banking information on display
  const maskBankAccount = (acc) => {
    if (!acc || typeof acc !== 'string') return '';
    const clean = acc.trim();
    if (clean.length <= 4) return '••••';
    const last4 = clean.slice(-4);
    return `•••• •••• ${last4}`;
  };

  const maskIFSC = (ifsc) => {
    if (!ifsc || typeof ifsc !== 'string') return '';
    const clean = ifsc.trim();
    if (clean.length <= 4) return '••••';
    const last4 = clean.slice(-4);
    return `••••••${last4}`;
  };

  useEffect(() => {
    fetchProfileData();
  }, []);

  const fetchProfileData = async () => {
    setProfileLoading(true);
    setFetchError('');
    try {
      const data = await api.get('/profile');
      const p = data.profile || user || {};
      const parsedPhone = parsePhoneWithCountry(p.phone);
      setProfileData(p);
      setFormData({
        fullName: p.full_name || '',
        countryCode: parsedPhone.countryCode || '+91',
        phone: parsedPhone.phone || '',
        currentAddress: p.current_address || '',
        permanentAddress: p.permanent_address || '',
        designation: p.designation || '',
        bankAccountNo: p.bank_account_no || '',
        ifscCode: p.ifsc_code || '',
        bankBranch: p.bank_branch || ''
      });
      setAvatarPreview(p.avatar_url || null);
      setDocuments(data.documents || []);
    } catch (err) {
      console.error('Error fetching profile:', err);
      // Fallback to user from context
      if (user) {
        const parsedPhone = parsePhoneWithCountry(user.phone);
        setProfileData(user);
        setFormData({
          fullName: user.full_name || '',
          countryCode: parsedPhone.countryCode || '+91',
          phone: parsedPhone.phone || '',
          currentAddress: user.current_address || '',
          permanentAddress: user.permanent_address || '',
          designation: user.designation || '',
          bankAccountNo: user.bank_account_no || '',
          ifscCode: user.ifsc_code || '',
          bankBranch: user.bank_branch || ''
        });
        setAvatarPreview(user.avatar_url || null);
      } else {
        setFetchError(err.message || 'Failed to load profile details.');
      }
    } finally {
      setProfileLoading(false);
    }
  };

  const fetchDocuments = async () => {
    try {
      const data = await api.get('/profile/documents');
      setDocuments(data.documents || []);
    } catch (err) {
      console.error('Error fetching documents:', err);
    }
  };

  const showMsg = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files && e.target.files[0];
    // Reset input so re-selecting same file triggers change
    e.target.value = '';
    if (!file) return;

    // Strict original file validations
    const allowedTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp'];
    const ext = file.name ? file.name.split('.').pop().toLowerCase() : '';
    const validExts = ['jpg', 'jpeg', 'png', 'webp'];

    if (!allowedTypes.includes(file.type) && !validExts.includes(ext)) {
      showMsg('error', 'Invalid file type. Only JPG, PNG and WebP images are allowed.');
      return;
    }

    const MAX_SIZE = 5 * 1024 * 1024; // 5MB limit
    if (file.size > MAX_SIZE) {
      showMsg('error', 'File size exceeds maximum limit of 5MB.');
      return;
    }

    // Open WhatsApp-style interactive photo adjuster for all roles (Staff, Intern, Accountant, HR, Admin)
    setRawImageForCrop(file);
    setShowPhotoAdjuster(true);
  };

  const handleApplyCroppedPhoto = async (croppedFile) => {
    setShowPhotoAdjuster(false);
    setRawImageForCrop(null);

    if (!croppedFile) return;

    setAvatarFile(croppedFile);
    setAvatarPreview(URL.createObjectURL(croppedFile));

    // Upload adjusted/cropped photo via existing profile API
    try {
      setLoading(true);
      const form = new FormData();
      form.append('fullName', formData.fullName || displayUser.full_name || '');
      form.append('phone', formData.phone || parsePhoneWithCountry(displayUser.phone).phone || '');
      form.append('countryCode', formData.countryCode || parsePhoneWithCountry(displayUser.phone).countryCode || '+91');
      form.append('currentAddress', formData.currentAddress || displayUser.current_address || '');
      form.append('permanentAddress', formData.permanentAddress || displayUser.permanent_address || '');
      form.append('designation', formData.designation || displayUser.designation || '');
      // Bank details are left out: the server keeps them, and changing them needs the current password
      form.append('avatar', croppedFile);

      const res = await api.put('/profile', form);
      showMsg('success', 'Profile photo updated successfully!');
      notify.success('Profile photo updated');
      if (res.user) {
        setProfileData(res.user);
        if (updateUser) updateUser(res.user);
        if (res.user.avatar_url) {
          invalidateImageCache(res.user.avatar_url);
        }
        setAvatarPreview(res.user.avatar_url || null);
      }
      setAvatarFile(null);
      refreshUser();
    } catch (err) {
      showMsg('error', err.message || 'Failed to upload profile photo');
      notify.error('Couldn’t update photo', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelPhotoAdjust = () => {
    setShowPhotoAdjuster(false);
    setRawImageForCrop(null);
  };

  const handleProfileSubmit = async (e) => {
    if (e) e.preventDefault();
    setMessage({ type: '', text: '' });

    // Strict Field Validations
    if (formData.phone && formData.phone.trim()) {
      const pCheck = validatePhone(formData.phone);
      if (!pCheck.valid) {
        showMsg('error', pCheck.error);
        return false;
      }
    }

    if (formData.designation && formData.designation.trim()) {
      const dCheck = validateDesignation(formData.designation, 'Designation');
      if (!dCheck.valid) {
        showMsg('error', dCheck.error);
        return false;
      }
    }

    if (canEditName && formData.fullName && formData.fullName.trim()) {
      const nCheck = validateFullName(formData.fullName);
      if (!nCheck.valid) {
        showMsg('error', nCheck.error);
        return false;
      }
    }

    if (formData.bankAccountNo && formData.bankAccountNo.trim()) {
      const bCheck = validateBankAccountNo(formData.bankAccountNo);
      if (!bCheck.valid) {
        showMsg('error', bCheck.error);
        return false;
      }
    }

    if (formData.ifscCode && formData.ifscCode.trim()) {
      const iCheck = validateIFSC(formData.ifscCode);
      if (!iCheck.valid) {
        showMsg('error', iCheck.error);
        return false;
      }
    }

    if (formData.bankBranch && formData.bankBranch.trim()) {
      const brCheck = validateBranchName(formData.bankBranch);
      if (!brCheck.valid) {
        showMsg('error', brCheck.error);
        return false;
      }
    }

    if (bankDetailsChanged && !bankPassword) {
      showMsg('error', 'Enter your current password to change bank details.');
      return false;
    }

    setLoading(true);

    try {
      const form = new FormData();
      if (bankDetailsChanged) form.append('currentPassword', bankPassword);
      form.append('fullName', formData.fullName);
      form.append('phone', formData.phone);
      form.append('countryCode', formData.countryCode || '+91');
      form.append('currentAddress', formData.currentAddress);
      form.append('permanentAddress', formData.permanentAddress);
      form.append('designation', formData.designation);
      form.append('bankAccountNo', formData.bankAccountNo);
      form.append('ifscCode', formData.ifscCode);
      form.append('bankBranch', formData.bankBranch);
      if (avatarFile) {
        form.append('avatar', avatarFile);
      }

      const res = await api.put('/profile', form);
      showMsg('success', 'Profile updated successfully!');
      notify.success('Profile updated');
      if (res.user) {
        setProfileData(res.user);
        const savedPhone = parsePhoneWithCountry(res.user.phone);
        setFormData({
          fullName: res.user.full_name || '',
          countryCode: savedPhone.countryCode || formData.countryCode || '+91',
          phone: savedPhone.phone || '',
          currentAddress: res.user.current_address || '',
          permanentAddress: res.user.permanent_address || '',
          designation: res.user.designation || '',
          bankAccountNo: res.user.bank_account_no || '',
          ifscCode: res.user.ifsc_code || '',
          bankBranch: res.user.bank_branch || ''
        });
        if (updateUser) updateUser(res.user);
        if (res.user.avatar_url) {
          invalidateImageCache(res.user.avatar_url);
        }
        setAvatarPreview(res.user.avatar_url || null);
      }
      setAvatarFile(null);
      setBankPassword('');
      refreshUser();
      return true;
    } catch (err) {
      showMsg('error', err.message || 'Failed to update profile');
      notify.error('Couldn’t update profile', err.message);
      return false;
    } finally {
      setLoading(false);
    }
  };

  // Upload Multiple Documents
  const handleUploadDocuments = async (e) => {
    e.preventDefault();
    if (selectedFiles.length === 0) {
      showMsg('error', 'Please select at least one document to upload.');
      return;
    }

    setUploadingDocs(true);
    try {
      const form = new FormData();
      for (let i = 0; i < selectedFiles.length; i++) {
        form.append('files', selectedFiles[i]);
      }

      const res = await api.post('/profile/documents', form);
      showMsg('success', res.message || 'Documents uploaded successfully!');
      notify.success('Documents uploaded');
      setSelectedFiles([]);
      setDocuments(res.documents || []);
    } catch (err) {
      showMsg('error', err.message || 'Failed to upload documents');
      notify.error('Upload failed', err.message);
    } finally {
      setUploadingDocs(false);
    }
  };

  const handleDeleteDocument = async (id, name) => {
    if (!window.confirm(`Delete document "${name}"?`)) return;
    try {
      await api.delete(`/profile/documents/${id}`);
      showMsg('success', 'Document deleted');
      notify.success('Document deleted', name);
      fetchDocuments();
    } catch (err) {
      showMsg('error', err.message || 'Failed to delete');
      notify.error('Couldn’t delete document', err.message);
    }
  };

  const displayUser = profileData || user;
  const sameVal = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
  const bankDetailsChanged = Boolean(displayUser) && (
    !sameVal(formData.bankAccountNo, displayUser.bank_account_no)
    || !sameVal(formData.ifscCode, displayUser.ifsc_code)
    || !sameVal(formData.bankBranch, displayUser.bank_branch)
  );

  // Escape key listener for Edit Profile modal
  useEffect(() => {
    if (!isEditModalOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsEditModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isEditModalOpen]);

  if (profileLoading && !displayUser) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <span className="sr-only" role="status">Loading profile...</span>
        <Card className="flex-row items-center gap-5 p-5 sm:p-6" aria-hidden="true">
          <Skeleton className="h-20 w-20 shrink-0 rounded-full sm:h-24 sm:w-24" />
          <div className="flex-1 space-y-2.5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-1/2" />
            <Skeleton className="h-3.5 w-1/3" />
          </div>
        </Card>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3" aria-hidden="true">
          <Card className="gap-4 p-5 lg:col-span-2">
            <Skeleton className="h-4 w-40" />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {[0, 1, 2, 3].map((i) => <div key={i} className="space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-9 w-full" /></div>)}
            </div>
          </Card>
          <Card className="gap-3 p-5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
          </Card>
        </div>
      </div>
    );
  }

  if (!displayUser) return null;

  const isAdmin = displayUser.role === 'Admin';
  const canEditName = displayUser.role === 'Admin' || displayUser.role === 'HR';
  const isHR = displayUser.role === 'HR';
  const isStaffOrIntern = displayUser.role === 'Staff' || displayUser.role === 'Intern' || displayUser.role === 'Accountant';
  const isAttendanceEnabled = isStaffOrIntern || isHR;

  // Dynamic Country Code & Flag Resolution (Derived directly from current verified profile phone)
  const parsedPhone = parsePhoneWithCountry(displayUser.phone);
  const activeCountryCode = parsedPhone.countryCode || '+91';
  const matchedCountry = COUNTRY_CODES.find(c => c.code === activeCountryCode) || COUNTRY_CODES[0];
  const activeLocalPhone = parsedPhone.phone || '—';
  const displayPhoneFormatted = parsedPhone.phone ? `${activeCountryCode} ${parsedPhone.phone}` : 'not set';


  // =========================================================================
  // 1. ADMIN PROFILE VIEW (ADMIN ONLY)
  // =========================================================================
  if (isAdmin) {
    return (
      <div className="flex flex-col gap-6">

        {/* ================= Profile header ================= */}
        <ProfileHeader
          avatar={(
            <ProfileAvatar
              src={avatarPreview || displayUser.avatar_url}
              name={displayUser.full_name}
              fallback={displayUser.full_name?.charAt(0) || 'A'}
              onChange={handleAvatarChange}
              inputId="pf-admin-avatar"
            />
          )}
          name={displayUser.full_name}
          designation={displayUser.designation || 'Ceo Founder'}
          badges={(
            <>
              <Badge tone="navy" icon={Crown}>Admin</Badge>
              <Badge tone="neutral" icon={Globe}>{displayUser.work_mode || 'ONSITE'}</Badge>
            </>
          )}
          employeeId={displayUser.employee_id || 'SHM-ADM-001'}
          contact={(
            <>
              <ContactItem icon={Mail} title={displayUser.email}>
                <span className="truncate">{displayUser.email}</span>
              </ContactItem>
              <ContactItem icon={Phone} label={`Phone ${displayPhoneFormatted}`}>
                <span className="tabular-nums text-ink">{activeLocalPhone}</span>
                <CountryChip code={activeCountryCode} name={matchedCountry.name} />
              </ContactItem>
            </>
          )}
          actions={(
            <Button
              icon={Edit3}
              onClick={() => setIsEditModalOpen(true)}
              aria-haspopup="dialog"
              className="w-full max-sm:h-11 sm:w-auto"
            >
              Edit profile
            </Button>
          )}
        />

        {/* Global feedback */}
        <FeedbackAlert message={message} />

        {/* ================= Content grid ================= */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">

          <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
            {/* Personal information */}
            <Card>
              <CardHeader
                icon={User}
                title="Personal information"
                description="Your basic information and contact details"
                badge={<Badge tone="success" dot>Verified</Badge>}
              />
              <CardBody>
                <DescriptionList
                  columns={2}
                  items={[
                    { label: 'Employee ID', value: <MonoValue>{displayUser.employee_id || 'SHM-ADM-001'}</MonoValue> },
                    { label: 'Full name', value: displayUser.full_name },
                    { label: 'Designation', value: displayUser.designation || 'Ceo Founder' },
                    {
                      label: 'Phone number',
                      value: (
                        <span className="inline-flex items-center gap-2 leading-none">
                          <CountryChip code={activeCountryCode} name={matchedCountry.name} />
                          <span className="font-mono tabular-nums">{activeLocalPhone}</span>
                        </span>
                      )
                    },
                    { label: 'Corporate email', value: <span className="break-all">{displayUser.email}</span> },
                  ]}
                />
              </CardBody>
            </Card>

            {/* Work mode & address */}
            <Card>
              <CardHeader icon={Briefcase} title="Work mode & address" description="Your current work arrangement and location" />
              <CardBody>
                <DescriptionList
                  columns={2}
                  items={[
                    {
                      label: 'Current address',
                      value: (
                        <span className="inline-flex items-start gap-2 capitalize">
                          <MapPin size={14} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                          {displayUser.current_address || 'Corporate Hub'}
                        </span>
                      )
                    },
                    {
                      label: 'Permanent address',
                      value: (
                        <span className="inline-flex items-start gap-2 capitalize">
                          <Home size={14} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                          {displayUser.permanent_address || 'pendurthi , visakhapatnam'}
                        </span>
                      )
                    },
                  ]}
                />
              </CardBody>
            </Card>
          </div>

          {/* Account status */}
          <Card>
            <CardHeader icon={ShieldCheck} title="Account status" description="Your account and access information" />
            <CardBody className="flex flex-col gap-5">
              <DescriptionList
                columns={2}
                items={[
                  {
                    label: 'Account role',
                    value: (
                      <span className="inline-flex items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-900 text-white" aria-hidden="true">
                          <Crown size={14} />
                        </span>
                        Admin
                      </span>
                    )
                  },
                  { label: 'Account status', value: <Badge tone="success" dot>{displayUser.status || 'Active'}</Badge> },
                ]}
              />
              <Callout tone="success" icon={CheckCircle2} title="Your account is in good standing">
                All systems operational
              </Callout>
            </CardBody>
          </Card>
        </div>

        {/* ================= Admin edit profile modal ================= */}
        {isEditModalOpen && typeof document !== 'undefined' && createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !loading) setIsEditModalOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pf-edit-title"
              className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-[720px] sm:rounded-card"
            >
              <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
              {/* Header */}
              <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4 max-sm:px-4">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500" aria-hidden="true">
                    <Edit3 size={18} />
                  </span>
                  <div className="min-w-0">
                    <h3 id="pf-edit-title" className="font-display text-base font-semibold leading-6 text-ink">Edit profile</h3>
                    <p className="mt-0.5 text-[13px] leading-5 text-ink-3">Update your basic information and contact details</p>
                  </div>
                </div>
                <IconButton icon={X} label="Close" size="sm" onClick={() => setIsEditModalOpen(false)} />
              </div>

              {/* Form */}
              <form onSubmit={async (e) => {
                const ok = await handleProfileSubmit(e);
                if (ok) {
                  setIsEditModalOpen(false);
                }
              }} className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 max-sm:px-4 max-sm:py-4">

                  {/* Profile photo */}
                  <div className="flex items-center gap-4 rounded-control border border-line bg-subtle p-3 max-sm:gap-3">
                    <div className="relative shrink-0">
                      <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-xl font-bold text-brand-600 ring-1 ring-inset ring-brand-100">
                        <ProtectedAvatar
                          src={avatarPreview || displayUser.avatar_url}
                          alt={displayUser.full_name}
                          fallback={displayUser.full_name?.charAt(0) || 'A'}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <label
                        htmlFor="pf-modal-avatar"
                        className="absolute -bottom-1 -right-1 flex h-7 w-7 max-sm:h-9 max-sm:w-9 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-surface text-ink-2 shadow-raised transition-colors hover:bg-subtle hover:text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500"
                        title="Change Photo"
                      >
                        <Camera size={12} aria-hidden="true" />
                        <span className="sr-only">Change profile photo</span>
                        <input id="pf-modal-avatar" type="file" accept=".jpg,.jpeg,.png" onChange={handleAvatarChange} className="sr-only" />
                      </label>
                    </div>
                    <div className="min-w-0 text-left">
                      <span className="block text-sm font-medium text-ink">Profile picture</span>
                      <span className="block text-xs text-ink-3">Click the camera icon to upload and adjust your photo</span>
                    </div>
                  </div>

                  {/* Full name & designation */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="pf-adm-name" className={labelCls}>
                        Full name {reqMark}
                      </label>
                      <input
                        id="pf-adm-name"
                        type="text"
                        required
                        maxLength={60}
                        value={formData.fullName}
                        onChange={(e) => setFormData({ ...formData, fullName: sanitizeFullName(e.target.value) })}
                        className={inputCls}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="pf-adm-desig" className={labelCls}>Designation</label>
                      <input
                        id="pf-adm-desig"
                        type="text"
                        maxLength={50}
                        value={formData.designation}
                        onChange={(e) => setFormData({ ...formData, designation: sanitizeDesignation(e.target.value) })}
                        placeholder="e.g. CEO / Founder"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  {/* Phone & email */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="pf-adm-phone" className={labelCls}>Phone number</label>
                      <div className="flex items-center gap-2">
                        <label htmlFor="pf-adm-cc" className="sr-only">Country code</label>
                        <select
                          id="pf-adm-cc"
                          value={formData.countryCode}
                          onChange={(e) => setFormData({ ...formData, countryCode: e.target.value })}
                          className={selectCls}
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.flag} {c.code}
                            </option>
                          ))}
                        </select>
                        <input
                          id="pf-adm-phone"
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: sanitizePhone(e.target.value) })}
                          placeholder="8367248639"
                          className={phoneCls}
                        />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="pf-adm-email" className={labelCls}>
                        Corporate email
                        <span className="ml-auto inline-flex items-center gap-1 text-xs font-normal text-ink-3"><Lock size={11} aria-hidden="true" />Read only</span>
                      </label>
                      <input
                        id="pf-adm-email"
                        type="text"
                        readOnly
                        value={displayUser.email}
                        className={readOnlyCls}
                      />
                    </div>
                  </div>

                  {/* Addresses */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="pf-adm-cur-addr" className={labelCls}>Current address</label>
                      <textarea
                        id="pf-adm-cur-addr"
                        rows={2}
                        maxLength={500}
                        value={formData.currentAddress}
                        onChange={(e) => setFormData({ ...formData, currentAddress: e.target.value })}
                        placeholder="Current residential / corporate address..."
                        className={textareaCls}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="pf-adm-perm-addr" className={labelCls}>Permanent address</label>
                      <textarea
                        id="pf-adm-perm-addr"
                        rows={2}
                        maxLength={500}
                        value={formData.permanentAddress}
                        onChange={(e) => setFormData({ ...formData, permanentAddress: e.target.value })}
                        placeholder="Permanent residential address..."
                        className={textareaCls}
                      />
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 max-sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&>*]:w-full max-sm:[&>*]:h-11 sm:[&>*]:w-auto">
                  <Button variant="secondary" onClick={() => setIsEditModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={loading} loading={loading} icon={Save}>
                    Save changes
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

        {/* WhatsApp-Style Profile Photo Adjuster Modal */}
        <PhotoAdjusterModal
          isOpen={showPhotoAdjuster}
          imageFile={rawImageForCrop}
          onCancel={handleCancelPhotoAdjust}
          onApply={handleApplyCroppedPhoto}
        />

      </div>
    );
  }

  // =========================================================================
  // 2. PROFILE VIEW FOR HR, STAFF, INTERN, ACCOUNTANT
  // =========================================================================
  return (
    <div className="flex flex-col gap-6">

      {/* ================= Profile header ================= */}
      <ProfileHeader
        avatar={(
          <ProfileAvatar
            src={avatarPreview || displayUser.avatar_url}
            name={displayUser.full_name}
            fallback={displayUser.full_name?.charAt(0)}
            onChange={handleAvatarChange}
            inputId="pf-avatar"
          />
        )}
        name={displayUser.full_name}
        designation={displayUser.designation || 'Specialist'}
        badges={(
          <>
            <Badge tone="brand">{displayUser.role}</Badge>
            <Badge tone={displayUser.work_mode === 'Work From Home' ? 'info' : 'neutral'} icon={Globe}>
              {displayUser.work_mode || 'Onsite'}
            </Badge>
          </>
        )}
        employeeId={displayUser.employee_id || 'SHM-EMP'}
        contact={(
          <>
            <ContactItem icon={Mail}>
              <span className="break-all">{displayUser.email}</span>
            </ContactItem>
            {parsedPhone.phone && (
              <ContactItem icon={Phone} label={`Phone ${displayPhoneFormatted}`}>
                <span className="tabular-nums text-ink">{activeLocalPhone}</span>
                <CountryChip code={activeCountryCode} name={matchedCountry.name} />
              </ContactItem>
            )}
          </>
        )}
        aside={isStaffOrIntern ? (
          /* Merit points (Staff, Intern & Accountant only) */
          <div className="flex items-center gap-3 rounded-card bg-brand-900 px-4 py-3 text-white">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white" aria-hidden="true">
              <Award size={18} />
            </span>
            <div className="text-left">
              <span className="block text-[13px] text-white/65">Merit points</span>
              <span className="font-serif text-2xl leading-tight tabular-nums">{displayUser.reward_points || 0} <span className="font-sans text-[13px] text-white/65">points</span></span>
            </div>
          </div>
        ) : null}
      />

      <FeedbackAlert message={message} />

      {/* Main grid — 3 cols for attendance-enabled users (with sidebar) */}
      <div className={`grid grid-cols-1 items-start ${isAttendanceEnabled ? 'lg:grid-cols-3' : ''} gap-6`}>

        {/* Form column */}
        <div className={`${isAttendanceEnabled ? 'lg:col-span-2' : ''} flex min-w-0 flex-col gap-6`}>

          {/* Personal & work details */}
          <Card>
            <CardHeader icon={User} title="Personal & work details" description="Keep your contact, address and bank details up to date" />

            <form onSubmit={handleProfileSubmit}>
              <CardBody className="flex flex-col gap-6">

                {/* Identity & contact */}
                <FormGroup first icon={User} title="Identity & contact" description="Your name, role and how to reach you">

                  {/* Full name & designation */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="pf-name" className={labelCls}>
                        Full name
                        <span className="ml-auto text-xs font-normal text-ink-3">{canEditName ? '(Editable by Execs)' : '(Read Only)'}</span>
                      </label>
                      <input
                        id="pf-name"
                        type="text"
                        required
                        maxLength={60}
                        readOnly={!canEditName}
                        value={formData.fullName}
                        onChange={(e) => setFormData({ ...formData, fullName: sanitizeFullName(e.target.value) })}
                        className={canEditName ? inputCls : readOnlyCls}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="pf-desig" className={labelCls}>Designation</label>
                      <input
                        id="pf-desig"
                        type="text"
                        maxLength={50}
                        value={formData.designation}
                        onChange={(e) => setFormData({ ...formData, designation: sanitizeDesignation(e.target.value) })}
                        placeholder="e.g. Developer"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  {/* Phone & email */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="pf-phone" className={labelCls}>Phone number</label>
                      <div className="flex items-center gap-2">
                        <label htmlFor="pf-cc" className="sr-only">Country code</label>
                        <select
                          id="pf-cc"
                          value={formData.countryCode}
                          onChange={(e) => setFormData({ ...formData, countryCode: e.target.value })}
                          className={selectCls}
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.flag} {c.code}
                            </option>
                          ))}
                        </select>
                        <input
                          id="pf-phone"
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: sanitizePhone(e.target.value) })}
                          placeholder="9876543210"
                          className={phoneCls}
                        />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="pf-email" className={labelCls}>
                        Corporate email
                        <span className="ml-auto inline-flex items-center gap-1 text-xs font-normal text-ink-3"><Lock size={11} aria-hidden="true" />Read only</span>
                      </label>
                      <input
                        id="pf-email"
                        type="text"
                        readOnly
                        value={displayUser.email}
                        className={readOnlyCls}
                      />
                    </div>
                  </div>

                  {/* Work mode */}
                  <div>
                    <span className={labelCls}>Assigned work mode</span>
                    <div className="flex flex-col justify-between gap-2 rounded-control border border-line bg-subtle px-3 py-2 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-2 text-sm font-medium text-ink">
                        <Globe size={15} className="text-ink-3" aria-hidden="true" />
                        <span>{displayUser.work_mode || 'Onsite'}</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs text-ink-3"><Lock size={11} aria-hidden="true" />Managed by Admin/HR</span>
                    </div>
                  </div>
                </FormGroup>

                {/* Addresses */}
                <FormGroup icon={MapPin} title="Addresses" description="Where you live now and your permanent address">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="pf-cur-addr" className={labelCls}>Current address</label>
                      <textarea
                        id="pf-cur-addr"
                        rows={2}
                        maxLength={500}
                        value={formData.currentAddress}
                        onChange={(e) => setFormData({ ...formData, currentAddress: e.target.value })}
                        placeholder="Current residential address..."
                        className={textareaCls}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="pf-perm-addr" className={labelCls}>Permanent address</label>
                      <textarea
                        id="pf-perm-addr"
                        rows={2}
                        maxLength={500}
                        value={formData.permanentAddress}
                        onChange={(e) => setFormData({ ...formData, permanentAddress: e.target.value })}
                        placeholder="Permanent residential address..."
                        className={textareaCls}
                      />
                    </div>
                  </div>
                </FormGroup>

                {/* Banking information */}
                <fieldset className="flex min-w-0 flex-col gap-4 border-t border-line pt-6">
                  <legend className="sr-only">Banking & direct deposit information</legend>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                        <CreditCard size={16} className="text-brand-500" aria-hidden="true" />
                        Banking &amp; direct deposit
                      </h3>
                      <p className="mt-1 text-[13px] leading-5 text-ink-3">Used for salary payouts</p>
                    </div>
                    <Badge tone="success" size="xs" icon={Shield}>Masked for security</Badge>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="min-w-0">
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="pf-bank-acc" className="text-[13px] font-medium text-ink-2">Bank account no</label>
                        {formData.bankAccountNo && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setShowAccountNo(!showAccountNo)}
                            className={revealBtn}
                            title={showAccountNo ? "Hide Account Number" : "Reveal Account Number"}
                          >
                            {showAccountNo ? <EyeOff size={12} aria-hidden="true" /> : <Eye size={12} aria-hidden="true" />}
                            <span>{showAccountNo ? "Hide" : "Show"}</span>
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="pf-bank-acc"
                          type="text"
                          inputMode="numeric"
                          maxLength={16}
                          value={isAccountFocused || showAccountNo ? formData.bankAccountNo : maskBankAccount(formData.bankAccountNo)}
                          onFocus={() => setIsAccountFocused(true)}
                          onBlur={() => setIsAccountFocused(false)}
                          onChange={(e) => setFormData({ ...formData, bankAccountNo: sanitizeBankAccount(e.target.value) })}
                          placeholder="Account Number"
                          className={`h-9 max-sm:h-11 w-full pl-3 font-mono ${ctrlSkin} ${formData.bankAccountNo ? 'pr-9 max-sm:pr-11' : 'pr-3'}`}
                        />
                        {formData.bankAccountNo && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setShowAccountNo(!showAccountNo)}
                            className={inlineEyeBtn}
                            title={showAccountNo ? "Hide Account Number" : "Reveal Account Number"}
                            aria-label={showAccountNo ? "Hide Account Number" : "Reveal Account Number"}
                          >
                            {showAccountNo ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="pf-ifsc" className="text-[13px] font-medium text-ink-2">IFSC code</label>
                        {formData.ifscCode && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setShowIfsc(!showIfsc)}
                            className={revealBtn}
                            title={showIfsc ? "Hide IFSC Code" : "Reveal IFSC Code"}
                          >
                            {showIfsc ? <EyeOff size={12} aria-hidden="true" /> : <Eye size={12} aria-hidden="true" />}
                            <span>{showIfsc ? "Hide" : "Show"}</span>
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="pf-ifsc"
                          type="text"
                          maxLength={12}
                          value={isIfscFocused || showIfsc ? formData.ifscCode : maskIFSC(formData.ifscCode)}
                          onFocus={() => setIsIfscFocused(true)}
                          onBlur={() => setIsIfscFocused(false)}
                          onChange={(e) => setFormData({ ...formData, ifscCode: sanitizeIFSC(e.target.value) })}
                          placeholder="e.g. SBIN0001234"
                          className={`h-9 max-sm:h-11 w-full pl-3 font-mono uppercase ${ctrlSkin} ${formData.ifscCode ? 'pr-9 max-sm:pr-11' : 'pr-3'}`}
                        />
                        {formData.ifscCode && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setShowIfsc(!showIfsc)}
                            className={inlineEyeBtn}
                            title={showIfsc ? "Hide IFSC Code" : "Reveal IFSC Code"}
                            aria-label={showIfsc ? "Hide IFSC Code" : "Reveal IFSC Code"}
                          >
                            {showIfsc ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="pf-branch" className="text-[13px] font-medium text-ink-2">Branch name</label>
                      </div>
                      <input
                        id="pf-branch"
                        type="text"
                        maxLength={60}
                        value={formData.bankBranch}
                        onChange={(e) => setFormData({ ...formData, bankBranch: sanitizeBranchName(e.target.value) })}
                        placeholder="Branch Location"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  {bankDetailsChanged && (
                    <div className="min-w-0 md:max-w-sm">
                      <label htmlFor="pf-bank-password" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                        Current password <span className="text-danger-600" aria-hidden="true">*</span>
                      </label>
                      <input
                        id="pf-bank-password"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={bankPassword}
                        onChange={(e) => setBankPassword(e.target.value)}
                        placeholder="Confirm it's you"
                        aria-describedby="pf-bank-password-hint"
                        className={inputCls}
                      />
                      <p id="pf-bank-password-hint" className="mt-1.5 text-xs text-ink-3">
                        Required to change where your salary is paid. You'll get an email confirming the change.
                      </p>
                    </div>
                  )}
                </fieldset>
              </CardBody>

              {/* Submit: pinned to the bottom of the viewport while the form is on screen */}
              <div className="sticky bottom-0 z-10 flex flex-col-reverse gap-2 rounded-b-card border-t border-line bg-surface/95 px-5 py-3 max-sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[13px] text-ink-3">Changes update your employee record.</p>
                <Button
                  type="submit"
                  disabled={loading}
                  loading={loading}
                  icon={Save}
                  className="w-full max-sm:h-11 sm:w-auto"
                >
                  Save changes
                </Button>
              </div>
            </form>
          </Card>

          {/* Documents */}
          {isStaffOrIntern && (
            <Card>
              <CardHeader
                icon={Paperclip}
                title="Documents & credentials"
                description="PAN, Aadhaar, degree certificates, offer letter"
                actions={(
                  <span className="text-[13px] text-ink-4"><span className="tabular-nums">{documents.length}</span> files uploaded</span>
                )}
              />

              {/* Upload form */}
              <form onSubmit={handleUploadDocuments} className="border-b border-line bg-subtle px-5 py-4 max-sm:px-4">
                <div className="mb-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <label htmlFor="pf-docs" className="text-[13px] font-medium text-ink-2">
                    Attach new documents (PAN, Aadhaar, Degree, Offer Letter)
                  </label>
                  <span className="text-xs text-ink-3">PDF, DOC, DOCX, JPG, PNG (Max 10MB)</span>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <input
                    id="pf-docs"
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                    onChange={(e) => setSelectedFiles(e.target.files)}
                    className="min-w-0 flex-1 cursor-pointer rounded-control border border-dashed border-line-strong bg-surface p-1.5 text-[13px] text-ink-2 file:mr-3 file:h-7 max-sm:file:h-9 file:cursor-pointer file:rounded-md file:border-0 file:bg-muted file:px-3 file:text-xs file:font-medium file:text-ink-2 hover:file:bg-line focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500"
                  />
                  <Button
                    type="submit"
                    disabled={uploadingDocs || selectedFiles.length === 0}
                    loading={uploadingDocs}
                    icon={Upload}
                    className="w-full max-sm:h-11 sm:w-auto"
                  >
                    Upload documents
                  </Button>
                </div>
              </form>

              {/* Documents list */}
              {documents.length === 0 ? (
                <EmptyState
                  compact
                  icon={FileText}
                  title="No documents uploaded yet."
                  description="Uploaded files will appear here."
                />
              ) : (
                <ul className="divide-y divide-line">
                  {documents.map((doc) => {
                    const t = docType(doc.file_name);
                    const TypeIcon = t.icon;
                    return (
                      <li key={doc.id} className="group flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-brand-50/60 max-sm:flex-wrap max-sm:gap-y-1 max-sm:px-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500" aria-hidden="true">
                            <TypeIcon size={16} />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink" title={doc.file_name}>{doc.file_name}</p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-4">
                              <span className="font-semibold text-ink-2">{t.ext}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{doc.file_size ? `${(doc.file_size / 1024).toFixed(1)} KB` : 'Attached'}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{new Date(doc.uploaded_at).toLocaleDateString()}</span>
                            </p>
                          </div>
                        </div>

                        <RowActions className="shrink-0 gap-0.5 max-sm:ml-auto">
                          <button
                            type="button"
                            onClick={() => viewProtectedFile(doc.file_url, doc.file_name)}
                            className={`${docActionBtn} hover:bg-muted hover:text-brand-600`}
                            title="View / Preview Document"
                            aria-label={`View ${doc.file_name}`}
                          >
                            <Eye size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadProtectedFile(doc.file_url, doc.file_name)}
                            className={`${docActionBtn} hover:bg-muted hover:text-ink`}
                            title="Download Document"
                            aria-label={`Download ${doc.file_name}`}
                          >
                            <Download size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDocument(doc.id, doc.file_name)}
                            className={`${docActionBtn} hover:bg-danger-50 hover:text-danger-700`}
                            title="Delete Document"
                            aria-label={`Delete ${doc.file_name}`}
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </RowActions>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}

        </div>

        {/* Sidebar: security & biometrics (Staff, Intern, Accountant & HR) */}
        {isAttendanceEnabled && (
          <div className="flex min-w-0 flex-col gap-6">

            {/* Hardware & security binding */}
            <Card>
              <CardHeader
                icon={ShieldCheck}
                title="Hardware & security binding"
                badge={isHR ? <Badge tone="neutral" size="xs">Not Required for HR</Badge> : null}
              />
              <CardBody className="flex flex-col gap-4">
                <p className="text-[13px] leading-5 text-ink-3">
                  {isHR
                    ? 'HR attendance and system access are protected via Biometric Face ID, GPS Geofence verification, and Field Visit authorization. Hardware and machine binding is not required for HR personnel.'
                    : 'Your account is bound to your authorized hardware and network IP. Unauthorized logins will freeze workspace access.'}
                </p>

                {isHR ? (
                  <DescriptionList
                    items={[
                      { label: 'Hardware device policy', value: <MonoValue>Not Required for HR (Flexible Device Access)</MonoValue> },
                      { label: 'Location & geofence policy', value: <MonoValue>Office Perimeter & Approved Field Visit Active</MonoValue> },
                      { label: 'Account security status', value: <StatusOk>{displayUser.status || 'Active'} & Verified</StatusOk> },
                    ]}
                  />
                ) : (
                  <DescriptionList
                    items={[
                      { label: 'Bound device fingerprint', value: <MonoValue>{displayUser.bound_device_fingerprint || 'Pending Activation Binding'}</MonoValue> },
                      { label: 'Authorized network IP', value: <MonoValue>{displayUser.bound_ip || 'Auto-Bound on Sign-in'}</MonoValue> },
                      { label: 'Account security status', value: <StatusOk>{displayUser.status || 'Active'} & Verified</StatusOk> },
                    ]}
                  />
                )}
              </CardBody>
            </Card>

            {/* Biometric Face ID */}
            <Card>
              <CardHeader
                icon={ScanFace}
                title="Face recognition"
                badge={(
                  <Badge tone={displayUser.is_face_enrolled ? 'success' : 'warning'} dot>
                    {displayUser.is_face_enrolled ? 'Active' : 'Pending'}
                  </Badge>
                )}
              />
              <CardBody className="flex flex-col gap-4">
                <p className="text-[13px] leading-5 text-ink-3">
                  Your biometric facial scan is required for secure daily punch-in, punch-out, and attendance verification.
                </p>

                <DescriptionList
                  items={[
                    {
                      label: 'Enrollment status',
                      value: (
                        <span className={displayUser.is_face_enrolled ? 'text-success-700' : 'text-warning-700'}>
                          {displayUser.is_face_enrolled ? 'Face ID Registered' : 'Not Enrolled'}
                        </span>
                      )
                    },
                    displayUser.face_enrolled_at && {
                      label: 'Registered',
                      value: <span className="tabular-nums">{new Date(displayUser.face_enrolled_at).toLocaleDateString()}</span>
                    },
                  ]}
                />

                <Button
                  variant={displayUser.is_face_enrolled ? 'secondary' : 'primary'}
                  icon={Camera}
                  onClick={() => setShowFaceModal(true)}
                  aria-haspopup="dialog"
                  className="w-full max-sm:h-11"
                >
                  {displayUser.is_face_enrolled ? 'Re-scan / update Face ID' : 'Enroll Face ID'}
                </Button>
              </CardBody>
            </Card>

          </div>
        )}

      </div>

      {/* Face ID Modal */}
      {isAttendanceEnabled && (
        <FaceEnrollmentModal
          isOpen={showFaceModal}
          onClose={() => setShowFaceModal(false)}
          onSuccess={() => {
            setShowFaceModal(false);
            refreshUser();
            fetchProfileData();
          }}
          user={displayUser}
        />
      )}

      {/* WhatsApp-Style Profile Photo Adjuster Modal */}
      <PhotoAdjusterModal
        isOpen={showPhotoAdjuster}
        imageFile={rawImageForCrop}
        onCancel={handleCancelPhotoAdjust}
        onApply={handleApplyCroppedPhoto}
      />

    </div>
  );
}
