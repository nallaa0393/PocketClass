# Tessel — Micro-Learning Application

A time-boxed micro-learning platform built from the PRD *Micro-Learning Application v1.0*.
Turn a goal and a spare five minutes into one focused, measurable lesson — in **Audio**, **Video** or **Picture** form — ending in a recall check that proves the objective.

Runs as a single Cloudflare Worker (Hono) with a D1 database and a vanilla-JS SPA.

## URLs

- **Local**: http://localhost:3000 (`/welcome`, `/home`, `/explore`, `/admin/dashboard`)
- **Health**: `/healthz`
- **API base**: `/v1` (also mounted at `/api`)

### Demo accounts (seeded on first boot)

| Role | Email | Password | Console |
|---|---|---|---|
| Learner | `learner@tessel.app` | `tessel-learner-2026` | `/home` |
| Author | `author@tessel.app` | `tessel-author-2026` | `/author/dashboard` |
| Super admin | `admin@tessel.app` | `tessel-admin-2026` | `/admin/dashboard` |

Or create your own account from `/auth` (the wizard walks through onboarding).

**Author sign-in page**: `/author/login` (shows the seeded author credentials and hands off to `/auth?next=/author/dashboard`).
After signing in, an account with the `author` role is taken straight to the author studio; a `super_admin` can open either console.

## What's implemented

