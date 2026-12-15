# HellaSound / StemBeat — engineering and security baseline

**Audit date:** 2026-12-15  
**Repository:** https://github.com/Obitorinne22/stembeat  
**Audit branch:** `audit/hellasound-product-hardening`  
**Baseline commit:** `ae41f1aae1b0af1a5b49482c13349d595a5a4d63`  
**Scope:** repository source review only. No production services, secrets, live Supabase policies, Modal runtime, RevenueCat dashboard, or physical devices were accessed.

## Executive summary

The repository contains a substantial Expo application and a FastAPI audio-processing service, with Supabase Auth/profile support, RevenueCat client integration, and Modal CPU/GPU/render functions. The current code is not ready for an internet-facing closed beta with real user accounts and private audio because the backend does not authenticate API requests or enforce ownership of jobs and media.

The most urgent work is backend identity and authorization, followed by server-authoritative subscription/quota controls. UX polish must not obscure whether a track was actually processed: the app has an explicit demo mode that simulates progress and plays the original source.

## Confirmed findings

### P0 — API has no authenticated user boundary

- FastAPI routes in `backend/app/main.py` do not require a Supabase access token.
- `mobile/src/lib/api.ts` does not attach an Authorization Bearer token to JSON requests, multipart uploads, polling, cancellation, or media URLs.
- Supabase Auth is implemented on the mobile side in `mobile/src/lib/auth.ts`, but that session is not currently connected to the processing API.
- A job identifier is therefore functioning as a bearer capability. UUID entropy is not an authorization policy.

**Impact:** an unauthenticated caller who obtains or guesses a resource identifier can attempt to read, mutate, delete, or export resources. The backend cannot establish which account owns a job.

### P0 — job, take, and video ownership is not enforced

- Job metadata in `backend/app/jobs.py` has no `owner_id`.
- Job status, cancellation/deletion, stem downloads, peaks, mix exports, studio mixes, and video rendering/status/download routes do not check ownership.
- Vocal takes are stored under `data/takes/<take_id>` without account ownership.
- Video clip records in `backend/app/clips.py` are held in a process-local dictionary and have no owner identity.
- The same ownership problem applies to all routes in `backend/app/main.py` that accept a job, take, or clip ID.

**Impact:** private user audio and derived files are not isolated by account.

### P0 — Free/Pro and usage limits are client-authoritative

- Weekly Free uploads and plan state are stored locally in `mobile/src/lib/pro.ts` and `mobile/src/lib/store.ts`.
- Quality restrictions are applied in the mobile upload flow.
- RevenueCat CustomerInfo is applied to local UI state in `mobile/src/lib/purchases.ts`; the repository does not show a server-side entitlement verification or webhook-driven entitlement record.
- A direct API caller can bypass client-side limits and quality checks.

**Impact:** quotas and paid features cannot be trusted as business rules, and unmetered requests can create Modal compute costs.

### P1 — queue and task state have process-local components

- `backend/app/worker.py` uses one in-process FIFO queue and one worker thread.
- `backend/app/jobs.py` stores active job objects in memory and restores completed jobs from disk.
- `backend/app/clips.py` stores video task state in a process-local dictionary and uses a local thread pool.
- Modal currently declares one API container and up to two split/render workers; the API has `max_inputs=50`, while its local worker remains serial.

**Impact:** concurrent requests can accumulate behind a single worker; active task state and video status need explicit restart/recovery tests. This finding does not by itself prove completed files are lost: the Modal Volume is committed after a completed split.

### P1 — CORS is unrestricted

`backend/app/main.py` configures `allow_origins=["*"]`, `allow_methods=["*"]`, and `allow_headers=["*"]`.

**Impact:** the API has no explicit browser-origin policy. Define production origins and keep local development origins separate.

### P1 — demo mode can simulate a completed split

- `mobile/src/lib/upload.ts` offers “Открыть без разделения” when the server is unavailable.
- `mobile/src/lib/jobs.ts` then simulates progress, marks all stems ready, and uses demo BPM/key metadata while the original audio plays.
- The UI comments explicitly describe this as demo behavior.

