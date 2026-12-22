// Admin governance console — /admin/*
import { api, esc, icon, navigate, setPageTitle, state, toast, openModal, timeAgo, loadSession, emptyState, errorBox } from '../core.js'

const NAV = [
  { id: 'dashboard', href: '/admin/dashboard', label: 'Telemetry', ic: 'activity' },
  { id: 'moderation', href: '/admin/moderation', label: 'Moderation', ic: 'flag' },
  { id: 'topics', href: '/admin/topics', label: 'Taxonomy', ic: 'layers' },
  { id: 'agents', href: '/admin/agents', label: 'Agents', ic: 'sliders' },
  { id: 'users', href: '/admin/users', label: 'Users', ic: 'users' },
  { id: 'audit', href: '/admin/audit-logs', label: 'Audit logs', ic: 'logs' },
]

export async function renderAdminLogin({ root }) {
  setPageTitle('Admin sign in')
  if (state.authed) { navigate('/admin/dashboard', { replace: true }); return }
  root.innerHTML = `<div class="mk-wrap" style="padding:80px 24px;max-width:520px">
    <p class="eyebrow">Administration</p>
    <h1 style="margin:14px 0 10px">Sign in with your admin account.</h1>
    <p class="lede">The console requires a privileged role. Every action is audited, and sensitive changes ask you to confirm your password first.</p>
    <div class="notice" style="margin-top:20px">${icon('shield', 17)}<span>Try the seeded operator: <strong>admin@tessel.app</strong> / <strong>tessel-admin-2026</strong></span></div>
    <div class="row gap-2" style="margin-top:24px"><a class="btn btn-accent" href="/auth?returnTo=/admin/dashboard" data-link>Go to sign in ${icon('arrowRight', 16)}</a><a class="btn btn-ghost" href="/welcome" data-link>Back</a></div>
  </div>`
}

function adminShell(active, content) {
  const u = state.user || { display_name: 'Admin', email: '' }
  return `<div class="admin-shell">
    <aside class="rail" aria-label="Admin">
      <a class="rail-brand" href="/admin/dashboard" data-link>
        <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span><span class="brand-name">Tessel</span><div class="brand-sub">Admin console</div></span>
      </a>
      <nav class="rail-nav" aria-label="Admin sections">
        ${NAV.map((n) => `<a class="rail-link" href="${n.href}" data-link ${active === n.id ? 'aria-current="page"' : ''}>${icon(n.ic, 18)}<span>${n.label}</span></a>`).join('')}
      </nav>
      <div class="rail-foot">
        <a class="rail-link" href="/home" data-link>${icon('arrowLeft', 18)}<span>Learner app</span></a>
        <div class="rail-user" style="margin-top:8px"><span class="avatar" aria-hidden="true">${esc((u.display_name || 'A')[0].toUpperCase())}</span><span class="grow" style="min-width:0"><div class="small" style="font-weight:600;color:#f6f2e9">${esc(u.display_name)}</div><div class="tiny" style="color:#a59e8c">${esc((u.role || '').replace('_', ' '))}</div></span></div>
      </div>
    </aside>
    <main class="admin-main" id="main">
      <div class="admin-top">
        <span class="admin-pill"><span class="dot"></span> tenant-default · policy 2026.12 · env production</span>
        <span class="admin-pill">${esc(new Date().toLocaleString())}</span>
      </div>
      ${content}
    </main>
  </div>
  <nav class="admin-tabbar" aria-label="Admin mobile">${NAV.slice(0, 5).map((n) => `<a class="tab" href="${n.href}" data-link ${active === n.id ? 'aria-current="page"' : ''}>${icon(n.ic, 20)}<span>${n.label}</span></a>`).join('')}</nav>`
}

