import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  User, Mail, Phone, Calendar, ShieldCheck, MapPin,
  CreditCard, Award, Camera, Save, Loader2, AlertCircle,
  CheckCircle, FileText, Upload, Trash2, Download, Paperclip,
  ScanFace, Sparkles, Cpu, Globe, CheckCircle2, Edit3,
  Building, Briefcase, Home, Shield, X, Check, Users, ChevronDown,
  Crown, Eye, EyeOff, BadgeCheck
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

/* ------------------------------------------------------------------ */
/* Presentation-only constants & helpers                               */
/* ------------------------------------------------------------------ */
const BANNER_BG = 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)';
const MODAL_HEADER_BG = 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)';

const cardCls = 'overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const inputSkin = 'rounded-lg border border-slate-200 bg-[#F8FAFC] text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const inputCls = `h-10 w-full px-3 ${inputSkin}`;
const phoneCls = `h-10 min-w-0 flex-1 px-3 font-mono ${inputSkin}`;
const selectCls = `h-10 w-[112px] shrink-0 cursor-pointer px-2 ${inputSkin}`;
const textareaCls = `w-full resize-none px-3 py-2.5 ${inputSkin}`;
const readOnlyCls = 'h-10 w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 text-[13px] text-slate-500 outline-none';
const labelCls = 'mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-700';

const btnPrimary = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-[#246BDE]';
const btnGhost = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]';
const iconBtn = 'inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE]';
const revealBtn = 'inline-flex cursor-pointer items-center gap-1 rounded text-[11px] font-semibold text-[#246BDE] transition-colors hover:text-[#1A56B7] focus-visible:outline-2 focus-visible:outline-[#246BDE]';
const inlineEyeBtn = 'absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700';
const navyChip = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-white';

function FeedbackAlert({ message }) {
  if (!message.text) return null;
  const isError = message.type === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${isError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
    >
      {isError
        ? <AlertCircle size={16} className="shrink-0 text-rose-600" aria-hidden="true" />
        : <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />}
      <span>{message.text}</span>
    </div>
  );
}

function CardHeader({ icon, title, subtitle, aside }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
      <div className="flex min-w-0 items-center gap-2.5">
        {React.createElement(icon, { size: 18, className: 'shrink-0 text-[#246BDE]', 'aria-hidden': true })}
        <div className="min-w-0">
          <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {aside}
    </div>
  );
}

function InfoRow({ icon, label, mono, breakAll, children }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-4">
      <dt className="flex shrink-0 items-center gap-2 text-xs font-medium text-slate-500 sm:w-40">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-[#F8FAFC] text-slate-500">
          {React.createElement(icon, { size: 14, 'aria-hidden': true })}
        </span>
        {label}
      </dt>
      <dd className={`min-w-0 flex-1 text-[13px] font-semibold text-[#0F172A] ${mono ? 'font-mono' : ''} ${breakAll ? 'break-all' : 'break-words'}`}>
        {children}
      </dd>
    </div>
  );
}

function SecurityTile({ label, mono, children }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
      <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      <span className={`mt-0.5 block break-all text-[12px] font-semibold text-[#0F172A] ${mono ? 'font-mono' : ''}`}>{children}</span>
    </div>
  );
}

function StatusOk({ children }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-emerald-700">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
      {children}
    </span>
  );
}

