import { Hono } from 'hono'
import type { AppEnv } from '../auth'
import { getPrefs } from '../auth'
import { all, audit, one, run } from '../db'
import { clean, clampInt, ok, problem, readJson } from '../http'
import { findSubTopic } from '../../content'
import { refreshRecommendations } from '../agents'
import { addDays, nowIso, parseJson, uuid } from '../../lib/util'

export const libraryRoutes = new Hono<AppEnv>()

function requireUser(c: any) {
  return c.get('user')
}

// ---------------------------------------------------------------------------
// Home dashboard — one clear next action (PRD §6.4)
// ---------------------------------------------------------------------------
libraryRoutes.get('/home', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const now = nowIso()

  await refreshRecommendations(db, user.id, user.goal)

  const active = await one<any>(db, `SELECT * FROM learning_sessions WHERE user_id = ? AND status IN ('active','paused','checkpoint','configuring') ORDER BY updated_at DESC LIMIT 1`, user.id)
  const recommendations = await all<any>(db, `SELECT * FROM recommendations WHERE user_id = ? AND status = 'open' AND expires_at > ? ORDER BY CASE kind WHEN 'recall' THEN 0 WHEN 'continue' THEN 1 WHEN 'goal' THEN 2 WHEN 'next_node' THEN 3 ELSE 4 END, created_at DESC LIMIT 4`, user.id, now)
  await run(db, `UPDATE recall_items SET status = 'due', updated_at = ? WHERE user_id = ? AND status = 'scheduled' AND due_at <= ?`, now, user.id, now)
  const due = await all<any>(db, `SELECT * FROM recall_items WHERE user_id = ? AND status IN ('due','snoozed') AND due_at <= ? ORDER BY due_at ASC LIMIT 6`, user.id, now)
  const progressRows = await all<any>(db, `SELECT * FROM sub_topic_progress WHERE user_id = ? ORDER BY updated_at DESC`, user.id)
  const completedIds = new Set(progressRows.filter((p) => p.status === 'completed').map((p) => p.sub_topic_id))
  const recent = progressRows.slice(0, 4).map((p) => {
    const f = findSubTopic(p.sub_topic_id)
    return f ? { sub_topic_id: p.sub_topic_id, topic_id: f.topic.id, title: f.sub.title, topic_title: f.topic.title, status: p.status, best_score: p.best_score, updated_at: p.updated_at, hue: f.topic.hue } : null
  }).filter(Boolean)

  // Streak: consecutive days with a checkpoint or completed session.
  const days = await all<{ d: string }>(db, `SELECT DISTINCT substr(COALESCE(last_checkpoint_at, updated_at), 1, 10) AS d FROM learning_sessions WHERE user_id = ? AND status IN ('active','completed','paused','checkpoint') ORDER BY d DESC LIMIT 400`, user.id)
  let streak = 0
  {
    const set = new Set(days.map((x) => x.d))
    let cursor = new Date()
    const today = cursor.toISOString().slice(0, 10)
    if (!set.has(today)) cursor = new Date(cursor.getTime() - 86400000)
    for (;;) {
      const key = cursor.toISOString().slice(0, 10)
      if (set.has(key)) { streak++; cursor = new Date(cursor.getTime() - 86400000) } else break
    }
  }

  const prefs = await getPrefs(db, user.id)
  const todayRecalls = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM recall_items WHERE user_id = ? AND status IN ('due','snoozed') AND due_at <= ?`, user.id, now)
  return ok(c, {
    user: { display_name: user.display_name, goal: user.goal, timezone: user.timezone },
    continue_learning: active
      ? (() => {
          const plan = parseJson<any>(active.plan, {})
          return {
            session_id: active.id,
            topic_id: active.topic_id,
            sub_topic_id: active.sub_topic_id,
            status: active.status,
            title: plan.title ?? findSubTopic(active.sub_topic_id)?.sub.title ?? 'Lesson',
            topic_title: plan.topicTitle ?? findSubTopic(active.sub_topic_id)?.topic.title ?? '',
            modality: active.selected_modality,
            progress_version: active.progress_version,
            media_offset_ms: active.media_offset_ms,
            budget_seconds: active.budget_seconds,
            updated_at: active.updated_at,
          }
        })()
      : null,
    recommendations: recommendations.map((r) => {
      const f = r.sub_topic_id ? findSubTopic(r.sub_topic_id) : null
      return {
        id: r.id, kind: r.kind, title: r.title, reason: r.reason, detail: r.detail,
        topic_id: r.topic_id, sub_topic_id: r.sub_topic_id,
        est_seconds: f ? 180 + f.sub.concepts.length * 120 : null,
        hue: f?.topic.hue ?? 220,
      }
    }),
    recall_due: due.map((r) => {
      const f = findSubTopic(r.sub_topic_id)
      return f ? { id: r.id, sub_topic_id: r.sub_topic_id, title: f.sub.title, topic_title: f.topic.title, due_at: r.due_at, interval_days: r.interval_days, hue: f.topic.hue } : null
    }).filter(Boolean),
    recall_due_count: todayRecalls?.n ?? 0,
    recent_topics: recent,
    streak_days: streak,
    totals: {
      nodes_completed: completedIds.size,
      nodes_started: progressRows.length,
      default_daily_minutes: prefs.daily_minutes,
      default_tier: prefs.default_duration_tier,
      default_modality: prefs.default_modality,
    },
    notification_consent: prefs.notification_consent,
    server_time: now,
  })
})

libraryRoutes.post('/recommendations/:id/decision', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const rec = await one<any>(db, `SELECT * FROM recommendations WHERE id = ? AND user_id = ?`, c.req.param('id'), user.id)
  if (!rec) return problem(c, 404, 'NOT_FOUND', 'Recommendation not found.')
  if (rec.expires_at < nowIso()) return problem(c, 409, 'VERSION_CONFLICT', 'That recommendation expired. Refresh the dashboard.')
  const body = await readJson(c)
  const decision = ['accept', 'reject', 'snooze'].includes(body.decision) ? body.decision : 'reject'
  await run(db, `UPDATE recommendations SET status = ? WHERE id = ?`, decision === 'accept' ? 'accepted' : decision === 'snooze' ? 'snoozed' : 'rejected', rec.id)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: `recommendation.${decision}`, resourceType: 'recommendation', resourceId: rec.id })
  return ok(c, { status: decision, sub_topic_id: rec.sub_topic_id, topic_id: rec.topic_id })
})

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------
libraryRoutes.get('/library', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const [savedRows, bookmarks, notes, downloads] = await Promise.all([
    all<any>(db, `SELECT s.id, s.topic_id, s.created_at, t.title, t.tagline, t.category FROM saved_topics s JOIN topics t ON t.id = s.topic_id WHERE s.user_id = ? ORDER BY s.created_at DESC`, user.id),
    all<any>(db, `SELECT * FROM bookmarks WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`, user.id),
    all<any>(db, `SELECT * FROM notes WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100`, user.id),
    all<any>(db, `SELECT * FROM downloads WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`, user.id),
  ])
  return ok(c, {
    saved_topics: savedRows.map((s) => ({ ...s, hue: findSubTopic('') ? 220 : 220 })),
    bookmarks: bookmarks.map((b) => {
      const f = b.sub_topic_id ? findSubTopic(b.sub_topic_id) : null
      return { ...b, sub_topic_title: f?.sub.title ?? null, topic_title: f?.topic.title ?? null }
    }),
    notes: notes.map((n) => {
      const f = n.sub_topic_id ? findSubTopic(n.sub_topic_id) : null
      return { ...n, sub_topic_title: f?.sub.title ?? null, topic_title: f?.topic.title ?? null }
    }),
    downloads: downloads.map((d) => {
      const f = d.sub_topic_id ? findSubTopic(d.sub_topic_id) : null
      return { ...d, sub_topic_title: f?.sub.title ?? null, topic_title: f?.topic.title ?? null }
    }),
    storage_usage: { used_bytes: downloads.reduce((a, d) => a + (d.size_bytes ?? 0), 0), quota_bytes: 50 * 1024 * 1024 },
  })
})

libraryRoutes.post('/library/saved-topics', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const body = await readJson(c)
  const topicId = clean(body.topic_id, 80)
  const topic = await one<any>(c.env.DB, `SELECT id FROM topics WHERE id = ?`, topicId)
  if (!topic) return problem(c, 404, 'NOT_FOUND', 'Topic not found.')
  const existing = await one<any>(c.env.DB, `SELECT * FROM saved_topics WHERE user_id = ? AND topic_id = ?`, user.id, topicId)
  if (existing) return ok(c, existing)
  const id = uuid()
  await run(c.env.DB, `INSERT INTO saved_topics (id, user_id, topic_id, created_at) VALUES (?,?,?,?)`, id, user.id, topicId, nowIso())
  return ok(c, { id, topic_id: topicId, created_at: nowIso() }, 201)
})

libraryRoutes.delete('/library/saved-topics/:id', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  await run(c.env.DB, `DELETE FROM saved_topics WHERE id = ? AND user_id = ?`, c.req.param('id'), user.id)
  return ok(c, { deleted: true })
})

// ---------------------------------------------------------------------------
// Bookmarks
// ---------------------------------------------------------------------------
libraryRoutes.get('/bookmarks', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const sessionId = c.req.query('session_id')
  const rows = sessionId
    ? await all<any>(c.env.DB, `SELECT * FROM bookmarks WHERE user_id = ? AND session_id = ? ORDER BY created_at DESC`, user.id, sessionId)
    : await all<any>(c.env.DB, `SELECT * FROM bookmarks WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`, user.id)
  return ok(c, { items: rows })
})

libraryRoutes.post('/bookmarks', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const sessionId = clean(body.session_id, 80)
  const session = await one<any>(db, `SELECT * FROM learning_sessions WHERE id = ? AND user_id = ?`, sessionId, user.id)
  if (!session) return problem(c, 404, 'NOT_FOUND', 'Session not found.')
  const now = nowIso()
  const id = uuid()
  await run(
    db,
    `INSERT INTO bookmarks (id, user_id, session_id, sub_topic_id, asset_id, concept_id, concept_label, offset_ms, label, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    id, user.id, sessionId, session.sub_topic_id, clean(body.asset_id, 120) || null, clean(body.concept_id, 100) || null, clean(body.concept_label, 160) || null, clampInt(body.offset_ms, 0, 86400000, 0), clean(body.label, 200) || clean(body.concept_label, 200) || 'Bookmark', now, now,
  )
  return ok(c, { id, created_at: now }, 201)
})

