import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_PROMPT, forBaidu, baiduUrl, errataToText,
} from '../web/js/translate.js';

test('百度翻译 URL 正确编码日文', () => {
  const url = baiduUrl('青眼の白龍');
  assert.ok(url.startsWith('https://fanyi.baidu.com/#jp/zh/'));
  assert.ok(url.includes(encodeURIComponent('青眼の白龍')));
});

test('forBaidu 只替换行首的「できます。」', () => {
  assert.equal(forBaidu('できます。\n次はできます。'), 'できます.\n次はできます。');
  assert.equal(forBaidu('発動できます。'), '発動できます。'); // 行首不是「できます。」，不动
});

test('源数拼成旧文本/新文本对照', () => {
  const text = errataToText({ note: '注意', oldText: '旧', newText: '新' });
  assert.match(text, /■注意/);
  assert.match(text, /旧文本：\n旧/);
  assert.match(text, /新文本：\n新/);
});

test('AI 提示词包含翻译要求', () => {
  assert.match(AI_PROMPT, /OCG/);
  assert.match(AI_PROMPT, /日文翻译成简体中文/);
  assert.match(AI_PROMPT, /不要加入你自己的理解/);
});
