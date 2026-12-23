// Author console — /author/*
// Authors create, review, approve and publish their own courses. This console
// never exposes learner administration, moderation, agent config or users.
import { api, esc, icon, navigate, setPageTitle, state, toast, openModal, emptyState, errorBox, timeAgo } from '../core.js'

const NAV = [
  { id: 'dashboard', href: '/author/dashboard', label: 'My courses', ic: 'layers' },
  { id: 'create', href: '/author/courses/new', label: 'New course', ic: 'plus' },
]

const STATUS_TONE = {
  DRAFT: '', SOURCE_PROCESSING: 'badge-blue', READY_FOR_GENERATION: 'badge-blue', GENERATING: 'badge-gold',
  GENERATION_FAILED: 'badge-red', CONTENT_REVIEW: 'badge-gold', APPROVED: 'badge-green', PUBLISHED: 'badge-green',
  UNPUBLISHED: 'badge-gold', ARCHIVED: '',
}
const statusLabel = (s) => String(s || '').replace(/_/g, ' ').toLowerCase()
const FORMAT_LABEL = { IMAGE: 'Images', AUDIO: 'Audio', VIDEO: 'Video' }
const FORMAT_ICON = { IMAGE: 'image', AUDIO: 'headphones', VIDEO: 'video' }

function denied(root) {
  root.innerHTML = `<div class="mk-wrap" style="padding:80px 24px;max-width:600px">
    <p class="eyebrow">403 · Forbidden</p>
    <h1 style="margin:14px 0 10px">The author console needs an author account.</h1>
    <p class="lede">Author accounts create and publish courses. Ask an administrator to grant the author role if you need it.</p>
    <div class="row gap-2" style="margin-top:20px"><a class="btn btn-accent" href="/home" data-link>Back to Home</a></div>
  </div>`
}

function authorShell(active, content) {
  const u = state.user || { display_name: 'Author', email: '' }
  return `<div class="admin-shell">
    <aside class="rail" aria-label="Author console">
      <a class="rail-brand" href="/author/dashboard" data-link>
        <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span><span class="brand-name">Tessel</span><div class="brand-sub">Author studio</div></span>
      </a>
      <nav class="rail-nav" aria-label="Author sections">
        ${NAV.map((n) => `<a class="rail-link" href="${n.href}" data-link ${active === n.id ? 'aria-current="page"' : ''}>${icon(n.ic, 18)}<span>${n.label}</span></a>`).join('')}
      </nav>
      <div class="rail-foot">
        <a class="rail-link" href="/home" data-link>${icon('arrowLeft', 18)}<span>Learner app</span></a>
        <div class="rail-user" style="margin-top:8px"><span class="avatar" aria-hidden="true">${esc((u.display_name || 'A')[0].toUpperCase())}</span><span class="grow" style="min-width:0"><div class="small" style="font-weight:600;color:#f6f2e9">${esc(u.display_name)}</div><div class="tiny" style="color:#a59e8c">author</div></span></div>
      </div>
    </aside>
    <main class="admin-main" id="main">
      <div class="admin-top">
        <span class="admin-pill"><span class="dot"></span> author studio · only your own courses</span>
        <span class="admin-pill">${esc(new Date().toLocaleDateString())}</span>
      </div>
      ${content}
    </main>
  </div>
  <nav class="admin-tabbar" aria-label="Author mobile">${NAV.map((n) => `<a class="tab" href="${n.href}" data-link ${active === n.id ? 'aria-current="page"' : ''}>${icon(n.ic, 20)}<span>${n.label}</span></a>`).join('')}</nav>`
}

function guardAuthor(ctx) {
  if (!state.authed) { navigate(`/auth?next=${encodeURIComponent(ctx.path)}`, { replace: true }); return false }
  const role = state.user?.role
  if (role !== 'author' && role !== 'super_admin') { denied(ctx.root); return false }
  return true
}

// ---- Sign in ----------------------------------------------------------------
// Static entry point for the author console, mirroring /admin/login. Shows the
// seeded author credentials and hands off to the shared sign-in page.
export async function renderAuthorLogin({ root }) {
  setPageTitle('Author sign in')
  if (state.authed && (state.user?.role === 'author' || state.user?.role === 'super_admin')) {
    navigate('/author/dashboard', { replace: true })
    return
  }
  root.innerHTML = `<div class="mk-wrap" style="padding:80px 24px;max-width:560px">
    <p class="eyebrow">Author studio</p>
    <h1 style="margin:14px 0 10px">Sign in as a course author.</h1>
    <p class="lede">Authors upload a PDF (or start from a title), let the assistant draft the course, then review, approve and publish it. Nothing reaches learners until you approve a version.</p>
    <div class="notice" style="margin-top:20px">${icon('shield', 17)}<span>Seeded author: <strong>author@tessel.app</strong> / <strong>tessel-author-2026</strong></span></div>
    <div class="row gap-2" style="margin-top:24px;flex-wrap:wrap">
      <a class="btn btn-accent" href="/auth?next=/author/dashboard" data-link>Go to sign in ${icon('arrowRight', 16)}</a>
      <a class="btn btn-ghost" href="/welcome" data-link>Back</a>
    </div>
    <p class="tiny muted" style="margin-top:22px">Administrators can grant the author role from the admin console under Users.</p>
  </div>`
}

