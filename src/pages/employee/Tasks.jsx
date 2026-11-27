import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare, Clock, CheckCircle2, AlertCircle, MessageSquare, Loader2, Send, Filter,
  Sparkles, AlertTriangle, RefreshCw, Save, X, ListChecks, History, Inbox, CalendarDays
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';

// ---------- module-level presentation helpers ----------

const CARD_CLS = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const FOCUS_CLS = 'cursor-pointer focus-visible:outline-2 focus-visible:outline-[#246BDE]';
const SELECT_CLS = 'h-9 rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-xs font-medium text-slate-900 outline-none focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const PRIMARY_BTN = `inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#246BDE] px-3.5 text-xs font-semibold text-white hover:bg-[#1A56B7] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_CLS}`;

const STATUS_STYLES = {
  Approved: { label: 'Approved', pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  Completed: { label: 'Approved', pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  Rejected: { label: 'Rejected', pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  'Under Review': { label: 'Under Review', pill: 'border-violet-200 bg-violet-50 text-violet-700', dot: 'bg-violet-500' },
  'In Progress': { label: 'In Progress', pill: 'border-blue-200 bg-blue-50 text-[#1A56B7]', dot: 'bg-[#246BDE]' },
  Pending: { label: 'Pending', pill: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  Assigned: { label: 'Assigned', pill: 'border-slate-200 bg-slate-50 text-slate-700', dot: 'bg-slate-400' },
};

function StatusPill({ status }) {
  const s = STATUS_STYLES[status] || STATUS_STYLES.Assigned;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.pill}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

const PRIORITY_STYLES = {
  Urgent: 'border-rose-200 bg-rose-50 text-rose-700',
  High: 'border-amber-200 bg-amber-50 text-amber-700',
  Medium: 'border-blue-200 bg-blue-50 text-[#1A56B7]',
};

function EmptyState({ title, hint }) {
  return (
    <div className={`${CARD_CLS} flex flex-col items-center justify-center px-6 py-14 text-center`}>
      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
        <Inbox size={18} />
      </div>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className={`${CARD_CLS} space-y-3 p-5`}>
      <div className="h-4 w-24 animate-pulse rounded-lg bg-slate-100" />
      <div className="h-5 w-2/3 animate-pulse rounded-lg bg-slate-100" />
      <div className="h-12 w-full animate-pulse rounded-lg bg-slate-100" />
      <div className="h-8 w-1/3 animate-pulse rounded-lg bg-slate-100" />
    </div>
  );
}

export default function Tasks() {
  const { user } = useAuth();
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
      const res = await api.post(`/tasks/${taskId}/report`, { reportText: reportText.trim() });

      // Clear persistent draft upon verified backend success
      clearDraft(taskId);

      showMsg('success', res.message || 'Deliverable submitted successfully! Task is now Under Review.');
      setSelectedTaskForReport(null);
      setReportText('');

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

  // Escape closes the submission dialog (not while submitting; draft is preserved)
  useEffect(() => {
    if (!selectedTaskForReport) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) setSelectedTaskForReport(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedTaskForReport, submitting]);

  const tabBtn = (active) =>
    `inline-flex h-9 items-center gap-2 rounded-md px-3 text-xs transition-colors ${FOCUS_CLS} ${active ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'text-slate-200 hover:bg-white/10'}`;
  const tabChip = (active) =>
    `rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums ${active ? 'bg-blue-50 text-[#1A56B7]' : 'bg-white/15 text-white'}`;

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <CheckSquare size={12} />
              {user?.role === 'Intern' ? 'Intern deliverables & milestones' : 'Employee workflow & deliverables'}
            </span>
            <h1 className="mt-2 font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">My tasks</h1>
            <p className="mt-1 max-w-2xl text-xs text-slate-300 lg:text-sm">
              Manage assigned deliverables, submit work summaries, and see Admin &amp; HR reviews.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5" role="tablist" aria-label="Task views">
              <button type="button" role="tab" aria-selected={activeTab === 'tasks'} onClick={() => setActiveTab('tasks')} className={tabBtn(activeTab === 'tasks')}>
                <ListChecks size={14} />
                Assigned tasks
                <span className={tabChip(activeTab === 'tasks')}>{filteredTasks.length}</span>
              </button>
              <button type="button" role="tab" aria-selected={activeTab === 'reports'} onClick={() => setActiveTab('reports')} className={tabBtn(activeTab === 'reports')}>
                <History size={14} />
                Submissions &amp; remarks
                <span className={tabChip(activeTab === 'reports')}>{filteredReports.length}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => handleOpenSubmission(null)}
              className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] sm:w-auto ${FOCUS_CLS}`}
            >
              <Send size={15} />
              Submit work report
            </button>
          </div>
        </div>
      </div>

      {/* Messages */}
      {message.text && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${message.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
        >
          {message.type === 'error' ? <AlertTriangle size={16} className="shrink-0" /> : <CheckCircle2 size={16} className="shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Filter toolbar */}
      <div className={`${CARD_CLS} flex flex-col gap-3 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center`}>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
          <Filter size={14} className="text-[#246BDE]" />
          <span>Filters</span>
        </div>
        <label htmlFor="tasks-date-filter" className="sr-only">Timeline</label>
        <select id="tasks-date-filter" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className={`${SELECT_CLS} cursor-pointer`}>
          <option value="all">All time</option>
          <option value="today">Today</option>
          <option value="7days">Last 7 days</option>
          <option value="1month">Last 1 month</option>
          <option value="specific">Specific date</option>
        </select>

        {dateFilter === 'specific' && (
          <>
            <label htmlFor="tasks-specific-date" className="sr-only">Specific date</label>
            <input id="tasks-specific-date" type="date" value={specificDate} onChange={(e) => setSpecificDate(e.target.value)} className={SELECT_CLS} />
          </>
        )}

        {activeTab === 'tasks' && (
          <>
            <label htmlFor="tasks-status-filter" className="sr-only">Status</label>
            <select id="tasks-status-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${SELECT_CLS} cursor-pointer`}>
              <option value="all">All statuses</option>
              <option value="assigned">Assigned</option>
              <option value="in progress">In Progress</option>
              <option value="under review">Under Review</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending</option>
            </select>
          </>
        )}
      </div>

      {/* Main Tab Content */}
      {activeTab === 'tasks' ? (
        loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-5">
            <CardSkeleton /><CardSkeleton />
          </div>
        ) : filteredTasks.length === 0 ? (
          <EmptyState title="No tasks found" hint="No tasks match the selected date / status filter." />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-5">
            {filteredTasks.map((task) => {
              const draftExists = hasLocalDraft(task.id);
              const isUnderReview = task.status === 'Under Review';
              const isApproved = task.status === 'Approved' || task.status === 'Completed';
              const isInProgress = task.status === 'In Progress';
              const isPending = task.status === 'Pending';
              const isAssigned = task.status === 'Assigned' || (!task.status);

              return (
                <div key={task.id} className={`${CARD_CLS} flex flex-col justify-between gap-4 p-5`}>
                  <div>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PRIORITY_STYLES[task.priority] || 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                        {task.priority} priority
                      </span>
                      <StatusPill status={task.status} />
                    </div>

                    <h3 className="font-display text-[16px] font-bold text-[#0B1B3A]">{task.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                      {task.description || 'No description provided.'}
                    </p>

                    {draftExists && !isUnderReview && !isApproved && (
                      <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                        <Save size={13} className="shrink-0" />
                        <span>Unsubmitted draft saved locally. Click Submit task to resume.</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-3 border-t border-slate-100 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                      <CalendarDays size={13} className="text-slate-400" />
                      Due: <span className="font-medium tabular-nums text-slate-700">{task.due_date ? new Date(task.due_date).toLocaleDateString() : 'Flexible'}</span>
                    </span>

                    <div className="flex items-center gap-2">
                      {isAssigned && !draftExists && (
                        <button type="button" onClick={() => handleOpenSubmission(task)} className={`${PRIMARY_BTN} w-full sm:w-auto`} title="Open completion report console">
                          <CheckCircle2 size={14} />
                          Mark as completed
                        </button>
                      )}

                      {(isInProgress || isPending || (isAssigned && draftExists)) && (
                        <button type="button" onClick={() => handleOpenSubmission(task)} className={`${PRIMARY_BTN} w-full sm:w-auto`} title="Open submission console and submit your work">
                          <Send size={14} />
                          Submit task
                        </button>
                      )}

                      {isUnderReview && (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-[11px] font-medium text-violet-700">
                          <Clock size={13} />
                          Under review · awaiting Admin/HR
                        </span>
                      )}

                      {isApproved && (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-700">
                          <CheckCircle2 size={13} />
                          Approved &amp; verified
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* Submission History Tab */
        <div className="flex flex-col gap-4">
          {filteredReports.length === 0 ? (
            <EmptyState title="No reports found" hint="No reports found for the selected filter." />
          ) : (
            filteredReports.map((rep) => {
              const isApproved = rep.status === 'Approved' || rep.task_status === 'Approved' || rep.task_status === 'Completed';
              const isRejected = rep.status === 'Rejected' || rep.task_status === 'Rejected';
              const isUnderReview = !isApproved && !isRejected;
              const displayStatus = isApproved ? 'Approved' : (isRejected ? 'Rejected' : 'Under Review');

              return (
                <div key={rep.id} className={CARD_CLS}>
                  <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-[15px] font-bold text-[#0B1B3A]">{rep.task_title || 'General Standup / Report'}</span>
                        <StatusPill status={displayStatus} />
                      </div>
                      <span className="text-[11px] text-slate-500">Submission ID: #{rep.id}</span>
                    </div>
                    <span className="text-[11px] tabular-nums text-slate-500">
                      {new Date(rep.created_at).toLocaleString()}
                    </span>
                  </div>

                  <div className="space-y-3 px-5 py-4">
                    <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700">{rep.report_text}</p>

                    {rep.admin_remarks ? (
                      <div className={`space-y-1 rounded-lg border px-4 py-3 text-xs ${isApproved ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : isRejected ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-sky-200 bg-sky-50 text-sky-900'}`}>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                          <MessageSquare size={14} />
                          <span>Admin &amp; HR remarks (from {rep.remarked_by_name || 'Management'}):</span>
                        </div>
                        <p className="leading-relaxed">{rep.admin_remarks}</p>
                      </div>
                    ) : isApproved ? (
                      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
                        <CheckCircle2 size={16} className="shrink-0" />
                        <span>Deliverable approved &amp; verified by Admin / HR {rep.remarked_by_name ? `(${rep.remarked_by_name})` : ''}.</span>
                      </div>
                    ) : isRejected ? (
                      <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                        <AlertTriangle size={16} className="shrink-0" />
                        <span>Submission rejected by Admin / HR. Please review instructions and submit an updated report.</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-4 py-3 text-xs font-medium text-violet-700">
                        <Clock size={14} className="shrink-0" />
                        <span>Under review · awaiting feedback and approval from Admin / HR.</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Submission dialog */}
      {selectedTaskForReport && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) setSelectedTaskForReport(null); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="task-submit-title" className="shm-menu flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">
            <div className="flex items-center justify-between gap-3 px-5 py-4 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <Send size={18} />
                </div>
                <div className="min-w-0">
                  <h3 id="task-submit-title" className="truncate font-display text-lg font-bold">{selectedTaskForReport.title}</h3>
                  <p className="text-xs text-slate-300">Task submission · your draft is saved as you type</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTaskForReport(null)}
                aria-label="Close (draft is preserved)"
                title="Close console (Draft is preserved)"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white ${FOCUS_CLS}`}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitReport} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                {modalError && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span>{modalError}</span>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor="task-report-text" className="text-xs font-semibold text-slate-700">
                      Work done summary <span className="text-rose-600">*</span>
                    </label>
                    {draftSavedTime && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Save size={11} className="text-emerald-600" />
                        Draft saved ({draftSavedTime})
                      </span>
                    )}
                  </div>
                  <textarea
                    id="task-report-text"
                    rows={7}
                    required
                    maxLength={5000}
                    value={reportText}
                    onChange={handleTextChange}
                    placeholder="Detail all features completed, test results, pull requests, repository branches, and artifacts..."
                    className="w-full resize-none rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-[13px] leading-relaxed text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
                  />
                  <div className="mt-1 text-right text-[11px] tabular-nums text-slate-400">{reportText.length}/5000</div>
                </div>
              </div>

              <div className="flex flex-col-reverse gap-3 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Sparkles size={12} className="text-violet-500" />
                  Status after submit: <strong className="font-semibold text-violet-700">Under Review</strong>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedTaskForReport(null)}
                    className={`inline-flex h-10 flex-1 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:flex-none ${FOCUS_CLS}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !reportText.trim()}
                    className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none ${FOCUS_CLS}`}
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        Submitting...
                      </>
                    ) : modalError ? (
                      <>
                        <RefreshCw size={15} />
                        Retry submission
                      </>
                    ) : (
                      <>
                        <Send size={15} />
                        Submit task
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
