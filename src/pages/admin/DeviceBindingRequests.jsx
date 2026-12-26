import React, { useState } from 'react';
import { CheckCircle2, XCircle, Laptop, CalendarClock, ArrowRight, History } from 'lucide-react';
import { api } from '../../api/client';
import { formatISTDateTime } from '../../utils/timezone';
import { Button, Badge, EmptyState, SkeletonRows, Avatar, notify } from '../../components/ui';
import { refreshAttentionCounts } from '../../hooks/useAttentionCounts';

const TONE = { Pending: 'warning', Approved: 'brand', Completed: 'success', Rejected: 'danger' };
const shortId = (v, n = 12) => (v && v !== 'None' ? (v.length > n ? `${v.slice(0, n)}…` : v) : 'None');

function Fingerprints({ req }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
      <span className="truncate rounded-md border border-line bg-subtle px-1.5 py-0.5 font-mono text-ink-3" title={req.current_device || undefined}>{shortId(req.current_device)}</span>
      <ArrowRight size={12} className="shrink-0 text-ink-4" aria-hidden="true" />
      <span className="truncate rounded-md border border-brand-100 bg-brand-50 px-1.5 py-0.5 font-mono font-medium text-brand-600" title={req.requested_device || undefined}>{shortId(req.requested_device)}</span>
      <span className="sr-only">Current device to requested device</span>
    </div>
  );
}

/**
 * Device binding (rebinding) requests inside the Requests queue. Uses the same endpoints as the
 * Security page; after a decision the list and the nav badge are refreshed straight away.
 */
export default function DeviceBindingRequests({ requests, loading, tab, currentUserId, onChanged }) {
  const [busyId, setBusyId] = useState(null);
  const [confirmRejectId, setConfirmRejectId] = useState(null);
  const pending = requests.filter((r) => r.status === 'Pending');
  const past = requests.filter((r) => r.status !== 'Pending');
  const rows = tab === 'active' ? pending : past;

  const decide = async (req, action) => {
    setBusyId(req.id);
    try {
      const res = await api.post(`/security/rebinding/${req.id}/${action}`, {});
      notify.success(action === 'approve' ? 'Device change approved' : 'Device change rejected', req.employee_name);
      if (action === 'approve' && res?.message) notify.info?.(res.message);
      setConfirmRejectId(null);
    } catch (err) {
      notify.error(action === 'approve' ? 'Couldn’t approve the device change' : 'Couldn’t reject the device change', err.message);
    } finally {
      setBusyId(null);
      await onChanged?.();
      refreshAttentionCounts();
    }
  };

  if (rows.length === 0) {
    if (loading) return <div className="p-5"><SkeletonRows rows={3} /></div>;
    return tab === 'active'
      ? <EmptyState icon={CheckCircle2} title="No device requests waiting" description="When an employee asks to sign in on a new device, the request appears here." />
      : <EmptyState icon={History} title="No decided device requests" description="Approved and rejected device changes will be listed here." />;
  }

  return (
    <ul className="divide-y divide-line">
      {rows.map((req) => {
        const isSelf = String(req.user_id) === String(currentUserId);
        const busy = busyId === req.id;
        const confirming = confirmRejectId === req.id;
        return (
          <li key={req.id} className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-subtle/60 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
            <article className="flex min-w-0 flex-1 items-start gap-3">
              <Avatar name={req.employee_name || 'U'}><span aria-hidden="true">{(req.employee_name || 'U').charAt(0).toUpperCase()}</span></Avatar>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="truncate text-sm font-semibold text-ink">{req.employee_name}</h3>
                    <Badge tone="neutral"><Laptop size={12} className="mr-1 inline" aria-hidden="true" />New device</Badge>
                    {tab !== 'active' && <Badge tone={TONE[req.status] || 'danger'} dot>{req.status}</Badge>}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-ink-3"><span className="font-mono">{req.employee_id}</span> · {req.employee_role}</p>
                </div>
                <Fingerprints req={req} />
                <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] tabular-nums text-ink-2">
                  <div className="flex items-center gap-1.5">
                    <dt className="sr-only">Requested</dt>
                    <CalendarClock size={14} className="text-ink-4" aria-hidden="true" />
                    <dd>Raised {req.created_at ? formatISTDateTime(req.created_at) : '—'}</dd>
                  </div>
                  {tab !== 'active' && req.decision_at && (
                    <div className="flex items-center gap-1.5">
                      <dt className="sr-only">Decision</dt>
                      <dd>{req.status} {formatISTDateTime(req.decision_at)}{req.action_by_name ? ` by ${req.action_by_name}` : ''}</dd>
                    </div>
                  )}
                </dl>
                {req.reason && <p className="break-anywhere text-[13px] leading-5 text-ink-3">&ldquo;{req.reason}&rdquo;</p>}
              </div>
            </article>

            {tab === 'active' && (
              <div className="grid shrink-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:flex sm:items-center sm:justify-end sm:pl-[52px] lg:pl-0">
                {isSelf ? (
                  <span className="col-span-2 inline-flex items-center gap-1.5 text-[13px] text-ink-3">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-600" aria-hidden="true" />Self-Approval Forbidden
                  </span>
                ) : confirming ? (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => setConfirmRejectId(null)} disabled={busy} className="w-full max-sm:h-11 sm:w-auto">Keep request</Button>
                    <Button size="sm" variant="danger" icon={XCircle} onClick={() => decide(req, 'reject')} loading={busy} disabled={busy} className="w-full max-sm:h-11 sm:w-auto">Confirm reject</Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="danger-soft" icon={XCircle} onClick={() => setConfirmRejectId(req.id)} disabled={busy} className="w-full max-sm:h-11 sm:w-auto">Reject</Button>
                    <Button size="sm" variant="success" icon={CheckCircle2} onClick={() => decide(req, 'approve')} loading={busy} disabled={busy} className="w-full max-sm:h-11 sm:w-auto">Approve device</Button>
                  </>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
