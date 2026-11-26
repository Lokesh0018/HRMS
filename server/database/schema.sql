-- Shm Technologies Employee Portal - base schema
-- Reconstructed from the column usage in server/routes/*.js and server/services/*.js.
-- Tables created at runtime by the app itself (birthday_wishes_log, device_rebinding_requests,
-- geo_config_history, leave_requests, field_visit_requests, shifts, shift_assignments,
-- daily_punch_in_photos) are intentionally left out.
--
-- Import with:  mysql -u root -p employee_portal_db < schema.sql
-- or run:       node apply-schema.js   (from the server/ folder)

CREATE DATABASE IF NOT EXISTS employee_portal_db
  DEFAULT CHARSET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- Force the default so tables the app creates at runtime without an explicit
-- COLLATE (birthday_wishes_log, leave_requests, ...) match and can join on users.id.
ALTER DATABASE employee_portal_db DEFAULT CHARSET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE employee_portal_db;

SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id                         VARCHAR(36)  NOT NULL PRIMARY KEY,          -- e.g. usr_1699999999999_123
  username                   VARCHAR(100) NOT NULL,
  email                      VARCHAR(255) NOT NULL,
  password_hash              VARCHAR(255) NOT NULL,
  full_name                  VARCHAR(255) NOT NULL,
  phone                      VARCHAR(30)  DEFAULT NULL,
  dob                        DATE         DEFAULT NULL,
  joining_date               DATE         DEFAULT NULL,
  role                       ENUM('Admin','HR','Accountant','Staff','Intern') NOT NULL DEFAULT 'Staff',
  designation                VARCHAR(150) DEFAULT NULL,
  work_mode                  VARCHAR(50)  DEFAULT NULL,                  -- Office / Remote / Hybrid / Field
  status                     ENUM('Registered','Pending','Active','Locked','Terminated') NOT NULL DEFAULT 'Pending',
  employee_id                VARCHAR(50)  DEFAULT NULL,                  -- e.g. SHM-STA-123
  is_force_password_change   TINYINT(1)   NOT NULL DEFAULT 1,
  documents                  JSON         DEFAULT NULL,
  avatar_url                 VARCHAR(500) DEFAULT NULL,
  offer_letter_url           VARCHAR(500) DEFAULT NULL,
  pan_doc_url                VARCHAR(500) DEFAULT NULL,
  id_proof_url               VARCHAR(500) DEFAULT NULL,
  current_address            TEXT         DEFAULT NULL,
  permanent_address          TEXT         DEFAULT NULL,
  bank_account_no            VARCHAR(50)  DEFAULT NULL,
  ifsc_code                  VARCHAR(20)  DEFAULT NULL,
  bank_branch                VARCHAR(150) DEFAULT NULL,
  reward_points              INT          NOT NULL DEFAULT 0,
  -- device / session binding
  bound_ip                   VARCHAR(64)  DEFAULT NULL,
  bound_device_fingerprint   VARCHAR(255) DEFAULT NULL,
  bound_at                   DATETIME     DEFAULT NULL,
  active_session_token       TEXT         DEFAULT NULL,
  override_code              VARCHAR(20)  DEFAULT NULL,
  override_code_expires_at   DATETIME     DEFAULT NULL,
  -- biometrics
  is_face_enrolled           TINYINT(1)   NOT NULL DEFAULT 0,
  face_enrolled_at           DATETIME     DEFAULT NULL,
  face_biometric_data        LONGTEXT     DEFAULT NULL,
  -- lifecycle
  termination_reason         TEXT         DEFAULT NULL,
  terminated_at              DATETIME     DEFAULT NULL,
  onboarding_reminder_sent_at DATETIME    DEFAULT NULL,
  created_at                 DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                 DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_employee_id (employee_id),
  KEY idx_users_role_status (role, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- attendance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
  id                   INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id              VARCHAR(36)  NOT NULL,
  date                 DATE         NOT NULL,
  check_in_time        DATETIME     DEFAULT NULL,
  check_out_time       DATETIME     DEFAULT NULL,
  working_hours        DECIMAL(5,2) DEFAULT NULL,
  device_fingerprint   VARCHAR(255) DEFAULT NULL,
  ip_address           VARCHAR(64)  DEFAULT NULL,
  latitude             DECIMAL(10,8) DEFAULT NULL,
  longitude            DECIMAL(11,8) DEFAULT NULL,
  distance_from_office DECIMAL(10,2) DEFAULT NULL,
  status               VARCHAR(50)  NOT NULL DEFAULT 'Present',   -- Present / Late / Out of Time / Field Visit ...
  notes                TEXT         DEFAULT NULL,
  created_at           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_attendance_user_date (user_id, date),
  KEY idx_attendance_date (date),
  CONSTRAINT fk_attendance_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- attendance_requests  (late check-in / early check-out / correction requests)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance_requests (
  id             INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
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
  KEY idx_att_req_user (user_id),
  KEY idx_att_req_status (status),
  CONSTRAINT fk_att_req_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_att_req_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- face_templates  (128-D embeddings stored as JSON text)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS face_templates (
  id                  INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id             VARCHAR(36)  NOT NULL,
  model_name          VARCHAR(100) NOT NULL,
  embedding_dimension INT          NOT NULL,
  embedding           LONGTEXT     NOT NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_face_templates_user (user_id),
  CONSTRAINT fk_face_templates_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- salary_structure / monthly_payslips
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS salary_structure (
  id                INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id           VARCHAR(36)   NOT NULL,
  basic_pay         DECIMAL(12,2) NOT NULL DEFAULT 0,
  hra               DECIMAL(12,2) NOT NULL DEFAULT 0,
  pf                DECIMAL(12,2) NOT NULL DEFAULT 0,
  other_allowances  DECIMAL(12,2) NOT NULL DEFAULT 0,
  custom_components JSON          DEFAULT NULL,
  gross_salary      DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_salary_user (user_id),
  CONSTRAINT fk_salary_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS monthly_payslips (
  id               INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id          VARCHAR(36)   NOT NULL,
  month_year       VARCHAR(7)    NOT NULL,                  -- YYYY-MM
  basic_pay        DECIMAL(12,2) NOT NULL DEFAULT 0,
  hra              DECIMAL(12,2) NOT NULL DEFAULT 0,
  pf               DECIMAL(12,2) NOT NULL DEFAULT 0,
  other_allowances DECIMAL(12,2) NOT NULL DEFAULT 0,
  custom_breakdown JSON          DEFAULT NULL,
  gross_salary     DECIMAL(12,2) NOT NULL DEFAULT 0,
  total_deductions DECIMAL(12,2) NOT NULL DEFAULT 0,
  net_salary       DECIMAL(12,2) NOT NULL DEFAULT 0,
  working_days     INT           NOT NULL DEFAULT 0,
  present_days     INT           NOT NULL DEFAULT 0,
  status           VARCHAR(30)   NOT NULL DEFAULT 'Generated',
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_payslip_user_month (user_id, month_year),
  CONSTRAINT fk_payslip_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- user_documents
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_documents (
  id          INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(36)  NOT NULL,
  file_name   VARCHAR(255) NOT NULL,
  file_url    VARCHAR(500) NOT NULL,
  file_size   BIGINT       DEFAULT NULL,
  file_type   VARCHAR(100) DEFAULT NULL,
  uploaded_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_documents_user (user_id),
  CONSTRAINT fk_user_documents_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- tasks / task_reports
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tasks (
  id          INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     VARCHAR(36)  NOT NULL,                        -- assignee
  assigned_by VARCHAR(36)  DEFAULT NULL,
  title       VARCHAR(255) NOT NULL,
  description TEXT         DEFAULT NULL,
  due_date    DATE         DEFAULT NULL,
  priority    VARCHAR(20)  NOT NULL DEFAULT 'Medium',        -- Low / Medium / High
  status      ENUM('Assigned','In Progress','Under Review','Approved','Pending','Completed') NOT NULL DEFAULT 'Assigned',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_tasks_user (user_id),
  KEY idx_tasks_status (status),
  CONSTRAINT fk_tasks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_assigner FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS task_reports (
  id              INT         NOT NULL AUTO_INCREMENT PRIMARY KEY,
  task_id         INT         NOT NULL,
  user_id         VARCHAR(36) NOT NULL,
  report_text     TEXT        NOT NULL,
  attachment_urls JSON        DEFAULT NULL,
  status          VARCHAR(30) NOT NULL DEFAULT 'Under Review',
  admin_remarks   TEXT        DEFAULT NULL,
  remarked_by     VARCHAR(36) DEFAULT NULL,
  remarked_at     DATETIME    DEFAULT NULL,
  created_at      DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_task_reports_task (task_id),
  KEY idx_task_reports_user (user_id),
  CONSTRAINT fk_task_reports_task FOREIGN KEY (task_id) REFERENCES tasks (id) ON DELETE CASCADE,
  CONSTRAINT fk_task_reports_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_task_reports_remarker FOREIGN KEY (remarked_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- rewards
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rewards (
  id         INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id    VARCHAR(36)  NOT NULL,
  awarded_by VARCHAR(36)  DEFAULT NULL,
  points     INT          NOT NULL DEFAULT 0,
  badge_name VARCHAR(100) DEFAULT NULL,
  reason     TEXT         DEFAULT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_rewards_user (user_id),
  KEY idx_rewards_created (created_at),
  CONSTRAINT fk_rewards_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_rewards_awarder FOREIGN KEY (awarded_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- geo_config  (single-row office geofence; id is always 1)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS geo_config (
  id            INT           NOT NULL PRIMARY KEY,
  name          VARCHAR(255)  NOT NULL,
  latitude      DECIMAL(10,8) NOT NULL,
  longitude     DECIMAL(11,8) NOT NULL,
  radius_meters INT           NOT NULL DEFAULT 100,
  is_active     TINYINT(1)    NOT NULL DEFAULT 1,
  updated_by    VARCHAR(36)   DEFAULT NULL,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- security_alerts / lockout_logs / password_reset_tokens
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS security_alerts (
  id               INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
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
  KEY idx_security_alerts_user (user_id, is_resolved),
  KEY idx_security_alerts_created (created_at),
  CONSTRAINT fk_security_alerts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lockout_logs (
  id             INT         NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id        VARCHAR(36) NOT NULL,
  generated_code VARCHAR(20) DEFAULT NULL,
  reason         TEXT        DEFAULT NULL,
  created_at     DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lockout_logs_user (user_id),
  CONSTRAINT fk_lockout_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id    VARCHAR(36)  NOT NULL,
  token      VARCHAR(255) NOT NULL,
  expires_at DATETIME     NOT NULL,
  used       TINYINT(1)   NOT NULL DEFAULT 0,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_prt_user (user_id),
  KEY idx_prt_token (token),
  CONSTRAINT fk_prt_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- careers: job_postings / job_applications (public, no users FK on applicants)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS job_postings (
  id                      INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title                   VARCHAR(255) NOT NULL,
  department              VARCHAR(100) DEFAULT NULL,
  location                VARCHAR(150) DEFAULT NULL,
  work_mode               VARCHAR(50)  DEFAULT NULL,
  experience              VARCHAR(100) DEFAULT NULL,
  salary_range            VARCHAR(100) DEFAULT NULL,
  type                    VARCHAR(50)  DEFAULT NULL,        -- Full-time / Internship / Contract
  description             TEXT         DEFAULT NULL,
  responsibilities        TEXT         DEFAULT NULL,
  skills_required         TEXT         DEFAULT NULL,
  eligibility             TEXT         DEFAULT NULL,
  openings_count          INT          NOT NULL DEFAULT 1,
  application_deadline    DATE         DEFAULT NULL,
  status                  VARCHAR(30)  NOT NULL DEFAULT 'Active',  -- Active / Closed / Draft
  application_form_schema JSON         DEFAULT NULL,
  created_by              VARCHAR(36)  DEFAULT NULL,
  created_at              DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_job_postings_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS job_applications (
  id               INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  job_id           INT          NOT NULL,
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
  status           VARCHAR(30)  NOT NULL DEFAULT 'New',    -- New / Shortlisted / Rejected / Hired
  hr_feedback      TEXT         DEFAULT NULL,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_job_applications_job (job_id),
  CONSTRAINT fk_job_applications_job FOREIGN KEY (job_id) REFERENCES job_postings (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------------------
-- Bootstrap admin so you can log in.  Password: Admin@123  (change it after first login)
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO users
  (id, username, email, password_hash, full_name, role, designation, work_mode, status, employee_id, is_force_password_change, documents, joining_date)
VALUES
  ('usr_admin_0001', 'admin', 'admin@shmtechnologies.com',
   '$2a$10$m4vbaXopOcIz8RsZZp.DfuX/YUbcvZlqxxKku4/E3PNAAsveaHYHq',
   'System Administrator', 'Admin', 'Administrator', 'Office', 'Active', 'SHM-ADM-001', 0, JSON_ARRAY(), CURDATE());
