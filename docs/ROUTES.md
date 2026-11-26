# Route Reference

Every frontend page route and backend API endpoint in the Shm Technologies Employee Portal.

- **Frontend routes** are defined in `src/App.jsx` (React Router). Sidebar visibility per role is in `src/layouts/Layout.jsx`.
- **Backend routes** are mounted in `server/index.js` and defined in `server/routes/*.js`.
- In development, Vite (`:5173`) proxies `/api`, `/uploads` and `/ws` to the Express server (`:5000`).

**Access legend:** `Public` = no login · `Auth` = any logged-in user (`authenticateToken`) · `Admin/HR` etc. = `requireRoles([...])` · `Token` = handler verifies the session token itself (cookie, `Authorization` header or `?token=`).

> Note: Frontend admin pages are only *hidden* from the sidebar for other roles; they are not route-guarded on the client. Authorization is enforced by the backend API.

---

## 1. Frontend Routes

### Public (no layout)

| URL | Page | Purpose |
|---|---|---|
| `/auth` | `pages/auth/Auth.jsx` | Login, first-time activation, forgot password, device/face security challenges |
| `/update-password` | `pages/auth/UpdatePassword.jsx` | Set a new password from a reset-email link |
| `*` | — | Any unknown URL redirects to `/` |

### Employee pages (inside `Layout`)

| URL (aliases) | Page | Shown to | Purpose |
|---|---|---|---|
| `/`, `/profile` | `employee/Profile.jsx` | All | Personal profile, avatar, documents, face enrollment |
| `/attendance` | `employee/Attendance.jsx` | Staff, Intern, Accountant, HR | Geofenced face-verified check-in / check-out, today's status |
| `/tasks`, `/my-tasks` | `employee/Tasks.jsx` | Staff, Intern, Accountant | View assigned tasks, update status, submit reports |
| `/pay`, `/my-earnings`, `/payslips` | `employee/Pay.jsx` | Staff, Accountant | View own payslips, download PDF |
| `/rewards`, `/performance-points` | `employee/Rewards.jsx` | Staff, Intern, Accountant | Own performance / evaluation points and badges |
| `/leaderboard` | `employee/Leaderboard.jsx` | All | Community, staff and intern leaderboards |
| `/requests`, `/leave-requests` | `employee/LeaveRequests.jsx` | Staff, Intern, Accountant, HR | Submit and track leave, attendance and field-visit requests |
| `/settings` | `employee/Settings.jsx` | All | Theme, password change, face re-enrollment |
| `/payroll` | `admin/AdminPayroll.jsx` | Accountant | Read-only payroll view for accountants |

### Admin / HR pages (inside `Layout`)

| URL (aliases) | Page | Shown to | Purpose |
|---|---|---|---|
| `/admin/overview` (`/admin/dashboard`, `/overview`) | `admin/AdminOverview.jsx` | Admin | Company-wide dashboard and live stats |
| `/admin/employees` | `admin/EmployeeDirectory.jsx` | Admin, HR | List, edit, terminate, delete employees; issue unlock codes |
| `/admin/add-employee` | `admin/AddEmployee.jsx` | Admin, HR | Step 1: register a new employee |
| `/admin/onboard-employee` | `admin/OnboardEmployee.jsx` | Admin, HR | Step 2: upload onboarding documents |
| `/admin/rewards` (`/admin/performance`) | `admin/PerformancePointsManager.jsx` | Admin, HR | Award points, view performance analytics |
| `/admin/attendance` (`/admin/attendance-log`, `/admin/calendar`) | `admin/AttendanceLog.jsx` | Admin, HR | Calendar attendance log, daily details, punch-in photos |
| `/admin/tasks` | `admin/TaskManager.jsx` | Admin, HR | Create/assign tasks, review reports |
| `/admin/payroll` | `admin/AdminPayroll.jsx` | Admin, HR | Salary structures and payslip generation |
| `/admin/careers` (`/admin/job-postings`, `/admin/job-applications`) | `admin/AdminCareers.jsx` | Admin, HR | Job postings, application form config, applicant pipeline |
| `/admin/requests` (`/admin/leave-requests`, `/admin/attendance-requests`, `/admin/field-requests`) | `admin/AdminRequests.jsx` | Admin, HR | Approve/reject leave, attendance and field-visit requests |
| `/admin/shifts` | `admin/AdminShifts.jsx` | Admin, HR | Create shifts and assign employees |
| `/admin/geo` (`/admin/geofence`) | `admin/GeoConfig.jsx` | Admin, HR | Office coordinates and geofence radius |
| `/admin/security` (`/admin/security-alerts`) | `admin/SecurityAlerts.jsx` | Admin, HR | Security alerts, locked users, device rebinding requests |

