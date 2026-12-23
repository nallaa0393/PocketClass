// ---------------------------------------------------------------------------
// Tessel client core — API client, router, icons, shell chrome, small helpers.
// ---------------------------------------------------------------------------

export const state = {
  user: null,
  prefs: null,
  authed: false,
  onboarding: false,
  current: null,
  offline: typeof navigator !== 'undefined' && navigator.onLine === false,
}

// ---- tiny DOM helpers ------------------------------------------------------
export const $ = (sel, root = document) => root.querySelector(sel)
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function attr(v) {
  return esc(v).replace(/\n/g, ' ')
}

export function fmtMin(seconds) {
  const s = Math.round(Number(seconds) || 0)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const r = s % 60
  if (m >= 60) {
    const h = Math.floor(m / 60)
    return `${h}h ${m % 60}m`
  }
  return r ? `${m}m ${r}s` : `${m}m`
}

export function mmss(ms) {
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function timeAgo(iso) {
  if (!iso) return ''
  const d = new Date(iso).getTime()
  const diff = Date.now() - d
  const mins = Math.round(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.round(hrs / 24)
  if (days < 30) return `${days}d ago`
  return new Date(iso).toLocaleDateString()
}

export function dueLabel(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const diff = d.getTime() - Date.now()
  if (diff <= 0) return 'due now'
  const mins = Math.round(diff / 60000)
  if (mins < 60) return `in ${mins}m`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `in ${hrs}h`
  return `in ${Math.round(hrs / 24)}d`
}

export function initials(name) {
  return String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || '?'
}

export function hueOf(topicId) {
  let h = 0
  const s = String(topicId || '')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360
  return (h % 60) + 20
}

export const debounce = (fn, ms = 250) => {
  let t
  return (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
}

// ---- icons -----------------------------------------------------------------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  library: '<path d="M4 19.5V5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v14.5"/><path d="M4 19.5h14"/><path d="M7 8h8M7 12h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5z"/>',
  check: '<path d="m4.5 12.5 5 5 10-11"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  volume: '<path d="M4 9.5h3l5-4v13l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  captions: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M8 10.5c-.8-.8-2.5-.6-2.5 1.5s1.7 2.3 2.5 1.5M15 10.5c-.8-.8-2.5-.6-2.5 1.5s1.7 2.3 2.5 1.5"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.8-1.1 1.6"/><circle cx="12" cy="17" r=".8" fill="currentColor"/>',
  flame: '<path d="M12 3s5 4.5 5 9a5 5 0 0 1-10 0c0-1.5.6-2.8 1.5-3.8.3 1.3 1 2 1.9 2.3C10.1 8.2 11 5.4 12 3z"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
  edit: '<path d="M4 20h4l11-11-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  download: '<path d="M12 4v11M7.5 11 12 15.5 16.5 11"/><path d="M4.5 19.5h15"/>',
  bookmark: '<path d="M6.5 4h11v17l-5.5-4-5.5 4z"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.6"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.6"/>',
  video: '<rect x="3" y="6" width="12.5" height="12" rx="2.5"/><path d="m15.5 10.5 5-3v9l-5-3z"/>',
  image: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5"/>',
  star: '<path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.8l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  shield: '<path d="M12 3 5 6v5.5c0 4.2 2.9 7.9 7 9.5 4.1-1.6 7-5.3 7-9.5V6z"/><path d="m9 12 2.2 2.2L15 10"/>',
  activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
  users: '<circle cx="9" cy="8" r="3.4"/><path d="M2.5 20c0-3.4 2.9-5.5 6.5-5.5s6.5 2.1 6.5 5.5"/><path d="M16 5.2a3.2 3.2 0 0 1 0 6.2M18 14.8c2.2.6 3.5 2.3 3.5 5.2"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  logs: '<path d="M5 4h14v16H5z"/><path d="M9 8.5h6M9 12h6M9 15.5h4"/>',
  refresh: '<path d="M19 12a7 7 0 1 1-2.2-5.1"/><path d="M19.5 4.5v4h-4"/>',
  alert: '<path d="M12 4 3 20h18z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.3" r=".7" fill="currentColor"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="8" r=".8" fill="currentColor"/>',
  chevronRight: '<path d="m9 5.5 7 6.5-7 6.5"/>',
  chevronDown: '<path d="m5.5 9 6.5 7 6.5-7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  logOut: '<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4M18 12H9"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M4.6 7.5l2.2 1.3M17.2 15.2l2.2 1.3M4.6 16.5l2.2-1.3M17.2 8.8l2.2-1.3"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  text: '<path d="M5 6h14M12 6v13M8.5 19h7"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  rewind: '<path d="M11 12 4 7v10zM20 12l-7-5v10z"/>',
  forward: '<path d="m13 12 7-5v10zM4 12l7-5v10z"/>',
  stepBack: '<path d="M18 6v12l-8-6zM6 6v12"/>',
  stepFwd: '<path d="M6 6v12l8-6zM18 6v12"/>',
  note: '<path d="M5 4h14v12l-4 4H5z"/><path d="M9 9h6M9 13h4"/>',
  zap: '<path d="M13 3 5 13.5h5.5L10 21l8-10.5h-5.5z"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16.5 6.5 19 9M14 9l2 2"/>',
  wifiOff: '<path d="M4 4l16 16"/><path d="M8.5 15.5a5 5 0 0 1 4-1.4M5.5 12a10 10 0 0 1 3-2M2.5 8.5a15 15 0 0 1 4.5-2.8M14 6.4a15 15 0 0 1 7.5 2.1M13 12a10 10 0 0 1 5.5 3"/><circle cx="12" cy="19" r=".8" fill="currentColor"/>',
  downloadDone: '<path d="M12 4v11M7.5 11 12 15.5 16.5 11"/><path d="M4.5 19.5h15"/><path d="m9 18 2 2 4-4"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 13.5V20H4V6h6.5"/>',
  minus: '<path d="M5 12h14"/>',
}

export function icon(name, size = 18, cls = '') {
  const p = P[name] || P.info
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`
}

// ---- HTTP ------------------------------------------------------------------
export class ApiError extends Error {
  constructor(message, status, code, data) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

export async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' }
  if (opts.body !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(opts.body)
  }
  if (opts.headers) Object.assign(init.headers, opts.headers)
  let res
  try {
    res = await fetch('/v1' + path, init)
  } catch (e) {
    const err = new ApiError('You appear to be offline. Your progress is kept and will sync when you reconnect.', 0, 'OFFLINE', null)
    throw err
  }
  let data = null
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('json')) {
    try { data = await res.json() } catch {}
  }
  if (!res.ok) {
    const e = data?.error || data || {}
    throw new ApiError(e.message || `Request failed (${res.status})`, res.status, e.code || data?.code || 'ERROR', data)
  }
  return data
}

// ---- toasts ----------------------------------------------------------------
export function toast(message, kind = '') {
  const host = $('#toasts')
  if (!host) return
  const el = document.createElement('div')
  el.className = 'toast ' + kind
  el.setAttribute('role', kind === 'err' ? 'alert' : 'status')
  const ic = kind === 'err' ? 'alert' : kind === 'warn' ? 'alert' : kind === 'ok' ? 'check' : 'info'
  el.innerHTML = `${icon(ic, 17)}<span>${esc(message)}</span>`
  host.appendChild(el)
  setTimeout(() => {
    el.classList.add('leaving')
    setTimeout(() => el.remove(), 220)
  }, 3600)
}

// ---- modal -----------------------------------------------------------------
let modalCloser = null
export function openModal(html, { wide = false, onMount, label = 'Dialog' } = {}) {
  const root = $('#modal-root')
  root.innerHTML = `<div class="scrim" data-scrim><div class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(label)}">${html}</div></div>`
  const scrim = $('.scrim', root)
  const sheet = $('.sheet', root)
  const prevFocus = document.activeElement
  const close = () => {
    root.innerHTML = ''
    document.removeEventListener('keydown', onKey)
    modalCloser = null
    if (prevFocus && prevFocus.focus) prevFocus.focus()
    onClose?.()
  }
  let onClose = null
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close() }
    if (e.key === 'Tab') {
      const focusables = $$('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])', sheet).filter((el) => el.offsetParent !== null)
      if (!focusables.length) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
  }
  scrim.addEventListener('click', (e) => { if (e.target === scrim) close() })
  document.addEventListener('keydown', onKey)
  root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close))
  modalCloser = close
  const api = { close, setOnClose: (fn) => { onClose = fn }, el: sheet }
  if (onMount) onMount(sheet, api)
  requestAnimationFrame(() => {
    const auto = sheet.querySelector('[autofocus]') || sheet.querySelector('input,button,textarea')
    if (auto) auto.focus()
  })
  return api
}

