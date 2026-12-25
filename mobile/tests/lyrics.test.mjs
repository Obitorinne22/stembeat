import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addLines, currentLine, linesFromText, placeHeard } from '../src/lib/lyrics.ts';

test('editing keeps the time of unchanged lines', () => {
  const prev = [{ text: 'Город засыпает', at: 10 }, { text: 'Строчка за строчкой', at: 14 }, { text: 'Бит качает', at: 18 }];
  const out = linesFromText('город засыпает!\nСтрочка за строчкой, свет\nБит качает\nНовая строка\n\n', prev);
  assert.deepEqual(out, [
    { text: 'город засыпает!', at: 10 },
    { text: 'Строчка за строчкой, свет' },
    { text: 'Бит качает', at: 18 },
    { text: 'Новая строка' },
  ]);
});

test('heard lines land on the beat and merge in singing order', () => {
  const heard = placeHeard([{ start: 0.5, end: 2, text: ' раз ' }, { start: 3, end: 4, text: '' }], 20);
  assert.deepEqual(heard, [{ text: 'раз', at: 20.5 }]);
  assert.deepEqual(addLines([{ text: 'два', at: 30 }], heard).map((l) => l.text), ['раз', 'два']);
  // Typed lines without times keep their order; heard ones go after them.
  assert.deepEqual(addLines([{ text: 'свой' }], heard).map((l) => l.text), ['свой', 'раз']);
});

test('current line follows the playhead', () => {
  const lines = [{ text: 'a', at: 5 }, { text: 'b', at: 9 }, { text: 'c', at: 12 }];
  assert.equal(currentLine(lines, 1), -1);
  assert.equal(currentLine(lines, 9.5), 1);
  assert.equal(currentLine(lines, 100), 2);
});