export function renderAdmin(section) {
  const map = { dashboard: renderDashboard, moderation: renderModeration, topics: renderTopics, agents: renderAgents, users: renderUsers, audit: renderAudit }
  const fn = map[section] || renderDashboard
  return async (ctx) => {
    if (state.user?.role === 'learner') {
      ctx.root.innerHTML = `<div class="mk-wrap" style="padding:80px 24px;max-width:560px">
        <p class="eyebrow">403 · Forbidden</p>
        <h1 style="margin:14px 0 10px">This area needs a privileged role.</h1>
        <p class="lede">Your account is a learner account. Ask an administrator to grant you access.</p>
        <a class="btn btn-ghost" href="/home" data-link style="margin-top:20px">Back to Home</a></div>`
      return
    }
    try { await fn(ctx) } catch (err) {
      if (err.status === 401) { navigate('/auth?returnTo=' + ctx.path, { replace: true }); return }
      if (err.status === 403) { navigate('/admin/login', { replace: true }); return }
      ctx.root.innerHTML = adminShell(section, errorBox(err.message || 'Could not load this console.'))
    }
  }
}

// ---- sudo prompt -------------------------------------------------------------
function withSudo(fn) {
  const run = async () => {
    try { await fn() } catch (err) {
      if (err.status === 403 && (err.data?.error?.sudo_required || err.data?.sudo_required)) {
        promptSudo(() => fn())
        return
      }
      toast(err.message || 'Action failed.', 'err')
    }
  }
  return run
}

function promptSudo(retry) {
  openModal(`<div class="sheet-head"><h3>Confirm it's you</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
    <p class="small muted" style="margin-bottom:14px">Privileged changes need a recent password confirmation. This confirmation lasts 15 minutes.</p>
    <div class="field"><label for="sudo-pw">Your password</label><input class="input" id="sudo-pw" type="password" autocomplete="current-password"></div>
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="sudo-go">Confirm</button></div>`, { label: 'Confirm identity', onMount(sheet, modal) {
      const go = async () => {
        try { await api('/auth/sudo', { method: 'POST', body: { password: sheet.querySelector('#sudo-pw').value } }); modal.close(); retry() }
        catch (err) { toast(err.message || 'Password incorrect.', 'err') }
      }
      sheet.querySelector('#sudo-go').addEventListener('click', go)
      sheet.querySelector('#sudo-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') go() })
    } })
}

// ---- Dashboard ---------------------------------------------------------------
async function renderDashboard({ root, seq }) {
  setPageTitle('Telemetry')
  const m = await api('/admin/metrics')
  if (seq !== undefined && !document.contains(root)) return
  const kpi = (k, v, d) => `<div class="card kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="d">${d || ''}</div></div>`
  const maxTier = Math.max(1, ...(m.by_tier || []).map((t) => t.n))
  const agents = m.agents || []
  const content = `
    <header class="row-between" style="margin-bottom:20px">
      <div><h1 style="font-size:1.9rem">Platform telemetry</h1><p class="muted small" style="margin-top:6px">Aggregated, last 30 days. Small cohorts are suppressed below 5.</p></div>
    </header>
    <div class="kpi-grid" style="margin-bottom:18px">
      ${kpi('Learners', m.users.total, `${m.users.new_30d} new · ${m.users.onboarded} onboarded`)}
      ${kpi('Sessions', m.sessions.total, `${m.sessions.active} active right now`)}
      ${kpi('Completion rate', m.sessions.completion_rate + '%', `${m.sessions.completed} completed`)}
      ${kpi('Assessment mean', m.assessment.mean_score != null ? Math.round(m.assessment.mean_score * 100) + '%' : '—', `${m.assessment.n} answers graded`)}
      ${kpi('Moderation backlog', m.moderation.pending, `${m.moderation.quarantined} quarantined`)}
      ${kpi('Audit events', m.audit_events, 'append-only hash chain')}
    </div>
    <div class="two-col" style="gap:18px">
      <section class="card card-pad">
        <h3 style="font-size:1.05rem;margin-bottom:14px">Sessions by duration tier</h3>
        ${(m.by_tier || []).length ? m.by_tier.map((t) => `<div class="row gap-3" style="margin-bottom:10px"><span class="mono" style="width:72px;color:#a59e8c">${esc(t.tier)}</span><div class="bar" style="flex:1"><i style="width:${Math.round((t.n / maxTier) * 100)}%"></i></div><span class="tiny" style="width:96px;text-align:right;color:#a59e8c">${t.n} · ${t.completed} done</span></div>`).join('') : '<p class="small muted">No sessions yet.</p>'}
        <hr class="rule" style="margin:18px 0">
        <h3 style="font-size:1.05rem;margin-bottom:14px">Modality distribution</h3>
        <div class="row gap-2 row-wrap">${(m.by_modality || []).map((x) => `<span class="badge">${esc(x.modality)} · ${x.n}</span>`).join('') || '<span class="small muted">—</span>'}</div>
      </section>
      <section class="card card-pad">
        <h3 style="font-size:1.05rem;margin-bottom:14px">Agent runs &amp; latency</h3>
        <table class="table"><thead><tr><th>Agent</th><th>Runs</th><th>Avg</th><th>Fallback</th></tr></thead><tbody>
          ${agents.map((a) => `<tr><td><code>${esc(a.agent_name)}</code></td><td>${a.runs}</td><td>${a.p50_ms ?? 0} ms</td><td>${a.fallbacks || 0}</td></tr>`).join('') || '<tr><td colspan="4" class="small muted">No agent runs recorded yet.</td></tr>'}
        </tbody></table>
      </section>
    </div>`
  root.innerHTML = adminShell('dashboard', content)
}

