// First-time onboarding wizard — /onboarding
import { api, esc, icon, loadSession, navigate, setPageTitle, state, toast } from '../core.js'

const STEPS = ['goal', 'time', 'modality', 'access', 'consent']

export async function renderOnboarding({ root, query, seq }) {
  setPageTitle('Set up')
  let prefs = state.prefs || (await api('/users/me/preferences')).preferences
  let step = 0
  let goal = state.user?.goal || ''
  let exploreWithoutGoal = false
  const draft = { daily_minutes: prefs.daily_minutes, available_days: prefs.available_days, default_modality: prefs.default_modality, default_duration_tier: prefs.default_duration_tier, execution_mode: prefs.execution_mode, reduced_motion: prefs.reduced_motion, captions_enabled: prefs.captions_enabled, transcript_default: prefs.transcript_default, high_contrast: prefs.high_contrast, text_scale: prefs.text_scale, notification_consent: prefs.notification_consent, notification_frequency: prefs.notification_frequency }
  const next = query.next ? String(query.next) : null

  draw()

  function draw() {
    if (seq !== undefined && !document.contains(root)) return
    if (seq !== undefined && root.querySelector('#ob') === null && root.dataset.routed) return
    root.dataset.routed = '1'
    const s = STEPS[step]
    root.innerHTML = shell(step, bodyFor(s))
    bind()
  }

  function shell(stepIndex, body) {
    const total = STEPS.length
    return `<div class="mk-header" style="position:static">
      <span class="row gap-2"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="brand-name">Tessel</span></span>
      <span class="mono muted">Step ${stepIndex + 1} of ${total}</span>
    </div>
    <main class="main" id="main" style="max-width:760px;margin:0 auto;padding-top:32px">
      <div id="ob">
        <div class="stepper" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<span class="dot ${i < stepIndex ? 'done' : i === stepIndex ? 'now' : ''}"></span>`).join('')}</div>
        ${body}
      </div>
    </main>`
  }

  function bodyFor(s) {
    if (s === 'goal') {
      return `<p class="eyebrow">First, a direction</p>
        <h1 style="margin:12px 0 10px">What do you want to get better at?</h1>
        <p class="lede" style="margin-bottom:24px">A sentence is enough. It shapes what Tessel recommends — you can change it later in Profile.</p>
        <div class="field">
          <label for="goal">Your goal</label>
          <textarea class="textarea" id="goal" maxlength="300" placeholder="e.g. Remember what I read. Or: understand how compound interest really works.">${esc(goal)}</textarea>
        </div>
        <label class="row gap-2 small" style="margin-top:14px;cursor:pointer"><input type="checkbox" id="nog" ${exploreWithoutGoal ? 'checked' : ''}> I'd rather explore without a goal for now</label>
        <div class="row" style="justify-content:flex-end;margin-top:28px"><button class="btn btn-accent btn-lg" id="next">Continue ${icon('arrowRight', 18)}</button></div>`
    }
    if (s === 'time') {
      return `<p class="eyebrow">Your week</p>
        <h1 style="margin:12px 0 10px">How much time can you give this on a typical day?</h1>
        <p class="lede" style="margin-bottom:20px">Be honest rather than ambitious. A floor you actually hit beats a goal you skip.</p>
        <div class="choice-grid" role="group" aria-label="Daily minutes">
          ${[5, 10, 15, 20, 30, 45].map((m) => `<button type="button" class="choice" data-min="${m}" aria-pressed="${draft.daily_minutes === m}"><span class="choice-title">${m} min</span><span class="choice-sub">${m <= 10 ? 'A quick daily habit' : m <= 20 ? 'A solid session' : 'Deep work'}</span></button>`).join('')}
        </div>
        <div class="field" style="margin-top:22px">
          <span class="label">Which days?</span>
          <div class="row row-wrap gap-2" id="days" role="group" aria-label="Available days">
            ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => `<button type="button" class="chip" data-day="${i + 1}" aria-pressed="${(draft.available_days || []).includes(i + 1)}">${d}</button>`).join('')}
          </div>
        </div>
        <div class="field" style="margin-top:22px">
          <span class="label">Preferred session length</span>
          <div class="choice-grid" role="group" aria-label="Preferred duration tier">
            ${[['nano', 'Nano', '2 min · one idea'], ['quick', 'Quick', '5 min · one cluster'], ['standard', 'Standard', '10 min · one sub-topic']].map(([id, t, sub]) => `<button type="button" class="choice" data-tier="${id}" aria-pressed="${draft.default_duration_tier === id}"><span class="choice-title">${t}</span><span class="choice-sub">${sub}</span></button>`).join('')}
          </div>
        </div>
        <div class="row" style="justify-content:space-between;margin-top:28px"><button class="btn btn-ghost" id="back">${icon('arrowLeft', 18)} Back</button><button class="btn btn-accent btn-lg" id="next">Continue ${icon('arrowRight', 18)}</button></div>`
    }
    if (s === 'modality') {
      return `<p class="eyebrow">How you like to learn</p>
        <h1 style="margin:12px 0 10px">Pick a default way in. You can switch per session — or mid-lesson.</h1>
        <p class="lede" style="margin-bottom:20px">All three teach the same objective. Choose the one that fits where you'll be.</p>
        <div class="choice-grid" role="group" aria-label="Default modality">
          ${[['audio', 'Audio', 'Listen + read the transcript', 'headphones'], ['video', 'Video', 'Watch a captioned explainer', 'video'], ['picture', 'Picture', 'Flip through diagram cards', 'image'], ['agent_decides', 'Let Tessel decide', 'Best fit for the moment', 'sparkle']].map(([id, t, sub, ic]) => `<button type="button" class="choice" data-mod="${id}" aria-pressed="${draft.default_modality === id}"><span class="choice-title">${icon(ic, 18)} ${t}</span><span class="choice-sub">${sub}</span></button>`).join('')}
        </div>
        <div class="field" style="margin-top:22px">
          <span class="label">How should Tessel work with you?</span>
          <div class="choice-grid" role="group" aria-label="Execution mode">
            ${[['user_driven', 'I drive', 'You pick topic, time and modality'], ['hybrid', 'Co-pilot', 'Agents propose, you approve'], ['agent_driven', 'Agent-driven', 'Agents plan; you can stop or edit anytime']].map(([id, t, sub]) => `<button type="button" class="choice" data-mode="${id}" aria-pressed="${draft.execution_mode === id}"><span class="choice-title">${t}</span><span class="choice-sub">${sub}</span></button>`).join('')}
          </div>
        </div>
        <div class="row" style="justify-content:space-between;margin-top:28px"><button class="btn btn-ghost" id="back">${icon('arrowLeft', 18)} Back</button><button class="btn btn-accent btn-lg" id="next">Continue ${icon('arrowRight', 18)}</button></div>`
    }
    if (s === 'access') {
      const row = (id, title, sub) => `<div class="setting-row"><div><div class="lbl">${title}</div><div class="sub">${sub}</div></div><label class="toggle"><input type="checkbox" data-pref="${id}" ${draft[id] ? 'checked' : ''}><span class="toggle-track"></span><span class="sr-only">${title}</span></label></div>`
      return `<p class="eyebrow">Accessibility</p>
        <h1 style="margin:12px 0 10px">Make it comfortable to use.</h1>
        <p class="lede" style="margin-bottom:20px">Applied immediately and across every screen. Adjust any time in Profile.</p>
        <div class="card card-pad">
          ${row('captions_enabled', 'Captions on video', 'Show synchronized captions by default.')}
          ${row('transcript_default', 'Transcript open by default', 'Keep the text panel visible in the player.')}
          ${row('reduced_motion', 'Reduce motion', 'Use static cards instead of animated scenes and transitions.')}
          ${row('high_contrast', 'High contrast', 'Stronger borders and text contrast throughout.')}
          <div class="setting-row"><div><div class="lbl">Text size</div><div class="sub">Scale the whole interface.</div></div>
            <div class="row gap-2"><button class="btn btn-soft btn-sm" data-scale="-1" aria-label="Smaller text">A−</button><span class="mono" id="scale-val" style="min-width:44px;text-align:center">${Math.round(draft.text_scale * 100)}%</span><button class="btn btn-soft btn-sm" data-scale="1" aria-label="Larger text">A+</button></div>
          </div>
        </div>
        <div class="row" style="justify-content:space-between;margin-top:28px"><button class="btn btn-ghost" id="back">${icon('arrowLeft', 18)} Back</button><button class="btn btn-accent btn-lg" id="next">Continue ${icon('arrowRight', 18)}</button></div>`
    }
    // consent
    return `<p class="eyebrow">Almost there</p>
      <h1 style="margin:12px 0 10px">One last thing — when may we nudge you?</h1>
      <p class="lede" style="margin-bottom:20px">Spaced recall works best when a review arrives right as you'd start to forget. You decide whether we remind you.</p>
      <div class="card card-pad">
        <div class="setting-row"><div><div class="lbl">Recall reminders</div><div class="sub">Reminders only fire for reviews that are actually due. No marketing.</div></div>
          <label class="toggle"><input type="checkbox" id="consent" ${draft.notification_consent ? 'checked' : ''}><span class="toggle-track"></span><span class="sr-only">Recall reminders</span></label></div>
        <div class="setting-row"><div><div class="lbl">Frequency</div><div class="sub">Recall-only means a nudge only when a review is due.</div></div>
          <select class="select" id="freq" style="width:auto" ${draft.notification_consent ? '' : 'disabled'}>
            ${[['recall_only', 'Recall only'], ['daily', 'Daily digest'], ['weekly', 'Weekly digest'], ['off', 'Off']].map(([v, l]) => `<option value="${v}" ${draft.notification_frequency === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></div>
      </div>
      <div class="notice" style="margin-top:18px">${icon('info', 17)}<span>If reminders are off, due reviews still appear on your Home dashboard — we just won't send anything to you.</span></div>
      <div class="row" style="justify-content:space-between;margin-top:28px"><button class="btn btn-ghost" id="back">${icon('arrowLeft', 18)} Back</button><button class="btn btn-accent btn-lg" id="finish">Enter Tessel ${icon('arrowRight', 18)}</button></div>`
  }

  function bind() {
    const ob = root.querySelector('#ob')
    ob.querySelectorAll('[data-min]').forEach((b) => b.addEventListener('click', () => { draft.daily_minutes = Number(b.dataset.min); ob.querySelectorAll('[data-min]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))) }))
    ob.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => {
      const d = Number(b.dataset.day)
      const set = new Set(draft.available_days || [])
      if (set.has(d)) set.delete(d); else set.add(d)
      draft.available_days = [...set].sort()
      b.setAttribute('aria-pressed', String(set.has(d)))
    }))
    ob.querySelectorAll('[data-tier]').forEach((b) => b.addEventListener('click', () => { draft.default_duration_tier = b.dataset.tier; ob.querySelectorAll('[data-tier]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))) }))
    ob.querySelectorAll('[data-mod]').forEach((b) => b.addEventListener('click', () => { draft.default_modality = b.dataset.mod; ob.querySelectorAll('[data-mod]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))) }))
    ob.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { draft.execution_mode = b.dataset.mode; ob.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))) }))
    ob.querySelectorAll('[data-pref]').forEach((el) => el.addEventListener('change', () => { draft[el.dataset.pref] = el.checked }))
    ob.querySelectorAll('[data-scale]').forEach((b) => b.addEventListener('click', () => {
      const next = Math.min(2, Math.max(0.8, Math.round((draft.text_scale + Number(b.dataset.scale) * 0.1) * 10) / 10))
      draft.text_scale = next
      document.documentElement.style.setProperty('--text-scale', String(next))
      ob.querySelector('#scale-val').textContent = Math.round(next * 100) + '%'
    }))
    ob.querySelector('#consent')?.addEventListener('change', (e) => {
      draft.notification_consent = e.target.checked
      const f = ob.querySelector('#freq')
      if (f) f.disabled = !e.target.checked
    })
    ob.querySelector('#freq')?.addEventListener('change', (e) => { draft.notification_frequency = e.target.value })
    ob.querySelector('#back')?.addEventListener('click', () => { if (step > 0) { step--; draw() } })
    ob.querySelector('#next')?.addEventListener('click', async () => {
      if (STEPS[step] === 'goal') {
        goal = (ob.querySelector('#goal')?.value || '').trim()
        exploreWithoutGoal = !!ob.querySelector('#nog')?.checked
        if (!goal && !exploreWithoutGoal) { toast('Write a short goal, or tick “explore without a goal”.', 'warn'); return }
      }
      if (STEPS[step] === 'time') {
        // persist as we go, idempotently
        try {
          const saved = await api('/users/me/preferences', { method: 'PUT', body: { daily_minutes: draft.daily_minutes, available_days: draft.available_days, default_duration_tier: draft.default_duration_tier } })
          prefs = saved.preferences
        } catch (e) { /* non-blocking during wizard */ }
      }
      if (STEPS[step] === 'modality') {
        try {
          const saved = await api('/users/me/preferences', { method: 'PUT', body: { default_modality: draft.default_modality, execution_mode: draft.execution_mode } })
          prefs = saved.preferences
        } catch {}
      }
      if (STEPS[step] === 'access') {
        try {
          const saved = await api('/users/me/preferences', { method: 'PUT', body: { captions_enabled: draft.captions_enabled, transcript_default: draft.transcript_default, reduced_motion: draft.reduced_motion, high_contrast: draft.high_contrast, text_scale: draft.text_scale } })
          prefs = saved.preferences
        } catch {}
      }
      step = Math.min(STEPS.length - 1, step + 1)
      draw()
    })
    ob.querySelector('#finish')?.addEventListener('click', async () => {
      const btn = ob.querySelector('#finish')
      btn.disabled = true
      btn.textContent = 'Setting up…'
      try {
        await api('/users/me/preferences', { method: 'PUT', body: { notification_consent: draft.notification_consent, notification_frequency: draft.notification_consent ? draft.notification_frequency : 'off' } }).catch(() => {})
        await api('/onboarding/complete', { method: 'POST', body: { goal, explore_without_goal: exploreWithoutGoal, sections: draft } })
        await loadSession()
        navigate(next && next.startsWith('/') ? next : '/home')
      } catch (e) {
        toast(e.message || 'Could not save your setup. Try again.', 'err')
        btn.disabled = false
        btn.innerHTML = 'Enter Tessel ' + icon('arrowRight', 18)
      }
    })
  }
}
