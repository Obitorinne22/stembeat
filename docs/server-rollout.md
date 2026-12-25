# Rolling out the protected server (December 2026)

Branch `audit/hellasound-product-hardening` (draft PR #68). Nothing here is deployed or applied
automatically: the backend deploys only from `main`, migrations are files.

## What changes for whom

| Client | Today (open server) | After deploy, `STEMBEAT_LEGACY_CLIENTS` empty/1 (default) | After `STEMBEAT_LEGACY_CLIENTS=0` |
|---|---|---|---|
| New build (sends the Supabase token) | works | works, per-account quota | works |
| Builds before 2026-12-25, guest (newer builds have no guest mode) | — | works if «Allow anonymous sign-ins» is on, else asks to sign in before picking a file | same |
| Old build (no token) | works | works as one shared Free user, limited per IP; its tracks split before the deploy keep working | every request 401 |

## Order

1. **Build first.** Make a new iOS (.ipa) and Android (.apk) build from this branch and give it to
   every tester. It also works with the server that is live now (the extra header is ignored).
2. **Supabase** (dashboard, by the owner):
   - review and apply `supabase/migrations/20261217000000_anonymous_guests_read_only.sql`;
   - then Authentication → Sign In / Providers → «Allow anonymous sign-ins» ON (keep the default
     anonymous sign-in rate limit; turn on CAPTCHA later if abuse shows up).
   Without these two steps guests are asked to sign in (nothing breaks).
3. **Modal secret** `stembeat-supabase`: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (required);
   `SUPABASE_JWT_SECRET` only for a project still on the legacy HS256 key (optional; projects with
   asymmetric signing keys are verified through the public JWKS); `REVENUECAT_SECRET_API_KEY` (optional).
4. **Server.** Merge PR #68 to `main`: the «Deploy backend» workflow deploys it. Leave
   `STEMBEAT_LEGACY_CLIENTS` unset (= 1) so old builds keep working.
5. **Close the door.** When every tester runs the new build, set the repository variable
   `STEMBEAT_LEGACY_CLIENTS=0` (Settings → Secrets and variables → Actions → Variables) and re-run
   «Deploy backend».
6. Set a spend limit in the Modal dashboard as well; the server's own guard is below.

## Guard rails on the server (defaults, all env-configurable)

- Token checked before any upload body is read; body caps: 61 MB audio/takes, 201 MB video, 9 MB video
  cover form, 1 MB JSON.
- 300 requests/min and 120 heavy POSTs (uploads, exports, videos)/hour per session (per IP address for requests without a token).
- Free: 3 new splits per account per rolling 24 h (`STEMBEAT_FREE_SPLITS_PER_DAY`), 2 active jobs; anonymous guests and old builds also share 10 splits per network per 24 h.
- Whole service: 150 new splits per UTC day (`STEMBEAT_DAILY_SPLIT_LIMIT`), then 503 until midnight UTC.
- Kill switch: repo variable `STEMBEAT_PAUSED=1` + re-run «Deploy backend» refuses all new processing;
  playback of finished tracks continues.
- Files: tracks deleted 30 days after upload, vocal takes after 7 days, export files after 24 h.
- Queued and running splits are written to `job.json` and resume after a restart or redeploy;
  failed ones stay failed (the app shows why and offers «Попробовать снова»).

## Known limits

- Local token checks accept a token until it expires (Supabase default 1 h) even after sign-out.
- Client IP comes from the last `X-Forwarded-For` hop behind Modal's proxy; verify on the live
  server that it is the phone's address and not Modal's. If it is not, signed-in users are unaffected
  (their limits count per session/account), but guests and old builds would share one per-network
  cap: raise `STEMBEAT_FREE_SPLITS_PER_IP_DAY` or fix the header choice in `auth.client_ip`.
- Since 2026-12-25 the app opens only after sign-in. Keep «Allow anonymous sign-ins» ON until nobody uses
  an older build: its guests need it.
- Tracks a guest split stay tied to the guest's anonymous account: after signing in with a real
  account the app offers «Разделить заново» for them.
- Effects/tempo rendering and the studio mix still run inside the single API container (1 CPU).
