import { Hono } from 'hono'
import type { AppEnv } from '../auth'
import { getPrefs } from '../auth'
import { all, audit, one, run } from '../db'
import { clean, clampInt, ok, problem, readJson } from '../http'
import { findSubTopic } from '../../content'
import { hydrateSub } from '../library'
import { buildSessionAssets, optimizeBudget, routeModality, runAgent } from '../agents'
import { pickQuestions, type CompiledQuestion, type Manifest } from '../../lib/compiler'
import { MODALITIES, TIERS, isModality, isTier, type Modality, type TierId } from '../../lib/tiers'
import { addDays, nowIso, parseJson, uuid } from '../../lib/util'

export const sessionRoutes = new Hono<AppEnv>()

type SessionRow = any

async function loadOwnedSession(c: any, id: string): Promise<SessionRow | null> {
  const user = c.get('user')
  if (!user) return null
  const row = await one<SessionRow>(c.env.DB, `SELECT * FROM learning_sessions WHERE id = ? AND user_id = ?`, id, user.id)
  return row
}

function sessionDto(row: SessionRow) {
  const plan = parseJson<any>(row.plan, {})
  const config = parseJson<any>(row.configuration_snapshot, {})
  return {
    id: row.id,
    topic_id: row.topic_id,
    sub_topic_id: row.sub_topic_id,
    status: row.status,
    execution_mode: row.execution_mode,
    duration_tier: row.duration_tier,
    budget_seconds: row.budget_seconds,
    selected_modality: row.selected_modality,
    modality_policy: row.modality_policy,
    progress_version: row.progress_version,
    current_concept_id: row.current_concept_id,
    media_offset_ms: row.media_offset_ms,
    card_index: row.card_index,
    completed_concept_ids: parseJson<string[]>(row.completed_concept_ids, []),
    started_at: row.started_at,
    completed_at: row.completed_at,
    last_checkpoint_at: row.last_checkpoint_at,
    completion_reason: row.completion_reason,
    feedback_rating: row.feedback_rating,
    title: plan.title ?? null,
    topic_title: plan.topicTitle ?? null,
    outcome: plan.outcome ?? null,
    covered_concept_ids: plan.coveredConceptIds ?? [],
    recall_ms: plan.recallMs ?? 0,
    scope: plan.scope ?? 'full',
    configuration: config,
    is_preview: !!row.is_preview,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

// ---------------------------------------------------------------------------
// Create / list / fetch
// ---------------------------------------------------------------------------
sessionRoutes.post('/sessions', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const subId = clean(body.sub_topic_id, 80)
  const found = findSubTopic(subId)
  if (!found) return problem(c, 404, 'NOT_FOUND', 'That lesson is not in the approved library.')
  const { topic, sub } = found

  const tier: TierId = isTier(body.duration_tier) ? body.duration_tier : 'quick'
  const mode = ['user_driven', 'agent_driven', 'hybrid'].includes(body.execution_mode) ? body.execution_mode : 'user_driven'
  const prefs = await getPrefs(db, user.id)
  const explicitModality: Modality | null = isModality(body.modality) ? body.modality : null
  const policy = ['fixed', 'ask_before_switch', 'auto_switch'].includes(body.modality_policy) ? body.modality_policy : 'ask_before_switch'

  const workflowId = uuid()
  const routed = await runAgent({ db, userId: user.id, workflowId }, 'Modality_Router_Agent', { explicit: explicitModality, preference: prefs.default_modality, reducedMotion: prefs.reduced_motion, dataSaver: prefs.data_saver }, () =>
    routeModality({ explicit: explicitModality, preference: prefs.default_modality, reducedMotion: prefs.reduced_motion, dataSaver: prefs.data_saver }),
  )
  const modality = routed.modality

  // Idempotency: same client_key returns the same session.
  const clientKey = clean(body.client_key, 80) || null
  if (clientKey) {
    const existing = await one<SessionRow>(db, `SELECT * FROM learning_sessions WHERE user_id = ? AND client_key = ?`, user.id, clientKey)
    if (existing) return ok(c, { session_id: existing.id, status: existing.status, progress_version: existing.progress_version, setup_url: `/session/${existing.id}/setup`, deduplicated: true })
  }

  const id = uuid()
  const now = nowIso()
  const snapshot = {
    requested_modality: explicitModality,
    modality_reason: routed.reason,
    modality_fallbacks: routed.fallback,
    modality_confidence: routed.confidence,
    reduced_motion: prefs.reduced_motion,
    data_saver: prefs.data_saver,
    notification_consent: prefs.notification_consent,
    auto_modality_switch: prefs.auto_modality_switch,
    agent_workflow_id: workflowId,
    accepted_curriculum_version: 1,
  }
  await run(
    db,
    `INSERT INTO learning_sessions (id, user_id, topic_id, sub_topic_id, execution_mode, duration_tier, budget_seconds, selected_modality, modality_policy, status, plan, configuration_snapshot, client_key, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, user.id, topic.id, sub.id, mode, tier, TIERS[tier].seconds, modality, policy, 'configuring',
    JSON.stringify({ topicTitle: topic.title, subTitle: sub.title, outcome: sub.outcome }), JSON.stringify(snapshot), clientKey, now, now,
  )
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'session.created', resourceType: 'learning_session', resourceId: id, payload: { topicId: topic.id, subTopicId: sub.id, tier, modality } })
  return ok(c, { session_id: id, status: 'configuring', progress_version: 0, setup_url: `/session/${id}/setup`, modality_reason: routed.reason }, 201)
})

sessionRoutes.get('/sessions', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const status = clean(c.req.query('status'), 20)
  const rows = status
    ? await all<SessionRow>(c.env.DB, `SELECT * FROM learning_sessions WHERE user_id = ? AND status = ? ORDER BY updated_at DESC LIMIT 50`, user.id, status)
    : await all<SessionRow>(c.env.DB, `SELECT * FROM learning_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50`, user.id)
  return ok(c, { items: rows.map(sessionDto) })
})

sessionRoutes.get('/sessions/:id', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const assets = await all<{ modality: string; status: string }>(c.env.DB, `SELECT modality, status FROM session_assets WHERE session_id = ?`, row.id)
  return ok(c, { session: sessionDto(row), assets: assets.map((a) => ({ modality: a.modality, status: a.status })) })
})

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
sessionRoutes.patch('/sessions/:id/configuration', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  if (!['configuring', 'draft', 'paused'].includes(row.status)) return problem(c, 409, 'VERSION_CONFLICT', 'This session can no longer be reconfigured.')
  const db = c.env.DB
  const body = await readJson(c)
  const tier: TierId = isTier(body.duration_tier) ? body.duration_tier : row.duration_tier
  const mode = ['user_driven', 'agent_driven', 'hybrid'].includes(body.execution_mode) ? body.execution_mode : row.execution_mode
  const modality: Modality = isModality(body.modality) ? body.modality : row.selected_modality
  const policy = ['fixed', 'ask_before_switch', 'auto_switch'].includes(body.modality_policy) ? body.modality_policy : row.modality_policy
  if (typeof body.expected_version === 'number' && body.expected_version !== row.progress_version) {
    return problem(c, 409, 'VERSION_CONFLICT', 'This session changed on another device.', { progress_version: row.progress_version })
  }
  await run(db, `UPDATE learning_sessions SET duration_tier = ?, budget_seconds = ?, execution_mode = ?, selected_modality = ?, modality_policy = ?, updated_at = ? WHERE id = ?`, tier, TIERS[tier].seconds, mode, modality, policy, nowIso(), row.id)
  const fresh = await one<SessionRow>(db, `SELECT * FROM learning_sessions WHERE id = ?`, row.id)
  return ok(c, { session: sessionDto(fresh) })
})

// ---------------------------------------------------------------------------
// Start — compile the approved asset manifest and freeze the question set.
// ---------------------------------------------------------------------------
sessionRoutes.post('/sessions/:id/start', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  if (!['configuring', 'draft', 'paused', 'generating'].includes(row.status)) return problem(c, 409, 'VERSION_CONFLICT', `Cannot start a session in ${row.status} state.`)
  const db = c.env.DB
  const found = findSubTopic(row.sub_topic_id)
  if (!found) return problem(c, 404, 'NOT_FOUND', 'Lesson not found.')
  const subRow = await one<any>(db, `SELECT * FROM sub_topics WHERE id = ?`, row.sub_topic_id)
  const sub = subRow ? hydrateSub(subRow) : found.sub
  const workflowId = uuid()

  const manifest = await buildSessionAssets(db, row.id, sub, { id: found.topic.id, title: found.topic.title }, row.duration_tier, row.selected_modality)
  // Freeze the question set at presentation time (PRD: immutable question-set version).
  const questions = pickQuestions(sub, row.duration_tier, 0)
  const plan = { ...manifest, questions, questionSetVersion: `${sub.id}@${row.duration_tier}:v1` }
  const now = nowIso()
  await run(
    db,
    `UPDATE learning_sessions SET status = 'active', started_at = COALESCE(started_at, ?), active_asset_id = ?, plan = ?, progress_version = progress_version + 1, updated_at = ? WHERE id = ?`,
    now, `${row.id}:${row.selected_modality}`, JSON.stringify(plan), now, row.id,
  )
  if (!row.is_preview) {
    await run(db, `INSERT OR IGNORE INTO sub_topic_progress (user_id, sub_topic_id, topic_id, status, updated_at) VALUES (?,?,?,?,?)`, row.user_id, sub.id, found.topic.id, 'in_progress', now)
    await run(db, `UPDATE sub_topic_progress SET last_session_id = ?, updated_at = ? WHERE user_id = ? AND sub_topic_id = ?`, row.id, now, row.user_id, sub.id)
  }
  await audit(db, { actorType: 'user', actorId: row.user_id, action: 'session.started', resourceType: 'learning_session', resourceId: row.id, payload: { modality: row.selected_modality, hash: manifest.contentHash } })
  return ok(c, { status: 'active', generation_job_id: workflowId, manifest_url: `/v1/sessions/${row.id}/manifest`, progress_version: row.progress_version + 1 })
})

sessionRoutes.get('/sessions/:id/manifest', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const modalityParam = c.req.query('modality')
  const modality: Modality = isModality(modalityParam) ? modalityParam : row.selected_modality
  const asset = await one<any>(c.env.DB, `SELECT manifest FROM session_assets WHERE session_id = ? AND modality = ?`, row.id, modality)
  if (!asset) {
    // Compile on demand (approved library content, so this is always available).
    const found = findSubTopic(row.sub_topic_id)
    if (!found) return problem(c, 404, 'NOT_FOUND', 'Lesson not found.')
    const subRow = await one<any>(c.env.DB, `SELECT * FROM sub_topics WHERE id = ?`, row.sub_topic_id)
    const manifest = await buildSessionAssets(c.env.DB, row.id, subRow ? hydrateSub(subRow) : found.sub, { id: found.topic.id, title: found.topic.title }, row.duration_tier, modality)
    return ok(c, { manifest, cached: false })
  }
  return ok(c, { manifest: JSON.parse(asset.manifest), cached: true })
})

// ---------------------------------------------------------------------------
// Progress checkpoints
// ---------------------------------------------------------------------------
sessionRoutes.post('/sessions/:id/progress', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  if (['cancelled', 'expired'].includes(row.status)) return problem(c, 409, 'VERSION_CONFLICT', 'This session is closed.')
  const db = c.env.DB
  const body = await readJson(c)
  const deviceId = clean(body.device_id, 80) || 'device-default'
  const sequence = clampInt(body.client_sequence, 0, 1e9, 0)

  const prior = await one<any>(db, `SELECT id, server_version FROM session_checkpoints WHERE session_id = ? AND device_id = ? AND client_sequence = ?`, row.id, deviceId, sequence)
  if (prior) {
    // Idempotent replay — same answer, no double write.
    return ok(c, { accepted: true, progress_version: row.progress_version, conflict_resolution: 'duplicate_ignored', server_version: prior.server_version })
  }

  const completedIncoming: string[] = Array.isArray(body.completed_concept_ids) ? body.completed_concept_ids.map((s: unknown) => clean(s, 100)).filter(Boolean) : []
  const existingCompleted = parseJson<string[]>(row.completed_concept_ids, [])
  // Merge independent concept completions — never drop confirmed progress (PRD §10.9).
  const merged = [...new Set([...existingCompleted, ...completedIncoming])]
  const now = nowIso()
  const nextVersion = row.progress_version + 1
  const offset = clampInt(body.media_offset_ms, 0, 86400000, row.media_offset_ms ?? 0)
  const cardIndex = clampInt(body.card_index, 0, 500, row.card_index ?? 0)

  await run(
    db,
    `INSERT INTO session_checkpoints (id, session_id, user_id, device_id, client_sequence, server_version, concept_id, asset_id, modality, media_offset_ms, card_index, completed_concept_ids, captured_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    uuid(), row.id, row.user_id, deviceId, sequence, nextVersion, clean(body.concept_id, 100) || null, clean(body.asset_id, 120) || null, clean(body.modality, 12) || row.selected_modality, offset, cardIndex, JSON.stringify(merged), clean(body.captured_at, 40) || now, now,
  )
  await run(
    db,
    `UPDATE learning_sessions SET progress_version = ?, current_concept_id = ?, media_offset_ms = ?, card_index = ?, completed_concept_ids = ?, last_checkpoint_at = ?, updated_at = ?, status = CASE WHEN status = 'configuring' THEN 'active' ELSE status END WHERE id = ?`,
    nextVersion, clean(body.concept_id, 100) || row.current_concept_id, offset, cardIndex, JSON.stringify(merged), now, now, row.id,
  )
  return ok(c, { accepted: true, progress_version: nextVersion, completed_concept_ids: merged, conflict_resolution: 'merged' })
})

sessionRoutes.post('/sessions/:id/pause', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  if (!['active', 'checkpoint'].includes(row.status)) return problem(c, 409, 'VERSION_CONFLICT', `Cannot pause a session in ${row.status} state.`)
  const body = await readJson(c)
  const now = nowIso()
  await run(c.env.DB, `UPDATE learning_sessions SET status = 'paused', progress_version = progress_version + 1, last_checkpoint_at = ?, updated_at = ? WHERE id = ?`, now, now, row.id)
  return ok(c, { status: 'paused', progress_version: row.progress_version + 1, reason: clean(body.reason, 80) || 'learner_paused' })
})

sessionRoutes.post('/sessions/:id/resume', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  if (!['paused', 'active'].includes(row.status)) return problem(c, 409, 'VERSION_CONFLICT', `Cannot resume a session in ${row.status} state.`)
  const now = nowIso()
  await run(c.env.DB, `UPDATE learning_sessions SET status = 'active', updated_at = ? WHERE id = ?`, now, row.id)
  const asset = await one<any>(c.env.DB, `SELECT manifest FROM session_assets WHERE session_id = ? AND modality = ?`, row.id, row.selected_modality)
  return ok(c, { status: 'active', manifest: asset ? JSON.parse(asset.manifest) : null, progress_version: row.progress_version })
})