libraryRoutes.patch('/bookmarks/:id', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const row = await one<any>(db, `SELECT * FROM bookmarks WHERE id = ? AND user_id = ?`, c.req.param('id'), user.id)
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Bookmark not found.')
  const body = await readJson(c)
  if (typeof body.expected_version === 'number' && body.expected_version !== row.version) return problem(c, 409, 'VERSION_CONFLICT', 'This bookmark changed on another device.', { current_version: row.version })
  await run(db, `UPDATE bookmarks SET label = ?, note = ?, version = version + 1, updated_at = ? WHERE id = ?`, body.label !== undefined ? clean(body.label, 200) : row.label, body.note !== undefined ? clean(body.note, 2000) : row.note, nowIso(), row.id)
  return ok(c, await one(db, `SELECT * FROM bookmarks WHERE id = ?`, row.id))
})

libraryRoutes.delete('/bookmarks/:id', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  await run(c.env.DB, `DELETE FROM bookmarks WHERE id = ? AND user_id = ?`, c.req.param('id'), user.id)
  return ok(c, { deleted: true })
})

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------
libraryRoutes.get('/notes', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const topicId = c.req.query('topic_id')
  const rows = topicId
    ? await all<any>(c.env.DB, `SELECT * FROM notes WHERE user_id = ? AND topic_id = ? ORDER BY updated_at DESC`, user.id, topicId)
    : await all<any>(c.env.DB, `SELECT * FROM notes WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100`, user.id)
  return ok(c, { items: rows })
})

