import express from 'express';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { emitToRoles, emitToUser } from '../services/websocketService.js';
import { logAdminAction } from '../services/auditLogService.js';
import {
  ensureShiftTablesExist,
  getActiveShiftForUser,
  isOvernightShift,
  calculateShiftDurationHours
} from '../services/shiftService.js';

const router = express.Router();

// Helper to validate time string (HH:MM or HH:MM:SS)
function isValidTimeFormat(val) {
  if (!val || typeof val !== 'string') return false;
  return /^([01]\d|2[0-3]):([0-5]\d)(:([0-5]\d))?$/.test(val.trim());
}

// ----------------------------------------------------------------
// 1. GET /api/shifts/my-shift
// Returns the active shift for the logged-in employee
// ----------------------------------------------------------------
router.get('/my-shift', authenticateToken, async (req, res) => {
  try {
    const shift = await getActiveShiftForUser(req.user.id);
    res.json({
      hasShift: Boolean(shift),
      shift: shift || null
    });
  } catch (err) {
    console.error('Failed to fetch active shift:', err);
    res.status(500).json({ error: 'Failed to fetch active shift.' });
  }
});

// ----------------------------------------------------------------
// 2. GET /api/shifts
// Admin & HR: List all shifts with assigned employee rosters & timing policies
// ----------------------------------------------------------------
router.get('/', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    await ensureShiftTablesExist();

    const [shifts] = await pool.query(`
      SELECT s.id, s.name, s.start_time, s.end_time, 
             s.on_time_cutoff, s.late_cutoff, s.out_of_time_cutoff,
             s.status, s.created_by, s.created_at, s.updated_at
      FROM shifts s
      ORDER BY s.created_at DESC
    `);

    // Fetch active assignments for each shift
    const [assignments] = await pool.query(`
      SELECT sa.id AS assignment_id, sa.shift_id, sa.user_id, sa.effective_from, sa.effective_to,
             u.full_name, u.email, u.employee_id, u.role, u.designation, u.avatar_url, u.status AS user_status
      FROM shift_assignments sa
      JOIN users u ON sa.user_id = u.id
      WHERE (sa.effective_to IS NULL OR sa.effective_to >= CURDATE())
        AND (u.status IS NULL OR u.status <> 'Terminated')
      ORDER BY sa.created_at DESC
    `);

    const result = shifts.map(shift => {
      const assignedUsers = assignments.filter(a => a.shift_id === shift.id);
      const isOvernight = isOvernightShift(shift.start_time, shift.end_time);
      const durationHours = calculateShiftDurationHours(shift.start_time, shift.end_time);

      const startMin = (parseInt(String(shift.start_time).slice(0, 2), 10) * 60) + parseInt(String(shift.start_time).slice(3, 5), 10);
      const onTimeCutoff = shift.on_time_cutoff ? String(shift.on_time_cutoff).slice(0, 5) : null;
      const lateCutoff = shift.late_cutoff ? String(shift.late_cutoff).slice(0, 5) : null;
      const outOfTimeCutoff = shift.out_of_time_cutoff ? String(shift.out_of_time_cutoff).slice(0, 5) : null;

      const onTimeMin = onTimeCutoff ? (parseInt(onTimeCutoff.slice(0, 2), 10) * 60 + parseInt(onTimeCutoff.slice(3, 5), 10)) : (startMin + 5);
      const lateCutoffMin = lateCutoff ? (parseInt(lateCutoff.slice(0, 2), 10) * 60 + parseInt(lateCutoff.slice(3, 5), 10)) : (startMin + 15);
      const outOfTimeMin = outOfTimeCutoff ? (parseInt(outOfTimeCutoff.slice(0, 2), 10) * 60 + parseInt(outOfTimeCutoff.slice(3, 5), 10)) : lateCutoffMin;

      const formatMin = (m) => {
        const h = Math.floor(m / 60) % 24;
        const min = m % 60;
        const p = h >= 12 ? 'PM' : 'AM';
        const dh = h % 12 === 0 ? 12 : h % 12;
        return `${String(dh).padStart(2, '0')}:${String(min).padStart(2, '0')} ${p}`;
      };

      return {
        ...shift,
        start_time: String(shift.start_time).slice(0, 5),
        end_time: String(shift.end_time).slice(0, 5),
        on_time_cutoff: onTimeCutoff || `${String(Math.floor(onTimeMin / 60)).padStart(2, '0')}:${String(onTimeMin % 60).padStart(2, '0')}`,
        late_cutoff: lateCutoff || `${String(Math.floor(lateCutoffMin / 60)).padStart(2, '0')}:${String(lateCutoffMin % 60).padStart(2, '0')}`,
        out_of_time_cutoff: outOfTimeCutoff || `${String(Math.floor(outOfTimeMin / 60)).padStart(2, '0')}:${String(outOfTimeMin % 60).padStart(2, '0')}`,
        is_overnight: isOvernight,
        duration_hours: durationHours,
        policy: {
          on_time_window: `${formatMin(startMin)} – ${formatMin(onTimeMin)}`,
          late_window: `${formatMin(onTimeMin + 1)} – ${formatMin(lateCutoffMin)}`,
          out_of_time_threshold: `After ${formatMin(outOfTimeMin)}`
        },
        assigned_count: assignedUsers.length,
        assigned_employees: assignedUsers
      };
    });

    res.json({ shifts: result });
  } catch (err) {
    console.error('Failed to fetch shifts:', err);
    res.status(500).json({ error: 'Failed to fetch shifts.' });
  }
});

