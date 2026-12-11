import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Eye, Pencil, CalendarDays, Download, RefreshCw, Search, Users, Banknote, MinusCircle, Wallet, UserX, Settings2, ChevronDown, ChevronUp, ArrowUpDown, FileSpreadsheet, PlayCircle, Check, Loader2,
  AlertTriangle, ChevronLeft, ChevronRight
} from 'lucide-react';
import { api, downloadProtectedFile } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  CARD, FIELD, PRIMARY_BTN, GHOST_BTN, ICON_BTN, StatusPill, Chip, Alert, ConfirmDialog
} from './payroll/ui';
import {
  CardHeader, CardBody, CardFooter, StatCard, Toolbar, EmptyState, Skeleton, IconButton, Badge, cn, FIELD as UI_FIELD,
  Meter, TickMeter, CHART, TABLE, RowActions as RowActionsCluster, notify
} from '../../components/ui';
import { EDITABLE, inr, num } from './payroll/format';
import ItemDrawer from './payroll/ItemDrawer';

const PAGE_SIZE = 20;
const CATEGORIES = ['Staff', 'Intern', 'Accountant', 'HR'];

const hasOverrides = (it) => Boolean(it.overrides && Object.keys(it.overrides).length);
const gross = (it) => Number(it.result?.gross ?? it.gross ?? 0);
const deds = (it) => Number(it.result?.totalDeductions ?? it.deductions ?? 0);
const net = (it) => Number(it.result?.net ?? it.net ?? 0);
const approvedLeave = (it) => Number(it.attendance?.paidLeaveDays || 0) + Number(it.attendance?.paidEmergencyDays || 0);
const unpaid = (it) => Number(it.result?.unpaidDays || 0);

const SORTERS = {
  employeeId: (it) => it.employee?.employee_id || '',
  name: (it) => it.employee?.full_name || '',
  department: (it) => it.employee?.department || it.employee?.role || '',
  present: (it) => Number(it.attendance?.presentDays || 0),
  absent: (it) => Number(it.attendance?.absentDays || 0),
  late: (it) => Number(it.attendance?.lateArrivals || 0),
  paidLeave: (it) => approvedLeave(it) + Number(it.result?.paidLeaveUsed || 0),
  unpaid,
  gross,
  deductions: deds,
  net
};

// [sortKey, label, width class]. Employee cell carries ID + department, so the table fits without sideways scroll.
const COLUMNS = [
  ['name', 'Employee', 'w-[18%]'], ['present', 'Present', 'w-[6.5%]'], ['absent', 'Absent', 'w-[6.5%]'], ['late', 'Late', 'w-[5.5%]'],
  ['paidLeave', 'Paid lv', 'w-[6.5%]'], ['unpaid', 'Unpaid', 'w-[6.5%]'], ['gross', 'Gross', 'w-[9.5%]'], ['deductions', 'Deductions', 'w-[9.5%]'], ['net', 'Net', 'w-[10%]']
];

