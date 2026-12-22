// Deterministic course-authoring engine ("AI assistant").
// Runs entirely inside the Worker: no external model calls, no credentials.
// Every output is a plain function of (source text | title, format, duration,
// instructions) so a reviewer can regenerate the same lesson and see the same
// result, and every transformation is auditable.
//
// Pipeline
//   source text  → sections → lesson buckets → lesson seed (SubTopicSeed)
//   lesson seed  → assessment questions + modality asset descriptor
// The seed shape is the SAME record the learner player compiles, so an approved
// authored course is delivered through the existing learning pipeline.

import { TIERS, type Modality, type TierId } from '../lib/tiers'
import { compileLesson } from '../lib/compiler'
import type { Diagram, QuestionSeed, SegmentSeed, SubTopicSeed } from '../content/types'

export type AuthorModality = 'IMAGE' | 'AUDIO' | 'VIDEO'
export type CourseDurationMinutes = 2 | 5 | 10 | 15 | 20

export const DURATION_OPTIONS: { minutes: CourseDurationMinutes; tier: TierId; label: string; blurb: string }[] = [
  { minutes: 2, tier: 'nano', label: '2 minutes', blurb: 'One idea and one recall check.' },
  { minutes: 5, tier: 'quick', label: '5 minutes', blurb: 'A short read or listen — one concept cluster.' },
  { minutes: 10, tier: 'standard', label: '10 minutes', blurb: 'A full lesson with worked examples.' },
  { minutes: 15, tier: 'deep', label: '15 minutes', blurb: 'Deeper explanation and a longer recall.' },
  { minutes: 20, tier: 'mastery', label: '20 minutes', blurb: 'A full study block with recovery break.' },
]

export const FORMAT_OPTIONS: { id: AuthorModality; playerModality: Modality; label: string; example: string }[] = [
  { id: 'IMAGE', playerModality: 'picture', label: 'Images', example: '5 min read · illustrated cards' },
  { id: 'AUDIO', playerModality: 'audio', label: 'Audio', example: '10 min audio · narrated + transcript' },
  { id: 'VIDEO', playerModality: 'video', label: 'Video', example: '15 min video · captioned scenes' },
]

export const formatToPlayerModality = (m: AuthorModality): Modality => (m === 'IMAGE' ? 'picture' : m === 'AUDIO' ? 'audio' : 'video')
export const playerModalityToFormat = (m: Modality): AuthorModality => (m === 'picture' ? 'IMAGE' : m === 'audio' ? 'AUDIO' : 'VIDEO')
export const durationToTier = (minutes: number): TierId => {
  const found = DURATION_OPTIONS.find((d) => d.minutes === minutes)
  return found ? found.tier : 'quick'
}
export const isDuration = (v: unknown): v is CourseDurationMinutes => DURATION_OPTIONS.some((d) => d.minutes === v)
export const isFormat = (v: unknown): v is AuthorModality => FORMAT_OPTIONS.some((f) => f.id === v)

// ---------------------------------------------------------------------------
// Text utilities
// ---------------------------------------------------------------------------

const STOP = new Set(
  'the a an is are was were be been being of to in on for and or nor but if then than that this these those it its as at by from with about into over after before between out up down off again further once here there when where why how all any both each few more most other some such no not only own same so too very can will just should now you your yours we our ours they their them he she his her i me my mine do does did done have has had having what which who whom whose'.split(' '),
)

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim()
const words = (s: string) => tidy(s).split(' ').filter(Boolean)
const clip = (s: string, n: number) => {
  const t = tidy(s)
  if (t.length <= n) return t
  const cut = t.slice(0, n - 1)
  const sp = cut.lastIndexOf(' ')
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:.\-–—]+$/, '') + '…'
}
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const sentenceCase = (s: string) => cap(tidy(s).replace(/^[-–—•*\d.)\s]+/, '').replace(/\.+$/, ''))

