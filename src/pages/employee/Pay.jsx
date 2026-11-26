import React, { useState, useEffect } from 'react';
import { useOutletContext } from 'react-router-dom';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { 
  DollarSign, Download, Calendar, Landmark, 
  Receipt, ArrowUpRight, ArrowDownRight, AlertCircle, FileText, Loader2,
  CheckCircle2, Sparkles
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { generateOfficialPayslipPDF } from '../../utils/payslipPdf';

export default function Pay() {
  const outletCtx = useOutletContext() || {};
  const { user } = useAuth();
  const profile = outletCtx.profile || user || {};
  const { themeConfig } = useTheme();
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

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-5xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-emerald-400/15 via-teal-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <DollarSign size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>Compensation & Earnings</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            My Salary & Monthly Payslips
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Inspect itemized monthly earnings, PF deductions, and generate official PDF statements.
          </p>
        </div>

        <div className="flex items-center gap-3 relative z-10">
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="bg-white border border-slate-200 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-black text-slate-800 outline-none shadow-xs cursor-pointer focus:border-blue-600"
          />

          {payslip && (
            <button
              type="button"
              onClick={downloadPDF}
              className="px-5 py-2.5 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer hover:scale-102 active:scale-98"
              style={{ background: themeConfig.gradient }}
            >
              <Download size={15} />
              <span>Download PDF</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-20 text-center text-slate-400 font-bold vibrant-glass-card">
          <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
          <span>Generating salary telemetry...</span>
        </div>
      ) : !payslip ? (
        <div className="vibrant-glass-card p-12 text-center text-slate-400 font-bold space-y-2">
          <p className="text-base text-slate-700 font-bold">No payslip generated for {selectedMonth}.</p>
          <p className="text-xs text-slate-400">Please contact HR Operations if you believe this billing cycle has closed.</p>
        </div>
      ) : (
        <div className="space-y-8">
          
          {/* 3 Metric Pods */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="vibrant-glass-card p-6 relative overflow-hidden metric-pod-glow">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Gross Earnings</span>
              <p className="text-2xl sm:text-3xl font-black text-slate-950 mt-2 font-mono">
                ₹{payslip.gross_salary?.toLocaleString()}
              </p>
              <span className="text-[11px] font-bold text-slate-400 mt-2 block">
                Basic + HRA + Allowances
              </span>
            </div>

            <div className="vibrant-glass-card p-6 relative overflow-hidden metric-pod-glow">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Deductions</span>
              <p className="text-2xl sm:text-3xl font-black text-rose-600 mt-2 font-mono">
                - ₹{payslip.total_deductions?.toLocaleString()}
              </p>
              <span className="text-[11px] font-bold text-rose-500 mt-2 block">
                Provident Fund & Statutory
              </span>
            </div>

            <div className="vibrant-glass-card p-6 relative overflow-hidden metric-pod-glow border-emerald-300/60 shadow-lg shadow-emerald-500/10">
              <span className="text-xs font-black text-emerald-800 uppercase tracking-wider">Net Take-Home Salary</span>
              <p className="text-2xl sm:text-3xl font-black text-emerald-700 mt-2 font-mono">
                ₹{payslip.net_salary?.toLocaleString()}
              </p>
              <span className="text-[11px] font-bold text-emerald-600 mt-2 block">
                ● Deposited to Registered Bank
              </span>
            </div>
          </div>

          {/* Itemized Table */}
          <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
            <h2 className="text-base font-black text-slate-950 pb-3 border-b border-slate-100">
              Itemized Earnings & Deductions Breakdown
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {/* Earnings */}
              <div className="space-y-3">
                <span className="text-xs font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full inline-block border border-emerald-200">
                  Earnings Components
                </span>
                <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 space-y-2 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600 font-medium">Basic Pay</span>
                    <strong className="text-slate-900 font-mono">₹{payslip.basic_pay?.toLocaleString()}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600 font-medium">House Rent Allowance (HRA)</span>
                    <strong className="text-slate-900 font-mono">₹{payslip.hra?.toLocaleString()}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600 font-medium">Special & Other Allowances</span>
                    <strong className="text-slate-900 font-mono">₹{payslip.other_allowances?.toLocaleString()}</strong>
                  </div>
                  <div className="flex justify-between pt-2 text-sm">
                    <strong className="text-slate-950 font-black">Total Gross</strong>
                    <strong className="text-emerald-700 font-mono font-black">₹{payslip.gross_salary?.toLocaleString()}</strong>
                  </div>
                </div>
              </div>

              {/* Deductions */}
              <div className="space-y-3">
                <span className="text-xs font-black uppercase tracking-wider text-rose-700 bg-rose-50 px-3 py-1 rounded-full inline-block border border-rose-200">
                  Deductions Components
                </span>
                <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 space-y-2 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600 font-medium">Provident Fund (PF)</span>
                    <strong className="text-rose-600 font-mono">₹{payslip.pf?.toLocaleString()}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600 font-medium">Professional Tax & Statutory</span>
                    <strong className="text-rose-600 font-mono">₹0</strong>
                  </div>
                  <div className="flex justify-between pt-5 text-sm">
                    <strong className="text-slate-950 font-black">Total Deductions</strong>
                    <strong className="text-rose-600 font-mono font-black">- ₹{payslip.total_deductions?.toLocaleString()}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

        </div>
      )}

    </div>
  );
}