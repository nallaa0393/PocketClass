// Lesson compiler: turns an approved sub-topic record into a modality manifest.
// Deterministic, offline, no model call at delivery time — a manifest is only
// produced from a reviewed content record (PRD App. C rule 1).

import type { Diagram, SegmentSeed, SubTopicSeed, QuestionSeed } from '../content/types'
import { TIERS, type Modality, type TierId } from './tiers'

export interface WordCue {
  w: string
  /** millisecond offset from asset start */
  t: number
}

export interface CompiledSegment {
  id: string
  kind: 'hook' | 'concept' | 'example'
  conceptId: string | null
  title: string
  key: string
  script: string
  diagram: Diagram
  startMs: number
  endMs: number
  words: WordCue[]
  /** Index into the picture card deck for this segment. */
  cardIndex: number
}

export interface CompiledCard {
  id: string
  conceptId: string | null
  heading: string
  caption: string
  diagram: Diagram
  /** Screen-reader description of the diagram's relationships. */
  altText: string
  longDescription: string
  steps: string[]
}

export interface CompiledQuestion {
  id: string
  type: 'multiple_choice' | 'short_answer'
  stem: string
  options?: string[]
  answer: number | string
  accept?: string[]
  explanation: string
  hint?: string
  version: number
}

export interface Manifest {
  version: number
  modality: Modality
  tier: TierId
  topicId: string
  subTopicId: string
  title: string
  topicTitle: string
  outcome: string
  scope: 'full' | 'partial'
  coveredConceptIds: string[]
  durationMs: number
  hookMs: number
  coreMs: number
  exampleMs: number
  recallMs: number
  segments: CompiledSegment[]
  cards: CompiledCard[]
  transcript: { speaker: string; text: string; startMs: number; endMs: number }[]
  chapters: { id: string; label: string; startMs: number; kind: string }[]
  captionsVtt: string | null
  altText: string
  longDescription: string
  sources: { label: string; note: string }[]
  authoredBy: string
  generatedAt: string
  contentHash: string
}

export const ASSET_ACTOR = 'tessel-authoring-pipeline'
export const ASSET_MODEL = 'rules-compiler-v1'
export const ASSET_PROMPT_VERSION = 'lesson-compiler/1.0.0'

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean)

function weightOf(text: string): number {
  // Longer words take longer to say; +2 accounts for the pause after each word.
  return words(text).reduce((a, w) => a + w.length + 2, 0)
}

function distribute(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  const out = weights.map((w) => Math.floor((total * w) / sum))
  let rest = total - out.reduce((a, b) => a + b, 0)
  let i = 0
  while (rest > 0) {
    out[i % out.length] += 1
    rest--
    i++
  }
  return out
}

function cueWords(script: string, startMs: number, durationMs: number): WordCue[] {
  const ws = words(script)
  const weights = ws.map((w) => w.length + 2)
  const parts = distribute(Math.max(ws.length, durationMs), weights)
  let t = startMs
  return ws.map((w, i) => {
    const cue = { w, t }
    t += Math.max(40, parts[i])
    return cue
  })
}