// ---- Moderation --------------------------------------------------------------
async function renderModeration({ root, seq }) {
  setPageTitle('Moderation')
  const data = await api('/admin/moderation')
  if (seq !== undefined && !document.contains(root)) return
  const items = data.items || []
  const statusBadge = (s) => `<span class="badge ${s === 'pending' ? 'badge-gold' : s === 'approved' ? 'badge-green' : s === 'rejected' || s === 'quarantined' ? 'badge-red' : 'badge-blue'}">${esc(s)}</span>`
  const row = (it) => `<div class="mod-row" data-item="${esc(it.id)}">
    <div>
      <div class="row gap-2 row-wrap" style="margin-bottom:6px">${statusBadge(it.status)}<span class="badge badge-outline">${esc(it.risk_level)} risk</span><span class="badge">${esc(it.kind)}</span>${it.modality ? `<span class="badge">${esc(it.modality)}</span>` : ''}</div>
      <h4 style="font-size:1.05rem">${esc(it.title)}</h4>
      <p class="tiny" style="color:#a59e8c;margin-top:4px">${esc(it.topic_title || '')}${it.sub_topic_title ? ' · ' + esc(it.sub_topic_title) : ''} · flagged ${esc(it.flag_reason || '—')} · ${esc(timeAgo(it.created_at))}</p>
      <p class="small" style="color:#d8d2c4;margin-top:10px;line-height:1.55">${esc(it.excerpt || '')}</p>
      ${it.decision_reason ? `<p class="tiny" style="color:#8f8877;margin-top:8px">Decision: ${esc(it.decision_reason)}</p>` : ''}
    </div>
    <div>
      ${it.status === 'pending' || it.status === 'escalated' ? `<div class="row gap-2" style="flex-wrap:wrap;justify-content:flex-end">
        <button class="btn btn-sm btn-green" data-decide="approve" data-id="${esc(it.id)}" data-risk="${esc(it.risk_level)}" data-v="${it.version}">Approve</button>
        <button class="btn btn-sm btn-danger" data-decide="reject" data-id="${esc(it.id)}" data-v="${it.version}">Reject</button>
        <button class="btn btn-sm btn-ghost" data-decide="escalate" data-id="${esc(it.id)}" data-v="${it.version}">Escalate</button>
        <button class="btn btn-sm btn-ghost" data-decide="quarantine" data-id="${esc(it.id)}" data-v="${it.version}">Quarantine</button>
      </div>` : `<span class="tiny" style="color:#8f8877">decided ${esc(timeAgo(it.decided_at))}</span>`}
    </div>
  </div>`

  const content = `
    <header class="row-between" style="margin-bottom:18px">
      <div><h1 style="font-size:1.9rem">Moderation queue</h1><p class="muted small" style="margin-top:6px">Human review for flagged content. High-risk approvals need a second approver. You cannot review content you generated.</p></div>
      <div class="row gap-2"><span class="badge badge-gold">${data.counts.pending} pending</span><span class="badge">${data.counts.approved} approved</span><span class="badge">${data.counts.rejected} rejected</span></div>
    </header>
    <section class="card" style="padding:0">
      ${items.length ? items.map(row).join('') : `<div style="padding:32px">${emptyState({ icon: 'flag', title: 'The queue is empty', body: 'Nothing is waiting for review.' })}</div>`}
    </section>`

  root.innerHTML = adminShell('moderation', content)

  root.querySelectorAll('[data-decide]').forEach((b) => b.addEventListener('click', () => {
    const { decide: decision, id, v, risk } = b.dataset
    const needsSecond = decision === 'approve' && risk === 'high'
    openModal(`<div class="sheet-head"><h3>${decision === 'approve' ? 'Approve' : decision === 'reject' ? 'Reject' : decision === 'escalate' ? 'Escalate' : 'Quarantine'} this item?</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <p class="small muted" style="margin-bottom:12px">Record a reason. It is stored with your identity in the audit log.</p>
      <div class="field"><label for="m-reason">Reason</label><textarea class="textarea" id="m-reason" maxlength="300" placeholder="e.g. Claims match the cited source; captions and alt text present."></textarea></div>
      ${needsSecond ? `<label class="row gap-2 small" style="margin-top:12px"><input type="checkbox" id="second"> A second approver has reviewed this (required for high-risk content)</label>` : ''}
      <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="m-go">Record decision</button></div>`, { label: 'Moderation decision', onMount(sheet, modal) {
        sheet.querySelector('#m-go').addEventListener('click', withSudo(async () => {
          const reason = sheet.querySelector('#m-reason').value.trim()
          if (!reason) { toast('Add a reason.', 'warn'); return }
          await api(`/admin/moderation/${id}/decision`, { method: 'POST', body: { decision, reason, expected_version: Number(v), second_approval: needsSecond ? sheet.querySelector('#second').checked : undefined } })
          modal.close(); toast('Decision recorded.', 'ok'); renderModeration({ root, seq: undefined })
        }))
      } })
  }))
}

