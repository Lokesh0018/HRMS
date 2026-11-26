import React, { useState, useEffect, useRef, useMemo, memo } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  User, DollarSign, Users, LogOut, Briefcase,
  ShieldCheck, LayoutDashboard, ChevronRight, Menu, X,
  CheckSquare, Clock, Trophy, MapPin, ShieldAlert, Award,
  Inbox, Sparkles, Palette, Check, UserPlus, FolderPlus,
  Activity, Settings as SettingsIcon, Calendar,
  PanelLeftClose, PanelLeftOpen
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme, THEMES } from '../context/ThemeContext';
import { useRealtimeEvent } from '../context/WebSocketContext';
import LockoutModal from '../components/modals/LockoutModal';
import FaceEnrollmentModal from '../components/modals/FaceEnrollmentModal';
import { ProtectedAvatar } from '../utils/fileClient';

// Standalone Memoized NavItem Component (Preserves DOM stability and prevents scroll resets)
const NavItem = memo(({
  to,
  aliases = [],
  icon: Icon,
  label,
  end = true,
  isCollapsed = false,
  themeConfig,
  currentPath,
  onItemClick
}) => {
  const isCurrentActive = useMemo(() => {
    if (currentPath === to) return true;
    if (aliases.includes(currentPath)) return true;
    if (!end && to !== '/' && (currentPath.startsWith(to + '/') || currentPath === to)) return true;
    return false;
  }, [currentPath, to, aliases, end]);

  return (
    <NavLink
      to={to}
      end={end}
      title={isCollapsed ? label : undefined}
      onClick={onItemClick}
      className={`group relative flex items-center rounded-2xl transition-all duration-200 cursor-pointer select-none ${
        isCollapsed ? 'justify-center p-3' : 'justify-between px-3.5 py-2.5'
      } ${
        isCurrentActive
          ? 'text-white font-black shadow-lg shadow-sky-500/20 scale-[1.02]'
          : 'text-slate-600 hover:text-slate-950 hover:bg-white/80 font-bold hover:shadow-xs hover:scale-[1.01]'
      }`}
      style={{
        background: isCurrentActive ? themeConfig.gradient : undefined,
        boxShadow: isCurrentActive ? `0 8px 20px -4px ${themeConfig.primary}40` : undefined
      }}
    >
      <div className={`flex items-center gap-3 relative z-10 ${isCollapsed ? 'justify-center' : ''}`}>
        <div
          className={`rounded-xl transition-transform duration-200 ${
            isCollapsed ? 'p-1' : 'p-1.5'
          } ${
            isCurrentActive
              ? 'bg-white/20 text-white shadow-xs'
              : 'text-slate-500 group-hover:text-slate-900 group-hover:scale-110'
          }`}
        >
          <Icon size={isCollapsed ? 20 : 18} />
        </div>
        {!isCollapsed && <span className="text-sm font-bold tracking-tight truncate">{label}</span>}
      </div>

      {!isCollapsed && (
        isCurrentActive ? (
          <ChevronRight size={16} className="text-white animate-pulse relative z-10 shrink-0" />
        ) : (
          <div className="w-1.5 h-1.5 rounded-full bg-slate-300 opacity-0 group-hover:opacity-100 group-hover:scale-125 transition-all shrink-0"></div>
        )
      )}

      {/* Collapsed Tooltip Overlay */}
      {isCollapsed && (
        <div className="hidden md:group-hover:flex absolute left-full ml-3 px-3 py-1.5 bg-slate-900 text-white text-xs font-bold rounded-xl shadow-xl whitespace-nowrap z-50 pointer-events-none items-center gap-2 animate-in fade-in zoom-in-95 duration-150">
          <span>{label}</span>
          {isCurrentActive && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>}
        </div>
      )}
    </NavLink>
  );
});

NavItem.displayName = 'NavItem';

