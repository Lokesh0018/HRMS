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
    <label htmlFor={id} className={`flex items-center justify-between gap-3 ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}>
      <span className="text-xs font-medium text-slate-700">{label}</span>
      <span className="relative inline-flex">
        <input id={id} type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-[#246BDE] peer-focus-visible:outline-2 peer-focus-visible:outline-[#246BDE]" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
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
        lateEnabled: draft.lateEnabled, lateThreshold: Number(draft.lateThreshold), lateCarryForward: draft.lateCarryForward,
        lateRoles: roles, divisorMode: draft.divisorMode, fixedDivisor: Number(draft.fixedDivisor),
        overtimeEnabled: Boolean(draft.overtimeEnabled), overtimeMultiplier: Number(draft.overtimeMultiplier || 1.5),
        halfDayEnabled: Boolean(draft.halfDayEnabled)
      });
      setMsg({ type: 'success', text: res.message || 'Policy saved.' });
      onSaved(res.policy);
    } catch (err) {
      setMsg({ type: 'error', text: err.message || 'Failed to save policy.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={CARD}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-4 text-left">
        <span className="flex items-center gap-2.5">
          <Settings2 size={18} className="text-[#246BDE]" aria-hidden="true" />
          <span>
            <span className="block font-display text-[16px] font-bold text-[#0B1B3A]">Payroll policy</span>
            <span className="block text-xs text-slate-500">
              Late penalty {policy.lateEnabled ? `on · every ${policy.lateThreshold} lates` : 'off'} · Divisor {policy.divisorMode === 'fixed' ? `fixed ${policy.fixedDivisor} days` : `${policy.divisorMode} days`} · Overtime pay {policy.overtimeEnabled ? `on (${policy.overtimeMultiplier}×)` : 'off'} · Half-days {policy.halfDayEnabled ? 'deducted' : 'not deducted'}
              {ro && ' · Read-only'}
            </span>
          </span>
        </span>
        {open ? <ChevronUp size={18} className="text-slate-400" aria-hidden="true" /> : <ChevronDown size={18} className="text-slate-400" aria-hidden="true" />}
      </button>
      {open && (
        <div className="space-y-4 border-t border-slate-100 px-5 py-4">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <Toggle id="pol-late" label="Late penalty enabled" checked={Boolean(draft.lateEnabled)} disabled={ro} onChange={(v) => set('lateEnabled', v)} />
              <div>
                <label htmlFor="pol-threshold" className="mb-1.5 block text-xs font-medium text-slate-700">Late arrivals per penalty day</label>
                <input id="pol-threshold" type="number" min="1" value={draft.lateThreshold ?? ''} disabled={ro} onChange={(e) => set('lateThreshold', e.target.value)} className={FIELD} />
              </div>
              <Toggle id="pol-carry" label="Carry forward leftover lates" checked={Boolean(draft.lateCarryForward)} disabled={ro} onChange={(v) => set('lateCarryForward', v)} />
              <fieldset>
                <legend className="mb-1.5 text-xs font-medium text-slate-700">Apply to categories <span className="text-slate-400">(none = all)</span></legend>
                <div className="flex flex-wrap gap-3">
                  {CATEGORIES.map((c) => (
                    <label key={c} className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                      <input type="checkbox" disabled={ro} checked={roles.includes(c)} onChange={(e) => set('lateRoles', e.target.checked ? [...roles, c] : roles.filter((x) => x !== c))} className="h-4 w-4 accent-[#246BDE]" />
                      {c}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-xs font-medium text-slate-700">Daily rate divisor</legend>
              {[['fixed', 'Fixed number of days'], ['calendar', 'Calendar days in month'], ['working', 'Working days in month']].map(([v, l]) => (
                <label key={v} className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input type="radio" name="pol-divisor" value={v} disabled={ro} checked={draft.divisorMode === v} onChange={() => set('divisorMode', v)} className="h-4 w-4 accent-[#246BDE]" />
                  {l}
                </label>
              ))}
              {draft.divisorMode === 'fixed' && (
                <div className="pl-6">
                  <label htmlFor="pol-fixed" className="mb-1.5 block text-xs font-medium text-slate-700">N days</label>
                  <input id="pol-fixed" type="number" min="1" value={draft.fixedDivisor ?? ''} disabled={ro} onChange={(e) => set('fixedDivisor', e.target.value)} className={`${FIELD} max-w-[8rem]`} />
                </div>
              )}
              <div className="space-y-3 border-t border-slate-100 pt-3">
                <Toggle id="pol-ot" label="Pay overtime (hours beyond the shift)" checked={Boolean(draft.overtimeEnabled)} disabled={ro} onChange={(v) => set('overtimeEnabled', v)} />
                {draft.overtimeEnabled && (
                  <div className="pl-6">
                    <label htmlFor="pol-ot-x" className="mb-1.5 block text-xs font-medium text-slate-700">Overtime rate (× hourly rate)</label>
                    <input id="pol-ot-x" type="number" min="1" max="5" step="0.25" value={draft.overtimeMultiplier ?? 1.5} disabled={ro} onChange={(e) => set('overtimeMultiplier', e.target.value)} className={`${FIELD} max-w-[8rem]`} />
                  </div>
                )}
                <Toggle id="pol-half" label="Deduct half-days (worked under half a shift)" checked={Boolean(draft.halfDayEnabled)} disabled={ro} onChange={(v) => set('halfDayEnabled', v)} />
                <p className="text-[11px] leading-snug text-slate-500">Hourly rate = daily rate ÷ shift length. A half-day counts as 0.5 day, covered by paid leave first.</p>
              </div>
            </fieldset>
          </div>
          <p className="text-[11.5px] text-slate-500">Applies the next time payroll is generated.</p>
          {msg && <Alert type={msg.type}>{msg.text}</Alert>}
          {isAdmin && (
            <div className="flex justify-end">
              <button type="button" onClick={save} disabled={saving} className={PRIMARY_BTN}>
                {saving && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}Save policy
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function StatCard({ label, value, note, icon, tone, loading }) {
  return (
    <div className={`${CARD} flex min-w-0 flex-col justify-between p-4 sm:p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
          {loading ? <span className="mt-1.5 block h-7 w-20 animate-pulse rounded-md bg-slate-100" />
            : <p className="mt-1 truncate font-display text-lg font-bold tabular-nums text-[#0F172A] sm:text-xl">{value}</p>}
        </div>
        <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border sm:flex ${tone}`}>
          {React.createElement(icon, { size: 19, 'aria-hidden': true })}
        </span>
      </div>
      {note && <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{note}</p>}
    </div>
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

const ICON_SM = 'flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#246BDE]';

function RowActions({ it, canEditRow, onView, onEdit, onAttendance, onDownload, onRegenerate, compact = false }) {
  const name = it.employee?.full_name || 'employee';
  const btn = compact ? ICON_SM : ICON_BTN;
  return (
    <div className={`flex items-center justify-end ${compact ? 'gap-0.5' : 'flex-wrap gap-1.5'}`}>
      <button type="button" onClick={onView} className={btn} aria-label={`View details for ${name}`} title="View details"><Eye size={15} aria-hidden="true" /></button>
      {canEditRow && <button type="button" onClick={onEdit} className={btn} aria-label={`Edit payroll for ${name}`} title="Edit payroll"><Pencil size={15} aria-hidden="true" /></button>}
      <button type="button" onClick={onAttendance} className={btn} aria-label={`View attendance for ${name}`} title="View attendance"><CalendarDays size={15} aria-hidden="true" /></button>
      <button type="button" onClick={onDownload} className={btn} aria-label={`Download paysheet for ${name}`} title="Download paysheet"><Download size={15} aria-hidden="true" /></button>
      {canEditRow && <button type="button" onClick={onRegenerate} className={btn} aria-label={`Regenerate payroll for ${name}`} title="Regenerate this employee"><RefreshCw size={15} aria-hidden="true" /></button>}
    </div>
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
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">Best practice: generate after the last working day so payslips are final.</p>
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
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">Discarding removes every manual adjustment{target ? ' for this employee' : ''} and cannot be undone.</p>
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


  const cell = 'px-2.5 py-3 align-middle';
  const numCell = `${cell} whitespace-nowrap text-right tabular-nums text-slate-700`;

  return (
    <div className="flex flex-col gap-6">
      {/* Controls + status */}
      <section className={`${CARD} space-y-4 p-5`}>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <FileSpreadsheet size={18} className="text-[#246BDE]" aria-hidden="true" />
              <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Monthly payroll · {month}</h2>
              {loading ? <span className="h-5 w-20 animate-pulse rounded-full bg-slate-100" /> : run ? <StatusPill status="Generated" /> : <span className="text-xs text-slate-500">Not generated yet</span>}
            </div>
            <p className="text-[11px] text-slate-500">
              {run?.generated_at
                ? <>Last generated {new Date(run.generated_at).toLocaleString('en-IN')} · payslips are sent to employees on generate, and stay editable.</>
                : 'Generate to calculate salaries from attendance and send payslips to employees.'}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap xl:justify-end">
            {canOperate && (!run || EDITABLE.includes(status)) && (
              <>
                <button type="button" onClick={() => askGenerate(null)} disabled={Boolean(busy)} className={PRIMARY_BTN}>
                  <PlayCircle size={14} aria-hidden="true" />{data.items.length ? 'Regenerate payroll (all)' : 'Generate payroll (all)'}
                </button>
              </>
            )}
            {run && (
              <button type="button" onClick={downloadMonth} disabled={Boolean(busy)} className={GHOST_BTN}>
                {busy === 'excel' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}Download Excel
              </button>
            )}
          </div>
        </div>
        {msg && <Alert type={msg.type}>{msg.text}</Alert>}
        {data.error && !loading && <Alert>{data.error}</Alert>}
      </section>

      {policy && <PolicyCard key={JSON.stringify(policy)} policy={policy} isAdmin={isAdmin} onSaved={(p) => p && setPolicy(p)} />}

      {/* Overview */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-3 lg:gap-5 2xl:grid-cols-6" aria-label="Payroll overview">
        <StatCard loading={loading} label="Total employees" value={num(totals.count)} icon={Users} tone="bg-blue-50 text-[#246BDE] border-blue-100" note={month} />
        <StatCard loading={loading} label="Total gross" value={inr(totals.gross)} icon={Banknote} tone="bg-indigo-50 text-indigo-600 border-indigo-100" />
        <StatCard loading={loading} label="Total deductions" value={inr(totals.deds)} icon={MinusCircle} tone="bg-rose-50 text-rose-600 border-rose-100" />
        <StatCard loading={loading} label="Total net payroll" value={inr(totals.net)} icon={Wallet} tone="bg-emerald-50 text-emerald-600 border-emerald-100" />
        <StatCard loading={loading} label="With unpaid leave" value={num(totals.unpaidCount)} icon={UserX} tone="bg-amber-50 text-amber-600 border-amber-100" />
        <StatCard loading={loading} label="Payslips sent" value={run ? num(items.length) : '0'} icon={FileSpreadsheet} tone="bg-slate-50 text-slate-600 border-slate-200" note={run ? 'Published to employee portal' : 'Generate to send'} />
      </section>

      {/* Table */}
      <section className={CARD}>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Employee payroll</h2>
            <p className="text-xs text-slate-500">{filtered.length} of {items.length} employees</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative sm:w-56">
              <label htmlFor="pr-search" className="sr-only">Search employees</label>
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input id="pr-search" type="search" placeholder="Search name or ID" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs outline-none focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15" />
            </div>
            <label htmlFor="pr-role" className="sr-only">Filter by role</label>
            <select id="pr-role" value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }} className="h-9 cursor-pointer rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-xs outline-none focus:border-[#246BDE]">
              <option value="all">All roles</option>
              {roleOptions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <label htmlFor="pr-flag" className="sr-only">Filter by status</label>
            <select id="pr-flag" value={flagFilter} onChange={(e) => { setFlagFilter(e.target.value); setPage(1); }} className="h-9 cursor-pointer rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-xs outline-none focus:border-[#246BDE]">
              <option value="all">All statuses</option>
              <option value="adjusted">Adjusted</option>
              <option value="unpaid">Has unpaid leave</option>
              <option value="nostructure">No salary structure</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 p-5" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><FileSpreadsheet size={20} aria-hidden="true" /></span>
            <p className="mt-3 text-sm font-semibold text-[#0F172A]">No payroll for this month yet</p>
            <p className="mt-1 text-xs text-slate-500">{canOperate ? 'Generate to calculate payroll and send payslips.' : 'Payroll will appear here once HR or Admin generates it.'}</p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-5 py-12 text-center text-xs text-slate-500">No employees match the current filters.</p>
        ) : (
          <>
            <div className="hidden xl:block">
              <table className="w-full table-fixed text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-[#F8FAFC] text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                    {COLUMNS.map(([k, l, w]) => (
                      <th key={k} scope="col" aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className={`${w} px-2.5 py-3 ${k === 'name' ? 'pl-5' : 'text-right'}`}>
                        <button type="button" onClick={() => toggleSort(k)} className={`inline-flex max-w-full cursor-pointer items-center gap-1 whitespace-nowrap uppercase hover:text-[#0F172A] ${k === 'name' ? '' : 'flex-row-reverse'}`}>
                          {l}{sort.key === k ? (sort.dir === 1 ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />) : <ArrowUpDown size={11} className="opacity-40" aria-hidden="true" />}
                        </button>
                      </th>
                    ))}
                    <th scope="col" className="w-[8.5%] px-2.5 py-3">Status</th>
                    <th scope="col" className="w-[15%] py-3 pl-1 pr-4 text-right"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageItems.map((it) => {
                    const e = it.employee || {};
                    const used = Number(it.result?.paidLeaveUsed || 0);
                    return (
                      <tr key={it.user_id} className="transition-colors hover:bg-slate-50/70">
                        <td className={`${cell} pl-5`}>
                          <p className="truncate text-[13px] font-semibold text-[#0F172A]" title={e.full_name}>{e.full_name}</p>
                          <p className="truncate text-[11px] text-slate-500" title={[e.employee_id, e.department || e.role, e.designation].filter(Boolean).join(' · ')}>
                            <span className="font-mono">{e.employee_id || '—'}</span> · {e.department || e.role}{e.designation ? ` · ${e.designation}` : ''}
                          </p>
                        </td>
                        <td className={numCell}>{num(it.attendance?.presentDays)}</td>
                        <td className={numCell}>{num(it.attendance?.absentDays)}</td>
                        <td className={numCell}>{num(it.attendance?.lateArrivals)}</td>
                        <td className={numCell} title={`Approved PL ${num(it.attendance?.paidLeaveDays)} + PEL ${num(it.attendance?.paidEmergencyDays)} · Paid leave used ${num(used)}`}>
                          {num(approvedLeave(it))}{used > 0 && <span className="text-slate-400"> +{num(used)}</span>}
                        </td>
                        <td className={`${numCell} ${unpaid(it) > 0 ? 'font-semibold text-rose-600' : ''}`}>{num(unpaid(it))}</td>
                        <td className={numCell}>{inr(gross(it))}</td>
                        <td className={`${numCell} text-rose-700`}>{inr(deds(it))}</td>
                        <td className={`${numCell} font-semibold text-[#0F172A]`}>{inr(net(it))}</td>
                        <td className={cell}><RowFlags it={it} status={rowStatus} /></td>
                        <td className="py-3 pl-1 pr-3 align-middle">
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

            <ul className="divide-y divide-slate-100 xl:hidden">
              {pageItems.map((it) => {
                const e = it.employee || {};
                const used = Number(it.result?.paidLeaveUsed || 0);
                return (
                  <li key={it.user_id} className="space-y-3 px-4 py-4 sm:px-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-[#0F172A]">{e.full_name}</p>
                        <p className="truncate font-mono text-[11px] text-slate-500">{e.employee_id} · {e.department || e.role}</p>
                      </div>
                      <p className="shrink-0 text-right font-display text-base font-bold tabular-nums text-[#0F172A]">{inr(net(it))}</p>
                    </div>
                    <RowFlags it={it} status={rowStatus} />
                    <dl className="grid grid-cols-3 gap-2 rounded-lg border border-slate-100 bg-[#F8FAFC] p-3 text-xs sm:grid-cols-6">
                      {[
                        ['Present', num(it.attendance?.presentDays)], ['Absent', num(it.attendance?.absentDays)], ['Late', num(it.attendance?.lateArrivals)],
                        ['Paid leave', `${num(approvedLeave(it))}${used > 0 ? ` +${num(used)}` : ''}`], ['Unpaid', num(unpaid(it))], ['Gross', inr(gross(it))],
                        ['Deductions', inr(deds(it))]
                      ].map(([k, v]) => (
                        <div key={k} className="min-w-0">
                          <dt className="truncate text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">{k}</dt>
                          <dd className="mt-0.5 truncate font-mono tabular-nums text-slate-700">{v}</dd>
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
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                <span>Page {curPage} of {pages}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPage(curPage - 1)} disabled={curPage <= 1} className={ICON_BTN} aria-label="Previous page"><ChevronLeft size={15} aria-hidden="true" /></button>
                  <button type="button" onClick={() => setPage(curPage + 1)} disabled={curPage >= pages} className={ICON_BTN} aria-label="Next page"><ChevronRight size={15} aria-hidden="true" /></button>
                </div>
              </div>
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