// ---- Topics ------------------------------------------------------------------
async function renderTopics({ root, seq }) {
  setPageTitle('Taxonomy')
  const data = await api('/admin/topics')
  if (seq !== undefined && !document.contains(root)) return
  const content = `
    <header class="row-between" style="margin-bottom:18px">
      <div><h1 style="font-size:1.9rem">Taxonomy &amp; sub-topic graphs</h1><p class="muted small" style="margin-top:6px">Every edit bumps the curriculum version. Graphs are validated for cycles before they can be published.</p></div>
    </header>
    <section class="card" style="padding:0;overflow:auto">
      <table class="table"><thead><tr><th>Topic</th><th>Category</th><th>Status</th><th>Risk</th><th>Lessons</th><th>Version</th><th></th></tr></thead><tbody>
        ${(data.items || []).map((t) => `<tr>
          <td><strong style="color:#f6f2e9">${esc(t.title)}</strong>${t.locked ? ' <span class="badge badge-gold">locked</span>' : ''}</td>
          <td>${esc(t.category)}</td><td><span class="badge ${t.status === 'published' ? 'badge-green' : ''}">${esc(t.status)}</span></td>
          <td>${esc(t.risk_class)}</td><td>${t.node_count}</td><td>v${t.curriculum_version}</td>
          <td><button class="btn btn-sm btn-ghost" data-lock="${esc(t.id)}" data-locked="${t.locked ? '1' : '0'}">${t.locked ? 'Unlock' : 'Lock'}</button></td>
        </tr>`).join('') || '<tr><td colspan="7" class="small muted">No topics.</td></tr>'}
      </tbody></table>
    </section>`
  root.innerHTML = adminShell('topics', content)
  root.querySelectorAll('[data-lock]').forEach((b) => b.addEventListener('click', withSudo(async () => {
    const locked = b.dataset.locked !== '1'
    await api(`/admin/topics/${b.dataset.lock}/lock`, { method: 'POST', body: { locked, reason: locked ? 'Expert review hold' : 'Review released' } })
    toast(locked ? 'Topic locked.' : 'Topic unlocked.', 'ok')
    renderTopics({ root, seq: undefined })
  })))
}

