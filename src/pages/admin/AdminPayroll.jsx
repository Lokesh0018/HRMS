import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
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

/* ---------------- Presentation helpers (no behaviour) ---------------- */
const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const FIELD = 'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const PRIMARY_BTN = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-60';
const SUCCESS_BTN = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]';
const GHOST_BTN = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:opacity-50';
const DISABLED_BTN = 'inline-flex h-10 cursor-not-allowed items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-4 text-xs font-medium text-slate-400';
const ICON_BTN = 'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]';
const OVERLAY = 'fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4';
const PANEL = 'shm-menu flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl';
const MODAL_HEAD_BG = { background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' };

const ROLE_TONES = {
  Admin: 'border-rose-200 bg-rose-50 text-rose-700',
  HR: 'border-amber-200 bg-amber-50 text-amber-700',
  Accountant: 'border-purple-200 bg-purple-50 text-purple-700',
  Staff: 'border-blue-200 bg-blue-50 text-blue-700'
};

function RolePill({ role }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${ROLE_TONES[role] || 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
      {role}
    </span>
  );
}

function PayAvatar({ emp }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-xs font-semibold text-[#1A56B7] ring-1 ring-slate-200">
      <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={(emp.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

function MonthStatus({ p }) {
  return p ? (
    <div className="space-y-1">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />Generated
      </span>
      <span className="block font-mono text-[11px] font-semibold tabular-nums text-emerald-700">
        ₹{Number(p.net_salary).toLocaleString()} Net
      </span>
    </div>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
      <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />Not generated
    </span>
  );
}

function ModalHeader({ id, icon, title, subtitle, onClose, disabled, children }) {
  return (
    <div className="relative shrink-0 overflow-hidden px-5 py-4 text-white sm:px-6" style={MODAL_HEAD_BG}>
      <div className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-[#246BDE]/25 blur-2xl" aria-hidden="true" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-blue-200 ring-1 ring-white/15" aria-hidden="true">
            {React.createElement(icon, { size: 19 })}
          </span>
          <div className="min-w-0">
            <h2 id={id} className="truncate font-display text-lg font-bold">{title}</h2>
            {subtitle && <p className="truncate text-xs text-slate-300">{subtitle}</p>}
          </div>
        </div>
        <button type="button" onClick={onClose} disabled={disabled} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {children}
    </div>
  );
}

export default function AdminPayroll() {
  const { user } = useAuth();

  const isAccountant = user?.role === 'Accountant';
  const isHR = user?.role === 'HR';
  const isAdmin = user?.role === 'Admin';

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
    const b = parseInt(structModal.basicPay) || 0;
    const h = parseInt(structModal.hra) || 0;
    const o = parseInt(structModal.otherAllowances) || 0;
    let customAllowances = 0;
    structModal.customComponents.forEach(c => {
      if (c.type === 'allowance') {
        customAllowances += parseInt(c.amount) || 0;
      }
    });
    return b + h + o + customAllowances;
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
        customComponents: structModal.customComponents.map(({ id, ...rest }) => rest)
      });
      showMsg('success', `Salary structure updated for ${structModal.employee.full_name}!`);
      setStructModal({ ...structModal, isOpen: false });
      fetchPayrollData();
    } catch (err) {
      showMsg('error', err.message || 'Failed to save salary structure');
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
  const addLogoWatermark = (doc) => {
    try {
      if (typeof doc.GState === 'function') {
        doc.saveGraphicsState();
        doc.setGState(new doc.GState({ opacity: 0.08 }));
        doc.addImage('/logo.png', 'PNG', 55, 90, 100, 100);
        doc.restoreGraphicsState();
      }
    } catch (e) {
      console.warn('Logo watermark notice:', e);
    }
  };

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
      setPayslipModal((m) => ({ ...m, item: res.item || m.item, run: res.run || m.run, error: '' }));
      fetchPayrollData();
    } catch (err) {
      setPayslipModal((m) => ({ ...m, error: err.message || 'Failed to calculate payroll' }));
    } finally {
      setActionLoading(false);
    }
  };

  // Download PDF Admin using official header/footer design
  const downloadPayslipPDF = (emp) => {
    if (!emp.payslip) return;
    generateOfficialPayslipPDF({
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
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              {isAccountant ? <Lock size={12} className="text-blue-300" aria-hidden="true" /> : <Wallet size={12} className="text-blue-300" aria-hidden="true" />}
              {isAccountant ? 'Payroll registry · Read-only' : 'Compensation'}
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">
              {isAccountant ? 'Payroll & compensation registry' : 'Payroll'}
            </h1>
            <p className="text-xs text-slate-300 lg:text-sm">
              {isAccountant
                ? 'Read-only access to salary records, compensation structures and official payslips.'
                : 'Monthly payouts, custom allowances and deductions, and PDF payslips.'}
            </p>
          </div>

          {/* Month selector */}
          <div className="flex w-full flex-col gap-1 sm:w-auto">
            <label htmlFor="payroll-month" className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Payroll month</label>
            <div className="relative">
              <Calendar size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-blue-200" aria-hidden="true" />
              <input
                id="payroll-month"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="h-10 w-full cursor-pointer rounded-lg border border-white/20 bg-white/10 pl-9 pr-3 text-[13px] font-semibold text-white outline-none [color-scheme:dark] hover:bg-white/15 focus:border-white/40 focus:ring-2 focus:ring-white/20 sm:w-52"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ================= View switch ================= */}
      <div className="inline-flex w-full rounded-lg bg-slate-100 p-0.5 sm:w-auto sm:self-start" role="tablist" aria-label="Payroll views">
        {[['monthly', 'Monthly payroll'], ['structures', 'Salary structures']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`h-9 flex-1 cursor-pointer rounded-md px-4 text-xs transition-colors sm:flex-none ${view === k ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'text-slate-600 hover:text-[#0F172A]'}`}>
            {l}
          </button>
        ))}
      </div>

      {view === 'monthly' && <PayrollRunPanel month={selectedMonth} />}

      {view === 'structures' && (<>
      {/* ================= Summary ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Monthly payout summary">
        {[
          { label: 'Scheduled gross pay', value: `₹${monthlyTotals.totalScheduledGross.toLocaleString()}`, note: `Full month allocation (${selectedMonth})`, icon: Banknote, tone: 'bg-blue-50 text-[#246BDE] border-blue-100' },
          { label: 'Disbursed net pay', value: `₹${monthlyTotals.totalDisbursedNet.toLocaleString()}`, note: `Total disbursed for ${selectedMonth}`, icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-600 border-emerald-100' },
          { label: 'Balance to disburse', value: `₹${monthlyTotals.balanceToDisburse.toLocaleString()}`, note: `Remaining balance (${selectedMonth})`, icon: Hourglass, tone: 'bg-amber-50 text-amber-600 border-amber-100' },
          { label: 'Disbursal progress', value: `${monthlyTotals.generatedCount} / ${monthlyTotals.totalStaff}`, note: allDisbursed ? 'All payslips disbursed' : `${monthlyTotals.totalStaff - monthlyTotals.generatedCount} pending generation`, icon: Users, tone: 'bg-indigo-50 text-indigo-600 border-indigo-100' }
        ].map((c) => (
          <div key={c.label} className={`${CARD} flex min-w-0 flex-col justify-between p-4 sm:p-5`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{c.label}</span>
                {loading
                  ? <span className="mt-1.5 block h-7 w-20 animate-pulse rounded-md bg-slate-100" />
                  : <p className="mt-1 truncate font-display text-xl font-bold tabular-nums text-[#0F172A] sm:text-2xl">{c.value}</p>}
              </div>
              <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border sm:flex ${c.tone}`}>
                {React.createElement(c.icon, { size: 19, 'aria-hidden': true })}
              </span>
            </div>
            <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{c.note}</p>
          </div>
        ))}
      </section>

      {message.text && (
        <div role={message.type === 'error' ? 'alert' : 'status'} className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${
          message.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
        }`}>
          {message.type === 'error' ? <AlertCircle size={16} className="shrink-0 text-rose-600" aria-hidden="true" /> : <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* ================= Employees ================= */}
      <section className={CARD}>
        <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <FileText size={18} className="text-[#246BDE]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Employee payroll</h2>
              <p className="text-xs text-slate-500">
                {isAccountant ? 'View salary structures and download generated payslips.' : 'Edit salary structures and generate monthly payslips.'}
              </p>
            </div>
          </div>
          {!loading && <span className="text-xs text-slate-500">{employees.length} employees · {selectedMonth}</span>}
        </div>

        {loading ? (
          <div className="space-y-2 p-5" aria-hidden="true">
            {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />)}
            <span className="sr-only">Loading payroll registry...</span>
          </div>
        ) : employees.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><Users size={20} aria-hidden="true" /></span>
            <p className="mt-3 text-sm font-semibold text-[#0F172A]">No eligible payroll employees found.</p>
            <p className="mt-1 text-xs text-slate-500">Employees on payroll will appear here for {selectedMonth}.</p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden lg:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th scope="col" className="px-5 py-3">Employee</th>
                    <th scope="col" className="px-5 py-3">Role & designation</th>
                    {isAccountant ? (
                      <th scope="col" className="px-5 py-3">Payroll structure</th>
                    ) : (
                      <>
                        <th scope="col" className="px-5 py-3">Basic pay</th>
                        <th scope="col" className="px-5 py-3">Gross salary</th>
                        <th scope="col" className="px-5 py-3">Custom fields</th>
                      </>
                    )}
                    <th scope="col" className="px-5 py-3">Month status</th>
                    <th scope="col" className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.map((emp) => {
                    const s = emp.salary_structure;
                    const custom = Array.isArray(s?.custom_components) ? s.custom_components : [];
                    const p = emp.payslip;

                    return (
                      <tr key={emp.id} className="transition-colors hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <div className="flex min-w-0 items-center gap-3">
                            <PayAvatar emp={emp} />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-[#0F172A]">{emp.full_name}</p>
                              <p className="truncate font-mono text-[11px] text-slate-500">{emp.employee_id || emp.email}</p>
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-3.5">
                          <RolePill role={emp.role} />
                          <p className="mt-1 text-[11px] text-slate-600">{emp.designation || 'Specialist'}</p>
                        </td>

                        {isAccountant ? (
                          <td className="px-5 py-3.5">
                            <div className="space-y-1">
                              <p className="flex items-baseline gap-1.5">
                                <span className="font-mono text-[13px] font-semibold tabular-nums text-[#0F172A]">₹{s ? Number(s.gross_salary || 0).toLocaleString() : '--'}</span>
                                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">Gross</span>
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] tabular-nums text-slate-500">₹{s ? Number(s.basic_pay || 0).toLocaleString() : '--'} Basic</span>
                                {custom.length > 0 && (
                                  <span className="rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10.5px] font-semibold text-purple-700">
                                    {custom.length} Custom Component{custom.length > 1 ? 's' : ''}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setViewModal({ isOpen: true, employee: emp })}
                                className="inline-flex cursor-pointer items-center gap-1 rounded text-[11px] font-semibold text-[#246BDE] hover:text-[#1A56B7] focus-visible:outline-2 focus-visible:outline-[#246BDE]"
                              >
                                <Eye size={12} aria-hidden="true" />
                                View structure details
                              </button>
                            </div>
                          </td>
                        ) : (
                          <>
                            <td className="px-5 py-3.5 font-mono text-[13px] tabular-nums text-slate-700">₹{s ? Number(s.basic_pay).toLocaleString() : '--'}</td>
                            <td className="px-5 py-3.5 font-mono text-[13px] font-semibold tabular-nums text-[#0F172A]">₹{s ? Number(s.gross_salary).toLocaleString() : '--'}</td>
                            <td className="px-5 py-3.5">
                              {custom.length > 0 ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-700">
                                  <Layers size={11} aria-hidden="true" />{custom.length} Custom Fields
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">Standard</span>
                              )}
                            </td>
                          </>
                        )}

                        <td className="px-5 py-3.5"><MonthStatus p={p} /></td>

                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-2">
                            {isAccountant ? (
                              <>
                                <button type="button" onClick={() => setViewModal({ isOpen: true, employee: emp })} className={`${GHOST_BTN} h-9 px-3`} title="View full payroll structure & components">
                                  <Eye size={14} aria-hidden="true" /> View structure
                                </button>
                                {p ? (
                                  <button type="button" onClick={() => downloadPayslipPDF(emp)} className={`${SUCCESS_BTN} h-9 px-3`} title="Generate & download official PDF payslip">
                                    <Download size={14} aria-hidden="true" /> Generate payslip
                                  </button>
                                ) : (
                                  <button type="button" disabled className={`${DISABLED_BTN} h-9 px-3`} title="Monthly payslip calculation has not been generated yet.">
                                    <Download size={14} aria-hidden="true" /> Generate payslip
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                <button type="button" onClick={() => handleOpenStructure(emp)} className={ICON_BTN} aria-label={`Edit salary structure for ${emp.full_name}`} title="Edit salary structure & custom allowances">
                                  <Edit2 size={15} aria-hidden="true" />
                                </button>
                                <button type="button" onClick={() => handleOpenGeneratePayslip(emp)} className={`${PRIMARY_BTN} h-9 px-3`} title="Generate monthly statement">
                                  {p ? 'Regenerate' : 'Generate'}
                                </button>
                                {p && (
                                  <button type="button" onClick={() => downloadPayslipPDF(emp)} className={`${ICON_BTN} border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800`} aria-label={`Download PDF payslip for ${emp.full_name}`} title="Download PDF">
                                    <Download size={15} aria-hidden="true" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile / tablet cards */}
            <ul className="divide-y divide-slate-100 lg:hidden">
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
                          <p className="truncate text-[13px] font-semibold text-[#0F172A]">{emp.full_name}</p>
                          <p className="truncate font-mono text-[11px] text-slate-500">{emp.employee_id || emp.email}</p>
                        </div>
                      </div>
                      <MonthStatus p={p} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <RolePill role={emp.role} />
                      <span className="text-[11px] text-slate-600">{emp.designation || 'Specialist'}</span>
                    </div>

                    <dl className="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-[#F8FAFC] p-3 text-xs sm:grid-cols-3">
                      <div>
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Basic pay</dt>
                        <dd className="mt-0.5 font-mono tabular-nums text-slate-700">₹{s ? (isAccountant ? Number(s.basic_pay || 0) : Number(s.basic_pay)).toLocaleString() : '--'}</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Gross salary</dt>
                        <dd className="mt-0.5 font-mono font-semibold tabular-nums text-[#0F172A]">₹{s ? (isAccountant ? Number(s.gross_salary || 0) : Number(s.gross_salary)).toLocaleString() : '--'}</dd>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Custom fields</dt>
                        <dd className="mt-0.5 text-slate-700">
                          {custom.length > 0
                            ? (isAccountant ? `${custom.length} Custom Component${custom.length > 1 ? 's' : ''}` : `${custom.length} Custom Fields`)
                            : 'Standard'}
                        </dd>
                      </div>
                    </dl>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      {isAccountant ? (
                        <>
                          <button type="button" onClick={() => setViewModal({ isOpen: true, employee: emp })} className={`${GHOST_BTN} w-full sm:w-auto`}>
                            <Eye size={14} aria-hidden="true" /> View structure
                          </button>
                          {p ? (
                            <button type="button" onClick={() => downloadPayslipPDF(emp)} className={`${SUCCESS_BTN} w-full sm:w-auto`} title="Generate & download official PDF payslip">
                              <Download size={14} aria-hidden="true" /> Generate payslip
                            </button>
                          ) : (
                            <button type="button" disabled className={`${DISABLED_BTN} w-full sm:w-auto`} title="Monthly payslip calculation has not been generated yet.">
                              <Download size={14} aria-hidden="true" /> Generate payslip
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button type="button" onClick={() => handleOpenStructure(emp)} className={`${GHOST_BTN} w-full sm:w-auto`}>
                            <Edit2 size={14} aria-hidden="true" /> Edit structure
                          </button>
                          <button type="button" onClick={() => handleOpenGeneratePayslip(emp)} className={`${PRIMARY_BTN} w-full sm:w-auto`}>
                            {p ? 'Regenerate' : 'Generate'}
                          </button>
                          {p && (
                            <button type="button" onClick={() => downloadPayslipPDF(emp)} className={`${GHOST_BTN} w-full border-emerald-200 text-emerald-700 hover:bg-emerald-50 sm:w-auto`}>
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
      </section>

      </>)}

      {/* ================= Salary structure modal ================= */}
      {structModal.isOpen && createPortal(
        <div className={OVERLAY} onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setStructModal({ ...structModal, isOpen: false }); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="struct-modal-title" className={`${PANEL} max-w-3xl`}>
            <ModalHeader
              id="struct-modal-title"
              icon={Layers}
              title={structModal.employee?.full_name}
              subtitle="Salary structure & components"
              onClose={() => setStructModal({ ...structModal, isOpen: false })}
              disabled={actionLoading}
            />

            <form onSubmit={handleSaveStructure} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="struct-basic" className="mb-1.5 block text-xs font-medium text-slate-700">Basic pay (INR) <span className="text-rose-500" aria-hidden="true">*</span></label>
                    <input id="struct-basic" type="number" required value={structModal.basicPay} onChange={(e) => setStructModal({ ...structModal, basicPay: e.target.value })} className={`${FIELD} font-mono tabular-nums`} />
                  </div>
                  <div>
                    <label htmlFor="struct-hra" className="mb-1.5 block text-xs font-medium text-slate-700">House rent allowance – HRA (INR)</label>
                    <input id="struct-hra" type="number" value={structModal.hra} onChange={(e) => setStructModal({ ...structModal, hra: e.target.value })} className={`${FIELD} font-mono tabular-nums`} />
                  </div>
                  <div>
                    <label htmlFor="struct-pf" className="mb-1.5 block text-xs font-medium text-slate-700">Provident fund – PF deduction (INR)</label>
                    <input id="struct-pf" type="number" value={structModal.pf} onChange={(e) => setStructModal({ ...structModal, pf: e.target.value })} className={`${FIELD} font-mono tabular-nums`} />
                  </div>
                  <div>
                    <label htmlFor="struct-other" className="mb-1.5 block text-xs font-medium text-slate-700">Special / other allowances (INR)</label>
                    <input id="struct-other" type="number" value={structModal.otherAllowances} onChange={(e) => setStructModal({ ...structModal, otherAllowances: e.target.value })} className={`${FIELD} font-mono tabular-nums`} />
                  </div>
                </div>

                {/* Custom allowances & deductions */}
                <fieldset className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                  <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Custom salary components</legend>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <p className="text-[11.5px] text-slate-500">
                      {structModal.customComponents.length === 0 ? 'No custom components yet.' : `${structModal.customComponents.length} configured`}
                    </p>
                    <button type="button" onClick={handleAddCustomComponent} className={`${GHOST_BTN} h-9 px-3`}>
                      <Plus size={14} aria-hidden="true" /> Add custom field
                    </button>
                  </div>

                  <div className="space-y-2">
                    {structModal.customComponents.map((c) => (
                      <div key={c.id} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:grid-cols-[minmax(0,1fr)_10rem_8rem_auto] sm:items-center">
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
                          className={`${FIELD} cursor-pointer`}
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
                            className={`${FIELD} font-mono tabular-nums`}
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomComponent(c.id)}
                            aria-label={`Remove ${c.name || 'component'}`}
                            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-rose-500 transition-colors hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-[#246BDE]"
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </fieldset>

                {/* Total gross preview */}
                <div className="flex items-center justify-between rounded-lg border border-blue-100 bg-blue-50 px-4 py-3">
                  <span className="text-xs font-medium text-[#1A56B7]">Computed gross salary</span>
                  <strong className="font-display text-lg font-bold tabular-nums text-[#0B1B3A]">₹{computeGross().toLocaleString()}</strong>
                </div>
              </div>

              <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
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
          <div role="dialog" aria-modal="true" aria-labelledby="payslip-modal-title" className={`${PANEL} max-w-md`}>
            <ModalHeader
              id="payslip-modal-title"
              icon={FileText}
              title={payslipModal.employee?.full_name}
              subtitle={`Payroll · ${selectedMonth} · calculated from attendance`}
              onClose={() => setPayslipModal({ ...payslipModal, isOpen: false })}
              disabled={actionLoading}
            />

            <form onSubmit={handleGeneratePayslip} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                {(() => {
                  const { item, run, loading, error } = payslipModal;
                  const money = (v) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(v) || 0);
                  const locked = run && ['Approved', 'Finalized', 'Paid'].includes(run.status);
                  const published = run && ['Finalized', 'Paid'].includes(run.status);
                  if (loading) return <div className="space-y-2" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />)}</div>;
                  const a = item?.attendance || {}; const r = item?.result || {};
                  return (
                    <>
                      {item ? (
                        <>
                          <div>
                            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Attendance · calculated automatically</p>
                            <dl className="grid grid-cols-3 gap-2 text-xs">
                              {[['Working days', a.scheduledWorkingDays], ['Present', a.presentDays], ['Absent', a.absentDays],
                                ['Paid leave', (a.paidLeaveDays || 0) + (a.paidEmergencyDays || 0) + (r.paidLeaveUsed || 0)], ['Unpaid days', r.unpaidDays],
                                ['Late · penalty', `${r.lateArrivals ?? 0} · ${r.penaltyDays ?? 0}`]].map(([k, v]) => (
                                <div key={k} className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-2.5 py-2">
                                  <dt className="text-[10.5px] font-medium leading-tight text-slate-500">{k}</dt>
                                  <dd className="mt-0.5 text-[13px] font-semibold tabular-nums text-[#0F172A]">{v ?? 0}</dd>
                                </div>
                              ))}
                            </dl>
                          </div>
                          <dl className="space-y-1.5 rounded-lg border border-slate-200 px-3.5 py-3 text-xs">
                            <div className="flex justify-between"><dt className="text-slate-600">Gross earnings</dt><dd className="tabular-nums text-[#0F172A]">{money(item.gross)}</dd></div>
                            <div className="flex justify-between"><dt className="text-slate-600">Deductions</dt><dd className="tabular-nums text-rose-700">− {money(item.deductions)}</dd></div>
                            <div className="flex justify-between border-t border-slate-100 pt-1.5 text-[13px] font-semibold"><dt className="text-[#0F172A]">Net pay</dt><dd className="tabular-nums text-emerald-700">{money(item.net)}</dd></div>
                          </dl>
                        </>
                      ) : !error && (
                        <div className="flex items-start gap-2.5 rounded-lg border border-blue-100 bg-blue-50 px-3.5 py-3 text-[11.5px] leading-relaxed text-[#1A56B7]">
                          <Calculator size={15} className="mt-px shrink-0" aria-hidden="true" />
                          <p>No payroll calculated for {selectedMonth} yet. Working days, attendance, leave and late penalties are worked out automatically from the attendance records — nothing to enter.</p>
                        </div>
                      )}

                      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">{error}</p>}

                      <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-3 text-[11.5px] leading-relaxed text-slate-600">
                        <Mail size={15} className="mt-px shrink-0 text-[#246BDE]" aria-hidden="true" />
                        <p>
                          {published
                            ? <>The {selectedMonth} payslip is already published to <strong className="font-semibold text-[#0F172A]">{payslipModal.employee?.email}</strong>.</>
                            : locked
                              ? <>Payroll for {selectedMonth} is {run.status.toLowerCase()} and locked. Reopen it in Monthly payroll to recalculate.</>
                              : <>{item ? 'Saving publishes the updated payslip to the employee’s portal' : 'Calculating publishes the payslip to the employee’s portal'} and emails it to <strong className="font-semibold text-[#0F172A]">{payslipModal.employee?.email}</strong> if it’s new or changed. Adjustments (bonus, TDS, leave corrections) are made in Monthly payroll.</>}
                        </p>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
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
          const row = 'flex items-center justify-between gap-3 py-2';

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
                  <div className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11.5px] text-slate-300">
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/30 bg-amber-400/15 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-amber-200">
                      <Lock size={10} aria-hidden="true" /> Read-only
                    </span>
                    <span className="font-mono">{emp.employee_id || emp.email}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-blue-200">{emp.role}</span>
                    <span aria-hidden="true">·</span>
                    <span>{emp.designation || 'Specialist'}</span>
                    <span aria-hidden="true">·</span>
                    <span>Billing cycle: {selectedMonth}</span>
                  </div>
                </ModalHeader>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                  {/* Status callout */}
                  {p ? (
                    <div role="status" className="flex flex-col gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 sm:flex-row sm:items-center sm:justify-between">
                      <span className="flex items-center gap-2"><CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />Monthly statement generated for {selectedMonth}</span>
                      <span className="font-mono text-[11px] text-emerald-700">Attendance: {p.present_days || 30} Days Present / {p.working_days || 30} Working Days</span>
                    </div>
                  ) : (
                    <div role="status" className="flex flex-col gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 sm:flex-row sm:items-center sm:justify-between">
                      <span className="flex items-center gap-2"><Clock size={16} className="shrink-0 text-amber-600" aria-hidden="true" />Monthly statement not yet generated for {selectedMonth}</span>
                      <span className="text-[11px] text-amber-700">Showing baseline salary structure</span>
                    </div>
                  )}

                  {/* Summary */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { k: 'Gross salary', v: `₹${totalGross.toLocaleString()}`, box: 'border-slate-200 bg-[#F8FAFC]', lab: 'text-slate-500', val: 'text-[#0F172A]' },
                      { k: 'Basic pay', v: `₹${basicPay.toLocaleString()}`, box: 'border-slate-200 bg-[#F8FAFC]', lab: 'text-slate-500', val: 'text-[#0F172A]' },
                      { k: 'Total deductions', v: `-₹${totalDeductions.toLocaleString()}`, box: 'border-rose-200 bg-rose-50', lab: 'text-rose-700', val: 'text-rose-800' },
                      { k: 'Net payable', v: `₹${netSalary.toLocaleString()}`, box: 'border-emerald-200 bg-emerald-50', lab: 'text-emerald-700', val: 'text-emerald-800' }
                    ].map((m) => (
                      <div key={m.k} className={`min-w-0 rounded-lg border px-3.5 py-3 ${m.box}`}>
                        <span className={`block text-[10.5px] font-semibold uppercase tracking-wider ${m.lab}`}>{m.k}</span>
                        <strong className={`mt-0.5 block truncate font-display text-base font-bold tabular-nums ${m.val}`}>{m.v}</strong>
                      </div>
                    ))}
                  </div>

                  {/* Earnings vs deductions */}
                  <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white">
                      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">Earnings & allowances</span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-500">₹{totalGross.toLocaleString()}</span>
                      </div>
                      <div className="divide-y divide-slate-100 px-4">
                        <div className={`${row} text-slate-600`}><span>Basic pay / salary</span><strong className="font-mono font-semibold tabular-nums text-[#0F172A]">₹{basicPay.toLocaleString()}</strong></div>
                        <div className={`${row} text-slate-600`}><span>House rent allowance (HRA)</span><strong className="font-mono font-semibold tabular-nums text-[#0F172A]">₹{hra.toLocaleString()}</strong></div>
                        <div className={`${row} text-slate-600`}><span>Other standard allowances</span><strong className="font-mono font-semibold tabular-nums text-[#0F172A]">₹{otherAllowances.toLocaleString()}</strong></div>
                        {customAllowances.map((c, idx) => (
                          <div key={idx} className={`${row} text-[#1A56B7]`}>
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate">{c.name}</span>
                              <span className="shrink-0 rounded border border-blue-100 bg-blue-50 px-1.5 text-[10px] font-semibold text-blue-700">Custom</span>
                            </span>
                            <strong className="font-mono font-semibold tabular-nums">₹{Number(c.amount || 0).toLocaleString()}</strong>
                          </div>
                        ))}
                        <div className={`${row} font-semibold text-[#0F172A]`}><span>Total scheduled gross</span><span className="font-mono tabular-nums">₹{totalGross.toLocaleString()}</span></div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white">
                      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">Deductions & recoveries</span>
                        <span className="font-mono text-[11px] tabular-nums text-rose-700">-₹{totalDeductions.toLocaleString()}</span>
                      </div>
                      <div className="divide-y divide-slate-100 px-4">
                        <div className={`${row} text-rose-800`}><span>Provident fund (PF)</span><strong className="font-mono font-semibold tabular-nums">-₹{pf.toLocaleString()}</strong></div>
                        {p && Number(p.working_days) > Number(p.present_days) && (
                          <div className={`${row} text-rose-800`}>
                            <span>Attendance adjustment / LOP</span>
                            <span className="text-[11px] text-slate-500">({p.present_days}/{p.working_days} Days)</span>
                          </div>
                        )}
                        {customDeductions.map((c, idx) => (
                          <div key={idx} className={`${row} text-rose-800`}>
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate">{c.name}</span>
                              <span className="shrink-0 rounded border border-rose-100 bg-rose-50 px-1.5 text-[10px] font-semibold text-rose-700">Custom</span>
                            </span>
                            <strong className="font-mono font-semibold tabular-nums">-₹{Number(c.amount || 0).toLocaleString()}</strong>
                          </div>
                        ))}
                        {customDeductions.length === 0 && (
                          <div className={`${row} text-slate-400`}><span>Other custom deductions</span><span className="font-mono">₹0</span></div>
                        )}
                        <div className={`${row} font-semibold text-rose-900`}><span>Total deductions</span><span className="font-mono tabular-nums">-₹{totalDeductions.toLocaleString()}</span></div>
                      </div>
                    </div>
                  </div>

                  {/* Custom components */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        <Sparkles size={14} className="text-purple-600" aria-hidden="true" />
                        Custom payroll components
                      </span>
                      <span className="text-[11px] text-slate-500">{customComponents.length} configured</span>
                    </div>

                    {customComponents.length > 0 ? (
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {customComponents.map((c, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-xs">
                            <div className="min-w-0">
                              <strong className="block truncate font-semibold text-[#0F172A]">{c.name}</strong>
                              <span className={`text-[10.5px] font-semibold ${c.type === 'deduction' ? 'text-rose-600' : 'text-[#246BDE]'}`}>
                                {c.type === 'deduction' ? 'Deduction (-)' : 'Allowance (+)'}
                              </span>
                            </div>
                            <span className="font-mono text-[13px] font-semibold tabular-nums text-[#0F172A]">₹{Number(c.amount || 0).toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500">
                        Standard components only — no custom allowances or deductions configured for this employee.
                      </p>
                    )}
                  </div>
                </div>

                {/* Footer */}
                <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <button type="button" onClick={closeView} className={GHOST_BTN}>
                    Close
                  </button>
                  {p ? (
                    <button type="button" onClick={() => downloadPayslipPDF(emp)} className={SUCCESS_BTN}>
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
