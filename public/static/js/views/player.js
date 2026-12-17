// Unified multi-modal player — /session/:sessionId/play
import { api, esc, icon, navigate, setPageTitle, state, shell, toast, fmtMin, mmss, deviceId, openModal, errorBox } from '../core.js'
import { renderDiagram, diagramTextList } from '../diagram.js'

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2]

export async function renderPlayer({ root, params, seq }) {
  setPageTitle('Lesson')
  const sessionId = params.sessionId
  let session, manifest
  try {
    const [s, m] = await Promise.all([api(`/sessions/${sessionId}`), api(`/sessions/${sessionId}/manifest`)])
    session = s.session
    manifest = m.manifest
  } catch (err) {
    if (err.status === 401) { navigate(`/auth?returnTo=/session/${sessionId}/play`, { replace: true }); return }
    root.innerHTML = shell({ active: 'home', content: errorBox(err.message || 'Could not load the lesson.') })
    return
  }
  if (seq !== undefined && !document.contains(root)) return
  if (session.status === 'configuring') { navigate(`/session/${sessionId}/setup`, { replace: true }); return }
  if (session.status === 'completed') { navigate(`/session/${sessionId}/summary`, { replace: true }); return }

  const prefs = state.prefs || {}
  const st = {
    modality: manifest.modality,
    tier: manifest.tier,
    segIndex: 0,
    positionMs: session.media_offset_ms || 0,
    playing: false,
    speed: prefs.playback_speed || 1,
    captions: prefs.captions_enabled !== false,
    transcriptOpen: prefs.transcript_default !== false,
    completed: new Set(session.completed_concept_ids || []),
    bookmarks: [],
    cards: manifest.cards || [],
    cardIndex: session.card_index || 0,
    revealed: new Set(),
    zoom: false,
    seq: 1,
    progressVersion: session.progress_version || 0,
    qa: [],
    qaBusy: false,
    finished: false,
  }
  let raf = null
  let lastTick = 0
  let checkpointTimer = null
  let renderToken = 0

  // Restore position to the segment that contains it
  function segmentAt(ms) {
    const segs = manifest.segments
    let idx = segs.findIndex((s) => ms >= s.startMs && ms < s.endMs)
    if (idx < 0) idx = ms >= (segs[segs.length - 1]?.endMs ?? 0) ? segs.length - 1 : 0
    return idx
  }
  st.segIndex = segmentAt(st.positionMs)

  const cleanup = () => {
    st.playing = false
    if (raf) cancelAnimationFrame(raf)
    if (checkpointTimer) clearInterval(checkpointTimer)
  }
  window.__tesselCleanup = cleanup

  // ---- persistence ---------------------------------------------------------
  async function checkpoint({ completedConcept = null } = {}) {
    if (completedConcept) st.completed.add(completedConcept)
    const seg = manifest.segments[st.segIndex]
    const body = {
      device_id: deviceId(),
      client_sequence: st.seq++,
      concept_id: seg?.conceptId || null,
      asset_id: `${sessionId}:${st.modality}`,
      modality: st.modality,
      media_offset_ms: Math.round(st.positionMs),
      card_index: st.cardIndex,
      completed_concept_ids: [...st.completed],
      captured_at: new Date().toISOString(),
    }
    try {
      const res = await api(`/sessions/${sessionId}/progress`, { method: 'POST', body })
      st.progressVersion = res.progress_version
      return true
    } catch (e) {
      // queue locally for retry when back online
      try {
        const q = JSON.parse(localStorage.getItem('tessel.queue') || '[]')
        q.push({ sessionId, body })
        localStorage.setItem('tessel.queue', JSON.stringify(q.slice(-100)))
      } catch {}
      return false
    }
  }

  async function flushQueue() {
    try {
      const q = JSON.parse(localStorage.getItem('tessel.queue') || '[]')
      if (!q.length) return
      const rest = []
      for (const item of q) {
        try { await api(`/sessions/${item.sessionId}/progress`, { method: 'POST', body: item.body }) } catch { rest.push(item) }
      }
      localStorage.setItem('tessel.queue', JSON.stringify(rest))
    } catch {}
  }
  flushQueue()
  window.addEventListener('online', flushQueue)

  // ---- clock ---------------------------------------------------------------
  function tick(ts) {
    if (!st.playing) return
    const dt = lastTick ? Math.min(250, ts - lastTick) : 16
    lastTick = ts
    const before = st.segIndex
    st.positionMs += dt * st.speed
    const seg = manifest.segments[st.segIndex]
    const totalEnd = manifest.segments[manifest.segments.length - 1].endMs
    if (st.positionMs >= totalEnd) {
      st.positionMs = totalEnd - 1
      st.playing = false
      onLessonEnd()
      return
    }
    if (seg && st.positionMs >= seg.endMs) {
      // advance to next segment
      const next = manifest.segments[Math.min(st.segIndex + 1, manifest.segments.length - 1)]
      st.segIndex = manifest.segments.indexOf(next)
      st.cardIndex = next.cardIndex ?? st.cardIndex
      st.revealed = new Set()
      if (seg.conceptId) checkpoint({ completedConcept: seg.conceptId })
      paintStage()
      if (st.segIndex !== before) renderToken++
      paintChrome()
    }
    paintProgress()
    raf = requestAnimationFrame(tick)
  }

  function start() {
    st.playing = true
    lastTick = 0
    raf = requestAnimationFrame(tick)
    paintChrome()
  }
  function pause() {
    st.playing = false
    if (raf) cancelAnimationFrame(raf)
    paintChrome()
    checkpoint()
  }

  function seekTo(ms) {
    st.positionMs = Math.max(0, Math.min(manifest.segments[manifest.segments.length - 1].endMs - 1, ms))
    st.segIndex = segmentAt(st.positionMs)
    const seg = manifest.segments[st.segIndex]
    st.cardIndex = seg.cardIndex ?? st.cardIndex
    st.revealed = new Set()
    paintStage()
    paintChrome()
  }

  function jumpSegment(delta) {
    const next = Math.max(0, Math.min(manifest.segments.length - 1, st.segIndex + delta))
    seekTo(manifest.segments[next].startMs)
  }

  function onLessonEnd() {
    if (st.finished) return
    st.finished = true
    paintChrome()
    checkpoint()
    // prompt the recall checkpoint
    openModal(`<div class="sheet-head"><h3>You've reached the end.</h3></div>
      <p class="muted" style="margin-bottom:18px">Next is the recall check. It is how the lesson proves the objective — and it schedules your spaced review.</p>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" data-close>Keep reviewing</button><a class="btn btn-accent" href="/session/${sessionId}/checkpoint" data-link id="go-check">Start recall check ${icon('arrowRight', 16)}</a></div>`, { label: 'Lesson finished' })
  }

  // ---- painting ------------------------------------------------------------
  function stageHtml() {
    const seg = manifest.segments[st.segIndex]
    const hue = hueOfId(manifest.topicId)
    const accent = `hsl(${hue} 52% 62%)`

    if (st.modality === 'audio') {
      return `<div class="stage audio-stage">
        <div class="audio-head">
          <span class="badge" style="background:rgba(246,242,233,.1);color:rgba(246,242,233,.8)">${icon('headphones', 12)} Audio · ${esc(manifest.tier)}</span>
          <span class="mono" style="color:rgba(246,242,233,.55)">${esc(seg.kind === 'concept' ? 'Concept' : seg.kind === 'hook' ? 'Opening' : 'Worked example')}</span>
        </div>
        <div class="audio-center">
          <div class="audio-orb ${st.playing ? 'playing' : ''}">${icon(st.playing ? 'volume' : 'headphones', 44)}</div>
          <div class="audio-wave" aria-hidden="true">${Array.from({ length: 40 }, (_, i) => `<i style="height:${18 + ((i * 53) % 70)}%;${i < Math.round(wordProgress() * 40) ? 'opacity:1' : 'opacity:.35'}"></i>`).join('')}</div>
          <div class="audio-seg-title">${esc(seg.title)}</div>
          <div class="audio-seg-key">${esc(seg.key)}</div>
        </div>
        <div style="height:10px"></div>
      </div>`
    }

    if (st.modality === 'video') {
      const segment = manifest.segments[st.segIndex]
      const words = segment.words || []
      const localMs = st.positionMs - segment.startMs
      const spokenWords = words.filter((w) => w.t <= st.positionMs)
      const captionText = spokenWords.slice(-14).map((w) => w.w).join(' ')
      return `<div class="stage video-stage">
        <div class="stage-inner">
          <div class="video-scene" key="${st.segIndex}">
            <div class="scene-kicker">${esc(seg.kind === 'concept' ? 'Concept' : seg.kind === 'hook' ? 'Opening' : 'Worked example')} · ${esc(manifest.title)}</div>
            <div class="scene-title">${esc(seg.title)}</div>
            <div class="scene-body">
              <div class="scene-copy">${esc(seg.script)}</div>
              <div class="scene-diagram">${renderDiagram(seg.diagram, accent)}</div>
            </div>
          </div>
          ${st.captions ? `<div class="captions" aria-live="polite"><span>${esc(captionText || seg.key)}</span></div>` : ''}
          <div class="chapter-rail" aria-hidden="true">${manifest.segments.map((s, i) => `<i style="flex:${s.endMs - s.startMs}" class="${i === st.segIndex ? 'on' : ''}"></i>`).join('')}</div>
        </div>
      </div>`
    }

    // picture
    const card = st.cards[st.cardIndex] || st.cards[0]
    const steps = card.steps || []
    const shown = steps.filter((_, i) => st.revealed.has(i))
    return `<div class="stage picture-stage">
      <div class="stage-inner">
        <div class="card-deck">
          <div class="deck-head">
            <span class="badge badge-outline">${icon('image', 12)} Card ${st.cardIndex + 1} of ${st.cards.length}</span>
            <button class="btn-raw small" id="text-view" aria-pressed="false">${icon('text', 15)} Text-only view</button>
          </div>
          <div class="deck-body">
            <div class="deck-visual ${st.zoom ? 'zoom' : ''}" id="deck-visual">${renderDiagram(card.diagram, 'var(--accent)')}</div>
            <div class="deck-copy">
              <h2>${esc(card.heading)}</h2>
              <p class="key">${esc(card.caption)}</p>
              ${steps.length ? `<ol class="deck-steps" aria-label="Steps revealed so far">${shown.map((s, i) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
              <div class="row gap-2" style="margin-top:16px">
                ${steps.length ? `<button class="btn btn-sm btn-soft" id="reveal">${shown.length >= steps.length ? 'All steps shown' : shown.length === 0 ? 'Reveal step 1' : 'Reveal next step'}</button>` : ''}
                <button class="btn btn-sm btn-ghost" id="zoom-btn">${st.zoom ? 'Reset zoom' : 'Zoom in'}</button>
              </div>
              <p class="sr-only" aria-live="polite">Card ${st.cardIndex + 1}: ${esc(card.altText)}. ${esc(card.longDescription)}</p>
            </div>
          </div>
          <div class="deck-nav">
            <button class="btn btn-ghost btn-sm" id="prev-card" ${st.cardIndex === 0 ? 'disabled' : ''}>${icon('arrowLeft', 15)} Previous</button>
            <div class="row gap-1" aria-hidden="true">${st.cards.map((_, i) => `<span style="width:6px;height:6px;border-radius:50%;background:${i === st.cardIndex ? 'var(--accent)' : 'var(--line-strong)'}"></span>`).join('')}</div>
            <button class="btn btn-accent btn-sm" id="next-card">${st.cardIndex === st.cards.length - 1 ? 'Finish cards' : 'Next'} ${icon('arrowRight', 15)}</button>
          </div>
        </div>
      </div>
    </div>`
  }

  function wordProgress() {
    const seg = manifest.segments[st.segIndex]
    if (!seg) return 0
    return Math.max(0, Math.min(1, (st.positionMs - seg.startMs) / Math.max(1, seg.endMs - seg.startMs)))
  }

  function transportHtml() {
    const totalEnd = manifest.segments[manifest.segments.length - 1].endMs
    const total = manifest.durationMs
    const pct = Math.max(0, Math.min(100, (st.positionMs / total) * 100))
    if (st.modality === 'picture') {
      return `<div class="transport">
        <span class="time">${st.cardIndex + 1}/${st.cards.length}</span>
        <div class="scrub"><input class="range" type="range" min="0" max="${st.cards.length - 1}" value="${st.cardIndex}" id="card-range" aria-label="Card position" style="--pct:${(st.cardIndex / Math.max(1, st.cards.length - 1)) * 100}%"></div>
        <span class="time">${esc(fmtMin((manifest.cards.length - st.cardIndex - 1) * 45))} left</span>
      </div>`
    }
    return `<div class="transport">
      <button class="play-btn" id="play" aria-label="${st.playing ? 'Pause' : 'Play'}">${icon(st.playing ? 'pause' : 'play', 20)}</button>
      <button class="skip-btn" id="back10" aria-label="Back 10 seconds">${icon('rewind', 16)}</button>
      <button class="skip-btn" id="fwd10" aria-label="Forward 10 seconds">${icon('forward', 16)}</button>
      <div class="scrub">
        <span class="time">${mmss(st.positionMs)}</span>
        <input class="range" type="range" min="0" max="${totalEnd}" value="${st.positionMs}" id="scrub" aria-label="Lesson position" style="--pct:${pct}%">
        <span class="time">${mmss(totalEnd)}</span>
      </div>
      <div class="speed-group" role="group" aria-label="Playback speed">
        ${SPEEDS.map((s) => `<button type="button" data-speed="${s}" aria-pressed="${st.speed === s}" aria-label="${s} times speed">${s}×</button>`).join('')}
      </div>
      ${st.modality === 'video' ? `<button class="skip-btn" id="cap-toggle" aria-label="Toggle captions" aria-pressed="${st.captions}">${icon('captions', 16)}</button>` : ''}
    </div>`
  }

  function segListHtml() {
    return manifest.segments.map((s, i) => {
      const on = i === st.segIndex
      const done = s.conceptId && st.completed.has(s.conceptId)
      return `<button class="seg-item ${on ? 'on' : ''} ${done ? 'done' : ''}" data-seg="${i}">
        <span class="seg-tick">${icon(done ? 'check' : on ? 'play' : 'clock', 18)}</span>
        <span class="grow"><span class="seg-name">${esc(s.title)}</span><span class="seg-key" style="display:block">${esc(s.key)}</span></span>
        <span class="time">${mmss(s.startMs)}</span>
      </button>`
    }).join('')
  }

  function transcriptHtml() {
    const seg = manifest.segments[st.segIndex]
    if (st.modality === 'picture') {
      const card = st.cards[st.cardIndex]
      return `<div class="transcript-line on">${esc(card.caption)}</div><div class="transcript-line">${esc(card.longDescription)}</div>`
    }
    return manifest.segments.map((s, i) => `<div class="transcript-line ${i === st.segIndex ? 'on' : ''}" data-seg="${i}">${esc(s.script)}</div>`).join('')
  }

  function qaHtml() {
    return st.qa.map((m) => m.role === 'q'
      ? `<div class="qa-q">${esc(m.text)}</div>`
      : `<div class="qa-a ${m.data?.grounded === false ? 'qa-unver' : ''}">${esc(m.text)}${m.data?.citations?.length ? `<span class="cite">${icon('book', 11)} ${esc(m.data.citations.map((c) => c.title).join(' · '))}</span>` : ''}${m.data?.uncertainty ? `<span class="cite">${esc(m.data.uncertainty)}</span>` : ''}</div>`
    ).join('')
  }

  function paintChrome() {
    const r = root.querySelector('#player')
    if (!r) return
    r.querySelector('#transport-slot').innerHTML = transportHtml()
    r.querySelector('#seg-list').innerHTML = segListHtml()
    r.querySelector('#transcript-body').innerHTML = transcriptHtml()
    r.querySelector('#qa-log').innerHTML = qaHtml() || `<p class="small muted">Ask about anything in this lesson. Answers are grounded in the lesson text and cite where they came from.</p>`
    r.querySelector('#play-btn-slot')?.setAttribute('data-playing', String(st.playing))
    paintProgress()
    bindChrome()
  }

  function paintProgress() {
    const seg = manifest.segments[st.segIndex]
    const pct = Math.max(0, Math.min(1, (st.positionMs - seg.startMs) / Math.max(1, seg.endMs - seg.startMs)))
    const activeBar = root.querySelector(`#pbar-${st.segIndex}`)
    if (activeBar) activeBar.style.width = `${Math.round(pct * 100)}%`
    const scrub = root.querySelector('#scrub')
    if (scrub) { scrub.value = String(Math.round(st.positionMs)); scrub.style.setProperty('--pct', `${(st.positionMs / manifest.durationMs) * 100}%`) }
    const t = root.querySelector('#time-now')
    if (t) t.textContent = mmss(st.positionMs)
    if (st.modality === 'audio' && st.playing) {
      const wave = root.querySelector('.audio-wave')
      if (wave) [...wave.children].forEach((el, i) => { el.style.opacity = i < Math.round(pct * 40) ? '1' : '.35'; el.style.background = i < Math.round(pct * 40) ? 'var(--accent)' : '' })
    }
    if (st.modality === 'video' && st.captions && st.playing) {
      const seg2 = manifest.segments[st.segIndex]
      const spoken = (seg2.words || []).filter((w) => w.t <= st.positionMs).slice(-14).map((w) => w.w).join(' ')
      const cap = root.querySelector('.captions span')
      if (cap) cap.textContent = spoken || seg2.key
    }
  }

  function paintStage() {
    const slot = root.querySelector('#stage-slot')
    if (slot) slot.innerHTML = stageHtml()
    paintChrome()
  }

  function bindChrome() {
    const r = root.querySelector('#player')
    if (!r) return
    r.querySelectorAll('[data-seg]').forEach((el) => el.addEventListener('click', () => {
      const i = Number(el.dataset.seg)
      if (st.modality === 'picture') {
        const targetCard = manifest.segments[i].cardIndex
        st.cardIndex = targetCard
        paintStage()
      } else seekTo(manifest.segments[i].startMs)
    }))
    r.querySelector('#play')?.addEventListener('click', () => { if (st.playing) pause(); else { if (st.positionMs >= manifest.segments[manifest.segments.length - 1].endMs - 50) seekTo(0); start() } })
    r.querySelector('#back10')?.addEventListener('click', () => seekTo(st.positionMs - 10000))
    r.querySelector('#fwd10')?.addEventListener('click', () => seekTo(st.positionMs + 10000))
    r.querySelector('#scrub')?.addEventListener('input', (e) => seekTo(Number(e.target.value)))
    r.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => { st.speed = Number(b.dataset.speed); r.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))) }))
    r.querySelector('#cap-toggle')?.addEventListener('click', () => { st.captions = !st.captions; paintStage() })
    r.querySelector('#card-range')?.addEventListener('input', (e) => { st.cardIndex = Number(e.target.value); st.revealed = new Set(); paintStage() })
    r.querySelector('#prev-card')?.addEventListener('click', () => { if (st.cardIndex > 0) { st.cardIndex--; st.revealed = new Set(); paintStage(); maybeCompleteCard() } })
    r.querySelector('#next-card')?.addEventListener('click', () => {
      if (st.cardIndex < st.cards.length - 1) { st.cardIndex++; st.revealed = new Set(); paintStage(); maybeCompleteCard() }
      else onLessonEnd()
    })
    r.querySelector('#reveal')?.addEventListener('click', () => {
      const card = st.cards[st.cardIndex]
      const nextIdx = (card.steps || []).findIndex((_, i) => !st.revealed.has(i))
      if (nextIdx >= 0) { st.revealed.add(nextIdx); paintStage() }
    })
    r.querySelector('#zoom-btn')?.addEventListener('click', () => { st.zoom = !st.zoom; paintStage() })
    r.querySelector('#deck-visual')?.addEventListener('click', () => { st.zoom = !st.zoom; paintStage() })
    r.querySelector('#text-view')?.addEventListener('click', () => {
      const card = st.cards[st.cardIndex]
      openModal(`<div class="sheet-head"><h3>${esc(card.heading)}</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
        <p class="small muted" style="margin-bottom:14px">Text equivalent of card ${st.cardIndex + 1}.</p>
        <p style="font-weight:600;margin-bottom:10px">${esc(card.caption)}</p>
        <ol class="deck-steps" style="font-size:.95rem">${(card.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        <p class="small muted" style="margin-top:14px">${esc(card.longDescription)}</p>`, { label: 'Text view' })
    })
    r.querySelectorAll('.transcript-line[data-seg]').forEach((el) => el.addEventListener('click', () => {
      const i = Number(el.dataset.seg)
      if (st.modality === 'picture') { st.cardIndex = manifest.segments[i].cardIndex; paintStage() } else seekTo(manifest.segments[i].startMs)
    }))
    // picture card completion: a concept segment is complete once its card is shown
  }

  function maybeCompleteCard() {
    const seg = manifest.segments.find((s) => s.cardIndex === st.cardIndex)
    if (seg?.conceptId && !st.completed.has(seg.conceptId)) checkpoint({ completedConcept: seg.conceptId })
  }

  // ---- QA --------------------------------------------------------------------
  async function ask(question) {
    if (!question || st.qaBusy) return
    st.qa.push({ role: 'q', text: question })
    st.qaBusy = true
    paintChrome()
    try {
      const res = await api('/agent/qa', { method: 'POST', body: { session_id: sessionId, concept_id: manifest.segments[st.segIndex]?.conceptId || null, question } })
      st.qa.push({ role: 'a', text: res.answer, data: res })
    } catch (err) {
      st.qa.push({ role: 'a', text: err.message || 'I could not answer that just now. Your question is kept — try again.', data: { grounded: false } })
    } finally {
      st.qaBusy = false
      paintChrome()
      const log = root.querySelector('#qa-log')
      if (log && log.lastElementChild) log.lastElementChild.scrollIntoView({ block: 'nearest' })
    }
  }

  // ---- main render ------------------------------------------------------------
  const content = `
    <div class="player" id="player">
      <div class="player-top">
        <div>
          <button class="btn-raw row gap-1 small" id="exit-btn">${icon('arrowLeft', 15)} Pause &amp; exit</button>
          <div class="player-title-row">
            <h1>${esc(manifest.title)}</h1>
            <span class="mono muted">${esc(manifest.topicTitle)}</span>
          </div>
        </div>
        <div class="row gap-2 row-wrap">
          <span class="badge badge-outline">${icon('clock', 12)} ${esc(fmtMin(manifest.recallMs + manifest.durationMs))} left</span>
          <button class="btn btn-sm btn-ghost" id="switch-btn">${icon('layers', 15)} Switch format</button>
          <button class="btn btn-sm btn-ghost" id="bookmark-btn">${icon('bookmark', 15)} Bookmark</button>
          <button class="btn btn-sm btn-ghost" id="note-btn">${icon('note', 15)} Note</button>
        </div>
      </div>

      <div class="pbar" aria-label="Lesson progress">${manifest.segments.map((s, i) => `<div class="pbar-seg ${s.kind === 'concept' ? 'concept' : ''}"><i id="pbar-${i}" style="width:${i < st.segIndex ? '100%' : '0%'}"></i></div>`).join('')}</div>

      <div id="stage-slot"></div>
      <div id="transport-slot"></div>

      <div class="player-body">
        <div class="stack stack-4">
          <section class="panel">
            <div class="panel-head"><span class="panel-title">${icon('layers', 13)} Lesson map</span><span class="tiny muted">${st.completed.size} concept${st.completed.size === 1 ? '' : 's'} done</span></div>
            <div class="panel-body" id="seg-list"></div>
          </section>

          <section class="panel">
            <div class="panel-head"><span class="panel-title">${icon('text', 13)} Transcript</span><button class="btn-raw tiny" id="transcript-toggle" aria-expanded="${st.transcriptOpen}">${st.transcriptOpen ? 'Hide' : 'Show'}</button></div>
            <div class="panel-body" id="transcript-body" ${st.transcriptOpen ? '' : 'hidden'}></div>
          </section>

          <section class="panel">
            <div class="panel-head"><span class="panel-title">${icon('sparkle', 13)} Ask about this lesson</span></div>
            <div class="panel-body stack stack-3">
              <div class="qa-log" id="qa-log"></div>
              <form id="qa-form" class="row gap-2">
                <label class="sr-only" for="qa-input">Your question</label>
                <input class="input grow" id="qa-input" maxlength="500" placeholder="Why does that happen?">
                <button class="btn btn-accent btn-sm" type="submit" aria-label="Send question">${icon('send', 16)}</button>
              </form>
            </div>
          </section>
        </div>

        <aside class="stack stack-3">
          <div class="card card-pad stack stack-2">
            <p class="mono muted">This lesson teaches</p>
            <p style="font-size:.95rem;line-height:1.5">${esc(manifest.outcome)}</p>
            ${manifest.scope === 'partial' ? `<div class="notice" style="font-size:.82rem">${icon('info', 15)}<span>This tier covers part of the sub-topic — an introduction, not mastery.</span></div>` : ''}
          </div>
          <div class="card card-pad stack stack-2">
            <p class="mono muted">Saved on this device</p>
            <p class="small muted">Progress saves at every concept and every 10 seconds. If you lose connection, it queues and syncs when you're back.</p>
            <button class="btn btn-sm btn-soft btn-block" id="download-btn">${icon('download', 15)} Download for offline</button>
          </div>
          <button class="btn btn-accent btn-block" id="finish-btn">${icon('check', 17)} I'm ready for the recall check</button>
        </aside>
      </div>
    </div>`

  root.innerHTML = shell({ active: 'home', content })

  // Stage + chrome first paint
  root.querySelector('#stage-slot').innerHTML = stageHtml()
  paintChrome()

  // ---- bindings ---------------------------------------------------------------
  function bindStatic() {
    const r = root
    r.querySelector('#exit-btn')?.addEventListener('click', async () => {
      pause()
      try { await api(`/sessions/${sessionId}/pause`, { method: 'POST', body: { reason: 'learner_paused' } }) } catch {}
      toast('Progress saved. Pick it up from Home.', 'ok')
      navigate('/home')
    })
    r.querySelector('#switch-btn')?.addEventListener('click', openSwitch)
    r.querySelector('#finish-btn')?.addEventListener('click', () => { pause(); navigate(`/session/${sessionId}/checkpoint`) })
    r.querySelector('#transcript-toggle')?.addEventListener('click', (e) => {
      st.transcriptOpen = !st.transcriptOpen
      const body = r.querySelector('#transcript-body')
      if (body) body.hidden = !st.transcriptOpen
      e.currentTarget.textContent = st.transcriptOpen ? 'Hide' : 'Show'
      e.currentTarget.setAttribute('aria-expanded', String(st.transcriptOpen))
    })
    r.querySelector('#qa-form')?.addEventListener('submit', (e) => {
      e.preventDefault()
      const input = r.querySelector('#qa-input')
      const q = input.value.trim()
      if (!q) return
      input.value = ''
      ask(q)
    })
    r.querySelector('#bookmark-btn')?.addEventListener('click', async () => {
      const seg = manifest.segments[st.segIndex]
      try {
        await api('/bookmarks', { method: 'POST', body: { session_id: sessionId, asset_id: `${sessionId}:${st.modality}`, concept_id: seg.conceptId || null, concept_label: seg.title, offset_ms: Math.round(st.positionMs), label: seg.title } })
        toast('Bookmarked this moment.', 'ok')
      } catch (err) { toast(err.message, 'err') }
    })
    r.querySelector('#note-btn')?.addEventListener('click', () => {
      const seg = manifest.segments[st.segIndex]
      openModal(`<div class="sheet-head"><h3>Add a note</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
        <p class="small muted" style="margin-bottom:12px">Private to you. Attached to “${esc(seg.title)}”.</p>
        <div class="field"><label class="sr-only" for="note-body">Note</label><textarea class="textarea" id="note-body" maxlength="5000" placeholder="Write what you want to remember…"></textarea></div>
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="save-note">Save note</button></div>`, { label: 'Add a note', onMount(sheet, modal) {
          sheet.querySelector('#save-note').addEventListener('click', async () => {
            const body = sheet.querySelector('#note-body').value.trim()
            if (!body) { toast('Write something first.', 'warn'); return }
            try {
              await api('/notes', { method: 'POST', body: { session_id: sessionId, concept_id: seg.conceptId || null, body } })
              modal.close()
              toast('Note saved to your library.', 'ok')
            } catch (err) { toast(err.message, 'err') }
          })
        } })
    })
    r.querySelector('#download-btn')?.addEventListener('click', async () => {
      try {
        const res = await api('/downloads', { method: 'POST', body: { session_id: sessionId, modality: st.modality } })
        try { localStorage.setItem(`tessel.offline.${res.id}`, JSON.stringify({ manifest: res.manifest, savedAt: Date.now() })) } catch {}
        toast(`Saved for offline (${Math.round((res.estimated_bytes || 0) / 1000)} KB).`, 'ok')
      } catch (err) { toast(err.message, 'err') }
    })
  }

  function openSwitch() {
    let chosen = null
    openModal(`<div class="sheet-head"><h3>Switch format</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <p class="small muted" style="margin-bottom:14px">Your position is mapped concept-by-concept. Completed concepts and bookmarks are kept exactly.</p>
      <div class="switch-sheet">
        ${[['audio', 'Audio', 'Listen with a synced transcript', 'headphones'], ['video', 'Video', 'Captioned scene sequence', 'video'], ['picture', 'Picture', 'Diagram card deck', 'image']].filter(([id]) => id !== st.modality).map(([id, t, s, ic]) => `<button class="switch-opt" data-sw="${id}"><span class="ic">${icon(ic, 19)}</span><span class="grow"><span class="t">${t}</span><span class="s" style="display:block">${s}</span></span>${icon('chevronRight', 16)}</button>`).join('')}
      </div>`, { label: 'Switch format', onMount(sheet, modal) {
        sheet.querySelectorAll('[data-sw]').forEach((b) => b.addEventListener('click', async () => {
          chosen = b.dataset.sw
          modal.close()
          await doSwitch(chosen)
        }))
      } })
  }

  async function doSwitch(toModality) {
    const seg = manifest.segments[st.segIndex]
    try {
      toast('Switching format… keeping your place.', 'ok')
      const res = await api(`/sessions/${sessionId}/switch-modality`, { method: 'POST', body: { to_modality: toModality, from_asset_id: `${sessionId}:${st.modality}`, concept_id: seg.conceptId || null, media_offset_ms: Math.round(st.positionMs), card_index: st.cardIndex, expected_progress_version: st.progressVersion } })
      st.modality = toModality
      manifest = res.asset_manifest
      st.cards = manifest.cards || []
      st.positionMs = res.landing_offset_ms ?? 0
      st.cardIndex = res.mapped_card_index ?? 0
      st.segIndex = segmentAt(st.positionMs)
      st.revealed = new Set()
      st.zoom = false
      st.playing = false
      if (raf) cancelAnimationFrame(raf)
      paintStage()
      toast(`Now in ${toModality} — landed at “${manifest.segments[st.segIndex].title}”.`, 'ok')
      if (res.requires_confirmation) {
        openModal(`<div class="sheet-head"><h3>Where should we land?</h3></div><p class="muted" style="margin-bottom:16px">The formats don't line up exactly, so this is my best guess. Continue from the suggested point, or restart the sub-topic.</p><div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" id="restart-sub" data-close>Restart this sub-topic</button><button class="btn btn-accent" data-close>Continue from suggested point</button></div>`, { label: 'Confirm landing point', onMount(sheet, modal) {
          sheet.querySelector('#restart-sub').addEventListener('click', () => { seekTo(0) })
        } })
      }
      checkpoint()
    } catch (err) {
      toast(err.message || 'Could not switch format. You are still on the current one.', 'err')
    }
  }

  bindStatic()
  // periodic checkpoint
  checkpointTimer = setInterval(() => { if (st.playing) checkpoint() }, 10000)
  // keyboard shortcuts
  const keyHandler = (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return
    if (e.key === ' ' && st.modality !== 'picture') { e.preventDefault(); root.querySelector('#play')?.click() }
    if (e.key === 'ArrowRight' && st.modality === 'picture') root.querySelector('#next-card')?.click()
    if (e.key === 'ArrowLeft' && st.modality === 'picture') root.querySelector('#prev-card')?.click()
  }
  document.addEventListener('keydown', keyHandler)
  window.__tesselCleanup = () => { cleanup(); document.removeEventListener('keydown', keyHandler) }

  // Media Session metadata where supported
  try {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: manifest.title, artist: manifest.topicTitle, album: 'Tessel' })
    }
  } catch {}
}

function hueOfId(id) {
  let h = 0
  for (let i = 0; i < String(id).length; i++) h = (h * 31 + String(id).charCodeAt(i)) % 360
  return (h % 60) + 20
}
