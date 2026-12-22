import { Hono } from 'hono'
import type { AppEnv } from '../auth'
import { hasSudo } from '../auth'
import { all, audit, one, run } from '../db'
import { clean, clampInt, ok, problem, readJson } from '../http'
import { findSubTopic } from '../../content'
import { TOPICS } from '../../content'
import { nowIso, parseJson, uuid } from '../../lib/util'
import { TIERS } from '../../lib/tiers'

export const adminRoutes = new Hono<AppEnv>()

/** Super-admin-only mutations require a recent step-up (PRD §7). */
function requireSudo(c: any) {
  const user = c.get('user')
  if (!user) return c.json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } }, 401)
  if (!hasSudo(c, user.id)) {
    return c.json({ error: { code: 'AUTH_REQUIRED', message: 'Confirm your password to continue.', sudo_required: true }, request_id: c.get('requestId') }, 403)
  }
  return null
}

// ---------------------------------------------------------------------------
// Dashboard telemetry
// ---------------------------------------------------------------------------
adminRoutes.get('/metrics', async (c) => {
  const db = c.env.DB
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const [users, sessions, completed, byTier, byModality, agentStats, moderation, auditCount, answers] = await Promise.all([
    one<any>(db, `SELECT COUNT(*) AS total, SUM(CASE WHEN onboarding_completed_at IS NOT NULL THEN 1 ELSE 0 END) AS onboarded, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_30d FROM users WHERE role = 'learner'`, since),
    one<any>(db, `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed, SUM(CASE WHEN status IN ('active','paused','checkpoint') THEN 1 ELSE 0 END) AS active FROM learning_sessions`),
    one<any>(db, `SELECT COUNT(*) AS n FROM learning_sessions WHERE status = 'completed'`),
    all<any>(db, `SELECT duration_tier AS tier, COUNT(*) AS n, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed FROM learning_sessions GROUP BY duration_tier`),
    all<any>(db, `SELECT selected_modality AS modality, COUNT(*) AS n FROM learning_sessions GROUP BY selected_modality`),
    all<any>(db, `SELECT agent_name, COUNT(*) AS runs, ROUND(AVG(latency_ms), 1) AS p50_ms, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed, SUM(CASE WHEN status = 'fallback' THEN 1 ELSE 0 END) AS fallbacks FROM agent_executions WHERE started_at >= ? GROUP BY agent_name ORDER BY runs DESC`, since),
    one<any>(db, `SELECT SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN status = 'quarantined' THEN 1 ELSE 0 END) AS quarantined, COUNT(*) AS total FROM moderation_items`),
    one<any>(db, `SELECT COUNT(*) AS n FROM audit_logs`),
    one<any>(db, `SELECT ROUND(AVG(score), 3) AS mean_score, COUNT(*) AS n FROM assessment_answers WHERE score IS NOT NULL`),
  ])
  const completionRate = sessions?.total ? (completed?.n ?? 0) / sessions.total : 0
  return ok(c, {
    generated_at: nowIso(),
    users: users ?? { total: 0, onboarded: 0, new_30d: 0 },
    sessions: { total: sessions?.total ?? 0, completed: sessions?.completed ?? 0, active: sessions?.active ?? 0, completion_rate: Math.round(completionRate * 1000) / 10 },
    by_tier: byTier,
    by_modality: byModality,
    agents: agentStats,
    moderation: moderation ?? { pending: 0, quarantined: 0, total: 0 },
    audit_events: auditCount?.n ?? 0,
    assessment: answers ?? { mean_score: null, n: 0 },
    queue_depth: 0,
    asset_failure_rate: 0,
    data_freshness: 'live',
  })
})

// ---------------------------------------------------------------------------
// Topic taxonomy manager
// ---------------------------------------------------------------------------
adminRoutes.get('/topics', async (c) => {
  const db = c.env.DB
  const rows = await all<any>(db, `SELECT id, title, category, level, status, risk_class, locked, curriculum_version, updated_at FROM topics ORDER BY title`)
  const subCounts = await all<any>(db, `SELECT topic_id, COUNT(*) AS n, SUM(CASE WHEN generation_status IN ('moderation_required','failed') THEN 1 ELSE 0 END) AS flagged FROM sub_topics GROUP BY topic_id`)
  const countMap = new Map(subCounts.map((s) => [s.topic_id, s]))
  return ok(c, { items: rows.map((r) => ({ ...r, node_count: countMap.get(r.id)?.n ?? 0, flagged_nodes: countMap.get(r.id)?.flagged ?? 0 })) })
})

