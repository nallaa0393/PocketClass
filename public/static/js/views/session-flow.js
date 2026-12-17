// Session setup, recall checkpoint and summary views.
import { api, esc, icon, navigate, setPageTitle, state, shell, toast, fmtMin, errorBox, emptyState, openModal } from '../core.js'

const TIERS = [
  { id: 'nano', label: 'Nano', sec: 120, blurb: 'One idea, one question.' },
  { id: 'quick', label: 'Quick', sec: 300, blurb: 'One concept cluster.' },
  { id: 'standard', label: 'Standard', sec: 600, blurb: 'A full sub-topic.' },
  { id: 'deep', label: 'Deep', sec: 900, blurb: 'Deeper explanations.' },
  { id: 'mastery', label: 'Mastery', sec: 1200, blurb: 'Twenty-minute block.' },
]
const MODS = [
  { id: 'audio', label: 'Audio', sub: 'Listen with a synced transcript', ic: 'headphones' },
  { id: 'video', label: 'Video', sub: 'Captioned scene sequence', ic: 'video' },
  { id: 'picture', label: 'Picture', sub: 'Diagram card deck', ic: 'image' },
]
const MODES = [
  { id: 'user_driven', label: 'You drive', sub: 'You chose every setting.' },
  { id: 'hybrid', label: 'Co-pilot', sub: 'This plan is a proposal until you approve.' },
  { id: 'agent_driven', label: 'Agent-driven', sub: 'You can pause or override at any time.' },
]

