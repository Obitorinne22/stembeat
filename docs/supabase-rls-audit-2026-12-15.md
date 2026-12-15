# Supabase RLS and storage policy review — 2026-12-15

**Scope:** repository migrations only. The live Supabase project was not connected or inspected, so this report does not assert that these migrations are applied in production.

## Reviewed migration areas

- Profiles and staff-role protection.
- Scene posts, likes, follows, and public media buckets.
- Collections, collection items, privacy rules, and ordering.
- Reports, blocks, hidden posts, and account deletion.
- Artist page and play-count RPC.

## Positive controls found

- RLS is enabled for the reviewed application tables.
- Profile updates are scoped to the authenticated profile owner. The staff flag is protected by a database trigger and is not writable by ordinary clients.
- Scene posts are public only when visible; an author can still see their own hidden post.
- Post counters, owner IDs, timestamps, and hidden state are maintained by database triggers rather than trusted client values.
- Likes and follows are inserted/deleted as the authenticated user.
- Collections are publicly readable only when public or owned by the viewer; collection items inherit visibility from their collection.
- Reports have insert-only client policy; report reading/resolution is reserved for the dashboard/service role.
- Blocks are scoped to the blocker.
- Storage writes are scoped to the user's first path segment. Track and cover buckets are intentionally public for published media URLs, with file-size and MIME allowlists.
- `post_plays` has RLS enabled and no direct client policies; counting is performed through the restricted `count_play` function.

## Follow-up risks

1. **Public play-count RPC abuse:** `count_play(uuid)` is executable by `anon` and increments the public counter for anonymous calls without a durable per-IP/user throttle. A malicious client could inflate plays. This is an integrity/abuse risk, not a private-data disclosure. The existing guest-play behavior may be intentional; do not revoke anonymous access until product behavior is decided.
2. **Public media URLs:** the `tracks` and `covers` buckets are public by design. Published audio/cover objects should therefore contain only content the author intends to distribute publicly. Do not store private stems, takes, or source uploads in these buckets.
3. **Live drift:** repository migrations do not prove that the connected Supabase project has applied the same migration sequence or retained the same RLS policies. Compare the live schema/policies before beta release.
4. **Storage cleanup on account deletion:** the SQL function deletes the Auth user, but the app must successfully remove that user's Storage objects first; SQL cannot delete Storage objects directly.

## Scope boundary

No migration, live RLS policy, Supabase table, bucket, or database structure was changed by this audit. Any change to anonymous play counting or database policy requires a product decision and explicit approval.