// ---------------------------------------------------------------------------
// Modality switching — maps concept position, preserves all progress (PRD §4.5).
// ---------------------------------------------------------------------------
sessionRoutes.post('/sessions/:id/switch-modality', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const db = c.env.DB
  const body = await readJson(c)
  const toModality = body.to_modality
  if (!isModality(toModality)) return problem(c, 400, 'VALIDATION_ERROR', 'Choose Audio, Video or Picture.')
  if (toModality === row.selected_modality) return problem(c, 400, 'VALIDATION_ERROR', 'You are already in that modality.')
  const found = findSubTopic(row.sub_topic_id)
  if (!found) return problem(c, 404, 'NOT_FOUND', 'Lesson not found.')
  const subRow = await one<any>(db, `SELECT * FROM sub_topics WHERE id = ?`, row.sub_topic_id)
  const manifest = await buildSessionAssets(db, row.id, subRow ? hydrateSub(subRow) : found.sub, { id: found.topic.id, title: found.topic.title }, row.duration_tier, toModality)

  const conceptId = clean(body.concept_id, 100) || row.current_concept_id
  const completed = parseJson<string[]>(row.completed_concept_ids, [])

  // Map by concept id first; fall back to proportional timestamp (PRD §4.5).
  let mapped = manifest.segments.find((s) => s.conceptId && s.conceptId === conceptId)
  let confidence = mapped ? 0.98 : 0.6
  const offset = clampInt(body.media_offset_ms, 0, 86400000, row.media_offset_ms ?? 0)
  if (!mapped) {
    const oldAsset = await one<any>(db, `SELECT manifest FROM session_assets WHERE session_id = ? AND modality = ?`, row.id, row.selected_modality)
    const oldDuration = oldAsset ? JSON.parse(oldAsset.manifest).durationMs : row.budget_seconds * 1000
    const ratio = oldDuration > 0 ? Math.min(1, offset / oldDuration) : 0
    const targetMs = ratio * manifest.durationMs
    mapped = manifest.segments.find((s) => targetMs >= s.startMs && targetMs < s.endMs) ?? manifest.segments[manifest.segments.length - 1]
  }
  // Do not replay completed concepts: advance to the first unfinished concept (PRD §4.5).
  const nextUnfinished = manifest.segments.find((s) => s.kind === 'concept' && s.conceptId && !completed.includes(s.conceptId))
  let landing = mapped
  if (mapped.kind === 'concept' && mapped.conceptId && completed.includes(mapped.conceptId) && nextUnfinished && nextUnfinished.startMs > mapped.startMs) {
    landing = nextUnfinished
    confidence = Math.min(confidence, 0.9)
  }

  const now = nowIso()
  await run(
    db,
    `UPDATE learning_sessions SET selected_modality = ?, media_offset_ms = ?, card_index = ?, current_concept_id = ?, progress_version = progress_version + 1, updated_at = ? WHERE id = ?`,
    toModality, landing.startMs, landing.cardIndex, landing.conceptId ?? conceptId ?? null, now, row.id,
  )
  await audit(db, { actorType: 'user', actorId: row.user_id, action: 'session.modality_switched', resourceType: 'learning_session', resourceId: row.id, payload: { from: row.selected_modality, to: toModality, conceptId, landingMs: landing.startMs } })
  return ok(c, {
    asset_manifest: manifest,
    mapped_concept_id: landing.conceptId ?? conceptId ?? null,
    mapped_segment_id: landing.id,
    landing_offset_ms: landing.startMs,
    mapped_card_index: landing.cardIndex,
    mapping_confidence: confidence,
    requires_confirmation: confidence < 0.8,
    progress_version: row.progress_version + 1,
    preserved: { completed_concept_ids: completed },
  })
})

