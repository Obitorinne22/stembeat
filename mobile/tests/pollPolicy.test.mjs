// Run: npm test (node --experimental-strip-types --test tests/)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NO_SERVER_ERROR, OFFLINE_GIVE_UP_MS, pollVerdict } from '../src/lib/pollPolicy.ts';

test('a job the server lost stops polling with a retry hint', () => {
  const v = pollVerdict(404, null, 0);
  assert.equal(v.stop, true);
  assert.match(v.error, /Попробовать снова/);
});

test('a refused session stops polling and asks to sign in', () => {
  for (const status of [401, 403]) {
    const v = pollVerdict(status, null, 0);
    assert.equal(v.stop, true);
    assert.match(v.error, /войди/);
  }
});

test('network blips keep polling', () => {
  assert.deepEqual(pollVerdict(null, 1000, 1000 + 60_000), { stop: false });
  assert.deepEqual(pollVerdict(null, null, 5), { stop: false });
});

test('a server silent for too long fails the track with the reason', () => {
  const v = pollVerdict(null, 0, OFFLINE_GIVE_UP_MS + 1);
  assert.deepEqual(v, { stop: true, error: NO_SERVER_ERROR });
});
