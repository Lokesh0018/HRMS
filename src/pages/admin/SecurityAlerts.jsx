import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  ShieldAlert, KeyRound, AlertTriangle, CheckCircle, 
  RefreshCw, Cpu, Globe, MapPin, UserX, Copy, Check, X, Loader2,
  CheckCircle2, Sparkles, ShieldCheck, Zap, Search, Filter, Laptop, UserCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';

export default function SecurityAlerts() {
  const { themeConfig } = useTheme();
  const [activeTab, setActiveTab] = useState('rebinding'); // 'rebinding' | 'alerts' | 'locked'
  const [alerts, setAlerts] = useState([]);
  const [totalAlertsCount, setTotalAlertsCount] = useState(0);
  const [activeAlertsCount, setActiveAlertsCount] = useState(0);
  const [lockedUsers, setLockedUsers] = useState([]);
  const [rebindingRequests, setRebindingRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'open' | 'resolved'

  // Override Modal State
  const [selectedUser, setSelectedUser] = useState(null);
  const [overrideCode, setOverrideCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [overrideLoading, setOverrideLoading] = useState(false);
  const [actionSuccess, setActionSuccess] = useState('');

  useEffect(() => {
    fetchData();
  }, []);

  // Real-Time WebSocket Listeners for Instant Security State Updates
  useRealtimeEvent('security:alert_created', () => fetchData());
  useRealtimeEvent('security:lockout_updated', () => fetchData());
  useRealtimeEvent('security:lockout_resolved', () => fetchData());
  useRealtimeEvent('security:alerts_updated', () => fetchData());
  useRealtimeEvent('employee:updated', () => fetchData());

  const fetchData = async () => {
    setLoading(true);
    try {
      const [alertData, lockedData, rebindData] = await Promise.all([
        api.get('/security/alerts'),
        api.get('/security/locked-users'),
        api.get('/security/rebinding-requests')
      ]);

      setAlerts(alertData.alerts || []);
      setTotalAlertsCount(typeof alertData.totalCount === 'number' ? alertData.totalCount : (alertData.alerts || []).length);
      setActiveAlertsCount(typeof alertData.activeCount === 'number' ? alertData.activeCount : (alertData.alerts || []).filter(a => !a.is_resolved && !a.resolved).length);
      setLockedUsers(lockedData.lockedUsers || []);
      setRebindingRequests(rebindData.rebindingRequests || []);
    } catch (err) {
      console.error('Error fetching security data:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleResolveAlert = async (alertId) => {
    try {
      await api.post(`/security/resolve/${alertId}`, {});
      fetchData();
    } catch (err) {
      alert('Failed to resolve alert: ' + err.message);
    }
  };

  const handleApproveRebinding = async (reqId) => {
    try {
      const res = await api.post(`/security/rebinding/${reqId}/approve`, {});
      setActionSuccess(res.message || 'Device rebinding approved!');
      fetchData();
    } catch (err) {
      alert('Failed to approve rebinding: ' + err.message);
    }
  };

  const handleRejectRebinding = async (reqId) => {
    if (!window.confirm('Are you sure you want to reject this device rebinding request?')) return;
    try {
      await api.post(`/security/rebinding/${reqId}/reject`, {});
      setActionSuccess('Rebinding request rejected.');
      fetchData();
    } catch (err) {
      alert('Failed to reject rebinding: ' + err.message);
    }
  };

  const handleGenerateOverride = async (usr) => {
    setSelectedUser(usr);
    setOverrideLoading(true);
    try {
      const res = await api.post(`/employees/generate-override/${usr.id}`, {});
      setOverrideCode(res.overrideCode);
      setCopied(false);
      fetchData();
    } catch (err) {
      alert('Failed to generate code: ' + err.message);
    } finally {
      setOverrideLoading(false);
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(overrideCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const filteredAlerts = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return alerts.filter(al => {
      const isResolved = Boolean(al.is_resolved || al.resolved);
      if (statusFilter === 'open' && isResolved) return false;
      if (statusFilter === 'resolved' && !isResolved) return false;

      return (
        (al.user_name || al.full_name || '').toLowerCase().includes(term) ||
        (al.user_email || al.email || '').toLowerCase().includes(term) ||
        (al.event_type || '').toLowerCase().includes(term) ||
        (al.reason || '').toLowerCase().includes(term)
      );
    });
  }, [alerts, searchTerm, statusFilter]);

  const pendingRebindCount = rebindingRequests.filter(r => r.status === 'Pending').length;

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-7xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-rose-500/15 via-red-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl bg-rose-50 text-rose-600 shadow-xs">
              <ShieldAlert size={20} />
            </div>
            <span className="text-xs font-black text-rose-600 uppercase tracking-widest">Security & Hardware Binding Operations</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Security Control & Device Governance
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Monitor real-time security events, approve hardware device transfers, and manage override codes.
          </p>
        </div>

        {/* Refresh & Stats */}
        <div className="flex items-center gap-2.5 relative z-10">
          <button
            type="button"
            onClick={fetchData}
            className="p-3 bg-white hover:bg-slate-50 text-slate-700 rounded-2xl border border-slate-200/80 shadow-xs transition-colors flex items-center gap-2 text-xs font-bold cursor-pointer"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Action Notification Banner */}
      {actionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-xs font-bold flex items-center justify-between animate-in fade-in">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-600" />
            <span>{actionSuccess}</span>
          </span>
          <button onClick={() => setActionSuccess('')} className="text-emerald-600 hover:text-emerald-800 cursor-pointer">
            <X size={16} />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 p-1.5 bg-slate-100 rounded-2xl max-w-xl">
        <button
          type="button"
          onClick={() => setActiveTab('rebinding')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'rebinding'
              ? 'bg-white text-slate-900 shadow-xs font-black'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Laptop size={15} />
          <span>Device Rebinding</span>
          {pendingRebindCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500 text-white">
              {pendingRebindCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('locked')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'locked'
              ? 'bg-white text-slate-900 shadow-xs font-black'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <UserX size={15} />
          <span>Locked Users ({lockedUsers.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('alerts')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'alerts'
              ? 'bg-white text-slate-900 shadow-xs font-black'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldAlert size={15} />
          <span>Security Audit Logs ({totalAlertsCount || alerts.length})</span>
          {activeAlertsCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500 text-white">
              {activeAlertsCount}
            </span>
          )}
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: DEVICE REBINDING REQUESTS */}
      {/* ========================================================================= */}
      {activeTab === 'rebinding' && (
        <div className="vibrant-glass-card p-6 space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-black text-slate-900">Device Rebinding Applications</h2>
              <p className="text-xs text-slate-500">
                Staff & Intern requests to bind replacement computers/laptops to their corporate profiles.
              </p>
            </div>
          </div>

          {rebindingRequests.length === 0 ? (
            <div className="p-12 text-center text-slate-400 font-medium text-xs">
              No device rebinding requests found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Current Machine</th>
                    <th className="py-3 px-4">Requested New Machine</th>
                    <th className="py-3 px-4">Reason</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Override Code</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {rebindingRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-bold text-slate-900">
                        {req.employee_name || 'Personnel'}
                        <span className="block text-[10px] font-mono text-slate-400">{req.employee_email}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {req.employee_role}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                        {req.current_device ? `${req.current_device.slice(0, 12)}...` : 'None'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-cyan-600 font-bold">
                        {req.requested_device ? `${req.requested_device.slice(0, 12)}...` : 'Unknown'}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 max-w-xs truncate" title={req.reason}>
                        {req.reason}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                          req.status === 'Pending' ? 'bg-amber-100 text-amber-800' :
                          req.status === 'Approved' ? 'bg-cyan-100 text-cyan-800' :
                          req.status === 'Completed' ? 'bg-emerald-100 text-emerald-800' :
                          'bg-rose-100 text-rose-800'
                        }`}>
                          {req.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-xs text-slate-500">
                        {req.override_code ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-50 text-cyan-800 border border-cyan-200">
                            Sent to Telegram
                          </span>
                        ) : '--'}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {req.status === 'Pending' ? (
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleApproveRebinding(req.id)}
                              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer shadow-xs"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectRebinding(req.id)}
                              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs cursor-pointer border border-rose-200"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {req.decision_at ? new Date(req.decision_at).toLocaleDateString() : 'Processed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: LOCKED USERS */}
      {/* ========================================================================= */}
      {activeTab === 'locked' && (
        <div className="vibrant-glass-card p-6 space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-black text-slate-900">Locked Personnel Accounts</h2>
              <p className="text-xs text-slate-500">
                Accounts frozen by hardware mismatch, concurrent access, or geofence boundary violations.
              </p>
            </div>
          </div>

          {lockedUsers.length === 0 ? (
            <div className="p-12 text-center text-slate-400 font-medium text-xs">
              🎉 No locked accounts currently. All systems operate normally.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {lockedUsers.map((usr) => (
                <div key={usr.id} className="p-5 rounded-2xl bg-white border border-rose-200/80 shadow-xs space-y-4 relative overflow-hidden">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-bold text-slate-900 text-sm">{usr.full_name}</h3>
                      <span className="text-[11px] text-slate-500 font-mono block">{usr.email}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 mt-1 inline-block">
                        {usr.role} &bull; Locked
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-100 text-xs text-rose-900 space-y-1">
                    <span className="font-bold text-[10px] uppercase text-rose-700 block">Violation Log</span>
                    <p className="text-[11px] leading-relaxed font-medium">
                      {usr.last_violation || 'Hardware or Geolocation mismatch violation recorded.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleGenerateOverride(usr)}
                    className="w-full py-2.5 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                  >
                    <KeyRound size={15} />
                    <span>Generate 4-Digit Unlock Code</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: SECURITY AUDIT LOGS */}
      {/* ========================================================================= */}
      {activeTab === 'alerts' && (
        <div className="vibrant-glass-card p-6 space-y-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-black text-slate-900">Security Audit Logs</h2>
              <p className="text-xs text-slate-500">Complete telemetry log of security events across the portal.</p>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search alerts..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-1.5 text-xs outline-none focus:bg-white"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Event Type</th>
                  <th className="py-3 px-4">Violation Details</th>
                  <th className="py-3 px-4">Hardware ID</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {filteredAlerts.map((al) => (
                  <tr key={al.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                      {new Date(al.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {al.user_name || al.full_name || 'Unknown'}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-700">
                        {al.event_type}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-sm">
                      {al.reason}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                      {al.attempted_device ? `${al.attempted_device.slice(0, 10)}...` : '--'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {al.is_resolved ? (
                        <span className="text-[10px] font-bold text-emerald-600">Resolved</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleResolveAlert(al.id)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] cursor-pointer"
                        >
                          Mark Resolved
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* OVERRIDE CODE GENERATION MODAL */}
      {selectedUser && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5 text-center relative my-auto">
            <div className="w-14 h-14 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto border border-red-200">
              <KeyRound size={28} />
            </div>

            <div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-red-100 text-red-800">
                Single-Use Override Code
              </span>
              <h3 className="text-xl font-black text-slate-900 mt-1">
                {selectedUser.full_name}
              </h3>
              <p className="text-xs text-slate-500">{selectedUser.email}</p>
            </div>

            {overrideLoading ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2">
                <Loader2 size={24} className="animate-spin text-red-600" />
                <span className="text-xs font-bold text-slate-500">Generating Secure Code...</span>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 flex items-center justify-between">
                  <span className="font-mono text-3xl font-black tracking-[0.4em] text-cyan-300 pl-3">
                    {overrideCode || '••••'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="p-2.5 bg-slate-800 hover:bg-slate-700 text-cyan-400 rounded-xl transition-colors cursor-pointer"
                    title="Copy Code"
                  >
                    {copied ? <Check size={18} className="text-emerald-400" /> : <Copy size={18} />}
                  </button>
                </div>

                <p className="text-[11px] text-slate-500">
                  Share this 4-digit code with the employee. It expires in 30 minutes and is single-use.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => { setSelectedUser(null); setOverrideCode(''); }}
              className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-xs cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