// ---- Agents ------------------------------------------------------------------
async function renderAgents({ root, seq }) {
  setPageTitle('Agents')
  const data = await api('/admin/agents/config')
  if (seq !== undefined && !document.contains(root)) return
  const content = `
    <header class="row-between" style="margin-bottom:18px">
      <div><h1 style="font-size:1.9rem">Agent orchestration &amp; guardrails</h1><p class="muted small" style="margin-top:6px">Production changes need a fixture evaluation and a reason. Policy relaxation needs dual approval. Secrets are never displayed.</p></div>
    </header>
    <div class="stack stack-3">
      ${(data.agents || []).map((a) => `<section class="card card-pad">
        <div class="row-between" style="gap:12px;flex-wrap:wrap">
          <div><div class="row gap-2" style="margin-bottom:4px"><code style="font-family:var(--mono);font-size:.8rem;color:#e9e4d8">${esc(a.agent_name)}</code>${a.active ? `<span class="badge badge-green">v${a.active.version} active</span>` : `<span class="badge">defaults</span>`}</div>
          <p class="tiny" style="color:#8f8877">${a.latest ? `latest draft v${a.latest.version} · ${esc(a.latest.status)}` : 'No custom version yet — using built-in defaults'}</p></div>
          <button class="btn btn-sm btn-ghost" data-draft="${esc(a.agent_name)}">Draft config</button>
        </div>
        <pre style="margin-top:12px;font-family:var(--mono);font-size:.72rem;color:#a59e8c;white-space:pre-wrap;background:#14120e;padding:12px;border-radius:10px">${esc(JSON.stringify(a.active?.config || a.defaults, null, 2))}</pre>
      </section>`).join('')}
    </div>`
  root.innerHTML = adminShell('agents', content)
  root.querySelectorAll('[data-draft]').forEach((b) => b.addEventListener('click', () => {
    const agent = data.agents.find((x) => x.agent_name === b.dataset.draft)
    openModal(`<div class="sheet-head"><h3>Draft: ${esc(agent.agent_name)}</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <p class="small muted" style="margin-bottom:12px">Drafts are versioned and immutable once published. Safety filters and audit logging cannot be disabled.</p>
      <div class="field"><label for="cfg">Config JSON</label><textarea class="textarea" id="cfg" style="font-family:var(--mono);font-size:.8rem" rows="10">${esc(JSON.stringify(agent.active?.config || agent.defaults, null, 2))}</textarea></div>
      <div class="field" style="margin-top:10px"><label for="why">Reason</label><input class="input" id="why" placeholder="Why this change?"></div>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="save-draft">Save draft</button></div>`, { label: 'Draft agent config', onMount(sheet, modal) {
        sheet.querySelector('#save-draft').addEventListener('click', withSudo(async () => {
          let config
          try { config = JSON.parse(sheet.querySelector('#cfg').value) } catch { toast('Config must be valid JSON.', 'err'); return }
          const res = await api('/admin/agents/config/drafts', { method: 'POST', body: { agent: agent.agent_name, config, reason: sheet.querySelector('#why').value.trim() || 'config draft' } })
          modal.close()
          await api(`/admin/agents/config/${res.draft_id}/evaluate`, { method: 'POST', body: {} }).then(async (ev) => {
            if (ev.status === 'evaluated') {
              await api(`/admin/agents/config/${res.draft_id}/publish`, { method: 'POST', body: { reason: sheet.querySelector('#why').value.trim() || 'config draft' } })
              toast(`v${res.version} evaluated and published.`, 'ok')
            } else {
              toast('Evaluation failed — the draft stays unpublished.', 'err')
            }
          }).catch((e) => toast(e.message, 'err'))
          renderAgents({ root, seq: undefined })
        }))
      } })
  }))
}

