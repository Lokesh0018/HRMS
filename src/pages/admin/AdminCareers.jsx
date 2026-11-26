import React, { useState, useEffect, useMemo } from 'react';
import { 
  Briefcase, MapPin, Plus, Trash2, X, Check, Edit2, Clock, 
  Globe, LayoutList, ChevronRight, AlertCircle, Loader2, CheckCircle, 
  Save, Users, FileText, ChevronDown, ExternalLink, Settings2, Sliders, MessageSquare,
  CheckCircle2, Sparkles, Image as ImageIcon, Eye, Download, Search, Filter,
  ArrowUp, ArrowDown, Move, ToggleLeft, ToggleRight, Calendar, DollarSign,
  UserCheck, ShieldCheck, Layers, HelpCircle
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { ProtectedImage, viewProtectedFile, downloadProtectedFile } from '../../utils/fileClient';

export default function AdminCareers() {
  const { themeConfig } = useTheme();
  
  // Views: 'postings' (Job Openings) | 'applications' (Candidate Applications) | 'form-config' (Per-Job Form Builder)
  const [activeView, setActiveView] = useState('postings');
  
  const [jobs, setJobs] = useState([]);
  const [nestedApplications, setNestedApplications] = useState([]);
  const [allApplications, setAllApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  
  // Job Form Modal / Panel State
  const [showJobModal, setShowJobModal] = useState(false);
  const [editingJobId, setEditingJobId] = useState(null);
  
  const initialJobForm = {
    title: '',
    department: 'Engineering',
    location: 'Bangalore, India',
    workMode: 'Hybrid',
    experience: '2-4 Years',
    salaryRange: '',
    type: 'Full-Time',
    openingsCount: 1,
    applicationDeadline: '',
    status: 'Active',
    description: '',
    responsibilities: '',
    skillsRequired: '',
    eligibility: ''
  };
  const [jobFormData, setJobFormData] = useState(initialJobForm);

  // Per-Job Form Builder State
  const [selectedJobForConfig, setSelectedJobForConfig] = useState(null);
  const [configuredFields, setConfiguredFields] = useState([]);
  const [editingFieldIdx, setEditingFieldIdx] = useState(null);

  // New Field Creator State
  const [newField, setNewField] = useState({
    label: '',
    type: 'text',
    required: false,
    options: '',
    allowedFormats: 'pdf, doc, docx',
    maxSizeMB: 15
  });

  // Candidate Applications Filters & State
  const [expandedJobId, setExpandedJobId] = useState(null);
  const [appSearch, setAppSearch] = useState('');
  const [selectedJobFilter, setSelectedJobFilter] = useState('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('all');
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState(null);

  const [actionLoading, setActionLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const FIELD_TYPE_OPTIONS = [
    { value: 'text', label: 'Short Text', group: 'Text Inputs' },
    { value: 'textarea', label: 'Long Text / Textarea', group: 'Text Inputs' },
    { value: 'email', label: 'Email Address', group: 'Text Inputs' },
    { value: 'phone', label: 'Phone Number', group: 'Text Inputs' },
    { value: 'number', label: 'Number / Numeric', group: 'Text Inputs' },
    { value: 'url', label: 'Web URL / Link', group: 'Text Inputs' },
    { value: 'select', label: 'Dropdown / Select', group: 'Selection' },
    { value: 'radio', label: 'Radio Buttons', group: 'Selection' },
    { value: 'checkbox', label: 'Checkbox', group: 'Selection' },
    { value: 'date', label: 'Date Picker', group: 'Date' },
    { value: 'file', label: 'Resume / CV Document Upload', group: 'File Uploads' },
    { value: 'image', label: 'Candidate Photo / Image Upload', group: 'File Uploads' },
    { value: 'document', label: 'General Document / File Upload', group: 'File Uploads' }
  ];

  useEffect(() => {
    fetchJobs();
    fetchApplications();
  }, []);

  const fetchJobs = async () => {
    setLoading(true);
    try {
      const data = await api.get('/careers');
      setJobs(data.jobs || []);
    } catch (err) {
      console.error('Error fetching jobs:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchApplications = async () => {
    try {
      const data = await api.get('/careers/applications');
      setNestedApplications(data.jobs || []);
      setAllApplications(data.allApplications || []);
    } catch (err) {
      console.error('Error fetching applications:', err);
    }
  };

  const showMsg = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  // -------------------------------------------------------------
  // Job Postings CRUD
  // -------------------------------------------------------------
  const resetJobForm = () => {
    setJobFormData(initialJobForm);
    setEditingJobId(null);
    setShowJobModal(false);
  };

  const handleOpenCreateJob = () => {
    setJobFormData(initialJobForm);
    setEditingJobId(null);
    setShowJobModal(true);
  };

  const handleOpenEditJob = (job) => {
    setJobFormData({
      title: job.title || '',
      department: job.department || 'Engineering',
      location: job.location || 'Bangalore, India',
      workMode: job.work_mode || 'Hybrid',
      experience: job.experience || '',
      salaryRange: job.salary_range || '',
      type: job.type || 'Full-Time',
      openingsCount: job.openings_count || 1,
      applicationDeadline: job.application_deadline ? new Date(job.application_deadline).toISOString().slice(0, 10) : '',
      status: job.status || 'Active',
      description: job.description || '',
      responsibilities: job.responsibilities || '',
      skillsRequired: job.skills_required || '',
      eligibility: job.eligibility || ''
    });
    setEditingJobId(job.id);
    setShowJobModal(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveJob = async (e) => {
    e.preventDefault();
    if (!jobFormData.title.trim() || !jobFormData.description.trim()) {
      showMsg('error', 'Job Title and Job Description are required.');
      return;
    }

    setActionLoading(true);
    try {
      if (editingJobId) {
        await api.put(`/careers/${editingJobId}`, jobFormData);
        showMsg('success', 'Job posting updated successfully!');
      } else {
        await api.post('/careers', jobFormData);
        showMsg('success', 'New job opening created successfully!');
      }
      resetJobForm();
      fetchJobs();
      fetchApplications();
    } catch (err) {
      showMsg('error', err.message || 'Failed to save job posting');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleJobStatus = async (job) => {
    const nextStatus = job.status === 'Active' ? 'Closed' : 'Active';
    try {
      await api.put(`/careers/${job.id}/status`, { status: nextStatus });
      showMsg('success', `Job status updated to ${nextStatus}!`);
      fetchJobs();
    } catch (err) {
      showMsg('error', err.message || 'Failed to update job status');
    }
  };

  const handleDeleteJob = async (id, title) => {
    if (!window.confirm(`Are you sure you want to delete the job opening "${title}"? All associated applications will also be removed.`)) return;
    try {
      await api.delete(`/careers/${id}`);
      showMsg('success', 'Job opening deleted successfully.');
      fetchJobs();
      fetchApplications();
    } catch (err) {
      showMsg('error', err.message || 'Failed to delete job');
    }
  };

  // -------------------------------------------------------------
  // Per-Job Application Form Builder Logic
  // -------------------------------------------------------------
  const handleOpenFormBuilder = (job) => {
    setSelectedJobForConfig(job);
    let schema = [];
    try {
      schema = typeof job.application_form_schema === 'string'
        ? JSON.parse(job.application_form_schema)
        : (job.application_form_schema || []);
    } catch {
      schema = [];
    }

    if (!Array.isArray(schema) || schema.length === 0) {
      // Default standard starting fields if none configured yet
      schema = [
        { id: 'full_name', label: 'Full Name', type: 'text', required: true },
        { id: 'email', label: 'Email Address', type: 'email', required: true },
        { id: 'phone', label: 'Phone Number', type: 'phone', required: true },
        { id: 'resume', label: 'Resume / CV', type: 'file', allowedFormats: ['pdf', 'doc', 'docx'], maxSizeMB: 15, required: true },
        { id: 'photo', label: 'Candidate Photo', type: 'image', allowedFormats: ['jpg', 'jpeg', 'png', 'webp'], maxSizeMB: 5, required: false }
      ];
    }

    setConfiguredFields(schema);
    setEditingFieldIdx(null);
    setNewField({
      label: '',
      type: 'text',
      required: false,
      options: '',
      allowedFormats: 'pdf, doc, docx',
      maxSizeMB: 15
    });
    setActiveView('form-config');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddFieldToSchema = () => {
    if (!newField.label.trim()) {
      showMsg('error', 'Please enter a Field Label.');
      return;
    }

    const fieldId = newField.label.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + Date.now().toString().slice(-4);
    const fieldObj = {
      id: fieldId,
      label: newField.label.trim(),
      type: newField.type,
      required: newField.required
    };

    if (['select', 'radio', 'checkbox'].includes(newField.type)) {
      fieldObj.options = newField.options
        ? newField.options.split(',').map(o => o.trim()).filter(Boolean)
        : ['Option 1', 'Option 2'];
    }

    if (['file', 'image', 'document'].includes(newField.type)) {
      fieldObj.allowedFormats = newField.allowedFormats
        ? newField.allowedFormats.split(',').map(f => f.trim().toLowerCase().replace(/^\./, '')).filter(Boolean)
        : (newField.type === 'image' ? ['jpg', 'jpeg', 'png', 'webp'] : ['pdf', 'doc', 'docx']);
      fieldObj.maxSizeMB = parseInt(newField.maxSizeMB) || 15;
    }

    setConfiguredFields([...configuredFields, fieldObj]);
    setNewField({
      label: '',
      type: 'text',
      required: false,
      options: '',
      allowedFormats: 'pdf, doc, docx',
      maxSizeMB: 15
    });
    showMsg('success', `Field "${fieldObj.label}" added.`);
  };

  const handleRemoveField = (index) => {
    const field = configuredFields[index];
    setConfiguredFields(configuredFields.filter((_, i) => i !== index));
    showMsg('info', `Removed field "${field.label}".`);
  };

  const handleMoveField = (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= configuredFields.length) return;
    const reordered = [...configuredFields];
    const temp = reordered[index];
    reordered[index] = reordered[targetIdx];
    reordered[targetIdx] = temp;
    setConfiguredFields(reordered);
  };

  const handleToggleFieldRequired = (index) => {
    const updated = [...configuredFields];
    updated[index].required = !updated[index].required;
    setConfiguredFields(updated);
  };

  const handleSaveFormConfig = async () => {
    if (!selectedJobForConfig) return;
    setActionLoading(true);
    try {
      await api.put(`/careers/${selectedJobForConfig.id}/form-config`, {
        formSchema: configuredFields
      });
      showMsg('success', `Application form configuration saved for ${selectedJobForConfig.title}!`);
      setActiveView('postings');
      fetchJobs();
    } catch (err) {
      showMsg('error', err.message || 'Failed to save form configuration');
    } finally {
      setActionLoading(false);
    }
  };

  // -------------------------------------------------------------
  // Candidate Application Status Management
  // -------------------------------------------------------------
  const handleUpdateApplicantStatus = async (appId, newStatus, feedback = '') => {
    try {
      await api.put(`/careers/applications/${appId}/status`, { status: newStatus, hrFeedback: feedback });
      showMsg('success', `Candidate status updated to ${newStatus}!`);
      fetchApplications();
    } catch (err) {
      showMsg('error', err.message || 'Failed to update applicant status');
    }
  };

  const filteredApplications = useMemo(() => {
    return allApplications.filter((app) => {
      const matchSearch = 
        app.candidate_name?.toLowerCase().includes(appSearch.toLowerCase()) ||
        app.email?.toLowerCase().includes(appSearch.toLowerCase()) ||
        app.job_title?.toLowerCase().includes(appSearch.toLowerCase());
      const matchJob = selectedJobFilter === 'all' || String(app.job_id) === String(selectedJobFilter);
      const matchStatus = selectedStatusFilter === 'all' || app.status === selectedStatusFilter;
      return matchSearch && matchJob && matchStatus;
    });
  }, [allApplications, appSearch, selectedJobFilter, selectedStatusFilter]);

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-7xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-blue-400/15 via-cyan-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Briefcase size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              HRMS Job & Application Manager
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Job Openings & Application Form Configuration
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Create job postings, configure tailored application forms per job, and review candidate submissions.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreateJob}
          className="px-6 py-3.5 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-lg transition-all cursor-pointer hover:scale-102 active:scale-98 relative z-10"
          style={{ background: themeConfig.gradient }}
        >
          <Plus size={16} />
          <span>+ Create Job Posting</span>
        </button>
      </div>

      {message.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${
          message.type === 'error' ? 'bg-rose-50 text-rose-800 border border-rose-200' : 
          message.type === 'info' ? 'bg-sky-50 text-sky-800 border border-sky-200' :
          'bg-emerald-50 text-emerald-800 border border-emerald-200'
        }`}>
          {message.type === 'error' ? <AlertCircle size={18} className="shrink-0 text-rose-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Navigation View Tabs */}
      <div className="flex bg-white/90 p-1.5 rounded-2xl border border-slate-200 shadow-xs w-fit">
        <button
          type="button"
          onClick={() => setActiveView('postings')}
          className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeView === 'postings' ? 'bg-slate-950 text-cyan-300 shadow-sm' : 'text-slate-600 hover:text-slate-950'
          }`}
        >
          <Briefcase size={15} />
          <span>Job Openings ({jobs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveView('applications')}
          className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeView === 'applications' ? 'bg-slate-950 text-cyan-300 shadow-sm' : 'text-slate-600 hover:text-slate-950'
          }`}
        >
          <Users size={15} />
          <span>Job Applications ({allApplications.length})</span>
        </button>

        {selectedJobForConfig && (
          <button
            type="button"
            onClick={() => setActiveView('form-config')}
            className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
              activeView === 'form-config' ? 'bg-slate-950 text-cyan-300 shadow-sm' : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <Sliders size={15} />
            <span>Form Builder: {selectedJobForConfig.title}</span>
          </button>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 1. JOB POSTINGS LISTING (VIEW: 'postings') */}
      {/* ========================================================================= */}
      {activeView === 'postings' && (
        <div className="space-y-6">
          
          {loading ? (
            <div className="py-20 text-center space-y-3 vibrant-glass-card">
              <Loader2 size={28} className="animate-spin text-cyan-600 mx-auto" />
              <p className="text-xs font-bold text-slate-400">Loading job postings...</p>
            </div>
          ) : jobs.length === 0 ? (
            <div className="py-20 text-center text-slate-400 font-bold vibrant-glass-card space-y-2">
              <Briefcase size={32} className="mx-auto text-slate-300 mb-2" />
              <h3 className="text-slate-800 text-sm font-black">No job postings available.</h3>
              <p className="text-xs text-slate-400 font-medium">Click "+ Create Job Posting" to add a new role.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {jobs.map((job) => (
                <div key={job.id} className="vibrant-glass-card p-6 flex flex-col justify-between space-y-4 hover:shadow-md transition-all">
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-sky-50 text-sky-800 border border-sky-200">
                        {job.department}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleToggleJobStatus(job)}
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors ${
                          job.status === 'Active' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200 hover:bg-emerald-200' :
                          job.status === 'Draft' ? 'bg-amber-100 text-amber-800 border border-amber-200 hover:bg-amber-200' :
                          'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                        title="Click to toggle status"
                      >
                        {job.status}
                      </button>
                    </div>

                    <h3 className="text-base font-black text-slate-950 leading-snug">{job.title}</h3>
                    <p className="text-xs text-slate-500 mt-2 line-clamp-3 leading-relaxed font-medium">{job.description}</p>
                  </div>

                  <div className="pt-4 border-t border-slate-100 space-y-3 text-xs">
                    <div className="flex items-center justify-between text-slate-500 font-medium">
                      <div className="flex items-center gap-1.5">
                        <MapPin size={13} className="text-slate-400" />
                        <span className="truncate max-w-[130px]">{job.location} ({job.work_mode || 'Hybrid'})</span>
                      </div>
                      <span className="font-semibold">{job.experience}</span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <span className="text-[11px] font-black text-slate-500 font-mono">
                        {job.applicants_count || 0} {job.applicants_count === 1 ? 'Applicant' : 'Applicants'}
                      </span>
                      
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenFormBuilder(job)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-cyan-300 text-[11px] font-black flex items-center gap-1 shadow-2xs cursor-pointer transition-colors"
                          title="Configure Application Form for this Job"
                        >
                          <Sliders size={12} />
                          <span>Form Builder</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenEditJob(job)}
                          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer shadow-2xs"
                          title="Edit Job"
                        >
                          <Edit2 size={13} />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteJob(job.id, job.title)}
                          className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete Job"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. APPLICATION FORM CONFIGURATION (VIEW: 'form-config') */}
      {/* ========================================================================= */}
      {activeView === 'form-config' && selectedJobForConfig && (
        <div className="vibrant-glass-card p-6 sm:p-8 space-y-6 animate-in fade-in duration-300">
          
          {/* Header Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-cyan-800 bg-cyan-50 px-3 py-1 rounded-full border border-cyan-200">
                  Per-Job Schema Configuration
                </span>
                <span className="text-xs text-slate-400 font-mono">Job ID #{selectedJobForConfig.id}</span>
              </div>
              <h2 className="text-xl font-black text-slate-950">
                Application Form Configuration
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 font-bold">
                Job: <span style={{ color: themeConfig.primary }}>{selectedJobForConfig.title}</span> ({selectedJobForConfig.department})
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setActiveView('postings')}
                className="px-4 py-2.5 rounded-2xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-bold text-xs cursor-pointer"
              >
                Back to Jobs
              </button>

              <button
                type="button"
                onClick={handleSaveFormConfig}
                disabled={actionLoading}
                className="px-6 py-2.5 rounded-2xl text-white font-black text-xs shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50 transition-all hover:scale-102"
                style={{ background: themeConfig.gradient }}
              >
                {actionLoading ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                <span>Save Form Configuration</span>
              </button>
            </div>
          </div>

          {/* Configured Fields List in Order */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                Configured Application Fields ({configuredFields.length})
              </h3>
              <span className="text-[11px] text-slate-400 italic">
                Use arrows to reorder. Each job maintains its own isolated field configuration.
              </span>
            </div>

            {configuredFields.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400 font-bold bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                No form fields configured. Add custom fields below.
              </div>
            ) : (
              <div className="space-y-2.5">
                {configuredFields.map((field, idx) => (
                  <div 
                    key={field.id || idx} 
                    className="p-4 bg-white border border-slate-200/90 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-2xs hover:border-slate-300 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-mono font-black text-[11px] shrink-0">
                        {idx + 1}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-black text-slate-950 text-sm">{field.label}</span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-slate-100 text-slate-600">
                            {field.type}
                          </span>
                        </div>
                        {field.options && (
                          <span className="text-[10px] text-slate-400 block mt-0.5">
                            Options: {Array.isArray(field.options) ? field.options.join(', ') : field.options}
                          </span>
                        )}
                        {field.allowedFormats && (
                          <span className="text-[10px] text-slate-400 block mt-0.5">
                            Formats: {Array.isArray(field.allowedFormats) ? field.allowedFormats.join(', ') : field.allowedFormats} (Max {field.maxSizeMB || 15}MB)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 sm:self-center self-end">
                      {/* Required / Optional Toggle */}
                      <button
                        type="button"
                        onClick={() => handleToggleFieldRequired(idx)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors ${
                          field.required 
                            ? 'bg-rose-100 text-rose-800 border border-rose-200' 
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                        title="Click to toggle Required/Optional"
                      >
                        {field.required ? 'Required' : 'Optional'}
                      </button>

                      {/* Move Up / Down Reordering Controls */}
                      <button
                        type="button"
                        onClick={() => handleMoveField(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        title="Move Up"
                      >
                        <ArrowUp size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleMoveField(idx, 1)}
                        disabled={idx === configuredFields.length - 1}
                        className="p-1.5 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        title="Move Down"
                      >
                        <ArrowDown size={13} />
                      </button>

                      {/* Remove Field */}
                      <button
                        type="button"
                        onClick={() => handleRemoveField(idx)}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Remove Field"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add New Custom Field Builder Tool */}
          <div className="p-6 bg-slate-50/80 rounded-3xl border border-dashed border-slate-300 space-y-4">
            <div>
              <span className="text-xs font-black text-slate-900 block">Add New Custom Input Field</span>
              <span className="text-[11px] text-slate-500 font-medium">Define custom questions, inputs, selection options, or document upload controls for this specific job opening.</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">Field Label *</label>
                <input
                  type="text"
                  value={newField.label}
                  onChange={(e) => setNewField({ ...newField, label: e.target.value })}
                  placeholder="e.g. Years of React Experience"
                  className="w-full p-2.5 bg-white border border-slate-200 focus:border-blue-600 rounded-xl font-bold outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 mb-1">Input Type *</label>
                <select
                  value={newField.type}
                  onChange={(e) => setNewField({ ...newField, type: e.target.value })}
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl font-bold outline-none cursor-pointer"
                >
                  {FIELD_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-4 pt-5">
                <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newField.required}
                    onChange={(e) => setNewField({ ...newField, required: e.target.checked })}
                    className="rounded text-blue-600 cursor-pointer"
                  />
                  <span>Mandatory / Required</span>
                </label>

                <button
                  type="button"
                  onClick={handleAddFieldToSchema}
                  className="px-5 py-2.5 bg-slate-950 hover:bg-slate-800 text-white rounded-xl font-black text-xs cursor-pointer shadow-md transition-all hover:scale-102"
                >
                  + Add Field
                </button>
              </div>
            </div>

            {/* Extra Options for Select / Radio / Checkbox */}
            {['select', 'radio', 'checkbox'].includes(newField.type) && (
              <div className="text-xs pt-1">
                <label className="block font-bold text-slate-600 mb-1">Selection Options (Comma-separated)</label>
                <input
                  type="text"
                  value={newField.options}
                  onChange={(e) => setNewField({ ...newField, options: e.target.value })}
                  placeholder="e.g. Immediate, 15 Days, 30 Days, 60+ Days"
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl font-medium outline-none"
                />
              </div>
            )}

            {/* Extra Options for File Uploads */}
            {['file', 'image', 'document'].includes(newField.type) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Allowed File Formats (Comma-separated)</label>
                  <input
                    type="text"
                    value={newField.allowedFormats}
                    onChange={(e) => setNewField({ ...newField, allowedFormats: e.target.value })}
                    placeholder="e.g. pdf, doc, docx"
                    className="w-full p-2.5 bg-white border border-slate-200 rounded-xl font-medium outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Max File Size (MB)</label>
                  <input
                    type="number"
                    value={newField.maxSizeMB}
                    onChange={(e) => setNewField({ ...newField, maxSizeMB: e.target.value })}
                    className="w-full p-2.5 bg-white border border-slate-200 rounded-xl font-bold outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Bottom Save Action */}
          <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setActiveView('postings')}
              className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveFormConfig}
              disabled={actionLoading}
              className="px-6 py-2.5 rounded-2xl text-white font-black text-xs shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50 transition-all hover:scale-102"
              style={{ background: themeConfig.gradient }}
            >
              {actionLoading ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              <span>Save Configuration for "{selectedJobForConfig.title}"</span>
            </button>
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. JOB APPLICATIONS & CANDIDATE DOCUMENTS (VIEW: 'applications') */}
      {/* ========================================================================= */}
      {activeView === 'applications' && (
        <div className="space-y-6">
          
          {/* Applications Search and Filter Controls */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white/90 p-4 rounded-3xl border border-slate-200/80 shadow-xs">
            <div className="relative flex-1 max-w-sm">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
                placeholder="Search candidate name, email, or job..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedJobFilter}
                onChange={(e) => setSelectedJobFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="all">All Job Openings</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>{j.title}</option>
                ))}
              </select>

              <select
                value={selectedStatusFilter}
                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="all">All Review Stages</option>
                <option value="New">New</option>
                <option value="Under Review">Under Review</option>
                <option value="Shortlisted">Shortlisted</option>
                <option value="Interview Scheduled">Interview Scheduled</option>
                <option value="Offered">Offered</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
          </div>

          {filteredApplications.length === 0 ? (
            <div className="py-20 text-center text-slate-400 font-bold vibrant-glass-card space-y-2">
              <Users size={32} className="mx-auto text-slate-300 mb-2" />
              <h3 className="text-slate-800 text-sm font-black">No applications received.</h3>
              <p className="text-xs text-slate-400 font-medium">When candidates apply for open roles, their applications and uploaded documents will appear here.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredApplications.map((app) => {
                let customObj = {};
                try {
                  customObj = typeof app.custom_responses === 'string' ? JSON.parse(app.custom_responses) : (app.custom_responses || {});
                } catch {
                  customObj = {};
                }

                return (
                  <div key={app.id} className="vibrant-glass-card p-6 space-y-4 shadow-sm border border-slate-200/80">
                    
                    {/* Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                      
                      <div className="flex items-center gap-3.5">
                        {app.photo_url ? (
                          <div 
                            onClick={() => setPreviewPhotoUrl(app.photo_url)}
                            className="relative group cursor-pointer shrink-0"
                          >
                            <ProtectedImage
                              src={app.photo_url}
                              alt={app.candidate_name}
                              className="w-14 h-14 rounded-2xl object-cover border-2 border-white shadow-md group-hover:opacity-90 transition-opacity"
                            />
                            <div className="absolute inset-0 bg-slate-950/40 rounded-2xl opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white">
                              <Eye size={16} />
                            </div>
                          </div>
                        ) : (
                          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 font-black flex flex-col items-center justify-center text-xs shadow-inner shrink-0 text-center p-1 border border-slate-200">
                            <span>{app.candidate_name?.charAt(0) || 'U'}</span>
                            <span className="text-[8px] text-slate-400 font-bold block scale-90">No Photo</span>
                          </div>
                        )}

                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-black text-slate-950 text-base">{app.candidate_name}</h3>
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                              app.status === 'Shortlisted' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' :
                              app.status === 'Interview Scheduled' ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                              app.status === 'Offered' ? 'bg-purple-100 text-purple-800 border border-purple-200' :
                              app.status === 'Rejected' ? 'bg-rose-100 text-rose-800 border border-rose-200' :
                              'bg-amber-100 text-amber-800 border border-amber-200'
                            }`}>
                              {app.status}
                            </span>
                          </div>

                          <div className="text-slate-500 text-xs mt-0.5 font-medium flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">{app.job_title}</span>
                            <span>•</span>
                            <span>{app.email}</span>
                            {app.phone && (
                              <>
                                <span>•</span>
                                <span className="font-mono">{app.phone}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Documents Buttons */}
                      <div className="flex flex-wrap items-center gap-2">
                        {app.resume_url ? (
                          <button
                            type="button"
                            onClick={() => viewProtectedFile(app.resume_url, `${app.candidate_name}_Resume`)}
                            className="px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 font-black text-xs border border-blue-200 flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                          >
                            <FileText size={14} />
                            <span>View Resume</span>
                            <ExternalLink size={11} />
                          </button>
                        ) : (
                          <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-400 font-bold text-xs">
                            No file uploaded
                          </span>
                        )}

                        {app.photo_url ? (
                          <button
                            type="button"
                            onClick={() => setPreviewPhotoUrl(app.photo_url)}
                            className="px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 font-black text-xs border border-slate-200 flex items-center gap-1.5 shadow-2xs cursor-pointer"
                          >
                            <ImageIcon size={14} />
                            <span>View Photo</span>
                          </button>
                        ) : (
                          <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-400 font-bold text-xs">
                            No file uploaded
                          </span>
                        )}

                        {app.portfolio_url && (
                          <a
                            href={app.portfolio_url}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs border border-slate-200 flex items-center gap-1 shadow-2xs"
                          >
                            <Globe size={13} />
                            <span>Portfolio</span>
                            <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Standard Candidate Meta */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80">
                        <span className="text-[10px] font-black uppercase text-slate-400 block">Total Experience</span>
                        <span className="font-bold text-slate-800 mt-0.5 block">{app.experience_years || 'Not specified'}</span>
                      </div>

                      <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80">
                        <span className="text-[10px] font-black uppercase text-slate-400 block">Current Company</span>
                        <span className="font-bold text-slate-800 mt-0.5 block truncate">{app.current_company || 'Not specified'}</span>
                      </div>

                      <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80">
                        <span className="text-[10px] font-black uppercase text-slate-400 block">Application Date</span>
                        <span className="font-bold text-slate-800 mt-0.5 block font-mono">
                          {new Date(app.created_at).toLocaleDateString()} at {new Date(app.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    </div>

                    {/* Dynamic Form Screening Answers */}
                    {Object.keys(customObj).length > 0 && (
                      <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2 text-xs">
                        <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">
                          Form Responses (Job Specific)
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {Object.entries(customObj).map(([k, v]) => (
                            <div key={k}>
                              <span className="text-slate-500 capitalize font-bold block text-[10px]">{k.replace(/_/g, ' ')}:</span>
                              <span className="font-bold text-slate-900 font-mono">{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {app.cover_note && (
                      <div className="p-3.5 bg-slate-50/70 rounded-2xl border border-slate-200/60 text-xs italic text-slate-700 leading-relaxed font-medium">
                        "{app.cover_note}"
                      </div>
                    )}

                    {/* Action Controls */}
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
                      <span className="text-[11px] text-slate-400 font-mono">
                        Application ID: #{app.id} • Job ID: #{app.job_id}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateApplicantStatus(app.id, 'Shortlisted')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-black text-xs border border-emerald-200 cursor-pointer transition-colors"
                        >
                          Shortlist
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateApplicantStatus(app.id, 'Interview Scheduled')}
                          className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 font-black text-xs border border-blue-200 cursor-pointer transition-colors"
                        >
                          Interview
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateApplicantStatus(app.id, 'Offered')}
                          className="px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-800 font-black text-xs border border-purple-200 cursor-pointer transition-colors"
                        >
                          Offer
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateApplicantStatus(app.id, 'Rejected')}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 font-black text-xs border border-rose-200 cursor-pointer transition-colors"
                        >
                          Reject
                        </button>
                      </div>
                    </div>

                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CREATE / EDIT JOB OPENING */}
      {/* ========================================================================= */}
      {showJobModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden my-8 max-h-[90vh] flex flex-col">
            
            <div className="p-6 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                  HRMS Recruitment Management
                </span>
                <h3 className="text-xl font-black text-slate-950 mt-0.5">
                  {editingJobId ? 'Edit Job Opening' : 'Create New Job Opening'}
                </h3>
              </div>
              <button
                type="button"
                onClick={resetJobForm}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveJob} className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
              
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Job Title *</label>
                  <input
                    type="text"
                    required
                    value={jobFormData.title}
                    onChange={(e) => setJobFormData({ ...jobFormData, title: e.target.value })}
                    placeholder="e.g. Senior Full Stack Developer"
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-bold text-slate-900 outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Department</label>
                  <select
                    value={jobFormData.department}
                    onChange={(e) => setJobFormData({ ...jobFormData, department: e.target.value })}
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="Engineering">Engineering</option>
                    <option value="AI Research">AI Research</option>
                    <option value="Product & Design">Product & Design</option>
                    <option value="Human Resources">Human Resources</option>
                    <option value="Sales & Marketing">Sales & Marketing</option>
                    <option value="Finance & Legal">Finance & Legal</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Location</label>
                  <input
                    type="text"
                    value={jobFormData.location}
                    onChange={(e) => setJobFormData({ ...jobFormData, location: e.target.value })}
                    placeholder="Bangalore, India"
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-bold text-slate-900 outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Work Mode</label>
                  <select
                    value={jobFormData.workMode}
                    onChange={(e) => setJobFormData({ ...jobFormData, workMode: e.target.value })}
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="Hybrid">Hybrid</option>
                    <option value="Onsite">Onsite</option>
                    <option value="Remote">Remote</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Employment Type</label>
                  <select
                    value={jobFormData.type}
                    onChange={(e) => setJobFormData({ ...jobFormData, type: e.target.value })}
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="Full-Time">Full-Time</option>
                    <option value="Part-Time">Part-Time</option>
                    <option value="Contract">Contract</option>
                    <option value="Internship">Internship</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Experience Level</label>
                  <input
                    type="text"
                    value={jobFormData.experience}
                    onChange={(e) => setJobFormData({ ...jobFormData, experience: e.target.value })}
                    placeholder="e.g. 3-5 Years"
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-bold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Salary / CTC Range</label>
                  <input
                    type="text"
                    value={jobFormData.salaryRange}
                    onChange={(e) => setJobFormData({ ...jobFormData, salaryRange: e.target.value })}
                    placeholder="e.g. 18 - 25 LPA"
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-bold text-slate-900 outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={jobFormData.status}
                    onChange={(e) => setJobFormData({ ...jobFormData, status: e.target.value })}
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="Active">Active (Published)</option>
                    <option value="Draft">Draft</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Job Description *</label>
                <textarea
                  rows={3}
                  required
                  maxLength={10000}
                  value={jobFormData.description}
                  onChange={(e) => setJobFormData({ ...jobFormData, description: e.target.value })}
                  placeholder="Overview of the position, mission, and scope..."
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none focus:border-blue-600 resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Key Responsibilities</label>
                  <textarea
                    rows={3}
                    maxLength={10000}
                    value={jobFormData.responsibilities}
                    onChange={(e) => setJobFormData({ ...jobFormData, responsibilities: e.target.value })}
                    placeholder="• Responsibility 1&#10;• Responsibility 2"
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none resize-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Required Skills & Tech Stack</label>
                  <textarea
                    rows={3}
                    value={jobFormData.skillsRequired}
                    onChange={(e) => setJobFormData({ ...jobFormData, skillsRequired: e.target.value })}
                    placeholder="• React 19, TypeScript, Node.js&#10;• MySQL, Redis, Docker"
                    className="w-full p-3 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none resize-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Eligibility & Qualifications</label>
                <textarea
                  rows={2}
                  value={jobFormData.eligibility}
                  onChange={(e) => setJobFormData({ ...jobFormData, eligibility: e.target.value })}
                  placeholder="• Bachelor's or Master's degree in Computer Science or equivalent..."
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl font-medium text-slate-900 outline-none resize-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={resetJobForm}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-6 py-2.5 rounded-2xl text-white font-black shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50 transition-all hover:scale-102"
                  style={{ background: themeConfig.gradient }}
                >
                  {actionLoading ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                  <span>{editingJobId ? 'Update Job Opening' : 'Publish Job Opening'}</span>
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

      {/* Photo Preview Modal */}
      {previewPhotoUrl && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in"
          onClick={() => setPreviewPhotoUrl(null)}
        >
          <div className="relative max-w-md w-full bg-slate-900 rounded-3xl p-4 border border-slate-700 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <span className="text-xs font-black text-white">Candidate Photo Preview</span>
              <button 
                type="button"
                onClick={() => setPreviewPhotoUrl(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="pt-4 text-center">
              <ProtectedImage
                src={previewPhotoUrl}
                alt="Candidate"
                className="max-h-96 mx-auto rounded-2xl object-contain shadow-lg"
                fallback={<span className="text-xs text-slate-400 font-mono">No Image</span>}
              />
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
