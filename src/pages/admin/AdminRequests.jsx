import React, { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  Inbox, Calendar, Clock, CheckCircle, XCircle,
  Search, Filter, Edit3, X, RefreshCw, AlertCircle,
  Loader2, MessageSquare, CheckCircle2, Sparkles, User,
  CheckSquare, ChevronRight, ShieldCheck, ArrowRight,
  UserCheck, AlertTriangle, MapPin, ExternalLink, Navigation
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { formatISTDate, formatISTTime, formatISTDateTime, getIndianTodayStr } from '../../utils/timezone';

export default function AdminRequests() {
  const { user, token } = useAuth();
  const { themeConfig } = useTheme();
  const location = useLocation();

  const isAdmin = user?.role === 'Admin';
  const isHR = user?.role === 'HR';
  const isPrivileged = isAdmin || isHR;

  // Category: 'attendance' (Late Punch / Early Check-out - Admin & HR) | 'leave' (Leave Requests - Admin & HR) | 'field' (Field Visit Requests - Admin Only)
  const resolveInitialCategory = () => {
    try {
      const params = new URLSearchParams(location.search);
      const cat = (params.get('tab') || params.get('category') || location.state?.category || location.state?.tab || '').toLowerCase();
      if (cat === 'leave' || cat === 'leaves' || cat === 'leave-requests' || cat === 'leave_requests') return 'leave';
      if (cat === 'field' || cat === 'field-visit' || cat === 'field_visit' || cat === 'fieldvisit' || cat === 'field-requests') return 'field';
      if (cat === 'attendance' || cat === 'attendance-requests' || cat === 'attendance_requests') return 'attendance';
    } catch (e) {}
    return 'attendance';
  };

  const [requestCategory, setRequestCategory] = useState(resolveInitialCategory);

  // Sync requestCategory whenever location search or state changes
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const cat = (params.get('tab') || params.get('category') || location.state?.category || location.state?.tab || '').toLowerCase();
    if (cat === 'leave' || cat === 'leaves' || cat === 'leave-requests' || cat === 'leave_requests') {
      setRequestCategory('leave');
    } else if (cat === 'field' || cat === 'field-visit' || cat === 'field_visit' || cat === 'fieldvisit' || cat === 'field-requests') {
      if (isAdmin) setRequestCategory('field');
    } else if (cat === 'attendance' || cat === 'attendance-requests' || cat === 'attendance_requests') {
      setRequestCategory('attendance');
    }
  }, [location.search, location.state, isAdmin]);

  // If user is not Admin and currently on 'field', fallback to 'attendance'
  useEffect(() => {
    if (!isAdmin && requestCategory === 'field') {
      setRequestCategory('attendance');
    }
  }, [isAdmin, requestCategory]);

  // Tabs: 'active' (Pending Requests) | 'past' (Approved, Rejected, Completed)
  const [activeTab, setActiveTab] = useState('active');

  // Attendance Requests Data
  const [activeAttRequests, setActiveAttRequests] = useState([]);
  const [pastAttRequests, setPastAttRequests] = useState([]);

  // Leave Requests Data
  const [activeLeaveRequests, setActiveLeaveRequests] = useState([]);
  const [pastLeaveRequests, setPastLeaveRequests] = useState([]);

  // Field Visit Requests Data (Admin Only)
  const [activeFieldRequests, setActiveFieldRequests] = useState([]);
  const [pastFieldRequests, setPastFieldRequests] = useState([]);

  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Filters for Past Requests
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('all'); // 'all' | '7days' | 'month' | 'date'
  const [specificDate, setSpecificDate] = useState(getIndianTodayStr());

  // Attendance Decision Modal State
  const [attModal, setAttModal] = useState({
    isOpen: false,
    request: null,
    status: 'Approved',
    adminRemarks: ''
  });

  // Leave Decision Modal State
  const [leaveModal, setLeaveModal] = useState({
    isOpen: false,
    request: null,
    status: 'Approved', // 'Approved' | 'Rejected'
    finalFromDate: '',
    finalToDate: '',
    reportingTime: '',
    hrRemark: ''
  });

  // Field Visit Decision Modal State (Admin Only)
  const [fieldModal, setFieldModal] = useState({
    isOpen: false,
    request: null,
    status: 'Approved',
    adminRemarks: ''
  });

  const TIME_OPTIONS = [
    '09:00 AM', '09:30 AM', '10:00 AM', '10:30 AM',
    '11:00 AM', '12:00 PM', '01:00 PM', '02:00 PM'
  ];

  useEffect(() => {
    fetchAllData();
  }, [isAdmin]);

  // WebSocket Real-Time Synchronization Listeners (Newest always on top with deduplication)
  useRealtimeEvent('request:created', (data) => {
    if (data?.request) {
      setActiveAttRequests(prev => [data.request, ...prev.filter(r => r.id !== data.request.id)]);
    }
    fetchActiveAttRequests();
  }, [isAdmin]);

  useRealtimeEvent('request:approved', (data) => {
    if (data?.requestId) {
      setActiveAttRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastAttRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('request:rejected', (data) => {
    if (data?.requestId) {
      setActiveAttRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastAttRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('request:updated', () => { fetchAllData(); }, [isAdmin]);

  useRealtimeEvent('field-request:created', (data) => {
    if (data?.request) {
      setActiveFieldRequests(prev => [data.request, ...prev.filter(r => r.id !== data.request.id)]);
    }
    fetchActiveFieldRequests();
    if (isAdmin) {
      setFeedback({
        type: 'success',
        text: `🔔 New Field Visit Request submitted: ${data.request?.employee_name || 'Employee'} for ${data.request?.client_name || 'Client'}.`
      });
    }
  }, [isAdmin]);

  useRealtimeEvent('field-request:approved', (data) => {
    if (data?.requestId) {
      setActiveFieldRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastFieldRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('field-request:rejected', (data) => {
    if (data?.requestId) {
      setActiveFieldRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastFieldRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('field-request:updated', () => { fetchAllData(); }, [isAdmin]);

  useRealtimeEvent('leave-request:created', (data) => {
    if (data?.request) {
      setActiveLeaveRequests(prev => [data.request, ...prev.filter(r => r.id !== data.request.id)]);
    }
    fetchActiveLeaveRequests();
  }, [isAdmin]);

  useRealtimeEvent('leave-request:approved', (data) => {
    if (data?.requestId) {
      setActiveLeaveRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastLeaveRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('leave-request:rejected', (data) => {
    if (data?.requestId) {
      setActiveLeaveRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastLeaveRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('leave-request:updated', () => { fetchAllData(); }, [isAdmin]);

  // Real-Time Requests SSE Stream for Fallback Compatibility
  useEffect(() => {
    if (!user) return;

    let eventSource = null;
    try {
      const sseUrl = `/api/requests/realtime-stream`;
      eventSource = new EventSource(sseUrl);

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          fetchAllData();
          if (isAdmin && data.type === 'FIELD_VISIT_REQUEST_CREATED') {
            setFeedback({
              type: 'success',
              text: `🔔 New Field Visit Request submitted: ${data.request?.employee_name || 'Employee'} for ${data.request?.client_name || 'Client'}.`
            });
          }
        } catch (e) {}
      };
    } catch (err) {
      console.warn('Admin requests SSE stream notice:', err.message);
    }

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [user, isAdmin]);

  useEffect(() => {
    if (activeTab === 'past') {
      if (requestCategory === 'leave') {
        fetchPastLeaveRequests();
      } else if (requestCategory === 'field' && isAdmin) {
        fetchPastFieldRequests();
      } else {
        fetchPastAttRequests();
      }
    }
  }, [dateFilter, specificDate, activeTab, requestCategory, isAdmin]);

  const fetchAllData = async () => {
    setLoading(true);
    const promises = [
      fetchActiveAttRequests(),
      fetchPastAttRequests(),
      fetchActiveLeaveRequests(),
      fetchPastLeaveRequests()
    ];
    if (isAdmin) {
      promises.push(
        fetchActiveFieldRequests(),
        fetchPastFieldRequests()
      );
    }
    await Promise.all(promises);
    setLoading(false);
  };

  const fetchActiveAttRequests = async () => {
    try {
      const data = await api.get('/requests/attendance/admin/active');
      setActiveAttRequests(data.activeRequests || []);
    } catch (err) {
      console.warn('Error fetching active attendance requests:', err.message);
    }
  };

  const fetchPastAttRequests = async () => {
    try {
      let url = `/requests/attendance/admin/past?dateFilter=${dateFilter}`;
      if (dateFilter === 'date' && specificDate) {
        url += `&specificDate=${specificDate}`;
      }
      if (searchTerm.trim()) {
        url += `&search=${encodeURIComponent(searchTerm.trim())}`;
      }
      const data = await api.get(url);
      setPastAttRequests(data.pastRequests || []);
    } catch (err) {
      console.warn('Error fetching past attendance requests:', err.message);
    }
  };

  const fetchActiveLeaveRequests = async () => {
    try {
      const data = await api.get('/requests/admin/active');
      setActiveLeaveRequests(data.activeRequests || []);
    } catch (err) {
      console.warn('Error fetching active leave requests:', err.message);
    }
  };

  const fetchPastLeaveRequests = async () => {
    try {
      let url = `/requests/admin/past?dateFilter=${dateFilter}`;
      if (dateFilter === 'date' && specificDate) {
        url += `&specificDate=${specificDate}`;
      }
      if (searchTerm.trim()) {
        url += `&search=${encodeURIComponent(searchTerm.trim())}`;
      }
      const data = await api.get(url);
      setPastLeaveRequests(data.pastRequests || []);
    } catch (err) {
      console.warn('Error fetching past leave requests:', err.message);
    }
  };

  const fetchActiveFieldRequests = async () => {
    try {
      const data = await api.get('/requests/field-visit/admin/active');
      setActiveFieldRequests(data.activeRequests || []);
    } catch (err) {
      console.warn('Error fetching active field requests:', err.message);
    }
  };

  const fetchPastFieldRequests = async () => {
    try {
      let url = `/requests/field-visit/admin/past?dateFilter=${dateFilter}`;
      if (dateFilter === 'date' && specificDate) {
        url += `&specificDate=${specificDate}`;
      }
      if (searchTerm.trim()) {
        url += `&search=${encodeURIComponent(searchTerm.trim())}`;
      }
      const data = await api.get(url);
      setPastFieldRequests(data.pastRequests || []);
    } catch (err) {
      console.warn('Error fetching past field requests:', err.message);
    }
  };

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 5000);
  };

  // -------------------------------------------------------------
  // Attendance Request Decisions (Admin & HR)
  // -------------------------------------------------------------
  const openAttDecisionModal = (req, targetStatus) => {
    const approverName = user?.full_name?.trim() || (isAdmin ? 'Admin' : 'HR');
    setAttModal({
      isOpen: true,
      request: req,
      status: targetStatus,
      adminRemarks: targetStatus === 'Approved' ? `Approved by ${approverName}.` : `Declined by ${approverName}.`
    });
  };

  const handleAttDecisionSubmit = async (e) => {
    e.preventDefault();
    const { request, status, adminRemarks } = attModal;
    if (!request) return;

    setActionLoadingId(request.id);
    try {
      const res = await api.put(`/requests/attendance/${request.id}/decision`, {
        status,
        adminRemarks: adminRemarks.trim()
      });

      showFeedback('success', res.message || `Attendance request marked as ${status}!`);
      setAttModal({ ...attModal, isOpen: false, request: null });

      fetchActiveAttRequests();
      fetchPastAttRequests();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update attendance request decision');
    } finally {
      setActionLoadingId(null);
    }
  };

  // -------------------------------------------------------------
  // Leave Request Decisions (HR & Admin)
  // -------------------------------------------------------------
  const openLeaveDecisionModal = (req, targetStatus) => {
    const fromStr = req.requested_from_date ? new Date(req.requested_from_date).toISOString().slice(0, 10) : '';
    const toStr = req.requested_to_date ? new Date(req.requested_to_date).toISOString().slice(0, 10) : '';

    setLeaveModal({
      isOpen: true,
      request: req,
      status: targetStatus,
      finalFromDate: fromStr,
      finalToDate: toStr,
      reportingTime: req.reporting_time || '09:30 AM',
      hrRemark: targetStatus === 'Approved' ? 'Approved. Please report on schedule.' : 'Unable to approve due to sprint schedule requirements.'
    });
  };

  const handleLeaveDecisionSubmit = async (e) => {
    e.preventDefault();
    const { request, status, finalFromDate, finalToDate, reportingTime, hrRemark } = leaveModal;
    if (!request) return;

    const start = new Date(finalFromDate);
    const end = new Date(finalToDate);
    if (start > end) {
      showFeedback('error', 'Approved From Date cannot be after Approved To Date.');
      return;
    }

    setActionLoadingId(request.id);
    try {
      const res = await api.put(`/requests/leave/${request.id}/decision`, {
        status,
        finalFromDate,
        finalToDate,
        reportingTime,
        hrRemark: hrRemark.trim()
      });

      showFeedback('success', res.message || `Leave request ${status} successfully!`);
      setLeaveModal({ ...leaveModal, isOpen: false, request: null });

      fetchActiveLeaveRequests();
      fetchPastLeaveRequests();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update leave request');
    } finally {
      setActionLoadingId(null);
    }
  };

  // -------------------------------------------------------------
  // Field Visit Decisions (HR & Admin)
  // -------------------------------------------------------------
  const openFieldDecisionModal = (req, targetStatus) => {
    setFieldModal({
      isOpen: true,
      request: req,
      status: targetStatus,
      adminRemarks: targetStatus === 'Approved' ? 'Approved for client field visit.' : 'Field visit request declined.'
    });
  };

  const handleFieldDecisionSubmit = async (e) => {
    e.preventDefault();
    const { request, status, adminRemarks } = fieldModal;
    if (!request) return;

    setActionLoadingId(request.id);
    try {
      const res = await api.put(`/requests/field-visit/${request.id}/decision`, {
        status,
        adminRemarks: adminRemarks.trim()
      });

      showFeedback('success', res.message || `Field Visit marked as ${status}!`);
      setFieldModal({ ...fieldModal, isOpen: false, request: null });

      fetchActiveFieldRequests();
      fetchPastFieldRequests();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update field visit decision');
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-6xl mx-auto pb-12">

      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-purple-500/15 via-blue-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Inbox size={20} />
            </div>
            <span className="text-xs font-extrabold uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Authorization Dispatcher
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Request Management Console
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1">
            Review and authorize Attendance Exceptions (Late Punch / Early Check-out), Leave Requests, and Field Visits.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchAllData}
          disabled={loading}
          className="px-4 py-2.5 rounded-2xl bg-white border border-slate-200 text-slate-700 font-bold text-xs flex items-center gap-2 hover:bg-slate-50 shadow-xs cursor-pointer relative z-10"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-start gap-2.5 shadow-sm animate-in fade-in ${
          feedback.type === 'error' ? 'bg-rose-50 text-rose-800 border border-rose-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
        }`}>
          {feedback.type === 'error' ? <AlertCircle size={18} className="shrink-0 text-rose-600 mt-0.5" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600 mt-0.5" />}
          <span className="leading-relaxed">{feedback.text}</span>
        </div>
      )}

      {/* Primary Category Switcher — Attendance & Leave for Admin & HR | Field Visit for Admin Only */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Attendance Requests (Admin & HR) */}
        <button
          type="button"
          onClick={() => setRequestCategory('attendance')}
          className={`px-6 py-3.5 rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2.5 transition-all cursor-pointer shadow-sm ${
            requestCategory === 'attendance'
              ? 'bg-slate-950 text-cyan-300 shadow-md ring-2 ring-cyan-400/30'
              : 'bg-white/80 hover:bg-white text-slate-600 border border-slate-200'
          }`}
        >
          <Clock size={16} className={requestCategory === 'attendance' ? 'text-cyan-300' : 'text-slate-400'} />
          <span>Attendance Requests (Late Punch / Early Check-out)</span>
          {activeAttRequests.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500 text-white">
              {activeAttRequests.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setRequestCategory('leave')}
          className={`px-6 py-3.5 rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2.5 transition-all cursor-pointer shadow-sm ${
            requestCategory === 'leave'
              ? 'bg-slate-950 text-indigo-300 shadow-md ring-2 ring-indigo-400/30'
              : 'bg-white/80 hover:bg-white text-slate-600 border border-slate-200'
          }`}
        >
          <Calendar size={16} className={requestCategory === 'leave' ? 'text-indigo-300' : 'text-slate-400'} />
          <span>Leave Requests</span>
          {activeLeaveRequests.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-500 text-white">
              {activeLeaveRequests.length}
            </span>
          )}
        </button>

        {/* Field Visit Requests (ADMIN ONLY - Hidden from HR) */}
        {isAdmin && (
          <button
            type="button"
            onClick={() => setRequestCategory('field')}
            className={`px-6 py-3.5 rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2.5 transition-all cursor-pointer shadow-sm ${
              requestCategory === 'field'
                ? 'bg-slate-950 text-emerald-300 shadow-md ring-2 ring-emerald-400/30'
                : 'bg-white/80 hover:bg-white text-slate-600 border border-slate-200'
            }`}
          >
            <MapPin size={16} className={requestCategory === 'field' ? 'text-emerald-300' : 'text-slate-400'} />
            <span>Field Visit Requests</span>
            {activeFieldRequests.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500 text-white">
                {activeFieldRequests.length}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Sub Tabs: Active (Pending) vs Past */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('active')}
          className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'active'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
          }`}
        >
          <Clock size={14} />
          <span>Pending Approvals</span>
          {requestCategory === 'attendance' && activeAttRequests.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-white/20 text-white font-black">
              {activeAttRequests.length}
            </span>
          )}
          {requestCategory === 'leave' && activeLeaveRequests.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-white/20 text-white font-black">
              {activeLeaveRequests.length}
            </span>
          )}
          {requestCategory === 'field' && activeFieldRequests.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-white/20 text-white font-black">
              {activeFieldRequests.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('past')}
          className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'past'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
          }`}
        >
          <CheckCircle size={14} />
          <span>Decision History</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 1. ATTENDANCE REQUESTS VIEW */}
      {/* ========================================================================= */}
      {requestCategory === 'attendance' && (
        <div className="space-y-6">
          {activeTab === 'active' ? (
            activeAttRequests.length === 0 ? (
              <div className="vibrant-glass-card p-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
                  <CheckCircle2 size={24} />
                </div>
                <h3 className="font-extrabold text-slate-800 text-base">All Caught Up!</h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  There are no pending Late Punch-In or Early Check-Out requests awaiting Admin/HR review.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeAttRequests.map((req) => {
                  const isOwnerHR = req.employee_role === 'HR';
                  const isSelf = req.user_id === user?.id;
                  // Admin can approve all except self; HR can only approve Staff/Intern/Accountant (not HR, not self)
                  const canApprove = isAdmin ? !isSelf : (user?.role === 'HR' && !isOwnerHR && !isSelf);

                  return (
                    <div key={req.id} className="vibrant-glass-card p-6 space-y-4 border-l-4 border-l-purple-500 shadow-md">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-purple-500 to-indigo-600 text-white font-black flex items-center justify-center text-sm shadow-sm">
                            {req.employee_name ? req.employee_name.charAt(0).toUpperCase() : 'U'}
                          </div>
                          <div>
                            <h4 className="font-black text-slate-950 text-sm">{req.employee_name}</h4>
                            <span className="text-[11px] font-mono text-slate-400 block font-bold">
                              {req.employee_id} • {req.employee_role}
                            </span>
                          </div>
                        </div>

                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          req.type === 'Late Punch-In' ? 'bg-amber-100 text-amber-900 border border-amber-200' : 'bg-purple-100 text-purple-900 border border-purple-200'
                        }`}>
                          {req.type}
                        </span>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between text-slate-600">
                          <span className="font-bold">Requested Date & Time:</span>
                          <span className="font-mono font-black text-slate-900">
                            {formatISTDate(req.date)} at {req.requested_time}
                          </span>
                        </div>
                        {req.created_at && (
                          <div className="flex items-center justify-between text-slate-500 text-[11px]">
                            <span className="font-semibold">Submitted:</span>
                            <span className="font-mono font-medium">{formatISTDateTime(req.created_at)}</span>
                          </div>
                        )}
                        <div className="text-slate-700 font-medium leading-relaxed pt-1 break-anywhere">
                          <strong>Reason:</strong> "{req.reason}"
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                        {canApprove ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openAttDecisionModal(req, 'Rejected')}
                              disabled={actionLoadingId === req.id}
                              className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <XCircle size={14} />
                              <span>Reject</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openAttDecisionModal(req, 'Approved')}
                              disabled={actionLoadingId === req.id}
                              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 shadow-sm transition-all hover:scale-102 cursor-pointer"
                            >
                              <CheckCircle size={14} />
                              <span>Approve Request</span>
                            </button>
                          </>
                        ) : (
                          <span className="px-3.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-1.5">
                            <ShieldCheck size={14} className="text-amber-600" />
                            <span>{isOwnerHR ? 'Admin Approval Required' : 'Self-Approval Forbidden'}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="vibrant-glass-card p-6 space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="relative flex-1 max-w-sm">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchPastAttRequests()}
                    placeholder="Search by name or ID..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
                  >
                    <option value="all">All Time</option>
                    <option value="7days">Past 7 Days</option>
                    <option value="month">Past 30 Days</option>
                    <option value="date">Specific Date</option>
                  </select>

                  {dateFilter === 'date' && (
                    <input
                      type="date"
                      value={specificDate}
                      onChange={(e) => setSpecificDate(e.target.value)}
                      className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                    />
                  )}
                </div>
              </div>

              {pastAttRequests.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 font-bold">
                  No past attendance decisions found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-wider text-slate-400">
                        <th className="pb-3">Employee</th>
                        <th className="pb-3">Type</th>
                        <th className="pb-3">Requested Time</th>
                        <th className="pb-3">Reason</th>
                        <th className="pb-3">Status</th>
                        <th className="pb-3">Decision Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pastAttRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/50">
                          <td className="py-3 font-bold text-slate-900">
                            <div>{req.employee_name}</div>
                            <span className="text-[10px] font-mono text-slate-400">{req.employee_id}</span>
                          </td>
                          <td className="py-3 font-bold text-slate-700">{req.type}</td>
                          <td className="py-3 font-mono font-bold text-slate-800">
                            {formatISTDate(req.date)} ({req.requested_time})
                          </td>
                          <td className="py-3 text-slate-600 max-w-xs truncate">{req.reason}</td>
                          <td className="py-3">
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                              req.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' :
                              req.status === 'Completed' ? 'bg-blue-100 text-blue-800' :
                              'bg-rose-100 text-rose-800'
                            }`}>
                              {req.status}
                            </span>
                          </td>
                          <td className="py-3 text-slate-500 italic text-[11px]">
                            {req.admin_remarks || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. LEAVE REQUESTS VIEW */}
      {/* ========================================================================= */}
      {requestCategory === 'leave' && (
        <div className="space-y-6">
          {activeTab === 'active' ? (
            activeLeaveRequests.length === 0 ? (
              <div className="vibrant-glass-card p-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
                  <CheckCircle2 size={24} />
                </div>
                <h3 className="font-extrabold text-slate-800 text-base">All Caught Up!</h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  There are no pending Leave Requests awaiting HR/Admin review.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeLeaveRequests.map((req) => (
                  <div key={req.id} className="vibrant-glass-card p-6 space-y-4 border-l-4 border-l-blue-500 shadow-md">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white font-black flex items-center justify-center text-sm shadow-sm">
                          {req.employee_name ? req.employee_name.charAt(0).toUpperCase() : 'U'}
                        </div>
                        <div>
                          <h4 className="font-black text-slate-950 text-sm">{req.employee_name}</h4>
                          <span className="text-[11px] font-mono text-slate-400 block font-bold">
                            {req.employee_id} • {req.employee_role}
                          </span>
                        </div>
                      </div>

                      <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-900 border border-blue-200">
                        Leave Request
                      </span>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-slate-600">
                        <span className="font-bold">Duration:</span>
                        <span className="font-mono font-black text-slate-900">
                          {formatISTDate(req.requested_from_date)} → {formatISTDate(req.requested_to_date)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600">
                        <span className="font-bold">Reporting Time:</span>
                        <span className="font-mono font-bold text-slate-800">{req.reporting_time}</span>
                      </div>
                      {req.created_at && (
                        <div className="flex items-center justify-between text-slate-500 text-[11px]">
                          <span className="font-semibold">Submitted:</span>
                          <span className="font-mono font-medium">{formatISTDateTime(req.created_at)}</span>
                        </div>
                      )}
                      <div className="text-slate-700 font-medium leading-relaxed pt-1 break-anywhere">
                        <strong>Reason:</strong> "{req.reason}"
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                      {(!isAdmin && req.employee_role === 'HR') ? (
                        <div className="flex items-center gap-2 text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 px-3.5 py-2 rounded-xl">
                          <Clock size={14} className="text-amber-600 shrink-0" />
                          <span>Pending Super Admin Review (HR Leave)</span>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openLeaveDecisionModal(req, 'Rejected')}
                            disabled={actionLoadingId === req.id}
                            className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <XCircle size={14} />
                            <span>Reject</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openLeaveDecisionModal(req, 'Approved')}
                            disabled={actionLoadingId === req.id}
                            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 shadow-sm transition-all hover:scale-102 cursor-pointer"
                          >
                            <CheckCircle size={14} />
                            <span>Review & Approve</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="vibrant-glass-card p-6 space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="relative flex-1 max-w-sm">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchPastLeaveRequests()}
                    placeholder="Search by name or ID..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
                  >
                    <option value="all">All Time</option>
                    <option value="7days">Past 7 Days</option>
                    <option value="month">Past 30 Days</option>
                    <option value="date">Specific Date</option>
                  </select>

                  {dateFilter === 'date' && (
                    <input
                      type="date"
                      value={specificDate}
                      onChange={(e) => setSpecificDate(e.target.value)}
                      className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                    />
                  )}
                </div>
              </div>

              {pastLeaveRequests.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 font-bold">
                  No past leave decisions found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-wider text-slate-400">
                        <th className="pb-3">Employee</th>
                        <th className="pb-3">Approved Dates</th>
                        <th className="pb-3">Reporting Time</th>
                        <th className="pb-3">Reason</th>
                        <th className="pb-3">Status</th>
                        <th className="pb-3">HR Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pastLeaveRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/50">
                          <td className="py-3 font-bold text-slate-900">
                            <div>{req.employee_name}</div>
                            <span className="text-[10px] font-mono text-slate-400">{req.employee_id}</span>
                          </td>
                          <td className="py-3 font-mono font-bold text-slate-800">
                            {formatISTDate(req.final_from_date || req.requested_from_date)} → {formatISTDate(req.final_to_date || req.requested_to_date)}
                          </td>
                          <td className="py-3 font-mono font-bold text-slate-700">{req.reporting_time}</td>
                          <td className="py-3 text-slate-600 max-w-xs truncate">{req.reason}</td>
                          <td className="py-3">
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                              req.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {req.status}
                            </span>
                          </td>
                          <td className="py-3 text-slate-500 italic text-[11px]">
                            {req.hr_remark || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. FIELD VISIT REQUESTS VIEW (ADMIN ONLY) */}
      {/* ========================================================================= */}
      {isAdmin && requestCategory === 'field' && (
        <div className="space-y-6">
          {activeTab === 'active' ? (
            activeFieldRequests.length === 0 ? (
              <div className="vibrant-glass-card p-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
                  <CheckCircle2 size={24} />
                </div>
                <h3 className="font-extrabold text-slate-800 text-base">Queue Cleared!</h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  There are no pending Field Visit attendance requests awaiting review.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeFieldRequests.map((req) => {
                  const latNum = parseFloat(req.latitude) || 0;
                  const lngNum = parseFloat(req.longitude) || 0;
                  const mapUrl = `https://www.google.com/maps?q=${latNum},${lngNum}`;

                  return (
                    <div key={req.id} className="vibrant-glass-card p-6 space-y-4 border-l-4 border-l-emerald-500 shadow-md">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-black flex items-center justify-center text-sm shadow-sm">
                            {req.employee_name ? req.employee_name.charAt(0).toUpperCase() : 'U'}
                          </div>
                          <div>
                            <h4 className="font-black text-slate-950 text-sm">{req.employee_name}</h4>
                            <span className="text-[11px] font-mono text-slate-400 block font-bold">
                              {req.employee_id} • {req.employee_role}
                            </span>
                          </div>
                        </div>

                        <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-900 border border-emerald-200">
                          Field Visit
                        </span>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                        <div className="flex items-center justify-between text-slate-600">
                          <span className="font-bold">Client / Destination:</span>
                          <span className="font-black text-slate-900 text-sm">{req.client_name}</span>
                        </div>
                        {req.client_details && (
                          <div className="flex items-start justify-between text-slate-600 text-[11px]">
                            <span className="font-bold">Client Details:</span>
                            <span className="text-slate-800 text-right max-w-xs">{req.client_details}</span>
                          </div>
                        )}
                        <div className="text-slate-700 font-medium leading-relaxed pt-1 break-anywhere">
                          <strong>Reason:</strong> "{req.reason}"
                        </div>

                        <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[11px]">
                          <div className="flex items-center gap-1 font-mono text-slate-600 font-bold">
                            <MapPin size={13} className="text-emerald-600" />
                            <span>[{latNum.toFixed(5)}, {lngNum.toFixed(5)}]</span>
                            {req.location_accuracy && (
                              <span className="text-[10px] text-slate-400 font-normal">
                                (±{Math.round(req.location_accuracy)}m)
                              </span>
                            )}
                          </div>

                          <a
                            href={mapUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:text-blue-800 font-bold text-[11px] flex items-center gap-1 underline"
                          >
                            <span>Open Maps</span>
                            <ExternalLink size={11} />
                          </a>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => openFieldDecisionModal(req, 'Rejected')}
                          disabled={actionLoadingId === req.id}
                          className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <XCircle size={14} />
                          <span>Reject</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openFieldDecisionModal(req, 'Approved')}
                          disabled={actionLoadingId === req.id}
                          className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 shadow-sm transition-all hover:scale-102 cursor-pointer"
                        >
                          <CheckCircle size={14} />
                          <span>Approve Field Visit</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="vibrant-glass-card p-6 space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="relative flex-1 max-w-sm">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchPastFieldRequests()}
                    placeholder="Search by employee or client..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
                  >
                    <option value="all">All Time</option>
                    <option value="7days">Past 7 Days</option>
                    <option value="month">Past 30 Days</option>
                    <option value="date">Specific Date</option>
                  </select>

                  {dateFilter === 'date' && (
                    <input
                      type="date"
                      value={specificDate}
                      onChange={(e) => setSpecificDate(e.target.value)}
                      className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                    />
                  )}
                </div>
              </div>

              {pastFieldRequests.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 font-bold">
                  No past field visit decisions found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-wider text-slate-400">
                        <th className="pb-3">Employee</th>
                        <th className="pb-3">Client / Destination</th>
                        <th className="pb-3">Date</th>
                        <th className="pb-3">Reason</th>
                        <th className="pb-3">Location</th>
                        <th className="pb-3">Status</th>
                        <th className="pb-3">Review Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pastFieldRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/50">
                          <td className="py-3 font-bold text-slate-900">
                            <div>{req.employee_name}</div>
                            <span className="text-[10px] font-mono text-slate-400">{req.employee_id}</span>
                          </td>
                          <td className="py-3 font-bold text-slate-800">
                            <div>{req.client_name}</div>
                            {req.client_details && <div className="text-[10px] text-slate-400">{req.client_details}</div>}
                          </td>
                          <td className="py-3 font-mono font-bold text-slate-800">
                            {formatISTDate(req.date)}
                          </td>
                          <td className="py-3 text-slate-600 max-w-xs truncate">{req.reason}</td>
                          <td className="py-3">
                            <a
                              href={`https://www.google.com/maps?q=${req.latitude},${req.longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:text-blue-800 font-mono text-[11px] font-bold flex items-center gap-1"
                            >
                              <span>[{parseFloat(req.latitude).toFixed(4)}, {parseFloat(req.longitude).toFixed(4)}]</span>
                              <ExternalLink size={10} />
                            </a>
                          </td>
                          <td className="py-3">
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                              req.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {req.status}
                            </span>
                          </td>
                          <td className="py-3 text-slate-500 italic text-[11px]">
                            {req.admin_remarks || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* Attendance Request Decision Modal */}
      {/* ========================================================================= */}
      {attModal.isOpen && attModal.request && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-6 relative overflow-hidden my-auto">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                  Attendance Authorization Review
                </span>
                <h3 className="text-xl font-black text-slate-950 mt-0.5">
                  {attModal.status} Attendance Request
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAttModal({ ...attModal, isOpen: false, request: null })}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAttDecisionSubmit} className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-500">Employee:</span>
                  <span className="font-black text-slate-900">{attModal.request.employee_name} ({attModal.request.employee_id})</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-500">Request Type:</span>
                  <span className="font-bold text-slate-800">{attModal.request.type}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-500">Requested Time:</span>
                  <span className="font-mono font-bold text-slate-800">{attModal.request.requested_time}</span>
                </div>
                <div className="text-slate-700 pt-1 break-anywhere">
                  <strong>Reason:</strong> "{attModal.request.reason}"
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                  Admin Remarks / Notes
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={attModal.adminRemarks}
                  onChange={(e) => setAttModal({ ...attModal, adminRemarks: e.target.value })}
                  placeholder="e.g. Approved. Proceed with facial check-in."
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAttModal({ ...attModal, isOpen: false, request: null })}
                  className="px-4 py-2.5 rounded-2xl text-slate-600 hover:text-slate-900 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoadingId !== null}
                  className={`px-6 py-2.5 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-md cursor-pointer transition-all ${
                    attModal.status === 'Approved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {actionLoadingId ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                  <span>Confirm {attModal.status}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* Leave Request Decision Modal */}
      {/* ========================================================================= */}
      {leaveModal.isOpen && leaveModal.request && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-6 relative overflow-hidden my-auto">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                  Leave Authorization Review
                </span>
                <h3 className="text-xl font-black text-slate-950 mt-0.5">
                  {leaveModal.status} Leave Request
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLeaveModal({ ...leaveModal, isOpen: false, request: null })}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleLeaveDecisionSubmit} className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-500">Employee:</span>
                  <span className="font-black text-slate-900">{leaveModal.request.employee_name} ({leaveModal.request.employee_id})</span>
                </div>
                <div className="text-slate-700 pt-1 break-anywhere">
                  <strong>Reason:</strong> "{leaveModal.request.reason}"
                </div>
              </div>

              {leaveModal.status === 'Approved' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                        Approved From
                      </label>
                      <input
                        type="date"
                        value={leaveModal.finalFromDate}
                        onChange={(e) => setLeaveModal({ ...leaveModal, finalFromDate: e.target.value })}
                        required
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                        Approved To
                      </label>
                      <input
                        type="date"
                        value={leaveModal.finalToDate}
                        min={leaveModal.finalFromDate}
                        onChange={(e) => setLeaveModal({ ...leaveModal, finalToDate: e.target.value })}
                        required
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                      Mandatory Reporting Time
                    </label>
                    <select
                      value={leaveModal.reportingTime}
                      onChange={(e) => setLeaveModal({ ...leaveModal, reportingTime: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-900 outline-none focus:border-blue-500 cursor-pointer"
                    >
                      {TIME_OPTIONS.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                  Review Remark
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={leaveModal.hrRemark}
                  onChange={(e) => setLeaveModal({ ...leaveModal, hrRemark: e.target.value })}
                  placeholder="e.g. Approved. Please report on schedule."
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setLeaveModal({ ...leaveModal, isOpen: false, request: null })}
                  className="px-4 py-2.5 rounded-2xl text-slate-600 hover:text-slate-900 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoadingId !== null}
                  className={`px-6 py-2.5 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-md cursor-pointer transition-all ${
                    leaveModal.status === 'Approved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {actionLoadingId ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                  <span>Confirm {leaveModal.status}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* Field Visit Decision Modal (ADMIN ONLY) */}
      {/* ========================================================================= */}
      {isAdmin && fieldModal.isOpen && fieldModal.request && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-6 relative overflow-hidden my-auto">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                  Field Visit Permission Review
                </span>
                <h3 className="text-xl font-black text-slate-950 mt-0.5">
                  {fieldModal.status} Field Visit
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFieldModal({ ...fieldModal, isOpen: false, request: null })}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleFieldDecisionSubmit} className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-500">Employee:</span>
                  <span className="font-black text-slate-900">{fieldModal.request.employee_name} ({fieldModal.request.employee_id})</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-500">Client / Destination:</span>
                  <span className="font-black text-slate-900">{fieldModal.request.client_name}</span>
                </div>
                {fieldModal.request.client_details && (
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-500">Client Details:</span>
                    <span className="text-slate-800">{fieldModal.request.client_details}</span>
                  </div>
                )}
                <div className="text-slate-700 pt-1 break-anywhere">
                  <strong>Reason:</strong> "{fieldModal.request.reason}"
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-slate-200">
                  <span className="font-bold text-slate-500">Captured Coordinates:</span>
                  <a
                    href={`https://www.google.com/maps?q=${fieldModal.request.latitude},${fieldModal.request.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 font-mono font-bold flex items-center gap-1 underline"
                  >
                    <span>[{parseFloat(fieldModal.request.latitude).toFixed(5)}, {parseFloat(fieldModal.request.longitude).toFixed(5)}]</span>
                    <ExternalLink size={11} />
                  </a>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                  Review Remarks / Notes (Optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={fieldModal.adminRemarks}
                  onChange={(e) => setFieldModal({ ...fieldModal, adminRemarks: e.target.value })}
                  placeholder={fieldModal.status === 'Approved' ? 'e.g. Approved for onsite client deployment.' : 'e.g. Client visit not authorized for today.'}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setFieldModal({ ...fieldModal, isOpen: false, request: null })}
                  className="px-4 py-2.5 rounded-2xl text-slate-600 hover:text-slate-900 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoadingId !== null}
                  className={`px-6 py-2.5 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-md cursor-pointer transition-all ${
                    fieldModal.status === 'Approved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {actionLoadingId ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                  <span>Confirm {fieldModal.status}</span>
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
