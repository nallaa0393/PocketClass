// Entry point: bootstraps session state, registers every route, starts the router.
import { router, renderRoute, navigate, loadSession, state, setPageTitle, icon } from './core.js'
import { renderWelcome } from './views/welcome.js'
import { renderAuth } from './views/auth.js'
import { renderOnboarding } from './views/onboarding.js'
import { renderHome } from './views/home.js'
import { renderExplore } from './views/explore.js'
import { renderCurriculum } from './views/curriculum.js'
import { renderSetup, renderCheckpoint, renderSummary } from './views/session-flow.js'
import { renderPlayer } from './views/player.js'
import { renderLibrary, renderProfile } from './views/account.js'
import { renderAdminLogin, renderAdmin } from './views/admin.js'
import { renderAuthorLogin, renderAuthorDashboard, renderAuthorCreate, renderAuthorCourse } from './views/author.js'

/** Wraps a view so it requires an authenticated session. */
function guarded(fn) {
  return async (ctx) => {
    if (!state.authed) {
      await loadSession()
    }
    if (!state.authed) {
      const returnTo = encodeURIComponent(ctx.path)
      navigate(`/auth?returnTo=${returnTo}`, { replace: true })
      return
    }
    return fn(ctx)
  }
}

router.register('/', async ({ root }) => {
  if (!state.authed) await loadSession()
  navigate(state.authed ? (state.onboarding ? '/onboarding' : '/home') : '/welcome', { replace: true })
})
router.register('/welcome', renderWelcome)
router.register('/auth', renderAuth)
router.register('/onboarding', guarded(renderOnboarding))
router.register('/home', guarded(renderHome))
router.register('/explore', guarded(renderExplore))
router.register('/curriculum/:topicId', guarded(renderCurriculum))
router.register('/session/:sessionId/setup', guarded(renderSetup))
router.register('/session/:sessionId/play', guarded(renderPlayer))
router.register('/session/:sessionId/checkpoint', guarded(renderCheckpoint))
router.register('/session/:sessionId/summary', guarded(renderSummary))
router.register('/library', guarded(renderLibrary))
router.register('/profile', guarded(renderProfile))

// Author studio (author + super_admin only)
router.register('/author/login', renderAuthorLogin)
router.register('/author', async ({ root }) => navigate('/author/dashboard', { replace: true }))
router.register('/author/dashboard', guarded(renderAuthorDashboard))
router.register('/author/courses/new', guarded(renderAuthorCreate))
router.register('/author/courses/:courseId', guarded(renderAuthorCourse))

// Admin
router.register('/admin/login', renderAdminLogin)
router.register('/admin', async ({ root }) => navigate('/admin/dashboard', { replace: true }))
router.register('/admin/dashboard', guarded(renderAdmin('dashboard')))
router.register('/admin/topics', guarded(renderAdmin('topics')))
router.register('/admin/moderation', guarded(renderAdmin('moderation')))
router.register('/admin/agents', guarded(renderAdmin('agents')))
router.register('/admin/users', guarded(renderAdmin('users')))
router.register('/admin/audit-logs', guarded(renderAdmin('audit')))

// Offline / online banner state
window.addEventListener('online', () => { state.offline = false; document.documentElement.classList.remove('is-offline') })
window.addEventListener('offline', () => { state.offline = true; document.documentElement.classList.add('is-offline') })

async function start() {
  try {
    await loadSession()
  } catch (e) { /* rendered views handle anonymous state */ }
  if (!location.pathname || location.pathname === '/index.html') {
    history.replaceState(null, '', state.authed ? '/home' : '/welcome')
  }
  await renderRoute()
}

start()

// Expose a tiny debug surface for the console (no secrets).
window.__tessel = { state, navigate, icon }
