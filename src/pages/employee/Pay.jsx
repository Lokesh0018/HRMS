import React, { useState, useEffect } from 'react';
import { useOutletContext } from 'react-router-dom';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Wallet, Download, Landmark, Receipt, ArrowUpRight, ArrowDownRight, FileText,
  CalendarDays, Banknote, CalendarCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { generateOfficialPayslipPDF } from '../../utils/payslipPdf';

// ---------- module-level presentation helpers ----------

const CARD_CLS = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const FOCUS_CLS = 'cursor-pointer focus-visible:outline-2 focus-visible:outline-[#246BDE]';

const inr = (v) => `₹${Number(v || 0).toLocaleString()}`;

// Same source rules as the PDF generator (custom_components array, else custom_breakdown JSON/array)
const getCustomItems = (p) => {
  if (!p) return [];
  if (Array.isArray(p.custom_components)) return p.custom_components;
  if (Array.isArray(p.custom_breakdown)) return p.custom_breakdown;
  if (typeof p.custom_breakdown === 'string') {
    try {
      const parsed = JSON.parse(p.custom_breakdown || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

const formatMonthLabel = (m) => {
  if (!m) return '-';
  const [y, mo] = String(m).slice(0, 7).split('-').map(Number);
  if (!y || !mo) return String(m);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

const STATUS_TONES = {
  paid: 'border-emerald-200 bg-emerald-50 text-emerald-700|bg-emerald-500',
  finalized: 'border-blue-200 bg-blue-50 text-[#1A56B7]|bg-[#246BDE]',
  generated: 'border-amber-200 bg-amber-50 text-amber-700|bg-amber-500',
};

function StatusPill({ status }) {
  const [pill, dot] = (STATUS_TONES[String(status).toLowerCase()] || 'border-slate-200 bg-slate-50 text-slate-700|bg-slate-400').split('|');
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${pill}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {status}
    </span>
  );
}

function StatCard({ label, value, icon, tone, valueCls = 'text-[#0F172A]', foot }) {
  return (
    <div className={`${CARD_CLS} p-4 sm:p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className={`mt-1 font-display text-2xl font-bold tabular-nums ${valueCls}`}>{value}</p>
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${tone}`}>
          {React.createElement(icon, { size: 18 })}
        </div>
      </div>
      {foot && <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{foot}</p>}
    </div>
  );
}

function LineRow({ label, value, tone }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13px]">
      <span className="text-slate-600">{label}</span>
      <span className={`font-medium tabular-nums ${tone}`}>{value}</span>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:gap-5">
        {[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-100" />)}
      </div>
      <div className="h-72 animate-pulse rounded-xl bg-slate-100" />
    </div>
  );
}

export default function Pay() {
  const outletCtx = useOutletContext() || {};
  const { user } = useAuth();
  const profile = outletCtx.profile || user || {};
  const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7));
  const [payslip, setPayslip] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchPayslip();
  }, [selectedMonth]);

  // Real-Time WebSocket Listeners for Instant Payslip Updates
  useRealtimeEvent('payslip:created', (data) => {
    if (!data?.userId || data.userId === user?.id) {
      fetchPayslip();
    }
  });

  useRealtimeEvent('payslip:updated', (data) => {
    if (!data?.userId || data.userId === user?.id) {
      fetchPayslip();
    }
  });

  const fetchPayslip = async () => {
    setLoading(true);
    try {
      const data = await api.get(`/payroll/my-payslip?month=${selectedMonth}`);
      setPayslip(data.payslip || null);
    } catch (err) {
      console.error('Error fetching payslip:', err);
    } finally {
      setLoading(false);
    }
  };

  const downloadPDF = () => {
    if (!payslip) return;
    generateOfficialPayslipPDF({
      employee: profile,
      payslip,
      monthYear: selectedMonth
    });
  };

  const customItems = getCustomItems(payslip);
  const customEarnings = customItems.filter((c) => c.type === 'allowance');
  const customDeductions = customItems.filter((c) => c.type !== 'allowance');
  const hasDays = payslip && (payslip.working_days != null || payslip.present_days != null);
  const hasBank = profile.bank_account_no || profile.ifsc_code || profile.bank_branch;

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Wallet size={12} />
              Compensation &amp; earnings
            </span>
            <h1 className="mt-2 font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Earnings &amp; payslips</h1>
            <p className="mt-1 max-w-2xl text-xs text-slate-300 lg:text-sm">
              See itemised monthly earnings and deductions, and download your official PDF payslip.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label htmlFor="pay-month" className="sr-only">Payslip month</label>
            <input
              id="pay-month"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-10 cursor-pointer rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-semibold text-white outline-none [color-scheme:dark] focus:border-white/40 focus:ring-2 focus:ring-white/20"
            />
            {payslip && (
              <button
                type="button"
                onClick={downloadPDF}
                className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] ${FOCUS_CLS}`}
              >
                <Download size={15} />
                Download PDF
              </button>
            )}
          </div>
        </div>
      </div>

      {loading ? (
        <Skeleton />
      ) : !payslip ? (
        <div className={`${CARD_CLS} flex flex-col items-center justify-center px-6 py-14 text-center`}>
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
            <FileText size={18} />
          </div>
          <p className="mt-3 text-sm font-semibold text-[#0F172A]">No payslip generated for {selectedMonth}.</p>
          <p className="mt-1 text-xs text-slate-500">Please contact HR if you believe this pay cycle has closed.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-6">

          {/* Stat cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:gap-5">
            <StatCard label="Gross earnings" value={`₹${payslip.gross_salary?.toLocaleString()}`} icon={ArrowUpRight} tone="border-blue-100 bg-blue-50 text-[#246BDE]" foot="Basic + HRA + allowances" />
            <StatCard label="Total deductions" value={`- ₹${payslip.total_deductions?.toLocaleString()}`} icon={ArrowDownRight} tone="border-rose-100 bg-rose-50 text-rose-600" valueCls="text-rose-600" foot="Provident fund & statutory" />
            <StatCard label="Net take-home" value={`₹${payslip.net_salary?.toLocaleString()}`} icon={Banknote} tone="border-emerald-100 bg-emerald-50 text-emerald-600" valueCls="text-emerald-700" foot="Deposited to registered bank" />
          </div>

          {/* Breakdown */}
          <div className={CARD_CLS}>
            <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <Receipt size={18} className="text-[#246BDE]" />
                <div>
                  <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Earnings &amp; deductions</h2>
                  <p className="text-xs text-slate-500">{formatMonthLabel(selectedMonth)}</p>
                </div>
              </div>
              {payslip.status && <StatusPill status={payslip.status} />}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 md:divide-x md:divide-slate-100">
              {/* Earnings */}
              <div className="flex flex-col">
                <p className="bg-[#F8FAFC] px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">Earnings</p>
                <div className="flex-1 divide-y divide-slate-100">
                  <LineRow label="Basic pay" value={`₹${payslip.basic_pay?.toLocaleString()}`} tone="text-slate-900" />
                  <LineRow label="House rent allowance (HRA)" value={`₹${payslip.hra?.toLocaleString()}`} tone="text-slate-900" />
                  <LineRow label="Special & other allowances" value={`₹${payslip.other_allowances?.toLocaleString()}`} tone="text-slate-900" />
                  {customEarnings.map((c, i) => (
                    <LineRow key={`e-${i}`} label={c.name} value={inr(c.amount)} tone="text-slate-900" />
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-sm">
                  <span className="font-semibold text-[#0F172A]">Total gross</span>
                  <span className="font-display font-bold tabular-nums text-emerald-700">₹{payslip.gross_salary?.toLocaleString()}</span>
                </div>
              </div>

              {/* Deductions */}
              <div className="flex flex-col border-t border-slate-100 md:border-t-0">
                <p className="bg-[#F8FAFC] px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-rose-700">Deductions</p>
                <div className="flex-1 divide-y divide-slate-100">
                  <LineRow label="Provident fund (PF)" value={`₹${payslip.pf?.toLocaleString()}`} tone="text-rose-600" />
                  <LineRow label="Professional tax & statutory" value="₹0" tone="text-rose-600" />
                  {customDeductions.map((c, i) => (
                    <LineRow key={`d-${i}`} label={c.name} value={inr(c.amount)} tone="text-rose-600" />
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-sm">
                  <span className="font-semibold text-[#0F172A]">Total deductions</span>
                  <span className="font-display font-bold tabular-nums text-rose-600">- ₹{payslip.total_deductions?.toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-b-xl border-t border-slate-100 bg-emerald-50/60 px-5 py-3.5">
              <span className="text-sm font-semibold text-emerald-800">Net take-home</span>
              <span className="font-display text-lg font-bold tabular-nums text-emerald-700">₹{payslip.net_salary?.toLocaleString()}</span>
            </div>
          </div>

          {(hasDays || hasBank) && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-5">
              {hasDays && (
                <div className={CARD_CLS}>
                  <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
                    <CalendarCheck size={18} className="text-[#246BDE]" />
                    <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Attendance</h2>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {payslip.working_days != null && <LineRow label="Working days" value={payslip.working_days} tone="text-slate-900" />}
                    {payslip.present_days != null && <LineRow label="Present days" value={payslip.present_days} tone="text-slate-900" />}
                  </div>
                </div>
              )}
              {hasBank && (
                <div className={CARD_CLS}>
                  <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
                    <Landmark size={18} className="text-[#246BDE]" />
                    <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Bank details</h2>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {profile.bank_account_no && <LineRow label="Account" value={`•••• ${String(profile.bank_account_no).slice(-4)}`} tone="text-slate-900" />}
                    {profile.ifsc_code && <LineRow label="IFSC" value={profile.ifsc_code} tone="text-slate-900" />}
                    {profile.bank_branch && <LineRow label="Branch" value={profile.bank_branch} tone="text-slate-900" />}
                  </div>
                </div>
              )}
            </div>
          )}

          <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <CalendarDays size={12} />
            Pay period: {formatMonthLabel(selectedMonth)}
          </p>
        </div>
      )}

    </div>
  );
}
