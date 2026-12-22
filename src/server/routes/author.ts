// Author console API — /v1/author/*
// Authors own their courses end-to-end: create → sources → generate →
// review → approve → publish. Every mutation is ownership-checked and audited.
// Courses only become learner-visible after an explicit approval of an
// immutable version and an explicit publish.

import { Hono } from 'hono'
import type { AppEnv } from '../auth'
import { loadAuthorProfile, requireActiveAuthor, requireAuthor } from '../auth'
import { all, audit, one, run } from '../db'
import { clean, cleanMultiline, clampInt, ok, problem, readJson, slugify } from '../http'
import { nowIso, parseJson, sha256Hex, uuid } from '../../lib/util'
import { extractPdfText } from '../../lib/pdftext'
import { compileLesson } from '../../lib/compiler'
import { registerTopic, unregisterTopic } from '../../content'
import type { SubTopicSeed, TopicSeed } from '../../content/types'
import { TIERS } from '../../lib/tiers'
import {
  DURATION_OPTIONS,
  FORMAT_OPTIONS,
  buildAssetDescriptor,
  buildSeed,
  durationToTier,
  formatToPlayerModality,
  isDuration,
  isFormat,
  planCourse,
  type AuthorModality,
  type CourseDurationMinutes,
} from '../authoring'

export const authorRoutes = new Hono<AppEnv>()

authorRoutes.use('*', requireAuthor)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const ACTIVE_MUTATION = requireActiveAuthor

async function actorOf(c: any) {
  return c.get('user')
}

async function loadOwnedCourse(c: any, id: string) {
  const user = c.get('user')
  const row = await one<any>(c.env.DB, `SELECT * FROM courses WHERE id = ?`, id)
  if (!row) return { row: null, forbidden: false }
  if (row.author_id !== user.id && user.role !== 'super_admin') return { row: null, forbidden: true }
  return { row, forbidden: false }
}

function courseDto(r: any) {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    difficulty_level: r.difficulty_level,
    target_audience: r.target_audience,
    learning_objectives: parseJson<string[]>(r.learning_objectives, []),
    keywords: parseJson<string[]>(r.keywords, []),
    primary_modality: r.primary_modality,
    lesson_duration_minutes: r.lesson_duration_minutes,
    estimated_total_duration_minutes: r.estimated_total_duration_minutes,
    source_type: r.source_type,
    additional_instructions: r.additional_instructions,
    voice_style: r.voice_style,
    status: r.status,
    current_draft_version_id: r.current_draft_version_id,
    published_version_id: r.published_version_id,
    published_topic_id: r.published_topic_id,
    created_at: r.created_at,
    updated_at: r.updated_at,
    published_at: r.published_at,
    version: r.version,
  }
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/^data:[^,]*,/, ''))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const MAX_SOURCE_BYTES = 6 * 1024 * 1024

// ---------------------------------------------------------------------------
// Options + profile
// ---------------------------------------------------------------------------
authorRoutes.get('/options', async (c) => {
  return ok(c, {
    formats: FORMAT_OPTIONS,
    durations: DURATION_OPTIONS,
    source_types: [
      { id: 'DOCUMENT', label: 'Upload a document', detail: 'PDF, or an audio/video file with a transcript' },
      { id: 'TITLE_ONLY', label: 'Start from a title', detail: 'The assistant drafts a study frame for you to edit' },
    ],
    max_source_bytes: MAX_SOURCE_BYTES,
  })
})

authorRoutes.get('/me', async (c) => {
  const user = c.get('user')!
  const db = c.env.DB
  const profile = await loadAuthorProfile(db, user.id)
  const stats = await one<any>(
    db,
    `SELECT COUNT(*) AS total,
       SUM(CASE WHEN status IN ('DRAFT','SOURCE_PROCESSING','READY_FOR_GENERATION','GENERATING','GENERATION_FAILED') THEN 1 ELSE 0 END) AS drafts,
       SUM(CASE WHEN status IN ('CONTENT_REVIEW','APPROVED') THEN 1 ELSE 0 END) AS in_review,
       SUM(CASE WHEN status = 'PUBLISHED' THEN 1 ELSE 0 END) AS published
     FROM courses WHERE author_id = ?`,
    user.id,
  )
  return ok(c, {
    author: {
      user_id: user.id,
      email: user.email,
      display_name: profile?.display_name ?? user.display_name,
      bio: profile?.bio ?? null,
      status: profile?.status ?? 'ACTIVE',
      role: user.role,
    },
    stats: {
      total: stats?.total ?? 0,
      drafts: stats?.drafts ?? 0,
      in_review: stats?.in_review ?? 0,
      published: stats?.published ?? 0,
    },
  })
})

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------
authorRoutes.get('/courses', async (c) => {
  const user = c.get('user')!
  const db = c.env.DB
  const status = clean(c.req.query('status'), 30)
  const rows = status
    ? await all<any>(db, `SELECT * FROM courses WHERE author_id = ? AND status = ? ORDER BY updated_at DESC LIMIT 100`, user.id, status)
    : await all<any>(db, `SELECT * FROM courses WHERE author_id = ? ORDER BY updated_at DESC LIMIT 100`, user.id)
  const counts = await all<any>(db, `SELECT status, COUNT(*) AS n FROM courses WHERE author_id = ? GROUP BY status`, user.id)
  return ok(c, { items: rows.map(courseDto), counts: Object.fromEntries(counts.map((r) => [r.status, r.n])) })
})

