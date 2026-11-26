import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { 
  Briefcase, MapPin, Clock, Search, Filter, 
  Upload, FileText, Image as ImageIcon, CheckCircle2, 
  AlertCircle, Loader2, X, ChevronRight, Sparkles, 
  Globe, Building2, User, Mail, Phone, ExternalLink,
  ShieldCheck, ArrowLeft, Send
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';

export default function Careers() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const { themeConfig } = useTheme();

  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDept, setSelectedDept] = useState('all');
  const [selectedType, setSelectedType] = useState('all');

  // Selected Job for View / Apply Modal
  const [activeJob, setActiveJob] = useState(null);
  const [isApplying, setIsApplying] = useState(false);

  // Application Form State
  const [form, setForm] = useState({
    candidateName: '',
    email: '',
    phone: '',
    experienceYears: '',
    currentCompany: '',
    portfolioUrl: '',
    coverNote: '',
    customResponses: {}
  });

  // Uploaded Files State
  const [resumeFile, setResumeFile] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [applicationSuccess, setApplicationSuccess] = useState(false);

  useEffect(() => {
    fetchPublicJobs();
  }, []);

  useEffect(() => {
    if (jobId && jobs.length > 0) {
      const match = jobs.find((j) => String(j.id) === String(jobId));
      if (match) {
        setActiveJob(match);
      }
    }
  }, [jobId, jobs]);

  const fetchPublicJobs = async () => {
    setLoading(true);
    try {
      const data = await api.get('/careers/public');
      setJobs(data.jobs || []);
    } catch (err) {
      console.error('Error loading careers:', err);
    } finally {
      setLoading(false);
    }
  };

  const departments = useMemo(() => {
    const set = new Set(jobs.map((j) => j.department).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    return jobs.filter((j) => {
      const matchSearch = 
        j.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        j.description?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        j.location?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchDept = selectedDept === 'all' || j.department === selectedDept;
      const matchType = selectedType === 'all' || j.type === selectedType;
      return matchSearch && matchDept && matchType;
    });
  }, [jobs, searchTerm, selectedDept, selectedType]);

  // Resume File Selection Handler
  const handleResumeChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const allowed = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    const ext = file.name.split('.').pop().toLowerCase();

    if (!allowed.includes(file.type) && !['pdf', 'doc', 'docx'].includes(ext)) {
      setFeedback({ type: 'error', text: 'Invalid file format. Please upload a PDF, DOC, or DOCX resume.' });
      e.target.value = '';
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Resume file size must be under 15MB.' });
      e.target.value = '';
      return;
    }

    setFeedback({ type: '', text: '' });
    setResumeFile(file);
  };

  // Photo File Selection Handler
  const handlePhotoChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    const ext = file.name.split('.').pop().toLowerCase();

    if (!allowed.includes(file.type) && !['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
      setFeedback({ type: 'error', text: 'Invalid photo format. Please upload a JPG, JPEG, PNG, or WEBP image.' });
      e.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Photo image size must be under 5MB.' });
      e.target.value = '';
      return;
    }

    setFeedback({ type: '', text: '' });
    setPhotoFile(file);

    const reader = new FileReader();
    reader.onload = () => setPhotoPreview(reader.result);
    reader.readAsDataURL(file);
  };

  const removeResume = () => {
    setResumeFile(null);
  };

  const removePhoto = () => {
    setPhotoFile(null);
    setPhotoPreview(null);
  };

  const openApplyModal = (job) => {
    setActiveJob(job);
    setIsApplying(true);
    setApplicationSuccess(false);
    setFeedback({ type: '', text: '' });
    setForm({
      candidateName: '',
      email: '',
      phone: '',
      experienceYears: '',
      currentCompany: '',
      portfolioUrl: '',
      coverNote: '',
      customResponses: {}
    });
    setResumeFile(null);
    setPhotoFile(null);
    setPhotoPreview(null);
  };

  const handleSubmitApplication = async (e) => {
    e.preventDefault();
    if (!form.candidateName.trim() || !form.email.trim()) {
      setFeedback({ type: 'error', text: 'Please fill in your full name and email address.' });
      return;
    }

    if (!resumeFile) {
      setFeedback({ type: 'error', text: 'Resume file is required. Please select a PDF, DOC, or DOCX file.' });
      return;
    }

    setSubmitting(true);
    setFeedback({ type: '', text: '' });

    try {
      const formData = new FormData();
      formData.append('candidateName', form.candidateName.trim());
      formData.append('email', form.email.trim());
      formData.append('phone', form.phone.trim());
      formData.append('experienceYears', form.experienceYears.trim());
      formData.append('currentCompany', form.currentCompany.trim());
      formData.append('portfolioUrl', form.portfolioUrl.trim());
      formData.append('coverNote', form.coverNote.trim());
      formData.append('customResponses', JSON.stringify(form.customResponses || {}));

      formData.append('resume', resumeFile);
      if (photoFile) {
        formData.append('photo', photoFile);
      }

      const res = await api.post(`/careers/apply/${activeJob.id}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      setApplicationSuccess(true);
      setFeedback({ 
        type: 'success', 
        text: res.message || 'Your application has been received successfully!' 
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to submit application.' });
    } finally {
      setSubmitting(false);
    }
  };

  // Structured Form Schema parser
  const customFields = useMemo(() => {
    if (!activeJob?.application_form_schema) return [];
    try {
      return typeof activeJob.application_form_schema === 'string'
        ? JSON.parse(activeJob.application_form_schema)
        : activeJob.application_form_schema;
    } catch {
      return [];
    }
  }, [activeJob]);

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 font-sans selection:bg-cyan-500 selection:text-slate-950 pb-20">
      
      {/* Hero Header */}
      <div className="relative overflow-hidden bg-slate-950 border-b border-slate-800/80 py-16 sm:py-24 px-4 sm:px-8">
        <div className="absolute -top-24 -left-24 w-96 h-96 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute -bottom-24 -right-24 w-96 h-96 bg-blue-600/15 rounded-full blur-3xl pointer-events-none"></div>

        <div className="max-w-6xl mx-auto relative z-10 space-y-6 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img src="/logo.webp" alt="Shm Technologies" className="h-10 w-10 rounded-2xl bg-white p-1 border border-slate-700 shadow-md" />
              <div>
                <span className="text-xs font-black text-cyan-400 uppercase tracking-widest block">Shm Technologies Careers</span>
                <span className="text-[11px] text-slate-400 font-mono">Building Tomorrow's Scalable Intelligence</span>
              </div>
            </div>

            <Link
              to="/auth"
              className="px-5 py-2.5 rounded-2xl bg-slate-800/90 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 transition-all shadow-xs inline-flex items-center gap-2"
            >
              <User size={14} className="text-cyan-400" />
              <span>Employee Portal Sign In</span>
            </Link>
          </div>

          <div className="max-w-3xl space-y-3 pt-4">
            <h1 className="text-3xl sm:text-5xl font-black text-white tracking-tight leading-tight">
              Work with World-Class Engineers & Innovators.
            </h1>
            <p className="text-slate-400 text-sm sm:text-base leading-relaxed font-medium">
              Join our engineering, AI research, and high-impact operations teams building next-generation enterprise architectures.
            </p>
          </div>

          {/* Search & Filter Bar */}
          <div className="pt-6 grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-3">
            <div className="sm:col-span-2 relative">
              <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search job title, role, or keywords..."
                className="w-full pl-11 pr-4 py-3.5 bg-slate-900/90 border border-slate-700/80 rounded-2xl text-xs sm:text-sm font-bold text-white outline-none focus:border-cyan-400 shadow-inner"
              />
            </div>

            <div>
              <select
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
                className="w-full p-3.5 bg-slate-900/90 border border-slate-700/80 rounded-2xl text-xs font-bold text-slate-300 outline-none cursor-pointer focus:border-cyan-400"
              >
                <option value="all">All Departments</option>
                {departments.filter(d => d !== 'all').map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>

            <div>
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="w-full p-3.5 bg-slate-900/90 border border-slate-700/80 rounded-2xl text-xs font-bold text-slate-300 outline-none cursor-pointer focus:border-cyan-400"
              >
                <option value="all">All Job Types</option>
                <option value="Full-Time">Full-Time</option>
                <option value="Part-Time">Part-Time</option>
                <option value="Contract">Contract</option>
                <option value="Internship">Internship</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-10">
        
        {loading ? (
          <div className="py-24 text-center space-y-3">
            <Loader2 size={32} className="animate-spin text-cyan-400 mx-auto" />
            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Loading available openings...</p>
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="py-24 text-center bg-slate-950/60 border border-slate-800 rounded-3xl p-8 max-w-xl mx-auto space-y-4 shadow-xl">
            <div className="w-14 h-14 rounded-3xl bg-slate-900 text-slate-400 mx-auto flex items-center justify-center border border-slate-800">
              <Briefcase size={26} />
            </div>
            <h3 className="text-lg font-black text-white">
              No job openings available at the moment.
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed font-medium">
              We regularly post new career opportunities in software development, AI, and operations. Please check back soon or connect with us on LinkedIn.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-2 text-xs text-slate-400 font-bold">
              <span>Showing {filteredJobs.length} Open Position{filteredJobs.length === 1 ? '' : 's'}</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredJobs.map((job) => (
                <div
                  key={job.id}
                  className="bg-slate-950 border border-slate-800 hover:border-cyan-500/50 rounded-3xl p-6 flex flex-col justify-between space-y-5 transition-all shadow-xl hover:shadow-cyan-500/5 hover:-translate-y-0.5 group"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-cyan-950/80 text-cyan-300 border border-cyan-800/60">
                        {job.department}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 font-bold bg-slate-900 px-2.5 py-0.5 rounded-full border border-slate-800">
                        {job.type}
                      </span>
                    </div>

                    <h3 className="text-lg font-black text-white group-hover:text-cyan-300 transition-colors leading-snug">
                      {job.title}
                    </h3>

                    <p className="text-xs text-slate-400 line-clamp-3 leading-relaxed font-medium">
                      {job.description}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-slate-800/80 space-y-4 text-xs">
                    <div className="flex items-center justify-between text-slate-400 font-medium">
                      <div className="flex items-center gap-1.5">
                        <MapPin size={13} className="text-slate-500" />
                        <span className="truncate max-w-[140px]">{job.location}</span>
                      </div>
                      <span className="font-mono font-bold text-slate-300">{job.experience}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => openApplyModal(job)}
                      className="w-full py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer hover:scale-101 active:scale-99"
                    >
                      <span>Apply Now</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* Job Application & Details Modal */}
      {/* ========================================================================= */}
      {isApplying && activeJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden my-8 max-h-[90vh] flex flex-col">
            
            {/* Modal Header */}
            <div className="p-6 bg-slate-950 border-b border-slate-800 flex items-start justify-between">
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-cyan-950 text-cyan-300 border border-cyan-800/60 inline-block mb-1">
                  {activeJob.department} • {activeJob.type}
                </span>
                <h2 className="text-xl font-black text-white">{activeJob.title}</h2>
                <div className="flex items-center gap-3 text-xs text-slate-400 mt-1">
                  <span>{activeJob.location}</span>
                  <span>•</span>
                  <span>Exp: {activeJob.experience}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsApplying(false)}
                className="p-2 rounded-2xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 text-xs">
              
              {applicationSuccess ? (
                <div className="py-12 text-center space-y-4 animate-in fade-in">
                  <div className="w-16 h-16 rounded-3xl bg-emerald-950 text-emerald-400 mx-auto flex items-center justify-center border border-emerald-800">
                    <CheckCircle2 size={36} />
                  </div>
                  <h3 className="text-2xl font-black text-white">Application Submitted!</h3>
                  <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                    Thank you for applying for the <strong>{activeJob.title}</strong> position at Shm Technologies. Our recruitment team has received your documents and will review your profile.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsApplying(false)}
                    className="px-6 py-2.5 bg-cyan-500 text-slate-950 font-black rounded-2xl text-xs cursor-pointer hover:bg-cyan-400"
                  >
                    Close Window
                  </button>
                </div>
              ) : (
                <>
                  {/* Job Overview */}
                  <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
                    <h4 className="font-black text-white uppercase text-[11px] tracking-wider">Position Overview</h4>
                    <p className="text-slate-300 leading-relaxed font-medium">{activeJob.description}</p>
                    
                    {activeJob.responsibilities && (
                      <div className="pt-2 border-t border-slate-800 space-y-1">
                        <span className="font-bold text-slate-400 block">Responsibilities:</span>
                        <p className="text-slate-300 whitespace-pre-line leading-relaxed">{activeJob.responsibilities}</p>
                      </div>
                    )}

                    {activeJob.eligibility && (
                      <div className="pt-2 border-t border-slate-800 space-y-1">
                        <span className="font-bold text-slate-400 block">Eligibility & Requirements:</span>
                        <p className="text-slate-300 whitespace-pre-line leading-relaxed">{activeJob.eligibility}</p>
                      </div>
                    )}
                  </div>

                  {feedback.text && (
                    <div className={`p-4 rounded-2xl text-xs font-bold flex items-start gap-2.5 animate-in fade-in ${
                      feedback.type === 'error' ? 'bg-rose-950/80 text-rose-300 border border-rose-800' : 'bg-emerald-950/80 text-emerald-300 border border-emerald-800'
                    }`}>
                      {feedback.type === 'error' ? <AlertCircle size={16} className="shrink-0 text-rose-400 mt-0.5" /> : <CheckCircle2 size={16} className="shrink-0 text-emerald-400 mt-0.5" />}
                      <span>{feedback.text}</span>
                    </div>
                  )}

                  {/* Application Form */}
                  <form onSubmit={handleSubmitApplication} className="space-y-4 pt-2">
                    <h4 className="font-black text-white uppercase text-[11px] tracking-wider flex items-center gap-1.5">
                      <Send size={13} className="text-cyan-400" />
                      <span>Candidate Submission Form</span>
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={form.candidateName}
                          onChange={(e) => setForm({ ...form, candidateName: e.target.value })}
                          placeholder="John Doe"
                          className="w-full bg-slate-950 border border-slate-700/90 rounded-2xl p-3 text-xs font-bold text-white outline-none focus:border-cyan-400"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1">
                          Email Address *
                        </label>
                        <input
                          type="email"
                          required
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                          placeholder="john@example.com"
                          className="w-full bg-slate-950 border border-slate-700/90 rounded-2xl p-3 text-xs font-bold text-white outline-none focus:border-cyan-400"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1">
                          Phone Number
                        </label>
                        <input
                          type="tel"
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                          placeholder="+91 98765 43210"
                          className="w-full bg-slate-950 border border-slate-700/90 rounded-2xl p-3 text-xs font-bold text-white outline-none focus:border-cyan-400 font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1">
                          Total Experience
                        </label>
                        <input
                          type="text"
                          value={form.experienceYears}
                          onChange={(e) => setForm({ ...form, experienceYears: e.target.value })}
                          placeholder="e.g. 3.5 Years"
                          className="w-full bg-slate-950 border border-slate-700/90 rounded-2xl p-3 text-xs font-bold text-white outline-none focus:border-cyan-400"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1">
                          Current / Recent Company
                        </label>
                        <input
                          type="text"
                          value={form.currentCompany}
                          onChange={(e) => setForm({ ...form, currentCompany: e.target.value })}
                          placeholder="e.g. Tech Solutions"
                          className="w-full bg-slate-950 border border-slate-700/90 rounded-2xl p-3 text-xs font-bold text-white outline-none focus:border-cyan-400"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1">
                        Portfolio / GitHub / LinkedIn URL
                      </label>
                      <input
                        type="url"
                        value={form.portfolioUrl}
                        onChange={(e) => setForm({ ...form, portfolioUrl: e.target.value })}
                        placeholder="https://github.com/your-username"
                        className="w-full bg-slate-950 border border-slate-700/90 rounded-2xl p-3 text-xs font-bold text-white outline-none focus:border-cyan-400 font-mono"
                      />
                    </div>

                    {/* ============================================================= */}
                    {/* DOCUMENT UPLOADS: RESUME & PHOTO */}
                    {/* ============================================================= */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                      
                      {/* Resume Upload (Required) */}
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                          Resume Document * (PDF, DOC, DOCX)
                        </label>
                        <div className="p-4 rounded-2xl bg-slate-950 border border-dashed border-slate-700 hover:border-cyan-400 transition-colors">
                          {resumeFile ? (
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 overflow-hidden">
                                <FileText size={20} className="text-cyan-400 shrink-0" />
                                <div>
                                  <span className="font-black text-white block truncate text-xs">{resumeFile.name}</span>
                                  <span className="text-[10px] text-slate-500 font-mono">
                                    {(resumeFile.size / 1024).toFixed(1)} KB
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={removeResume}
                                className="p-1.5 rounded-xl bg-rose-950/80 text-rose-400 hover:bg-rose-900 cursor-pointer"
                                title="Remove Resume"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <label className="flex flex-col items-center justify-center gap-1.5 cursor-pointer text-center py-2">
                              <Upload size={20} className="text-slate-400" />
                              <span className="text-xs font-black text-cyan-400">Click to Upload Resume</span>
                              <span className="text-[10px] text-slate-500">PDF, DOC, DOCX (Max 15MB)</span>
                              <input
                                type="file"
                                accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                                onChange={handleResumeChange}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>

                      {/* Photo Upload (JPG, PNG) */}
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                          Candidate Photo (JPG, PNG)
                        </label>
                        <div className="p-4 rounded-2xl bg-slate-950 border border-dashed border-slate-700 hover:border-cyan-400 transition-colors">
                          {photoFile ? (
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 overflow-hidden">
                                {photoPreview ? (
                                  <img src={photoPreview} alt="" className="w-9 h-9 rounded-xl object-cover border border-slate-700 shrink-0" />
                                ) : (
                                  <ImageIcon size={20} className="text-cyan-400 shrink-0" />
                                )}
                                <div>
                                  <span className="font-black text-white block truncate text-xs">{photoFile.name}</span>
                                  <span className="text-[10px] text-slate-500 font-mono">
                                    {(photoFile.size / 1024).toFixed(1)} KB
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={removePhoto}
                                className="p-1.5 rounded-xl bg-rose-950/80 text-rose-400 hover:bg-rose-900 cursor-pointer"
                                title="Remove Photo"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <label className="flex flex-col items-center justify-center gap-1.5 cursor-pointer text-center py-2">
                              <Upload size={20} className="text-slate-400" />
                              <span className="text-xs font-black text-cyan-400">Click to Upload Photo</span>
                              <span className="text-[10px] text-slate-500">JPG, PNG (Max 5MB)</span>
                              <input
                                type="file"
                                accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                                onChange={handlePhotoChange}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>

                    </div>

                    {/* Custom Screening Questions if configured */}
                    {customFields.length > 0 && (
                      <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3 pt-3">
                        <span className="text-[10px] font-black uppercase tracking-wider text-cyan-400 block">
                          Role Screening Questions
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {customFields.map((field) => (
                            <div key={field.id}>
                              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                                {field.label} {field.required && '*'}
                              </label>
                              {field.type === 'select' ? (
                                <select
                                  required={field.required}
                                  value={form.customResponses[field.id] || ''}
                                  onChange={(e) => setForm({
                                    ...form,
                                    customResponses: { ...form.customResponses, [field.id]: e.target.value }
                                  })}
                                  className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none"
                                >
                                  <option value="">Select option</option>
                                  {(field.options || []).map((opt) => (
                                    <option key={opt} value={opt}>{opt}</option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type={field.type || 'text'}
                                  required={field.required}
                                  value={form.customResponses[field.id] || ''}
                                  onChange={(e) => setForm({
                                    ...form,
                                    customResponses: { ...form.customResponses, [field.id]: e.target.value }
                                  })}
                                  placeholder={`Enter ${field.label.toLowerCase()}...`}
                                  className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-white outline-none"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1">
                        Cover Note / Message to Hiring Team
                      </label>
                      <textarea
                        rows={3}
                        value={form.coverNote}
                        onChange={(e) => setForm({ ...form, coverNote: e.target.value })}
                        placeholder="Briefly introduce yourself and why you are interested in this position..."
                        className="w-full bg-slate-950 border border-slate-700/90 rounded-2xl p-3 text-xs font-medium text-white outline-none focus:border-cyan-400 resize-none leading-relaxed"
                      />
                    </div>

                    <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => setIsApplying(false)}
                        className="px-5 py-2.5 rounded-2xl border border-slate-700 text-slate-300 hover:bg-slate-800 font-bold text-xs cursor-pointer"
                      >
                        Cancel
                      </button>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-7 py-2.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-black text-xs flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-50 transition-all hover:scale-102"
                      >
                        {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                        <span>{submitting ? 'Submitting Application...' : 'Submit Application'}</span>
                      </button>
                    </div>
                  </form>
                </>
              )}

            </div>
          </div>
        </div>
      )}

    </div>
  );
}
