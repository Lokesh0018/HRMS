-- =============================================================================
-- Shm Technologies Employee Portal - complete, optimized schema (MySQL 8.0+)
-- =============================================================================
-- * Defines EVERY table the app uses, including the ones the server also creates
--   at runtime with CREATE TABLE IF NOT EXISTS (those become no-ops).
-- * Column names match the queries in server/routes and server/services exactly.
-- * All user references are VARCHAR(36) utf8mb4_unicode_ci with foreign keys:
--     - owner columns (user_id)         -> ON DELETE CASCADE
--     - actor columns (*_by, action_by) -> ON DELETE SET NULL
-- * Indexes follow the app's real lookups (user+date, status queues, recency).
-- * No CREATE DATABASE / USE here: the target database comes from DB_NAME in
--   server/.env. Apply with:   node scripts/apply-schema.js   (from server/)
-- * No default accounts: create the first admin with  node scripts/seed-admin.js
-- =============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- -----------------------------------------------------------------------------
-- 1. users
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id                          VARCHAR(36)   NOT NULL,
  username                    VARCHAR(100)  NOT NULL,
  email                       VARCHAR(255)  NOT NULL,
  password_hash               VARCHAR(255)  NOT NULL,
  full_name                   VARCHAR(255)  NOT NULL,
  phone                       VARCHAR(30)   DEFAULT NULL,
  dob                         DATE          DEFAULT NULL,
  joining_date                DATE          DEFAULT NULL,
  role                        ENUM('Admin','HR','Accountant','Staff','Intern') NOT NULL DEFAULT 'Staff',
  designation                 VARCHAR(150)  DEFAULT NULL,
  work_mode                   VARCHAR(50)   DEFAULT NULL,
  status                      ENUM('Registered','Pending','Active','Locked','Terminated') NOT NULL DEFAULT 'Pending',
  employee_id                 VARCHAR(50)   DEFAULT NULL,
  is_force_password_change    TINYINT(1)    NOT NULL DEFAULT 1,
  documents                   JSON          DEFAULT NULL,
  avatar_url                  VARCHAR(500)  DEFAULT NULL,
  offer_letter_url            VARCHAR(500)  DEFAULT NULL,
  pan_doc_url                 VARCHAR(500)  DEFAULT NULL,
  id_proof_url                VARCHAR(500)  DEFAULT NULL,
  current_address             TEXT          DEFAULT NULL,
  permanent_address           TEXT          DEFAULT NULL,
  reward_points               INT           NOT NULL DEFAULT 0,
  -- device / session binding
  bound_ip                    VARCHAR(64)   DEFAULT NULL,
  bound_device_fingerprint    VARCHAR(255)  DEFAULT NULL,
  bound_at                    DATETIME      DEFAULT NULL,
  active_session_token        TEXT          DEFAULT NULL,
  override_code               VARCHAR(20)   DEFAULT NULL,
  override_code_expires_at    DATETIME      DEFAULT NULL,
  -- biometrics
  is_face_enrolled            TINYINT(1)    NOT NULL DEFAULT 0,
  face_enrolled_at            DATETIME      DEFAULT NULL,
  -- lifecycle
  termination_reason          TEXT          DEFAULT NULL,
  terminated_at               DATETIME      DEFAULT NULL,
  onboarding_reminder_sent_at DATETIME      DEFAULT NULL,
  created_at                  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_employee_id (employee_id),
  KEY idx_users_role_status (role, status),
  KEY idx_users_status (status),
  KEY idx_users_dob (dob)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sensitive bank details, 1:1 with users (split out of users for least-privilege reads)