> `employee/Careers.jsx` exists but is not connected to any route.

---

## 2. Backend API

### System — `server/index.js`

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | Liveness check |
| GET | `/api/health/services` | Public | Email (SMTP) and Telegram service status, no secrets |
| WS | `/ws` | Token (cookie / subprotocol) | Real-time WebSocket events (notifications, session invalidation) |
| GET | `*` (non-API) | Public | Serves the built frontend `dist/index.html` (SPA fallback) |

### Secure files — `routes/secureFiles.js` (mounted at `/uploads` and `/api/uploads`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/uploads/:filename`, `/api/uploads/:filename` | Token (signed) | Decrypt (AES-256-GCM) and stream a protected uploaded file |

### Auth — `/api/auth` (`routes/auth.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | Public (rate-limited) | Log in with credentials + device fingerprint |
| POST | `/api/auth/activate` | Public (rate-limited) | First-login password setup |
| POST | `/api/auth/verify-concurrent-face` | Public | Face check on the registered device to issue a 30s security code for a concurrent login |
| POST | `/api/auth/resend-security-code` | Public | Resend the concurrent-login security code |
| POST | `/api/auth/verify-rebinding-face` | Public | 1:1 face verification before binding a new device |
| POST | `/api/auth/resend-rebinding-code` | Public | Resend device binding code (30s cooldown) |
| POST | `/api/auth/confirm-rebinding` | Public | Confirm new-device binding with 4-digit code |
| POST | `/api/auth/request-rebinding` | Public | Submit a device-transfer request for Admin/HR review |
| POST | `/api/auth/unlock-override` | Public (rate-limited) | Unlock a locked account with a single-use override code |
| GET | `/api/auth/session-heartbeat` | Auth | Validate that the session is still active |
| POST | `/api/auth/logout` | Auth | End session |
| POST | `/api/auth/forgot-password` | Public (rate-limited) | Send password-reset email (enumeration-safe) |
| GET | `/api/auth/verify-reset-token/:token` | Public | Check a reset token is valid |
| POST | `/api/auth/reset-password` | Public (rate-limited) | Set a new password using a reset token |
| POST | `/api/auth/verify-current-password` | Auth | Live-validate current password (settings form) |
| POST | `/api/auth/change-password` | Auth | Change password while logged in |
| GET | `/api/auth/me` | Auth | Current user's authoritative profile and role |

### Employees — `/api/employees` (`routes/employees.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| POST | `/api/employees/register` | Admin, HR | Step 1: create basic employee record |
| POST | `/api/employees/onboard/:id` | Admin, HR | Step 2: upload onboarding documents (up to 20) |
| GET | `/api/employees` | Admin, HR | List employees (`active` / `past` tabs) |
| PUT | `/api/employees/:id` | Admin, HR | Update employee details |
| POST | `/api/employees/terminate/:id` | Admin, HR | Terminate employee with mandatory reason |
| POST | `/api/employees/generate-override/:id` | Admin, HR | Generate 4-digit unlock code for a locked user |
| POST | `/api/employees/check-onboarding-reminders` | Admin, HR | Manually trigger pending-onboarding reminder emails |
| DELETE | `/api/employees/:id` | Admin, HR | Permanently delete employee |

### Profile — `/api/profile` (`routes/profile.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/profile` | Auth | Full profile of logged-in user, with documents |
| PUT | `/api/profile` | Auth | Update profile fields and avatar |
| GET | `/api/profile/documents` | Auth | List own documents |
| POST | `/api/profile/documents` | Auth | Upload up to 10 documents (validated, encrypted) |
| DELETE | `/api/profile/documents/:id` | Auth | Delete own document |