// ---------------------------------------------------------------------------
// Setup — /session/:sessionId/setup
// ---------------------------------------------------------------------------
export async function renderSetup({ root, params, seq }) {
  setPageTitle('Session setup')
  let data
  try {
    data = await api(`/sessions/${params.sessionId}`)
  } catch (err) {
    if (err.status === 401) { navigate(`/auth?returnTo=/session/${params.sessionId}/setup`, { replace: true }); return }
    root.innerHTML = shell({ active: 'home', content: emptyState({ icon: 'alert', title: 'Session not found', body: err.message || 'It may have expired.', action: '<a class="btn btn-ghost" href="/home" data-link>Back to Home</a>' }) })
    return
  }
  if (seq !== undefined && !document.contains(root)) return
  let s = data.session
  if (s.status === 'active' || s.status === 'paused') { navigate(`/session/${s.id}/play`, { replace: true }); return }
  if (s.status === 'completed') { navigate(`/session/${s.id}/summary`, { replace: true }); return }

  const draft = { tier: s.duration_tier, modality: s.selected_modality, mode: s.execution_mode, policy: s.modality_policy }
  draw()

  function draw() {
    const content = `
      <a class="btn-raw row gap-1 small" href="/curriculum/${esc(s.topic_id)}" data-link style="margin-bottom:16px">${icon('arrowLeft', 15)} ${esc(s.topic_title || 'Roadmap')}</a>
      <div class="setup-grid">
        <div class="stack stack-5">
          <header>
            <p class="eyebrow">Session setup</p>
            <h1 style="margin:10px 0 8px;font-size:clamp(1.8rem,3.2vw,2.4rem)">${esc(s.title || 'Your lesson')}</h1>
            <p class="lede" style="font-size:1rem">${esc(s.outcome || '')}</p>
          </header>

          <section>
            <h3 style="font-size:1.05rem;margin-bottom:10px">How much time do you have?</h3>
            <div class="tier-grid" role="group" aria-label="Duration">
              ${TIERS.map((t) => `<button type="button" class="tier" data-tier="${t.id}" aria-pressed="${draft.tier === t.id}"><div class="t">${t.label}</div><div class="s">${fmtMin(t.sec)}</div><div class="choice-sub" style="margin-top:6px;font-size:.74rem">${t.blurb}</div></button>`).join('')}
            </div>
            <p class="tiny muted" style="margin-top:8px">${draft.tier === 'nano' ? 'Nano teaches one concept and asks one question — it is an introduction, not mastery.' : 'The recall check is always reserved time. It is never compressed away.'}</p>
          </section>

          <section>
            <h3 style="font-size:1.05rem;margin-bottom:10px">How do you want to learn it?</h3>
            <div class="choice-grid" role="group" aria-label="Modality">
              ${MODS.map((m) => `<button type="button" class="choice" data-mod="${m.id}" aria-pressed="${draft.modality === m.id}"><span class="choice-title">${icon(m.ic, 18)} ${m.label}</span><span class="choice-sub">${m.sub}</span></button>`).join('')}
            </div>
            ${s.configuration?.modality_reason && !s.configuration?.requested_modality ? `<div class="notice info" style="margin-top:10px">${icon('sparkle', 17)}<span><strong>Tessel suggests ${esc(s.selected_modality)}:</strong> ${esc(s.configuration.modality_reason)} You can choose another above.</span></div>` : ''}
            <div class="field" style="margin-top:14px;max-width:280px">
              <label for="policy">If another format would work better mid-lesson</label>
              <select class="select" id="policy">
                <option value="ask_before_switch" ${draft.policy === 'ask_before_switch' ? 'selected' : ''}>Ask me first</option>
                <option value="fixed" ${draft.policy === 'fixed' ? 'selected' : ''}>Keep this format</option>
                <option value="auto_switch" ${draft.policy === 'auto_switch' ? 'selected' : ''}>Switch automatically</option>
              </select>
            </div>
          </section>

          <section>
            <h3 style="font-size:1.05rem;margin-bottom:10px">How much should Tessel drive?</h3>
            <div class="choice-grid" role="group" aria-label="Execution mode">
              ${MODES.map((m) => `<button type="button" class="choice" data-mode="${m.id}" aria-pressed="${draft.mode === m.id}"><span class="choice-title">${m.label}</span><span class="choice-sub">${m.sub}</span></button>`).join('')}
            </div>
          </section>
        </div>

        <aside class="setup-summary">
          <div class="card card-pad stack stack-4">
            <div>
              <p class="mono muted">You're about to start</p>
              <h3 style="margin-top:8px;font-size:1.3rem">${esc(s.title || 'Lesson')}</h3>
              <p class="tiny muted" style="margin-top:2px">${esc(s.topic_title || '')}</p>
            </div>
            <hr class="rule">
            <ul class="check-list">
              <li>${icon('clock', 17)}<span><strong>${fmtMin(TIERS.find((t) => t.id === draft.tier)?.sec || 300)}</strong> — timed budget, recall included</span></li>
              <li>${icon(draft.modality === 'audio' ? 'headphones' : draft.modality === 'video' ? 'video' : 'image', 17)}<span><strong>${draft.modality[0].toUpperCase() + draft.modality.slice(1)}</strong> — switchable mid-lesson</span></li>
              <li>${icon('target', 17)}<span>Ends with a <strong>recall check</strong> that proves the objective</span></li>
              <li>${icon('bookmark', 17)}<span>Progress saves at every concept boundary</span></li>
            </ul>
            ${s.scope === 'partial' ? `<div class="notice">${icon('info', 17)}<span>This tier covers part of the sub-topic. It is an introduction — the rest stays available on the roadmap.</span></div>` : ''}
            <button class="btn btn-accent btn-lg btn-block" id="start">${icon('play', 18)} Start ${esc(TIERS.find((t) => t.id === draft.tier)?.label || '')} lesson</button>
            <button class="btn btn-ghost btn-block btn-sm" id="cancel">Cancel</button>
          </div>
        </aside>
      </div>`

    root.innerHTML = shell({ active: 'home', content })
    bind()
  }

  function bind() {
    const r = root
    r.querySelectorAll('[data-tier]').forEach((b) => b.addEventListener('click', () => { draft.tier = b.dataset.tier; draw() }))
    r.querySelectorAll('[data-mod]').forEach((b) => b.addEventListener('click', () => { draft.modality = b.dataset.mod; draw() }))
    r.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { draft.mode = b.dataset.mode; draw() }))
    r.querySelector('#policy')?.addEventListener('change', (e) => { draft.policy = e.target.value })
    r.querySelector('#cancel')?.addEventListener('click', async () => {
      try { await api(`/sessions/${s.id}/complete`, { method: 'POST', body: { completion_reason: 'user_exit' } }).catch(() => {}) } catch {}
      navigate(`/curriculum/${s.topic_id}`)
    })
    r.querySelector('#start')?.addEventListener('click', async () => {
      const btn = r.querySelector('#start')
      btn.disabled = true
      btn.innerHTML = 'Preparing your lesson…'
      try {
        await api(`/sessions/${s.id}/configuration`, { method: 'PATCH', body: { duration_tier: draft.tier, modality: draft.modality, execution_mode: draft.mode, modality_policy: draft.policy, expected_version: s.progress_version } })
        await api(`/sessions/${s.id}/start`, { method: 'POST', body: { accepted_curriculum_version: 1 } })
        navigate(`/session/${s.id}/play`)
      } catch (err) {
        toast(err.message || 'Could not start the session.', 'err')
        btn.disabled = false
        btn.innerHTML = icon('play', 18) + ' Start lesson'
      }
    })
  }
}

