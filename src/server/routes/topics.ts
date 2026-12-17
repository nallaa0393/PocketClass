import { Hono } from 'hono'
import type { AppEnv } from '../auth'
import { all, audit, one, run } from '../db'
import { clean, clampInt, ok, problem, readJson } from '../http'
import { CATEGORIES, TOPICS, TOPIC_MAP, findSubTopic } from '../../content'
import { interpretPrompt, topicDetail, topicSummaries } from '../library'
import { buildProposal, refreshRecommendations, runAgent, validateDag } from '../agents'
import { TIERS, isTier, type TierId } from '../../lib/tiers'
import { nowIso, uuid } from '../../lib/util'

export const topicRoutes = new Hono<AppEnv>()

// Public catalog — approved topics only, no personal data.
topicRoutes.get('/public/catalog', async (c) => {
  const db = c.env.DB
  const user = c.get('user')
  const featured = c.req.query('featured') === 'true'
  const items = await topicSummaries(db, user?.id ?? null)
  const filtered = featured ? items.filter((t) => t.featured <= 3) : items
  return ok(c, {
    topics: filtered,
    categories: CATEGORIES,
    totalSessions: await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM learning_sessions WHERE status = 'completed'`).then((r) => r?.n ?? 0),
  })
})

topicRoutes.get('/topics/categories', async (c) => {
  const db = c.env.DB
  const items = await topicSummaries(db, null)
  const counts = new Map<string, number>()
  for (const t of items) counts.set(t.category, (counts.get(t.category) ?? 0) + 1)
  return ok(c, {
    categories: CATEGORIES.map((name) => ({ name, count: counts.get(name) ?? 0 })),
  })
})

topicRoutes.get('/topics/search', async (c) => {
  const db = c.env.DB
  const user = c.get('user')
  const q = clean(c.req.query('q'), 120).toLowerCase()
  const level = clean(c.req.query('level'), 20)
  const category = clean(c.req.query('category'), 60)
  const duration = clampInt(c.req.query('duration_seconds'), 0, 86400, 0)
  let items = await topicSummaries(db, user?.id ?? null)
  if (q) {
    items = items.filter((t) =>
      `${t.title} ${t.tagline} ${t.description} ${t.tags.join(' ')} ${t.category} ${t.outcomes.join(' ')}`.toLowerCase().includes(q),
    )
  }
  if (level) items = items.filter((t) => t.level === level)
  if (category) items = items.filter((t) => t.category === category)
  const related = !items.length && q ? TOPICS.filter((t) => t.tags.some((tag) => tag.includes(q) || q.includes(tag))).map((t) => ({ id: t.id, title: t.title })) : []
  return ok(c, { items, related, total: items.length, duration_filter_applied: duration > 0 })
})

topicRoutes.get('/topics/:id', async (c) => {
  const db = c.env.DB
  const user = c.get('user')
  const detail = await topicDetail(db, c.req.param('id'), user?.id ?? null)
  if (!detail) return problem(c, 404, 'NOT_FOUND', 'That topic does not exist.')
  return ok(c, { topic: detail })
})

topicRoutes.get('/topics/:id/curriculum', async (c) => {
  const db = c.env.DB
  const user = c.get('user')
  const detail = await topicDetail(db, c.req.param('id'), user?.id ?? null)
  if (!detail) return problem(c, 404, 'NOT_FOUND', 'That topic does not exist.')
  const validation = validateDag(detail.nodes.map((n: any) => ({ id: n.id, prereqs: n.prereqIds })))
  return ok(c, {
    curriculum_id: detail.id,
    version: detail.curriculumVersion,
    valid: validation.ok,
    nodes: detail.nodes,
    edges: detail.nodes.flatMap((n: any) => n.prereqIds.map((p: string) => ({ from: p, to: n.id }))),
    topoOrder: validation.topo,
  })
})

topicRoutes.post('/topics/:id/save', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const topicId = c.req.param('id')
  const topic = await one(db, `SELECT id FROM topics WHERE id = ?`, topicId)
  if (!topic) return problem(c, 404, 'NOT_FOUND', 'That topic does not exist.')
  const body = await readJson(c)
  const saved = body.saved !== false
  if (saved) {
    await run(db, `INSERT OR IGNORE INTO saved_topics (id, user_id, topic_id, created_at) VALUES (?,?,?,?)`, uuid(), user.id, topicId, nowIso())
  } else {
    await run(db, `DELETE FROM saved_topics WHERE user_id = ? AND topic_id = ?`, user.id, topicId)
  }
  return ok(c, { saved, updated_at: nowIso() })
})

// ---------------------------------------------------------------------------
// Intent interpretation (agent) — deterministic parser, never invents a topic.
// ---------------------------------------------------------------------------
topicRoutes.post('/agent/interpret-topic', async (c) => {
  const user = c.get('user')
  const body = await readJson(c)
  const prompt = clean(body.prompt, 500)
  if (prompt.length < 2) return problem(c, 400, 'VALIDATION_ERROR', 'Describe what you want to learn.', { field_errors: { prompt: 'Write a short description.' } })
  const available = body.available_seconds ? clampInt(body.available_seconds, 60, 7200, 300) : undefined
  const result = interpretPrompt(prompt, available)
  await runAgent(
    { db: c.env.DB, userId: user?.id ?? null, workflowId: body.workflow_id ?? uuid() },
    'Curriculum_Planner_Agent',
    { prompt, available },
    () => result,
    result.recognized ? undefined : 'no_approved_source',
  )
  return ok(c, result)
})

// ---------------------------------------------------------------------------
// Plan proposal (agent) — DAG, budgets, scope honesty.
// ---------------------------------------------------------------------------
topicRoutes.post('/agent/plan', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const topicId = clean(body.topic_id, 80)
  const tier = isTier(body.duration_tier) ? (body.duration_tier as TierId) : 'quick'
  const topic = TOPIC_MAP[topicId]
  if (!topic) return problem(c, 404, 'NOT_FOUND', 'That topic is not in the approved library yet.')

  const rows = await all<{ sub_topic_id: string }>(db, `SELECT sub_topic_id FROM sub_topic_progress WHERE user_id = ? AND topic_id = ? AND status = 'completed'`, user.id, topicId)
  const completed = new Set(rows.map((r) => r.sub_topic_id))
  const workflowId = uuid()
  const proposal = await runAgent({ db, userId: user.id, workflowId }, 'Curriculum_Planner_Agent', { topicId, tier, completed: [...completed] }, () =>
    buildProposal(topic, tier, completed),
  )
  return ok(c, {
    workflow_id: workflowId,
    proposal_id: proposal.proposalId,
    dag: { nodes: proposal.nodes, edges: proposal.edges },
    estimates: {
      total_seconds: proposal.totalSeconds,
      requested_seconds: proposal.requestedSeconds,
      fits_in_one_session: proposal.fitsInOneSession,
      intro_node_id: proposal.introNodeId,
    },
    scope_note: proposal.scopeNote,
    clarifying_question: proposal.clarifyingQuestion,
    approval_required: true,
    confidence: proposal.confidence,
    agents: ['Orchestrator_Agent', 'Curriculum_Planner_Agent', 'Time_Budget_Optimizer_Agent', 'Modality_Router_Agent'],
  })
})

topicRoutes.post('/agent/qa', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const sessionId = clean(body.session_id, 80)
  const question = clean(body.question, 500)
  if (!question) return problem(c, 400, 'VALIDATION_ERROR', 'Type a question first.')
  const session = await one<any>(db, `SELECT * FROM learning_sessions WHERE id = ? AND user_id = ?`, sessionId, user.id)
  if (!session) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const asset = await one<any>(db, `SELECT manifest FROM session_assets WHERE session_id = ? AND modality = ?`, sessionId, session.selected_modality)
  if (!asset) return problem(c, 409, 'VERSION_CONFLICT', 'The lesson is still loading. Try again in a moment.')
  const manifest = JSON.parse(asset.manifest)
  const { answerFromLesson } = await import('../agents')
  const workflowId = uuid()
  const result = await runAgent({ db, userId: user.id, sessionId, workflowId }, 'Tutor_QA_Agent', { question, sessionId }, () =>
    answerFromLesson(manifest, question),
  )
  return ok(c, { ...result, workflow_id: workflowId })
})

topicRoutes.get('/agents/status', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const rows = await all(
    db,
    `SELECT agent_name, COUNT(*) AS runs, AVG(latency_ms) AS avg_latency_ms, SUM(CASE WHEN status != 'succeeded' THEN 1 ELSE 0 END) AS fallbacks, MAX(started_at) AS last_run
     FROM agent_executions WHERE user_id = ? GROUP BY agent_name ORDER BY runs DESC`,
    user.id,
  )
  return ok(c, { agents: rows })
})
