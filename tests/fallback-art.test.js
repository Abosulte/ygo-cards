import { test } from 'node:test';
import assert from 'node:assert/strict';
import { croppedUrl, isJpeg, reclaimable, pickNeeded } from '../pipeline/fetch-fallback-art.js';

test('裁切插画 URL 用密码拼 cards_cropped', () => {
  assert.equal(
    croppedUrl(27937428),
    'https://images.ygoprodeck.com/images/cards_cropped/27937428.jpg',
  );
});

test('JPEG 校验：认文件头、排除错误页与小占位图', () => {
  const jpeg = Buffer.alloc(3000, 0);
  jpeg[0] = 0xff; jpeg[1] = 0xd8;
  assert.equal(isJpeg(jpeg), true);

  const html = Buffer.from('<html>404 Not Found ...' + 'x'.repeat(3000));
  assert.equal(isJpeg(html), false);

  const tiny = Buffer.alloc(100);
  tiny[0] = 0xff; tiny[1] = 0xd8;
  assert.equal(isJpeg(tiny), false);
});

test('收敛：只回收 hd-arts 已补上的临时图', () => {
  const fallback = ['27937428.jpg', '26114830.jpg', '54331123.jpg'];
  const hd = ['26114830.jpg', '其他.jpg'];
  assert.deepEqual(reclaimable(fallback, hd), ['26114830.jpg']);
  assert.deepEqual(reclaimable(fallback, []), []);
});

test('按「有没有图」筛选，不按 Token 类型预判', () => {
  const entries = [
    [19144623, { type: 0x4000, alias: 0 }], // 无图 Token，应尝试拉（拉不到再记无源）
    [77571455, { type: 0x4000, alias: 0 }], // 无图 Token，同上
    [60764582, { type: 0x4000 | 0x1, alias: 0 }], // 有图的 Token（本地已有）
    [27937428, { type: 0x40 | 0x1, alias: 0 }], // 融合怪兽，需拉图
    [89631140, { type: 0x1, alias: 89631139 }], // 异画，用自己的图；本地没有就需拉图
  ];
  const have = new Set(['60764582.jpg', '89631139.jpg']);
  // 无图 Token 也进入 wanted —— 是否真的无源由下载阶段（404）决定
  assert.deepEqual(pickNeeded(entries, have).wanted, [19144623, 77571455, 27937428, 89631140]);
});
