// Topic roadmap — /curriculum/:topicId
import { api, esc, icon, navigate, setPageTitle, state, shell, toast, fmtMin, emptyState } from '../core.js'

const DIFF_LABEL = { beginner: 'Beginner', developing: 'Developing', proficient: 'Proficient', advanced: 'Advanced' }

export async function renderCurriculum({ root, params, query, seq }) {
  setPageTitle('Roadmap')
  root.innerHTML = shell({ active: 'explore', content: `<div class="skel" style="height:300px;border-radius:22px"></div>` })
  let data
  try {
    data = await api(`/topics/${params.topicId}`)
  } catch (err) {
    if (err.status === 401) { navigate('/auth?returnTo=/curriculum/' + params.topicId, { replace: true }); return }
    root.innerHTML = shell({ active: 'explore', content: emptyState({ icon: 'compass', title: 'Topic not found', body: 'It may have been retired from the library.', action: '<a class="btn btn-ghost" href="/explore" data-link>Back to Explore</a>' }) })
    return
  }
  if (seq !== undefined && !document.contains(root)) return

  const t = data.topic
  const hue = hueOf(t.id)
  const focusNode = query.node ? String(query.node) : null
  const completed = t.nodes.filter((n) => n.completed).length
  const pct = t.nodes.length ? Math.round((completed / t.nodes.length) * 100) : 0
  const nextUp = t.nodes.find((n) => !n.completed && !n.locked) || null

  const content = `
    <a class="btn-raw row gap-1 small" href="/explore" data-link style="margin-bottom:16px">${icon('arrowLeft', 15)} Explore</a>
    <header class="row-between" style="align-items:flex-start;gap:24px;margin-bottom:26px;flex-wrap:wrap">
      <div class="row gap-4" style="align-items:flex-start">
        <div class="mark-tile lg" style="--hue:${hue}" aria-hidden="true">${esc(t.title[0] || '·')}</div>
        <div>
          <p class="eyebrow no-rule">${esc(t.category)} · ${esc(t.level)}</p>
          <h1 style="margin:8px 0 8px;font-size:clamp(1.9rem,3.4vw,2.7rem)">${esc(t.title)}</h1>
          <p class="lede" style="max-width:60ch">${esc(t.tagline || t.description)}</p>
        </div>
      </div>
      <div class="row gap-2">
        <button class="btn btn-ghost btn-sm" id="save-topic" aria-pressed="${t.saved}">${icon('bookmark', 16)} <span>${t.saved ? 'Saved' : 'Save'}</span></button>
        ${nextUp ? `<button class="btn btn-accent" id="start-next">${completed === 0 ? 'Start' : 'Continue'} ${icon('play', 15)}</button>` : ''}
      </div>
    </header>

    ${t.disclaimer ? `<div class="notice" style="margin-bottom:20px">${icon('info', 17)}<span>${esc(t.disclaimer)}</span></div>` : ''}

    <div class="card card-pad" style="margin-bottom:26px">
      <div class="row-between" style="margin-bottom:14px;flex-wrap:wrap;gap:12px">
        <div>
          <p class="mono muted">By the end you can</p>
          <ul class="check-list" style="margin-top:10px">
            ${t.outcomes.map((o) => `<li>${icon('check', 17)}<span>${esc(o)}</span></li>`).join('')}
          </ul>
        </div>
        <div class="row gap-5">
          <div><div class="stat" style="border:none;padding:0"><div class="v num" style="font-size:1.7rem">${t.nodes.length}</div><div class="k">Lessons</div></div></div>
          <div><div class="stat" style="border:none;padding:0"><div class="v num" style="font-size:1.7rem">${Math.round(t.nodes.reduce((a, n) => a + n.estSeconds, 0) / 60)}<span class="small serif" style="font-size:.9rem;color:var(--muted)"> min</span></div><div class="k">Total</div></div></div>
          <div><div class="stat" style="border:none;padding:0"><div class="v num" style="font-size:1.7rem">${pct}<span class="small serif" style="font-size:.9rem;color:var(--muted)">%</span></div><div class="k">Done</div></div></div>
        </div>
      </div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Topic progress"><i style="width:${pct}%"></i></div>
    </div>

    <div class="row-between" style="margin-bottom:14px">
      <div>
        <h2 style="font-size:1.4rem">The roadmap</h2>
        <p class="tiny muted" style="margin-top:2px">Lessons unlock when their prerequisites are complete. Nothing is locked forever.</p>
      </div>
    </div>

    <div class="roadmap">
      ${t.nodes.map((n, i) => nodeHtml(n, i, focusNode)).join('')}
    </div>

    <details class="card card-pad" style="margin-top:28px">
      <summary style="cursor:pointer;font-weight:600;font-size:.94rem">Sources for this topic (${t.sources.length})</summary>
      <div class="stack stack-2" style="margin-top:14px">
        ${t.sources.map((s) => `<div class="small"><span class="serif" style="font-size:1rem">${esc(s.label || s.source_id)}</span></div>`).join('')}
        <p class="tiny muted">Every lesson in Tessel is compiled from reviewed records. Sources are listed for provenance — they are not required reading.</p>
      </div>
    </details>`

  root.innerHTML = shell({ active: 'explore', content })
  bind(root, t, nextUp)
}

