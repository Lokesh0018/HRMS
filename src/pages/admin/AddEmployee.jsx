import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  UserPlus, CheckCircle, AlertTriangle, Loader2,
  ArrowRight, ShieldCheck, DollarSign, Calendar, Mail, Phone,
  User, Briefcase, Plus, X, Search, Clock,
  CheckCircle2, Sparkles, AtSign
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import {
  validatePhone,
  validateDesignation,
  validateFullName,
  validateDOB,
  sanitizePhone,
  sanitizeFullName,
  sanitizeDesignation
} from '../../utils/validation';
import { COUNTRY_CODES, parsePhoneWithCountry, formatPhoneWithCountry } from '../../utils/countryCodes';

export default function AddEmployee() {
  const { themeConfig } = useTheme();
  const navigate = useNavigate();

  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const initialForm = {
    fullName: '',
    username: '',
    email: '',
    countryCode: '+91',
    phone: '',
    role: 'Staff',
    designation: '',
    workMode: 'Onsite',
    dob: '',
    joiningDate: '',
    basicPay: 40000,
    hra: 16000,
    pf: 3200,
    otherAllowances: 8000
  };

  const [form, setForm] = useState(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    fetchEmployees();
  }, []);

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      const data = await api.get('/employees?tab=active');
      setEmployees(data.employees || []);
    } catch (err) {
      console.error('Error fetching employees:', err);
    } finally {
      setLoading(false);
    }
  };

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 6000);
  };

  // Auto-suggest username when email or full name is entered
  const handleEmailChange = (val) => {
    const newEmail = val;
    setForm(prev => {
      const suggestedUsername = !prev.username || prev.username === prev.email?.split('@')[0]?.toLowerCase()
        ? newEmail.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_]/g, '_')
        : prev.username;
      return { ...prev, email: newEmail, username: suggestedUsername || prev.username };
    });
  };

  // Immediate role change handling with reactive DOB re-validation
  const handleRoleChange = (newRole) => {
    setForm(prev => {
      const updated = { ...prev, role: newRole };
      if (updated.dob) {
        const check = validateDOB(updated.dob, newRole);
        if (!check.valid) {
          setModalError(check.error);
        } else if (modalError && (modalError.includes('at least 18') || modalError.includes('Date of Birth'))) {
          setModalError('');
        }
      }
      return updated;
    });
  };

  // Immediate DOB change handling with reactive validation
  const handleDobChange = (newDob) => {
    setForm(prev => {
      const updated = { ...prev, dob: newDob };
      if (newDob) {
        const check = validateDOB(newDob, prev.role);
        if (!check.valid) {
          setModalError(check.error);
        } else if (modalError && (modalError.includes('at least 18') || modalError.includes('Date of Birth'))) {
          setModalError('');
        }
      }
      return updated;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setModalError('');

    // 1. Mandatory Fields Check
    if (!form.fullName || !form.fullName.trim()) {
      const msg = 'Full Legal Name is required.';
      setModalError(msg);
      showFeedback('error', msg);
      return;
    }
    if (!form.email || !form.email.trim()) {
      const msg = 'Corporate / Personal Email is required.';
      setModalError(msg);
      showFeedback('error', msg);
      return;
    }
    if (!form.role || !form.role.trim()) {
      const msg = 'Role Classification is required.';
      setModalError(msg);
      showFeedback('error', msg);
      return;
    }
    if (!form.workMode || !form.workMode.trim()) {
      const msg = 'Work Mode is required.';
      setModalError(msg);
      showFeedback('error', msg);
      return;
    }
    if (!form.phone || !form.phone.trim()) {
      const msg = 'Primary Contact Phone is required.';
      setModalError(msg);
      showFeedback('error', msg);
      return;
    }
    if (!form.designation || !form.designation.trim()) {
      const msg = 'Designation Title is required.';
      setModalError(msg);
      showFeedback('error', msg);
      return;
    }
    if (!form.dob || !form.dob.trim()) {
      const msg = 'Date of Birth is required.';
      setModalError(msg);
      showFeedback('error', msg);
      return;
    }
    if (!form.joiningDate || !form.joiningDate.trim()) {
      const msg = 'Date of Joining is required.';
      setModalError(msg);
      showFeedback('error', msg);
      return;
    }

    if (form.role !== 'Intern') {
      if (form.basicPay === '' || form.basicPay === null || form.basicPay === undefined) {
        const msg = 'Basic Pay is required.';
        setModalError(msg);
        showFeedback('error', msg);
        return;
      }
      if (form.hra === '' || form.hra === null || form.hra === undefined) {
        const msg = 'HRA is required.';
        setModalError(msg);
        showFeedback('error', msg);
        return;
      }
      if (form.pf === '' || form.pf === null || form.pf === undefined) {
        const msg = 'PF Deduction is required.';
        setModalError(msg);
        showFeedback('error', msg);
        return;
      }
      if (form.otherAllowances === '' || form.otherAllowances === null || form.otherAllowances === undefined) {
        const msg = 'Other Allowances is required.';
        setModalError(msg);
        showFeedback('error', msg);
        return;
      }
    }

    // 2. Format & Value Validations
    const nameCheck = validateFullName(form.fullName);
    if (!nameCheck.valid) {
      setModalError(nameCheck.error);
      showFeedback('error', nameCheck.error);
      return;
    }

    const phoneCheck = validatePhone(form.phone);
    if (!phoneCheck.valid) {
      setModalError(phoneCheck.error);
      showFeedback('error', phoneCheck.error);
      return;
    }

    const desigCheck = validateDesignation(form.designation, 'Designation title');
    if (!desigCheck.valid) {
      setModalError(desigCheck.error);
      showFeedback('error', desigCheck.error);
      return;
    }

    const dobCheck = validateDOB(form.dob, form.role);
    if (!dobCheck.valid) {
      setModalError(dobCheck.error);
      showFeedback('error', dobCheck.error);
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        ...form,
        username: form.username?.trim() || form.email.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
        basicPay: form.role === 'Intern' ? 0 : form.basicPay,
        hra: form.role === 'Intern' ? 0 : form.hra,
        pf: form.role === 'Intern' ? 0 : form.pf,
        otherAllowances: form.role === 'Intern' ? 0 : form.otherAllowances
      };

      const res = await api.post('/employees/register', payload);
      showFeedback('success', res.message || `Employee ${form.fullName} added successfully with Pending onboarding status!`);
      setIsModalOpen(false);
      setForm(initialForm);
      fetchEmployees();
    } catch (err) {
      const errMsg = err.data?.error || err.message || 'Failed to add employee.';
      setModalError(errMsg);
      showFeedback('error', errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const filteredEmployees = employees.filter(emp => {
    const term = searchTerm.toLowerCase();
    return (
      emp.full_name?.toLowerCase().includes(term) ||
      emp.email?.toLowerCase().includes(term) ||
      emp.role?.toLowerCase().includes(term) ||
      emp.employee_id?.toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-7xl mx-auto pb-12">

      {/* Top Header & Add Employee Action */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-blue-400/15 via-cyan-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <UserPlus size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Personnel Registration & Candidate Status
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Add Employee Console
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Register new employee profiles. Newly added candidates enter with <strong>Pending</strong> status until onboarded with verification documents.
          </p>
        </div>

        {/* Top Button: + Add Employee */}
        <button
          type="button"
          onClick={() => {
            setModalError('');
            setIsModalOpen(true);
          }}
          className="px-6 py-3.5 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-lg transition-all cursor-pointer hover:scale-102 active:scale-98 relative z-10"
          style={{ background: themeConfig.gradient }}
        >
          <Plus size={16} />
          <span>+ Add Employee</span>
        </button>
      </div>

      {/* Notifications */}
      {feedback.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${feedback.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}>
          {feedback.type === 'error' ? <AlertTriangle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* List of Already Added Employees */}
      <div className="vibrant-glass-card p-6 sm:p-8 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-black text-slate-950">Added Candidates & Onboarding Status</h2>
            <p className="text-xs text-slate-500 font-medium">Track candidates awaiting document onboarding vs active onboarded personnel.</p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search candidate..."
              className="w-full bg-white border border-slate-200 rounded-2xl pl-10 pr-4 py-2.5 text-xs outline-none font-bold text-slate-900 shadow-2xs focus:border-blue-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/60 border-b border-slate-200 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                <th className="py-4 px-5 rounded-l-xl">Candidate Details</th>
                <th className="py-4 px-5">Role & Title</th>
                <th className="py-4 px-5">Contact Details</th>
                <th className="py-4 px-5">Registration Date</th>
                <th className="py-4 px-5">Onboarding State</th>
                <th className="py-4 px-5 text-right rounded-r-xl">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-400 font-bold">
                    <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
                    Loading personnel registry...
                  </td>
                </tr>
              ) : filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-400 font-bold">
                    No candidates found in registry.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp) => {
                  const isPending = emp.status === 'Pending' || emp.status === 'Registered';

                  return (
                    <tr key={emp.id} className="hover:bg-white/60 transition-colors">
                      <td className="py-4 px-5">
                        <strong className="font-black text-slate-950 block">{emp.full_name}</strong>
                        <span className="text-[11px] text-slate-400 font-mono">{emp.employee_id || emp.email}</span>
                      </td>

                      <td className="py-4 px-5">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          emp.role === 'Staff' ? 'bg-blue-100 text-blue-800 border border-blue-200' : emp.role === 'Accountant' ? 'bg-purple-100 text-purple-800 border border-purple-200' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        }`}>
                          {emp.role}
                        </span>
                        <p className="text-[11px] font-bold text-slate-500 mt-1">{emp.designation || 'Specialist'}</p>
                      </td>

                      <td className="py-4 px-5 font-semibold text-slate-700">
                        <div className="flex items-center gap-1.5">
                          <Mail size={12} className="text-slate-400" />
                          <span>{emp.email}</span>
                        </div>
                        {emp.phone && (
                          <div className="flex items-center gap-1.5 text-slate-400 text-[11px] mt-0.5 font-mono">
                            <Phone size={11} />
                            <span>{formatPhoneWithCountry('+91', emp.phone)}</span>
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-5 font-mono text-[11px] text-slate-500">
                        {emp.created_at ? new Date(emp.created_at).toLocaleDateString() : '--'}
                      </td>

                      <td className="py-4 px-5">
                        {isPending ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
                            <Clock size={11} />
                            <span>Pending Onboarding</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                            <CheckCircle2 size={11} />
                            <span>Active / Onboarded</span>
                          </span>
                        )}
                      </td>

                      <td className="py-4 px-5 text-right">
                        {isPending ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/admin/onboard-employee?empId=${emp.id}`)}
                            className="px-3.5 py-1.5 rounded-xl text-white font-black text-[11px] shadow-sm transition-all cursor-pointer flex items-center gap-1.5 ml-auto hover:scale-102"
                            style={{ background: themeConfig.gradient }}
                          >
                            <span>Onboard Candidate</span>
                            <ArrowRight size={13} />
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-bold">Onboarded</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD EMPLOYEE MODAL */}
      {isModalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-3xl bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-6 max-h-[90vh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full shadow-2xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
                  Candidate Registration Form
                </span>
                <h3 className="text-lg font-black text-slate-950 mt-1">Register New Employee / Intern</h3>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            {/* In-Modal Error Alert */}
            {modalError && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Full Legal Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: sanitizeFullName(e.target.value) })}
                    placeholder="e.g. Alexander Vance"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Corporate / Personal Email *</label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    placeholder="e.g. alexander@shmtech.com"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Username (System Identifier)</label>
                  <div className="relative">
                    <AtSign size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={form.username}
                      onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/\s+/g, '_') })}
                      placeholder="e.g. alexander_vance"
                      className="w-full pl-9 pr-3 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white"
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 mt-1 block">Auto-derived from email if left blank.</span>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Role Classification *</label>
                  <select
                    value={form.role}
                    onChange={(e) => handleRoleChange(e.target.value)}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 cursor-pointer"
                  >
                    <option value="Staff">Staff (Full-Time Employee)</option>
                    <option value="Intern">Intern</option>
                    <option value="Accountant">Accountant</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Work Mode *</label>
                  <select
                    value={form.workMode}
                    onChange={(e) => setForm({ ...form, workMode: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 cursor-pointer"
                    required
                  >
                    <option value="Onsite">Onsite (Office Geofenced)</option>
                    <option value="Work From Home">Work From Home (Remote)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Primary Contact Phone *</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={form.countryCode}
                      onChange={(e) => setForm({ ...form, countryCode: e.target.value })}
                      className="p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-800 focus:border-blue-600 focus:bg-white cursor-pointer min-w-[110px] max-w-[130px] shrink-0 text-sm"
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
                      required
                      maxLength={10}
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: sanitizePhone(e.target.value) })}
                      placeholder="9876543210"
                      className="flex-1 min-w-0 p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Designation Title *</label>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={form.designation}
                    onChange={(e) => setForm({ ...form, designation: sanitizeDesignation(e.target.value) })}
                    placeholder="e.g. Developer"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date of Birth *</label>
                  <input
                    type="date"
                    required
                    value={form.dob}
                    onChange={(e) => handleDobChange(e.target.value)}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date of Joining *</label>
                  <input
                    type="date"
                    required
                    value={form.joiningDate}
                    onChange={(e) => setForm({ ...form, joiningDate: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 cursor-pointer"
                  />
                </div>
              </div>

              {/* Salary Structure Defaults - Hidden for Interns */}
              {form.role !== 'Intern' && (
                <div className="pt-4 border-t border-slate-100 space-y-3 animate-in fade-in">
                  <span className="font-black text-slate-900 block">Initial Salary Structure (Monthly INR)</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block font-bold text-slate-600 mb-1">Basic Pay</label>
                      <input
                        type="number"
                        value={form.basicPay}
                        onChange={(e) => setForm({ ...form, basicPay: e.target.value })}
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold font-mono outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 mb-1">HRA</label>
                      <input
                        type="number"
                        value={form.hra}
                        onChange={(e) => setForm({ ...form, hra: e.target.value })}
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold font-mono outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 mb-1">PF Deduction</label>
                      <input
                        type="number"
                        value={form.pf}
                        onChange={(e) => setForm({ ...form, pf: e.target.value })}
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold font-mono outline-none"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 mb-1">Other Allowances</label>
                      <input
                        type="number"
                        value={form.otherAllowances}
                        onChange={(e) => setForm({ ...form, otherAllowances: e.target.value })}
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold font-mono outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-2.5 rounded-2xl text-white font-black shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-all hover:scale-102"
                  style={{ background: themeConfig.gradient }}
                >
                  {submitting ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
                  <span>Register Candidate</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
