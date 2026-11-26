import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Users, Search, Filter, ShieldCheck,
  FileText, KeyRound, AlertTriangle, X,
  CheckCircle, Loader2, Edit2, Trash2, UserX, Copy, Check,
  ExternalLink, Cpu, Globe, Mail, Eye, Paperclip, Calendar, Clock,
  CheckCircle2, Sparkles, UserCheck, ShieldAlert
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  ProtectedAvatar,
  viewProtectedFile,
  downloadProtectedFile
} from '../../utils/fileClient';
import {
  validatePhone,
  validateDesignation,
  validateFullName,
  sanitizePhone,
  sanitizeFullName,
  sanitizeDesignation
} from '../../utils/validation';

export default function EmployeeDirectory() {
  const { user } = useAuth();
  const { themeConfig } = useTheme();

  const [employees, setEmployees] = useState([]);
  const [activeCount, setActiveCount] = useState(0);
  const [pastCount, setPastCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('active'); // 'active' | 'past'
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  // Modals
  const [isTerminateModalOpen, setIsTerminateModalOpen] = useState(false);
  const [isOverrideModalOpen, setIsOverrideModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [viewDocsData, setViewDocsData] = useState({ isOpen: false, employee: null, type: 'hr' }); // type: 'hr' | 'employee'

  const [selectedEmp, setSelectedEmp] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [modalError, setModalError] = useState('');
  const [terminationReason, setTerminationReason] = useState('');
  const [generatedOverrideCode, setGeneratedOverrideCode] = useState('');
  const [copied, setCopied] = useState(false);

  // Real-time synchronization
  useRealtimeEvent('employee:updated', () => fetchEmployees());
  useRealtimeEvent('employee:created', () => fetchEmployees());
  useRealtimeEvent('employee:onboarded', () => fetchEmployees());
  useRealtimeEvent('employee:terminated', () => fetchEmployees());
  useRealtimeEvent('employee:document_updated', () => fetchEmployees());
  useRealtimeEvent('document:updated', () => fetchEmployees());
  useRealtimeEvent('security:lockout_updated', () => fetchEmployees());
  useRealtimeEvent('security:lockout_resolved', () => fetchEmployees());

  // Edit Form State
  const [editForm, setEditForm] = useState({
    fullName: '',
    phone: '',
    role: '',
    designation: '',
    workMode: 'Onsite',
    basicPay: '',
    hra: '',
    pf: '',
    otherAllowances: ''
  });

  useEffect(() => {
    fetchEmployees();
  }, [activeTab, roleFilter]);

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      let endpoint = `/employees?tab=${activeTab}`;
      if (roleFilter) endpoint += `&role=${roleFilter}`;
      const data = await api.get(endpoint);
      const list = data.employees || [];
      setEmployees(list);

      const aCount = data.activeCount ?? data.active_count;
      const pCount = data.pastCount ?? data.past_count;

      if (aCount !== undefined && aCount !== null) {
        setActiveCount(Number(aCount));
      } else if (activeTab === 'active' && !roleFilter) {
        setActiveCount(list.length);
      }

      if (pCount !== undefined && pCount !== null) {
        setPastCount(Number(pCount));
      } else if (activeTab === 'past' && !roleFilter) {
        setPastCount(list.length);
      }
    } catch (err) {
      console.error('Error fetching employee directory:', err);
    } finally {
      setLoading(false);
    }
  };

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 6000);
  };

  // --- TERMINATE ACTION ---
  const openTerminateModal = (emp) => {
    setSelectedEmp(emp);
    setTerminationReason('');
    setIsTerminateModalOpen(true);
  };

  const handleTerminateSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEmp || !terminationReason.trim()) return;

    setActionLoading(true);
    try {
      await api.post(`/employees/terminate/${selectedEmp.id}`, { reason: terminationReason });
      showFeedback('success', `Employee ${selectedEmp.full_name} access terminated.`);
      setIsTerminateModalOpen(false);
      fetchEmployees();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to terminate employee');
    } finally {
      setActionLoading(false);
    }
  };

  // --- HARD DELETE ---
  const handleDeleteEmployee = async (emp) => {
    if (!window.confirm(`Permanently delete all records for "${emp.full_name}" (${emp.email})?`)) return;

    setActionLoading(true);
    try {
      await api.delete(`/employees/${emp.id}`);
      showFeedback('success', 'Employee record permanently deleted.');
      fetchEmployees();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to delete employee');
    } finally {
      setActionLoading(false);
    }
  };

  // --- OVERRIDE UNLOCK CODE ---
  const handleGenerateOverride = async (emp) => {
    setSelectedEmp(emp);
    setActionLoading(true);
    try {
      const res = await api.post(`/employees/generate-override/${emp.id}`, {});
      setGeneratedOverrideCode(res.overrideCode);
      setCopied(false);
      setIsOverrideModalOpen(true);
      fetchEmployees();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to generate override code');
    } finally {
      setActionLoading(false);
    }
  };

  // --- EDIT DETAILS ---
  const openEditModal = (emp) => {
    setSelectedEmp(emp);
    setModalError('');
    setEditForm({
      fullName: emp.full_name || '',
      role: emp.role || 'Staff',
      designation: emp.designation || '',
      workMode: emp.work_mode || 'Onsite'
    });
    setIsEditModalOpen(true);
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEmp) return;
    setModalError('');

    const trimmedName = editForm.fullName ? editForm.fullName.trim() : '';
    if (!trimmedName) {
      setModalError('Full Legal Name is required.');
      return;
    }
    const nameCheck = validateFullName(trimmedName);
    if (!nameCheck.valid) {
      setModalError(nameCheck.error);
      return;
    }

    const trimmedDesig = editForm.designation ? editForm.designation.trim() : '';
    if (trimmedDesig) {
      const desigCheck = validateDesignation(trimmedDesig, 'Designation title');
      if (!desigCheck.valid) {
        setModalError(desigCheck.error);
        return;
      }
    }

    setActionLoading(true);
    try {
      const payload = {
        fullName: trimmedName,
        role: editForm.role,
        workMode: editForm.workMode,
        designation: trimmedDesig
      };
      const res = await api.put(`/employees/${selectedEmp.id}`, payload);
      showFeedback('success', res?.message || 'Employee profile updated successfully.');
      setIsEditModalOpen(false);
      setModalError('');
      fetchEmployees();
    } catch (err) {
      setModalError(err.message || 'Failed to update employee profile.');
    } finally {
      setActionLoading(false);
    }
  };

  const copyOverrideCode = () => {
    if (!generatedOverrideCode) return;
    navigator.clipboard.writeText(generatedOverrideCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  // Filtered Roster
  const filteredEmployees = employees.filter((emp) => {
    const term = searchTerm.toLowerCase();
    return (
      emp.full_name?.toLowerCase().includes(term) ||
      emp.email?.toLowerCase().includes(term) ||
      emp.employee_id?.toLowerCase().includes(term)
    );
  });

  // Shared CSS Grid column definition for Header and Data Rows
  const gridColumnsClass = "grid grid-cols-[minmax(200px,2.2fr)_minmax(115px,1.2fr)_minmax(85px,0.9fr)_minmax(75px,0.75fr)_minmax(115px,1.2fr)_minmax(75px,0.75fr)_minmax(70px,0.65fr)_minmax(95px,0.85fr)_148px] items-center gap-2";

  return (
    <div className="w-full max-w-none space-y-5 animate-in fade-in duration-300 pb-10">

      {/* Header Card */}
      <div className="vibrant-glass-card p-5 sm:p-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 relative overflow-hidden border border-slate-200/80 shadow-xs w-full max-w-none">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-blue-400/10 via-indigo-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 space-y-1">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-xl shadow-2xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Users size={18} />
            </div>
            <span className="text-[11px] font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Organization Roster
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-950 tracking-tight">
            Employee Directory
          </h1>
          <p className="text-slate-500 text-xs font-medium max-w-2xl">
            Manage enterprise personnel profiles, verified documentation, device bindings, and security override bypass keys.
          </p>
        </div>

        {/* Active vs Past Tab Switcher */}
        <div className="flex bg-slate-100/80 p-1 rounded-2xl border border-slate-200/80 shadow-2xs relative z-10 shrink-0 self-stretch sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${activeTab === 'active'
                ? 'bg-slate-950 text-cyan-300 shadow-xs'
                : 'text-slate-600 hover:text-slate-950'
              }`}
          >
            Active Personnel ({activeCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('past')}
            className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${activeTab === 'past'
                ? 'bg-slate-950 text-cyan-300 shadow-xs'
                : 'text-slate-600 hover:text-slate-950'
              }`}
          >
            Past / Terminated ({pastCount})
          </button>
        </div>
      </div>

      {/* Feedback Toast */}
      {feedback.text && (
        <div className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2.5 shadow-2xs animate-in fade-in ${feedback.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}>
          {feedback.type === 'error' ? (
            <AlertTriangle size={16} className="shrink-0 text-red-600" />
          ) : (
            <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Compact Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 w-full">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by name, ID, email..."
            className="w-full bg-white border border-slate-200/90 rounded-xl pl-9.5 pr-4 py-2 text-xs outline-none font-bold text-slate-900 shadow-2xs focus:border-blue-600 transition-colors"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-white border border-slate-200/90 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-800 outline-none shadow-2xs cursor-pointer focus:border-blue-600 transition-colors"
          >
            <option value="">All Personnel Roles</option>
            <option value="Staff">Staff Only</option>
            <option value="Intern">Interns Only</option>
            <option value="Accountant">Accountants Only</option>
            <option value="HR">HR Only</option>
          </select>
        </div>
      </div>

      {/* 1. MOBILE RESPONSIVE EMPLOYEE CARDS (< lg) */}
      <div className="block lg:hidden space-y-3.5 w-full">
        {loading ? (
          <div className="py-12 text-center text-slate-400 font-bold">
            <Loader2 size={22} className="animate-spin mx-auto mb-2 text-cyan-600" />
            <span>Loading directory records...</span>
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="py-12 text-center text-slate-400 font-bold text-xs">
            No personnel records found for this category.
          </div>
        ) : (
          filteredEmployees.map((emp) => {
            let hrDocs = [];
            if (emp.documents) {
              try {
                hrDocs = typeof emp.documents === 'string' ? JSON.parse(emp.documents) : emp.documents;
              } catch {
                hrDocs = [];
              }
            }
            if (!Array.isArray(hrDocs)) hrDocs = [];
            if (emp.offer_letter_url && !hrDocs.some(d => (d.url || d) === emp.offer_letter_url)) hrDocs.push({ name: 'Signed Offer Letter', url: emp.offer_letter_url });
            if (emp.pan_doc_url && !hrDocs.some(d => (d.url || d) === emp.pan_doc_url)) hrDocs.push({ name: 'PAN Card', url: emp.pan_doc_url });
            if (emp.id_proof_url && !hrDocs.some(d => (d.url || d) === emp.id_proof_url)) hrDocs.push({ name: 'Government ID / Aadhaar Card', url: emp.id_proof_url });

            const selfDocs = emp.employee_uploaded_docs || [];

            return (
              <div key={emp.id} className="vibrant-glass-card p-4 sm:p-5 rounded-2xl border border-slate-200/80 bg-white shadow-xs space-y-3">
                {/* Card Header: Avatar + Name + ID + Status */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-slate-950 text-cyan-300 flex items-center justify-center font-bold text-sm shadow-2xs shrink-0 overflow-hidden">
                      <ProtectedAvatar
                        src={emp.avatar_url}
                        alt={emp.full_name}
                        fallback={emp.full_name?.charAt(0) || 'E'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-extrabold text-slate-950 text-sm leading-tight truncate">
                        {emp.full_name}
                      </h3>
                      <p className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                        {emp.email}
                      </p>
                      <span className="text-[10px] text-slate-500 font-mono font-bold block mt-0.5">
                        ID: {emp.employee_id}
                      </span>
                    </div>
                  </div>

                  {/* Status Badge */}
                  <div className="shrink-0">
                    {emp.status === 'Terminated' ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-50 text-rose-700 border border-rose-200">
                        Terminated
                      </span>
                    ) : emp.status === 'Locked' ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200">
                        Locked
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Active
                      </span>
                    )}
                  </div>
                </div>

                {/* Badges & Meta Row */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Role &amp; Title</span>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                        emp.role === 'Staff' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}>
                        {emp.role}
                      </span>
                      <span className="text-xs font-semibold text-slate-700 truncate">{emp.designation || 'Specialist'}</span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Work Mode</span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border mt-0.5 ${
                      emp.work_mode === 'Work From Home' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                    }`}>
                      <Globe size={11} className={emp.work_mode === 'Work From Home' ? 'text-amber-600 shrink-0' : 'text-indigo-600 shrink-0'} />
                      <span className="truncate">{emp.work_mode || 'Onsite'}</span>
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">{activeTab === 'past' ? 'Exit Date' : 'Joined Date'}</span>
                    <span className="text-xs font-mono font-semibold text-slate-700 mt-0.5 block">
                      {emp.created_at ? new Date(emp.created_at).toLocaleDateString() : '--'}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Hardware Binding</span>
                    {emp.bound_device_fingerprint ? (
                      <span className="text-[11px] font-mono font-bold text-slate-800 inline-flex items-center gap-1 mt-0.5">
                        <Cpu size={12} className="text-cyan-600 shrink-0" />
                        <span>Bound</span>
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400 mt-0.5 block">Unbound</span>
                    )}
                  </div>
                </div>

                {/* Document Access Buttons Row */}
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'hr' })}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    <Paperclip size={13} style={{ color: themeConfig.primary }} />
                    <span>{hrDocs.length} HR Docs</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'employee' })}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    <FileText size={13} className="text-emerald-600" />
                    <span>{selfDocs.length} Uploaded</span>
                  </button>
                </div>

                {/* Action Buttons Row */}
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openEditModal(emp)}
                    className="flex-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Edit2 size={13} />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleGenerateOverride(emp)}
                    className="flex-1 py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound size={13} />
                    <span>Unlock Code</span>
                  </button>

                  {activeTab === 'active' && (
                    <button
                      type="button"
                      onClick={() => openTerminateModal(emp)}
                      className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      title="Terminate Access"
                    >
                      <UserX size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 2. DESKTOP GRID TABLE (>= lg) */}
      <div className="hidden lg:block vibrant-glass-card rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden bg-white/95 w-full max-w-none">

        {/* Table Header Row */}
        <div className={`${gridColumnsClass} bg-slate-50/90 border-b border-slate-200/80 px-4 py-3 text-[10.5px] font-black text-slate-500 uppercase tracking-wider select-none`}>
          <div className="text-left">Employee Details</div>
          <div className="text-left">Role &amp; Title</div>
          <div className="text-left">Work Mode</div>
          <div className="text-center">HR Docs</div>
          <div className="text-left">Hardware Binding</div>
          <div className="text-center">Uploaded Docs</div>
          <div className="text-center">Status</div>
          <div className="text-center whitespace-nowrap">{activeTab === 'past' ? 'Exit Date' : 'Joined Date'}</div>
          <div className="text-right pr-1 whitespace-nowrap">Actions</div>
        </div>

        {/* Table Body */}
        <div className="divide-y divide-slate-100 font-medium">
          {loading ? (
            <div className="py-14 text-center text-slate-400 font-bold">
              <Loader2 size={22} className="animate-spin mx-auto mb-2 text-cyan-600" />
              <span>Loading directory records...</span>
            </div>
          ) : filteredEmployees.length === 0 ? (
            <div className="py-14 text-center text-slate-400 font-bold text-xs">
              No personnel records found for this category.
            </div>
          ) : (
            filteredEmployees.map((emp) => {
              let hrDocs = [];
              if (emp.documents) {
                try {
                  hrDocs = typeof emp.documents === 'string' ? JSON.parse(emp.documents) : emp.documents;
                } catch {
                  hrDocs = [];
                }
              }
              if (!Array.isArray(hrDocs)) hrDocs = [];
              if (emp.offer_letter_url && !hrDocs.some(d => (d.url || d) === emp.offer_letter_url)) hrDocs.push({ name: 'Signed Offer Letter', url: emp.offer_letter_url });
              if (emp.pan_doc_url && !hrDocs.some(d => (d.url || d) === emp.pan_doc_url)) hrDocs.push({ name: 'PAN Card', url: emp.pan_doc_url });
              if (emp.id_proof_url && !hrDocs.some(d => (d.url || d) === emp.id_proof_url)) hrDocs.push({ name: 'Government ID / Aadhaar Card', url: emp.id_proof_url });

              const selfDocs = emp.employee_uploaded_docs || [];

              return (
                <div key={emp.id} className={`${gridColumnsClass} px-4 py-3 hover:bg-slate-50/70 transition-colors text-xs`}>

                  {/* 1. Employee Details (Generous width, Name clearly visible) */}
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-slate-950 text-cyan-300 flex items-center justify-center font-bold text-xs shadow-2xs shrink-0 overflow-hidden">
                      <ProtectedAvatar
                        src={emp.avatar_url}
                        alt={emp.full_name}
                        fallback={emp.full_name?.charAt(0) || 'E'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <strong className="font-bold text-slate-950 block text-xs leading-tight truncate" title={emp.full_name}>
                        {emp.full_name}
                      </strong>
                      <span className="text-[10px] text-slate-400 font-mono block truncate mt-0.5" title={emp.email}>
                        {emp.email}
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono font-medium block truncate">
                        {emp.employee_id}
                      </span>
                    </div>
                  </div>

                  {/* 2. Role & Title */}
                  <div className="min-w-0">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${emp.role === 'Staff'
                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}>
                      {emp.role}
                    </span>
                    <p className="text-[11px] font-medium text-slate-600 truncate mt-1 leading-tight" title={emp.designation || 'Specialist'}>
                      {emp.designation || 'Specialist'}
                    </p>
                  </div>

                  {/* 3. Work Mode */}
                  <div className="min-w-0">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border truncate max-w-full ${emp.work_mode === 'Work From Home'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                      }`}>
                      <Globe size={11} className={emp.work_mode === 'Work From Home' ? 'text-amber-600 shrink-0' : 'text-indigo-600 shrink-0'} />
                      <span className="truncate">{emp.work_mode || 'Onsite'}</span>
                    </span>
                  </div>

                  {/* 4. HR Docs */}
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'hr' })}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[10px] transition-colors cursor-pointer shadow-2xs"
                      title="View HR Documentation"
                    >
                      <Paperclip size={11} style={{ color: themeConfig.primary }} className="shrink-0" />
                      <span>{hrDocs.length} Docs</span>
                    </button>
                  </div>

                  {/* 5. Hardware Binding */}
                  <div className="min-w-0">
                    {emp.bound_device_fingerprint ? (
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1 text-slate-900 font-bold text-[10px] font-mono truncate" title={emp.bound_device_fingerprint}>
                          <Cpu size={11} className="text-cyan-600 shrink-0" />
                          <span className="truncate">{emp.bound_device_fingerprint.slice(0, 11)}...</span>
                        </div>
                        <div className="flex items-center gap-1 text-slate-400 text-[9px] font-mono truncate" title={emp.bound_ip || 'IP Bound'}>
                          <Globe size={10} className="shrink-0" />
                          <span className="truncate">{emp.bound_ip || 'IP Bound'}</span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400 text-[10px] font-sans">Unbound</span>
                    )}
                  </div>

                  {/* 6. Uploaded Docs */}
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'employee' })}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-[10px] transition-colors cursor-pointer shadow-2xs"
                      title="View Employee Uploaded Documents"
                    >
                      <FileText size={11} className="text-emerald-600 shrink-0" />
                      <span>{selfDocs.length} Docs</span>
                    </button>
                  </div>

                  {/* 7. Status */}
                  <div className="text-center">
                    {emp.status === 'Terminated' ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-50 text-rose-700 border border-rose-200">
                        Terminated
                      </span>
                    ) : emp.status === 'Locked' ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200">
                        Locked
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Active
                      </span>
                    )}
                  </div>

                  {/* 8. Joined / Exit Date (Dedicated Column, 100% visible, NEVER overlaps Actions) */}
                  <div className="text-center font-mono text-[11px] text-slate-600 font-semibold whitespace-nowrap">
                    {emp.created_at ? new Date(emp.created_at).toLocaleDateString() : '--'}
                  </div>

                  {/* 9. Actions Column (Dedicated 148px grid column, 4 buttons horizontally aligned) */}
                  <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                    {/* 1. Override Unlock Code */}
                    <button
                      type="button"
                      onClick={() => handleGenerateOverride(emp)}
                      className="w-8 h-8 rounded-lg text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 flex items-center justify-center transition-all shadow-2xs cursor-pointer shrink-0"
                      title="Generate Unlock Bypass Code"
                    >
                      <KeyRound size={14} />
                    </button>

                    {/* 2. Edit Profile */}
                    <button
                      type="button"
                      onClick={() => openEditModal(emp)}
                      className="w-8 h-8 rounded-lg text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-center transition-all shadow-2xs cursor-pointer shrink-0"
                      title="Edit Profile &amp; Compensation"
                    >
                      <Edit2 size={14} />
                    </button>

                    {/* 3. Terminate Employee */}
                    {activeTab === 'active' ? (
                      <button
                        type="button"
                        onClick={() => openTerminateModal(emp)}
                        className="w-8 h-8 rounded-lg text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 flex items-center justify-center transition-all shadow-2xs cursor-pointer shrink-0"
                        title="Terminate Employee Access"
                      >
                        <UserX size={14} />
                      </button>
                    ) : (
                      <div className="w-8 h-8 rounded-lg text-slate-300 bg-slate-50 border border-slate-200/50 flex items-center justify-center cursor-not-allowed shrink-0" title="Terminated">
                        <UserX size={14} />
                      </div>
                    )}

                    {/* 4. Delete Employee */}
                    <button
                      type="button"
                      onClick={() => handleDeleteEmployee(emp)}
                      className="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 bg-slate-50/70 hover:bg-rose-50 border border-slate-200 flex items-center justify-center transition-all shadow-2xs cursor-pointer shrink-0"
                      title="Permanently Delete"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                </div>
              );
            })
          )}
        </div>

        {/* Directory Footer / Status Summary */}
        <div className="bg-slate-50/80 px-4 py-2.5 border-t border-slate-200/80 flex items-center justify-between text-[11px] font-bold text-slate-500">
          <span>
            Showing <strong className="text-slate-800">{filteredEmployees.length}</strong> of{' '}
            <strong className="text-slate-800">{activeTab === 'active' ? activeCount : pastCount}</strong> {activeTab === 'active' ? 'Active' : 'Past'} Records
          </span>
          <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
            All Columns Fully Visible • Zero Horizontal Scroll
          </span>
        </div>
      </div>

      {/* OVERRIDE MODAL */}
      {isOverrideModalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-5 text-center my-auto">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
              <KeyRound size={24} />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-950">Security Bypass Override Code</h3>
              <p className="text-xs text-slate-500 mt-1 font-medium">
                Valid for unlocking {selectedEmp?.full_name} and resetting device bindings.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 text-cyan-300 font-mono text-2xl font-black tracking-widest flex items-center justify-between border border-slate-800">
              <span>{generatedOverrideCode}</span>
              <button
                type="button"
                onClick={copyOverrideCode}
                className="p-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-sans font-bold flex items-center gap-1 cursor-pointer transition-colors"
              >
                {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsOverrideModalOpen(false)}
              className="w-full py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs cursor-pointer transition-colors"
            >
              Close
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* EDIT MODAL */}
      {isEditModalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-lg bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-5 max-h-[90vh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-lg font-black text-slate-950">Edit Profile &amp; Credentials</h3>
              <button onClick={() => setIsEditModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
              {modalError && (
                <div className="p-3.5 rounded-2xl bg-red-50 text-red-700 border border-red-200 font-bold text-xs flex items-center gap-2.5 animate-in fade-in">
                  <AlertTriangle size={16} className="shrink-0 text-red-600" />
                  <span>{modalError}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Full Legal Name *</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={editForm.fullName}
                  onChange={(e) => {
                    setModalError('');
                    setEditForm({ ...editForm, fullName: sanitizeFullName(e.target.value) });
                  }}
                  placeholder="e.g. Alexander Vance"
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Role</label>
                  <select
                    value={editForm.role}
                    onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 cursor-pointer"
                  >
                    <option value="Staff">Staff</option>
                    <option value="Intern">Intern</option>
                    <option value="Accountant">Accountant</option>
                    <option value="HR">HR</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Work Mode</label>
                  <select
                    value={editForm.workMode}
                    onChange={(e) => setEditForm({ ...editForm, workMode: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 cursor-pointer"
                  >
                    <option value="Onsite">Onsite (Geofenced)</option>
                    <option value="Work From Home">Work From Home</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Designation Title</label>
                  <input
                    type="text"
                    maxLength={50}
                    value={editForm.designation}
                    onChange={(e) => {
                      setModalError('');
                      setEditForm({ ...editForm, designation: sanitizeDesignation(e.target.value) });
                    }}
                    placeholder="e.g. Developer"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  disabled={actionLoading}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-6 py-2.5 rounded-2xl text-white font-black shadow-md cursor-pointer disabled:opacity-50 transition-all hover:scale-102 flex items-center justify-center gap-2"
                  style={{ background: themeConfig.gradient }}
                >
                  {actionLoading ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* TERMINATE MODAL */}
      {isTerminateModalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-5 my-auto">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <UserX size={24} />
            </div>
            <div className="text-center">
              <h3 className="text-lg font-black text-slate-950">Terminate Access for {selectedEmp?.full_name}</h3>
              <p className="text-xs text-slate-500 mt-1 font-medium">
                This action revokes portal access, cancels active tokens, and moves the profile to the Past Employees archive.
              </p>
            </div>

            <form onSubmit={handleTerminateSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Termination / Exit Reason *</label>
                <textarea
                  rows={3}
                  required
                  value={terminationReason}
                  onChange={(e) => setTerminationReason(e.target.value)}
                  placeholder="e.g. End of internship tenure, Resignation, or Contract conclusion..."
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-slate-900 resize-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsTerminateModalOpen(false)}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-6 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-black shadow-md cursor-pointer disabled:opacity-50 transition-all hover:scale-102"
                >
                  {actionLoading ? <Loader2 size={16} className="animate-spin" /> : 'Confirm Termination'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* VIEW DOCS MODAL */}
      {viewDocsData.isOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-lg bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-5 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-black text-slate-950">
                  {viewDocsData.type === 'hr' ? 'HR Submitted Documentation' : 'Employee Self-Uploaded Documents'}
                </h3>
                <span className="text-xs text-slate-400 font-medium">{viewDocsData.employee?.full_name}</span>
              </div>
              <button onClick={() => setViewDocsData({ isOpen: false, employee: null, type: 'hr' })} className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {viewDocsData.type === 'hr' ? (
                (() => {
                  let docs = [];
                  try {
                    docs = typeof viewDocsData.employee?.documents === 'string' ? JSON.parse(viewDocsData.employee?.documents) : (viewDocsData.employee?.documents || []);
                  } catch {
                    docs = [];
                  }
                  if (!Array.isArray(docs)) docs = [];

                  // Include direct documents if present
                  if (viewDocsData.employee?.offer_letter_url && !docs.some(d => (d.url || d) === viewDocsData.employee.offer_letter_url)) {
                    docs.push({ name: 'Signed Offer Letter', url: viewDocsData.employee.offer_letter_url });
                  }
                  if (viewDocsData.employee?.pan_doc_url && !docs.some(d => (d.url || d) === viewDocsData.employee.pan_doc_url)) {
                    docs.push({ name: 'PAN Card', url: viewDocsData.employee.pan_doc_url });
                  }
                  if (viewDocsData.employee?.id_proof_url && !docs.some(d => (d.url || d) === viewDocsData.employee.id_proof_url)) {
                    docs.push({ name: 'Government ID / Aadhaar Card', url: viewDocsData.employee.id_proof_url });
                  }

                  if (docs.length === 0) return <p className="text-xs text-slate-400 text-center py-6">No HR documents filed.</p>;
                  return docs.map((d, i) => {
                    const docUrl = d.url || (typeof d === 'string' ? d : '');
                    const docName = d.name || d.filename || (typeof d === 'string' ? d.split('/').pop() : `Document #${i + 1}`);
                    return (
                      <div
                        key={i}
                        className="p-3 bg-slate-50 hover:bg-slate-100 rounded-2xl flex items-center justify-between text-xs font-bold text-slate-800 transition-colors border border-slate-200"
                      >
                        <span className="truncate pr-2">{docName}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => viewProtectedFile(docUrl, docName)}
                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="View / Preview Document"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadProtectedFile(docUrl, docName)}
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                            title="Download Document"
                          >
                            <ExternalLink size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  });
                })()
              ) : (
                (() => {
                  const docs = viewDocsData.employee?.employee_uploaded_docs || [];
                  if (docs.length === 0) return <p className="text-xs text-slate-400 text-center py-6">No employee documents uploaded.</p>;
                  return docs.map((d, i) => {
                    const docName = d.file_name || d.doc_name || d.name || (d.file_url ? d.file_url.split('/').pop() : `Document #${i + 1}`);
                    const docUrl = d.file_url || '';
                    return (
                      <div
                        key={d.id || i}
                        className="p-3 bg-slate-50 hover:bg-slate-100 rounded-2xl flex items-center justify-between text-xs font-bold text-slate-800 transition-colors border border-slate-200"
                      >
                        <div className="flex items-center gap-2 truncate pr-2">
                          <span className="truncate">{docName}</span>
                          {d.uploaded_at && (
                            <span className="text-[10px] text-slate-400 font-mono font-normal shrink-0">
                              • {new Date(d.uploaded_at).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => viewProtectedFile(docUrl, docName)}
                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="View / Preview Document"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadProtectedFile(docUrl, docName)}
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                            title="Download Document"
                          >
                            <ExternalLink size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  });
                })()
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
