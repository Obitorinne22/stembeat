# Configure Supabase authentication for the Modal API

The processing API now verifies every protected request with Supabase Auth and enforces ownership of jobs, takes, and rendered videos.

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
