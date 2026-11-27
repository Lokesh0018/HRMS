// =========================================================================
// Background job runner (single place for all recurring jobs)
// -------------------------------------------------------------------------
// - One run at a time across ALL server instances: MySQL named lock per job.
// - No duplicate runs across instances: a run is skipped if another instance
//   finished it within ~90% of the interval (state kept in scheduler_runs).
// - Visible: last start/finish, status, error and result per job
//   (GET /api/health/services -> schedulers).
// - Jobs must be idempotent (they are: leave allocation, onboarding reminders and
//   birthday greetings each record what they already did), so a missed run
//   (process asleep/restarted) is simply caught up on the next start.
// - Set SCHEDULER_ENABLED=false to disable jobs on an instance (e.g. web-only nodes).
// =========================================================================
import os from 'os';
import pool from '../config/db.js';

const HOST = `${os.hostname()}:${process.pid}`;
const jobs = new Map(); // task -> { intervalMs, timer }
let tableReady = null;

function ensureTable() {
  if (!tableReady) {
    tableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS scheduler_runs (
        task             VARCHAR(60)  NOT NULL,
        last_started_at  DATETIME     DEFAULT NULL,
        last_finished_at DATETIME     DEFAULT NULL,
        last_status      VARCHAR(20)  DEFAULT NULL,   -- running | ok | error
        last_error       VARCHAR(500) DEFAULT NULL,
        last_result      VARCHAR(500) DEFAULT NULL,
        last_host        VARCHAR(120) DEFAULT NULL,
        run_count        INT UNSIGNED NOT NULL DEFAULT 0,
        PRIMARY KEY (task)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

const summarise = (v) => {
  if (v == null) return null;
  try { return (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 500); } catch { return String(v).slice(0, 500); }
};

/**
 * Run `fn` for `task` unless another instance holds the job lock or ran it recently.
 * Returns { ran: boolean, skipped?: 'locked'|'recent', result?, error? }.
 */
export async function runJob(task, fn, { minGapMs = 0 } = {}) {
  await ensureTable();
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [[l]] = await conn.query('SELECT GET_LOCK(?, 0) AS ok', [`shm_job_${task}`]);
    if (Number(l.ok) !== 1) return { ran: false, skipped: 'locked' };
    locked = true;
    if (minGapMs > 0) {
      const [[row]] = await conn.query(
        "SELECT TIMESTAMPDIFF(SECOND, last_finished_at, NOW()) AS ago FROM scheduler_runs WHERE task = ? AND last_status = 'ok'", [task]);
      if (row && row.ago !== null && row.ago * 1000 < minGapMs) return { ran: false, skipped: 'recent' };
    }
    await conn.query(
      `INSERT INTO scheduler_runs (task, last_started_at, last_status, last_host) VALUES (?, NOW(), 'running', ?)
       ON DUPLICATE KEY UPDATE last_started_at = NOW(), last_status = 'running', last_host = VALUES(last_host)`, [task, HOST]);
    try {
      const result = await fn();
      await conn.query(
        "UPDATE scheduler_runs SET last_finished_at = NOW(), last_status = 'ok', last_error = NULL, last_result = ?, run_count = run_count + 1 WHERE task = ?",
        [summarise(result), task]);
      return { ran: true, result };
    } catch (err) {
      await conn.query(
        "UPDATE scheduler_runs SET last_finished_at = NOW(), last_status = 'error', last_error = ?, run_count = run_count + 1 WHERE task = ?",
        [String(err?.message || err).slice(0, 500), task]);
      console.error(`[SCHEDULER] ${task} failed:`, err?.message || err);
      return { ran: true, error: err?.message || String(err) };
    }
  } finally {
    if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [`shm_job_${task}`]).catch(() => {});
    conn.release();
  }
}

/** Register a recurring job: first run after `initialDelayMs`, then every `intervalMs`. */
export function scheduleJob({ task, intervalMs, initialDelayMs = 5000, fn }) {
  if (String(process.env.SCHEDULER_ENABLED || 'true').toLowerCase() === 'false') {
    console.log(`[SCHEDULER] ${task}: disabled on this instance (SCHEDULER_ENABLED=false)`);
    return null;
  }
  const minGapMs = Math.floor(intervalMs * 0.9);
  const tick = () => runJob(task, fn, { minGapMs })
    .then((r) => { if (r.skipped === 'locked') console.log(`[SCHEDULER] ${task}: another instance is running it, skipped`); })
    .catch((e) => console.error(`[SCHEDULER] ${task} could not start:`, e.message));
  setTimeout(tick, initialDelayMs);
  const timer = setInterval(tick, intervalMs);
  jobs.set(task, { intervalMs, timer });
  return timer;
}

/** Job status for health/monitoring. */
export async function getSchedulerStatus() {
  await ensureTable();
  const [rows] = await pool.query('SELECT * FROM scheduler_runs ORDER BY task');
  const now = Date.now();
  return rows.map((r) => {
    const reg = jobs.get(r.task);
    const finished = r.last_finished_at ? new Date(r.last_finished_at).getTime() : null;
    const overdue = reg && finished ? now - finished > reg.intervalMs * 2 : false;
    return { ...r, interval_minutes: reg ? Math.round(reg.intervalMs / 60000) : null, scheduled_here: Boolean(reg), overdue };
  });
}

export function stopAllJobs() {
  for (const { timer } of jobs.values()) clearInterval(timer);
  jobs.clear();
}
