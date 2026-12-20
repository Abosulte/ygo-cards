import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { YugiohCard } from 'yugioh-card';
import * as skia from 'skia-canvas';
import { paths } from '../pipeline/config.js';
import { fitCardEffects } from '../pipeline/lib/fit-effect.js';
import { parseDesc, T } from '../pipeline/lib/decode.js';

const sample = paths.dist + '/data/cards/69655484.json';

test('简中卡图长段落保留分行并避开攻守栏，普通卡不缩放', { skip: !existsSync(sample) }, async t => {
  const source = JSON.parse(readFileSync(sample));
  const card = new YugiohCard({
    skia, resourcePath: paths.cardAssets,
    data: {
      language: 'sc', cardLayout: 'monster', monsterFrame: 'xyz', showBattleStats: true,
      monsterTypeLine: source.typeText, cardText: source.cardText, cardTextAlign: 'left',
    },
  });
  t.after(() => card.leafer.destroy(true));
  await card.ready;
  const node = card.cardTextNode;
  const text = node.rubyList.map(r => r.text).join('');
  const width = node.width;
  fitCardEffects(card);
  assert.ok(node.y + node.bounds.height < card.battleStatsNode.children[0].y);
  assert.ok(node.bounds.width <= width + 0.01);
  assert.equal(node.rubyList.map(r => r.text).join(''), text);
  assert.ok(node.scaleX / node.scaleY >= 0.8 - 1e-6);
  node.set({ width, height: 272.2, scaleX: 1, scaleY: 1, lineHeight: 1.2, text: '短效果。' });
  const before = node.bounds;
  fitCardEffects(card);
  assert.equal(node.bounds, before);
});

test('刻度前的使用说明不会让灵摆效果挤进怪兽栏', () => {
  const note = '（注：暂时无法正常使用）';
  const parsed = parseDesc(note + '\r\n\r\n←8 【灵摆】 8→\r\n①：上栏。\r\n【怪兽效果】\r\n①：下栏。', T.PENDULUM);
  assert.equal(parsed.pendulumScale, 8);
  assert.equal(parsed.pendulumEffect, note + '\n\n①：上栏。');
  assert.equal(parsed.cardText, '①：下栏。');
});