// ---- Dashboard --------------------------------------------------------------
export async function renderAuthorDashboard({ root, seq }) {
  setPageTitle('Author studio')
  if (!guardAuthor({ root, path: '/author/dashboard' })) return
  const [me, list] = await Promise.all([api('/author/me'), api('/author/courses')])
  if (seq !== undefined && !document.contains(root)) return
  const s = me.stats || {}
  const kpi = (k, v, d) => `<div class="card kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="d">${d || ''}</div></div>`
  const items = list.items || []
  const card = (c) => `<article class="card card-pad" style="display:flex;flex-direction:column;gap:10px">
    <div class="row gap-2 row-wrap">
      <span class="badge ${STATUS_TONE[c.status] || ''}">${esc(statusLabel(c.status))}</span>
      <span class="badge badge-outline">${icon(FORMAT_ICON[c.primary_modality] || 'headphones', 12)} ${esc(FORMAT_LABEL[c.primary_modality] || c.primary_modality)}</span>
      <span class="badge">${icon('clock', 12)} ${c.lesson_duration_minutes} min</span>
    </div>
    <h3 style="font-size:1.15rem">${esc(c.title || 'Untitled course')}</h3>
    <p class="small muted" style="flex:1">${esc(c.description || 'No description yet.')}</p>
    <p class="tiny muted">${esc(c.category || 'Uncategorised')} · updated ${esc(timeAgo(c.updated_at))}</p>
    <div class="row gap-2">
      <a class="btn btn-sm btn-accent" href="/author/courses/${esc(c.id)}" data-link>Open</a>
      ${c.status === 'PUBLISHED' ? `<a class="btn btn-sm btn-ghost" href="/curriculum/${esc(c.published_topic_id)}" data-link>Learner view</a>` : ''}
    </div>
  </article>`
  root.innerHTML = authorShell('dashboard', `
    <header class="row-between" style="margin-bottom:18px;flex-wrap:wrap;gap:12px">
      <div><h1 style="font-size:1.9rem">Your courses</h1><p class="muted small" style="margin-top:6px">Draft with the AI assistant, preview in the learner player, then approve and publish. Nothing goes live without your approval.</p></div>
      <a class="btn btn-accent" href="/author/courses/new" data-link>${icon('plus', 16)} New course</a>
    </header>
    <div class="kpi-grid" style="margin-bottom:18px">
      ${kpi('All courses', s.total ?? 0, 'owned by you')}
      ${kpi('Drafts', s.drafts ?? 0, 'in progress')}
      ${kpi('In review', s.in_review ?? 0, 'awaiting approval')}
      ${kpi('Published', s.published ?? 0, 'visible to learners')}
    </div>
    ${items.length
      ? `<div class="kpi-grid">${items.map(card).join('')}</div>`
      : `<section class="card" style="padding:32px">${emptyState({ icon: 'layers', title: 'No courses yet', body: 'Upload a PDF or start from a title — the assistant will draft the course for you to review.', action: '<a class="btn btn-accent" href="/author/courses/new" data-link>Create a course</a>' })}</section>`}`)
}

