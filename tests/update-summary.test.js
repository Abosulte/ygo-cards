import test from 'node:test';
import assert from 'node:assert/strict';
import { summary } from '../.github/update-summary.js';

test('自动跳过时只列上次发布数据', () => {
  const report = summary({ STATUS: 'success', DEPLOY: 'false', YGO_AUTOMATIC: 'true', YGO_PAGES_URL: 'https://example.org' },
    { changed: '' }, { cards: 10, missingArt: 0 });
  assert.match(report, /无变化，跳过发布/);
  assert.match(report, /上次发布 \| 10 \| 0/);
  assert.doesNotMatch(report, /本次构建|上传卡图/);
});

test('发布成功后保存失败，分别报告两项结果', () => {
  const report = summary({ STATUS: 'failure', PUBLISH: 'success', SAVE: 'failure' },
    { changed: 'cdb,arts' }, {}, { cards: 11, missingArt: 1 });
  assert.match(report, /失败 · 已部署生产站/);
  assert.match(report, /卡库、插画/);
  assert.match(report, /本次构建 \| 11 \| 1/);
  assert.match(report, /保存 R2 状态 \| 失败/);
});

test('准备阶段失败也能生成报告', () => {
  assert.match(summary({ STATUS: 'failure' }), /失败 · 未完成部署/);
});
