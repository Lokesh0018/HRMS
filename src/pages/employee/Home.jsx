import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, Navigate, useOutletContext } from 'react-router-dom';
import {
  ArrowRight, LogIn, LogOut, CheckCircle2, CalendarOff, Clock, CalendarDays,
  Sun, Sunrise, Sunset, Moon, Wallet
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { useTodayHoliday } from '../../hooks/useTodayHoliday';
import { formatISTTime12h, formatISTDate } from '../../utils/timezone';
import {
  Card, Badge, EmptyState, ErrorState, Skeleton, SkeletonRows, cn,
  RingPanel, CountUp, CHART
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Helpers (presentation only)                                         */
/* ------------------------------------------------------------------ */

const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

const formatMonthLabel = (m) => {
  if (!m) return '';
  const [y, mo] = String(m).slice(0, 7).split('-').map(Number);
  if (!y || !mo) return String(m);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

const inr = (v) => `₹${(Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

// Worked time as "Xh Ym": live while checked in, fixed once checked out (same rule as the attendance page)
function workedMinutes(att, now) {
  if (!att) return 0;
  const inT = att.check_in_time ? new Date(att.check_in_time).getTime() : NaN;
  if (!Number.isNaN(inT)) {
    const endT = att.check_out_time ? new Date(att.check_out_time).getTime() : now.getTime();
    return Math.max(0, Math.floor((endT - inT) / 60000));
  }
  if (att.working_hours) return Math.round(Number(att.working_hours) * 60) || 0;
  return 0;
}
const fmtMinutes = (mins) => `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;

const LEAVE_TONE = { Pending: 'warning', Approved: 'success', Rejected: 'danger', Cancelled: 'neutral' };
const PAY_TONE = { paid: 'success', finalized: 'brand', generated: 'warning' };

/** Card title row: title + muted caption, optional round arrow link. */
function CardTop({ id, title, caption, to, linkLabel, dark = false }) {
  return (
    <div className="relative flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id={id} className={cn('text-base font-medium tracking-[-0.01em]', dark ? 'text-white' : 'text-ink')}>{title}</h2>
        {caption && <p className={cn('mt-0.5 truncate text-[13px]', dark ? 'text-white/60' : 'text-ink-4')}>{caption}</p>}
      </div>
      {to && (
        <Link to={to} aria-label={linkLabel}
          className={cn('shm-arrow flex h-8 w-8 shrink-0 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
            dark ? 'border-white/20 text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline-white' : 'border-line text-ink-3 hover:border-line-strong hover:text-ink focus-visible:outline-brand-500')}>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

/** Header tools (search, notifications, profile) supplied by the layout; shown in the greeting row on desktop. */
function HeaderTools() {
  const ctx = useOutletContext();
  if (!ctx?.headerTools) return null;
  return <div className="hidden md:block">{ctx.headerTools()}</div>;
}

export default function Home() {
  const { user } = useAuth();
  const { holiday: todayHoliday } = useTodayHoliday();

  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState({});

  const [attendance, setAttendance] = useState(null);
  const [shift, setShift] = useState(null);
  const [balance, setBalance] = useState(null);
  const [requests, setRequests] = useState({ active: [], past: [] });
  const [payslip, setPayslip] = useState(null);
  const [payMonth, setPayMonth] = useState(null);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  const fetchAttendance = useCallback(async () => {
    try {
      const [attData, shiftRes] = await Promise.all([
        api.get('/attendance/today'),
        api.get('/shifts/my-shift').catch(() => ({ hasShift: false, shift: null }))
      ]);
      setAttendance(attData.attendance || null);
      setShift(shiftRes && shiftRes.hasShift ? shiftRes.shift : null);
      setErrors((e) => ({ ...e, attendance: null }));
    } catch (err) {
      setErrors((e) => ({ ...e, attendance: err.message || 'error' }));
    }
  }, []);

  const fetchLeave = useCallback(async () => {
    const [bal, reqs] = await Promise.allSettled([api.get('/requests/leave/balance'), api.get('/requests/my')]);
    if (bal.status === 'fulfilled') setBalance(bal.value || null);
    if (reqs.status === 'fulfilled') setRequests({ active: reqs.value.active || [], past: reqs.value.past || [] });
    setErrors((e) => ({
      ...e,
      balance: bal.status === 'rejected' ? (bal.reason?.message || 'error') : null,
      requests: reqs.status === 'rejected' ? (reqs.reason?.message || 'error') : null
    }));
  }, []);

  // Latest payslip: this month, else last month
  const fetchPay = useCallback(async () => {
    try {
      const today = new Date();
      const thisMonth = today.toISOString().slice(0, 7);
      const lastMonth = monthKey(new Date(today.getFullYear(), today.getMonth() - 1, 1));
      let data = await api.get(`/payroll/my-payslip?month=${thisMonth}`);
      let month = thisMonth;
      if (!data?.payslip) {
        data = await api.get(`/payroll/my-payslip?month=${lastMonth}`);
        month = lastMonth;
      }
      setPayslip(data?.payslip || null);
      setPayMonth(data?.payslip ? month : null);
      setErrors((e) => ({ ...e, pay: null }));
    } catch (err) {
      setErrors((e) => ({ ...e, pay: err.message || 'error' }));
    }
  }, []);

  const fetchAll = useCallback(async () => {
    await Promise.allSettled([fetchAttendance(), fetchLeave(), fetchPay()]);
    setNow(new Date());
    setLoading(false);
  }, [fetchAttendance, fetchLeave, fetchPay]);

  useEffect(() => {
    if (user && user.role !== 'Admin') fetchAll();
  }, [fetchAll, user]);

  // Realtime: the same events the attendance, leave and pay pages listen to
  useRealtimeEvent('attendance:punch-in', fetchAttendance);
  useRealtimeEvent('attendance:punch-out', fetchAttendance);
  useRealtimeEvent('shift:assigned', fetchAttendance);
  useRealtimeEvent('shift:updated', fetchAttendance);
  useRealtimeEvent('shift:unassigned', fetchAttendance);
  useRealtimeEvent('leave-request:approved', fetchLeave);
  useRealtimeEvent('leave-request:rejected', fetchLeave);
  useRealtimeEvent('leave-request:updated', fetchLeave);
  useRealtimeEvent('leave:balance-updated', fetchLeave);
  useRealtimeEvent('payslip:created', (data) => { if (!data?.userId || data.userId === user?.id) fetchPay(); });
  useRealtimeEvent('payslip:updated', (data) => { if (!data?.userId || data.userId === user?.id) fetchPay(); });

  const recentRequests = useMemo(
    () => [...requests.active, ...requests.past]
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
      .slice(0, 4),
    [requests]
  );

  // Role gate (after hooks so hook order stays stable)
  if (user?.role === 'Admin') {
    return <Navigate to="/admin/overview" replace />;
  }

  /* ---------- Presentation-only derivations ---------- */
  const firstName = (user?.full_name || '').split(' ')[0] || 'there';
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const DaytimeIcon = hour < 17 && hour >= 6 ? (hour < 12 ? Sunrise : Sun) : hour < 20 && hour >= 17 ? Sunset : Moon;
  const todayLabel = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });

  const isCheckedIn = !!attendance?.check_in_time;
  const isCheckedOut = !!attendance?.check_out_time;
  const worked = fmtMinutes(workedMinutes(attendance, now));
  const attState = isCheckedOut
    ? { title: 'Attendance complete', line: `In at ${formatISTTime12h(attendance.check_in_time)} · out at ${formatISTTime12h(attendance.check_out_time)}`, icon: CheckCircle2 }
    : isCheckedIn
      ? { title: `Punched in at ${formatISTTime12h(attendance.check_in_time)}`, line: 'Remember to punch out when you finish', icon: LogIn }
      : todayHoliday
        ? { title: 'No punch-in today', line: todayHoliday.isSunday ? 'Sunday is a weekly off.' : `${todayHoliday.name} is a company holiday.`, icon: CalendarOff }
        : { title: 'Not punched in yet', line: 'Punch in with a face check from the attendance page', icon: LogOut };
  const StateIcon = attState.icon;

  const summary = balance?.summary || null;
  const available = Number(summary?.available ?? 0);
  const used = Number(summary?.paidUsed ?? 0);
  const leaveSegments = [
    { key: 'available', label: 'Available', value: available, color: CHART.blue },
    { key: 'used', label: 'Paid leave used', value: used, color: CHART.light }
  ];
  const leaveExtra = [
    ...(summary?.carriedForward != null ? [{ key: 'cf', label: 'Carried forward', value: summary.carriedForward }] : []),
    ...(summary?.unpaidDays ? [{ key: 'unpaid', label: 'Unpaid days', value: summary.unpaidDays }] : [])
  ];

  return (
    <div className="flex flex-col gap-6 pb-4">

      {/* ================= Greeting row ================= */}
      <section className="shm-rise relative z-20 flex flex-col gap-4 md:flex-row md:items-start md:justify-between" aria-labelledby="home-title">
        <div className="min-w-0">
          <h1 id="home-title" className="font-serif text-[30px] font-medium leading-tight text-ink sm:text-[36px]">{greeting}, {firstName}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface text-warning-600 shadow-[0_1px_2px_rgba(7,31,68,0.06)]" aria-hidden="true"><DaytimeIcon size={14} /></span>
            {todayLabel}
            {todayHoliday && <span className="text-warning-700">· {todayHoliday.isSunday ? 'Weekly off' : (todayHoliday.name || 'Holiday')}</span>}
          </p>
        </div>
        <HeaderTools />
      </section>

      <section className="shm-stagger grid grid-cols-1 gap-6 lg:grid-cols-12">

        {/* ---------- Feature card: today's attendance ---------- */}
        <section className="shm-sheen shm-hover relative flex min-h-[300px] flex-col overflow-hidden rounded-card bg-[linear-gradient(165deg,#0B2C5E_0%,#071F44_55%,#04132C_100%)] p-6 text-white shadow-[0_18px_36px_-18px_rgba(7,31,68,0.75)] max-sm:p-5 lg:col-span-7" aria-labelledby="home-att">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_55%_at_100%_0%,rgba(15,119,210,0.45),rgba(15,119,210,0)_65%),radial-gradient(80%_45%_at_0%_100%,rgba(12,98,180,0.35),rgba(12,98,180,0)_70%)]" aria-hidden="true" />
          <svg className="pointer-events-none absolute -right-10 top-24 h-40 w-[130%] opacity-50" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="home-swoosh" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor="#0F77D2" stopOpacity="0" />
                <stop offset="60%" stopColor="#0F77D2" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#4F9BE6" stopOpacity="0.9" />
              </linearGradient>
            </defs>
            <path d="M0 110 C120 40 260 20 400 30" fill="none" stroke="url(#home-swoosh)" strokeWidth="6" strokeLinecap="round" />
          </svg>

          <CardTop dark id="home-att" to="/dashboard" linkLabel="Open my attendance dashboard" title="Today’s attendance" caption={shift ? `${shift.name} · ${formatISTTime12h(shift.start_time)} – ${formatISTTime12h(shift.end_time)}` : 'No shift assigned'} />

          {loading ? (
            <div className="relative mt-6 space-y-3" aria-hidden="true">
              <div className="h-10 w-40 animate-pulse rounded-lg bg-white/10" />
              <div className="h-4 w-56 animate-pulse rounded bg-white/10" />
            </div>
          ) : errors.attendance ? (
            <div className="relative mt-6 rounded-xl bg-white/10 p-4" role="alert">
              <p className="text-sm font-medium">Couldn’t load today’s attendance</p>
              <button type="button" onClick={fetchAttendance} className="mt-2 inline-flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-white underline underline-offset-4 hover:text-white/80">Try again</button>
            </div>
          ) : (
            <div className="relative mt-6 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm text-white/70">
                  <StateIcon size={15} aria-hidden="true" />
                  {attState.title}
                </p>
                <p className="mt-2 font-serif text-[44px] leading-none tabular-nums">{worked}</p>
                <p className="mt-2 text-sm text-white/70">{isCheckedIn ? (isCheckedOut ? 'Worked today' : 'Worked so far') : attState.line}</p>
              </div>
              {isCheckedIn && (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
                  <dt className="text-white/60">In</dt>
                  <dd className="text-right font-medium tabular-nums">{formatISTTime12h(attendance.check_in_time)}</dd>
                  <dt className="text-white/60">Out</dt>
                  <dd className="text-right font-medium tabular-nums">{isCheckedOut ? formatISTTime12h(attendance.check_out_time) : '—'}</dd>
                  {attendance.status && <><dt className="text-white/60">Status</dt><dd className="text-right font-medium">{attendance.status}</dd></>}
                </dl>
              )}
            </div>
          )}

          <div className="relative mt-auto pt-8">
            <Link to="/attendance"
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-control bg-brand-500 px-5 text-base font-semibold text-white shadow-[0_10px_24px_-12px_rgba(15,119,210,0.9)] transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:w-auto sm:justify-start">
              <Clock size={18} aria-hidden="true" />
              Open attendance
              <ArrowRight size={17} className="ml-auto sm:ml-2" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* ---------- Pay card ---------- */}
        <section className="shm-hover relative flex flex-col overflow-hidden rounded-card bg-[linear-gradient(160deg,#1A72CC_0%,#0C62B4_50%,#0A4E92_100%)] p-6 text-white shadow-[0_18px_36px_-18px_rgba(12,98,180,0.75)] max-sm:p-5 lg:col-span-5" aria-labelledby="home-pay">
          <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.18),rgba(255,255,255,0))]" aria-hidden="true" />
          <CardTop dark id="home-pay" title="Latest pay" caption={payMonth ? `${formatMonthLabel(payMonth)} · net take-home` : 'Net take-home'} to="/pay" linkLabel="Open pay and payslips" />
          {loading ? (
            <div className="relative mt-6 space-y-3" aria-hidden="true">
              <div className="h-10 w-36 animate-pulse rounded-lg bg-white/10" />
              <div className="h-4 w-48 animate-pulse rounded bg-white/10" />
            </div>
          ) : errors.pay ? (
            <div className="relative mt-6" role="alert">
              <p className="text-sm text-white/80">Couldn’t load your payslip</p>
              <button type="button" onClick={fetchPay} className="mt-1 inline-flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-white underline underline-offset-4 hover:text-white/80">Try again</button>
            </div>
          ) : payslip ? (
            <>
              <p className="relative mt-5 font-serif text-[40px] leading-none tabular-nums"><CountUp value={Number(payslip.net_salary) || 0} duration={1000} format={inr} /></p>
              <dl className="relative mt-5 grid grid-cols-2 gap-3 border-t border-white/15 pt-4 text-sm">
                <div><dt className="text-white/60">Gross</dt><dd className="mt-0.5 font-medium tabular-nums">{inr(payslip.gross_salary)}</dd></div>
                <div><dt className="text-white/60">Deductions</dt><dd className="mt-0.5 font-medium tabular-nums">- {inr(payslip.total_deductions)}</dd></div>
              </dl>
              {payslip.status && (
                <p className="relative mt-4 flex items-center gap-2 text-[13px] text-white/80">
                  <span className={cn('h-1.5 w-1.5 rounded-full', PAY_TONE[String(payslip.status).toLowerCase()] === 'success' ? 'bg-success-200' : 'bg-white/70')} aria-hidden="true" />
                  {payslip.status}
                </p>
              )}
            </>
          ) : (
            <div className="relative mt-5">
              <Wallet size={22} className="text-white/70" aria-hidden="true" />
              <p className="mt-2 text-sm text-white/80">No payslip for this or last month yet.</p>
            </div>
          )}
          <div className="relative mt-auto pt-6">
            <Link to="/pay" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md text-sm font-semibold text-white hover:text-white/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              View payslips <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* ---------- Leave balance ---------- */}
        <Card as="section" className="shm-hover p-6 max-sm:p-5 lg:col-span-5" aria-labelledby="home-leave">
          <CardTop id="home-leave" title="Leave balance" caption={summary?.month ? `As of ${formatMonthLabel(summary.month)}` : 'Paid leave'} to="/requests" linkLabel="Open leave requests" />
          {errors.balance ? <ErrorState title="Couldn’t load your leave balance" onRetry={fetchLeave} className="py-6" />
            : loading ? <Skeleton className="mt-6 h-44 w-full" />
            : !summary ? <EmptyState compact icon={CalendarDays} title="No leave balance yet" description="Your monthly paid leave grants will appear here." />
            : (
              <RingPanel className="mt-6 sm:flex-row lg:flex-col xl:flex-row" segments={leaveSegments} extraRows={leaveExtra}
                label={`${available} paid leaves available, ${used} used`}
                center={<><span className="font-serif text-[28px] leading-none text-ink"><CountUp value={available} /></span><span className="mt-1 text-[11px] text-ink-3">available</span></>} />
            )}
        </Card>

        {/* ---------- Recent leave requests ---------- */}
        <Card as="section" className="flex flex-col lg:col-span-7" aria-labelledby="home-req">
          <div className="p-6 pb-4 max-sm:px-5 max-sm:pt-5">
            <CardTop id="home-req" title="Recent leave requests" caption={requests.active.length > 0 ? `${requests.active.length} awaiting a decision` : 'Newest first'} to="/requests" linkLabel="Open leave requests" />
          </div>
          {errors.requests ? <ErrorState title="Couldn’t load your requests" onRetry={fetchLeave} className="py-6" />
            : loading ? <SkeletonRows rows={3} className="px-6 pb-6 max-sm:px-5" />
            : recentRequests.length === 0 ? (
              <EmptyState compact icon={CalendarDays} title="No leave requests yet"
                action={<Link to="/requests" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-brand-500 hover:text-brand-600">Apply for leave <ArrowRight size={14} aria-hidden="true" /></Link>} />
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {recentRequests.map((r) => {
                  const from = r.final_from_date || r.requested_from_date;
                  const to = r.final_to_date || r.requested_to_date;
                  return (
                    <li key={r.id}>
                      <Link to="/requests" className="flex min-h-[56px] items-center gap-3 px-6 py-3 max-sm:px-5 transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-ink">
                            {r.leave_type === 'Regular' ? 'Paid leave' : `${r.leave_type || 'Leave'} leave`}
                            {r.leave_days != null && <span className="font-normal text-ink-3"> · {r.leave_days} day{Number(r.leave_days) === 1 ? '' : 's'}</span>}
                          </p>
                          <p className="mt-0.5 truncate text-[13px] text-ink-3">{formatISTDate(from)}{to && to !== from ? ` – ${formatISTDate(to)}` : ''}</p>
                        </div>
                        <Badge tone={LEAVE_TONE[r.status] || 'neutral'} dot>{r.status}</Badge>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
        </Card>
      </section>
    </div>
  );
}