### Learner journey
- `/welcome` landing (featured topics from the public catalogue), `/auth` sign-in/registration, `/onboarding` 5-step wizard
- `/home` dashboard: continue-learning, due reviews, explainable recommendations ("why this"), streak, quick-start
- `/explore` natural-language prompt + category browse + filter; intent parser refuses topics outside the approved library rather than inventing one
- `/curriculum/:topicId` roadmap with prerequisites, lock reasons, per-node duration/difficulty, save topic
- `/session/:id/setup` duration tier (Nano 2m → Mastery 20m), modality, execution mode, switch policy
- `/session/:id/play` **unified player**:
  - **Audio** — narrated transcript with word-timed progress, waveform, speed 0.75–2×, skip ±10s, chapter list
  - **Video** — scene-by-scene captioned sequence with live WebVTT-style captions, chapter rail
  - **Picture** — diagram card deck (compare / flow / stack / callout) with reveal-steps, zoom, text-only view, screen-reader descriptions
  - Mid-lesson **format switching** that maps concept position, preserves completed concepts, and asks for confirmation when mapping confidence < 0.8
  - Bookmarks, notes, offline download, grounded **Ask** panel (answers cite lesson segments; refuses when the lesson doesn't cover it)
  - Checkpointing every 10s / concept boundary / pause / switch, with idempotent client sequence numbers and an offline retry queue
- `/session/:id/checkpoint` recall assessment (MCQ + short answer with partial credit), explained feedback, retry
- `/session/:id/summary` takeaways, mastery evidence, next unlocked node, spaced-recall schedule, rating, report
- `/library` saved topics, bookmarks, notes, offline downloads
- `/profile` goal, preferences, accessibility (reduce motion, high contrast, text scale, captions), notification consent, devices, export, deletion request, logout / logout-all

### Author studio (`/author/*`, author or super_admin role)
- `/author/login` entry page with the seeded author credentials
- `/author/dashboard` — the author's own courses with status (DRAFT → CONTENT_REVIEW → APPROVED → PUBLISHED), format and duration
- `/author/courses/new` — create wizard: upload a **PDF** (text extracted in-worker, no external service) or supply a transcript for audio/video, or start from a title alone; pick the output format (**Images / Audio / Video**) and lesson duration (2 / 5 / 10 / 15 / 20 min) before generating
- `/author/courses/:id` — workspace tabs: **overview · sources · content · review · publish**
  - **content**: lesson list, edit a lesson, regenerate a lesson with a steer
  - **review**: open the preview in the learner player under the notice **AUTHOR PREVIEW — NOT YET PUBLISHED** (preview sessions are flagged `is_preview` and never write learner progress), then approve
  - **publish**: publish an approved version to learners, or unpublish it
- AI content never auto-publishes. Approval is explicit, pinned to an immutable course version, and revoked when that version is edited; only an approved version can be published.
- Authors only see and edit their own courses, and the author console never shows admin navigation.

### Admin console (`/admin/*`, privileged role required)
- `/admin/dashboard` telemetry: learners, sessions, completion rate, assessment mean, tier/modality distribution, agent latency & fallbacks
- `/admin/moderation` HITL queue: approve / reject / escalate / quarantine, separation-of-duties, dual-approval flag for high-risk
- `/admin/topics` taxonomy list with lock/unlock
- `/admin/agents` agent registry with versioned config drafts → evaluation → publish
- `/admin/users` masked user list, role change (dual approval for Super_Admin), force logout
- `/admin/audit-logs` append-only hash-chained event log with chain verification and reasoned export

Privileged mutations require a **step-up (sudo) password confirmation** (`POST /v1/auth/sudo`, 15-minute window).

### Agents (deterministic policy engines, no external LLM calls)
`Orchestrator`, `Curriculum_Planner` (DAG + cycle validation), `Time_Budget_Optimizer` (compress/split/defer re-slicing), `Modality_Router` (explicit choice > preference > accessibility > recommendation), `Assessment`, `Tutor_QA` (retrieval-grounded over the lesson transcript). Every call writes an `agent_executions` row with input/output hashes and latency.

### Domain rules enforced
- Duration tier blueprints (PRD §3.1) with a reserved recall floor (≥15%)
- Scope honesty — a 5-minute request on a multi-hour topic returns **one atomic node + a roadmap**, labelled an introduction
- Progress merges independent concept completions; never last-write-wins for notes (conflict copy returned on version clash)
- Completion requires assessment evidence, never passive playback; spaced recall scheduled with expanding intervals only within notification consent
- Picture assets carry alt text + linear text equivalents; video ships captions; audio ships a transcript
- Content is compiled from reviewed source records with provenance — nothing is generated at delivery time

## Data architecture

- **Storage**: Cloudflare **D1** (`DB` binding, schema in `migrations/0001_schema.sql`, mirrored at runtime in `src/server/schema.ts`)
- **Tables**: users, auth_sessions, user_preferences, mfa_challenges, topics, sub_topics, learning_sessions, session_assets, session_checkpoints, sub_topic_progress, assessment_answers, saved_topics, bookmarks, notes, downloads, recall_items, recommendations, moderation_items, agent_configs, agent_executions, audit_logs, rate_limits
- **Lesson content**: `src/content/` — 4 approved topics (`spaced-repetition`, `compound-interest`, `cognitive-load`, `sleep-learning`), 12 sub-topics, each with hook → concepts → worked example → 2 questions → sources
- **Authoring tables** (`migrations/0002_authoring.sql`): author_profiles, courses, course_sources, course_versions, course_modules, course_lessons, course_media_assets, course_approvals, course_generation_jobs, plus `learning_sessions.is_preview`
- **Authoring engine**: `src/server/authoring.ts` turns a source (PDF text, transcript or title) into modules → lessons → the same `SubTopicSeed` shape the compiler and learner player already consume; approved courses are published into `topics` / `sub_topics` and registered in memory so the existing learner pipeline resolves them with no learner-code changes
- **PDF extraction**: `src/lib/pdftext.ts` — dependency-free text-layer extraction (ASCII85 / Flate / Hex); scanned PDFs without a text layer report `no_text_layer` instead of yielding empty content
- **Compiler**: `src/lib/compiler.ts` turns a sub-topic record into an audio/video/picture manifest (segments, word timings, captions VTT, cards, alt text, content hash)
- **Auth**: PBKDF2-SHA256 password hashes, opaque HttpOnly session cookie (30 days), rate limits on login/register, generic failure messages

## Project structure

```
src/
  index.tsx            Worker entry: boot (schema+seed), API mount, SPA shell
  shell.ts             HTML document shell
  content/             Approved lesson library + types
  lib/                 tiers (blueprints, budget slicer), compiler, utils
  server/
    schema.ts          Generated DDL statements
    db.ts              D1 helpers, audit (hash chain), seedAccounts
    auth.ts            sessions, PBKDF2, RBAC middleware, rate limit
    library.ts         library seeding, progress map, topic DTOs, prompt interpreter
    agents.ts          agent wrappers + planner/optimizer/router/QA/recommendations
    http.ts            response helpers
    authoring.ts       deterministic course authoring engine (plan → seeds → assets)
    routes/            auth, topics, sessions, library, admin, author
public/static/
  app.css              design system (paper/ink editorial)
  js/core.js           API client, router, icons, shell, toasts, modal
  js/diagram.js        diagram renderer
  js/app.js            route table + bootstrap
  js/views/            welcome, auth, onboarding, home, explore, curriculum,
                       session-flow (setup/checkpoint/summary), player,
                       account (library/profile), admin, author
```

## Local development

```bash
npm run build                                   # vite build → dist/
npx wrangler d1 migrations apply webapp-production --local
pm2 start ecosystem.config.cjs                  # wrangler pages dev dist --d1=webapp-production --local --port 3000
curl http://localhost:3000/healthz
```

The worker applies the schema and seeds the library + demo accounts itself on first request, so migrations are optional locally. Regenerate `src/server/schema.ts` after editing migrations:

```bash
npm run schema:gen
```

## Deployment

- **Platform**: Cloudflare Pages / Workers (D1 binding `DB` in `wrangler.jsonc`)
- **Status**: ✅ Runs locally; ready to deploy
- **Tech stack**: Hono 4 + TypeScript, Cloudflare D1, vanilla ES-module SPA, hand-written CSS
- **Last updated**: 2026-12-23

## Not implemented (out of scope for this build)
- OAuth/OIDC SSO (buttons present, provider registry stubbed), magic links, password reset
- Real TTS/ASR media rendering (manifests are text/structure; the audio and video players render script + timeline)
- Service worker offline caching of already-fetched assets (downloads are marked ready and stored in `localStorage`; the queue retries progress)
- Multi-tenancy, WebAuthn, live streaming (SSE) for generation progress