function Toggle({ id, checked, onChange, disabled, label }) {
  return (
    <label htmlFor={id} className={`flex items-center justify-between gap-3 max-sm:min-h-9 ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}>
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      <span className="relative inline-flex">
        <input id={id} type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-5 w-9 rounded-full bg-line-strong transition-colors duration-150 peer-checked:bg-brand-500 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-surface shadow-card transition-transform duration-150 peer-checked:translate-x-4 motion-reduce:transition-none" />
      </span>
    </label>
  );
}

function PolicyCard({ policy, isAdmin, onSaved }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(policy);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  const ro = !isAdmin;
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const roles = draft.lateRoles || [];

  const save = async () => {
    setSaving(true); setMsg(null);
    try {
      const res = await api.put('/payroll/policy', {
        lateEnabled: draft.lateEnabled, lateThreshold: Number(draft.lateThreshold), latePenaltyDays: Number(draft.latePenaltyDays ?? 0.5), lateCarryForward: draft.lateCarryForward,
        lateRoles: roles, divisorMode: draft.divisorMode, fixedDivisor: Number(draft.fixedDivisor),
        overtimeEnabled: Boolean(draft.overtimeEnabled), overtimeMultiplier: Number(draft.overtimeMultiplier || 1.5),
        halfDayEnabled: Boolean(draft.halfDayEnabled)
      });
      setMsg({ type: 'success', text: res.message || 'Policy saved.' });
      notify.success('Payroll policy saved', 'Applies the next time payroll is generated.');
      onSaved(res.policy);
    } catch (err) {
      setMsg({ type: 'error', text: err.message || 'Failed to save policy.' });
      notify.error('Couldn’t save payroll policy', err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={cn(CARD, 'min-w-0')}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-start justify-between gap-3 rounded-card px-5 py-4 max-sm:px-4 text-left transition-colors duration-150 hover:bg-subtle/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
        <span className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><Settings2 size={16} /></span>
          <span className="min-w-0">
            <span className="block font-display text-[15px] font-semibold leading-6 text-ink">Payroll policy</span>
            <span className="mt-0.5 block text-[13px] leading-5 text-ink-3">
              Late penalty {policy.lateEnabled ? `on · ${policy.lateThreshold} lates = ${Number(policy.latePenaltyDays ?? 0.5) === 0.5 ? 'half day' : `${policy.latePenaltyDays ?? 0.5} day${Number(policy.latePenaltyDays) === 1 ? '' : 's'}`}` : 'off'} · Divisor {policy.divisorMode === 'fixed' ? `fixed ${policy.fixedDivisor} days` : `${policy.divisorMode} days`} · Overtime pay {policy.overtimeEnabled ? `on (${policy.overtimeMultiplier}×)` : 'off'} · Half-days {policy.halfDayEnabled ? 'deducted' : 'not deducted'}
              {ro && ' · Read-only'}
            </span>
          </span>
        </span>
        <span className="mt-1.5 shrink-0 text-ink-3">{open ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}</span>
      </button>
      {open && (
        <div className="space-y-5 border-t border-line p-5 max-sm:p-4">
          <div className="grid grid-cols-1 gap-6 max-sm:gap-4 md:grid-cols-2">
            <div className="space-y-4 rounded-lg border border-line bg-subtle p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">Late arrivals</p>
              <Toggle id="pol-late" label="Late penalty enabled" checked={Boolean(draft.lateEnabled)} disabled={ro} onChange={(v) => set('lateEnabled', v)} />
              <div>
                <label htmlFor="pol-threshold" className={UI_FIELD.label}>Late arrivals per penalty</label>
                <input id="pol-threshold" type="number" min="1" value={draft.lateThreshold ?? ''} disabled={ro} onChange={(e) => set('lateThreshold', e.target.value)} className={FIELD} />
              </div>
              <div>
                <label htmlFor="pol-penalty-days" className={UI_FIELD.label}>Salary deducted per penalty (days)</label>
                <input id="pol-penalty-days" type="number" min="0.5" max="5" step="0.5" value={draft.latePenaltyDays ?? 0.5} disabled={ro} onChange={(e) => set('latePenaltyDays', e.target.value)} className={FIELD} />
                <p className="mt-1 text-xs text-ink-3">0.5 = half-day salary. Default: 3 lates = half day.</p>
              </div>
              <Toggle id="pol-carry" label="Carry forward leftover lates" checked={Boolean(draft.lateCarryForward)} disabled={ro} onChange={(v) => set('lateCarryForward', v)} />
              <fieldset>
                <legend className={UI_FIELD.label}>Apply to categories <span className="font-normal text-ink-3">(none = all)</span></legend>
                <div className="flex flex-wrap gap-3">
                  {CATEGORIES.map((c) => (
                    <label key={c} className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2 max-sm:min-h-9">
                      <input type="checkbox" disabled={ro} checked={roles.includes(c)} onChange={(e) => set('lateRoles', e.target.checked ? [...roles, c] : roles.filter((x) => x !== c))} className="h-4 w-4 accent-brand-500" />
                      {c}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            <fieldset className="space-y-2.5 rounded-lg border border-line bg-subtle p-4">
              <legend className="sr-only">Daily rate divisor</legend>
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3" aria-hidden="true">Daily rate divisor</p>
              {[['fixed', 'Fixed number of days'], ['calendar', 'Calendar days in month'], ['working', 'Working days in month']].map(([v, l]) => (
                <label key={v} className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2 max-sm:min-h-9">
                  <input type="radio" name="pol-divisor" value={v} disabled={ro} checked={draft.divisorMode === v} onChange={() => set('divisorMode', v)} className="h-4 w-4 accent-brand-500" />
                  {l}
                </label>
              ))}
              {draft.divisorMode === 'fixed' && (
                <div className="pl-6">
                  <label htmlFor="pol-fixed" className={UI_FIELD.label}>N days</label>
                  <input id="pol-fixed" type="number" min="1" value={draft.fixedDivisor ?? ''} disabled={ro} onChange={(e) => set('fixedDivisor', e.target.value)} className={`${FIELD} max-w-[8rem]`} />
                </div>
              )}
              <div className="space-y-3 border-t border-line pt-4">
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">Overtime &amp; half-days</p>
                <Toggle id="pol-ot" label="Pay overtime (hours beyond the shift)" checked={Boolean(draft.overtimeEnabled)} disabled={ro} onChange={(v) => set('overtimeEnabled', v)} />
                {draft.overtimeEnabled && (
                  <div className="pl-6">
                    <label htmlFor="pol-ot-x" className={UI_FIELD.label}>Overtime rate (× hourly rate)</label>
                    <input id="pol-ot-x" type="number" min="1" max="5" step="0.25" value={draft.overtimeMultiplier ?? 1.5} disabled={ro} onChange={(e) => set('overtimeMultiplier', e.target.value)} className={`${FIELD} max-w-[8rem]`} />
                  </div>
                )}
                <Toggle id="pol-half" label="Deduct half-days (worked under half a shift)" checked={Boolean(draft.halfDayEnabled)} disabled={ro} onChange={(v) => set('halfDayEnabled', v)} />
                <p className="text-xs leading-5 text-ink-3">Hourly rate = daily rate ÷ shift length. A half-day counts as 0.5 day, covered by paid leave first.</p>
              </div>
            </fieldset>
          </div>
          {msg && <Alert type={msg.type}>{msg.text}</Alert>}
          <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] text-ink-3">Applies the next time payroll is generated.</p>
          {isAdmin && (
            <div className="flex justify-end max-sm:w-full">
              <button type="button" onClick={save} disabled={saving} className={cn(PRIMARY_BTN, 'max-sm:h-11 max-sm:w-full')}>
                {saving && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}Save policy
              </button>
            </div>
          )}
          </div>
        </div>
      )}
    </section>
  );
}

function RowFlags({ it, status }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <StatusPill status={status} />
      {hasOverrides(it) && <Chip tone="purple" title={Object.keys(it.overrides).join(', ')}>Adjusted</Chip>}
      {it.structure?.configured === false && <Chip tone="amber"><AlertTriangle size={10} aria-hidden="true" />No salary structure</Chip>}
    </div>
  );
}

const ICON_SM = 'flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500';

function RowActions({ it, canEditRow, onView, onEdit, onAttendance, onDownload, onRegenerate, compact = false }) {
  const name = it.employee?.full_name || 'employee';
  const btn = compact ? ICON_SM : cn(ICON_BTN, 'max-sm:h-11 max-sm:w-11');
  const Wrap = compact ? RowActionsCluster : 'div';
  return (
    <Wrap className={compact ? 'gap-0.5' : 'flex flex-wrap items-center justify-end gap-1.5'}>
      <button type="button" onClick={onView} className={btn} aria-label={`View details for ${name}`} title="View details"><Eye size={15} aria-hidden="true" /></button>
      {canEditRow && <button type="button" onClick={onEdit} className={btn} aria-label={`Edit payroll for ${name}`} title="Edit payroll"><Pencil size={15} aria-hidden="true" /></button>}
      <button type="button" onClick={onAttendance} className={btn} aria-label={`View attendance for ${name}`} title="View attendance"><CalendarDays size={15} aria-hidden="true" /></button>
      <button type="button" onClick={onDownload} className={btn} aria-label={`Download paysheet for ${name}`} title="Download paysheet"><Download size={15} aria-hidden="true" /></button>
      {canEditRow && <button type="button" onClick={onRegenerate} className={btn} aria-label={`Regenerate payroll for ${name}`} title="Regenerate this employee"><RefreshCw size={15} aria-hidden="true" /></button>}
    </Wrap>
  );
}

export default function PayrollRunPanel({ month }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const role = user?.role;
  const isAdmin = role === 'Admin';
  const isHR = role === 'HR';
  const canOperate = isAdmin || isHR;

  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState({ key: '', run: null, items: [], error: '' });
  const [policy, setPolicy] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [drawer, setDrawer] = useState(null); // { userId, edit }

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [flagFilter, setFlagFilter] = useState('all');
  const [sort, setSort] = useState({ key: 'name', dir: 1 });
  const [page, setPage] = useState(1);

  const fetchKey = `${month}|${reloadKey}`;
  const reload = () => setReloadKey((k) => k + 1);

  useEffect(() => {
    let cancelled = false;
    api.get(`/payroll/runs/${month}`)
      .then((d) => { if (!cancelled) setData({ key: fetchKey, run: d.run || null, items: d.items || [], error: '' }); })
      .catch((err) => { if (!cancelled) setData({ key: fetchKey, run: null, items: [], error: err.message || 'Failed to load payroll.' }); });
    return () => { cancelled = true; };
  }, [month, fetchKey]);

  useEffect(() => {
    let cancelled = false;
    api.get('/payroll/policy')
      .then((d) => { if (!cancelled) setPolicy(d.policy || {}); })
      .catch(() => { if (!cancelled) setPolicy({}); });
    return () => { cancelled = true; };
  }, []);

  useRealtimeEvent('payroll:updated', (d) => { if (!d || !d.month || d.month === month) reload(); });

  const loadedMonth = data.key.split('|')[0];
  const loading = loadedMonth !== month;
  const run = loading ? null : data.run;
  const status = run?.status || null;
  const items = useMemo(() => (loading ? [] : data.items), [loading, data.items]);
  const editableRun = Boolean(run && EDITABLE.includes(status));
  const canEditRow = (it) => canOperate && editableRun && !(isHR && String(it.user_id) === String(user?.id));
  const anyOverrides = data.items.some(hasOverrides);

  const showMsg = (type, text) => setMsg({ type, text });

  /* ---------------- Actions ---------------- */
  const runGenerate = async (userIds, resetAdjustments, confirmPartial = false) => {
    const body = {};
    if (userIds) body.userIds = userIds;
    if (resetAdjustments) body.resetAdjustments = true;
    if (confirmPartial) body.confirmPartial = true;
    try {
      const res = await api.post(`/payroll/runs/${month}/generate`, body);
      showMsg('success', res.message || 'Payroll generated.');
      notify.success('Payroll generated', month);
      reload();
    } catch (err) {
      if (!err.data?.partialMonth) throw err;
      // Month isn't over: ask once more (opened after the current dialog closes)
      setTimeout(() => setConfirm({
        title: 'Month not finished yet',
        subtitle: `${month} · ${err.data.remainingWorkingDays} working day${err.data.remainingWorkingDays === 1 ? '' : 's'} left`,
        body: (
          <>
            <p>{err.data.error}</p>
            <p className="rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-[13px] text-warning-700">Best practice: generate after the last working day so payslips are final.</p>
          </>
        ),
        confirmLabel: 'Generate anyway',
        onConfirm: () => runGenerate(userIds, resetAdjustments, true)
      }), 0);
    }
  };

  const askGenerate = (target) => {
    const ids = target ? [String(target.user_id)] : null;
    const withOverrides = target ? hasOverrides(target) : anyOverrides;
    const who = target ? (target.employee?.full_name || 'this employee') : 'all employees';
    if (withOverrides) {
      setConfirm({
        title: 'Keep manual adjustments?',
        subtitle: `Regenerate ${who} · ${month}`,
        body: (
          <>
            <p>{target ? 'This employee has' : 'Some employees have'} manual adjustments. Keeping them re-applies the overrides on top of the recalculated values.</p>
            <p className="rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-[13px] text-danger-700">Discarding removes every manual adjustment{target ? ' for this employee' : ''} and cannot be undone.</p>
          </>
        ),
        options: [
          { value: 'discard', label: 'Discard adjustments', tone: 'softDanger' },
          { value: 'keep', label: 'Keep manual adjustments', tone: 'primary' }
        ],
        onConfirm: (v) => runGenerate(ids, v === 'discard')
      });
    } else {
      setConfirm({
        title: target ? 'Regenerate employee payroll' : (data.items.length ? 'Regenerate payroll' : 'Generate payroll'),
        subtitle: `${who} · ${month}`,
        body: <p>Payroll will be calculated from attendance, leave and salary structures and saved for {who}.</p>,
        confirmLabel: target ? 'Regenerate' : 'Generate',
        onConfirm: () => runGenerate(ids, false)
      });
    }
  };



  const downloadMonth = async () => {
    setBusy('excel');
    try { await downloadProtectedFile(`/api/payroll/runs/${month}/export`, `Payroll_${month}.xlsx`); }
    catch (err) { showMsg('error', err.message || 'Download failed.'); }
    finally { setBusy(''); }
  };
  const downloadItem = async (it) => {
    try { await downloadProtectedFile(`/api/payroll/runs/${month}/items/${it.user_id}/export`, `Paysheet_${it.employee?.employee_id || it.user_id}_${month}.xlsx`); }
    catch (err) { showMsg('error', err.message || 'Download failed.'); }
  };
  const goAttendance = () => navigate('/admin/attendance');

  /* ---------------- Derived ---------------- */
  const totals = useMemo(() => ({
    count: items.length,
    gross: items.reduce((s, it) => s + gross(it), 0),
    deds: items.reduce((s, it) => s + deds(it), 0),
    net: items.reduce((s, it) => s + net(it), 0),
    unpaidCount: items.filter((it) => unpaid(it) > 0).length
  }), [items]);

  const roleOptions = useMemo(() => [...new Set(items.map((it) => it.employee?.role).filter(Boolean))].sort(), [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((it) => {
      const e = it.employee || {};
      if (q && !`${e.full_name || ''} ${e.employee_id || ''} ${e.designation || ''}`.toLowerCase().includes(q)) return false;
      if (roleFilter !== 'all' && e.role !== roleFilter) return false;
      if (flagFilter === 'adjusted' && !hasOverrides(it)) return false;
      if (flagFilter === 'unpaid' && !(unpaid(it) > 0)) return false;
      if (flagFilter === 'nostructure' && it.structure?.configured !== false) return false;
      return true;
    });
    const get = SORTERS[sort.key];
    return [...list].sort((a, b) => {
      const x = get(a); const y = get(b);
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [items, search, roleFilter, flagFilter, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const curPage = Math.min(page, pages);
  const pageItems = filtered.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);

  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: -s.dir } : { key, dir: 1 }));
  const drawerItem = drawer ? items.find((it) => String(it.user_id) === String(drawer.userId)) : null;
  const rowStatus = status;


  const cell = 'border-b border-line px-2.5 py-3 align-middle';
  const numCell = `${cell} whitespace-nowrap text-right tabular-nums text-ink-2`;

  return (
    <div className="flex flex-col gap-6">
      {/* Run status + primary actions */}
      <section className={cn(CARD, 'flex min-w-0 flex-col')} aria-label={`Monthly payroll ${month}`}>
        <CardHeader
          icon={FileSpreadsheet}
          title={`Monthly payroll · ${month}`}
          badge={loading ? <Skeleton className="h-5 w-20 rounded-full" /> : run ? <StatusPill status="Generated" /> : <Badge tone="neutral">Not generated yet</Badge>}
          description={run?.generated_at
            ? <>Last generated {new Date(run.generated_at).toLocaleString('en-IN')} · payslips are sent to employees on generate, and stay editable.</>
            : 'Generate to calculate salaries from attendance and send payslips to employees.'}
          divider={Boolean(msg || (data.error && !loading))}
          className="max-sm:[&>div:last-child]:w-full"
          actions={(
            <>
              {run && (
                <button type="button" onClick={downloadMonth} disabled={Boolean(busy)} className={cn(GHOST_BTN, 'max-sm:w-full')}>
                  {busy === 'excel' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}Download Excel
                </button>
              )}
              {canOperate && (!run || EDITABLE.includes(status)) && (
                <>
                  <button type="button" onClick={() => askGenerate(null)} disabled={Boolean(busy)} className={cn(PRIMARY_BTN, 'max-sm:w-full')}>
                    <PlayCircle size={16} aria-hidden="true" />{data.items.length ? 'Regenerate payroll (all)' : 'Generate payroll (all)'}
                  </button>
                </>
              )}
            </>
          )}
        />
        {(msg || (data.error && !loading)) && (
          <CardBody className="space-y-3 py-4">
            {msg && <Alert type={msg.type}>{msg.text}</Alert>}
            {data.error && !loading && <Alert>{data.error}</Alert>}
          </CardBody>
        )}
        {!(msg || (data.error && !loading)) && <div className="pb-3" aria-hidden="true" />}
      </section>

      {/* Totals */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Payroll overview">
        <StatCard loading={loading} label="Total net payroll" value={inr(totals.net)} icon={Wallet} tone="success" hint={month}
          chart={totals.gross > 0 ? <Meter value={totals.net} max={totals.gross} tone="success" label="Net pay as a share of gross" /> : null} />
        <StatCard loading={loading} label="Total gross" value={inr(totals.gross)} icon={Banknote} tone="navy"
          hint={totals.gross > 0 ? `${Math.round((totals.net / totals.gross) * 100)}% paid out as net` : null} />
        <StatCard loading={loading} label="Total deductions" value={inr(totals.deds)} icon={MinusCircle} tone="danger"
          hint={totals.gross > 0 ? `${Math.round((totals.deds / totals.gross) * 100)}% of gross` : null}
          chart={totals.gross > 0 ? <Meter value={totals.deds} max={totals.gross} tone="danger" label="Deductions as a share of gross" /> : null} />
        <StatCard loading={loading} label="Total employees" value={num(totals.count)} icon={Users} tone="brand" hint={month} />
        <StatCard loading={loading} label="With unpaid leave" value={num(totals.unpaidCount)} icon={UserX} tone="warning"
          hint={totals.count > 0 ? `of ${num(totals.count)} employees` : null}
          chart={totals.count > 0 ? (
            <TickMeter ticks={28} height={22} total={totals.count} unit="employees" restLabel="Fully paid"
              segments={[{ label: 'With unpaid leave', value: totals.unpaidCount, color: CHART.blue }]}
              label={`${totals.unpaidCount} of ${totals.count} employees have unpaid leave`} />
          ) : null} />
        <StatCard loading={loading} label="Payslips sent" value={run ? num(items.length) : '0'} icon={FileSpreadsheet} tone="neutral" hint={run ? 'Published to employee portal' : 'Generate to send'} />
      </section>

      {policy && <PolicyCard key={JSON.stringify(policy)} policy={policy} isAdmin={isAdmin} onSaved={(p) => p && setPolicy(p)} />}

      {/* Employee rows */}
      <section className={cn(CARD, 'flex min-w-0 flex-col')}>
        <CardHeader title="Employee payroll" description={`${filtered.length} of ${items.length} employees`} />
        <Toolbar>
          <div className="relative w-full sm:w-64">
            <label htmlFor="pr-search" className="sr-only">Search employees</label>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
            <input id="pr-search" type="search" placeholder="Search name or ID" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={cn(UI_FIELD.input, 'pl-9 max-sm:h-11')} />
          </div>
          <label htmlFor="pr-role" className="sr-only">Filter by role</label>
          <select id="pr-role" value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }} className={cn(UI_FIELD.select, 'w-full max-sm:h-11 sm:w-auto')}>
            <option value="all">All roles</option>
            {roleOptions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <label htmlFor="pr-flag" className="sr-only">Filter by status</label>
          <select id="pr-flag" value={flagFilter} onChange={(e) => { setFlagFilter(e.target.value); setPage(1); }} className={cn(UI_FIELD.select, 'w-full max-sm:h-11 sm:w-auto')}>
            <option value="all">All statuses</option>
            <option value="adjusted">Adjusted</option>
            <option value="unpaid">Has unpaid leave</option>
            <option value="nostructure">No salary structure</option>
          </select>
        </Toolbar>

        {loading ? (
          <div className="divide-y divide-line" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 px-5 py-3">
                <div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-3.5 w-40" /><Skeleton className="h-3 w-28" /></div>
                <Skeleton className="hidden h-3.5 w-16 md:block" />
                <Skeleton className="hidden h-3.5 w-16 md:block" />
                <Skeleton className="h-3.5 w-20" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={FileSpreadsheet} title="No payroll for this month yet" description={canOperate ? 'Generate to calculate payroll and send payslips.' : 'Payroll will appear here once HR or Admin generates it.'} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Search} compact title="No employees match the current filters" />
        ) : (
          <>
            <div className={cn('hidden xl:block', TABLE.scroll)}>
              <table className="w-full table-fixed border-separate border-spacing-0 text-left text-sm">
                <caption className="sr-only">Employee payroll for {month}</caption>
                <thead className="bg-subtle">
                  <tr className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3">
                    {COLUMNS.map(([k, l, w]) => (
                      <th key={k} scope="col" aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className={`${w} sticky top-0 z-[1] border-b border-line bg-subtle px-2.5 py-2.5 ${k === 'name' ? 'pl-5' : 'text-right'}`}>
                        <button type="button" onClick={() => toggleSort(k)} className={`inline-flex max-w-full cursor-pointer items-center gap-1 whitespace-nowrap rounded uppercase transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${k === 'name' ? '' : 'flex-row-reverse'} ${sort.key === k ? 'text-ink' : ''}`}>
                          {l}{sort.key === k ? (sort.dir === 1 ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />) : <ArrowUpDown size={11} className="opacity-40" aria-hidden="true" />}
                        </button>
                      </th>
                    ))}
                    <th scope="col" className="sticky top-0 z-[1] w-[8.5%] border-b border-line bg-subtle px-2.5 py-2.5">Status</th>
                    <th scope="col" className="sticky top-0 z-[1] w-[15%] border-b border-line bg-subtle py-2.5 pl-1 pr-4 text-right"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((it) => {
                    const e = it.employee || {};
                    const used = Number(it.result?.paidLeaveUsed || 0);
                    return (
                      <tr key={it.user_id} className={TABLE.tr}>
                        <td className={`${cell} pl-5`}>
                          <p className="truncate text-sm font-semibold text-ink" title={e.full_name}>{e.full_name}</p>
                          <p className="mt-0.5 truncate text-xs text-ink-3" title={[e.employee_id, e.department || e.role, e.designation].filter(Boolean).join(' · ')}>
                            <span className="font-mono">{e.employee_id || '—'}</span> · {e.department || e.role}{e.designation ? ` · ${e.designation}` : ''}
                          </p>
                        </td>
                        <td className={numCell}>{num(it.attendance?.presentDays)}</td>
                        <td className={numCell}>{num(it.attendance?.absentDays)}</td>
                        <td className={numCell}>{num(it.attendance?.lateArrivals)}</td>
                        <td className={numCell} title={`Approved PL ${num(it.attendance?.paidLeaveDays)} + PEL ${num(it.attendance?.paidEmergencyDays)} · Paid leave used ${num(used)}`}>
                          {num(approvedLeave(it))}{used > 0 && <span className="text-ink-4"> +{num(used)}</span>}
                        </td>
                        <td className={`${numCell} ${unpaid(it) > 0 ? 'font-semibold text-danger-700' : ''}`}>{num(unpaid(it))}</td>
                        <td className={numCell}>{inr(gross(it))}</td>
                        <td className={`${numCell} text-danger-700`}>{inr(deds(it))}</td>
                        <td className={`${numCell} font-semibold text-ink`}>{inr(net(it))}</td>
                        <td className={cell}><RowFlags it={it} status={rowStatus} /></td>
                        <td className="border-b border-line py-3 pl-1 pr-3 align-middle">
                          <RowActions compact it={it} canEditRow={canEditRow(it)}
                            onView={() => setDrawer({ userId: it.user_id, edit: false })} onEdit={() => setDrawer({ userId: it.user_id, edit: true })}
                            onAttendance={goAttendance} onDownload={() => downloadItem(it)} onRegenerate={() => askGenerate(it)} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-line xl:hidden">
              {pageItems.map((it) => {
                const e = it.employee || {};
                const used = Number(it.result?.paidLeaveUsed || 0);
                return (
                  <li key={it.user_id} className="space-y-3 px-4 py-4 sm:px-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{e.full_name}</p>
                        <p className="mt-0.5 truncate text-xs text-ink-3"><span className="font-mono">{e.employee_id}</span> · {e.department || e.role}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-ink-3">Net pay</p>
                        <p className="font-display text-base font-bold tabular-nums text-ink">{inr(net(it))}</p>
                      </div>
                    </div>
                    <RowFlags it={it} status={rowStatus} />
                    <dl className="grid grid-cols-3 gap-x-3 gap-y-2.5 rounded-lg border border-line bg-subtle p-3 max-[399px]:grid-cols-2 sm:grid-cols-4 md:grid-cols-7">
                      {[
                        ['Present', num(it.attendance?.presentDays)], ['Absent', num(it.attendance?.absentDays)], ['Late', num(it.attendance?.lateArrivals)],
                        ['Paid leave', `${num(approvedLeave(it))}${used > 0 ? ` +${num(used)}` : ''}`], ['Unpaid', num(unpaid(it))], ['Gross', inr(gross(it))],
                        ['Deductions', inr(deds(it))]
                      ].map(([k, v]) => (
                        <div key={k} className="min-w-0">
                          <dt className="truncate text-[11px] font-medium text-ink-3">{k}</dt>
                          <dd className="mt-0.5 truncate text-[13px] font-medium tabular-nums text-ink-2">{v}</dd>
                        </div>
                      ))}
                    </dl>
                    <RowActions it={it} canEditRow={canEditRow(it)}
                      onView={() => setDrawer({ userId: it.user_id, edit: false })} onEdit={() => setDrawer({ userId: it.user_id, edit: true })}
                      onAttendance={goAttendance} onDownload={() => downloadItem(it)} onRegenerate={() => askGenerate(it)} />
                  </li>
                );
              })}
            </ul>

            {pages > 1 && (
              <CardFooter className="border-t-0">
                <span className="tabular-nums">Page {curPage} of {pages}</span>
                <div className="flex gap-2">
                  <IconButton icon={ChevronLeft} label="Previous page" variant="secondary" size="sm" onClick={() => setPage(curPage - 1)} disabled={curPage <= 1} />
                  <IconButton icon={ChevronRight} label="Next page" variant="secondary" size="sm" onClick={() => setPage(curPage + 1)} disabled={curPage >= pages} />
                </div>
              </CardFooter>
            )}
          </>
        )}
      </section>

      {drawerItem && (
        <ItemDrawer
          item={drawerItem}
          month={month}
          runStatus={status}
         
          editable={canEditRow(drawerItem)}
          startEditing={drawer.edit}
          onClose={() => setDrawer(null)}
          onSaved={reload}
          onDownload={downloadItem}
          onViewAttendance={goAttendance}
        />
      )}

      {confirm && <ConfirmDialog cfg={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}
