import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateHistory } from '../pipeline/lib/changelog.js';

test('首次导入后仅卡片内容变化记一条，同张数修订与回退均保留', () => {
  const meta = { builtAt: 'day1', counts: { cards: 10 }, cardHash: 'a' };
  const first = updateHistory([], meta, '1234567');
  const next = { ...meta, builtAt: 'day2', counts: { cards: 10, missingArt: 2 } };
  assert.deepEqual(updateHistory(first, next, 'abcdef0'), first);
  const revised = updateHistory(first, { ...next, cardHash: 'b' }, 'abcdef0');
  assert.deepEqual(revised.map(e => e.date), ['day2', 'day1']);
  assert.equal(updateHistory(revised, { ...meta, builtAt: 'day3' }, '1234567').length, 3);
});

test('旧版连续发布合并至首次记录，升级当天不重复记账', () => {
  const counts = { cards: 10 };
  const old = ['bbbbbbb', 'bbbbbbb', 'aaaaaaa'].map((cdb, i) =>
    ({ date: 3 - i, sources: { cdb }, counts }));
  const meta = { builtAt: 4, cardHash: 'hash', counts };
  const entries = updateHistory(old, meta, 'bbbbbbb123');
  assert.deepEqual(entries.map(e => e.date), [2, 1]);
  assert.deepEqual(updateHistory(entries, meta, 'ccccccc'), entries);
});
