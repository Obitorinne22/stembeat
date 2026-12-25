import assert from 'node:assert/strict';
import test from 'node:test';

import { similarUsernames } from '../src/lib/usernames.ts';

const RE = /^[a-z0-9_.]{3,24}$/;

test('offers valid nicknames close to the taken one', () => {
  for (const base of ['john', 'ann', 'dj_max7', '777', 'a'.repeat(24), '___']) {
    const got = similarUsernames(base, () => 0.5);
    assert.ok(got.length >= 3, base);
    for (const u of got) {
      assert.match(u, RE);
      assert.notEqual(u, base);
    }
    assert.equal(new Set(got).size, got.length);
  }
  assert.equal(similarUsernames('dj_max7', () => 0)[0], 'dj_max_music');
});