function hueOf(id) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360
  return (h % 60) + 20
}

function nodeHtml(n, i, focusNode) {
  const cls = n.completed ? 'done' : n.locked ? 'locked' : 'current'
  const isFocus = focusNode === n.id
  const cta = n.locked
    ? `<span class="badge"><span>${icon('lock', 12)}</span> ${esc(n.lockReason || 'Locked')}</span>`
    : n.completed
    ? `<button class="btn btn-sm btn-ghost" data-start="${esc(n.id)}">Review again</button>`
    : `<button class="btn btn-sm ${isFocus ? 'btn-accent' : 'btn-ghost'}" data-start="${esc(n.id)}">Start lesson ${icon('arrowRight', 14)}</button>`
  return `<article class="road-node ${cls}" id="node-${esc(n.id)}" style="${isFocus ? 'scroll-margin-top:24px' : ''}">
    <div class="num-col">
      <span class="node-bullet">${n.completed ? icon('check', 18) : n.locked ? icon('lock', 15) : String(i + 1).padStart(2, '0')}</span>
    </div>
    <div class="node-body card ${isFocus ? '' : ''}" style="${isFocus ? 'border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-soft)' : ''}">
      <div class="row-between" style="align-items:flex-start;gap:16px;flex-wrap:wrap">
        <div class="grow" style="min-width:220px">
          <div class="row gap-2 row-wrap" style="margin-bottom:6px">
            <span class="badge">${esc(DIFF_LABEL[n.difficulty] || n.difficulty)}</span>
            <span class="badge">${icon('clock', 12)} ${fmtMin(n.estSeconds)}</span>
            ${n.completed && n.bestScore !== null ? `<span class="badge badge-green">Best ${Math.round(n.bestScore * 100)}%</span>` : ''}
            ${n.inProgress && !n.completed ? '<span class="badge badge-gold">In progress</span>' : ''}
          </div>
          <h3>${esc(n.title)}</h3>
          <p class="small muted" style="margin-top:6px;max-width:62ch">${esc(n.outcome)}</p>
          ${n.prereqTitles.length ? `<p class="tiny muted" style="margin-top:10px">${icon('layers', 12)} Requires: ${esc(n.prereqTitles.join(', '))}</p>` : ''}
        </div>
        <div class="row gap-2" style="align-items:center">${cta}</div>
      </div>
      <div class="node-meta">
        <span class="badge badge-outline">${icon('headphones', 12)} Audio</span>
        <span class="badge badge-outline">${icon('video', 12)} Video</span>
        <span class="badge badge-outline">${icon('image', 12)} Picture</span>
        <span class="tiny muted">${n.conceptCount} concepts · ${n.sourceCount} sources</span>
      </div>
    </div>
  </article>`
}

function bind(root, t, nextUp) {
  const go = (subId) => navigate(`/session/new?sub=${encodeURIComponent(subId)}&topic=${encodeURIComponent(t.id)}`)

  const start = async (subId) => {
    try {
      const res = await api('/sessions', { method: 'POST', body: { sub_topic_id: subId, duration_tier: state.prefs?.default_duration_tier || 'quick', execution_mode: state.prefs?.execution_mode || 'user_driven' } })
      navigate(`/session/${res.session_id}/setup`)
    } catch (err) {
      toast(err.message || 'Could not start that lesson.', 'err')
    }
  }

  root.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => start(b.dataset.start)))
  root.querySelector('#start-next')?.addEventListener('click', () => { if (nextUp) start(nextUp.id) })

  const saveBtn = root.querySelector('#save-topic')
  saveBtn?.addEventListener('click', async () => {
    const next = saveBtn.getAttribute('aria-pressed') !== 'true'
    saveBtn.disabled = true
    try {
      await api(`/topics/${t.id}/save`, { method: 'POST', body: { saved: next } })
      saveBtn.setAttribute('aria-pressed', String(next))
      saveBtn.innerHTML = `${icon('bookmark', 16)} <span>${next ? 'Saved' : 'Save'}</span>`
      toast(next ? 'Saved to your library.' : 'Removed from your library.', 'ok')
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      saveBtn.disabled = false
    }
  })

  const focusEl = document.querySelector('.road-node.current')
  if (focusEl && document.querySelector('[data-focus-node]')) {
    focusEl.scrollIntoView({ block: 'center' })
  }
}
