// The application HTML shell. All learner and admin routes are client-rendered
// on top of this document; the worker returns it for any non-API GET.

export const SPA_SHELL = `<!DOCTYPE html>
<html lang="en" data-theme="paper">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Tessel — learn something real in the time you have</title>
<meta name="description" content="Tessel turns a goal and a spare five minutes into a focused, measurable micro-lesson — in audio, video or picture form." />
<meta name="theme-color" content="#F6F2E9" />
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%2317150F'/%3E%3Cpath d='M18 20h28M18 32h28M18 44h28' stroke='%23F6F2E9' stroke-width='4' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='32' r='7' fill='%23C2683F'/%3E%3C/svg%3E" />
<link rel="manifest" href="/static/manifest.webmanifest" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="/static/app.css" />
<script>
  // Apply cached display preferences before first paint to avoid a flash.
  try {
    var p = JSON.parse(localStorage.getItem('tessel.prefs') || '{}');
    var r = document.documentElement;
    if (p.reduced_motion) r.classList.add('reduced-motion');
    if (p.high_contrast) r.classList.add('high-contrast');
    if (p.text_scale) r.style.setProperty('--text-scale', String(p.text_scale));
  } catch (e) {}
</script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<div id="app" class="app-root">
  <div class="boot" role="status" aria-live="polite">
    <div class="boot-mark" aria-hidden="true"><span></span><span></span><span></span></div>
    <p class="boot-text">Opening Tessel…</p>
  </div>
</div>
<div id="toasts" class="toasts" role="status" aria-live="polite" aria-atomic="false"></div>
<div id="modal-root"></div>
<noscript><p style="padding:24px;font-family:system-ui">Tessel needs JavaScript enabled to run lessons.</p></noscript>
<script type="module" src="/static/js/app.js"></script>
</body>
</html>`