export function confirmDialog({ title, body, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let decided = false
    const m = openModal(
      `<div class="sheet-head"><h3>${esc(title)}</h3></div>
       <p class="muted" style="margin-bottom:20px">${esc(body)}</p>
       <div class="row" style="justify-content:flex-end">
         <button class="btn btn-ghost" data-close>Cancel</button>
         <button class="btn ${danger ? 'btn-danger' : 'btn-accent'}" data-confirm>${esc(confirmLabel)}</button>
       </div>`,
    )
    m.setOnClose(() => { if (!decided) resolve(false) })
    $('[data-confirm]', m.el).addEventListener('click', () => { decided = true; m.close(); resolve(true) })
  })
}

// ---- router ----------------------------------------------------------------
const routes = []
export const router = {
  register(pattern, handler) {
    const keys = []
    const regex = new RegExp('^' + pattern.replace(/:[^/]+/g, (m) => { keys.push(m.slice(1)); return '([^/]+)' }) + '$')
    routes.push({ pattern, regex, keys, handler })
  },
  match(path) {
    for (const r of routes) {
      const m = path.match(r.regex)
      if (m) {
        const params = {}
        r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]) })
        return { ...r, params }
      }
    }
    return null
  },
}

export function navigate(path, { replace = false, state: st } = {}) {
  if (replace) history.replaceState(st ?? null, '', path)
  else history.pushState(st ?? null, '', path)
  renderRoute()
  window.scrollTo({ top: 0 })
}

