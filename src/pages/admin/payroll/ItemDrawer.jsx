import React, { useState } from 'react';
import {
  FileSpreadsheet, RotateCcw, Plus, Trash2, Save, Loader2, Lock, AlertTriangle, CalendarDays, Download, CheckCircle2
} from 'lucide-react';
import { api } from '../../../api/client';
import { Modal, AuditList, Alert, Chip, FIELD, PRIMARY_BTN, GHOST_BTN, StatusPill } from './ui';
import { Badge, DescriptionList, cn, FIELD as UI_FIELD, notify } from '../../../components/ui';
import { inr, num, getPath } from './format';

const EARN = [
  ['earnings.basic', 'Basic'], ['earnings.hra', 'HRA'], ['earnings.da', 'DA'], ['earnings.special', 'Special allowance'],
  ['earnings.other', 'Other allowances'], ['earnings.overtime', 'Overtime'], ['earnings.bonus', 'Bonus'], ['earnings.otherEarnings', 'Other earnings']
];
const DED = [
  ['deductions.unpaidLeave', 'Unpaid leave'], ['deductions.latePenalty', 'Late penalty'], ['deductions.pf', 'PF'], ['deductions.esi', 'ESI'],
  ['deductions.pt', 'Professional tax'], ['deductions.tds', 'TDS'], ['deductions.advance', 'Advance'], ['deductions.loan', 'Loan'], ['deductions.other', 'Other']
];
const LATE = [['lateArrivals', 'Late arrivals'], ['penaltyDays', 'Penalty days']];
const LEAVE = [['paidLeaveUsed', 'Paid leave used'], ['unpaidDays', 'Unpaid days']];
const ALL_FIELDS = [...EARN, ...DED, ...LATE, ...LEAVE].map(([f]) => f);
const MONEY = new Set([...EARN, ...DED].map(([f]) => f));

const toStr = (v) => (v === null || v === undefined ? '0' : String(v));
const manualOnly = (list) => (Array.isArray(list) ? list.filter((c) => c.source !== 'structure').map((c) => ({ label: c.label || '', amount: c.amount ?? 0 })) : []);
const cleanCustom = (list) => list.map((c) => ({ label: c.label.trim(), amount: Number(c.amount) || 0 })).filter((c) => c.label);

function Block({ title, children, className = '' }) {
  return (
    <section className={cn('min-w-0 overflow-hidden rounded-card border border-line bg-surface', className)}>
      <h3 className="border-b border-line bg-subtle px-4 py-2.5 text-[13px] font-semibold text-ink tabular-nums max-sm:px-3">{title}</h3>
      <div className="p-4 max-sm:p-3">{children}</div>
    </section>
  );
}

function Facts({ rows, wide = false }) {
  return (
    <DescriptionList
      columns={wide ? 3 : 2}
      className={cn('grid-cols-2 gap-x-4 gap-y-3 tabular-nums', wide && 'lg:grid-cols-4')}
      items={rows.map(([label, value]) => ({ label, value }))}
    />
  );
}

