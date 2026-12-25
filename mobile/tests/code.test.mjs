import assert from 'node:assert/strict';
import test from 'node:test';

import { extractCode } from '../src/lib/code.ts';

test('typed digits stay as they are', () => {
  assert.equal(extractCode(''), '');
  assert.equal(extractCode('12'), '12');
  assert.equal(extractCode('123456'), '123456');
});

test('a pasted letter line gives only the code', () => {
  assert.equal(extractCode('Твой код: 048213'), '048213');
  assert.equal(extractCode('24.12.2026 в 22:58, код 048213'), '048213');
  assert.equal(extractCode(' 048 213\n'), '048213');
  assert.equal(extractCode('0 4 8 2 1 3'), '048213');
});

test('text without digits gives nothing, extra digits are cut', () => {
  assert.equal(extractCode('привет'), '');
  assert.equal(extractCode('1234567'), '123456');
});
