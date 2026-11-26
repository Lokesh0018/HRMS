import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  FolderPlus, Upload, Plus, Trash2, CheckCircle, 
  AlertTriangle, Loader2, Mail, Sparkles, Copy, Check, User, FileText, 
  ExternalLink, Eye, Users, Clock, Paperclip, CheckCircle2
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';

export default function OnboardEmployee() {
  const { themeConfig } = useTheme();
  const [searchParams] = useSearchParams();
  
  // 2 Tabs: 'pending' (Onboard Candidate) | 'onboarded' (Onboarded Candidates List)
  const [activeTab, setActiveTab] = useState('pending');

  const [allEmployees, setAllEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [onboardResult, setOnboardResult] = useState(null);
  const [copiedPass, setCopiedPass] = useState(false);

  // Multi-document slots with required and optional sequence
  const [docSlots, setDocSlots] = useState([
    { id: 1, name: 'Signed Offer Letter', file: null, optional: false },
    { id: 2, name: 'Aadhaar Card / Driving License', file: null, optional: false },
    { id: 3, name: 'PAN Card', file: null, optional: false },
    { id: 4, name: '10th Certificate', file: null, optional: false },
    { id: 5, name: 'Inter / Diploma (Optional)', file: null, optional: true },
    { id: 6, name: 'Provisional (Optional)', file: null, optional: true },
    { id: 7, name: 'Original Degree (Optional)', file: null, optional: true },
    { id: 8, name: 'Bank Passbook', file: null, optional: false }
  ]);

  useEffect(() => {
    fetchEmployees();
  }, []);

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      const data = await api.get('/employees?tab=active');
      const list = (data.employees || []).filter(e => e.role === 'Staff' || e.role === 'Intern' || e.role === 'Accountant');
      setAllEmployees(list);

      // Filter only pending candidates for the onboard dropdown
      const pendingList = list.filter(e => e.status === 'Pending' || e.status === 'Registered');
      const targetEmpId = searchParams.get('empId');
      
      if (targetEmpId && list.some(e => e.id === targetEmpId)) {
        setSelectedUserId(targetEmpId);
        setActiveTab('pending');
      } else if (pendingList.length > 0) {
        setSelectedUserId(pendingList[0].id);
      } else {
        setSelectedUserId('');
      }
    } catch (err) {
      console.error('Error fetching employees:', err);
    } finally {
      setLoading(false);
    }
  };

  const pendingEmployees = allEmployees.filter(e => e.status === 'Pending' || e.status === 'Registered');
  const onboardedEmployees = allEmployees.filter(e => (e.status === 'Active' || e.status === 'Onboarded') && e.status !== 'Terminated');

  const handleAddSlot = () => {
    setDocSlots([
      ...docSlots,
      { id: Date.now(), name: '', file: null }
    ]);
  };

  const handleRemoveSlot = (id) => {
    setDocSlots(docSlots.filter(s => s.id !== id));
  };

  const handleNameChange = (id, newName) => {
    setDocSlots(docSlots.map(s => s.id === id ? { ...s, name: newName } : s));
  };

  const handleFileChange = (id, file) => {
    setDocSlots(docSlots.map(s => s.id === id ? { ...s, file } : s));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedUserId) {
      setFeedback({ type: 'error', text: 'Please select a pending candidate to onboard.' });
      return;
    }

    const missingMandatory = docSlots.filter(s => !s.optional && !s.file);
    if (missingMandatory.length > 0) {
      const missingNames = missingMandatory.map(s => s.name || 'Unnamed Document').join(', ');
      setFeedback({ type: 'error', text: `Missing mandatory documents: ${missingNames}` });
      return;
    }

    const validSlots = docSlots.filter(s => s.file);
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    setOnboardResult(null);

    try {
      const formData = new FormData();
      const docNames = [];
      validSlots.forEach(s => {
        formData.append('documents', s.file);
        docNames.push(s.name.trim() || s.file.name);
      });
      formData.append('docNames', JSON.stringify(docNames));

      const res = await api.upload(`/employees/onboard/${selectedUserId}`, formData);
      setOnboardResult(res);
      setFeedback({ 
        type: 'success', 
        text: res.message || 'Onboarding completed & SMTP login credentials dispatched!' 
      });
      fetchEmployees();
    } catch (err) {
      setFeedback({ 
        type: 'error', 
        text: err.message || 'Failed to complete onboarding.' 
      });
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCandidateObj = pendingEmployees.find(e => e.id === selectedUserId);

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-6xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-cyan-400/15 via-blue-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <FolderPlus size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Multi-Document Verification & Credentials
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Onboard Candidates & Documents
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Attach multi-document verification packages for pending candidates and review active onboarded personnel.
          </p>
        </div>

        {/* 2 Tabs: Onboard Pending vs Onboarded Candidates */}
        <div className="flex bg-white/90 p-1.5 rounded-2xl border border-slate-200 shadow-xs relative z-10">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'pending' 
                ? 'bg-slate-950 text-cyan-300 shadow-sm' 
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <Clock size={14} />
            <span>Onboard Pending ({pendingEmployees.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('onboarded')}
            className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'onboarded' 
                ? 'bg-slate-950 text-cyan-300 shadow-sm' 
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <CheckCircle2 size={14} className={activeTab === 'onboarded' ? 'text-emerald-400' : undefined} />
            <span>Onboarded Candidates ({onboardedEmployees.length})</span>
          </button>
        </div>
      </div>

      {/* Feedback Alert */}
      {feedback.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${
          feedback.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
        }`}>
          {feedback.type === 'error' ? <AlertTriangle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Onboarding Credentials Card */}
      {onboardResult && (
        <div 
          className="p-6 sm:p-8 text-white rounded-3xl shadow-2xl space-y-4 animate-in fade-in duration-300 border border-slate-800 bg-slate-950 relative overflow-hidden"
        >
          <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none"></div>

          <div className="flex items-center justify-between relative z-10">
            <div className="flex items-center gap-2 text-cyan-300 font-black text-xs uppercase tracking-widest">
              <Sparkles size={16} />
              <span>Official Onboarding Credentials Dispatched via SMTP</span>
            </div>
            <button onClick={() => setOnboardResult(null)} className="text-white/70 hover:text-white text-base font-bold cursor-pointer">
              &times;
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 bg-slate-900/90 p-4 rounded-2xl text-xs border border-slate-800 relative z-10">
            <div>
              <span className="text-slate-400 block text-[11px] font-bold">Employee ID</span>
              <strong className="text-cyan-300 font-mono text-base font-black">{onboardResult.employeeId}</strong>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px] font-bold">Login Username</span>
              <strong className="text-white font-mono text-base font-black">{onboardResult.username}</strong>
            </div>
            <div className="sm:col-span-2 flex items-center justify-between bg-black/60 px-4 py-2.5 rounded-2xl border border-slate-700">
              <div>
                <span className="text-slate-400 block text-[10px] font-black uppercase">Generated Temporary Password</span>
                <strong className="text-amber-300 font-mono text-sm tracking-wider font-black">{onboardResult.tempPassword}</strong>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(onboardResult.tempPassword);
                  setCopiedPass(true);
                  setTimeout(() => setCopiedPass(false), 2500);
                }}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-[11px] rounded-xl font-bold flex items-center gap-1 cursor-pointer transition-colors"
              >
                {copiedPass ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                <span>{copiedPass ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-1 relative z-10 font-medium">
            <Mail size={13} className="text-cyan-300" />
            <span>An onboarding email with temporary password & portal login link was sent to the employee's registered mailbox.</span>
          </p>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: ONBOARD PENDING CANDIDATES */}
      {/* ========================================================================= */}
      {activeTab === 'pending' && (
        <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
          {pendingEmployees.length === 0 ? (
            <div className="py-16 text-center text-slate-400 font-bold text-xs space-y-2">
              <CheckCircle2 size={36} className="text-emerald-500 mx-auto" />
              <p className="text-base font-black text-slate-900">All Added Candidates Are Already Onboarded!</p>
              <p className="text-slate-400 text-xs font-medium">To add new candidates, navigate to the Add Employee page in the sidebar.</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6 text-xs">
              
              {/* Dropdown Showing ONLY Not Onboarded Candidates */}
              <div>
                <label className="block font-bold text-slate-700 mb-1.5 text-xs">
                  Select Pending Candidate to Onboard * (Only Non-Onboarded Candidates)
                </label>
                <select
                  required
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full p-3.5 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-bold text-slate-900 cursor-pointer shadow-2xs"
                >
                  <option value="">-- Select Pending Candidate --</option>
                  {pendingEmployees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.full_name} ({emp.email} • {emp.role} • Status: Pending)
                    </option>
                  ))}
                </select>

                {selectedCandidateObj && (
                  <div className="mt-3 p-4 bg-sky-50/80 border border-sky-200 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-[11px] text-sky-950 font-semibold shadow-2xs">
                    <span>Selected: <strong className="text-slate-950 font-black">{selectedCandidateObj.full_name}</strong></span>
                    <span>Role: <strong className="text-blue-700 font-black">{selectedCandidateObj.role}</strong></span>
                    <span>Email: <strong className="text-slate-800">{selectedCandidateObj.email}</strong></span>
                    <span className="px-2.5 py-0.5 bg-amber-100 text-amber-900 rounded-full font-black">Pending Onboarding</span>
                  </div>
                )}
              </div>

              {/* Dynamic Multi-Document Slots */}
              <div className="space-y-4 pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-slate-950">Custom Document Verification Package</h3>
                    <p className="text-[11px] text-slate-500 font-medium">Upload certificates, ID proofs, and offer letters with custom titles.</p>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddSlot}
                    className="px-4 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-black text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                  >
                    <Plus size={14} style={{ color: themeConfig.primary }} />
                    <span>Add Custom Doc Slot</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {docSlots.map((slot) => (
                    <div key={slot.id} className="p-4 bg-white/80 border border-slate-200/80 rounded-2xl space-y-2 hover:border-slate-300 transition-all shadow-2xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex-1 relative">
                          <input
                            type="text"
                            value={slot.name}
                            onChange={(e) => handleNameChange(slot.id, e.target.value)}
                            placeholder="Document Name / Title"
                            className="w-full p-2 pr-6 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 outline-none text-xs"
                          />
                          {!slot.optional && (
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-rose-500 font-black text-sm">*</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveSlot(slot.id)}
                          className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="file"
                          onChange={(e) => handleFileChange(slot.id, e.target.files[0])}
                          className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs cursor-pointer font-medium"
                        />
                      </div>
                      {slot.optional && (
                        <span className="text-[10px] text-slate-400 font-bold block">(Optional for Interns / Freshers)</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-end">
                <button
                  type="submit"
                  disabled={submitting || !selectedUserId}
                  className="px-8 py-3.5 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-lg cursor-pointer disabled:opacity-50 transition-all hover:scale-102 active:scale-98"
                  style={{ background: themeConfig.gradient }}
                >
                  {submitting ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                  <span>Complete Onboarding & Dispatch Credentials</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: ONBOARDED CANDIDATES LIST */}
      {/* ========================================================================= */}
      {activeTab === 'onboarded' && (
        <div className="vibrant-glass-card p-6 sm:p-8 space-y-4">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-black text-slate-950">Active Onboarded Personnel</h2>
              <p className="text-xs text-slate-500 font-medium">Review candidates who have completed multi-document verification and received login credentials.</p>
            </div>
            <span className="font-mono text-xs font-black text-slate-400">{onboardedEmployees.length} Onboarded</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/60 border-b border-slate-200 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                  <th className="py-4 px-5 rounded-l-xl">Employee Details</th>
                  <th className="py-4 px-5">Role & Title</th>
                  <th className="py-4 px-5">Employee ID</th>
                  <th className="py-4 px-5">Email Address</th>
                  <th className="py-4 px-5 rounded-r-xl">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {onboardedEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-white/60 transition-colors">
                    <td className="py-4 px-5 font-black text-slate-950">
                      {emp.full_name}
                    </td>
                    <td className="py-4 px-5">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                        emp.role === 'Staff' ? 'bg-blue-100 text-blue-800 border border-blue-200' : emp.role === 'Accountant' ? 'bg-purple-100 text-purple-800 border border-purple-200' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      }`}>
                        {emp.role}
                      </span>
                    </td>
                    <td className="py-4 px-5 font-mono font-bold text-slate-800">
                      {emp.employee_id}
                    </td>
                    <td className="py-4 px-5 text-slate-600 font-semibold">
                      {emp.email}
                    </td>
                    <td className="py-4 px-5">
                      <span className="px-3 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1 shadow-2xs">
                        <CheckCircle2 size={12} />
                        <span>Active & Onboarded</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  );
}
