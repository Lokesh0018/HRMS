// Shared geofence helpers (used by punch-in and late punch-in requests so both apply the same rule)
import pool from '../config/db.js';

export function calculateDistanceInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function isUserWorkFromHome(workMode) {
  if (!workMode) return false;
  const normalized = String(workMode).trim().toLowerCase().replace(/[\s_-]+/g, '');
  return normalized === 'workfromhome' || normalized === 'wfh';
}

/**
 * Checks coordinates against the office geofence, or an approved field visit for today.
 * Returns { inside, distance, radius, place, via: 'office' | 'field' | null }.
 */
export async function checkGeofence(userId, lat, lng, todayStr) {
  const [geoRows] = await pool.query(
    'SELECT name, CAST(latitude AS CHAR) latitude, CAST(longitude AS CHAR) longitude, radius_meters, is_active FROM geo_config WHERE id = 1 LIMIT 1');
  const office = geoRows[0] || { name: 'Shm Technologies HQ', latitude: '17.81514200', longitude: '83.35707400', radius_meters: 200 };
  const radius = Number(office.radius_meters) || 500;
  const distance = calculateDistanceInMeters(lat, lng, parseFloat(office.latitude), parseFloat(office.longitude));
  if (distance <= radius) return { inside: true, distance, radius, place: office.name, via: 'office' };
  // Geofence disabled by Admin/HR (is_active = 0): don't enforce, but still report the measured distance
  if (office.is_active !== undefined && office.is_active !== null && Number(office.is_active) !== 1) {
    return { inside: true, distance, radius, place: office.name, via: 'disabled' };
  }

  const [visits] = await pool.query(
    "SELECT client_name, latitude, longitude, location_accuracy FROM field_visit_requests WHERE user_id = ? AND date = ? AND status = 'Approved'",
    [userId, todayStr]);
  for (const v of visits) {
    const vLat = parseFloat(v.latitude); const vLng = parseFloat(v.longitude);
    if (!Number.isFinite(vLat) || !Number.isFinite(vLng)) continue;
    const d = calculateDistanceInMeters(lat, lng, vLat, vLng);
    const r = Math.max(radius, parseFloat(v.location_accuracy) || 0, 500);
    if (d <= r) return { inside: true, distance: d, radius: r, place: `Field visit: ${v.client_name}`, via: 'field' };
  }
  return { inside: false, distance, radius, place: office.name, via: null };
}
