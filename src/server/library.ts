import { TOPICS } from '../content'
import type { SubTopicSeed, TopicSeed } from '../content/types'
import { all, one, run } from './db'
import { nowIso, parseJson, sha256Hex } from '../lib/util'

export interface TopicRow {
  id: string
  slug: string
  title: string
  description: string
  tagline: string
  category: string
  level: string
  status: string
  risk_class: string
  primary_outcomes: string
  tags: string
  source_refs: string
  curriculum_version: number
  featured_rank: number
}

export interface SubTopicRow {
  id: string
  topic_id: string
  title: string
  description: string
  learning_outcome: string
  prerequisite_ids: string
  difficulty_tier: string
  recommended_modalities: string
  estimated_seconds: number
  is_optional: number
  sort_order: number
  generation_status: string
  content: string
  version: number
}

/** Seed/refresh the approved library. Idempotent: content hashes gate updates. */
export async function seedLibrary(db: D1Database): Promise<void> {
  const now = nowIso()
  for (const t of TOPICS) {
    const existing = await one<TopicRow>(db, `SELECT * FROM topics WHERE id = ?`, t.id)
    if (!existing) {
      await run(
        db,
        `INSERT INTO topics (id, slug, title, description, tagline, category, level, status, risk_class, primary_outcomes, tags, source_refs, taxonomy_version, curriculum_version, owner_type, locked, featured_rank, created_at, published_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        t.id,
        t.id,
        t.title,
        t.description,
        t.tagline,
        t.category,
        t.level,
        'published',
        t.risk,
        JSON.stringify(t.outcomes),
        JSON.stringify(t.tags),
        JSON.stringify(
          [...new Set(t.subtopics.flatMap((s) => s.sources.map((x) => x.label)))].map((label) => ({ source_id: label, label })),
        ),
        1,
        1,
        'system',
        0,
        t.featured ?? 99,
        now,
        now,
        now,
      )
    }
    for (let i = 0; i < t.subtopics.length; i++) {
      const s = t.subtopics[i]
      const contentJson = JSON.stringify(stripSeed(s))
      const hash = (await sha256Hex(contentJson)).slice(0, 16)
      const row = await one<{ id: string; content: string }>(db, `SELECT id, content FROM sub_topics WHERE id = ?`, s.id)
      const estimated = 180 + s.concepts.length * 120
      if (!row) {
        await run(
          db,
          `INSERT INTO sub_topics (id, topic_id, title, description, learning_outcome, prerequisite_ids, difficulty_tier, recommended_modalities, estimated_seconds, is_optional, sort_order, curriculum_version, generation_status, content, version, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          s.id,
          t.id,
          s.title,
          s.description,
          s.outcome,
          JSON.stringify(s.prereqs),
          s.difficulty,
          JSON.stringify(['audio', 'video', 'picture']),
          estimated,
          0,
          i,
          1,
          'approved',
          contentJson,
          1,
          now,
          now,
        )
      } else {
        const storedHash = (await sha256Hex(row.content)).slice(0, 16)
        if (storedHash !== hash) {
          await run(db, `UPDATE sub_topics SET title=?, description=?, learning_outcome=?, prerequisite_ids=?, difficulty_tier=?, estimated_seconds=?, content=?, version=version+1, updated_at=? WHERE id=?`, s.title, s.description, s.outcome, JSON.stringify(s.prereqs), s.difficulty, estimated, contentJson, now, s.id)
        }
      }
    }
  }
}

function stripSeed(s: SubTopicSeed): SubTopicSeed {
  return { ...s }
}

export function hydrateSub(row: SubTopicRow): SubTopicSeed {
  const parsed = parseJson<SubTopicSeed | null>(row.content, null)
  if (parsed && parsed.concepts) return parsed
  // Defensive fallback — never expected for seeded content.
  return {
    id: row.id,
    title: row.title,
    outcome: row.learning_outcome,
    description: row.description,
    difficulty: 'beginner',
    prereqs: parseJson<string[]>(row.prerequisite_ids, []),
    hook: { title: row.title, key: row.description, script: row.description, diagram: { kind: 'callout', glyph: '·', points: [] } },
    concepts: [],
    example: { title: '', key: '', script: '', diagram: { kind: 'callout', glyph: '·', points: [] } },
    questions: [],
    sources: [],
  }
}

