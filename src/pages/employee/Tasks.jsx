import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare, Clock, CheckCircle2, AlertCircle, MessageSquare, Send, Filter,
  AlertTriangle, RefreshCw, Save, X, ListChecks, History, Inbox, CalendarDays
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  PageHeader, Card, Button, IconButton, Badge, Callout, EmptyState as UIEmptyState, Skeleton,
  Toolbar, FIELD, cn
} from '../../components/ui';

// ---------- module-level presentation helpers ----------

const FILTER_CLS = cn(FIELD.select, 'w-full sm:w-auto');

const STATUS_STYLES = {
  Approved: { label: 'Approved', tone: 'success' },
  Completed: { label: 'Approved', tone: 'success' },
  Rejected: { label: 'Rejected', tone: 'danger' },
  'Under Review': { label: 'Under Review', tone: 'info' },
  'In Progress': { label: 'In Progress', tone: 'brand' },
  Pending: { label: 'Pending', tone: 'warning' },
  Assigned: { label: 'Assigned', tone: 'neutral' },
};

function StatusPill({ status }) {
  const s = STATUS_STYLES[status] || STATUS_STYLES.Assigned;
  return <Badge tone={s.tone} dot>{s.label}</Badge>;
}

// High / Urgent = danger, Medium = warning (gold), Low / other = neutral
const PRIORITY_TONES = {
  Urgent: 'danger',
  High: 'danger',
  Medium: 'warning',
};

function EmptyState({ title, hint }) {
  return (
    <Card>
      <UIEmptyState icon={Inbox} title={title} description={hint} />
    </Card>
  );
}