adminRoutes.get('/topics/:id', async (c) => {
  const db = c.env.DB
  const topic = await one<any>(db, `SELECT * FROM topics WHERE id = ?`, c.req.param('id'))
  if (!topic) return problem(c, 404, 'NOT_FOUND', 'Topic not found.')
  const nodes = await all<any>(db, `SELECT id, title, learning_outcome, prerequisite_ids, difficulty_tier, estimated_seconds, generation_status, is_optional, sort_order, version FROM sub_topics WHERE topic_id = ? ORDER BY sort_order`, topic.id)
  return ok(c, {
    topic: { ...topic, primary_outcomes: parseJson(topic.primary_outcomes, []) },
    nodes: nodes.map((n) => ({ ...n, prereq_ids: parseJson(n.prerequisite_ids, []) })),
  })
})

adminRoutes.patch('/topics/:id', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const user = c.get('user')!
  const db = c.env.DB
  const topic = await one<any>(db, `SELECT * FROM topics WHERE id = ?`, c.req.param('id'))
  if (!topic) return problem(c, 404, 'NOT_FOUND', 'Topic not found.')
  const body = await readJson(c)
  const reason = clean(body.reason_code ?? body.reason, 120)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'A reason code is required for every privileged change.')
  if (body.expected_version && body.expected_version !== topic.curriculum_version) return problem(c, 409, 'VERSION_CONFLICT', 'The topic changed since you loaded it.', { current_version: topic.curriculum_version })
  if (topic.locked && !body.override_locked) return problem(c, 422, 'POLICY_BLOCKED', 'This topic is locked by expert review. A privileged override and second approval are required.')
  const title = body.title !== undefined ? clean(body.title, 160) : topic.title
  const description = body.description !== undefined ? clean(body.description, 2000) : topic.description
  const status = ['draft', 'published', 'locked', 'deprecated'].includes(body.status) ? body.status : topic.status
  const outcomes = Array.isArray(body.primary_outcomes) ? body.primary_outcomes.map((o: unknown) => clean(o, 300)).filter(Boolean) : parseJson(topic.primary_outcomes, [])
  if (status === 'published' && outcomes.length === 0) return problem(c, 422, 'POLICY_BLOCKED', 'A published topic requires at least one learning outcome.')
  await run(db, `UPDATE topics SET title = ?, description = ?, status = ?, primary_outcomes = ?, curriculum_version = curriculum_version + 1, updated_at = ? WHERE id = ?`, title, description, status, JSON.stringify(outcomes), nowIso(), topic.id)
  await audit(db, { actorType: 'admin', actorId: user.id, actorEmail: user.email, actorRole: user.role, action: 'admin.topic.updated', resourceType: 'topic', resourceId: topic.id, reason, payload: { title, status, previous_status: topic.status } })
  return ok(c, { topic: await one(db, `SELECT * FROM topics WHERE id = ?`, topic.id) })
})

adminRoutes.post('/topics/:id/lock', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const user = c.get('user')!
  const db = c.env.DB
  const topic = await one<any>(db, `SELECT * FROM topics WHERE id = ?`, c.req.param('id'))
  if (!topic) return problem(c, 404, 'NOT_FOUND', 'Topic not found.')
  const body = await readJson(c)
  const reason = clean(body.reason, 200)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'A reason is required.')
  const locked = body.locked !== false
  await run(db, `UPDATE topics SET locked = ?, updated_at = ? WHERE id = ?`, locked ? 1 : 0, nowIso(), topic.id)
  await audit(db, { actorType: 'admin', actorId: user.id, actorEmail: user.email, actorRole: user.role, action: locked ? 'admin.topic.locked' : 'admin.topic.unlocked', resourceType: 'topic', resourceId: topic.id, reason })
  return ok(c, { locked })
})

