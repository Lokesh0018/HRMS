import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Wallet, Users, Calendar, Plus, Edit2,
  Download, FileText, AlertCircle, Loader2,
  Trash2, Layers, X, Save, Eye,
  CheckCircle2, Sparkles, Clock, Lock, Banknote, Hourglass, Mail, Calculator, ArrowRight
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { generateOfficialPayslipPDF } from '../../utils/payslipPdf';
import { ProtectedAvatar } from '../../utils/fileClient';
import PayrollRunPanel from './PayrollRunPanel';
import {
  PageHeader, Card, CardHeader, StatCard, Badge, Callout, EmptyState, Skeleton, IconButton,
  Table, THead, TH, TR, TD, cn, buttonClass, FIELD as UI_FIELD,
  Meter, TickMeter, RowActions, FormSection, CHART, notify
} from '../../components/ui';

/* ---------------- Presentation helpers (no behaviour) ---------------- */
const FIELD = UI_FIELD.input;
const PRIMARY_BTN = buttonClass({ variant: 'primary' });
const GHOST_BTN = buttonClass({ variant: 'secondary' });
const DISABLED_BTN = buttonClass({ variant: 'secondary' });
const ICON_BTN = cn(buttonClass({ variant: 'secondary' }), 'h-9 w-9 px-0 text-ink-3 hover:text-ink');
const OVERLAY = 'fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4';
// Phone: bottom sheet (sticky header/footer, scrolling body); desktop: centred dialog
const PANEL = 'shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card';
// Right-hand edit drawer (salary structure editor)
const DRAWER_OVERLAY = 'fixed inset-0 z-[9999] flex justify-end bg-brand-950/50';
const DRAWER_PANEL = 'shm-menu flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-line bg-surface shadow-pop';
const FOOTER_BAR = 'flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:flex-wrap sm:items-center sm:justify-end [&>*]:max-sm:h-11';
// Drawer-width form sections: stack the section title above its fields (the drawer is too narrow for a side column)
const DRAWER_SECTION = 'lg:grid-cols-1! lg:gap-4!';
const MONEY_INPUT = `${FIELD} text-right tabular-nums`;

const ROLE_TONES = {
  Admin: 'navy',
  HR: 'info',
  Accountant: 'neutral',
  Staff: 'brand'
};

function RolePill({ role }) {
  return <Badge tone={ROLE_TONES[role] || 'neutral'} size="xs">{role}</Badge>;
}

