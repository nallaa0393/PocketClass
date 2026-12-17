import { SCHEMA_STATEMENTS } from './schema'
import { nowIso, parseJson, sha256Hex, uuid } from '../lib/util'

export interface Env {
  DB: D1Database
  APP_NAME?: string
}

export type Ctx = { env: Env }

let schemaReady: Promise<void> | null = null

/** Idempotently applies the schema. Runs once per isolate; safe across cold starts. */
export async function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const stmt of SCHEMA_STATEMENTS) {
        await db.prepare(stmt).run()
      }
    })().catch((err) => {
      schemaReady = null
      throw err
    })
  }
  return schemaReady
}

export const all = async <T = any>(db: D1Database, sql: string, ...params: unknown[]): Promise<T[]> => {
  const res = await db
    .prepare(sql)
    .bind(...params.map(norm))
    .all<T>()
  return (res.results ?? []) as T[]
}

export const one = async <T = any>(db: D1Database, sql: string, ...params: unknown[]): Promise<T | null> => {
  const row = await db
    .prepare(sql)
    .bind(...params.map(norm))
    .first<T>()
  return (row ?? null) as T | null
}

export const run = async (db: D1Database, sql: string, ...params: unknown[]): Promise<D1Result> => {
  return db
    .prepare(sql)
    .bind(...params.map(norm))
    .run()
}

function norm(v: unknown): unknown {
  if (v === undefined) return null
  if (typeof v === 'boolean') return v ? 1 : 0
  return v
}

/** Appends a hash-chained audit event (PRD §9.11). Append-only by construction. */
export async function audit(
  db: D1Database,
  ev: {
    actorType?: 'user' | 'admin' | 'system_agent' | 'service'
    actorId?: string | null
    actorEmail?: string | null
    actorRole?: string | null
    action: string
    resourceType: string
    resourceId?: string | null
    reason?: string | null
    requestId?: string | null
    result?: 'success' | 'denied' | 'failure'
    payload?: Record<string, unknown>
  },
): Promise<void> {
  const prev = await one<{ event_hash: string }>(db, `SELECT event_hash FROM audit_logs ORDER BY rowid DESC LIMIT 1`)
  const id = uuid()
  const occurredAt = nowIso()
  const payload = JSON.stringify(ev.payload ?? {})
  const eventHash = await sha256Hex(
    `${prev?.event_hash ?? 'genesis'}|${id}|${occurredAt}|${ev.action}|${ev.resourceType}|${ev.resourceId ?? ''}|${payload}`,
  )
  await run(
    db,
    `INSERT INTO audit_logs (id, occurred_at, actor_type, actor_id, actor_email, actor_role, action, resource_type, resource_id, reason_code, request_id, result, payload_redacted, previous_event_hash, event_hash)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    occurredAt,
    ev.actorType ?? 'user',
    ev.actorId ?? null,
    ev.actorEmail ?? null,
    ev.actorRole ?? null,
    ev.action,
    ev.resourceType,
    ev.resourceId ?? null,
    ev.reason ?? null,
    ev.requestId ?? null,
    ev.result ?? 'success',
    payload,
    prev?.event_hash ?? null,
    eventHash,
  )
}

export const json = parseJson

/** Seeds the demo operator and a demo learner once. Idempotent. */
export async function seedAccounts(db: D1Database, hashPassword: (p: string) => Promise<string>): Promise<void> {
  const now = nowIso()
  const accounts = [
    { id: 'user-admin', email: 'admin@tessel.app', name: 'Ada Okafor', role: 'super_admin', pass: 'tessel-admin-2026', goal: 'Run a careful learning platform' },
    { id: 'user-learner', email: 'learner@tessel.app', name: 'Sam Rivera', role: 'learner', pass: 'tessel-learner-2026', goal: 'Remember what I read' },
  ]
  for (const a of accounts) {
    const existing = await one<{ id: string }>(db, `SELECT id FROM users WHERE id = ?`, a.id)
    if (existing) continue
    const emailTaken = await one<{ id: string }>(db, `SELECT id FROM users WHERE email_normalized = ?`, a.email)
    if (emailTaken) continue
    const hash = await hashPassword(a.pass)
    await run(
      db,
      `INSERT INTO users (id, email, email_normalized, display_name, password_hash, role, status, goal, locale, timezone, onboarding_completed_at, privacy_consent_version, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      a.id, a.email, a.email, a.name, hash, a.role, 'active', a.goal, 'en', 'UTC', a.role === 'learner' ? null : now, '2026.12', now, now,
    )
    await run(db, `INSERT OR IGNORE INTO user_preferences (user_id, updated_at) VALUES (?, ?)`, a.id, now)
  }
}
