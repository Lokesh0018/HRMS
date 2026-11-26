import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { 
  DollarSign, Users, Calendar, Plus, Edit2, 
  CheckCircle, Download, FileText, AlertCircle, Loader2, 
  Trash2, Layers, RefreshCw, X, Save, Eye, ArrowUpRight,
  CheckCircle2, Sparkles, Clock
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { generateOfficialPayslipPDF } from '../../utils/payslipPdf';

export default function AdminPayroll() {
  const { user } = useAuth();
  const { themeConfig } = useTheme();

  const isAccountant = user?.role === 'Accountant';
  const isHR = user?.role === 'HR';
  const isAdmin = user?.role === 'Admin';

  const [employees, setEmployees] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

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
    workingDays: 30,
    presentDays: 30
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
  const handleOpenGeneratePayslip = (emp) => {
    setPayslipModal({
      isOpen: true,
      employee: emp,
      workingDays: 30,
      presentDays: 30
    });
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
      const res = await api.post('/payroll/generate-payslip', {
        userId: payslipModal.employee.id,
        monthYear: selectedMonth,
        workingDays: payslipModal.workingDays,
        presentDays: payslipModal.presentDays
      });
      showMsg('success', res.message || `Payslip generated & dispatched for ${payslipModal.employee.full_name}!`);
      setPayslipModal({ ...payslipModal, isOpen: false });
      fetchPayrollData();
    } catch (err) {
      showMsg('error', err.message || 'Failed to generate payslip');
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

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-7xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-emerald-400/15 via-teal-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <DollarSign size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              {isAccountant ? "Corporate Payroll Registry (Read-Only)" : "Compensation Operations"}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            {isAccountant ? "Corporate Payroll & Compensation Registry" : "Payroll & Dynamic Compensation Manager"}
          </h1>
          <p className="text-slate-600 text-sm sm:text-base mt-1 font-medium">
            {isAccountant 
              ? "Read-only access to enterprise salary registry, compensation records, and official payslip generation."
              : "Overall scheduled payouts, customized allowances/deductions, and PDF statement generation."}
          </p>
        </div>

        {/* Month Selector */}
        <div className="flex items-center gap-2 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs relative z-10">
          <Calendar size={18} style={{ color: themeConfig.primary }} className="ml-2" />
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="bg-transparent border-0 font-black text-sm text-slate-900 focus:outline-none cursor-pointer pr-2"
          />
        </div>
      </div>

      {/* OVERALL MONTHLY PAYOUT SUMMARY CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* KPI 1: Scheduled Gross Pay */}
        <div className="vibrant-glass-card p-6 relative overflow-hidden metric-pod-glow">
          <span className="text-xs font-black text-slate-500 uppercase tracking-wider block">Total Scheduled Gross Pay</span>
          <div className="text-2xl sm:text-3xl font-black text-slate-950 mt-2 flex items-center gap-1 font-mono">
            <span>₹{monthlyTotals.totalScheduledGross.toLocaleString()}</span>
            <ArrowUpRight size={20} className="text-sky-500" />
          </div>
          <span className="text-xs text-slate-500 mt-1 block font-medium">Full Month Allocation ({selectedMonth})</span>
        </div>

        {/* KPI 2: Disbursed Net Pay */}
        <div className="vibrant-glass-card p-6 relative overflow-hidden metric-pod-glow border-emerald-300/60 shadow-lg shadow-emerald-500/10">
          <span className="text-xs font-black text-emerald-800 uppercase tracking-wider block">Total Disbursed Net Pay</span>
          <div className="text-2xl sm:text-3xl font-black text-emerald-700 mt-2 flex items-center gap-1 font-mono">
            <span>₹{monthlyTotals.totalDisbursedNet.toLocaleString()}</span>
            <CheckCircle2 size={20} className="text-emerald-500" />
          </div>
          <span className="text-xs text-emerald-600 mt-1 block font-bold">● Total Disbursed for {selectedMonth}</span>
        </div>

        {/* KPI 3: Balance Amount to Disburse */}
        <div className="vibrant-glass-card p-6 relative overflow-hidden metric-pod-glow border-amber-300/60 shadow-lg shadow-amber-500/10">
          <span className="text-xs font-black text-amber-800 uppercase tracking-wider block">Balance Amount to Disburse</span>
          <div className="text-2xl sm:text-3xl font-black text-amber-700 mt-2 flex items-center gap-1 font-mono">
            <span>₹{monthlyTotals.balanceToDisburse.toLocaleString()}</span>
            <Sparkles size={20} className="text-amber-500" />
          </div>
          <span className="text-xs text-amber-600 mt-1 block font-bold">
            ● Remaining Balance ({selectedMonth})
          </span>
        </div>

        {/* KPI 4: Disbursal Progress */}
        <div className="vibrant-glass-card p-6 relative overflow-hidden metric-pod-glow">
          <span className="text-xs font-black text-slate-500 uppercase tracking-wider block">Disbursal Progress</span>
          <div className="text-2xl sm:text-3xl font-black text-slate-950 mt-2 font-mono">
            {monthlyTotals.generatedCount} / {monthlyTotals.totalStaff} Staff
          </div>
          <span className="text-xs text-slate-500 mt-1 block font-medium">
            {monthlyTotals.generatedCount === monthlyTotals.totalStaff && monthlyTotals.totalStaff > 0 ? 'All Payslips Disbursed' : `${monthlyTotals.totalStaff - monthlyTotals.generatedCount} Pending Generation`}
          </span>
        </div>
      </div>

      {message.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${
          message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
        }`}>
          {message.type === 'error' ? <AlertCircle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Employees Table */}
      <div className="vibrant-glass-card overflow-hidden space-y-4 p-6 sm:p-8">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/60 border-b border-slate-200 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                <th className="py-4 px-5 rounded-l-xl">Employee</th>
                <th className="py-4 px-5">Role & Designation</th>
                {isAccountant ? (
                  <th className="py-4 px-5">Payroll Structure</th>
                ) : (
                  <>
                    <th className="py-4 px-5">Basic Pay</th>
                    <th className="py-4 px-5">Gross Salary</th>
                    <th className="py-4 px-5">Custom Fields</th>
                  </>
                )}
                <th className="py-4 px-5">Month Status</th>
                <th className="py-4 px-5 text-right rounded-r-xl">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {loading ? (
                <tr>
                  <td colSpan={isAccountant ? 5 : 7} className="py-16 text-center text-slate-400 font-bold">
                    <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
                    Loading payroll registry...
                  </td>
                </tr>
              ) : employees.length === 0 ? (
                <tr>
                  <td colSpan={isAccountant ? 5 : 7} className="py-16 text-center text-slate-400 font-bold">
                    No eligible payroll employees found.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const s = emp.salary_structure;
                  const custom = Array.isArray(s?.custom_components) ? s.custom_components : [];
                  const p = emp.payslip;

                  return (
                    <tr key={emp.id} className="hover:bg-white/60 transition-colors">
                      {/* 1. Employee: Name and ID */}
                      <td className="py-4 px-5 font-black text-slate-950">
                        <strong className="block text-slate-950 font-black">{emp.full_name}</strong>
                        <span className="block text-[11px] text-slate-400 font-mono font-normal">{emp.employee_id || emp.email}</span>
                      </td>

                      {/* 2. Role & Designation */}
                      <td className="py-4 px-5 text-slate-700">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          emp.role === 'Admin' ? 'bg-rose-100 text-rose-800 border border-rose-200' :
                          emp.role === 'HR' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                          emp.role === 'Accountant' ? 'bg-purple-100 text-purple-800 border border-purple-200' :
                          emp.role === 'Staff' ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                          'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        }`}>
                          {emp.role}
                        </span>
                        <p className="text-[11px] font-bold text-slate-600 mt-1">{emp.designation || 'Specialist'}</p>
                      </td>

                      {/* 3. Payroll Structure column */}
                      {isAccountant ? (
                        <td className="py-4 px-5">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-black text-slate-950 text-xs">
                                ₹{s ? Number(s.gross_salary || 0).toLocaleString() : '--'}
                              </span>
                              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Gross</span>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-[11px] text-slate-500 font-semibold">
                                ₹{s ? Number(s.basic_pay || 0).toLocaleString() : '--'} Basic
                              </span>
                              {custom.length > 0 && (
                                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-purple-100 text-purple-800 border border-purple-200">
                                  {custom.length} Custom Component{custom.length > 1 ? 's' : ''}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setViewModal({ isOpen: true, employee: emp })}
                              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer transition-colors pt-0.5"
                            >
                              <Eye size={12} />
                              <span>View Structure Details</span>
                            </button>
                          </div>
                        </td>
                      ) : (
                        <>
                          <td className="py-4 px-5 font-mono font-bold text-slate-800">
                            ₹{s ? Number(s.basic_pay).toLocaleString() : '--'}
                          </td>

                          <td className="py-4 px-5 font-mono font-black text-slate-950">
                            ₹{s ? Number(s.gross_salary).toLocaleString() : '--'}
                          </td>

                          <td className="py-4 px-5">
                            {custom.length > 0 ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-800 border border-purple-200">
                                {custom.length} Custom Fields
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">Standard</span>
                            )}
                          </td>
                        </>
                      )}

                      {/* 4. Month Status */}
                      <td className="py-4 px-5">
                        {p ? (
                          <div className="space-y-0.5">
                            <span className="px-3 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1 w-max shadow-2xs">
                              <CheckCircle2 size={12} />
                              <span>Generated</span>
                            </span>
                            <span className="block text-[10px] font-mono font-bold text-emerald-700">
                              ₹{Number(p.net_salary).toLocaleString()} Net
                            </span>
                          </div>
                        ) : (
                          <span className="px-3 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 w-max inline-flex items-center gap-1">
                            <Clock size={11} />
                            <span>Not Generated</span>
                          </span>
                        )}
                      </td>

                      {/* 5. Actions */}
                      <td className="py-4 px-5 text-right space-x-2">
                        {isAccountant ? (
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setViewModal({ isOpen: true, employee: emp })}
                              className="px-3 py-1.5 rounded-xl text-slate-700 hover:bg-slate-100 border border-slate-200 text-[11px] font-bold transition-all shadow-2xs cursor-pointer inline-flex items-center gap-1.5"
                              title="View Full Payroll Structure & Components"
                            >
                              <Eye size={13} />
                              <span>View Structure</span>
                            </button>

                            {p ? (
                              <button
                                type="button"
                                onClick={() => downloadPayslipPDF(emp)}
                                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] shadow-sm transition-all cursor-pointer inline-flex items-center gap-1.5 hover:scale-102"
                                title="Generate & Download Official PDF Payslip"
                              >
                                <Download size={13} />
                                <span>Generate Payslip</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled
                                className="px-3.5 py-1.5 rounded-xl bg-slate-100 text-slate-400 font-bold text-[11px] border border-slate-200 cursor-not-allowed inline-flex items-center gap-1.5"
                                title="Monthly payslip calculation has not been generated yet."
                              >
                                <Download size={13} />
                                <span>Generate Payslip</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenStructure(emp)}
                              className="p-2 rounded-xl text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors shadow-2xs cursor-pointer"
                              title="Edit Salary Structure & Custom Allowances"
                            >
                              <Edit2 size={14} />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenGeneratePayslip(emp)}
                              className="px-3 py-1.5 rounded-xl text-white font-black text-[11px] shadow-sm transition-all cursor-pointer hover:scale-102"
                              style={{ background: themeConfig.gradient }}
                              title="Generate Monthly Statement"
                            >
                              {p ? 'Regenerate' : 'Generate'}
                            </button>

                            {p && (
                              <button
                                type="button"
                                onClick={() => downloadPayslipPDF(emp)}
                                className="p-2 rounded-xl text-emerald-700 hover:bg-emerald-50 border border-emerald-200 transition-colors shadow-2xs cursor-pointer"
                                title="Download PDF"
                              >
                                <Download size={14} />
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SALARY STRUCTURE MODAL */}
      {structModal.isOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-2xl bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto space-y-6 my-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full shadow-2xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
                  Salary Structure & Components
                </span>
                <h3 className="text-lg font-black text-slate-950 mt-1">{structModal.employee?.full_name}</h3>
              </div>
              <button onClick={() => setStructModal({ ...structModal, isOpen: false })} className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveStructure} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Basic Pay (INR) *</label>
                  <input
                    type="number"
                    required
                    value={structModal.basicPay}
                    onChange={(e) => setStructModal({ ...structModal, basicPay: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">House Rent Allowance - HRA (INR)</label>
                  <input
                    type="number"
                    value={structModal.hra}
                    onChange={(e) => setStructModal({ ...structModal, hra: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Provident Fund - PF Deduction (INR)</label>
                  <input
                    type="number"
                    value={structModal.pf}
                    onChange={(e) => setStructModal({ ...structModal, pf: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Special / Other Allowances (INR)</label>
                  <input
                    type="number"
                    value={structModal.otherAllowances}
                    onChange={(e) => setStructModal({ ...structModal, otherAllowances: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white"
                  />
                </div>
              </div>

              {/* Custom Allowances & Deductions */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-900">Custom Salary Components</span>
                  <button
                    type="button"
                    onClick={handleAddCustomComponent}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus size={13} />
                    <span>Add Custom Field</span>
                  </button>
                </div>

                {structModal.customComponents.map((c) => (
                  <div key={c.id} className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col sm:flex-row items-center gap-2">
                    <input
                      type="text"
                      placeholder="Component Name (e.g. Travel Allowance)"
                      value={c.name}
                      onChange={(e) => handleUpdateCustomComponent(c.id, 'name', e.target.value)}
                      className="flex-1 p-2 bg-white border border-slate-200 rounded-xl font-semibold outline-none"
                    />
                    <select
                      value={c.type}
                      onChange={(e) => handleUpdateCustomComponent(c.id, 'type', e.target.value)}
                      className="p-2 bg-white border border-slate-200 rounded-xl font-bold outline-none cursor-pointer"
                    >
                      <option value="allowance">Allowance (+)</option>
                      <option value="deduction">Deduction (-)</option>
                    </select>
                    <input
                      type="number"
                      placeholder="Amount"
                      value={c.amount}
                      onChange={(e) => handleUpdateCustomComponent(c.id, 'amount', e.target.value)}
                      className="w-28 p-2 bg-white border border-slate-200 rounded-xl font-bold font-mono outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomComponent(c.id)}
                      className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Total Gross Preview */}
              <div className="p-4 bg-sky-50 rounded-2xl border border-sky-200 flex items-center justify-between text-sm">
                <span className="font-bold text-sky-900">Computed Gross Salary:</span>
                <strong className="text-slate-950 font-black font-mono text-base">₹{computeGross().toLocaleString()}</strong>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStructModal({ ...structModal, isOpen: false })}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-6 py-2.5 rounded-2xl text-white font-black shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-all hover:scale-102"
                  style={{ background: themeConfig.gradient }}
                >
                  {actionLoading ? <Loader2 size={16} className="animate-spin" /> : <Save size={15} />}
                  <span>Save Structure</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* GENERATE PAYSLIP MODAL */}
      {payslipModal.isOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-6 my-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full shadow-2xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
                  Disburse Payslip
                </span>
                <h3 className="text-lg font-black text-slate-950 mt-1">{payslipModal.employee?.full_name}</h3>
                <span className="text-xs text-slate-400 font-medium">{selectedMonth} Statement</span>
              </div>
              <button onClick={() => setPayslipModal({ ...payslipModal, isOpen: false })} className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleGeneratePayslip} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Total Working Days</label>
                  <input
                    type="number"
                    required
                    value={payslipModal.workingDays}
                    onChange={(e) => setPayslipModal({ ...payslipModal, workingDays: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Present / Attended Days</label>
                  <input
                    type="number"
                    required
                    value={payslipModal.presentDays}
                    onChange={(e) => setPayslipModal({ ...payslipModal, presentDays: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900"
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Generating this statement will calculate net compensation, save the PDF record, and dispatch a payslip notification email to <strong>{payslipModal.employee?.email}</strong>.
              </p>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPayslipModal({ ...payslipModal, isOpen: false })}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-6 py-2.5 rounded-2xl text-white font-black shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-all hover:scale-102"
                  style={{ background: themeConfig.gradient }}
                >
                  {actionLoading ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  <span>Generate & Send Statement</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* READ-ONLY VIEW PAYROLL STRUCTURE & COMPENSATION MODAL (Accountant & All Roles) */}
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

          return (
            <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
              <div className="w-full max-w-3xl bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto space-y-6 my-auto">
                
                {/* Modal Header */}
                <div className="flex items-start justify-between pb-4 border-b border-slate-100">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-slate-900 text-cyan-300 shadow-2xs">
                        Payroll Structure & Compensation
                      </span>
                      <span className="text-[10px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                        Strictly Read-Only
                      </span>
                    </div>
                    <h3 className="text-xl font-black text-slate-950 mt-1">{emp.full_name}</h3>
                    <div className="flex items-center gap-2 text-xs text-slate-500 font-mono font-bold flex-wrap">
                      <span>{emp.employee_id || emp.email}</span>
                      <span>•</span>
                      <span className="text-blue-700 font-black">{emp.role}</span>
                      <span>•</span>
                      <span className="text-slate-700">{emp.designation || 'Specialist'}</span>
                      <span>•</span>
                      <span className="text-slate-500">Billing Cycle: {selectedMonth}</span>
                    </div>
                  </div>
                  <button onClick={() => setViewModal({ isOpen: false, employee: null })} className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer">
                    <X size={18} />
                  </button>
                </div>

                {/* Status Callout Banner */}
                {p ? (
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between gap-3 text-xs text-emerald-950 font-bold shadow-2xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                      <span>Monthly Statement Generated for {selectedMonth}</span>
                    </div>
                    <div className="font-mono text-[11px] text-emerald-800">
                      Attendance: {p.present_days || 30} Days Present / {p.working_days || 30} Working Days
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-between gap-3 text-xs text-amber-950 font-bold shadow-2xs">
                    <div className="flex items-center gap-2">
                      <Clock size={16} className="text-amber-600 shrink-0" />
                      <span>Monthly Statement Not Yet Generated for {selectedMonth}</span>
                    </div>
                    <span className="text-[11px] text-amber-800 font-medium">Displaying Baseline Salary Structure</span>
                  </div>
                )}

                {/* 4 Summary KPI Metric Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 block uppercase tracking-wider">Gross Salary</span>
                    <strong className="text-base font-black text-slate-900 font-mono mt-0.5 block">₹{totalGross.toLocaleString()}</strong>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 block uppercase tracking-wider">Basic Pay</span>
                    <strong className="text-base font-black text-slate-900 font-mono mt-0.5 block">₹{basicPay.toLocaleString()}</strong>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-950">
                    <span className="text-[10px] font-bold text-rose-700 block uppercase tracking-wider">Total Deductions</span>
                    <strong className="text-base font-black text-rose-800 font-mono mt-0.5 block">-₹{totalDeductions.toLocaleString()}</strong>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950">
                    <span className="text-[10px] font-bold text-emerald-700 block uppercase tracking-wider">Net Payable</span>
                    <strong className="text-base font-black text-emerald-800 font-mono mt-0.5 block">₹{netSalary.toLocaleString()}</strong>
                  </div>
                </div>

                {/* 2-Column Grouped Breakdown: Earnings vs Deductions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  
                  {/* Column 1: Earnings & Allowances */}
                  <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                      <span className="font-black text-slate-900 uppercase tracking-wider text-[11px]">1. Earnings & Allowances</span>
                      <span className="font-mono font-bold text-slate-500 text-[11px]">₹{totalGross.toLocaleString()}</span>
                    </div>

                    <div className="space-y-2 font-mono divide-y divide-slate-100">
                      <div className="flex justify-between items-center pt-1 text-slate-700">
                        <span>Basic Pay / Salary:</span>
                        <strong className="text-slate-900">₹{basicPay.toLocaleString()}</strong>
                      </div>

                      <div className="flex justify-between items-center pt-1.5 text-slate-700">
                        <span>House Rent Allowance (HRA):</span>
                        <strong className="text-slate-900">₹{hra.toLocaleString()}</strong>
                      </div>

                      <div className="flex justify-between items-center pt-1.5 text-slate-700">
                        <span>Other Standard Allowances:</span>
                        <strong className="text-slate-900">₹{otherAllowances.toLocaleString()}</strong>
                      </div>

                      {customAllowances.map((c, idx) => (
                        <div key={idx} className="flex justify-between items-center pt-1.5 text-blue-900">
                          <span className="flex items-center gap-1">
                            <span>{c.name}:</span>
                            <span className="text-[9px] px-1.5 py-0.2 bg-blue-100 text-blue-800 rounded-md font-sans font-bold">Custom</span>
                          </span>
                          <strong className="text-blue-900">₹{Number(c.amount || 0).toLocaleString()}</strong>
                        </div>
                      ))}

                      <div className="flex justify-between items-center pt-2 font-black text-slate-950 border-t border-slate-200 font-mono">
                        <span>Total Scheduled Gross:</span>
                        <span>₹{totalGross.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>

                  {/* Column 2: Deductions & Recoveries */}
                  <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                      <span className="font-black text-rose-900 uppercase tracking-wider text-[11px]">2. Deductions & Recoveries</span>
                      <span className="font-mono font-bold text-rose-700 text-[11px]">-₹{totalDeductions.toLocaleString()}</span>
                    </div>

                    <div className="space-y-2 font-mono divide-y divide-slate-100">
                      <div className="flex justify-between items-center pt-1 text-rose-800">
                        <span>Provident Fund (PF):</span>
                        <strong>-₹{pf.toLocaleString()}</strong>
                      </div>

                      {p && Number(p.working_days) > Number(p.present_days) && (
                        <div className="flex justify-between items-center pt-1.5 text-rose-800">
                          <span>Attendance Adjustment / LOP:</span>
                          <span className="text-[10px] text-slate-500 font-sans">
                            ({p.present_days}/{p.working_days} Days)
                          </span>
                        </div>
                      )}

                      {customDeductions.map((c, idx) => (
                        <div key={idx} className="flex justify-between items-center pt-1.5 text-rose-800">
                          <span className="flex items-center gap-1">
                            <span>{c.name}:</span>
                            <span className="text-[9px] px-1.5 py-0.2 bg-rose-100 text-rose-800 rounded-md font-sans font-bold">Custom</span>
                          </span>
                          <strong>-₹{Number(c.amount || 0).toLocaleString()}</strong>
                        </div>
                      ))}

                      {customDeductions.length === 0 && (
                        <div className="flex justify-between items-center pt-1.5 text-slate-400">
                          <span>Other Custom Deductions:</span>
                          <span>₹0</span>
                        </div>
                      )}

                      <div className="flex justify-between items-center pt-2 font-black text-rose-950 border-t border-slate-200 font-mono">
                        <span>Total Deductions:</span>
                        <span>-₹{totalDeductions.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 3: Dynamic Custom Payroll Fields */}
                <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-slate-900 uppercase tracking-wider text-xs flex items-center gap-1.5">
                      <Sparkles size={14} className="text-purple-600" />
                      <span>3. Dynamic Custom Payroll Components</span>
                    </span>
                    <span className="text-[11px] font-bold text-slate-400 font-mono">
                      {customComponents.length} Configured
                    </span>
                  </div>

                  {customComponents.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {customComponents.map((c, idx) => (
                        <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                          <div>
                            <strong className="text-slate-900 block font-bold">{c.name}</strong>
                            <span className={`text-[9.5px] font-extrabold uppercase tracking-wider ${
                              c.type === 'deduction' ? 'text-rose-600' : 'text-blue-600'
                            }`}>
                              {c.type === 'deduction' ? 'Deduction (-)' : 'Allowance (+)'}
                            </span>
                          </div>
                          <span className="font-mono font-black text-slate-900 text-sm">
                            ₹{Number(c.amount || 0).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-slate-400 text-xs py-2 italic font-medium">
                      Standard components only — no custom allowances or deductions configured for this employee.
                    </p>
                  )}
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setViewModal({ isOpen: false, employee: null })}
                    className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Close
                  </button>

                  {p ? (
                    <button
                      type="button"
                      onClick={() => downloadPayslipPDF(emp)}
                      className="px-6 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-2 shadow-md cursor-pointer transition-all hover:scale-102"
                    >
                      <Download size={14} />
                      <span>Generate & Download Official Payslip (PDF)</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="px-6 py-2.5 rounded-2xl bg-slate-100 text-slate-400 font-bold text-xs border border-slate-200 cursor-not-allowed flex items-center gap-2"
                      title="Monthly payslip calculation has not been generated yet."
                    >
                      <Download size={14} />
                      <span>Generate Payslip (Pending Disbursal)</span>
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