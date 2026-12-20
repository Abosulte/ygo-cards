// 搜索归一化与 FTS5 表达式生成的测试。
// 重点是「用户输入不能注入 FTS5 运算符」。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normText, cleanKey, buildMatch } from '../shared/normalize.js';

test('CJK 按单字切分，拉丁折叠重音', () => {
  assert.equal(normText('青眼白龙'), '青 眼 白 龙');
  assert.equal(normText('Blue-Eyes'), 'blue eyes');
  assert.equal(normText('Cimetière'), 'cimetiere');
  assert.equal(normText('Straße'), 'strasse');
});

test('韩文按音节保留，不拆成字母', () => {
  assert.equal(normText('푸른 눈'), '푸 른 눈');
});

test('cleanKey 去掉所有空格', () => {
  assert.equal(cleanKey('青眼 白龙'), '青眼白龙');
  assert.equal(cleanKey('Blue Eyes'), 'blueeyes');
});

test('多个关键词之间是 AND', () => {
  assert.equal(buildMatch('青眼 白龙').expr, '"青 眼" AND "白 龙"');
});

test('纯字母走前缀匹配', () => {
  assert.equal(buildMatch('blue').expr, 'blue*');
  // 单词太短不做前缀，避免命中过多
  assert.equal(buildMatch('b').expr, 'b');
});

test('数字：4 位以上前缀，短的精确', () => {
  assert.equal(buildMatch('8963').expr, '8963*');
  assert.equal(buildMatch('89631139').expr, '89631139*');
  assert.equal(buildMatch('42').expr, '"42"');
});

test('用户输入无法注入 FTS5 运算符', () => {
  const cases = [
    'a" OR "b',
    'x* NEAR/2 y',
    'a) OR (b',
    "'; DROP TABLE cards; --",
    'NEAR(a b)',
    '^abc',
    'a AND b',
    'col:val',
  ];
  for (const raw of cases) {
    const { expr } = buildMatch(raw);
    // 表达式里只允许出现字母数字、空格、双引号、星号与 AND
    assert.match(expr, /^[a-z0-9"*\s]+(AND[a-z0-9"*\s]+)*$/i, `不该出现运算符：${raw} → ${expr}`);
    assert.ok(!/[()^:]/.test(expr), `不该出现括号/冒号/尖号：${raw} → ${expr}`);
  }
});

test('空输入得到空表达式', () => {
  assert.equal(buildMatch('').expr, '');
  assert.equal(buildMatch('   ').expr, '');
  assert.equal(buildMatch('!!!').expr, '');
});

test('超长输入被截断，关键词数量有上限', () => {
  const { terms } = buildMatch(Array.from({ length: 30 }, (_, i) => `w${i}`).join(' '));
  assert.equal(terms.length, 10);
  assert.ok(buildMatch('a'.repeat(500)).q.length <= 128);
});