function PayAvatar({ emp }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-[13px] font-semibold text-brand-600 ring-1 ring-inset ring-brand-100">
      <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={(emp.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

function MonthStatus({ p }) {
  return p ? (
    <div className="flex flex-col items-start gap-1">
      <Badge tone="success" dot>Generated</Badge>
      <span className="block text-xs font-medium tabular-nums text-ink-3">
        ₹{Number(p.net_salary).toLocaleString()} Net
      </span>
    </div>
  ) : (
    <Badge tone="neutral" dot>Not generated</Badge>
  );
}

function ModalHeader({ id, icon, title, subtitle, onClose, disabled, children }) {
  return (
    <div className="shrink-0 border-b border-line px-5 py-4 max-sm:px-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
            {React.createElement(icon, { size: 18 })}
          </span>
          <div className="min-w-0">
            <h2 id={id} className="truncate font-display text-base font-semibold leading-6 text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-[13px] leading-5 text-ink-3">{subtitle}</p>}
          </div>
        </div>
        <IconButton icon={X} label="Close" size="sm" onClick={onClose} disabled={disabled} />
      </div>
      {children}
    </div>
  );
}

/** Label + value row used in the breakdown panels. */
function AmountRow({ label, value, tone = 'default', strong = false, children }) {
  const tones = { default: 'text-ink', danger: 'text-danger-700', muted: 'text-ink-3' };
  return (
    <div className={cn('flex items-center justify-between gap-3 py-2.5 text-[13px]', strong && 'font-semibold')}>
      <span className={cn('min-w-0', strong ? 'text-ink' : 'text-ink-2')}>{label}</span>
      {children || <span className={cn('shrink-0 tabular-nums', strong ? 'font-semibold' : 'font-medium', tones[tone])}>{value}</span>}
    </div>
  );
}

export default function AdminPayroll() {
  const { user } = useAuth();

  const isAccountant = user?.role === 'Accountant';


  const [employees, setEmployees] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [view, setView] = useState('monthly'); // 'monthly' | 'structures'

  // Salary Structure Modal State (Admin / HR only)
  const [structModal, setStructModal] = useState({
    isOpen: false,
    employee: null,
    basicPay: 0,
    hra: 0,
    pf: 0,
    otherAllowances: 0,
    customComponents: [] // [{ id, name, type: 'allowance'|'deduction', amount: 0 }]
  });

  // Payslip Disbursal Modal State (Admin / HR only)
  const [payslipModal, setPayslipModal] = useState({
    isOpen: false,
    employee: null,
    loading: false,
    item: null,   // this employee's row from the monthly payroll engine
    run: null,    // the month's payroll run (status)
    error: ''
  });

  // Read-only View Payslip Modal State (Accountant / Admin / HR)
  const [viewModal, setViewModal] = useState({
    isOpen: false,
    employee: null
  });

  useEffect(() => {
    fetchPayrollData();
  }, [selectedMonth]);

  // Real-Time WebSocket Listeners for Instant Payroll Sync
  useRealtimeEvent('payslip:created', () => fetchPayrollData());
  useRealtimeEvent('payslip:updated', () => fetchPayrollData());
  useRealtimeEvent('payroll:updated', (d) => { if (!d || !d.month || d.month === selectedMonth) fetchPayrollData(); });
  useRealtimeEvent('employee:updated', () => fetchPayrollData());

  const fetchPayrollData = async () => {
    setLoading(true);
    try {
      const data = await api.get(`/payroll/employees?month=${selectedMonth}`);
      setEmployees(data.employees || []);
    } catch (err) {
      console.error('Error fetching payroll:', err);
    } finally {
      setLoading(false);
    }
  };

  const showMsg = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  // Open Structure Modal with existing/custom fields
  const handleOpenStructure = (emp) => {
    const s = emp.salary_structure || {};
    const custom = Array.isArray(s.custom_components) ? s.custom_components : [];
    
    setStructModal({
      isOpen: true,
      employee: emp,
      basicPay: s.basic_pay || 0,
      hra: s.hra || 0,
      pf: s.pf || 0,
      otherAllowances: s.other_allowances || 0,
      customComponents: custom.map((c, idx) => ({ ...c, id: idx + 1 }))
    });
  };

  // Add Custom Field
  const handleAddCustomComponent = () => {
    setStructModal(prev => ({
      ...prev,
      customComponents: [
        ...prev.customComponents,
        { id: Date.now(), name: 'Special Allowance', type: 'allowance', amount: 2000 }
      ]
    }));
  };

  // Update Custom Field
  const handleUpdateCustomComponent = (id, field, value) => {
    setStructModal(prev => ({
      ...prev,
      customComponents: prev.customComponents.map(c => 
        c.id === id ? { ...c, [field]: value } : c
      )
    }));
  };

  // Remove Custom Field
  const handleRemoveCustomComponent = (id) => {
    setStructModal(prev => ({
      ...prev,
      customComponents: prev.customComponents.filter(c => c.id !== id)
    }));
  };

  // Live Computed Gross
  const computeGross = () => {
    const money = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
    const b = money(structModal.basicPay);
    const h = money(structModal.hra);
    const o = money(structModal.otherAllowances);
    let customAllowances = 0;
    structModal.customComponents.forEach(c => {
      if (c.type === 'allowance') {
        customAllowances += money(c.amount);
      }
    });
    return Math.round((b + h + o + customAllowances) * 100) / 100;
  };

  // Save Salary Structure
  const handleSaveStructure = async (e) => {
    e.preventDefault();
    setActionLoading(true);
    try {
      await api.post('/payroll/structure', {
        userId: structModal.employee.id,
        basicPay: structModal.basicPay,
        hra: structModal.hra,
        pf: structModal.pf,
        otherAllowances: structModal.otherAllowances,
        customComponents: structModal.customComponents.map((c) => { const rest = { ...c }; delete rest.id; return rest; })
      });
      showMsg('success', `Salary structure updated for ${structModal.employee.full_name}!`);
      notify.success('Salary structure saved', structModal.employee.full_name);
      setStructModal({ ...structModal, isOpen: false });
      fetchPayrollData();
    } catch (err) {
      showMsg('error', err.message || 'Failed to save salary structure');
      notify.error('Couldn’t save salary structure', err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Open Generate Payslip Modal
  // Working/present days come from the payroll engine (attendance, leave, holidays) — never typed in
  const handleOpenGeneratePayslip = async (emp) => {
    setPayslipModal({ isOpen: true, employee: emp, loading: true, item: null, run: null, error: '' });
    try {
      const data = await api.get(`/payroll/runs/${selectedMonth}`);
      const item = (data?.items || []).find((i) => i.user_id === emp.id) || null;
      setPayslipModal((m) => ({ ...m, loading: false, run: data?.run || null, item }));
    } catch (err) {
      setPayslipModal((m) => ({ ...m, loading: false, error: err.message || 'Could not load payroll for this month.' }));
    }
  };

  // Helper to add subtle company logo watermark
  // Generate Payslip API Call
  const handleGeneratePayslip = async (e) => {
    e.preventDefault();
    setActionLoading(true);
    try {
      let res;
      try {
        res = await api.post('/payroll/generate-payslip', { userId: payslipModal.employee.id, monthYear: selectedMonth });
      } catch (err) {
        if (!err.data?.partialMonth) throw err;
        // Month isn't over yet: confirm before sending a payslip that will change
        if (!window.confirm(`${err.data.error}

Generate anyway?`)) return;
        res = await api.post('/payroll/generate-payslip', { userId: payslipModal.employee.id, monthYear: selectedMonth, confirmPartial: true });
      }
      showMsg('success', res.message || `Payroll calculated for ${payslipModal.employee.full_name}.`);
      notify.success('Payroll calculated', payslipModal.employee.full_name);
      setPayslipModal((m) => ({ ...m, item: res.item || m.item, run: res.run || m.run, error: '' }));
      fetchPayrollData();
    } catch (err) {
      setPayslipModal((m) => ({ ...m, error: err.message || 'Failed to calculate payroll' }));
      notify.error('Couldn’t calculate payroll', err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Download PDF Admin using official header/footer design
  const downloadPayslipPDF = async (emp) => {
    if (!emp.payslip) return;
    await generateOfficialPayslipPDF({
      employee: emp,
      payslip: emp.payslip,
      monthYear: selectedMonth
    });
  };

  const monthlyTotals = useMemo(() => {
    let totalScheduledGross = 0;
    let totalDisbursedNet = 0;
    let generatedCount = 0;

    employees.forEach(emp => {
      totalScheduledGross += Number(emp.salary_structure?.gross_salary || 0);
      if (emp.payslip) {
        totalDisbursedNet += Number(emp.payslip.net_salary || 0);
        generatedCount++;
      }
    });

    const balanceToDisburse = Math.max(0, totalScheduledGross - totalDisbursedNet);

    return {
      totalScheduledGross,
      totalDisbursedNet,
      balanceToDisburse,
      generatedCount,
      totalStaff: employees.length
    };
  }, [employees]);

  // Esc closes the open dialog (not while saving)
  useEffect(() => {
    if (!structModal.isOpen && !payslipModal.isOpen && !viewModal.isOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || actionLoading) return;
      if (viewModal.isOpen) setViewModal({ isOpen: false, employee: null });
      else if (payslipModal.isOpen) setPayslipModal(prev => ({ ...prev, isOpen: false }));
      else setStructModal(prev => ({ ...prev, isOpen: false }));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [structModal.isOpen, payslipModal.isOpen, viewModal.isOpen, actionLoading]);

  const allDisbursed = monthlyTotals.generatedCount === monthlyTotals.totalStaff && monthlyTotals.totalStaff > 0;

  return (
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow={isAccountant ? 'Payroll registry' : 'Compensation'}
        title={isAccountant ? 'Payroll & compensation registry' : 'Payroll'}
        description={isAccountant
          ? 'Read-only access to salary records, compensation structures and official payslips.'
          : 'Monthly payouts, custom allowances and deductions, and PDF payslips.'}
        meta={isAccountant ? <Badge tone="neutral" icon={Lock}>Read-only</Badge> : null}
        actions={(
          <div className="flex w-full flex-col gap-1.5 sm:w-auto">
            <label htmlFor="payroll-month" className="text-xs font-medium text-ink-3">Payroll month</label>
            <div className="relative">
              <Calendar size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden="true" />
              <input
                id="payroll-month"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className={cn(FIELD, 'cursor-pointer pl-9 font-medium sm:w-52')}
              />
            </div>
          </div>
        )}
        tabs={(
          <div className="flex w-full rounded-control bg-muted p-0.5 sm:inline-flex sm:w-auto sm:self-start" role="tablist" aria-label="Payroll views">
            {[['monthly', 'Monthly payroll', 'Monthly'], ['structures', 'Salary structures', 'Structures']].map(([k, l, short]) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] sm:h-8 px-3 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 sm:flex-none ${view === k ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'}`}>
                {k === 'monthly' ? <Wallet size={14} aria-hidden="true" /> : <Layers size={14} aria-hidden="true" />}
                {/* Full labels don't fit two-up on narrow phones */}
                <span className="max-[459px]:hidden">{l}</span>
                <span className="hidden max-[459px]:inline">{short}</span>
              </button>
            ))}
          </div>
        )}
      />

      {view === 'monthly' && <PayrollRunPanel month={selectedMonth} />}

      {view === 'structures' && (<>
      {/* ================= Summary ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Monthly payout summary">
        {[
          { label: 'Scheduled gross pay', value: `₹${monthlyTotals.totalScheduledGross.toLocaleString()}`, note: `Full month allocation (${selectedMonth})`, icon: Banknote, tone: 'navy' },
          { label: 'Disbursed net pay', value: `₹${monthlyTotals.totalDisbursedNet.toLocaleString()}`, note: `Total disbursed for ${selectedMonth}`, icon: CheckCircle2, tone: 'success',
            chart: <Meter value={monthlyTotals.totalDisbursedNet} max={monthlyTotals.totalScheduledGross} tone="success" label="Disbursed net pay as a share of scheduled gross" /> },
          { label: 'Balance to disburse', value: `₹${monthlyTotals.balanceToDisburse.toLocaleString()}`, note: `Remaining balance (${selectedMonth})`, icon: Hourglass, tone: 'warning',
            chart: <Meter value={monthlyTotals.balanceToDisburse} max={monthlyTotals.totalScheduledGross} tone="warning" label="Balance to disburse as a share of scheduled gross" /> },
          { label: 'Disbursal progress', value: `${monthlyTotals.generatedCount} / ${monthlyTotals.totalStaff}`, note: allDisbursed ? 'All payslips disbursed' : `${monthlyTotals.totalStaff - monthlyTotals.generatedCount} pending generation`, icon: Users, tone: 'brand',
            chart: (
              <TickMeter ticks={28} height={22} total={monthlyTotals.totalStaff} unit="employees" restLabel="Pending"
                segments={[{ label: 'Generated', value: monthlyTotals.generatedCount, color: CHART.blue }]}
                label={`${monthlyTotals.generatedCount} of ${monthlyTotals.totalStaff} payslips generated`} />
            ) }
        ].map((c) => (
          <StatCard key={c.label} label={c.label} value={c.value} hint={c.note} icon={c.icon} tone={c.tone} loading={loading} chart={monthlyTotals.totalStaff > 0 ? c.chart : null} />
        ))}
      </section>

      {message.text && (
        <Callout tone={message.type === 'error' ? 'danger' : 'success'} icon={message.type === 'error' ? AlertCircle : CheckCircle2}>
          {message.text}
        </Callout>
      )}

      {/* ================= Employees ================= */}
      <Card>
        <CardHeader
          icon={FileText}
          title="Employee payroll"
          description={isAccountant ? 'View salary structures and download generated payslips.' : 'Edit salary structures and generate monthly payslips.'}
          actions={!loading ? <span className="text-[13px] tabular-nums text-ink-3">{employees.length} employees · {selectedMonth}</span> : null}
        />

        {loading ? (
          <div className="divide-y divide-line" aria-busy="true">
            <span className="sr-only">Loading payroll registry...</span>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-5 py-3" aria-hidden="true">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-3.5 w-40" /><Skeleton className="h-3 w-24" /></div>
                <Skeleton className="hidden h-3.5 w-20 sm:block" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            ))}
          </div>
        ) : employees.length === 0 ? (
          <EmptyState icon={Users} title="No eligible payroll employees found." description={`Employees on payroll will appear here for ${selectedMonth}.`} />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden lg:block">
              <Table scroll caption={`Employee salary structures for ${selectedMonth}`}>
                <THead>
                  <tr>
                    <TH>Employee</TH>
                    <TH>Role & designation</TH>
                    {isAccountant ? (
                      <TH numeric>Payroll structure</TH>
                    ) : (
                      <>
                        <TH numeric>Basic pay</TH>
                        <TH numeric>Gross salary</TH>
                        <TH>Custom fields</TH>
                      </>
                    )}
                    <TH>Month status</TH>
                    <TH className="text-right"><span className="sr-only">Actions</span></TH>
                  </tr>
                </THead>
                <tbody>
                  {employees.map((emp) => {
                    const s = emp.salary_structure;
                    const custom = Array.isArray(s?.custom_components) ? s.custom_components : [];
                    const p = emp.payslip;

                    return (
                      <TR key={emp.id}>
                        <TD>
                          <div className="flex min-w-0 items-center gap-3">
                            <PayAvatar emp={emp} />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-ink">{emp.full_name}</p>
                              <p className="truncate font-mono text-xs text-ink-3">{emp.employee_id || emp.email}</p>
                            </div>
                          </div>
                        </TD>

                        <TD>
                          <RolePill role={emp.role} />
                          <p className="mt-1 text-xs text-ink-3">{emp.designation || 'Specialist'}</p>
                        </TD>

                        {isAccountant ? (
                          <TD numeric>
                            <div className="flex flex-col items-end gap-1">
                              <p className="flex items-baseline gap-1.5">
                                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3">Gross</span>
                                <span className="text-sm font-semibold tabular-nums text-ink">₹{s ? Number(s.gross_salary || 0).toLocaleString() : '--'}</span>
                              </p>
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                {custom.length > 0 && (
                                  <Badge tone="brand" size="xs">
                                    {custom.length} Custom Component{custom.length > 1 ? 's' : ''}
                                  </Badge>
                                )}
                                <span className="text-xs tabular-nums text-ink-3">₹{s ? Number(s.basic_pay || 0).toLocaleString() : '--'} Basic</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setViewModal({ isOpen: true, employee: emp })}
                                className={cn(buttonClass({ variant: 'link' }), 'text-xs')}
                              >
                                <Eye size={12} aria-hidden="true" />
                                View structure details
                              </button>
                            </div>
                          </TD>
                        ) : (
                          <>
                            <TD numeric className="whitespace-nowrap">₹{s ? Number(s.basic_pay).toLocaleString() : '--'}</TD>
                            <TD numeric className="whitespace-nowrap font-semibold text-ink">₹{s ? Number(s.gross_salary).toLocaleString() : '--'}</TD>
                            <TD>
                              {custom.length > 0 ? (
                                <Badge tone="brand" size="xs" icon={Layers}>{custom.length} Custom Fields</Badge>
                              ) : (
                                <span className="text-xs text-ink-3">Standard</span>
                              )}
                            </TD>
                          </>
                        )}

                        <TD><MonthStatus p={p} /></TD>

                        <TD>
                          <div className="flex items-center justify-end gap-2">
                            {isAccountant ? (
                              <>
                                <button type="button" onClick={() => setViewModal({ isOpen: true, employee: emp })} className={buttonClass({ variant: 'secondary', size: 'sm' })} title="View full payroll structure & components">
                                  <Eye size={14} aria-hidden="true" /> View structure
                                </button>
                                {p ? (
                                  <button type="button" onClick={() => downloadPayslipPDF(emp)} className={buttonClass({ variant: 'primary', size: 'sm' })} title="Generate & download official PDF payslip">
                                    <Download size={14} aria-hidden="true" /> Generate payslip
                                  </button>
                                ) : (
                                  <button type="button" disabled className={buttonClass({ variant: 'secondary', size: 'sm' })} title="Monthly payslip calculation has not been generated yet.">
                                    <Download size={14} aria-hidden="true" /> Generate payslip
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                <RowActions>
                                  <button type="button" onClick={() => handleOpenStructure(emp)} className={ICON_BTN} aria-label={`Edit salary structure for ${emp.full_name}`} title="Edit salary structure & custom allowances">
                                    <Edit2 size={15} aria-hidden="true" />
                                  </button>
                                  {p && (
                                    <button type="button" onClick={() => downloadPayslipPDF(emp)} className={ICON_BTN} aria-label={`Download PDF payslip for ${emp.full_name}`} title="Download PDF">
                                      <Download size={15} aria-hidden="true" />
                                    </button>
                                  )}
                                </RowActions>
                                <button type="button" onClick={() => handleOpenGeneratePayslip(emp)} className={cn(buttonClass({ variant: p ? 'secondary' : 'primary', size: 'sm' }), 'min-w-[6.5rem]')} title="Generate monthly statement">
                                  {p ? 'Regenerate' : 'Generate'}
                                </button>
                              </>
                            )}
                          </div>
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </div>

            {/* Mobile / tablet cards */}
            <ul className="divide-y divide-line lg:hidden">
              {employees.map((emp) => {
                const s = emp.salary_structure;
                const custom = Array.isArray(s?.custom_components) ? s.custom_components : [];
                const p = emp.payslip;

                return (
                  <li key={emp.id} className="space-y-3 px-4 py-4 sm:px-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <PayAvatar emp={emp} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{emp.full_name}</p>
                          <p className="truncate font-mono text-xs text-ink-3">{emp.employee_id || emp.email}</p>
                        </div>
                      </div>
                      <MonthStatus p={p} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <RolePill role={emp.role} />
                      <span className="text-xs text-ink-3">{emp.designation || 'Specialist'}</span>
                    </div>

                    <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-subtle p-3 sm:grid-cols-3">
                      <div>
                        <dt className="text-xs font-medium text-ink-3">Basic pay</dt>
                        <dd className="mt-0.5 text-[13px] font-medium tabular-nums text-ink-2">₹{s ? (isAccountant ? Number(s.basic_pay || 0) : Number(s.basic_pay)).toLocaleString() : '--'}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium text-ink-3">Gross salary</dt>
                        <dd className="mt-0.5 text-[13px] font-semibold tabular-nums text-ink">₹{s ? (isAccountant ? Number(s.gross_salary || 0) : Number(s.gross_salary)).toLocaleString() : '--'}</dd>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <dt className="text-xs font-medium text-ink-3">Custom fields</dt>
                        <dd className="mt-0.5 text-[13px] text-ink-2">
                          {custom.length > 0
                            ? (isAccountant ? `${custom.length} Custom Component${custom.length > 1 ? 's' : ''}` : `${custom.length} Custom Fields`)
                            : 'Standard'}
                        </dd>
                      </div>
                    </dl>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      {isAccountant ? (
                        <>
                          <button type="button" onClick={() => setViewModal({ isOpen: true, employee: emp })} className={`${GHOST_BTN} w-full max-sm:h-11 sm:w-auto`}>
                            <Eye size={14} aria-hidden="true" /> View structure
                          </button>
                          {p ? (
                            <button type="button" onClick={() => downloadPayslipPDF(emp)} className={`${PRIMARY_BTN} w-full max-sm:h-11 sm:w-auto`} title="Generate & download official PDF payslip">
                              <Download size={14} aria-hidden="true" /> Generate payslip
                            </button>
                          ) : (
                            <button type="button" disabled className={`${DISABLED_BTN} w-full max-sm:h-11 sm:w-auto`} title="Monthly payslip calculation has not been generated yet.">
                              <Download size={14} aria-hidden="true" /> Generate payslip
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button type="button" onClick={() => handleOpenStructure(emp)} className={`${GHOST_BTN} w-full max-sm:h-11 sm:w-auto`}>
                            <Edit2 size={14} aria-hidden="true" /> Edit structure
                          </button>
                          <button type="button" onClick={() => handleOpenGeneratePayslip(emp)} className={`${PRIMARY_BTN} w-full max-sm:h-11 sm:w-auto`}>
                            {p ? 'Regenerate' : 'Generate'}
                          </button>
                          {p && (
                            <button type="button" onClick={() => downloadPayslipPDF(emp)} className={`${GHOST_BTN} w-full max-sm:h-11 sm:w-auto`}>
                              <Download size={14} aria-hidden="true" /> Download PDF
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      </>)}

      {/* ================= Salary structure drawer ================= */}
      {structModal.isOpen && createPortal(
        <div className={DRAWER_OVERLAY} onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setStructModal({ ...structModal, isOpen: false }); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="struct-modal-title" className={DRAWER_PANEL}>
            <ModalHeader
              id="struct-modal-title"
              icon={Layers}
              title={structModal.employee?.full_name}
              subtitle="Salary structure & components"
              onClose={() => setStructModal({ ...structModal, isOpen: false })}
              disabled={actionLoading}
            />

            <form onSubmit={handleSaveStructure} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
                <FormSection title="Standard components" description="Monthly amounts in INR. PF is deducted; the rest add to gross." icon={Banknote} className={DRAWER_SECTION}>
                    <div>
                      <label htmlFor="struct-basic" className={UI_FIELD.label}>Basic pay (INR) <span className="text-danger-600" aria-hidden="true">*</span></label>
                      <input id="struct-basic" type="number" required value={structModal.basicPay} onChange={(e) => setStructModal({ ...structModal, basicPay: e.target.value })} className={MONEY_INPUT} />
                    </div>
                    <div>
                      <label htmlFor="struct-hra" className={UI_FIELD.label}>House rent allowance – HRA (INR)</label>
                      <input id="struct-hra" type="number" value={structModal.hra} onChange={(e) => setStructModal({ ...structModal, hra: e.target.value })} className={MONEY_INPUT} />
                    </div>
                    <div>
                      <label htmlFor="struct-pf" className={UI_FIELD.label}>Provident fund – PF deduction (INR)</label>
                      <input id="struct-pf" type="number" value={structModal.pf} onChange={(e) => setStructModal({ ...structModal, pf: e.target.value })} className={MONEY_INPUT} />
                    </div>
                    <div>
                      <label htmlFor="struct-other" className={UI_FIELD.label}>Special / other allowances (INR)</label>
                      <input id="struct-other" type="number" value={structModal.otherAllowances} onChange={(e) => setStructModal({ ...structModal, otherAllowances: e.target.value })} className={MONEY_INPUT} />
                    </div>
                </FormSection>

                {/* Custom allowances & deductions */}
                <FormSection
                  title="Custom components"
                  description={structModal.customComponents.length === 0 ? 'No custom components yet.' : `${structModal.customComponents.length} configured`}
                  icon={Layers}
                  columns={1}
                  className={DRAWER_SECTION}
                >
                <fieldset className="min-w-0 space-y-3">
                  <legend className="sr-only">Custom salary components</legend>

                  <div className="space-y-2">
                    {structModal.customComponents.map((c) => (
                      <div key={c.id} className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-subtle p-2.5 sm:grid-cols-[minmax(0,1fr)_9.5rem_8rem_auto] sm:items-center">
                        <label htmlFor={`cc-name-${c.id}`} className="sr-only">Component name</label>
                        <input
                          id={`cc-name-${c.id}`}
                          type="text"
                          placeholder="Component name (e.g. Travel Allowance)"
                          value={c.name}
                          onChange={(e) => handleUpdateCustomComponent(c.id, 'name', e.target.value)}
                          className={FIELD}
                        />
                        <label htmlFor={`cc-type-${c.id}`} className="sr-only">Component type</label>
                        <select
                          id={`cc-type-${c.id}`}
                          value={c.type}
                          onChange={(e) => handleUpdateCustomComponent(c.id, 'type', e.target.value)}
                          className={UI_FIELD.select}
                        >
                          <option value="allowance">Allowance (+)</option>
                          <option value="deduction">Deduction (-)</option>
                        </select>
                        <div className="flex items-center gap-2 sm:contents">
                          <label htmlFor={`cc-amount-${c.id}`} className="sr-only">Amount (INR)</label>
                          <input
                            id={`cc-amount-${c.id}`}
                            type="number"
                            placeholder="Amount"
                            value={c.amount}
                            onChange={(e) => handleUpdateCustomComponent(c.id, 'amount', e.target.value)}
                            className={MONEY_INPUT}
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomComponent(c.id)}
                            aria-label={`Remove ${c.name || 'component'}`}
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-control text-danger-600 max-sm:h-11 max-sm:w-11 transition-colors hover:bg-danger-50 hover:text-danger-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500"
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <button type="button" onClick={handleAddCustomComponent} className={cn(buttonClass({ variant: 'secondary', size: 'sm' }), 'max-sm:h-11 max-sm:w-full')}>
                    <Plus size={14} aria-hidden="true" /> Add custom field
                  </button>
                </fieldset>
                </FormSection>
              </div>

              {/* Total gross preview + actions */}
              <div className="flex shrink-0 items-baseline justify-between gap-3 border-t border-line bg-surface px-5 py-3">
                <span className="text-[13px] font-medium text-ink-3">Computed gross salary</span>
                <strong className="font-serif text-2xl font-normal tabular-nums text-ink">₹{computeGross().toLocaleString()}</strong>
              </div>
              <div className={FOOTER_BAR}>
                <button type="button" onClick={() => setStructModal({ ...structModal, isOpen: false })} disabled={actionLoading} className={GHOST_BTN}>
                  Cancel
                </button>
                <button type="submit" disabled={actionLoading} className={PRIMARY_BTN}>
                  {actionLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                  Save structure
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ================= Generate payslip modal ================= */}
      {payslipModal.isOpen && createPortal(
        <div className={OVERLAY} onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setPayslipModal({ ...payslipModal, isOpen: false }); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="payslip-modal-title" className={`${PANEL} max-w-lg`}>
            <ModalHeader
              id="payslip-modal-title"
              icon={FileText}
              title={payslipModal.employee?.full_name}
              subtitle={`Payroll · ${selectedMonth} · calculated from attendance`}
              onClose={() => setPayslipModal({ ...payslipModal, isOpen: false })}
              disabled={actionLoading}
            />

            <form onSubmit={handleGeneratePayslip} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
                {(() => {
                  const { item, run, loading, error } = payslipModal;
                  const money = (v) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(v) || 0);
                  const locked = run && ['Approved', 'Finalized', 'Paid'].includes(run.status);
                  const published = run && ['Finalized', 'Paid'].includes(run.status);
                  if (loading) return <div className="space-y-2" aria-hidden="true">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 rounded-lg" />)}</div>;
                  const a = item?.attendance || {}; const r = item?.result || {};
                  return (
                    <>
                      {item ? (
                        <>
                          <div>
                            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">Attendance · calculated automatically</p>
                            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-line bg-subtle p-3.5 sm:grid-cols-3">
                              {[['Working days', a.scheduledWorkingDays], ['Present', a.presentDays], ['Absent', a.absentDays],
                                ['Paid leave', (a.paidLeaveDays || 0) + (a.paidEmergencyDays || 0) + (r.paidLeaveUsed || 0)], ['Unpaid days', r.unpaidDays],
                                ['Late · penalty', `${r.lateArrivals ?? 0} · ${r.penaltyDays ?? 0}`]].map(([k, v]) => (
                                <div key={k} className="min-w-0">
                                  <dt className="text-xs font-medium text-ink-3">{k}</dt>
                                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{v ?? 0}</dd>
                                </div>
                              ))}
                            </dl>
                          </div>
                          <dl className="divide-y divide-line rounded-lg border border-line px-4">
                            <div className="flex justify-between py-2.5 text-[13px]"><dt className="text-ink-2">Gross earnings</dt><dd className="tabular-nums text-ink">{money(item.gross)}</dd></div>
                            <div className="flex justify-between py-2.5 text-[13px]"><dt className="text-ink-2">Deductions</dt><dd className="tabular-nums text-danger-700">− {money(item.deductions)}</dd></div>
                            <div className="flex items-baseline justify-between py-3"><dt className="text-sm font-semibold text-ink">Net pay</dt><dd className="font-display text-lg font-bold tabular-nums text-ink">{money(item.net)}</dd></div>
                          </dl>
                        </>
                      ) : !error && (
                        <Callout tone="info" icon={Calculator}>
                          No payroll calculated for {selectedMonth} yet. Working days, attendance, leave and late penalties are worked out automatically from the attendance records — nothing to enter.
                        </Callout>
                      )}

                      {error && <p role="alert" className="rounded-card border border-danger-200 bg-danger-50 px-4 py-3 text-[13px] font-medium text-danger-700">{error}</p>}

                      <div className="flex items-start gap-3 rounded-card border border-line bg-subtle px-4 py-3 text-[13px] leading-5 text-ink-2">
                        <Mail size={16} className="mt-0.5 shrink-0 text-brand-500" aria-hidden="true" />
                        <p>
                          {published
                            ? <>The {selectedMonth} payslip is already published to <strong className="font-semibold text-ink">{payslipModal.employee?.email}</strong>.</>
                            : locked
                              ? <>Payroll for {selectedMonth} is {run.status.toLowerCase()} and locked. Reopen it in Monthly payroll to recalculate.</>
                              : <>{item ? 'Saving publishes the updated payslip to the employee’s portal' : 'Calculating publishes the payslip to the employee’s portal'} and emails it to <strong className="font-semibold text-ink">{payslipModal.employee?.email}</strong> if it’s new or changed. Adjustments (bonus, TDS, leave corrections) are made in Monthly payroll.</>}
                        </p>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className={FOOTER_BAR}>
                <button type="button" onClick={() => setPayslipModal({ ...payslipModal, isOpen: false })} disabled={actionLoading} className={GHOST_BTN}>
                  Cancel
                </button>
                <button type="button" onClick={() => { setPayslipModal((m) => ({ ...m, isOpen: false })); setView('monthly'); }} disabled={actionLoading} className={GHOST_BTN}>
                  Open monthly payroll <ArrowRight size={14} aria-hidden="true" />
                </button>
                {!(payslipModal.run && ['Approved', 'Finalized', 'Paid'].includes(payslipModal.run.status)) && (
                  <button type="submit" disabled={actionLoading || payslipModal.loading} className={PRIMARY_BTN}>
                    {actionLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Calculator size={15} aria-hidden="true" />}
                    {payslipModal.item ? 'Recalculate & send' : 'Generate & send payslip'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ================= Read-only payroll structure modal ================= */}
      {viewModal.isOpen && viewModal.employee && createPortal(
        (() => {
          const emp = viewModal.employee;
          const s = emp.salary_structure || {};
          const p = emp.payslip;

          let customComponents = [];
          if (p) {
            try {
              customComponents = Array.isArray(p.custom_components)
                ? p.custom_components
                : (typeof p.custom_breakdown === 'string' ? JSON.parse(p.custom_breakdown) : (p.custom_breakdown || []));
            } catch {
              customComponents = [];
            }
          }
          if (!customComponents.length && s) {
            try {
              customComponents = Array.isArray(s.custom_components)
                ? s.custom_components
                : (typeof s.custom_components === 'string' ? JSON.parse(s.custom_components) : (s.custom_components || []));
            } catch {
              customComponents = [];
            }
          }

          const basicPay = p ? Number(p.basic_pay || 0) : Number(s.basic_pay || 0);
          const hra = p ? Number(p.hra || 0) : Number(s.hra || 0);
          const otherAllowances = p ? Number(p.other_allowances || 0) : Number(s.other_allowances || 0);
          const pf = p ? Number(p.pf || 0) : Number(s.pf || 0);

          const customAllowances = customComponents.filter(c => c.type === 'allowance' || !c.type);
          const customDeductions = customComponents.filter(c => c.type === 'deduction');

          const totalCustomAllowances = customAllowances.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
          const totalCustomDeductions = customDeductions.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);

          const totalGross = basicPay + hra + otherAllowances + totalCustomAllowances;
          const totalDeductions = pf + totalCustomDeductions;
          const netSalary = p ? Number(p.net_salary || 0) : Math.max(0, totalGross - totalDeductions);

          const closeView = () => setViewModal({ isOpen: false, employee: null });
          const panelHead = 'flex items-center justify-between gap-3 border-b border-line bg-subtle px-4 py-2.5';

          return (
            <div className={OVERLAY} onMouseDown={(e) => { if (e.target === e.currentTarget) closeView(); }}>
              <div role="dialog" aria-modal="true" aria-labelledby="view-modal-title" className={`${PANEL} max-w-3xl`}>
                <ModalHeader
                  id="view-modal-title"
                  icon={Eye}
                  title={emp.full_name}
                  subtitle="Payroll structure & compensation"
                  onClose={closeView}
                >
                  <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-ink-3">
                    <Badge tone="neutral" icon={Lock}>Read-only</Badge>
                    <RolePill role={emp.role} />
                    <span className="font-mono text-xs">{emp.employee_id || emp.email}</span>
                    <span aria-hidden="true">·</span>
                    <span>{emp.designation || 'Specialist'}</span>
                    <span aria-hidden="true">·</span>
                    <span>Billing cycle: {selectedMonth}</span>
                  </div>
                </ModalHeader>

                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 max-sm:px-4">
                  {/* Status callout */}
                  {p ? (
                    <Callout tone="success" icon={CheckCircle2} title={`Monthly statement generated for ${selectedMonth}`}>
                      <span className="tabular-nums">Attendance: {p.present_days || 30} Days Present / {p.working_days || 30} Working Days</span>
                    </Callout>
                  ) : (
                    <Callout tone="warning" icon={Clock} title={`Monthly statement not yet generated for ${selectedMonth}`}>
                      Showing baseline salary structure
                    </Callout>
                  )}

                  {/* Summary */}
                  <dl className="grid grid-cols-2 overflow-hidden rounded-card border border-line sm:grid-cols-4">
                    {[
                      { k: 'Gross salary', v: `₹${totalGross.toLocaleString()}`, val: 'text-ink' },
                      { k: 'Basic pay', v: `₹${basicPay.toLocaleString()}`, val: 'text-ink' },
                      { k: 'Total deductions', v: `-₹${totalDeductions.toLocaleString()}`, val: 'text-danger-700' },
                      { k: 'Net payable', v: `₹${netSalary.toLocaleString()}`, val: 'text-ink', strong: true }
                    ].map((m, i) => (
                      <div key={m.k} className={cn('min-w-0 px-4 py-3', i > 0 && 'border-l border-line', i === 2 && 'max-sm:border-l-0 max-sm:border-t', i === 3 && 'max-sm:border-t', m.strong ? 'bg-brand-50' : 'bg-surface')}>
                        <dt className="text-xs font-medium text-ink-3">{m.k}</dt>
                        <dd className={cn('mt-1 truncate font-display text-lg font-bold tabular-nums', m.val)}>{m.v}</dd>
                      </div>
                    ))}
                  </dl>

                  {/* Earnings vs deductions */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <section className="overflow-hidden rounded-card border border-line bg-surface">
                      <div className={panelHead}>
                        <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">Earnings & allowances</h3>
                        <span className="text-xs font-medium tabular-nums text-ink-2">₹{totalGross.toLocaleString()}</span>
                      </div>
                      <div className="divide-y divide-line px-4">
                        <AmountRow label="Basic pay / salary" value={`₹${basicPay.toLocaleString()}`} />
                        <AmountRow label="House rent allowance (HRA)" value={`₹${hra.toLocaleString()}`} />
                        <AmountRow label="Other standard allowances" value={`₹${otherAllowances.toLocaleString()}`} />
                        {customAllowances.map((c, idx) => (
                          <AmountRow
                            key={idx}
                            label={(
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate">{c.name}</span>
                                <Badge tone="brand" size="xs">Custom</Badge>
                              </span>
                            )}
                            value={`₹${Number(c.amount || 0).toLocaleString()}`}
                          />
                        ))}
                        <AmountRow strong label="Total scheduled gross" value={`₹${totalGross.toLocaleString()}`} />
                      </div>
                    </section>

                    <section className="overflow-hidden rounded-card border border-line bg-surface">
                      <div className={panelHead}>
                        <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">Deductions & recoveries</h3>
                        <span className="text-xs font-medium tabular-nums text-danger-700">-₹{totalDeductions.toLocaleString()}</span>
                      </div>
                      <div className="divide-y divide-line px-4">
                        <AmountRow label="Provident fund (PF)" value={`-₹${pf.toLocaleString()}`} tone="danger" />
                        {p && Number(p.working_days) > Number(p.present_days) && (
                          <AmountRow label="Attendance adjustment / LOP">
                            <span className="text-xs tabular-nums text-ink-3">({p.present_days}/{p.working_days} Days)</span>
                          </AmountRow>
                        )}
                        {customDeductions.map((c, idx) => (
                          <AmountRow
                            key={idx}
                            label={(
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate">{c.name}</span>
                                <Badge tone="neutral" size="xs">Custom</Badge>
                              </span>
                            )}
                            value={`-₹${Number(c.amount || 0).toLocaleString()}`}
                            tone="danger"
                          />
                        ))}
                        {customDeductions.length === 0 && (
                          <AmountRow label="Other custom deductions" value="₹0" tone="muted" />
                        )}
                        <AmountRow strong label="Total deductions" value={`-₹${totalDeductions.toLocaleString()}`} tone="danger" />
                      </div>
                    </section>
                  </div>

                  {/* Custom components */}
                  <section className="rounded-card border border-line bg-surface p-4">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">
                        <Sparkles size={14} className="text-brand-500" aria-hidden="true" />
                        Custom payroll components
                      </h3>
                      <span className="text-xs text-ink-3">{customComponents.length} configured</span>
                    </div>

                    {customComponents.length > 0 ? (
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {customComponents.map((c, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-subtle px-3 py-2.5">
                            <div className="min-w-0">
                              <strong className="block truncate text-[13px] font-semibold text-ink">{c.name}</strong>
                              <span className={`text-xs font-medium ${c.type === 'deduction' ? 'text-danger-700' : 'text-brand-600'}`}>
                                {c.type === 'deduction' ? 'Deduction (-)' : 'Allowance (+)'}
                              </span>
                            </div>
                            <span className="text-[13px] font-semibold tabular-nums text-ink">₹{Number(c.amount || 0).toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-[13px] text-ink-3">
                        Standard components only — no custom allowances or deductions configured for this employee.
                      </p>
                    )}
                  </section>
                </div>

                {/* Footer */}
                <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:px-4 sm:flex-row sm:items-center sm:justify-between [&>*]:max-sm:h-11">
                  <button type="button" onClick={closeView} className={GHOST_BTN}>
                    Close
                  </button>
                  {p ? (
                    <button type="button" onClick={() => downloadPayslipPDF(emp)} className={PRIMARY_BTN}>
                      <Download size={15} aria-hidden="true" />
                      Download official payslip (PDF)
                    </button>
                  ) : (
                    <button type="button" disabled className={DISABLED_BTN} title="Monthly payslip calculation has not been generated yet.">
                      <Download size={15} aria-hidden="true" />
                      Generate payslip (pending disbursal)
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })(),
        document.body
      )}

    </div>
  );
}
