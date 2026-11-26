import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Calendar as CalendarIcon, Clock, Users, UserX, CheckCircle, 
  MapPin, Cpu, Globe, ChevronLeft, ChevronRight, CheckSquare, 
  FileText, AlertCircle, Loader2, Sparkles, UserCheck, CheckCircle2,
  Flag, Award, Info, Search, Filter, User, Camera, ScanFace,
  Maximize2, X, ShieldCheck, Activity, Eye, Radio, ChevronDown,
  XCircle, Check, Briefcase, CalendarDays, Laptop, RotateCcw
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar, ProtectedImage } from '../../utils/fileClient';
import { IST_TIMEZONE, formatISTTime12h } from '../../utils/timezone';

function formatToIST12h(timeVal) {
  return formatISTTime12h(timeVal);
}

export default function AttendanceLog() {
  const { user, token } = useAuth();
  const { themeConfig } = useTheme();

  const isAdmin = user?.role === 'Admin';
  const isPrivileged = user?.role === 'Admin' || user?.role === 'HR';

  const [currentMonth, setCurrentMonth] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]); // YYYY-MM-DD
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

  const [statusTab, setStatusTab] = useState('all'); // 'all' | 'present' | 'absent'
  const [roleFilter, setRoleFilter] = useState('all'); // 'all' | 'Staff' | 'Intern'
  const [searchQuery, setSearchQuery] = useState('');

  const [loadingCalendar, setLoadingCalendar] = useState(true);
  const [loadingDaily, setLoadingDaily] = useState(true);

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

  const fetchTodayPunchIns = async () => {
    setLoadingTodayPunchIns(true);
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

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-7xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-blue-400/15 via-indigo-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <CalendarIcon size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Workforce Attendance & National Calendar
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Calendar Attendance & Holiday Log
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Click any Employee or Intern from the right-side console to view their complete individual monthly attendance directly across the calendar.
          </p>
        </div>

        {/* Interactive Month Navigator & Specific Date Picker */}
        <div className="flex flex-wrap items-center gap-3 relative z-10">
          
          {/* Shift Month Navigator */}
          <div className="flex items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
            <button 
              type="button"
              onClick={handlePrevMonth} 
              className="p-1.5 rounded-xl hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              title="Previous Month"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="font-mono text-xs font-black text-slate-950 px-2 min-w-[80px] text-center">
              {new Date(currentMonth + '-01').toLocaleString('default', { month: 'short', year: 'numeric' })}
            </span>
            <button 
              type="button"
              onClick={handleNextMonth} 
              className="p-1.5 rounded-xl hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              title="Next Month"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          {/* Specific Date Picker */}
          <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-bold text-slate-500">Pick Date:</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent border-0 font-bold text-xs text-slate-900 focus:outline-none cursor-pointer"
            />
          </div>

        </div>
      </div>

      {/* ========================================================================= */}
      {/* ADMIN & HR DASHBOARD: TODAY'S PUNCH-IN BIOMETRIC PHOTO SHOWCASE SECTION     */}
      {/* ========================================================================= */}
      {isPrivileged && (
        <div className="vibrant-glass-card p-6 sm:p-8 space-y-6 relative overflow-hidden border border-sky-100 shadow-xl shadow-sky-500/5">
          {/* Ambient Glow */}
          <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-bl from-sky-400/10 via-indigo-400/5 to-transparent rounded-full blur-3xl pointer-events-none"></div>

          {/* Section Title & Real-Time Status Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10 pb-4 border-b border-slate-100/90">
            <div className="flex items-center gap-3">
              <div 
                className="p-3 rounded-2xl shadow-sm text-white flex items-center justify-center"
                style={{ background: themeConfig.gradient }}
              >
                <Camera size={22} className="stroke-[2.2]" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-black text-slate-950 tracking-tight">
                    Today's Punch-In
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-sky-100 text-sky-800 border border-sky-200">
                    Live Photo Stream
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Verified facial recognition frames captured during today's successful staff & intern check-ins.
                </p>
              </div>
            </div>

            {/* Live SSE Telemetry Indicator */}
            <div className="flex items-center gap-3 self-start sm:self-auto">
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-white border border-slate-200 shadow-xs">
                <span className={`w-2.5 h-2.5 rounded-full ${sseConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'}`}></span>
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                  {sseConnected ? 'Live Real-Time Active' : 'Connecting Stream...'}
                </span>
              </div>

              <div className="px-3.5 py-1.5 rounded-2xl bg-slate-950 text-white font-mono text-xs font-black shadow-xs">
                <span>{todayPunchIns.length} Punched In Today</span>
              </div>
            </div>
          </div>

          {/* Cards Grid */}
          {loadingTodayPunchIns ? (
            <div className="py-16 text-center text-slate-400 font-bold">
              <Loader2 size={28} className="animate-spin mx-auto mb-3 text-sky-600" />
              <span>Fetching today's biometric punch-in captures...</span>
            </div>
          ) : todayPunchIns.length === 0 ? (
            <div className="py-14 text-center p-8 rounded-3xl bg-slate-50/60 border border-dashed border-slate-200 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center justify-center mx-auto text-slate-400">
                <ScanFace size={28} />
              </div>
              <div className="max-w-md mx-auto">
                <h4 className="text-sm font-black text-slate-800">
                  No personnel have punched in today.
                </h4>
                <p className="text-xs text-slate-500 mt-1 font-medium leading-relaxed">
                  Verified camera frames will appear here in real-time the moment an authorized employee (Staff, Intern, Accountant, or HR) completes biometric face verification and punch-in.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {todayPunchIns.map((item) => {
                const isLate = item.status === 'Late';

                return (
                  <div
                    key={item.photo_id || item.user_id}
                    className="group relative bg-white rounded-3xl border border-slate-200/90 shadow-md hover:shadow-xl hover:border-sky-300 transition-all duration-300 overflow-hidden flex flex-col justify-between"
                  >
                    {/* Live Camera Frame Container */}
                    <div className="relative aspect-4/3 bg-slate-950 overflow-hidden">
                      <ProtectedImage
                        src={item.photo_url}
                        alt={`${item.full_name}'s Punch-In Capture`}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        fallback={
                          <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs font-mono">
                            No Frame
                          </div>
                        }
                      />

                      {/* Top Badges Overlay */}
                      <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between pointer-events-none">
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider backdrop-blur-md shadow-xs ${
                          item.role === 'Intern' 
                            ? 'bg-purple-600/90 text-white border border-purple-400/40' 
                            : item.role === 'Accountant'
                              ? 'bg-emerald-600/90 text-white border border-emerald-400/40'
                              : item.role === 'HR'
                                ? 'bg-rose-600/90 text-white border border-rose-400/40'
                                : 'bg-blue-600/90 text-white border border-blue-400/40'
                        }`}>
                          {item.role}
                        </span>

                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider backdrop-blur-md shadow-xs ${
                          isLate
                            ? 'bg-amber-500/90 text-white border border-amber-300/40'
                            : 'bg-emerald-600/90 text-white border border-emerald-400/40'
                        }`}>
                          {isLate ? 'Late' : 'On Time'}
                        </span>
                      </div>

                      {/* Click-to-Zoom Action Overlay */}
                      <button
                        type="button"
                        onClick={() => {
                          const punchTime = item.punch_in_time || item.check_in_time || item.daily_photo_timestamp || null;
                          setPreviewModal({ 
                            isOpen: true, 
                            punch: { 
                              ...item, 
                              punch_in_time: punchTime, 
                              check_in_time: punchTime 
                            } 
                          });
                        }}
                        className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 flex items-center justify-center gap-2 text-white font-bold text-xs backdrop-blur-xs transition-opacity cursor-pointer"
                      >
                        <Maximize2 size={16} />
                        <span>Inspect Frame</span>
                      </button>

                      {/* Bottom Live Watermark inside frame */}
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-950/75 backdrop-blur-md text-[9px] font-mono font-bold text-emerald-400 flex items-center gap-1 border border-white/10">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping"></span>
                          <span>Verified Live</span>
                        </span>
                        <span className="text-[9px] font-mono text-white/80 bg-slate-950/70 backdrop-blur-md px-1.5 py-0.5 rounded">
                          {formatToIST12h(item.punch_in_time)}
                        </span>
                      </div>
                    </div>

                    {/* Personnel Info Footer */}
                    <div className="p-4 space-y-2.5 bg-gradient-to-b from-white to-slate-50/60">
                      <div>
                        <h4 className="text-sm font-black text-slate-950 truncate" title={item.full_name}>
                          {item.full_name}
                        </h4>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[11px] font-mono font-bold text-slate-500 truncate">
                            {item.employee_id || 'ID N/A'}
                          </span>
                          {item.designation && (
                            <>
                              <span className="text-slate-300">•</span>
                              <span className="text-[11px] text-slate-500 truncate font-medium">
                                {item.designation}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-xs">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                          <Clock size={11} className="text-slate-500" />
                          <span>Punch-In Time</span>
                        </span>
                        <span className="font-mono font-black text-slate-900">
                          {formatToIST12h(item.punch_in_time)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MAIN LAYOUT: LEFT CALENDAR (7 COLS) + RIGHT EMPLOYEE CONSOLE (5 COLS)     */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* ======================================================================= */}
        {/* LEFT COLUMN: INTERACTIVE CALENDAR + SELECTED EMPLOYEE MONTHLY TOTALS    */}
        {/* ======================================================================= */}
        <div className="lg:col-span-7 space-y-6">
          
          <div className="vibrant-glass-card p-6 sm:p-8 space-y-4">
            {/* Header & Mode Status */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                    {selectedEmployeeId ? 'Individual Attendance Calendar' : 'Workforce Overview Grid'}
                  </span>
                  {selectedEmployeeId && (
                    <span className="px-2 py-0.2 rounded-full text-[9px] font-black uppercase bg-blue-100 text-blue-800 border border-blue-200 shadow-2xs">
                      Filtered: {selectedMember?.full_name || 'Selected Employee'}
                    </span>
                  )}
                </div>

                <h2 className="text-base font-black text-slate-950 mt-0.5">
                  {selectedEmployeeId 
                    ? `${selectedMember?.full_name || 'Employee'}'s ${new Date(currentMonth + '-01').toLocaleString('default', { month: 'long', year: 'numeric' })} Attendance`
                    : `${new Date(currentMonth + '-01').toLocaleString('default', { month: 'long', year: 'numeric' })} Presence Grid`
                  }
                </h2>
              </div>

              {/* Legend & Clear Filter Button */}
              <div className="flex flex-wrap items-center gap-2.5 text-xs font-bold">
                <span className="flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200/60 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Present
                </span>
                
                {selectedEmployeeId && (
                  <span className="flex items-center gap-1 text-rose-700 bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-200/60 shadow-2xs">
                    <span className="w-2 h-2 rounded-full bg-rose-500"></span> Absent
                  </span>
                )}

                <span className="flex items-center gap-1 text-amber-800 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200/60 shadow-2xs">
                  <span className="w-2 h-2 rounded-full bg-amber-500"></span> Holiday
                </span>

                {selectedEmployeeId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedEmployeeId(null);
                      setUserCalendarData(null);
                    }}
                    className="flex items-center gap-1 text-[11px] text-slate-600 hover:text-slate-950 bg-white hover:bg-slate-100 px-2.5 py-1 rounded-xl border border-slate-200 transition-colors cursor-pointer shadow-2xs ml-1"
                    title="Reset to All Workforce Overview"
                  >
                    <RotateCcw size={12} />
                    <span>View All</span>
                  </button>
                )}
              </div>
            </div>

            {/* Day of Week Headers */}
            <div className="grid grid-cols-7 text-center font-black text-[11px] text-slate-400 uppercase tracking-wider py-1">
              <span>Sun</span>
              <span>Mon</span>
              <span>Tue</span>
              <span>Wed</span>
              <span>Thu</span>
              <span>Fri</span>
              <span>Sat</span>
            </div>

            {/* Calendar Day Tiles */}
            {loadingCalendar || (selectedEmployeeId && loadingUserCalendar) ? (
              <div className="py-24 text-center text-slate-400 font-bold">
                <Loader2 size={32} className="animate-spin mx-auto mb-2 text-blue-600" />
                <span>Loading calendar attendance records...</span>
              </div>
            ) : (
              <div className="grid grid-cols-7 gap-2">
                {daysGrid.map((item, idx) => {
                  if (!item) {
                    return <div key={`blank-${idx}`} className="h-16 sm:h-20 rounded-2xl bg-slate-50/40"></div>;
                  }

                  const isSelected = selectedDate === item.dateStr;
                  const holiday = holidays[item.dateStr];

                  // =================================================================
                  // INDIVIDUAL EMPLOYEE MODE: DIRECT GREEN / RED CELL VISUALIZATION
                  // =================================================================
                  if (selectedEmployeeId) {
                    const dayData = userCalendarData?.days?.[item.dateStr];
                    const isPresent = dayData?.isPresent;
                    const isAbsent = dayData?.isAbsent;
                    const isLeave = dayData?.status === 'Leave';
                    const isWeekend = dayData?.isWeekend;
                    const isHoliday = !!(dayData?.holiday || holiday);
                    const isLate = dayData?.isLate ?? (dayData?.status_detail === 'Late' || dayData?.status === 'Late' || dayData?.status_detail === 'OutOfTime');

                    return (
                      <div
                        key={item.dateStr}
                        onClick={() => setSelectedDate(item.dateStr)}
                        className={`min-h-[64px] sm:h-20 p-1.5 sm:p-2 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between relative overflow-hidden ${
                          isSelected 
                            ? 'ring-2 ring-blue-500 shadow-md bg-white border-blue-400 scale-102 z-10' 
                            : isPresent
                              ? 'bg-emerald-100/90 border-emerald-400 text-emerald-950 hover:bg-emerald-200/80 shadow-2xs'
                              : isAbsent
                                ? 'bg-rose-100/90 border-rose-400 text-rose-950 hover:bg-rose-200/80 shadow-2xs'
                                : isHoliday
                                  ? 'bg-amber-100/90 border-amber-400 text-amber-950 hover:bg-amber-200/80 shadow-2xs'
                                  : isLeave
                                    ? 'bg-indigo-100/90 border-indigo-400 text-indigo-950 hover:bg-indigo-200/80 shadow-2xs'
                                    : isWeekend
                                      ? 'bg-slate-100/70 border-slate-200/80 text-slate-400 hover:bg-slate-100'
                                      : 'bg-white/80 border-slate-200/80 hover:bg-white hover:border-slate-300'
                        }`}
                      >
                        {/* Tile Header: Day Number & Status Dot */}
                        <div className="flex items-center justify-between">
                          <span className={`text-xs font-mono font-black ${
                            isSelected 
                              ? 'text-blue-600' 
                              : isPresent 
                                ? 'text-emerald-950' 
                                : isAbsent 
                                  ? 'text-rose-950' 
                                  : isHoliday 
                                    ? 'text-amber-950' 
                                    : isLeave 
                                      ? 'text-indigo-950' 
                                      : 'text-slate-600'
                          }`}>
                            {item.dayNumber}
                          </span>
                          
                          <div className="flex items-center gap-1">
                            {isHoliday && (
                              <span className="text-[10px]" title={`Indian Public Holiday: ${dayData?.holiday?.name || holiday?.name}`}>🇮🇳</span>
                            )}
                            {isPresent && (
                              <span className="w-2 h-2 rounded-full bg-emerald-600 shadow-xs" title={isLate ? 'Late Punch-In' : 'Present'}></span>
                            )}
                            {isAbsent && (
                              <span className="w-2 h-2 rounded-full bg-rose-600 shadow-xs" title="Absent"></span>
                            )}
                            {isLeave && (
                              <span className="w-2 h-2 rounded-full bg-indigo-600 shadow-xs" title="Approved Leave"></span>
                            )}
                          </div>
                        </div>

                        {/* Tile Body: Status Badge / Info */}
                        <div className="mt-auto">
                          {isPresent ? (
                            <div className="space-y-0.5">
                              <span className={`text-[8px] sm:text-[9px] font-black px-1.5 py-0.5 rounded block truncate text-center leading-tight shadow-2xs ${
                                isLate 
                                  ? 'bg-amber-300/90 text-amber-950 border border-amber-400/60' 
                                  : 'bg-emerald-300/90 text-emerald-950 border border-emerald-400/60'
                              }`}>
                                {dayData?.status_detail === 'OutOfTime' ? 'Out of Time' : (isLate ? 'Late' : 'Present')}
                              </span>
                              {dayData?.check_in_time && (
                                <span className="hidden sm:block text-[8px] font-mono text-emerald-900 font-bold truncate text-center">
                                  {formatToIST12h(dayData.check_in_time)}
                                </span>
                              )}
                            </div>
                          ) : isAbsent ? (
                            <span className="text-[8px] sm:text-[9px] font-black text-rose-950 bg-rose-300/90 border border-rose-400/60 px-1.5 py-0.5 rounded block truncate text-center leading-tight shadow-2xs">
                              Absent
                            </span>
                          ) : isHoliday ? (
                            <span className="text-[8px] font-black text-amber-950 bg-amber-300/90 border border-amber-400/60 px-1 py-0.5 rounded block truncate text-center leading-tight shadow-2xs">
                              {dayData?.holiday?.name || holiday?.name}
                            </span>
                          ) : isLeave ? (
                            <span className="text-[8px] sm:text-[9px] font-black text-indigo-950 bg-indigo-300/90 border border-indigo-400/60 px-1 py-0.5 rounded block truncate text-center leading-tight shadow-2xs">
                              Leave
                            </span>
                          ) : isWeekend ? (
                            <span className="text-[8px] font-bold text-slate-400 block text-center truncate">
                              Weekend
                            </span>
                          ) : (
                            <span className="text-[9px] font-mono text-slate-300 text-center block">--</span>
                          )}
                        </div>
                      </div>
                    );
                  }

                  // =================================================================
                  // ALL WORKFORCE OVERVIEW MODE: COMPANY COUNTS PER DAY
                  // =================================================================
                  const summary = calendarSummary[item.dateStr];
                  const presentCount = typeof summary === 'number' ? summary : (summary?.present_count || 0);
                  const hasAttendance = presentCount > 0;

                  return (
                    <div
                      key={item.dateStr}
                      onClick={() => setSelectedDate(item.dateStr)}
                      className={`min-h-[64px] sm:h-20 p-1.5 sm:p-2 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between relative overflow-hidden ${
                        isSelected 
                          ? 'ring-2 ring-blue-500 shadow-md bg-white border-blue-400 scale-102 z-10' 
                          : holiday
                            ? 'bg-amber-50/70 border-amber-300 hover:bg-amber-100/60'
                            : 'bg-white/80 border-slate-200/80 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className={`text-xs font-mono font-black ${
                          isSelected ? 'text-blue-600' : holiday ? 'text-amber-800' : 'text-slate-700'
                        }`}>
                          {item.dayNumber}
                        </span>
                        
                        <div className="flex items-center gap-1">
                          {holiday && (
                            <span className="text-[9px]" title={`Indian Public Holiday: ${holiday.name}`}>🇮🇳</span>
                          )}
                          {hasAttendance && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-xs"></span>
                          )}
                        </div>
                      </div>

                      {holiday ? (
                        <span className="text-[8px] font-black text-amber-800 truncate block bg-amber-200/60 px-1 py-0.5 rounded leading-tight">
                          {holiday.name}
                        </span>
                      ) : (
                        <div className="text-[10px] font-mono text-right">
                          {hasAttendance ? (
                            <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.2 rounded-md">
                              {presentCount} In
                            </span>
                          ) : (
                            <span className="text-slate-300 font-medium">--</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ========================================================================= */}
          {/* MONTH-SPECIFIC TOTALS DIRECTLY BELOW THE CALENDAR                          */}
          {/* Represents strictly: SELECTED EMPLOYEE + CURRENTLY DISPLAYED MONTH        */}
          {/* ========================================================================= */}
          {selectedEmployeeId && (
            <div className="vibrant-glass-card p-6 space-y-4 border border-blue-200/90 shadow-xl shadow-blue-500/5 animate-in fade-in duration-300">
              
              {/* Selected Employee Banner Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-black text-base shrink-0 overflow-hidden shadow-md">
                    <ProtectedAvatar
                      src={selectedMember?.avatar_url}
                      alt={selectedMember?.full_name}
                      fallback={selectedMember?.full_name?.charAt(0) || 'U'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                      Selected Employee
                    </span>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-black text-slate-950">
                        {selectedMember?.full_name || 'Selected Employee'}
                      </h3>
                      <span className={`px-2 py-0.2 rounded-md text-[9px] font-black uppercase tracking-wider ${
                        selectedMember?.role === 'Intern'
                          ? 'bg-purple-100 text-purple-800 border border-purple-200'
                          : 'bg-blue-100 text-blue-800 border border-blue-200'
                      }`}>
                        {selectedMember?.role}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mt-0.5">
                      <span className="font-mono font-bold text-slate-700">{selectedMember?.employee_id || 'ID N/A'}</span>
                      {selectedMember?.designation && (
                        <>
                          <span>•</span>
                          <span>{selectedMember.designation}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white font-mono text-xs font-black shadow-xs self-start sm:self-auto">
                  <span>{new Date(currentMonth + '-01').toLocaleString('default', { month: 'long', year: 'numeric' })} Totals</span>
                </div>
              </div>

              {/* Exact Month-Specific Present & Absent Metric Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                
                {/* Total Present */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-50 to-emerald-100/60 border border-emerald-300 shadow-sm space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                      Total Present
                    </span>
                    <div className="p-1 rounded-lg bg-emerald-200 text-emerald-900">
                      <CheckCircle2 size={15} />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-emerald-950 font-mono">
                      {userCalendarData?.totalPresent ?? 0}
                    </span>
                    <span className="text-xs font-bold text-emerald-800">Days</span>
                  </div>
                  <span className="text-[10px] text-emerald-700 font-medium block">
                    Verified {new Date(currentMonth + '-01').toLocaleString('default', { month: 'short' })} check-ins
                  </span>
                </div>

                {/* Total Absent */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-50 to-rose-100/60 border border-rose-300 shadow-sm space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-rose-800">
                      Total Absent
                    </span>
                    <div className="p-1 rounded-lg bg-rose-200 text-rose-900">
                      <UserX size={15} />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-rose-950 font-mono">
                      {userCalendarData?.totalAbsent ?? 0}
                    </span>
                    <span className="text-xs font-bold text-rose-800">Days</span>
                  </div>
                  <span className="text-[10px] text-rose-700 font-medium block">
                    Working days unrecorded
                  </span>
                </div>

                {/* Approved Leaves */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-50 to-indigo-100/60 border border-indigo-300 shadow-sm space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-800">
                      Approved Leaves
                    </span>
                    <div className="p-1 rounded-lg bg-indigo-200 text-indigo-900">
                      <CalendarIcon size={15} />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-indigo-950 font-mono">
                      {userCalendarData?.totalLeaves ?? 0}
                    </span>
                    <span className="text-xs font-bold text-indigo-800">Days</span>
                  </div>
                  <span className="text-[10px] text-indigo-700 font-medium block">
                    HR-approved time off
                  </span>
                </div>

                {/* Total Working Days */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-50 to-slate-100/60 border border-slate-300 shadow-sm space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                      Working Days
                    </span>
                    <div className="p-1 rounded-lg bg-slate-200 text-slate-700">
                      <Briefcase size={15} />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-slate-950 font-mono">
                      {userCalendarData?.totalWorkingDays ?? 0}
                    </span>
                    <span className="text-xs font-bold text-slate-700">Days</span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-medium block">
                    Excl. weekends & holidays
                  </span>
                </div>

              </div>

            </div>
          )}

        </div>

        {/* ======================================================================= */}
        {/* RIGHT COLUMN: EXISTING EMPLOYEE / INTERN CONSOLE                        */}
        {/* Clicking ANY employee card connects immediately to the Left Calendar   */}
        {/* ======================================================================= */}
        <div className="lg:col-span-5 vibrant-glass-card p-6 sm:p-8 space-y-4 flex flex-col justify-between">
          <div className="space-y-3.5">
            
            {/* Console Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  Employee Console
                </span>
                <h3 className="text-base font-black text-slate-950">
                  {new Date(selectedDate).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                </h3>
              </div>

              <div className="flex gap-2">
                <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-2xs">
                  {dailyDetails.presentCount} Present
                </span>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-rose-100 text-rose-800 border border-rose-200 shadow-2xs">
                  {dailyDetails.absentCount} Absent
                </span>
              </div>
            </div>

            {/* Indian Public Holiday Banner */}
            {selectedHoliday && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1 shadow-2xs">
                <div className="flex items-center gap-1.5 font-black text-amber-900">
                  <span className="text-base">🇮🇳</span>
                  <span>National / Public Holiday: {selectedHoliday.name}</span>
                </div>
                <p className="text-[11px] text-amber-800 font-medium">
                  {selectedHoliday.type} observed across India. Official office holiday.
                </p>
              </div>
            )}

            {/* Helper Tip */}
            <div className="p-2.5 rounded-2xl bg-sky-50/80 border border-sky-200/80 text-sky-950 text-xs flex items-center justify-between">
              <span className="text-[11px] font-medium text-sky-800 flex items-center gap-1.5">
                <Sparkles size={13} className="text-sky-600 shrink-0" />
                <span>Click any employee below to visualize their calendar.</span>
              </span>
              {selectedEmployeeId && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEmployeeId(null);
                    setUserCalendarData(null);
                  }}
                  className="text-[10px] font-black text-sky-700 hover:text-sky-900 underline cursor-pointer shrink-0 ml-2"
                >
                  Clear Selection
                </button>
              )}
            </div>

            {/* Filter Tabs & Search Bar */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                {/* Status Tabs */}
                <div className="flex p-1 bg-slate-100 rounded-xl text-xs font-bold w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setStatusTab('all')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      statusTab === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    All ({dailyDetails.totalActive})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusTab('present')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      statusTab === 'present' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-500 hover:text-emerald-700'
                    }`}
                  >
                    Present ({dailyDetails.presentCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusTab('absent')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      statusTab === 'absent' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-500 hover:text-rose-700'
                    }`}
                  >
                    Absent ({dailyDetails.absentCount})
                  </button>
                </div>

                {/* Role Dropdown */}
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="p-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
                >
                  <option value="all">All Roles</option>
                  <option value="Staff">Staff</option>
                  <option value="Intern">Intern</option>
                  <option value="Accountant">Accountant</option>
                  <option value="HR">HR</option>
                </select>
              </div>

              {/* Search input */}
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search employee by name / ID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:bg-white focus:border-blue-500 transition-all"
                />
              </div>
            </div>

            {/* Existing Attendance Roster List (Clickable to select employee) */}
            <div className="space-y-2.5 mt-2 max-h-[420px] overflow-y-auto pr-1">
              {loadingDaily ? (
                <div className="py-16 text-center text-slate-400 font-bold">
                  <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
                  <span>Loading workforce records...</span>
                </div>
              ) : totalFilteredCount === 0 ? (
                <div className="py-12 text-center text-slate-400 font-medium text-xs">
                  No personnel matching the current search / filter criteria.
                </div>
              ) : (
                <>
                  {/* Present Roster Section */}
                  {(statusTab === 'all' || statusTab === 'present') && filteredPresent.map((p) => {
                    const empUserId = p.user_id || p.id;
                    const isSelected = selectedEmployeeId === empUserId;

                    return (
                      <div 
                        key={p.id || empUserId}
                        onClick={() => handleSelectEmployee(empUserId)}
                        className={`p-3 rounded-2xl transition-all cursor-pointer space-y-2 border ${
                          isSelected
                            ? 'bg-blue-50/90 border-blue-500 ring-2 ring-blue-500/30 shadow-md scale-[1.01]'
                            : 'bg-white border-emerald-200 shadow-2xs hover:border-emerald-300 hover:bg-emerald-50/20'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            {/* Live Biometric Photo (Admin) or Avatar */}
                            <div className="relative w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden border border-emerald-300 shadow-2xs">
                              {p.daily_punch_in_photo_url ? (
                                <div
                                  className="w-full h-full cursor-pointer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const punchTime = p.punch_in_time || p.check_in_time || p.daily_photo_timestamp || null;
                                    setPreviewModal({ 
                                      isOpen: true, 
                                      punch: { 
                                        ...p, 
                                        photo_url: p.daily_punch_in_photo_url,
                                        punch_in_time: punchTime,
                                        check_in_time: punchTime
                                      } 
                                    });
                                  }}
                                >
                                  <ProtectedImage 
                                    src={p.daily_punch_in_photo_url} 
                                    alt="" 
                                    className="w-full h-full object-cover"
                                    fallback={<span>{p.full_name?.charAt(0) || 'U'}</span>}
                                  />
                                </div>
                              ) : (
                                <ProtectedAvatar
                                  src={p.avatar_url}
                                  alt={p.full_name}
                                  fallback={p.full_name?.charAt(0)}
                                  className="w-full h-full object-cover"
                                />
                              )}
                            </div>

                            <div>
                              <div className="flex items-center gap-1.5">
                                <strong className="text-xs font-black text-slate-950 block leading-tight">
                                  {p.full_name}
                                </strong>
                                {isSelected && (
                                  <span className="px-1.5 py-0.2 rounded text-[8px] font-black uppercase bg-blue-600 text-white shadow-2xs">
                                    Calendar Active
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-400 font-mono">
                                {p.role} • {p.employee_id || 'ID N/A'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {p.daily_punch_in_photo_url && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const punchTime = p.punch_in_time || p.check_in_time || p.daily_photo_timestamp || null;
                                  setPreviewModal({ 
                                    isOpen: true, 
                                    punch: { 
                                      ...p, 
                                      photo_url: p.daily_punch_in_photo_url,
                                      punch_in_time: punchTime,
                                      check_in_time: punchTime
                                    } 
                                  });
                                }}
                                className="px-1.5 py-0.5 rounded text-[8px] font-black bg-sky-100 text-sky-800 border border-sky-200 cursor-pointer hover:bg-sky-200"
                              >
                                📷 Photo
                              </button>
                            )}
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                              (p.status === 'Late' || p.isLate || p.status_detail === 'OutOfTime')
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {p.status_detail === 'OutOfTime' ? 'Out of Time' : (p.status || 'Present')}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 pt-1 border-t border-slate-100">
                          <span>In: <strong className="text-slate-800">{formatToIST12h(p.check_in_time)}</strong></span>
                          <span>Out: <strong className="text-slate-800">{formatToIST12h(p.check_out_time)}</strong></span>
                          <span className="text-sky-600 font-bold">{p.working_hours ? `${p.working_hours} hrs` : 'In Progress'}</span>
                        </div>
                      </div>
                    );
                  })}

                  {/* Absent Roster Section */}
                  {(statusTab === 'all' || statusTab === 'absent') && filteredAbsent.map((ab) => {
                    const empUserId = ab.id;
                    const isSelected = selectedEmployeeId === empUserId;

                    return (
                      <div 
                        key={ab.id}
                        onClick={() => handleSelectEmployee(empUserId)}
                        className={`p-3 rounded-2xl transition-all cursor-pointer space-y-1 border ${
                          isSelected
                            ? 'bg-blue-50/90 border-blue-500 ring-2 ring-blue-500/30 shadow-md scale-[1.01]'
                            : 'bg-slate-50/80 border-slate-200 hover:border-slate-300 hover:bg-slate-100/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                              <ProtectedAvatar
                                src={ab.avatar_url}
                                alt={ab.full_name}
                                fallback={ab.full_name?.charAt(0)}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <strong className="text-xs font-bold text-slate-800 block leading-tight">
                                  {ab.full_name}
                                </strong>
                                {isSelected && (
                                  <span className="px-1.5 py-0.2 rounded text-[8px] font-black uppercase bg-blue-600 text-white shadow-2xs">
                                    Calendar Active
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-400 font-mono">{ab.role} • {ab.employee_id}</span>
                            </div>
                          </div>

                          <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-slate-200 text-slate-600 uppercase">
                            {selectedHoliday ? 'Holiday / Off' : 'Absent / Off'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>

          </div>
        </div>

      </div>

      {/* Biometric Frame Inspection Modal */}
      {previewModal.isOpen && previewModal.punch && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden space-y-4">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-sky-50 text-sky-700">
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-950">
                    Biometric Verification Capture
                  </h3>
                  <span className="text-xs font-medium text-slate-500">
                    {previewModal.punch.full_name} ({previewModal.punch.employee_id})
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setPreviewModal({ isOpen: false, punch: null })}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Frame Display */}
            <div className="px-5">
              <div className="relative aspect-4/3 rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 shadow-inner">
                <ProtectedImage
                  src={previewModal.punch.photo_url}
                  alt="Captured Biometric Frame"
                  className="w-full h-full object-contain"
                  fallback={
                    <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs font-mono">
                      No Frame Available
                    </div>
                  }
                />
                <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-xl bg-slate-950/80 backdrop-blur-md text-[10px] font-mono text-emerald-400 border border-white/10 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span>Authenticated Punch-In Frame</span>
                </div>
              </div>
            </div>

            {/* Metadata Summary */}
            <div className="px-5 pb-5 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Role</span>
                <span className="font-black text-slate-900">{previewModal.punch.role}</span>
              </div>

              <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Punch Time</span>
                <span className="font-mono font-black text-slate-900">
                  {(() => {
                    const rawTime = previewModal.punch?.punch_in_time || previewModal.punch?.check_in_time || previewModal.punch?.daily_photo_timestamp;
                    return formatToIST12h(rawTime);
                  })()}
                </span>
              </div>

              <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Status</span>
                <span className={`font-black ${previewModal.punch.status === 'Late' ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {previewModal.punch.status || 'Present'}
                </span>
              </div>
            </div>

          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