CREATE TABLE IF NOT EXISTS user_bank_details (
  user_id          VARCHAR(36)  NOT NULL,
  bank_account_no  VARCHAR(50)  DEFAULT NULL,
  ifsc_code        VARCHAR(20)  DEFAULT NULL,
  bank_branch      VARCHAR(150) DEFAULT NULL,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_bank_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 2. user_documents
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_documents (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id     VARCHAR(36)   NOT NULL,
  file_name   VARCHAR(255)  NOT NULL,
  file_url    VARCHAR(500)  NOT NULL,
  file_size   BIGINT UNSIGNED DEFAULT NULL,
  file_type   VARCHAR(100)  DEFAULT NULL,
  uploaded_at DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user_documents_user (user_id, uploaded_at),
  CONSTRAINT fk_user_documents_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 3. face_templates  (128-D embeddings stored as JSON text)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS face_templates (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id             VARCHAR(36)  NOT NULL,
  model_name          VARCHAR(100) NOT NULL,
  embedding_dimension SMALLINT UNSIGNED NOT NULL,
  embedding           LONGTEXT     NOT NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_face_templates_user (user_id),
  CONSTRAINT fk_face_templates_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 4. geo_config (single row, id = 1) / geo_config_history
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS geo_config (
  id            INT UNSIGNED  NOT NULL,
  name          VARCHAR(255)  NOT NULL,
  latitude      DECIMAL(10,8) NOT NULL,
  longitude     DECIMAL(11,8) NOT NULL,
  radius_meters INT UNSIGNED  NOT NULL DEFAULT 100,
  is_active     TINYINT(1)    NOT NULL DEFAULT 1,
  updated_by    VARCHAR(36)   DEFAULT NULL,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_geo_config_updater FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS geo_config_history (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  name          VARCHAR(255)  NOT NULL,
  latitude      DECIMAL(10,8) NOT NULL,
  longitude     DECIMAL(11,8) NOT NULL,
  radius_meters INT UNSIGNED  NOT NULL,
  is_active     TINYINT(1)    NOT NULL DEFAULT 1,
  changed_by    VARCHAR(36)   DEFAULT NULL,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_geo_history_created (created_at),
  CONSTRAINT fk_geo_history_changer FOREIGN KEY (changed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 5. shifts / shift_assignments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shifts (
  id                 INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name               VARCHAR(100) NOT NULL,
  start_time         TIME         NOT NULL,
  end_time           TIME         NOT NULL,
  on_time_cutoff     TIME         DEFAULT NULL,
  late_cutoff        TIME         DEFAULT NULL,
  out_of_time_cutoff TIME         DEFAULT NULL,
  status             ENUM('Active','Inactive') NOT NULL DEFAULT 'Active',
  created_by         VARCHAR(36)  DEFAULT NULL,
  created_at         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shifts_status (status),
  CONSTRAINT fk_shifts_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shift_assignments (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  shift_id       INT UNSIGNED NOT NULL,
  user_id        VARCHAR(36)  NOT NULL,
  effective_from DATE         NOT NULL,
  effective_to   DATE         DEFAULT NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shift_assignments_user (user_id, effective_from, effective_to),
  KEY idx_shift_assignments_shift (shift_id),
  CONSTRAINT fk_sa_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE CASCADE,
  CONSTRAINT fk_sa_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 6. attendance / daily_punch_in_photos
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
  id                   INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id              VARCHAR(36)   NOT NULL,
  date                 DATE          NOT NULL,
  check_in_time        DATETIME      DEFAULT NULL,
  check_out_time       DATETIME      DEFAULT NULL,
  working_hours        DECIMAL(5,2)  DEFAULT NULL,
  device_fingerprint   VARCHAR(255)  DEFAULT NULL,
  ip_address           VARCHAR(64)   DEFAULT NULL,
  latitude             DECIMAL(10,8) DEFAULT NULL,
  longitude            DECIMAL(11,8) DEFAULT NULL,
  distance_from_office DECIMAL(10,2) DEFAULT NULL,
  status               VARCHAR(50)   NOT NULL DEFAULT 'Present',   -- Present / Late / Out of Time / Field Visit ...
  notes                TEXT          DEFAULT NULL,
  status_override      TINYINT(1)    NOT NULL DEFAULT 0,           -- 1 = status set by Admin/HR (wins over shift rules)
  adjusted_by          VARCHAR(36)   DEFAULT NULL,                 -- last Admin/HR who corrected this check-in
  adjusted_at          DATETIME      DEFAULT NULL,
  adjustment_note      VARCHAR(255)  DEFAULT NULL,
  created_at           DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_attendance_user_date (user_id, date),
  KEY idx_attendance_date_status (date, status),
  CONSTRAINT fk_attendance_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS daily_punch_in_photos (
  id                 INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id            VARCHAR(36)  NOT NULL,
  date               DATE         NOT NULL,
  image_path         VARCHAR(500) NOT NULL,
  punch_in_timestamp DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY idx_daily_punch_user_date (user_id, date),
  KEY idx_daily_punch_date (date),
  CONSTRAINT fk_daily_punch_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 7. Requests: attendance_requests / leave_requests / field_visit_requests
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance_requests (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        VARCHAR(36)  NOT NULL,
  type           VARCHAR(50)  NOT NULL,                      -- Late Check-In / Early Check-Out / ...
  date           DATE         NOT NULL,
  requested_time TIME         DEFAULT NULL,
  reason         TEXT         NOT NULL,
  status         VARCHAR(30)  NOT NULL DEFAULT 'Pending',    -- Pending / Approved / Rejected / Completed
  admin_remarks  TEXT         DEFAULT NULL,
  reviewed_by    VARCHAR(36)  DEFAULT NULL,
  reviewed_at    DATETIME     DEFAULT NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_att_req_user_date (user_id, date),
  KEY idx_att_req_status_created (status, created_at),
  CONSTRAINT fk_att_req_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_att_req_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Company holidays: Sundays are always off; any other date is a holiday only when Admin/HR marks it.
CREATE TABLE IF NOT EXISTS company_holidays (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  holiday_date  DATE         NOT NULL,
  name          VARCHAR(120) NOT NULL,
  created_by    VARCHAR(36)  DEFAULT NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_company_holiday_date (holiday_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_requests (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id             VARCHAR(36)  NOT NULL,
  reason              TEXT         NOT NULL,
  requested_from_date DATE         NOT NULL,
  requested_to_date   DATE         NOT NULL,
  final_from_date     DATE         NOT NULL,
  final_to_date       DATE         NOT NULL,
  reporting_time      VARCHAR(50)  NOT NULL,
  status              ENUM('Pending','Approved','Rejected','Cancelled') NOT NULL DEFAULT 'Pending',
  hr_remark           TEXT         DEFAULT NULL,
  action_by           VARCHAR(36)  DEFAULT NULL,
  decision_at         DATETIME     DEFAULT NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  leave_type          ENUM('Regular','Emergency','Unpaid') NOT NULL DEFAULT 'Regular',
  leave_days          DECIMAL(5,1) DEFAULT NULL,
  pay_status          ENUM('Pending','Paid','Unpaid') DEFAULT NULL,
  document_url        VARCHAR(500) DEFAULT NULL,
  balance_policy      ENUM('legacy','v1') NOT NULL DEFAULT 'legacy',
  cancelled_at        DATETIME     DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_user_status (user_id, status),
  KEY idx_leave_user_range (user_id, final_from_date, final_to_date),
  KEY idx_status_created (status, created_at),
  KEY idx_leave_dates (final_from_date, final_to_date),
  CONSTRAINT fk_leave_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_leave_actor FOREIGN KEY (action_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Leave management (monthly paid leave, carry-forward, emergency). Also created at startup by
-- server/services/leaveService.js (ensureLeaveSchema).
CREATE TABLE IF NOT EXISTS leave_balances (
  user_id          VARCHAR(36)  NOT NULL,
  available_days   DECIMAL(6,1) NOT NULL DEFAULT 0,
  total_allocated  DECIMAL(6,1) NOT NULL DEFAULT 0,
  total_used       DECIMAL(6,1) NOT NULL DEFAULT 0,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT chk_leave_balance_nonneg CHECK (available_days >= 0),
  CONSTRAINT fk_leave_bal_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_allocations (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id       VARCHAR(36)  NOT NULL,
  alloc_month   CHAR(7)      NOT NULL,
  days          DECIMAL(5,1) NOT NULL DEFAULT 1,
  carried_in    DECIMAL(6,1) NOT NULL DEFAULT 0,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_leave_alloc_user_month (user_id, alloc_month),
  KEY idx_leave_alloc_month (alloc_month),
  CONSTRAINT fk_leave_alloc_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_transactions (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id          VARCHAR(36)  NOT NULL,
  txn_type         ENUM('ALLOCATION','DEDUCTION','RESTORE','EMERGENCY_PAID','EMERGENCY_UNPAID','ADJUSTMENT','PAYROLL_USE','PAYROLL_RESTORE') NOT NULL,
  days             DECIMAL(5,1) NOT NULL,
  txn_date         DATE         NOT NULL,
  ref_month        CHAR(7)      NOT NULL,
  leave_request_id INT UNSIGNED DEFAULT NULL,
  description      VARCHAR(255) DEFAULT NULL,
  created_by       VARCHAR(36)  DEFAULT NULL,
  dedupe_key       VARCHAR(80)  NOT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_leave_txn_dedupe (user_id, dedupe_key),
  KEY idx_leave_txn_user (user_id, txn_date),
  KEY idx_leave_txn_request (leave_request_id),
  CONSTRAINT fk_leave_txn_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_leave_txn_request FOREIGN KEY (leave_request_id) REFERENCES leave_requests (id) ON DELETE SET NULL,
  CONSTRAINT fk_leave_txn_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_approval_history (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  leave_request_id INT UNSIGNED NOT NULL,
  action           ENUM('Submitted','Approved','Rejected','Cancelled') NOT NULL,
  actor_id         VARCHAR(36)  DEFAULT NULL,
  actor_role       VARCHAR(30)  DEFAULT NULL,
  remark           TEXT         DEFAULT NULL,
  pay_status       VARCHAR(10)  DEFAULT NULL,
  balance_before   DECIMAL(6,1) DEFAULT NULL,
  balance_after    DECIMAL(6,1) DEFAULT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_leave_hist_request (leave_request_id),
  CONSTRAINT fk_leave_hist_request FOREIGN KEY (leave_request_id) REFERENCES leave_requests (id) ON DELETE CASCADE,
  CONSTRAINT fk_leave_hist_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS field_visit_requests (
  id                INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id           VARCHAR(36)   NOT NULL,
  date              DATE          NOT NULL,
  client_name       VARCHAR(255)  NOT NULL,
  client_details    TEXT          DEFAULT NULL,
  reason            TEXT          NOT NULL,
  latitude          DECIMAL(10,8) NOT NULL,
  longitude         DECIMAL(11,8) NOT NULL,
  location_accuracy DECIMAL(8,2)  DEFAULT NULL,
  status            ENUM('Pending','Approved','Rejected','Expired') NOT NULL DEFAULT 'Pending',
  admin_remarks     TEXT          DEFAULT NULL,
  reviewed_by       VARCHAR(36)   DEFAULT NULL,
  reviewed_at       DATETIME      DEFAULT NULL,
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_fvr_user_date (user_id, date),
  KEY idx_fvr_status_date (status, date),
  KEY idx_fvr_date (date),
  CONSTRAINT fk_fvr_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_fvr_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 8. tasks / task_reports
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tasks (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     VARCHAR(36)  NOT NULL,                         -- assignee
  assigned_by VARCHAR(36)  DEFAULT NULL,
  title       VARCHAR(255) NOT NULL,
  description TEXT         DEFAULT NULL,
  due_date    DATE         DEFAULT NULL,
  priority    VARCHAR(20)  NOT NULL DEFAULT 'Medium',         -- Low / Medium / High
  status      ENUM('Assigned','In Progress','Under Review','Approved','Pending','Completed') NOT NULL DEFAULT 'Assigned',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tasks_user_status (user_id, status),
  KEY idx_tasks_status_created (status, created_at),
  KEY idx_tasks_assigner (assigned_by),
  CONSTRAINT fk_tasks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_assigner FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS task_reports (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id         INT UNSIGNED NOT NULL,
  user_id         VARCHAR(36)  NOT NULL,
  report_text     TEXT         NOT NULL,
  status          VARCHAR(30)  NOT NULL DEFAULT 'Under Review',
  admin_remarks   TEXT         DEFAULT NULL,
  remarked_by     VARCHAR(36)  DEFAULT NULL,
  remarked_at     DATETIME     DEFAULT NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_task_reports_task (task_id, created_at),
  KEY idx_task_reports_user (user_id),
  CONSTRAINT fk_task_reports_task FOREIGN KEY (task_id) REFERENCES tasks (id) ON DELETE CASCADE,
  CONSTRAINT fk_task_reports_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_task_reports_remarker FOREIGN KEY (remarked_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 9. Payroll: salary_structure / monthly_payslips
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS salary_structure (
  id                INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id           VARCHAR(36)   NOT NULL,
  basic_pay         DECIMAL(12,2) NOT NULL DEFAULT 0,
  hra               DECIMAL(12,2) NOT NULL DEFAULT 0,
  pf                DECIMAL(12,2) NOT NULL DEFAULT 0,
  other_allowances  DECIMAL(12,2) NOT NULL DEFAULT 0,
  custom_components JSON          DEFAULT NULL,
  gross_salary      DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_salary_user (user_id),
  CONSTRAINT fk_salary_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS monthly_payslips (
  id               INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id          VARCHAR(36)   NOT NULL,
  month_year       CHAR(7)       NOT NULL,                   -- YYYY-MM
  basic_pay        DECIMAL(12,2) NOT NULL DEFAULT 0,
  hra              DECIMAL(12,2) NOT NULL DEFAULT 0,
  pf               DECIMAL(12,2) NOT NULL DEFAULT 0,
  other_allowances DECIMAL(12,2) NOT NULL DEFAULT 0,
  custom_breakdown JSON          DEFAULT NULL,
  gross_salary     DECIMAL(12,2) NOT NULL DEFAULT 0,
  total_deductions DECIMAL(12,2) NOT NULL DEFAULT 0,
  net_salary       DECIMAL(12,2) NOT NULL DEFAULT 0,
  working_days     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  present_days     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  status           VARCHAR(30)   NOT NULL DEFAULT 'Generated',
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payslip_user_month (user_id, month_year),
  KEY idx_payslip_month (month_year),
  CONSTRAINT fk_payslip_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Advanced monthly payroll (runs, snapshots, policy, audit). Also created at startup by
-- server/services/payrollService.js (ensurePayrollSchema).
CREATE TABLE IF NOT EXISTS payroll_policy (
  id                  TINYINT UNSIGNED NOT NULL,
  late_enabled        TINYINT(1)   NOT NULL DEFAULT 1,
  late_threshold      TINYINT UNSIGNED NOT NULL DEFAULT 3,
  late_carry_forward  TINYINT(1)   NOT NULL DEFAULT 0,
  late_roles          JSON         DEFAULT NULL,
  divisor_mode        ENUM('fixed','calendar','working') NOT NULL DEFAULT 'fixed',
  fixed_divisor       TINYINT UNSIGNED NOT NULL DEFAULT 26,
  updated_by          VARCHAR(36)  DEFAULT NULL,
  updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_payroll_policy_user FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payroll_runs (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  month           CHAR(7)      NOT NULL,
  status          ENUM('Draft','Generated','Under Review','Approved','Finalized','Paid') NOT NULL DEFAULT 'Draft',
  policy_snapshot JSON         DEFAULT NULL,
  finalize_cycle  INT UNSIGNED NOT NULL DEFAULT 0,
  created_by      VARCHAR(36)  DEFAULT NULL,
  generated_at    DATETIME     DEFAULT NULL,
  approved_by     VARCHAR(36)  DEFAULT NULL,
  approved_at     DATETIME     DEFAULT NULL,
  finalized_by    VARCHAR(36)  DEFAULT NULL,
  finalized_at    DATETIME     DEFAULT NULL,
  paid_at         DATETIME     DEFAULT NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_run_month (month),
  CONSTRAINT fk_payroll_run_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_payroll_run_approver FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_payroll_run_finalizer FOREIGN KEY (finalized_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payroll_items (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  run_id           INT UNSIGNED NOT NULL,
  user_id          VARCHAR(36)  NOT NULL,
  employee         JSON         NOT NULL,   -- snapshot: name, ids, role, designation, joining/exit
  structure        JSON         NOT NULL,   -- snapshot of salary_structure at generation
  attendance       JSON         NOT NULL,   -- computed attendance summary
  calculated       JSON         NOT NULL,   -- engine output before overrides
  overrides        JSON         DEFAULT NULL,
  result           JSON         NOT NULL,   -- final values after overrides
  gross            DECIMAL(12,2) NOT NULL DEFAULT 0,
  deductions       DECIMAL(12,2) NOT NULL DEFAULT 0,
  net              DECIMAL(12,2) NOT NULL DEFAULT 0,
  paid_leave_used  DECIMAL(5,1)  NOT NULL DEFAULT 0,
  unpaid_days      DECIMAL(5,1)  NOT NULL DEFAULT 0,
  late_carry_out   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  remarks          TEXT          DEFAULT NULL,
  generated_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_item (run_id, user_id),
  KEY idx_payroll_item_user (user_id),
  CONSTRAINT fk_payroll_item_run FOREIGN KEY (run_id) REFERENCES payroll_runs (id) ON DELETE CASCADE,
  CONSTRAINT fk_payroll_item_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payroll_audit_log (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  run_id       INT UNSIGNED NOT NULL,
  month        CHAR(7)      NOT NULL,
  user_id      VARCHAR(36)  DEFAULT NULL,  -- employee (NULL for run-level actions)
  actor_id     VARCHAR(36)  DEFAULT NULL,
  actor_role   VARCHAR(30)  DEFAULT NULL,
  field        VARCHAR(60)  NOT NULL,
  old_value    TEXT         DEFAULT NULL,
  new_value    TEXT         DEFAULT NULL,
  reason       VARCHAR(500) DEFAULT NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_payroll_audit_run (run_id, created_at),
  KEY idx_payroll_audit_user (user_id),
  CONSTRAINT fk_payroll_audit_run FOREIGN KEY (run_id) REFERENCES payroll_runs (id) ON DELETE CASCADE,
  CONSTRAINT fk_payroll_audit_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_payroll_audit_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO payroll_policy (id) VALUES (1);

-- -----------------------------------------------------------------------------
-- 10. rewards / birthday_wishes_log
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rewards (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    VARCHAR(36)  NOT NULL,
  awarded_by VARCHAR(36)  DEFAULT NULL,
  points     INT          NOT NULL DEFAULT 0,
  badge_name VARCHAR(100) DEFAULT NULL,
  reason     TEXT         DEFAULT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rewards_user_created (user_id, created_at),
  KEY idx_rewards_created (created_at),
  CONSTRAINT fk_rewards_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_rewards_awarder FOREIGN KEY (awarded_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS birthday_wishes_log (
  id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id   VARCHAR(36)  NOT NULL,
  wish_year SMALLINT UNSIGNED NOT NULL,
  sent_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_user_year (user_id, wish_year),
  CONSTRAINT fk_birthday_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 11. Security: security_alerts / lockout_logs / device_rebinding_requests
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS security_alerts (
  id               INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id          VARCHAR(36)   NOT NULL,
  event_type       VARCHAR(100)  NOT NULL,                 -- DEVICE_MISMATCH / GEO_MISMATCH / FACE_MISMATCH / ...
  reason           TEXT          DEFAULT NULL,
  attempted_ip     VARCHAR(64)   DEFAULT NULL,
  attempted_device VARCHAR(255)  DEFAULT NULL,
  attempted_lat    DECIMAL(10,8) DEFAULT NULL,
  attempted_lng    DECIMAL(11,8) DEFAULT NULL,
  is_resolved      TINYINT(1)    NOT NULL DEFAULT 0,
  resolved_by      VARCHAR(36)   DEFAULT NULL,
  resolved_at      DATETIME      DEFAULT NULL,
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_security_alerts_user (user_id, is_resolved),
  KEY idx_security_alerts_open (is_resolved, created_at),
  KEY idx_security_alerts_created (created_at),
  CONSTRAINT fk_security_alerts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_security_alerts_resolver FOREIGN KEY (resolved_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lockout_logs (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        VARCHAR(36)  NOT NULL,
  generated_code VARCHAR(20)  DEFAULT NULL,
  reason         TEXT         DEFAULT NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lockout_logs_user (user_id, created_at),
  CONSTRAINT fk_lockout_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS device_rebinding_requests (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id          VARCHAR(36)  NOT NULL,
  current_device   VARCHAR(255) NOT NULL,
  requested_device VARCHAR(255) NOT NULL,
  reason           TEXT         NOT NULL,
  status           ENUM('Pending','Approved','Rejected','Completed') NOT NULL DEFAULT 'Pending',
  override_code    VARCHAR(10)  DEFAULT NULL,
  code_expires_at  DATETIME     DEFAULT NULL,
  action_by        VARCHAR(36)  DEFAULT NULL,
  decision_at      DATETIME     DEFAULT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user_status (user_id, status),
  KEY idx_rebind_status_created (status, created_at),
  CONSTRAINT fk_rebind_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_rebind_actor FOREIGN KEY (action_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 12. Password recovery: password_reset_tokens / password_reset_otps
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    VARCHAR(36)  NOT NULL,
  token      VARCHAR(255) NOT NULL,
  expires_at DATETIME     NOT NULL,
  used       TINYINT(1)   NOT NULL DEFAULT 0,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_prt_token (token),
  KEY idx_prt_user (user_id, used),
  KEY idx_prt_expires (expires_at),
  CONSTRAINT fk_prt_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_reset_otps (
  id         INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  user_id    VARCHAR(36)      NOT NULL,
  otp_hash   CHAR(64)         NOT NULL,                  -- HMAC-SHA256(user_id:otp), never the raw code
  attempts   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  used       TINYINT(1)       NOT NULL DEFAULT 0,
  expires_at DATETIME         NOT NULL,
  created_at DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pro_user (user_id, used),
  KEY idx_pro_expires (expires_at),
  CONSTRAINT fk_pro_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 13. Careers: job_postings / job_applications (public applicants, no users FK)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS job_postings (
  id                      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title                   VARCHAR(255) NOT NULL,
  department              VARCHAR(100) DEFAULT NULL,
  location                VARCHAR(150) DEFAULT NULL,
  work_mode               VARCHAR(50)  DEFAULT NULL,
  experience              VARCHAR(100) DEFAULT NULL,
  salary_range            VARCHAR(100) DEFAULT NULL,
  type                    VARCHAR(50)  DEFAULT NULL,         -- Full-time / Internship / Contract
  description             TEXT         DEFAULT NULL,
  responsibilities        TEXT         DEFAULT NULL,
  skills_required         TEXT         DEFAULT NULL,
  eligibility             TEXT         DEFAULT NULL,
  openings_count          SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  application_deadline    DATE         DEFAULT NULL,
  status                  VARCHAR(30)  NOT NULL DEFAULT 'Active',  -- Active / Closed / Draft
  application_form_schema JSON         DEFAULT NULL,
  created_by              VARCHAR(36)  DEFAULT NULL,
  created_at              DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_job_postings_status (status, application_deadline),
  CONSTRAINT fk_job_postings_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS job_applications (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  job_id           INT UNSIGNED NOT NULL,
  candidate_name   VARCHAR(255) NOT NULL,
  email            VARCHAR(255) NOT NULL,
  phone            VARCHAR(30)  DEFAULT NULL,
  experience_years DECIMAL(4,1) DEFAULT NULL,
  current_company  VARCHAR(255) DEFAULT NULL,
  resume_url       VARCHAR(500) DEFAULT NULL,
  photo_url        VARCHAR(500) DEFAULT NULL,
  portfolio_url    VARCHAR(500) DEFAULT NULL,
  cover_note       TEXT         DEFAULT NULL,
  custom_responses JSON         DEFAULT NULL,
  status           VARCHAR(30)  NOT NULL DEFAULT 'New',     -- New / Shortlisted / Rejected / Hired
  hr_feedback      TEXT         DEFAULT NULL,
  referred_by      VARCHAR(36)  DEFAULT NULL,                -- employee who referred the candidate
  referral_relationship VARCHAR(60) DEFAULT NULL,
  referral_note    TEXT         DEFAULT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_job_applications_job (job_id, status),
  KEY idx_job_applications_email (email),
  CONSTRAINT fk_job_applications_job FOREIGN KEY (job_id) REFERENCES job_postings (id) ON DELETE CASCADE,
  CONSTRAINT fk_job_app_referrer FOREIGN KEY (referred_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
