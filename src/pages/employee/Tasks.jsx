import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare, Clock, CheckCircle, AlertCircle,
  Upload, FileText, Paperclip, MessageSquare, Loader2, Send, ChevronRight, Filter, Calendar,
  CheckCircle2, Sparkles, AlertTriangle, RefreshCw, Save, HelpCircle, ShieldCheck, Download
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { downloadProtectedFile, viewProtectedFile } from '../../utils/fileClient';

export default function Tasks() {
  const { user } = useAuth();
  const { themeConfig } = useTheme();
  const [tasks, setTasks] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);

  // Active Tab: 'tasks' vs 'reports'
  const [activeTab, setActiveTab] = useState('tasks');
  const [statusFilter, setStatusFilter] = useState('all');

  // Date Filters: 'all' (Default), 'today', '7days', '1month', 'specific'
  const [dateFilter, setDateFilter] = useState('today');
  const [specificDate, setSpecificDate] = useState(new Date().toISOString().slice(0, 10));

  // Submit Report / Deliverable Modal State
  const [selectedTaskForReport, setSelectedTaskForReport] = useState(null);
  const [reportText, setReportText] = useState('');
  const [reportFiles, setReportFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [draftSavedTime, setDraftSavedTime] = useState(null);
  const [message, setMessage] = useState({ type: '', text: '' });

  // Load active tasks & reports from backend
  const fetchTasks = useCallback(async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    try {
      const data = await api.get('/tasks/my');
      setTasks(data.tasks || []);
      setReports(data.reports || []);
    } catch (err) {
      console.error('Error fetching tasks:', err);
      if (!isBackground) {
        showMsg('error', 'Could not load tasks from server: ' + (err.message || 'Network error'));
      }
    } finally {
      if (!isBackground) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  // Real-Time WebSocket Listeners for Instant Task Sync
  useRealtimeEvent('task:assigned', () => {
    fetchTasks(true);
    showMsg('success', '🔔 New task assigned to you!');
  });

  useRealtimeEvent('task:status_updated', () => {
    fetchTasks(true);
  });

  useRealtimeEvent('task:submission_reviewed', (data) => {
    fetchTasks(true);
    if (data?.status === 'Approved') {
      showMsg('success', '🎉 Your deliverable submission was approved!');
    } else if (data?.remark) {
      showMsg('info', `Feedback on your submission: ${data.remark}`);
    }
  });

  useRealtimeEvent('task:submitted', () => {
    fetchTasks(true);
  });

  const showMsg = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 6000);
  };

  // Helper to extract attachments safely from JSON string or Array
  const getAttachments = (rep) => {
    if (!rep || !rep.attachment_urls) return [];
    if (Array.isArray(rep.attachment_urls)) return rep.attachment_urls;
    if (typeof rep.attachment_urls === 'string') {
      try {
        const parsed = JSON.parse(rep.attachment_urls);
        return Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return [rep.attachment_urls];
      }
    }
    return [];
  };

  // -------------------------------------------------------------
  // Draft Storage Helpers (keyed by user.id and taskId)
  // -------------------------------------------------------------
  const getDraftKey = (taskId) => `ems_task_draft_${user?.id || 'guest'}_${taskId || 'general'}`;

  const hasLocalDraft = (taskId) => {
    try {
      const saved = localStorage.getItem(getDraftKey(taskId));
      if (!saved) return false;
      const parsed = JSON.parse(saved);
      return Boolean(parsed && parsed.text && parsed.text.trim().length > 0);
    } catch {
      return false;
    }
  };

  const getDraftData = (taskId) => {
    try {
      const saved = localStorage.getItem(getDraftKey(taskId));
      if (!saved) return null;
      return JSON.parse(saved);
    } catch {
      return null;
    }
  };

  const saveDraft = (taskId, text) => {
    if (!taskId) return;
    try {
      const payload = {
        taskId,
        text,
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem(getDraftKey(taskId), JSON.stringify(payload));
      setDraftSavedTime(new Date().toLocaleTimeString());
    } catch (err) {
      console.warn('LocalStorage save failed:', err);
    }
  };

  const clearDraft = (taskId) => {
    try {
      localStorage.removeItem(getDraftKey(taskId));
    } catch (err) {
      console.warn('LocalStorage clear failed:', err);
    }
  };

  // -------------------------------------------------------------
  // 1. Mark as Completed / Enter Submission Flow
  // -------------------------------------------------------------
  const handleOpenSubmission = async (task) => {
    setModalError('');
    const taskId = task?.id || 'general';

    // If starting an Assigned or Pending task, update backend state to 'In Progress' immediately
    if (task && task.id && (task.status === 'Assigned' || task.status === 'Pending')) {
      try {
        await api.put(`/tasks/${task.id}/status`, { status: 'In Progress' });
        // Update local state optimistically
        setTasks(prev => prev.map(t => t.id === task.id ? { ...t, status: 'In Progress' } : t));
      } catch (err) {
        console.warn('Could not update task to In Progress on server:', err.message);
      }
    }

    // Check for saved local draft
    const draft = getDraftData(taskId);
    if (draft && draft.text) {
      setReportText(draft.text);
      setDraftSavedTime(draft.updatedAt ? new Date(draft.updatedAt).toLocaleTimeString() : 'Previously saved');
    } else {
      setReportText('');
      setDraftSavedTime(null);
    }

    setReportFiles([]);
    setSelectedTaskForReport({
      id: taskId,
      title: task?.title ? `Submission Console: ${task.title}` : 'General Standup / Milestone Report',
      rawTask: task || null
    });
  };

  const handleTextChange = (e) => {
    const text = e.target.value;
    setReportText(text);
    if (selectedTaskForReport) {
      saveDraft(selectedTaskForReport.id, text);
    }
  };

  // -------------------------------------------------------------
  // 2. Submit Report / Finish Work
  // -------------------------------------------------------------
  const handleSubmitReport = async (e) => {
    if (e) e.preventDefault();
    if (!reportText.trim()) {
      setModalError('Please provide a detailed work summary before submitting.');
      return;
    }

    setSubmitting(true);
    setModalError('');

    const taskId = selectedTaskForReport?.id || 'general';

    try {
      const formData = new FormData();
      formData.append('reportText', reportText.trim());
      for (const f of reportFiles) {
        formData.append('attachments', f);
      }

      const res = await api.upload(`/tasks/${taskId}/report`, formData);

      // Clear persistent draft upon verified backend success
      clearDraft(taskId);

      showMsg('success', res.message || 'Deliverable submitted successfully! Task is now Under Review.');
      setSelectedTaskForReport(null);
      setReportText('');
      setReportFiles([]);

      // Refresh tasks & reports from backend to ensure synchronized status
      await fetchTasks();
    } catch (err) {
      console.error('Submission failed:', err);
      // Keep draft safe in localStorage
      saveDraft(taskId, reportText);
      setModalError(
        (err.message || 'Network submission error') +
        '. Your draft is preserved locally. You can retry safely.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Date Filtering Logic
  const filterByDate = (dateStr) => {
    if (!dateStr) return true;
    const itemDate = new Date(dateStr);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (dateFilter === 'today') {
      const itemDayStart = new Date(itemDate.getFullYear(), itemDate.getMonth(), itemDate.getDate());
      return itemDayStart.getTime() === todayStart.getTime();
    }

    if (dateFilter === '7days') {
      const sevenDaysAgo = new Date(todayStart);
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      return itemDate >= sevenDaysAgo;
    }

    if (dateFilter === '1month') {
      const oneMonthAgo = new Date(todayStart);
      oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
      return itemDate >= oneMonthAgo;
    }

    if (dateFilter === 'specific') {
      if (!specificDate) return true;
      const target = new Date(specificDate);
      const targetStart = new Date(target.getFullYear(), target.getMonth(), target.getDate());
      const itemDayStart = new Date(itemDate.getFullYear(), itemDate.getMonth(), itemDate.getDate());
      return itemDayStart.getTime() === targetStart.getTime();
    }

    return true; // 'all'
  };

  const filteredTasks = useMemo(() => {
    return tasks.filter(t => {
      const matchesStatus = statusFilter === 'all' || (t.status && t.status.toLowerCase() === statusFilter.toLowerCase());
      const matchesDate = filterByDate(t.created_at || t.due_date);
      return matchesStatus && matchesDate;
    });
  }, [tasks, statusFilter, dateFilter, specificDate]);

  const filteredReports = useMemo(() => {
    return reports.filter(r => {
      return filterByDate(r.created_at);
    });
  }, [reports, dateFilter, specificDate]);

  // Helper for rendering status badges
  const renderStatusBadge = (status) => {
    switch (status) {
      case 'Approved':
      case 'Completed':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1 shadow-2xs">
            <CheckCircle2 size={11} className="text-emerald-600" />
            <span>Approved</span>
          </span>
        );
      case 'Rejected':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-300 flex items-center gap-1 shadow-2xs">
            <AlertCircle size={11} className="text-rose-600" />
            <span>Rejected</span>
          </span>
        );
      case 'Under Review':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-800 border border-purple-300 flex items-center gap-1 shadow-2xs">
            <Clock size={11} className="text-purple-600 animate-pulse" />
            <span>Under Review</span>
          </span>
        );
      case 'In Progress':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-cyan-100 text-cyan-800 border border-cyan-300 flex items-center gap-1 shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-ping"></span>
            <span>In Progress</span>
          </span>
        );
      case 'Pending':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1 shadow-2xs">
            <AlertTriangle size={11} className="text-amber-600" />
            <span>Pending</span>
          </span>
        );
      case 'Assigned':
      default:
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-300 flex items-center gap-1 shadow-2xs">
            <Sparkles size={11} className="text-blue-600" />
            <span>Assigned</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-6xl mx-auto pb-12">

      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-blue-400/15 via-indigo-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <CheckSquare size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              {user?.role === 'Intern' ? 'Intern Deliverables & Milestones' : 'Employee Workflow & Deliverables'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            My Assigned Tasks
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Manage assigned deliverables, submit completion work summaries, and inspect verified Admin & HR reviews.
          </p>
        </div>

        <button
          type="button"
          onClick={() => handleOpenSubmission(null)}
          className="px-5 py-3 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-lg transition-all cursor-pointer hover:scale-102 active:scale-98 relative z-10"
          style={{ background: themeConfig.gradient }}
        >
          <Send size={15} />
          <span>Submit Work Report</span>
        </button>
      </div>

      {/* Messages */}
      {message.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}>
          {message.type === 'error' ? <AlertTriangle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Navigation Tabs & Filter Bar */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex bg-white/90 p-1.5 rounded-2xl border border-slate-200 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('tasks')}
            className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${activeTab === 'tasks' ? 'bg-slate-950 text-cyan-300 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
          >
            Assigned Tasks ({filteredTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${activeTab === 'reports' ? 'bg-slate-950 text-cyan-300 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
          >
            Submissions & Remarks ({filteredReports.length})
          </button>
        </div>

        {/* Dynamic Filters Bar */}
        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700 bg-white/90 p-2.5 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Filter size={14} />
            <span>Timeline:</span>
          </div>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 outline-none cursor-pointer font-bold text-slate-900"
          >
            <option value="all">All Time (Default)</option>
            <option value="today">Today</option>
            <option value="7days">Last 7 Days</option>
            <option value="1month">Last 1 Month</option>
            <option value="specific">Specific Date</option>
          </select>

          {dateFilter === 'specific' && (
            <input
              type="date"
              value={specificDate}
              onChange={(e) => setSpecificDate(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 outline-none font-bold text-slate-900"
            />
          )}

          {activeTab === 'tasks' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 outline-none cursor-pointer font-bold text-slate-900"
            >
              <option value="all">All Statuses</option>
              <option value="assigned">Assigned</option>
              <option value="in progress">In Progress</option>
              <option value="under review">Under Review</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending</option>
            </select>
          )}
        </div>
      </div>

      {/* Main Tab Content */}
      {activeTab === 'tasks' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {loading ? (
            <div className="col-span-2 py-16 text-center text-slate-400 font-bold">
              <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
              <span>Loading tasks...</span>
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="col-span-2 py-16 text-center text-slate-400 font-bold vibrant-glass-card">
              No tasks match the selected date / status filter.
            </div>
          ) : (
            filteredTasks.map((task) => {
              const draftExists = hasLocalDraft(task.id);
              const isUnderReview = task.status === 'Under Review';
              const isApproved = task.status === 'Approved' || task.status === 'Completed';
              const isInProgress = task.status === 'In Progress';
              const isPending = task.status === 'Pending';
              const isAssigned = task.status === 'Assigned' || (!task.status);

              return (
                <div key={task.id} className="vibrant-glass-card p-6 space-y-4 flex flex-col justify-between hover:scale-101 transition-all">
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-2.5">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${task.priority === 'Urgent' ? 'bg-rose-100 text-rose-800 border border-rose-200' :
                          task.priority === 'High' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                            task.priority === 'Medium' ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                              'bg-slate-100 text-slate-800 border border-slate-200'
                        }`}>
                        {task.priority} Priority
                      </span>

                      <div className="flex items-center gap-1.5">
                        {renderStatusBadge(task.status)}
                      </div>
                    </div>

                    <h3 className="text-base font-black text-slate-950">{task.title}</h3>
                    <p className="text-xs text-slate-600 mt-2 leading-relaxed font-medium">
                      {task.description || 'No description provided.'}
                    </p>

                    {/* Unsubmitted Draft Notice if present */}
                    {draftExists && !isUnderReview && !isApproved && (
                      <div className="mt-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center gap-2 text-[11px] text-amber-900 font-bold">
                        <Save size={13} className="text-amber-600 shrink-0" />
                        <span>Unsubmitted draft saved locally. Click Submit Task to resume.</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400 font-mono text-[11px] font-semibold">
                      Due: {task.due_date ? new Date(task.due_date).toLocaleDateString() : 'Flexible'}
                    </span>

                    {/* State-Based Action Buttons */}
                    <div className="flex items-center gap-2">
                      {/* State 1: Assigned -> Button is 'Mark as Completed' (enters flow) */}
                      {isAssigned && !draftExists && (
                        <button
                          type="button"
                          onClick={() => handleOpenSubmission(task)}
                          className="px-4 py-2 rounded-xl text-white font-black text-[11px] shadow-sm transition-all cursor-pointer flex items-center gap-1.5 hover:scale-102 active:scale-98"
                          style={{ background: themeConfig.gradient }}
                          title="Open completion report console"
                        >
                          <CheckCircle2 size={13} />
                          <span>Mark as Completed</span>
                        </button>
                      )}

                      {/* State 2: In Progress / Pending / Draft Saved -> Button is 'Submit Task' */}
                      {(isInProgress || isPending || (isAssigned && draftExists)) && (
                        <button
                          type="button"
                          onClick={() => handleOpenSubmission(task)}
                          className="px-4 py-2 rounded-xl text-white font-black text-[11px] shadow-sm transition-all cursor-pointer flex items-center gap-1.5 hover:scale-102 active:scale-98"
                          style={{ background: themeConfig.gradient }}
                          title="Open submission console and submit your work"
                        >
                          <Send size={13} />
                          <span>Submit Task</span>
                        </button>
                      )}

                      {/* State 3: Under Review -> 'Mark as Completed' is HIDDEN, shows Under Review status */}
                      {isUnderReview && (
                        <div className="px-3.5 py-1.5 rounded-xl bg-purple-50 text-purple-900 font-bold text-[11px] flex items-center gap-1.5 border border-purple-200 shadow-2xs">
                          <Clock size={12} className="text-purple-600 animate-spin" />
                          <span>Under Review • Awaiting Admin/HR</span>
                        </div>
                      )}

                      {/* State 4: Approved -> Shows Verified/Approved badge */}
                      {isApproved && (
                        <span className="px-3.5 py-1.5 rounded-xl bg-emerald-100 text-emerald-900 font-black text-[11px] flex items-center gap-1.5 border border-emerald-300 shadow-2xs">
                          <CheckCircle2 size={13} className="text-emerald-700" />
                          <span>Approved & Verified</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Submission History Tab */
        <div className="space-y-4">
          {filteredReports.length === 0 ? (
            <div className="py-16 text-center text-slate-400 font-bold vibrant-glass-card">
              No reports found for the selected filter.
            </div>
          ) : (
            filteredReports.map((rep) => {
              const isApproved = rep.status === 'Approved' || rep.task_status === 'Approved' || rep.task_status === 'Completed';
              const isRejected = rep.status === 'Rejected' || rep.task_status === 'Rejected';
              const isUnderReview = !isApproved && !isRejected;
              const displayStatus = isApproved ? 'Approved' : (isRejected ? 'Rejected' : 'Under Review');

              return (
                <div key={rep.id} className="vibrant-glass-card p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-slate-950 text-sm block">{rep.task_title || 'General Standup / Report'}</span>
                        {renderStatusBadge(displayStatus)}
                      </div>
                      <span className="text-[10px] font-bold text-slate-400">Submission ID: #{rep.id}</span>
                    </div>
                    <span className="font-mono text-slate-400 text-[11px] font-bold">
                      {new Date(rep.created_at).toLocaleString()}
                    </span>
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap font-medium">{rep.report_text}</p>

                  {/* Uploaded Attachments Display */}
                  {(() => {
                    const attachments = getAttachments(rep);
                    if (attachments.length > 0) {
                      return (
                        <div className="pt-2">
                          <span className="text-[11px] font-black text-slate-600 flex items-center gap-1.5 mb-1.5">
                            <Paperclip size={13} className="text-blue-600" />
                            <span>Uploaded Documents & Proof ({attachments.length}):</span>
                          </span>
                          <div className="flex flex-wrap gap-2 w-full">
                            {attachments.map((fileUrl, idx) => {
                              const rawName = fileUrl.split('/').pop() || `Document_${idx + 1}`;
                              const cleanDisplayName = rawName.replace(/^task[-_]\d+[-_]/, '');
                              return (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold transition-all shadow-2xs w-full max-w-full sm:w-auto sm:inline-flex"
                                >
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <FileText size={14} className="text-blue-600 shrink-0" />
                                    <span className="truncate text-xs font-bold text-slate-800" title={cleanDisplayName}>
                                      {cleanDisplayName}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0 border-l border-slate-200 pl-2">
                                    <button
                                      type="button"
                                      onClick={() => viewProtectedFile(fileUrl, cleanDisplayName)}
                                      className="px-1.5 py-0.5 text-[10px] sm:text-[11px] text-blue-600 hover:text-blue-800 hover:bg-blue-50/80 rounded font-bold cursor-pointer transition-colors"
                                      title="View Document"
                                    >
                                      View
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => downloadProtectedFile(fileUrl, cleanDisplayName)}
                                      className="px-1.5 py-0.5 text-[10px] sm:text-[11px] text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50/80 rounded font-bold cursor-pointer flex items-center gap-0.5 transition-colors"
                                      title="Download Document"
                                    >
                                      <Download size={10} className="shrink-0" />
                                      <span>Download</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div className="pt-1 text-[11px] text-slate-400 font-medium italic flex items-center gap-1">
                        <FileText size={12} className="text-slate-300" />
                        <span>No document uploaded</span>
                      </div>
                    );
                  })()}

                  {/* Supervisory Remarks & Approval Status Banner */}
                  {rep.admin_remarks ? (
                    <div className={`p-4 rounded-2xl border text-xs space-y-1 ${
                      isApproved 
                        ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                        : isRejected
                          ? 'bg-rose-50/80 border-rose-200 text-rose-950'
                          : 'bg-sky-50/80 border-sky-200 text-sky-950'
                    }`}>
                      <div className="flex items-center gap-1.5 font-black text-[11px]">
                        <MessageSquare size={14} className={isApproved ? 'text-emerald-700' : isRejected ? 'text-rose-700' : 'text-sky-800'} />
                        <span className={isApproved ? 'text-emerald-800' : isRejected ? 'text-rose-800' : 'text-sky-800'}>
                          Admin & HR Remarks (from {rep.remarked_by_name || 'Management'}):
                        </span>
                      </div>
                      <p className="italic font-medium leading-relaxed">{rep.admin_remarks}</p>
                    </div>
                  ) : isApproved ? (
                    <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-bold flex items-center gap-2 shadow-2xs">
                      <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                      <span>Deliverable Approved & Verified by Admin / HR {rep.remarked_by_name ? `(${rep.remarked_by_name})` : ''}.</span>
                    </div>
                  ) : isRejected ? (
                    <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-bold flex items-center gap-2 shadow-2xs">
                      <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                      <span>Submission Rejected by Admin / HR. Please review instructions and submit an updated report.</span>
                    </div>
                  ) : (
                    <div className="p-3 rounded-2xl bg-purple-50/80 border border-purple-200/80 text-[11px] text-purple-900 font-bold flex items-center gap-2 shadow-2xs">
                      <Clock size={13} className="text-purple-600 animate-spin shrink-0" />
                      <span>Under Review • Awaiting supervisory feedback and formal approval from Admin / HR.</span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* State-Based Deliverable Submission Modal / Console */}
      {/* ========================================================================= */}
      {selectedTaskForReport && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
          <div className="w-full max-w-xl bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 relative my-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-6">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full shadow-2xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
                  Task Submission Console
                </span>
                <h3 className="text-lg font-black text-slate-950 mt-1">{selectedTaskForReport.title}</h3>
              </div>
              <button
                onClick={() => setSelectedTaskForReport(null)}
                className="p-2 text-slate-400 hover:text-slate-700 text-base font-bold cursor-pointer"
                title="Close console (Draft is preserved)"
              >
                &times;
              </button>
            </div>

            {/* Error or Retry Banner */}
            {modalError && (
              <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2 animate-in fade-in">
                <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <span>{modalError}</span>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmitReport} className="space-y-4 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700">
                    Task Description / Work Done Summary *
                  </label>
                  {draftSavedTime && (
                    <span className="text-[10px] font-mono font-bold text-slate-400 flex items-center gap-1">
                      <Save size={10} className="text-emerald-500" />
                      <span>Draft saved ({draftSavedTime})</span>
                    </span>
                  )}
                </div>
                <textarea
                  rows={5}
                  required
                  maxLength={5000}
                  value={reportText}
                  onChange={handleTextChange}
                  placeholder="Detail all features completed, test results, pull requests, repository branches, and artifacts..."
                  className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none resize-none font-medium focus:border-blue-600 focus:bg-white transition-all text-slate-900 leading-relaxed"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Supporting Proof / File Upload (optional)</label>
                <input
                  type="file"
                  multiple
                  onChange={(e) => setReportFiles(Array.from(e.target.files))}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-2xl cursor-pointer text-slate-700"
                />
                <p className="text-[10px] text-slate-400 mt-1 font-medium">Attach screenshots, PDFs, logs, or zipped work packages (Up to 3 files).</p>
              </div>

              <div className="pt-3 flex items-center justify-between border-t border-slate-100">
                <div className="text-[11px] text-slate-400 font-medium">
                  Status after submit &rarr; <strong className="text-purple-700">Under Review</strong>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedTaskForReport(null)}
                    className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !reportText.trim()}
                    className="px-6 py-2.5 rounded-2xl text-white font-black shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-all hover:scale-102 active:scale-98"
                    style={{ background: themeConfig.gradient }}
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Submitting...</span>
                      </>
                    ) : modalError ? (
                      <>
                        <RefreshCw size={15} />
                        <span>Retry Submission</span>
                      </>
                    ) : (
                      <>
                        <Send size={15} />
                        <span>Submit Task</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}