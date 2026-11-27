import express from 'express';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { emitToUser, emitToRoles, emitToAll } from '../services/websocketService.js';

import { notifyUsers, notifyRoles, firstName, shortDate } from '../services/pushService.js';
const router = express.Router();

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
  const { userId, points, weekNumber, badgeName, reason, taskId } = req.body;

  if (!userId || !points) {
    return res.status(400).json({ error: 'User ID and Evaluation Points are required.' });
  }

  const pts = parseInt(points);
  if (isNaN(pts) || pts <= 0) {
    return res.status(400).json({ error: 'Points must be a positive integer.' });
  }

  try {
    const week = parseInt(weekNumber) || 1;

    let taskContext = '';
    if (taskId) {
      const [tRows] = await pool.query('SELECT title FROM tasks WHERE id = ?', [taskId]);
      if (tRows.length > 0) {
        taskContext = ` [Task: ${tRows[0].title}]`;
      }
    }

    const finalReason = `${(reason || 'Performance recognition').trim()}${taskContext}`;
    const evaluationBadge = badgeName || (taskId ? 'Task Completion & Quality' : `Sprint Week ${week} Assessment`);

    await pool.query(
      `INSERT INTO rewards (user_id, awarded_by, points, badge_name, reason)
       VALUES (?, ?, ?, ?, ?)`,
      [userId, req.user.id, pts, evaluationBadge, finalReason]
    );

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
       LEFT JOIN tasks t ON u.id = t.user_id AND t.status = 'Completed'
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
       LEFT JOIN tasks t ON u.id = t.user_id AND t.status = 'Completed'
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
       LEFT JOIN tasks t ON u.id = t.user_id AND t.status = 'Completed'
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

  if (period === 'last_week') {
    // Mon -> Sat only (Sunday excluded)
    const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const currentDay = istNow.getDay(); // 0 is Sun, 1 is Mon, ... 6 is Sat
    const diffToMonday = currentDay === 0 ? -6 : 1 - currentDay;
    const monday = new Date(istNow);
    monday.setDate(istNow.getDate() + diffToMonday);

    const weekDays = [];
    const weekLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dateStrings = [];

    for (let i = 0; i < 6; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const yyyymmdd = getISTDateStr(d);
      dateStrings.push(yyyymmdd);
      const dayNum = d.getDate();
      const monthStr = d.toLocaleString('en-US', { month: 'short' });
      weekDays.push(`${weekLabels[i]} (${dayNum} ${monthStr})`);
    }

    return {
      period: 'last_week',
      title: 'Last Week Points (Mon - Sat)',
      dateRangeStr: `${dateStrings[0]} to ${dateStrings[5]}`,
      timeLabels: weekDays,
      type: 'days',
      dateStrings
    };
  }

  if (period === 'last_month') {
    const istNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const dateStrings = [];
    const timeLabels = [];

    const stepDays = [25, 20, 15, 10, 5, 0];
    stepDays.forEach(offset => {
      const d = new Date(istNow);
      d.setDate(istNow.getDate() - offset);
      const yyyymmdd = getISTDateStr(d);
      dateStrings.push(yyyymmdd);
      timeLabels.push(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    });

    const startDate = new Date(istNow);
    startDate.setDate(istNow.getDate() - 30);
    const startDateStr = getISTDateStr(startDate);

    return {
      period: 'last_month',
      title: 'Last One Month Performance Points',
      dateRangeStr: `${startDateStr} to ${todayStr}`,
      timeLabels,
      type: 'month_intervals',
      dateStrings,
      startDateStr,
      endDateStr: todayStr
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
        [periodConfig.dateStrings[0], periodConfig.dateStrings[5]]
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
        let runningTotal = 0;
        seriesData = periodConfig.hours.map((targetHour) => {
          const matching = empRewards.filter(r => r.reward_hour <= targetHour);
          return matching.reduce((sum, r) => sum + (Number(r.points) || 0), 0);
        });
      } else if (periodConfig.type === 'days') {
        // Compute cumulative points through Mon -> Sat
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
