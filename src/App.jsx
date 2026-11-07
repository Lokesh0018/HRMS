import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { WebSocketProvider } from './context/WebSocketContext';
import { ThemeProvider } from './context/ThemeContext';
import Layout from './Layout';

// Pages
import Auth from './pages/Auth';
import UpdatePassword from './pages/UpdatePassword';
import Profile from './pages/Profile';
import Attendance from './pages/Attendance';
import Tasks from './pages/Tasks';
import Pay from './pages/Pay';
import Rewards from './pages/Rewards';
import Leaderboard from './pages/Leaderboard';
import LeaveRequests from './pages/LeaveRequests';

// Admin / HR Management Pages
import AdminOverview from './pages/AdminOverview';
import EmployeeDirectory from './pages/EmployeeDirectory';
import AddEmployee from './pages/AddEmployee';
import OnboardEmployee from './pages/OnboardEmployee';
import AttendanceLog from './pages/AttendanceLog';
import TaskManager from './pages/TaskManager';
import AdminPayroll from './pages/AdminPayroll';
import AdminCareers from './pages/AdminCareers';
import AdminRequests from './pages/AdminRequests';
import GeoConfig from './pages/GeoConfig';
import SecurityAlerts from './pages/SecurityAlerts';
import PerformancePointsManager from './pages/PerformancePointsManager';
import AdminShifts from './pages/AdminShifts';
import Settings from './pages/Settings';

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
              <Route path="/admin/add-employee" element={<AddEmployee />} />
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
              <Route path="/admin/leave-requests" element={<AdminRequests />} />
              <Route path="/admin/attendance-requests" element={<AdminRequests />} />
              <Route path="/admin/field-requests" element={<AdminRequests />} />
              <Route path="/admin/shifts" element={<AdminShifts />} />
              <Route path="/admin/geo" element={<GeoConfig />} />
              <Route path="/admin/geofence" element={<GeoConfig />} />
              <Route path="/admin/security" element={<SecurityAlerts />} />
              <Route path="/admin/security-alerts" element={<SecurityAlerts />} />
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