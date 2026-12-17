// Learner dashboard — /home
import { api, esc, icon, navigate, setPageTitle, state, shell, skeletonPage, toast, fmtMin, dueLabel, hueOf, emptyState, errorBox } from '../core.js'

const TIER_LABEL = { nano: 'Nano · 2 min', quick: 'Quick · 5 min', standard: 'Standard · 10 min', deep: 'Deep · 15 min', mastery: 'Mastery · 20 min' }
const TIER_SECONDS = { nano: 120, quick: 300, standard: 600, deep: 900, mastery: 1200 }

function greeting() {
  const h = new Date().getHours()
  if (h < 5) return 'Still up'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

export async function renderHome({ root, seq }) {
  setPageTitle('Home')
  root.innerHTML = shell({ active: 'home', content: skeletonPage() })
  let data
  try {
    data = await api('/home')
  } catch (err) {
    if (err.status === 401) { navigate('/auth?returnTo=/home', { replace: true }); return }
    root.innerHTML = shell({ active: 'home', content: errorBox(err.message || 'Could not load your dashboard.') })
    return
  }
  if (seq !== undefined && !document.contains(root)) return

  const first = (data.user.display_name || 'there').split(' ')[0]
  const recCount = data.recommendations?.length || 0
  const hasActivity = data.totals.nodes_started > 0

  const continueBlock = data.continue_learning
    ? `<section class="continue-card" aria-label="Continue learning">
        <div class="stack stack-2">
          <div class="row gap-2"><span class="mono" style="color:rgba(246,242,233,.55)">Continue · ${esc(data.continue_learning.topic_title)}</span></div>
          <h3>${esc(data.continue_learning.title)}</h3>
          <p class="small" style="color:rgba(246,242,233,.66)">${esc(TIER_LABEL[data.continue_learning.modality ? data.continue_learning.modality : 'quick'] ? '' : '')}${esc(capFirst(data.continue_learning.modality))} · ${fmtMin(data.continue_learning.budget_seconds)} session · ${data.continue_learning.status === 'paused' ? 'paused' : data.continue_learning.status === 'configuring' ? 'not started yet' : 'in progress'}</p>
        </div>
        <a class="btn btn-lg" href="/session/${esc(data.continue_learning.session_id)}/${data.continue_learning.status === 'configuring' ? 'setup' : 'play'}" data-link>${data.continue_learning.status === 'configuring' ? 'Finish setup' : 'Resume'} ${icon('arrowRight', 18)}</a>
      </section>`
    : ''

  const recs = recCount
    ? data.recommendations.map(recCard).join('')
    : emptyState({
        icon: 'sparkle',
        title: 'Nothing queued right now',
        body: 'Pick a topic from Explore and Tessel will start shaping a plan around your goal and the time you have.',
        action: `<a class="btn btn-accent" href="/explore" data-link>Browse topics ${icon('arrowRight', 16)}</a>`,
      })

  const recall = data.recall_due?.length
    ? `<div class="recall-strip">${data.recall_due
        .map(
          (r) => `<article class="card recall-card" style="--hue:${hueOf(r.sub_topic_id)}">
            <span class="mark-tile sm" style="--hue:${hueOf(r.sub_topic_id)}" aria-hidden="true">↻</span>
            <div class="grow" style="min-width:0">
              <div class="small" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.title)}</div>
              <div class="tiny muted">${esc(dueLabel(r.due_at))} · ${esc(r.topic_title)}</div>
            </div>
            <button class="btn btn-sm btn-soft" data-recall="${esc(r.sub_topic_id)}" data-recall-id="${esc(r.id)}">Review</button>
          </article>`,
        )
        .join('')}</div>`
    : ''

  const recent = data.recent_topics?.length
    ? `<div class="stack stack-2">${data.recent_topics
        .map(
          (r) => `<a class="card card-hover row gap-3" style="padding:14px 16px" href="/curriculum/${esc(r.topic_id)}" data-link>
            <span class="mark-tile sm" style="--hue:${esc(r.hue ?? hueOf(r.topic_id))}" aria-hidden="true">${esc((r.title || '·')[0])}</span>
            <span class="grow" style="min-width:0">
              <span class="small" style="font-weight:600;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.title)}</span>
              <span class="tiny muted">${esc(r.topic_title)}${r.best_score !== null && r.best_score !== undefined ? ` · best ${Math.round(r.best_score * 100)}%` : ''}</span>
            </span>
            <span class="badge ${r.status === 'completed' ? 'badge-green' : 'badge-gold'}">${r.status === 'completed' ? 'Done' : 'In progress'}</span>
          </a>`,
        )
        .join('')}</div>`
    : ''

  const content = `
    <header class="row-between" style="margin-bottom:26px;align-items:flex-start">
      <div>
        <p class="eyebrow">${esc(new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))}</p>
        <h1 class="greet" style="margin-top:10px">${esc(greeting())}, <em>${esc(first)}</em>.</h1>
        ${data.user.goal ? `<p class="lede" style="margin-top:10px;font-size:1rem">Working towards: <span class="serif" style="color:var(--ink)">${esc(data.user.goal)}</span></p>` : `<p class="lede" style="margin-top:10px;font-size:1rem">Set a goal in Profile to sharpen your recommendations.</p>`}
      </div>
      <a class="btn btn-ghost btn-sm" href="/explore" data-link>${icon('plus', 16)} New lesson</a>
    </header>

    <div class="stack stack-5">
      ${continueBlock}

      <section class="stat-row" aria-label="Your totals">
        <div class="stat"><div class="v num">${data.streak_days}</div><div class="k">Day streak</div></div>
        <div class="stat"><div class="v num">${data.totals.nodes_completed}</div><div class="k">Lessons completed</div></div>
        <div class="stat"><div class="v num">${data.recall_due_count}</div><div class="k">Reviews due</div></div>
        <div class="stat"><div class="v num">${data.totals.default_daily_minutes}<span class="small serif" style="font-size:1rem;color:var(--muted)"> min</span></div><div class="k">Daily budget</div></div>
      </section>

      ${recall ? `<section aria-label="Due for review"><div class="row-between" style="margin-bottom:10px"><h3 style="font-size:1.1rem">Due for review</h3><span class="badge badge-accent">${data.recall_due.length} due</span></div>${recall}</section>` : ''}

      <div class="two-col">
        <section aria-label="Recommended next">
          <div class="row-between" style="margin-bottom:12px">
            <div>
              <h3 style="font-size:1.1rem">Recommended next</h3>
              <p class="tiny muted" style="margin-top:2px">Each suggestion says why. Nothing starts without you.</p>
            </div>
          </div>
          <div class="rec-list">${recs}</div>
        </section>

        <aside class="stack stack-4" aria-label="Quick start and recent">
          <div class="card card-pad stack stack-3">
            <div class="row-between"><h3 style="font-size:1.05rem">Quick start</h3><span class="badge">${esc(TIER_LABEL[data.totals.default_tier] || 'Quick')}</span></div>
            <p class="small muted">Jump into the next unlocked lesson in your recommended queue at your usual length.</p>
            <button class="btn btn-accent btn-block" id="quick-start" ${data.recommendations?.length ? '' : 'disabled'}>Start a ${fmtMin(TIER_SECONDS[data.totals.default_tier] || 300)} session ${icon('play', 16)}</button>
            <div class="row gap-2 row-wrap">
              <button class="btn btn-soft btn-sm" data-quick="nano">2 min</button>
              <button class="btn btn-soft btn-sm" data-quick="quick">5 min</button>
              <button class="btn btn-soft btn-sm" data-quick="standard">10 min</button>
            </div>
          </div>
          ${recent ? `<div class="stack stack-2"><h3 style="font-size:1.05rem;margin-bottom:2px">Recent</h3>${recent}<a class="small link" href="/library" data-link>Open library</a></div>` : ''}
        </aside>
      </div>
    </div>`

  root.innerHTML = shell({ active: 'home', content, navCount: data.recall_due_count })
  bind(root, data)
}