export interface NodeStatus {
  completed: boolean
  locked: boolean
  lockReason: string | null
  inProgress: boolean
  bestScore: number | null
  attempts: number
}

export async function getProgressMap(db: D1Database, userId: string | null, topicId?: string) {
  if (!userId) return new Map<string, any>()
  const rows = topicId
    ? await all(db, `SELECT * FROM sub_topic_progress WHERE user_id = ? AND topic_id = ?`, userId, topicId)
    : await all(db, `SELECT * FROM sub_topic_progress WHERE user_id = ?`, userId)
  return new Map<string, any>(rows.map((r: any) => [r.sub_topic_id, r]))
}

export function computeNodeStatus(row: SubTopicRow, progress: Map<string, any>): NodeStatus {
  const label = JSON.parse(row.content).title as string
  const prereqs = parseJson<string[]>(row.prerequisite_ids, [])
  const missing = prereqs.filter((p) => progress.get(p)?.status !== 'completed')
  const mine = progress.get(row.id)
  void label
  return {
    completed: mine?.status === 'completed',
    locked: missing.length > 0,
    lockReason: missing.length ? `Complete ${missing.length === 1 ? 'the prerequisite' : `${missing.length} prerequisites`} first` : null,
    inProgress: mine?.status === 'in_progress',
    bestScore: mine?.best_score ?? null,
    attempts: mine?.attempts ?? 0,
  }
}

export async function topicSummaries(db: D1Database, userId: string | null) {
  const rows = await all<TopicRow>(db, `SELECT * FROM topics WHERE status = 'published' ORDER BY featured_rank ASC, title ASC`)
  const progress = await getProgressMap(db, userId)
  const subs = await all<SubTopicRow>(db, `SELECT * FROM sub_topics ORDER BY sort_order ASC`)
  return rows.map((t) => {
    const mine = subs.filter((s) => s.topic_id === t.id)
    const done = mine.filter((s) => progress.get(s.id)?.status === 'completed').length
    return {
      id: t.id,
      title: t.title,
      tagline: t.tagline,
      description: t.description,
      category: t.category,
      level: t.level,
      risk: t.risk_class,
      outcomes: parseJson<string[]>(t.primary_outcomes, []),
      tags: parseJson<string[]>(t.tags, []),
      featured: t.featured_rank,
      nodeCount: mine.length,
      estSeconds: mine.reduce((a, s) => a + s.estimated_seconds, 0),
      completedCount: done,
      progressPct: mine.length ? Math.round((done / mine.length) * 100) : 0,
    }
  })
}

export async function topicDetail(db: D1Database, topicId: string, userId: string | null) {
  const t = await one<TopicRow>(db, `SELECT * FROM topics WHERE id = ?`, topicId)
  if (!t) return null
  const subs = await all<SubTopicRow>(db, `SELECT * FROM sub_topics WHERE topic_id = ? ORDER BY sort_order ASC`, topicId)
  const progress = await getProgressMap(db, userId, topicId)
  const saved = userId
    ? await one(db, `SELECT id FROM saved_topics WHERE user_id = ? AND topic_id = ?`, userId, topicId)
    : null
  return {
    id: t.id,
    title: t.title,
    tagline: t.tagline,
    description: t.description,
    category: t.category,
    level: t.level,
    risk: t.risk_class,
    status: t.status,
    locked: !!t.locked,
    outcomes: parseJson<string[]>(t.primary_outcomes, []),
    tags: parseJson<string[]>(t.tags, []),
    sources: parseJson<any[]>(t.source_refs, []),
    curriculumVersion: t.curriculum_version,
    disclaimer: (TOPICS.find((x) => x.id === t.id)?.disclaimer) ?? null,
    saved: !!saved,
    nodes: subs.map((s) => {
      const status = computeNodeStatus(s, progress)
      const seed = hydrateSub(s)
      return {
        id: s.id,
        title: s.title,
        description: s.description,
        outcome: s.learning_outcome,
        difficulty: s.difficulty_tier,
        prereqIds: parseJson<string[]>(s.prerequisite_ids, []),
        prereqTitles: parseJson<string[]>(s.prerequisite_ids, []).map((p) => subs.find((x) => x.id === p)?.title ?? p),
        estSeconds: s.estimated_seconds,
        modalities: parseJson<string[]>(s.recommended_modalities, []),
        conceptCount: seed.concepts.length,
        sourceCount: seed.sources.length,
        quality: s.generation_status,
        ...status,
      }
    }),
  }
}