authorRoutes.post('/courses', ACTIVE_MUTATION, async (c) => {
  const user = c.get('user')!
  const db = c.env.DB
  const body = await readJson(c)
  const title = clean(body.title, 160)
  if (!title) return problem(c, 400, 'VALIDATION_ERROR', 'Give the course a title to start.', { field_errors: { title: 'A title is required.' } })
  const format: AuthorModality = isFormat(body.primary_modality) ? body.primary_modality : 'AUDIO'
  const minutes: CourseDurationMinutes = isDuration(body.lesson_duration_minutes) ? body.lesson_duration_minutes : 5
  const sourceType = body.source_type === 'DOCUMENT' ? 'DOCUMENT' : 'TITLE_ONLY'
  const id = uuid()
  const now = nowIso()
  await run(
    db,
    `INSERT INTO courses (id, author_id, title, description, category, difficulty_level, target_audience, learning_objectives, keywords, primary_modality, lesson_duration_minutes, estimated_total_duration_minutes, source_type, additional_instructions, voice_style, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, user.id, title, cleanMultiline(body.description ?? '', 2000), clean(body.category, 80) || null, 'BEGINNER', clean(body.target_audience, 160) || '',
    '[]', '[]', format, minutes, 0, sourceType, cleanMultiline(body.additional_instructions ?? '', 2000), clean(body.voice_style, 40) || 'tessel-neutral', 'DRAFT', now, now,
  )
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.course.created', resourceType: 'course', resourceId: id, payload: { title, sourceType, format, minutes } })
  const row = await one<any>(db, `SELECT * FROM courses WHERE id = ?`, id)
  return ok(c, { course: courseDto(row) }, 201)
})

authorRoutes.get('/courses/:id', async (c) => {
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only open courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  const sources = await all<any>(db, `SELECT id, file_name, file_type, file_size, mime_type, processing_status, processing_progress, processing_stage, processing_error, LENGTH(extracted_text) AS text_length, LENGTH(transcript) AS transcript_length, created_at, updated_at FROM course_sources WHERE course_id = ? ORDER BY created_at ASC`, row.id)
  const versions = await all<any>(db, `SELECT id, version_number, title, status, quality_report, created_at, approved_at, published_at FROM course_versions WHERE course_id = ? ORDER BY version_number DESC LIMIT 20`, row.id)
  const approvals = await all<any>(db, `SELECT id, course_version_id, approval_status, approved_at, revoked_at FROM course_approvals WHERE course_id = ? ORDER BY approved_at DESC LIMIT 20`, row.id)
  const versionId = row.current_draft_version_id ?? versions[0]?.id ?? null
  let modules: any[] = []
  if (versionId) {
    const mods = await all<any>(db, `SELECT * FROM course_modules WHERE course_version_id = ? ORDER BY sequence_number ASC`, versionId)
    const lessons = await all<any>(db, `SELECT * FROM course_lessons WHERE course_version_id = ? ORDER BY sequence_number ASC`, versionId)
    const assets = await all<any>(db, `SELECT * FROM course_media_assets WHERE lesson_id IN (SELECT id FROM course_lessons WHERE course_version_id = ?)`, versionId)
    modules = mods.map((m) => ({
      ...m,
      learning_objectives: parseJson<string[]>(m.learning_objectives, []),
      lessons: lessons
        .filter((l) => l.module_id === m.id)
        .map((l) => {
          const content = parseJson<any>(l.content, {})
          return {
            id: l.id,
            module_id: l.module_id,
            title: l.title,
            description: l.description,
            sequence_number: l.sequence_number,
            primary_modality: l.primary_modality,
            duration_minutes: l.duration_minutes,
            learning_objectives: parseJson<string[]>(l.learning_objectives, []),
            source_references: parseJson<any[]>(l.source_references, []),
            generation_status: l.generation_status,
            seed: content.seed ?? content ?? null,
            questions: parseJson<any[]>(l.assessment_data, []),
            assets: assets.filter((a) => a.lesson_id === l.id).map((a) => ({ id: a.id, asset_type: a.asset_type, alt_text: a.alt_text, duration_seconds: a.duration_seconds, generation_status: a.generation_status, metadata: parseJson<any>(a.metadata, {}) })),
          }
        }),
    }))
  }
  const job = await one<any>(db, `SELECT * FROM course_generation_jobs WHERE course_id = ? ORDER BY created_at DESC LIMIT 1`, row.id)
  const currentVersion = versions.find((v) => v.id === versionId) ?? null
  return ok(c, {
    course: courseDto(row),
    sources,
    versions: versions.map((v) => ({ ...v, quality_report: parseJson<any>(v.quality_report, {}) })),
    approvals,
    current_version: currentVersion ? { ...currentVersion, quality_report: parseJson<any>(currentVersion.quality_report, {}), generation_configuration: undefined } : null,
    modules,
    job: job ? { ...job, stage_log: parseJson<any[]>(job.stage_log, []) } : null,
  })
})

authorRoutes.patch('/courses/:id', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only edit courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  if (row.status === 'GENERATING') return problem(c, 409, 'VERSION_CONFLICT', 'Wait for the current generation run to finish.')
  const body = await readJson(c)
  if (typeof body.expected_version === 'number' && body.expected_version !== row.version) return problem(c, 409, 'VERSION_CONFLICT', 'This course changed elsewhere. Reload it.', { current_version: row.version })
  const title = body.title !== undefined ? clean(body.title, 160) || row.title : row.title
  const description = body.description !== undefined ? cleanMultiline(body.description, 2000) : row.description
  const category = body.category !== undefined ? clean(body.category, 80) || null : row.category
  const difficulty = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].includes(body.difficulty_level) ? body.difficulty_level : row.difficulty_level
  const audience = body.target_audience !== undefined ? clean(body.target_audience, 160) : row.target_audience
  const objectives = Array.isArray(body.learning_objectives) ? body.learning_objectives.map((o: unknown) => clean(o, 240)).filter(Boolean) : parseJson<string[]>(row.learning_objectives, [])
  const keywords = Array.isArray(body.keywords) ? body.keywords.map((o: unknown) => clean(o, 60)).filter(Boolean) : parseJson<string[]>(row.keywords, [])
  const format: AuthorModality = isFormat(body.primary_modality) ? body.primary_modality : row.primary_modality
  const minutes: CourseDurationMinutes = isDuration(body.lesson_duration_minutes) ? body.lesson_duration_minutes : row.lesson_duration_minutes
  const instructions = body.additional_instructions !== undefined ? cleanMultiline(body.additional_instructions, 2000) : row.additional_instructions
  await run(
    db,
    `UPDATE courses SET title = ?, description = ?, category = ?, difficulty_level = ?, target_audience = ?, learning_objectives = ?, keywords = ?, primary_modality = ?, lesson_duration_minutes = ?, additional_instructions = ?, version = version + 1, updated_at = ? WHERE id = ?`,
    title, description, category, difficulty, audience, JSON.stringify(objectives), JSON.stringify(keywords), format, minutes, instructions, nowIso(), row.id,
  )
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.course.updated', resourceType: 'course', resourceId: row.id, payload: { title, format, minutes } })
  const fresh = await one<any>(db, `SELECT * FROM courses WHERE id = ?`, row.id)
  return ok(c, { course: courseDto(fresh) })
})

authorRoutes.delete('/courses/:id', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only delete courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  if (row.status === 'PUBLISHED') return problem(c, 409, 'VERSION_CONFLICT', 'Unpublish the course before deleting it — learners are using it.')
  await run(db, `DELETE FROM courses WHERE id = ?`, row.id)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.course.deleted', resourceType: 'course', resourceId: row.id, payload: { title: row.title } })
  return ok(c, { deleted: true })
})

// ---------------------------------------------------------------------------
// Sources — PDF text extraction, audio/video transcript intake
// ---------------------------------------------------------------------------
authorRoutes.post('/courses/:id/sources', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only add sources to courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  if (row.status === 'PUBLISHED') return problem(c, 409, 'VERSION_CONFLICT', 'Unpublish the course before changing its sources.')
  const body = await readJson(c)
  const fileName = clean(body.file_name, 200) || 'Untitled source'
  const mime = clean(body.mime_type, 80).toLowerCase()
  const declared = clean(body.file_type, 12).toUpperCase()
  const fileType = declared === 'PDF' || mime.includes('pdf') ? 'PDF' : declared === 'AUDIO' || mime.startsWith('audio') ? 'AUDIO' : declared === 'VIDEO' || mime.startsWith('video') ? 'VIDEO' : 'PDF'
  const suppliedText = cleanMultiline(body.transcript ?? body.text ?? '', 400000)
  const base64 = typeof body.data_base64 === 'string' ? body.data_base64 : ''

  const id = uuid()
  const now = nowIso()
  await run(
    db,
    `INSERT INTO course_sources (id, course_id, author_id, file_name, file_type, file_url, file_size, mime_type, processing_status, processing_progress, processing_stage, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, row.id, user.id, fileName, fileType, '', Number(body.file_size) || 0, mime || null, 'PROCESSING', 10, 'uploaded', now, now,
  )

  let text = ''
  let error: string | null = null
  let meta: Record<string, unknown> = {}

  if (fileType === 'PDF') {
    if (!base64) {
      error = 'The PDF file content was not received. Try uploading the file again.'
    } else {
      try {
        const bytes = b64ToBytes(base64)
        if (bytes.length > MAX_SOURCE_BYTES) error = `This file is larger than ${Math.round(MAX_SOURCE_BYTES / 1048576)} MB. Split it into smaller parts.`
        else {
          const res = await extractPdfText(bytes)
          if (!res.ok || res.lowYield) error = res.reason === 'no_text_layer' || res.lowYield ? 'No text layer was found in this PDF — it looks like a scan. Upload a text-based PDF, or paste the key passages.' : (res.reason || 'The PDF could not be read.')
          else {
            text = res.text
            meta = { pages: res.pageCount, extraction: 'pdftext/v1' }
          }
        }
      } catch {
        error = 'The PDF could not be parsed. Re-export it as a standard text PDF and try again.'
      }
    }
  } else {
    if (suppliedText.length < 60) {
      error = `This ${fileType === 'AUDIO' ? 'audio' : 'video'} file needs a transcript. Paste the transcript so the assistant can read the content.`
    } else {
      text = suppliedText
      meta = { transcript_source: 'author_supplied', media_type: fileType }
    }
  }

  if (error) {
    await run(db, `UPDATE course_sources SET processing_status = 'FAILED', processing_progress = 100, processing_stage = 'failed', processing_error = ?, updated_at = ? WHERE id = ?`, error, nowIso(), id)
  } else {
    await run(
      db,
      `UPDATE course_sources SET processing_status = 'COMPLETED', processing_progress = 100, processing_stage = 'processed', extracted_text = ?, transcript = ?, source_metadata = ?, updated_at = ? WHERE id = ?`,
      text, fileType === 'PDF' ? null : text, JSON.stringify({ ...meta, words: text.split(/\s+/).filter(Boolean).length }), nowIso(), id,
    )
    await run(db, `UPDATE courses SET status = CASE WHEN status IN ('DRAFT','READY_FOR_GENERATION','GENERATION_FAILED','SOURCE_PROCESSING') THEN 'READY_FOR_GENERATION' ELSE status END, updated_at = ? WHERE id = ?`, nowIso(), row.id)
  }
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: error ? 'author.source.failed' : 'author.source.processed', resourceType: 'course_source', resourceId: id, result: error ? 'failure' : 'success', payload: { fileName, fileType, words: text.split(/\s+/).filter(Boolean).length } })
  const saved = await one<any>(db, `SELECT id, file_name, file_type, file_size, mime_type, processing_status, processing_progress, processing_stage, processing_error, LENGTH(extracted_text) AS text_length, LENGTH(transcript) AS transcript_length, created_at, updated_at FROM course_sources WHERE id = ?`, id)
  return ok(c, { source: saved, text_preview: text.slice(0, 1200) }, error ? 201 : 201)
})

