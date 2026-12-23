// Sign in / create account — /auth
import { api, esc, icon, loadSession, navigate, setPageTitle, state, toast } from '../core.js'

const aside = `
  <aside class="auth-aside">
    <a href="/welcome" data-link class="row gap-2" style="color:inherit">
      <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="brand-name">Tessel</span>
    </a>
    <div style="position:relative;z-index:1">
      <p class="eyebrow" style="color:rgba(246,242,233,.5)">Micro-learning</p>
      <h2 class="display" style="font-size:clamp(1.9rem,3vw,2.7rem);margin:14px 0 16px;color:var(--paper)">One idea at a time,<br><em style="color:#e59a71;font-style:italic">then a check.</em></h2>
      <p style="color:rgba(246,242,233,.68);max-width:36ch;line-height:1.55">Every lesson ends with a recall question, because doing the retrieval is what makes it stick.</p>
    </div>
    <p class="small" style="color:rgba(246,242,233,.45);position:relative;z-index:1">Your progress stays yours. Export or delete it any time from Profile.</p>
  </aside>`

export async function renderAuth({ root, query, seq }) {
  setPageTitle('Sign in')
  let mode = query.mode === 'register' ? 'register' : 'login'
  // Guards send `returnTo`, the author/admin sign-in links send `next` — accept both.
  const nextRaw = query.next || query.returnTo
  const next = nextRaw && String(nextRaw).startsWith('/') ? String(nextRaw) : null

  root.innerHTML = `<div class="auth-wrap">
    ${aside}
    <main class="auth-body" id="main">
      <div class="auth-form" id="auth-form" aria-live="polite"></div>
    </main>
  </div>`

  const host = root.querySelector('#auth-form')
  draw()

  function draw() {
    if (seq !== undefined && !document.contains(host)) return
    if (mode === 'mfa') {
      drawMfa()
      return
    }
    host.innerHTML = `
      <div class="tabs" role="tablist" aria-label="Account">
        <button role="tab" aria-selected="${mode === 'login'}" data-mode="login">Sign in</button>
        <button role="tab" aria-selected="${mode === 'register'}" data-mode="register">Create account</button>
      </div>
      <h1 style="font-size:2rem;margin-bottom:8px">${mode === 'login' ? 'Welcome back.' : 'Start with one lesson.'}</h1>
      <p class="muted" style="margin-bottom:24px;font-size:.95rem">${mode === 'login' ? 'Pick up where you left off.' : 'Two minutes to set up. No card, no ads.'}</p>
      <form id="f" novalidate class="stack stack-4">
        ${mode === 'register' ? `<div class="field"><label for="name">What should we call you?</label><input class="input" id="name" name="display_name" autocomplete="name" maxlength="80" required placeholder="e.g. Sam Rivera"></div>` : ''}
        <div class="field"><label for="email">Email</label><input class="input" id="email" name="email" type="email" autocomplete="email" required placeholder="you@example.com"></div>
        <div class="field">
          <label for="password">Password</label>
          <div style="position:relative">
            <input class="input" id="password" name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required minlength="8" placeholder="${mode === 'login' ? 'Your password' : 'At least 8 characters'}" style="padding-right:46px">
            <button type="button" class="btn-raw" id="reveal" aria-label="Show password" style="position:absolute;right:8px;top:50%;transform:translateY(-50%)">${icon('eye', 18)}</button>
          </div>
          ${mode === 'register' ? '<p class="hint">We check common and breached passwords — pick something unique.</p>' : ''}
        </div>
        <div id="err" aria-live="assertive"></div>
        <button class="btn btn-accent btn-lg btn-block" type="submit" id="submit">${mode === 'login' ? 'Sign in' : 'Create account'} ${icon('arrowRight', 18)}</button>
      </form>
      <div class="divider-or">or</div>
      <div class="stack stack-2">
        <button class="btn btn-white btn-block" type="button" data-oauth="google">${icon('shield', 18)} Continue with Google</button>
        <button class="btn btn-white btn-block" type="button" data-oauth="github">${icon('key', 18)} Continue with GitHub</button>
      </div>
      <p class="tiny muted" style="margin-top:20px;text-align:center">By continuing you agree to Tessel's privacy summary. We never sell your data.</p>
    `

    host.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; draw() }))
    host.querySelector('#reveal')?.addEventListener('click', () => {
      const p = host.querySelector('#password')
      const show = p.type === 'password'
      p.type = show ? 'text' : 'password'
      host.querySelector('#reveal').setAttribute('aria-label', show ? 'Hide password' : 'Show password')
    })
    host.querySelectorAll('[data-oauth]').forEach((b) => b.addEventListener('click', () => {
      toast('SSO providers are not connected in this deployment. Use email and password.', 'warn')
    }))

    const form = host.querySelector('#f')
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const errHost = host.querySelector('#err')
      errHost.innerHTML = ''
      const fd = new FormData(form)
      const email = String(fd.get('email') || '').trim()
      const password = String(fd.get('password') || '')
      if (!email || !password || (mode === 'register' && !String(fd.get('display_name') || '').trim())) {
        errHost.innerHTML = `<div class="error-box" role="alert">${icon('alert', 18)}<span>Fill in every field to continue.</span></div>`
        return
      }
      if (mode === 'register' && password.length < 8) {
        errHost.innerHTML = `<div class="error-box" role="alert">${icon('alert', 18)}<span>Use at least 8 characters for your password.</span></div>`
        return
      }
      const btn = host.querySelector('#submit')
      btn.disabled = true
      btn.innerHTML = 'Working…'
      try {
        const payload = mode === 'login'
          ? { email, password, device: deviceLabel() }
          : { email, password, display_name: String(fd.get('display_name') || '').trim(), device: deviceLabel() }
        const data = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body: payload })
        if (data.mfa_required) {
          mfa = { challengeId: data.challenge_id }
          mode = 'mfa'
          draw()
          return
        }
        await loadSession()
        const role = state.user?.role
        if (data.onboarding_required || state.onboarding) {
          navigate(next ? `/onboarding?next=${encodeURIComponent(next)}` : '/onboarding')
        } else if (next && next.startsWith('/')) {
          navigate(next)
        } else if (role === 'author') {
          // Authors land in the author studio; super admins keep the admin console.
          navigate('/author/dashboard')
        } else {
          navigate('/home')
        }
      } catch (err) {
        btn.disabled = false
        btn.innerHTML = (mode === 'login' ? 'Sign in' : 'Create account') + ' ' + icon('arrowRight', 18)
        errHost.innerHTML = `<div class="error-box" role="alert">${icon('alert', 18)}<span>${esc(err.message || 'Could not sign in. Try again.')}</span></div>`
      }
    })
  }

  let mfa = null
  function drawMfa() {
    host.innerHTML = `
      <button class="btn-raw row gap-1 small" id="back" style="margin-bottom:18px">${icon('arrowLeft', 16)} Back</button>
      <h1 style="font-size:2rem;margin-bottom:8px">One more step.</h1>
      <p class="muted" style="margin-bottom:20px;font-size:.95rem">Enter the 6-digit code from your authenticator app.</p>
      <form id="mfa-f" class="stack stack-4" novalidate>
        <div class="field">
          <label for="code">Verification code</label>
          <input class="input" id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="000000" style="font-family:var(--mono);letter-spacing:.3em;font-size:1.3rem;text-align:center" autofocus>
        </div>
        <div id="mfa-err" aria-live="assertive"></div>
        <button class="btn btn-accent btn-lg btn-block" type="submit">Verify</button>
      </form>`
    host.querySelector('#back').addEventListener('click', () => { mode = 'login'; draw() })
    host.querySelector('#mfa-f').addEventListener('submit', async (e) => {
      e.preventDefault()
      const code = host.querySelector('#code').value.trim()
      const errHost = host.querySelector('#mfa-err')
      try {
        await api('/auth/mfa/verify', { method: 'POST', body: { challenge_id: mfa.challengeId, code } })
        await loadSession()
        navigate(state.onboarding ? '/onboarding' : '/home')
      } catch (err) {
        errHost.innerHTML = `<div class="error-box" role="alert">${icon('alert', 18)}<span>${esc(err.message)}</span></div>`
      }
    })
  }
}

function deviceLabel() {
  const ua = navigator.userAgent || ''
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS device'
  if (/Android/.test(ua)) return 'Android device'
  if (/Macintosh/.test(ua)) return 'Mac browser'
  if (/Windows/.test(ua)) return 'Windows browser'
  return 'Browser'
}