function EditRow({ field, label, calc, final, overridden, value, editable, onChange, onReset }) {
  const money = MONEY.has(field);
  const fmt = money ? inr : num;
  const dirty = Number(value) !== Number(final ?? 0);
  const changed = overridden || dirty;
  const inputId = `pf-${field.replace('.', '-')}`;
  return (
    <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-lg px-2 py-1.5 sm:grid-cols-[minmax(7rem,1fr)_5.5rem_7rem_2rem] ${changed ? 'bg-warning-50 ring-1 ring-inset ring-warning-200' : ''}`}>
      <label htmlFor={inputId} className="min-w-0 text-[13px] text-ink-2">
        <span className="block break-words leading-snug" title={label}>{label}</span>
        {changed && <span className="block text-[11px] font-medium text-warning-700">was {fmt(calc)}</span>}
      </label>
      <span className="hidden text-right text-xs tabular-nums text-ink-3 sm:block" title="Calculated">{fmt(calc)}</span>
      {editable ? (
        <input id={inputId} type="number" step="any" value={value} onChange={(e) => onChange(field, e.target.value)} className={`${FIELD} text-right tabular-nums max-sm:w-32`} />
      ) : (
        <span id={inputId} className="text-right text-[13px] font-semibold tabular-nums text-ink">{fmt(final)}</span>
      )}
      <span className="col-start-2 flex justify-end sm:col-start-auto">
        {editable && changed && (
          <button type="button" onClick={() => onReset(field)} aria-label={`Reset ${label} to calculated`} title="Reset to calculated" className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-warning-700 max-sm:h-10 max-sm:w-10 transition-colors hover:bg-warning-200/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500">
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        )}
      </span>
    </div>
  );
}

function CustomRows({ title, structureItems, rows, setRows, editable, idPrefix }) {
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">{title}</p>
      {structureItems.map((c, i) => (
        <div key={`s${i}`} className="flex items-center justify-between gap-2 px-2 text-[13px] text-ink-2">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5"><span className="break-words leading-snug">{c.label}</span><Chip>Structure</Chip></span>
          <span className="tabular-nums">{inr(c.amount)}</span>
        </div>
      ))}
      {rows.map((c, i) => (
        <div key={i} className="flex items-center gap-2">
          <label htmlFor={`${idPrefix}-l-${i}`} className="sr-only">Label</label>
          <input id={`${idPrefix}-l-${i}`} type="text" placeholder="Label" value={c.label} disabled={!editable} onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, label: e.target.value } : r)))} className={`${FIELD} min-w-0 flex-1`} />
          <label htmlFor={`${idPrefix}-a-${i}`} className="sr-only">Amount</label>
          <input id={`${idPrefix}-a-${i}`} type="number" step="any" value={c.amount} disabled={!editable} onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))} className={`${FIELD} w-28 shrink-0 text-right tabular-nums max-sm:w-24`} />
          {editable && (
            <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove row" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-control text-danger-600 transition-colors hover:bg-danger-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500">
              <Trash2 size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
      {!structureItems.length && !rows.length && <p className="px-2 text-[13px] text-ink-3">None</p>}
      {editable && (
        <button type="button" onClick={() => setRows([...rows, { label: '', amount: 0 }])} className={`${GHOST_BTN} h-8 px-3 text-[13px]`}>
          <Plus size={13} aria-hidden="true" /> Add row
        </button>
      )}
    </div>
  );
}

function ItemForm({ item, month, editable, onSaved }) {
  const r = item.result || {};
  const calc = item.calculated || {};
  const ov = item.overrides || {};
  const a = item.attendance || {};

  const [draft, setDraft] = useState(() => Object.fromEntries(ALL_FIELDS.map((f) => [f, toStr(getPath(r, f))])));
  const [resets, setResets] = useState(() => new Set());
  const initCE = manualOnly(r.customEarnings);
  const initCD = manualOnly(r.customDeductions);
  const [ce, setCe] = useState(initCE);
  const [cd, setCd] = useState(initCD);
  const initNet = ov.netOverride ?? '';
  const [netOverride, setNetOverride] = useState(initNet === null ? '' : String(initNet));
  const [remarks, setRemarks] = useState(item.remarks || '');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const onChange = (f, v) => {
    setDraft((d) => ({ ...d, [f]: v }));
    setResets((s) => { const n = new Set(s); n.delete(f); return n; });
  };
  const onReset = (f) => {
    setDraft((d) => ({ ...d, [f]: toStr(getPath(calc, f)) }));
    if (Object.prototype.hasOwnProperty.call(ov, f)) setResets((s) => new Set(s).add(f));
  };

  const buildChanges = () => {
    const changes = {};
    ALL_FIELDS.forEach((f) => {
      if (resets.has(f)) { changes[f] = null; return; }
      if (draft[f] === '' || Number.isNaN(Number(draft[f]))) return;
      if (Number(draft[f]) !== Number(getPath(r, f) ?? 0)) changes[f] = Number(draft[f]);
    });
    if (JSON.stringify(cleanCustom(ce)) !== JSON.stringify(cleanCustom(initCE))) changes.customEarnings = cleanCustom(ce);
    if (JSON.stringify(cleanCustom(cd)) !== JSON.stringify(cleanCustom(initCD))) changes.customDeductions = cleanCustom(cd);
    const curNet = initNet === null || initNet === '' ? '' : String(initNet);
    if (netOverride.trim() !== curNet) changes.netOverride = netOverride.trim() === '' ? null : Number(netOverride);
    return changes;
  };

  const save = async (e) => {
    e.preventDefault();
    const changes = buildChanges();
    const remarksChanged = remarks !== (item.remarks || '');
    if (!Object.keys(changes).length && !remarksChanged) { setError('No changes to save.'); return; }
    if (!reason.trim()) { setError('A reason is required to save changes.'); return; }
    setSaving(true); setError('');
    try {
      const body = { changes, reason: reason.trim() };
      if (remarksChanged) body.remarks = remarks;
      const res = await api.put(`/payroll/runs/${month}/items/${item.user_id}`, body);
      onSaved(res);
      notify.success('Payroll updated', item.employee?.full_name);
    } catch (err) {
      setError(err.message || 'Failed to save payroll.');
      notify.error('Couldn’t save payroll', err.message);
      setSaving(false);
    }
  };

  const row = (f, label) => (
    <EditRow key={f} field={f} label={label} calc={getPath(calc, f)} final={getPath(r, f)} overridden={Object.prototype.hasOwnProperty.call(ov, f) && !resets.has(f)}
      value={draft[f]} editable={editable} onChange={onChange} onReset={onReset} />
  );

  return (
    <form id="payroll-item-form" onSubmit={save} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Block title="Attendance" className="md:col-span-2">
          <Facts wide rows={[
            ['Calendar days', num(a.calendarDays)], ['Working days (month)', num(a.workingDaysInMonth)], ['Scheduled working', num(a.scheduledWorkingDays)],
            ['Employed days', num(a.employedCalendarDays)], ['Not employed', num(a.notEmployedDays)], ['Present', num(a.presentDays)],
            ['Absent', num(a.absentDays)], ['Half days', num(a.halfDays)], ['Paid leave (PL)', num(a.paidLeaveDays)],
            ['Paid emergency (PEL)', num(a.paidEmergencyDays)], ['Unpaid leave', num(a.unpaidLeaveDays)], ['Holidays', num(a.holidays)],
            ['Weekly offs', num(a.weeklyOffs)], ['Late arrivals', num(a.lateArrivals)], ['Early departures', num(a.earlyDepartures)],
            ['Upcoming days', num(a.upcomingDays)], ['Total hours', num(a.totalHours)], ['Avg hours', num(a.avgHours)], ['Overtime hours', num(a.overtimeHours)]
          ]} />
        </Block>

        <Block title="Late penalty">
          <Facts rows={[['Carry in', num(r.lateCarryIn)], ['Carry out', num(r.lateCarryOut)], ['Applies', r.penaltyApplies ? 'Yes' : 'No']]} />
          <div className="mt-4 space-y-1">{LATE.map(([f, l]) => row(f, l))}</div>
        </Block>

        <Block title="Leave">
          <Facts rows={[['Deductible days', num(r.deductibleDays)], ['Leave available', num(r.leaveAvailable)], ['Proration', num(r.prorationFactor)]]} />
          <div className="mt-4 space-y-1">{LEAVE.map(([f, l]) => row(f, l))}</div>
        </Block>

        <Block title={`Earnings · ${inr(r.gross)}`}>
          <p className="mb-1 hidden grid-cols-[minmax(7rem,1fr)_5.5rem_7rem_2rem] gap-x-2 px-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3 sm:grid">
            <span>Component</span><span className="text-right">Calculated</span><span className="text-right">Final</span><span />
          </p>
          <div className="space-y-1">{EARN.map(([f, l]) => row(f, l))}</div>
          <CustomRows title="Custom earnings" idPrefix="ce" structureItems={(r.customEarnings || []).filter((c) => c.source === 'structure')} rows={ce} setRows={setCe} editable={editable} />
        </Block>

        <Block title={`Deductions · ${inr(r.totalDeductions)}`}>
          <p className="mb-1 hidden grid-cols-[minmax(7rem,1fr)_5.5rem_7rem_2rem] gap-x-2 px-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3 sm:grid">
            <span>Component</span><span className="text-right">Calculated</span><span className="text-right">Final</span><span />
          </p>
          <div className="space-y-1">{DED.map(([f, l]) => row(f, l))}</div>
          <CustomRows title="Custom deductions" idPrefix="cd" structureItems={(r.customDeductions || []).filter((c) => c.source === 'structure')} rows={cd} setRows={setCd} editable={editable} />
        </Block>

        <Block title="Net pay" className="md:col-span-2">
          <Facts wide rows={[
            ['Monthly gross', inr(r.monthlyGross)], ['Divisor', num(r.divisor)], ['Daily rate', inr(r.dailyRate)],
            ['Gross', inr(r.gross)], ['Deductions', inr(r.totalDeductions)], ['Computed net', inr(r.computedNet)],
            ['Adjustments', inr(r.adjustmentsTotal)], ['Calculated net', inr(calc.net)], ['Final net', inr(r.net)]
          ]} />
          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-line pt-4 md:grid-cols-2">
            <div>
              <label htmlFor="pf-net-override" className={UI_FIELD.label}>Net override (blank = use computed)</label>
              <input id="pf-net-override" type="number" step="any" value={netOverride} disabled={!editable} onChange={(e) => setNetOverride(e.target.value)} className={`${FIELD} tabular-nums ${ov.netOverride != null ? 'border-warning-200 bg-warning-50' : ''}`} />
            </div>
            <div>
              <label htmlFor="pf-remarks" className={UI_FIELD.label}>Remarks</label>
              <input id="pf-remarks" type="text" value={remarks} disabled={!editable} onChange={(e) => setRemarks(e.target.value)} className={FIELD} />
            </div>
            {editable && (
              <div className="md:col-span-2">
                <label htmlFor="pf-reason" className={UI_FIELD.label}>Reason for change <span className="text-danger-600" aria-hidden="true">*</span></label>
                <textarea id="pf-reason" rows={2} required value={reason} onChange={(e) => setReason(e.target.value)} className={UI_FIELD.textarea} placeholder="Recorded in the audit log" />
              </div>
            )}
          </div>
        </Block>
      </div>
      {error && <Alert>{error}</Alert>}
      {saving && <p role="status" className="flex items-center gap-2 text-[13px] text-ink-3"><Loader2 size={14} className="animate-spin" aria-hidden="true" />Saving…</p>}
    </form>
  );
}

export default function ItemDrawer({ item, month, runStatus, editable, startEditing, onClose, onSaved, onDownload, onViewAttendance }) {
  const [tab, setTab] = useState('details');
  const [editing, setEditing] = useState(Boolean(startEditing && editable));
  const [saved, setSaved] = useState(null);
  const canEditNow = editable && editing;
  const emp = item.employee || {};
  const formKey = `${item.user_id}:${JSON.stringify(item.overrides || {})}:${item.result?.net}:${item.remarks || ''}`;

  const handleSaved = (res) => { setSaved(res); setEditing(false); onSaved(); };

  return (
    <Modal
      id="payroll-item-title"
      icon={FileSpreadsheet}
      title={emp.full_name || 'Employee'}
      subtitle={`${emp.employee_id || ''}${emp.role ? ` · ${emp.role}` : ''}${emp.designation ? ` · ${emp.designation}` : ''} · ${month}`}
      onClose={onClose}
      width="max-w-4xl"
      headerExtra={(
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
          <StatusPill status={runStatus} />
          {!editable && <Badge tone="neutral" icon={Lock}>Read-only</Badge>}
          {item.structure?.configured === false && <Badge tone="warning" icon={AlertTriangle}>No salary structure</Badge>}
          {emp.joining_date && <span>Joined {emp.joining_date}</span>}
          {emp.exit_date && <span>· Exit {emp.exit_date}</span>}
          {(
            <div className="inline-flex w-full items-center gap-0.5 rounded-control bg-muted p-0.5 sm:ml-auto sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none" role="tablist" aria-label="Payroll item views">
              {[['details', 'Details'], ['audit', 'Audit']].map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`h-9 cursor-pointer rounded-[6px] px-3 text-xs font-medium sm:h-7 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 ${tab === k ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'}`}>{l}</button>
              ))}
            </div>
          )}
        </div>
      )}
      footer={(
        <>
          <button type="button" onClick={onClose} className={GHOST_BTN}>Close</button>
          <div className="flex gap-2 sm:contents [&>*]:max-sm:h-11 [&>*]:max-sm:min-w-0 [&>*]:max-sm:flex-1">
            <button type="button" onClick={onViewAttendance} className={GHOST_BTN}><CalendarDays size={14} aria-hidden="true" /> <span className="sm:hidden">Attendance</span><span className="max-sm:hidden">View attendance</span></button>
            <button type="button" onClick={() => onDownload(item)} className={GHOST_BTN}><Download size={14} aria-hidden="true" /> Paysheet</button>
          </div>
          {editable && tab === 'details' && !editing && <button type="button" onClick={() => setEditing(true)} className={PRIMARY_BTN}>Edit payroll</button>}
          {canEditNow && tab === 'details' && (
            <>
              <button type="button" onClick={() => setEditing(false)} className={GHOST_BTN}>Cancel edit</button>
              <button type="submit" form="payroll-item-form" className={PRIMARY_BTN}><Save size={14} aria-hidden="true" /> Save changes</button>
            </>
          )}
        </>
      )}
    >
      {saved && (
        <div className="mb-4">
          <Alert type="success">
            <span className="flex items-center gap-1.5"><CheckCircle2 size={14} aria-hidden="true" />{saved.message || 'Payroll updated.'}</span>
            {saved.result && (
              <span className="mt-1 block break-words font-mono">Gross {inr(saved.result.gross)} · Deductions {inr(saved.result.totalDeductions)} · Net {inr(saved.result.net)}{saved.before ? ` (was ${inr(saved.before.net)})` : ''}</span>
            )}
          </Alert>
        </div>
      )}
      {tab === 'audit'
        ? <AuditList month={month} userId={item.user_id} />
        : <ItemForm key={`${formKey}:${editing}`} item={item} month={month} editable={canEditNow} onSaved={handleSaved} />}
    </Modal>
  );
}
