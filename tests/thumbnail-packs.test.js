import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thumbnailGroups } from '../pipeline/lib/thumbnail-packs.js';
import { splitThumbnails } from '../pipeline/pack-pages.js';
import { thumbnailIndex, imagePackPath } from '../web/js/images.js';

test('长字段优先，支援卡按搜索排名相邻，多字段、异画和无关卡不重复', () => {
  const cards = ['星龙', '星龙骑士', '星龙骑士甲', '支援', '星龙骑士', '独立卡', '星龙乙']
    .map((name, i) => ({ id: i + 1, name, is_alt: i === 4 }));
  const series = [
    { name: '星龙', ids: new Set([1, 2, 7]) },
    { name: '星龙骑士', ids: new Set([2, 3, 5]) },
  ];
  const groups = thumbnailGroups(cards, series, name => name === '星龙骑士' ? [1, 4, 3, 2] : [0, 1, 6]);
  assert.deepEqual(groups, [[2, 4, 3], [1, 7], [5], [6]]);
  const index = thumbnailIndex(groups.filter(g => g.length > 1));
  assert.equal(imagePackPath(4, 'thumb', index), '/img/packs/thumb/t2.ygop');
  assert.equal(imagePackPath(6, 'thumb', index), '/img/packs/thumb/t6.ygop');
  assert.equal(imagePackPath(4, 'hd', index), imagePackPath(4, 'hd'));
});

test('系列词命中多张同名衍生卡时优先完整卡名的排名', () => {
  const cards = ['黑魔术师', '黑魔术之书', '黑魔术师甲', '黑魔术师乙', '黑魔术师丙']
    .map((name, i) => ({ name, id: i + 1 }));
  const series = [{ name: '黑魔术', ids: new Set([1, 2]) }];
  const groups = thumbnailGroups(cards, series, key => key === '黑魔术师' ? [0, 2, 3, 4] : [0, 1, 2, 3, 4]);
  assert.deepEqual(groups, [[1, 3, 4, 5, 2]]);
});

test('缩略图最多四张，128 KiB 包含记录头，超大单图单独保存', () => {
  const records = [1, 1, 1, 1, 65528, 65528, 1, 131072, 1].map(length => ({ bytes: Buffer.alloc(length) }));
  const packs = splitThumbnails(records);
  assert.deepEqual(packs.map(p => p.length), [4, 2, 1, 1, 1]);
  assert.deepEqual(packs.flat(), records);
});