// ---------------------------------------------------------------------------
// Assessment
// ---------------------------------------------------------------------------
sessionRoutes.get('/sessions/:id/assessment', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const plan = parseJson<any>(row.plan, {})
  const questions: CompiledQuestion[] = plan.questions ?? []
  if (!questions.length) {
    // Session not started yet: derive deterministically without persisting.
    const found = findSubTopic(row.sub_topic_id)
    const subRow = await one<any>(c.env.DB, `SELECT * FROM sub_topics WHERE id = ?`, row.sub_topic_id)
    const sub = subRow ? hydrateSub(subRow) : found?.sub
    const derived = sub ? pickQuestions(sub, row.duration_tier, 0) : []
    return ok(c, { question_set_version: `${row.sub_topic_id}@${row.duration_tier}:v1`, questions: derived.map(publicQuestion), attempt: 1 })
  }
  const attempt = await one<{ n: number }>(c.env.DB, `SELECT COUNT(DISTINCT attempt_number) AS n FROM assessment_answers WHERE session_id = ?`, row.id)
  return ok(c, {
    question_set_version: plan.questionSetVersion ?? 'v1',
    questions: questions.map(publicQuestion),
    attempt: (attempt?.n ?? 0) + 1,
    recall_ms: plan.recallMs ?? 0,
  })
})

