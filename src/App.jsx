import { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { WebSocketProvider } from './context/WebSocketContext';
import { ThemeProvider } from './context/ThemeContext';
import Layout from './layouts/Layout';

// Pages are code-split so each route downloads only when first visited,
// keeping the initial bundle small (login screen no longer ships the whole app).
const Auth = lazy(() => import('./pages/auth/Auth'));
const UpdatePassword = lazy(() => import('./pages/auth/UpdatePassword'));
const Profile = lazy(() => import('./pages/employee/Profile'));
const Home = lazy(() => import('./pages/employee/Home'));
const Attendance = lazy(() => import('./pages/employee/Attendance'));
const Tasks = lazy(() => import('./pages/employee/Tasks'));
const Pay = lazy(() => import('./pages/employee/Pay'));
const Rewards = lazy(() => import('./pages/employee/Rewards'));
const Leaderboard = lazy(() => import('./pages/employee/Leaderboard'));
const LeaveRequests = lazy(() => import('./pages/employee/LeaveRequests'));
const Careers = lazy(() => import('./pages/employee/Careers'));
const Settings = lazy(() => import('./pages/employee/Settings'));

// Admin / HR Management Pages
const AdminOverview = lazy(() => import('./pages/admin/AdminOverview'));
const EmployeeDirectory = lazy(() => import('./pages/admin/EmployeeDirectory'));
const OnboardEmployee = lazy(() => import('./pages/admin/OnboardEmployee'));
const AttendanceLog = lazy(() => import('./pages/admin/AttendanceLog'));
const TaskManager = lazy(() => import('./pages/admin/TaskManager'));
const AdminPayroll = lazy(() => import('./pages/admin/AdminPayroll'));
const AdminCareers = lazy(() => import('./pages/admin/AdminCareers'));
const AdminRequests = lazy(() => import('./pages/admin/AdminRequests'));
const AdminLeaves = lazy(() => import('./pages/admin/AdminLeaves'));
const GeoConfig = lazy(() => import('./pages/admin/GeoConfig'));
const SecurityAlerts = lazy(() => import('./pages/admin/SecurityAlerts'));
const AdminTelegram = lazy(() => import('./pages/admin/AdminTelegram'));
const PerformancePointsManager = lazy(() => import('./pages/admin/PerformancePointsManager'));
const AdminShifts = lazy(() => import('./pages/admin/AdminShifts'));

// Lightweight fallback while a route chunk loads.
function RouteFallback() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
      <div
        aria-label="Loading"
        role="status"
        style={{
          width: 34, height: 34, borderRadius: '50%',
          border: '3px solid rgba(46,123,246,0.18)', borderTopColor: '#2E7BF6',
          animation: 'shm-spin 0.7s linear infinite'
        }}
      />
      <style>{'@keyframes shm-spin{to{transform:rotate(360deg)}}'}</style>
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <WebSocketProvider>
          <Suspense fallback={<RouteFallback />}>
          <Routes>
            {/* Public Authentication Routes */}
            <Route path="/auth" element={<Auth />} />
            <Route path="/update-password" element={<UpdatePassword />} />

            {/* Authenticated Workspace Shell */}
            <Route element={<Layout />}>
              <Route path="/" element={<Home />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/attendance" element={<Attendance />} />
              <Route path="/tasks" element={<Tasks />} />
              <Route path="/my-tasks" element={<Tasks />} />
              <Route path="/pay" element={<Pay />} />
              <Route path="/my-earnings" element={<Pay />} />
              <Route path="/payslips" element={<Pay />} />
              <Route path="/payroll" element={<AdminPayroll />} />
              <Route path="/rewards" element={<Rewards />} />
              <Route path="/careers" element={<Careers />} />
              <Route path="/performance-points" element={<Rewards />} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="/requests" element={<LeaveRequests />} />
              <Route path="/leave-requests" element={<LeaveRequests />} />
              <Route path="/settings" element={<Settings />} />

              {/* Admin & HR Operations */}
              <Route path="/admin/overview" element={<AdminOverview />} />
              <Route path="/admin/dashboard" element={<AdminOverview />} />
              <Route path="/overview" element={<AdminOverview />} />
              <Route path="/admin/employees" element={<EmployeeDirectory />} />
              <Route path="/admin/add-employee" element={<Navigate to="/admin/employees" replace state={{ openAddEmployee: true }} />} />
              <Route path="/admin/onboard-employee" element={<OnboardEmployee />} />
              <Route path="/admin/rewards" element={<PerformancePointsManager />} />
              <Route path="/admin/performance" element={<PerformancePointsManager />} />
              <Route path="/admin/attendance" element={<AttendanceLog />} />
              <Route path="/admin/attendance-log" element={<AttendanceLog />} />
              <Route path="/admin/calendar" element={<AttendanceLog />} />
              <Route path="/admin/tasks" element={<TaskManager />} />
              <Route path="/admin/payroll" element={<AdminPayroll />} />
              <Route path="/admin/careers" element={<AdminCareers />} />
              <Route path="/admin/job-postings" element={<AdminCareers />} />
              <Route path="/admin/job-applications" element={<AdminCareers />} />
              <Route path="/admin/requests" element={<AdminRequests />} />
              <Route path="/admin/leaves" element={<AdminLeaves />} />
              <Route path="/admin/leave-requests" element={<AdminRequests />} />
              <Route path="/admin/attendance-requests" element={<AdminRequests />} />
              <Route path="/admin/field-requests" element={<AdminRequests />} />
              <Route path="/admin/shifts" element={<AdminShifts />} />
              <Route path="/admin/geo" element={<GeoConfig />} />
              <Route path="/admin/geofence" element={<GeoConfig />} />
              <Route path="/admin/security" element={<SecurityAlerts />} />
              <Route path="/admin/security-alerts" element={<SecurityAlerts />} />
              <Route path="/admin/telegram" element={<AdminTelegram />} />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </WebSocketProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;