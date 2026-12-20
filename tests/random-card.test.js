import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomCard } from '../web/js/random-card.js';

const pool = [1, 2, 3, 4].map(id => ({ id }));

test('首页首次选卡和换卡均匀覆盖候选卡，跳过上一张', () => {
  for (const previous of [undefined, 1, 2, 3, 4, 99]) {
    const candidates = pool.filter(card => card.id !== previous);
    for (const [i, card] of candidates.entries()) {
      assert.equal(randomCard(pool, previous, () => (i + 0.5) / candidates.length), card);
    }
  }
});

test('卡池为空或只有一张卡时无需重复抽取', () => {
  assert.equal(randomCard([], 1), undefined);
  assert.equal(randomCard([pool[0]], 1), pool[0]);
});