export function currentPath() {
  return location.pathname + location.search
}

export function setPageTitle(title) {
  document.title = title ? `${title} · Tessel` : 'Tessel — learn something real in the time you have'
}

let scrollPositions = new Map()
let renderSeq = 0

export async function renderRoute() {
  const path = location.pathname.length > 1 ? location.pathname.replace(/\/+$/, '') : '/'
  const found = router.match(path)
  const root = $('#app')
  const seq = ++renderSeq
  if (!found) {
    root.innerHTML = notFoundView()
    setPageTitle('Not found')
    return
  }
  const query = Object.fromEntries(new URLSearchParams(location.search))
  if (window.__tesselCleanup) {
    try { window.__tesselCleanup() } catch {}
    window.__tesselCleanup = null
  }
  try {
    await found.handler({ params: found.params, query, root, path, seq })
  } catch (err) {
    if (seq !== renderSeq) return
    console.error(err)
    if (err?.status === 401) {
      navigate(`/auth?returnTo=${encodeURIComponent(path)}`, { replace: true })
      return
    }
    root.innerHTML = errorView(err)
  }
}

export function isCurrent(seq) {
  return seq === renderSeq
}

export function notFoundView() {
  return `<div class="mk-wrap" style="padding:80px 24px;max-width:640px">
    <p class="eyebrow">404</p>
    <h1 style="margin:16px 0">This page isn't part of the weave.</h1>
    <p class="lede">The address may be mistyped, or the page has moved.</p>
    <div class="row" style="margin-top:28px"><a class="btn btn-accent" href="/home" data-link>Go to Home</a></div>
  </div>`
}

export function errorView(err) {
  return `<div class="mk-wrap" style="padding:80px 24px;max-width:640px">
    <p class="eyebrow">Something went wrong</p>
    <h1 style="margin:16px 0">${esc(err?.message || 'Unexpected error')}</h1>
    <p class="lede">Your saved progress is untouched. Try again, or head back to the dashboard.</p>
    <div class="row" style="margin-top:28px">
      <button class="btn btn-accent" onclick="location.reload()">Try again</button>
      <a class="btn btn-ghost" href="/home" data-link>Home</a>
    </div>
  </div>`
}

// Global link interception for SPA navigation
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = e.target.closest('a[data-link]')
  if (!a) return
  const href = a.getAttribute('href')
  if (!href || href.startsWith('http') || href.startsWith('mailto:')) return
  e.preventDefault()
  navigate(href)
})

window.addEventListener('popstate', () => renderRoute())

// ---- learner shell ---------------------------------------------------------
export function shell({ active = '', content = '', navCount = 0, wide = false }) {
  const u = state.user || { display_name: 'You', email: '' }
  const links = [
    { id: 'home', href: '/home', label: 'Home', ic: 'home' },
    { id: 'explore', href: '/explore', label: 'Explore', ic: 'compass' },
    { id: 'library', href: '/library', label: 'Library', ic: 'library', count: navCount || null },
    { id: 'profile', href: '/profile', label: 'Profile', ic: 'user' },
  ]
  // Authors (and super admins) get a shortcut into the author studio.
  if (u.role === 'author' || u.role === 'super_admin') {
    links.push({ id: 'author', href: '/author/dashboard', label: 'Author studio', ic: 'edit' })
  }
  const navHtml = links
    .map((l) => `<a class="rail-link" href="${l.href}" data-link ${active === l.id ? 'aria-current="page"' : ''}>${icon(l.ic, 18)}<span>${l.label}</span>${l.count ? `<span class="count">${l.count}</span>` : ''}</a>`)
    .join('')
  const tabs = links
    .map((l) => `<a class="tab" href="${l.href}" data-link ${active === l.id ? 'aria-current="page"' : ''}>${icon(l.ic, 20)}<span>${l.label}</span></a>`)
    .join('')
  return `<div class="shell">
    <aside class="rail" aria-label="Primary">
      <a class="rail-brand" href="/home" data-link aria-label="Tessel home">
        <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span><span class="brand-name">Tessel</span><div class="brand-sub">Micro-learning</div></span>
      </a>
      <nav class="rail-nav" aria-label="Sections">${navHtml}</nav>
      <div class="rail-foot">
        <a class="rail-user" href="/profile" data-link>
          <span class="avatar" aria-hidden="true">${esc(initials(u.display_name))}</span>
          <span class="grow" style="min-width:0">
            <div class="small" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u.display_name)}</div>
            <div class="tiny muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u.email || '')}</div>
          </span>
        </a>
      </div>
    </aside>
    <main class="main" id="main" tabindex="-1"><div class="${wide ? 'main-wide' : 'main-narrow'}">${content}</div></main>
  </div>
  <nav class="tabbar" aria-label="Primary mobile">${tabs}</nav>`
}

