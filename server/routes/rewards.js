import express from 'express';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { emitToUser, emitToRoles, emitToAll } from '../services/websocketService.js';

import { notifyUsers } from '../services/pushService.js';
const router = express.Router();

// Upper bound for a single award (guards against typos like 99,999,999)
const MAX_POINTS_PER_AWARD = 1000;

// ---- Task-linked awards: rewards.task_id + one award per task (idempotent) ----
let rewardTaskSchemaReady = null;
function ensureRewardTaskColumn() {
  if (!rewardTaskSchemaReady) {
    rewardTaskSchemaReady = (async () => {
      const [cols] = await pool.query("SHOW COLUMNS FROM rewards LIKE 'task_id'");
      if (!cols.length) await pool.query('ALTER TABLE rewards ADD COLUMN task_id int unsigned DEFAULT NULL AFTER awarded_by');
      const [idx] = await pool.query("SHOW INDEX FROM rewards WHERE Key_name = 'uniq_rewards_task'");
      if (!idx.length) await pool.query('ALTER TABLE rewards ADD UNIQUE KEY uniq_rewards_task (task_id)');
      const [fk] = await pool.query("SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'fk_rewards_task'");
      if (!fk.length) await pool.query('ALTER TABLE rewards ADD CONSTRAINT fk_rewards_task FOREIGN KEY (task_id) REFERENCES tasks (id) ON DELETE SET NULL');
    })().catch((e) => { rewardTaskSchemaReady = null; throw e; });
  }
  return rewardTaskSchemaReady;
}
ensureRewardTaskColumn().catch((e) => console.error('[REWARDS] task_id column:', e.message));

// ----------------------------------------------------------------
// 1. GET /api/rewards/summary
// Get points and badges for logged-in user
// ----------------------------------------------------------------
router.get('/summary', authenticateToken, async (req, res) => {
  try {
    const [rewards] = await pool.query(
      `SELECT r.*, u.full_name as awarded_by_name 
       FROM rewards r
       LEFT JOIN users u ON r.awarded_by = u.id
       WHERE r.user_id = ?
       ORDER BY r.created_at DESC`,
      [req.user.id]
    );

    // Sum points strictly from legitimate reward records in rewards table
    const [sumRow] = await pool.query(
      'SELECT COALESCE(SUM(points), 0) as total_points FROM rewards WHERE user_id = ?',
      [req.user.id]
    );
    const legitimatePoints = Number(sumRow[0]?.total_points || 0);

    // Synchronize users table reward_points cache
    await pool.query('UPDATE users SET reward_points = ? WHERE id = ?', [legitimatePoints, req.user.id]);

    // awarded_by is the awarding Admin/HR's user id (the UI shows awarded_by_name): don't hand it to employees
    if (req.user.role !== 'Admin' && req.user.role !== 'HR') {
      for (const r of rewards) delete r.awarded_by;
    }

    res.json({
      points: legitimatePoints,
      rewards
    });
  } catch (err) {
    console.error('Error fetching rewards:', err);
    res.status(500).json({ error: 'Error fetching rewards.' });
  }
});

