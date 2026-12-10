// Seeds 5 TEMPORARY demo employees covering every module:
//   roles Staff x2 (one Work From Home, one mid-month joiner), HR, Accountant, Intern
//   salary structures, bank details (user_bank_details), monthly paid-leave allocations
//   from joining month, leave applications in every state (approved paid, pending,
//   approved unpaid, emergency pending, rejected), an admin balance adjustment, rewards.
// Afterwards run scripts/seed-demo-activity.js for attendance, shift, tasks, requests and
// alerts, then optionally generate payroll (see bottom of this file / README in output).
//
// Login for every demo employee: username or email below, password = DEMO_PASSWORD.
// DEMO_PASSWORD is required (no default is stored in the repo), e.g.
//   PowerShell:  $env:DEMO_PASSWORD='...'; node scripts/seed-demo-employees.js; Remove-Item Env:DEMO_PASSWORD
//
// Usage (from server/):   node scripts/seed-demo-employees.js
// Remove everything:      node scripts/remove-demo-employees.js
// Ids are recorded in server/.demo-employees-manifest.json. Refuses to run in production
// or when the manifest already exists.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import pool from '../config/db.js';
import { dbIdentity } from './_guard.js';
import { ensureLeaveSchema, allocateForMonth, decideLeave, adjustBalance, countLeaveDays } from '../services/leaveService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST = path.join(__dirname, '..', '.demo-employees-manifest.json');
const PASSWORD = process.env.DEMO_PASSWORD || '';
if (PASSWORD.length < 8) { console.error('Set DEMO_PASSWORD (8+ characters) in the environment before seeding demo employees.'); process.exit(1); }

if (process.env.NODE_ENV === 'production') { console.error('Refusing to seed demo employees with NODE_ENV=production.'); process.exit(1); }
if (fs.existsSync(MANIFEST)) { console.error('Demo employees already seeded. Run scripts/remove-demo-employees.js first.'); process.exit(1); }

const EMPLOYEES = [
  { key: 'arjun', full_name: 'Arjun Reddy', username: 'arjun.reddy', role: 'Staff', designation: 'Software Engineer', work_mode: 'Onsite',
    employee_id: 'SHM-EMP-101', joining_date: '2026-08-03', dob: '1997-04-12', phone: '+91 9876500101',
    salary: { basic: 25000, hra: 8000, other: 2000, pf: 1800 }, bank: ['50100123456789', 'HDFC0001234', 'Dwaraka Nagar'],
    address: 'Flat 302, Sai Residency, Dwaraka Nagar, Visakhapatnam', points: 120 },
  { key: 'priya', full_name: 'Priya Sharma', username: 'priya.sharma', role: 'HR', designation: 'HR Executive', work_mode: 'Onsite',
    employee_id: 'SHM-HR-102', joining_date: '2026-06-15', dob: '1995-09-28', phone: '+91 9876500102',
    salary: { basic: 28000, hra: 9000, other: 3000, pf: 1800 }, bank: ['30200987654321', 'SBIN0004567', 'MVP Colony'],
    address: '12-4-56, MVP Colony, Visakhapatnam', points: 90 },
  { key: 'kiran', full_name: 'Kiran Kumar', username: 'kiran.kumar', role: 'Accountant', designation: 'Accounts Executive', work_mode: 'Onsite',
    employee_id: 'SHM-ACC-103', joining_date: '2026-09-01', dob: '1994-01-05', phone: '+91 9876500103',
    salary: { basic: 21000, hra: 7000, other: 2000, pf: 1800 }, bank: ['10400456789123', 'ICIC0007788', 'Siripuram'],
    address: 'D.No 7-1-22, Siripuram, Visakhapatnam', points: 60 },
  { key: 'sneha', full_name: 'Sneha Patel', username: 'sneha.patel', role: 'Intern', designation: 'UI/UX Intern', work_mode: 'Onsite',
    employee_id: 'SHM-INT-104', joining_date: '2026-10-01', dob: '2003-07-19', phone: '+91 9876500104',
    salary: { basic: 12000, hra: 0, other: 0, pf: 0 }, bank: null,
    address: 'Women’s Hostel, Gajuwaka, Visakhapatnam', points: 150 },
  { key: 'rahul', full_name: 'Rahul Verma', username: 'rahul.verma', role: 'Staff', designation: 'Digital Marketing Executive', work_mode: 'Work From Home',
    employee_id: 'SHM-EMP-105', joining_date: '2026-11-10', dob: '1998-11-30', phone: '+91 9876500105',
    salary: { basic: 20000, hra: 6000, other: 2000, pf: 1800 }, bank: ['60500111222333', 'AXIS0002211', 'Madhurawada'],
    address: 'Plot 45, Madhurawada, Visakhapatnam', points: 30 }
];

const monthsFrom = (startYmd, endYm) => {
  const out = []; let [y, m] = startYmd.slice(0, 7).split('-').map(Number);
  const [ey, em] = endYm.split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
};
const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

const manifest = { createdAt: new Date().toISOString(), ...dbIdentity(), users: [], note: 'Deleting these users cascades to their leave, payroll, attendance, tasks, rewards and bank rows.' };
const ids = {};

