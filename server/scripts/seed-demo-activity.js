// Seeds TEMPORARY demo activity so the admin dashboard has something to show:
// 10 working days of attendance, today's check-ins (some late), one approved
// leave covering today, pending requests, tasks, security alerts and a shift.
//
// Every inserted row id is recorded in server/.demo-seed-manifest.json.
// Remove it all with:  node scripts/remove-demo-seed.js
//
// Usage (from server/):  node scripts/seed-demo-activity.js
// Refuses to run when NODE_ENV=production or when a manifest already exists.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';
import { dbIdentity } from './_guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST = path.join(__dirname, '..', '.demo-seed-manifest.json');

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo data with NODE_ENV=production.');
  process.exit(1);
}
if (fs.existsSync(MANIFEST)) {
  console.error('Demo data already seeded. Run scripts/remove-demo-seed.js first.');
  process.exit(1);
}

// Deterministic PRNG so re-seeding gives the same picture
let seed = 20261126;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const pad = (n) => String(n).padStart(2, '0');

// IST wall-clock helpers (pool runs with time_zone +05:30)
const nowIST = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000);
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (day, h, m, s = 0) => `${day} ${pad(h)}:${pad(m)}:${pad(s)}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function workingDays(count, end) {
  const out = [];
  let d = new Date(end);
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.unshift(new Date(d));
    d = addDays(d, -1);
  }
  return out;
}

const manifest = {
  createdAt: new Date().toISOString(),
  ...dbIdentity(), // remove-demo-seed.js refuses to apply this manifest to any other database
  shifts: [], shift_assignments: [], attendance: [], daily_punch_in_photos: [],
  leave_requests: [], attendance_requests: [], field_visit_requests: [], tasks: [], security_alerts: []
};
const track = (table, result) => manifest[table].push(result.insertId);

const conn = await pool.getConnection();
try {
  const [people] = await conn.query(
    `SELECT id, full_name, bound_device_fingerprint FROM users
     WHERE status = 'Active' AND role IN ('Staff','Intern','Accountant','HR')
     ORDER BY created_at ASC`
  );
  const [[admin]] = await conn.query(`SELECT id FROM users WHERE role = 'Admin' AND status = 'Active' ORDER BY created_at ASC LIMIT 1`);
  if (people.length < 5) throw new Error(`Need at least 5 active employees, found ${people.length}.`);
  const adminId = admin?.id || null;

  await conn.beginTransaction();

  // ---- Shift 09:00-18:00, on time until 09:10 ----------------------------------
  const [shiftRes] = await conn.query(
    `INSERT INTO shifts (name, start_time, end_time, on_time_cutoff, late_cutoff, out_of_time_cutoff, status, created_by)
     VALUES ('General Shift (demo)', '09:00:00', '18:00:00', '09:10:00', '10:00:00', '11:00:00', 'Active', ?)`,
    [adminId]
  );
  track('shifts', shiftRes);
  const shiftFrom = ymd(addDays(nowIST, -30));
  for (const p of people) {
    track('shift_assignments', (await conn.query(
      'INSERT INTO shift_assignments (shift_id, user_id, effective_from) VALUES (?, ?, ?)',
      [shiftRes.insertId, p.id, shiftFrom]
    ))[0]);
  }

  // ---- One employee on approved leave today ------------------------------------
  const today = ymd(nowIST);
  const onLeave = people[people.length - 1];
  track('leave_requests', (await conn.query(
    `INSERT INTO leave_requests (user_id, reason, requested_from_date, requested_to_date, final_from_date, final_to_date, reporting_time, status, hr_remark, action_by, decision_at)
     VALUES (?, 'Family function out of town', ?, ?, ?, ?, '09:00 AM', 'Approved', 'Approved. Enjoy!', ?, ?)`,
    [onLeave.id, today, ymd(addDays(nowIST, 1)), today, ymd(addDays(nowIST, 1)), adminId, at(ymd(addDays(nowIST, -2)), 11, 20)]
  ))[0]);

  // ---- Attendance: previous 9 working days + today -----------------------------
  const days = workingDays(10, nowIST);
  const officeLat = 17.72880000;
  const officeLng = 83.30920000;
  for (const [i, d] of days.entries()) {
    const day = ymd(d);
    const isToday = day === today;
    const presentRate = isToday ? 0.72 : 0.78 + rand() * 0.18; // 78-96% on past days
    for (const p of people) {
      if (isToday && p.id === onLeave.id) continue;
      if (rand() > presentRate) continue;
      const late = rand() < (isToday ? 0.3 : 0.18);
      const inH = 9;
      const inM = late ? 11 + Math.floor(rand() * 35) : Math.floor(rand() * 10) - 12 + 12; // late 09:11-09:45, else 09:00-09:09
      const checkIn = at(day, inH, Math.max(0, Math.min(59, inM)), Math.floor(rand() * 60));
      let checkOut = null;
      let hours = null;
      if (!isToday) {
        const outM = 30 + Math.floor(rand() * 75); // 17:30-18:45
        checkOut = at(day, 17 + Math.floor(outM / 60), outM % 60);
        hours = Number((((17 * 60 + outM) - (inH * 60 + inM)) / 60).toFixed(2));
      }
      track('attendance', (await conn.query(
        `INSERT INTO attendance (user_id, date, check_in_time, check_out_time, working_hours, device_fingerprint, ip_address, latitude, longitude, distance_from_office, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, '127.0.0.1', ?, ?, ?, ?, 'Demo seed')`,
        [p.id, day, checkIn, checkOut, hours, p.bound_device_fingerprint || 'DEMO-DEVICE',
          officeLat + (rand() - 0.5) * 0.0004, officeLng + (rand() - 0.5) * 0.0004, Math.round(rand() * 40), late ? 'Late' : 'Present']
      ))[0]);
      if (isToday) {
        track('daily_punch_in_photos', (await conn.query(
          'INSERT INTO daily_punch_in_photos (user_id, date, image_path, punch_in_timestamp) VALUES (?, ?, ?, ?)',
          [p.id, day, 'uploads/demo/punch-placeholder.jpg', checkIn]
        ))[0]);
      }
    }
    if (i === days.length - 1) break;
  }

  // ---- Pending requests ---------------------------------------------------------
  const others = people.filter((p) => p.id !== onLeave.id);
  const leaveReasons = ['Medical appointment', 'Personal work at bank', 'Sister’s wedding preparations'];
  for (let i = 0; i < 2; i++) {
    const from = ymd(addDays(nowIST, 3 + i * 4));
    const to = ymd(addDays(nowIST, 4 + i * 4));
    track('leave_requests', (await conn.query(
      `INSERT INTO leave_requests (user_id, reason, requested_from_date, requested_to_date, final_from_date, final_to_date, reporting_time, status)
       VALUES (?, ?, ?, ?, ?, ?, '09:00 AM', 'Pending')`,
      [others[i].id, leaveReasons[i], from, to, from, to]
    ))[0]);
  }
  const yesterday = ymd(days[days.length - 2]);
  track('attendance_requests', (await conn.query(
    `INSERT INTO attendance_requests (user_id, type, date, requested_time, reason, status)
     VALUES (?, 'Early Check-Out', ?, '17:15:00', 'Doctor appointment in the evening.', 'Pending')`,
    [others[2].id, yesterday]
  ))[0]);
  track('attendance_requests', (await conn.query(
    `INSERT INTO attendance_requests (user_id, type, date, requested_time, reason, status)
     VALUES (?, 'Late Punch-In', ?, '09:40:00', 'Face scan failed twice at the gate; reached on time.', 'Pending')`,
    [others[3].id, yesterday]
  ))[0]);
  track('field_visit_requests', (await conn.query(
    `INSERT INTO field_visit_requests (user_id, date, client_name, client_details, reason, latitude, longitude, location_accuracy, status)
     VALUES (?, ?, 'Vizag Steel Plant', 'IT security audit kickoff', 'Client meeting at site', 17.61330000, 83.19560000, 18.5, 'Pending')`,
    [others[4 % others.length].id, today]
  ))[0]);

  // ---- Tasks ----------------------------------------------------------------------
  const titles = [
    'Prepare monthly attendance report', 'Update employee onboarding checklist', 'Fix payslip PDF alignment',
    'Design Diwali campaign creatives', 'Security awareness training deck', 'Reconcile November expenses',
    'Migrate careers page to new layout', 'Review firewall rule changes', 'Client demo for HRMS module', 'Write API docs for attendance'
  ];
  const statuses = ['Assigned', 'In Progress', 'In Progress', 'Pending', 'Under Review', 'Completed', 'Approved'];
  for (const [i, title] of titles.entries()) {
    track('tasks', (await conn.query(
      `INSERT INTO tasks (user_id, assigned_by, title, description, due_date, priority, status)
       VALUES (?, ?, ?, 'Demo task', ?, ?, ?)`,
      [others[i % others.length].id, adminId, title, ymd(addDays(nowIST, 2 + (i % 6))), pick(['Low', 'Medium', 'High']), statuses[i % statuses.length]]
    ))[0]);
  }

  // ---- Security alerts: two open, one resolved -------------------------------------
  const alerts = [
    [others[5 % others.length].id, 'DEVICE_MISMATCH', 'Login attempted from an unregistered device', 0, -40],
    [others[6 % others.length].id, 'GEO_MISMATCH', 'Punch-in attempted 2.4 km outside the office geofence', 0, -180],
    [others[7 % others.length].id, 'FACE_MISMATCH', 'Face verification failed 3 times', 1, -1500]
  ];
  for (const [uid, type, reason, resolved, minutesAgo] of alerts) {
    const when = new Date(nowIST.getTime() + minutesAgo * 60000);
    const ts = at(ymd(when), when.getHours(), when.getMinutes());
    track('security_alerts', (await conn.query(
      `INSERT INTO security_alerts (user_id, event_type, reason, attempted_ip, attempted_device, is_resolved, resolved_by, resolved_at, created_at)
       VALUES (?, ?, ?, '127.0.0.1', 'DEMO-DEVICE', ?, ?, ?, ?)`,
      [uid, type, reason, resolved, resolved ? adminId : null, resolved ? ts : null, ts]
    ))[0]);
  }

  await conn.commit();
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));

  const todayCount = manifest.daily_punch_in_photos.length;
  console.log(`Seeded demo activity for ${people.length} active employees.`);
  console.log(`  attendance rows: ${manifest.attendance.length} over ${days.length} working days (${todayCount} checked in today)`);
  console.log(`  leave: 1 approved (today) + 2 pending · attendance requests: 2 · field visits: 1 · tasks: ${manifest.tasks.length} · alerts: 3 (2 open)`);
  console.log(`  manifest: ${path.relative(process.cwd(), MANIFEST)}`);
} catch (err) {
  await conn.rollback();
  console.error('Seed failed, rolled back:', err.code || '', err.message);
  process.exitCode = 1;
} finally {
  conn.release();
  await pool.end();
}