export function bindShell(root) {
  const main = $('#main', root)
  if (main && !root.dataset.focusInit) {
    root.dataset.focusInit = '1'
  }
}

// ---- skeletons -------------------------------------------------------------
export function skeletonPage() {
  return `<div class="stack-5" aria-busy="true" aria-live="polite">
    <div class="skel" style="height:14px;width:120px"></div>
    <div class="skel" style="height:44px;width:60%"></div>
    <div class="skel" style="height:18px;width:80%"></div>
    <div class="skel" style="height:160px;width:100%;border-radius:22px;margin-top:12px"></div>
    <div class="skel" style="height:88px;width:100%;border-radius:14px"></div>
    <span class="sr-only">Loading</span>
  </div>`
}

// ---- misc UI pieces --------------------------------------------------------
export function avatarUrl(name) {
  return `<span class="avatar" aria-hidden="true">${esc(initials(name))}</span>`
}

export function emptyState({ icon: ic = 'compass', title, body, action = '' }) {
  return `<div class="empty">
    <div style="display:inline-grid;place-items:center;width:48px;height:48px;border-radius:14px;background:var(--paper-2);margin-bottom:12px">${icon(ic, 22)}</div>
    <h3>${esc(title)}</h3>
    <p class="muted small" style="max-width:44ch;margin:0 auto 16px">${esc(body)}</p>
    ${action}
  </div>`
}

export function spinner(label = 'Loading') {
  return `<span class="row gap-2 muted small"><span class="skel" style="width:14px;height:14px;border-radius:50%;display:inline-block"></span>${esc(label)}</span>`
}

export function errorBox(message) {
  return `<div class="error-box" role="alert">${icon('alert', 18)}<span>${esc(message)}</span></div>`
}

// ---- offline progress queue -------------------------------------------------
const QUEUE_KEY = 'tessel.queue'

export function readQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]') } catch { return [] }
}

export function writeQueue(items) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-200))) } catch {}
}

export function persistDisplayPrefs(prefs) {
  try {
    localStorage.setItem('tessel.prefs', JSON.stringify({
      reduced_motion: !!prefs.reduced_motion,
      high_contrast: !!prefs.high_contrast,
      text_scale: prefs.text_scale || 1,
    }))
    const r = document.documentElement
    r.classList.toggle('reduced-motion', !!prefs.reduced_motion)
    r.classList.toggle('high-contrast', !!prefs.high_contrast)
    r.style.setProperty('--text-scale', String(prefs.text_scale || 1))
  } catch {}
}

// ---- auth bootstrap -----------------------------------------------------------
export async function loadSession() {
  try {
    const data = await api('/auth/session')
    state.authed = !!data.authenticated
    state.user = data.user || null
    state.onboarding = !!data.onboarding_required
    if (state.authed) {
      try {
        const p = await api('/users/me/preferences')
        state.prefs = p.preferences
        persistDisplayPrefs(p.preferences)
      } catch {}
    }
    return data
  } catch {
    state.authed = false
    state.user = null
    return { authenticated: false }
  }
}

export async function logout() {
  try { await api('/auth/logout', { method: 'POST' }) } catch {}
  state.authed = false
  state.user = null
  state.prefs = null
  navigate('/welcome', { replace: true })
}

export function deviceId() {
  let id = null
  try { id = localStorage.getItem('tessel.device') } catch {}
  if (!id) {
    id = 'dev-' + Math.random().toString(36).slice(2, 10) + '-' + Date.now().toString(36)
    try { localStorage.setItem('tessel.device', id) } catch {}
  }
  return id
}
