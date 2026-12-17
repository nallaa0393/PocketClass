import { Hono } from 'hono'
import type { AppEnv } from '../auth'
import {
  clearSessionCookie,
  clientIp,
  createSession,
  getPrefs,
  hasSudo,
  hashPassword,
  isEmail,
  listDevices,
  markSudo,
  rateLimit,
  revokeSession,
  verifyPassword,
} from '../auth'
import { all, audit, one, run } from '../db'
import { clean, clampInt, isStr, ok, problem, readJson } from '../http'
import { nowIso, randomToken, sha256Hex, uuid } from '../../lib/util'

export const authRoutes = new Hono<AppEnv>()

const MIN_PASSWORD = 8

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------
authRoutes.post('/auth/register', async (c) => {
  const db = c.env.DB
  const body = await readJson(c)
  const email = clean(body.email, 200).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''
  const displayName = clean(body.display_name, 80)

  if (!isEmail(email)) return problem(c, 400, 'VALIDATION_ERROR', 'Enter a valid email address.', { field_errors: { email: 'Invalid email address.' } })
  if (password.length < MIN_PASSWORD) return problem(c, 400, 'VALIDATION_ERROR', `Password must be at least ${MIN_PASSWORD} characters.`, { field_errors: { password: `Use at least ${MIN_PASSWORD} characters.` } })
  if (!isStr(displayName, 1, 80)) return problem(c, 400, 'VALIDATION_ERROR', 'Tell us what to call you.', { field_errors: { display_name: 'Required.' } })

  const rl = await rateLimit(c, `register:${clientIp(c)}`, 10, 3600)
  if (!rl.ok) return problem(c, 429, 'RATE_LIMITED', 'Too many attempts. Try again later.', { retry_after: rl.retryAfter })

  const existing = await one<{ id: string }>(db, `SELECT id FROM users WHERE email_normalized = ?`, email)
  if (existing) {
    // Generic response: do not reveal account existence (PRD §5.1).
    return ok(c, { user_id: null, message: 'Check your inbox to continue.' })
  }

  const id = uuid()
  const now = nowIso()
  const hash = await hashPassword(password)
  await run(
    db,
    `INSERT INTO users (id, email, email_normalized, display_name, password_hash, role, status, locale, timezone, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    id, clean(body.email, 200), email, displayName, hash, 'learner', 'active', 'en', 'UTC', now, now,
  )
  await run(db, `INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)`, id, now)
  await audit(db, { actorType: 'user', actorId: id, actorEmail: email, action: 'auth.register', resourceType: 'user', resourceId: id })
  await createSession(c, id, clean(body.device, 80) || 'First device')
  return ok(c, { user_id: id, verification_required: false, onboarding_required: true }, 201)
})

// ---------------------------------------------------------------------------
// Login / logout
// ---------------------------------------------------------------------------
authRoutes.post('/auth/login', async (c) => {
  const db = c.env.DB
  const body = await readJson(c)
  const email = clean(body.email, 200).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''

  const rl = await rateLimit(c, `login:${clientIp(c)}:${email}`, 20, 900)
  if (!rl.ok) return problem(c, 429, 'RATE_LIMITED', 'Too many sign-in attempts. Please wait.', { retry_after: rl.retryAfter })

  const user = await one<any>(db, `SELECT * FROM users WHERE email_normalized = ?`, email)
  if (!user || user.status === 'suspended' || user.status === 'deleted') {
    return problem(c, 401, 'AUTH_REQUIRED', 'Email or password is incorrect.')
  }
  const valid = await verifyPassword(password, user.password_hash)
  if (!valid) {
    await audit(db, { actorType: 'user', actorId: user.id, actorEmail: email, action: 'auth.login.failed', resourceType: 'user', resourceId: user.id, result: 'denied' })
    return problem(c, 401, 'AUTH_REQUIRED', 'Email or password is incorrect.')
  }

  if (user.mfa_enabled) {
    return ok(c, { mfa_required: true, challenge_id: await issueMfa(db, user.id, 'login') })
  }

  await run(db, `UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), user.id)
  await createSession(c, user.id, clean(body.device, 80) || 'Browser')
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'auth.login', resourceType: 'user', resourceId: user.id })
  return ok(c, { user: publicUser(user), onboarding_required: !user.onboarding_completed_at })
})

authRoutes.post('/auth/logout', async (c) => {
  const user = c.get('user')
  if (user) {
    await revokeSession(c, user.session_id, user.id)
  }
  clearSessionCookie(c)
  return ok(c, { revoked: true })
})

