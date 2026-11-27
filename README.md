# SHM HRMS

Employee portal and admin console for SHM Technologies: attendance with face verification and
geofencing, leave (monthly paid leave, carry-forward, emergency/unpaid), payroll with Excel export,
tasks, rewards, careers & employee referrals, and security alerts via email and Telegram.

| Part | Stack |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS v4 (`src/`) |
| Backend | Node.js ≥ 18.18, Express 4, WebSocket (`server/`) |
| Database | MySQL 8 (`server/database/schema.sql`) |

---

## 1. First-time setup

```bash
# 1. Install dependencies (frontend + backend)
npm run install:all

# 2. Configure the backend
cp server/.env.example server/.env      # then edit server/.env (see the comments in the file)

# 3. Create the database schema (uses DB_NAME from server/.env; safe to re-run)
cd server
node scripts/apply-schema.js

# 4. Create the first Admin account (password is stored only as a bcrypt hash)
#    bash:        ADMIN_EMAIL=admin@yourco.com ADMIN_PASSWORD='...' node scripts/seed-admin.js
#    PowerShell:  $env:ADMIN_EMAIL='admin@yourco.com'; $env:ADMIN_PASSWORD='...'; node scripts/seed-admin.js; Remove-Item Env:ADMIN_PASSWORD
```

Before go-live, also set the office location and radius in **Admin → Geofence** — punch-in and
late punch-in requests are verified against it.

## 2. Running locally

```bash
npm run dev          # backend on :5000 (auto-reload) + frontend on :5173
```

Open http://localhost:5173 and sign in with the admin account.

Useful checks:

| URL | What it shows |
|---|---|
| `GET /api/health` | Server is up |
| `GET /api/health/services` | Email, Telegram and background-job status (no secrets) |

## 3. Demo data (local only)

Temporary data for trying features. Both seed scripts refuse to run with `NODE_ENV=production`.

```bash
cd server
# 5 demo employees (Staff, HR, Accountant, Intern, WFH Staff) with salary, bank, leave history
DEMO_PASSWORD='choose-one' node scripts/seed-demo-employees.js
# Attendance, shift, tasks, requests and alerts for them
node scripts/seed-demo-activity.js

# Remove everything again (activity first, then employees)
node scripts/remove-demo-seed.js
node scripts/remove-demo-employees.js
```

Each script records what it created in `server/.demo-*.json`; the remove scripts delete only those rows.

## 4. Key workflows

**Monthly payroll** (Payroll → Monthly payroll)
1. After the month ends, clear pending leave/attendance requests for it.
2. Pick the month → **Generate payroll**. Payslips go to each employee's portal and by email, and paid
   leave used for absences/late penalties is taken from their balance.
3. Edit an employee if needed (bonus, TDS, corrections — a reason is required and audited).
4. Months must be processed in order; regenerating a month automatically recalculates later months.

**Leave** — every eligible employee gets 1 paid leave per month (automatic, carried forward).
Regular leave uses the balance on approval; emergency leave is only possible at 0 balance;
unpaid leave never touches the balance. Approving or cancelling leave after payroll was generated
recalculates that employee's payroll automatically.

**Late punch-in** — the employee raises a request (location is captured and checked against the
geofence); after approval they punch in with face verification and their time counts from when the
request was raised.

**Push notifications** — event-driven, nothing stored except each user's registered devices
(`push_subscriptions`). After important actions (leave/attendance/field-visit requests and decisions,
task assignments and reviews, new employee registration/onboarding/activation, device-change requests,
payslips, referral updates, reward points) the right recipients get a browser notification on every
registered device — even with HRMS closed — and a live toast if the app is open. Employees are asked
once after login ("Stay updated with HRMS"); they can enable/disable it any time in **Settings**.
Requires HTTPS in production (localhost works for development) and the VAPID keys in `server/.env`.

## 5. Deploying

1. Back up the database **and** `server/uploads/` (uploaded documents are stored there, encrypted).
2. Deploy the code, then:
   ```bash
   npm run install:all
   npm run build                 # builds the frontend into dist/ (served by the backend)
   cd server && node scripts/apply-schema.js
   ```
3. Set `NODE_ENV=production` and real secrets in `server/.env` (32+ character `JWT_SECRET` and
   `FILE_ENCRYPTION_KEY`).
4. Start the server: `npm run server` (or under PM2 / your host's Node runner).

New tables/columns added by features are also created automatically on server start, so restarting
after a deploy is enough.

**Moving to a new optimized database** (copies all data, never modifies the source):
```bash
cd server
node scripts/migrate-to-optimized-db.js --target <new_db_name>
# only if it ends with "OK: … verified": set DB_NAME=<new_db_name> and restart
```

### Important

- **Never change `FILE_ENCRYPTION_KEY`** after files have been uploaded (or `JWT_SECRET`, if
  `FILE_ENCRYPTION_KEY` is not set) — previously uploaded documents would become unreadable.
  Setting `FILE_ENCRYPTION_KEY` for the first time on an install that already has uploads has the
  same effect, so set it on a fresh install only (or re-encrypt the files first).
- Telegram alerts can contain account-unlock codes: only add trusted admins' chat ids.
- Background jobs (leave allocation 6h, onboarding reminders 1h, birthdays 12h) run inside the
  server. They're safe with multiple instances; set `SCHEDULER_ENABLED=false` on instances that
  shouldn't run them. Last runs are visible at `/api/health/services`.

## 6. Project layout

```
src/                     React app (pages/admin, pages/employee, components, utils, context)
server/index.js          Express app, security middleware, WebSocket, background jobs
server/routes/           REST endpoints by feature (auth, attendance, requests, payroll, careers, …)
server/services/         Business logic (leaveService, payrollService, scheduler, email, telegram, …)
server/utils/            Shared helpers (holidays, geofence)
server/database/         schema.sql (full schema for fresh installs)
server/scripts/          apply-schema, seed-admin, demo seed/remove, migrate-to-optimized-db
IMPROVEMENTS.md          Prioritised improvement plan
```
