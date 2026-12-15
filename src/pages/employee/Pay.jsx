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
  Table, THead, TH, TR, TD, FIELD, Meter, CountUp, cn, notify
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
          <TH numeric>Amount</TH>
        </tr>
      </THead>
      <tbody>
        {rows.map((r) => (
          <TR key={r.key}>
            <TD>{r.label}</TD>
            <TD numeric className={cn('font-medium', negative ? 'text-danger-700' : 'text-ink')}>{r.value}</TD>
          </TR>
        ))}
        <tr className="bg-subtle">
          <td className="border-b border-line px-4 py-3 pl-5 text-sm font-semibold text-ink">{totalLabel}</td>
          <td className={cn('border-b border-line px-4 py-3 pr-5 text-right font-serif text-base tabular-nums', negative ? 'text-danger-700' : 'text-ink')}>{totalValue}</td>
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
          <dt className="shrink-0 text-ink-3">{r.label}</dt>
          <dd className="min-w-0 break-anywhere font-medium tabular-nums text-ink">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PaySkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Skeleton className="h-56 rounded-card lg:col-span-6" />
        <Skeleton className="h-56 rounded-card lg:col-span-3" />
        <Skeleton className="h-56 rounded-card lg:col-span-3" />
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

  const [downloading, setDownloading] = useState(false);
  const downloadPDF = async () => {
    if (!payslip || downloading) return;
    setDownloading(true);
    try {
      await generateOfficialPayslipPDF({
        employee: profile,
        payslip,
        monthYear: selectedMonth
      });
    } catch (err) {
      console.error('Payslip PDF download failed:', err);
      notify('error', 'Download failed', err?.message || 'Could not download the payslip. Please try again.');
    } finally {
      setDownloading(false);
    }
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
              className={cn(FIELD.input, 'h-11 w-full cursor-pointer font-medium sm:h-10 sm:w-auto')}
            />
            {payslip && (
              <Button icon={Download} onClick={downloadPDF} loading={downloading} className="h-11 w-full sm:h-10 sm:w-auto">
                {downloading ? 'Preparing PDF…' : 'Download PDF'}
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

          {/* Latest payslip feature card + stat cards */}
          <section className="shm-stagger grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-12" aria-label="Pay summary">
            <section className="shm-hover relative flex flex-col overflow-hidden rounded-card bg-[linear-gradient(160deg,#1A72CC_0%,#0C62B4_50%,#0A4E92_100%)] p-6 text-white shadow-[0_18px_36px_-18px_rgba(12,98,180,0.75)] max-sm:p-5 sm:col-span-2 lg:col-span-6" aria-labelledby="pay-net">
              <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.18),rgba(255,255,255,0))]" aria-hidden="true" />
              <div className="relative flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 id="pay-net" className="text-base font-medium tracking-[-0.01em] text-white">Net take-home</h2>
                  <p className="mt-0.5 truncate text-[13px] text-white/60">{formatMonthLabel(selectedMonth)} · deposited to registered bank</p>
                </div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white" aria-hidden="true"><Banknote size={17} /></span>
              </div>
              <p className="relative mt-6 font-serif text-[40px] leading-none tabular-nums sm:text-[44px]">
                <CountUp value={Number(payslip.net_salary) || 0} duration={1000} format={inr} />
              </p>
              {payslip.status && (
                <p className="relative mt-3 flex items-center gap-2 text-[13px] text-white/80">
                  <span className="h-1.5 w-1.5 rounded-full bg-white/80" aria-hidden="true" />
                  {payslip.status}
                </p>
              )}
              <dl className="relative mt-auto grid grid-cols-2 gap-3 border-t border-white/15 pt-4 text-sm">
                <div className="pt-2"><dt className="text-white/60">Gross</dt><dd className="mt-0.5 font-medium tabular-nums">{inr(payslip.gross_salary)}</dd></div>
                <div className="pt-2"><dt className="text-white/60">Deductions</dt><dd className="mt-0.5 font-medium tabular-nums">- {inr(payslip.total_deductions)}</dd></div>
              </dl>
            </section>
            <StatCard className="lg:col-span-3" label="Gross earnings" value={inr(payslip.gross_salary)} icon={ArrowUpRight} tone="brand" hint="Basic + HRA + allowances" />
            <StatCard className="lg:col-span-3" label="Total deductions" value={`- ${inr(payslip.total_deductions)}`} icon={ArrowDownRight} tone="danger" hint="Provident fund & statutory"
              chart={Number(payslip.gross_salary) > 0 ? <Meter value={Number(payslip.total_deductions) || 0} max={Number(payslip.gross_salary)} tone="danger" label="Deductions as a share of gross earnings" /> : null} />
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
              <span className="font-serif text-2xl tabular-nums text-success-700">{inr(payslip.net_salary)}</span>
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
