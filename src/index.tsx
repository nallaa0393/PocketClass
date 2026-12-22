import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { ensureSchema, seedAccounts } from './server/db'
import { hashPassword } from './server/auth'
import { seedLibrary } from './server/library'
import { loadUser, type AppEnv } from './server/auth'
import { authRoutes } from './server/routes/auth'
import { topicRoutes } from './server/routes/topics'
import { sessionRoutes } from './server/routes/sessions'
import { libraryRoutes } from './server/routes/library'
import { adminRoutes } from './server/routes/admin'
import { authorRoutes, syncAuthoredTopics } from './server/routes/author'
import { SPA_SHELL } from './shell'

const app = new Hono<AppEnv>()

app.use('*', logger())
app.use('/v1/*', cors({ origin: (origin) => origin ?? '*', credentials: true, allowHeaders: ['Content-Type', 'Idempotency-Key', 'If-Match'], allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] }))

// ---- boot: schema + approved library (idempotent, once per isolate) ----
let booted: Promise<void> | null = null
function boot(db: D1Database): Promise<void> {
  if (!booted) {
    booted = (async () => {
      await ensureSchema(db)
      await seedLibrary(db)
      await seedAccounts(db, hashPassword)
      await syncAuthoredTopics(db).catch((err) => console.error('sync_authored_topics', err?.message))
    })().catch((err) => {
      booted = null
      throw err
    })
  }
  return booted
}

app.use('/v1/*', async (c, next) => {
  await boot(c.env.DB)
  await next()
})
app.use('/v1/*', loadUser)

// ---- API ----
const api = new Hono<AppEnv>()
api.route('/', authRoutes)
api.route('/', topicRoutes)
api.route('/', sessionRoutes)
api.route('/', libraryRoutes)
api.route('/author', authorRoutes)
api.route('/admin', adminRoutes)

api.onError((err, c) => {
  console.error('api_error', err?.message, err?.stack)
  return c.json(
    {
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side. Your progress is saved.' },
      code: 'INTERNAL_ERROR',
      status: 500,
      request_id: c.get('requestId') ?? null,
    },
    500,
  )
})

api.notFound((c) =>
  c.json(
    {
      error: { code: 'NOT_FOUND', message: `No route for ${c.req.method} ${new URL(c.req.url).pathname}` },
      code: 'NOT_FOUND',
      status: 404,
      request_id: c.get('requestId') ?? null,
    },
    404,
  ),
)

app.route('/v1', api)
app.route('/api', api)

// ---- health ----
app.get('/healthz', async (c) => {
  await boot(c.env.DB)
  return c.json({ ok: true, service: 'tessel', time: new Date().toISOString() })
})

// ---- SPA shell for every other GET ----
app.get('*', async (c) => {
  const path = new URL(c.req.url).pathname
  if (path.startsWith('/v1') || path.startsWith('/api') || path.startsWith('/static/')) {
    return c.notFound()
  }
  return c.html(SPA_SHELL)
})

export default app