**Impact:** this is acceptable only when unmistakably labeled as a preview. It must never be mistaken for a real server-generated split or included in production acceptance tests.

### P2 — environment hygiene

- `mobile/.env` is tracked in Git.
- Its comments identify the Supabase key as a publishable/anon key. A publishable anon key is expected to be present in a client app; it is not a service-role secret.
- No conclusion about historical secret exposure has been established. The repository history and GitHub Actions/Modal secret configuration still require a dedicated secret scan and owner-side review.
- `mobile/.gitignore` ignores `.env*.local`, but not the tracked `.env` file.

**Action:** inspect the exact key types and repository history without printing credentials; move local configuration to ignored files and keep only placeholders in the example file. Rotate any credential only if a real secret is confirmed.

## Important scope limitations

The following were not verified in this source-only pass:

- Current Supabase project URL, Auth provider configuration, RLS state in the live project, deployed SQL migration state, and any production rows.
- Modal secrets, deployed function configuration, actual spend, volume contents, logs, and deployed code revision.
- RevenueCat product/entitlement setup, webhook configuration, App Store Connect state, or real purchase/restore flows.
- Real audio processing quality/performance on supported iPhones and Android devices.
- Accessibility behavior with VoiceOver/TalkBack, Dynamic Type, Reduce Motion, and real device touch targets.
- GitHub Actions execution history and actual IPA/device installation behavior.

## Target architecture

1. **Identity:** mobile Supabase session supplies an access token. The API validates token signature/claims or verifies it with Supabase Auth. Production fails closed when auth configuration is missing.
2. **Ownership:** every job, take, clip, and generated asset has an immutable owner ID. Every read/write/delete/export path checks the authenticated owner. Legacy resources without owner metadata are inaccessible by default.
3. **Media delivery:** audio playback uses short-lived signed media URLs or authenticated media fetching with a private local cache. Long-lived access tokens must never be put in query strings.
4. **Entitlements:** server-side entitlement state is derived from trusted RevenueCat webhook/API verification, with idempotent event handling. Client CustomerInfo is presentation state only.
5. **Abuse and cost controls:** per-user/IP rate limits, bounded queue, active-job caps, file/duration limits, retry semantics, and a server-side GPU spend kill switch.
6. **Storage and recovery:** persist ownership and task state durably; test API restarts, worker restarts, cancellation races, retries, and Modal Volume commits before adding new infrastructure.
7. **Client UX:** show truthful processing states, explicit demo labels, recoverable errors, cancellation/retry, and offline behavior. Preserve the black/paper/red HellaSound identity while improving accessibility and consistency.

## Implementation order and acceptance criteria

### Phase 0 — baseline and test harness
- Keep all changes on the audit branch.
- Record route inventory, data ownership model, current migrations, CI behavior, and known limitations.
- Ensure tests can run without GPU, paid services, or production credentials.

### Phase 1 — P0 security boundary
- Add a reusable backend auth dependency and fail-closed production configuration.
- Attach the active Supabase access token to all API requests.
- Add owner identity to jobs, takes, clips, and durable metadata.
- Enforce ownership on every resource endpoint, including media and exports.
- Deny access to legacy records with no owner.
- Add cross-account tests for every route family.

**Acceptance:** unauthenticated requests are rejected; User A cannot read, mutate, delete, export, or download User B resources; missing production auth configuration prevents API startup or requests from succeeding.

### Phase 2 — P0 entitlements and cost safety
- Define Free/Pro policy centrally and persist usage server-side.
- Verify paid entitlements using a trusted server-side source, not client flags.
- Add request throttling, queue bounds, per-user concurrency, and compute guardrails.

**Acceptance:** bypassing the app UI cannot bypass quotas or Pro-only operations; duplicate webhook deliveries do not double-apply entitlement changes; queue overload returns a controlled response.

### Phase 3 — reliability
- Specify queue semantics and recovery behavior.
- Make job creation idempotent where appropriate.
- Test restarts, cancellation while queued/running, deletion races, retries, stale files, and volume persistence.
- Define retention/cleanup for source uploads, stems, takes, exports, and video clips.

