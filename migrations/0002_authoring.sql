-- AI-Assisted Course Authoring module (Author role + authoring entities).
-- Applied once; tracked in schema_migrations.

-- 1. Extend the role enum with `author` (SQLite has no ALTER CONSTRAINT → table rebuild).
CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  email_normalized TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'learner' CHECK (role IN ('learner','author','content_moderator','super_admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending_verification','suspended','deletion_pending','deleted')),
  goal TEXT,
  locale TEXT NOT NULL DEFAULT 'en',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  onboarding_completed_at TEXT,
  last_login_at TEXT,
  privacy_consent_version TEXT,
  marketing_consent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT
);
INSERT INTO users_new (id, email, email_normalized, display_name, password_hash, role, status, goal, locale, timezone, onboarding_completed_at, last_login_at, privacy_consent_version, marketing_consent_at, created_at, updated_at, version, deleted_at)
  SELECT id, email, email_normalized, display_name, password_hash, role, status, goal, locale, timezone, onboarding_completed_at, last_login_at, privacy_consent_version, marketing_consent_at, created_at, updated_at, version, deleted_at FROM users;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role, status);

-- 2. Author profile (1:1 with a user account holding the author role).
CREATE TABLE IF NOT EXISTS author_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  bio TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 3. Course (owned by an author; versioned content lives in course_versions).
CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT,
  category TEXT,
  difficulty_level TEXT NOT NULL DEFAULT 'BEGINNER' CHECK (difficulty_level IN ('BEGINNER','INTERMEDIATE','ADVANCED')),
  target_audience TEXT NOT NULL DEFAULT '',
  learning_objectives TEXT NOT NULL DEFAULT '[]',
  keywords TEXT NOT NULL DEFAULT '[]',
  primary_modality TEXT NOT NULL DEFAULT 'AUDIO' CHECK (primary_modality IN ('IMAGE','AUDIO','VIDEO')),
  lesson_duration_minutes INTEGER NOT NULL DEFAULT 5 CHECK (lesson_duration_minutes IN (2,5,10,15,20)),
  estimated_total_duration_minutes INTEGER NOT NULL DEFAULT 0,
  source_type TEXT NOT NULL DEFAULT 'TITLE_ONLY' CHECK (source_type IN ('DOCUMENT','TITLE_ONLY')),
  additional_instructions TEXT NOT NULL DEFAULT '',
  voice_style TEXT NOT NULL DEFAULT 'tessel-neutral',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SOURCE_PROCESSING','READY_FOR_GENERATION','GENERATING','GENERATION_FAILED','CONTENT_REVIEW','APPROVED','PUBLISHED','UNPUBLISHED','ARCHIVED')),
  current_draft_version_id TEXT,
  published_version_id TEXT,
  published_topic_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_courses_author ON courses(author_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_courses_status ON courses(status);
CREATE INDEX IF NOT EXISTS idx_courses_category ON courses(category);
CREATE INDEX IF NOT EXISTS idx_courses_created ON courses(created_at);

-- 4. Source documents attached to a course (PDF / audio / video).
CREATE TABLE IF NOT EXISTS course_sources (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('PDF','AUDIO','VIDEO')),
  file_url TEXT NOT NULL DEFAULT '',
  file_size INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT,
  processing_status TEXT NOT NULL DEFAULT 'UPLOADED' CHECK (processing_status IN ('UPLOADED','PROCESSING','COMPLETED','FAILED')),
  processing_progress INTEGER NOT NULL DEFAULT 0,
  processing_stage TEXT,
  extracted_text TEXT,
  transcript TEXT,
  processing_error TEXT,
  source_metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_course_sources_course ON course_sources(course_id, created_at);

-- 5. Immutable version container: DRAFT → IN_REVIEW → APPROVED → PUBLISHED / SUPERSEDED.
CREATE TABLE IF NOT EXISTS course_versions (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  curriculum_snapshot TEXT NOT NULL DEFAULT '{}',
  generation_configuration TEXT NOT NULL DEFAULT '{}',
  quality_report TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','IN_REVIEW','APPROVED','PUBLISHED','SUPERSEDED')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  published_at TEXT,
  UNIQUE (course_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_course_versions_course ON course_versions(course_id, version_number DESC);

-- 6. Modules.
CREATE TABLE IF NOT EXISTS course_modules (
  id TEXT PRIMARY KEY,
  course_version_id TEXT NOT NULL REFERENCES course_versions(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sequence_number INTEGER NOT NULL DEFAULT 0,
  estimated_duration_minutes INTEGER NOT NULL DEFAULT 0,
  learning_objectives TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_course_modules_version ON course_modules(course_version_id, sequence_number);

-- 7. Lessons.
CREATE TABLE IF NOT EXISTS course_lessons (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES course_modules(id) ON DELETE CASCADE,
  course_version_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '{}',
  primary_modality TEXT NOT NULL DEFAULT 'AUDIO' CHECK (primary_modality IN ('IMAGE','AUDIO','VIDEO')),
  duration_minutes INTEGER NOT NULL DEFAULT 5,
  learning_objectives TEXT NOT NULL DEFAULT '[]',
  assessment_data TEXT NOT NULL DEFAULT '[]',
  source_references TEXT NOT NULL DEFAULT '[]',
  sequence_number INTEGER NOT NULL DEFAULT 0,
  generation_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (generation_status IN ('PENDING','GENERATING','COMPLETED','FAILED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_course_lessons_module ON course_lessons(module_id, sequence_number);
CREATE INDEX IF NOT EXISTS idx_course_lessons_version ON course_lessons(course_version_id);

-- 8. Media assets generated per lesson (image card / narration / storyboard).
CREATE TABLE IF NOT EXISTS course_media_assets (
  id TEXT PRIMARY KEY,
  lesson_id TEXT NOT NULL REFERENCES course_lessons(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('IMAGE','AUDIO','VIDEO')),
  asset_url TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT,
  transcript TEXT,
  captions_url TEXT,
  alt_text TEXT,
  duration_seconds INTEGER,
  generation_status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (generation_status IN ('PENDING','PROCESSING','COMPLETED','FAILED')),
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_course_media_lesson ON course_media_assets(lesson_id);

-- 9. Approval records (immutable, tied to a version; revoked when content changes).
CREATE TABLE IF NOT EXISTS course_approvals (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_version_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('APPROVED','REVOKED')),
  quality_report_snapshot TEXT NOT NULL DEFAULT '{}',
  approved_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_course_approvals_course ON course_approvals(course_id, approved_at DESC);

-- 10. Generation jobs (progress + stage log; advanced cooperatively on poll).
CREATE TABLE IF NOT EXISTS course_generation_jobs (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_version_id TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  generation_configuration TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','PROCESSING','COMPLETED','FAILED','CANCELLED')),
  progress_percentage INTEGER NOT NULL DEFAULT 0,
  current_stage TEXT NOT NULL DEFAULT 'queued',
  stage_log TEXT NOT NULL DEFAULT '[]',
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_course_jobs_course ON course_generation_jobs(course_id, created_at DESC);

-- 11. Learner session flag: author preview sessions must never count as learner progress.
ALTER TABLE learning_sessions ADD COLUMN is_preview INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_sessions_preview ON learning_sessions(is_preview);
