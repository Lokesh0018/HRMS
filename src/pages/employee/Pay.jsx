import React, { useState, useEffect } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Download, Landmark, Receipt, ArrowUpRight, ArrowDownRight, FileText,
  CalendarDays, Banknote, CalendarCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { generateOfficialPayslipPDF } from '../../utils/payslipPdf';
import {
  PageHeader, Card, CardHeader, StatCard, Button, Badge, EmptyState, Skeleton,
  Table, THead, TH, TR, TD, FIELD, cn
} from '../../components/ui';

// ---------- module-level presentation helpers ----------

// DECIMAL columns arrive as strings ('15000.00'): coerce to Number and format with Indian grouping
const inr = (v) => `₹${(Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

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

const STATUS_TONES = { paid: 'success', finalized: 'brand', generated: 'warning' };

function StatusPill({ status }) {
  return <Badge tone={STATUS_TONES[String(status).toLowerCase()] || 'neutral'} dot>{status}</Badge>;
}

/** Itemised payslip section rendered as a two-column table with a total row. */
function LinesTable({ caption, heading, rows, totalLabel, totalValue, negative = false }) {
  return (
    <Table caption={caption}>
      <THead>
        <tr>
          <TH>{heading}</TH>
          <TH className="text-right">Amount</TH>
        </tr>
      </THead>
      <tbody>
        {rows.map((r) => (
          <TR key={r.key}>
            <TD>{r.label}</TD>
            <TD className={cn('text-right font-medium tabular-nums', negative ? 'text-danger-700' : 'text-ink')}>{r.value}</TD>
          </TR>
        ))}
        <tr className="bg-subtle">
          <td className="border-b border-line px-4 py-3 pl-5 text-sm font-semibold text-ink">{totalLabel}</td>
          <td className={cn('border-b border-line px-4 py-3 pr-5 text-right font-display text-sm font-bold tabular-nums', negative ? 'text-danger-700' : 'text-ink')}>{totalValue}</td>
        </tr>
      </tbody>
    </Table>
  );
}

function DetailRows({ rows }) {
  return (
    <dl className="divide-y divide-line">
      {rows.filter(Boolean).map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
          <dt className="text-ink-3">{r.label}</dt>
          <dd className="font-medium tabular-nums text-ink">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PaySkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-32 rounded-card" />)}
      </div>
      <Skeleton className="h-72 rounded-card" />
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

  const downloadPDF = async () => {
    if (!payslip) return;
    await generateOfficialPayslipPDF({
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
    <div className="flex flex-col gap-6">

      <PageHeader
        eyebrow="Compensation"
        title="Earnings & payslips"
        description="See itemised monthly earnings and deductions, and download your official PDF payslip."
        actions={
          <>
            <label htmlFor="pay-month" className="sr-only">Payslip month</label>
            <input
              id="pay-month"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className={cn(FIELD.input, 'w-auto cursor-pointer font-medium')}
            />
            {payslip && (
              <Button icon={Download} onClick={downloadPDF}>
                Download PDF
              </Button>
            )}
          </>
        }
      />

      {loading ? (
        <PaySkeleton />
      ) : !payslip ? (
        <Card>
          <EmptyState
            icon={FileText}
            title={`No payslip generated for ${selectedMonth}.`}
            description="Please contact HR if you believe this pay cycle has closed."
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-6">

          {/* Stat cards */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-label="Pay summary">
            <StatCard label="Gross earnings" value={inr(payslip.gross_salary)} icon={ArrowUpRight} tone="brand" hint="Basic + HRA + allowances" />
            <StatCard label="Total deductions" value={`- ${inr(payslip.total_deductions)}`} icon={ArrowDownRight} tone="danger" hint="Provident fund & statutory" />
            <StatCard label="Net take-home" value={inr(payslip.net_salary)} icon={Banknote} tone="success" hint="Deposited to registered bank" />
          </section>

          {/* Breakdown */}
          <Card>
            <CardHeader
              icon={Receipt}
              title="Earnings & deductions"
              description={formatMonthLabel(selectedMonth)}
              actions={payslip.status ? <StatusPill status={payslip.status} /> : null}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 md:divide-x md:divide-line">
              <LinesTable
                caption="Earnings"
                heading="Earnings"
                rows={[
                  { key: 'basic', label: 'Basic pay', value: inr(payslip.basic_pay) },
                  { key: 'hra', label: 'House rent allowance (HRA)', value: inr(payslip.hra) },
                  { key: 'other', label: 'Special & other allowances', value: inr(payslip.other_allowances) },
                  ...customEarnings.map((c, i) => ({ key: `e-${i}`, label: c.name, value: inr(c.amount) })),
                ]}
                totalLabel="Total gross"
                totalValue={inr(payslip.gross_salary)}
              />
              <div className="border-t border-line md:border-t-0">
                <LinesTable
                  caption="Deductions"
                  heading="Deductions"
                  negative
                  rows={[
                    { key: 'pf', label: 'Provident fund (PF)', value: inr(payslip.pf) },
                    ...customDeductions.map((c, i) => ({ key: `d-${i}`, label: c.name, value: inr(c.amount) })),
                  ]}
                  totalLabel="Total deductions"
                  totalValue={`- ${inr(payslip.total_deductions)}`}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-b-card bg-subtle px-5 py-4">
              <span className="text-sm font-semibold text-ink">Net take-home</span>
              <span className="font-display text-xl font-bold tabular-nums text-success-700">{inr(payslip.net_salary)}</span>
            </div>
          </Card>

          {(hasDays || hasBank) && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {hasDays && (
                <Card>
                  <CardHeader icon={CalendarCheck} title="Attendance" />
                  <DetailRows
                    rows={[
                      payslip.working_days != null && { label: 'Working days', value: payslip.working_days },
                      payslip.present_days != null && { label: 'Present days', value: payslip.present_days },
                    ]}
                  />
                </Card>
              )}
              {hasBank && (
                <Card>
                  <CardHeader icon={Landmark} title="Bank details" />
                  <DetailRows
                    rows={[
                      profile.bank_account_no && { label: 'Account', value: `•••• ${String(profile.bank_account_no).slice(-4)}` },
                      profile.ifsc_code && { label: 'IFSC', value: profile.ifsc_code },
                      profile.bank_branch && { label: 'Branch', value: profile.bank_branch },
                    ]}
                  />
                </Card>
              )}
            </div>
          )}

          <p className="inline-flex items-center gap-1.5 text-xs text-ink-3">
            <CalendarDays size={12} aria-hidden="true" />
            Pay period: {formatMonthLabel(selectedMonth)}
          </p>
        </div>
      )}

    </div>
  );
}