export function splitSentences(text: string): string[] {
  const out: string[] = []
  for (const raw of tidy(text).split(/(?<=[.!?])\s+(?=[A-Z0-9"'“])/)) {
    const s = tidy(raw)
    if (s.length >= 30 && words(s).length >= 5) out.push(s)
  }
  return out
}

const HEADING_RE = /^(?:#{1,4}\s*|(?:chapter|section|part|module|unit)\s+[0-9ivx]+\b[.:)]?\s*|[0-9]+(?:\.[0-9]+)*[.)]?\s+|[IVX]+[.)]\s+)?/
function looksLikeHeading(line: string): boolean {
  if (line.length < 3 || line.length > 80) return false
  if (/[.!?;:,]$/.test(line)) return false
  const w = words(line)
  if (w.length < 1 || w.length > 11) return false
  return /^[A-Z0-9]/.test(line)
}

export interface SourceSection {
  heading: string
  body: string
}

/** Splits extracted text into heading-led sections. Falls back to paragraphs. */
export function toSections(text: string, fallbackTitle: string): SourceSection[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((l) => tidy(l)).filter(Boolean)
  const out: SourceSection[] = []
  let cur: SourceSection | null = null
  for (const line of lines) {
    if (looksLikeHeading(line)) {
      if (cur && words(cur.body).length >= 12) out.push(cur)
      cur = { heading: sentenceCase(line.replace(HEADING_RE, '')), body: '' }
    } else {
      if (!cur) cur = { heading: fallbackTitle, body: '' }
      cur.body = cur.body ? `${cur.body} ${line}` : line
    }
  }
  if (cur && words(cur.body).length >= 12) out.push(cur)
  if (out.length === 0) {
    const sents = splitSentences(text)
    if (sents.length) out.push({ heading: fallbackTitle, body: sents.join(' ') })
  }
  return out
}

/** Locally salient terms (length ≥ 4, not stopwords), scored by frequency × length. */
export function keyTerms(text: string, limit = 8): string[] {
  const freq = new Map<string, number>()
  for (const raw of text.toLowerCase().split(/[^a-z0-9'-]+/)) {
    const w = raw.replace(/^[-']+|[-']+$/g, '')
    if (w.length < 4 || STOP.has(w)) continue
    freq.set(w, (freq.get(w) ?? 0) + 1 + Math.min(2, w.length / 8))
  }
  return [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([w]) => w)
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

// ---------------------------------------------------------------------------
// Diagrams — every one is derived from terms present in the lesson text.
// ---------------------------------------------------------------------------

function diagramFor(kind: number, heading: string, terms: string[], key: string): Diagram {
  const t = terms.length ? terms : [heading]
  const pick = (i: number) => cap(t[i % t.length])
  switch (kind % 4) {
    case 0:
      return {
        kind: 'stack',
        layers: [
          { label: pick(0), detail: clip(key, 70) },
          { label: pick(1), detail: `Connect ${pick(1).toLowerCase()} back to the main idea.` },
          { label: pick(2), detail: `Watch how ${pick(2).toLowerCase()} changes the outcome.` },
        ],
      }
    case 1:
      return {
        kind: 'flow',
        steps: [
          { label: `Start with ${pick(0).toLowerCase()}`, detail: 'Name the idea in one sentence.' },
          { label: `See how ${pick(1).toLowerCase()} fits`, detail: 'Link it to what you already know.' },
          { label: 'Apply it', detail: clip(key, 64) },
        ],
      }
    case 2:
      return {
        kind: 'compare',
        left: { title: `${pick(0)} in practice`, items: [clip(key, 60), `Used when ${pick(1).toLowerCase()} matters`] },
        right: { title: `${pick(0)} confused with`, items: [`A near-neighbour idea: ${pick(2).toLowerCase()}`, 'Sounds similar, works differently'] },
      }
    default:
      return {
        kind: 'callout',
        glyph: (heading[0] || '·').toUpperCase(),
        points: [
          { label: pick(0), detail: clip(key, 70) },
          { label: pick(1), detail: 'The term to remember from this part.' },
          { label: pick(2), detail: 'Where to look next.' },
        ],
      }
  }
}

// ---------------------------------------------------------------------------
// Title-only scaffold — a study frame the author edits before approving.
// ---------------------------------------------------------------------------

export function titleScaffold(title: string, instructions = ''): string {
  const T = sentenceCase(title)
  const extra = tidy(instructions)
  const parts = [
    `What ${T} is`,
    `${T} is best understood by starting with the question it answers: what problem does it solve, and for whom? In this lesson, define ${T} in one sentence, then test that definition against an example. The definition you can say out loud is the one you actually own. A useful frame has three parts: what ${T} covers, what it deliberately leaves out, and how you would notice it in practice.`,
    `Why ${T} matters`,
    `Ideas are remembered when they connect to something you already care about. Ask where ${T} changes a decision you make: what would you do differently if you understood it well? Write the answer down before you continue. Without a reason to care, detail slides off — with one, the same detail sticks.`,
    `How ${T} works in practice`,
    `Break ${T} into its moving parts. In practice, ${T} usually involves a small number of decisions that repeat: what to include, what to ignore, and how to check the result. Name those decisions explicitly, because naming a step is what makes it repeatable. When you can explain why the parts are ordered that way, you can adapt them to a new situation instead of memorising a list.`,
    `A worked example with ${T}`,
    `Take a concrete situation where ${T} comes up. Describe what you see first, then what you would do next, then how you would know it was working. Compare your answer with the explanation above: any gap between them is the part worth re-reading. This is the loop that turns recognition into recall.`,
    `Common mistakes with ${T}`,
    `The most common error is treating ${T} as a label to memorise rather than a relationship to explain. The second is skipping the example: without one, the definition has nothing to attach to. The third is going too broad. Pick one part of ${T}, get it right, and only then widen the picture.`,
  ]
  if (extra) parts[0] += ` Author brief: ${extra}`
  return parts.join('\n')
}

// ---------------------------------------------------------------------------
// Seed builder
// ---------------------------------------------------------------------------

function makeSeg(sectionTitle: string, sentences: string[], kindIdx: number, allTerms: string[]): SegmentSeed {
  const first = sentences[0] ?? `${sectionTitle} is the idea this part explains.`
  const second = sentences[1] ?? ''
  const key = clip(first, 120)
  const extra = sentences.slice(2, 5)
  const script = tidy([first, second, ...extra, `So the point to keep is this: ${clip(first, 100).replace(/\.$/, '')}.`].filter(Boolean).join(' '))
  return {
    title: clip(sectionTitle, 60),
    key,
    script,
    diagram: diagramFor(kindIdx, sectionTitle, allTerms, key),
  }
}

export function buildSeed(opts: {
  id: string
  title: string
  body: string
  sectionIndex: number
  fallbackTerms: string[]
}): { seed: SubTopicSeed; questions: QuestionSeed[] } {
  const { id, title, body, sectionIndex, fallbackTerms } = opts
  const sents = splitSentences(body)
  const terms = [...new Set([...keyTerms(body, 6), ...fallbackTerms])].slice(0, 8)
  const safe = sents.length ? sents : [`${title} is defined by the relationship between its parts.`, `In practice, ${title.toLowerCase()} shows up whenever that relationship decides an outcome.`]
  const hookSents = safe.slice(0, 2)
  const conceptCount = Math.max(2, Math.min(4, Math.ceil(safe.length / 2)))
  const concepts = Array.from({ length: conceptCount }, (_, i) => {
    const chunk = safe.slice(Math.min(safe.length - 1, i * 2), Math.min(safe.length, i * 2 + 2))
    const term = terms[i % Math.max(1, terms.length)] || title
    const seg = makeSeg(`${cap(term)}`, chunk, i + sectionIndex, terms)
    return { ...seg, id: `${id}:c${i + 1}` }
  })
  const exampleSents = safe.slice(-2)
  const example: SegmentSeed = {
    title: 'Putting it to work',
    key: clip(exampleSents[0] ?? `Apply ${title.toLowerCase()} to one real situation.`, 110),
    script: tidy(
      `Here is the same idea in a real situation. ${exampleSents.join(' ')} Notice which part did the work — that is the part to remember when you meet a new case.`.replace(/\s+/g, ' '),
    ),
    diagram: {
      kind: 'callout',
      glyph: '→',
      points: [
        { label: 'Situation', detail: clip(exampleSents[0] ?? title, 80) },
        { label: 'What to notice', detail: clip((terms[0] || title) + ' decides the outcome here.', 80) },
        { label: 'Try it yourself', detail: 'Describe a case from your own week.' },
      ],
    },
  }
  const outcome = `Explain ${title} and why it matters.`
  const seed: SubTopicSeed = {
    id,
    title,
    outcome,
    description: clip(safe[0] ?? title, 220),
    difficulty: sectionIndex === 0 ? 'beginner' : 'developing',
    prereqs: [],
    hook: { title: clip(title, 60), key: clip(hookSents[0] ?? title, 110), script: tidy(hookSents.join(' ')), diagram: diagramFor(3, title, terms, clip(hookSents[0] ?? title, 90)) },
    concepts,
    example,
    questions: [],
    sources: [],
  }
  const questions = buildQuestions(id, seed, terms, sectionIndex)
  seed.questions = questions
  return { seed, questions }
}

function buildQuestions(lessonId: string, seed: SubTopicSeed, terms: string[], seedIdx: number): QuestionSeed[] {
  const out: QuestionSeed[] = []
  const pool = terms.filter((t) => t.length >= 4)
  const sentences = splitSentences(`${seed.hook.script} ${seed.concepts.map((c) => c.script).join(' ')} ${seed.example.script}`)
  const distractors = [...new Set([...pool, ...fallbackDistractors])].filter(Boolean)

  // 1) Cloze: pull a real sentence from the lesson, blank a key term, offer alternatives.
  let made = 0
  for (let i = 0; i < sentences.length && made < 2; i++) {
    const s = sentences[i + seedIdx] ?? sentences[i]
    if (!s) continue
    const target = (s.toLowerCase().match(/[a-z][a-z'-]{4,}/g) || []).find((w) => pool.includes(w) && !STOP.has(w))
    if (!target) continue
    const masked = s.replace(new RegExp(`\\b${target}\\b`, 'i'), '______')
    const others = distractors.filter((d) => d !== target).slice(0, 6)
    const picks = [target, others[(i + 1) % Math.max(1, others.length)], others[(i + 2) % Math.max(1, others.length)]].filter(Boolean)
    if (new Set(picks).size < 3) continue
    // deterministic rotation so the correct option is not always first
    const rot = (hash(lessonId + i) % 3)
    const options = [...picks.slice(rot), ...picks.slice(0, rot)]
    out.push({
      id: `${lessonId}:q${out.length + 1}`,
      type: 'multiple_choice',
      stem: `Complete the sentence from this lesson: “${clip(masked, 170)}”`,
      options,
      answer: options.indexOf(target),
      explanation: `The lesson says: “${clip(s, 200)}”`,
      hint: 'Think about which term the sentence is defining.',
    })
    made++
  }

  // 2) Recall of the objective — short answer with accepted alternatives.
  const anchor = (seed.concepts[0]?.title || seed.title).replace(/^[A-Z]/, (c) => c.toLowerCase())
  const accept = [...new Set([anchor.toLowerCase(), ...pool.slice(0, 3)])]
  out.push({
    id: `${lessonId}:q${out.length + 1}`,
    type: 'short_answer',
    stem: `In one sentence, what is ${seed.title} about?`,
    answer: anchor,
    accept,
    explanation: `A good answer names ${pool.slice(0, 2).join(' and ') || seed.title} — see “${seed.concepts[0]?.title ?? seed.title}”.`,
    hint: 'Use the key term from the opening.',
  })

  // 3) Definition check (multiple choice) from the hook.
  const definitional = seed.hook.key
  const right = clip(definitional, 90)
  const wrongs = [
    `It is only relevant to specialists and has no everyday use.`,
    `It is a single fixed rule that never depends on context.`,
    `It describes an outcome but never the steps that produce it.`,
  ]
  const dOpts = [right, ...wrongs.slice(0, 2)]
  const drot = hash(lessonId + 'def') % 3
  const dOrder = [...dOpts.slice(drot), ...dOpts.slice(0, drot)]
  out.push({
    id: `${lessonId}:q${out.length + 1}`,
    type: 'multiple_choice',
    stem: `Which statement best matches this lesson's account of ${seed.title}?`,
    options: dOrder,
    answer: dOrder.indexOf(right),
    explanation: `The opening states it directly: “${clip(definitional, 160)}”`,
    hint: 'Look at the key line of the opening segment.',
  })
  return out
}

const fallbackDistractors = ['outcome', 'context', 'pattern', 'evidence', 'process', 'boundary']

// ---------------------------------------------------------------------------
// Course planning — bucket sections into lessons sized to the requested time.
// ---------------------------------------------------------------------------

export interface LessonPlan {
  id: string
  title: string
  description: string
  objectives: string[]
  durationMinutes: CourseDurationMinutes
  seed: SubTopicSeed
  questions: QuestionSeed[]
  sourceRefs: { label: string; note: string }[]
}

export interface ModulePlan {
  title: string
  description: string
  objectives: string[]
  lessons: LessonPlan[]
}

export interface CoursePlan {
  title: string
  description: string
  category: string
  difficultyLevel: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED'
  targetAudience: string
  learningObjectives: string[]
  keywords: string[]
  estimatedTotalDurationMinutes: number
  modules: ModulePlan[]
  sourceSummary: { documents: number; words: number; sections: number }
}

const CATEGORY_HINTS: { name: string; terms: string[] }[] = [
  { name: 'Learning science', terms: ['memory', 'recall', 'learning', 'study', 'retrieval', 'forget', 'practice', 'cognition', 'attention', 'spaced'] },
  { name: 'Money & maths', terms: ['interest', 'money', 'invest', 'budget', 'loan', 'finance', 'rate', 'compound', 'tax', 'cost'] },
  { name: 'Health & body', terms: ['sleep', 'health', 'body', 'exercise', 'brain', 'diet', 'stress', 'heart', 'circadian'] },
  { name: 'Science', terms: ['neural', 'network', 'energy', 'cell', 'physics', 'chemistry', 'data', 'model', 'algorithm', 'quantum', 'machine'] },
  { name: 'Work & craft', terms: ['project', 'team', 'writing', 'design', 'process', 'strategy', 'manage', 'craft', 'meeting'] },
]

export function guessCategory(text: string): string {
  const hay = text.toLowerCase()
  let best = { name: 'Science', score: 0 }
  for (const c of CATEGORY_HINTS) {
    const score = c.terms.reduce((a, t) => a + (hay.includes(t) ? 1 : 0), 0)
    if (score > best.score) best = { name: c.name, score }
  }
  return best.name
}

function bucketSections(sections: SourceSection[], targetLessons: number): SourceSection[][] {
  if (sections.length <= targetLessons) return sections.map((s) => [s])
  const buckets: SourceSection[][] = Array.from({ length: targetLessons }, () => [])
  const total = sections.reduce((a, s) => a + words(s.body).length, 0)
  const per = Math.max(60, Math.ceil(total / targetLessons))
  let bi = 0
  let acc = 0
  for (const s of sections) {
    const w = words(s.body).length
    if (bi < targetLessons - 1 && acc > 0 && acc + w > per * 1.15) {
      bi++
      acc = 0
    }
    buckets[bi].push(s)
    acc += w
  }
  return buckets.filter((b) => b.length > 0)
}

/**
 * Plans a full course from extracted source text (or a title-only brief).
 * Pure and deterministic: the same inputs always produce the same course.
 */
export function planCourse(input: {
  courseId: string
  title: string
  description?: string
  sourceText: string
  sourceLabels?: string[]
  format: AuthorModality
  durationMinutes: CourseDurationMinutes
  instructions?: string
  category?: string | null
  variation?: number
}): CoursePlan {
  const { courseId, format, durationMinutes, instructions } = input
  const title = sentenceCase(input.title || 'Untitled course')
  const raw = tidy(input.sourceText)
  const hasText = words(raw).length >= 40
  const text = hasText ? raw : titleScaffold(title, instructions ?? '')
  const sections = toSections(text, title)
  const tier = durationToTier(durationMinutes)
  const wordsPerMinute = 130
  const targetWordsPerLesson = Math.max(120, Math.round(durationMinutes * wordsPerMinute))
  const totalWords = words(text).length
  const label = input.sourceLabels?.length ? input.sourceLabels : []
  const isImage = format === 'IMAGE'

  // Plans for IMAGE/VIDEO read denser than narrated audio, but the seed is shared.
  const density = isImage ? 0.85 : 1
  const lessonTarget = Math.max(1, Math.min(8, Math.round((totalWords / targetWordsPerLesson) * density) || 1))
  const buckets = bucketSections(sections, Math.max(lessonTarget, Math.min(sections.length, 1)))

  const allTerms = keyTerms(text, 10)
  const lessons: LessonPlan[] = buckets.map((bucket, li) => {
    const head = bucket[0].heading || `${title} — part ${li + 1}`
    const lessonTitle = bucket.length === 1 ? head : `${sentenceCase(head)} & more`
    const body = bucket.map((s) => s.body).join(' ')
    const id = `au_${courseId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}_l${li + 1}`
    const { seed, questions } = buildSeed({ id, title: lessonTitle, body, sectionIndex: li + (input.variation ?? 0), fallbackTerms: allTerms.slice(0, 4) })
    seed.sources = label.length
      ? label.map((l) => ({ label: l, note: 'Author-supplied source document' }))
      : [{ label: title, note: 'Generated from the author brief' }]
    return {
      id,
      title: lessonTitle,
      description: clip(seed.description, 220),
      objectives: [`Explain ${lessonTitle} in your own words`, `Recognise ${lessonTitle} in a new example`],
      durationMinutes,
      seed,
      questions,
      sourceRefs: seed.sources,
    }
  })

  // Group into modules: one module per 3 lessons (a single module for short courses).
  const modules: ModulePlan[] = []
  const perModule = lessonTarget > 4 ? 3 : 3
  for (let i = 0; i < lessons.length; i += perModule) {
    const chunk = lessons.slice(i, i + perModule)
    modules.push({
      title: modules.length === 0 ? `${title}: foundations` : `${title}: deeper ground`,
      description: chunk.map((l) => l.title).join(' · '),
      objectives: chunk.flatMap((l) => l.objectives).slice(0, 4),
      lessons: chunk,
    })
  }

  const formatWord = format === 'IMAGE' ? 'read' : format === 'AUDIO' ? 'audio lesson' : 'video lesson'
  const desc = tidy(input.description ?? '') || tidy(`A ${durationMinutes}-minute ${formatWord} on ${title}, built from ${hasText ? `${sections.length} section${sections.length === 1 ? '' : 's'} of your source` : 'your brief'}.`)
  return {
    title,
    description: desc,
    category: input.category || guessCategory(`${title} ${raw}`),
    difficultyLevel: durationMinutes >= 15 ? 'INTERMEDIATE' : 'BEGINNER',
    targetAudience: 'Curious learners on a short break',
    learningObjectives: lessons.flatMap((l) => l.objectives).slice(0, 6),
    keywords: allTerms.slice(0, 8),
    estimatedTotalDurationMinutes: lessons.length * durationMinutes,
    modules,
    sourceSummary: { documents: label.length, words: totalWords, sections: sections.length },
  }
}

// ---------------------------------------------------------------------------
// Modality asset descriptor — what an IMAGE/AUDIO/VIDEO lesson ships as.
// The learner player renders these; no binary media is fabricated.
// ---------------------------------------------------------------------------

export interface AssetDescriptor {
  assetType: AuthorModality
  altText: string
  transcript: string
  durationSeconds: number
  captionsUrl: string | null
  metadata: Record<string, unknown>
}

export function buildAssetDescriptor(seed: SubTopicSeed, format: AuthorModality, durationMinutes: number): AssetDescriptor {
  const segments = [seed.hook, ...seed.concepts, seed.example]
  const transcript = segments.map((s, i) => `${i + 1}. ${s.title}\n${s.script}`).join('\n\n')
  const captions = format === 'VIDEO'
    ? ['WEBVTT', '', ...segments.flatMap((s, i) => [`${i + 1}`, `00:00:${String((i * durationMinutes * 60) / segments.length % 60).padStart(2, '0')}.000 --> 00:00:${String(((i + 1) * durationMinutes * 60) / segments.length % 60).padStart(2, '0')}.000`, clip(s.script, 200), ''])]
        .join('\n')
    : null
  const altText =
    format === 'IMAGE'
      ? `A ${segments.length}-card visual deck for “${seed.title}”. ${seed.hook.key}`
      : format === 'AUDIO'
      ? `Narrated audio lesson, ${durationMinutes} minutes, on “${seed.title}”. Transcript included.`
      : `Captioned video lesson, ${durationMinutes} minutes, on “${seed.title}”. ${segments.length} scenes.`
  return {
    assetType: format,
    altText,
    transcript,
    durationSeconds: durationMinutes * 60,
    captionsUrl: format === 'VIDEO' ? `/v1/author/assets/captions` : null,
    metadata: {
      format,
      voice: format === 'AUDIO' ? 'tessel-neutral' : null,
      segments: segments.length,
      captions,
      renderer: 'tessel-compiler',
      compiled_tier: durationToTier(durationMinutes),
      manifest_ready: true,
    },
  }
}

/** Compiles a stored lesson into the exact manifest the learner player consumes. */
export function compileAuthoredLesson(seed: SubTopicSeed, topic: { id: string; title: string }, format: AuthorModality, durationMinutes: number) {
  return compileLesson(seed, topic, durationToTier(durationMinutes), formatToPlayerModality(format))
}
