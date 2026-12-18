# HellaSound closed-beta release checklist

**Status:** preparation only. This branch has not been merged or deployed.

## 1. Owner-side configuration

- [ ] Create Modal Secret `stembeat-supabase`.
  - [ ] `SUPABASE_URL` — project URL.
  - [ ] `SUPABASE_ANON_KEY` — same project's anon/publishable key used by the mobile app.
  - [ ] `REVENUECAT_SECRET_API_KEY` — optional until paid Pro subscriptions are enabled.
- [ ] Verify the mobile app's `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` point to the same Supabase project as Modal.
- [ ] Verify RevenueCat entitlement identifier is exactly `pro` and RevenueCat App User ID is the Supabase Auth UUID.
- [ ] Set `STEMBEAT_CORS_ORIGINS` to exact production web origins if a browser client is used.
- [ ] Confirm `STEMBEAT_GPU` is unset until a GPU smoke test is explicitly approved.
- [ ] Confirm GitHub Actions secrets `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` are present before any deploy workflow is run.

## 2. Supabase verification

- [ ] Confirm all repository migrations have been applied in the intended order.
- [ ] Compare live RLS policies with `docs/supabase-rls-audit-2026-12-15.md`.
- [ ] Confirm public profile reads expose only intended fields and `is_staff` cannot be updated by normal users.
- [ ] Create separate Free, Pro, and staff test accounts.
- [ ] Verify a Free user cannot set `is_staff`, access another user's jobs/takes/videos, or call Pro-only exports.
- [ ] Decide whether anonymous `count_play` is still required; if yes, plan an abuse throttle without breaking guest playback.
- [ ] Verify account deletion removes Storage objects before deleting the Auth user.

## 3. Backend security and cost smoke tests

- [ ] Unauthenticated cloud requests to every protected endpoint return 401/503; `/health` remains public.
- [ ] A user cannot read, download, mix, cancel, delete, or render another user's resources.
- [ ] Legacy jobs/takes/videos without owner metadata are inaccessible.
- [ ] Free quota allows three new splits in a rolling seven-day window and rejects the next one.
- [ ] Failed/cancelled splits release their reservation; completed splits remain counted for seven days.
- [ ] WAV export and watermark removal are rejected for Free users. Maximum quality is open to Free (decision 2026-12-18).
- [ ] RevenueCat Pro and staff Pro are accepted only when verified by the server.
- [ ] Per-account active split cap, global FIFO queue cap, and video render caps return clear retry errors.
- [ ] Vocal takes reject files over the configured size/duration limits.
- [ ] Modal Volume restart restores completed jobs, takes, quota records, and completed video ownership correctly.
- [ ] No GPU container starts when `STEMBEAT_GPU` is unset.
- [ ] Confirm Modal spend/usage dashboards and account budget alerts before inviting beta users.

## 4. Mobile device acceptance

Run on a real iPhone and Android device; a successful IPA/Android build alone is not acceptance.

- [ ] Sign up, sign in, refresh session, sign out, and expired-session recovery.
- [ ] Import audio and video; reject unsupported formats and oversized files.
- [ ] Complete a real split; verify stems are distinct audio, not the original source.
- [ ] Verify progress reflects backend state; demo mode never simulates a split.
- [ ] Test cancel, retry, offline, server restart, and app background/foreground.
- [ ] Test stem playback, seek, pitch, mute/solo, faders, effects, and synchronized audio feedback.
- [ ] Test Studio takes, mix export, DJ decks, recording, and video render.
- [ ] Test Free quota exhaustion, Pro entitlement, WAV export, and watermark rules.
- [ ] Test VoiceOver and TalkBack on the primary creation flow.
- [ ] Test Dynamic Type, Reduce Motion, color contrast, and minimum touch targets.
- [ ] Test audio interruptions, Bluetooth output changes, and route transitions.

## 5. Release gates

- [ ] GitHub Actions backend, Modal syntax, TypeScript, and Expo lint checks pass on the final PR head.
- [ ] Code review and final PR approval.
- [ ] Owner explicitly approves merge.
- [ ] Owner explicitly approves production deployment.
- [ ] Deploy backend, verify `/health`, then test one low-cost real split before opening beta access.
- [ ] Verify logs, storage growth, quota records, and Modal costs after the smoke test.
- [ ] Rollback plan: redeploy previous Modal version and restore previous mobile build/config; do not delete the existing Volume.

## Current known blockers

- Modal Secret configuration and live Supabase/RevenueCat settings are owner-side tasks.
- Live RLS policy state and Modal Volume restart behavior have not been verified.
- Real device, VoiceOver/TalkBack, and audio lifecycle tests have not been performed.
- IP-level abuse throttling and a full Git-history secret scan remain follow-up items.
- The current PR is draft and must not be merged or deployed without explicit approval.
