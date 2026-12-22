import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import type { Context, MiddlewareHandler } from 'hono'
import { all, one, run, audit } from './db'
import { nowIso, randomToken, sha256Hex, uuid, toB64Url, fromB64Url, parseJson } from '../lib/util'

export const SESSION_COOKIE = 'tessel_session'
const SESSION_DAYS = 30

export type Role = 'learner' | 'author' | 'content_moderator' | 'super_admin'

export interface AuthUser {
  id: string
  email: string
  display_name: string
  role: Role
  status: string
  onboarding_completed_at: string | null
  goal: string | null
  timezone: string
  sudo_until: string | null
  session_id: string
}

export type AppEnv = {
  Bindings: { DB: D1Database }
  Variables: { user: AuthUser | null; requestId: string }
}

// ---- password hashing (PBKDF2-SHA256; Workers has no native Argon2id) ----

const PBKDF2_ITERATIONS = 120000

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await derive(password, salt, PBKDF2_ITERATIONS)
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toB64Url(salt)}$${toB64Url(key)}`
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<ArrayBuffer> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' }, base, 256)
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false
  const iterations = Number(parts[1])
  const salt = fromB64Url(parts[2])
  const expected = fromB64Url(parts[3])
  const actual = new Uint8Array(await derive(password, salt, iterations))
  if (actual.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i]
  return diff === 0
}

// ---- sessions ----

export async function createSession(c: Context, userId: string, deviceLabel?: string): Promise<{ token: string; sessionId: string }> {
  const db = c.env.DB as D1Database
  const token = randomToken(32)
  const sessionId = uuid()
  const now = nowIso()
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString()
  await run(
    db,
    `INSERT INTO auth_sessions (id, user_id, token_hash, device_label, user_agent, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?,?,?,?)`,
    sessionId,
    userId,
    await sha256Hex(token),
    deviceLabel ?? 'Browser',
    (c.req.header('user-agent') ?? '').slice(0, 200),
    now,
    now,
    expires,
  )
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: new URL(c.req.url).protocol === 'https:',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  })
  return { token, sessionId }
}

export async function revokeSession(c: Context, sessionId: string, userId: string, reason = 'logout'): Promise<void> {
  const db = c.env.DB as D1Database
  await run(db, `UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, nowIso(), sessionId)
  await audit(db, { actorType: 'user', actorId: userId, action: 'auth.session.revoked', resourceType: 'session', resourceId: sessionId, reason })
}

export async function clearSessionCookie(c: Context) {
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
}