function BannerAvatar({ src, name, fallback, onChange, inputId }) {
  return (
    <div className="relative shrink-0">
      <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-3xl font-bold text-[#1A56B7] ring-4 ring-white/15 sm:h-28 sm:w-28">
        <ProtectedAvatar src={src} alt={name} fallback={fallback} className="h-full w-full object-cover" />
      </div>
      <label
        htmlFor={inputId}
        className="absolute bottom-0.5 right-0.5 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#246BDE] text-white shadow-md ring-2 ring-[#0B1B3A] transition-colors hover:bg-[#1A56B7] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-white"
        title="Upload Profile Photo"
      >
        <Camera size={15} aria-hidden="true" />
        <span className="sr-only">Upload profile photo</span>
        <input id={inputId} type="file" accept=".jpg,.jpeg,.png" onChange={onChange} className="sr-only" />
      </label>
    </div>
  );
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
      form.append('bankAccountNo', formData.bankAccountNo || '');
      form.append('ifscCode', formData.ifscCode || '');
      form.append('bankBranch', formData.bankBranch || '');
      form.append('avatar', croppedFile);

      const res = await api.put('/profile', form);
      showMsg('success', 'Profile photo updated successfully!');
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

    setLoading(true);

    try {
      const form = new FormData();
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
      refreshUser();
      return true;
    } catch (err) {
      showMsg('error', err.message || 'Failed to update profile');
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
      setSelectedFiles([]);
      setDocuments(res.documents || []);
    } catch (err) {
      showMsg('error', err.message || 'Failed to upload documents');
    } finally {
      setUploadingDocs(false);
    }
  };

  const handleDeleteDocument = async (id, name) => {
    if (!window.confirm(`Delete document "${name}"?`)) return;
    try {
      await api.delete(`/profile/documents/${id}`);
      showMsg('success', 'Document deleted');
      fetchDocuments();
    } catch (err) {
      showMsg('error', err.message || 'Failed to delete');
    }
  };

  const displayUser = profileData || user;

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
      <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8" aria-busy="true">
        <span className="sr-only" role="status">Loading profile...</span>
        <div className="h-40 animate-pulse rounded-2xl bg-slate-200/70" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="h-96 animate-pulse rounded-xl bg-slate-100 lg:col-span-2" />
          <div className="h-96 animate-pulse rounded-xl bg-slate-100" />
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
      <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

        {/* Global feedback */}
        <FeedbackAlert message={message} />

        {/* ================= Banner ================= */}
        <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: BANNER_BG }}>
          <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />

          <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:text-left">
              <BannerAvatar
                src={avatarPreview || displayUser.avatar_url}
                name={displayUser.full_name}
                fallback={displayUser.full_name?.charAt(0) || 'A'}
                onChange={handleAvatarChange}
                inputId="pf-admin-avatar"
              />

              <div className="min-w-0 space-y-1.5">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
                  <User size={12} className="text-blue-300" aria-hidden="true" />
                  My account
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  <h1 className="font-display text-[26px] font-extrabold leading-tight break-words sm:text-[30px]">
                    {displayUser.full_name}
                  </h1>
                  <span className={navyChip}>
                    <Crown size={11} className="text-amber-300" aria-hidden="true" />
                    ADMIN
                  </span>
                  <span className={navyChip}>
                    <Globe size={11} className="text-blue-300" aria-hidden="true" />
                    <span>{displayUser.work_mode || 'ONSITE'}</span>
                  </span>
                </div>
                <p className="text-xs text-slate-300 lg:text-sm">{displayUser.designation || 'Ceo Founder'}</p>
                {/* Primary identity: the Employee ID is the main identifier (used for login too). */}
                <div className="flex justify-center pt-2 sm:justify-start">
                  <span className="inline-flex items-center gap-2 rounded-xl border border-blue-300/40 bg-blue-400/15 px-3.5 py-1.5 shadow-sm">
                    <BadgeCheck size={16} className="text-blue-200" aria-hidden="true" />
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-blue-200">Employee ID</span>
                    <span className="font-display text-base font-extrabold tracking-wide text-white tabular-nums">{displayUser.employee_id || 'SHM-ADM-001'}</span>
                  </span>
                </div>
                {/* Contact pills: same height, centred icons, no emoji flag (Windows renders it as letters) */}
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5 text-xs text-slate-100 sm:justify-start">
                  <span className="inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 leading-none">
                    <Mail size={13} className="shrink-0 text-blue-300" aria-hidden="true" />
                    <span className="truncate" title={displayUser.email}>{displayUser.email}</span>
                  </span>
                  <span className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 pl-2.5 pr-1 leading-none" aria-label={`Phone ${displayPhoneFormatted}`}>
                    <Phone size={13} className="shrink-0 text-blue-300" aria-hidden="true" />
                    <span className="tabular-nums text-white">{activeLocalPhone}</span>
                    <span className="inline-flex h-5 items-center rounded-md bg-white/15 px-1.5 text-[10.5px] font-semibold tabular-nums text-blue-100" title={matchedCountry.name}>{activeCountryCode}</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-stretch gap-4 sm:items-center lg:items-end">
              <p className="hidden max-w-[220px] text-right font-display text-sm font-semibold italic leading-snug text-blue-100/90 lg:block">
                &ldquo;Building Innovation<br />Through People&rdquo;
              </p>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(true)}
                aria-haspopup="dialog"
                className={`${btnPrimary} w-full sm:w-auto`}
              >
                <Edit3 size={15} aria-hidden="true" />
                <span>Edit profile</span>
              </button>
            </div>
          </div>
        </section>

        {/* ================= Content grid ================= */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">

          {/* Personal information */}
          <section className={cardCls}>
            <CardHeader
              icon={User}
              title="Personal information"
              subtitle="Your basic information and contact details"
              aside={(
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <Check size={12} className="stroke-[3]" aria-hidden="true" />
                  Verified
                </span>
              )}
            />
            <dl className="divide-y divide-slate-100 px-4 sm:px-5">
              <InfoRow icon={BadgeCheck} label="Employee ID" mono>{displayUser.employee_id || 'SHM-ADM-001'}</InfoRow>
              <InfoRow icon={User} label="Full name">{displayUser.full_name}</InfoRow>
              <InfoRow icon={Briefcase} label="Designation">{displayUser.designation || 'Ceo Founder'}</InfoRow>
              <InfoRow icon={Phone} label="Phone number" mono>
                <span className="inline-flex items-center gap-2 leading-none">
                  <span className="inline-flex h-5 items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 font-sans text-[11px] font-semibold tabular-nums text-slate-600" title={matchedCountry.name}>{activeCountryCode}</span>
                  <span className="tabular-nums">{activeLocalPhone}</span>
                </span>
              </InfoRow>
              <InfoRow icon={Mail} label="Corporate email" breakAll>{displayUser.email}</InfoRow>
            </dl>
          </section>

          <div className="flex flex-col gap-6">
            {/* Work mode & address */}
            <section className={cardCls}>
              <CardHeader icon={Briefcase} title="Work mode & address" subtitle="Your current work arrangement and location" />
              <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5">
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4">
                  <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <MapPin size={13} aria-hidden="true" />
                    <span>Current address</span>
                  </div>
                  <p className="text-[13px] font-semibold capitalize text-[#0F172A] break-words">
                    {displayUser.current_address || 'Corporate Hub'}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4">
                  <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <Home size={13} aria-hidden="true" />
                    <span>Permanent address</span>
                  </div>
                  <p className="text-[13px] font-semibold capitalize text-[#0F172A] break-words">
                    {displayUser.permanent_address || 'pendurthi , visakhapatnam'}
                  </p>
                </div>
              </div>
            </section>

            {/* Account status */}
            <section className={cardCls}>
              <CardHeader icon={ShieldCheck} title="Account status" subtitle="Your account and access information" />
              <div className="space-y-4 p-4 sm:p-5">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Account role</span>
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-amber-100 bg-amber-50 text-amber-600">
                        <Crown size={14} aria-hidden="true" />
                      </span>
                      <span className="text-[13px] font-semibold text-[#0F172A]">Admin</span>
                    </div>
                  </div>
                  <div>
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Account status</span>
                    <span className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                      {displayUser.status || 'Active'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                    <Check size={14} className="stroke-[3]" aria-hidden="true" />
                  </span>
                  <div>
                    <span className="block text-xs font-semibold text-emerald-900">Your account is in good standing</span>
                    <span className="mt-0.5 block text-[11px] text-emerald-700">All systems operational</span>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* ================= Admin edit profile modal ================= */}
        {isEditModalOpen && typeof document !== 'undefined' && createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !loading) setIsEditModalOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pf-edit-title"
              className="shm-menu flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl"
            >
              {/* Header */}
              <div className="flex shrink-0 items-center justify-between gap-3 px-5 py-4 text-white sm:px-6" style={{ background: MODAL_HEADER_BG }}>
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                    <Edit3 size={18} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3 id="pf-edit-title" className="font-display text-lg font-bold leading-tight">Edit profile</h3>
                    <p className="text-xs text-slate-300">Update your basic information and contact details</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  aria-label="Close"
                  className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              {/* Form */}
              <form onSubmit={async (e) => {
                const ok = await handleProfileSubmit(e);
                if (ok) {
                  setIsEditModalOpen(false);
                }
              }} className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">

                  {/* Profile photo */}
                  <div className="flex items-center gap-4 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
                    <div className="relative shrink-0">
                      <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-xl font-bold text-[#1A56B7] ring-1 ring-slate-200">
                        <ProtectedAvatar
                          src={avatarPreview || displayUser.avatar_url}
                          alt={displayUser.full_name}
                          fallback={displayUser.full_name?.charAt(0) || 'A'}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <label
                        htmlFor="pf-modal-avatar"
                        className="absolute -bottom-1 -right-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#246BDE] text-white shadow-sm ring-2 ring-white transition-colors hover:bg-[#1A56B7] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#246BDE]"
                        title="Change Photo"
                      >
                        <Camera size={12} aria-hidden="true" />
                        <span className="sr-only">Change profile photo</span>
                        <input id="pf-modal-avatar" type="file" accept=".jpg,.jpeg,.png" onChange={handleAvatarChange} className="sr-only" />
                      </label>
                    </div>
                    <div className="min-w-0 text-left">
                      <span className="block text-[13px] font-semibold text-[#0F172A]">Profile picture</span>
                      <span className="block text-[11px] text-slate-500">Click the camera icon to upload and adjust your photo</span>
                    </div>
                  </div>

                  {/* Full name & designation */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="pf-adm-name" className={labelCls}>
                        Full name <span className="text-rose-500" aria-hidden="true">*</span>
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
                      <label htmlFor="pf-adm-email" className={labelCls}>Corporate email (read only)</label>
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
                <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    className={btnGhost}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className={btnPrimary}
                  >
                    {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
                    <span>Save changes</span>
                  </button>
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
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: BANNER_BG }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />

        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="flex min-w-0 flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:text-left">
            <BannerAvatar
              src={avatarPreview || displayUser.avatar_url}
              name={displayUser.full_name}
              fallback={displayUser.full_name?.charAt(0)}
              onChange={handleAvatarChange}
              inputId="pf-avatar"
            />

            <div className="min-w-0 space-y-1.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
                <User size={12} className="text-blue-300" aria-hidden="true" />
                My account
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <h1 className="font-display text-[26px] font-extrabold leading-tight break-words sm:text-[30px]">
                  {displayUser.full_name}
                </h1>
                <span className={navyChip}>{displayUser.role}</span>
                <span className={navyChip}>
                  <Globe size={11} className={displayUser.work_mode === 'Work From Home' ? 'text-amber-300' : 'text-blue-300'} aria-hidden="true" />
                  <span>{displayUser.work_mode || 'Onsite'}</span>
                </span>
              </div>
              <p className="text-xs text-slate-300 lg:text-sm">{displayUser.designation || 'Specialist'}</p>
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-1 text-xs text-slate-200 sm:justify-start">
                <span className="inline-flex items-center rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                  ID: {displayUser.employee_id || 'SHM-EMP'}
                </span>
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Mail size={13} className="shrink-0 text-blue-300" aria-hidden="true" />
                  <span className="break-all">{displayUser.email}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Merit points (Staff, Intern & Accountant only) */}
          {isStaffOrIntern && (
            <div className="flex w-full shrink-0 items-center justify-center gap-3 rounded-xl border border-white/15 bg-white/10 px-4 py-3 sm:w-auto sm:justify-start">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25">
                <Award size={20} aria-hidden="true" />
              </span>
              <div className="text-left">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-blue-200">Merit points</span>
                <span className="font-display text-xl font-bold tabular-nums text-white">{displayUser.reward_points || 0} Points</span>
              </div>
            </div>
          )}
        </div>
      </section>

      <FeedbackAlert message={message} />

      {/* Main grid — 3 cols for attendance-enabled users (with sidebar) */}
      <div className={`grid grid-cols-1 items-start ${isAttendanceEnabled ? 'lg:grid-cols-3' : ''} gap-6`}>

        {/* Form column */}
        <div className={`${isAttendanceEnabled ? 'lg:col-span-2' : ''} flex min-w-0 flex-col gap-6`}>

          {/* Personal & work details */}
          <section className={cardCls}>
            <CardHeader icon={User} title="Personal & work details" subtitle="Keep your contact, address and bank details up to date" />

            <form onSubmit={handleProfileSubmit} className="space-y-5 p-4 sm:p-5">

              {/* Full name & designation */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor="pf-name" className={labelCls}>
                    Full name
                    <span className="ml-auto text-[11px] font-normal text-slate-400">{canEditName ? '(Editable by Execs)' : '(Read Only)'}</span>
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
                  <label htmlFor="pf-email" className={labelCls}>Corporate email (read only)</label>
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
                <span className={labelCls}>Assigned work mode (read only)</span>
                <div className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2.5 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">
                    <Globe size={15} className={displayUser.work_mode === 'Work From Home' ? 'text-amber-600' : 'text-indigo-600'} aria-hidden="true" />
                    <span>{displayUser.work_mode || 'Onsite'}</span>
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">Managed by Admin/HR</span>
                </div>
              </div>

              {/* Addresses */}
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

              {/* Banking information */}
              <fieldset className="rounded-xl border border-[#E2E8F0] p-4">
                <legend className="sr-only">Banking & direct deposit information</legend>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <CreditCard size={13} className="text-[#246BDE]" aria-hidden="true" />
                    Banking & direct deposit
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                    <Shield size={10} aria-hidden="true" />
                    <span>Masked for security</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="min-w-0">
                    <div className="mb-1.5 flex items-center justify-between">
                      <label htmlFor="pf-bank-acc" className="text-xs font-medium text-slate-700">Bank account no</label>
                      {formData.bankAccountNo && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setShowAccountNo(!showAccountNo)}
                          className={revealBtn}
                          title={showAccountNo ? "Hide Account Number" : "Reveal Account Number"}
                        >
                          {showAccountNo ? <EyeOff size={11} aria-hidden="true" /> : <Eye size={11} aria-hidden="true" />}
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
                        className={`h-10 w-full pl-3 font-mono ${inputSkin} ${formData.bankAccountNo ? 'pr-9' : 'pr-3'}`}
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
                      <label htmlFor="pf-ifsc" className="text-xs font-medium text-slate-700">IFSC code</label>
                      {formData.ifscCode && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setShowIfsc(!showIfsc)}
                          className={revealBtn}
                          title={showIfsc ? "Hide IFSC Code" : "Reveal IFSC Code"}
                        >
                          {showIfsc ? <EyeOff size={11} aria-hidden="true" /> : <Eye size={11} aria-hidden="true" />}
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
                        className={`h-10 w-full pl-3 font-mono uppercase ${inputSkin} ${formData.ifscCode ? 'pr-9' : 'pr-3'}`}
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
                      <label htmlFor="pf-branch" className="text-xs font-medium text-slate-700">Branch name</label>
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
              </fieldset>

              {/* Submit */}
              <div className="flex justify-end border-t border-slate-100 pt-4">
                <button
                  type="submit"
                  disabled={loading}
                  className={`${btnPrimary} w-full sm:w-auto`}
                >
                  {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
                  <span>Save changes</span>
                </button>
              </div>

            </form>
          </section>

          {/* Documents */}
          {isStaffOrIntern && (
            <section className={cardCls}>
              <CardHeader
                icon={Paperclip}
                title="Documents & credentials"
                subtitle="PAN, Aadhaar, degree certificates, offer letter"
                aside={(
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                    {documents.length} Files Uploaded
                  </span>
                )}
              />

              <div className="space-y-4 p-4 sm:p-5">
                {/* Upload form */}
                <form onSubmit={handleUploadDocuments} className="rounded-lg border border-dashed border-slate-300 bg-[#F8FAFC] p-4">
                  <div className="mb-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <label htmlFor="pf-docs" className="text-xs font-medium text-slate-700">
                      Attach new documents (PAN, Aadhaar, Degree, Offer Letter)
                    </label>
                    <span className="text-[11px] text-slate-500">PDF, DOC, DOCX, JPG, PNG (Max 10MB)</span>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <input
                      id="pf-docs"
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                      onChange={(e) => setSelectedFiles(e.target.files)}
                      className="min-w-0 flex-1 cursor-pointer rounded-lg border border-slate-200 bg-white p-1.5 text-xs text-slate-700 file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
                    />
                    <button
                      type="submit"
                      disabled={uploadingDocs || selectedFiles.length === 0}
                      className={`${btnPrimary} w-full shrink-0 sm:w-auto`}
                    >
                      {uploadingDocs ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Upload size={15} aria-hidden="true" />}
                      <span>Upload documents</span>
                    </button>
                  </div>
                </form>

                {/* Documents list */}
                {documents.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
                      <FileText size={18} aria-hidden="true" />
                    </span>
                    <p className="text-sm font-semibold text-[#0F172A]">No documents uploaded yet.</p>
                    <p className="text-xs text-slate-500">Uploaded files will appear here.</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-[#E2E8F0]">
                    {documents.map((doc) => (
                      <li key={doc.id} className="flex items-center justify-between gap-3 px-3 py-3 transition-colors hover:bg-slate-50/70 sm:px-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-[#246BDE]">
                            <FileText size={16} aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-[#0F172A]">{doc.file_name}</p>
                            <p className="text-[11px] text-slate-500">
                              {new Date(doc.uploaded_at).toLocaleDateString()} • {doc.file_size ? `${(doc.file_size / 1024).toFixed(1)} KB` : 'Attached'}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => viewProtectedFile(doc.file_url, doc.file_name)}
                            className={`${iconBtn} text-[#246BDE] hover:bg-blue-50`}
                            title="View / Preview Document"
                            aria-label={`View ${doc.file_name}`}
                          >
                            <Eye size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadProtectedFile(doc.file_url, doc.file_name)}
                            className={`${iconBtn} text-emerald-600 hover:bg-emerald-50`}
                            title="Download Document"
                            aria-label={`Download ${doc.file_name}`}
                          >
                            <Download size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDocument(doc.id, doc.file_name)}
                            className={`${iconBtn} text-rose-600 hover:bg-rose-50`}
                            title="Delete Document"
                            aria-label={`Delete ${doc.file_name}`}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

        </div>

        {/* Sidebar: security & biometrics (Staff, Intern, Accountant & HR) */}
        {isAttendanceEnabled && (
          <div className="flex min-w-0 flex-col gap-6">

            {/* Hardware & security binding */}
            <section className={cardCls}>
              <CardHeader
                icon={ShieldCheck}
                title="Hardware & security binding"
                aside={isHR ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                    Not Required for HR
                  </span>
                ) : null}
              />
              <div className="space-y-3 p-4 sm:p-5">
                <p className="text-xs leading-relaxed text-slate-500">
                  {isHR
                    ? 'HR attendance and system access are protected via Biometric Face ID, GPS Geofence verification, and Field Visit authorization. Hardware and machine binding is not required for HR personnel.'
                    : 'Your account is bound to your authorized hardware and network IP. Unauthorized logins will freeze workspace access.'}
                </p>

                {isHR ? (
                  <>
                    <SecurityTile label="Hardware device policy" mono>Not Required for HR (Flexible Device Access)</SecurityTile>
                    <SecurityTile label="Location & geofence policy" mono>Office Perimeter & Approved Field Visit Active</SecurityTile>
                    <SecurityTile label="Account security status">
                      <StatusOk>{displayUser.status || 'Active'} & Verified</StatusOk>
                    </SecurityTile>
                  </>
                ) : (
                  <>
                    <SecurityTile label="Bound device fingerprint" mono>{displayUser.bound_device_fingerprint || 'Pending Activation Binding'}</SecurityTile>
                    <SecurityTile label="Authorized network IP" mono>{displayUser.bound_ip || 'Auto-Bound on Sign-in'}</SecurityTile>
                    <SecurityTile label="Account security status">
                      <StatusOk>{displayUser.status || 'Active'} & Verified</StatusOk>
                    </SecurityTile>
                  </>
                )}
              </div>
            </section>

            {/* Biometric Face ID */}
            <section className={cardCls}>
              <CardHeader
                icon={ScanFace}
                title="Face recognition"
                aside={(
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${displayUser.is_face_enrolled ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${displayUser.is_face_enrolled ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
                    {displayUser.is_face_enrolled ? 'Active' : 'Pending'}
                  </span>
                )}
              />
              <div className="space-y-4 p-4 sm:p-5">
                <p className="text-xs leading-relaxed text-slate-500">
                  Your biometric facial scan is required for secure daily punch-in, punch-out, and attendance verification.
                </p>

                <div className="space-y-2 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Enrollment status</span>
                    <strong className={`text-[12px] font-semibold ${displayUser.is_face_enrolled ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {displayUser.is_face_enrolled ? 'Face ID Registered' : 'Not Enrolled'}
                    </strong>
                  </div>
                  {displayUser.face_enrolled_at && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>Registered:</span>
                      <span className="tabular-nums">{new Date(displayUser.face_enrolled_at).toLocaleDateString()}</span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowFaceModal(true)}
                  aria-haspopup="dialog"
                  className={`${btnPrimary} w-full`}
                >
                  <Camera size={15} aria-hidden="true" />
                  <span>{displayUser.is_face_enrolled ? 'Re-scan / update Face ID' : 'Enroll Face ID'}</span>
                </button>
              </div>
            </section>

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