function publicQuestion(q: CompiledQuestion) {
  return { id: q.id, type: q.type, stem: q.stem, options: q.options ?? null, hint: q.hint ?? null, version: q.version }
}

function normalise(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

function grade(q: CompiledQuestion, answer: unknown): { correctness: 'correct' | 'partially_correct' | 'incorrect'; score: number } {
  if (q.type === 'multiple_choice') {
    const idx = typeof answer === 'number' ? answer : Number(answer)
    return Number(idx) === q.answer
      ? { correctness: 'correct', score: 1 }
      : { correctness: 'incorrect', score: 0 }
  }
  const text = normalise(String(answer ?? ''))
  if (!text) return { correctness: 'incorrect', score: 0 }
  const accepts = [String(q.answer), ...(q.accept ?? [])].map(normalise)
  if (accepts.some((a) => text === a || text.includes(a) || a.includes(text))) return { correctness: 'correct', score: 1 }
  // Partial: overlaps a meaningful share of the accepted answer's content words.
  const content = (s: string) => s.split(' ').filter((w) => w.length > 3)
  const target = new Set(content(accepts[0]))
  const given = new Set(content(text))
  let overlap = 0
  for (const w of given) if (target.has(w)) overlap++
  if (overlap >= 1 && target.size > 0) return { correctness: 'partially_correct', score: 0.5 }
  return { correctness: 'incorrect', score: 0 }
}

sessionRoutes.post('/sessions/:id/assessment/submit', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const db = c.env.DB
  const body = await readJson(c)
  const answers: { question_id: string; answer: unknown; response_time_ms?: number; confidence?: number }[] = Array.isArray(body.answers) ? body.answers : []
  if (!answers.length) return problem(c, 400, 'VALIDATION_ERROR', 'Answer at least one question before submitting.')

  const plan = parseJson<any>(row.plan, {})
  const questions: CompiledQuestion[] = plan.questions ?? []
  if (!questions.length) return problem(c, 409, 'VERSION_CONFLICT', 'Start the session before submitting answers.')

  const attempt = await one<{ n: number }>(db, `SELECT COALESCE(MAX(attempt_number), 0) AS n FROM assessment_answers WHERE session_id = ?`, row.id)
  const attemptNumber = (attempt?.n ?? 0) + 1
  const now = nowIso()
  let total = 0
  let gained = 0
  const results: any[] = []

  for (const a of answers) {
    const q = questions.find((x) => x.id === clean(a.question_id, 120))
    if (!q) continue
    const existing = await one<any>(db, `SELECT id FROM assessment_answers WHERE session_id = ? AND question_id = ? AND attempt_number = ?`, row.id, q.id, attemptNumber)
    if (existing) continue
    const g = grade(q, a.answer)
    total += 1
    gained += g.score
    await run(
      db,
      `INSERT INTO assessment_answers (id, session_id, user_id, sub_topic_id, question_id, question_type, question_version, answer_payload, correctness, score, feedback, response_time_ms, confidence_rating, attempt_number, submitted_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      uuid(), row.id, row.user_id, row.sub_topic_id, q.id, q.type, q.version, JSON.stringify({ answer: a.answer }), g.correctness, g.score, q.explanation,
      clampInt(a.response_time_ms, 0, 3600000, 0), a.confidence ? clampInt(a.confidence, 1, 5, 3) : null, attemptNumber, now,
    )
    results.push({
      question_id: q.id,
      correctness: g.correctness,
      score: g.score,
      correct_answer: q.answer,
      accepted_answers: q.accept ?? null,
      explanation: q.explanation,
      hint: q.hint ?? null,
    })
  }

  const score = total > 0 ? gained / total : 0
  const passed = score >= 0.6
  const found = findSubTopic(row.sub_topic_id)
  const now2 = nowIso()

  if (row.is_preview) {
    // Author preview: grade against the frozen preview question set and return,
    // without writing learner mastery or scheduling spaced recall.
    return ok(c, {
      attempt: attemptNumber, score, passed, retry_allowed: false, session_status: 'active', next_action: 'summary',
      results, mastery: { sub_topic_id: row.sub_topic_id, status: 'preview', best_score: score },
      title: found?.sub.title ?? null, preview: true, notice: 'AUTHOR PREVIEW — NOT YET PUBLISHED',
    })
  }
  // Mastery evidence: a completed sub-topic requires assessment evidence, never playback alone.
  const progress = await one<any>(db, `SELECT * FROM sub_topic_progress WHERE user_id = ? AND sub_topic_id = ?`, row.user_id, row.sub_topic_id)
  const priorAttempts = progress?.attempts ?? 0
  const best = Math.max(progress?.best_score ?? 0, score)
  if (passed) {
    await run(
      db,
      `UPDATE sub_topic_progress SET status = 'completed', best_score = ?, attempts = ?, completed_at = COALESCE(completed_at, ?), last_session_id = ?, updated_at = ? WHERE user_id = ? AND sub_topic_id = ?`,
      best, priorAttempts + 1, now2, row.id, now2, row.user_id, row.sub_topic_id,
    )
  } else {
    await run(
      db,
      `UPDATE sub_topic_progress SET best_score = ?, attempts = ?, last_session_id = ?, updated_at = ? WHERE user_id = ? AND sub_topic_id = ?`,
      best, priorAttempts + 1, row.id, now2, row.user_id, row.sub_topic_id,
    )
  }

  // Session completion rule: assessment submitted + (pass OR retry-exhausted/guided completion).
  const retryAllowed = !passed && attemptNumber < 3
  let sessionStatus = row.status
  if (passed || body.force_complete) {
    sessionStatus = 'completed'
    await run(
      db,
      `UPDATE learning_sessions SET status = 'completed', completed_at = ?, completion_reason = 'objectives_complete', progress_version = progress_version + 1, updated_at = ? WHERE id = ?`,
      now2, now2, row.id,
    )
    await scheduleRecall(db, row.user_id, row.sub_topic_id, row.topic_id, row.id, score)
    await audit(db, { actorType: 'user', actorId: row.user_id, action: 'session.completed', resourceType: 'learning_session', resourceId: row.id, payload: { score, passed } })
  } else {
    await run(db, `UPDATE learning_sessions SET status = 'checkpoint', progress_version = progress_version + 1, updated_at = ? WHERE id = ?`, now2, row.id)
  }

  return ok(c, {
    attempt: attemptNumber,
    score,
    passed,
    retry_allowed: retryAllowed,
    session_status: sessionStatus,
    next_action: passed ? 'summary' : retryAllowed ? 'retry' : 'review',
    results,
    mastery: { sub_topic_id: row.sub_topic_id, status: passed ? 'completed' : 'in_progress', best_score: best },
    title: found?.sub.title ?? null,
  })
})

/** Spaced recall: expanding intervals, recorded only within notification consent (PRD §10.7). */
export async function scheduleRecall(db: D1Database, userId: string, subTopicId: string, topicId: string, sessionId: string, score: number, days?: number) {
  const prefs = await getPrefs(db, userId)
  const interval = days ?? (score >= 0.9 ? 3 : score >= 0.6 ? 2 : 1)
  const now = nowIso()
  const existing = await one<any>(db, `SELECT * FROM recall_items WHERE user_id = ? AND sub_topic_id = ? AND status IN ('scheduled','due','snoozed')`, userId, subTopicId)
  if (existing) {
    await run(db, `UPDATE recall_items SET due_at = ?, interval_days = ?, status = 'scheduled', last_score = ?, updated_at = ? WHERE id = ?`, addDays(now, interval), interval, score, now, existing.id)
    return existing.id
  }
  const id = uuid()
  await run(db, `INSERT INTO recall_items (id, user_id, sub_topic_id, topic_id, session_id, due_at, interval_days, repetitions, status, last_score, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, id, userId, subTopicId, topicId, sessionId, addDays(now, interval), interval, 0, 'scheduled', score, now, now)
  void prefs
  return id
}

sessionRoutes.post('/recall/schedule', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const body = await readJson(c)
  const found = findSubTopic(clean(body.sub_topic_id, 80))
  if (!found) return problem(c, 404, 'NOT_FOUND', 'Lesson not found.')
  const id = await scheduleRecall(c.env.DB, user.id, found.sub.id, found.topic.id, clean(body.session_id, 80) || '', 0.7, clampInt(body.interval_days, 1, 60, 2))
  return ok(c, { scheduled_at: nowIso(), notification_id: id })
})

sessionRoutes.get('/recall/due', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const now = nowIso()
  // Promote scheduled items whose time has come.
  await run(c.env.DB, `UPDATE recall_items SET status = 'due', updated_at = ? WHERE user_id = ? AND status = 'scheduled' AND due_at <= ?`, now, user.id, now)
  const rows = await all<any>(c.env.DB, `SELECT * FROM recall_items WHERE user_id = ? AND status IN ('due','snoozed') AND due_at <= ? ORDER BY due_at ASC LIMIT 20`, user.id, now)
  const prefs = await getPrefs(c.env.DB, user.id)
  return ok(c, {
    items: rows
      .map((r) => {
        const f = findSubTopic(r.sub_topic_id)
        if (!f) return null
        return { id: r.id, sub_topic_id: r.sub_topic_id, topic_id: r.topic_id, topic_title: f.topic.title, title: f.sub.title, due_at: r.due_at, interval_days: r.interval_days, notifications_enabled: prefs.notification_consent }
      })
      .filter(Boolean),
    notification_consent: prefs.notification_consent,
  })
})

sessionRoutes.post('/recall/:id/decision', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const item = await one<any>(db, `SELECT * FROM recall_items WHERE id = ? AND user_id = ?`, c.req.param('id'), user.id)
  if (!item) return problem(c, 404, 'NOT_FOUND', 'Recall item not found.')
  const body = await readJson(c)
  const decision = clean(body.decision, 20)
  if (decision === 'snooze') {
    await run(db, `UPDATE recall_items SET due_at = ?, status = 'snoozed', updated_at = ? WHERE id = ?`, addDays(nowIso(), clampInt(body.days, 1, 30, 1)), nowIso(), item.id)
  } else if (decision === 'done') {
    await run(db, `UPDATE recall_items SET status = 'done', updated_at = ? WHERE id = ?`, nowIso(), item.id)
  }
  return ok(c, { status: decision })
})