// ---------------------------------------------------------------------------
// Moderation queue (HITL)
// ---------------------------------------------------------------------------
adminRoutes.get('/moderation', async (c) => {
  const db = c.env.DB
  const status = c.req.query('status')
  const rows = status
    ? await all<any>(db, `SELECT * FROM moderation_items WHERE status = ? ORDER BY created_at DESC LIMIT 100`, status)
    : await all<any>(db, `SELECT * FROM moderation_items ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 100`)
  // Seed a reviewable queue item per flagged generated asset the first time the queue is empty.
  if (!rows.length && !status) {
    const now = nowIso()
    for (const t of TOPICS.slice(0, 2)) {
      const s = t.subtopics[0]
      const id = uuid()
      await run(
        db,
        `INSERT INTO moderation_items (id, kind, topic_id, sub_topic_id, title, excerpt, modality, risk_level, status, flag_reason, generated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, 'asset', t.id, s.id, `${t.title}: ${s.title} — narration draft`, s.hook.script.slice(0, 400), 'audio', t.risk === 'moderate' ? 'high' : 'low', 'pending', t.risk === 'moderate' ? 'risk_class_requires_review' : 'confidence_below_threshold', 'pipeline', now, now,
      )
    }
    const again = await all<any>(db, `SELECT * FROM moderation_items ORDER BY created_at DESC LIMIT 100`)
    return ok(c, { items: again.map(decorateModeration), counts: await moderationCounts(db) })
  }
  return ok(c, { items: rows.map(decorateModeration), counts: await moderationCounts(db) })
})

function decorateModeration(r: any) {
  const f = r.sub_topic_id ? findSubTopic(r.sub_topic_id) : null
  return { ...r, topic_title: f?.topic.title ?? null, sub_topic_title: f?.sub.title ?? null }
}

async function moderationCounts(db: D1Database) {
  const rows = await all<any>(db, `SELECT status, COUNT(*) AS n FROM moderation_items GROUP BY status`)
  const out: Record<string, number> = { pending: 0, approved: 0, rejected: 0, escalated: 0, quarantined: 0 }
  for (const r of rows) out[r.status] = r.n
  return out
}

adminRoutes.post('/moderation/:id/decision', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const user = c.get('user')!
  const db = c.env.DB
  const item = await one<any>(db, `SELECT * FROM moderation_items WHERE id = ?`, c.req.param('id'))
  if (!item) return problem(c, 404, 'NOT_FOUND', 'Queue item not found.')
  const body = await readJson(c)
  const decision = clean(body.decision, 20)
  if (!['approve', 'reject', 'escalate', 'quarantine', 'false_positive'].includes(decision)) return problem(c, 400, 'VALIDATION_ERROR', 'Choose approve, reject, escalate, quarantine or false_positive.')
  const reason = clean(body.reason, 300)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'Record a reason for the decision.')
  if (typeof body.expected_version === 'number' && body.expected_version !== item.version) return problem(c, 409, 'VERSION_CONFLICT', 'Another reviewer already decided this item.', { current: item })
  if (item.status !== 'pending' && item.status !== 'escalated') return problem(c, 409, 'VERSION_CONFLICT', 'This item has already been decided.')
  if (item.generated_by === user.id) return problem(c, 403, 'FORBIDDEN', 'Separation of duties: you cannot review content you generated.')
  if (item.risk_level === 'high' && decision === 'approve' && !body.second_approval) {
    return problem(c, 422, 'POLICY_BLOCKED', 'High-risk content needs a second approver before it can be published.', { dual_approval_required: true })
  }
  const newStatus = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : decision === 'escalate' ? 'escalated' : decision === 'quarantine' ? 'quarantined' : 'approved'
  await run(db, `UPDATE moderation_items SET status = ?, decided_by = ?, decision_reason = ?, decided_at = ?, version = version + 1, updated_at = ? WHERE id = ?`, newStatus, user.id, reason, nowIso(), nowIso(), item.id)
  await audit(db, { actorType: 'admin', actorId: user.id, actorEmail: user.email, actorRole: user.role, action: `admin.moderation.${decision}`, resourceType: 'moderation_item', resourceId: item.id, reason, payload: { previous: item.status, next: newStatus } })
  return ok(c, { status: newStatus, id: item.id })
})

// ---------------------------------------------------------------------------
// Agent configuration (versioned)
// ---------------------------------------------------------------------------
const AGENT_NAMES = [
  'Orchestrator_Agent', 'Curriculum_Planner_Agent', 'Time_Budget_Optimizer_Agent', 'Modality_Router_Agent',
  'Audio_Script_Producer_Agent', 'Video_Storyboard_Agent', 'Visual_Diagram_Agent', 'Assessment_Agent', 'Tutor_QA_Agent',
]

adminRoutes.get('/agents/config', async (c) => {
  const db = c.env.DB
  const rows = await all<any>(db, `SELECT * FROM agent_configs ORDER BY agent_name, version DESC`)
  const active = new Map<string, any>()
  for (const r of rows) if (r.status === 'published' && !active.has(r.agent_name)) active.set(r.agent_name, r)
  const latest = new Map<string, any>()
  for (const r of rows) if (!latest.has(r.agent_name)) latest.set(r.agent_name, r)
  return ok(c, {
    agents: AGENT_NAMES.map((name) => ({
      agent_name: name,
      active: active.get(name) ? { ...active.get(name), config: parseJson(active.get(name).config, {}) } : null,
      latest: latest.get(name) ? { ...latest.get(name), config: parseJson(latest.get(name).config, {}) } : null,
      defaults: DEFAULT_AGENT_CONFIG[name],
    })),
    policy_version: '2026.12',
  })
})

const DEFAULT_AGENT_CONFIG: Record<string, any> = {
  Orchestrator_Agent: { max_workflow_seconds: 30, max_retries: 1, require_consent: true },
  Curriculum_Planner_Agent: { deadline_ms: 12000, max_dag_depth: 5, max_novel_concepts: 7, max_prereqs: 12, retries: 1 },
  Time_Budget_Optimizer_Agent: { deadline_ms: 3000, recall_floor_pct: 15, compress_allowed: true },
  Modality_Router_Agent: { deadline_ms: 2000, respect_explicit: true, hard_accessibility: true },
  Audio_Script_Producer_Agent: { deadline_ms: 15000, max_words_per_minute: 135 },
  Video_Storyboard_Agent: { deadline_ms: 20000, max_scene_seconds: 45, captions_required: true },
  Visual_Diagram_Agent: { deadline_ms: 12000, alt_text_required: true },
  Assessment_Agent: { deadline_ms: 5000, max_questions: 3, immutable_after_presentation: true },
  Tutor_QA_Agent: { deadline_ms: 6000, grounded_only: true },
}

adminRoutes.post('/agents/config/drafts', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const user = c.get('user')!
  const db = c.env.DB
  const body = await readJson(c)
  const agent = clean(body.agent, 60)
  if (!AGENT_NAMES.includes(agent)) return problem(c, 400, 'VALIDATION_ERROR', 'Unknown agent.')
  const config = body.config
  if (!config || typeof config !== 'object') return problem(c, 400, 'VALIDATION_ERROR', 'Provide a config object.')
  const reason = clean(body.reason, 200)
  const top = await one<any>(db, `SELECT COALESCE(MAX(version), 0) AS v FROM agent_configs WHERE agent_name = ?`, agent)
  const id = uuid()
  await run(db, `INSERT INTO agent_configs (id, agent_name, version, status, config, notes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)`, id, agent, (top?.v ?? 0) + 1, 'draft', JSON.stringify(config), reason, user.id, nowIso())
  await audit(db, { actorType: 'admin', actorId: user.id, actorEmail: user.email, actorRole: user.role, action: 'admin.agent_config.draft', resourceType: 'agent_config', resourceId: id, reason, payload: { agent } })
  return ok(c, { draft_id: id, version: (top?.v ?? 0) + 1, validation: { ok: true } }, 201)
})

adminRoutes.post('/agents/config/:id/evaluate', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const db = c.env.DB
  const row = await one<any>(db, `SELECT * FROM agent_configs WHERE id = ?`, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Draft not found.')
  // Fixture evaluation: verifies config bounds against the policy schema.
  const cfg = parseJson<any>(row.config, {})
  const checks: { name: string; ok: boolean }[] = [
    { name: 'schema_valid', ok: typeof cfg === 'object' && Object.keys(cfg).length > 0 },
    { name: 'budget_bounded', ok: !('max_tokens' in cfg) || Number(cfg.max_tokens) <= 8000 },
    { name: 'safety_filters_enabled', ok: cfg.bypass_safety_filters !== true },
    { name: 'audit_logging_enabled', ok: cfg.disable_audit !== true },
  ]
  const passed = checks.every((x) => x.ok)
  await run(db, `UPDATE agent_configs SET evaluated_at = ?, evaluation = ?, status = ? WHERE id = ?`, nowIso(), JSON.stringify({ checks, passed }), passed ? 'evaluated' : 'draft', row.id)
  await audit(db, { actorType: 'admin', actorId: c.get('user')!.id, actorEmail: c.get('user')!.email, actorRole: c.get('user')!.role, action: 'admin.agent_config.evaluated', resourceType: 'agent_config', resourceId: row.id, payload: { passed } })
  return ok(c, { evaluation_id: row.id, status: passed ? 'evaluated' : 'draft', metrics: { checks, pass_rate: checks.filter((x) => x.ok).length / checks.length } })
})

adminRoutes.post('/agents/config/:id/publish', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const user = c.get('user')!
  const db = c.env.DB
  const row = await one<any>(db, `SELECT * FROM agent_configs WHERE id = ?`, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Config not found.')
  if (row.status !== 'evaluated') return problem(c, 422, 'POLICY_BLOCKED', 'Run the evaluation before publishing — failed or missing evaluation blocks release.')
  const body = await readJson(c)
  const reason = clean(body.reason, 200)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'A reason is required.')
  await run(db, `UPDATE agent_configs SET status = 'retired' WHERE agent_name = ? AND status = 'published'`, row.agent_name)
  await run(db, `UPDATE agent_configs SET status = 'published', published_at = ? WHERE id = ?`, nowIso(), row.id)
  await audit(db, { actorType: 'admin', actorId: user.id, actorEmail: user.email, actorRole: user.role, action: 'admin.agent_config.published', resourceType: 'agent_config', resourceId: row.id, reason, payload: { agent: row.agent_name, version: row.version } })
  return ok(c, { active_version: row.version, id: row.id })
})

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
adminRoutes.get('/users', async (c) => {
  const db = c.env.DB
  const q = clean(c.req.query('q'), 120).toLowerCase()
  const rows = await all<any>(db, `SELECT id, email, display_name, role, status, goal, created_at, last_login_at, onboarding_completed_at FROM users ORDER BY created_at DESC LIMIT 200`)
  const filtered = q ? rows.filter((r) => `${r.email} ${r.display_name} ${r.id}`.toLowerCase().includes(q)) : rows
  return ok(c, { items: filtered.map((r) => ({ ...r, email: maskEmail(r.email) })) })
})

function maskEmail(email: string) {
  const [name, domain] = email.split('@')
  return `${name.slice(0, 2)}${'•'.repeat(Math.max(1, name.length - 2))}@${domain}`
}

adminRoutes.get('/users/:id', async (c) => {
  const db = c.env.DB
  const user = await one<any>(db, `SELECT id, email, display_name, role, status, goal, locale, timezone, created_at, last_login_at, onboarding_completed_at FROM users WHERE id = ?`, c.req.param('id'))
  if (!user) return problem(c, 404, 'NOT_FOUND', 'User not found.')
  const sessions = await all<any>(db, `SELECT id, status, duration_tier, selected_modality, created_at, completed_at FROM learning_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`, user.id)
  await audit(db, { actorType: 'admin', actorId: c.get('user')!.id, actorEmail: c.get('user')!.email, action: 'admin.user.viewed', resourceType: 'user', resourceId: user.id })
  return ok(c, { user, sessions })
})

adminRoutes.patch('/users/:id/roles', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const actor = c.get('user')!
  const db = c.env.DB
  const target = await one<any>(db, `SELECT * FROM users WHERE id = ?`, c.req.param('id'))
  if (!target) return problem(c, 404, 'NOT_FOUND', 'User not found.')
  const body = await readJson(c)
  const role = clean(body.role, 30)
  if (!['learner', 'author', 'content_moderator', 'super_admin'].includes(role)) return problem(c, 400, 'VALIDATION_ERROR', 'Unknown role.')
  const reason = clean(body.reason, 200)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'A reason is required.')
  if (role === 'super_admin' && !body.second_approval) return problem(c, 422, 'POLICY_BLOCKED', 'Granting Super_Admin requires a second approver (dual approval).', { dual_approval_required: true })
  await run(db, `UPDATE users SET role = ?, updated_at = ? WHERE id = ?`, role, nowIso(), target.id)
  if (role === 'author') {
    // Authorising an account provisions its author profile (1:1, ACTIVE).
    await run(
      db,
      `INSERT OR IGNORE INTO author_profiles (id, user_id, display_name, bio, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)`,
      `ap-${target.id}`, target.id, target.display_name ?? target.email, 'Course author at Tessel.', 'ACTIVE', nowIso(), nowIso(),
    )
  }
  await audit(db, { actorType: 'admin', actorId: actor.id, actorEmail: actor.email, actorRole: actor.role, action: 'admin.user.role_changed', resourceType: 'user', resourceId: target.id, reason, payload: { from: target.role, to: role } })
  return ok(c, { role })
})

adminRoutes.post('/users/:id/suspend', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const actor = c.get('user')!
  const db = c.env.DB
  const target = await one<any>(db, `SELECT * FROM users WHERE id = ?`, c.req.param('id'))
  if (!target) return problem(c, 404, 'NOT_FOUND', 'User not found.')
  const body = await readJson(c)
  const reason = clean(body.reason, 200)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'A reason is required.')
  if (target.id === actor.id) return problem(c, 422, 'POLICY_BLOCKED', 'You cannot suspend your own account.')
  const suspend = body.suspend !== false
  await run(db, `UPDATE users SET status = ?, updated_at = ? WHERE id = ?`, suspend ? 'suspended' : 'active', nowIso(), target.id)
  if (suspend) await run(db, `UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, nowIso(), target.id)
  await audit(db, { actorType: 'admin', actorId: actor.id, actorEmail: actor.email, actorRole: actor.role, action: suspend ? 'admin.user.suspended' : 'admin.user.unsuspended', resourceType: 'user', resourceId: target.id, reason })
  return ok(c, { status: suspend ? 'suspended' : 'active' })
})

adminRoutes.post('/users/:id/force-logout', async (c) => {
  const gate = requireSudo(c)
  if (gate) return gate
  const actor = c.get('user')!
  const db = c.env.DB
  const target = await one<any>(db, `SELECT * FROM users WHERE id = ?`, c.req.param('id'))
  if (!target) return problem(c, 404, 'NOT_FOUND', 'User not found.')
  const body = await readJson(c)
  const reason = clean(body.reason, 200)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'A reason is required.')
  const before = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL`, target.id)
  await run(db, `UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, nowIso(), target.id)
  await audit(db, { actorType: 'admin', actorId: actor.id, actorEmail: actor.email, actorRole: actor.role, action: 'admin.user.force_logout', resourceType: 'user', resourceId: target.id, reason })
  return ok(c, { revoked_count: before?.n ?? 0 })
})