// ---- Users -------------------------------------------------------------------
async function renderUsers({ root, seq, query }) {
  setPageTitle('Users')
  const q = query?.q || ''
  const data = await api('/admin/users' + (q ? `?q=${encodeURIComponent(q)}` : ''))
  if (seq !== undefined && !document.contains(root)) return
  const content = `
    <header class="row-between" style="margin-bottom:18px;flex-wrap:wrap;gap:12px">
      <div><h1 style="font-size:1.9rem">Users</h1><p class="muted small" style="margin-top:6px">Emails are masked by default. Role escalation and force logout need a reason and are audited.</p></div>
      <form id="u-search" class="row gap-2"><input class="input" id="uq" placeholder="Search by email or name" value="${esc(q)}" style="min-width:220px"><button class="btn btn-sm btn-ghost" type="submit">Search</button></form>
    </header>
    <section class="card" style="padding:0;overflow:auto">
      <table class="table"><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Joined</th><th>Last login</th><th></th></tr></thead><tbody>
        ${(data.items || []).map((u) => `<tr>
          <td><strong style="color:#f6f2e9">${esc(u.display_name)}</strong><div class="tiny" style="color:#8f8877">${esc(u.email)}</div></td>
          <td><span class="badge ${u.role === 'super_admin' ? 'badge-accent' : u.role === 'content_moderator' ? 'badge-blue' : ''}">${esc(u.role.replace('_', ' '))}</span></td>
          <td>${esc(u.status)}</td><td>${esc(timeAgo(u.created_at))}</td><td>${u.last_login_at ? esc(timeAgo(u.last_login_at)) : '—'}</td>
          <td><div class="row gap-1">
            <button class="btn btn-sm btn-ghost" data-role="${esc(u.id)}" data-cur="${esc(u.role)}">Role</button>
            <button class="btn btn-sm btn-ghost" data-force="${esc(u.id)}">Force logout</button>
          </div></td>
        </tr>`).join('') || '<tr><td colspan="6" class="small muted">No users match.</td></tr>'}
      </tbody></table>
    </section>`
  root.innerHTML = adminShell('users', content)
  root.querySelector('#u-search')?.addEventListener('submit', (e) => { e.preventDefault(); navigate('/admin/users?q=' + encodeURIComponent(root.querySelector('#uq').value.trim())) })
  root.querySelectorAll('[data-role]').forEach((b) => b.addEventListener('click', () => {
    openModal(`<div class="sheet-head"><h3>Change role</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <div class="field"><label for="role-sel">Role</label><select class="select" id="role-sel">${['learner', 'author', 'content_moderator', 'super_admin'].map((r) => `<option value="${r}" ${r === b.dataset.cur ? 'selected' : ''}>${r.replace('_', ' ')}</option>`).join('')}</select></div>
      <div class="field" style="margin-top:10px"><label for="role-why">Reason</label><input class="input" id="role-why" placeholder="Why is this change needed?"></div>
      <label class="row gap-2 small" style="margin-top:10px"><input type="checkbox" id="role-second"> A second approver has signed off (required for Super Admin)</label>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="role-go">Apply</button></div>`, { label: 'Change role', onMount(sheet, modal) {
        sheet.querySelector('#role-go').addEventListener('click', withSudo(async () => {
          const role = sheet.querySelector('#role-sel').value
          const reason = sheet.querySelector('#role-why').value.trim()
          if (!reason) { toast('Add a reason.', 'warn'); return }
          await api(`/admin/users/${b.dataset.role}/roles`, { method: 'PATCH', body: { role, reason, second_approval: sheet.querySelector('#role-second').checked } })
          modal.close(); toast('Role updated.', 'ok'); renderUsers({ root, seq: undefined, query })
        }))
      } })
  }))
  root.querySelectorAll('[data-force]').forEach((b) => b.addEventListener('click', () => {
    openModal(`<div class="sheet-head"><h3>Force logout this user?</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <p class="small muted" style="margin-bottom:12px">All of their sessions will be revoked.</p>
      <div class="field"><label for="fl-why">Reason</label><input class="input" id="fl-why" placeholder="e.g. Reported suspicious activity"></div>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-danger" id="fl-go">Revoke sessions</button></div>`, { label: 'Force logout', onMount(sheet, modal) {
        sheet.querySelector('#fl-go').addEventListener('click', withSudo(async () => {
          const reason = sheet.querySelector('#fl-why').value.trim()
          if (!reason) { toast('Add a reason.', 'warn'); return }
          const res = await api(`/admin/users/${b.dataset.force}/force-logout`, { method: 'POST', body: { reason } })
          modal.close(); toast(`Revoked ${res.revoked_count} session(s).`, 'ok')
        }))
      } })
  }))
}

