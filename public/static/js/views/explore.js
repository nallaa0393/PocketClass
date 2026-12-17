// Explore — /explore
import { api, esc, icon, navigate, setPageTitle, state, shell, toast, fmtMin, emptyState } from '../core.js'

export async function renderExplore({ root, seq }) {
  setPageTitle('Explore')
  root.innerHTML = shell({ active: 'explore', content: `<div class="skel" style="height:200px;border-radius:22px"></div>` })

  let data
  try {
    data = await api('/topics/search')
  } catch (err) {
    if (err.status === 401) { navigate('/auth?returnTo=/explore', { replace: true }); return }
    toast(err.message, 'err')
    return
  }
  let categories = []
  try { categories = (await api('/topics/categories')).categories } catch {}
  if (seq !== undefined && !document.contains(root)) return

  const featured = (data.items || []).slice(0, 6)
  const lastPrompt = sessionStorage.getItem('tessel.prompt') || ''

  const content = `
    <header style="margin-bottom:24px">
      <p class="eyebrow">Explore</p>
      <h1 style="margin:10px 0 8px">What do you want to learn — and how long do you have?</h1>
      <p class="lede">Describe it in your own words, or pick from the approved library below.</p>
    </header>

    <form id="prompt-form" class="prompt-box" aria-label="Describe a learning goal">
      <label class="sr-only" for="prompt">What do you want to learn?</label>
      <textarea id="prompt" rows="1" maxlength="500" placeholder="e.g. How compound interest works, in 5 minutes">${esc(lastPrompt)}</textarea>
      <button class="btn btn-accent" type="submit" id="ask">${icon('sparkle', 17)} Plan it</button>
    </form>
    <div class="row gap-2 row-wrap" style="margin-top:10px">
      <span class="tiny muted">Quick prompts:</span>
      ${['Why do I forget what I study?', 'Explain the rule of 72', 'Why is working memory small?', 'Does sleep help memory?'].map((p) => `<button type="button" class="chip" data-prompt="${esc(p)}">${esc(p)}</button>`).join('')}
    </div>

    <div id="interp" aria-live="polite"></div>

    <section style="margin-top:34px" aria-label="Categories">
      <div class="row-between" style="margin-bottom:12px"><h3 style="font-size:1.1rem">Browse by category</h3></div>
      <div class="choice-grid" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr))">
        ${categories.map((c) => `<button type="button" class="cat-tile" data-cat="${esc(c.name)}"><span class="n">${c.count} topic${c.count === 1 ? '' : 's'}</span><span class="t">${esc(c.name)}</span></button>`).join('')}
      </div>
    </section>

    <section style="margin-top:34px" aria-label="Library">
      <div class="row-between" style="margin-bottom:12px">
        <h3 style="font-size:1.1rem" id="lib-heading">All approved topics</h3>
        <div class="field" style="min-width:180px"><label class="sr-only" for="filter-q">Filter topics</label><input class="input" id="filter-q" placeholder="Filter topics…" style="padding:8px 12px"></div>
      </div>
      <div id="topic-results" class="topic-grid">${featured.map(topicCard).join('') || emptyState({ icon: 'library', title: 'No topics yet', body: 'The library is being curated.' })}</div>
    </section>`

  root.innerHTML = shell({ active: 'explore', content })
  bind(root, data, categories)
}

function topicCard(t) {
  const hue = (String(t.id).length * 37) % 300
  return `<article class="card card-hover topic-card" data-topic="${esc(t.id)}" role="button" tabindex="0" style="cursor:pointer" style2="">
    <div class="top">
      <div class="mark-tile" style="--hue:${hue}">${esc((t.title || '·')[0])}</div>
      <span class="badge badge-outline">${esc(t.category)}</span>
    </div>
    <div>
      <h3>${esc(t.title)}</h3>
      <p class="small muted" style="margin-top:8px">${esc(t.tagline || t.description || '')}</p>
    </div>
    ${t.progressPct > 0 ? `<div class="bar thin" aria-hidden="false" aria-label="${t.progressPct}% complete"><i style="width:${t.progressPct}%"></i></div>` : ''}
    <div class="meta">
      <span>${icon('layers', 13)} ${t.nodeCount} lessons</span>
      <span>${icon('clock', 13)} ${Math.round(t.estSeconds / 60)} min</span>
      <span>${icon('target', 13)} ${esc(t.level)}</span>
    </div>
  </article>`
}