### Biometrics — `/api/biometrics` (`routes/biometrics.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| POST | `/api/biometrics/enroll` | Auth | Enroll or re-scan face template (128-D embedding) |
| POST | `/api/biometrics/verify-face` | Auth | Server-side multi-frame face verification |
| GET | `/api/biometrics/status` | Auth | Whether the user has an active face enrollment |

### Attendance — `/api/attendance` (`routes/attendance.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| POST | `/api/attendance/check-in` | Auth | Punch in (geofence + device + face checks) |
| POST | `/api/attendance/check-out` | Auth | Punch out (geofence, device, face, 8-hour rule) |
| GET | `/api/attendance/today` | Auth | Own attendance status for today |
| GET | `/api/attendance/calendar` | Auth | Monthly summary counts for calendar view |
| GET | `/api/attendance/daily-details` | Auth | Present/absent employees for a date with punches and tasks |
| GET | `/api/attendance/holidays` | Auth | Indian public holidays for `?year=` |
| GET | `/api/attendance/today-punch-ins` | Admin, HR | Today's punch-in photos and details across roles |
| GET | `/api/attendance/punch-in-photo/:id` | Token (Admin/HR) | Stream a punch-in photo by record ID |
| GET | `/api/attendance/daily-photo/:userId/:date` | Token (Admin, HR or self) | Stream a punch-in photo by user and date |
| GET | `/api/attendance/realtime-stream` | Token (Admin) | Server-Sent Events stream of live punch-ins |
| GET | `/api/attendance/logs` | Admin, HR | Attendance log table (legacy view) |
| GET | `/api/attendance/workforce-members` | Admin, HR | Active Staff & Interns for employee selector |
| GET | `/api/attendance/user-monthly-calendar` | Admin, HR | Monthly calendar for one selected employee |

### Requests — `/api/requests` (`routes/requests.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| POST | `/api/requests/leave` | Auth | Submit leave request |
| GET | `/api/requests/my` | Auth | Own active and past leave requests |
| GET | `/api/requests/admin/active` | Admin, HR | Pending leave requests |
| GET | `/api/requests/admin/past` | Admin, HR | Decided leave requests (search & date filters) |
| PUT | `/api/requests/leave/:id/decision` | Admin, HR | Approve/reject leave (optional date edits, remarks) |
| POST | `/api/requests/attendance` | Auth | Submit late punch-in / early check-out request |
| GET | `/api/requests/attendance/my` | Auth | Own attendance requests |
| GET | `/api/requests/attendance/today` | Auth | Today's attendance request for current user |
| GET | `/api/requests/attendance/admin/active` | Admin, HR | Pending attendance requests |
| GET | `/api/requests/attendance/admin/past` | Admin, HR | Past attendance requests |
| PUT | `/api/requests/attendance/:id/decision` | Admin, HR | Approve/reject attendance request |
| POST | `/api/requests/field-visit` | Staff, Intern, Accountant, HR | Submit field-visit attendance request |
| GET | `/api/requests/field-visit/today` | Auth | Today's field-visit request for current user |
| GET | `/api/requests/field-visit/my` | Auth | Own field-visit requests |
| GET | `/api/requests/field-visit/admin/active` | Admin only | Pending field-visit requests |
| GET | `/api/requests/field-visit/admin/past` | Admin only | Past field-visit requests |
| PUT | `/api/requests/field-visit/:id/decision` | Admin only | Approve/reject field-visit request |
| GET | `/api/requests/realtime-stream` | Token | SSE stream of request notifications |

### Tasks — `/api/tasks` (`routes/tasks.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/tasks/my` | Auth | Own tasks and reports |
| GET | `/api/tasks/all` | Admin, HR | All tasks overview |
| POST | `/api/tasks` | Admin, HR | Create and assign a task (status `Assigned`) |
| PUT | `/api/tasks/:id/status` | Auth | Move task status (Assigned → In Progress → Under Review …) |
| POST | `/api/tasks/:id/report` | Auth | Submit task report with up to 3 attachments (→ `Under Review`) |
| PUT | `/api/tasks/reports/:reportId/approve` | Admin, HR | Approve a report and its task |
| POST | `/api/tasks/reports/:reportId/remark` | Admin, HR | Add supervisor feedback, update status |
| PUT | `/api/tasks/:id/review` | Admin, HR | Directly approve/reject a task |

