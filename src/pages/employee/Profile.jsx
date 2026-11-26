import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  User, Mail, Phone, Calendar, ShieldCheck, MapPin,
  CreditCard, Award, Camera, Save, Loader2, AlertCircle,
  CheckCircle, FileText, Upload, Trash2, Download, Paperclip,
  ScanFace, Sparkles, Cpu, Globe, CheckCircle2, Edit3,
  Building, Briefcase, Home, Shield, X, Check, Users, ChevronDown,
  Crown, Eye, EyeOff
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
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
import { COUNTRY_CODES, parsePhoneWithCountry, formatPhoneWithCountry } from '../../utils/countryCodes';

export default function Profile() {
  const { user, refreshUser, updateUser } = useAuth();
  const { themeConfig } = useTheme();

  const [profileData, setProfileData] = useState(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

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
      form.append('phone', formData.phone || displayUser.phone || '');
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
        setFormData({
          fullName: res.user.full_name || '',
          countryCode: formData.countryCode || '+91',
          phone: res.user.phone || '',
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

  if (profileLoading && !displayUser) {
    return (
      <div className="flex flex-col items-center justify-center py-20 space-y-4">
        <Loader2 size={32} className="animate-spin text-blue-600" />
        <span className="text-xs font-bold text-slate-500 font-mono">Loading Verified Profile Telemetry...</span>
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
  const dynamicFlag = matchedCountry.flag;
  const activeLocalPhone = parsedPhone.phone || '8367248639';
  const displayPhoneFormatted = `${activeCountryCode} ${activeLocalPhone}`;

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

  // =========================================================================
  // 1. ADMIN PROFILE VIEW (EXACT REFERENCE UI — ADMIN ONLY)
  // =========================================================================
  if (isAdmin) {
    return (
      <div className="space-y-5 animate-in fade-in duration-300 w-full pb-6 select-none">

        {/* Global Feedback Banner */}
        {message.text && (
          <div className={`p-4 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
            }`}>
            {message.type === 'error' ? <AlertCircle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
            <span>{message.text}</span>
          </div>
        )}

        {/* ================================================================= */}
        {/* A. ADMIN PROFILE HERO CARD */}
        {/* ================================================================= */}
        <div className="bg-white rounded-3xl border border-sky-100/90 shadow-sm p-5 sm:p-6 lg:p-7 relative overflow-hidden flex flex-col lg:flex-row items-center justify-between gap-6">

          {/* Right Background Glass Architectural Silhouette Vector */}
          <div className="absolute top-0 right-0 bottom-0 w-full lg:w-[45%] pointer-events-none overflow-hidden select-none z-0">
            <div className="absolute inset-0 bg-gradient-to-r from-white via-white/80 to-transparent z-10 hidden lg:block" />
            <div className="absolute inset-0 bg-gradient-to-b from-sky-400/10 via-blue-500/5 to-transparent" />
            <svg className="absolute right-0 bottom-0 h-full w-full object-cover opacity-25" viewBox="0 0 500 300" preserveAspectRatio="none" fill="none">
              <defs>
                <linearGradient id="skyBuildingGrad" x1="100%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#0284c7" stopOpacity="0.45" />
                  <stop offset="60%" stopColor="#38bdf8" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.05" />
                </linearGradient>
                <linearGradient id="gridBuildingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#0369a1" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.1" />
                </linearGradient>
              </defs>
              {/* High-rise Skyscraper geometric facade */}
              <path d="M330,300 L330,70 L450,10 L450,300 Z" fill="url(#skyBuildingGrad)" />
              <path d="M450,10 L500,40 L500,300 L450,300 Z" fill="url(#gridBuildingGrad)" />
              <path d="M230,300 L230,120 L330,70 L330,300 Z" fill="url(#skyBuildingGrad)" opacity="0.7" />
              <path d="M150,300 L150,170 L230,120 L230,300 Z" fill="url(#gridBuildingGrad)" opacity="0.5" />
              {/* Architectural lattice beams */}
              <line x1="330" y1="110" x2="450" y2="50" stroke="#0284c7" strokeWidth="1.2" opacity="0.35" />
              <line x1="330" y1="150" x2="450" y2="90" stroke="#0284c7" strokeWidth="1.2" opacity="0.35" />
              <line x1="330" y1="190" x2="450" y2="130" stroke="#0284c7" strokeWidth="1.2" opacity="0.35" />
              <line x1="330" y1="230" x2="450" y2="170" stroke="#0284c7" strokeWidth="1.2" opacity="0.35" />
              <line x1="370" y1="300" x2="370" y2="50" stroke="#0284c7" strokeWidth="1.2" opacity="0.3" />
              <line x1="410" y1="300" x2="410" y2="30" stroke="#0284c7" strokeWidth="1.2" opacity="0.3" />
            </svg>
          </div>

          {/* Left: Avatar & Identity Metadata */}
          <div className="flex flex-col sm:flex-row items-center sm:items-start lg:items-center gap-5 sm:gap-6 relative z-10 w-full lg:w-auto text-center sm:text-left">

            {/* Avatar with Camera Action Button */}
            <div className="relative group shrink-0">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-sky-100/70 border-2 border-sky-200/90 overflow-hidden flex items-center justify-center font-black text-3xl sm:text-4xl text-sky-600 shadow-md shadow-sky-500/10 transition-transform group-hover:scale-102">
                <ProtectedAvatar
                  src={avatarPreview || displayUser.avatar_url}
                  alt={displayUser.full_name}
                  fallback={displayUser.full_name?.charAt(0) || 'A'}
                  className="w-full h-full object-cover"
                />
              </div>
              <label
                className="absolute -bottom-1 -right-1 p-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-md transition-transform hover:scale-110 active:scale-95 flex items-center justify-center"
                title="Upload Profile Photo"
              >
                <Camera size={14} />
                <input type="file" accept=".jpg,.jpeg,.png" onChange={handleAvatarChange} className="hidden" />
              </label>
            </div>

            {/* Profile Text Metadata */}
            <div className="flex flex-col items-center sm:items-start min-w-0">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                  {displayUser.full_name}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-black uppercase tracking-wider bg-sky-100 text-sky-700 border border-sky-200/80 shadow-2xs">
                  ADMIN
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-black uppercase tracking-wider bg-purple-100 text-purple-700 border border-purple-200/80 shadow-2xs inline-flex items-center gap-1">
                  <Globe size={11} />
                  <span>{displayUser.work_mode || 'ONSITE'}</span>
                </span>
              </div>

              <p className="text-xs sm:text-sm font-semibold text-slate-600 mt-0.5">
                {displayUser.designation || 'Ceo Founder'}
              </p>

              <div className="mt-1.5">
                <span className="inline-flex items-center text-xs font-mono font-bold px-2.5 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200/80 shadow-2xs">
                  ID: {displayUser.employee_id || 'SHM-ADM-001'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 sm:gap-6 mt-2.5 text-xs sm:text-sm text-slate-600 font-medium">
                <div className="flex items-center gap-1.5">
                  <Mail size={14} className="text-sky-600 shrink-0" />
                  <span className="truncate max-w-[220px] sm:max-w-none">{displayUser.email}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Phone size={14} className="text-sky-600 shrink-0" />
                  <span className="text-sm leading-none" title={matchedCountry.name}>{dynamicFlag}</span>
                  <span className="font-mono font-semibold">{displayPhoneFormatted}</span>
                </div>
              </div>
            </div>

          </div>

          {/* Right: Decorative Corporate Quote (Matching Reference Screenshot) */}
          <div className="hidden lg:flex flex-col items-start justify-center text-left relative z-10 pr-4 lg:pr-8 max-w-xs">
            <div className="text-4xl lg:text-5xl font-serif text-sky-400 font-bold leading-none select-none mb-1 opacity-90">
              “
            </div>
            <p className="text-base lg:text-lg font-bold text-slate-700 italic leading-snug tracking-tight">
              Building Innovation<br />Through People
            </p>
            <div className="w-8 h-0.5 bg-sky-500/60 rounded-full mt-2" />
          </div>

        </div>

        {/* ================================================================= */}
        {/* B. SECTION HEADER (Personal Details Tab + Edit Profile Button) */}
        {/* ================================================================= */}
        <div className="flex items-center justify-between border-b border-slate-200/80 pb-2 pt-1">

          {/* Active Tab */}
          <div className="flex items-center gap-2 text-sm font-extrabold text-blue-600 border-b-2 border-blue-600 pb-2 -mb-2.5 cursor-default">
            <User size={16} />
            <span>Personal Details</span>
          </div>

          {/* Edit Profile Button */}
          <button
            type="button"
            onClick={() => setIsEditModalOpen(true)}
            className="bg-blue-600 hover:bg-blue-700 active:scale-98 text-white font-bold text-xs sm:text-sm px-4 sm:px-5 py-2 rounded-xl shadow-sm flex items-center gap-2 transition-all cursor-pointer"
          >
            <Edit3 size={14} />
            <span>Edit Profile</span>
          </button>

        </div>

        {/* ================================================================= */}
        {/* C. 2-COLUMN MAIN CONTENT GRID */}
        {/* ================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-6 items-start">

          {/* ------------------------------------------------------------- */}
          {/* LEFT COLUMN: Personal Information Card */}
          {/* ------------------------------------------------------------- */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-3.5">

            {/* Card Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-sky-50 text-blue-600 shrink-0">
                  <User size={18} />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900 leading-tight">Personal Information</h2>
                  <p className="text-xs text-slate-400 font-medium">Your basic information and contact details</p>
                </div>
              </div>
              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200/70 font-bold text-xs px-3 py-1 rounded-full inline-flex items-center gap-1.5 shadow-2xs">
                <Check size={13} className="stroke-[3]" />
                <span>Verified</span>
              </span>
            </div>

            {/* Field Rows */}
            <div className="space-y-3 pt-1 text-xs">

              {/* Full Name */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-0.5">
                <div className="flex items-center gap-3 text-slate-600 font-bold sm:w-36 shrink-0">
                  <div className="p-2 rounded-xl bg-slate-100 text-slate-600 shrink-0">
                    <User size={15} />
                  </div>
                  <span>Full Name</span>
                </div>
                <div className="flex-1 bg-slate-50/70 border border-slate-200/70 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-900 shadow-2xs">
                  {displayUser.full_name}
                </div>
              </div>

              {/* Employee ID */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-0.5">
                <div className="flex items-center gap-3 text-slate-600 font-bold sm:w-36 shrink-0">
                  <div className="p-2 rounded-xl bg-slate-100 text-slate-600 shrink-0">
                    <FileText size={15} />
                  </div>
                  <span>Employee ID</span>
                </div>
                <div className="flex-1 bg-slate-50/70 border border-slate-200/70 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-mono font-bold text-slate-900 shadow-2xs">
                  {displayUser.employee_id || 'SHM-ADM-001'}
                </div>
              </div>

              {/* Designation */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-0.5">
                <div className="flex items-center gap-3 text-slate-600 font-bold sm:w-36 shrink-0">
                  <div className="p-2 rounded-xl bg-slate-100 text-slate-600 shrink-0">
                    <Camera size={15} />
                  </div>
                  <span>Designation</span>
                </div>
                <div className="flex-1 bg-slate-50/70 border border-slate-200/70 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 shadow-2xs">
                  {displayUser.designation || 'Ceo Founder'}
                </div>
              </div>

              {/* Phone Number with Dynamic Flag */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-0.5">
                <div className="flex items-center gap-3 text-slate-600 font-bold sm:w-36 shrink-0">
                  <div className="p-2 rounded-xl bg-slate-100 text-slate-600 shrink-0">
                    <Phone size={15} />
                  </div>
                  <span>Phone Number</span>
                </div>
                <div className="flex-1 bg-slate-50/70 border border-slate-200/70 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-mono font-semibold text-slate-900 shadow-2xs flex items-center gap-2">
                  <span className="text-base leading-none">{dynamicFlag}</span>
                  <span className="text-[10px] text-slate-400 font-sans">▾</span>
                  <span>{displayPhoneFormatted}</span>
                </div>
              </div>

              {/* Corporate Email */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-0.5">
                <div className="flex items-center gap-3 text-slate-600 font-bold sm:w-36 shrink-0">
                  <div className="p-2 rounded-xl bg-slate-100 text-slate-600 shrink-0">
                    <Mail size={15} />
                  </div>
                  <span>Corporate Email</span>
                </div>
                <div className="flex-1 bg-slate-50/70 border border-slate-200/70 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-900 break-all shadow-2xs">
                  {displayUser.email}
                </div>
              </div>

            </div>

          </div>

          {/* ------------------------------------------------------------- */}
          {/* RIGHT COLUMN: Work Mode & Address + Account Status */}
          {/* ------------------------------------------------------------- */}
          <div className="space-y-5">

            {/* 1. Work Mode & Address Card */}
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-3.5">

              {/* Card Header */}
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                <div className="p-2.5 rounded-2xl bg-sky-50 text-blue-600 shrink-0">
                  <Briefcase size={18} />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900 leading-tight">Work Mode & Address</h2>
                  <p className="text-xs text-slate-400 font-medium">Your current work arrangement and location</p>
                </div>
              </div>

              {/* Addresses Sub-Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">

                {/* Current Address */}
                <div className="bg-slate-50/70 border border-slate-200/70 rounded-2xl p-4 space-y-1 shadow-2xs">
                  <div className="flex items-center gap-2 text-slate-500">
                    <MapPin size={15} />
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Current Address</span>
                  </div>
                  <p className="text-sm font-bold text-slate-900 capitalize">
                    {displayUser.current_address || 'Corporate Hub'}
                  </p>
                </div>

                {/* Permanent Address */}
                <div className="bg-slate-50/70 border border-slate-200/70 rounded-2xl p-4 space-y-1 shadow-2xs">
                  <div className="flex items-center gap-2 text-blue-500">
                    <Home size={15} />
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Permanent Address</span>
                  </div>
                  <p className="text-sm font-bold text-slate-900 capitalize break-words">
                    {displayUser.permanent_address || 'pendurthi , visakhapatnam'}
                  </p>
                </div>

              </div>

            </div>

            {/* 2. Account Status Card (Strict Reference Match) */}
            <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-3">

              {/* Card Header with Green Shield */}
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                <div className="p-2.5 rounded-2xl bg-emerald-50 text-emerald-600 shrink-0">
                  <ShieldCheck size={18} />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900 leading-tight">Account Status</h2>
                  <p className="text-xs text-slate-400 font-medium">Your account and access information</p>
                </div>
              </div>

              {/* Middle Row: ACCOUNT ROLE & ACCOUNT STATUS */}
              <div className="grid grid-cols-2 gap-4 py-1">

                {/* Account Role */}
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    ACCOUNT ROLE
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="p-1 rounded-lg bg-amber-50 text-amber-600 shrink-0">
                      <Crown size={15} />
                    </div>
                    <span className="text-sm font-black text-slate-900">Admin</span>
                  </div>
                </div>

                {/* Account Status */}
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    ACCOUNT STATUS
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
                    <span className="text-sm font-black text-emerald-600">{displayUser.status || 'Active'}</span>
                  </div>
                </div>

              </div>

              {/* Green Success Panel */}
              <div className="bg-emerald-50/90 border border-emerald-200/70 rounded-2xl p-3.5 flex items-center gap-3 mt-2 shadow-2xs">
                <div className="p-1.5 rounded-full bg-emerald-600 text-white shrink-0 shadow-xs flex items-center justify-center">
                  <Check size={14} className="stroke-[3]" />
                </div>
                <div>
                  <span className="text-xs sm:text-sm font-bold text-emerald-950 block leading-tight">
                    Your account is in good standing
                  </span>
                  <span className="text-[11px] text-emerald-700/80 font-medium block mt-0.5">
                    All systems operational
                  </span>
                </div>
              </div>

            </div>

          </div>

        </div>

        {/* ================================================================= */}
        {/* D. ADMIN EDIT PROFILE MODAL (PORTAL CENTERED) */}
        {/* ================================================================= */}
        {isEditModalOpen && typeof document !== 'undefined' && createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in duration-200 select-none overflow-y-auto">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-xl my-auto overflow-hidden animate-in zoom-in-95 duration-200 max-h-[92vh] flex flex-col">

              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
                    <Edit3 size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">Edit Profile</h3>
                    <p className="text-xs text-slate-500">Update your basic information and contact details</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Close"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Form */}
              <form onSubmit={async (e) => {
                const ok = await handleProfileSubmit(e);
                if (ok) {
                  setIsEditModalOpen(false);
                }
              }} className="p-6 space-y-4 text-xs overflow-y-auto flex-1">

                {/* Profile Photo in Modal */}
                <div className="flex items-center gap-4 p-3 bg-slate-50/80 rounded-2xl border border-slate-100 shrink-0">
                  <div className="relative group shrink-0">
                    <div className="w-14 h-14 rounded-2xl bg-sky-100 border border-sky-200 overflow-hidden flex items-center justify-center font-black text-xl text-sky-600 shadow-2xs">
                      <ProtectedAvatar
                        src={avatarPreview || displayUser.avatar_url}
                        alt={displayUser.full_name}
                        fallback={displayUser.full_name?.charAt(0) || 'A'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <label
                      className="absolute -bottom-1 -right-1 p-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-xs transition-transform hover:scale-110 flex items-center justify-center"
                      title="Change Photo"
                    >
                      <Camera size={11} />
                      <input type="file" accept=".jpg,.jpeg,.png" onChange={handleAvatarChange} className="hidden" />
                    </label>
                  </div>
                  <div className="text-left">
                    <span className="text-xs font-bold text-slate-900 block">Profile Picture</span>
                    <span className="text-[10px] text-slate-400 block font-medium">Click the camera icon to upload and adjust avatar</span>
                  </div>
                </div>

                {/* Full Name & Designation */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={60}
                      value={formData.fullName}
                      onChange={(e) => setFormData({ ...formData, fullName: sanitizeFullName(e.target.value) })}
                      className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100/50 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Designation</label>
                    <input
                      type="text"
                      maxLength={50}
                      value={formData.designation}
                      onChange={(e) => setFormData({ ...formData, designation: sanitizeDesignation(e.target.value) })}
                      placeholder="e.g. CEO / Founder"
                      className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100/50 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all"
                    />
                  </div>
                </div>

                {/* Phone & Email */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Phone Number</label>
                    <div className="flex items-center gap-2">
                      <select
                        value={formData.countryCode}
                        onChange={(e) => setFormData({ ...formData, countryCode: e.target.value })}
                        className="p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-bold text-slate-800 shadow-2xs cursor-pointer min-w-[105px] max-w-[125px] shrink-0 text-xs"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.flag} {c.code}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: sanitizePhone(e.target.value) })}
                        placeholder="8367248639"
                        className="flex-1 min-w-0 p-3 bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100/50 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Corporate Email (Read Only)</label>
                    <input
                      type="text"
                      readOnly
                      value={displayUser.email}
                      className="w-full p-3 bg-slate-100/80 border border-slate-200 rounded-2xl text-slate-500 font-semibold cursor-not-allowed"
                    />
                  </div>
                </div>

                {/* Addresses */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Current Address</label>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={formData.currentAddress}
                      onChange={(e) => setFormData({ ...formData, currentAddress: e.target.value })}
                      placeholder="Current residential / corporate address..."
                      className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100/50 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all resize-none"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Permanent Address</label>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={formData.permanentAddress}
                      onChange={(e) => setFormData({ ...formData, permanentAddress: e.target.value })}
                      placeholder="Permanent residential address..."
                      className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100/50 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all resize-none"
                    />
                  </div>
                </div>

                {/* Modal Actions */}
                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold transition-all cursor-pointer active:scale-98"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold flex items-center gap-2 shadow-md shadow-blue-500/20 transition-all cursor-pointer active:scale-98"
                  >
                    {loading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                    <span>Save Profile Updates</span>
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
  // 2. EXISTING PROFILE VIEW (FOR HR, STAFF, INTERN, ACCOUNTANT — UNCHANGED)
  // =========================================================================
  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-6xl mx-auto pb-12">

      {/* Header Profile Hero Card */}
      <div className="vibrant-glass-card p-4 sm:p-6 md:p-8 flex flex-col sm:flex-row items-center sm:items-start md:items-center justify-between gap-5 sm:gap-6 relative overflow-hidden text-center sm:text-left">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-sky-400/15 via-blue-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="flex flex-col sm:flex-row items-center sm:items-start md:items-center gap-4 sm:gap-5 relative z-10 w-full sm:w-auto">
          {/* Avatar Container */}
          <div className="relative group shrink-0 mx-auto sm:mx-0">
            <div
              className="w-20 h-20 sm:w-22 sm:h-22 rounded-3xl border-2 overflow-hidden flex items-center justify-center font-black text-2xl sm:text-3xl shadow-xl shadow-sky-500/15 transition-transform group-hover:scale-105"
              style={{ backgroundColor: themeConfig.light, borderColor: themeConfig.border, color: themeConfig.primary }}
            >
              <ProtectedAvatar
                src={avatarPreview || displayUser.avatar_url}
                alt={displayUser.full_name}
                fallback={displayUser.full_name?.charAt(0)}
                className="w-full h-full object-cover"
              />
            </div>
            <label
              className="absolute -bottom-1.5 -right-1.5 p-2 sm:p-2.5 rounded-2xl text-white cursor-pointer shadow-lg transition-transform hover:scale-110 active:scale-95"
              style={{ background: themeConfig.gradient }}
              title="Upload Avatar Photo"
            >
              <Camera size={14} className="sm:w-[15px] sm:h-[15px]" />
              <input type="file" accept=".jpg,.jpeg,.png" onChange={handleAvatarChange} className="hidden" />
            </label>
          </div>

          {/* Name & Metadata Details */}
          <div className="flex flex-col items-center sm:items-start min-w-0 w-full sm:w-auto">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-950 tracking-tight break-words">
                {displayUser.full_name}
              </h1>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                <span className={`px-2.5 sm:px-3 py-0.5 rounded-full text-[11px] sm:text-xs font-black uppercase tracking-wider shadow-xs whitespace-nowrap ${themeConfig.badge}`}>
                  {displayUser.role}
                </span>
                <span className={`px-2.5 sm:px-3 py-0.5 rounded-full text-[11px] sm:text-xs font-black uppercase tracking-wider inline-flex items-center gap-1 shadow-xs whitespace-nowrap ${displayUser.work_mode === 'Work From Home'
                  ? 'bg-amber-100 text-amber-900 border border-amber-200'
                  : 'bg-indigo-100 text-indigo-900 border border-indigo-200'
                  }`}>
                  <Globe size={11} />
                  <span>{displayUser.work_mode || 'Onsite'}</span>
                </span>
              </div>
            </div>

            <p className="text-xs sm:text-sm font-bold text-slate-600 mt-1">
              {displayUser.designation || 'Specialist'}
            </p>

            {/* ID & Email row on desktop, stacked & non-broken on mobile */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 mt-2 pt-0.5 sm:pt-0 w-full">
              <div className="inline-flex items-center justify-center sm:justify-start">
                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200/90 whitespace-nowrap shadow-2xs" style={{ color: themeConfig.primary }}>
                  ID: {displayUser.employee_id || 'SHM-EMP'}
                </span>
              </div>
              <span className="hidden sm:inline text-slate-400">•</span>
              <div className="flex items-center justify-center sm:justify-start gap-1.5 text-xs sm:text-sm text-slate-500 font-medium min-w-0">
                <Mail size={13} className="text-slate-400 shrink-0 sm:hidden" />
                <span className="break-all sm:break-normal">{displayUser.email}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Merit Points Badge (Only for Staff & Interns) */}
        {isStaffOrIntern && (
          <div
            className="w-full sm:w-auto flex items-center justify-center sm:justify-start gap-3.5 px-4 sm:px-5 py-3 sm:py-3.5 rounded-3xl border shadow-sm relative z-10 backdrop-blur-md"
            style={{ backgroundColor: themeConfig.light, borderColor: themeConfig.border }}
          >
            <div className="p-2 sm:p-2.5 text-white rounded-2xl shadow-md shrink-0" style={{ background: themeConfig.gradient }}>
              <Award size={20} className="sm:w-[22px] sm:h-[22px]" />
            </div>
            <div className="text-left">
              <span className="text-[10px] font-black uppercase tracking-widest block" style={{ color: themeConfig.primary }}>Merit Evaluation</span>
              <span className="text-lg sm:text-xl font-black text-slate-950">{displayUser.reward_points || 0} Points</span>
            </div>
          </div>
        )}
      </div>

      {message.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}>
          {message.type === 'error' ? <AlertCircle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Main Profile Grid — 3 cols for Attendance-enabled users (with sidebar), full width for Admin */}
      <div className={`grid grid-cols-1 ${isAttendanceEnabled ? 'lg:grid-cols-3' : ''} gap-6 sm:gap-8`}>

        {/* Form Column — spans 2 cols when sidebar is present, full width otherwise */}
        <div className={`${isAttendanceEnabled ? 'lg:col-span-2' : ''} space-y-6 sm:space-y-8`}>

          {/* Personal & Corporate Details */}
          <div className="vibrant-glass-card p-4 sm:p-6 md:p-8 space-y-5 sm:space-y-6">
            <h2 className="text-sm sm:text-base font-bold text-slate-950 pb-3 border-b border-slate-100 flex items-center gap-2">
              <User size={18} style={{ color: themeConfig.primary }} />
              <span>Personal & Work Details</span>
            </h2>

            <form onSubmit={handleProfileSubmit} className="space-y-4 sm:space-y-5 text-xs">

              {/* Full Name & Designation */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="w-full">
                  <label className="block font-bold text-slate-700 mb-1">
                    Full Name {canEditName ? '(Editable by Execs)' : '(Read Only)'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    readOnly={!canEditName}
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: sanitizeFullName(e.target.value) })}
                    className={`w-full p-3 border rounded-2xl outline-none font-semibold transition-all ${canEditName
                      ? 'bg-white border-slate-200 focus:border-blue-600 text-slate-900 shadow-2xs'
                      : 'bg-slate-100/70 border-slate-200 text-slate-500 cursor-not-allowed'
                      }`}
                  />
                </div>

                <div className="w-full">
                  <label className="block font-bold text-slate-700 mb-1">Designation</label>
                  <input
                    type="text"
                    maxLength={50}
                    value={formData.designation}
                    onChange={(e) => setFormData({ ...formData, designation: sanitizeDesignation(e.target.value) })}
                    placeholder="e.g. Developer"
                    className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all"
                  />
                </div>
              </div>

              {/* Phone & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="w-full">
                  <label className="block font-bold text-slate-700 mb-1">Phone Number</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={formData.countryCode}
                      onChange={(e) => setFormData({ ...formData, countryCode: e.target.value })}
                      className="p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-bold text-slate-800 shadow-2xs cursor-pointer min-w-[110px] max-w-[130px] shrink-0 text-sm"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.flag} {c.code}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: sanitizePhone(e.target.value) })}
                      placeholder="9876543210"
                      className="flex-1 min-w-0 p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all font-mono"
                    />
                  </div>
                </div>

                <div className="w-full">
                  <label className="block font-bold text-slate-700 mb-1">Corporate Email (Read Only)</label>
                  <input
                    type="text"
                    readOnly
                    value={displayUser.email}
                    className="w-full p-3 bg-slate-100/70 border border-slate-200 rounded-2xl text-slate-500 font-semibold cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Work Mode */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Assigned Work Mode (Read Only)</label>
                <div className="p-3 bg-slate-100/70 border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-slate-800 font-bold">
                    <Globe size={16} className={displayUser.work_mode === 'Work From Home' ? 'text-amber-600' : 'text-indigo-600'} />
                    <span>{displayUser.work_mode || 'Onsite'}</span>
                  </div>
                  <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">Managed by Admin/HR</span>
                </div>
              </div>

              {/* Addresses */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="w-full">
                  <label className="block font-bold text-slate-700 mb-1">Current Address</label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={formData.currentAddress}
                    onChange={(e) => setFormData({ ...formData, currentAddress: e.target.value })}
                    placeholder="Current residential address..."
                    className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all resize-none"
                  />
                </div>

                <div className="w-full">
                  <label className="block font-bold text-slate-700 mb-1">Permanent Address</label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={formData.permanentAddress}
                    onChange={(e) => setFormData({ ...formData, permanentAddress: e.target.value })}
                    placeholder="Permanent residential address..."
                    className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs transition-all resize-none"
                  />
                </div>
              </div>

              {/* Financial & Banking Information */}
              <div className="pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <CreditCard size={16} style={{ color: themeConfig.primary }} />
                    <span className="font-bold text-slate-900">Banking & Direct Deposit Information</span>
                  </div>
                  <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                    <Shield size={10} className="text-emerald-600" />
                    <span>Masked for Security</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="w-full">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-bold text-slate-700 text-[11px]">Bank Account No</label>
                      {formData.bankAccountNo && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setShowAccountNo(!showAccountNo)}
                          className="text-[10px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer inline-flex items-center gap-1 transition-colors"
                          title={showAccountNo ? "Hide Account Number" : "Reveal Account Number"}
                        >
                          {showAccountNo ? <EyeOff size={11} /> : <Eye size={11} />}
                          <span>{showAccountNo ? "Hide" : "Show"}</span>
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={16}
                        value={isAccountFocused || showAccountNo ? formData.bankAccountNo : maskBankAccount(formData.bankAccountNo)}
                        onFocus={() => setIsAccountFocused(true)}
                        onBlur={() => setIsAccountFocused(false)}
                        onChange={(e) => setFormData({ ...formData, bankAccountNo: sanitizeBankAccount(e.target.value) })}
                        placeholder="Account Number"
                        className={`w-full p-2.5 bg-white border border-slate-200 focus:border-blue-600 rounded-xl outline-none font-mono font-semibold text-slate-900 text-xs shadow-2xs transition-all ${formData.bankAccountNo ? 'pr-8' : ''}`}
                      />
                      {formData.bankAccountNo && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setShowAccountNo(!showAccountNo)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer transition-colors"
                          title={showAccountNo ? "Hide Account Number" : "Reveal Account Number"}
                        >
                          {showAccountNo ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="w-full">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-bold text-slate-700 text-[11px]">IFSC Code</label>
                      {formData.ifscCode && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setShowIfsc(!showIfsc)}
                          className="text-[10px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer inline-flex items-center gap-1 transition-colors"
                          title={showIfsc ? "Hide IFSC Code" : "Reveal IFSC Code"}
                        >
                          {showIfsc ? <EyeOff size={11} /> : <Eye size={11} />}
                          <span>{showIfsc ? "Hide" : "Show"}</span>
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        maxLength={12}
                        value={isIfscFocused || showIfsc ? formData.ifscCode : maskIFSC(formData.ifscCode)}
                        onFocus={() => setIsIfscFocused(true)}
                        onBlur={() => setIsIfscFocused(false)}
                        onChange={(e) => setFormData({ ...formData, ifscCode: sanitizeIFSC(e.target.value) })}
                        placeholder="e.g. SBIN0001234"
                        className={`w-full p-2.5 bg-white border border-slate-200 focus:border-blue-600 rounded-xl outline-none font-mono font-semibold text-slate-900 text-xs uppercase shadow-2xs transition-all ${formData.ifscCode ? 'pr-8' : ''}`}
                      />
                      {formData.ifscCode && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setShowIfsc(!showIfsc)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer transition-colors"
                          title={showIfsc ? "Hide IFSC Code" : "Reveal IFSC Code"}
                        >
                          {showIfsc ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="w-full">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-bold text-slate-700 text-[11px]">Branch Name</label>
                    </div>
                    <input
                      type="text"
                      maxLength={60}
                      value={formData.bankBranch}
                      onChange={(e) => setFormData({ ...formData, bankBranch: sanitizeBranchName(e.target.value) })}
                      placeholder="Branch Location"
                      className="w-full p-2.5 bg-white border border-slate-200 focus:border-blue-600 rounded-xl outline-none font-semibold text-slate-900 text-xs shadow-2xs transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Submit Button */}
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full sm:w-auto px-6 py-3 text-white font-bold rounded-2xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-102 active:scale-98 disabled:opacity-50 text-xs sm:text-sm"
                  style={{ background: themeConfig.gradient }}
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  <span>Save Profile Updates</span>
                </button>
              </div>

            </form>
          </div>

          {/* Uploaded Documents Console */}
          {isStaffOrIntern && (
            <div className="vibrant-glass-card p-4 sm:p-6 md:p-8 space-y-5 sm:space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Paperclip size={18} style={{ color: themeConfig.primary }} />
                  <h2 className="text-sm sm:text-base font-bold text-slate-950">Employee Documents & Credentials</h2>
                </div>
                <span className="text-[11px] font-bold text-slate-500 font-mono">{documents.length} Files Uploaded</span>
              </div>

              {/* Upload form */}
              <form onSubmit={handleUploadDocuments} className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700">
                    Attach New Documents (PAN, Aadhaar, Degree, Offer Letter)
                  </label>
                  <span className="text-[10px] font-bold text-slate-400">PDF, DOC, DOCX, JPG, PNG (Max 10MB)</span>
                </div>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                  onChange={(e) => setSelectedFiles(e.target.files)}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-2xl text-xs font-semibold text-slate-700 file:mr-2 sm:file:mr-3 file:py-1.5 file:px-3 sm:file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-slate-900 file:text-white cursor-pointer shadow-2xs"
                />

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={uploadingDocs || selectedFiles.length === 0}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-cyan-300 font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-all"
                  >
                    {uploadingDocs ? <Loader2 size={15} className="animate-spin text-white" /> : <Upload size={15} />}
                    <span>Upload Documents</span>
                  </button>
                </div>
              </form>

              {/* Documents List */}
              <div className="divide-y divide-slate-100 text-xs">
                {documents.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 font-semibold">
                    No documents uploaded yet.
                  </div>
                ) : (
                  documents.map((doc) => (
                    <div key={doc.id} className="py-3 flex items-center justify-between gap-3 hover:bg-white/60 px-2 sm:px-3 rounded-2xl transition-colors">
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                        <div className="p-2 rounded-xl shrink-0" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
                          <FileText size={16} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">{doc.file_name}</p>
                          <p className="text-[10px] text-slate-400 font-mono">
                            {new Date(doc.uploaded_at).toLocaleDateString()} • {doc.file_size ? `${(doc.file_size / 1024).toFixed(1)} KB` : 'Attached'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => viewProtectedFile(doc.file_url, doc.file_name)}
                          className="p-2 rounded-xl text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                          title="View / Preview Document"
                        >
                          <FileText size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadProtectedFile(doc.file_url, doc.file_name)}
                          className="p-2 rounded-xl text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                          title="Download Document"
                        >
                          <Download size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDocument(doc.id, doc.file_name)}
                          className="p-2 rounded-xl text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Delete Document"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

        </div>

        {/* Sidebar Column: Security & Biometrics (Staff, Intern, Accountant & HR) */}
        {isAttendanceEnabled && (
          <div className="space-y-6 sm:space-y-8">

            {/* Hardware & Security Binding Card */}
            <div className="vibrant-glass-card p-4 sm:p-6 md:p-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm" style={{ color: themeConfig.primary }}>
                  <ShieldCheck size={18} />
                  <span>Hardware & Security Binding</span>
                </div>
                {isHR && (
                  <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200 shadow-2xs">
                    Not Required for HR
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-500 leading-relaxed">
                {isHR
                  ? 'HR attendance and system access are protected via Biometric Face ID, GPS Geofence verification, and Field Visit authorization. Hardware and machine binding is not required for HR personnel.'
                  : 'Your account is bound to your authorized hardware and network IP. Unauthorized logins will freeze workspace access.'}
              </p>

              <div className="space-y-3 pt-1 text-xs">
                {isHR ? (
                  <>
                    <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Hardware Device Policy</span>
                      <span className="font-mono text-slate-800 font-bold text-[11px] block mt-0.5">
                        Not Required for HR (Flexible Device Access)
                      </span>
                    </div>

                    <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Location & Geofence Policy</span>
                      <span className="font-mono text-slate-800 font-bold text-[11px] block mt-0.5">
                        Office Perimeter & Approved Field Visit Active
                      </span>
                    </div>

                    <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Account Security Status</span>
                      <span className="font-bold text-emerald-600 text-xs block mt-0.5">
                        ● {displayUser.status || 'Active'} & Verified
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Bound Device Fingerprint</span>
                      <span className="font-mono text-slate-800 font-bold text-[11px] break-all block mt-0.5">
                        {displayUser.bound_device_fingerprint || 'Pending Activation Binding'}
                      </span>
                    </div>

                    <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Authorized Network IP</span>
                      <span className="font-mono text-slate-800 font-bold text-[11px] break-all block mt-0.5">
                        {displayUser.bound_ip || 'Auto-Bound on Sign-in'}
                      </span>
                    </div>

                    <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Account Security Status</span>
                      <span className="font-bold text-emerald-600 text-xs block mt-0.5">
                        ● {displayUser.status || 'Active'} & Verified
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Biometric Face ID Card */}
            <div className="vibrant-glass-card p-4 sm:p-6 md:p-8 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-cyan-700 font-bold text-sm">
                  <ScanFace size={18} />
                  <span>Biometric Face Recognition</span>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shadow-2xs ${displayUser.is_face_enrolled ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}>
                  {displayUser.is_face_enrolled ? 'Active' : 'Pending'}
                </span>
              </div>

              <p className="text-xs text-slate-500 leading-relaxed">
                Your biometric facial scan is required for secure daily punch-in, punch-out, and attendance verification.
              </p>

              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Enrollment Status</span>
                  <strong className={displayUser.is_face_enrolled ? 'text-emerald-700 font-mono text-[11px]' : 'text-amber-700 font-mono text-[11px]'}>
                    {displayUser.is_face_enrolled ? 'Face ID Registered' : 'Not Enrolled'}
                  </strong>
                </div>

                {displayUser.face_enrolled_at && (
                  <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                    <span>Registered:</span>
                    <span>{new Date(displayUser.face_enrolled_at).toLocaleDateString()}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowFaceModal(true)}
                className="w-full py-3 bg-slate-950 hover:bg-slate-900 text-cyan-300 font-bold rounded-2xl text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all hover:scale-101 active:scale-99"
              >
                <Camera size={14} />
                <span>{displayUser.is_face_enrolled ? 'Re-Scan / Update Face ID' : 'Enroll Biometric Face ID'}</span>
              </button>
            </div>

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