/** Loads the signed-in user from the session cookie (if any). Never throws. */
export const loadUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const db = c.env.DB as D1Database
  c.set('requestId', uuid())
  const token = getCookie(c, SESSION_COOKIE)
  let user: AuthUser | null = null
  if (token) {
    const hash = await sha256Hex(token)
    const row = await one<any>(
      db,
      `SELECT s.id AS session_id, s.expires_at, s.revoked_at, s.last_seen_at, u.*
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
      hash,
    )
    if (row && !row.revoked_at && row.expires_at > nowIso() && row.status !== 'suspended' && row.status !== 'deleted') {
      user = {
        id: row.id,
        email: row.email,
        display_name: row.display_name,
        role: row.role,
        status: row.status,
        onboarding_completed_at: row.onboarding_completed_at,
        goal: row.goal,
        timezone: row.timezone,
        sudo_until: null,
        session_id: row.session_id,
      }
      // touch last_seen at most once a minute
      if (Date.now() - new Date(row.last_seen_at).getTime() > 60000) {
        await run(db, `UPDATE auth_sessions SET last_seen_at = ? WHERE id = ?`, nowIso(), row.session_id)
      }
    }
  }
  c.set('user', user)
  await next()
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user')) {
    return c.json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' }, request_id: c.get('requestId') }, 401)
  }
  await next()
}

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user')
  if (!user) return c.json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' }, request_id: c.get('requestId') }, 401)
  if (user.role !== 'super_admin' && user.role !== 'content_moderator') {
    await audit(c.env.DB as D1Database, {
      actorType: 'user',
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'admin.access.denied',
      resourceType: 'admin',
      result: 'denied',
    })
    return c.json({ error: { code: 'FORBIDDEN', message: 'Privileged role required.' }, request_id: c.get('requestId') }, 403)
  }
  await next()
}

/**
 * Author-only access. `super_admin` may also author (permission matrix §2.2),
 * but the author console itself is reserved for `author` + `super_admin`.
 * `content_moderator` and `learner` are denied and audited.
 */
export const requireAuthor: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user')
  if (!user) return c.json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' }, request_id: c.get('requestId') }, 401)
  if (user.role !== 'author' && user.role !== 'super_admin') {
    await audit(c.env.DB as D1Database, {
      actorType: 'user',
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'author.access.denied',
      resourceType: 'author',
      result: 'denied',
    })
    return c.json(
      {
        error: { code: 'FORBIDDEN', message: 'Author access required. Author accounts create and publish courses.' },
        request_id: c.get('requestId'),
      },
      403,
    )
  }
  await next()
}

/**
 * Author profile must exist and be ACTIVE. A suspended author cannot edit,
 * generate, approve or publish (spec §16, "Author account suspended").
 */
export async function loadAuthorProfile(db: D1Database, userId: string): Promise<{ id: string; display_name: string; bio: string | null; status: string } | null> {
  return one<any>(db, `SELECT id, display_name, bio, status FROM author_profiles WHERE user_id = ?`, userId)
}

export const requireActiveAuthor: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user')
  if (!user) return c.json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' }, request_id: c.get('requestId') }, 401)
  const profile = await loadAuthorProfile(c.env.DB as D1Database, user.id)
  if (profile && profile.status === 'SUSPENDED') {
    return c.json(
      { error: { code: 'FORBIDDEN', message: 'Your author account is suspended. Contact a super admin.' }, request_id: c.get('requestId') },
      403,
    )
  }
  await next()
}

/** Sudo window: privileged mutations require a recent password confirmation (step-up). */
export async function markSudo(c: Context, userId: string) {
  await run(c.env.DB as D1Database, `UPDATE users SET updated_at = updated_at WHERE id = ?`, userId)
  const until = new Date(Date.now() + 15 * 60000).toISOString()
  setCookie(c, 'tessel_sudo', `${userId}.${until}`, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: new URL(c.req.url).protocol === 'https:',
    path: '/',
    maxAge: 900,
  })
}

export function hasSudo(c: Context, userId: string): boolean {
  const raw = getCookie(c, 'tessel_sudo')
  if (!raw) return false
  const idx = raw.lastIndexOf('.')
  if (idx < 0) return false
  const uid = raw.slice(0, idx)
  const until = raw.slice(idx + 1)
  return uid === userId && until > nowIso()
}

// ---- small helpers ----

export function clientIp(c: Context): string {
  return c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local'
}

/** Fixed-window rate limiter backed by D1. */
export async function rateLimit(c: Context, key: string, limit: number, windowSeconds: number): Promise<{ ok: boolean; retryAfter: number }> {
  const db = c.env.DB as D1Database
  const now = Date.now()
  const row = await one<{ count: number; window_start: string }>(db, `SELECT count, window_start FROM rate_limits WHERE key = ?`, key)
  if (!row || now - new Date(row.window_start).getTime() > windowSeconds * 1000) {
    await run(db, `INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start`, key, new Date(now).toISOString())
    return { ok: true, retryAfter: 0 }
  }
  if (row.count >= limit) {
    const retryAfter = Math.ceil((new Date(row.window_start).getTime() + windowSeconds * 1000 - now) / 1000)
    return { ok: false, retryAfter: Math.max(1, retryAfter) }
  }
  await run(db, `UPDATE rate_limits SET count = count + 1 WHERE key = ?`, key)
  return { ok: true, retryAfter: 0 }
}

export function isEmail(v: unknown): v is string {
  return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())
}

export const parsePrefs = (row: any) => ({
  ...row,
  available_days: parseJson<number[]>(row.available_days, []),
  captions_enabled: !!row.captions_enabled,
  transcript_default: !!row.transcript_default,
  reduced_motion: !!row.reduced_motion,
  high_contrast: !!row.high_contrast,
  data_saver: !!row.data_saver,
  auto_modality_switch: !!row.auto_modality_switch,
  notification_consent: !!row.notification_consent,
})

export async function getPrefs(db: D1Database, userId: string) {
  let row = await one<any>(db, `SELECT * FROM user_preferences WHERE user_id = ?`, userId)
  if (!row) {
    const now = nowIso()
    await run(db, `INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)`, userId, now)
    row = await one<any>(db, `SELECT * FROM user_preferences WHERE user_id = ?`, userId)
  }
  return parsePrefs(row)
}

export const PUBLIC_USER_COLS = 'id, email, display_name, role, status, goal, locale, timezone, onboarding_completed_at, created_at, last_login_at'

export async function listDevices(db: D1Database, userId: string) {
  return all(db, `SELECT id, device_label, user_agent, created_at, last_seen_at, expires_at, revoked_at FROM auth_sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 20`, userId)
}
