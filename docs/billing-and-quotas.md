# HellaSound billing and upload quota

## Canonical plan policy

The API is authoritative. Mobile plan state and locally stored upload counts are used for presentation only.

| Capability | Free | Pro |
|---|---|---|
| New track splits | 3 in a rolling 24-hour window (founder decision 2026-12-18) | No daily cap |
| Split quality | Fast, Clean, Maximum (default; founder decision 2026-12-18, after a listening test: Fast/Clean left audible buzz in drums and "other") | Fast, Clean, Maximum |
| Mix export | MP3 | MP3, WAV |
| Studio export | MP3 | MP3, WAV |
| Reels/TikTok mark | Required | Optional |
| Staff/test accounts | — | Pro via `profiles.is_staff` |

The values mirror the current product policy in `mobile/src/lib/pro.ts` and `mobile/src/lib/quality.ts`.

## Quota accounting

- A reservation is created before an upload is accepted into the worker queue.
- Reserved and completed Free jobs both count toward the rolling seven-day quota. This prevents simultaneous requests from exceeding the limit.
- A failed or cancelled job releases its reservation.
- Completed jobs remain counted for seven days, including if the user later deletes the local track.
- Reservations older than two hours are released on API startup. The current processing timeout is substantially shorter; this prevents a crashed API container from permanently holding a slot.
- Pro submissions are recorded but do not consume the Free quota.
- The quota database is SQLite at `STEMBEAT_DATA_DIR/usage.sqlite3`, on the existing Modal Volume `stembeat-data`. No Redis or new paid service is introduced.

## Pro verification

- Staff/test access comes from `public.profiles.is_staff`; the existing database trigger prevents ordinary authenticated users from setting this field.
- Paid Pro is checked using RevenueCat REST API v1 `GET /subscribers/{app_user_id}`.
- The RevenueCat App User ID is the Supabase Auth UUID. The mobile client already logs RevenueCat in with that ID.
- The server checks the `pro` entitlement expiration and grace-period expiration.
- Entitlement results are cached in the API process for 60 seconds.
- If `REVENUECAT_SECRET_API_KEY` is not configured, or RevenueCat cannot verify the subscriber, non-staff accounts are treated as Free. Do not trust a local Pro toggle or CustomerInfo from the client.

## Required configuration

The Modal Secret `stembeat-supabase` must contain `SUPABASE_URL` and `SUPABASE_ANON_KEY`. To activate paid subscriptions, also add `REVENUECAT_SECRET_API_KEY` to that same Secret. The RevenueCat secret key must never be included in the mobile app or repository.

Local PC development explicitly bypasses cloud authentication and billing rules through `STEMBEAT_AUTH_DISABLED=1` in `start-server.bat`. This is only for a trusted development network and must never be enabled on a public API.

## Operational limits and follow-up

- One account may have at most two reserved/active processing jobs at once.
- The in-memory FIFO queue accepts at most five waiting jobs (plus the one currently processing). Further uploads are rejected with HTTP 503 and a 30-second retry hint before the file is read whenever possible.
- Video rendering allows one active render per account and two active renders globally; completed video owner/status metadata is persisted to the existing Modal Volume.
- Modal API, split, and video-render functions are capped at one container each; the API accepts at most 20 concurrent inputs. Split/render workers scale down after 60 seconds, while the API stays warm for 10 minutes because its background job queue is process-local. GPU use remains opt-in through `STEMBEAT_GPU`.
- This implementation uses one API container and SQLite on the existing volume. If the API is later scaled horizontally, move quota reservations to a transactional shared database/RPC before increasing `max_containers`.
- IP-level rate limiting and more detailed abuse telemetry remain follow-up work.
- Live Modal secret configuration and RevenueCat project setup are owner-side actions; this code change does not edit dashboards or deploy.

## «Хочу Pro» (while Pro is not on sale)

Without store products the Pro screen shows «Pro скоро» and a «Хочу Pro» button. Each tap is sent to `POST /interest/pro` with its source (`limit`, `wav`, `quality`, `set`, `pro`). A staff account (`profiles.is_staff`) reads the totals with `GET /interest/pro`: taps, distinct people, people per source and people who hit the daily limit.
