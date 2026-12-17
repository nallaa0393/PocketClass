-- Tessel micro-learning platform — schema (Cloudflare D1 / SQLite)
-- Conventions (PRD 9.1): opaque text ids, ISO-8601 UTC timestamps, integer optimistic versions.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  email_normalized TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'learner' CHECK (role IN ('learner','content_moderator','super_admin')),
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
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role, status);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device_label TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id, revoked_at);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  daily_minutes INTEGER NOT NULL DEFAULT 10 CHECK (daily_minutes BETWEEN 2 AND 240),
  available_days TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
  quiet_start TEXT NOT NULL DEFAULT '22:00',
  quiet_end TEXT NOT NULL DEFAULT '07:00',
  default_duration_tier TEXT NOT NULL DEFAULT 'quick' CHECK (default_duration_tier IN ('nano','quick','standard','deep','mastery')),
  default_modality TEXT NOT NULL DEFAULT 'agent_decides' CHECK (default_modality IN ('audio','video','picture','agent_decides')),
  execution_mode TEXT NOT NULL DEFAULT 'hybrid' CHECK (execution_mode IN ('user_driven','agent_driven','hybrid')),
  playback_speed REAL NOT NULL DEFAULT 1.0,
  captions_enabled INTEGER NOT NULL DEFAULT 1,
  transcript_default INTEGER NOT NULL DEFAULT 1,
  reduced_motion INTEGER NOT NULL DEFAULT 0,
  text_scale REAL NOT NULL DEFAULT 1.0,
  high_contrast INTEGER NOT NULL DEFAULT 0,
  data_saver INTEGER NOT NULL DEFAULT 0,
  auto_modality_switch INTEGER NOT NULL DEFAULT 0,
  notification_consent INTEGER NOT NULL DEFAULT 1,
  notification_frequency TEXT NOT NULL DEFAULT 'recall_only' CHECK (notification_frequency IN ('daily','weekly','recall_only','off')),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'beginner',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','locked','deprecated')),
  risk_class TEXT NOT NULL DEFAULT 'low' CHECK (risk_class IN ('low','moderate','high','restricted')),
  primary_outcomes TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  source_refs TEXT NOT NULL DEFAULT '[]',
  taxonomy_version INTEGER NOT NULL DEFAULT 1,
  curriculum_version INTEGER NOT NULL DEFAULT 1,
  owner_type TEXT NOT NULL DEFAULT 'system',
  locked INTEGER NOT NULL DEFAULT 0,
  featured_rank INTEGER NOT NULL DEFAULT 98,
  created_at TEXT NOT NULL,
  published_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_topics_category ON topics(category, status);

CREATE TABLE IF NOT EXISTS sub_topics (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  learning_outcome TEXT NOT NULL,
  prerequisite_ids TEXT NOT NULL DEFAULT '[]',
  difficulty_tier TEXT NOT NULL DEFAULT 'beginner',
  recommended_modalities TEXT NOT NULL DEFAULT '["audio","video","picture"]',
  estimated_seconds INTEGER NOT NULL DEFAULT 240,
  is_optional INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  curriculum_version INTEGER NOT NULL DEFAULT 1,
  generation_status TEXT NOT NULL DEFAULT 'approved',
  content TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_topics_topic ON sub_topics(topic_id, sort_order);

CREATE TABLE IF NOT EXISTS learning_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL,
  sub_topic_id TEXT NOT NULL,
  execution_mode TEXT NOT NULL DEFAULT 'user_driven',
  duration_tier TEXT NOT NULL DEFAULT 'quick',
  budget_seconds INTEGER NOT NULL DEFAULT 300,
  selected_modality TEXT NOT NULL DEFAULT 'audio',
  modality_policy TEXT NOT NULL DEFAULT 'ask_before_switch',
  status TEXT NOT NULL DEFAULT 'configuring' CHECK (status IN ('draft','configuring','generating','active','paused','checkpoint','completed','failed','cancelled','expired')),
  progress_version INTEGER NOT NULL DEFAULT 0,
  current_concept_id TEXT,
  media_offset_ms INTEGER NOT NULL DEFAULT 0,
  card_index INTEGER NOT NULL DEFAULT 0,
  completed_concept_ids TEXT NOT NULL DEFAULT '[]',
  active_asset_id TEXT,
  plan TEXT NOT NULL DEFAULT '{}',
  configuration_snapshot TEXT NOT NULL DEFAULT '{}',
  started_at TEXT,
  completed_at TEXT,
  last_checkpoint_at TEXT,
  completion_reason TEXT,
  summary TEXT,
  feedback_rating INTEGER,
  feedback_comment TEXT,
  client_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON learning_sessions(user_id, status, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_client_key ON learning_sessions(user_id, client_key) WHERE client_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS session_assets (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  sub_topic_id TEXT NOT NULL,
  modality TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published',
  manifest TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_assets_session ON session_assets(session_id, modality);

CREATE TABLE IF NOT EXISTS session_checkpoints (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  device_id TEXT,
  client_sequence INTEGER NOT NULL DEFAULT 0,
  server_version INTEGER NOT NULL,
  concept_id TEXT,
  asset_id TEXT,
  modality TEXT,
  media_offset_ms INTEGER NOT NULL DEFAULT 0,
  card_index INTEGER NOT NULL DEFAULT 0,
  completed_concept_ids TEXT NOT NULL DEFAULT '[]',
  revealed_step_ids TEXT NOT NULL DEFAULT '[]',
  captured_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_checkpoints_seq ON session_checkpoints(session_id, device_id, client_sequence);
CREATE INDEX IF NOT EXISTS idx_checkpoints_session ON session_checkpoints(session_id, server_version);

CREATE TABLE IF NOT EXISTS sub_topic_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sub_topic_id TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  best_score REAL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_session_id TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, sub_topic_id)
);

CREATE TABLE IF NOT EXISTS assessment_answers (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  sub_topic_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  question_type TEXT NOT NULL,
  question_version INTEGER NOT NULL DEFAULT 1,
  answer_payload TEXT NOT NULL,
  correctness TEXT NOT NULL DEFAULT 'unscored',
  score REAL,
  feedback TEXT,
  response_time_ms INTEGER,
  confidence_rating INTEGER,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  submitted_at TEXT NOT NULL,
  UNIQUE (session_id, question_id, attempt_number)
);
CREATE INDEX IF NOT EXISTS idx_answers_user ON assessment_answers(user_id, sub_topic_id, submitted_at);

CREATE TABLE IF NOT EXISTS saved_topics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, topic_id)
);

