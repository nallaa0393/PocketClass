// Library and Profile views.
import { api, esc, icon, navigate, setPageTitle, state, shell, toast, timeAgo, emptyState, openModal, confirmDialog, loadSession, logout, persistDisplayPrefs, initials } from '../core.js'

const TABS = ['saved', 'bookmarks', 'notes', 'downloads']

// ---------------------------------------------------------------------------
// Library — /library
// ---------------------------------------------------------------------------
export async function renderLibrary({ root, query, seq }) {
  setPageTitle('Library')
  let data
  try { data = await api('/library') } catch (err) {
    root.innerHTML = shell({ active: 'library', content: emptyState({ icon: 'library', title: 'Could not load your library', body: err.message }) })
    return
  }
  if (seq !== undefined && !document.contains(root)) return
  let tab = TABS.includes(query.tab) ? query.tab : 'saved'

  function draw() {
    const counts = { saved: data.saved_topics.length, bookmarks: data.bookmarks.length, notes: data.notes.length, downloads: data.downloads.length }
    const labels = { saved: 'Saved topics', bookmarks: 'Bookmarks', notes: 'Notes', downloads: 'Offline' }
    let body = ''
    if (tab === 'saved') {
      body = data.saved_topics.length
        ? `<div class="topic-grid">${data.saved_topics.map((s) => `<a class="card card-hover topic-card" href="/curriculum/${esc(s.topic_id)}" data-link style="padding:20px">
            <div class="top"><div class="mark-tile sm" style="--hue:220">${esc((s.title || '·')[0])}</div><span class="badge badge-outline">${esc(s.category || '')}</span></div>
            <div><h3 style="font-size:1.2rem">${esc(s.title)}</h3><p class="small muted" style="margin-top:6px">${esc(s.tagline || '')}</p></div>
            <div class="meta"><span>${icon('clock', 13)} saved ${esc(timeAgo(s.created_at))}</span><button class="btn-raw tiny" data-unsave="${esc(s.id)}" aria-label="Remove saved topic">${icon('trash', 15)}</button></div>
          </a>`).join('')}</div>`
        : emptyState({ icon: 'bookmark', title: 'No saved topics yet', body: 'Save a topic from its roadmap page and it will show up here.', action: '<a class="btn btn-accent" href="/explore" data-link>Explore topics</a>' })
    } else if (tab === 'bookmarks') {
      body = data.bookmarks.length
        ? `<div class="stack stack-2">${data.bookmarks.map((b) => `<div class="card card-pad row-between" style="flex-wrap:wrap">
            <div class="row gap-3"><span class="mark-tile sm" style="--hue:200">${icon('bookmark', 17)}</span><div><div style="font-weight:600">${esc(b.label || b.concept_label || 'Bookmark')}</div><div class="tiny muted">${esc(b.topic_title || '')}${b.sub_topic_title ? ' · ' + esc(b.sub_topic_title) : ''} · ${Math.round((b.offset_ms || 0) / 1000)}s · ${esc(timeAgo(b.created_at))}</div></div></div>
            <button class="btn-raw" data-del-bookmark="${esc(b.id)}" aria-label="Delete bookmark">${icon('trash', 16)}</button>
          </div>`).join('')}</div>`
        : emptyState({ icon: 'bookmark', title: 'No bookmarks yet', body: 'While a lesson plays, press Bookmark to keep the moment you are on.' })
    } else if (tab === 'notes') {
      body = data.notes.length
        ? `<div class="stack stack-3">${data.notes.map((n) => `<article class="card note-card">
            <div class="row-between"><div class="tiny muted">${esc(n.topic_title || 'General')}${n.sub_topic_title ? ' · ' + esc(n.sub_topic_title) : ''} · ${esc(timeAgo(n.updated_at))}</div><button class="btn-raw" data-del-note="${esc(n.id)}" aria-label="Delete note">${icon('trash', 16)}</button></div>
            <p class="note-body">${esc(n.body)}</p>
            <button class="btn btn-ghost btn-sm" data-edit-note="${esc(n.id)}">${icon('edit', 14)} Edit</button>
          </article>`).join('')}</div>`
        : emptyState({ icon: 'note', title: 'No notes yet', body: 'Jot down what you want to remember while a lesson plays.' })
    } else {
      body = data.downloads.length
        ? `<div class="stack stack-2">${data.downloads.map((d) => `<div class="card card-pad row-between" style="flex-wrap:wrap">
            <div class="row gap-3"><span class="mark-tile sm" style="--hue:160">${icon(d.modality === 'video' ? 'video' : d.modality === 'audio' ? 'headphones' : 'image', 17)}</span><div><div style="font-weight:600">${esc(d.title || d.sub_topic_title || 'Lesson')}</div><div class="tiny muted">${esc(d.modality)} · ${Math.round((d.size_bytes || 0) / 1000)} KB · expires ${esc(timeAgo(d.expires_at))}</div></div></div>
            <button class="btn btn-sm btn-ghost" data-del-download="${esc(d.id)}">Remove</button>
          </div>`).join('')}</div>`
        : emptyState({ icon: 'download', title: 'Nothing downloaded', body: 'Download a lesson from the player to use it without a connection.' })
    }

    const used = Math.round((data.storage_usage?.used_bytes || 0) / 1000)
    root.innerHTML = shell({ active: 'library', navCount: counts.bookmarks + counts.notes, content: `
      <header class="page-head">
        <div><p class="eyebrow">Library</p><h1 style="margin-top:8px">Everything you've kept.</h1></div>
        <div class="row gap-2"><span class="badge">${icon('download', 12)} ${used} KB cached</span></div>
      </header>
      <div class="tab-row" role="tablist">${TABS.map((t) => `<button role="tab" class="tab-btn" aria-selected="${tab === t}" data-tab="${t}">${labels[t]}<span class="n">${counts[t]}</span></button>`).join('')}</div>
      <div id="lib-body">${body}</div>
    ` })
    bind()
  }

  function bind() {
    root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; draw() }))
    root.querySelectorAll('[data-unsave]').forEach((b) => b.addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation()
      try { await api(`/library/saved-topics/${b.dataset.unsave}`, { method: 'DELETE' }); data.saved_topics = data.saved_topics.filter((x) => x.id !== b.dataset.unsave); draw(); toast('Removed from library.', 'ok') } catch (err) { toast(err.message, 'err') }
    }))
    root.querySelectorAll('[data-del-bookmark]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/bookmarks/${b.dataset.delBookmark}`, { method: 'DELETE' }); data.bookmarks = data.bookmarks.filter((x) => x.id !== b.dataset.delBookmark); draw() } catch (err) { toast(err.message, 'err') }
    }))
    root.querySelectorAll('[data-del-note]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/notes/${b.dataset.delNote}`, { method: 'DELETE' }); data.notes = data.notes.filter((x) => x.id !== b.dataset.delNote); draw() } catch (err) { toast(err.message, 'err') }
    }))
    root.querySelectorAll('[data-edit-note]').forEach((b) => b.addEventListener('click', () => {
      const note = data.notes.find((n) => n.id === b.dataset.editNote)
      if (!note) return
      openModal(`<div class="sheet-head"><h3>Edit note</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
        <div class="field"><label class="sr-only" for="nbody">Note</label><textarea class="textarea" id="nbody" maxlength="5000">${esc(note.body)}</textarea></div>
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="save">Save</button></div>`, { label: 'Edit note', onMount(sheet, modal) {
          sheet.querySelector('#save').addEventListener('click', async () => {
            const body = sheet.querySelector('#nbody').value.trim()
            if (!body) return toast('Write something first.', 'warn')
            try {
              const res = await api(`/notes/${note.id}`, { method: 'PATCH', body: { body, expected_version: note.version } })
              note.body = res.body; note.version = res.version; note.updated_at = res.updated_at
              modal.close(); draw(); toast('Note updated.', 'ok')
            } catch (err) {
              if (err.status === 409) { modal.close(); toast('Changed elsewhere — your version was saved as a conflict copy.', 'warn'); const fresh = await api('/library'); data.notes = fresh.notes; draw() }
              else toast(err.message, 'err')
            }
          })
        } })
    }))
    root.querySelectorAll('[data-del-download]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/downloads/${b.dataset.delDownload}`, { method: 'DELETE' }); try { localStorage.removeItem(`tessel.offline.${b.dataset.delDownload}`) } catch {} data.downloads = data.downloads.filter((x) => x.id !== b.dataset.delDownload); draw() } catch (err) { toast(err.message, 'err') }
    }))
  }

  draw()
}