// ----------------------------------------------------------------
// 3. POST /api/shifts
// Admin & HR: Create a new shift with configurable timing policy
// ----------------------------------------------------------------
router.post('/', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { name, startTime, endTime, onTimeCutoff, lateCutoff, outOfTimeCutoff, status = 'Active' } = req.body;

  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Shift name is required.' });
  }
  const trimmedName = String(name).trim();
  if (trimmedName.length > 100) {
    return res.status(400).json({ error: 'Shift name cannot exceed 100 characters.' });
  }

  if (!startTime || !isValidTimeFormat(startTime)) {
    return res.status(400).json({ error: 'Valid start time (HH:MM) is required.' });
  }
  if (!endTime || !isValidTimeFormat(endTime)) {
    return res.status(400).json({ error: 'Valid end time (HH:MM) is required.' });
  }

  if (onTimeCutoff && !isValidTimeFormat(onTimeCutoff)) {
    return res.status(400).json({ error: 'Valid on-time cutoff (HH:MM) is required.' });
  }
  if (lateCutoff && !isValidTimeFormat(lateCutoff)) {
    return res.status(400).json({ error: 'Valid late cutoff (HH:MM) is required.' });
  }
  if (outOfTimeCutoff && !isValidTimeFormat(outOfTimeCutoff)) {
    return res.status(400).json({ error: 'Valid out-of-time cutoff (HH:MM) is required.' });
  }

  const cleanStartTime = startTime.trim().length === 5 ? `${startTime.trim()}:00` : startTime.trim();
  const cleanEndTime = endTime.trim().length === 5 ? `${endTime.trim()}:00` : endTime.trim();

  // If cutoffs not provided, calculate defaults from startTime
  const [sH, sM] = cleanStartTime.split(':').map(Number);
  const startTotal = sH * 60 + sM;
  const defOnTimeMin = (startTotal + 5) % 1440;
  const defLateMin = (startTotal + 15) % 1440;

  const cleanOnTimeCutoff = onTimeCutoff
    ? (onTimeCutoff.trim().length === 5 ? `${onTimeCutoff.trim()}:00` : onTimeCutoff.trim())
    : `${String(Math.floor(defOnTimeMin / 60)).padStart(2, '0')}:${String(defOnTimeMin % 60).padStart(2, '0')}:00`;

  const cleanLateCutoff = lateCutoff
    ? (lateCutoff.trim().length === 5 ? `${lateCutoff.trim()}:00` : lateCutoff.trim())
    : `${String(Math.floor(defLateMin / 60)).padStart(2, '0')}:${String(defLateMin % 60).padStart(2, '0')}:00`;

  const cleanOutOfTimeCutoff = outOfTimeCutoff
    ? (outOfTimeCutoff.trim().length === 5 ? `${outOfTimeCutoff.trim()}:00` : outOfTimeCutoff.trim())
    : cleanLateCutoff;

  const finalStatus = status === 'Inactive' ? 'Inactive' : 'Active';

  try {
    await ensureShiftTablesExist();

    const [insertRes] = await pool.query(
      `INSERT INTO shifts (name, start_time, end_time, on_time_cutoff, late_cutoff, out_of_time_cutoff, status, created_by) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [trimmedName, cleanStartTime, cleanEndTime, cleanOnTimeCutoff, cleanLateCutoff, cleanOutOfTimeCutoff, finalStatus, req.user.id]
    );

    const shiftId = insertRes.insertId;
    const isOvernight = isOvernightShift(cleanStartTime, cleanEndTime);
    const duration = calculateShiftDurationHours(cleanStartTime, cleanEndTime);

    const newShift = {
      id: shiftId,
      name: trimmedName,
      start_time: cleanStartTime.slice(0, 5),
      end_time: cleanEndTime.slice(0, 5),
      on_time_cutoff: cleanOnTimeCutoff.slice(0, 5),
      late_cutoff: cleanLateCutoff.slice(0, 5),
      out_of_time_cutoff: cleanOutOfTimeCutoff.slice(0, 5),
      status: finalStatus,
      is_overnight: isOvernight,
      duration_hours: duration,
      assigned_count: 0,
      assigned_employees: []
    };

    emitToRoles(['Admin', 'HR'], 'shift:created', newShift);

    res.status(201).json({
      message: `Shift "${trimmedName}" created successfully!`,
      shift: newShift
    });
  } catch (err) {
    console.error('Failed to create shift:', err);
    res.status(500).json({ error: 'Failed to create shift.' });
  }
});

// ----------------------------------------------------------------
// 4. PUT /api/shifts/:id
// Admin & HR: Edit an existing shift
// ----------------------------------------------------------------
router.put('/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const shiftId = parseInt(req.params.id, 10);
  if (!shiftId || isNaN(shiftId)) {
    return res.status(400).json({ error: 'Invalid shift ID.' });
  }

  const { name, startTime, endTime, onTimeCutoff, lateCutoff, outOfTimeCutoff, status } = req.body;

  try {
    await ensureShiftTablesExist();

    const [existing] = await pool.query('SELECT * FROM shifts WHERE id = ?', [shiftId]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Shift not found.' });
    }
    const current = existing[0];

    let newName = current.name;
    if (name !== undefined) {
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Shift name cannot be empty.' });
      }
      if (String(name).trim().length > 100) {
        return res.status(400).json({ error: 'Shift name cannot exceed 100 characters.' });
      }
      newName = String(name).trim();
    }

    let newStartTime = current.start_time;
    if (startTime !== undefined) {
      if (!startTime || !isValidTimeFormat(startTime)) {
        return res.status(400).json({ error: 'Valid start time (HH:MM) is required.' });
      }
      newStartTime = startTime.trim().length === 5 ? `${startTime.trim()}:00` : startTime.trim();
    }

    let newEndTime = current.end_time;
    if (endTime !== undefined) {
      if (!endTime || !isValidTimeFormat(endTime)) {
        return res.status(400).json({ error: 'Valid end time (HH:MM) is required.' });
      }
      newEndTime = endTime.trim().length === 5 ? `${endTime.trim()}:00` : endTime.trim();
    }

    let newOnTimeCutoff = current.on_time_cutoff;
    if (onTimeCutoff !== undefined) {
      if (onTimeCutoff && !isValidTimeFormat(onTimeCutoff)) {
        return res.status(400).json({ error: 'Valid on-time cutoff (HH:MM) is required.' });
      }
      newOnTimeCutoff = onTimeCutoff ? (onTimeCutoff.trim().length === 5 ? `${onTimeCutoff.trim()}:00` : onTimeCutoff.trim()) : null;
    }

    let newLateCutoff = current.late_cutoff;
    if (lateCutoff !== undefined) {
      if (lateCutoff && !isValidTimeFormat(lateCutoff)) {
        return res.status(400).json({ error: 'Valid late cutoff (HH:MM) is required.' });
      }
      newLateCutoff = lateCutoff ? (lateCutoff.trim().length === 5 ? `${lateCutoff.trim()}:00` : lateCutoff.trim()) : null;
    }

    let newOutOfTimeCutoff = current.out_of_time_cutoff;
    if (outOfTimeCutoff !== undefined) {
      if (outOfTimeCutoff && !isValidTimeFormat(outOfTimeCutoff)) {
        return res.status(400).json({ error: 'Valid out-of-time cutoff (HH:MM) is required.' });
      }
      newOutOfTimeCutoff = outOfTimeCutoff ? (outOfTimeCutoff.trim().length === 5 ? `${outOfTimeCutoff.trim()}:00` : outOfTimeCutoff.trim()) : null;
    }

    let newStatus = current.status;
    if (status !== undefined) {
      newStatus = status === 'Inactive' ? 'Inactive' : 'Active';
    }

    await pool.query(
      `UPDATE shifts 
       SET name = ?, start_time = ?, end_time = ?, on_time_cutoff = ?, late_cutoff = ?, out_of_time_cutoff = ?, status = ? 
       WHERE id = ?`,
      [newName, newStartTime, newEndTime, newOnTimeCutoff, newLateCutoff, newOutOfTimeCutoff, newStatus, shiftId]
    );

    const isOvernight = isOvernightShift(newStartTime, newEndTime);
    const duration = calculateShiftDurationHours(newStartTime, newEndTime);

    const updatedShift = {
      id: shiftId,
      name: newName,
      start_time: String(newStartTime).slice(0, 5),
      end_time: String(newEndTime).slice(0, 5),
      on_time_cutoff: newOnTimeCutoff ? String(newOnTimeCutoff).slice(0, 5) : null,
      late_cutoff: newLateCutoff ? String(newLateCutoff).slice(0, 5) : null,
      out_of_time_cutoff: newOutOfTimeCutoff ? String(newOutOfTimeCutoff).slice(0, 5) : null,
      status: newStatus,
      is_overnight: isOvernight,
      duration_hours: duration
    };

    // Emit to Admin & HR
    emitToRoles(['Admin', 'HR'], 'shift:updated', updatedShift);

    // Notify all assigned users in real time
    const [assignedUsers] = await pool.query(
      'SELECT user_id FROM shift_assignments WHERE shift_id = ? AND (effective_to IS NULL OR effective_to >= CURDATE())',
      [shiftId]
    );
    for (const u of assignedUsers) {
      const userActiveShift = await getActiveShiftForUser(u.user_id);
      emitToUser(u.user_id, 'shift:updated', userActiveShift || updatedShift);
    }

    res.json({
      message: `Shift "${newName}" updated successfully!`,
      shift: updatedShift
    });
  } catch (err) {
    console.error('Failed to update shift:', err);
    res.status(500).json({ error: 'Failed to update shift.' });
  }
});

// ----------------------------------------------------------------
// 5. DELETE /api/shifts/:id
// Admin & HR: Delete / Deactivate a shift
// ----------------------------------------------------------------
router.delete('/:id', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const shiftId = parseInt(req.params.id, 10);
  if (!shiftId || isNaN(shiftId)) {
    return res.status(400).json({ error: 'Invalid shift ID.' });
  }

  try {
    await ensureShiftTablesExist();

    const [existing] = await pool.query('SELECT * FROM shifts WHERE id = ?', [shiftId]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Shift not found.' });
    }

    // Notify assigned users of shift unassignment
    const [assignedUsers] = await pool.query(
      'SELECT user_id FROM shift_assignments WHERE shift_id = ?',
      [shiftId]
    );

    // Delete assignments and shift
    await pool.query('DELETE FROM shift_assignments WHERE shift_id = ?', [shiftId]);
    await pool.query('DELETE FROM shifts WHERE id = ?', [shiftId]);
    const { id: _sid, ...shiftSnapshot } = existing[0];
    await logAdminAction(req, 'shift.delete', 'shift', shiftId, { shift: shiftSnapshot, assignmentsRemoved: assignedUsers.length, userIds: assignedUsers.map((u) => u.user_id) });

    for (const u of assignedUsers) {
      emitToUser(u.user_id, 'shift:unassigned', { shiftId });
    }
    emitToRoles(['Admin', 'HR'], 'shift:deleted', { shiftId });

    res.json({ message: 'Shift deleted successfully.' });
  } catch (err) {
    console.error('Failed to delete shift:', err);
    res.status(500).json({ error: 'Failed to delete shift.' });
  }
});

// ----------------------------------------------------------------
// 6. POST /api/shifts/:id/assign
// Admin & HR: Assign employee(s) to shift
// ----------------------------------------------------------------
router.post('/:id/assign', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const shiftId = parseInt(req.params.id, 10);
  if (!shiftId || isNaN(shiftId)) {
    return res.status(400).json({ error: 'Invalid shift ID.' });
  }

  const { userIds, effectiveFrom } = req.body;
  const targetUserIds = Array.isArray(userIds) ? userIds : (req.body.userId ? [req.body.userId] : []);

  if (targetUserIds.length === 0) {
    return res.status(400).json({ error: 'At least one valid employee ID is required.' });
  }
  // IDs must be plain strings/numbers (mysql2 expands objects/arrays inside `?` placeholders)
  if (targetUserIds.length > 1000 || !targetUserIds.every((u) => (typeof u === 'string' && u) || Number.isInteger(u))) {
    return res.status(400).json({ error: 'At least one valid employee ID is required.' });
  }

  try {
    await ensureShiftTablesExist();

    const [shiftRows] = await pool.query('SELECT * FROM shifts WHERE id = ?', [shiftId]);
    if (shiftRows.length === 0) {
      return res.status(404).json({ error: 'Shift not found.' });
    }
    const targetShift = shiftRows[0];

    const todayDateStr = typeof effectiveFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)
      ? effectiveFrom
      : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    for (const uid of targetUserIds) {
      // 1. Verify user exists and is not terminated
      const [uRows] = await pool.query('SELECT id, full_name, status, role FROM users WHERE id = ?', [uid]);
      if (uRows.length === 0) {
        return res.status(400).json({ error: `Employee with ID "${uid}" does not exist.` });
      }
      if (uRows[0].status === 'Terminated') {
        return res.status(400).json({ error: `Cannot assign shift to terminated employee "${uRows[0].full_name}".` });
      }

      // 2. End any existing active shift assignments for this employee
      await pool.query(
        `UPDATE shift_assignments
         SET effective_to = DATE_SUB(?, INTERVAL 1 DAY)
         WHERE user_id = ? AND (effective_to IS NULL OR effective_to >= ?)`,
        [todayDateStr, uid, todayDateStr]
      );

      // Clean up identical active assignments on the same date to avoid duplicate rows
      await pool.query(
        `DELETE FROM shift_assignments WHERE user_id = ? AND shift_id = ? AND effective_from = ?`,
        [uid, shiftId, todayDateStr]
      );

      // 3. Create new shift assignment
      await pool.query(
        `INSERT INTO shift_assignments (shift_id, user_id, effective_from, effective_to)
         VALUES (?, ?, ?, NULL)`,
        [shiftId, uid, todayDateStr]
      );

      // Emit realtime update to user
      const userActiveShift = await getActiveShiftForUser(uid, todayDateStr);
      emitToUser(uid, 'shift:assigned', userActiveShift || {
        shiftId: targetShift.id,
        name: targetShift.name,
        start_time: targetShift.start_time,
        end_time: targetShift.end_time,
        status: targetShift.status,
        effective_from: todayDateStr
      });
    }

    emitToRoles(['Admin', 'HR'], 'shift:assignment_updated', { shiftId, assignedCount: targetUserIds.length });

    res.json({
      message: `Assigned ${targetUserIds.length} employee(s) to shift "${targetShift.name}" successfully.`
    });
  } catch (err) {
    console.error('Failed to assign shift:', err);
    res.status(500).json({ error: 'Failed to assign shift.' });
  }
});

// ----------------------------------------------------------------
// 7. POST /api/shifts/:id/unassign
// Admin & HR: Remove an employee from a shift
// ----------------------------------------------------------------
router.post('/:id/unassign', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const shiftId = parseInt(req.params.id, 10);
  const { userId } = req.body;

  if (!shiftId || isNaN(shiftId)) {
    return res.status(400).json({ error: 'Invalid shift ID.' });
  }
  if (!userId || (typeof userId !== 'string' && !Number.isInteger(userId))) {
    return res.status(400).json({ error: 'Employee userId is required.' });
  }

  try {
    await ensureShiftTablesExist();

    const [assignRows] = await pool.query(
      `SELECT id FROM shift_assignments WHERE shift_id = ? AND user_id = ? AND (effective_to IS NULL OR effective_to >= CURDATE())`,
      [shiftId, userId]
    );

    if (assignRows.length === 0) {
      return res.status(404).json({ error: 'Active assignment for this employee and shift was not found.' });
    }

    await pool.query(
      `UPDATE shift_assignments
       SET effective_to = DATE_SUB(CURDATE(), INTERVAL 1 DAY)
       WHERE shift_id = ? AND user_id = ? AND (effective_to IS NULL OR effective_to >= CURDATE())`,
      [shiftId, userId]
    );

    emitToUser(userId, 'shift:unassigned', { shiftId });
    emitToRoles(['Admin', 'HR'], 'shift:assignment_updated', { shiftId, unassignedUser: userId });

    res.json({ message: 'Employee unassigned from shift successfully.' });
  } catch (err) {
    console.error('Failed to unassign employee:', err);
    res.status(500).json({ error: 'Failed to unassign employee.' });
  }
});

export default router;