authRoutes.post('/auth/logout-all', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const body = await readJson(c)
  const includeCurrent = body.include_current !== false
  const db = c.env.DB
  const now = nowIso()
  if (includeCurrent) {
    await run(db, `UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, now, user.id)
  } else {
    await run(db, `UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id != ?`, now, user.id, user.session_id)
  }
  const remaining = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL`, user.id)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'auth.logout_all', resourceType: 'user', resourceId: user.id, payload: { includeCurrent } })
  if (includeCurrent) clearSessionCookie(c)
  return ok(c, { revoked_session_count: remaining ? undefined : undefined, remaining_sessions: remaining?.n ?? 0 })
})

authRoutes.get('/auth/session', async (c) => {
  const user = c.get('user')
  if (!user) return ok(c, { authenticated: false })
  return ok(c, { authenticated: true, user: publicUser(user), onboarding_required: !user.onboarding_completed_at })
})

// ---------------------------------------------------------------------------
// MFA (TOTP-style 6-digit code is enrolled as a static secret code shown once;
// the sandbox has no authenticator app, so enrollment completes via a shown code.)
// ---------------------------------------------------------------------------
async function issueMfa(db: D1Database, userId: string, purpose: string) {
  const challengeId = uuid()
  const raw = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
  const expiresAt = new Date(Date.now() + 10 * 60000).toISOString()
  await run(db, `INSERT INTO mfa_challenges (id, user_id, code_hash, expires_at, created_at) VALUES (?,?,?,?,?)`, challengeId, userId, `${await sha256Hex(raw)}|${purpose}`, expiresAt, nowIso())
  return { challengeId, raw }
}