export default function Layout() {
  const { user, logout, loading, refreshUser } = useAuth();
  const { theme, setTheme, themeConfig } = useTheme();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [showFaceEnrollModal, setShowFaceEnrollModal] = useState(false);

  // Persistent Desktop Sidebar Collapse State
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      return localStorage.getItem('shm_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('shm_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const navigate = useNavigate();
  const location = useLocation();
  const mainContentRef = useRef(null);
  const sidebarNavRef = useRef(null);

  // Face ID Enrollment Prompt for Staff, Interns, Accountant & HR
  useEffect(() => {
    if (user && (user.role === 'Staff' || user.role === 'Intern' || user.role === 'Accountant' || user.role === 'HR') && !user.is_face_enrolled) {
      setShowFaceEnrollModal(true);
    }
  }, [user]);

  // Real-time synchronization for user profile and employee details
  useRealtimeEvent('profile:updated', (data) => {
    if (!data?.userId || data.userId === user?.id) {
      refreshUser();
    }
  });

  useRealtimeEvent('employee:updated', (data) => {
    if (!data?.userId || data.userId === user?.id) {
      refreshUser();
    }
  });

  // Real-time Clock
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Smooth Scroll-to-Top on Main Content ONLY (Preserves Sidebar Navigation Scroll)
  useEffect(() => {
    setIsMobileMenuOpen(false);
    if (mainContentRef.current) {
      mainContentRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [location.pathname]);

  // Close on Escape Key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsMobileMenuOpen(false);
        setIsThemeMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      navigate('/auth');
    }
  }, [user, loading, navigate]);

  // Breadcrumb Title Formatter
  const currentTitle = useMemo(() => {
    const p = location.pathname;
    if (p === '/admin/overview' || p === '/admin/dashboard' || p === '/overview') return 'Overview Dashboard';
    if (p === '/' || p === '/profile') return 'My Profile';
    if (p === '/attendance') return 'Punch In / Attendance';
    if (p === '/tasks' || p === '/my-tasks') return 'My Tasks & Reports';
    if (p === '/pay' || p === '/my-earnings' || p === '/payslips') return 'Earnings & Payslips';
    if (p === '/rewards' || p === '/performance-points') return 'Performance Points';
    if (p === '/requests' || p === '/leave-requests') return 'Leave Requests';
    if (p === '/leaderboard') return 'Leaderboard';
    if (p === '/settings') return 'Settings & Hardware';
    if (p === '/admin/employees') return 'Employee Directory';
    if (p === '/admin/add-employee') return 'Add Employee';
    if (p === '/admin/onboard-employee') return 'Onboard Employees';
    if (p === '/admin/rewards' || p === '/admin/performance') return 'Performance Points Manager';
    if (p === '/admin/attendance' || p === '/admin/calendar') return 'Calendar Attendance Log';
    if (p === '/admin/tasks') return 'Task Management';
    if (p === '/admin/payroll' || p === '/payroll') return 'Payroll & Compensation';
    if (p.startsWith('/admin/careers')) return 'Careers & Job Applications';
    if (p === '/admin/requests') return 'Requests Management';
    if (p.startsWith('/admin/geo')) return 'Geofence Configuration';
    if (p.startsWith('/admin/security')) return 'Security Incidents & Overrides';
    return p.replace('/admin/', '').replace('/', '').replace(/-/g, ' ') || 'Workspace';
  }, [location.pathname]);

  const handleNavItemClick = () => {
    setIsMobileMenuOpen(false);
  };

  if (loading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-950 text-white">
        <div className="flex flex-col items-center gap-4">
          <div className="relative">
            <div className="h-16 w-16 animate-spin rounded-full border-4 border-cyan-500/20 border-t-cyan-400"></div>
            <Sparkles className="absolute inset-0 m-auto text-cyan-400 animate-pulse" size={20} />
          </div>
          <p className="font-mono font-bold text-cyan-400 uppercase tracking-widest text-xs animate-pulse">
            Authenticating Secure Telemetry...
          </p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const role = user.role;
  const isIntern = role === 'Intern';
  const isAdmin = role === 'Admin';
  const isHR = role === 'HR';
  const isStaff = role === 'Staff';
  const isAccountant = role === 'Accountant';

  return (
    <div className="flex flex-col md:flex-row h-screen font-sans text-slate-900 overflow-hidden dashboard-vibrant-canvas">

      {/* Ambient Floating Color Accents */}
      <div className="fixed -top-40 -left-40 w-96 h-96 rounded-full bg-gradient-to-br from-sky-400/20 to-blue-600/15 blur-3xl pointer-events-none z-0"></div>
      <div className="fixed -bottom-40 -right-40 w-96 h-96 rounded-full bg-gradient-to-tl from-purple-400/20 to-pink-500/15 blur-3xl pointer-events-none z-0"></div>

      {/* Global Security Barrier Overlay */}
      <LockoutModal />

      {/* Mandatory Face ID Biometric Enrollment Modal (Staff, Intern, Accountant & HR) */}
      {(user?.role === 'Staff' || user?.role === 'Intern' || user?.role === 'Accountant' || user?.role === 'HR') && (
        <FaceEnrollmentModal
          isOpen={showFaceEnrollModal}
          onClose={() => setShowFaceEnrollModal(false)}
          onSuccess={() => {
            setShowFaceEnrollModal(false);
            refreshUser();
          }}
          user={user}
        />
      )}

      {/* MOBILE TOPBAR */}
      <div className="md:hidden flex items-center justify-between bg-white/90 backdrop-blur-2xl p-4 border-b border-white/80 z-40 sticky top-0 shadow-md select-none">
        <div className="flex items-center gap-3">
          <img src="/logo.webp" alt="Logo" className="h-9 w-9 rounded-2xl object-contain bg-white border border-slate-200 p-0.5 shadow-sm" />
          <div>
            <span className="text-sm font-black text-slate-900 block">Shm Technologies</span>
            <span className="text-[9px] font-extrabold uppercase tracking-widest block -mt-0.5" style={{ color: themeConfig.primary }}>
              {role} Workspace
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsThemeMenuOpen(!isThemeMenuOpen)}
            className="p-2 bg-white/90 border border-slate-200 text-slate-700 rounded-xl hover:text-slate-900 cursor-pointer shadow-xs active:scale-95 transition-transform"
            title="Themes"
          >
            <Palette size={18} />
          </button>
          <button
            onClick={() => setIsMobileMenuOpen(true)}
            className="p-2 bg-white/90 border border-slate-200 text-slate-700 rounded-xl hover:text-slate-900 cursor-pointer shadow-xs active:scale-95 transition-transform"
          >
            <Menu size={20} />
          </button>
        </div>
      </div>

      {/* MOBILE BACKDROP */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-40 md:hidden animate-in fade-in duration-200"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* SIDEBAR NAVIGATION (Collapsible on Desktop) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 bg-white/90 backdrop-blur-2xl border-r border-white/90 flex flex-col shadow-2xl md:shadow-none transition-all duration-300 ease-in-out md:relative md:translate-x-0 select-none ${
          isMobileMenuOpen ? 'translate-x-0 w-72' : '-translate-x-full md:translate-x-0'
        } ${isCollapsed ? 'md:w-20' : 'md:w-72'}`}
      >

        {/* Brand Header */}
        <div className={`border-b border-slate-100/90 bg-white/40 transition-all ${
          isCollapsed ? 'py-3.5 flex flex-col items-center justify-center' : 'p-4 flex items-center justify-between px-5'
        }`}>
          {isCollapsed ? (
            <div 
              className="w-11 h-11 rounded-full p-0.5 bg-white border border-slate-100 shadow-sm flex items-center justify-center cursor-pointer hover:scale-105 active:scale-95 transition-all overflow-hidden shrink-0"
              onClick={() => {
                navigate('/profile');
                if (isMobileMenuOpen) setIsMobileMenuOpen(false);
              }}
              title="My Profile"
            >
              <img src="/logo.webp" alt="Shm Technologies Logo" className="w-full h-full rounded-full object-contain select-none" />
            </div>
          ) : (
            <>
              <div 
                className="flex items-center gap-3 overflow-hidden cursor-pointer hover:opacity-85 active:scale-[0.98] transition-all group"
                onClick={() => {
                  navigate('/profile');
                  if (isMobileMenuOpen) setIsMobileMenuOpen(false);
                }}
                title="My Profile"
              >
                <div className="w-11 h-11 rounded-full p-0.5 bg-white border border-slate-100 shadow-sm flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform overflow-hidden">
                  <img src="/logo.webp" alt="Shm Technologies Logo" className="w-full h-full rounded-full object-contain select-none" />
                </div>
                <div className="overflow-hidden">
                  <span className="text-sm font-black tracking-tight text-slate-900 block truncate group-hover:text-blue-600 transition-colors">Shm Technologies</span>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="w-2 h-2 rounded-full animate-pulse shrink-0" style={{ backgroundColor: themeConfig.primary }}></span>
                    <span className="text-[10px] font-black uppercase tracking-widest truncate" style={{ color: themeConfig.primary }}>
                      {role} Workspace
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => setIsThemeMenuOpen(!isThemeMenuOpen)}
                  className="p-2 text-slate-500 hover:text-slate-900 rounded-xl hover:bg-white/80 transition-colors cursor-pointer border border-transparent hover:border-slate-200"
                  title="Change Theme Palette"
                >
                  <Palette size={16} />
                </button>

                {/* Mobile Close Button */}
                <button
                  className="md:hidden p-2 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Theme Picker Popup */}
        {isThemeMenuOpen && (
          <div className={`mx-3 mt-3 p-3.5 bg-slate-900 text-white rounded-3xl shadow-2xl border border-slate-800 space-y-2.5 animate-in fade-in zoom-in-95 duration-200 z-50 ${
            isCollapsed ? 'fixed left-20 top-16 w-64' : ''
          }`}>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-widest text-cyan-400 flex items-center gap-1">
                <Sparkles size={12} />
                <span>Executive Palettes</span>
              </span>
              <button onClick={() => setIsThemeMenuOpen(false)} className="text-slate-400 hover:text-white text-xs font-bold cursor-pointer">&times;</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {Object.values(THEMES).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTheme(t.id);
                    setIsThemeMenuOpen(false);
                  }}
                  className={`flex items-center gap-2 p-2 rounded-2xl border text-left text-xs font-bold transition-all cursor-pointer ${
                    theme === t.id
                      ? 'bg-slate-800 border-cyan-400 text-white shadow-md'
                      : 'bg-slate-900/80 border-slate-700/80 text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <span className={`w-3.5 h-3.5 rounded-full ${t.swatch} shrink-0 ring-2 ring-white/20 shadow-xs`}></span>
                  <span className="truncate text-[11px]">{t.name.split(' ')[0]}</span>
                  {theme === t.id && <Check size={12} className="ml-auto text-cyan-400 stroke-[3]" />}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Navigation Menu (Scroll Position Preserved) */}
        <nav
          ref={sidebarNavRef}
          className={`flex-1 py-3 space-y-1 overflow-y-auto sidebar-scroll transition-all ${
            isCollapsed ? 'px-2' : 'px-3.5'
          }`}
        >

          {!isCollapsed ? (
            <div className="mb-2 px-3 text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center justify-between">
              <span>Core Navigation</span>
              <Activity size={12} className="text-slate-400" />
            </div>
          ) : (
            <div className="my-2 border-t border-slate-200/60 mx-2"></div>
          )}

          {isAdmin && (
            <NavItem
              to="/admin/overview"
              aliases={['/admin/dashboard', '/overview']}
              icon={LayoutDashboard}
              label="Overview Dashboard"
              isCollapsed={isCollapsed}
              themeConfig={themeConfig}
              currentPath={location.pathname}
              onItemClick={handleNavItemClick}
            />
          )}

          <NavItem
            to="/"
            aliases={['/profile']}
            icon={User}
            label="My Profile"
            end={true}
            isCollapsed={isCollapsed}
            themeConfig={themeConfig}
            currentPath={location.pathname}
            onItemClick={handleNavItemClick}
          />

          {(isStaff || isIntern || isAccountant || isHR) && (
            <NavItem
              to="/attendance"
              icon={Clock}
              label="Punch In / Attendance"
              isCollapsed={isCollapsed}
              themeConfig={themeConfig}
              currentPath={location.pathname}
              onItemClick={handleNavItemClick}
            />
          )}

          {(isStaff || isIntern || isAccountant) && (
            <NavItem
              to="/tasks"
              aliases={['/my-tasks']}
              icon={CheckSquare}
              label="My Tasks & Submissions"
              isCollapsed={isCollapsed}
              themeConfig={themeConfig}
              currentPath={location.pathname}
              onItemClick={handleNavItemClick}
            />
          )}

          {(isStaff || isAccountant) && (
            <NavItem
              to="/pay"
              aliases={['/my-earnings', '/payslips']}
              icon={DollarSign}
              label="My Earnings & Payslips"
              isCollapsed={isCollapsed}
              themeConfig={themeConfig}
              currentPath={location.pathname}
              onItemClick={handleNavItemClick}
            />
          )}

          {(isStaff || isIntern || isAccountant) && (
            <NavItem
              to="/rewards"
              aliases={['/performance-points']}
              icon={Award}
              label={isIntern ? "Evaluation Points" : "Performance Points"}
              isCollapsed={isCollapsed}
              themeConfig={themeConfig}
              currentPath={location.pathname}
              onItemClick={handleNavItemClick}
            />
          )}

          {(isStaff || isIntern || isAccountant || isHR) && (
            <NavItem
              to="/requests"
              aliases={['/leave-requests']}
              icon={Calendar}
              label="Leave Request"
              isCollapsed={isCollapsed}
              themeConfig={themeConfig}
              currentPath={location.pathname}
              onItemClick={handleNavItemClick}
            />
          )}

          <NavItem
            to="/leaderboard"
            icon={Trophy}
            label={isIntern ? "Intern Leaderboard" : (isAdmin || isHR) ? "Leaderboard (Tracking)" : "Community Leaderboard"}
            isCollapsed={isCollapsed}
            themeConfig={themeConfig}
            currentPath={location.pathname}
            onItemClick={handleNavItemClick}
          />

          {isAccountant && (
            <NavItem
              to="/payroll"
              aliases={['/admin/payroll']}
              icon={LayoutDashboard}
              label="Payroll"
              isCollapsed={isCollapsed}
              themeConfig={themeConfig}
              currentPath={location.pathname}
              onItemClick={handleNavItemClick}
            />
          )}

          {/* ADMIN & HR OPERATIONS */}
          {(isAdmin || isHR) && (
            <>
              {!isCollapsed ? (
                <div className="mt-5 mb-2 px-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={13} style={{ color: themeConfig.primary }} />
                    <span className="text-[10px] font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
                      {isAdmin ? "Super Admin" : "HR Operations"}
                    </span>
                  </div>
                  <span
                    className="text-[9px] font-extrabold px-2 py-0.5 rounded-full shadow-2xs"
                    style={{ backgroundColor: themeConfig.light, color: themeConfig.primary, border: `1px solid ${themeConfig.border}` }}
                  >
                    Privileged
                  </span>
                </div>
              ) : (
                <div className="my-3 border-t border-slate-200/60 mx-2"></div>
              )}

              <NavItem to="/admin/employees" icon={Users} label="Employee Directory" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/add-employee" icon={UserPlus} label="Add Employee" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/onboard-employee" icon={FolderPlus} label="Onboard Employees" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/rewards" aliases={['/admin/performance']} icon={Award} label="Performance Points Manager" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/attendance" aliases={['/admin/calendar']} icon={Clock} label="Calendar Attendance Log" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/tasks" icon={CheckSquare} label="Task Manager" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/payroll" icon={LayoutDashboard} label="Payroll Manager" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/careers" aliases={['/admin/job-postings', '/admin/job-applications']} icon={Briefcase} label="Careers & Job Applications" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/requests" icon={Inbox} label="Requests Management" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/shifts" icon={Clock} label="Shift Management" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/geo" aliases={['/admin/geofence']} icon={MapPin} label="Geofence Configuration" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
              <NavItem to="/admin/security" aliases={['/admin/security-alerts']} icon={ShieldAlert} label="Security Incidents & Overrides" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
            </>
          )}

          <div className={`pt-2 mt-2 border-t border-slate-200/60 ${isCollapsed ? 'mx-1' : ''}`}>
            <NavItem to="/settings" icon={SettingsIcon} label="Settings" isCollapsed={isCollapsed} themeConfig={themeConfig} currentPath={location.pathname} onItemClick={handleNavItemClick} />
          </div>
        </nav>

        {/* User Card Footer */}
        <div className={`border-t border-slate-100/90 bg-white/60 transition-all ${
          isCollapsed ? 'p-2' : 'p-3.5'
        }`}>
          {isCollapsed ? (
            <div className="flex flex-col items-center gap-2">
              <div
                className="h-10 w-10 rounded-2xl flex items-center justify-center font-black text-sm shadow-md shrink-0 cursor-pointer hover:scale-105 active:scale-95 transition-all overflow-hidden"
                style={{ backgroundColor: themeConfig.light, color: themeConfig.primary, border: `1.5px solid ${themeConfig.border}` }}
                title={`${user.full_name} (${user.employee_id || user.role}) — View Profile`}
                onClick={() => {
                  navigate('/profile');
                  if (isMobileMenuOpen) setIsMobileMenuOpen(false);
                }}
              >
                <ProtectedAvatar
                  src={user.avatar_url}
                  alt={user.full_name}
                  fallback={user.full_name?.charAt(0)}
                  className="w-full h-full object-cover rounded-2xl"
                />
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  logout();
                }}
                className="p-2 text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer"
                title="Sign Out Session"
              >
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <div className="bg-white/90 p-3.5 rounded-3xl border border-white shadow-md shadow-slate-200/50 space-y-3">
              <div 
                className="flex items-center gap-3 cursor-pointer hover:opacity-85 active:scale-[0.98] transition-all group"
                onClick={() => {
                  navigate('/profile');
                  if (isMobileMenuOpen) setIsMobileMenuOpen(false);
                }}
                title="View My Profile"
              >
                <div
                  className="h-10 w-10 rounded-2xl flex items-center justify-center font-black text-sm shadow-md shrink-0 group-hover:scale-105 transition-transform overflow-hidden"
                  style={{ backgroundColor: themeConfig.light, color: themeConfig.primary, border: `1.5px solid ${themeConfig.border}` }}
                >
                  <ProtectedAvatar
                    src={user.avatar_url}
                    alt={user.full_name}
                    fallback={user.full_name?.charAt(0)}
                    className="w-full h-full object-cover rounded-2xl"
                  />
                </div>
                <div className="overflow-hidden flex-1">
                  <p className="text-xs font-black text-slate-900 truncate group-hover:text-blue-600 transition-colors">{user.full_name}</p>
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
                    <span className="text-[10px] font-mono font-bold truncate text-slate-500">
                      {user.employee_id || user.role}
                    </span>
                  </div>
                </div>
              </div>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  logout();
                }}
                className="w-full flex items-center justify-center gap-2 text-rose-600 bg-rose-50/80 hover:bg-rose-100 py-2 rounded-2xl text-[11px] font-black tracking-wide transition-all cursor-pointer shadow-2xs active:scale-98"
              >
                <LogOut size={13} />
                <span>Sign Out Session</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* MAIN VIEWPORT WITH HIGH-TECH TOPBAR AND MESH CONTAINER */}
      <div className="flex-1 flex flex-col h-full overflow-hidden relative z-10">

        {/* DESKTOP HIGH-TECH WORKSPACE HEADER */}
        <header className="hidden md:flex items-center justify-between px-8 py-3.5 bg-white/80 backdrop-blur-2xl border-b border-white/90 sticky top-0 z-30 shadow-xs select-none">

          {/* Left: Single Clean Collapse Toggle + Telemetry & Active Path */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleSidebar}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-950 transition-all shadow-xs cursor-pointer active:scale-95 text-xs font-bold"
              title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            >
              {isCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              <span className="text-[11px] text-slate-500 hidden xl:inline">{isCollapsed ? 'Expand' : 'Collapse'}</span>
            </button>

            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-white/90 border border-slate-200/80 shadow-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-800">
                Live System Telemetry Active
              </span>
            </div>

            <div className="h-4 w-px bg-slate-200"></div>

            <span className="text-xs font-bold text-slate-500">
              Shm Workspace <span className="text-slate-400 mx-1 font-semibold">›</span> <strong className="text-slate-950 font-black">{currentTitle}</strong>
            </span>
          </div>

          {/* Right: Live Digital Clock & Theme Fast Switcher & User Pill */}
          <div className="flex items-center gap-3.5">

            {/* Live Clock */}
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-slate-950 text-white font-mono text-xs shadow-md border border-slate-800">
              <Clock size={13} className="text-cyan-400 animate-pulse" />
              <span className="font-black tracking-widest text-cyan-300">
                {currentTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
              </span>
              <span className="text-[10px] text-slate-400 font-sans font-bold pl-1">
                {currentTime.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', month: 'short', day: 'numeric' })}
              </span>
            </div>

            {/* User Capsule (Matching Reference Header) */}
            <div
              onClick={() => navigate('/profile')}
              className="flex items-center gap-2 px-2.5 py-1 rounded-2xl bg-white/90 border border-slate-200/80 shadow-xs cursor-pointer hover:border-blue-300 transition-all"
              title={`${user.full_name} (${user.role}) — View Profile`}
            >
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center font-black text-xs shadow-2xs shrink-0 overflow-hidden"
                style={{ backgroundColor: themeConfig.light, color: themeConfig.primary, border: `1px solid ${themeConfig.border}` }}
              >
                <ProtectedAvatar
                  src={user.avatar_url}
                  alt={user.full_name}
                  fallback={user.full_name?.charAt(0) || 'A'}
                  className="w-full h-full object-cover rounded-full"
                />
              </div>
              <div className="text-left leading-tight hidden lg:block pr-1">
                <span className="text-xs font-black text-slate-900 block truncate max-w-[120px]">{user.full_name}</span>
                <span className="text-[10px] text-slate-400 font-bold block -mt-0.5">{user.role}</span>
              </div>
            </div>

            {/* Quick Theme Switcher Pill */}
            <button
              type="button"
              onClick={() => setIsThemeMenuOpen(!isThemeMenuOpen)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 text-slate-800 text-xs font-black transition-all shadow-xs hover:shadow-sm cursor-pointer active:scale-95"
            >
              <Palette size={14} style={{ color: themeConfig.primary }} />
              <span className="capitalize hidden xl:inline">{theme} Palette</span>
            </button>

          </div>
        </header>

        {/* SCROLLABLE MAIN CONTENT */}
        <main ref={mainContentRef} className="flex-1 overflow-y-auto relative h-full">
          <div className="p-4 sm:p-6 lg:p-8 w-full max-w-[1500px] mx-auto space-y-6 page-fade-enter">
            <Outlet context={{ profile: user }} />
          </div>
        </main>

      </div>

    </div>
  );
}