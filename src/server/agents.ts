// Bounded agent workflows (PRD §8). Every agent is a deterministic policy engine
// running inside the Worker: schema-validated input, versioned output, an execution
// log row, and a typed fallback. No provider credentials, no external calls.

import { all, one, run } from './db'
import { nowIso, sha256Hex, uuid } from '../lib/util'
import { TIERS, TIER_ORDER, sliceBudget, type Modality, type TierId } from '../lib/tiers'
import type { SubTopicSeed, TopicSeed } from '../content/types'
import { TOPICS, findSubTopic } from '../content'
import { compileLesson, type Manifest } from '../lib/compiler'

export const POLICY_VERSION = '2026.12'

export type AgentName =
  | 'Orchestrator_Agent'
  | 'Curriculum_Planner_Agent'
  | 'Time_Budget_Optimizer_Agent'
  | 'Modality_Router_Agent'
  | 'Tutor_QA_Agent'
  | 'Assessment_Agent'

export interface ExecCtx {
  db: D1Database
  userId?: string | null
  sessionId?: string | null
  workflowId: string
  parentExecutionId?: string | null
  correlationId?: string | null
}

/** Wraps an agent call: records the execution log row, timing, hashes and outcome. */
export async function runAgent<T>(
  ctx: ExecCtx,
  agentName: AgentName,
  input: unknown,
  fn: () => Promise<T> | T,
  fallbackCode?: string,
): Promise<T> {
  const id = uuid()
  const startedAt = nowIso()
  const t0 = Date.now()
  const inputHash = (await sha256Hex(JSON.stringify(input ?? {}))).slice(0, 16)
  let status: 'succeeded' | 'failed' | 'fallback' = 'succeeded'
  let outputHash: string | null = null
  try {
    const out = await fn()
    outputHash = (await sha256Hex(JSON.stringify(out ?? {}))).slice(0, 16)
    if (fallbackCode) status = 'fallback'
    return out
  } catch (err) {
    status = 'failed'
    throw err
  } finally {
    await run(
      ctx.db,
      `INSERT INTO agent_executions (id, workflow_id, parent_execution_id, agent_name, user_id, session_id, input_hash, output_hash, status, started_at, finished_at, latency_ms, policy_version, correlation_id, fallback_code)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      ctx.workflowId,
      ctx.parentExecutionId ?? null,
      agentName,
      ctx.userId ?? null,
      ctx.sessionId ?? null,
      inputHash,
      outputHash,
      status,
      startedAt,
      nowIso(),
      Date.now() - t0,
      POLICY_VERSION,
      ctx.correlationId ?? null,
      status === 'fallback' ? (fallbackCode ?? null) : null,
    )
  }
}

// ---------------------------------------------------------------------------
// Curriculum Planner — DAG proposal over the approved curriculum graph.
// ---------------------------------------------------------------------------

export interface PlanNode {
  subTopicId: string
  topicId: string
  title: string
  outcome: string
  difficulty: string
  prereqIds: string[]
  estSeconds: number
  conceptCount: number
  recommendedModalities: Modality[]
  locked: boolean
  sourceCount: number
}

export interface PlanProposal {
  proposalId: string
  topicId: string
  topicTitle: string
  nodes: PlanNode[]
  edges: { from: string; to: string }[]
  totalSeconds: number
  requestedTier: TierId
  requestedSeconds: number
  fitsInOneSession: boolean
  introNodeId: string | null
  scopeNote: string
  clarifyingQuestion: string | null
  confidence: number
}

/** Validates the prerequisite graph: acyclic, references resolve, no self-edges. */
export function validateDag(nodes: { id: string; prereqs: string[] }[]): { ok: boolean; errors: string[]; topo: string[] } {
  const ids = new Set(nodes.map((n) => n.id))
  const errors: string[] = []
  const indeg = new Map<string, number>()
  const adj = new Map<string, string[]>()
  for (const n of nodes) {
    indeg.set(n.id, 0)
    adj.set(n.id, [])
  }
  for (const n of nodes) {
    for (const p of n.prereqs) {
      if (p === n.id) { errors.push(`Self prerequisite on ${n.id}`); continue }
      if (!ids.has(p)) { errors.push(`Unknown prerequisite ${p} on ${n.id}`); continue }
      adj.get(p)!.push(n.id)
      indeg.set(n.id, (indeg.get(n.id) ?? 0) + 1)
    }
  }
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id)
  const topo: string[] = []
  while (queue.length) {
    const cur = queue.shift()!
    topo.push(cur)
    for (const next of adj.get(cur) ?? []) {
      indeg.set(next, (indeg.get(next) ?? 0) - 1)
      if (indeg.get(next) === 0) queue.push(next)
    }
  }
  if (topo.length !== nodes.length) {
    const cyclic = nodes.filter((n) => !topo.includes(n.id)).map((n) => n.id)
    errors.push(`Cycle detected involving: ${cyclic.join(', ')}`)
  }
  return { ok: errors.length === 0, errors, topo }
}

export function buildProposal(topic: TopicSeed, tier: TierId, baselineCompleted: Set<string>): PlanProposal {
  const nodes: PlanNode[] = topic.subtopics.map((s) => ({
    subTopicId: s.id,
    topicId: topic.id,
    title: s.title,
    outcome: s.outcome,
    difficulty: s.difficulty,
    prereqIds: s.prereqs,
    estSeconds: 180 + s.concepts.length * 120,
    conceptCount: s.concepts.length,
    recommendedModalities: ['audio', 'video', 'picture'],
    locked: s.prereqs.some((p) => !baselineCompleted.has(p)),
    sourceCount: s.sources.length,
  }))
  const edges = nodes.flatMap((n) => n.prereqIds.map((p) => ({ from: p, to: n.subTopicId })))
  const validation = validateDag(topic.subtopics.map((s) => ({ id: s.id, prereqs: s.prereqs })))
  if (!validation.ok) throw new Error(`Invalid curriculum graph: ${validation.errors.join('; ')}`)
  const totalSeconds = nodes.reduce((a, n) => a + n.estSeconds, 0)
  const budget = TIERS[tier].seconds
  const fitsInOneSession = totalSeconds <= budget
  // In User-Driven mode, the first unlocked node is the intro node.
  const firstOpen = nodes.find((n) => !n.locked) ?? nodes[0]
  return {
    proposalId: uuid(),
    topicId: topic.id,
    topicTitle: topic.title,
    nodes,
    edges,
    totalSeconds,
    requestedTier: tier,
    requestedSeconds: budget,
    fitsInOneSession,
    introNodeId: firstOpen.subTopicId,
    scopeNote: fitsInOneSession
      ? `"${topic.title}" fits your ${TIERS[tier].label} budget (${Math.round(totalSeconds / 60)} min total).`
      : `"${topic.title}" is a ${Math.round(totalSeconds / 60)}-minute topic. A ${TIERS[tier].label} session covers "${firstOpen.title}" as a first step — this is an introduction, not mastery.`,
    clarifyingQuestion: null,
    confidence: 0.9,
  }
}

// ---------------------------------------------------------------------------
// Modality Router — deterministic preference + availability table.
// ---------------------------------------------------------------------------

export function routeModality(opts: {
  explicit?: Modality | null
  preference?: string | null
  reducedMotion?: boolean
  dataSaver?: boolean
}): { modality: Modality; reason: string; fallback: Modality[]; confidence: number } {
  const { explicit, preference, reducedMotion, dataSaver } = opts
  if (explicit) {
    return { modality: explicit, reason: 'Your explicit choice for this session.', fallback: (['picture', 'audio', 'video'] as Modality[]).filter((m) => m !== explicit), confidence: 1 }
  }
  if (preference && preference !== 'agent_decides' && (['audio', 'video', 'picture'] as string[]).includes(preference)) {
    const mod = preference as Modality
    if (preference === 'video' && reducedMotion) {
      return { modality: 'picture', reason: 'You have reduced motion enabled, so this lesson uses static cards instead of animation.', fallback: ['audio', 'video'], confidence: 0.9 }
    }
    return { modality: mod, reason: `Matches your saved default (${mod}).`, fallback: (['picture', 'audio', 'video'] as Modality[]).filter((m) => m !== mod), confidence: 0.85 }
  }
  if (reducedMotion) {
    return { modality: 'picture', reason: 'Reduced motion is enabled — static picture cards are the default.', fallback: ['audio', 'video'], confidence: 0.95 }
  }
  if (dataSaver) {
    return { modality: 'picture', reason: 'Data saver is on — lightweight picture cards are the default.', fallback: ['audio', 'video'], confidence: 0.9 }
  }
  return { modality: 'audio', reason: 'Audio is the lightest way to start and works alongside anything else you are doing.', fallback: ['picture', 'video'], confidence: 0.75 }
}

// ---------------------------------------------------------------------------
// Time Budget Optimizer — deterministic re-slicing (PRD §3.4).
// ---------------------------------------------------------------------------

export function optimizeBudget(tier: TierId, availableSeconds: number) {
  const bp = TIERS[tier]
  const slice = sliceBudget(bp, availableSeconds)
  return { ...slice, originalSeconds: bp.seconds, tier, recallFloorSeconds: Math.max(15, Math.ceil(slice.total * 0.15)) }
}

// ---------------------------------------------------------------------------
// Tutor QA — retrieval-grounded answers over the lesson transcript.
// ---------------------------------------------------------------------------

export interface QaResult {
  answer: string
  citations: { segmentId: string; title: string; excerpt: string; offsetMs: number }[]
  confidence: 'high' | 'medium' | 'low'
  uncertainty: string | null
  grounded: boolean
  suggestion?: string
}

const STOP = new Set(['the', 'a', 'an', 'is', 'are', 'was', 'were', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'what', 'why', 'how', 'does', 'do', 'did', 'it', 'this', 'that', 'with', 'about', 'from', 'can', 'you', 'me', 'my', 'i', 'be', 'by', 'at', 'as', 'but', 'if', 'so', 'we', 'they', 'them', 'there', 'their', 'when', 'which', 'who', 'not', 'no', 'yes'])

export function answerFromLesson(manifest: Manifest, question: string): QaResult {
  const terms = question.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w))
  if (!terms.length) {
    return {
      answer: "I couldn't tell what you're asking from that. Try naming the idea you want explained — for example, a term from the lesson.",
      citations: [],
      confidence: 'low',
      uncertainty: 'The question had no topic words to search on.',
      grounded: false,
      suggestion: 'Re-ask with a key term from the lesson.',
    }
  }
  const scored = manifest.segments.map((seg) => {
    const hay = `${seg.title} ${seg.key} ${seg.script}`.toLowerCase()
    const hits = terms.filter((t) => hay.includes(t))
    const titleHit = terms.filter((t) => seg.title.toLowerCase().includes(t)).length
    const score = hits.length + titleHit * 2
    return { seg, score, hits }
  }).sort((a, b) => b.score - a.score)

  const best = scored[0]
  if (best.score < 1) {
    return {
      answer: `This lesson doesn't establish an answer to that. I can only answer from the material covered here: "${manifest.title}".`,
      citations: [],
      confidence: 'low',
      uncertainty: 'No segment of this lesson matched your question.',
      grounded: false,
      suggestion: 'Try asking about a concept named in the lesson, or switch to Explore for the wider topic.',
    }
  }

  // Pull the most relevant sentence(s) from the best segment as the basis.
  const sentences = best.seg.script.split(/(?<=[.!?])\s+/)
  const ranked = sentences
    .map((s) => ({ s, n: terms.filter((t) => s.toLowerCase().includes(t)).length }))
    .sort((a, b) => b.n - a.n)
  const top = ranked.slice(0, 2).filter((x) => x.n > 0).map((x) => x.s.trim())

  const confidence: QaResult['confidence'] = best.score >= 3 ? 'high' : best.score >= 2 ? 'medium' : 'low'
  return {
    answer: top.length ? `${best.seg.title}: ${top.join(' ')}` : `${best.seg.title}: ${best.seg.script}`,
    citations: [
      { segmentId: best.seg.id, title: best.seg.title, excerpt: best.seg.key, offsetMs: best.seg.startMs },
      ...scored.slice(1, 3).filter((x) => x.score >= 2).map((x) => ({ segmentId: x.seg.id, title: x.seg.title, excerpt: x.seg.key, offsetMs: x.seg.startMs })),
    ],
    confidence,
    uncertainty: confidence === 'low' ? 'The lesson only touches this indirectly; the answer above is the closest match.' : null,
    grounded: true,
    suggestion: `Review "${best.seg.title}" at ${Math.floor(best.seg.startMs / 60000)}:${String(Math.floor((best.seg.startMs % 60000) / 1000)).padStart(2, '0')}.`,
  }
}