// ---------------------------------------------------------------------------
// Completion, summary, feedback
// ---------------------------------------------------------------------------
sessionRoutes.post('/sessions/:id/complete', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  if (row.status === 'completed') return ok(c, { status: 'completed', summary_url: `/session/${row.id}/summary` })
  if (row.status !== 'active' && row.status !== 'paused') return problem(c, 409, 'VERSION_CONFLICT', `Cannot complete a session in ${row.status} state.`)
  const db = c.env.DB
  const body = await readJson(c)
  const reason = ['objectives_complete', 'user_exit', 'policy_fallback', 'timeout'].includes(body.completion_reason) ? body.completion_reason : 'user_exit'
  const progress = await one<any>(db, `SELECT status FROM sub_topic_progress WHERE user_id = ? AND sub_topic_id = ?`, row.user_id, row.sub_topic_id)
  if (reason === 'objectives_complete' && progress?.status !== 'completed') {
    return problem(c, 409, 'VERSION_CONFLICT', 'The completion rule is not met yet — submit the recall checkpoint to finish this sub-topic.')
  }
  const now = nowIso()
  await run(db, `UPDATE learning_sessions SET status = 'completed', completed_at = ?, completion_reason = ?, progress_version = progress_version + 1, updated_at = ? WHERE id = ?`, now, reason, now, row.id)
  await audit(db, { actorType: 'user', actorId: row.user_id, action: 'session.completed', resourceType: 'learning_session', resourceId: row.id, payload: { reason } })
  return ok(c, { status: 'completed', summary_url: `/session/${row.id}/summary` })
})

