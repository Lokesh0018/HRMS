import React, { useState, useEffect } from 'react';
import { 
  Calendar, Clock, FileText, Send, AlertCircle, 
  CheckCircle2, Loader2, Sparkles, User, ChevronRight, 
  CheckSquare, XCircle, RefreshCw, MessageSquare, Info
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { formatISTDate, formatISTDateTime, getIndianTodayStr } from '../../utils/timezone';

export default function LeaveRequests() {
  const { user } = useAuth();
  const { themeConfig } = useTheme();

  // Tabs: 'active' (Active / Pending Requests) | 'past' (Past Approved/Rejected Requests) | 'new' (New Request Form)
  const [activeTab, setActiveTab] = useState('active');

  const [activeRequests, setActiveRequests] = useState([]);
  const [pastRequests, setPastRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Form State
  const [form, setForm] = useState({
    reason: '',
    fromDate: getIndianTodayStr(),
    toDate: getIndianTodayStr(),
    reportingTime: '09:30 AM'
  });

  const TIME_OPTIONS = [
    '09:00 AM', '09:30 AM', '10:00 AM', '10:30 AM',
    '11:00 AM', '12:00 PM', '01:00 PM', '02:00 PM'
  ];

  useEffect(() => {
    fetchRequests();
  }, []);

  // Real-time leave request state synchronization
  useRealtimeEvent('leave-request:approved', (data) => {
    if (data?.requestId) {
      setActiveRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchRequests();
    } else {
      fetchRequests();
    }
    showFeedback('success', `🎉 Your leave request for ${formatISTDate(data.finalFromDate)} has been Approved!`);
  });

  useRealtimeEvent('leave-request:rejected', (data) => {
    if (data?.requestId) {
      setActiveRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchRequests();
    } else {
      fetchRequests();
    }
    showFeedback('info', `Notice: Your leave request for ${formatISTDate(data.finalFromDate)} was Declined.`);
  });

  useRealtimeEvent('leave-request:updated', () => {
    fetchRequests();
  });

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const data = await api.get('/requests/my');
      setActiveRequests(data.active || []);
      setPastRequests(data.past || []);
    } catch (err) {
      console.error('Error fetching leave requests:', err);
      showFeedback('error', err.message || 'Failed to load requests');
    } finally {
      setLoading(false);
    }
  };

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 5000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!form.reason.trim()) {
      showFeedback('error', 'Please describe the reason for your leave request.');
      return;
    }

    const start = new Date(form.fromDate);
    const end = new Date(form.toDate);
    if (start > end) {
      showFeedback('error', 'From Date cannot be after To Date.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post('/requests/leave', form);
      showFeedback('success', res.message || 'Leave request submitted successfully with status Pending!');
      
      const newReqObj = {
        id: res.requestId,
        user_id: user?.id,
        reason: form.reason.trim(),
        requested_from_date: form.fromDate,
        requested_to_date: form.toDate,
        final_from_date: form.fromDate,
        final_to_date: form.toDate,
        reporting_time: form.reportingTime,
        status: 'Pending',
        created_at: new Date().toISOString()
      };
      
      setActiveRequests(prev => [newReqObj, ...prev.filter(r => r.id !== newReqObj.id)]);
      
      setForm({
        reason: '',
        fromDate: getIndianTodayStr(),
        toDate: getIndianTodayStr(),
        reportingTime: '09:30 AM'
      });
      setActiveTab('active');
      fetchRequests();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to submit leave request');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-5xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-blue-400/15 via-indigo-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Calendar size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Personnel Operations
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Leave Requests & Approvals
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Submit formal leave applications, specify intended reporting times, and track administrative approvals in real time.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchRequests}
          className="p-3.5 rounded-2xl bg-white hover:bg-slate-50 text-slate-700 transition-all border border-slate-200 shadow-2xs cursor-pointer active:scale-95 relative z-10"
          title="Refresh Requests"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin text-cyan-600' : ''} />
        </button>
      </div>

      {feedback.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${
          feedback.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
        }`}>
          {feedback.type === 'error' ? <AlertCircle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Main Grid: Form + History Tabs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* Left Column: Submit Leave Request Form (5 Cols) */}
        <div className="lg:col-span-5 vibrant-glass-card p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Send size={18} style={{ color: themeConfig.primary }} />
            <h2 className="text-base font-bold text-slate-950">New Leave Application</h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            
            {/* Reason */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">Reason for Leave *</label>
              <textarea
                required
                rows={3}
                maxLength={1000}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="e.g. Medical appointment, family emergency, personal commitment..."
                className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-medium text-slate-900 shadow-2xs resize-none"
              />
            </div>

            {/* Date Range */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">From Date *</label>
                <input
                  type="date"
                  required
                  value={form.fromDate}
                  onChange={(e) => setForm({ ...form, fromDate: e.target.value })}
                  className="w-full p-2.5 bg-white border border-slate-200 focus:border-blue-600 rounded-xl outline-none font-bold text-slate-900 shadow-2xs cursor-pointer"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">To Date *</label>
                <input
                  type="date"
                  required
                  value={form.toDate}
                  min={form.fromDate}
                  onChange={(e) => setForm({ ...form, toDate: e.target.value })}
                  className="w-full p-2.5 bg-white border border-slate-200 focus:border-blue-600 rounded-xl outline-none font-bold text-slate-900 shadow-2xs cursor-pointer"
                />
              </div>
            </div>

            {/* Reporting Time */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">Reporting Time on Return *</label>
              <select
                required
                value={form.reportingTime}
                onChange={(e) => setForm({ ...form, reportingTime: e.target.value })}
                className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-bold text-slate-900 shadow-2xs cursor-pointer"
              >
                {TIME_OPTIONS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <span className="text-[10px] text-slate-400 mt-1 block">Expected punch-in time when returning back to office.</span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 text-white font-black rounded-2xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-101 active:scale-98 disabled:opacity-50"
              style={{ background: themeConfig.gradient }}
            >
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              <span>Submit Leave Request</span>
            </button>
          </form>
        </div>

        {/* Right Column: Active & Past Requests Tabs (7 Cols) */}
        <div className="lg:col-span-7 vibrant-glass-card p-6 sm:p-8 space-y-6">
          
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            {/* Tab Selector */}
            <div className="flex bg-slate-100 p-1 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTab('active')}
                className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'active' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Clock size={13} />
                <span>Active Requests ({activeRequests.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('past')}
                className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'past' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <CheckSquare size={13} />
                <span>Past Requests ({pastRequests.length})</span>
              </button>
            </div>

            <span className="text-xs font-mono font-bold text-slate-400">
              {activeTab === 'active' ? 'In Review' : 'History'}
            </span>
          </div>

          {/* ACTIVE REQUESTS TAB */}
          {activeTab === 'active' && (
            <div className="space-y-3">
              {loading ? (
                <div className="py-16 text-center text-slate-400 font-bold">
                  <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
                  <span>Loading active requests...</span>
                </div>
              ) : activeRequests.length === 0 ? (
                <div className="py-16 text-center text-slate-400 space-y-2">
                  <Calendar size={36} className="mx-auto text-slate-300" />
                  <p className="font-bold text-sm text-slate-600">No active leave requests.</p>
                  <p className="text-xs text-slate-400">Use the form on the left to submit a new leave application.</p>
                </div>
              ) : (
                activeRequests.map((req) => (
                  <div 
                    key={req.id}
                    className="p-4 bg-white/80 rounded-2xl border border-amber-200/80 shadow-xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200 uppercase tracking-wider inline-flex items-center gap-1">
                          <Clock size={10} />
                          <span>Pending Review</span>
                        </span>
                        <h3 className="text-sm font-bold text-slate-900 mt-1.5 break-anywhere">{req.reason}</h3>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {formatISTDateTime(req.created_at)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] bg-slate-50 p-3 rounded-xl border border-slate-100">
                      <div>
                        <span className="text-slate-400 block text-[10px] font-bold uppercase">From Date</span>
                        <strong className="text-slate-800 font-mono">{formatISTDate(req.requested_from_date)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px] font-bold uppercase">To Date</span>
                        <strong className="text-slate-800 font-mono">{formatISTDate(req.requested_to_date)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px] font-bold uppercase">Reporting Time</span>
                        <strong className="text-cyan-700 font-mono">{req.reporting_time}</strong>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* PAST REQUESTS TAB */}
          {activeTab === 'past' && (
            <div className="space-y-3">
              {loading ? (
                <div className="py-16 text-center text-slate-400 font-bold">
                  <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
                  <span>Loading past requests...</span>
                </div>
              ) : pastRequests.length === 0 ? (
                <div className="py-16 text-center text-slate-400 space-y-2">
                  <CheckSquare size={36} className="mx-auto text-slate-300" />
                  <p className="font-bold text-sm text-slate-600">No past leave requests.</p>
                  <p className="text-xs text-slate-400">Completed decisions (Approved / Rejected) will appear here.</p>
                </div>
              ) : (
                pastRequests.map((req) => {
                  const isApproved = req.status === 'Approved';

                  return (
                    <div 
                      key={req.id}
                      className={`p-4 bg-white/80 rounded-2xl border shadow-xs space-y-3 ${
                        isApproved ? 'border-emerald-200/80' : 'border-rose-200/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 ${
                            isApproved 
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                              : 'bg-rose-100 text-rose-800 border border-rose-200'
                          }`}>
                            {isApproved ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
                            <span>{req.status}</span>
                          </span>
                          <h3 className="text-sm font-bold text-slate-900 mt-1.5 break-anywhere">{req.reason}</h3>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          Decided: {formatISTDateTime(req.decision_at || req.updated_at)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] bg-slate-50 p-3 rounded-xl border border-slate-100">
                        <div>
                          <span className="text-slate-400 block text-[10px] font-bold uppercase">Approved From</span>
                          <strong className="text-slate-800 font-mono">{formatISTDate(req.final_from_date || req.requested_from_date)}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px] font-bold uppercase">Approved To</span>
                          <strong className="text-slate-800 font-mono">{formatISTDate(req.final_to_date || req.requested_to_date)}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px] font-bold uppercase">Reporting Time</span>
                          <strong className="text-cyan-700 font-mono">{req.reporting_time}</strong>
                        </div>
                      </div>

                      {req.hr_remark && (
                        <div className="p-3 bg-sky-50/70 border border-sky-200 rounded-xl text-xs space-y-0.5">
                          <span className="text-[10px] font-black text-sky-800 uppercase tracking-wider block">
                            HR Review Remark ({req.action_by_name || 'Management'}):
                          </span>
                          <p className="text-slate-800 font-medium italic break-anywhere">"{req.hr_remark}"</p>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

        </div>

      </div>

    </div>
  );
}