// ---------------------------------------------------------------------------
// Checkpoint — /session/:sessionId/checkpoint
// ---------------------------------------------------------------------------
export async function renderCheckpoint({ root, params, seq }) {
  setPageTitle('Recall check')
  let data
  try {
    data = await api(`/sessions/${params.sessionId}/assessment`)
  } catch (err) {
    root.innerHTML = shell({ active: 'home', content: errorBox(err.message || 'Could not load the checkpoint.') })
    return
  }
  if (seq !== undefined && !document.contains(root)) return
  if (!data.questions?.length) {
    root.innerHTML = shell({ active: 'home', content: emptyState({ icon: 'help', title: 'No checkpoint available', body: 'Start the lesson first, then come back.', action: '<a class="btn btn-ghost" href="/home" data-link>Home</a>' }) })
    return
  }
  let idx = 0
  const answers = {}
  const times = {}
  let startedAt = Date.now()
  let result = null
  let chosen = null

  draw()

  function draw() {
    const q = data.questions[idx]
    const total = data.questions.length
    const isLast = idx === total - 1
    const answered = q.type === 'short_answer' ? (answers[q.id] || '').length > 0 : answers[q.id] !== undefined

    const content = result ? resultHtml() : `
      <div class="quiz">
        <div class="row-between" style="margin-bottom:14px">
          <span class="q-count">Recall check · Question ${idx + 1} of ${total}</span>
          <button class="btn-raw small" id="skip" type="button">Skip and finish later</button>
        </div>
        <div class="bar thin" style="margin-bottom:22px" aria-hidden="true"><i style="width:${((idx) / total) * 100}%"></i></div>
        <div class="card quiz-card">
          <h2 class="q-stem">${esc(q.stem)}</h2>
          ${q.type === 'multiple_choice'
            ? `<div role="group" aria-label="Answer options">${q.options.map((o, i) => `<button type="button" class="opt" data-opt="${i}" aria-pressed="${answers[q.id] === i}"><span class="key">${String.fromCharCode(65 + i)}</span><span>${esc(o)}</span></button>`).join('')}</div>`
            : `<div class="field"><label class="sr-only" for="sa">Your answer</label><textarea class="textarea" id="sa" placeholder="Answer in your own words…" maxlength="600">${esc(answers[q.id] || '')}</textarea><p class="hint">A short phrase is enough. Spelling is forgiving.</p></div>`}
          ${q.hint ? `<details style="margin-top:10px"><summary class="small muted" style="cursor:pointer">Need a hint?</summary><p class="small" style="margin-top:6px">${esc(q.hint)}</p></details>` : ''}
          <div class="row" style="justify-content:space-between;margin-top:22px">
            ${idx > 0 ? `<button class="btn btn-ghost" id="prev">${icon('arrowLeft', 16)} Previous</button>` : '<span></span>'}
            <button class="btn btn-accent btn-lg" id="next" ${answered ? '' : 'disabled'}>${isLast ? 'Submit answers' : 'Next question'} ${icon('arrowRight', 18)}</button>
          </div>
        </div>
        <p class="tiny muted" style="margin-top:14px;text-align:center">Answers are graded against the question set as it was presented to you.</p>
      </div>`
    root.innerHTML = shell({ active: 'home', content })
    bind(q)
  }

  function resultHtml() {
    const passed = result.passed
    return `<div class="quiz stack stack-5">
      <div class="card quiz-card center">
        <div class="score-dial" style="margin:0 auto 16px" role="img" aria-label="Score ${Math.round(result.score * 100)} percent">
          <svg viewBox="0 0 120 120"><circle class="ring-track" cx="60" cy="60" r="52" fill="none" stroke="var(--paper-2)" stroke-width="9"/><circle cx="60" cy="60" r="52" fill="none" stroke="${passed ? 'var(--green)' : 'var(--gold)'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${2 * Math.PI * 52}" stroke-dashoffset="${2 * Math.PI * 52 * (1 - result.score)}" transform="rotate(-90 60 60)"/></svg>
          <div class="v">${Math.round(result.score * 100)}<span style="font-size:1rem">%</span></div>
        </div>
        <h2 style="font-size:1.8rem">${passed ? 'That stuck.' : 'Not quite yet.'}</h2>
        <p class="muted" style="margin-top:8px;max-width:44ch;margin-inline:auto">${passed ? 'You recalled the key idea. This sub-topic is now marked complete and a review has been scheduled.' : result.retry_allowed ? 'Review the explanations, then try again — you have another attempt.' : 'Review the explanations below. The lesson stays open so you can replay it.'}</p>
        <div class="row gap-2" style="justify-content:center;margin-top:22px">
          ${passed
            ? `<a class="btn btn-accent btn-lg" href="/session/${params.sessionId}/summary" data-link>See your summary ${icon('arrowRight', 18)}</a>`
            : result.retry_allowed
            ? `<button class="btn btn-accent btn-lg" id="retry">Try again ${icon('refresh', 18)}</button>`
            : `<a class="btn btn-accent btn-lg" href="/session/${params.sessionId}/play" data-link>Replay the lesson ${icon('play', 16)}</a>`}
          ${!passed && result.retry_allowed ? `<a class="btn btn-ghost btn-lg" href="/session/${params.sessionId}/summary" data-link>Finish for now</a>` : ''}
        </div>
      </div>
      <div class="stack stack-3">
        ${result.results.map((r, i) => {
          const q = data.questions.find((x) => x.id === r.question_id) || {}
          const accent = r.correctness === 'correct' ? 'ok' : 'bad'
          return `<div class="card card-pad">
            <div class="row gap-2" style="margin-bottom:8px"><span class="badge ${r.correctness === 'correct' ? 'badge-green' : r.correctness === 'partially_correct' ? 'badge-gold' : 'badge-red'}">${r.correctness === 'correct' ? 'Correct' : r.correctness === 'partially_correct' ? 'Partly correct' : 'Incorrect'}</span><span class="tiny muted">Question ${i + 1}</span></div>
            <p style="font-weight:600;margin-bottom:10px">${esc(q.stem || '')}</p>
            <div class="feedback ${accent}"><strong>${r.correctness === 'correct' ? 'Why that is right' : 'What to correct'}</strong>${esc(r.explanation || '')}</div>
          </div>`
        }).join('')}
      </div>
    </div>`
  }

  function bind(q) {
    const r = root
    r.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => {
      answers[q.id] = Number(b.dataset.opt)
      r.querySelectorAll('[data-opt]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
      const next = r.querySelector('#next')
      if (next) next.disabled = false
    }))
    const sa = r.querySelector('#sa')
    if (sa) sa.addEventListener('input', () => {
      answers[q.id] = sa.value
      const next = r.querySelector('#next')
      if (next) next.disabled = sa.value.trim().length === 0
    })
    r.querySelector('#prev')?.addEventListener('click', () => { idx = Math.max(0, idx - 1); startedAt = Date.now(); draw() })
    r.querySelector('#skip')?.addEventListener('click', () => navigate(`/session/${params.sessionId}/play`))
    r.querySelector('#retry')?.addEventListener('click', () => { result = null; idx = 0; Object.keys(answers).forEach((k) => delete answers[k]); startedAt = Date.now(); draw() })
    const nextBtn = r.querySelector('#next')
    if (nextBtn) nextBtn.addEventListener('click', async () => {
      if (idx < data.questions.length - 1) { idx++; startedAt = Date.now(); draw(); return }
      // submit everything answered so far
      nextBtn.disabled = true
      nextBtn.innerHTML = 'Grading…'
      try {
        const payload = { answers: data.questions.filter((x) => answers[x.id] !== undefined).map((x) => ({ question_id: x.id, answer: answers[x.id], response_time_ms: times[x.id] || 0 })) }
        result = await api(`/sessions/${params.sessionId}/assessment/submit`, { method: 'POST', body: payload })
        draw()
      } catch (err) {
        toast(err.message || 'Submission failed — your answers are kept locally.', 'err')
        nextBtn.disabled = false
        nextBtn.innerHTML = 'Submit answers ' + icon('arrowRight', 18)
      }
    })
    // record time per question while it is on screen
    times[q.id] = times[q.id] || 0
    const t0 = Date.now()
    const timer = setInterval(() => { times[q.id] = (times[q.id] || 0) + (Date.now() - t0) }, 5000)
    window.__tesselCleanup = () => clearInterval(timer)
  }
}