// ----------------------------------------------------------------
// 2. POST /api/rewards/award
// Admin/HR: Evaluate employee performance points (Option A: Task / Option B: Manual)
// ----------------------------------------------------------------
router.post('/award', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { points, weekNumber, badgeName, reason, taskId } = req.body;
  let userId = req.body.userId;

  if (!userId || !points) {
    return res.status(400).json({ error: 'User ID and Evaluation Points are required.' });
  }

  const pts = Number(points);
  if (!Number.isInteger(pts) || pts <= 0) {
    return res.status(400).json({ error: 'Points must be a positive integer.' });
  }
  if (pts > MAX_POINTS_PER_AWARD) {
    return res.status(400).json({ error: `A single award cannot exceed ${MAX_POINTS_PER_AWARD} points.` });
  }

  if (typeof userId !== 'string' && typeof userId !== 'number') {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  if (reason !== undefined && reason !== null && (typeof reason !== 'string' || reason.length > 2000)) {
    return res.status(400).json({ error: 'Reason must be text of 2000 characters or fewer.' });
  }
  if (badgeName !== undefined && badgeName !== null && (typeof badgeName !== 'string' || badgeName.length > 100)) {
    return res.status(400).json({ error: 'Badge name must be text of 100 characters or fewer.' });
  }

  if (String(userId) === String(req.user.id)) {
    return res.status(403).json({ error: 'You cannot award performance points to yourself.' });
  }

  try {
    const week = parseInt(weekNumber) || 1;

    const [uRows] = await pool.query('SELECT id FROM users WHERE id = ?', [userId]);
    if (uRows.length === 0) {
      return res.status(404).json({ error: 'Employee not found.' });
    }
    // Use the canonical id from the DB: the id column's collation is case/trailing-space insensitive,
    // so a variant like "<own-id> " or an upper-cased id would otherwise slip past the self-award check.
    userId = uRows[0].id;
    if (userId === req.user.id) {
      return res.status(403).json({ error: 'You cannot award performance points to yourself.' });
    }

    let taskContext = '';
    if (taskId) {
      await ensureRewardTaskColumn();
      const [tRows] = await pool.query('SELECT title, user_id, status FROM tasks WHERE id = ?', [taskId]);
      if (tRows.length === 0) {
        return res.status(404).json({ error: 'Task not found.' });
      }
      if (tRows[0].user_id !== userId) {
        return res.status(400).json({ error: 'This task is not assigned to the selected employee.' });
      }
      if (tRows[0].status !== 'Approved' && tRows[0].status !== 'Completed') {
        return res.status(400).json({ error: 'Points can only be awarded for approved tasks.' });
      }
      const [already] = await pool.query('SELECT id FROM rewards WHERE task_id = ? LIMIT 1', [taskId]);
      if (already.length) {
        return res.status(409).json({ error: 'Points have already been awarded for this task.' });
      }
      taskContext = ` [Task: ${tRows[0].title}]`;
    }

    const finalReason = `${(reason || 'Performance recognition').trim()}${taskContext}`;
    const evaluationBadge = badgeName || (taskId ? 'Task Completion & Quality' : `Sprint Week ${week} Assessment`);

    if (taskId) {
      try {
        await pool.query(
          `INSERT INTO rewards (user_id, awarded_by, task_id, points, badge_name, reason)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [userId, req.user.id, taskId, pts, evaluationBadge, finalReason]
        );
      } catch (insErr) {
        if (insErr.code === 'ER_DUP_ENTRY') {
          return res.status(409).json({ error: 'Points have already been awarded for this task.' });
        }
        throw insErr;
      }
    } else {
      await pool.query(
        `INSERT INTO rewards (user_id, awarded_by, points, badge_name, reason)
         VALUES (?, ?, ?, ?, ?)`,
        [userId, req.user.id, pts, evaluationBadge, finalReason]
      );
    }

    await pool.query('UPDATE users SET reward_points = reward_points + ? WHERE id = ?', [pts, userId]);

    // Check current month points for user
    const [monthRows] = await pool.query(
      `SELECT COALESCE(SUM(points), 0) as current_month_points 
       FROM rewards 
       WHERE user_id = ? AND MONTH(created_at) = MONTH(CURDATE()) AND YEAR(created_at) = YEAR(CURDATE())`,
      [userId]
    );
    const currentMonthPts = Number(monthRows[0]?.current_month_points || 0);

    notifyUsers([userId], { title: 'You Earned Points', body: `+${pts} performance points${badgeName ? ` · ${String(badgeName).slice(0, 40)}` : ''}.`, url: '/rewards', tag: `reward-${userId}-${Date.now()}`, type: 'success' }, { excludeUserId: req.user.id });

    try {
      emitToUser(userId, 'rewards:updated', {
        userId,
        pointsAwarded: pts,
        currentMonthPoints: currentMonthPts,
        badgeName: evaluationBadge,
        reason: finalReason
      });
      emitToRoles(['Admin', 'HR'], 'rewards:updated', {
        userId,
        pointsAwarded: pts,
        currentMonthPoints: currentMonthPts
      });
      emitToAll('leaderboard:updated', {
        userId,
        pointsAwarded: pts
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Rewards award emission error:', wsErr.message);
    }

    res.status(201).json({ 
      message: `Performance Points Recorded: +${pts} pts successfully awarded to employee!`,
      currentMonthPoints: currentMonthPts,
      pointsAwarded: pts
    });
  } catch (err) {
    console.error('Error recording evaluation:', err);
    res.status(500).json({ error: 'Error recording evaluation.' });
  }
});

// ----------------------------------------------------------------
// 2b. GET /api/rewards/awardable-tasks?userId=
// Admin/HR: approved tasks of an employee that have not received an award yet
// ----------------------------------------------------------------
router.get('/awardable-tasks', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { userId } = req.query;
  if (!userId) {
    return res.status(400).json({ error: 'User ID is required.' });
  }
  try {
    await ensureRewardTaskColumn();
    const [tasks] = await pool.query(
      `SELECT t.id, t.title, t.status, t.priority, t.due_date, t.updated_at
       FROM tasks t
       WHERE t.user_id = ? AND t.status IN ('Approved', 'Completed')
         AND NOT EXISTS (SELECT 1 FROM rewards r WHERE r.task_id = t.id)
       ORDER BY t.updated_at DESC`,
      [userId]
    );
    res.json({ tasks });
  } catch (err) {
    console.error('Error fetching awardable tasks:', err);
    res.status(500).json({ error: 'Error fetching awardable tasks.' });
  }
});

// ----------------------------------------------------------------
// 3. GET /api/rewards/leaderboard/global
// Global Community Leaderboard (Rankings across Staff & Interns)
// ----------------------------------------------------------------
router.get('/leaderboard/global', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.role, u.designation, u.avatar_url, u.employee_id,
              COALESCE((SELECT SUM(points) FROM rewards WHERE user_id = u.id), u.reward_points, 0) as reward_points,
              COUNT(DISTINCT t.id) as completed_tasks,
              COUNT(DISTINCT a.id) as attendance_count
       FROM users u
       LEFT JOIN tasks t ON u.id = t.user_id AND t.status IN ('Approved', 'Completed')
       LEFT JOIN attendance a ON u.id = a.user_id AND a.status = 'Present'
       WHERE LOWER(TRIM(u.role)) IN ('staff', 'intern')
         AND (u.status != 'Terminated' OR u.status IS NULL)
       GROUP BY u.id
       ORDER BY reward_points DESC, completed_tasks DESC, u.full_name ASC
       LIMIT 100`
    );

    const formattedRows = rows.map(r => ({
      ...r,
      reward_points: Number(r.reward_points) || 0,
      completed_tasks: Number(r.completed_tasks) || 0,
      attendance_count: Number(r.attendance_count) || 0
    }));

    res.json({ leaderboard: formattedRows });
  } catch (err) {
    console.error('Error fetching global leaderboard:', err);
    res.status(500).json({ error: 'Error fetching global leaderboard.' });
  }
});

// ----------------------------------------------------------------
// 4. GET /api/rewards/leaderboard/intern
// Intern Cohort Leaderboard (Interns Only)
// ----------------------------------------------------------------
router.get('/leaderboard/intern', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.role, u.designation, u.avatar_url, u.employee_id,
              COALESCE((SELECT SUM(points) FROM rewards WHERE user_id = u.id), u.reward_points, 0) as reward_points,
              COUNT(DISTINCT t.id) as completed_tasks,
              COUNT(DISTINCT a.id) as attendance_count
       FROM users u
       LEFT JOIN tasks t ON u.id = t.user_id AND t.status IN ('Approved', 'Completed')
       LEFT JOIN attendance a ON u.id = a.user_id AND a.status = 'Present'
       WHERE LOWER(TRIM(u.role)) = 'intern'
         AND (u.status != 'Terminated' OR u.status IS NULL)
       GROUP BY u.id
       ORDER BY reward_points DESC, completed_tasks DESC, u.full_name ASC
       LIMIT 100`
    );

    const formattedRows = rows.map(r => ({
      ...r,
      reward_points: Number(r.reward_points) || 0,
      completed_tasks: Number(r.completed_tasks) || 0,
      attendance_count: Number(r.attendance_count) || 0
    }));

    res.json({ leaderboard: formattedRows });
  } catch (err) {
    console.error('Error fetching intern leaderboard:', err);
    res.status(500).json({ error: 'Error fetching intern leaderboard.' });
  }
});

// ----------------------------------------------------------------
// 5. GET /api/rewards/leaderboard/staff
// Top Staff Leaderboard (Staff Only)
// ----------------------------------------------------------------
router.get('/leaderboard/staff', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name, u.role, u.designation, u.avatar_url, u.employee_id,
              COALESCE((SELECT SUM(points) FROM rewards WHERE user_id = u.id), u.reward_points, 0) as reward_points,
              COUNT(DISTINCT t.id) as completed_tasks,
              COUNT(DISTINCT a.id) as attendance_count
       FROM users u
       LEFT JOIN tasks t ON u.id = t.user_id AND t.status IN ('Approved', 'Completed')
       LEFT JOIN attendance a ON u.id = a.user_id AND a.status = 'Present'
       WHERE LOWER(TRIM(u.role)) = 'staff'
         AND (u.status != 'Terminated' OR u.status IS NULL)
       GROUP BY u.id
       ORDER BY reward_points DESC, completed_tasks DESC, u.full_name ASC
       LIMIT 100`
    );

    const formattedRows = rows.map(r => ({
      ...r,
      reward_points: Number(r.reward_points) || 0,
      completed_tasks: Number(r.completed_tasks) || 0,
      attendance_count: Number(r.attendance_count) || 0
    }));

    res.json({ leaderboard: formattedRows });
  } catch (err) {
    console.error('Error fetching staff leaderboard:', err);
    res.status(500).json({ error: 'Error fetching staff leaderboard.' });
  }
});