function vttTime(ms: number): string {
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const f = Math.floor(ms % 1000)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(f).padStart(3, '0')}`
}

/** Linear text equivalent of a diagram — required for every picture asset (PRD §4.4). */
export function diagramToText(d: Diagram): { alt: string; long: string; steps: string[] } {
  switch (d.kind) {
    case 'compare': {
      const l = d.left.items.join('; ')
      const r = d.right.items.join('; ')
      return {
        alt: `Comparison of ${d.left.title} and ${d.right.title}.`,
        long: `${d.left.title}: ${l}. In contrast, ${d.right.title}: ${r}.`,
        steps: [`${d.left.title}: ${l}`, `${d.right.title}: ${r}`],
      }
    }
    case 'flow': {
      const chain = d.steps.map((s) => `${s.label} (${s.detail})`).join(' → ')
      return {
        alt: `A ${d.steps.length}-step sequence: ${d.steps.map((s) => s.label).join(', then ')}.`,
        long: `Sequence in order: ${chain}. Each step follows the previous one.`,
        steps: d.steps.map((s) => `${s.label} — ${s.detail}`),
      }
    }
    case 'stack': {
      const chain = d.layers.map((s) => `${s.label} (${s.detail})`).join('; ')
      return {
        alt: `A ${d.layers.length}-level stack ordered from top to bottom: ${d.layers.map((s) => s.label).join(', ')}.`,
        long: `From top to bottom: ${chain}.`,
        steps: d.layers.map((s) => `${s.label} — ${s.detail}`),
      }
    }
    case 'callout': {
      const chain = d.points.map((s) => `${s.label} (${s.detail})`).join('; ')
      return {
        alt: `A callout listing ${d.points.length} points: ${d.points.map((s) => s.label).join(', ')}.`,
        long: `Points: ${chain}.`,
        steps: d.points.map((s) => `${s.label} — ${s.detail}`),
      }
    }
  }
}

/** Which concepts fit a given tier (PRD §3.1: nano carries one concept cluster). */
function conceptsForTier(sub: SubTopicSeed, tier: TierId): SegmentSeed[] {
  const limit = tier === 'nano' ? 1 : tier === 'quick' ? 2 : sub.concepts.length
  return sub.concepts.slice(0, Math.max(1, limit))
}

/** Deterministic questions for a tier. Returns 1-3 items scaled to the tier (PRD §3.1). */
export function pickQuestions(sub: SubTopicSeed, tier: TierId, seed = 0): CompiledQuestion[] {
  const blueprint = TIERS[tier]
  const n = Math.min(blueprint.questions, sub.questions.length)
  if (n >= sub.questions.length) return sub.questions.map(toCompiledQuestion)
  // Rotate deterministically so a retry sees a different mix when the bank allows it.
  const start = seed % sub.questions.length
  const out: CompiledQuestion[] = []
  for (let i = 0; i < n; i++) out.push(toCompiledQuestion(sub.questions[(start + i) % sub.questions.length]))
  return out
}

function toCompiledQuestion(q: QuestionSeed): CompiledQuestion {
  return {
    id: q.id,
    type: q.type,
    stem: q.stem,
    options: q.options,
    answer: q.answer,
    accept: q.accept,
    explanation: q.explanation,
    hint: q.hint,
    version: 1,
  }
}

export function compileLesson(
  sub: SubTopicSeed,
  topic: { id: string; title: string },
  tier: TierId,
  modality: Modality,
): Manifest {
  const bp = TIERS[tier]
  const chosen = conceptsForTier(sub, tier)
  const scope: 'full' | 'partial' = chosen.length < sub.concepts.length ? 'partial' : 'full'

  // Budget allocation: hook and example keep their blueprint share when the tier
  // has fewer concepts than the blueprint expects the remaining time to flow into core.
  const hookMs = Math.round(bp.hook * 1000)
  const coreMs = Math.round(bp.core * 1000)
  const exampleMs = Math.round(bp.example * 1000)

  const coreWeights = chosen.map((c) => weightOf(c.script))
  const coreParts = distribute(coreMs, coreWeights)

  let cursor = 0
  const segments: CompiledSegment[] = []
  const cards: CompiledCard[] = []

  const pushSeg = (kind: CompiledSegment['kind'], conceptId: string | null, seed: SegmentSeed, durationMs: number) => {
    const startMs = cursor
    const endMs = cursor + durationMs
    cursor = endMs
    const text = diagramToText(seed.diagram)
    const seg: CompiledSegment = {
      id: `${sub.id}:${kind}:${conceptId ?? 'x'}`,
      kind,
      conceptId,
      title: seed.title,
      key: seed.key,
      script: seed.script,
      diagram: seed.diagram,
      startMs,
      endMs,
      words: cueWords(seed.script, startMs, durationMs),
      cardIndex: cards.length,
    }
    segments.push(seg)
    cards.push({
      id: `card-${cards.length + 1}`,
      conceptId,
      heading: seed.title,
      caption: seed.key,
      diagram: seed.diagram,
      altText: text.alt,
      longDescription: text.long,
      steps: text.steps,
    })
  }

  pushSeg('hook', null, sub.hook, hookMs)
  chosen.forEach((c, i) => pushSeg('concept', c.id, c, coreParts[i]))
  pushSeg('example', null, sub.example, exampleMs)

  const durationMs = Math.round(bp.seconds * 1000)

  const transcript = segments.map((s) => ({
    speaker: s.kind === 'hook' ? 'Narrator' : s.kind === 'example' ? 'Narrator' : 'Narrator',
    text: s.script,
    startMs: s.startMs,
    endMs: s.endMs,
  }))

  const chapters = segments.map((s, i) => ({
    id: s.id,
    label: s.title,
    startMs: s.startMs,
    kind: s.kind,
  }))

  let captionsVtt: string | null = null
  if (modality === 'video') {
    const lines = ['WEBVTT', '']
    segments.forEach((s, idx) => {
      // Split long scripts into ~12-word caption cues so lines stay readable.
      const ws = s.words
      const chunk = 12
      for (let i = 0; i < ws.length; i += chunk) {
        const part = ws.slice(i, i + chunk)
        const start = part[0].t
        const last = part[part.length - 1]
        const end = Math.min(s.endMs, last.t + 700)
        lines.push(String(idx * 100 + Math.floor(i / chunk) + 1))
        lines.push(`${vttTime(start)} --> ${vttTime(Math.max(end, start + 400))}`)
        lines.push(part.map((p) => p.w).join(' '))
        lines.push('')
      }
    })
    captionsVtt = lines.join('\n')
  }

  const titleText = scope === 'partial' ? `${sub.title} — ${chosen[0].title}` : sub.title
  const outcomeText = scope === 'partial' && tier === 'nano' ? chosen[0].key : sub.outcome
  const altText = `Lesson "${titleText}" in ${modality} form, covering ${segments.length} segments.`
  const longDescription = segments.map((s, i) => `${i + 1}. ${s.title}: ${s.key}`).join(' ')

  const manifest: Manifest = {
    version: 1,
    modality,
    tier,
    topicId: topic.id,
    subTopicId: sub.id,
    title: titleText,
    topicTitle: topic.title,
    outcome: outcomeText,
    scope,
    coveredConceptIds: chosen.map((c) => c.id),
    durationMs,
    hookMs,
    coreMs,
    exampleMs,
    recallMs: Math.round(bp.recall * 1000),
    segments,
    cards,
    transcript,
    chapters,
    captionsVtt,
    altText,
    longDescription,
    sources: sub.sources,
    authoredBy: 'Tessel Editorial',
    generatedAt: '',
    contentHash: '',
  }
  return manifest
}

/** Stable content hash for an asset manifest, used for cache-busting and moderation pinning. */
export async function hashManifest(manifest: Manifest): Promise<string> {
  const clone = { ...manifest, generatedAt: '', contentHash: '' }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(clone)))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16)
}

export const tierLabel = (t: TierId) => TIERS[t].label
