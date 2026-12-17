# Configure Supabase authentication for the Modal API

The processing API now verifies every protected request (locally via the project's JWKS or `SUPABASE_JWT_SECRET`, otherwise via Supabase Auth with a 60 s cache) and enforces ownership of jobs, takes, and rendered videos. Rollout order, guest access and limits: [server-rollout.md](server-rollout.md).

## Required Modal secret

In the Modal dashboard, create a Secret named `stembeat-supabase` with exactly these environment variables:

- `SUPABASE_URL` — the Project URL from the same Supabase project used by the mobile app.
- `SUPABASE_ANON_KEY` — the publishable/anon key from that same project.

Use the same values already configured as `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the mobile build environment. The backend needs the anon key only to call Supabase Auth's `/auth/v1/user` endpoint. **Do not provide or use the Supabase service-role key.**

The Modal API function references this Secret with required keys. A deployment without the Secret should fail rather than expose an unauthenticated cloud API.

## Local PC development

`start-server.bat` explicitly enables `STEMBEAT_AUTH_DISABLED=1` for the local PC server so the existing guest/demo development workflow remains usable. This bypass is disabled automatically when `STEMBEAT_CLOUD=1`.

Do not use the local guest bypass in a public or internet-facing deployment. The local server binds to the LAN interface for phone testing; use it only on a trusted development network.

## CORS

The API no longer allows every origin. The default list is limited to Expo development origins:

- `http://localhost:8081`
- `http://localhost:19006`

If a browser build is hosted elsewhere, set `STEMBEAT_CORS_ORIGINS` on the API to a comma-separated list of exact trusted origins. Native iOS/Android requests do not rely on browser CORS.

## Important rollout note

This repository change does not create or edit the Modal Secret and does not deploy the service. Before deploying the authenticated API, the owner must create the Secret in Modal. The mobile app must also send the current Supabase access token with all protected API requests. Until both sides are deployed together, do not treat the cloud API as beta-ready.


## Server-side Pro verification

The API treats the client plan as presentation state only. For cloud requests:

1. `profiles.is_staff=true` grants Pro to staff/test accounts. The profile table is publicly readable, while the existing migration prevents authenticated users from changing their own staff flag.
2. Paid Pro is checked against RevenueCat's server-side subscriber endpoint using the Supabase user UUID as the RevenueCat App User ID. The mobile app already calls `Purchases.logIn(userId)` with that UUID.
3. If the RevenueCat key is absent or the subscriber cannot be verified, the API fails closed to Free. Staff accounts remain Pro.

To enable paid Pro verification, add this optional variable to the same Modal Secret:

- `REVENUECAT_SECRET_API_KEY` — a project Secret API key from RevenueCat (server-only; typically prefixed `sk_`).

Never place this key in Expo variables, mobile code, or Git. The mobile SDK continues to use only its public RevenueCat SDK key. RevenueCat documents the server-side API authentication and subscriber endpoints at [REST API v1](https://www.revenuecat.com/docs/api-v1) and [API key management](https://www.revenuecat.com/docs/projects/authentication).

If the optional key is not configured, non-staff users are treated as Free even if a client-side test switch displays Pro. This is intentional: a client flag is not proof of purchase.
