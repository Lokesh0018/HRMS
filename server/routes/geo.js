import express from 'express';
import pool from '../config/db.js';
import { isSystemAdministrator } from '../services/auditLogService.js';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/role.js';
import { emitToAll } from '../services/websocketService.js';

const router = express.Router();

// Ensure history table exists
(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS geo_config_history (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        latitude DECIMAL(10, 8) NOT NULL,
        longitude DECIMAL(11, 8) NOT NULL,
        radius_meters INT NOT NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        changed_by VARCHAR(100) NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch (err) {
    console.error('Error initializing geo_config_history table:', err.message);
  }
})();

// Helper to format canonical geo config object
// `updated_by` is an Admin/HR user id: only returned to Admin/HR (user ids are what the lockout endpoints take)
function formatGeoConfig(row, viewer = null) {
  if (!row) return null;
  const out = {
    id: row.id,
    name: row.name,
    latitude: String(row.latitude),
    longitude: String(row.longitude),
    radius_meters: Number(row.radius_meters),
    is_active: Number(row.is_active),
    updated_by: row.updated_by,
    updated_at: row.updated_at
  };
  if (viewer && viewer.role !== 'Admin' && viewer.role !== 'HR') delete out.updated_by;
  return out;
}

// ----------------------------------------------------------------
// 1. GET /api/geo
// Active Canonical Geofence Configuration
// ----------------------------------------------------------------
router.get('/', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, 
              CAST(latitude AS CHAR) as latitude, 
              CAST(longitude AS CHAR) as longitude, 
              radius_meters, is_active, updated_by, updated_at 
       FROM geo_config 
       WHERE id = 1 
       LIMIT 1`
    );

    if (rows.length === 0) {
      // Check if any other row exists
      const [allRows] = await pool.query(
        `SELECT id, name, 
                CAST(latitude AS CHAR) as latitude, 
                CAST(longitude AS CHAR) as longitude, 
                radius_meters, is_active, updated_by, updated_at 
         FROM geo_config 
         ORDER BY id ASC 
         LIMIT 1`
      );

      if (allRows.length > 0) {
        return res.json({ geoConfig: formatGeoConfig(allRows[0], req.user) });
      }

      // Default fallback if table is completely empty
      return res.json({
        geoConfig: {
          id: 1,
          name: 'Shm Technologies HQ',
          latitude: '17.81514200',
          longitude: '83.35707400',
          radius_meters: 200,
          is_active: 1
        }
      });
    }

    res.json({ geoConfig: formatGeoConfig(rows[0], req.user) });
  } catch (err) {
    console.error('Error fetching geo config:', err);
    res.status(500).json({ error: 'Error fetching geo config.' });
  }
});

// ----------------------------------------------------------------
// 2. GET /api/geo/history
// Retrieve previous geofence configurations
// ----------------------------------------------------------------
router.get('/history', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  try {
    const [history] = await pool.query(
      `SELECT h.id, h.name, 
              CAST(h.latitude AS CHAR) as latitude, 
              CAST(h.longitude AS CHAR) as longitude, 
              h.radius_meters, h.is_active, h.changed_by, h.created_at,
              u.full_name as changed_by_name, u.role as changed_by_role, u.employee_id as changed_by_code
       FROM geo_config_history h
       LEFT JOIN users u ON h.changed_by = u.id
       ORDER BY h.created_at DESC, h.id DESC
       LIMIT 50`
    );

    res.json({ history });
  } catch (err) {
    console.error('Error fetching geo history:', err);
    res.status(500).json({ error: 'Error fetching geo history.' });
  }
});

// ----------------------------------------------------------------
// 3. PUT /api/geo
// Admin/HR configure office coordinates & radius (persists exact coordinates and logs to history)
// ----------------------------------------------------------------
router.put('/', authenticateToken, requireRoles(['Admin', 'HR']), async (req, res) => {
  const { name, latitude, longitude, radiusMeters, isActive } = req.body;

  if (latitude === undefined || longitude === undefined || radiusMeters === undefined) {
    return res.status(400).json({ error: 'Latitude, Longitude, and Radius (meters) are required' });
  }

  const lat = Number(latitude);
  const lng = Number(longitude);
  const radius = parseInt(radiusMeters, 10);
  const active = isActive !== undefined ? (isActive ? 1 : 0) : 1;
  const configName = ((name && String(name).trim()) || 'Shm Technologies HQ').slice(0, 255);

  if (isNaN(lat) || lat < -90 || lat > 90) {
    return res.status(400).json({ error: 'Invalid latitude coordinate. Must be between -90 and 90 degrees.' });
  }

  if (isNaN(lng) || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Invalid longitude coordinate. Must be between -180 and 180 degrees.' });
  }

  if (isNaN(radius) || radius < 10 || radius > 50000) {
    return res.status(400).json({ error: 'Invalid radius. Must be between 10 and 50,000 meters.' });
  }

  try {
    // 1. Update single canonical active configuration (id = 1)
    await pool.query(
      `INSERT INTO geo_config (id, name, latitude, longitude, radius_meters, is_active, updated_by)
       VALUES (1, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE 
         name = VALUES(name), 
         latitude = VALUES(latitude), 
         longitude = VALUES(longitude), 
         radius_meters = VALUES(radius_meters), 
         is_active = VALUES(is_active), 
         updated_by = VALUES(updated_by),
         updated_at = NOW()`,
      [configName, lat, lng, radius, active, req.user.id]
    );

    // 2. Insert exact newly saved configuration into history log (not recorded for the System Administrator)
    if (!isSystemAdministrator(req.user)) {
      await pool.query(
        `INSERT INTO geo_config_history (name, latitude, longitude, radius_meters, is_active, changed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NOW())`,
        [configName, lat, lng, radius, active, req.user.id]
      );
    }

    // 3. Fetch canonical persisted record to return exact stored values
    const [savedRows] = await pool.query(
      `SELECT id, name, 
              CAST(latitude AS CHAR) as latitude, 
              CAST(longitude AS CHAR) as longitude, 
              radius_meters, is_active, updated_by, updated_at 
       FROM geo_config 
       WHERE id = 1 
       LIMIT 1`
    );

    const savedConfig = formatGeoConfig(savedRows[0]);

    // Emit dedicated geofence configuration WebSocket event AFTER DB commit succeeds
    try {
      // Broadcast to every role: strip the Admin/HR user id
      emitToAll('GEOFENCE_CONFIG_UPDATED', {
        geoConfig: formatGeoConfig(savedRows[0], { role: 'Staff' })
      });
    } catch (wsErr) {
      console.error('[WEBSOCKET] Geofence config update emission error:', wsErr.message);
    }

    res.json({
      message: 'Office Geofencing configuration updated and archived to history!',
      geoConfig: savedConfig
    });
  } catch (err) {
    console.error('Error updating geo config:', err);
    res.status(500).json({ error: 'Error updating geo config.' });
  }
});

export default router;