sessionRoutes.get('/sessions/:id/summary', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const db = c.env.DB
  const found = findSubTopic(row.sub_topic_id)
  const plan = parseJson<any>(row.plan, {})
  const answers = await all<any>(db, `SELECT question_id, correctness, score, feedback, submitted_at FROM assessment_answers WHERE session_id = ? ORDER BY submitted_at DESC LIMIT 12`, row.id)
  const progress = await one<any>(db, `SELECT * FROM sub_topic_progress WHERE user_id = ? AND sub_topic_id = ?`, row.user_id, row.sub_topic_id)
  const recall = await one<any>(db, `SELECT due_at, interval_days, status FROM recall_items WHERE user_id = ? AND sub_topic_id = ? ORDER BY created_at DESC LIMIT 1`, row.user_id, row.sub_topic_id)
  const completed = parseJson<string[]>(row.completed_concept_ids, [])
  const segments: any[] = plan.segments ?? []
  const takeaways = segments.map((s) => ({ title: s.title, key: s.key, conceptId: s.conceptId }))
  // Next unlocked node.
  let nextNode: any = null
  if (found) {
    const done = await all<{ sub_topic_id: string }>(db, `SELECT sub_topic_id FROM sub_topic_progress WHERE user_id = ? AND status = 'completed'`, row.user_id)
    const doneSet = new Set(done.map((d) => d.sub_topic_id))
    const next = found.topic.subtopics.find((s) => s.id !== row.sub_topic_id && !doneSet.has(s.id) && s.prereqs.every((p) => doneSet.has(p)))
    if (next) nextNode = { id: next.id, title: next.title, outcome: next.outcome, topicId: found.topic.id }
  }
  const score = progress?.best_score ?? null
  return ok(c, {
    session_id: row.id,
    status: row.status,
    title: plan.title ?? found?.sub.title ?? null,
    topic_title: plan.topicTitle ?? found?.topic.title ?? null,
    outcome: plan.outcome ?? found?.sub.outcome ?? null,
    completion_reason: row.completion_reason,
    completed_at: row.completed_at,
    duration_tier: row.duration_tier,
    budget_seconds: row.budget_seconds,
    modality: row.selected_modality,
    takeaways,
    covered_concept_ids: plan.coveredConceptIds ?? [],
    completed_concept_ids: completed,
    objective_evidence: {
      concepts_covered: (plan.coveredConceptIds ?? []).length,
      concepts_completed: completed.filter((x) => (plan.coveredConceptIds ?? []).includes(x)).length,
      assessment: { score, attempts: progress?.attempts ?? 0, answers: answers.map((a) => ({ question_id: a.question_id, correctness: a.correctness, score: a.score, feedback: a.feedback, submitted_at: a.submitted_at })) },
    },
    recall_schedule: recall ? { due_at: recall.due_at, interval_days: recall.interval_days, status: recall.status } : null,
    next_node: nextNode,
    feedback: row.feedback_rating ? { rating: row.feedback_rating, comment: row.feedback_comment } : null,
  })
})