// ---------------------------------------------------------------------------
// Summary — /session/:sessionId/summary
// ---------------------------------------------------------------------------
export async function renderSummary({ root, params, seq }) {
  setPageTitle('Summary')
  let data
  try {
    data = await api(`/sessions/${params.sessionId}/summary`)
  } catch (err) {
    root.innerHTML = shell({ active: 'home', content: errorBox(err.message || 'Could not load the summary.') })
    return
  }
  if (seq !== undefined && !document.contains(root)) return
  const passed = (data.objective_evidence?.assessment?.score ?? 0) >= 0.6 || data.completion_reason === 'objectives_complete'
  let rating = data.feedback?.rating || 0

  const content = `
    <div class="stack stack-5">
      <section class="summary-hero">
        <p class="eyebrow" style="color:rgba(246,242,233,.55)">${esc(data.topic_title || '')} · ${esc(fmtMin(data.budget_seconds))} ${esc(data.modality || '')}</p>
        <h1 style="margin:12px 0 10px">${passed ? 'Lesson complete.' : 'Session closed.'}</h1>
        <p style="color:rgba(246,242,233,.72);max-width:56ch;font-size:1.02rem">${esc(data.outcome || '')}</p>
        <div class="row gap-5 row-wrap" style="margin-top:22px">
          <div><div class="display" style="font-size:2rem;color:var(--paper)">${data.objective_evidence?.assessment?.score != null ? Math.round(data.objective_evidence.assessment.score * 100) + '%' : '—'}</div><div class="mono" style="color:rgba(246,242,233,.5)">Recall score</div></div>
          <div><div class="display" style="font-size:2rem;color:var(--paper)">${data.objective_evidence?.concepts_completed ?? 0}/${data.objective_evidence?.concepts_covered ?? 0}</div><div class="mono" style="color:rgba(246,242,233,.5)">Concepts</div></div>
          <div><div class="display" style="font-size:2rem;color:var(--paper)">${data.recall_schedule?.interval_days ?? '—'}d</div><div class="mono" style="color:rgba(246,242,233,.5)">Next review</div></div>
        </div>
      </section>

      <div class="two-col">
        <div class="stack stack-4">
          <section>
            <h2 style="font-size:1.3rem;margin-bottom:4px">What you covered</h2>
            <p class="tiny muted">Takeaways come from the concepts in this lesson — nothing wider.</p>
            <div class="card card-pad" style="margin-top:12px">
              ${data.takeaways.map((t, i) => `<div class="takeaway"><span class="idx">${String(i + 1).padStart(2, '0')}</span><div><div class="tk">${esc(t.title)}</div><div class="ks">${esc(t.key)}</div></div></div>`).join('')}
            </div>
          </section>

          <section>
            <h2 style="font-size:1.3rem;margin-bottom:12px">How did this lesson feel?</h2>
            <div class="card card-pad row-between" style="flex-wrap:wrap">
              <div class="stars" role="group" aria-label="Rate this lesson">
                ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star ${rating >= n ? 'on' : ''}" data-star="${n}" aria-label="${n} star${n > 1 ? 's' : ''}" aria-pressed="${rating === n}">${icon('star', 26)}</button>`).join('')}
              </div>
              <button class="btn btn-ghost btn-sm" id="report">${icon('flag', 15)} Report a problem</button>
            </div>
          </section>
        </div>

        <aside class="stack stack-4">
          ${data.next_node ? `<div class="card card-pad stack stack-3">
            <p class="mono muted">Next unlocked</p>
            <h3 style="font-size:1.25rem">${esc(data.next_node.title)}</h3>
            <p class="small muted">${esc(data.next_node.outcome)}</p>
            <a class="btn btn-accent btn-block" href="/curriculum/${esc(data.next_node.topicId)}?node=${esc(data.next_node.id)}" data-link>Open next lesson ${icon('arrowRight', 16)}</a>
          </div>` : `<div class="card card-pad stack stack-3"><p class="mono muted">Topic complete</p><h3 style="font-size:1.25rem">You've reached the end of this roadmap.</h3><a class="btn btn-ghost btn-block" href="/explore" data-link>Explore another topic</a></div>`}

          <div class="card card-pad stack stack-3">
            <p class="mono muted">Spaced recall</p>
            ${data.recall_schedule
              ? `<p class="small">A review is scheduled for <strong>${esc(new Date(data.recall_schedule.due_at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}</strong> (${data.recall_schedule.interval_days} day${data.recall_schedule.interval_days > 1 ? 's' : ''}). It will appear on your Home dashboard as due.</p>`
              : `<p class="small muted">Submit a recall check to schedule the next review.</p>`}
            <a class="btn btn-soft btn-block btn-sm" href="/session/${params.sessionId}/play" data-link>${icon('refresh', 15)} Review the lesson again</a>
          </div>

          <a class="btn btn-ghost btn-block" href="/home" data-link>Back to Home</a>
        </aside>
      </div>
    </div>`

  root.innerHTML = shell({ active: 'home', content })
  const r = root
  r.querySelectorAll('[data-star]').forEach((b) => b.addEventListener('click', async () => {
    const n = Number(b.dataset.star)
    rating = n
    r.querySelectorAll('[data-star]').forEach((x) => { x.classList.toggle('on', Number(x.dataset.star) <= n); x.setAttribute('aria-pressed', String(Number(x.dataset.star) === n)) })
    try { await api(`/sessions/${params.sessionId}/feedback`, { method: 'POST', body: { rating: n } }); toast('Thanks — that helps us improve the lesson.', 'ok') } catch (err) { toast(err.message, 'err') }
  }))
  r.querySelector('#report')?.addEventListener('click', () => {
    openModal(`<div class="sheet-head"><h3>Report a problem</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <p class="small muted" style="margin-bottom:14px">It goes to the moderation queue. You don't need to explain more than the issue itself.</p>
      <div class="field"><label for="rep">What's wrong?</label><textarea class="textarea" id="rep" maxlength="800" placeholder="e.g. The narration contradicts the diagram in card 2."></textarea></div>
      <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="send-rep">Send report</button></div>`,
      { label: 'Report a problem', onMount(sheet, api) {
        sheet.querySelector('#send-rep').addEventListener('click', async () => {
          const reason = sheet.querySelector('#rep').value.trim()
          if (!reason) { toast('Describe the problem first.', 'warn'); return }
          try {
            await api('/content-reports', { method: 'POST', body: { session_id: params.sessionId, reason, modality: data.modality, title: data.title } })
            api.close()
            toast('Report received. A moderator will review it.', 'ok')
          } catch (err) { toast(err.message, 'err') }
        })
      } })
  })
}
