// Shared safety checks for maintenance scripts that delete or overwrite data.
// A mistaken run (wrong .env, wrong server, stale manifest) must not destroy real data, so destructive
// scripts require an explicit --confirm=<database name> that matches the database they are about to touch.

export const IS_PRODUCTION = process.env.NODE_ENV === 'production';

export function confirmedFor(dbName) {
  return process.argv.some((a) => a === `--confirm=${dbName}`);
}

/** Exit unless the operator passed --confirm=<dbName>. */
export function requireConfirm(dbName, what) {
  if (confirmedFor(dbName)) return;
  console.error(`Refusing to ${what} on database "${dbName}"${IS_PRODUCTION ? ' (NODE_ENV=production)' : ''} without explicit confirmation.`);
  console.error('Take a backup first, then re-run with:  --confirm=' + dbName);
  process.exit(1);
}

/** Identity of the configured database, recorded in demo manifests so they are never applied to another DB. */
export function dbIdentity() {
  return { db: process.env.DB_NAME || 'employee_portal_db', host: process.env.DB_HOST || '' };
}

/**
 * A manifest lists row ids to delete. Refuse if it was written for a different database, and require
 * --confirm when it does not say which database it belongs to or when running in production.
 */
export function checkManifestTarget(manifest, what) {
  const { db, host } = dbIdentity();
  if (manifest.db && (manifest.db !== db || (manifest.host || '') !== host)) {
    console.error(`Refusing to ${what}: the manifest was created for database "${manifest.db}"@${manifest.host || 'default host'}, but this run is connected to "${db}"@${host || 'default host'}.`);
    process.exit(1);
  }
  if (!manifest.db || IS_PRODUCTION) requireConfirm(db, what);
}