authorRoutes.delete('/sources/:id', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const src = await one<any>(db, `SELECT s.*, c.author_id, c.status AS course_status FROM course_sources s JOIN courses c ON c.id = s.course_id WHERE s.id = ?`, c.req.param('id'))
  if (!src) return problem(c, 404, 'NOT_FOUND', 'Source not found.')
  if (src.author_id !== user.id && user.role !== 'super_admin') return problem(c, 403, 'FORBIDDEN', 'You can only remove sources from your own courses.')
  if (src.course_status === 'PUBLISHED') return problem(c, 409, 'VERSION_CONFLICT', 'Unpublish the course before removing its sources.')
  await run(db, `DELETE FROM course_sources WHERE id = ?`, src.id)
  return ok(c, { deleted: true })
})

// ---------------------------------------------------------------------------
// Generation — the AI assistant's pipeline, run for one immutable version
// ---------------------------------------------------------------------------
authorRoutes.post('/courses/:id/generate', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only generate content for courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  if (row.status === 'GENERATING') return problem(c, 409, 'VERSION_CONFLICT', 'A generation run is already in progress.')
  const body = await readJson(c)
  const format: AuthorModality = isFormat(body.primary_modality) ? body.primary_modality : row.primary_modality
  const minutes: CourseDurationMinutes = isDuration(body.lesson_duration_minutes) ? body.lesson_duration_minutes : row.lesson_duration_minutes
  const instructions = body.additional_instructions !== undefined ? cleanMultiline(body.additional_instructions, 2000) : row.additional_instructions

  const sources = await all<any>(db, `SELECT * FROM course_sources WHERE course_id = ? AND processing_status = 'COMPLETED' ORDER BY created_at ASC`, row.id)
  const sourceText = sources.map((s) => s.extracted_text ?? s.transcript ?? '').filter(Boolean).join('\n\n')
  const hasText = sourceText.split(/\s+/).filter(Boolean).length >= 40
  if (row.source_type === 'DOCUMENT' && !hasText) {
    return problem(c, 422, 'VALIDATION_ERROR', 'There is no readable source text yet. Upload a PDF or attach a transcript first.', { stage: 'source' })
  }

  await run(db, `UPDATE courses SET primary_modality = ?, lesson_duration_minutes = ?, additional_instructions = ?, status = 'GENERATING', updated_at = ? WHERE id = ?`, format, minutes, instructions, nowIso(), row.id)

  const jobId = uuid()
  const now = nowIso()
  await run(
    db,
    `INSERT INTO course_generation_jobs (id, course_id, course_version_id, requested_by, generation_configuration, status, progress_percentage, current_stage, stage_log, started_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    jobId, row.id, '', user.id, JSON.stringify({ format, minutes, instructions, tier: durationToTier(minutes) }), 'PROCESSING', 5, 'reading_source', '[]', now, now, now,
  )
  const stages: { stage: string; at: string; detail: string }[] = []
  const log = (stage: string, detail: string) => stages.push({ stage, at: nowIso(), detail })
  log('reading_source', hasText ? `Read ${sources.length} source${sources.length === 1 ? '' : 's'} (${sourceText.split(/\s+/).filter(Boolean).length} words).` : 'No documents attached — drafting from the title and your brief.')

  try {
    const top = await one<any>(db, `SELECT COALESCE(MAX(version_number), 0) AS v FROM course_versions WHERE course_id = ?`, row.id)
    const versionNumber = (top?.v ?? 0) + 1
    const versionId = uuid()
    const plan = planCourse({
      courseId: row.id,
      title: row.title,
      description: row.description,
      sourceText,
      sourceLabels: sources.map((s) => s.file_name),
      format,
      durationMinutes: minutes,
      instructions,
      category: row.category,
    })
    log('planning_curriculum', `Planned ${plan.modules.length} module${plan.modules.length === 1 ? '' : 's'} and ${plan.modules.reduce((a, m) => a + m.lessons.length, 0)} lesson(s) at ${minutes} minutes each.`)

    const config = {
      format,
      duration_minutes: minutes,
      tier: durationToTier(minutes),
      voice_style: row.voice_style,
      instructions,
      source_count: sources.length,
      source_words: sourceText.split(/\s+/).filter(Boolean).length,
      policy_version: '2026.12',
    }
    await run(
      db,
      `INSERT INTO course_versions (id, course_id, version_number, title, description, curriculum_snapshot, generation_configuration, quality_report, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      versionId, row.id, versionNumber, plan.title, plan.description, '{}', JSON.stringify(config), '{}', 'DRAFT', user.id, nowIso(),
    )

    let lessonCount = 0
    let assetCount = 0
    for (let mi = 0; mi < plan.modules.length; mi++) {
      const mod = plan.modules[mi]
      const moduleId = uuid()
      await run(
        db,
        `INSERT INTO course_modules (id, course_version_id, title, description, sequence_number, estimated_duration_minutes, learning_objectives, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        moduleId, versionId, mod.title, mod.description, mi, mod.lessons.reduce((a, l) => a + l.durationMinutes, 0), JSON.stringify(mod.objectives), nowIso(), nowIso(),
      )
      for (let li = 0; li < mod.lessons.length; li++) {
        const lesson = mod.lessons[li]
        const lessonId = uuid()
        const descriptor = buildAssetDescriptor(lesson.seed, format, minutes)
        await run(
          db,
          `INSERT INTO course_lessons (id, module_id, course_version_id, title, description, content, primary_modality, duration_minutes, learning_objectives, assessment_data, source_references, sequence_number, generation_status, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          lessonId, moduleId, versionId, lesson.title, lesson.description, JSON.stringify({ seed: lesson.seed, sourceText: JSON.stringify({ sections: plan.sourceSummary.sections, lesson: lesson.id }) }),
          format, minutes, JSON.stringify(lesson.objectives), JSON.stringify(lesson.questions), JSON.stringify(lesson.sourceRefs), lessonCount, 'COMPLETED', nowIso(), nowIso(),
        )
        await run(
          db,
          `INSERT INTO course_media_assets (id, lesson_id, asset_type, asset_url, thumbnail_url, transcript, captions_url, alt_text, duration_seconds, generation_status, metadata, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          uuid(), lessonId, format, '', null, descriptor.transcript, descriptor.captionsUrl, descriptor.altText, descriptor.durationSeconds, 'COMPLETED', JSON.stringify(descriptor.metadata), nowIso(), nowIso(),
        )
        lessonCount++
        assetCount++
      }
    }
    log('generating_lessons', `Wrote ${lessonCount} lesson seed(s) in the ${format === 'IMAGE' ? 'picture' : format === 'AUDIO' ? 'audio' : 'video'} format.`)

    // Quality report — deterministic checks a reviewer can act on.
    const lessons = await all<any>(db, `SELECT * FROM course_lessons WHERE course_version_id = ?`, versionId)
    const checks = qualityChecks(lessons, { wordCount: plan.sourceSummary.words, minutes, format, hasText, instructions })
    const passed = checks.filter((x) => x.status === 'pass').length
    const failed = checks.filter((x) => x.status === 'fail').length
    const score = Math.round((passed / Math.max(1, checks.length)) * 100)
    const report = {
      generated_at: nowIso(),
      checks,
      score,
      passed,
      failed,
      summary: failed === 0 ? 'All checks passed. Ready for your review.' : `${failed} check${failed === 1 ? '' : 's'} need attention before publishing.`,
      stats: { lessons: lessonCount, modules: plan.modules.length, assets: assetCount, source_words: plan.sourceSummary.words, sections: plan.sourceSummary.sections },
    }
    await run(db, `UPDATE course_versions SET quality_report = ?, curriculum_snapshot = ?, status = 'IN_REVIEW' WHERE id = ?`, JSON.stringify(report), JSON.stringify({ module_count: plan.modules.length, lesson_count: lessonCount, format, minutes, objectives: plan.learningObjectives }), versionId)
    await run(
      db,
      `UPDATE courses SET current_draft_version_id = ?, estimated_total_duration_minutes = ?, category = COALESCE(category, ?), learning_objectives = ?, keywords = ?, status = 'CONTENT_REVIEW', updated_at = ? WHERE id = ?`,
      versionId, plan.estimatedTotalDurationMinutes, plan.category, JSON.stringify(plan.learningObjectives), JSON.stringify(plan.keywords), nowIso(), row.id,
    )
    log('generating_media', `${assetCount} ${format === 'IMAGE' ? 'image card deck' : format === 'AUDIO' ? 'audio script' : 'video storyboard'} asset(s) described and attached.`)
    log('quality_check', `${score}% — ${failed === 0 ? 'all checks passed' : `${failed} check(s) need attention`}.`)
    log('completed', 'Generation finished. Content is waiting for your review.')

    await run(db, `UPDATE course_generation_jobs SET course_version_id = ?, status = 'COMPLETED', progress_percentage = 100, current_stage = 'completed', stage_log = ?, completed_at = ?, updated_at = ? WHERE id = ?`, versionId, JSON.stringify(stages), nowIso(), nowIso(), jobId)
    await audit(db, { actorType: 'system_agent', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.course.generated', resourceType: 'course_version', resourceId: versionId, payload: { courseId: row.id, versionNumber, lessons: lessonCount, format, minutes, score } })
    return ok(c, { job_id: jobId, course_version_id: versionId, version_number: versionNumber, status: 'CONTENT_REVIEW', quality_report: report, stage_log: stages }, 201)
  } catch (err: any) {
    log('failed', err?.message || 'Generation failed.')
    await run(db, `UPDATE course_generation_jobs SET status = 'FAILED', current_stage = 'failed', stage_log = ?, error_message = ?, completed_at = ?, updated_at = ? WHERE id = ?`, JSON.stringify(stages), String(err?.message || 'Generation failed'), nowIso(), nowIso(), jobId)
    await run(db, `UPDATE courses SET status = 'GENERATION_FAILED', updated_at = ? WHERE id = ?`, nowIso(), row.id)
    await audit(db, { actorType: 'system_agent', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.course.generation_failed', resourceType: 'course', resourceId: row.id, result: 'failure', payload: { message: String(err?.message || '') } })
    return problem(c, 500, 'GENERATION_FAILED', 'The assistant could not finish generating this course. Nothing was lost — try again.', { job_id: jobId, stage_log: stages })
  }
})

function qualityChecks(lessons: any[], ctx: { wordCount: number; minutes: number; format: AuthorModality; hasText: boolean; instructions: string }) {
  const total = lessons.length
  const withSeed = lessons.filter((l) => {
    const c = parseJson<any>(l.content, {})
    return c?.seed?.hook && Array.isArray(c.seed.concepts) && c.seed.concepts.length > 0
  }).length
  const withQuestions = lessons.filter((l) => parseJson<any[]>(l.assessment_data, []).length >= 1).length
  const withAssets = lessons.filter((l) => l.generation_status === 'COMPLETED').length
  const distinctTitles = new Set(lessons.map((l) => l.title)).size
  const hasDupes = lessons.some((l) => l.title.length < 4 || /\bundefined\b|\bnull\b/i.test(l.title))
  return [
    { id: 'source_coverage', label: 'Source coverage', status: ctx.hasText || ctx.instructions ? 'pass' : 'warn', detail: ctx.hasText ? `Planned from ${ctx.wordCount} words of source text.` : 'Planned from the title and brief only — add a source to strengthen the lesson.' },
    { id: 'structure', label: 'Lesson structure', status: total > 0 && withSeed === total ? 'pass' : 'fail', detail: `${withSeed}/${total} lessons have a complete segment plan (opening, concepts, example).` },
    { id: 'recall', label: 'Recall checks', status: total > 0 && withQuestions === total ? 'pass' : 'warn', detail: `${withQuestions}/${total} lessons carry at least one recall question.` },
    { id: 'media', label: `${ctx.format === 'IMAGE' ? 'Image' : ctx.format === 'AUDIO' ? 'Audio' : 'Video'} assets`, status: total > 0 && withAssets === total ? 'pass' : 'warn', detail: `${withAssets}/${total} lessons have their ${ctx.format.toLowerCase()} asset described.` },
    { id: 'uniqueness', label: 'Distinct lesson titles', status: !hasDupes && distinctTitles === total ? 'pass' : 'warn', detail: `${distinctTitles}/${total} unique titles.` },
    { id: 'duration', label: 'Duration fit', status: [2, 5, 10, 15, 20].includes(ctx.minutes) ? 'pass' : 'fail', detail: `Every lesson targets ${ctx.minutes} minutes (${TIERS[durationToTier(ctx.minutes)].label} blueprint).` },
  ] as { id: string; label: string; status: 'pass' | 'warn' | 'fail'; detail: string }[]
}

// ---------------------------------------------------------------------------
// Lesson editing + regeneration (breaks approval until re-approved)
// ---------------------------------------------------------------------------
authorRoutes.patch('/lessons/:id', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const lesson = await one<any>(db, `SELECT l.*, v.course_id, v.status AS version_status, c.author_id, c.status AS course_status FROM course_lessons l JOIN course_versions v ON v.id = l.course_version_id JOIN courses c ON c.id = v.course_id WHERE l.id = ?`, c.req.param('id'))
  if (!lesson) return problem(c, 404, 'NOT_FOUND', 'Lesson not found.')
  if (lesson.author_id !== user.id && user.role !== 'super_admin') return problem(c, 403, 'FORBIDDEN', 'You can only edit lessons in your own courses.')
  if (lesson.course_status === 'PUBLISHED') return problem(c, 409, 'VERSION_CONFLICT', 'Unpublish the course before editing its lessons, so learners never see half-changed content.')
  const body = await readJson(c)
  const content = parseJson<any>(lesson.content, {})
  const seed: SubTopicSeed | undefined = content.seed
  if (body.seed && typeof body.seed === 'object') {
    // Merge author edits into the seed (title, hook, concepts, example, questions).
    const incoming = body.seed
    if (incoming.hook) seed!.hook = { ...seed!.hook, ...incoming.hook }
    if (Array.isArray(incoming.concepts)) seed!.concepts = incoming.concepts
    if (incoming.example) seed!.example = { ...seed!.example, ...incoming.example }
    if (typeof incoming.outcome === 'string') seed!.outcome = clean(incoming.outcome, 300)
  }
  const title = body.title !== undefined ? clean(body.title, 160) || lesson.title : lesson.title
  const description = body.description !== undefined ? cleanMultiline(body.description, 1000) : lesson.description
  const objectives = Array.isArray(body.learning_objectives) ? body.learning_objectives.map((o: unknown) => clean(o, 240)).filter(Boolean) : parseJson<string[]>(lesson.learning_objectives, [])
  const questions = Array.isArray(body.questions) ? body.questions : parseJson<any[]>(lesson.assessment_data, [])
  if (seed) seed.title = title
  await run(db, `UPDATE course_lessons SET title = ?, description = ?, learning_objectives = ?, assessment_data = ?, content = ?, updated_at = ? WHERE id = ?`, title, description, JSON.stringify(objectives), JSON.stringify(questions), JSON.stringify({ ...content, seed }), nowIso(), lesson.id)
  await invalidateApproval(db, lesson.course_id, lesson.course_version_id, user, 'content edited')
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.lesson.updated', resourceType: 'course_lesson', resourceId: lesson.id, payload: { title } })
  return ok(c, { lesson_id: lesson.id, title, saves_require_reapproval: true })
})

authorRoutes.post('/lessons/:id/regenerate', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const lesson = await one<any>(db, `SELECT l.*, v.course_id, c.author_id, c.status AS course_status, c.primary_modality, c.lesson_duration_minutes, c.additional_instructions FROM course_lessons l JOIN course_versions v ON v.id = l.course_version_id JOIN courses c ON c.id = v.course_id WHERE l.id = ?`, c.req.param('id'))
  if (!lesson) return problem(c, 404, 'NOT_FOUND', 'Lesson not found.')
  if (lesson.author_id !== user.id && user.role !== 'super_admin') return problem(c, 403, 'FORBIDDEN', 'You can only regenerate lessons in your own courses.')
  if (lesson.course_status === 'PUBLISHED') return problem(c, 409, 'VERSION_CONFLICT', 'Unpublish the course before regenerating a lesson.')
  const body = await readJson(c)
  const hint = cleanMultiline(body.instructions ?? '', 600)
  const content = parseJson<any>(lesson.content, {})
  const sources = await all<any>(db, `SELECT extracted_text, transcript FROM course_sources WHERE course_id = ? AND processing_status = 'COMPLETED'`, lesson.course_id)
  const sourceText = sources.map((s) => s.extracted_text ?? s.transcript ?? '').join('\n\n').slice(0, 6000)
  const variation = hashNum(lesson.id + nowIso())
  const rebuilt = buildSeed({
    id: (content.seed?.id as string) || `au_${lesson.id.slice(0, 8)}`,
    title: lesson.title,
    body: hint ? `${sourceText ? sourceText + ' ' : ''}${hint}` : sourceText || lesson.description || lesson.title,
    sectionIndex: variation % 4,
    fallbackTerms: [lesson.title.split(' ')[0]].filter(Boolean),
  })
  const format: AuthorModality = isFormat(lesson.primary_modality) ? lesson.primary_modality : 'AUDIO'
  const minutes = Number(lesson.duration_minutes) || 5
  const descriptor = buildAssetDescriptor(rebuilt.seed, format, minutes)
  await run(db, `UPDATE course_lessons SET content = ?, assessment_data = ?, generation_status = 'COMPLETED', updated_at = ? WHERE id = ?`, JSON.stringify({ ...content, seed: rebuilt.seed }), JSON.stringify(rebuilt.questions), nowIso(), lesson.id)
  const asset = await one<any>(db, `SELECT id FROM course_media_assets WHERE lesson_id = ? AND asset_type = ?`, lesson.id, format)
  if (asset) {
    await run(db, `UPDATE course_media_assets SET transcript = ?, alt_text = ?, captions_url = COALESCE(captions_url, ?), metadata = ?, updated_at = ? WHERE id = ?`, descriptor.transcript, descriptor.altText, descriptor.captionsUrl, JSON.stringify(descriptor.metadata), nowIso(), asset.id)
  } else {
    await run(db, `INSERT INTO course_media_assets (id, lesson_id, asset_type, asset_url, transcript, captions_url, alt_text, duration_seconds, generation_status, metadata, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, uuid(), lesson.id, format, '', descriptor.transcript, descriptor.captionsUrl, descriptor.altText, descriptor.durationSeconds, 'COMPLETED', JSON.stringify(descriptor.metadata), nowIso(), nowIso())
  }
  await invalidateApproval(db, lesson.course_id, lesson.course_version_id, user, 'lesson regenerated')
  await audit(db, { actorType: 'system_agent', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.lesson.regenerated', resourceType: 'course_lesson', resourceId: lesson.id, payload: { instructions: hint || null } })
  return ok(c, { lesson_id: lesson.id, seed: rebuilt.seed, questions: rebuilt.questions, asset: descriptor.metadata, requires_reapproval: true })
})

function hashNum(s: string): number {
  let h = 7
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000003
  return h
}

/** Any edit revokes approval: the approved artifact must match the content exactly. */
async function invalidateApproval(db: D1Database, courseId: string, versionId: string, user: any, reason: string) {
  await run(db, `UPDATE course_approvals SET approval_status = 'REVOKED', revoked_at = ? WHERE course_id = ? AND course_version_id = ? AND approval_status = 'APPROVED'`, nowIso(), courseId, versionId)
  await run(db, `UPDATE course_versions SET status = 'IN_REVIEW', approved_by = NULL, approved_at = NULL WHERE id = ? AND status = 'APPROVED'`, versionId)
  await run(db, `UPDATE courses SET status = 'CONTENT_REVIEW', updated_at = ? WHERE id = ? AND status IN ('APPROVED','CONTENT_REVIEW')`, nowIso(), courseId)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.approval.revoked', resourceType: 'course', resourceId: courseId, payload: { reason, versionId } })
}

// ---------------------------------------------------------------------------
// Review + approval
// ---------------------------------------------------------------------------
authorRoutes.post('/courses/:id/approve', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only approve courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  const body = await readJson(c)
  const versionId = clean(body.course_version_id, 80) || row.current_draft_version_id
  if (!versionId) return problem(c, 409, 'VERSION_CONFLICT', 'Generate the course before approving it.')
  if (body.previewed !== true) return problem(c, 422, 'POLICY_BLOCKED', 'Open the preview and confirm you have reviewed the content before approving.', { preview_required: true })
  const version = await one<any>(db, `SELECT * FROM course_versions WHERE id = ? AND course_id = ?`, versionId, row.id)
  if (!version) return problem(c, 404, 'NOT_FOUND', 'Version not found.')
  if (version.status === 'APPROVED' || version.status === 'PUBLISHED') return ok(c, { approved: true, course_version_id: version.id, already_approved: true })
  const report = parseJson<any>(version.quality_report, {})
  if (report?.failed > 0) return problem(c, 422, 'POLICY_BLOCKED', 'Resolve the failed quality checks before approving.', { quality_report: report })
  const lessons = await all<any>(db, `SELECT id FROM course_lessons WHERE course_version_id = ?`, versionId)
  if (!lessons.length) return problem(c, 422, 'POLICY_BLOCKED', 'This version has no lessons to approve.')
  const now = nowIso()
  await run(db, `INSERT INTO course_approvals (id, course_id, course_version_id, author_id, approval_status, quality_report_snapshot, approved_at) VALUES (?,?,?,?,?,?,?)`, uuid(), row.id, versionId, user.id, 'APPROVED', JSON.stringify(report), now)
  await run(db, `UPDATE course_versions SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ?`, user.id, now, versionId)
  await run(db, `UPDATE courses SET status = 'APPROVED', updated_at = ? WHERE id = ?`, now, row.id)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.course.approved', resourceType: 'course_version', resourceId: versionId, payload: { courseId: row.id, versionNumber: version.version_number, score: report?.score ?? null } })
  return ok(c, { approved: true, course_version_id: versionId, version_number: version.version_number, approved_at: now, quality_report: report })
})

// ---------------------------------------------------------------------------
// Publish / unpublish — writes the course into the learner's topic tables
// ---------------------------------------------------------------------------
authorRoutes.post('/courses/:id/publish', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only publish courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  if (row.status === 'PUBLISHED') return problem(c, 409, 'VERSION_CONFLICT', 'This course is already published.')
  const version = await one<any>(db, `SELECT * FROM course_versions WHERE id = ? AND course_id = ?`, row.current_draft_version_id, row.id)
  if (!version) return problem(c, 409, 'VERSION_CONFLICT', 'Generate the course first.')
  if (version.status !== 'APPROVED') return problem(c, 422, 'POLICY_BLOCKED', 'Only an approved version can be published. Approve the current content first.', { approval_required: true })
  const approval = await one<any>(db, `SELECT * FROM course_approvals WHERE course_id = ? AND course_version_id = ? AND approval_status = 'APPROVED' ORDER BY approved_at DESC LIMIT 1`, row.id, version.id)
  if (!approval) return problem(c, 422, 'POLICY_BLOCKED', 'No approval record covers this version. Approve it again.', { approval_required: true })

  const mods = await all<any>(db, `SELECT * FROM course_modules WHERE course_version_id = ? ORDER BY sequence_number ASC`, version.id)
  const lessons = await all<any>(db, `SELECT * FROM course_lessons WHERE course_version_id = ? ORDER BY sequence_number ASC`, version.id)
  if (!lessons.length) return problem(c, 422, 'POLICY_BLOCKED', 'This version has no lessons to publish.')
  const now = nowIso()
  const topicId = row.published_topic_id || `au-${row.id}`
  const subs: SubTopicSeed[] = []
  for (let i = 0; i < lessons.length; i++) {
    const content = parseJson<any>(lessons[i].content, {})
    const seed: SubTopicSeed | null = content?.seed ?? null
    if (seed) subs.push({ ...seed, prereqs: i === 0 ? [] : [((parseJson<any>(lessons[lessons.indexOf(lessons[i - 1])].content, {}).seed?.id) as string) || ''] })
  }
  if (!subs.length) return problem(c, 422, 'POLICY_BLOCKED', 'The lessons do not contain publishable content.')

  const outcomes = parseJson<string[]>(row.learning_objectives, [])
  const tags = parseJson<string[]>(row.keywords, [])
  const tagline = `A ${row.estimated_total_duration_minutes || lessons.length * row.lesson_duration_minutes}-minute course by ${user.display_name}.`
  const level = (row.difficulty_level || 'BEGINNER').toLowerCase()
  const category = row.category || 'Science'
  const existingTopic = await one<any>(db, `SELECT id FROM topics WHERE id = ?`, topicId)
  if (!existingTopic) {
    await run(
      db,
      `INSERT INTO topics (id, slug, title, description, tagline, category, level, status, risk_class, primary_outcomes, tags, source_refs, taxonomy_version, curriculum_version, owner_type, locked, featured_rank, created_at, published_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      topicId, slugify(`${row.title}-${row.id.slice(0, 6)}`) || topicId, version.title || row.title, version.description || row.description, tagline, category, level, 'published', 'low', JSON.stringify(outcomes), JSON.stringify(tags),
      JSON.stringify([{ source_id: 'author', label: user.display_name ?? 'Tessel author', note: 'Author-published course' }]), 1, 1, 'author', 0, 50, now, now, now,
    )
  } else {
    await run(db, `UPDATE topics SET title = ?, description = ?, tagline = ?, category = ?, level = ?, status = 'published', primary_outcomes = ?, tags = ?, curriculum_version = curriculum_version + 1, updated_at = ? WHERE id = ?`, version.title || row.title, version.description || row.description, tagline, category, level, JSON.stringify(outcomes), JSON.stringify(tags), now, topicId)
  }
  for (let i = 0; i < subs.length; i++) {
    const s = subs[i]
    const lesson = lessons.find((l) => parseJson<any>(l.content, {}).seed?.id === s.id) ?? lessons[i]
    const contentJson = JSON.stringify({ ...s, prereqs: i === 0 ? [] : [subs[i - 1].id] })
    const existingSub = await one<any>(db, `SELECT id FROM sub_topics WHERE id = ?`, s.id)
    const est = lesson.duration_minutes * 60
    if (!existingSub) {
      await run(
        db,
        `INSERT INTO sub_topics (id, topic_id, title, description, learning_outcome, prerequisite_ids, difficulty_tier, recommended_modalities, estimated_seconds, is_optional, sort_order, curriculum_version, generation_status, content, version, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        s.id, topicId, lesson.title, lesson.description, s.outcome, JSON.stringify(i === 0 ? [] : [subs[i - 1].id]), s.difficulty || 'beginner', JSON.stringify(['audio', 'video', 'picture']), est, 0, i, 1, 'approved', contentJson, 1, now, now,
      )
    } else {
      await run(db, `UPDATE sub_topics SET topic_id = ?, title = ?, description = ?, learning_outcome = ?, prerequisite_ids = ?, estimated_seconds = ?, sort_order = ?, generation_status = 'approved', content = ?, version = version + 1, updated_at = ? WHERE id = ?`, topicId, lesson.title, lesson.description, s.outcome, JSON.stringify(i === 0 ? [] : [subs[i - 1].id]), est, i, contentJson, now, s.id)
    }
  }
  await run(db, `UPDATE course_versions SET status = 'PUBLISHED', published_at = ? WHERE id = ?`, now, version.id)
  await run(db, `UPDATE course_versions SET status = 'SUPERSEDED' WHERE course_id = ? AND id != ? AND status = 'PUBLISHED'`, row.id, version.id)
  await run(db, `UPDATE courses SET status = 'PUBLISHED', published_version_id = ?, published_topic_id = ?, published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?`, version.id, topicId, now, now, row.id)
  registerTopic(buildTopicSeed(topicId, { title: version.title || row.title, description: version.description || row.description, tagline, category, level, outcomes, tags }, subs))
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.course.published', resourceType: 'course', resourceId: row.id, payload: { versionNumber: version.version_number, topicId, lessons: subs.length } })
  return ok(c, { published: true, topic_id: topicId, learner_url: `/curriculum/${topicId}`, lessons: subs.length, published_at: now })
})

authorRoutes.post('/courses/:id/unpublish', ACTIVE_MUTATION, async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only unpublish courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  if (row.status !== 'PUBLISHED') return problem(c, 409, 'VERSION_CONFLICT', 'This course is not published.')
  const now = nowIso()
  await run(db, `UPDATE topics SET status = 'deprecated', updated_at = ? WHERE id = ?`, now, row.published_topic_id)
  await run(db, `UPDATE courses SET status = 'UNPUBLISHED', updated_at = ? WHERE id = ?`, now, row.id)
  if (row.published_topic_id) unregisterTopic(row.published_topic_id)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, actorRole: 'author', action: 'author.course.unpublished', resourceType: 'course', resourceId: row.id })
  return ok(c, { unpublished: true })
})