try {
  await ensureLeaveSchema();
  const [[admin]] = await pool.query("SELECT id, role FROM users WHERE role = 'Admin' AND status = 'Active' ORDER BY created_at LIMIT 1");
  if (!admin) throw new Error('No active Admin found. Run scripts/seed-admin.js first.');
  const actor = { id: admin.id, role: 'Admin' };
  const hash = await bcrypt.hash(PASSWORD, 10);
  const thisMonth = istToday().slice(0, 7);

  // ---- users, salary, bank, rewards ----
  for (const e of EMPLOYEES) {
    const id = crypto.randomUUID();
    ids[e.key] = id;
    const email = `${e.username}@shmtechnologies.com`;
    await pool.query(
      `INSERT INTO users (id, username, email, password_hash, full_name, phone, dob, joining_date, role, designation, work_mode, status,
                          employee_id, is_force_password_change, documents, current_address, permanent_address, reward_points)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, 0, JSON_ARRAY(), ?, ?, ?)`,
      [id, e.username, email, hash, e.full_name, e.phone, e.dob, e.joining_date, e.role, e.designation, e.work_mode,
       e.employee_id, e.address, e.address, e.points]);
    manifest.users.push({ id, email, employee_id: e.employee_id, name: e.full_name, role: e.role });
    const gross = e.salary.basic + e.salary.hra + e.salary.other;
    await pool.query('INSERT INTO salary_structure (user_id, basic_pay, hra, pf, other_allowances, gross_salary) VALUES (?, ?, ?, ?, ?, ?)',
      [id, e.salary.basic, e.salary.hra, e.salary.pf, e.salary.other, gross]);
    if (e.bank) await pool.query('INSERT INTO user_bank_details (user_id, bank_account_no, ifsc_code, bank_branch) VALUES (?, ?, ?, ?)', [id, ...e.bank]);
    await pool.query('INSERT INTO rewards (user_id, awarded_by, points, badge_name, reason) VALUES (?, ?, ?, ?, ?)',
      [id, admin.id, e.points, e.points >= 100 ? 'Star Performer' : 'Team Player', 'Demo: monthly recognition']);
  }

  // ---- paid-leave allocations from joining month (same engine as the scheduler) ----
  for (const e of EMPLOYEES) for (const ym of monthsFrom(e.joining_date, thisMonth)) await allocateForMonth(ym, { onlyUserId: ids[e.key] });

  // ---- leave applications in every state ----
  const insertLeave = async (key, type, from, to, reason) => {
    const { days } = await countLeaveDays(from, to);
    const [r] = await pool.query(
      `INSERT INTO leave_requests (user_id, reason, requested_from_date, requested_to_date, final_from_date, final_to_date, reporting_time,
                                   status, leave_type, leave_days, pay_status, balance_policy)
       VALUES (?, ?, ?, ?, ?, ?, 'Next working day', 'Pending', ?, ?, ?, 'v1')`,
      [ids[key], reason, from, to, from, to, type, days, type === 'Emergency' ? 'Pending' : null]);
    await pool.query("INSERT INTO leave_approval_history (leave_request_id, action, actor_id, actor_role) VALUES (?, 'Submitted', ?, ?)",
      [r.insertId, ids[key], EMPLOYEES.find((x) => x.key === key).role]);
    return r.insertId;
  };
  const decide = async (id, status, remark) => { const out = await decideLeave({ requestId: id, status, actor, remark }); if (out.error) throw new Error(out.error); };

  await decide(await insertLeave('arjun', 'Regular', '2026-11-13', '2026-11-13', 'Bank work and document verification'), 'Approved', 'Approved.');
  await insertLeave('priya', 'Regular', '2026-12-03', '2026-12-04', 'Cousin’s wedding in Hyderabad');
  await decide(await insertLeave('kiran', 'Unpaid', '2026-11-20', '2026-11-20', 'Personal travel'), 'Approved', 'Approved as unpaid.');
  await decide(await insertLeave('sneha', 'Regular', '2026-11-06', '2026-11-06', 'College exam'), 'Rejected', 'Sprint deadline — please reschedule.');
  await decide(await insertLeave('rahul', 'Regular', '2026-11-18', '2026-11-18', 'Fever'), 'Approved', 'Get well soon.');
  await insertLeave('rahul', 'Emergency', '2026-12-01', '2026-12-01', 'Family medical emergency'); // balance now 0 -> emergency allowed

  const adj = await adjustBalance({ userId: ids.priya, delta: 1, reason: 'Compensatory off for weekend recruitment drive', actor });
  if (adj.error) throw new Error(adj.error);

  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  const [bal] = await pool.query('SELECT u.full_name, b.available_days FROM leave_balances b JOIN users u ON u.id = b.user_id WHERE b.user_id IN (?) ORDER BY u.full_name', [Object.values(ids)]);
  console.log('Created 5 demo employees:');
  console.table(manifest.users.map((u) => ({ name: u.name, role: u.role, login: u.email, employee_id: u.employee_id })));
  console.log('Paid leave balances:', bal.map((b) => `${b.full_name}: ${Number(b.available_days)}`).join(' · '));
  console.log('Password for all demo employees: the DEMO_PASSWORD you set for this run.');
  console.log('Next: node scripts/seed-demo-activity.js   (attendance, shift, tasks, requests, alerts)');
} catch (err) {
  console.error('Seed failed:', err.message);
  if (Object.keys(ids).length) {
    await pool.query('DELETE FROM users WHERE id IN (?)', [Object.values(ids)]); // cascades everything created above
    console.error('Rolled back the demo employees created so far.');
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