function capFirst(s) { return String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1) }

function recCard(r) {
  const hue = hueOf(r.sub_topic_id || r.topic_id)
  const kindBadge = { recall: ['badge-accent', 'Review'], continue: ['badge-green', 'Continue'], next_node: ['badge-blue', 'Next up'], goal: ['badge-gold', 'Your goal'], explore: ['', 'Start here'] }[r.kind] || ['', 'Suggested']
  return `<article class="card card-hover rec-card" data-rec="${esc(r.id)}" data-sub="${esc(r.sub_topic_id || '')}" data-topic="${esc(r.topic_id || '')}">
    <span class="mark-tile sm" style="--hue:${hue}" aria-hidden="true">${esc((r.title || '·')[0])}</span>
    <div class="grow" style="min-width:0">
      <div class="row gap-2 row-wrap" style="margin-bottom:2px">
        <span class="badge ${kindBadge[0]}">${kindBadge[1]}</span>
        ${r.est_seconds ? `<span class="tiny muted">${icon('clock', 12)} ${fmtMin(r.est_seconds)}</span>` : ''}
      </div>
      <h3 style="font-size:1.12rem;margin-top:4px">${esc(r.title)}</h3>
      <p class="why">${icon('sparkle', 14)}<span>${esc(r.reason)}</span></p>
      <div class="row gap-2" style="margin-top:12px">
        <button class="btn btn-sm btn-accent" data-start="${esc(r.sub_topic_id || '')}" data-topic="${esc(r.topic_id || '')}" data-rec-id="${esc(r.id)}">Start ${icon('play', 14)}</button>
        <button class="btn btn-sm btn-ghost" data-dismiss="${esc(r.id)}">Not now</button>
      </div>
    </div>
  </article>`
}