/** Interprets a natural-language prompt without a model call: extracts intent + scope estimate. */
export function interpretPrompt(prompt: string, availableSeconds?: number) {
  const clean = prompt.trim().replace(/\s+/g, ' ')
  const lower = clean.toLowerCase()
  const hits: { topic: TopicSeed; score: number; matched: string[] }[] = []
  const stop = new Set(['learn', 'learning', 'about', 'the', 'a', 'an', 'how', 'to', 'what', 'is', 'are', 'in', 'of', 'and', 'for', 'with', 'my', 'i', 'want', 'understand', 'study', 'teach', 'me', 'can', 'you'])
  const terms = lower.split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !stop.has(w))
  for (const topic of TOPICS) {
    const hay = `${topic.title} ${topic.tagline} ${topic.description} ${topic.tags.join(' ')} ${topic.category} ${topic.subtopics.map((s) => `${s.title} ${s.outcome}`).join(' ')}`.toLowerCase()
    const matched = terms.filter((t) => hay.includes(t))
    const score = matched.reduce((a, m) => a + (topic.title.toLowerCase().includes(m) ? 3 : 1), 0)
    if (score > 0) hits.push({ topic, score, matched })
  }
  hits.sort((a, b) => b.score - a.score)
  const best = hits[0]

  if (!best) {
    return {
      recognized: false,
      intent: { topic: clean.slice(0, 120), outcome: null, level: null, availableSeconds: availableSeconds ?? null },
      clarifyingQuestion: null,
      scopeEstimate: null,
      suggestions: TOPICS.map((t) => ({ id: t.id, title: t.title })),
      message: `I don't have an approved lesson on "${clean.slice(0, 80)}" yet. The library is curated so every lesson can be traced to reviewed sources — try one of the approved topics below, or search for a related idea.`,
    }
  }

  const matchedSubs = best.topic.subtopics.filter((s) => best.matched.some((m) => `${s.title} ${s.outcome} ${s.description}`.toLowerCase().includes(m)))
  const firstSub = matchedSubs[0] ?? best.topic.subtopics[0]
  const budget = availableSeconds ?? 300
  const fits = budget >= 600
  return {
    recognized: true,
    intent: {
      topicId: best.topic.id,
      topicTitle: best.topic.title,
      outcome: firstSub.outcome,
      availableSeconds: availableSeconds ?? null,
      matchedSubTopicId: firstSub.id,
      matchedSubTopicTitle: firstSub.title,
      confidence: Math.min(0.95, 0.55 + best.score * 0.08),
    },
    clarifyingQuestion: null,
    scopeEstimate: {
      topicOutcomeCount: best.topic.outcomes.length,
      subTopicCount: best.topic.subtopics.length,
      totalMinutes: Math.round(best.topic.subtopics.reduce((a, s) => a + 180 + s.concepts.length * 120, 0) / 60),
      fitsInBudget: fits,
      note: fits
        ? `Your ${Math.round(budget / 60)}-minute budget covers a full sub-topic of "${best.topic.title}".`
        : `"${best.topic.title}" is a multi-session topic. A ${Math.round(budget / 60)}-minute session teaches one atomic sub-topic — "${firstSub.title}" — as a first step, not the whole subject.`,
      suggestedTier: budget <= 120 ? 'nano' : budget <= 300 ? 'quick' : budget <= 600 ? 'standard' : budget <= 900 ? 'deep' : 'mastery',
    },
    suggestions: [],
  }
}