// ---- Audit -------------------------------------------------------------------
async function renderAudit({ root, seq, query }) {
  setPageTitle('Audit logs')
  const q = query?.q || ''
  const data = await api('/admin/audit-logs?limit=120' + (q ? `&q=${encodeURIComponent(q)}` : ''))
  if (seq !== undefined && !document.contains(root)) return
  const ok = data.integrity_status === 'verified'
  const content = `
    <header class="row-between" style="margin-bottom:18px;flex-wrap:wrap;gap:12px">
      <div><h1 style="font-size:1.9rem">Audit &amp; agent action logs</h1><p class="muted small" style="margin-top:6px">Append-only, hash-chained. ${data.total} events recorded. No edit or delete is possible here.</p></div>
      <div class="row gap-2">
        <span class="badge ${ok ? 'badge-green' : 'badge-red'}">${icon('shield', 12)} chain ${ok ? 'verified' : 'FAILED'}</span>
        <button class="btn btn-sm btn-ghost" id="export-audit">${icon('download', 14)} Export</button>
      </div>
    </header>
    <form id="a-search" class="row gap-2" style="margin-bottom:14px;max-width:420px"><input class="input" id="aq" placeholder="Filter by action, actor, resource" value="${esc(q)}"><button class="btn btn-sm btn-ghost" type="submit">Filter</button></form>
    <section class="card" style="padding:0;overflow:auto">
      <table class="table"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Resource</th><th>Result</th><th>Hash</th></tr></thead><tbody>
        ${(data.items || []).map((e) => `<tr>
          <td class="nowrap"><span class="tiny">${esc(new Date(e.occurred_at).toLocaleString())}</span></td>
          <td><span class="tiny">${esc(e.actor_email || e.actor_id || e.actor_type)}</span><div class="tiny" style="color:#8f8877">${esc(e.actor_role || e.actor_type)}</div></td>
          <td><code>${esc(e.action)}</code>${e.reason_code ? `<div class="tiny" style="color:#8f8877">${esc(e.reason_code)}</div>` : ''}</td>
          <td><span class="tiny">${esc(e.resource_type)}</span>${e.resource_id ? `<div class="tiny" style="color:#8f8877">${esc(String(e.resource_id).slice(0, 12))}</div>` : ''}</td>
          <td><span class="badge ${e.result === 'success' ? 'badge-green' : e.result === 'denied' ? 'badge-red' : 'badge-gold'}">${esc(e.result)}</span></td>
          <td><code style="font-size:.66rem">${esc(String(e.event_hash || '').slice(0, 10))}…</code></td>
        </tr>`).join('') || '<tr><td colspan="6" class="small muted">No events.</td></tr>'}
      </tbody></table>
    </section>`
  root.innerHTML = adminShell('audit', content)
  root.querySelector('#a-search')?.addEventListener('submit', (e) => { e.preventDefault(); navigate('/admin/audit-logs?q=' + encodeURIComponent(root.querySelector('#aq').value.trim())) })
  root.querySelector('#export-audit')?.addEventListener('click', () => {
    openModal(`<div class="sheet-head"><h3>Export audit logs</h3><button class="btn-raw" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <p class="small muted" style="margin-bottom:12px">Exports are scoped, watermarked with your identity, and audited themselves.</p>
      <div class="field"><label for="ex-why">Reason</label><input class="input" id="ex-why" placeholder="e.g. Quarterly access review"></div>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-accent" id="ex-go">Export JSON</button></div>`, { label: 'Export audit logs', onMount(sheet, modal) {
        sheet.querySelector('#ex-go').addEventListener('click', withSudo(async () => {
          const reason = sheet.querySelector('#ex-why').value.trim()
          if (!reason) { toast('Add a reason.', 'warn'); return }
          const res = await api('/admin/audit-logs/export', { method: 'POST', body: { reason } })
          const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' })
          const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `audit-export-${res.export_job_id}.json`; a.click()
          setTimeout(() => URL.revokeObjectURL(url), 2000)
          modal.close(); toast(`Exported ${res.row_count} events.`, 'ok')
        }))
      } })
  })
}
