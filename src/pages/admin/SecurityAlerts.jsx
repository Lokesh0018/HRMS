import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import {
  ShieldAlert, KeyRound, RefreshCw, UserX, Copy, Check, X, Loader2,
  CheckCircle2, ShieldCheck, Search, Laptop, Clock, Send
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { refreshAttentionCounts } from '../../hooks/useAttentionCounts';
import {
  PageHeader, Card, CardHeader, StatCard, Button, IconButton, Badge, EmptyState, SkeletonRows,
  Callout, Avatar, DescriptionList, SectionLabel, Toolbar, Table, THead, TH, TR, TD, RowActions, Meter, FIELD, cn, notify
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const REBIND_TONE = { Pending: 'warning', Approved: 'brand', Completed: 'success' };
const REBIND_DEFAULT = 'danger';

function Chip({ children }) {
  return (
    <span className="inline-flex max-w-full break-all rounded-md border border-line bg-subtle px-1.5 py-0.5 text-[11px] font-medium text-ink-2">{children}</span>
  );
}

function ListSkeleton() {
  return <div className="p-5"><SkeletonRows rows={4} /></div>;
}

// One row per employee: shows how many events this row has absorbed (latest one is displayed)
function Repeats({ n }) {
  const count = Number(n) || 1;
  if (count < 2) return null;
  return (
    <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink-3" title={`${count} security events for this employee; showing the latest`}>
      {count}× events
    </span>
  );
}

const fmtAlertTime = (v) => new Date(v).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function SecurityAlerts() {
  const [searchParams] = useSearchParams();
  // ?tab=alerts (bell / dashboard links) opens straight on the security log
  const [activeTab, setActiveTab] = useState(() => (['rebinding', 'locked', 'alerts'].includes(searchParams.get('tab')) ? searchParams.get('tab') : 'rebinding')); // 'rebinding' | 'alerts' | 'locked'
  const [alerts, setAlerts] = useState([]);
  const [totalAlertsCount, setTotalAlertsCount] = useState(0);
  const [activeAlertsCount, setActiveAlertsCount] = useState(0);
  const [lockedUsers, setLockedUsers] = useState([]);
  const [rebindingRequests, setRebindingRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter] = useState('all'); // 'all' | 'open' | 'resolved'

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
  useRealtimeEvent('security:alert', () => fetchData());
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
      // The viewer is looking at the security log: clear their badge and bell count until an alert changes
      if (alertData.unseenCount > 0 && document.visibilityState === 'visible') {
        api.post('/security/alerts/seen', {}).then(refreshAttentionCounts).catch(() => {});
      }
    } catch (err) {
      console.error('Error fetching security data:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleResolveAlert = async (alertId) => {
    try {
      await api.post(`/security/resolve/${alertId}`, {});
      notify.success('Alert resolved');
      fetchData();
      refreshAttentionCounts();
    } catch (err) {
      notify.error('Failed to resolve alert', err.message);
    }
  };

  const handleApproveRebinding = async (reqId) => {
    try {
      const res = await api.post(`/security/rebinding/${reqId}/approve`, {});
      setActionSuccess(res.message || 'Device rebinding approved!');
      notify.success('Device rebinding approved');
      fetchData();
      refreshAttentionCounts();
    } catch (err) {
      notify.error('Failed to approve rebinding', err.message);
    }
  };

  const handleRejectRebinding = async (reqId) => {
    if (!window.confirm('Are you sure you want to reject this device rebinding request?')) return;
    try {
      await api.post(`/security/rebinding/${reqId}/reject`, {});
      setActionSuccess('Rebinding request rejected.');
      notify.success('Rebinding request rejected');
      fetchData();
      refreshAttentionCounts();
    } catch (err) {
      notify.error('Failed to reject rebinding', err.message);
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
      notify.error('Failed to generate code', err.message);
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
      full ? (
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="success"
            icon={Check}
            onClick={() => handleApproveRebinding(req.id)}
            className="h-11 w-full"
          >
            Approve
          </Button>
          <Button
            variant="danger-soft"
            icon={X}
            onClick={() => handleRejectRebinding(req.id)}
            className="h-11 w-full"
          >
            Reject
          </Button>
        </div>
      ) : (
        <RowActions persistent>
          {/* Icon-only on md–lg, icon + label on xl */}
          <IconButton icon={Check} label="Approve" variant="success" size="sm" onClick={() => handleApproveRebinding(req.id)} className="xl:hidden" />
          <IconButton icon={X} label="Reject" variant="danger-soft" size="sm" onClick={() => handleRejectRebinding(req.id)} className="xl:hidden" />
          <Button variant="success" size="sm" icon={Check} onClick={() => handleApproveRebinding(req.id)} className="hidden xl:inline-flex">Approve</Button>
          <Button variant="danger-soft" size="sm" icon={X} onClick={() => handleRejectRebinding(req.id)} className="hidden xl:inline-flex">Reject</Button>
        </RowActions>
      )
    ) : (
      <span className="text-xs tabular-nums text-ink-3">
        {req.decision_at ? new Date(req.decision_at).toLocaleDateString() : 'Processed'}
      </span>
    )
  );

  const requestedAt = (req) => {
    const v = req.created_at || req.requested_at;
    return v ? fmtAlertTime(v) : null;
  };

  const renderOverrideStatus = (req) => (
    req.override_code ? (
      <Badge tone="brand" icon={Send}>Sent to Telegram</Badge>
    ) : <span className="font-mono text-xs text-ink-4">--</span>
  );

  const renderResolve = (al) => (
    al.is_resolved ? (
      <Badge tone="success" dot>Resolved</Badge>
    ) : (
      <Button
        variant="secondary"
        size="sm"
        icon={CheckCircle2}
        onClick={() => handleResolveAlert(al.id)}
      >
        Mark resolved
      </Button>
    )
  );

  const summaryLoading = loading && alerts.length === 0 && lockedUsers.length === 0 && rebindingRequests.length === 0;

  const tabBar = (
    <div className="flex flex-wrap gap-0.5 rounded-control bg-muted p-0.5 sm:self-start" role="tablist" aria-label="Security views">
      {tabs.map((t) => {
        const on = activeTab === t.key;
        const TabIcon = t.icon;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => setActiveTab(t.key)}
            className={cn(
              'inline-flex h-11 cursor-pointer items-center gap-2 rounded-[6px] px-3 text-[13px] sm:h-8 font-medium transition-colors duration-150',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
              on ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
            )}
          >
            <TabIcon size={14} aria-hidden="true" />
            {t.label}
            {t.alertCount ? (
              t.count > 0 && <span className="rounded-full bg-danger-600 px-1.5 text-[11px] font-semibold tabular-nums text-white">{t.count}</span>
            ) : (
              <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', on ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3')}>{t.count}</span>
            )}
            {t.extra > 0 && (
              <span className="rounded-full bg-danger-600 px-1.5 text-[11px] font-semibold tabular-nums text-white" title="Open alerts">{t.extra}</span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">

      <PageHeader
        eyebrow="Security and devices"
        title="Security"
        description="Review security events, approve device changes and issue unlock codes."
        actions={(
          <Button
            variant="secondary"
            icon={RefreshCw}
            onClick={fetchData}
            className={cn('w-full max-sm:h-11 sm:w-auto', loading && '[&>svg]:animate-spin')}
          >
            Refresh
          </Button>
        )}
        tabs={tabBar}
      />

      {/* ================= Summary ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Security summary">
        <StatCard label="Pending device requests" value={pendingRebindCount} icon={Laptop} tone="warning" hint={`${rebindingRequests.length} requests in total`} loading={summaryLoading}
          chart={rebindingRequests.length > 0 ? <Meter value={pendingRebindCount} max={rebindingRequests.length} tone="warning" label="Pending share of device requests" /> : null} />
        <StatCard label="Locked users" value={lockedUsers.length} icon={UserX} tone="danger" hint="Need an unlock code" loading={summaryLoading} />
        <StatCard label="Open alerts" value={activeAlertsCount} icon={ShieldAlert} tone="danger" hint={`of ${totalAlertsCount || alerts.length} events`} loading={summaryLoading}
          chart={(totalAlertsCount || alerts.length) > 0 ? <Meter value={activeAlertsCount} max={totalAlertsCount || alerts.length} tone="danger" label="Open share of security events" /> : null} />
        <StatCard label="All security events" value={totalAlertsCount || alerts.length} icon={ShieldCheck} tone="brand" hint="Logged across the portal" loading={summaryLoading} />
      </section>

      {/* Action notification */}
      {actionSuccess && (
        <Callout
          tone="success"
          icon={CheckCircle2}
          action={<IconButton icon={X} label="Dismiss" size="sm" onClick={() => setActionSuccess('')} className="-my-1 text-success-700 hover:bg-success-200/40" />}
        >
          {actionSuccess}
        </Callout>
      )}

      {/* ================= Tab 1: Device rebinding ================= */}
      {activeTab === 'rebinding' && (
        <Card>
          <CardHeader icon={Laptop} title="Device rebinding requests" description="Staff and intern requests to link a replacement computer to their profile." />

          {loading && rebindingRequests.length === 0 ? <ListSkeleton /> : rebindingRequests.length === 0 ? (
            <EmptyState icon={Laptop} title="No device rebinding requests" description="New requests from staff and interns will appear here." />
          ) : (
            <>
              {/* md+: fixed-layout table that always fits the card (no horizontal scroll) */}
              <div className="hidden md:block">
                <Table caption="Device rebinding requests" scroll className="table-fixed">
                  <THead>
                    <tr>
                      <TH className="w-[32%] lg:w-[26%]">Employee</TH>
                      <TH className="w-[24%] lg:w-[20%]">Device change</TH>
                      <TH>Reason</TH>
                      <TH className="hidden w-[150px] lg:table-cell">Status</TH>
                      <TH className="w-[116px] text-right xl:w-[240px]"><span className="sr-only">Actions</span></TH>
                    </tr>
                  </THead>
                  <tbody>
                    {rebindingRequests.map((req) => (
                      <TR key={req.id}>
                        <TD className="align-top">
                          <span className="block break-words font-medium text-ink">{req.employee_name || 'Personnel'}</span>
                          <span className="block truncate text-xs text-ink-3" title={req.employee_email || undefined}>{req.employee_email}</span>
                          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {req.employee_role && <Chip>{req.employee_role}</Chip>}
                            <span className="lg:hidden"><Badge tone={REBIND_TONE[req.status] || REBIND_DEFAULT} dot>{req.status}</Badge></span>
                            {req.override_code && <span className="inline-flex items-center gap-1 text-xs text-brand-600 lg:hidden"><Send size={12} className="shrink-0" aria-hidden="true" />Telegram code sent</span>}
                          </span>
                        </TD>
                        <TD className="align-top">
                          <span className="block truncate font-mono text-xs text-ink-3" title={req.current_device || undefined}>
                            {req.current_device ? `${req.current_device.slice(0, 12)}...` : 'None'}
                          </span>
                          <span className="block text-[11px] text-ink-4" aria-hidden="true">↓</span>
                          <span className="block truncate font-mono text-xs font-medium text-brand-600" title={req.requested_device || undefined}>
                            {req.requested_device ? `${req.requested_device.slice(0, 12)}...` : 'Unknown'}
                          </span>
                          <span className="sr-only">Current device to requested device</span>
                        </TD>
                        <TD className="align-top">
                          <span className="block break-words text-[13px] leading-5 text-ink-2">{req.reason}</span>
                          {requestedAt(req) && (
                            <span className="mt-1 inline-flex items-center gap-1.5 text-xs tabular-nums text-ink-4"><Clock size={12} aria-hidden="true" />{requestedAt(req)}</span>
                          )}
                        </TD>
                        <TD className="hidden align-top lg:table-cell">
                          <div className="flex flex-col items-start gap-1.5">
                            <Badge tone={REBIND_TONE[req.status] || REBIND_DEFAULT} dot>{req.status}</Badge>
                            {req.override_code && (
                              <span className="inline-flex items-center gap-1.5 text-xs text-brand-600"><Send size={12} className="shrink-0" aria-hidden="true" />Sent to Telegram</span>
                            )}
                          </div>
                        </TD>
                        <TD className="align-top text-right">{renderRebindActions(req, false)}</TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </div>

              {/* Phones: stacked rows */}
              <ul className="divide-y divide-line md:hidden">
                {rebindingRequests.map((req) => (
                  <li key={req.id} className="space-y-3 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-ink">{req.employee_name || 'Personnel'}</p>
                        <p className="truncate text-xs text-ink-3">{req.employee_email}</p>
                        {req.employee_role && <div className="mt-1.5"><Chip>{req.employee_role}</Chip></div>}
                      </div>
                      <Badge tone={REBIND_TONE[req.status] || REBIND_DEFAULT} dot>{req.status}</Badge>
                    </div>
                    <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-subtle p-3">
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-ink-3">Current device</dt>
                        <dd className="mt-0.5 truncate font-mono text-xs text-ink-2" title={req.current_device || undefined}>{req.current_device ? `${req.current_device.slice(0, 12)}...` : 'None'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-ink-3">Requested device</dt>
                        <dd className="mt-0.5 truncate font-mono text-xs font-medium text-brand-600" title={req.requested_device || undefined}>{req.requested_device ? `${req.requested_device.slice(0, 12)}...` : 'Unknown'}</dd>
                      </div>
                      <div className="col-span-2 min-w-0">
                        <dt className="text-xs font-medium text-ink-3">Reason</dt>
                        <dd className="mt-0.5 break-anywhere text-[13px] text-ink-2">{req.reason}</dd>
                        {requestedAt(req) && <dd className="mt-1 inline-flex items-center gap-1.5 text-xs tabular-nums text-ink-4"><Clock size={12} aria-hidden="true" />{requestedAt(req)}</dd>}
                      </div>
                      <div className="col-span-2">
                        <dt className="text-xs font-medium text-ink-3">Override code</dt>
                        <dd className="mt-1">{renderOverrideStatus(req)}</dd>
                      </div>
                    </dl>
                    {renderRebindActions(req, true)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {/* ================= Tab 2: Locked users ================= */}
      {activeTab === 'locked' && (
        <Card>
          <CardHeader icon={UserX} title="Locked accounts" description="Accounts frozen by a device mismatch, concurrent access or a geofence violation." />

          {loading && lockedUsers.length === 0 ? <ListSkeleton /> : lockedUsers.length === 0 ? (
            <EmptyState icon={ShieldCheck} title="No locked accounts" description="All accounts are working normally." />
          ) : (
            <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-3">
              {lockedUsers.map((usr) => (
                <article key={usr.id} className="flex flex-col rounded-lg border border-line bg-surface p-4">
                  <div className="flex items-start justify-between gap-3 max-sm:flex-wrap">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar size="md">{usr.full_name?.charAt(0) || 'U'}</Avatar>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-ink">{usr.full_name}</h3>
                        <p className="truncate text-xs text-ink-3">{usr.email}</p>
                      </div>
                    </div>
                    <Badge tone="danger" dot>{usr.role} · Locked</Badge>
                  </div>

                  <div className="mt-4 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2.5">
                    <SectionLabel className="[&>p]:text-danger-700">Violation</SectionLabel>
                    <p className="mt-1 break-anywhere text-[13px] leading-5 text-danger-700">
                      {usr.last_violation || 'Hardware or Geolocation mismatch violation recorded.'}
                    </p>
                  </div>

                  <Button
                    icon={KeyRound}
                    onClick={() => handleGenerateOverride(usr)}
                    className="mt-4 w-full max-sm:h-11"
                  >
                    Generate 4-digit unlock code
                  </Button>
                </article>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ================= Tab 3: Security logs ================= */}
      {activeTab === 'alerts' && (
        <Card>
          <CardHeader icon={ShieldAlert} title="Security logs" description="Every security event recorded across the portal." />
          <Toolbar>
            <label className="relative block w-full sm:w-72">
              <span className="sr-only">Search alerts</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search alerts…"
                className={cn(FIELD.input, 'pl-9 max-sm:h-11')}
              />
            </label>
          </Toolbar>

          {loading && alerts.length === 0 ? <ListSkeleton /> : filteredAlerts.length === 0 ? (
            <EmptyState icon={ShieldCheck} title={searchTerm ? 'No matching alerts' : 'No security events'} description={searchTerm ? `Nothing matches “${searchTerm}”.` : 'Security events will be listed here.'} />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block">
                <Table caption="Security logs" scroll className="table-fixed">
                  <THead>
                    <tr>
                      <TH className="w-[28%]">User</TH>
                      <TH className="w-[22%]">Event</TH>
                      <TH>Details</TH>
                      <TH className="w-[172px] text-right">Status</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {filteredAlerts.map((al) => (
                      <TR key={al.id}>
                        <TD className="align-top">
                          <span className="flex min-w-0 items-center gap-2 font-medium text-ink">
                            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', al.is_resolved ? 'bg-success-600' : 'bg-danger-600')} aria-hidden="true" />
                            <span className="min-w-0 break-words">{al.user_name || al.full_name || 'Unknown'}</span>
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5 pl-3.5 text-xs tabular-nums text-ink-3"><Clock size={12} className="shrink-0 text-ink-4" aria-hidden="true" />{fmtAlertTime(al.created_at)}</span>
                        </TD>
                        <TD className="align-top"><span className="flex flex-wrap items-center gap-1.5"><Chip>{al.event_type}</Chip><Repeats n={al.occurrences} /></span></TD>
                        <TD className="align-top">
                          <span className="block break-words text-[13px] leading-5 text-ink-2">{al.reason}</span>
                          <span className="mt-1 block truncate font-mono text-xs text-ink-4" title={al.attempted_device || undefined}>
                            HW: {al.attempted_device ? `${al.attempted_device.slice(0, 10)}...` : '--'}
                          </span>
                        </TD>
                        <TD className="align-top text-right">
                          {al.is_resolved ? renderResolve(al) : <RowActions persistent>{renderResolve(al)}</RowActions>}
                        </TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </div>

              {/* Mobile rows */}
              <ul className="divide-y divide-line md:hidden">
                {filteredAlerts.map((al) => (
                  <li key={al.id} className="space-y-2.5 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex min-w-0 items-center gap-2 truncate text-sm font-medium text-ink">
                          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', al.is_resolved ? 'bg-success-600' : 'bg-danger-600')} aria-hidden="true" />
                          <span className="min-w-0 truncate">{al.user_name || al.full_name || 'Unknown'}</span>
                        </p>
                        <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-ink-3"><Clock size={12} aria-hidden="true" />{fmtAlertTime(al.created_at)}</p>
                      </div>
                      <span className="flex shrink-0 flex-col items-end gap-1"><Chip>{al.event_type}</Chip><Repeats n={al.occurrences} /></span>
                    </div>
                    <p className="break-anywhere text-[13px] text-ink-2">{al.reason}</p>
                    <div className="flex flex-wrap items-center justify-between gap-3 [&_button]:h-11 [&_button]:w-full">
                      <span className="min-w-0 truncate font-mono text-xs text-ink-3">HW: {al.attempted_device ? `${al.attempted_device.slice(0, 10)}...` : '--'}</span>
                      {renderResolve(al)}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {/* ================= Unlock code dialog ================= */}
      {selectedUser && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) closeOverride(); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="override-title" className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-md sm:rounded-card">
            <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><KeyRound size={18} /></span>
                <div className="min-w-0">
                  <h2 id="override-title" className="truncate text-base font-medium tracking-[-0.01em] leading-6 text-ink">{selectedUser.full_name}</h2>
                  <p className="truncate text-[13px] leading-5 text-ink-3">{selectedUser.email}</p>
                </div>
              </div>
              <IconButton icon={X} label="Close" size="sm" onClick={closeOverride} />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
              <SectionLabel>Single-use unlock code</SectionLabel>
              {overrideLoading ? (
                <div className="mt-2 flex flex-col items-center justify-center gap-2 rounded-control border border-line bg-subtle py-8" role="status">
                  <Loader2 size={22} className="animate-spin text-brand-500" aria-hidden="true" />
                  <span className="text-[13px] font-medium text-ink-3">Generating code…</span>
                </div>
              ) : (
                <>
                  <div className="mt-2 flex items-center justify-between gap-3 rounded-control border border-line bg-subtle px-4 py-3">
                    <span className="pl-1 font-mono text-3xl font-bold tracking-[0.4em] text-ink tabular-nums" aria-live="polite">
                      {overrideCode || '••••'}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={copied ? Check : Copy}
                      onClick={handleCopyCode}
                      title="Copy Code"
                      aria-label={copied ? 'Copied' : 'Copy code'}
                      className={copied ? '[&>svg]:text-success-600' : ''}
                    >
                      {copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  <p className="mt-3 text-[13px] leading-5 text-ink-3">
                    Share this 4-digit code with the employee. It expires in 30 minutes and is single-use.
                  </p>
                  <DescriptionList
                    className="mt-4 border-t border-line pt-4"
                    columns={2}
                    items={[
                      { label: 'Role', value: selectedUser.role },
                      { label: 'Violation', value: selectedUser.last_violation || 'Hardware or Geolocation mismatch' }
                    ]}
                  />
                </>
              )}
            </div>

            <div className="flex shrink-0 justify-end border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,var(--sab))]">
              <Button
                variant="secondary"
                onClick={closeOverride}
                className="w-full max-sm:h-11 sm:w-auto"
              >
                Close
              </Button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
