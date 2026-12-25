// Every interface language must translate the same texts, with the same {placeholders}.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../src/lib/i18n/locales/', import.meta.url);
const load = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
const en = load('en.json');
const marks = (s) => (s.match(/\{[^}]*\}/g) ?? []).sort().join(',');

for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  test(`${file} has every text and keeps placeholders`, () => {
    const loc = load(file);
    for (const key of Object.keys(en)) {
      assert.ok(typeof loc[key] === 'string' && loc[key].length > 0, `${file}: missing «${key}»`);
      assert.equal(marks(loc[key]), marks(key), `${file}: placeholders differ in «${key}»`);
    }
  });
}