function bind(root, data, categories) {
  const go = (id) => navigate(`/curriculum/${id}`)

  root.querySelectorAll('[data-topic]').forEach((el) => {
    el.addEventListener('click', () => go(el.dataset.topic))
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(el.dataset.topic) } })
  })

  const prompt = root.querySelector('#prompt')
  const form = root.querySelector('#prompt-form')
  const interp = root.querySelector('#interp')

  prompt.addEventListener('input', () => { prompt.style.height = 'auto'; prompt.style.height = Math.min(160, prompt.scrollHeight) + 'px' })

  root.querySelectorAll('[data-prompt]').forEach((b) => b.addEventListener('click', () => {
    prompt.value = b.dataset.prompt
    prompt.dispatchEvent(new Event('input'))
    form.requestSubmit()
  }))

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const text = prompt.value.trim()
    if (text.length < 2) { toast('Describe what you want to learn.', 'warn'); return }
    sessionStorage.setItem('tessel.prompt', text)
    const btn = root.querySelector('#ask')
    btn.disabled = true
    btn.innerHTML = 'Interpreting…'
    interp.innerHTML = ''
    try {
      const res = await api('/agent/interpret-topic', { method: 'POST', body: { prompt: text, available_seconds: 300 } })
      if (res.recognized) {
        interp.innerHTML = `<div class="card interp-card stack stack-3" style="margin-top:18px">
            <div class="row gap-2 row-wrap"><span class="badge badge-green">${icon('sparkle', 12)} Intent understood</span><span class="badge">${Math.round((res.intent.confidence || 0.7) * 100)}% confidence</span></div>
            <div>
              <p class="tick tiny muted">Topic</p>
              <h3 style="margin-top:2px">${esc(res.intent.topicTitle)} — ${esc(res.intent.matchedSubTopicTitle || 'first lesson')}</h3>
            </div>
            ${res.scopeEstimate?.note ? `<p class="small" style="color:var(--ink-2)">${esc(res.scopeEstimate.note)}</p>` : ''}
            <div class="row gap-2 row-wrap">
              <button class="btn btn-accent btn-sm" data-open-topic="${esc(res.intent.topicId)}">Open the roadmap ${icon('arrowRight', 15)}</button>
              <button class="btn btn-ghost btn-sm" data-start-sub="${esc(res.intent.matchedSubTopicId)}" data-topic="${esc(res.intent.topicId)}">Start a ${Math.round((res.scopeEstimate?.fitsInBudget ? 5 : 5))} min lesson</button>
            </div>
          </div>`
      } else {
        interp.innerHTML = `<div class="card card-pad stack stack-3" style="margin-top:18px">
            <div class="row gap-2"><span class="badge badge-gold">${icon('info', 12)} No approved lesson for that yet</span></div>
            <p class="small" style="color:var(--ink-2)">${esc(res.message)}</p>
            ${res.suggestions?.length ? `<div class="row gap-2 row-wrap">${res.suggestions.map((s) => `<button class="btn btn-soft btn-sm" data-open-topic="${esc(s.id)}">${esc(s.title)}</button>`).join('')}</div>` : ''}
          </div>`
      }
      interp.querySelectorAll('[data-open-topic]').forEach((b) => b.addEventListener('click', () => go(b.dataset.openTopic)))
      interp.querySelectorAll('[data-start-sub]').forEach((b) => b.addEventListener('click', () => startQuick(b.dataset.startSub, b.dataset.topic)))
    } catch (err) {
      toast(err.message || 'The interpreter is unavailable — try a topic from the library.', 'err')
    } finally {
      btn.disabled = false
      btn.innerHTML = icon('sparkle', 17) + ' Plan it'
    }
    interp.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  })

  async function startQuick(subId, topicId) {
    try {
      const res = await api('/sessions', { method: 'POST', body: { sub_topic_id: subId, duration_tier: 'quick' } })
      navigate(`/session/${res.session_id}/setup`)
    } catch (err) { toast(err.message, 'err') }
  }

  root.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const res = await api(`/topics/search?category=${encodeURIComponent(b.dataset.cat)}`)
      const host = root.querySelector('#topic-results')
      root.querySelector('#lib-heading').textContent = b.dataset.cat
      host.innerHTML = res.items.length ? res.items.map(topicCard).join('') : emptyState({ icon: 'library', title: 'Nothing here yet', body: 'Try another category.' })
      host.querySelectorAll('[data-topic]').forEach((el) => el.addEventListener('click', () => go(el.dataset.topic)))
    } catch (err) { toast(err.message, 'err') }
  }))

  const filter = root.querySelector('#filter-q')
  let allTopics = data.items || []
  filter?.addEventListener('input', () => {
    const q = filter.value.trim().toLowerCase()
    const host = root.querySelector('#topic-results')
    const list = q ? allTopics.filter((t) => `${t.title} ${t.tagline} ${t.description} ${t.tags.join(' ')} ${t.category}`.toLowerCase().includes(q)) : allTopics
    host.innerHTML = list.length ? list.map(topicCard).join('') : emptyState({ icon: 'search', title: 'No matches', body: `Nothing in the library matches “${filter.value.trim()}”.` })
    host.querySelectorAll('[data-topic]').forEach((el) => el.addEventListener('click', () => go(el.dataset.topic)))
  })
  populate(filter, allTopics, root, go)
}

function populate(filter, allTopics, root, go) {
  // re-render the full list when no filter is active (covers categories click resetting)
  const host = root.querySelector('#topic-results')
  if (host && !host.children.length) host.innerHTML = allTopics.map(topicCard).join('')
}