const PALETTE = [
  '#0284c7', // Sky Blue
  '#8b5cf6', // Purple
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#6366f1', // Indigo
  '#f97316', // Orange
  '#14b8a6', // Teal
  '#84cc16', // Lime
  '#a855f7', // Violet
  '#e11d48'  // Rose
];

function getISTDateStr(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}

function getPeriodConfig(period = 'today', specificDate) {
  const now = new Date();
  const todayStr = getISTDateStr(now);

  if (period === 'today') {
    return {
      period: 'today',
      title: "Today's Performance Points",
      dateRangeStr: todayStr,
      timeLabels: ['09:00 AM', '11:00 AM', '01:00 PM', '03:00 PM', '05:00 PM', '07:00 PM', '09:00 PM'],
      type: 'hours',
      hours: [9, 11, 13, 15, 17, 19, 21],
      targetDate: todayStr
    };
  }

  if (period === 'specific') {
    const targetDate = specificDate || todayStr;
    return {
      period: 'specific',
      title: `Points on ${targetDate}`,
      dateRangeStr: targetDate,
      timeLabels: ['09:00 AM', '11:00 AM', '01:00 PM', '03:00 PM', '05:00 PM', '07:00 PM', '09:00 PM'],
      type: 'hours',
      hours: [9, 11, 13, 15, 17, 19, 21],
      targetDate
    };
  }

  // Calendar arithmetic on the IST date only (single IST conversion via getISTDateStr)
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const utcDay = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
  const ymd = (d) => d.toISOString().slice(0, 10);
  const label = (d, opts) => d.toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

  if (period === 'last_week') {
    // Previous calendar week, Monday -> Sunday (IST)
    const today = utcDay(ty, tm, td);
    const daysSinceMonday = (today.getUTCDay() + 6) % 7; // Mon = 0 ... Sun = 6
    const lastMonday = utcDay(ty, tm, td - daysSinceMonday - 7);

    const weekLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const weekDays = [];
    const dateStrings = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(lastMonday.getTime() + i * 86400000);
      dateStrings.push(ymd(d));
      weekDays.push(`${weekLabels[i]} (${d.getUTCDate()} ${label(d, { month: 'short' })})`);
    }

    return {
      period: 'last_week',
      title: 'Last Week Points (Mon - Sun)',
      dateRangeStr: `${dateStrings[0]} to ${dateStrings[6]}`,
      timeLabels: weekDays,
      type: 'days',
      dateStrings
    };
  }

  if (period === 'last_month') {
    // Previous calendar month (IST), sampled at ~5-day intervals ending on the month's last day
    const first = utcDay(ty, tm - 1, 1);
    const last = utcDay(ty, tm, 0);
    const lastDay = last.getUTCDate();
    const dateStrings = [];
    const timeLabels = [];

    [5, 10, 15, 20, 25, lastDay].forEach((day) => {
      const d = utcDay(first.getUTCFullYear(), first.getUTCMonth() + 1, day);
      dateStrings.push(ymd(d));
      timeLabels.push(label(d, { month: 'short', day: 'numeric' }));
    });

    const startDateStr = ymd(first);
    const endDateStr = ymd(last);

    return {
      period: 'last_month',
      title: `Last Month Performance Points (${label(first, { month: 'long', year: 'numeric' })})`,
      dateRangeStr: `${startDateStr} to ${endDateStr}`,
      timeLabels,
      type: 'month_intervals',
      dateStrings,
      startDateStr,
      endDateStr
    };
  }

  return getPeriodConfig('today');
}