### Payroll — `/api/payroll` (`routes/payroll.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/payroll/employees` | Admin, HR, Accountant | Employees with salary structures (Accountant read-only) |
| POST | `/api/payroll/structure` | Admin, HR | Save salary structure with custom components |
| POST | `/api/payroll/generate-payslip` | Admin, HR | Generate monthly payslip |
| GET | `/api/payroll/my-payslip` | Auth | Own payslips |

### Rewards — `/api/rewards` (`routes/rewards.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/rewards/summary` | Auth | Own points and badges |
| POST | `/api/rewards/award` | Admin, HR | Award performance points (task-based or manual) |
| GET | `/api/rewards/leaderboard/global` | Auth | Rankings across Staff & Interns |
| GET | `/api/rewards/leaderboard/intern` | Auth | Intern-only leaderboard |
| GET | `/api/rewards/leaderboard/staff` | Auth | Staff-only leaderboard |
| GET | `/api/rewards/admin/all` | Admin, HR | Full points management data with time series |
| GET | `/api/rewards/stats` | Admin, HR | Analytics: distribution, top performers, monthly trends |

### Shifts — `/api/shifts` (`routes/shifts.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/shifts/my-shift` | Auth | Current user's active shift |
| GET | `/api/shifts` | Admin, HR | All shifts with rosters and timing policies |
| POST | `/api/shifts` | Admin, HR | Create shift |
| PUT | `/api/shifts/:id` | Admin, HR | Edit shift |
| DELETE | `/api/shifts/:id` | Admin, HR | Delete / deactivate shift |
| POST | `/api/shifts/:id/assign` | Admin, HR | Assign employee(s) to shift |
| POST | `/api/shifts/:id/unassign` | Admin, HR | Remove employee from shift |

### Geofence — `/api/geo` (`routes/geo.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/geo` | Auth | Active office geofence (coordinates + radius) |
| GET | `/api/geo/history` | Admin, HR | Previous geofence configurations |
| PUT | `/api/geo` | Admin, HR | Update office coordinates and radius |

### Security — `/api/security` (`routes/security.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/security/alerts` | Admin, HR | Security incident alerts |
| GET | `/api/security/locked-users` | Admin, HR | Currently locked accounts |
| GET | `/api/security/rebinding-requests` | Admin, HR | Pending and past device rebinding requests |
| POST | `/api/security/rebinding/:id/approve` | Admin, HR | Approve device rebinding |
| POST | `/api/security/rebinding/:id/reject` | Admin, HR | Reject device rebinding |
| POST | `/api/security/resolve/:id` | Admin, HR | Mark a security alert resolved |

### Careers — `/api/careers` (`routes/careers.js`)

| Method | URL | Access | Purpose |
|---|---|---|---|
| GET | `/api/careers/public` | Public | Published active jobs (external website) |
| GET | `/api/careers/public/:jobId` | Public | Single published job details |
| GET | `/api/careers/public/:jobId/form-config` | Public | Application form schema for a job |
| POST | `/api/careers/apply/:jobId` | Public | Submit candidate application (with uploads) |
| GET | `/api/careers` | Admin, HR | All jobs with applicant counts |
| GET | `/api/careers/applications` | Admin, HR | All applications |
| POST | `/api/careers` | Admin, HR | Create job posting |
| PUT | `/api/careers/:id` | Admin, HR | Update job posting |
| PUT | `/api/careers/:id/form-config` | Admin, HR | Save per-job application form config |
| PUT | `/api/careers/:id/status` | Admin, HR | Set job status (Active / Draft / Closed) |
| PUT | `/api/careers/applications/:id/status` | Admin, HR | Move applicant through pipeline stages |
| DELETE | `/api/careers/:id` | Admin, HR | Delete job and its applications |