libraryRoutes.post('/notes', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const text = clean(body.body, 5000)
  if (!text) return problem(c, 400, 'VALIDATION_ERROR', 'Write something before saving.', { field_errors: { body: 'Required.' } })
  const now = nowIso()
  const id = uuid()
  const sessionId = clean(body.session_id, 80) || null
  const session = sessionId ? await one<any>(db, `SELECT * FROM learning_sessions WHERE id = ? AND user_id = ?`, sessionId, user.id) : null
  await run(
    db,
    `INSERT INTO notes (id, user_id, topic_id, session_id, sub_topic_id, concept_id, body, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    id, user.id, clean(body.topic_id, 80) || session?.topic_id || null, sessionId, clean(body.sub_topic_id, 80) || session?.sub_topic_id || null, clean(body.concept_id, 100) || null, text, now, now,
  )
  return ok(c, { id, created_at: now }, 201)
})

libraryRoutes.patch('/notes/:id', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const row = await one<any>(db, `SELECT * FROM notes WHERE id = ? AND user_id = ?`, c.req.param('id'), user.id)
  if (!row) return problem(c, 404, 'NOT_FOUND', 'Note not found.')
  const body = await readJson(c)
  if (typeof body.expected_version === 'number' && body.expected_version !== row.version) {
    // Conflict copy, never silent last-write-wins (PRD edge case 7).
    const copyId = uuid()
    const now = nowIso()
    const incoming = clean(body.body, 5000)
    await run(db, `INSERT INTO notes (id, user_id, topic_id, session_id, sub_topic_id, concept_id, body, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`, copyId, user.id, row.topic_id, row.session_id, row.sub_topic_id, row.concept_id, incoming, now, now)
    return problem(c, 409, 'VERSION_CONFLICT', 'This note changed on another device. Your version was saved as a conflict copy.', { conflict_copy_id: copyId, current: row })
  }
  const text = clean(body.body, 5000)
  if (!text) return problem(c, 400, 'VALIDATION_ERROR', 'Write something before saving.')
  await run(db, `UPDATE notes SET body = ?, version = version + 1, updated_at = ? WHERE id = ?`, text, nowIso(), row.id)
  return ok(c, await one(db, `SELECT * FROM notes WHERE id = ?`, row.id))
})

libraryRoutes.delete('/notes/:id', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  await run(c.env.DB, `DELETE FROM notes WHERE id = ? AND user_id = ?`, c.req.param('id'), user.id)
  return ok(c, { deleted: true })
})

// ---------------------------------------------------------------------------
// Offline downloads (manifest snapshot stored client-side; server tracks entitlement)
// ---------------------------------------------------------------------------
libraryRoutes.get('/downloads', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const rows = await all<any>(c.env.DB, `SELECT * FROM downloads WHERE user_id = ? ORDER BY created_at DESC`, user.id)
  return ok(c, { items: rows, storage_usage: { used_bytes: rows.reduce((a, r) => a + r.size_bytes, 0), quota_bytes: 50 * 1024 * 1024 } })
})

libraryRoutes.post('/downloads', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const modality = ['audio', 'video', 'picture'].includes(body.modality) ? body.modality : 'audio'
  const session = await one<any>(db, `SELECT * FROM learning_sessions WHERE id = ? AND user_id = ?`, clean(body.session_id, 80), user.id)
  if (!session) return problem(c, 404, 'NOT_FOUND', 'Start the lesson before downloading it.')
  const asset = await one<any>(db, `SELECT manifest, content_hash FROM session_assets WHERE session_id = ? AND modality = ?`, session.id, modality)
  if (!asset) return problem(c, 404, 'NOT_FOUND', 'That version of the lesson is not ready yet.')
  const manifest = JSON.parse(asset.manifest)
  // Deterministic size estimate: transcript + picture lessons are small, video is larger.
  const size = modality === 'video' ? 1_400_000 : modality === 'audio' ? 220_000 : 90_000
  const existing = await one<any>(db, `SELECT * FROM downloads WHERE user_id = ? AND session_id = ? AND modality = ?`, user.id, session.id, modality)
  if (existing) return ok(c, existing)
  const id = uuid()
  const now = nowIso()
  await run(
    db,
    `INSERT INTO downloads (id, user_id, session_id, asset_id, sub_topic_id, topic_id, modality, title, size_bytes, status, created_at, expires_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, user.id, session.id, asset.manifest ? `${session.id}:${modality}` : null, session.sub_topic_id, session.topic_id, modality, manifest.title, size, 'ready', now, addDays(now, 30), now,
  )
  await audit(db, { actorType: 'user', actorId: user.id, action: 'download.created', resourceType: 'download', resourceId: id, payload: { modality, size } })
  return ok(c, { id, status: 'ready', estimated_bytes: size, manifest }, 201)
})

libraryRoutes.delete('/downloads/:id', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  await run(c.env.DB, `DELETE FROM downloads WHERE id = ? AND user_id = ?`, c.req.param('id'), user.id)
  return ok(c, { deleted: true })
})

// ---------------------------------------------------------------------------
// Content reports
// ---------------------------------------------------------------------------
libraryRoutes.post('/content-reports', async (c) => {
  const user = requireUser(c)
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const reason = clean(body.reason, 1000)
  if (!reason) return problem(c, 400, 'VALIDATION_ERROR', 'Tell us what is wrong so we can review it.')
  const sessionId = clean(body.session_id, 80) || null
  const session = sessionId ? await one<any>(db, `SELECT * FROM learning_sessions WHERE id = ? AND user_id = ?`, sessionId, user.id) : null
  const id = uuid()
  const now = nowIso()
  await run(
    db,
    `INSERT INTO moderation_items (id, kind, topic_id, sub_topic_id, title, excerpt, modality, risk_level, status, flag_reason, generated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, 'report', session?.topic_id ?? null, session?.sub_topic_id ?? null, `Learner report: ${clean(body.title, 160) || 'content issue'}`, reason, clean(body.modality, 12) || null, 'moderate', 'pending', clean(body.reason_code, 80) || 'learner_report', 'learner', now, now,
  )
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'content.reported', resourceType: 'moderation_item', resourceId: id, payload: { sessionId } })
  return ok(c, { id, status: 'pending' }, 201)
})