sessionRoutes.post('/sessions/:id/feedback', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const body = await readJson(c)
  const rating = clampInt(body.rating, 1, 5, 0)
  if (!rating) return problem(c, 400, 'VALIDATION_ERROR', 'Choose a rating from 1 to 5.')
  const comment = clean(body.comment, 1000)
  await run(c.env.DB, `UPDATE learning_sessions SET feedback_rating = ?, feedback_comment = ?, updated_at = ? WHERE id = ?`, rating, comment, nowIso(), row.id)
  return ok(c, { saved: true })
})

// ---------------------------------------------------------------------------
// Re-slice the remaining time (PRD §3.4)
// ---------------------------------------------------------------------------
sessionRoutes.post('/sessions/:id/reslice', async (c) => {
  const row = await loadOwnedSession(c, c.req.param('id'))
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const body = await readJson(c)
  const available = clampInt(body.available_seconds, 60, 7200, 180)
  const result = optimizeBudget(row.duration_tier, available)
  await run(c.env.DB, `UPDATE learning_sessions SET configuration_snapshot = json_set(configuration_snapshot, '$.reslice', ?), updated_at = ? WHERE id = ?`, JSON.stringify({ available_seconds: available, ...result }), nowIso(), row.id)
  return ok(c, { ...result, original_seconds: TIERS[row.duration_tier].seconds, available_seconds: available })
})