// ---- Create -----------------------------------------------------------------
export async function renderAuthorCreate({ root, seq }) {
  setPageTitle('New course')
  if (!guardAuthor({ root, path: '/author/courses/new' })) return
  const opts = await api('/author/options')
  if (seq !== undefined && !document.contains(root)) return
  let method = 'DOCUMENT'
  let format = 'AUDIO'
  let minutes = 5

  const content = `
    <header style="margin-bottom:18px">
      <a class="btn-raw row gap-1 small" href="/author/dashboard" data-link>${icon('arrowLeft', 15)} Author studio</a>
      <h1 style="font-size:1.9rem;margin-top:10px">Create a course</h1>
      <p class="muted small" style="margin-top:6px">Choose how the assistant gets its material, the format learners will receive, and how long each lesson lasts.</p>
    </header>
    <form id="create-form" class="stack stack-4">
      <section class="card card-pad">
        <h3 style="font-size:1.05rem;margin-bottom:10px">1 · Source</h3>
        <div class="row gap-2 row-wrap" id="method-row">
          <button type="button" class="btn btn-sm btn-ghost" data-method="DOCUMENT">${icon('text', 15)} Upload a document</button>
          <button type="button" class="btn btn-sm btn-ghost" data-method="TITLE_ONLY">${icon('sparkle', 15)} Start from a title</button>
        </div>
        <p class="tiny muted" id="method-hint" style="margin-top:8px"></p>
      </section>

      <section class="card card-pad stack stack-3">
        <h3 style="font-size:1.05rem">2 · Title</h3>
        <div class="field"><label for="c-title">Course title</label><input class="input" id="c-title" maxlength="160" required placeholder="e.g. How compound interest really works"></div>
        <div class="field"><label for="c-desc">Description <span class="muted">(optional)</span></label><textarea class="textarea" id="c-desc" rows="2" maxlength="2000" placeholder="What will a learner walk away able to do?"></textarea></div>
      </section>

      <section class="card card-pad">
        <h3 style="font-size:1.05rem;margin-bottom:10px">3 · Format learners receive</h3>
        <div class="row gap-2 row-wrap" id="format-row">
          ${(opts.formats || []).map((f) => `<button type="button" class="btn btn-sm btn-ghost" data-format="${f.id}">${icon(FORMAT_ICON[f.id] || 'headphones', 15)} ${esc(f.label)}</button>`).join('')}
        </div>
        <p class="tiny muted" id="format-hint" style="margin-top:8px"></p>
      </section>

      <section class="card card-pad">
        <h3 style="font-size:1.05rem;margin-bottom:10px">4 · Lesson length</h3>
        <div class="row gap-2 row-wrap" id="duration-row">
          ${(opts.durations || []).map((d) => `<button type="button" class="btn btn-sm btn-ghost" data-minutes="${d.minutes}">${esc(d.label)}</button>`).join('')}
        </div>
        <p class="tiny muted" id="duration-hint" style="margin-top:8px"></p>
      </section>

      <section class="card card-pad">
        <h3 style="font-size:1.05rem;margin-bottom:10px">5 · Extra instructions <span class="muted small">(optional)</span></h3>
        <textarea class="textarea" id="c-inst" rows="2" maxlength="2000" placeholder="e.g. Keep the tone practical; focus on worked examples."></textarea>
      </section>

      <div id="err" aria-live="assertive"></div>
      <div class="row gap-2"><button class="btn btn-accent btn-lg" type="submit" id="create-go">Create course ${icon('arrowRight', 16)}</button><a class="btn btn-ghost" href="/author/dashboard" data-link>Cancel</a></div>
    </form>`

  root.innerHTML = authorShell('create', content)

  function paint() {
    root.querySelectorAll('[data-method]').forEach((b) => { b.classList.toggle('btn-accent', b.dataset.method === method); b.classList.toggle('btn-ghost', b.dataset.method !== method) })
    root.querySelectorAll('[data-format]').forEach((b) => { b.classList.toggle('btn-accent', b.dataset.format === format); b.classList.toggle('btn-ghost', b.dataset.format !== format) })
    root.querySelectorAll('[data-minutes]').forEach((b) => { b.classList.toggle('btn-accent', Number(b.dataset.minutes) === minutes); b.classList.toggle('btn-ghost', Number(b.dataset.minutes) !== minutes) })
    root.querySelector('#method-hint').textContent = method === 'DOCUMENT'
      ? 'Next step: upload a PDF (or an audio/video file with a transcript). The assistant reads it and builds the course from it.'
      : 'No document needed — the assistant drafts a study frame from your title for you to review and edit.'
    const f = (opts.formats || []).find((x) => x.id === format)
    root.querySelector('#format-hint').textContent = f ? `${f.label} — ${f.example}.`
      : ''
    const d = (opts.durations || []).find((x) => x.minutes === minutes)
    root.querySelector('#duration-hint').textContent = d ? `${d.label} per lesson — ${d.blurb}` : ''
  }
  root.querySelectorAll('[data-method]').forEach((b) => b.addEventListener('click', () => { method = b.dataset.method; paint() }))
  root.querySelectorAll('[data-format]').forEach((b) => b.addEventListener('click', () => { format = b.dataset.format; paint() }))
  root.querySelectorAll('[data-minutes]').forEach((b) => b.addEventListener('click', () => { minutes = Number(b.dataset.minutes); paint() }))
  paint()

  root.querySelector('#create-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const title = root.querySelector('#c-title').value.trim()
    if (!title) { toast('Give the course a title.', 'warn'); return }
    const btn = root.querySelector('#create-go')
    btn.disabled = true
    try {
      const res = await api('/author/courses', { method: 'POST', body: {
        title,
        description: root.querySelector('#c-desc').value.trim(),
        source_type: method,
        primary_modality: format,
        lesson_duration_minutes: minutes,
        additional_instructions: root.querySelector('#c-inst').value.trim(),
      } })
      navigate(`/author/courses/${res.course.id}?tab=${method === 'DOCUMENT' ? 'sources' : 'overview'}`)
    } catch (err) {
      btn.disabled = false
      root.querySelector('#err').innerHTML = errorBox(err.message || 'Could not create the course.')
    }
  })
}

// ---- Course workspace -------------------------------------------------------
async function fileToBase64(file) {
  const buf = await file.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(bin)
}

