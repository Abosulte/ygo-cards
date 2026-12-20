import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { originalEffect, readOriginalEffects } from '../pipeline/fetch-original-effects.js';

test('原效果只保留正文和段落，不带环境标签、新效果及附注', () => {
  assert.equal(originalEffect('原效果（GOAT/408/506环境用）：\r\n第一行\r\n第二行\r\n\r\n新效果：\r\n新版\r\n★说明'), '第一行\n第二行');
  assert.equal(originalEffect('原效果(506环境用):旧文\n新效果:新版'), '旧文');
  assert.equal(originalEffect('原效果：旧文\n新效果：新版'), '旧文');
  assert.equal(originalEffect('新效果：新版'), '');
  assert.equal(originalEffect('原效果：未分隔'), '');
});

test('从 CDB 的 texts 表按密码读取，拒绝空库和格式异常的记录', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ygo-effects-'));
  const file = join(dir, 'test.cdb');
  const db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  db.exec('CREATE TABLE texts(id INTEGER PRIMARY KEY, name TEXT, desc TEXT)');
  assert.throws(() => readOriginalEffects(file), /为空/);
  const add = db.prepare('INSERT INTO texts VALUES (?, ?, ?)');
  add.run(7, '同名', '原效果：甲\n新效果：乙');
  add.run(8, '同名', '原效果：丙\n新效果：丁');
  assert.deepEqual(readOriginalEffects(file), { 7:'甲', 8:'丙' });
  add.run(9, '异常', '只有现行文本');
  assert.throws(() => readOriginalEffects(file), /格式异常/);
});

test('详情保留现行效果与官方源数，异画可展示原效果，普通卡不展示', {
  skip: !existsSync('out/raw/original-effects.json') || !existsSync('out/dist/data/cards/16226786.json'),
}, () => {
  const read = id => JSON.parse(readFileSync('out/dist/data/cards/' + id + '.json'));
  const { cards } = JSON.parse(readFileSync('out/raw/original-effects.json'));
  const card = read(16226786);
  assert.equal(card.originalEffect, cards[16226786]);
  assert.ok(card.originalEffect && card.errata.length);
  assert.notEqual(card.cardText, card.originalEffect);
  assert.equal(read(14878872).originalEffect, cards[14878872] ?? cards[14878871]);
  assert.equal(read(89631139).originalEffect, undefined);
});
