import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Calendar as CalendarIcon, Clock, Users, UserX, CheckCircle, 
  MapPin, Cpu, Globe, ChevronLeft, ChevronRight, CheckSquare, 
  FileText, AlertCircle, Loader2, Sparkles, UserCheck, CheckCircle2,
  Flag, Award, Info, Search, Filter, User, Camera, ScanFace,
  Maximize2, X, ShieldCheck, Activity, Eye, Radio, ChevronDown,
  XCircle, Check, Briefcase, CalendarDays, Laptop, RotateCcw,
  Pencil, FileSpreadsheet, Download
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar, ProtectedImage, downloadProtectedFile } from '../../utils/fileClient';
import { IST_TIMEZONE, formatISTTime12h, getIndianTodayStr } from '../../utils/timezone';
import {
  PageHeader, Card, CardHeader, CardBody, CardFooter, StatCard, Button, IconButton, Badge, Segmented,
  EmptyState, Skeleton, SkeletonRows, Input, Select, FIELD, cn,
  Meter, TickMeter, CHART, notify
} from '../../components/ui';

const monthName = (ym) => {
  const [y, m] = String(ym).split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

/** Month picker + download for the per-employee attendance workbook. */
function ExportAttendanceDialog({ defaultMonth, maxMonth, onClose }) {
  const [month, setMonth] = useState(defaultMonth > maxMonth ? maxMonth : defaultMonth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const valid = /^\d{4}-\d{2}$/.test(month) && month <= maxMonth;

  const download = async () => {
    if (!valid) { setError('Choose a month up to the current month.'); return; }
    setBusy(true); setError('');
    try {
      await downloadProtectedFile(`/api/attendance/export?month=${month}`, `Attendance_${month}.xlsx`);
      notify.success('Attendance Excel downloaded', monthName(month));
      onClose();
    } catch (err) {
      setError(err.message || 'Could not download the Excel file.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="att-export-title" className="shm-menu flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-pop sm:max-w-[460px] sm:rounded-card">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 max-sm:px-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success-50 text-success-700" aria-hidden="true"><FileSpreadsheet size={18} /></span>
            <div className="min-w-0">
              <h3 id="att-export-title" className="font-display text-base font-semibold leading-6 text-ink">Export attendance to Excel</h3>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-3">One sheet per employee, plus a summary sheet.</p>
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" disabled={busy} onClick={onClose} />
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 max-sm:px-4">
          <div>
            <label htmlFor="att-export-month" className={FIELD.label}>Month</label>
            <input
              id="att-export-month"
              type="month"
              value={month}
              max={maxMonth}
              onChange={(e) => { setMonth(e.target.value); setError(''); }}
              className={cn(FIELD.input, 'cursor-pointer')}
            />
          </div>
          <div className="rounded-lg border border-line bg-subtle px-4 py-3">
            <p className="text-[13px] font-medium text-ink-2">Each employee sheet includes</p>
            <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] leading-5 text-ink-3 sm:grid-cols-2">
              {['Working days, present, absent', 'Leave days (paid, emergency, unpaid)', 'Late and out-of-time counts', 'Daily check-in, check-out, hours',
                'Request reasons and status', 'Approved by (admin name), date, remark'].map((t) => (
                <li key={t} className="flex gap-2"><Check size={14} className="mt-[3px] shrink-0 text-success-600" aria-hidden="true" />{t}</li>
              ))}
            </ul>
          </div>
          {error && <p role="alert" className={FIELD.error}>{error}</p>}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 max-sm:px-4 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
          <Button variant="secondary" disabled={busy} onClick={onClose} className="max-sm:h-11">Cancel</Button>
          <Button icon={Download} loading={busy} disabled={busy || !valid} onClick={download} className="max-sm:h-11">
            {busy ? 'Preparing file…' : `Download ${monthName(month)}`}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function formatToIST12h(timeVal) {
  return formatISTTime12h(timeVal);
}

export default function AttendanceLog() {
  const { user, token } = useAuth();

  const isPrivileged = user?.role === 'Admin' || user?.role === 'HR';
  const [exportOpen, setExportOpen] = useState(false);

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
      notify.success('Holiday saved', name);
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
      notify.success('Holiday removed');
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
      notify.success('Check-in updated', punch.full_name);
      fetchTodayPunchIns();
      fetchDailyDetails();
      fetchCalendarData();
      if (selectedEmployeeId) fetchUserCalendar(selectedEmployeeId, currentMonth);
    } catch (err) {
      setAdjust((a) => ({ ...a, saving: false, error: err.data?.error || err.message || 'Couldn’t update the check-in.' }));
    }
  };

  const ROLE_TONE = { Staff: 'brand', Intern: 'brand', HR: 'navy', Accountant: 'neutral' };
  const liveBadge = (size = 'sm') => (
    <Badge tone={sseConnected ? 'success' : 'neutral'} dot pulse={sseConnected} size={size}>
      {sseConnected ? 'Live' : 'Connecting…'}
    </Badge>
  );

  return (
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow="Attendance"
        title="Attendance log"
        description="Pick a day to see who checked in, or pick an employee to see their whole month."
        meta={isPrivileged ? (
          <>
            {liveBadge()}
            <span className="text-[13px] text-ink-3">{dateLabel}</span>
          </>
        ) : null}
        actions={
          <>
            <label className="flex h-11 items-center gap-2 rounded-control sm:h-9 border border-line-strong bg-surface px-3 shadow-card transition-[border-color,box-shadow] duration-150 focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-500/12 hover:border-ink-4">
              <CalendarIcon size={15} className="text-ink-3" aria-hidden="true" />
              <span className="sr-only">Pick a date</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="cursor-pointer bg-transparent text-sm font-medium text-ink outline-none"
              />
            </label>
            <Button
              variant="secondary"
              icon={RotateCcw}
              onClick={() => setSelectedDate(localToday)}
              disabled={selectedDate === localToday}
              className="max-sm:h-11"
            >
              Today
            </Button>
            {isPrivileged && (
              <Button variant="secondary" icon={FileSpreadsheet} onClick={() => setExportOpen(true)} className="max-sm:h-11">
                Export Excel
              </Button>
            )}
          </>
        }
      />

      {exportOpen && (
        <ExportAttendanceDialog
          defaultMonth={currentMonth}
          maxMonth={getIndianTodayStr().slice(0, 7)}
          onClose={() => setExportOpen(false)}
        />
      )}

      {/* ================= Day summary ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={`Summary for ${dateLabel}`}>
        <StatCard
          featured
          label="Present" value={dailyDetails.presentCount} icon={UserCheck} tone="success"
          hint={dayIsHoliday ? `Holiday · ${dailyDetails.ignoredCheckIns || 0} early check-in${dailyDetails.ignoredCheckIns === 1 ? '' : 's'} not counted` : `${attendancePct}% of ${dailyDetails.totalActive} active`}
          loading={loadingDaily && !dailyDetails.totalActive}
          chart={dailyDetails.totalActive > 0 ? (
            <TickMeter
              ticks={28} height={22} unit="people" restLabel="Not in"
              total={dailyDetails.totalActive}
              label={`${dailyDetails.presentCount} of ${dailyDetails.totalActive} present`}
              segments={[
                { label: 'On time', value: onTimeCount, color: CHART.blue },
                { label: 'Late', value: lateCount, color: CHART.cyan },
              ]}
            />
          ) : null}
        />
        <StatCard
          label="Absent / off" value={dailyDetails.absentCount} icon={UserX} tone="danger"
          hint={selectedIsSunday ? 'Sunday · weekly off' : selectedHoliday ? `Holiday · ${selectedHoliday.name}` : 'Not checked in'}
          loading={loadingDaily && !dailyDetails.totalActive}
          chart={dailyDetails.totalActive > 0 ? <Meter value={dailyDetails.absentCount} max={dailyDetails.totalActive} tone={selectedIsSunday || selectedHoliday ? 'neutral' : 'danger'} label="Absent share of active employees" /> : null}
        />
        <StatCard
          label="On time" value={onTimeCount} icon={CheckCircle2} tone="brand"
          hint="Checked in within shift"
          loading={loadingDaily && !dailyDetails.totalActive}
          chart={dailyDetails.presentCount > 0 ? <Meter value={onTimeCount} max={dailyDetails.presentCount} tone="brand" label="On-time share of check-ins" /> : null}
        />
        <StatCard
          label="Late" value={lateCount} icon={Clock} tone="warning"
          hint={dailyDetails.presentCount ? `${Math.round((lateCount / dailyDetails.presentCount) * 100)}% of check-ins` : 'No check-ins yet'}
          loading={loadingDaily && !dailyDetails.totalActive}
          chart={dailyDetails.presentCount > 0 ? <Meter value={lateCount} max={dailyDetails.presentCount} tone="warning" label="Late share of check-ins" /> : null}
        />
      </section>

      {/* ================= Today's check-in photos (Admin/HR) ================= */}
      {isPrivileged && (
        <Card>
          <CardHeader
            icon={Camera}
            title="Today’s check-in photos"
            description="Face-verified frames captured at punch-in. Select one to inspect."
            badge={liveBadge('xs')}
            actions={<span className="text-[13px] tabular-nums text-ink-3"><span className="font-serif text-lg text-ink">{todayPunchIns.length}</span> checked in</span>}
          />

          {loadingTodayPunchIns ? (
            <div className="grid grid-cols-2 gap-4 p-5 max-sm:gap-3 max-sm:p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-lg" />)}
            </div>
          ) : todayPunchIns.length === 0 ? (
            <EmptyState
              icon={ScanFace}
              title="No check-ins yet today"
              description="Photos appear here the moment someone passes face verification at punch-in."
            />
          ) : (
            <>
              <ul className="grid grid-cols-2 gap-4 p-5 max-sm:gap-3 max-sm:p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {visiblePunches.map((item) => {
                  const late = isLateRow(item);
                  return (
                    <li key={item.photo_id || item.user_id}>
                      <button
                        type="button"
                        onClick={() => openPreview(item)}
                        aria-label={`Inspect check-in photo of ${item.full_name}`}
                        className={cn(
                          'group block w-full cursor-pointer overflow-hidden rounded-lg border bg-surface text-left transition-[border-color,box-shadow] duration-150 hover:border-brand-200 hover:shadow-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
                          item.isNew ? 'border-success-600 ring-2 ring-success-200' : 'border-line'
                        )}
                      >
                        <div className="relative aspect-[4/3] bg-brand-900">
                          <ProtectedImage
                            src={item.photo_url}
                            alt=""
                            className="h-full w-full object-cover"
                            fallback={<div className="flex h-full w-full items-center justify-center text-xs text-brand-200">No photo</div>}
                          />
                          <Badge tone={late ? 'warning' : 'success'} size="xs" dot className="absolute right-2 top-2">
                            {late ? 'Late' : 'On time'}
                          </Badge>
                          <span className="absolute bottom-2 left-2 rounded-md bg-brand-950/80 px-1.5 py-0.5 font-mono text-[11px] text-white">{formatToIST12h(item.punch_in_time)}</span>
                          <span className="absolute inset-0 flex items-center justify-center bg-brand-950/35 opacity-0 transition-opacity duration-150 group-hover:opacity-100" aria-hidden="true">
                            <Maximize2 size={18} className="text-white" />
                          </span>
                        </div>
                        <div className="border-t border-line px-3 py-2">
                          <p className="truncate text-[13px] font-medium text-ink">{item.full_name}</p>
                          <p className="truncate text-[11px] text-ink-3">{item.designation || item.role}{item.employee_id ? ` · ${item.employee_id}` : ''}</p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {todayPunchIns.length > 8 && (
                <CardFooter className="justify-center">
                  <Button variant="ghost" size="sm" className="max-sm:h-11 max-sm:w-full" onClick={() => setShowAllPunches((v) => !v)}>
                    <ChevronDown size={14} className={cn('transition-transform duration-150', showAllPunches && 'rotate-180')} aria-hidden="true" />
                    {showAllPunches ? 'Show fewer' : `Show all ${todayPunchIns.length}`}
                  </Button>
                </CardFooter>
              )}
            </>
          )}
        </Card>
      )}

      {/* ================= Calendar + roster ================= */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">

        {/* ---------- Calendar ---------- */}
        <div className="flex flex-col gap-6 lg:col-span-7 xl:col-span-8">
          <Card>
            <CardHeader
              icon={CalendarIcon}
              className="max-sm:[&>div:last-child]:w-full"
              title={selectedEmployeeId ? `${selectedMember?.full_name || 'Employee'} · ${monthLabel}` : monthLabel}
              description={selectedEmployeeId ? 'Individual calendar' : 'Team overview · check-ins per day'}
              actions={
                <>
                  {selectedEmployeeId && (
                    <Button variant="secondary" size="sm" icon={X} onClick={clearSelection}>Show everyone</Button>
                  )}
                  <div className="flex items-center rounded-control border border-line-strong bg-surface shadow-card">
                    <IconButton icon={ChevronLeft} label="Previous month" size="sm" onClick={handlePrevMonth} />
                    <span className="min-w-[88px] px-1 text-center text-[13px] font-semibold tabular-nums text-ink">
                      {new Date(currentMonth + '-01T00:00:00').toLocaleString('en-IN', { month: 'short', year: 'numeric' })}
                    </span>
                    <IconButton icon={ChevronRight} label="Next month" size="sm" onClick={handleNextMonth} />
                  </div>
                </>
              }
            />

            <CardBody>
              {/* Legend */}
              <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-3">
                {selectedEmployeeId ? (
                  <>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-success-600" aria-hidden="true" />Present</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-warning-600" aria-hidden="true" />Late</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-danger-600" aria-hidden="true" />Absent</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-brand-300" aria-hidden="true" />Leave</span>
                    <span className="flex items-center gap-1.5"><span className="rounded border border-brand-200 bg-brand-100 px-1 text-[10px] font-bold text-brand-700" aria-hidden="true">PL</span>Paid leave</span>
                    <span className="flex items-center gap-1.5"><span className="rounded border border-brand-900 bg-brand-900 px-1 text-[10px] font-bold text-white" aria-hidden="true">PEL</span>Paid emergency leave</span>
                    <span className="flex items-center gap-1.5"><span className="rounded border border-danger-200 bg-danger-50 px-1 text-[10px] font-bold text-danger-700" aria-hidden="true">UL</span>Unpaid leave</span>
                  </>
                ) : (
                  <span className="flex items-center gap-1.5"><span className="h-1.5 w-5 rounded-full bg-brand-500" aria-hidden="true" />Check-ins that day</span>
                )}
                <span className="flex items-center gap-1.5"><Flag size={11} className="text-brand-500" aria-hidden="true" />Company holiday</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] ring-2 ring-brand-500" aria-hidden="true" />Today</span>
              </div>

              {/* Weekdays */}
              <div className="grid grid-cols-7 gap-1.5 pb-2 text-center text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3 sm:gap-2" aria-hidden="true">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d}>{d}</span>)}
              </div>

              {loadingCalendar || (selectedEmployeeId && loadingUserCalendar) ? (
                <div className="grid grid-cols-7 gap-1.5 sm:gap-2" aria-hidden="true">
                  {Array.from({ length: 35 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-lg sm:h-20" />)}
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
                        ? { text: leaveCode, cls: leaveCode === 'PL' ? 'border-brand-200 bg-surface text-brand-700' : 'border-brand-900 bg-brand-900 text-white' }
                        : state === 'absent' && leaveCode === 'UL' ? { text: 'UL', cls: 'border-danger-200 bg-surface text-danger-700' } : null;
                      const tone = {
                        present: 'border-success-200 bg-success-50 text-success-700 hover:border-success-600',
                        late: 'border-warning-200 bg-warning-50 text-warning-700 hover:border-warning-600',
                        absent: 'border-danger-200 bg-danger-50 text-danger-700 hover:border-danger-600',
                        holiday: 'border-brand-100 bg-brand-50 text-brand-700 hover:border-brand-300',
                        leave: 'border-brand-200 bg-brand-100 text-brand-800 hover:border-brand-400',
                        weekend: 'border-line bg-subtle text-ink-4 hover:bg-muted',
                        none: 'border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-subtle'
                      }[state];
                      const label = {
                        present: dayData?.status_detail === 'OutOfTime' ? 'Out of time' : 'Present',
                        late: dayData?.status_detail === 'OutOfTime' ? 'Out of time' : 'Late',
                        absent: leaveCode === 'UL' ? 'Unpaid leave' : 'Absent', holiday: hol?.name, leave: leaveCode === 'PL' ? 'Paid leave' : leaveCode === 'PEL' ? 'Paid emergency leave' : 'Leave', weekend: 'Off', none: ''
                      }[state];
                      const dot = { present: 'bg-success-600', late: 'bg-warning-600', absent: 'bg-danger-600', leave: 'bg-brand-400' }[state];

                      return (
                        <button
                          type="button"
                          key={item.dateStr}
                          onClick={() => setSelectedDate(item.dateStr)}
                          aria-pressed={isSelected}
                          aria-label={`${item.dayNumber}: ${label || 'No record'}${dayData?.check_in_time ? `, in at ${formatToIST12h(dayData.check_in_time)}` : ''}`}
                          className={cn(
                            'relative flex h-16 min-w-0 cursor-pointer flex-col justify-between rounded-lg border p-1.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 max-sm:overflow-hidden max-sm:p-1 sm:h-20 sm:p-2',
                            tone,
                            isSelected ? 'ring-2 ring-brand-900 ring-offset-1' : isToday ? 'ring-2 ring-brand-500/70' : ''
                          )}
                        >
                          <span className="flex min-w-0 items-center justify-between gap-0.5">
                            <span className={cn('text-xs font-semibold tabular-nums', isToday && 'text-brand-600')}>{item.dayNumber}</span>
                            {codeBadge ? <span className={cn('rounded border px-1 text-[10px] font-bold leading-[14px] max-sm:hidden', codeBadge.cls)} aria-hidden="true">{codeBadge.text}</span> : hol ? <Flag size={11} className="text-brand-500" aria-hidden="true" /> : dot ? <span className={cn('h-1.5 w-1.5 rounded-full', dot)} aria-hidden="true" /> : null}
                          </span>
                          {label && (
                            <span className="truncate text-[10px] font-semibold leading-tight sm:text-[11px]">
                              {codeBadge ? <><span className="max-sm:hidden">{label}</span><span className="sm:hidden">{codeBadge.text}</span></> : label}
                            </span>
                          )}
                          {(state === 'present' || state === 'late') && dayData?.check_in_time && (
                            <span className="hidden truncate font-mono text-[10px] opacity-80 sm:block">{formatToIST12h(dayData.check_in_time)}</span>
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
                        className={cn(
                          'relative flex h-16 min-w-0 cursor-pointer flex-col justify-between rounded-lg border p-1.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 max-sm:overflow-hidden max-sm:p-1 sm:h-20 sm:p-2',
                          isSelected
                            ? 'border-brand-900 bg-brand-900 text-white'
                            : holiday
                              ? 'border-brand-100 bg-brand-50 hover:border-brand-300'
                              : isWeekend
                                ? 'border-line bg-subtle hover:bg-muted'
                                : 'border-line bg-surface hover:border-line-strong hover:bg-subtle',
                          isToday && !isSelected && 'ring-2 ring-brand-500/70'
                        )}
                      >
                        <span className="flex items-center justify-between">
                          <span className={cn('text-xs font-semibold tabular-nums', isSelected ? 'text-white' : isToday ? 'text-brand-600' : holiday ? 'text-brand-700' : 'text-ink-2')}>{item.dayNumber}</span>
                          {holiday && <Flag size={11} className={isSelected ? 'text-brand-200' : 'text-brand-500'} aria-hidden="true" />}
                        </span>
                        {holiday ? (
                          <span className={cn('truncate text-[10px] font-semibold leading-tight sm:text-[11px]', isSelected ? 'text-brand-200' : 'text-brand-700')}>{holiday.name}</span>
                        ) : presentCount > 0 ? (
                          <span className="space-y-1">
                            <span className={cn('block text-right text-[11px] font-semibold tabular-nums', isSelected ? 'text-white' : 'text-ink')}>{presentCount}<span className={cn('ml-0.5 font-normal max-sm:hidden', isSelected ? 'text-brand-200' : 'text-ink-3')}> in</span></span>
                            <span className={cn('block h-1 overflow-hidden rounded-full', isSelected ? 'bg-white/20' : 'bg-muted')}>
                              <span className={cn('block h-full rounded-full', isSelected ? 'bg-white' : 'bg-brand-500')} style={{ width: `${Math.max(8, share)}%` }} />
                            </span>
                          </span>
                        ) : isWeekend ? (
                          <span className={cn('text-[10px] font-semibold sm:text-[11px]', isSelected ? 'text-brand-200' : 'text-ink-4')}>Off</span>
                        ) : (
                          <span className={cn('text-right text-[11px]', isSelected ? 'text-brand-200' : 'text-ink-4')}>—</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </CardBody>
          </Card>

          {/* ---------- Selected employee: month totals ---------- */}
          {selectedEmployeeId && (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 max-sm:px-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-sm font-semibold text-brand-600 ring-1 ring-inset ring-brand-100">
                    <ProtectedAvatar src={selectedMember?.avatar_url} alt={selectedMember?.full_name} fallback={selectedMember?.full_name?.charAt(0) || 'U'} className="h-full w-full rounded-full object-cover" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-base font-medium tracking-[-0.01em] text-ink">{selectedMember?.full_name || 'Selected employee'}</h3>
                      {selectedMember?.role && <Badge tone={ROLE_TONE[selectedMember.role] || 'neutral'} size="xs">{selectedMember.role}</Badge>}
                    </div>
                    <p className="truncate text-[13px] text-ink-3">{[selectedMember?.employee_id, selectedMember?.designation].filter(Boolean).join(' · ') || '—'}</p>
                  </div>
                </div>
                <span className="text-[13px] text-ink-4">{monthLabel}</span>
              </div>
              {!loadingUserCalendar && !userCalendarData ? (
                <div role="alert" className="flex items-center justify-between gap-3 px-5 py-4 text-[13px] text-danger-700">
                  <span className="flex items-center gap-2"><AlertCircle size={15} className="shrink-0 text-danger-600" aria-hidden="true" /> Couldn’t load this month’s totals.</span>
                  <Button variant="secondary" size="sm" onClick={() => fetchUserCalendar(selectedEmployeeId, currentMonth)}>Retry</Button>
                </div>
              ) : (
              <dl className="grid grid-cols-2 divide-line sm:grid-cols-4 sm:divide-x">
                {[
                  { label: 'Present', value: userCalendarData?.totalPresent ?? 0, color: 'text-success-700', bar: 'bg-success-600', tone: 'success' },
                  { label: 'Absent', value: userCalendarData?.totalAbsent ?? 0, color: 'text-danger-700', bar: 'bg-danger-600', tone: 'danger' },
                  { label: 'Leave', value: userCalendarData?.totalLeaves ?? 0, color: 'text-brand-600', bar: 'bg-brand-400', tone: 'brand' },
                  { label: 'Working days', value: userCalendarData?.totalWorkingDays ?? 0, color: 'text-ink', bar: 'bg-ink-4' }
                ].map((m) => {
                  const wd = userCalendarData?.totalWorkingDays || 0;
                  const pctOf = m.label !== 'Working days' && wd ? Math.round((m.value / wd) * 100) : null;
                  return (
                    <div key={m.label} className="min-w-0 border-b border-line px-5 py-4 max-sm:px-4 sm:border-b-0">
                      <dt className="text-[13px] font-medium text-ink-3">{m.label}</dt>
                      <dd className="mt-1 flex items-baseline gap-1.5">
                        <span className={cn('font-serif text-[26px] font-normal leading-none tabular-nums', m.color)}>{loadingUserCalendar ? '–' : m.value}</span>
                        <span className="text-xs text-ink-3">day{m.value === 1 ? '' : 's'}</span>
                      </dd>
                      {pctOf !== null ? (
                        <Meter className="mt-2.5" value={Math.min(100, pctOf)} max={100} tone={m.tone} label={`${m.label}: ${pctOf}% of working days`} />
                      ) : (
                        <p className="mt-1.5 text-xs text-ink-3">Excl. Sundays &amp; holidays</p>
                      )}
                    </div>
                  );
                })}
              </dl>
              )}
              {(loadingUserCalendar || userCalendarData) && (
                <CardFooter className="justify-start gap-2">
                  <Badge tone="brand">PL · Paid leave: {loadingUserCalendar ? '–' : (userCalendarData?.totalPaidLeaves ?? 0)}</Badge>
                  <Badge tone="navy">PEL · Paid emergency: {loadingUserCalendar ? '–' : (userCalendarData?.totalPaidEmergency ?? 0)}</Badge>
                  <Badge tone="danger">UL · Unpaid leave: {loadingUserCalendar ? '–' : (userCalendarData?.totalUnpaidLeaves ?? 0)}</Badge>
                </CardFooter>
              )}
            </Card>
          )}
        </div>

        {/* ---------- Day roster ---------- */}
        {/* Sticky on desktop, but never taller than the visible scroll area (a taller sticky box 'bounces' while scrolling) */}
        <Card className="lg:sticky lg:top-6 lg:col-span-5 lg:max-h-[calc(100dvh-8rem)] lg:overflow-hidden xl:col-span-4">
          <div className="shrink-0 border-b border-line px-5 py-4 max-sm:px-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><Users size={16} /></span>
                <div className="min-w-0">
                  <h2 className="truncate text-base font-medium leading-6 tracking-[-0.01em] text-ink">{dateLabel}</h2>
                  <p className="mt-0.5 text-[13px] leading-5 text-ink-4">Who’s in · select someone to show their month</p>
                </div>
              </div>
              {selectedDate === localToday && <Badge tone="brand" dot>Today</Badge>}
            </div>

            {/* Holiday status + Admin/HR controls for the selected date */}
            {selectedIsSunday ? (
              <p className="mt-4 flex items-start gap-2 rounded-lg border border-line bg-subtle px-3 py-2.5 text-[13px] text-ink-2">
                <Flag size={14} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                <span><strong className="font-semibold text-ink">Sunday</strong> — weekly off. Punch-in is closed.</span>
              </p>
            ) : selectedHoliday ? (
              <div className="mt-4 rounded-lg border border-brand-100 bg-brand-50 px-3 py-2.5 text-[13px] text-brand-800">
                <div className="flex items-start justify-between gap-2">
                  <p className="flex items-start gap-2">
                    <Flag size={14} className="mt-0.5 shrink-0 text-brand-500" aria-hidden="true" />
                    <span><strong className="font-semibold">{selectedHoliday.name}</strong> — company holiday. Punch-in is closed.</span>
                  </p>
                  {isPrivileged && !selectedIsPast && (
                    <Button variant="secondary" size="xs" icon={X} onClick={removeHoliday} disabled={holidayForm.saving} loading={holidayForm.saving} className="max-sm:h-9">
                      Remove
                    </Button>
                  )}
                </div>
                {holidayForm.error && <p role="alert" className="mt-1.5 text-xs font-medium text-danger-700">{holidayForm.error}</p>}
              </div>
            ) : isPrivileged && !selectedIsPast ? (
              holidayForm.open && holidayForm.date === selectedDate ? (
                <form onSubmit={saveHoliday} className="mt-4 rounded-lg border border-line bg-subtle p-3">
                  <label htmlFor="holiday-name" className={FIELD.label}>Holiday name for {new Date(selectedDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</label>
                  <div className="flex gap-2 max-sm:flex-wrap">
                    <Input
                      id="holiday-name"
                      autoFocus
                      maxLength={120}
                      value={holidayForm.name}
                      onChange={(e) => setHolidayForm((f) => ({ ...f, name: e.target.value, error: '' }))}
                      onKeyDown={(e) => { if (e.key === 'Escape') setHolidayForm({ open: false, name: '', saving: false, error: '' }); }}
                      placeholder="e.g. Diwali, Office maintenance"
                      className="min-w-0 flex-1 max-sm:basis-full"
                    />
                    <Button type="submit" icon={Check} disabled={holidayForm.saving} loading={holidayForm.saving} className="max-sm:h-11 max-sm:flex-1">
                      Save
                    </Button>
                    <IconButton icon={X} label="Cancel" variant="secondary" className="max-sm:h-11 max-sm:w-11" onClick={() => setHolidayForm({ open: false, name: '', saving: false, error: '' })} />
                  </div>
                  <p className={FIELD.hint}>No one will be able to punch in on this day.</p>
                  {holidayForm.error && <p role="alert" className={FIELD.error}>{holidayForm.error}</p>}
                </form>
              ) : (
                <Button
                  variant="secondary"
                  icon={Flag}
                  onClick={() => setHolidayForm({ open: true, date: selectedDate, name: '', saving: false, error: '' })}
                  className="mt-4 w-full border-dashed max-sm:h-11"
                >
                  Mark {selectedDate === localToday ? 'today' : 'this day'} as a holiday
                </Button>
              )
            ) : null}

            {/* Status tabs */}
            <Segmented
              fluid
              label="Filter by status"
              value={statusTab}
              onChange={setStatusTab}
              className="mt-4"
              options={[
                { value: 'all', label: 'All', count: dailyDetails.totalActive },
                { value: 'present', label: 'Present', count: dailyDetails.presentCount },
                { value: 'absent', label: 'Absent', count: dailyDetails.absentCount }
              ]}
            />

            <div className="mt-3 flex gap-2">
              <label className="relative block min-w-0 flex-1">
                <span className="sr-only">Search employees</span>
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                <Input type="search" placeholder="Search name, ID or email…" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-8 max-sm:h-11" />
              </label>
              <label className="sr-only" htmlFor="att-role">Role</label>
              <div className="w-32 shrink-0">
                <Select id="att-role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="max-sm:h-11">
                  <option value="all">All roles</option>
                  <option value="Staff">Staff</option>
                  <option value="Intern">Intern</option>
                  <option value="Accountant">Accountant</option>
                  <option value="HR">HR</option>
                </Select>
              </div>
            </div>
          </div>

          <div className={cn('max-h-[560px] overflow-y-auto overscroll-contain transition-opacity lg:max-h-none lg:min-h-0 lg:flex-1', loadingDaily && dailyDetails.totalActive && 'opacity-60')} aria-busy={loadingDaily}>
            {loadingDaily && !dailyDetails.totalActive ? (
              <SkeletonRows rows={6} className="p-5" />
            ) : totalFilteredCount === 0 ? (
              <EmptyState compact icon={Search} title="No one matches these filters." />
            ) : (
              <ul className="divide-y divide-line">
                {(statusTab === 'all' || statusTab === 'present') && filteredPresent.map((p) => {
                  const empUserId = p.user_id || p.id;
                  const on = selectedEmployeeId === empUserId;
                  const late = isLateRow(p);
                  return (
                    <li key={p.id || empUserId} className={cn('transition-colors', on ? 'bg-brand-50/70' : 'hover:bg-subtle')}>
                      <div className="flex items-center gap-3 px-5 py-3 max-sm:px-4">
                        {p.daily_punch_in_photo_url ? (
                          <button type="button" onClick={() => openPreview(p, p.daily_punch_in_photo_url)} aria-label={`View check-in photo of ${p.full_name}`} className="relative h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-lg ring-1 ring-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
                            <ProtectedImage src={p.daily_punch_in_photo_url} alt="" className="h-full w-full object-cover" fallback={<span className="flex h-full w-full items-center justify-center bg-brand-50 text-xs font-semibold text-brand-600">{p.full_name?.charAt(0) || 'U'}</span>} />
                            <span className="absolute bottom-0.5 right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-surface/90"><Camera size={8} className="text-ink-2" aria-hidden="true" /></span>
                          </button>
                        ) : (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-50 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-100">
                            <ProtectedAvatar src={p.avatar_url} alt={p.full_name} fallback={p.full_name?.charAt(0)} className="h-full w-full object-cover" />
                          </span>
                        )}
                        <button type="button" onClick={() => handleSelectEmployee(empUserId)} aria-pressed={on} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
                          <span className="min-w-0 flex-1">
                            <span className={cn('block truncate text-sm font-medium', on ? 'text-brand-600' : 'text-ink')}>{p.full_name}</span>
                            <span className="block truncate text-xs text-ink-3">{p.role}{p.employee_id ? ` · ${p.employee_id}` : ''}</span>
                          </span>
                          <span className="flex shrink-0 flex-col items-end gap-1 text-right">
                            {p.ignoredForHoliday ? (
                              <Badge tone="neutral" size="xs" dot title="Checked in before this day was marked as a holiday — not counted">Not counted</Badge>
                            ) : (
                              <Badge tone={late ? 'warning' : 'success'} size="xs" dot>
                                {p.status_detail === 'OutOfTime' ? 'Out of time' : late ? 'Late' : 'Present'}
                              </Badge>
                            )}
                            <span className="whitespace-nowrap text-[11px] tabular-nums text-ink-3 max-sm:max-w-[8.5rem] max-sm:whitespace-normal">
                              {formatToIST12h(p.check_in_time)} – {formatToIST12h(p.check_out_time)}{p.working_hours ? ` · ${p.working_hours} h` : ''}
                            </span>
                          </span>
                        </button>
                      </div>
                    </li>
                  );
                })}

                {(statusTab === 'all' || statusTab === 'absent') && filteredAbsent.map((ab) => {
                  const on = selectedEmployeeId === ab.id;
                  return (
                    <li key={ab.id} className={cn('transition-colors', on ? 'bg-brand-50/70' : 'hover:bg-subtle')}>
                      <button type="button" onClick={() => handleSelectEmployee(ab.id)} aria-pressed={on} className="flex w-full cursor-pointer items-center gap-3 px-5 py-3 max-sm:px-4 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-xs font-semibold text-ink-3 ring-1 ring-inset ring-line grayscale">
                          <ProtectedAvatar src={ab.avatar_url} alt={ab.full_name} fallback={ab.full_name?.charAt(0)} className="h-full w-full object-cover" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn('block truncate text-sm font-medium', on ? 'text-brand-600' : 'text-ink-2')}>{ab.full_name}</span>
                          <span className="block truncate text-xs text-ink-3">{ab.role}{ab.employee_id ? ` · ${ab.employee_id}` : ''}</span>
                        </span>
                        <Badge tone={selectedIsSunday ? 'neutral' : selectedHoliday ? 'brand' : 'danger'} size="xs" dot>{selectedIsSunday ? 'Off' : selectedHoliday ? 'Holiday' : 'Absent'}</Badge>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
      </div>

      {/* ================= Photo inspection modal ================= */}
      {previewModal.isOpen && previewModal.punch && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setPreviewModal({ isOpen: false, punch: null }); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="att-preview-title" className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-lg sm:rounded-card">
            <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><ShieldCheck size={18} /></span>
                <div className="min-w-0">
                  <h3 id="att-preview-title" className="truncate text-base font-medium leading-6 tracking-[-0.01em] text-ink">{previewModal.punch.full_name}</h3>
                  <p className="mt-0.5 truncate text-[13px] text-ink-3">Face-verified check-in{previewModal.punch.employee_id ? ` · ${previewModal.punch.employee_id}` : ''}</p>
                </div>
              </div>
              <IconButton icon={X} label="Close" size="sm" autoFocus onClick={() => setPreviewModal({ isOpen: false, punch: null })} />
            </div>
            {(() => {
              const punch = previewModal.punch;
              const canEdit = isPrivileged && Boolean(punch.attendance_id || punch.id);
              const currentStatus = isLateRow(punch) ? 'Late' : 'Present';
              const timeChanged = Boolean(adjust.time) && adjust.time !== toISTHm(punch.punch_in_time);
              const statusChanged = adjust.status !== currentStatus;
              const dirty = timeChanged || statusChanged;
              const cell = 'rounded-lg border px-3 py-2.5 transition-colors';
              return (
                <form onSubmit={saveAdjustment} className="flex min-h-0 flex-1 flex-col">
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                    <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-line bg-brand-900">
                      <ProtectedImage src={punch.photo_url} alt={`Check-in photo of ${punch.full_name}`} className="h-full w-full object-contain" fallback={<div className="flex h-full w-full items-center justify-center text-xs text-brand-200">No photo available</div>} />
                      <Badge tone="success" size="xs" icon={ScanFace} className="absolute bottom-3 left-3">Verified at punch-in</Badge>
                    </div>

                    <dl className="mt-4 grid grid-cols-1 gap-3 min-[400px]:grid-cols-3">
                      <div className={cn(cell, 'border-line bg-subtle')}>
                        <dt className="text-xs font-medium text-ink-3">Role</dt>
                        <dd className="mt-1 text-sm font-semibold text-ink">{punch.role || '—'}</dd>
                      </div>
                      <div className={cn(cell, timeChanged ? 'border-brand-200 bg-brand-50' : 'border-line bg-subtle')}>
                        <dt><label htmlFor="adj-time" className="text-xs font-medium text-ink-3">Time (IST)</label></dt>
                        <dd className="mt-1">
                          {canEdit ? (
                            <input
                              id="adj-time"
                              type="time"
                              value={adjust.time}
                              onChange={(e) => setAdjust((x) => ({ ...x, time: e.target.value, error: '', saved: '' }))}
                              title="Click to change the punch-in time"
                              className={cn(FIELD.input, 'h-11 cursor-pointer px-1.5 font-mono text-[13px] font-semibold tabular-nums sm:h-8')}
                            />
                          ) : (
                            <span className="font-mono text-sm font-semibold text-ink">{formatToIST12h(punch.punch_in_time || punch.check_in_time || punch.daily_photo_timestamp)}</span>
                          )}
                        </dd>
                      </div>
                      <div className={cn(cell, statusChanged ? 'border-brand-200 bg-brand-50' : 'border-line bg-subtle')}>
                        <dt><label htmlFor="adj-status" className="text-xs font-medium text-ink-3">Status</label></dt>
                        <dd className="mt-1">
                          {canEdit ? (
                            <select
                              id="adj-status"
                              value={adjust.status}
                              onChange={(e) => setAdjust((x) => ({ ...x, status: e.target.value, error: '', saved: '' }))}
                              title="Click to change the status"
                              className={cn(FIELD.select, 'h-11 px-1.5 pr-6 text-[13px] font-semibold sm:h-8', adjust.status === 'Late' ? 'text-warning-700' : 'text-success-700')}
                            >
                              <option value="Present">On time</option>
                              <option value="Late">Late</option>
                            </select>
                          ) : (
                            <Badge dot tone={currentStatus === 'Late' ? 'warning' : 'success'}>{currentStatus === 'Late' ? 'Late' : 'On time'}</Badge>
                          )}
                        </dd>
                      </div>
                    </dl>

                    {canEdit && !dirty && !adjust.error && !adjust.saved && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-3">
                        <Pencil size={12} className="shrink-0 text-brand-500" aria-hidden="true" />
                        Change the time or status above, then save.
                      </p>
                    )}
                  </div>

                  {canEdit && (dirty || adjust.error || adjust.saved) && (
                    <div className="flex shrink-0 flex-col gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      <p className="min-w-0 text-[13px]" aria-live="polite">
                        {adjust.error
                          ? <span role="alert" className="font-medium text-danger-700">{adjust.error}</span>
                          : adjust.saved && !dirty
                            ? <span className="font-medium text-success-700">{adjust.saved}</span>
                            : <span className="text-ink-3">Unsaved change{timeChanged && statusChanged ? 's' : ''}</span>}
                      </p>
                      {dirty && (
                        <div className="flex flex-col-reverse gap-2 sm:flex-row [&>*]:max-sm:h-11 [&>*]:max-sm:w-full">
                          <Button variant="secondary" size="sm" onClick={() => setAdjust((x) => ({ ...x, time: toISTHm(punch.punch_in_time), status: currentStatus, error: '' }))}>Cancel</Button>
                          <Button type="submit" size="sm" icon={Check} disabled={adjust.saving} loading={adjust.saving}>Save</Button>
                        </div>
                      )}
                    </div>
                  )}
                </form>
              );
            })()}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