CREATE TABLE IF NOT EXISTS bookmarks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT,
  sub_topic_id TEXT,
  asset_id TEXT,
  concept_id TEXT,
  concept_label TEXT,
  offset_ms INTEGER NOT NULL DEFAULT 0,
  label TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id TEXT,
  session_id TEXT,
  sub_topic_id TEXT,
  concept_id TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS downloads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT,
  asset_id TEXT,
  sub_topic_id TEXT NOT NULL,
  topic_id TEXT,
  modality TEXT NOT NULL,
  title TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ready',
  created_at TEXT NOT NULL,
  expires_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recall_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sub_topic_id TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  session_id TEXT,
  due_at TEXT NOT NULL,
  interval_days INTEGER NOT NULL DEFAULT 1,
  repetitions INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','due','done','snoozed')),
  last_score REAL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recall_user ON recall_items(user_id, status, due_at);

CREATE TABLE IF NOT EXISTS recommendations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  topic_id TEXT,
  sub_topic_id TEXT,
  title TEXT NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','rejected','snoozed')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recommendations_user ON recommendations(user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS moderation_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'asset',
  topic_id TEXT,
  sub_topic_id TEXT,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  modality TEXT,
  risk_level TEXT NOT NULL DEFAULT 'moderate',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','escalated','quarantined')),
  flag_reason TEXT,
  generated_by TEXT NOT NULL DEFAULT 'pipeline',
  decided_by TEXT,
  decision_reason TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS agent_configs (
  id TEXT PRIMARY KEY,
  agent_name TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','evaluated','published','retired')),
  config TEXT NOT NULL,
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  evaluated_at TEXT,
  evaluation TEXT,
  published_at TEXT,
  UNIQUE (agent_name, version)
);

CREATE TABLE IF NOT EXISTS agent_executions (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  parent_execution_id TEXT,
  agent_name TEXT NOT NULL,
  user_id TEXT,
  session_id TEXT,
  input_hash TEXT,
  output_hash TEXT,
  status TEXT NOT NULL DEFAULT 'succeeded',
  started_at TEXT NOT NULL,
  finished_at TEXT,
  latency_ms INTEGER,
  model_provider TEXT NOT NULL DEFAULT 'policy-engine',
  model_id TEXT NOT NULL DEFAULT 'tessel-rules-v1',
  prompt_version TEXT NOT NULL DEFAULT 'rules-v1',
  policy_version TEXT NOT NULL DEFAULT '2026.12',
  correlation_id TEXT,
  fallback_code TEXT
);
CREATE INDEX IF NOT EXISTS idx_agent_exec_agent ON agent_executions(agent_name, started_at DESC);

CREATE TABLE IF NOT EXISTS mfa_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'tenant-default',
  occurred_at TEXT NOT NULL,
  actor_type TEXT NOT NULL DEFAULT 'user',
  actor_id TEXT,
  actor_email TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  reason_code TEXT,
  request_id TEXT,
  result TEXT NOT NULL DEFAULT 'success',
  payload_redacted TEXT NOT NULL DEFAULT '{}',
  previous_event_hash TEXT,
  event_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(tenant_id, action, occurred_at DESC);