// ---------------------------------------------------------------------------
// Preview — renders the authored lesson through the existing learner player
// ---------------------------------------------------------------------------
authorRoutes.post('/courses/:id/preview', async (c) => {
  const user = await actorOf(c)
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only preview courses you own.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  const body = await readJson(c)
  const lessonId = clean(body.lesson_id, 80)
  const lesson = lessonId
    ? await one<any>(db, `SELECT * FROM course_lessons WHERE id = ? AND course_version_id = ?`, lessonId, row.current_draft_version_id)
    : await one<any>(db, `SELECT * FROM course_lessons WHERE course_version_id = ? ORDER BY sequence_number ASC LIMIT 1`, row.current_draft_version_id)
  if (!lesson) return problem(c, 409, 'VERSION_CONFLICT', 'Generate the course before previewing it.')
  const seed: SubTopicSeed | null = parseJson<any>(lesson.content, {}).seed ?? null
  if (!seed) return problem(c, 422, 'VALIDATION_ERROR', 'This lesson has no content to preview.')
  const format: AuthorModality = isFormat(lesson.primary_modality) ? lesson.primary_modality : 'AUDIO'
  const minutes = Number(lesson.duration_minutes) || 5
  const manifest = compileLesson(seed, { id: `pv-${row.id}`, title: row.title }, durationToTier(minutes) as any, formatToPlayerModality(format) as any)
  const questions = parseJson<any[]>(lesson.assessment_data, [])
  manifest.contentHash = (await sha256Hex(JSON.stringify({ ...manifest, generatedAt: '', contentHash: '' }))).slice(0, 16)
  manifest.generatedAt = nowIso()
  const sessionId = uuid()
  const now = nowIso()
  await run(
    db,
    `INSERT INTO learning_sessions (id, user_id, topic_id, sub_topic_id, execution_mode, duration_tier, budget_seconds, selected_modality, modality_policy, status, plan, configuration_snapshot, is_preview, started_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    sessionId, user.id, `pv-${row.id}`, seed.id, 'user_driven', durationToTier(minutes), TIERS[durationToTier(minutes)].seconds, formatToPlayerModality(format), 'fixed', 'active',
    JSON.stringify({ ...manifest, questions, questionSetVersion: `${seed.id}@preview:v1` }), JSON.stringify({ preview: true, course_id: row.id, version_id: lesson.course_version_id }), 1, now, now, now,
  )
  await run(db, `INSERT OR REPLACE INTO session_assets (id, session_id, sub_topic_id, modality, status, manifest, content_hash, duration_ms, created_at) VALUES (?,?,?,?,?,?,?,?,?)`, `${sessionId}:${formatToPlayerModality(format)}`, sessionId, seed.id, formatToPlayerModality(format), 'published', JSON.stringify(manifest), manifest.contentHash, manifest.durationMs, now)
  return ok(c, { session_id: sessionId, play_url: `/session/${sessionId}/play`, lesson_id: lesson.id, lesson_title: lesson.title, modality: format, duration_minutes: minutes, preview: true, notice: 'AUTHOR PREVIEW — NOT YET PUBLISHED' }, 201)
})

// ---------------------------------------------------------------------------
// Analytics for the author's own courses
// ---------------------------------------------------------------------------
authorRoutes.get('/courses/:id/analytics', async (c) => {
  const db = c.env.DB
  const { row, forbidden } = await loadOwnedCourse(c, c.req.param('id'))
  if (forbidden) return problem(c, 403, 'FORBIDDEN', 'You can only view analytics for your own courses.')
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Course not found.')
  const topicId = row.published_topic_id
  let learners = 0
  let completed = 0
  let avgScore: number | null = null
  let active = 0
  if (topicId) {
    const subs = await all<{ id: string }>(db, `SELECT id FROM sub_topics WHERE topic_id = ?`, topicId)
    const ids = subs.map((s) => s.id)
    if (ids.length) {
      const placeholders = ids.map(() => '?').join(',')
      const p = await one<any>(db, `SELECT COUNT(DISTINCT user_id) AS learners, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed, AVG(best_score) AS avg_score FROM sub_topic_progress WHERE sub_topic_id IN (${placeholders}) AND user_id != ?`, ...ids, row.author_id)
      const s = await one<any>(db, `SELECT COUNT(DISTINCT user_id) AS n FROM learning_sessions WHERE topic_id = ? AND is_preview = 0 AND status IN ('active','paused','checkpoint')`, topicId)
      learners = p?.learners ?? 0
      completed = p?.completed ?? 0
      avgScore = p?.avg_score ?? null
      active = s?.n ?? 0
    }
  }
  return ok(c, {
    course_id: row.id,
    status: row.status,
    published_at: row.published_at,
    topic_id: topicId,
    metrics: {
      learners,
      lessons_completed: completed,
      in_progress_now: active,
      completion_rate: learners ? Math.round((completed / (learners * Math.max(1, await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM course_lessons WHERE course_version_id = ?`, row.current_draft_version_id).then((r) => r?.n ?? 1)))) * 100) : 0,
      average_recall_score: avgScore != null ? Math.round(avgScore * 100) / 100 : null,
    },
    versions: await all<any>(db, `SELECT version_number, status, created_at, approved_at, published_at FROM course_versions WHERE course_id = ? ORDER BY version_number DESC LIMIT 10`, row.id),
    approvals: await all<any>(db, `SELECT course_version_id, approval_status, approved_at, revoked_at FROM course_approvals WHERE course_id = ? ORDER BY approved_at DESC LIMIT 10`, row.id),
  })
})

