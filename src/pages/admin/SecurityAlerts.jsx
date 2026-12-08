import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldAlert, KeyRound, RefreshCw, UserX, Copy, Check, X, Loader2,
  CheckCircle2, ShieldCheck, Search, Laptop, Clock, Send
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  PageHeader, Card, CardHeader, StatCard, Button, IconButton, Badge, EmptyState, SkeletonRows,
  Callout, Avatar, DescriptionList, SectionLabel, Toolbar, Table, THead, TH, TR, TD, FIELD, cn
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
      <div className={cn('flex flex-wrap items-center gap-2', full ? '' : 'justify-end')}>
        <Button
          variant="success"
          size="sm"
          icon={Check}
          onClick={() => handleApproveRebinding(req.id)}
          className={full ? 'flex-1' : ''}
        >
          Approve
        </Button>
        <Button
          variant="danger-soft"
          size="sm"
          icon={X}
          onClick={() => handleRejectRebinding(req.id)}
          className={full ? 'flex-1' : ''}
        >
          Reject
        </Button>
      </div>
    ) : (
      <span className="text-xs text-ink-3">
        {req.decision_at ? new Date(req.decision_at).toLocaleDateString() : 'Processed'}
      </span>
    )
  );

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
              'inline-flex h-8 cursor-pointer items-center gap-2 rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150',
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
            className={cn('w-full sm:w-auto', loading && '[&>svg]:animate-spin')}
          >
            Refresh
          </Button>
        )}
        tabs={tabBar}
      />

      {/* ================= Summary ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Security summary">
        <StatCard label="Pending device requests" value={pendingRebindCount} icon={Laptop} tone="warning" hint={`${rebindingRequests.length} requests in total`} loading={summaryLoading} />
        <StatCard label="Locked users" value={lockedUsers.length} icon={UserX} tone="danger" hint="Need an unlock code" loading={summaryLoading} />
        <StatCard label="Open alerts" value={activeAlertsCount} icon={ShieldAlert} tone="danger" hint="Not resolved yet" loading={summaryLoading} />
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
              {/* Desktop table */}
              <div className="hidden lg:block">
                <Table caption="Device rebinding requests">
                  <THead>
                    <tr>
                      <TH>Employee</TH>
                      <TH>Role</TH>
                      <TH>Current device</TH>
                      <TH>Requested device</TH>
                      <TH>Reason</TH>
                      <TH>Status</TH>
                      <TH>Override code</TH>
                      <TH className="text-right">Actions</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {rebindingRequests.map((req) => (
                      <TR key={req.id}>
                        <TD>
                          <span className="block font-medium text-ink">{req.employee_name || 'Personnel'}</span>
                          <span className="block text-xs text-ink-3">{req.employee_email}</span>
                        </TD>
                        <TD><Chip>{req.employee_role}</Chip></TD>
                        <TD className="font-mono text-xs text-ink-3" title={req.current_device || undefined}>
                          {req.current_device ? `${req.current_device.slice(0, 12)}...` : 'None'}
                        </TD>
                        <TD className="font-mono text-xs font-medium text-brand-600" title={req.requested_device || undefined}>
                          {req.requested_device ? `${req.requested_device.slice(0, 12)}...` : 'Unknown'}
                        </TD>
                        <TD className="max-w-xs truncate" title={req.reason}>{req.reason}</TD>
                        <TD><Badge tone={REBIND_TONE[req.status] || REBIND_DEFAULT} dot>{req.status}</Badge></TD>
                        <TD>{renderOverrideStatus(req)}</TD>
                        <TD className="text-right">{renderRebindActions(req, false)}</TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </div>

              {/* Mobile / tablet rows */}
              <ul className="divide-y divide-line lg:hidden">
                {rebindingRequests.map((req) => (
                  <li key={req.id} className="space-y-3 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{req.employee_name || 'Personnel'}</p>
                        <p className="truncate text-xs text-ink-3">{req.employee_email}</p>
                        <div className="mt-1.5"><Chip>{req.employee_role}</Chip></div>
                      </div>
                      <Badge tone={REBIND_TONE[req.status] || REBIND_DEFAULT} dot>{req.status}</Badge>
                    </div>
                    <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-subtle p-3">
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-ink-3">Current device</dt>
                        <dd className="mt-0.5 truncate font-mono text-xs text-ink-2">{req.current_device ? `${req.current_device.slice(0, 12)}...` : 'None'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-ink-3">Requested device</dt>
                        <dd className="mt-0.5 truncate font-mono text-xs font-medium text-brand-600">{req.requested_device ? `${req.requested_device.slice(0, 12)}...` : 'Unknown'}</dd>
                      </div>
                      <div className="col-span-2 min-w-0">
                        <dt className="text-xs font-medium text-ink-3">Reason</dt>
                        <dd className="mt-0.5 break-anywhere text-[13px] text-ink-2">{req.reason}</dd>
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
            <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
              {lockedUsers.map((usr) => (
                <article key={usr.id} className="flex flex-col rounded-lg border border-line bg-surface p-4">
                  <div className="flex items-start justify-between gap-3">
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
                    className="mt-4 w-full"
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
                className={cn(FIELD.input, 'pl-9')}
              />
            </label>
          </Toolbar>

          {loading && alerts.length === 0 ? <ListSkeleton /> : filteredAlerts.length === 0 ? (
            <EmptyState icon={ShieldCheck} title={searchTerm ? 'No matching alerts' : 'No security events'} description={searchTerm ? `Nothing matches “${searchTerm}”.` : 'Security events will be listed here.'} />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block">
                <Table caption="Security logs">
                  <THead>
                    <tr>
                      <TH>Time</TH>
                      <TH>User</TH>
                      <TH>Event</TH>
                      <TH>Details</TH>
                      <TH>Hardware ID</TH>
                      <TH className="text-right">Status</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {filteredAlerts.map((al) => (
                      <TR key={al.id}>
                        <TD className="whitespace-nowrap text-xs text-ink-3 tabular-nums">
                          <span className="inline-flex items-center gap-1.5"><Clock size={12} className="text-ink-4" aria-hidden="true" />{fmtAlertTime(al.created_at)}</span>
                        </TD>
                        <TD className="font-medium text-ink">
                          <span className="inline-flex items-center gap-2">
                            {!al.is_resolved && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger-600" title="Open" aria-hidden="true" />}
                            {al.user_name || al.full_name || 'Unknown'}
                          </span>
                        </TD>
                        <TD><Chip>{al.event_type}</Chip></TD>
                        <TD className="max-w-sm">{al.reason}</TD>
                        <TD className="font-mono text-xs text-ink-3" title={al.attempted_device || undefined}>
                          {al.attempted_device ? `${al.attempted_device.slice(0, 10)}...` : '--'}
                        </TD>
                        <TD className="text-right">{renderResolve(al)}</TD>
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
                        <p className="flex items-center gap-2 truncate text-sm font-medium text-ink">
                          {!al.is_resolved && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger-600" aria-hidden="true" />}
                          {al.user_name || al.full_name || 'Unknown'}
                        </p>
                        <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-ink-3"><Clock size={12} aria-hidden="true" />{fmtAlertTime(al.created_at)}</p>
                      </div>
                      <Chip>{al.event_type}</Chip>
                    </div>
                    <p className="break-anywhere text-[13px] text-ink-2">{al.reason}</p>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="break-all font-mono text-xs text-ink-3">HW: {al.attempted_device ? `${al.attempted_device.slice(0, 10)}...` : '--'}</span>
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
          <div role="dialog" aria-modal="true" aria-labelledby="override-title" className="shm-menu flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-pop sm:rounded-card">
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><KeyRound size={18} /></span>
                <div className="min-w-0">
                  <h2 id="override-title" className="truncate font-display text-base font-semibold leading-6 text-ink">{selectedUser.full_name}</h2>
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

            <div className="flex shrink-0 justify-end border-t border-line bg-subtle px-5 py-3">
              <Button
                variant="secondary"
                onClick={closeOverride}
                className="w-full sm:w-auto"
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
