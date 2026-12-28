# Context index

Load `BASE.md` first. Then open only the documents below that match the task.

## Core

- [BASE.md](BASE.md) — Always-loaded conduct, safety, and compact routing; load before any other project work.
- [AI.md](AI.md) — Governance for this directory; load when creating or revising `.ai/` documents.
- [STYLE.md](STYLE.md) — Sole visual, layout, responsive, HeroUI, sizing, overflow, and accessibility contract; load for any UI, theme, mobile, motion, or a11y work.

## Knowledge

- [knowledge/system-overview.md](knowledge/system-overview.md) — Process split, worker jobs, route groups, and product vocabulary (companies, departments, people, console users, budgets, model templates); load when work crosses console, gateway, or boot.
- [knowledge/pitfalls.md](knowledge/pitfalls.md) — Verified traps and stale paths; load when debugging surprises or conflicting docs.
- [knowledge/session-affinity.md](knowledge/session-affinity.md) — Why and how model groups pin conversations to one deployment (key order, fingerprint, pin store, `acquireGroup` outcomes, log fields); load when changing deployment selection, pins, or the fingerprint, or debugging replica cache misses.
- [knowledge/hub-connect.md](knowledge/hub-connect.md) — LLM Hub Connect: why shared accounts are mirrored instead of proxied, the `/api/connect/v1` protocol, both request paths, sync, caches, and the trust boundary; load when changing account sharing between hubs, mirrored accounts, or the Connect tab.
- [knowledge/knowledge-bases.md](knowledge/knowledge-bases.md) — Knowledge bases: documents, folders, limits, feature access, ingest generations, the optional pgvector mirror, web crawl and sync sources, and agent access through `file_search` and the knowledge MCP kind; load when changing `src/lib/rag/`, `/knowledge`, vector stores, or knowledge sources.
- [knowledge/mobile-app-api.md](knowledge/mobile-app-api.md) — The mobile app API (`/api/app/v1`, app sessions and their browser and SSO hand-off, the `mobile_app` policy) and the notification pipeline behind it (recipients, detections, push, digest, search, live streams); load when changing any of them.
- [knowledge/chat.md](knowledge/chat.md) — Chat: private per-user conversations in the console and the app API, the turn pipeline, MCP and knowledge selection, the event stream, run leases, history, attachments, cost, and the `chat:use` rollout; load when changing `src/lib/chat/`, `/chat`, the chat endpoints or tables, or the chat parts of the MCP loop.
- [knowledge/next-intl-icu.md](knowledge/next-intl-icu.md) — ICU messages, formatters, and anti-patterns for next-intl; load when changing strings, counts, dates, money, or lists.

## Instructions

- [instructions/frontend.md](instructions/frontend.md) — Next.js 16, server-rendered Overview, shared loading states, scoped client state, HeroUI, component boundaries and route ownership, shared browser preferences, console navigation, the live status badge, the updater view and its finish chime, and proxy; load for App Router or component work.
- [instructions/backend.md](instructions/backend.md) — Server actions, gateway libraries, subscription accounts (imports, relinking, live limit reads, mid-run switching, banked resets, window kickoffs, per-key limit attribution, accounts mirrored from another hub), Antigravity generation settings and refused instructions, MCP, budgets, model access, context-window routing, PII resolution, alerts, model sync and per-provider new-model modes, request logging, labels, and agent sessions, PDF exports and their embedded fonts, and serializable writes; load for `src/lib` or `_action.ts`.
- [instructions/data-persistence.md](instructions/data-persistence.md) — Prisma version compatibility, split schema, auth, tenancy, budget, and template models, catalog boot, guarded local development fixtures, and the data-preserving migration transition; load when changing schema or migrations.
- [instructions/api.md](instructions/api.md) — `/api/v1`, `/api/subscription/v1`, `/api/connect/v1`, `/api/mgmt`, `/internal-api` (including the live stream and the signed updater bridge), SCIM, and SSO contracts plus error formats; load when changing HTTP routes or errors.
- [instructions/security-privacy.md](instructions/security-privacy.md) — Sessions, mandatory two-factor, passkeys, roles, permissions, management keys, connect tokens, setup, PII policy overrides, request-content logging, and what error reports may carry; load for login, account security, roles, keys, PII, logs, error reporting, or data rights.
- [instructions/quality-testing.md](instructions/quality-testing.md) — bun:test suites, dependency checks, historical upgrade tests, Oxlint and Oxfmt, the build's check gate, and the CI workflow; load when adding tests or CI-facing checks.
- [instructions/operations.md](instructions/operations.md) — Env, Docker and compose data mounts, the auto-updater stack, the sign-in keeper and login journal, boot migrate, worker schedules, commit-based release tags and feature-branch checks, optional Sentry error reporting, and probes; load for deploy, runtime config, or observability.
- [instructions/content-localization.md](instructions/content-localization.md) — en/de catalogs, permission-aware route messages, ICU error groups, and formatters; load when changing strings or public copy.

## Playbooks

- [playbooks/build-ui.md](playbooks/build-ui.md) — Steps to change a screen onto STYLE.md and HeroUI primitives; load when implementing or restyling UI.
- [playbooks/database-migration.md](playbooks/database-migration.md) — Forward-only Prisma 8 migration packages, the frozen Prisma 7 history, and the handover of existing databases; load when shipping schema changes or touching database boot.
- [playbooks/release-deploy.md](playbooks/release-deploy.md) — Feature/integration/release branches, image tags, migrate-on-start, and probes; load when releasing or debugging boot.
- [playbooks/update-ai-context.md](playbooks/update-ai-context.md) — Re-audit this system; load when maintaining `.ai/`.

## Personas

- [personas/accessibility-reviewer.md](personas/accessibility-reviewer.md) — Keyboard, naming, contrast, and FieldError audit; apply on forms, overlays, or responsive chrome.
- [personas/style-enforcer.md](personas/style-enforcer.md) — Token, primitive, unit, and overflow review; apply on visual changes.
- [personas/application-security-reviewer.md](personas/application-security-reviewer.md) — Tenant isolation, secret, PII, and log-content review; apply on auth, management keys, connect shares, internal-api, and request logs.
- [personas/data-integrity-reviewer.md](personas/data-integrity-reviewer.md) — Schema, migration order, catalog, tenancy copies, budget caps, and first-row exclusivity; apply on Prisma, setup, or company changes.
- [personas/delivery-reliability-reviewer.md](personas/delivery-reliability-reviewer.md) — Preflight, migrate-on-start, compose data, updater stack, and build-version review; apply on deploy or env.
- [personas/content-localization-steward.md](personas/content-localization-steward.md) — Locale parity and ICU review; apply on copy.