// ---------------------------------------------------------------------------
// Boot-time sync: register every published authored course with the in-memory
// topic registry so learner routes (sessions, recall, recommendations) resolve
// authored content through the exact same lookup as the curated library.
// ---------------------------------------------------------------------------
export function buildTopicSeed(
  topicId: string,
  meta: { title: string; description: string; tagline: string; category: string; level: string; outcomes: string[]; tags: string[] },
  subs: SubTopicSeed[],
): TopicSeed {
  return {
    id: topicId,
    title: meta.title,
    tagline: meta.tagline,
    description: meta.description,
    category: meta.category,
    level: (['beginner', 'intermediate', 'advanced', 'mixed'].includes(meta.level) ? meta.level : 'beginner') as TopicSeed['level'],
    risk: 'low',
    tags: meta.tags,
    outcomes: meta.outcomes.length ? meta.outcomes : subs.map((s) => s.outcome),
    mark: (meta.title[0] || 'A').toUpperCase(),
    hue: 28 + (topicId.length * 17) % 40,
    featured: null,
    subtopics: subs,
  }
}

export async function syncAuthoredTopics(db: D1Database): Promise<void> {
  const courses = await all<any>(db, `SELECT id, published_topic_id, current_draft_version_id FROM courses WHERE status = 'PUBLISHED' AND published_topic_id IS NOT NULL`)
  for (const course of courses) {
    const topic = await one<any>(db, `SELECT * FROM topics WHERE id = ? AND status = 'published'`, course.published_topic_id)
    if (!topic) continue
    const subs = await all<any>(db, `SELECT * FROM sub_topics WHERE topic_id = ? ORDER BY sort_order ASC`, topic.id)
    const seeds: SubTopicSeed[] = []
    for (const s of subs) {
      const seed = parseJson<SubTopicSeed | null>(s.content, null)
      if (seed) seeds.push({ ...seed, id: s.id, title: s.title, outcome: s.learning_outcome })
    }
    if (!seeds.length) continue
    registerTopic(
      buildTopicSeed(topic.id, {
        title: topic.title,
        description: topic.description,
        tagline: topic.tagline,
        category: topic.category,
        level: topic.level,
        outcomes: parseJson<string[]>(topic.primary_outcomes, []),
        tags: parseJson<string[]>(topic.tags, []),
      }, seeds),
    )
  }
}

// Local type guard to keep the TIERS import meaningful for validation paths.
export const AUTHOR_MODALITIES: AuthorModality[] = ['IMAGE', 'AUDIO', 'VIDEO']
export const durationOptions = DURATION_OPTIONS