// ---------------------------------------------------------------------------
// Recommendations — concrete, explainable next actions (PRD §6.4).
// ---------------------------------------------------------------------------

export interface RecommendationCandidate {
  kind: 'continue' | 'recall' | 'next_node' | 'explore' | 'goal'
  title: string
  reason: string
  detail: string
  topicId: string | null
  subTopicId: string | null
}

export async function refreshRecommendations(db: D1Database, userId: string, goal: string | null): Promise<void> {
  const queued = await all<{ id: string }>(db, `SELECT id FROM recommendations WHERE user_id = ? AND status = 'open' AND expires_at > ?`, userId, nowIso())
  if (queued.length > 0) return
  const now = nowIso()
  const expires = new Date(Date.now() + 12 * 3600 * 1000).toISOString()
  const insert = (r: RecommendationCandidate) =>
    run(
      db,
      `INSERT INTO recommendations (id, user_id, kind, topic_id, sub_topic_id, title, reason, detail, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      uuid(), userId, r.kind, r.topicId, r.subTopicId, r.title, r.reason, r.detail, 'open', now, expires,
    )
  const progress = await all<{ sub_topic_id: string; status: string; topic_id: string }>(db, `SELECT sub_topic_id, status, topic_id FROM sub_topic_progress WHERE user_id = ?`, userId)
  const completed = new Set(progress.filter((p) => p.status === 'completed').map((p) => p.sub_topic_id))

  // 1. Due recall first — spaced practice has the highest retention payoff.
  const due = await all<{ id: string; sub_topic_id: string; topic_id: string }>(db, `SELECT id, sub_topic_id, topic_id FROM recall_items WHERE user_id = ? AND status IN ('scheduled','due','snoozed') AND due_at <= ? ORDER BY due_at ASC LIMIT 1`, userId, now)
  if (due.length) {
    const f = findSubTopic(due[0].sub_topic_id)
    if (f) await insert({ kind: 'recall', title: `Review: ${f.sub.title}`, reason: 'It is due for spaced recall — reviewing right as it fades is when it helps most.', detail: f.topic.title, topicId: f.topic.id, subTopicId: f.sub.id })
  }

  // 2. Continue an in-progress sub-topic.
  const inProg = progress.find((p) => p.status === 'in_progress')
  if (inProg) {
    const f = findSubTopic(inProg.sub_topic_id)
    if (f) await insert({ kind: 'continue', title: `Continue ${f.sub.title}`, reason: 'You started this and have not finished it — the next concept is waiting.', detail: f.topic.title, topicId: f.topic.id, subTopicId: f.sub.id })
  }

  // 3. Next unlocked node on a started topic.
  for (const p of progress) {
    const f = findSubTopic(p.sub_topic_id)
    if (!f) continue
    const next = f.topic.subtopics.find((s) => !completed.has(s.id) && s.prereqs.every((x) => completed.has(x)))
    if (next && next.id !== inProg?.sub_topic_id) {
      await insert({ kind: 'next_node', title: `Next up: ${next.title}`, reason: `Its prerequisites are done in "${f.topic.title}".`, detail: next.outcome, topicId: f.topic.id, subTopicId: next.id })
      break
    }
  }

  // 4. Goal-anchored opener if the learner has a goal.
  if (goal && completed.size < 3) {
    const g = goal.toLowerCase()
    const match = TOPICS.find((t) => `${t.title} ${t.tagline} ${t.tags.join(' ')} ${t.description}`.toLowerCase().split(/\W+/).some((w) => w.length > 3 && g.includes(w)))
    if (match) {
      const first = match.subtopics.find((s) => !completed.has(s.id) && s.prereqs.length === 0)
      if (first) await insert({ kind: 'goal', title: `${match.title}: ${first.title}`, reason: `Matches the goal on your profile: "${goal.slice(0, 80)}".`, detail: first.outcome, topicId: match.id, subTopicId: first.id })
    }
  }

  // 5. Default: an unstarted topic with an unlocked first node.
  const started = new Set(progress.map((p) => p.topic_id))
  const fresh = TOPICS.find((t) => !started.has(t.id))
  if (fresh) {
    const first = fresh.subtopics.find((s) => s.prereqs.length === 0) ?? fresh.subtopics[0]
    await insert({ kind: 'explore', title: `${fresh.title}: ${first.title}`, reason: `A ${TIERS.quick.label} place to start — "${first.title}" has no prerequisites.`, detail: first.outcome, topicId: fresh.id, subTopicId: first.id })
  }
}

// ---------------------------------------------------------------------------
// Session plan assembly — compile manifests for the chosen modality.
// ---------------------------------------------------------------------------

export async function buildSessionAssets(db: D1Database, sessionId: string, sub: SubTopicSeed, topic: { id: string; title: string }, tier: TierId, modality: Modality): Promise<Manifest> {
  const manifest = compileLesson(sub, topic, tier, modality)
  const hash = (await sha256Hex(JSON.stringify({ ...manifest, generatedAt: '', contentHash: '' }))).slice(0, 16)
  manifest.contentHash = hash
  manifest.generatedAt = nowIso()
  const assetId = `${sessionId}:${modality}`
  const existing = await one<{ id: string }>(db, `SELECT id FROM session_assets WHERE id = ?`, assetId)
  if (!existing) {
    await run(
      db,
      `INSERT INTO session_assets (id, session_id, sub_topic_id, modality, status, manifest, content_hash, duration_ms, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      assetId, sessionId, sub.id, modality, 'published', JSON.stringify(manifest), hash, manifest.durationMs, nowIso(),
    )
  }
  return manifest
}

export function tierSeconds(tier: TierId) {
  return TIERS[tier].seconds
}

export const ALL_TIERS = TIER_ORDER