### Phase 4 — product and UX
- Map every route/screen and primary user journey.
- Review mixer, studio, DJ console, library, social Scene, profile, onboarding, and Pro purchase flows.
- Consolidate design tokens and interaction patterns without removing the established visual identity.
- Validate accessibility, responsive layouts, real audio synchronization, and truthful demo/error states.

### Phase 5 — release readiness
- Re-run backend tests, mobile typecheck/lint, dependency and Expo diagnostics, and CI.
- Produce a release checklist and beta test matrix.
- Report any item that requires owner-side dashboard/device action separately.
- Prepare a pull request; do not merge or deploy without explicit approval.

## Working rules

- Do not commit to `main`, force-push, merge, or deploy from this audit.
- Do not create new paid infrastructure or run GPU jobs without approval.
- Do not expose secrets in logs, reports, or chat.
- Keep implementation documentation in this repository; save only durable decisions and project context in private Notion.


## Remediation status — audit branch

The following changes have been implemented in source on `audit/hellasound-product-hardening`; they have not been deployed to production.

### Repository configuration and secret scan
- The tracked `mobile/.env` currently contains only `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `EXPO_PUBLIC_API_URL`. These are client/public configuration values; no Supabase service-role key, RevenueCat secret API key, or Modal token was present in that file.
- This was a current-file check, not a full Git-history secret scan. Do not treat it as proof that no secret was ever committed in earlier history.

### P0 security boundary
- Added Supabase Auth access-token verification through `/auth/v1/user`. Cloud mode fails closed if the Supabase URL/key is missing; only the explicit local PC development script enables guest mode.
- Added owner checks for job status, cancellation/deletion, stem files, peaks, mix exports, vocal takes, studio mixes, and video render/status/download routes.
- Job metadata, vocal take folders, and rendered video metadata now persist owner IDs. Completed videos are restored after API restart; interrupted renders are restored as failed. Legacy jobs/takes/videos without owner metadata are not exposed.
- Mobile sends Bearer tokens for upload, polling, cancel, export, studio/take requests, video requests, DJ peaks, native stem downloads, and Expo Audio stem sources. Tokens are not placed in URLs.
- Restricted CORS to configured origins; default origins are Expo development hosts.

### Server-authoritative billing and cost controls
- Added a transactional SQLite rolling quota on the existing data volume: 3 Free splits per rolling 7 days; reservations are released on failed/cancelled jobs.
- Added server-side Pro verification: staff flag from `profiles.is_staff`, and paid entitlement via RevenueCat REST subscriber lookup. Client plan state is not trusted.
- Enforced Maximum quality, WAV export, and optional video watermark removal on the backend.
- Limited accounts to two active jobs and the FIFO queue to five waiting jobs; video rendering is limited to one active render per account and two active renders globally.
- Added a 10-minute cap to vocal takes, matching the configured processing duration ceiling.
- No new paid infrastructure was introduced. Modal split/render/API containers are capped at one each, API concurrency is capped at 20, split/render scale down after 60 seconds, the API after 10 minutes because it owns the in-memory queue, and GPU use remains opt-in.

### Product trust
- Removed simulated demo split progress. Offline demo tracks are now immediately marked as demos, show no fake ready stems, and play only the original source. The Track screen already communicates this state and offers a retry path.

### Owner-side setup required before cloud deployment
- Create Modal Secret `stembeat-supabase` with `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
- Add `REVENUECAT_SECRET_API_KEY` to that Secret when paid Pro subscriptions are configured. Without it, non-staff users are treated as Free.
- Configure `STEMBEAT_CORS_ORIGINS` if a browser app is served from a production origin.
- These changes have not modified live Modal/Supabase/RevenueCat settings and have not triggered a deployment.

### Remaining work
- Verify current GitHub Actions backend/mobile checks after the latest queue and quota changes.
- Verify Modal Volume commit/restart semantics for audio jobs, quota reservations, and completed video metadata.
- Add IP-level rate limiting and broader abuse telemetry.
- Test real Modal Volume restart semantics, actual RevenueCat project configuration, and real device behavior.
- Complete accessibility/device QA and the full product UX pass documented in `docs/product-ux-audit-2026-12-15.md`.
