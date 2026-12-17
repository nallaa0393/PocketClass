// Public landing page — /welcome
import { api, esc, icon, navigate, setPageTitle, state, emptyState } from '../core.js'

export function landingShell(inner) {
  return `<div class="mk-page">
    <header class="mk-header">
      <a href="/welcome" data-link class="row gap-2" style="color:inherit">
        <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span><span class="brand-name">Tessel</span></span>
      </a>
      <nav class="mk-nav" aria-label="Site">
        <a class="navlink" href="#how" data-anchor>How it works</a>
        <a class="navlink" href="#library" data-anchor>Library</a>
        <a class="navlink" href="#access" data-anchor>Accessibility</a>
        <a class="navlink" href="/auth" data-link>Sign in</a>
        <a class="btn btn-sm btn-accent" href="/auth?mode=register" data-link>Create account</a>
      </nav>
    </header>
    ${inner}
  </div>`
}

export async function renderWelcome({ root, seq }) {
  setPageTitle('')
  root.innerHTML = landingShell(`
    <section class="hero">
      <div class="mk-wrap">
        <div class="hero-grid">
          <div>
            <p class="eyebrow">Micro-learning, built around your time</p>
            <h1 class="display">Learn something real in the time you <em>actually</em> have.</h1>
            <p class="lede">Tessel turns a goal and a spare five minutes into one focused, measurable lesson — in audio, video or picture form. Every lesson ends with a recall check, so you finish knowing what you learned.</p>
            <div class="hero-actions">
              <a class="btn btn-lg btn-accent" href="/auth?mode=register" data-link>Start learning ${icon('arrowRight', 18)}</a>
              <a class="btn btn-lg btn-ghost" href="/auth" data-link>Sign in</a>
            </div>
            <div class="hero-proof">
              <div class="proof-item"><strong>2–20 min</strong><span>Five time budgets</span></div>
              <div class="proof-item"><strong>3 modalities</strong><span>Audio · video · picture</span></div>
              <div class="proof-item"><strong>Wolfram-grade</strong><span>Every lesson sourced</span></div>
            </div>
          </div>
          <div class="hero-art" aria-hidden="true">
            <div class="hero-card a">
              <p class="mono muted">Now playing · 2:40</p>
              <div class="wave">${Array.from({ length: 26 }, (_, i) => `<i style="height:${20 + ((i * 37) % 60)}%;animation-delay:${(i % 8) * 0.1}s"></i>`).join('')}</div>
              <h3 style="font-size:1.3rem;margin-bottom:6px">The Forgetting Curve</h3>
              <p class="small muted">Memory fades on a predictable curve — steepest right after you learn.</p>
            </div>
            <div class="hero-card b">
              <div class="row-between"><span class="badge badge-green">${icon('check', 12)} Recall checkpoint</span><span class="mono muted">Q2 of 2</span></div>
              <h3 style="font-size:1.15rem;margin:14px 0 10px">Why does rereading feel more effective than it is?</h3>
              <div class="small muted">Recognition feels easy, and we mistake that fluency for learning.</div>
              <div class="row gap-2" style="margin-top:14px"><span class="badge badge-accent">+12 mastery</span><span class="badge">next review in 3 days</span></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="how">
      <div class="mk-wrap">
        <div class="section-head">
          <div>
            <p class="eyebrow">How it works</p>
            <h2 style="margin-top:12px">Three modalities, one objective.</h2>
          </div>
          <p class="lede" style="max-width:42ch">Pick the form that fits the moment. Switch mid-lesson and your position follows you, concept by concept.</p>
        </div>
        <div class="modes">
          <article class="mode">
            <div class="glyph">${icon('headphones', 22)}</div>
            <h3>Audio</h3>
            <p>A narrated explainer with a synced transcript. Plays while you walk, cook or commute — and every word is clickable to jump back in.</p>
          </article>
          <article class="mode">
            <div class="glyph">${icon('video', 22)}</div>
            <h3>Video</h3>
            <p>A short captioned scene sequence with chapter markers and diagrams, built to work on a constrained connection too.</p>
          </article>
          <article class="mode">
            <div class="glyph">${icon('image', 22)}</div>
            <h3>Picture</h3>
            <p>A card deck of comparisons, sequences and stacks — each with alt text and a linear text equivalent for every diagram.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="section" id="library">
      <div class="mk-wrap">
        <div class="section-head">
          <div>
            <p class="eyebrow">The approved library</p>
            <h2 style="margin-top:12px" id="lib-title">A small, careful catalogue.</h2>
          </div>
          <p class="lede" style="max-width:42ch">Lessons are authored and reviewed, not scraped. Each one lists its sources, and every concept is assessed.</p>
        </div>
        <div id="featured-topics" class="topic-grid" aria-live="polite">${Array.from({ length: 3 }, () => `<div class="card card-pad stack-3"><div class="skel" style="height:44px;width:44px;border-radius:12px"></div><div class="skel" style="height:22px;width:70%"></div><div class="skel" style="height:14px;width:90%"></div><div class="skel" style="height:14px;width:60%"></div></div>`).join('')}</div>
      </div>
    </section>

    <section class="section">
      <div class="mk-wrap">
        <div class="quote-band">
          <p class="eyebrow" style="color:rgba(246,242,233,.55)">Time honesty</p>
          <h2 style="margin:14px 0 16px">A five-minute lesson is not a five-minute degree. We say so up front.</h2>
          <p class="lede">Tell Tessel you want to “learn astrophysics” with five minutes to spare, and it will hand you one atomic starting point plus a roadmap — never a false promise. Scope, prerequisites and estimated time are visible before you commit.</p>
        </div>
      </div>
    </section>

    <section class="section" id="access">
      <div class="mk-wrap">
        <div class="two-col">
          <div>
            <p class="eyebrow">Accessibility by design</p>
            <h2 style="margin:12px 0 16px">Captions, transcripts, alt text, keyboard access.</h2>
            <p class="lede">These are release requirements here, not a later enhancement. Every audio lesson has a transcript, every video has captions, and every diagram has a written equivalent.</p>
            <ul class="check-list" style="margin-top:20px">
              <li>${icon('check', 18)}<span>Keyboard operable throughout, with visible focus and skip links.</span></li>
              <li>${icon('check', 18)}<span>Reduce motion, larger text and high contrast can be set in your profile.</span></li>
              <li>${icon('check', 18)}<span>Recall questions never rely on colour or timing alone.</span></li>
            </ul>
          </div>
          <div class="card card-pad stack-3">
            <p class="mono muted">A sample card, read by a screen reader</p>
            <div class="mark-tile" style="--hue:152">∿</div>
            <h3>Comparison of Massed and Spaced practice</h3>
            <p class="small muted">Massed: 6 reviews tonight; All inside one hour; Most forgotten by Friday. In contrast, Spaced: 6 reviews over 2 weeks; One per sitting; Still there on Friday.</p>
          </div>
        </div>
      </div>
    </section>

    <footer class="mk-footer">
      <div class="mk-wrap footer-grid">
        <div class="footer-col" style="max-width:320px">
          <div class="row gap-2" style="margin-bottom:10px"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="brand-name">Tessel</span></div>
          <p class="small muted">A micro-learning workspace for people with goals and very little time.</p>
        </div>
        <div class="footer-col"><h4>Learn</h4><a href="/welcome#library" data-anchor>Topic library</a><a href="/auth" data-link>Sign in</a><a href="/auth?mode=register" data-link>Create account</a></div>
        <div class="footer-col"><h4>Trust</h4><a href="/welcome#access" data-anchor>Accessibility</a><a href="#" data-noop>Privacy summary</a><a href="#" data-noop>Content provenance</a></div>
        <div class="footer-col"><h4>Note</h4><p class="small muted" style="max-width:26ch">Tessel is a learning tool. It does not give medical, legal or financial advice.</p></div>
      </div>
    </footer>
  `)

  root.querySelectorAll('[data-anchor]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault()
      const id = a.getAttribute('href').split('#')[1]
      const el = document.getElementById(id)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  })
  root.querySelectorAll('[data-noop]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()))

  // Load featured topics from the public catalog
  try {
    const data = await api('/public/catalog?featured=true')
    const host = root.querySelector('#featured-topics')
    if (seq !== undefined && !document.contains(host)) return
    if (!data.topics?.length) {
      host.innerHTML = `<div style="grid-column:1/-1">${emptyState({ icon: 'library', title: 'The library is being prepared', body: 'Approved lessons will appear here shortly. You can still create an account to get started.' })}</div>`
      return
    }
    host.innerHTML = data.topics.map(topicCard).join('')
    host.querySelectorAll('[data-topic]').forEach((el) => {
      el.addEventListener('click', () => {
        if (state.authed) navigate(`/curriculum/${el.dataset.topic}`)
        else navigate(`/auth?mode=register&next=${encodeURIComponent(`/curriculum/${el.dataset.topic}`)}`)
      })
    })
  } catch {
    const host = root.querySelector('#featured-topics')
    if (host) host.innerHTML = `<div style="grid-column:1/-1"><div class="notice">${icon('info', 17)}<span>The library preview is unavailable right now. Sign in to browse the full catalogue.</span></div></div>`
  }

  // If already signed in, invite them back instead of the CTA
  if (state.authed) {
    const actions = root.querySelector('.hero-actions')
    if (actions) actions.innerHTML = `<a class="btn btn-lg btn-accent" href="/home" data-link>Back to Home ${icon('arrowRight', 18)}</a><a class="btn btn-lg btn-ghost" href="/explore" data-link>Explore topics</a>`
  }
}

function topicCard(t) {
  const hue = (String(t.id).length * 37) % 300
  return `<article class="card card-hover topic-card" data-topic="${esc(t.id)}" role="button" tabindex="0" style="cursor:pointer">
    <div class="top">
      <div class="mark-tile" style="--hue:${hue}">${esc(t.title[0] || '·')}</div>
      <span class="badge badge-outline">${esc(t.category)}</span>
    </div>
    <div>
      <h3>${esc(t.title)}</h3>
      <p class="small muted" style="margin-top:8px">${esc(t.tagline)}</p>
    </div>
    <div class="meta">
      <span>${icon('layers', 13)} ${t.nodeCount} lessons</span>
      <span>${icon('clock', 13)} ${Math.round(t.estSeconds / 60)} min</span>
      <span>${icon('target', 13)} ${esc(t.level)}</span>
    </div>
  </article>`
}
