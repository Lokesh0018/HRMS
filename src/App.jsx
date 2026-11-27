import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { WebSocketProvider } from './context/WebSocketContext';
import { ThemeProvider } from './context/ThemeContext';
import Layout from './layouts/Layout';

// Pages
import Auth from './pages/auth/Auth';
import UpdatePassword from './pages/auth/UpdatePassword';
import Profile from './pages/employee/Profile';
import Attendance from './pages/employee/Attendance';
import Tasks from './pages/employee/Tasks';
import Pay from './pages/employee/Pay';
import Rewards from './pages/employee/Rewards';
import Leaderboard from './pages/employee/Leaderboard';
import LeaveRequests from './pages/employee/LeaveRequests';
import Careers from './pages/employee/Careers';

// Admin / HR Management Pages
import AdminOverview from './pages/admin/AdminOverview';
import EmployeeDirectory from './pages/admin/EmployeeDirectory';
import OnboardEmployee from './pages/admin/OnboardEmployee';
import AttendanceLog from './pages/admin/AttendanceLog';
import TaskManager from './pages/admin/TaskManager';
import AdminPayroll from './pages/admin/AdminPayroll';
import AdminCareers from './pages/admin/AdminCareers';
import AdminRequests from './pages/admin/AdminRequests';
import AdminLeaves from './pages/admin/AdminLeaves';
import GeoConfig from './pages/admin/GeoConfig';
import SecurityAlerts from './pages/admin/SecurityAlerts';
import AdminTelegram from './pages/admin/AdminTelegram';
import PerformancePointsManager from './pages/admin/PerformancePointsManager';
import AdminShifts from './pages/admin/AdminShifts';
import Settings from './pages/employee/Settings';

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <WebSocketProvider>
          <Routes>
            {/* Public Authentication Routes */}
            <Route path="/auth" element={<Auth />} />
            <Route path="/update-password" element={<UpdatePassword />} />

            {/* Authenticated Workspace Shell */}
            <Route element={<Layout />}>
              <Route path="/" element={<Profile />} />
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
        </WebSocketProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;