function bind(root, data) {
  const startSession = async (subTopicId, topicId, recId) => {
    if (!subTopicId) return
    try {
      const res = await api('/sessions', { method: 'POST', body: { sub_topic_id: subTopicId, duration_tier: (data.totals.default_tier || 'quick'), execution_mode: state.prefs?.execution_mode || 'user_driven', client_key: 'rec-' + (recId || subTopicId) + '-' + Date.now() } })
      if (recId) api(`/recommendations/${recId}/decision`, { method: 'POST', body: { decision: 'accept' } }).catch(() => {})
      navigate(`/session/${res.session_id}/setup`)
    } catch (err) {
      toast(err.message || 'Could not start the lesson.', 'err')
    }
  }

  root.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation()
    startSession(b.dataset.start, b.dataset.topic, b.dataset.recId)
  }))
  root.querySelectorAll('[data-dismiss]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation()
    try {
      await api(`/recommendations/${b.dataset.dismiss}/decision`, { method: 'POST', body: { decision: 'reject' } })
      b.closest('.rec-card').remove()
    } catch (err) { toast(err.message, 'err') }
  }))
  root.querySelectorAll('[data-rec]').forEach((card) => card.addEventListener('click', (e) => {
    if (e.target.closest('button')) return
    const sub = card.dataset.sub
    if (sub) navigate(`/curriculum/${card.dataset.topic}?node=${encodeURIComponent(sub)}`)
    else navigate(`/curriculum/${card.dataset.topic}`)
  }))

  root.querySelector('#quick-start')?.addEventListener('click', () => {
    const first = data.recommendations?.find((r) => r.sub_topic_id)
    if (first) startSession(first.sub_topic_id, first.topic_id, first.id)
  })
  root.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', async () => {
    const first = data.recommendations?.find((r) => r.sub_topic_id)
    if (!first) return
    try {
      const res = await api('/sessions', { method: 'POST', body: { sub_topic_id: first.sub_topic_id, duration_tier: b.dataset.quick } })
      navigate(`/session/${res.session_id}/setup`)
    } catch (err) { toast(err.message, 'err') }
  }))

  root.querySelectorAll('[data-recall]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const res = await api('/sessions', { method: 'POST', body: { sub_topic_id: b.dataset.recall, duration_tier: 'quick', client_key: 'recall-' + b.dataset.recallId } })
      navigate(`/session/${res.session_id}/setup`)
    } catch (err) { toast(err.message, 'err') }
  }))
}
