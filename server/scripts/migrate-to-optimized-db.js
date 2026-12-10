// =========================================================================
// Migrate the HRMS database into a NEW optimized database (source is never modified).
//
//   node scripts/migrate-to-optimized-db.js --target <new_db_name> [--source <db>] [--replace-target --confirm=<new_db_name>]
//
// What it does (all on the target only):
//   1. CREATE DATABASE target; recreate every source table with its original definition
//      (keys, FKs, checks) and copy all rows.
//   2. Split sensitive bank data out of `users` into `user_bank_details` (1:1, CASCADE).
//   3. Drop redundant `users.face_biometric_data` (embeddings live in `face_templates`;
//      the column only held an {enrolled,model,dimension} marker).
//   4. Add missing foreign keys / indexes on leave & payroll tables (aligning id types).
//   5. Verify: per-table row counts and a bank-data checksum must match the source.
// Refuses to run if target == source, or if target exists (unless --replace-target,
// which drops ONLY the target database).
// =========================================================================
import 'dotenv/config';
import mysql from 'mysql2/promise';

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const SOURCE = arg('--source') || process.env.DB_NAME;
const TARGET = arg('--target');
const REPLACE = args.includes('--replace-target');
const ident = (s) => `\`${String(s).replace(/`/g, '``')}\``;

if (!SOURCE || !TARGET) { console.error('Usage: --target <new_db> [--source <db>] [--replace-target]'); process.exit(1); }
if (SOURCE === TARGET) { console.error('Target must differ from source.'); process.exit(1); }
if (!/^[A-Za-z0-9_]{1,64}$/.test(TARGET)) { console.error('Target name may contain letters, digits and _ only.'); process.exit(1); }
// --replace-target DROPs the target: never let it be the database the app is configured to use, and
// require --confirm=<target> so a mistyped name can't wipe an unrelated database.
if (REPLACE && TARGET === process.env.DB_NAME) { console.error(`Refusing: --target ${TARGET} is the app's configured DB_NAME; --replace-target would drop the live database.`); process.exit(1); }
if (REPLACE && !args.includes(`--confirm=${TARGET}`)) { console.error(`--replace-target drops database ${TARGET}. Re-run with --confirm=${TARGET} to proceed.`); process.exit(1); }

const conn = await mysql.createConnection({
  host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER, password: process.env.DB_PASSWORD, multipleStatements: false, timezone: '+05:30'
});
const q = async (sql, params) => (await conn.query(sql, params))[0];
const log = (...m) => console.log('[migrate]', ...m);