export async function renderAuthorCourse({ root, params, query, seq }) {
  setPageTitle('Course')
  if (!guardAuthor({ root, path: `/author/courses/${params.courseId}` })) return
  const courseId = params.courseId
  const tab = ['overview', 'sources', 'content', 'review', 'publish'].includes(query?.tab) ? query.tab : 'overview'
  let previewed = false

  async function load() {
    return api(`/author/courses/${courseId}`)
  }

  async function draw() {
    let data
    try {
      data = await load()
    } catch (err) {
      if (err.status === 403) { denied(root); return }
      root.innerHTML = authorShell('dashboard', errorBox(err.message || 'Could not load this course.'))
      return
    }
    if (seq !== undefined && !document.contains(root)) return
    const c = data.course
    const tabs = [
      { id: 'overview', label: 'Overview', ic: 'sliders' },
      { id: 'sources', label: `Sources${data.sources.length ? ` (${data.sources.length})` : ''}`, ic: 'text' },
      { id: 'content', label: 'Content', ic: 'layers' },
      { id: 'review', label: 'Review & approve', ic: 'shield' },
      { id: 'publish', label: 'Publish', ic: 'zap' },
    ]
    const head = `
      <header style="margin-bottom:14px">
        <a class="btn-raw row gap-1 small" href="/author/dashboard" data-link>${icon('arrowLeft', 15)} Author studio</a>
        <div class="row-between" style="margin-top:10px;flex-wrap:wrap;gap:12px">
          <div>
            <h1 style="font-size:1.7rem">${esc(c.title || 'Untitled course')}</h1>
            <div class="row gap-2 row-wrap" style="margin-top:8px">
              <span class="badge ${STATUS_TONE[c.status] || ''}">${esc(statusLabel(c.status))}</span>
              <span class="badge badge-outline">${icon(FORMAT_ICON[c.primary_modality] || 'headphones', 12)} ${esc(FORMAT_LABEL[c.primary_modality] || c.primary_modality)}</span>
              <span class="badge">${icon('clock', 12)} ${c.lesson_duration_minutes} min / lesson</span>
              <span class="badge badge-outline">${esc(c.source_type === 'DOCUMENT' ? 'From documents' : 'From a title')}</span>
            </div>
          </div>
          ${c.status === 'PUBLISHED' ? `<a class="btn btn-sm btn-ghost" href="/curriculum/${esc(c.published_topic_id)}" data-link>${icon('external', 15)} Learner view</a>` : ''}
        </div>
      </header>
      <div class="tabs" role="tablist" style="margin-bottom:18px">
        ${tabs.map((t) => `<button role="tab" aria-selected="${t.id === tab}" data-tab="${t.id}">${icon(t.ic, 14)} ${esc(t.label)}</button>`).join('')}
      </div>`

    let body = ''
    if (tab === 'overview') body = overviewTab(c, data)
    else if (tab === 'sources') body = sourcesTab(c, data)
    else if (tab === 'content') body = contentTab(c, data)
    else if (tab === 'review') body = reviewTab(c, data)
    else body = publishTab(c, data)

    root.innerHTML = authorShell('dashboard', head + body)
    root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => navigate(`/author/courses/${courseId}?tab=${b.dataset.tab}`)))
    bind(data)
  }

  // -- Overview ---------------------------------------------------------------
  function overviewTab(c, data) {
    const formats = ['IMAGE', 'AUDIO', 'VIDEO']
    const mins = [2, 5, 10, 15, 20]
    const hasLessons = (data.modules || []).some((m) => m.lessons.length)
    return `
      <section class="card card-pad stack stack-3">
        <h3 style="font-size:1.05rem">Course details</h3>
        <div class="field"><label for="o-title">Title</label><input class="input" id="o-title" value="${esc(c.title)}" maxlength="160"></div>
        <div class="field"><label for="o-desc">Description</label><textarea class="textarea" id="o-desc" rows="2" maxlength="2000">${esc(c.description || '')}</textarea></div>
        <div class="two-col" style="gap:14px">
          <div class="field"><label for="o-format">Format learners receive</label><select class="select" id="o-format">${formats.map((f) => `<option value="${f}" ${f === c.primary_modality ? 'selected' : ''}>${FORMAT_LABEL[f]}</option>`).join('')}</select></div>
          <div class="field"><label for="o-min">Lesson length</label><select class="select" id="o-min">${mins.map((m) => `<option value="${m}" ${m === c.lesson_duration_minutes ? 'selected' : ''}>${m} minutes</option>`).join('')}</select></div>
        </div>
        <div class="field"><label for="o-inst">Extra instructions for the assistant</label><textarea class="textarea" id="o-inst" rows="2" maxlength="2000">${esc(c.additional_instructions || '')}</textarea></div>
        <div class="row gap-2">
          <button class="btn btn-ghost" id="o-save">Save details</button>
          <button class="btn btn-accent" id="o-generate">${icon('sparkle', 16)} ${hasLessons ? 'Regenerate course' : 'Generate course'}</button>
        </div>
        <p class="tiny muted">The assistant reads your sources (or your title), then drafts modules, lessons, recall questions and ${FORMAT_LABEL[c.primary_modality].toLowerCase()} assets at ${c.lesson_duration_minutes} minutes each. Nothing is published until you approve it.</p>
      </section>
      ${data.job ? `<section class="card card-pad stack stack-2" style="margin-top:16px">
        <div class="row-between"><h3 style="font-size:1.05rem">Last generation run</h3><span class="badge ${STATUS_TONE[data.job.status === 'COMPLETED' ? 'CONTENT_REVIEW' : data.job.status === 'FAILED' ? 'GENERATION_FAILED' : 'GENERATING']}">${esc(statusLabel(data.job.status))}</span></div>
        <div class="bar"><i style="width:${data.job.progress_percentage || 0}%"></i></div>
        <ul class="check-list">${(data.job.stage_log || []).map((s) => `<li>${icon('check', 15)}<span><strong>${esc(s.stage)}</strong> — ${esc(s.detail)}</span></li>`).join('')}</ul>
      </section>` : ''}`
  }

  // -- Sources ----------------------------------------------------------------
  function sourcesTab(c, data) {
    const rows = (data.sources || []).map((s) => `<div class="row-between" style="gap:12px;padding:12px 0;border-bottom:1px solid var(--line);flex-wrap:wrap">
      <div>
        <div class="row gap-2 row-wrap"><span class="badge">${esc(s.file_type)}</span><span class="badge ${s.processing_status === 'COMPLETED' ? 'badge-green' : s.processing_status === 'FAILED' ? 'badge-red' : 'badge-gold'}">${esc(statusLabel(s.processing_status))}</span></div>
        <div class="small" style="font-weight:600;margin-top:6px">${esc(s.file_name)}</div>
        <div class="tiny muted">${s.text_length ? `${Math.round(s.text_length / 1000)}k characters read` : s.transcript_length ? `${Math.round(s.transcript_length / 1000)}k characters of transcript` : 'no text yet'} · ${esc(timeAgo(s.created_at))}</div>
        ${s.processing_error ? `<div class="tiny" style="color:var(--red);margin-top:4px">${esc(s.processing_error)}</div>` : ''}
      </div>
      <button class="btn btn-sm btn-ghost" data-del-src="${esc(s.id)}">${icon('trash', 14)} Remove</button>
    </div>`).join('')
    return `
      <section class="card card-pad stack stack-3">
        <h3 style="font-size:1.05rem">Upload a source</h3>
        <p class="small muted">PDF files are read directly. For audio or video, paste the transcript — the assistant works from the text.</p>
        <div class="row gap-2 row-wrap">
          <button type="button" class="btn btn-sm btn-ghost" data-src-type="PDF">${icon('text', 15)} PDF</button>
          <button type="button" class="btn btn-sm btn-ghost" data-src-type="AUDIO">${icon('headphones', 15)} Audio + transcript</button>
          <button type="button" class="btn btn-sm btn-ghost" data-src-type="VIDEO">${icon('video', 15)} Video + transcript</button>
        </div>
        <div class="field"><label for="s-file">File</label><input class="input" id="s-file" type="file" accept=".pdf,.mp3,.m4a,.wav,.mp4,.mov,.webm"></div>
        <div class="field" id="s-transcript-wrap" hidden><label for="s-transcript">Transcript</label><textarea class="textarea" id="s-transcript" rows="6" placeholder="Paste the transcript of the audio or video here…"></textarea></div>
        <div id="s-err" aria-live="assertive"></div>
        <div class="row gap-2"><button class="btn btn-accent" id="s-go">${icon('sparkle', 16)} Read source</button></div>
        <p class="tiny muted">Files up to 6 MB. The assistant will report why a file could not be read instead of guessing.</p>
      </section>
      <section class="card card-pad" style="margin-top:16px">
        <h3 style="font-size:1.05rem;margin-bottom:6px">Attached sources (${(data.sources || []).length})</h3>
        ${rows || `<p class="small muted" style="padding:8px 0">No sources yet. ${c.source_type === 'TITLE_ONLY' ? 'This course was started from a title — you can still add documents.' : 'Upload one to give the assistant material to work from.'}</p>`}
      </section>`
  }

  // -- Content ----------------------------------------------------------------
  function contentTab(c, data) {
    if (!(data.modules || []).length) {
      return `<section class="card" style="padding:32px">${emptyState({ icon: 'sparkle', title: 'No generated content yet', body: 'Go to Overview and run the assistant. It will plan modules, lessons, questions and assets from your source.', action: `<button class="btn btn-accent" onclick="location.href='/author/courses/${esc(c.id)}?tab=overview'">Open Overview</button>` })}</section>`
    }
    return `
      <div class="row-between" style="margin-bottom:12px">
        <p class="small muted">Edit any lesson, regenerate a single lesson, or preview it in the learner player. Edits revoke approval — approve again before publishing.</p>
        <button class="btn btn-sm btn-ghost" id="preview-first">${icon('eye', 15)} Preview first lesson</button>
      </div>
      ${data.modules.map((m, mi) => `<section class="card card-pad" style="margin-bottom:14px">
        <p class="eyebrow no-rule">Module ${mi + 1} · ${m.estimated_duration_minutes} min</p>
        <h3 style="font-size:1.15rem;margin:6px 0 4px">${esc(m.title)}</h3>
        <p class="tiny muted" style="margin-bottom:10px">${esc(m.description || '')}</p>
        ${m.lessons.map((l) => `<div class="row-between" style="gap:12px;padding:10px 0;border-top:1px solid var(--line);flex-wrap:wrap">
          <div class="grow" style="min-width:220px">
            <div class="small" style="font-weight:600">${esc(l.title)}</div>
            <div class="tiny muted">${esc((l.description || '').slice(0, 140))}</div>
            <div class="row gap-2 row-wrap" style="margin-top:6px">
              <span class="badge badge-outline">${icon(FORMAT_ICON[l.primary_modality] || 'headphones', 11)} ${esc(FORMAT_LABEL[l.primary_modality] || l.primary_modality)}</span>
              <span class="badge">${icon('clock', 11)} ${l.duration_minutes} min</span>
              <span class="badge">${(l.questions || []).length} question${(l.questions || []).length === 1 ? '' : 's'}</span>
              <span class="badge ${l.generation_status === 'COMPLETED' ? 'badge-green' : 'badge-gold'}">${esc(statusLabel(l.generation_status))}</span>
            </div>
          </div>
          <div class="row gap-2">
            <button class="btn btn-sm btn-ghost" data-edit-lesson="${esc(l.id)}">${icon('edit', 14)} Edit</button>
            <button class="btn btn-sm btn-ghost" data-regen-lesson="${esc(l.id)}">${icon('refresh', 14)} Regenerate</button>
            <button class="btn btn-sm btn-accent" data-preview-lesson="${esc(l.id)}">${icon('eye', 14)} Preview</button>
          </div>
        </div>`).join('')}
      </section>`).join('')}`
  }

  // -- Review -----------------------------------------------------------------
  function reviewTab(c, data) {
    const v = data.current_version
    if (!v) {
      return `<section class="card" style="padding:32px">${emptyState({ icon: 'shield', title: 'Nothing to review yet', body: 'Generate the course first, then review the quality checks and approve the version.' })}</section>`
    }
    const qr = v.quality_report || {}
    const checks = (qr.checks || []).map((ch) => `<div class="row gap-2" style="padding:8px 0;border-bottom:1px solid var(--line)">
      <span class="badge ${ch.status === 'pass' ? 'badge-green' : ch.status === 'warn' ? 'badge-gold' : 'badge-red'}">${esc(ch.status)}</span>
      <div class="grow"><div class="small" style="font-weight:600">${esc(ch.label)}</div><div class="tiny muted">${esc(ch.detail)}</div></div>
    </div>`).join('')
    const approved = v.status === 'APPROVED' || v.status === 'PUBLISHED'
    return `
      <div class="two-col" style="gap:16px;align-items:start">
        <section class="card card-pad">
          <div class="row-between" style="margin-bottom:8px"><h3 style="font-size:1.05rem">Quality report · v${v.version_number}</h3><span class="badge ${(qr.failed || 0) === 0 ? 'badge-green' : 'badge-red'}">${qr.score ?? 0}%</span></div>
          <p class="small muted" style="margin-bottom:10px">${esc(qr.summary || '')}</p>
          ${checks || '<p class="small muted">No checks recorded.</p>'}
        </section>
        <section class="card card-pad stack stack-3">
          <h3 style="font-size:1.05rem">Approve this version</h3>
          <p class="small muted">Approval is tied to <strong>version ${v.version_number}</strong> and becomes immutable. Any later edit revokes it and you approve again.</p>
          <label class="row gap-2 small"><input type="checkbox" id="rv-previewed" ${previewed ? 'checked' : ''}> I have previewed the content in the learner player</label>
          <textarea class="textarea" id="rv-note" rows="2" placeholder="Optional note for your records"></textarea>
          <button class="btn btn-accent" id="rv-approve" ${approved ? 'disabled' : ''}>${approved ? `${icon('check', 16)} Version ${v.version_number} approved` : `${icon('shield', 16)} Approve version ${v.version_number}`}</button>
          <hr class="rule">
          <h3 style="font-size:.95rem">History</h3>
          <div class="stack stack-2">
            ${(data.versions || []).map((x) => `<div class="row gap-2"><span class="badge">v${x.version_number}</span><span class="tiny muted">${esc(statusLabel(x.status))} · ${esc(timeAgo(x.created_at))}</span></div>`).join('') || '<span class="small muted">No versions yet.</span>'}
          </div>
        </section>
      </div>`
  }

  // -- Publish ----------------------------------------------------------------
  function publishTab(c, data) {
    const v = data.current_version
    const canPublish = c.status !== 'PUBLISHED' && v && v.status === 'APPROVED' && (data.approvals || []).some((a) => a.approval_status === 'APPROVED' && a.course_version_id === v.id)
    return `
      <div class="two-col" style="gap:16px;align-items:start">
        <section class="card card-pad stack stack-3">
          <h3 style="font-size:1.05rem">Publish to learners</h3>
          <p class="small muted">Publishing makes the approved version available in the learner library — Explore, the curriculum roadmap and the session player — using the same architecture as the curated lessons.</p>
          ${c.status === 'PUBLISHED'
            ? `<div class="notice">${icon('check', 16)}<span>Published ${esc(timeAgo(c.published_at))} as <strong>${esc(c.published_topic_id)}</strong>.</span></div>
               <div class="row gap-2"><a class="btn btn-accent" href="/curriculum/${esc(c.published_topic_id)}" data-link>${icon('external', 15)} Open in learner app</a><button class="btn btn-ghost" id="pb-unpublish">Unpublish</button></div>`
            : `<button class="btn btn-accent" id="pb-publish" ${canPublish ? '' : 'disabled'}>${icon('zap', 16)} Publish approved version</button>
               ${canPublish ? '' : `<p class="tiny muted">${!v ? 'Generate and approve a version first.' : v.status !== 'APPROVED' ? 'Approve the current version before publishing.' : 'An approval record is required.'}</p>`}`}
        </section>
        <section class="card card-pad stack stack-2">
          <h3 style="font-size:1.05rem">Version history</h3>
          ${(data.versions || []).map((x) => `<div class="row gap-2"><span class="badge ${x.status === 'PUBLISHED' ? 'badge-green' : x.status === 'APPROVED' ? 'badge-green' : ''}">v${x.version_number}</span><span class="tiny muted">${esc(statusLabel(x.status))}</span></div>`).join('') || '<span class="small muted">No versions yet.</span>'}
        </section>
      </div>`
  }

  // -- Bindings ---------------------------------------------------------------
  function bind(data) {
    const c = data.course
    root.querySelector('#o-save')?.addEventListener('click', async () => {
      try {
        await api(`/author/courses/${courseId}`, { method: 'PATCH', body: {
          title: root.querySelector('#o-title').value.trim(),
          description: root.querySelector('#o-desc').value.trim(),
          primary_modality: root.querySelector('#o-format').value,
          lesson_duration_minutes: Number(root.querySelector('#o-min').value),
          additional_instructions: root.querySelector('#o-inst').value.trim(),
          expected_version: c.version,
        } })
        toast('Course details saved.', 'ok'); draw()
      } catch (err) { toast(err.message || 'Could not save.', 'err') }
    })
    root.querySelector('#o-generate')?.addEventListener('click', async () => {
      const btn = root.querySelector('#o-generate')
      btn.disabled = true
      try {
        await api(`/author/courses/${courseId}`, { method: 'PATCH', body: {
          primary_modality: root.querySelector('#o-format').value,
          lesson_duration_minutes: Number(root.querySelector('#o-min').value),
          additional_instructions: root.querySelector('#o-inst').value.trim(),
          expected_version: c.version,
        } })
        await api(`/author/courses/${courseId}/generate`, { method: 'POST', body: {
          primary_modality: root.querySelector('#o-format').value,
          lesson_duration_minutes: Number(root.querySelector('#o-min').value),
          additional_instructions: root.querySelector('#o-inst').value.trim(),
        } })
        toast('The assistant generated a new version. Review it before approving.', 'ok')
        navigate(`/author/courses/${courseId}?tab=content`); draw()
      } catch (err) { btn.disabled = false; toast(err.message || 'Generation failed.', 'err') }
    })

    // sources
    let srcType = 'PDF'
    const paintTypes = () => root.querySelectorAll('[data-src-type]').forEach((b) => { b.classList.toggle('btn-accent', b.dataset.srcType === srcType); b.classList.toggle('btn-ghost', b.dataset.srcType !== srcType) })
    root.querySelectorAll('[data-src-type]').forEach((b) => b.addEventListener('click', () => {
      srcType = b.dataset.srcType; paintTypes()
      const wrap = root.querySelector('#s-transcript-wrap'); if (wrap) wrap.hidden = srcType === 'PDF'
    }))
    paintTypes()
    root.querySelector('#s-go')?.addEventListener('click', async () => {
      const file = root.querySelector('#s-file')?.files?.[0]
      const transcript = root.querySelector('#s-transcript')?.value.trim() || ''
      const errBox = root.querySelector('#s-err')
      errBox.innerHTML = ''
      if (srcType === 'PDF' && !file) { errBox.innerHTML = errorBox('Choose a PDF file to upload.'); return }
      if (srcType !== 'PDF' && !file && transcript.length < 60) { errBox.innerHTML = errorBox('Choose the file and paste its transcript (at least a paragraph).'); return }
      const btn = root.querySelector('#s-go'); btn.disabled = true
      try {
        const body = { file_type: srcType, mime_type: file?.type || '', file_size: file?.size || 0, file_name: file?.name || `${srcType.toLowerCase()}-transcript.txt`, transcript }
        if (srcType === 'PDF') body.data_base64 = await fileToBase64(file)
        const res = await api(`/author/courses/${courseId}/sources`, { method: 'POST', body })
        if (res.source?.processing_status === 'FAILED') { errBox.innerHTML = errorBox(res.source.processing_error || 'The source could not be read.'); btn.disabled = false; return }
        toast('Source read. Generate the course when ready.', 'ok'); draw()
      } catch (err) { btn.disabled = false; errBox.innerHTML = errorBox(err.message || 'Upload failed.') }
    })
    root.querySelectorAll('[data-del-src]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/author/sources/${b.dataset.delSrc}`, { method: 'DELETE' }); toast('Source removed.', 'ok'); draw() }
      catch (err) { toast(err.message, 'err') }
    }))

    // preview
    async function doPreview(lessonId) {
      try {
        const res = await api(`/author/courses/${courseId}/preview`, { method: 'POST', body: { lesson_id: lessonId || null } })
        previewed = true
        openModal(`<div class="sheet-head"><h3>Preview ready</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
          <div class="notice" style="margin-bottom:12px">${icon('eye', 16)}<span><strong>AUTHOR PREVIEW — NOT YET PUBLISHED.</strong> Learners cannot see this. Preview activity is never counted as learner progress.</span></div>
          <p class="small muted" style="margin-bottom:14px">“${esc(res.lesson_title)}” opens in the existing learner player with your chosen ${esc(FORMAT_LABEL[res.modality] || res.modality)} format and ${res.duration_minutes}-minute blueprint.</p>
          <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" data-close>Close</button><a class="btn btn-accent" href="${esc(res.play_url)}" data-link>Open learner preview ${icon('arrowRight', 16)}</a></div>`, { label: 'Preview ready' })
      } catch (err) { toast(err.message || 'Could not build the preview.', 'err') }
    }
    root.querySelector('#preview-first')?.addEventListener('click', () => doPreview(null))
    root.querySelectorAll('[data-preview-lesson]').forEach((b) => b.addEventListener('click', () => doPreview(b.dataset.previewLesson)))

    // lesson edit
    root.querySelectorAll('[data-edit-lesson]').forEach((b) => b.addEventListener('click', () => {
      const lesson = data.modules.flatMap((m) => m.lessons).find((l) => l.id === b.dataset.editLesson)
      const seed = lesson?.seed || {}
      const field = (id, label, val, rows = 2) => `<div class="field"><label for="${id}">${esc(label)}</label><textarea class="textarea" id="${id}" rows="${rows}">${esc(val || '')}</textarea></div>`
      openModal(`<div class="sheet-head"><h3>Edit lesson</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
        <p class="small muted" style="margin-bottom:12px">Saving revokes any existing approval — you will approve the new content again.</p>
        <div class="stack stack-3">
          <div class="field"><label for="le-title">Lesson title</label><input class="input" id="le-title" value="${esc(lesson.title)}" maxlength="160"></div>
          ${field('le-hook', 'Opening — key line', seed.hook?.key)}
          ${field('le-hook-script', 'Opening — narration script', seed.hook?.script, 3)}
          ${(seed.concepts || []).map((cc, i) => `<div class="field"><label for="le-c${i}-title">Concept ${i + 1} — title</label><input class="input" id="le-c${i}-title" value="${esc(cc.title)}" maxlength="120"><textarea class="textarea" id="le-c${i}-script" rows="3" style="margin-top:6px">${esc(cc.script)}</textarea><p class="hint">Title above · script below</p></div>`).join('')}
          ${field('le-example', 'Example — key line', seed.example?.key)}
        </div>
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="le-save">Save lesson</button></div>`, { wide: true, label: 'Edit lesson', onMount(sheet, modal) {
          sheet.querySelector('#le-save').addEventListener('click', async () => {
            const nextSeed = JSON.parse(JSON.stringify(seed || {}))
            nextSeed.hook = { ...(nextSeed.hook || {}), key: sheet.querySelector('#le-hook').value.trim(), script: sheet.querySelector('#le-hook-script').value.trim() }
            ;(nextSeed.concepts || []).forEach((cc, i) => {
              const t = sheet.querySelector(`#le-c${i}-title`); const s = sheet.querySelector(`#le-c${i}-script`)
              if (t) cc.title = t.value.trim(); if (s) cc.script = s.value.trim(); cc.key = s ? s.value.trim().slice(0, 120) : cc.key
            })
            nextSeed.example = { ...(nextSeed.example || {}), key: sheet.querySelector('#le-example').value.trim() }
            try {
              await api(`/author/lessons/${lesson.id}`, { method: 'PATCH', body: { title: sheet.querySelector('#le-title').value.trim(), seed: nextSeed } })
              modal.close(); toast('Lesson saved. Approve the new content before publishing.', 'ok'); draw()
            } catch (err) { toast(err.message || 'Could not save the lesson.', 'err') }
          })
        } })
    }))

    // lesson regenerate
    root.querySelectorAll('[data-regen-lesson]').forEach((b) => b.addEventListener('click', () => {
      openModal(`<div class="sheet-head"><h3>Regenerate this lesson</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
        <p class="small muted" style="margin-bottom:12px">The assistant rebuilds the lesson from your sources using the same format and duration. Add a hint to steer it.</p>
        <div class="field"><label for="rg-hint">Hint (optional)</label><input class="input" id="rg-hint" placeholder="e.g. Use a different example; simpler wording"></div>
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="rg-go">${icon('refresh', 15)} Regenerate</button></div>`, { label: 'Regenerate lesson', onMount(sheet, modal) {
          sheet.querySelector('#rg-go').addEventListener('click', async () => {
            try {
              await api(`/author/lessons/${b.dataset.regenLesson}/regenerate`, { method: 'POST', body: { instructions: sheet.querySelector('#rg-hint').value.trim() } })
              modal.close(); toast('Lesson regenerated. Review and approve again.', 'ok'); draw()
            } catch (err) { toast(err.message || 'Regeneration failed.', 'err') }
          })
        } })
    }))

    // review
    root.querySelector('#rv-approve')?.addEventListener('click', async (e) => {
      const checked = root.querySelector('#rv-previewed')?.checked || previewed
      if (!checked) { toast('Preview the content in the learner player first.', 'warn'); return }
      const btn = e.currentTarget; btn.disabled = true
      try {
        await api(`/author/courses/${courseId}/approve`, { method: 'POST', body: { course_version_id: data.current_version.id, previewed: true, note: root.querySelector('#rv-note')?.value.trim() || undefined } })
        toast('Version approved. You can publish it now.', 'ok')
        navigate(`/author/courses/${courseId}?tab=publish`); draw()
      } catch (err) { btn.disabled = false; toast(err.message || 'Could not approve.', 'err') }
    })

    // publish
    root.querySelector('#pb-publish')?.addEventListener('click', async () => {
      try {
        const res = await api(`/author/courses/${courseId}/publish`, { method: 'POST', body: {} })
        toast(`Published — learners can now find it in Explore (${res.lessons} lesson${res.lessons === 1 ? '' : 's'}).`, 'ok'); draw()
      } catch (err) { toast(err.message || 'Publish failed.', 'err') }
    })
    root.querySelector('#pb-unpublish')?.addEventListener('click', async () => {
      try { await api(`/author/courses/${courseId}/unpublish`, { method: 'POST', body: {} }); toast('Unpublished. Learners can no longer start it.', 'ok'); draw() }
      catch (err) { toast(err.message || 'Unpublish failed.', 'err') }
    })
  }

  await draw()
}
