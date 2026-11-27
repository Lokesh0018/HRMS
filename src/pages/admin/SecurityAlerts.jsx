import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldAlert, KeyRound, RefreshCw, UserX, Copy, Check, X, Loader2,
  CheckCircle2, ShieldCheck, Search, Laptop, Clock, Send
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]';
const TH = 'px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500';

const REBIND_TONE = {
  Pending: { cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  Approved: { cls: 'border-blue-200 bg-blue-50 text-[#1A56B7]', dot: 'bg-[#246BDE]' },
  Completed: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' }
};
const REBIND_DEFAULT = { cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' };
const OPEN_TONE = { cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' };
const RESOLVED_TONE = { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' };

function Pill({ tone, children }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
      {children}
    </span>
  );
}

function Chip({ children }) {
  return (
    <span className="inline-flex max-w-full break-all rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600">{children}</span>
  );
}

function EmptyState({ icon, title, hint }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
        {React.createElement(icon, { size: 20, 'aria-hidden': true })}
      </span>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      {hint && <p className="mt-1 max-w-md text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function SkeletonRows() {
  return (
    <div className="space-y-2 p-5" aria-hidden="true">
      {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
    </div>
  );
}

function CardHeader({ icon, title, subtitle, children }) {
  return (
    <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        {/* Fixed-size tile, vertically centred against the title + subtitle block */}
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-[#246BDE]" aria-hidden="true">
          {React.createElement(icon, { size: 18 })}
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-[16px] font-bold leading-tight text-[#0B1B3A]">{title}</h2>
          <p className="mt-0.5 text-xs leading-snug text-slate-500">{subtitle}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

const fmtAlertTime = (v) => new Date(v).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function SecurityAlerts() {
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


  const closeOverride = () => { setSelectedUser(null); setOverrideCode(''); };

  // Esc closes the unlock-code dialog
  useEffect(() => {
    if (!selectedUser) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setSelectedUser(null);
      setOverrideCode('');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedUser]);

  const tabs = [
    { key: 'rebinding', label: 'Device rebinding', icon: Laptop, count: pendingRebindCount, alertCount: true },
    { key: 'locked', label: 'Locked users', icon: UserX, count: lockedUsers.length },
    { key: 'alerts', label: 'Security logs', icon: ShieldAlert, count: totalAlertsCount || alerts.length, extra: activeAlertsCount }
  ];

  const renderRebindActions = (req, full) => (
    req.status === 'Pending' ? (
      <div className={`flex flex-wrap items-center gap-2 ${full ? '' : 'justify-end'}`}>
        <button
          type="button"
          onClick={() => handleApproveRebinding(req.id)}
          className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 ${full ? 'flex-1' : ''} ${FOCUS}`}
        >
          <Check size={14} aria-hidden="true" /> Approve
        </button>
        <button
          type="button"
          onClick={() => handleRejectRebinding(req.id)}
          className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 ${full ? 'flex-1' : ''} ${FOCUS}`}
        >
          <X size={14} aria-hidden="true" /> Reject
        </button>
      </div>
    ) : (
      <span className="text-[11px] text-slate-500">
        {req.decision_at ? new Date(req.decision_at).toLocaleDateString() : 'Processed'}
      </span>
    )
  );

  const renderOverrideStatus = (req) => (
    req.override_code ? (
      <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1A56B7]">
        <Send size={11} aria-hidden="true" /> Sent to Telegram
      </span>
    ) : <span className="font-mono text-xs text-slate-400">--</span>
  );

  const renderResolve = (al) => (
    al.is_resolved ? (
      <Pill tone={RESOLVED_TONE}>Resolved</Pill>
    ) : (
      <button
        type="button"
        onClick={() => handleResolveAlert(al.id)}
        className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 ${FOCUS}`}
      >
        <CheckCircle2 size={14} aria-hidden="true" /> Mark resolved
      </button>
    )
  );

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-rose-500/10 blur-2xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <ShieldAlert size={12} className="text-blue-300" aria-hidden="true" /> Security and devices
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Security</h1>
            <p className="text-xs text-slate-300 lg:text-sm">Review security events, approve device changes and issue unlock codes.</p>
          </div>
          <button
            type="button"
            onClick={fetchData}
            className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:w-auto"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            Refresh
          </button>
        </div>

        <div className="relative z-10 mt-5 flex flex-wrap rounded-lg border border-white/15 bg-white/10 p-0.5 sm:inline-flex" role="tablist" aria-label="Security views">
          {tabs.map((t) => {
            const on = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setActiveTab(t.key)}
                className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-white ${on ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'font-medium text-slate-200 hover:bg-white/10'}`}
              >
                {React.createElement(t.icon, { size: 14, 'aria-hidden': true })}
                {t.label}
                {t.alertCount ? (
                  t.count > 0 && <span className="rounded-full bg-rose-500 px-1.5 py-px text-[10.5px] font-semibold tabular-nums text-white">{t.count}</span>
                ) : (
                  <span className={`rounded-full px-1.5 py-px text-[10.5px] font-semibold tabular-nums ${on ? 'bg-slate-100 text-slate-600' : 'bg-white/15 text-white'}`}>{t.count}</span>
                )}
                {t.extra > 0 && (
                  <span className="rounded-full bg-rose-500 px-1.5 py-px text-[10.5px] font-semibold tabular-nums text-white" title="Open alerts">{t.extra}</span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* ================= Summary ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Security summary">
        {[
          { label: 'Pending device requests', value: pendingRebindCount, note: `${rebindingRequests.length} requests in total`, icon: Laptop, tone: 'bg-amber-50 text-amber-600 border-amber-100' },
          { label: 'Locked users', value: lockedUsers.length, note: 'Need an unlock code', icon: UserX, tone: 'bg-rose-50 text-rose-600 border-rose-100' },
          { label: 'Open alerts', value: activeAlertsCount, note: 'Not resolved yet', icon: ShieldAlert, tone: 'bg-rose-50 text-rose-600 border-rose-100' },
          { label: 'All security events', value: totalAlertsCount || alerts.length, note: 'Logged across the portal', icon: ShieldCheck, tone: 'bg-blue-50 text-[#246BDE] border-blue-100' }
        ].map((c) => (
          <div key={c.label} className={`${CARD} flex flex-col justify-between p-4 sm:p-5`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{c.label}</span>
                {loading && alerts.length === 0 && lockedUsers.length === 0 && rebindingRequests.length === 0
                  ? <span className="mt-1.5 block h-7 w-10 animate-pulse rounded-md bg-slate-100" />
                  : <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">{c.value}</p>}
              </div>
              <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border sm:flex ${c.tone}`}>
                {React.createElement(c.icon, { size: 19, 'aria-hidden': true })}
              </span>
            </div>
            <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{c.note}</p>
          </div>
        ))}
      </section>

      {/* Action notification */}
      {actionSuccess && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <span className="flex items-center gap-2.5">
            <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{actionSuccess}</span>
          </span>
          <button type="button" onClick={() => setActionSuccess('')} aria-label="Dismiss" className={`flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-100 hover:text-emerald-800 ${FOCUS}`}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ================= Tab 1: Device rebinding ================= */}
      {activeTab === 'rebinding' && (
        <section className={CARD}>
          <CardHeader icon={Laptop} title="Device rebinding requests" subtitle="Staff and intern requests to link a replacement computer to their profile." />

          {loading && rebindingRequests.length === 0 ? <SkeletonRows /> : rebindingRequests.length === 0 ? (
            <EmptyState icon={Laptop} title="No device rebinding requests" hint="New requests from staff and interns will appear here." />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC]">
                    <tr>
                      <th className={TH}>Employee</th>
                      <th className={TH}>Role</th>
                      <th className={TH}>Current device</th>
                      <th className={TH}>Requested device</th>
                      <th className={TH}>Reason</th>
                      <th className={TH}>Status</th>
                      <th className={TH}>Override code</th>
                      <th className={`${TH} text-right`}>Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {rebindingRequests.map((req) => (
                      <tr key={req.id} className="transition-colors hover:bg-slate-50/70">
                        <td className="px-4 py-3.5">
                          <span className="block font-semibold text-[#0F172A]">{req.employee_name || 'Personnel'}</span>
                          <span className="block font-mono text-[11px] text-slate-500">{req.employee_email}</span>
                        </td>
                        <td className="px-4 py-3.5"><Chip>{req.employee_role}</Chip></td>
                        <td className="px-4 py-3.5 font-mono text-[11px] text-slate-500" title={req.current_device || undefined}>
                          {req.current_device ? `${req.current_device.slice(0, 12)}...` : 'None'}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[11px] font-semibold text-[#1A56B7]" title={req.requested_device || undefined}>
                          {req.requested_device ? `${req.requested_device.slice(0, 12)}...` : 'Unknown'}
                        </td>
                        <td className="max-w-xs truncate px-4 py-3.5 text-slate-600" title={req.reason}>{req.reason}</td>
                        <td className="px-4 py-3.5"><Pill tone={REBIND_TONE[req.status] || REBIND_DEFAULT}>{req.status}</Pill></td>
                        <td className="px-4 py-3.5">{renderOverrideStatus(req)}</td>
                        <td className="px-4 py-3.5 text-right">{renderRebindActions(req, false)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile / tablet cards */}
              <ul className="divide-y divide-slate-100 lg:hidden">
                {rebindingRequests.map((req) => (
                  <li key={req.id} className="space-y-3 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-[#0F172A]">{req.employee_name || 'Personnel'}</p>
                        <p className="truncate font-mono text-[11px] text-slate-500">{req.employee_email}</p>
                        <div className="mt-1"><Chip>{req.employee_role}</Chip></div>
                      </div>
                      <Pill tone={REBIND_TONE[req.status] || REBIND_DEFAULT}>{req.status}</Pill>
                    </div>
                    <dl className="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-[#F8FAFC] p-3 text-xs">
                      <div className="min-w-0">
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Current device</dt>
                        <dd className="truncate font-mono text-[11px] text-slate-600">{req.current_device ? `${req.current_device.slice(0, 12)}...` : 'None'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Requested device</dt>
                        <dd className="truncate font-mono text-[11px] font-semibold text-[#1A56B7]">{req.requested_device ? `${req.requested_device.slice(0, 12)}...` : 'Unknown'}</dd>
                      </div>
                      <div className="col-span-2 min-w-0">
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Reason</dt>
                        <dd className="break-anywhere text-slate-700">{req.reason}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Override code</dt>
                        <dd className="mt-0.5">{renderOverrideStatus(req)}</dd>
                      </div>
                    </dl>
                    {renderRebindActions(req, true)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {/* ================= Tab 2: Locked users ================= */}
      {activeTab === 'locked' && (
        <section className={CARD}>
          <CardHeader icon={UserX} title="Locked accounts" subtitle="Accounts frozen by a device mismatch, concurrent access or a geofence violation." />

          {loading && lockedUsers.length === 0 ? <SkeletonRows /> : lockedUsers.length === 0 ? (
            <EmptyState icon={ShieldCheck} title="No locked accounts" hint="All accounts are working normally." />
          ) : (
            <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
              {lockedUsers.map((usr) => (
                <article key={usr.id} className="flex flex-col rounded-xl border border-rose-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-semibold text-[#1A56B7] ring-1 ring-slate-200" aria-hidden="true">
                        {usr.full_name?.charAt(0) || 'U'}
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-[13px] font-semibold text-[#0F172A]">{usr.full_name}</h3>
                        <p className="truncate font-mono text-[11px] text-slate-500">{usr.email}</p>
                      </div>
                    </div>
                    <Pill tone={OPEN_TONE}>{usr.role} · Locked</Pill>
                  </div>

                  <div className="mt-3 rounded-lg border border-rose-100 bg-rose-50/70 px-3 py-2.5">
                    <span className="block text-[10.5px] font-semibold uppercase tracking-wider text-rose-700">Violation</span>
                    <p className="mt-0.5 break-anywhere text-xs leading-relaxed text-rose-900">
                      {usr.last_violation || 'Hardware or Geolocation mismatch violation recorded.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleGenerateOverride(usr)}
                    className={`mt-4 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1A56B7] ${FOCUS}`}
                  >
                    <KeyRound size={15} aria-hidden="true" /> Generate 4-digit unlock code
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ================= Tab 3: Security logs ================= */}
      {activeTab === 'alerts' && (
        <section className={CARD}>
          <CardHeader icon={ShieldAlert} title="Security logs" subtitle="Every security event recorded across the portal.">
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">Search alerts</span>
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search alerts…"
                className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
              />
            </label>
          </CardHeader>

          {loading && alerts.length === 0 ? <SkeletonRows /> : filteredAlerts.length === 0 ? (
            <EmptyState icon={ShieldCheck} title={searchTerm ? 'No matching alerts' : 'No security events'} hint={searchTerm ? `Nothing matches “${searchTerm}”.` : 'Security events will be listed here.'} />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8FAFC]">
                    <tr>
                      <th className={TH}>Time</th>
                      <th className={TH}>User</th>
                      <th className={TH}>Event</th>
                      <th className={TH}>Details</th>
                      <th className={TH}>Hardware ID</th>
                      <th className={`${TH} text-right`}>Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {filteredAlerts.map((al) => (
                      <tr key={al.id} className={`transition-colors hover:bg-slate-50/70 ${al.is_resolved ? '' : 'bg-rose-50/30'}`}>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1.5"><Clock size={12} className="text-slate-400" aria-hidden="true" />{fmtAlertTime(al.created_at)}</span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#0F172A]">{al.user_name || al.full_name || 'Unknown'}</td>
                        <td className="px-4 py-3"><Chip>{al.event_type}</Chip></td>
                        <td className="max-w-sm px-4 py-3 text-slate-600">{al.reason}</td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-500" title={al.attempted_device || undefined}>
                          {al.attempted_device ? `${al.attempted_device.slice(0, 10)}...` : '--'}
                        </td>
                        <td className="px-4 py-3 text-right">{renderResolve(al)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <ul className="divide-y divide-slate-100 md:hidden">
                {filteredAlerts.map((al) => (
                  <li key={al.id} className={`space-y-2.5 px-5 py-4 ${al.is_resolved ? '' : 'bg-rose-50/30'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-[#0F172A]">{al.user_name || al.full_name || 'Unknown'}</p>
                        <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-500"><Clock size={12} aria-hidden="true" />{fmtAlertTime(al.created_at)}</p>
                      </div>
                      <Chip>{al.event_type}</Chip>
                    </div>
                    <p className="break-anywhere text-xs text-slate-600">{al.reason}</p>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="break-all font-mono text-[11px] text-slate-500">HW: {al.attempted_device ? `${al.attempted_device.slice(0, 10)}...` : '--'}</span>
                      {renderResolve(al)}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {/* ================= Unlock code dialog ================= */}
      {selectedUser && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) closeOverride(); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="override-title" className="shm-menu flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">
            <div className="relative shrink-0 overflow-hidden px-5 py-4 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
              <div className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-[#246BDE]/25 blur-2xl" aria-hidden="true" />
              <div className="relative flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-blue-200 ring-1 ring-white/15" aria-hidden="true"><KeyRound size={18} /></span>
                  <div className="min-w-0">
                    <h2 id="override-title" className="truncate font-display text-lg font-bold">{selectedUser.full_name}</h2>
                    <p className="truncate text-xs text-slate-300">{selectedUser.email}</p>
                  </div>
                </div>
                <button type="button" onClick={closeOverride} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white">
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Single-use unlock code</span>
              {overrideLoading ? (
                <div className="mt-2 flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] py-8" role="status">
                  <Loader2 size={22} className="animate-spin text-[#246BDE]" aria-hidden="true" />
                  <span className="text-xs font-medium text-slate-500">Generating code…</span>
                </div>
              ) : (
                <>
                  <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3.5">
                    <span className="pl-1 font-mono text-3xl font-bold tracking-[0.4em] text-[#0B1B3A] tabular-nums" aria-live="polite">
                      {overrideCode || '••••'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      title="Copy Code"
                      aria-label={copied ? 'Copied' : 'Copy code'}
                      className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 ${FOCUS}`}
                    >
                      {copied ? <Check size={15} className="text-emerald-600" aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    Share this 4-digit code with the employee. It expires in 30 minutes and is single-use.
                  </p>
                </>
              )}
            </div>

            <div className="flex shrink-0 justify-end border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:px-6">
              <button
                type="button"
                onClick={closeOverride}
                className={`inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto ${FOCUS}`}
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