// ---------------------------------------------------------------------------
// Profile — /profile
// ---------------------------------------------------------------------------
export async function renderProfile({ root, seq }) {
  setPageTitle('Profile')
  let me
  try { me = await api('/users/me') } catch (err) {
    root.innerHTML = shell({ active: 'profile', content: emptyState({ icon: 'user', title: 'Could not load your profile', body: err.message }) })
    return
  }
  if (seq !== undefined && !document.contains(root)) return
  const u = me.user
  let prefs = me.preferences
  let devices = []
  try { devices = (await api('/users/me/devices')).items } catch {}

  const toggleRow = (id, title, sub) => `<div class="setting-row"><div><div class="lbl">${title}</div><div class="sub">${sub}</div></div><label class="toggle"><input type="checkbox" data-pref="${id}" ${prefs[id] ? 'checked' : ''}><span class="toggle-track"></span><span class="sr-only">${title}</span></label></div>`

  const content = `
    <header class="page-head">
      <div class="row gap-4" style="align-items:center">
        <span class="avatar lg accent" aria-hidden="true">${esc(initials(u.display_name))}</span>
        <div><p class="eyebrow">Profile</p><h1 style="margin-top:6px">${esc(u.display_name)}</h1><p class="tiny muted">${esc(u.email)} · ${esc(u.role.replace('_', ' '))}</p></div>
      </div>
      ${u.role !== 'learner' ? `<a class="btn btn-ghost btn-sm" href="/admin/dashboard" data-link>${icon('shield', 15)} Admin console</a>` : ''}
    </header>

    <div class="profile-grid">
      <div class="stack stack-4">
        <section class="card card-pad">
          <h3 style="font-size:1.1rem;margin-bottom:6px">Your goal</h3>
          <p class="tiny muted" style="margin-bottom:12px">Used to shape recommendations. Never shared.</p>
          <div class="field"><label class="sr-only" for="goal">Goal</label><textarea class="textarea" id="goal" maxlength="300" placeholder="e.g. Remember what I read">${esc(u.goal || '')}</textarea></div>
          <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn btn-sm btn-accent" id="save-goal">Save goal</button></div>
        </section>

        <section class="card card-pad">
          <h3 style="font-size:1.1rem;margin-bottom:6px">Learning preferences</h3>
          <div class="setting-row"><div><div class="lbl">Daily minutes</div><div class="sub">How much time you usually have.</div></div>
            <select class="select" id="daily" style="width:auto">${[5, 10, 15, 20, 30, 45].map((m) => `<option value="${m}" ${prefs.daily_minutes === m ? 'selected' : ''}>${m} min</option>`).join('')}</select></div>
          <div class="setting-row"><div><div class="lbl">Default format</div><div class="sub">Applied when you start a lesson.</div></div>
            <select class="select" id="modality" style="width:auto">${[['agent_decides', 'Let Tessel decide'], ['audio', 'Audio'], ['video', 'Video'], ['picture', 'Picture']].map(([v, l]) => `<option value="${v}" ${prefs.default_modality === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="setting-row"><div><div class="lbl">Preferred length</div><div class="sub">Your usual session budget.</div></div>
            <select class="select" id="tier" style="width:auto">${[['nano', 'Nano · 2 min'], ['quick', 'Quick · 5 min'], ['standard', 'Standard · 10 min'], ['deep', 'Deep · 15 min'], ['mastery', 'Mastery · 20 min']].map(([v, l]) => `<option value="${v}" ${prefs.default_duration_tier === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="setting-row"><div><div class="lbl">How Tessel works with you</div><div class="sub">You can change this per session.</div></div>
            <select class="select" id="mode" style="width:auto">${[['user_driven', 'I drive'], ['hybrid', 'Co-pilot'], ['agent_driven', 'Agent-driven']].map(([v, l]) => `<option value="${v}" ${prefs.execution_mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        </section>

        <section class="card card-pad">
          <h3 style="font-size:1.1rem;margin-bottom:6px">Accessibility</h3>
          <p class="tiny muted" style="margin-bottom:10px">Applied immediately and remembered on this device.</p>
          ${toggleRow('captions_enabled', 'Captions on video', 'Synchronized captions by default.')}
          ${toggleRow('transcript_default', 'Transcript open by default', 'Keep the text panel visible in the player.')}
          ${toggleRow('reduced_motion', 'Reduce motion', 'Static cards instead of animated scenes.')}
          ${toggleRow('high_contrast', 'High contrast', 'Stronger borders and contrast everywhere.')}
          ${toggleRow('data_saver', 'Data saver', 'Prefer the lightest format by default.')}
          <div class="setting-row"><div><div class="lbl">Text size</div><div class="sub">Scale the whole interface.</div></div>
            <div class="row gap-2"><button class="btn btn-soft btn-sm" data-scale="-1" aria-label="Smaller text">A−</button><span class="mono" id="scale-val" style="min-width:44px;text-align:center">${Math.round(prefs.text_scale * 100)}%</span><button class="btn btn-soft btn-sm" data-scale="1" aria-label="Larger text">A+</button></div>
          </div>
        </section>
      </div>

      <div class="stack stack-4">
        <section class="card card-pad">
          <h3 style="font-size:1.1rem;margin-bottom:6px">Recall reminders</h3>
          <p class="tiny muted" style="margin-bottom:10px">Spaced reviews are scheduled whether or not reminders are on — they still appear on Home.</p>
          <div class="setting-row"><div><div class="lbl">Allow reminders</div><div class="sub">Never used for marketing.</div></div><label class="toggle"><input type="checkbox" id="consent" ${prefs.notification_consent ? 'checked' : ''}><span class="toggle-track"></span><span class="sr-only">Allow reminders</span></label></div>
          <div class="setting-row"><div><div class="lbl">Frequency</div><div class="sub">Recall-only nudges only when a review is due.</div></div>
            <select class="select" id="freq" style="width:auto" ${prefs.notification_consent ? '' : 'disabled'}>${[['recall_only', 'Recall only'], ['daily', 'Daily digest'], ['weekly', 'Weekly digest'], ['off', 'Off']].map(([v, l]) => `<option value="${v}" ${prefs.notification_frequency === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        </section>

        <section class="card card-pad">
          <h3 style="font-size:1.1rem;margin-bottom:6px">Your data</h3>
          <p class="tiny muted" style="margin-bottom:12px">Export everything we hold, or ask us to delete it.</p>
          <div class="row gap-2 row-wrap">
            <button class="btn btn-sm btn-ghost" id="export">${icon('download', 15)} Export my data</button>
            <button class="btn btn-sm btn-danger" id="delete-acc">Request deletion</button>
          </div>
          <div class="row gap-4" style="margin-top:14px">
            <div><div class="serif" style="font-size:1.5rem">${me.stats.sessions_completed}</div><div class="k mono muted">Sessions</div></div>
            <div><div class="serif" style="font-size:1.5rem">${me.stats.nodes_completed}</div><div class="k mono muted">Lessons</div></div>
            <div><div class="serif" style="font-size:1.5rem">${me.stats.notes}</div><div class="k mono muted">Notes</div></div>
          </div>
        </section>

        <section class="card card-pad">
          <h3 style="font-size:1.1rem;margin-bottom:6px">Devices</h3>
          <div class="stack stack-2" style="margin-top:10px">
            ${devices.map((d) => `<div class="row-between" style="padding:8px 0;border-bottom:1px solid var(--line)">
              <div><div class="small" style="font-weight:600">${esc(d.device_label || 'Browser')} ${d.current ? '<span class="badge badge-green">This device</span>' : ''}</div><div class="tiny muted">Last active ${esc(timeAgo(d.last_seen_at))}</div></div>
              ${d.current ? '' : `<button class="btn-raw tiny" data-revoke="${esc(d.id)}">Revoke</button>`}
            </div>`).join('') || '<p class="small muted">No active devices listed.</p>'}
          </div>
          <div class="row gap-2 row-wrap" style="margin-top:14px">
            <button class="btn btn-sm btn-ghost" id="logout-all">Sign out of all devices</button>
          </div>
        </section>

        <div class="row gap-2">
          <button class="btn btn-ghost grow" id="logout">${icon('logOut', 16)} Log out</button>
        </div>
      </div>
    </div>`

  root.innerHTML = shell({ active: 'profile', content })

  // ---- bindings --------------------------------------------------------------
  root.querySelectorAll('[data-pref]').forEach((el) => el.addEventListener('change', async () => {
    const key = el.dataset.pref
    try {
      const res = await api('/users/me/preferences', { method: 'PUT', body: { [key]: el.checked } })
      prefs = res.preferences
      state.prefs = prefs
      persistDisplayPrefs(prefs)
      toast('Preference saved.', 'ok')
      if (key === 'reduced_motion' || key === 'high_contrast' || key === 'text_scale') renderProfile({ root, seq: undefined })
    } catch (err) { toast(err.message, 'err'); el.checked = !el.checked }
  }))
  root.querySelectorAll('[data-scale]').forEach((b) => b.addEventListener('click', async () => {
    const next = Math.min(2, Math.max(0.8, Math.round((prefs.text_scale + Number(b.dataset.scale) * 0.1) * 10) / 10))
    try {
      const res = await api('/users/me/preferences', { method: 'PUT', body: { text_scale: next } })
      prefs = res.preferences; state.prefs = prefs; persistDisplayPrefs(prefs)
      root.querySelector('#scale-val').textContent = Math.round(next * 100) + '%'
    } catch (err) { toast(err.message, 'err') }
  }))
  for (const [id, key] of [['daily', 'daily_minutes'], ['modality', 'default_modality'], ['tier', 'default_duration_tier'], ['mode', 'execution_mode']]) {
    root.querySelector('#' + id)?.addEventListener('change', async (e) => {
      const value = key === 'daily_minutes' ? Number(e.target.value) : e.target.value
      try { const res = await api('/users/me/preferences', { method: 'PUT', body: { [key]: value } }); prefs = res.preferences; state.prefs = prefs; toast('Saved.', 'ok') } catch (err) { toast(err.message, 'err') }
    })
  }
  root.querySelector('#consent')?.addEventListener('change', async (e) => {
    try {
      const res = await api('/users/me/preferences', { method: 'PUT', body: { notification_consent: e.target.checked, notification_frequency: e.target.checked ? 'recall_only' : 'off' } })
      prefs = res.preferences; state.prefs = prefs
      root.querySelector('#freq').disabled = !e.target.checked
      toast(e.target.checked ? 'Reminders on.' : 'Reminders off.', 'ok')
    } catch (err) { toast(err.message, 'err'); e.target.checked = !e.target.checked }
  })
  root.querySelector('#freq')?.addEventListener('change', async (e) => {
    try { const res = await api('/users/me/preferences', { method: 'PUT', body: { notification_frequency: e.target.value } }); prefs = res.preferences } catch (err) { toast(err.message, 'err') }
  })
  root.querySelector('#save-goal')?.addEventListener('click', async () => {
    try {
      await api('/users/me', { method: 'PATCH', body: { goal: root.querySelector('#goal').value.trim() } })
      toast('Goal saved.', 'ok')
      await loadSession()
    } catch (err) { toast(err.message, 'err') }
  })
  root.querySelector('#export')?.addEventListener('click', async () => {
    try {
      const data = await api('/privacy/export', { method: 'POST' })
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.download = 'tessel-export.json'; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
      toast('Export downloaded.', 'ok')
    } catch (err) { toast(err.message, 'err') }
  })
  root.querySelector('#delete-acc')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Request account deletion?', body: 'Your account will be marked for deletion. You can cancel by signing in again within 30 days.', confirmLabel: 'Request deletion', danger: true })
    if (!ok) return
    try { await api('/privacy/deletion-request', { method: 'POST' }); toast('Deletion requested.', 'ok') } catch (err) { toast(err.message, 'err') }
  })
  root.querySelectorAll('[data-revoke]').forEach((b) => b.addEventListener('click', async () => {
    try { await api(`/users/me/devices/${b.dataset.revoke}`, { method: 'DELETE' }); b.closest('.row-between').remove(); toast('Device revoked.', 'ok') } catch (err) { toast(err.message, 'err') }
  }))
  root.querySelector('#logout-all')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Sign out of all devices?', body: 'Every session, including this one, will be revoked.', confirmLabel: 'Sign out everywhere', danger: true })
    if (!ok) return
    try { await api('/auth/logout-all', { method: 'POST', body: { include_current: true } }) } catch {}
    state.authed = false; state.user = null; state.prefs = null
    navigate('/welcome', { replace: true })
  })
  root.querySelector('#logout')?.addEventListener('click', async () => {
    await logout()
    toast('Signed out on this device.', 'ok')
  })
}