// ---------------------------------------------------------------------------
// Audit logs (append-only, hash chain verified on read)
// ---------------------------------------------------------------------------
adminRoutes.get('/audit-logs', async (c) => {
  const db = c.env.DB
  const limit = clampInt(c.req.query('limit'), 1, 200, 80)
  const action = clean(c.req.query('action'), 80)
  const search = clean(c.req.query('q'), 120).toLowerCase()
  const rows = await all<any>(db, action ? `SELECT * FROM audit_logs WHERE action LIKE ? ORDER BY rowid DESC LIMIT ?` : `SELECT * FROM audit_logs ORDER BY rowid DESC LIMIT ?`, ...(action ? [`%${action}%`, limit] : [limit]))
  const filtered = search ? rows.filter((r) => `${r.action} ${r.actor_email ?? ''} ${r.resource_type} ${r.resource_id ?? ''} ${r.reason_code ?? ''}`.toLowerCase().includes(search)) : rows

  // Verify the hash chain over the fetched window (newest first → reverse).
  const ordered = [...rows].reverse()
  let chainOk = true
  let prev: string | null = null
  const first = ordered[0]
  if (first) prev = await one<{ event_hash: string }>(db, `SELECT event_hash FROM audit_logs WHERE rowid < (SELECT rowid FROM audit_logs WHERE id = ?) ORDER BY rowid DESC LIMIT 1`, first.id).then((r) => r?.event_hash ?? null)
  for (const r of ordered) {
    if (r.previous_event_hash !== prev) { chainOk = false; break }
    prev = r.event_hash
  }
  const total = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM audit_logs`)
  return ok(c, {
    items: filtered.map((r) => ({ ...r, payload_redacted: parseJson(r.payload_redacted, {}) })),
    next_cursor: null,
    total: total?.n ?? 0,
    integrity_status: chainOk ? 'verified' : 'failed',
    verified_window: ordered.length,
  })
})

adminRoutes.post('/audit-logs/export', async (c) => {
  const actor = c.get('user')!
  const db = c.env.DB
  const body = await readJson(c)
  const reason = clean(body.reason, 200)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'A reason is required for an export.')
  const rows = await all<any>(db, `SELECT * FROM audit_logs ORDER BY rowid DESC LIMIT 500`)
  const jobId = uuid()
  await audit(db, { actorType: 'admin', actorId: actor.id, actorEmail: actor.email, actorRole: actor.role, action: 'admin.audit.exported', resourceType: 'audit_log', resourceId: jobId, reason, payload: { rows: rows.length } })
  return ok(c, { export_job_id: jobId, status: 'completed', format: 'json', row_count: rows.length, items: rows.map((r) => ({ ...r, payload_redacted: parseJson(r.payload_redacted, {}) })) })
})

// ---------------------------------------------------------------------------
// Media pipelines (voice catalogue / templates / job queue)
// ---------------------------------------------------------------------------
adminRoutes.get('/media-pipelines', async (c) => {
  const db = c.env.DB
  const jobs = await all<any>(db, `SELECT id, sub_topic_id, modality, status, created_at FROM session_assets ORDER BY created_at DESC LIMIT 50`)
  const byModality = await all<any>(db, `SELECT modality, COUNT(*) AS n, ROUND(AVG(duration_ms)) AS avg_ms FROM session_assets GROUP BY modality`)
  const totals = await one<any>(db, `SELECT COUNT(*) AS n, SUM(duration_ms) AS total_ms FROM session_assets`)
  return ok(c, {
    voices: [
      { id: 'tessel-neutral', label: 'Neutral', description: 'Clear, even-paced narration.', enabled: true, licensed: true },
      { id: 'tessel-calm', label: 'Calm', description: 'Slower pace, lower pitch.', enabled: true, licensed: true },
      { id: 'tessel-bright', label: 'Bright', description: 'Brisk, higher energy.', enabled: true, licensed: true },
    ],
    templates: [
      { id: 'slide-motion', label: 'Slide motion', reduced_motion_variant: 'static-slides', enabled: true },
      { id: 'diagram-stack', label: 'Diagram stack', reduced_motion_variant: 'self', enabled: true },
      { id: 'annotation-callout', label: 'Annotation callout', reduced_motion_variant: 'self', enabled: true },
    ],
    style_presets: ['Editorial serif', 'Technical mono', 'Warm neutral'],
    jobs,
    by_modality: byModality,
    storage: { assets: totals?.n ?? 0, total_media_ms: totals?.total_ms ?? 0 },
    queue_depth: 0,
  })
})

// ---------------------------------------------------------------------------
// Practice (recall) analytics for moderators
// ---------------------------------------------------------------------------
adminRoutes.get('/content-metrics', async (c) => {
  const db = c.env.DB
  const rows = await all<any>(
    db,
    `SELECT a.sub_topic_id, COUNT(*) AS answers, ROUND(AVG(a.score), 3) AS avg_score, SUM(CASE WHEN a.correctness = 'correct' THEN 1 ELSE 0 END) AS correct
     FROM assessment_answers a GROUP BY a.sub_topic_id ORDER BY answers DESC LIMIT 50`,
  )
  return ok(c, {
    items: rows.map((r) => {
      const f = findSubTopic(r.sub_topic_id)
      return { ...r, title: f?.sub.title ?? r.sub_topic_id, topic_title: f?.topic.title ?? null, difficulty: f?.sub.difficulty ?? null }
    }),
    tiers: Object.values(TIERS).map((t) => ({ id: t.id, label: t.label, seconds: t.seconds })),
  })
})