// ----------------------------------------------------------------
// 5. GET /api/rewards/admin/all
// Comprehensive Performance Points Management & Line Graph Time-Series for Admin & HR
// ----------------------------------------------------------------
router.get('/admin/all', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { period = 'today', date } = req.query;

  try {
    const periodConfig = getPeriodConfig(period, date);

    // 1. All active eligible employees (Staff & Interns)
    const [employees] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.role, u.designation, u.avatar_url, u.reward_points, u.employee_id
       FROM users u
       WHERE u.role IN ('Staff', 'Intern') AND (u.status != 'Terminated' OR u.status IS NULL)
       ORDER BY u.reward_points DESC, u.full_name ASC`
    );

    // 2. Fetch reward records for selected period
    let periodRewards = [];
    if (periodConfig.type === 'hours') {
      const [rRows] = await pool.query(
        `SELECT id, user_id, points, badge_name, reason, created_at,
                HOUR(created_at) as reward_hour,
                DATE_FORMAT(created_at, '%Y-%m-%d') as reward_date
         FROM rewards
         WHERE DATE(created_at) = ?`,
        [periodConfig.targetDate]
      );
      periodRewards = rRows;
    } else if (periodConfig.type === 'days') {
      const [rRows] = await pool.query(
        `SELECT id, user_id, points, badge_name, reason, created_at,
                DATE_FORMAT(created_at, '%Y-%m-%d') as reward_date
         FROM rewards
         WHERE DATE(created_at) BETWEEN ? AND ?`,
        [periodConfig.dateStrings[0], periodConfig.dateStrings[periodConfig.dateStrings.length - 1]]
      );
      periodRewards = rRows;
    } else if (periodConfig.type === 'month_intervals') {
      const [rRows] = await pool.query(
        `SELECT id, user_id, points, badge_name, reason, created_at,
                DATE_FORMAT(created_at, '%Y-%m-%d') as reward_date
         FROM rewards
         WHERE DATE(created_at) BETWEEN ? AND ?`,
        [periodConfig.startDateStr, periodConfig.endDateStr]
      );
      periodRewards = rRows;
    }

    // 3. Construct individual employee line series and period point sums
    const employeeSeries = employees.map((emp, index) => {
      const color = PALETTE[index % PALETTE.length];
      const empRewards = periodRewards.filter(r => r.user_id === emp.id);
      const totalPeriodPoints = empRewards.reduce((sum, r) => sum + (Number(r.points) || 0), 0);

      let seriesData = [];

      if (periodConfig.type === 'hours') {
        // Compute cumulative points up to each hour slot
        seriesData = periodConfig.hours.map((targetHour) => {
          const matching = empRewards.filter(r => r.reward_hour <= targetHour);
          return matching.reduce((sum, r) => sum + (Number(r.points) || 0), 0);
        });
      } else if (periodConfig.type === 'days') {
        // Compute cumulative points through Mon -> Sun
        let runningTotal = 0;
        seriesData = periodConfig.dateStrings.map((dayStr) => {
          const dayPoints = empRewards
            .filter(r => r.reward_date === dayStr)
            .reduce((sum, r) => sum + (Number(r.points) || 0), 0);
          runningTotal += dayPoints;
          return runningTotal;
        });
      } else if (periodConfig.type === 'month_intervals') {
        // Compute cumulative points up to each interval date
        seriesData = periodConfig.dateStrings.map((intervalDateStr) => {
          return empRewards
            .filter(r => r.reward_date <= intervalDateStr)
            .reduce((sum, r) => sum + (Number(r.points) || 0), 0);
        });
      }

      return {
        id: emp.id,
        full_name: emp.full_name,
        employee_id: emp.employee_id,
        role: emp.role,
        designation: emp.designation,
        avatar_url: emp.avatar_url,
        color,
        overall_points: Number(emp.reward_points) || 0,
        period_points: totalPeriodPoints,
        data: seriesData
      };
    });

    // 4. Compute Employee Rankings sorted by Period Points (Highest to Lowest)
    const ranking = [...employeeSeries]
      .sort((a, b) => b.period_points - a.period_points || b.overall_points - a.overall_points || a.full_name.localeCompare(b.full_name))
      .map((emp, idx) => ({
        rank: idx + 1,
        ...emp
      }));

    // 5. Total points awarded across all employees in this period
    const totalPeriodPointsAwarded = periodRewards.reduce((sum, r) => sum + (Number(r.points) || 0), 0);

    // 6. Recent award history
    const [history] = await pool.query(
      `SELECT r.id, r.user_id, r.points, r.badge_name, r.reason, r.created_at,
              u.full_name as recipient_name, u.role as recipient_role, u.employee_id, u.avatar_url,
              a.full_name as awarded_by_name
       FROM rewards r
       JOIN users u ON r.user_id = u.id
       LEFT JOIN users a ON r.awarded_by = a.id
       ORDER BY r.created_at DESC
       LIMIT 100`
    );

    res.json({
      periodConfig,
      timeLabels: periodConfig.timeLabels,
      employeeSeries,
      ranking,
      totalPeriodPointsAwarded,
      employees,
      history,
      monthlyMax: 120,
      weeklyMax: 30
    });
  } catch (err) {
    console.error('Error fetching admin rewards:', err);
    res.status(500).json({ error: 'Error fetching reward data.' });
  }
});

// ----------------------------------------------------------------
// 6. GET /api/rewards/stats
// Admin/HR analytics graphs: Points distribution, top performers, monthly trends
// ----------------------------------------------------------------
router.get('/stats', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [roleStats] = await pool.query(
      `SELECT role, AVG(reward_points) as avg_points, COUNT(*) as user_count, SUM(reward_points) as total_points
       FROM users 
       WHERE status = 'Active'
       GROUP BY role`
    );

    const [recentRewards] = await pool.query(
      `SELECT r.id, r.points, r.badge_name, r.reason, r.created_at,
              u.full_name as recipient_name, u.role as recipient_role,
              a.full_name as awarded_by_name
       FROM rewards r
       JOIN users u ON r.user_id = u.id
       JOIN users a ON r.awarded_by = a.id
       ORDER BY r.created_at DESC
       LIMIT 10`
    );

    res.json({ roleStats, recentRewards });
  } catch (err) {
    console.error('Error fetching reward stats:', err);
    res.status(500).json({ error: 'Error fetching reward stats.' });
  }
});

export default router;