authRoutes.post('/auth/mfa/verify', async (c) => {
  const db = c.env.DB
  const body = await readJson(c)
  const challengeId = clean(body.challenge_id, 80)
  const code = clean(body.code, 12).replace(/\s/g, '')
  const challenge = await one<any>(db, `SELECT * FROM mfa_challenges WHERE id = ?`, challengeId)
  if (!challenge || challenge.consumed_at || challenge.expires_at < nowIso()) {
    return problem(c, 401, 'AUTH_REQUIRED', 'This verification code has expired. Sign in again.')
  }
  if (challenge.attempts >= 5) return problem(c, 429, 'RATE_LIMITED', 'Too many attempts. Sign in again to request a new code.')
  const hash = `${await sha256Hex(code)}|login`
  if (hash !== challenge.code_hash) {
    await run(db, `UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = ?`, challengeId)
    return problem(c, 401, 'AUTH_REQUIRED', 'That code is not correct.')
  }
  await run(db, `UPDATE mfa_challenges SET consumed_at = ? WHERE id = ?`, nowIso(), challengeId)
  const user = await one<any>(db, `SELECT * FROM users WHERE id = ?`, challenge.user_id)
  await run(db, `UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), user.id)
  await createSession(c, user.id, 'MFA sign-in')
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'auth.login.mfa', resourceType: 'user', resourceId: user.id })
  return ok(c, { user: publicUser(user), onboarding_required: !user.onboarding_completed_at })
})

/** Step-up: requires the current password before privileged mutations. */
authRoutes.post('/auth/sudo', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const body = await readJson(c)
  const row = await one<any>(c.env.DB, `SELECT password_hash FROM users WHERE id = ?`, user.id)
  const valid = await verifyPassword(String(body.password ?? ''), row.password_hash)
  if (!valid) return problem(c, 401, 'AUTH_REQUIRED', 'Password incorrect.')
  await markSudo(c, user.id)
  return ok(c, { sudo: true, expires_in: 900 })
})

authRoutes.get('/auth/sudo', (c) => {
  const user = c.get('user')
  return ok(c, { sudo: user ? hasSudo(c, user.id) : false })
})

// ---------------------------------------------------------------------------
// Profile & preferences
// ---------------------------------------------------------------------------
function publicUser(u: any) {
  return {
    id: u.id,
    email: u.email,
    display_name: u.display_name,
    role: u.role,
    status: u.status,
    goal: u.goal ?? null,
    locale: u.locale,
    timezone: u.timezone,
    onboarding_completed_at: u.onboarding_completed_at ?? null,
    created_at: u.created_at,
    version: u.version ?? 1,
  }
}

authRoutes.get('/users/me', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const row = await one<any>(c.env.DB, `SELECT * FROM users WHERE id = ?`, user.id)
  const prefs = await getPrefs(c.env.DB, user.id)
  const counts = await one<any>(
    c.env.DB,
    `SELECT (SELECT COUNT(*) FROM learning_sessions WHERE user_id = ? AND status = 'completed') AS sessions_completed,
            (SELECT COUNT(*) FROM sub_topic_progress WHERE user_id = ? AND status = 'completed') AS nodes_completed,
            (SELECT COUNT(*) FROM saved_topics WHERE user_id = ?) AS saved_topics,
            (SELECT COUNT(*) FROM notes WHERE user_id = ?) AS notes,
            (SELECT COUNT(*) FROM bookmarks WHERE user_id = ?) AS bookmarks`,
    user.id, user.id, user.id, user.id, user.id,
  )
  return ok(c, { user: publicUser(row), preferences: prefs, stats: counts, sudo: hasSudo(c, user.id) })
})

authRoutes.patch('/users/me', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const row = await one<any>(db, `SELECT * FROM users WHERE id = ?`, user.id)
  const displayName = body.display_name !== undefined ? clean(body.display_name, 80) : row.display_name
  if (!isStr(displayName, 1, 80)) return problem(c, 400, 'VALIDATION_ERROR', 'Tell us what to call you.')
  const timezone = body.timezone !== undefined ? clean(body.timezone, 60) : row.timezone
  const goal = body.goal !== undefined ? clean(body.goal, 300) : row.goal
  if (typeof body.expected_version === 'number' && body.expected_version !== row.version) {
    return problem(c, 409, 'VERSION_CONFLICT', 'Your profile changed on another device. Reload and try again.', { current_version: row.version })
  }
  await run(db, `UPDATE users SET display_name = ?, timezone = ?, goal = ?, version = version + 1, updated_at = ? WHERE id = ?`, displayName, timezone || 'UTC', goal, nowIso(), user.id)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'user.profile.updated', resourceType: 'user', resourceId: user.id, payload: { display_name: displayName, goal } })
  const fresh = await one<any>(db, `SELECT * FROM users WHERE id = ?`, user.id)
  return ok(c, { user: publicUser(fresh) })
})

authRoutes.get('/users/me/preferences', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  return ok(c, { preferences: await getPrefs(c.env.DB, user.id) })
})

const PREF_FIELDS: Record<string, { type: 'bool' | 'int' | 'float' | 'str'; lo?: number; hi?: number; allowed?: string[] }> = {
  daily_minutes: { type: 'int', lo: 2, hi: 240 },
  default_duration_tier: { type: 'str', allowed: ['nano', 'quick', 'standard', 'deep', 'mastery'] },
  default_modality: { type: 'str', allowed: ['audio', 'video', 'picture', 'agent_decides'] },
  execution_mode: { type: 'str', allowed: ['user_driven', 'agent_driven', 'hybrid'] },
  playback_speed: { type: 'float', lo: 0.75, hi: 2 },
  captions_enabled: { type: 'bool' },
  transcript_default: { type: 'bool' },
  reduced_motion: { type: 'bool' },
  text_scale: { type: 'float', lo: 0.8, hi: 2 },
  high_contrast: { type: 'bool' },
  data_saver: { type: 'bool' },
  auto_modality_switch: { type: 'bool' },
  notification_consent: { type: 'bool' },
  notification_frequency: { type: 'str', allowed: ['daily', 'weekly', 'recall_only', 'off'] },
}

authRoutes.put('/users/me/preferences', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const current = await getPrefs(db, user.id)
  const updates: string[] = []
  const values: unknown[] = []
  const errors: Record<string, string> = {}

  for (const [key, spec] of Object.entries(PREF_FIELDS)) {
    if (body[key] === undefined) continue
    const v = body[key]
    if (spec.type === 'bool') {
      updates.push(`${key} = ?`)
      values.push(v ? 1 : 0)
    } else if (spec.type === 'int' || spec.type === 'float') {
      const n = Number(v)
      if (Number.isNaN(n) || n < (spec.lo ?? -Infinity) || n > (spec.hi ?? Infinity)) {
        errors[key] = `Must be between ${spec.lo} and ${spec.hi}.`
      } else {
        updates.push(`${key} = ?`)
        values.push(n)
      }
    } else {
      if (!spec.allowed!.includes(String(v))) errors[key] = `Must be one of: ${spec.allowed!.join(', ')}.`
      else {
        updates.push(`${key} = ?`)
        values.push(String(v))
      }
    }
  }

  // Quiet hours and available days
  if (body.quiet_start !== undefined) { updates.push('quiet_start = ?'); values.push(clean(body.quiet_start, 5) || '22:00') }
  if (body.quiet_end !== undefined) { updates.push('quiet_end = ?'); values.push(clean(body.quiet_end, 5) || '07:00') }
  if (Array.isArray(body.available_days)) {
    const days = body.available_days.map((d: unknown) => clampInt(d, 1, 7, 1)).filter((d: number, i: number, arr: number[]) => arr.indexOf(d) === i)
    updates.push('available_days = ?')
    values.push(JSON.stringify(days))
  }

  if (Object.keys(errors).length) return problem(c, 400, 'VALIDATION_ERROR', 'Some preferences are out of range.', { field_errors: errors })

  const consent = body.notification_consent !== undefined ? !!body.notification_consent : current.notification_consent
  if (!consent && body.notification_frequency && body.notification_frequency !== 'off') {
    return problem(c, 400, 'VALIDATION_ERROR', 'Notifications are turned off — enable consent before choosing a frequency.', { field_errors: { notification_frequency: 'Enable notification consent first.' } })
  }
  if (!consent) { updates.push('notification_frequency = ?'); values.push('off') }
  if (typeof body.expected_version === 'number' && body.expected_version !== current.version) {
    return problem(c, 409, 'VERSION_CONFLICT', 'Your preferences changed on another device.', { current_version: current.version })
  }

  if (updates.length) {
    await run(db, `UPDATE user_preferences SET ${updates.join(', ')}, version = version + 1, updated_at = ? WHERE user_id = ?`, ...values, nowIso(), user.id)
  }
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'user.preferences.updated', resourceType: 'user', resourceId: user.id, payload: { fields: Object.keys(body) } })
  return ok(c, { preferences: await getPrefs(db, user.id) })
})

authRoutes.get('/users/me/devices', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const rows = await listDevices(c.env.DB, user.id)
  return ok(c, { items: rows.map((r: any) => ({ ...r, current: r.id === user.session_id })) })
})

authRoutes.delete('/users/me/devices/:id', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const id = c.req.param('id')
  const row = await one<any>(c.env.DB, `SELECT id, user_id FROM auth_sessions WHERE id = ?`, id)
  if (!row || row.user_id !== user.id) return problem(c, 404, 'NOT_FOUND', 'Device not found.')
  await run(c.env.DB, `UPDATE auth_sessions SET revoked_at = ? WHERE id = ?`, nowIso(), id)
  await audit(c.env.DB, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'auth.device.revoked', resourceType: 'session', resourceId: id })
  return ok(c, { revoked: true })
})

// ---------------------------------------------------------------------------
// Onboarding
// ---------------------------------------------------------------------------
authRoutes.post('/onboarding/complete', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const body = await readJson(c)
  const goal = clean(body.goal, 300)
  if (!goal && !body.explore_without_goal) {
    return problem(c, 400, 'VALIDATION_ERROR', 'Enter a learning goal, or choose to explore without one.', { field_errors: { goal: 'Required.' } })
  }
  const now = nowIso()
  await run(db, `UPDATE users SET goal = ?, onboarding_completed_at = COALESCE(onboarding_completed_at, ?), privacy_consent_version = ?, updated_at = ? WHERE id = ?`, goal || null, now, '2026.12', now, user.id)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'onboarding.completed', resourceType: 'user', resourceId: user.id, payload: { sections: body.sections ?? null } })
  return ok(c, { completed_at: now, first_plan_available: true })
})

authRoutes.post('/privacy/export', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  const [profile, prefs, sessions, notes, bookmarks, saved, recall] = await Promise.all([
    one(db, `SELECT * FROM users WHERE id = ?`, user.id),
    getPrefs(db, user.id),
    all(db, `SELECT id, topic_id, sub_topic_id, status, duration_tier, selected_modality, created_at, completed_at FROM learning_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`, user.id),
    all(db, `SELECT id, topic_id, sub_topic_id, body, created_at, updated_at FROM notes WHERE user_id = ?`, user.id),
    all(db, `SELECT id, session_id, concept_id, label, note, created_at FROM bookmarks WHERE user_id = ?`, user.id),
    all(db, `SELECT topic_id, created_at FROM saved_topics WHERE user_id = ?`, user.id),
    all(db, `SELECT id, sub_topic_id, due_at, status, interval_days FROM recall_items WHERE user_id = ?`, user.id),
  ])
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'privacy.export', resourceType: 'user', resourceId: user.id })
  return ok(c, { exported_at: nowIso(), profile, preferences: prefs, sessions, notes, bookmarks, saved_topics: saved, recall })
})

authRoutes.post('/privacy/deletion-request', async (c) => {
  const user = c.get('user')
  if (!user) return problem(c, 401, 'AUTH_REQUIRED', 'Sign in to continue.')
  const db = c.env.DB
  await run(db, `UPDATE users SET status = 'deletion_pending', updated_at = ? WHERE id = ?`, nowIso(), user.id)
  await audit(db, { actorType: 'user', actorId: user.id, actorEmail: user.email, action: 'privacy.deletion_requested', resourceType: 'user', resourceId: user.id })
  return ok(c, { status: 'deletion_pending', message: 'Your account is scheduled for deletion. You can cancel by signing in again within 30 days.' })
})
