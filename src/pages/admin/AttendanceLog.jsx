import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Calendar as CalendarIcon, Clock, Users, UserX, CheckCircle, 
  MapPin, Cpu, Globe, ChevronLeft, ChevronRight, CheckSquare, 
  FileText, AlertCircle, Loader2, Sparkles, UserCheck, CheckCircle2,
  Flag, Award, Info, Search, Filter, User, Camera, ScanFace,
  Maximize2, X, ShieldCheck, Activity, Eye, Radio, ChevronDown,
  XCircle, Check, Briefcase, CalendarDays, Laptop, RotateCcw,
  Pencil
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar, ProtectedImage } from '../../utils/fileClient';
import { IST_TIMEZONE, formatISTTime12h, getIndianTodayStr } from '../../utils/timezone';

function formatToIST12h(timeVal) {
  return formatISTTime12h(timeVal);
}

export default function AttendanceLog() {
  const { user, token } = useAuth();

  const isPrivileged = user?.role === 'Admin' || user?.role === 'HR';

  const [currentMonth, setCurrentMonth] = useState(() => getIndianTodayStr().slice(0, 7)); // YYYY-MM (IST)
  const [selectedDate, setSelectedDate] = useState(() => getIndianTodayStr()); // YYYY-MM-DD (IST)
  const [calendarSummary, setCalendarSummary] = useState({});
  const [holidays, setHolidays] = useState({});
  const [dailyDetails, setDailyDetails] = useState({
    presentEmployees: [],
    absentEmployees: [],
    presentCount: 0,
    absentCount: 0,
    totalActive: 0
  });

  // Selected Employee State for Left Calendar Connection
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null); // null | userId
  const [userCalendarData, setUserCalendarData] = useState(null);
  const [loadingUserCalendar, setLoadingUserCalendar] = useState(false);

  // Today's Punch-In Biometric Showcase State (Admin Only)
  const [todayPunchIns, setTodayPunchIns] = useState([]);
  const [loadingTodayPunchIns, setLoadingTodayPunchIns] = useState(true);
  const [sseConnected, setSseConnected] = useState(false);
  const [previewModal, setPreviewModal] = useState({ isOpen: false, punch: null });
  const [showAllPunches, setShowAllPunches] = useState(false);
  // Correct a check-in from the photo preview (time + status)
  const [adjust, setAdjust] = useState({ time: '', status: 'auto', note: '', saving: false, error: '', saved: '' });
  // Mark/remove a company holiday for the selected date
  const [holidayForm, setHolidayForm] = useState({ open: false, name: '', saving: false, error: '' });

  const [statusTab, setStatusTab] = useState('all'); // 'all' | 'present' | 'absent'
  const [roleFilter, setRoleFilter] = useState('all'); // 'all' | 'Staff' | 'Intern'
  const [searchQuery, setSearchQuery] = useState('');

  const [loadingCalendar, setLoadingCalendar] = useState(true);
  const [loadingDaily, setLoadingDaily] = useState(true);

  // Esc closes the photo preview
  useEffect(() => {
    if (!previewModal.isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setPreviewModal({ isOpen: false, punch: null }); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [previewModal.isOpen]);

  // Real-Time WebSocket Listeners for Attendance & Workforce Synchronization
  useRealtimeEvent('attendance:punch-in', (rawPayload) => {
    if (rawPayload) {
      const punchData = rawPayload.punch || rawPayload;
      const uId = punchData.userId || punchData.user_id;
      if (uId) {
        setTodayPunchIns((prev) => {
          const existingIndex = prev.findIndex(p => p.user_id === uId);
          const punchObj = {
            ...punchData,
            user_id: uId,
            photo_url: punchData.photo_url || punchData.daily_punch_in_photo_url,
            isNew: true
          };
          if (existingIndex >= 0) {
            const updated = [...prev];
            updated[existingIndex] = { ...updated[existingIndex], ...punchObj };
            return updated;
          } else {
            return [punchObj, ...prev];
          }
        });
      }
    }
    // Replace the live entry with the stored record (id + exact check-in time) so it can be edited right away
    fetchTodayPunchIns(true);
    fetchDailyDetails();
    fetchCalendarData();
    if (selectedEmployeeId) {
      fetchUserCalendar(selectedEmployeeId, currentMonth);
    }
  }, [selectedEmployeeId, currentMonth]);

  useRealtimeEvent('attendance:punch-out', () => {
    fetchDailyDetails();
    fetchCalendarData();
    if (selectedEmployeeId) {
      fetchUserCalendar(selectedEmployeeId, currentMonth);
    }
  }, [selectedEmployeeId, currentMonth]);

  useRealtimeEvent('employee:created', () => {
    fetchDailyDetails();
    fetchCalendarData();
  });

  useRealtimeEvent('employee:onboarded', () => {
    fetchDailyDetails();
    fetchCalendarData();
  });

  useRealtimeEvent('employee:updated', () => {
    fetchDailyDetails();
    fetchCalendarData();
    if (selectedEmployeeId) {
      fetchUserCalendar(selectedEmployeeId, currentMonth);
    }
  }, [selectedEmployeeId, currentMonth]);

  // Fetch Calendar Data / Individual Calendar on month change or employee change
  useEffect(() => {
    if (!selectedEmployeeId) {
      fetchCalendarData();
    } else {
      fetchUserCalendar(selectedEmployeeId, currentMonth);
    }
  }, [currentMonth, selectedEmployeeId]);

  // Fetch Daily Details when selectedDate changes
  useEffect(() => {
    if (selectedDate) {
      const dateMonth = selectedDate.slice(0, 7);
      if (dateMonth !== currentMonth) {
        setCurrentMonth(dateMonth);
      }
      fetchDailyDetails();
    }
  }, [selectedDate]);

  // Initial Fetch of Today's Punch-In Photos for Admin & HR
  useEffect(() => {
    if (isPrivileged) {
      fetchTodayPunchIns();
    }
  }, [isPrivileged]);

  // Live SSE Real-Time Stream for Admin & HR Dashboard
  useEffect(() => {
    if (!isPrivileged || !user) return;

    const sseUrl = `/api/attendance/realtime-stream`;
    let eventSource = null;

    try {
      eventSource = new EventSource(sseUrl);

      eventSource.onopen = () => {
        setSseConnected(true);
      };

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'NEW_PUNCH_IN' && data.punch) {
            setTodayPunchIns((prev) => {
              const existingIndex = prev.findIndex(p => p.user_id === data.punch.user_id);
              if (existingIndex >= 0) {
                const updated = [...prev];
                updated[existingIndex] = { ...updated[existingIndex], ...data.punch, isNew: true };
                return updated;
              } else {
                return [{ ...data.punch, isNew: true }, ...prev];
              }
            });

            // Keep daily roster, month overview and individual calendar in sync
            fetchTodayPunchIns(true);
            fetchDailyDetails();
            fetchCalendarData();
            if (selectedEmployeeId) {
              fetchUserCalendar(selectedEmployeeId, currentMonth);
            }
          }
        } catch (e) {
          console.error('SSE event parse error:', e);
        }
      };

      eventSource.onerror = () => {
        setSseConnected(false);
      };
    } catch (err) {
      console.error('SSE initialization error:', err);
    }

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [isPrivileged, token, selectedEmployeeId, currentMonth]);

  const fetchTodayPunchIns = async (silent = false) => {
    if (!silent) setLoadingTodayPunchIns(true);
    try {
      const res = await api.get('/attendance/today-punch-ins');
      setTodayPunchIns(res.punchIns || []);
    } catch (err) {
      console.error('Error fetching today punch-in photos:', err);
    } finally {
      setLoadingTodayPunchIns(false);
    }
  };

  const fetchCalendarData = async () => {
    setLoadingCalendar(true);
    const [year] = currentMonth.split('-');
    try {
      const [summaryRes, holidayRes] = await Promise.all([
        api.get(`/attendance/calendar?month=${currentMonth}`),
        api.get(`/attendance/holidays?year=${year}`)
      ]);

      setCalendarSummary(summaryRes.presenceByDate || {});

      // Map holidays by YYYY-MM-DD
      const hMap = {};
      (holidayRes.holidays || []).forEach(h => {
        hMap[h.date] = h;
      });
      setHolidays(hMap);
    } catch (err) {
      console.error('Error fetching calendar info:', err);
    } finally {
      setLoadingCalendar(false);
    }
  };

  const fetchUserCalendar = async (userId, month) => {
    if (!userId) {
      setUserCalendarData(null);
      return;
    }
    setLoadingUserCalendar(true);
    try {
      const [data, holidayRes] = await Promise.all([
        api.get(`/attendance/user-monthly-calendar?userId=${userId}&month=${month}`),
        api.get(`/attendance/holidays?year=${month.split('-')[0]}`)
      ]);
      setUserCalendarData(data);

      const hMap = {};
      (holidayRes.holidays || []).forEach(h => {
        hMap[h.date] = h;
      });
      setHolidays(hMap);
    } catch (err) {
      console.error('Error fetching employee monthly calendar:', err);
      setUserCalendarData(null);
    } finally {
      setLoadingUserCalendar(false);
    }
  };

  const fetchDailyDetails = async () => {
    setLoadingDaily(true);
    try {
      const data = await api.get(`/attendance/daily-details?date=${selectedDate}`);
      setDailyDetails(data);
    } catch (err) {
      console.error('Error fetching daily attendance:', err);
    } finally {
      setLoadingDaily(false);
    }
  };

  // Generate calendar grid days for currentMonth
  const generateMonthDays = () => {
    const [year, month] = currentMonth.split('-').map(Number);
    const firstDay = new Date(year, month - 1, 1).getDay(); // 0 is Sunday
    const daysInMonth = new Date(year, month, 0).getDate();

    const days = [];
    // Leading blanks
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    // Days
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ day: d, dayNumber: d, dateStr });
    }
    return days;
  };

  const handlePrevMonth = () => {
    const [y, m] = currentMonth.split('-').map(Number);
    let newYear = y;
    let newMonth = m - 1;
    if (newMonth < 1) {
      newYear -= 1;
      newMonth = 12;
    }
    setCurrentMonth(`${newYear}-${String(newMonth).padStart(2, '0')}`);
  };

  const handleNextMonth = () => {
    const [y, m] = currentMonth.split('-').map(Number);
    let newYear = y;
    let newMonth = m + 1;
    if (newMonth > 12) {
      newYear += 1;
      newMonth = 1;
    }
    setCurrentMonth(`${newYear}-${String(newMonth).padStart(2, '0')}`);
  };

  const daysGrid = generateMonthDays();
  const selectedHoliday = holidays[selectedDate];

  // Filtered lists for Present & Absent Staff and Interns in the existing right-side console
  const filteredPresent = useMemo(() => {
    return dailyDetails.presentEmployees.filter(p => {
      if (roleFilter !== 'all' && p.role !== roleFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = p.full_name?.toLowerCase().includes(q);
        const matchId = p.employee_id?.toLowerCase().includes(q);
        const matchEmail = p.email?.toLowerCase().includes(q);
        if (!matchName && !matchId && !matchEmail) return false;
      }
      return true;
    });
  }, [dailyDetails.presentEmployees, roleFilter, searchQuery]);

  const filteredAbsent = useMemo(() => {
    return dailyDetails.absentEmployees.filter(ab => {
      if (roleFilter !== 'all' && ab.role !== roleFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = ab.full_name?.toLowerCase().includes(q);
        const matchId = ab.employee_id?.toLowerCase().includes(q);
        const matchEmail = ab.email?.toLowerCase().includes(q);
        if (!matchName && !matchId && !matchEmail) return false;
      }
      return true;
    });
  }, [dailyDetails.absentEmployees, roleFilter, searchQuery]);

  const totalFilteredCount = (statusTab === 'present' ? filteredPresent.length : statusTab === 'absent' ? filteredAbsent.length : filteredPresent.length + filteredAbsent.length);

  // Selected Employee object derived from right-side console or userCalendarData
  const selectedMember = useMemo(() => {
    if (!selectedEmployeeId) return null;
    const foundPresent = dailyDetails.presentEmployees.find(p => (p.user_id || p.id) === selectedEmployeeId);
    if (foundPresent) return foundPresent;
    const foundAbsent = dailyDetails.absentEmployees.find(ab => ab.id === selectedEmployeeId);
    if (foundAbsent) return foundAbsent;
    return userCalendarData?.user || null;
  }, [selectedEmployeeId, dailyDetails, userCalendarData]);

  // Click handler when Admin/HR clicks any employee card from the right-side console
  const handleSelectEmployee = (empUserId) => {
    if (selectedEmployeeId === empUserId) {
      // Toggle off back to overview if clicked again
      setSelectedEmployeeId(null);
      setUserCalendarData(null);
    } else {
      setSelectedEmployeeId(empUserId);
    }
  };

  // A check-in was corrected (here or in another admin tab)
  useRealtimeEvent('attendance:adjusted', () => {
    fetchTodayPunchIns();
    fetchDailyDetails();
    fetchCalendarData();
    if (selectedEmployeeId) fetchUserCalendar(selectedEmployeeId, currentMonth);
  }, [selectedEmployeeId, currentMonth, selectedDate]);

  // Holidays changed (here or in another admin tab) -> refresh calendars
  useRealtimeEvent('holidays:updated', () => {
    fetchCalendarData();
    fetchDailyDetails();
    if (selectedEmployeeId) fetchUserCalendar(selectedEmployeeId, currentMonth);
  }, [selectedEmployeeId, currentMonth, selectedDate]);

  const refreshAfterHolidayChange = () => {
    fetchCalendarData();
    if (selectedEmployeeId) fetchUserCalendar(selectedEmployeeId, currentMonth);
  };

  const saveHoliday = async (e) => {
    e?.preventDefault();
    const name = holidayForm.name.trim();
    if (name.length < 2) { setHolidayForm((f) => ({ ...f, error: 'Give the holiday a name (at least 2 characters).' })); return; }
    setHolidayForm((f) => ({ ...f, saving: true, error: '' }));
    try {
      await api.post('/attendance/holidays', { date: selectedDate, name });
      setHolidayForm({ open: false, name: '', saving: false, error: '' });
      refreshAfterHolidayChange();
    } catch (err) {
      setHolidayForm((f) => ({ ...f, saving: false, error: err.data?.error || err.message || 'Couldn’t save the holiday.' }));
    }
  };

  const removeHoliday = async () => {
    setHolidayForm((f) => ({ ...f, saving: true, error: '' }));
    try {
      await api.delete(`/attendance/holidays/${selectedDate}`);
      setHolidayForm({ open: false, name: '', saving: false, error: '' });
      refreshAfterHolidayChange();
    } catch (err) {
      setHolidayForm((f) => ({ ...f, saving: false, error: err.data?.error || err.message || 'Couldn’t remove the holiday.' }));
    }
  };

  /* ---------------- View helpers (presentation only) ---------------- */
  const monthLabel = new Date(currentMonth + '-01T00:00:00').toLocaleString('en-IN', { month: 'long', year: 'numeric' });
  const dateLabel = new Date(selectedDate + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  const localToday = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const isSundayDate = (ds) => new Date(ds + 'T00:00:00').getDay() === 0;
  const selectedIsSunday = isSundayDate(selectedDate);
  const selectedIsPast = selectedDate < localToday;
  const isLateRow = (p) => p.status === 'Late' || p.isLate || p.status_detail === 'OutOfTime';
  const dayIsHoliday = Boolean(dailyDetails.isHoliday);
  const lateCount = dayIsHoliday ? 0 : dailyDetails.presentEmployees.filter(isLateRow).length;
  const onTimeCount = Math.max(0, dailyDetails.presentCount - lateCount);
  const attendancePct = dailyDetails.totalActive > 0 ? Math.round((dailyDetails.presentCount / dailyDetails.totalActive) * 100) : 0;
  const maxDayCount = Math.max(1, ...Object.values(calendarSummary).map((v) => (typeof v === 'number' ? v : (v?.present_count || 0))));
  const visiblePunches = showAllPunches ? todayPunchIns : todayPunchIns.slice(0, 8);

  const clearSelection = () => { setSelectedEmployeeId(null); setUserCalendarData(null); };
  const toISTHm = (t) => {
    if (!t) return '';
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB', { timeZone: IST_TIMEZONE || 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
  };
  const openPreview = (rawItem, photoUrl) => {
    // A check-in that arrived live may not carry its attendance id yet: take it (and the stored time) from the day's roster
    let item = rawItem;
    if (!rawItem.attendance_id && !rawItem.id) {
      const rosterRow = dailyDetails.presentEmployees.find((p) => p.user_id === rawItem.user_id && (!rawItem.date || !p.date || String(p.date).slice(0, 10) === String(rawItem.date).slice(0, 10)));
      if (rosterRow) item = { ...rawItem, attendance_id: rosterRow.id, punch_in_time: rosterRow.check_in_time || rawItem.punch_in_time, check_in_time: rosterRow.check_in_time || rawItem.check_in_time, status_override: rosterRow.status_override };
    }
    const punchTime = item.punch_in_time || item.check_in_time || item.daily_photo_timestamp || null;
    setPreviewModal({ isOpen: true, punch: { ...item, ...(photoUrl ? { photo_url: photoUrl } : {}), punch_in_time: punchTime, check_in_time: punchTime } });
    setAdjust({ time: toISTHm(punchTime), status: isLateRow(item) ? 'Late' : 'Present', note: '', saving: false, error: '', saved: '' });
  };

  const saveAdjustment = async (e) => {
    e.preventDefault();
    const punch = previewModal.punch;
    const attendanceId = punch?.attendance_id ?? punch?.id;
    if (!attendanceId) { setAdjust((a) => ({ ...a, error: 'This check-in can’t be edited (no attendance record found).' })); return; }
    const originalHm = toISTHm(punch.punch_in_time);
    const currentStatus = isLateRow(punch) ? 'Late' : 'Present';
    const payload = {};
    if (adjust.time && adjust.time !== originalHm) payload.checkInTime = adjust.time;
    if (adjust.status !== currentStatus) payload.status = adjust.status;          // admin picked a status -> override
    else if (payload.checkInTime && !punch.status_override) payload.status = 'auto'; // only time moved -> re-check vs shift
    if (!payload.checkInTime && !payload.status) { setAdjust((a) => ({ ...a, error: 'Change the time or status first.' })); return; }
    setAdjust((a) => ({ ...a, saving: true, error: '', saved: '' }));
    try {
      const res = await api.put(`/attendance/${attendanceId}/adjust`, payload);
      const newTime = res?.checkInTime ? new Date(`${res.checkInTime.replace(' ', 'T')}+05:30`).toISOString() : punch.punch_in_time;
      setPreviewModal((m) => ({ ...m, punch: { ...m.punch, punch_in_time: newTime, check_in_time: newTime, status: res?.status || m.punch.status, isLate: res?.status === 'Late', status_detail: res?.status === 'Late' ? 'Late' : 'Present', status_override: Boolean(res?.statusOverride) } }));
      setAdjust((a) => ({ ...a, saving: false, note: '', time: res?.checkInTime ? res.checkInTime.slice(11, 16) : a.time, status: res?.status === 'Late' ? 'Late' : 'Present', saved: res?.message || 'Check-in updated.' }));
      fetchTodayPunchIns();
      fetchDailyDetails();
      fetchCalendarData();
      if (selectedEmployeeId) fetchUserCalendar(selectedEmployeeId, currentMonth);
    } catch (err) {
      setAdjust((a) => ({ ...a, saving: false, error: err.data?.error || err.message || 'Couldn’t update the check-in.' }));
    }
  };

  const ROLE_TONE = {
    Staff: 'bg-blue-50 text-[#1A56B7] border-blue-100',
    Intern: 'bg-sky-50 text-sky-700 border-sky-100',
    HR: 'bg-indigo-50 text-indigo-700 border-indigo-100',
    Accountant: 'bg-teal-50 text-teal-700 border-teal-100'
  };
  const card = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
  const navBtn = 'flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#246BDE]';

  const kpis = [
    { label: 'Present', value: dailyDetails.presentCount, note: dayIsHoliday ? `Holiday · ${dailyDetails.ignoredCheckIns || 0} early check-in${dailyDetails.ignoredCheckIns === 1 ? '' : 's'} not counted` : `${attendancePct}% of ${dailyDetails.totalActive} active`, icon: UserCheck, tone: 'bg-emerald-50 text-emerald-600 border-emerald-100' },
    { label: 'Absent / off', value: dailyDetails.absentCount, note: selectedIsSunday ? 'Sunday · weekly off' : selectedHoliday ? `Holiday · ${selectedHoliday.name}` : 'Not checked in', icon: UserX, tone: 'bg-rose-50 text-rose-600 border-rose-100' },
    { label: 'On time', value: onTimeCount, note: 'Checked in within shift', icon: CheckCircle2, tone: 'bg-blue-50 text-[#246BDE] border-blue-100' },
    { label: 'Late', value: lateCount, note: dailyDetails.presentCount ? `${Math.round((lateCount / dailyDetails.presentCount) * 100)}% of check-ins` : 'No check-ins yet', icon: Clock, tone: 'bg-amber-50 text-amber-600 border-amber-100' }
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <CalendarDays size={12} className="text-blue-300" aria-hidden="true" /> Attendance
              {isPrivileged && (
                <>
                  <span className="text-white/30" aria-hidden="true">•</span>
                  <span className="inline-flex items-center gap-1.5 font-normal normal-case tracking-normal text-slate-300">
                    <span className={`h-1.5 w-1.5 rounded-full ${sseConnected ? 'animate-pulse bg-emerald-400' : 'bg-slate-400'}`} aria-hidden="true" />
                    {sseConnected ? 'Live' : 'Connecting…'}
                  </span>
                </>
              )}
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Attendance Log</h1>
            <p className="text-xs text-slate-300 lg:text-sm">Pick a day to see who checked in, or pick an employee to see their whole month.</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <label className="flex h-10 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 text-xs text-slate-200 transition-colors focus-within:border-white/40 hover:bg-white/15">
              <CalendarIcon size={15} className="text-blue-300" aria-hidden="true" />
              <span className="sr-only">Pick a date</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="cursor-pointer bg-transparent text-xs font-semibold text-white outline-none [color-scheme:dark]"
              />
            </label>
            <button
              type="button"
              onClick={() => setSelectedDate(localToday)}
              disabled={selectedDate === localToday}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-default disabled:opacity-60"
            >
              <RotateCcw size={14} aria-hidden="true" /> Today
            </button>
          </div>
        </div>
      </section>

      {/* ================= Day summary ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label={`Summary for ${dateLabel}`}>
        {kpis.map((k) => (
          <div key={k.label} className={`${card} flex flex-col justify-between p-4 sm:p-5`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{k.label}</span>
                {loadingDaily && !dailyDetails.totalActive
                  ? <span className="mt-1.5 block h-7 w-12 animate-pulse rounded-md bg-slate-100" />
                  : <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">{k.value}</p>}
              </div>
              <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border sm:flex ${k.tone}`}>
                <k.icon size={19} aria-hidden="true" />
              </span>
            </div>
            <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{k.note}</p>
          </div>
        ))}
      </section>

      {/* ================= Today's check-in photos (Admin/HR) ================= */}
      {isPrivileged && (
        <section className={`${card} p-4 sm:p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <Camera size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">Today’s check-in photos</h2>
                <p className="mt-0.5 text-xs text-slate-500">Face-verified frames captured at punch-in. Select one to inspect.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-semibold ${sseConnected ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${sseConnected ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'}`} aria-hidden="true" />
                {sseConnected ? 'Live' : 'Connecting…'}
              </span>
              <span className="inline-flex h-7 items-center rounded-full bg-[#0B1B3A] px-2.5 text-[11.5px] font-semibold tabular-nums text-white">{todayPunchIns.length} checked in</span>
            </div>
          </div>

          {loadingTodayPunchIns ? (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[4/5] animate-pulse rounded-xl bg-slate-100" />)}
            </div>
          ) : todayPunchIns.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><ScanFace size={20} aria-hidden="true" /></span>
              <p className="mt-3 text-sm font-semibold text-[#0F172A]">No check-ins yet today</p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">Photos appear here the moment someone passes face verification at punch-in.</p>
            </div>
          ) : (
            <>
              <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {visiblePunches.map((item) => {
                  const late = isLateRow(item);
                  return (
                    <li key={item.photo_id || item.user_id}>
                      <button
                        type="button"
                        onClick={() => openPreview(item)}
                        aria-label={`Inspect check-in photo of ${item.full_name}`}
                        className={`group block w-full cursor-pointer overflow-hidden rounded-xl border bg-white text-left transition-[border-color,box-shadow] hover:border-[#9CC0F5] hover:shadow-[0_10px_24px_-16px_rgba(36,107,222,0.6)] focus-visible:outline-2 focus-visible:outline-[#246BDE] ${item.isNew ? 'border-emerald-300 ring-2 ring-emerald-200' : 'border-[#E2E8F0]'}`}
                      >
                        <div className="relative aspect-[4/3] bg-[#0B1B3A]">
                          <ProtectedImage
                            src={item.photo_url}
                            alt=""
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            fallback={<div className="flex h-full w-full items-center justify-center text-[11px] text-slate-400">No photo</div>}
                          />
                          <span className={`absolute right-2 top-2 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-sm ${late ? 'bg-amber-500' : 'bg-emerald-600'}`}>
                            {late ? 'Late' : 'On time'}
                          </span>
                          <span className="absolute bottom-2 left-2 rounded-md bg-[#07152F]/75 px-1.5 py-0.5 font-mono text-[10px] text-white backdrop-blur-sm">{formatToIST12h(item.punch_in_time)}</span>
                          <span className="absolute inset-0 flex items-center justify-center bg-[#07152F]/35 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true">
                            <Maximize2 size={18} className="text-white" />
                          </span>
                        </div>
                        <div className="px-2.5 py-2">
                          <p className="truncate text-xs font-semibold text-[#0F172A]">{item.full_name}</p>
                          <p className="truncate text-[10.5px] text-slate-500">{item.designation || item.role}{item.employee_id ? ` · ${item.employee_id}` : ''}</p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {todayPunchIns.length > 8 && (
                <div className="mt-3 flex justify-center">
                  <button type="button" onClick={() => setShowAllPunches((v) => !v)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <ChevronDown size={14} className={`transition-transform ${showAllPunches ? 'rotate-180' : ''}`} aria-hidden="true" />
                    {showAllPunches ? 'Show fewer' : `Show all ${todayPunchIns.length}`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ================= Calendar + roster ================= */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">

        {/* ---------- Calendar ---------- */}
        <div className="flex flex-col gap-5 lg:col-span-7 xl:col-span-8">
          <section className={`${card} p-4 sm:p-5`}>
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {selectedEmployeeId ? 'Individual calendar' : 'Team overview'}
                </p>
                <h2 className="mt-0.5 truncate font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">
                  {selectedEmployeeId ? `${selectedMember?.full_name || 'Employee'} · ${monthLabel}` : monthLabel}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {selectedEmployeeId && (
                  <button type="button" onClick={clearSelection} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <X size={13} aria-hidden="true" /> Show everyone
                  </button>
                )}
                <div className="flex items-center rounded-lg border border-slate-200 bg-white">
                  <button type="button" onClick={handlePrevMonth} aria-label="Previous month" className={navBtn}><ChevronLeft size={16} aria-hidden="true" /></button>
                  <span className="min-w-[96px] px-1 text-center text-xs font-semibold tabular-nums text-[#0F172A]">
                    {new Date(currentMonth + '-01T00:00:00').toLocaleString('en-IN', { month: 'short', year: 'numeric' })}
                  </span>
                  <button type="button" onClick={handleNextMonth} aria-label="Next month" className={navBtn}><ChevronRight size={16} aria-hidden="true" /></button>
                </div>
              </div>
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3 text-[11px] text-slate-600">
              {selectedEmployeeId ? (
                <>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-500" aria-hidden="true" />Present</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-amber-500" aria-hidden="true" />Late</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-rose-500" aria-hidden="true" />Absent</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-indigo-500" aria-hidden="true" />Leave</span>
                  <span className="flex items-center gap-1.5"><span className="rounded border border-blue-200 bg-blue-50 px-1 text-[9.5px] font-bold text-blue-700" aria-hidden="true">PL</span>Paid leave</span>
                  <span className="flex items-center gap-1.5"><span className="rounded border border-indigo-200 bg-indigo-50 px-1 text-[9.5px] font-bold text-indigo-700" aria-hidden="true">PEL</span>Paid emergency leave</span>
                  <span className="flex items-center gap-1.5"><span className="rounded border border-rose-200 bg-rose-50 px-1 text-[9.5px] font-bold text-rose-700" aria-hidden="true">UL</span>Unpaid leave</span>
                </>
              ) : (
                <span className="flex items-center gap-1.5"><span className="h-1.5 w-5 rounded-full bg-[#246BDE]" aria-hidden="true" />Check-ins that day</span>
              )}
              <span className="flex items-center gap-1.5"><Flag size={11} className="text-amber-600" aria-hidden="true" />Company holiday</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] ring-2 ring-[#246BDE]" aria-hidden="true" />Today</span>
            </div>

            {/* Weekdays */}
            <div className="grid grid-cols-7 gap-1.5 pb-1.5 text-center text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 sm:gap-2" aria-hidden="true">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d}>{d}</span>)}
            </div>

            {loadingCalendar || (selectedEmployeeId && loadingUserCalendar) ? (
              <div className="grid grid-cols-7 gap-1.5 sm:gap-2" aria-hidden="true">
                {Array.from({ length: 35 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-50 sm:h-20" />)}
              </div>
            ) : (
              <div className="grid grid-cols-7 gap-1.5 sm:gap-2" role="grid" aria-label={`${monthLabel} calendar`}>
                {daysGrid.map((item, idx) => {
                  if (!item) return <div key={`blank-${idx}`} className="h-16 sm:h-20" aria-hidden="true" />;

                  const isSelected = selectedDate === item.dateStr;
                  const isToday = item.dateStr === localToday;
                  const holiday = holidays[item.dateStr];

                  // ---- Individual mode ----
                  if (selectedEmployeeId) {
                    const dayData = userCalendarData?.days?.[item.dateStr];
                    const isPresent = dayData?.isPresent;
                    const isAbsent = dayData?.isAbsent;
                    const isLeave = dayData?.status === 'Leave';
                    const isWeekend = dayData?.isWeekend;
                    const hol = dayData?.holiday || holiday;
                    const isLate = dayData?.isLate ?? (dayData?.status_detail === 'Late' || dayData?.status === 'Late' || dayData?.status_detail === 'OutOfTime');
                    const leaveCode = dayData?.leave_code || dayData?.leave?.code || null;
                    const paidCode = leaveCode === 'PL' || leaveCode === 'PEL';
                    const state = isPresent ? (isLate ? 'late' : 'present') : (paidCode && (isAbsent || isLeave)) ? 'leave' : isAbsent ? 'absent' : hol ? 'holiday' : isLeave ? 'leave' : isWeekend ? 'weekend' : 'none';
                    const codeBadge = state === 'leave' && paidCode
                      ? { text: leaveCode, cls: leaveCode === 'PL' ? 'border-blue-200 bg-blue-100 text-blue-700' : 'border-indigo-200 bg-indigo-100 text-indigo-700' }
                      : state === 'absent' && leaveCode === 'UL' ? { text: 'UL', cls: 'border-rose-200 bg-rose-100 text-rose-700' } : null;
                    const tone = {
                      present: 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
                      late: 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100',
                      absent: 'border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100',
                      holiday: 'border-amber-200 bg-amber-50/60 text-amber-900 hover:bg-amber-100/70',
                      leave: leaveCode === 'PL' ? 'border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100' : 'border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100',
                      weekend: 'border-slate-100 bg-slate-50 text-slate-400 hover:bg-slate-100',
                      none: 'border-slate-100 bg-white text-slate-600 hover:border-slate-200 hover:bg-slate-50'
                    }[state];
                    const label = {
                      present: dayData?.status_detail === 'OutOfTime' ? 'Out of time' : 'Present',
                      late: dayData?.status_detail === 'OutOfTime' ? 'Out of time' : 'Late',
                      absent: leaveCode === 'UL' ? 'Unpaid leave' : 'Absent', holiday: hol?.name, leave: leaveCode === 'PL' ? 'Paid leave' : leaveCode === 'PEL' ? 'Paid emergency leave' : 'Leave', weekend: 'Off', none: ''
                    }[state];
                    const dot = { present: 'bg-emerald-500', late: 'bg-amber-500', absent: 'bg-rose-500', leave: 'bg-indigo-500' }[state];

                    return (
                      <button
                        type="button"
                        key={item.dateStr}
                        onClick={() => setSelectedDate(item.dateStr)}
                        aria-pressed={isSelected}
                        aria-label={`${item.dayNumber}: ${label || 'No record'}${dayData?.check_in_time ? `, in at ${formatToIST12h(dayData.check_in_time)}` : ''}`}
                        className={`relative flex h-16 cursor-pointer flex-col justify-between rounded-lg border p-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] sm:h-20 sm:p-2 ${tone} ${isSelected ? 'ring-2 ring-[#0B1B3A] ring-offset-1' : isToday ? 'ring-2 ring-[#246BDE]/70' : ''}`}
                      >
                        <span className="flex items-center justify-between">
                          <span className={`text-xs font-semibold tabular-nums ${isToday ? 'text-[#1A56B7]' : ''}`}>{item.dayNumber}</span>
                          {codeBadge ? <span className={`rounded border px-1 text-[9px] font-bold leading-[14px] ${codeBadge.cls}`} aria-hidden="true">{codeBadge.text}</span> : hol ? <Flag size={11} className="text-amber-600" aria-hidden="true" /> : dot ? <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" /> : null}
                        </span>
                        {label && <span className="truncate text-[9.5px] font-semibold leading-tight sm:text-[10.5px]">{label}</span>}
                        {(state === 'present' || state === 'late') && dayData?.check_in_time && (
                          <span className="hidden truncate font-mono text-[9.5px] opacity-80 sm:block">{formatToIST12h(dayData.check_in_time)}</span>
                        )}
                      </button>
                    );
                  }

                  // ---- Team overview mode ----
                  const summary = calendarSummary[item.dateStr];
                  const presentCount = typeof summary === 'number' ? summary : (summary?.present_count || 0);
                  const share = Math.round((presentCount / maxDayCount) * 100);
                  const isWeekend = new Date(item.dateStr + 'T00:00:00').getDay() === 0;

                  return (
                    <button
                      type="button"
                      key={item.dateStr}
                      onClick={() => setSelectedDate(item.dateStr)}
                      aria-pressed={isSelected}
                      aria-label={`${item.dayNumber}: ${holiday ? holiday.name : isWeekend ? 'Sunday, weekly off' : `${presentCount} checked in`}`}
                      className={`relative flex h-16 cursor-pointer flex-col justify-between rounded-lg border p-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] sm:h-20 sm:p-2 ${
                        isSelected
                          ? 'border-[#0B1B3A] bg-[#0B1B3A] text-white'
                          : holiday
                            ? 'border-amber-200 bg-amber-50/60 hover:bg-amber-100/70'
                            : isWeekend
                              ? 'border-slate-100 bg-slate-50/70 hover:bg-slate-100'
                              : 'border-slate-100 bg-white hover:border-slate-200 hover:bg-slate-50'
                      } ${isToday && !isSelected ? 'ring-2 ring-[#246BDE]/70' : ''}`}
                    >
                      <span className="flex items-center justify-between">
                        <span className={`text-xs font-semibold tabular-nums ${isSelected ? 'text-white' : isToday ? 'text-[#1A56B7]' : holiday ? 'text-amber-800' : 'text-slate-700'}`}>{item.dayNumber}</span>
                        {holiday && <Flag size={11} className={isSelected ? 'text-amber-300' : 'text-amber-600'} aria-hidden="true" />}
                      </span>
                      {holiday ? (
                        <span className={`truncate text-[9.5px] font-semibold leading-tight sm:text-[10.5px] ${isSelected ? 'text-amber-200' : 'text-amber-800'}`}>{holiday.name}</span>
                      ) : presentCount > 0 ? (
                        <span className="space-y-1">
                          <span className={`block text-right text-[10.5px] font-semibold tabular-nums ${isSelected ? 'text-white' : 'text-[#0F172A]'}`}>{presentCount}<span className={`ml-0.5 font-normal ${isSelected ? 'text-blue-200' : 'text-slate-400'}`}> in</span></span>
                          <span className={`block h-1 overflow-hidden rounded-full ${isSelected ? 'bg-white/20' : 'bg-slate-100'}`}>
                            <span className={`block h-full rounded-full ${isSelected ? 'bg-white' : 'bg-[#246BDE]'}`} style={{ width: `${Math.max(8, share)}%` }} />
                          </span>
                        </span>
                      ) : isWeekend ? (
                        <span className={`text-[9.5px] font-semibold sm:text-[10.5px] ${isSelected ? 'text-blue-200' : 'text-slate-400'}`}>Off</span>
                      ) : (
                        <span className={`text-right text-[10px] ${isSelected ? 'text-blue-200' : 'text-slate-300'}`}>—</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* ---------- Selected employee: month totals ---------- */}
          {selectedEmployeeId && (
            <section className={`${card} overflow-hidden`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-sm font-semibold text-[#1A56B7] ring-1 ring-slate-200">
                    <ProtectedAvatar src={selectedMember?.avatar_url} alt={selectedMember?.full_name} fallback={selectedMember?.full_name?.charAt(0) || 'U'} className="h-full w-full rounded-full object-cover" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate font-display text-[16px] font-bold text-[#0B1B3A]">{selectedMember?.full_name || 'Selected employee'}</h3>
                      {selectedMember?.role && <span className={`rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold ${ROLE_TONE[selectedMember.role] || 'border-slate-200 bg-slate-50 text-slate-600'}`}>{selectedMember.role}</span>}
                    </div>
                    <p className="truncate text-xs text-slate-500">{[selectedMember?.employee_id, selectedMember?.designation].filter(Boolean).join(' · ') || '—'}</p>
                  </div>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{monthLabel}</span>
              </div>
              {!loadingUserCalendar && !userCalendarData ? (
                <div role="alert" className="flex items-center justify-between gap-3 px-4 py-4 text-xs text-rose-800 sm:px-5">
                  <span className="flex items-center gap-2"><AlertCircle size={15} className="shrink-0 text-rose-600" aria-hidden="true" /> Couldn’t load this month’s totals.</span>
                  <button type="button" onClick={() => fetchUserCalendar(selectedEmployeeId, currentMonth)} className="cursor-pointer rounded-md px-2 py-1 font-semibold text-rose-700 hover:bg-rose-50">Retry</button>
                </div>
              ) : (
              <dl className="grid grid-cols-2 divide-slate-100 sm:grid-cols-4 sm:divide-x">
                {[
                  { label: 'Present', value: userCalendarData?.totalPresent ?? 0, color: 'text-emerald-600', bar: 'bg-emerald-500' },
                  { label: 'Absent', value: userCalendarData?.totalAbsent ?? 0, color: 'text-rose-600', bar: 'bg-rose-500' },
                  { label: 'Leave', value: userCalendarData?.totalLeaves ?? 0, color: 'text-indigo-600', bar: 'bg-indigo-500' },
                  { label: 'Working days', value: userCalendarData?.totalWorkingDays ?? 0, color: 'text-[#0B1B3A]', bar: 'bg-slate-400' }
                ].map((m) => {
                  const wd = userCalendarData?.totalWorkingDays || 0;
                  const pctOf = m.label !== 'Working days' && wd ? Math.round((m.value / wd) * 100) : null;
                  return (
                    <div key={m.label} className="border-b border-slate-100 px-4 py-4 sm:border-b-0 sm:px-5">
                      <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{m.label}</dt>
                      <dd className="mt-1 flex items-baseline gap-1.5">
                        <span className={`font-display text-2xl font-bold tabular-nums ${m.color}`}>{loadingUserCalendar ? '–' : m.value}</span>
                        <span className="text-xs text-slate-500">day{m.value === 1 ? '' : 's'}</span>
                      </dd>
                      {pctOf !== null ? (
                        <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                          <div className={`h-full rounded-full ${m.bar}`} style={{ width: `${Math.min(100, pctOf)}%` }} />
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] text-slate-400">Excl. Sundays &amp; holidays</p>
                      )}
                    </div>
                  );
                })}
              </dl>
              )}
              {(loadingUserCalendar || userCalendarData) && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3 text-[11px] text-slate-600 sm:px-5">
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">PL · Paid leave: {loadingUserCalendar ? '–' : (userCalendarData?.totalPaidLeaves ?? 0)}</span>
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">PEL · Paid emergency: {loadingUserCalendar ? '–' : (userCalendarData?.totalPaidEmergency ?? 0)}</span>
                  <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">UL · Unpaid leave: {loadingUserCalendar ? '–' : (userCalendarData?.totalUnpaidLeaves ?? 0)}</span>
                </div>
              )}
            </section>
          )}
        </div>

        {/* ---------- Day roster ---------- */}
        {/* Sticky on desktop, but never taller than the visible scroll area (a taller sticky box 'bounces' while scrolling) */}
        <section className={`${card} flex flex-col lg:sticky lg:top-6 lg:col-span-5 lg:max-h-[calc(100dvh-8rem)] lg:overflow-hidden xl:col-span-4`}>
          <div className="shrink-0 border-b border-slate-100 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Who’s in</p>
                <h2 className="mt-0.5 truncate font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">{dateLabel}</h2>
              </div>
              {selectedDate === localToday && <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1A56B7]">Today</span>}
            </div>

            {/* Holiday status + Admin/HR controls for the selected date */}
            {selectedIsSunday ? (
              <p className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <Flag size={14} className="mt-px shrink-0 text-slate-500" aria-hidden="true" />
                <span><strong className="font-semibold">Sunday</strong> — weekly off. Punch-in is closed.</span>
              </p>
            ) : selectedHoliday ? (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <div className="flex items-start justify-between gap-2">
                  <p className="flex items-start gap-2">
                    <Flag size={14} className="mt-px shrink-0 text-amber-600" aria-hidden="true" />
                    <span><strong className="font-semibold">{selectedHoliday.name}</strong> — company holiday. Punch-in is closed.</span>
                  </p>
                  {isPrivileged && !selectedIsPast && (
                    <button type="button" onClick={removeHoliday} disabled={holidayForm.saving} className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-amber-300 bg-white px-2 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-60">
                      {holidayForm.saving ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <X size={12} aria-hidden="true" />} Remove
                    </button>
                  )}
                </div>
                {holidayForm.error && <p role="alert" className="mt-1.5 text-[11px] font-medium text-rose-700">{holidayForm.error}</p>}
              </div>
            ) : isPrivileged && !selectedIsPast ? (
              holidayForm.open && holidayForm.date === selectedDate ? (
                <form onSubmit={saveHoliday} className="mt-3 rounded-lg border border-[#BFD3F5] bg-blue-50/50 p-3">
                  <label htmlFor="holiday-name" className="text-[11px] font-semibold text-slate-700">Holiday name for {new Date(selectedDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      id="holiday-name"
                      autoFocus
                      maxLength={120}
                      value={holidayForm.name}
                      onChange={(e) => setHolidayForm((f) => ({ ...f, name: e.target.value, error: '' }))}
                      onKeyDown={(e) => { if (e.key === 'Escape') setHolidayForm({ open: false, name: '', saving: false, error: '' }); }}
                      placeholder="e.g. Diwali, Office maintenance"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:ring-2 focus:ring-[#246BDE]/15"
                    />
                    <button type="submit" disabled={holidayForm.saving} className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#246BDE] px-3 text-xs font-semibold text-white hover:bg-[#1A56B7] disabled:opacity-60">
                      {holidayForm.saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Check size={13} aria-hidden="true" />} Save
                    </button>
                    <button type="button" onClick={() => setHolidayForm({ open: false, name: '', saving: false, error: '' })} aria-label="Cancel" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50">
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">No one will be able to punch in on this day.</p>
                  {holidayForm.error && <p role="alert" className="mt-1 text-[11px] font-medium text-rose-700">{holidayForm.error}</p>}
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setHolidayForm({ open: true, date: selectedDate, name: '', saving: false, error: '' })}
                  className="mt-3 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50/50 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-50"
                >
                  <Flag size={13} aria-hidden="true" /> Mark {selectedDate === localToday ? 'today' : 'this day'} as a holiday
                </button>
              )
            ) : null}

            {/* Status tabs */}
            <div role="radiogroup" aria-label="Filter by status" className="mt-3 grid grid-cols-3 rounded-lg bg-slate-100 p-0.5 text-xs">
              {[
                { v: 'all', label: 'All', n: dailyDetails.totalActive, on: 'text-[#0F172A]' },
                { v: 'present', label: 'Present', n: dailyDetails.presentCount, on: 'text-emerald-700' },
                { v: 'absent', label: 'Absent', n: dailyDetails.absentCount, on: 'text-rose-700' }
              ].map((t) => {
                const on = statusTab === t.v;
                return (
                  <button key={t.v} type="button" role="radio" aria-checked={on} onClick={() => setStatusTab(t.v)} className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${on ? `bg-white font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.08)] ${t.on}` : 'font-medium text-slate-600 hover:text-slate-900'}`}>
                    {t.label} <span className="tabular-nums text-[10.5px] opacity-70">{t.n}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex gap-2">
              <label className="relative block min-w-0 flex-1">
                <span className="sr-only">Search employees</span>
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input type="search" placeholder="Search name, ID or email…" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15" />
              </label>
              <label className="sr-only" htmlFor="att-role">Role</label>
              <select id="att-role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="h-9 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-[#246BDE]">
                <option value="all">All roles</option>
                <option value="Staff">Staff</option>
                <option value="Intern">Intern</option>
                <option value="Accountant">Accountant</option>
                <option value="HR">HR</option>
              </select>
            </div>
            <p className="mt-2.5 text-[11px] text-slate-500">Select someone to show their month on the calendar.</p>
          </div>

          <div className={`max-h-[560px] overflow-y-auto overscroll-contain p-2 transition-opacity lg:max-h-none lg:min-h-0 lg:flex-1 ${loadingDaily && dailyDetails.totalActive ? 'opacity-60' : ''}`} aria-busy={loadingDaily}>
            {loadingDaily && !dailyDetails.totalActive ? (
              <div className="space-y-2 p-2" aria-hidden="true">
                {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-50" />)}
              </div>
            ) : totalFilteredCount === 0 ? (
              <p className="px-4 py-10 text-center text-xs text-slate-500">No one matches these filters.</p>
            ) : (
              <ul className="space-y-1">
                {(statusTab === 'all' || statusTab === 'present') && filteredPresent.map((p) => {
                  const empUserId = p.user_id || p.id;
                  const on = selectedEmployeeId === empUserId;
                  const late = isLateRow(p);
                  return (
                    <li key={p.id || empUserId} className={`rounded-lg border transition-colors ${on ? 'border-[#9CC0F5] bg-blue-50/70' : 'border-transparent hover:bg-slate-50'}`}>
                      <div className="flex items-center gap-2.5 px-2.5 py-2">
                        {p.daily_punch_in_photo_url ? (
                          <button type="button" onClick={() => openPreview(p, p.daily_punch_in_photo_url)} aria-label={`View check-in photo of ${p.full_name}`} className="relative h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-lg ring-1 ring-emerald-200 focus-visible:outline-2 focus-visible:outline-[#246BDE]">
                            <ProtectedImage src={p.daily_punch_in_photo_url} alt="" className="h-full w-full object-cover" fallback={<span className="flex h-full w-full items-center justify-center bg-emerald-50 text-xs font-semibold text-emerald-700">{p.full_name?.charAt(0) || 'U'}</span>} />
                            <span className="absolute bottom-0.5 right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-white/90"><Camera size={8} className="text-slate-600" aria-hidden="true" /></span>
                          </button>
                        ) : (
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-emerald-50 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                            <ProtectedAvatar src={p.avatar_url} alt={p.full_name} fallback={p.full_name?.charAt(0)} className="h-full w-full object-cover" />
                          </span>
                        )}
                        <button type="button" onClick={() => handleSelectEmployee(empUserId)} aria-pressed={on} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-[#246BDE]">
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate text-[13px] font-semibold ${on ? 'text-[#1A56B7]' : 'text-[#0F172A]'}`}>{p.full_name}</span>
                            <span className="block truncate font-mono text-[10.5px] text-slate-500">
                              In {formatToIST12h(p.check_in_time)} · Out {formatToIST12h(p.check_out_time)}{p.working_hours ? ` · ${p.working_hours} h` : ''}
                            </span>
                          </span>
                          {p.ignoredForHoliday ? (
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-500" title="Checked in before this day was marked as a holiday — not counted">Not counted</span>
                          ) : (
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${late ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                              {p.status_detail === 'OutOfTime' ? 'Out of time' : late ? 'Late' : 'Present'}
                            </span>
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}

                {(statusTab === 'all' || statusTab === 'absent') && filteredAbsent.map((ab) => {
                  const on = selectedEmployeeId === ab.id;
                  return (
                    <li key={ab.id} className={`rounded-lg border transition-colors ${on ? 'border-[#9CC0F5] bg-blue-50/70' : 'border-transparent hover:bg-slate-50'}`}>
                      <button type="button" onClick={() => handleSelectEmployee(ab.id)} aria-pressed={on} className="flex w-full cursor-pointer items-center gap-2.5 px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-[#246BDE]">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-xs font-semibold text-slate-500 ring-1 ring-slate-200 grayscale">
                          <ProtectedAvatar src={ab.avatar_url} alt={ab.full_name} fallback={ab.full_name?.charAt(0)} className="h-full w-full object-cover" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-[13px] font-semibold ${on ? 'text-[#1A56B7]' : 'text-slate-700'}`}>{ab.full_name}</span>
                          <span className="block truncate font-mono text-[10.5px] text-slate-400">{ab.role}{ab.employee_id ? ` · ${ab.employee_id}` : ''}</span>
                        </span>
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-500">{selectedIsSunday ? 'Off' : selectedHoliday ? 'Holiday' : 'Absent'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* ================= Photo inspection modal ================= */}
      {previewModal.isOpen && previewModal.punch && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/70 backdrop-blur-[3px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setPreviewModal({ isOpen: false, punch: null }); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="att-preview-title" className="shm-menu w-full max-w-lg overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.6)] sm:rounded-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF4FD] text-[#246BDE] ring-1 ring-inset ring-[#DCE7FA]" aria-hidden="true"><ShieldCheck size={19} /></span>
                <div className="min-w-0">
                  <h3 id="att-preview-title" className="truncate font-display text-[16px] font-bold text-[#0B1B3A]">{previewModal.punch.full_name}</h3>
                  <p className="truncate text-xs text-slate-500">Face-verified check-in{previewModal.punch.employee_id ? ` · ${previewModal.punch.employee_id}` : ''}</p>
                </div>
              </div>
              <button type="button" autoFocus onClick={() => setPreviewModal({ isOpen: false, punch: null })} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="p-5">
              <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-[#0B1B3A]">
                <ProtectedImage src={previewModal.punch.photo_url} alt={`Check-in photo of ${previewModal.punch.full_name}`} className="h-full w-full object-contain" fallback={<div className="flex h-full w-full items-center justify-center text-xs text-slate-400">No photo available</div>} />
                <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-md bg-[#07152F]/80 px-2 py-1 text-[10.5px] font-medium text-emerald-300 backdrop-blur-sm">
                  <ScanFace size={12} aria-hidden="true" /> Verified at punch-in
                </span>
              </div>
              {(() => {
                const punch = previewModal.punch;
                const canEdit = isPrivileged && Boolean(punch.attendance_id || punch.id);
                const currentStatus = isLateRow(punch) ? 'Late' : 'Present';
                const timeChanged = Boolean(adjust.time) && adjust.time !== toISTHm(punch.punch_in_time);
                const statusChanged = adjust.status !== currentStatus;
                const dirty = timeChanged || statusChanged;
                const cell = 'rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2.5';
                return (
                  <form onSubmit={saveAdjustment}>
                    <dl className="mt-4 grid grid-cols-3 gap-2.5 text-xs">
                      <div className={cell}>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Role</dt>
                        <dd className="mt-0.5 font-semibold text-[#0F172A]">{punch.role || '—'}</dd>
                      </div>
                      <div className={`${cell} ${timeChanged ? 'border-[#9CC0F5] bg-blue-50/50' : ''}`}>
                        <dt><label htmlFor="adj-time" className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Time (IST)</label></dt>
                        <dd className="mt-0.5">
                          {canEdit ? (
                            <input
                              id="adj-time"
                              type="time"
                              value={adjust.time}
                              onChange={(e) => setAdjust((x) => ({ ...x, time: e.target.value, error: '', saved: '' }))}
                              title="Click to change the punch-in time"
                              className="mt-0.5 h-8 w-full cursor-pointer rounded-md border border-slate-200 bg-white px-1.5 font-mono text-[12.5px] font-semibold text-[#0F172A] outline-none hover:border-[#9CC0F5] focus:border-[#246BDE] focus:ring-2 focus:ring-[#246BDE]/20"
                            />
                          ) : (
                            <span className="font-mono font-semibold text-[#0F172A]">{formatToIST12h(punch.punch_in_time || punch.check_in_time || punch.daily_photo_timestamp)}</span>
                          )}
                        </dd>
                      </div>
                      <div className={`${cell} ${statusChanged ? 'border-[#9CC0F5] bg-blue-50/50' : ''}`}>
                        <dt><label htmlFor="adj-status" className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Status</label></dt>
                        <dd className="mt-0.5">
                          {canEdit ? (
                            <select
                              id="adj-status"
                              value={adjust.status}
                              onChange={(e) => setAdjust((x) => ({ ...x, status: e.target.value, error: '', saved: '' }))}
                              title="Click to change the status"
                              className={`mt-0.5 h-8 w-full cursor-pointer rounded-md border border-slate-200 bg-white px-1 text-[12.5px] font-semibold outline-none hover:border-[#9CC0F5] focus:border-[#246BDE] focus:ring-2 focus:ring-[#246BDE]/20 ${adjust.status === 'Late' ? 'text-amber-700' : 'text-emerald-700'}`}
                            >
                              <option value="Present">On time</option>
                              <option value="Late">Late</option>
                            </select>
                          ) : (
                            <span className={`font-semibold ${currentStatus === 'Late' ? 'text-amber-700' : 'text-emerald-700'}`}>{currentStatus === 'Late' ? 'Late' : 'On time'}</span>
                          )}
                        </dd>
                      </div>
                    </dl>

                    {canEdit && !dirty && !adjust.error && !adjust.saved && (
                      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Pencil size={12} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
                        Change the time or status above, then save.
                      </p>
                    )}
                    {canEdit && (dirty || adjust.error || adjust.saved) && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="min-w-0 text-xs" aria-live="polite">
                          {adjust.error
                            ? <span role="alert" className="font-medium text-rose-700">{adjust.error}</span>
                            : adjust.saved && !dirty
                              ? <span className="font-medium text-emerald-700">{adjust.saved}</span>
                              : <span className="text-slate-500">Unsaved change{timeChanged && statusChanged ? 's' : ''}</span>}
                        </p>
                        {dirty && (
                          <div className="flex gap-2">
                            <button type="button" onClick={() => setAdjust((x) => ({ ...x, time: toISTHm(punch.punch_in_time), status: currentStatus, error: '' }))} className="h-9 cursor-pointer rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
                            <button type="submit" disabled={adjust.saving} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#246BDE] px-3.5 text-xs font-semibold text-white hover:bg-[#1A56B7] disabled:opacity-60">
                              {adjust.saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Check size={13} aria-hidden="true" />} Save
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </form>
                );
              })()}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