function CardSkeleton() {
  return (
    <Card className="space-y-3 p-5">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-8 w-1/3" />
    </Card>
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
    cn(
      'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150',
      'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
      active ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
    );
  const tabChip = (active) =>
    cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', active ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3');

  return (
    <div className="flex flex-col gap-6">

      <PageHeader
        eyebrow={user?.role === 'Intern' ? 'Intern deliverables & milestones' : 'Employee workflow & deliverables'}
        title="My tasks"
        description="Manage assigned deliverables, submit work summaries, and see Admin & HR reviews."
        actions={
          <Button icon={Send} onClick={() => handleOpenSubmission(null)} className="w-full sm:w-auto">
            Submit work report
          </Button>
        }
        tabs={
          <div className="max-w-full overflow-x-auto">
            <div className="inline-flex items-center gap-0.5 rounded-control bg-muted p-0.5" role="tablist" aria-label="Task views">
              <button type="button" role="tab" aria-selected={activeTab === 'tasks'} onClick={() => setActiveTab('tasks')} className={tabBtn(activeTab === 'tasks')}>
                <ListChecks size={14} aria-hidden="true" />
                Assigned tasks
                <span className={tabChip(activeTab === 'tasks')}>{filteredTasks.length}</span>
              </button>
              <button type="button" role="tab" aria-selected={activeTab === 'reports'} onClick={() => setActiveTab('reports')} className={tabBtn(activeTab === 'reports')}>
                <History size={14} aria-hidden="true" />
                Submissions &amp; remarks
                <span className={tabChip(activeTab === 'reports')}>{filteredReports.length}</span>
              </button>
            </div>
          </div>
        }
      />

      {/* Messages */}
      {message.text && (
        <Callout
          tone={message.type === 'error' ? 'danger' : message.type === 'info' ? 'info' : 'success'}
          icon={message.type === 'error' ? AlertTriangle : CheckCircle2}
        >
          {message.text}
        </Callout>
      )}

      {/* Filter toolbar */}
      <Card>
        <Toolbar className="border-b-0">
          <span className="mr-1 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-3">
            <Filter size={14} aria-hidden="true" />
            Filters
          </span>
          <label htmlFor="tasks-date-filter" className="sr-only">Timeline</label>
          <select id="tasks-date-filter" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className={FILTER_CLS}>
            <option value="all">All time</option>
            <option value="today">Today</option>
            <option value="7days">Last 7 days</option>
            <option value="1month">Last 1 month</option>
            <option value="specific">Specific date</option>
          </select>

          {dateFilter === 'specific' && (
            <>
              <label htmlFor="tasks-specific-date" className="sr-only">Specific date</label>
              <input id="tasks-specific-date" type="date" value={specificDate} onChange={(e) => setSpecificDate(e.target.value)} className={cn(FIELD.input, 'w-full sm:w-auto')} />
            </>
          )}

          {activeTab === 'tasks' && (
            <>
              <label htmlFor="tasks-status-filter" className="sr-only">Status</label>
              <select id="tasks-status-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={FILTER_CLS}>
                <option value="all">All statuses</option>
                <option value="assigned">Assigned</option>
                <option value="in progress">In Progress</option>
                <option value="under review">Under Review</option>
                <option value="approved">Approved</option>
                <option value="pending">Pending</option>
              </select>
            </>
          )}
        </Toolbar>
      </Card>

      {/* Main Tab Content */}
      {activeTab === 'tasks' ? (
        loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CardSkeleton /><CardSkeleton />
          </div>
        ) : filteredTasks.length === 0 ? (
          <EmptyState title="No tasks found" hint="No tasks match the selected date / status filter." />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredTasks.map((task) => {
              const draftExists = hasLocalDraft(task.id);
              const isUnderReview = task.status === 'Under Review';
              const isApproved = task.status === 'Approved' || task.status === 'Completed';
              const isInProgress = task.status === 'In Progress';
              const isPending = task.status === 'Pending';
              const isAssigned = task.status === 'Assigned' || (!task.status);

              return (
                <Card as="article" key={task.id} className="justify-between">
                  <div className="p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <Badge tone={PRIORITY_TONES[task.priority] || 'neutral'}>
                        {task.priority} priority
                      </Badge>
                      <StatusPill status={task.status} />
                    </div>

                    <h3 className="font-display text-[15px] font-semibold leading-6 text-ink">{task.title}</h3>
                    <p className="mt-1 text-[13px] leading-5 text-ink-3">
                      {task.description || 'No description provided.'}
                    </p>

                    {draftExists && !isUnderReview && !isApproved && (
                      <div className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-subtle px-3 py-2 text-xs font-medium text-ink-2">
                        <Save size={13} className="shrink-0 text-brand-500" aria-hidden="true" />
                        <span>Unsubmitted draft saved locally. Click Submit task to resume.</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-3 border-t border-line px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
                      <CalendarDays size={13} aria-hidden="true" />
                      Due: <span className="font-medium tabular-nums text-ink-2">{task.due_date ? new Date(task.due_date).toLocaleDateString() : 'Flexible'}</span>
                    </span>

                    <div className="flex items-center gap-2">
                      {isAssigned && !draftExists && (
                        <Button size="sm" icon={CheckCircle2} onClick={() => handleOpenSubmission(task)} className="w-full sm:w-auto" title="Open completion report console">
                          Mark as completed
                        </Button>
                      )}

                      {(isInProgress || isPending || (isAssigned && draftExists)) && (
                        <Button size="sm" icon={Send} onClick={() => handleOpenSubmission(task)} className="w-full sm:w-auto" title="Open submission console and submit your work">
                          Submit task
                        </Button>
                      )}

                      {isUnderReview && (
                        <Badge tone="info" icon={Clock}>Under review · awaiting Admin/HR</Badge>
                      )}

                      {isApproved && (
                        <Badge tone="success" icon={CheckCircle2}>Approved &amp; verified</Badge>
                      )}
                    </div>
                  </div>
                </Card>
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
              const displayStatus = isApproved ? 'Approved' : (isRejected ? 'Rejected' : 'Under Review');

              return (
                <Card as="article" key={rep.id}>
                  <div className="flex flex-col gap-2 border-b border-line px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-[15px] font-semibold leading-6 text-ink">{rep.task_title || 'General Standup / Report'}</h3>
                        <StatusPill status={displayStatus} />
                      </div>
                      <p className="mt-0.5 text-xs text-ink-3">Submission ID: #{rep.id}</p>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-ink-3">
                      {new Date(rep.created_at).toLocaleString()}
                    </span>
                  </div>

                  <div className="space-y-3 p-5">
                    <p className="whitespace-pre-wrap text-sm leading-6 text-ink-2">{rep.report_text}</p>

                    {rep.admin_remarks ? (
                      <Callout
                        tone={isApproved ? 'success' : isRejected ? 'danger' : 'info'}
                        icon={MessageSquare}
                        title={`Admin & HR remarks (from ${rep.remarked_by_name || 'Management'}):`}
                      >
                        {rep.admin_remarks}
                      </Callout>
                    ) : isApproved ? (
                      <Callout tone="success" icon={CheckCircle2}>
                        Deliverable approved &amp; verified by Admin / HR {rep.remarked_by_name ? `(${rep.remarked_by_name})` : ''}.
                      </Callout>
                    ) : isRejected ? (
                      <Callout tone="danger" icon={AlertTriangle}>
                        Submission rejected by Admin / HR. Please review instructions and submit an updated report.
                      </Callout>
                    ) : (
                      <Callout tone="neutral" icon={Clock}>
                        Under review · awaiting feedback and approval from Admin / HR.
                      </Callout>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Submission dialog */}
      {selectedTaskForReport && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) setSelectedTaskForReport(null); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="task-submit-title" className="shm-menu flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-pop sm:max-w-[640px] sm:rounded-card">
            <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                  <CheckSquare size={18} />
                </span>
                <div className="min-w-0">
                  <h3 id="task-submit-title" className="truncate font-display text-base font-semibold leading-6 text-ink">{selectedTaskForReport.title}</h3>
                  <p className="mt-0.5 text-[13px] leading-5 text-ink-3">Task submission · your draft is saved as you type</p>
                </div>
              </div>
              <IconButton
                icon={X}
                size="sm"
                onClick={() => setSelectedTaskForReport(null)}
                label="Close (draft is preserved)"
              />
            </div>

            <form onSubmit={handleSubmitReport} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
                {modalError && (
                  <Callout tone="danger" icon={AlertCircle}>{modalError}</Callout>
                )}

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor="task-report-text" className="text-[13px] font-medium text-ink-2">
                      Work done summary <span className="text-danger-600" aria-hidden="true">*</span>
                    </label>
                    {draftSavedTime && (
                      <span className="inline-flex items-center gap-1 text-xs text-ink-3">
                        <Save size={12} className="text-success-600" aria-hidden="true" />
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
                    className={cn(FIELD.textarea, 'resize-none')}
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-ink-3">
                    <span>Include links, branches and test results where relevant.</span>
                    <span className="tabular-nums">{reportText.length}/5000</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col-reverse gap-3 border-t border-line bg-subtle px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="inline-flex items-center gap-2 text-xs text-ink-3">
                  Status after submit: <Badge tone="info" size="xs">Under Review</Badge>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => setSelectedTaskForReport(null)}
                    className="flex-1 sm:flex-none"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={submitting || !reportText.trim()}
                    loading={submitting}
                    icon={modalError ? RefreshCw : Send}
                    className="flex-1 sm:flex-none"
                  >
                    {submitting ? 'Submitting...' : modalError ? 'Retry submission' : 'Submit task'}
                  </Button>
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