try {
  await q("SET time_zone = '+05:30'");
  const [srcExists] = await q('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [SOURCE]);
  if (!srcExists) throw new Error(`Source database ${SOURCE} not found.`);
  const [tgtExists] = await q('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [TARGET]);
  if (tgtExists && !REPLACE) throw new Error(`Target ${TARGET} already exists. Re-run with --replace-target to rebuild it (drops ONLY ${TARGET}).`);
  if (tgtExists) { log(`dropping existing target ${TARGET}`); await q(`DROP DATABASE ${ident(TARGET)}`); }

  await q(`CREATE DATABASE ${ident(TARGET)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await q(`USE ${ident(TARGET)}`);
  await q('SET FOREIGN_KEY_CHECKS = 0');

  // ---- 1. recreate + copy ----
  const tables = (await q(`SELECT TABLE_NAME t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME`, [SOURCE])).map((r) => r.t);
  const srcCounts = {};
  for (const t of tables) {
    const [row] = await q(`SHOW CREATE TABLE ${ident(SOURCE)}.${ident(t)}`);
    await q(row['Create Table'].replace(/ AUTO_INCREMENT=\d+/, ''));
    const cols = (await q('SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND EXTRA NOT LIKE ? ORDER BY ORDINAL_POSITION', [SOURCE, t, '%GENERATED%'])).map((r) => ident(r.c)).join(', ');
    await q(`INSERT INTO ${ident(t)} (${cols}) SELECT ${cols} FROM ${ident(SOURCE)}.${ident(t)}`);
    srcCounts[t] = Number((await q(`SELECT COUNT(*) n FROM ${ident(SOURCE)}.${ident(t)}`))[0].n);
  }
  log(`copied ${tables.length} tables`);

  // ---- 2. bank details split ----
  const colType = async (tbl, col) => (await q('SELECT COLUMN_TYPE t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [TARGET, tbl, col]))[0]?.t;
  const hasBank = await colType('users', 'bank_account_no');
  if (hasBank) {
    await q(`CREATE TABLE user_bank_details (
      user_id          VARCHAR(36) NOT NULL,
      bank_account_no  ${hasBank} DEFAULT NULL,
      ifsc_code        ${await colType('users', 'ifsc_code')} DEFAULT NULL,
      bank_branch      ${await colType('users', 'bank_branch')} DEFAULT NULL,
      updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id),
      CONSTRAINT fk_bank_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await q(`INSERT INTO user_bank_details (user_id, bank_account_no, ifsc_code, bank_branch)
             SELECT id, bank_account_no, ifsc_code, bank_branch FROM users
             WHERE COALESCE(bank_account_no,'') <> '' OR COALESCE(ifsc_code,'') <> '' OR COALESCE(bank_branch,'') <> ''`);
    await q('ALTER TABLE users DROP COLUMN bank_account_no, DROP COLUMN ifsc_code, DROP COLUMN bank_branch');
    log('bank details moved to user_bank_details');
  }

  // ---- 3. redundant biometric marker ----
  if (await colType('users', 'face_biometric_data')) {
    const [orphanBio] = await q(`SELECT COUNT(*) n FROM ${ident(SOURCE)}.users u
      WHERE u.face_biometric_data IS NOT NULL AND JSON_VALID(u.face_biometric_data)
        AND (JSON_CONTAINS_PATH(u.face_biometric_data, 'one', '$.embedding', '$.descriptor'))
        AND NOT EXISTS (SELECT 1 FROM ${ident(SOURCE)}.face_templates f WHERE f.user_id = u.id)`);
    if (Number(orphanBio.n) > 0) throw new Error(`${orphanBio.n} user(s) have a real embedding only in users.face_biometric_data; not dropping it.`);
    await q('ALTER TABLE users DROP COLUMN face_biometric_data');
    log('dropped redundant users.face_biometric_data');
  }

  // ---- 4. integrity: foreign keys + indexes ----
  const fkExists = async (tbl, name) => (await q('SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?', [TARGET, tbl, name])).length > 0;
  const tableExists = async (tbl) => (await q('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [TARGET, tbl])).length > 0;
  const orphans = async (tbl, col, refTbl, refCol) => Number((await q(
    `SELECT COUNT(*) n FROM ${ident(tbl)} c WHERE c.${ident(col)} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${ident(refTbl)} p WHERE p.${ident(refCol)} = c.${ident(col)})`))[0].n);
  const report = [];
  const addFk = async (tbl, col, refTbl, refCol, onDelete, name) => {
    if (!(await tableExists(tbl)) || !(await tableExists(refTbl)) || (await fkExists(tbl, name))) return;
    const n = await orphans(tbl, col, refTbl, refCol);
    if (n) { report.push(`SKIPPED ${name}: ${n} orphan row(s) in ${tbl}.${col}`); return; }
    if (onDelete === 'SET NULL') {
      const [c] = await q('SELECT IS_NULLABLE nul, COLUMN_TYPE t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [TARGET, tbl, col]);
      if (c.nul === 'NO') await q(`ALTER TABLE ${ident(tbl)} MODIFY COLUMN ${ident(col)} ${c.t} NULL`);
    }
    await q(`ALTER TABLE ${ident(tbl)} ADD CONSTRAINT ${ident(name)} FOREIGN KEY (${ident(col)}) REFERENCES ${ident(refTbl)} (${ident(refCol)}) ON DELETE ${onDelete}`);
    report.push(`ADDED ${name}`);
  };
  // align leave_request_id columns with leave_requests.id type (signed/unsigned must match for FKs)
  const lrType = await colType('leave_requests', 'id');
  for (const [tbl, col, nullable] of [['leave_transactions', 'leave_request_id', true], ['leave_approval_history', 'leave_request_id', false]]) {
    if ((await tableExists(tbl)) && (await colType(tbl, col)) !== lrType) await q(`ALTER TABLE ${ident(tbl)} MODIFY COLUMN ${ident(col)} ${lrType} ${nullable ? 'NULL' : 'NOT NULL'}`);
  }
  const FKS = [
    ['leave_balances', 'user_id', 'users', 'id', 'CASCADE', 'fk_leave_bal_user'],
    ['leave_allocations', 'user_id', 'users', 'id', 'CASCADE', 'fk_leave_alloc_user'],
    ['leave_transactions', 'user_id', 'users', 'id', 'CASCADE', 'fk_leave_txn_user'],
    ['leave_transactions', 'leave_request_id', 'leave_requests', 'id', 'SET NULL', 'fk_leave_txn_request'],
    ['leave_transactions', 'created_by', 'users', 'id', 'SET NULL', 'fk_leave_txn_creator'],
    ['leave_approval_history', 'leave_request_id', 'leave_requests', 'id', 'CASCADE', 'fk_leave_hist_request'],
    ['leave_approval_history', 'actor_id', 'users', 'id', 'SET NULL', 'fk_leave_hist_actor'],
    ['payroll_items', 'user_id', 'users', 'id', 'CASCADE', 'fk_payroll_item_user'],
    ['payroll_runs', 'created_by', 'users', 'id', 'SET NULL', 'fk_payroll_run_creator'],
    ['payroll_runs', 'approved_by', 'users', 'id', 'SET NULL', 'fk_payroll_run_approver'],
    ['payroll_runs', 'finalized_by', 'users', 'id', 'SET NULL', 'fk_payroll_run_finalizer'],
    ['payroll_policy', 'updated_by', 'users', 'id', 'SET NULL', 'fk_payroll_policy_user'],
    ['payroll_audit_log', 'run_id', 'payroll_runs', 'id', 'CASCADE', 'fk_payroll_audit_run'],
    ['payroll_audit_log', 'user_id', 'users', 'id', 'SET NULL', 'fk_payroll_audit_user'],
    ['payroll_audit_log', 'actor_id', 'users', 'id', 'SET NULL', 'fk_payroll_audit_actor']
  ];
  await q('SET FOREIGN_KEY_CHECKS = 1');
  for (const f of FKS) await addFk(...f);
  report.forEach((r) => log(r));

  // ---- 5. verification ----
  let mismatches = 0;
  for (const t of tables) {
    const n = Number((await q(`SELECT COUNT(*) n FROM ${ident(t)}`))[0].n);
    if (n !== srcCounts[t]) { mismatches++; log(`ROW COUNT MISMATCH ${t}: source ${srcCounts[t]} target ${n}`); }
  }
  if (hasBank) {
    const [[a], [b]] = [await q(`SELECT COUNT(*) n, COALESCE(SUM(CRC32(CONCAT_WS('|', id, COALESCE(bank_account_no,''), COALESCE(ifsc_code,''), COALESCE(bank_branch,''))) ),0) s
       FROM ${ident(SOURCE)}.users WHERE COALESCE(bank_account_no,'') <> '' OR COALESCE(ifsc_code,'') <> '' OR COALESCE(bank_branch,'') <> ''`),
      await q(`SELECT COUNT(*) n, COALESCE(SUM(CRC32(CONCAT_WS('|', user_id, COALESCE(bank_account_no,''), COALESCE(ifsc_code,''), COALESCE(bank_branch,''))) ),0) s FROM user_bank_details`)];
    if (Number(a.n) !== Number(b.n) || String(a.s) !== String(b.s)) { mismatches++; log('BANK DATA CHECKSUM MISMATCH'); }
    else log(`bank data verified (${b.n} rows)`);
  }
  if (mismatches) throw new Error(`${mismatches} verification problem(s) — do NOT switch the app to ${TARGET}.`);
  log(`OK: ${tables.length} tables verified. Point DB_NAME at ${TARGET} to switch. Source ${SOURCE} untouched.`);
} catch (err) {
  console.error('[migrate] FAILED:', err.message);
  process.exitCode = 1;
} finally {
  await conn.end();
}
