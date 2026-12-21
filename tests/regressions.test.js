import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { paths } from '../pipeline/config.js';
import { cardSeries } from '../pipeline/lib/cdb.js';
import { searchSql } from '../pipeline/lib/search-sql.js';
import { linkifyDesc, buildNameIndex } from '../pipeline/lib/names.js';
import { monsterTypeLine, T } from '../pipeline/lib/decode.js';
import { imageUrl, imagePackPath } from '../web/js/images.js';

test('卡名和关键词使用实际页面路由', () => {
  const names = buildNameIndex([{ id: 123, names: ['青眼白龙'] }]);
  const html = linkifyDesc('「青眼白龙」「A&B」', names, 1);
  assert.match(html, /href="\/card\.html\?id=123"/);
  assert.match(html, /href="\/\?q=A%26B"/);
  assert.equal(linkifyDesc('「青眼白龙」', names, 123), '「青眼白龙」');
});

test('按字节拆 SQL，超大单行明确报错', () => {
  const row = { id: 1, name: "O'Brien", fts_effects: '龙'.repeat(20000) };
  const sql = searchSql('', [row, { ...row, id: 2 }]);
  assert.equal(sql.match(/INSERT INTO cards_fts\(rowid/g).length, 2);
  assert.ok(sql.includes("O''Brien"));
  assert.throws(() => searchSql('', [{ ...row, fts_effects: '龙'.repeat(40000) }]), /D1/);
  assert.throws(() => searchSql('', []), /空卡库/);
});

test('连接效果怪兽保留效果标签', () => {
  assert.equal(monsterTypeLine(T.MONSTER | T.LINK | T.EFFECT, 0x1000000), '电子界族/连接/效果');
});

test('详情字段包含所属上级系列，去重并排除同系其他分支和注释', () => {
  const names = new Map([
    [0x8, '英雄'], [0x3008, '元素英雄'], [0x5008, '幻影英雄'], [0xc008, '命运英雄'],
    [0xea, '水晶机巧|非「机巧」'],
  ]);
  assert.deepEqual(cardSeries('0', names), []);
  const codes = BigInt.asIntN(64, 0xc00800ea00083008n).toString();
  assert.deepEqual(cardSeries(codes, names), ['元素英雄', '英雄', '水晶机巧', '命运英雄']);
});

test('单档静态卡图和双档 R2 路径', () => {
  const meta = { imgBase: 'https://example.org' };
  assert.equal(imageUrl(meta, 123), 'https://example.org/thumb/123.webp');
  meta.imgPattern = '{base}/{id}.webp';
  assert.equal(imageUrl(meta, 123, 'hd'), imageUrl(meta, 123));
});

test('R2 dry-run 无需凭据且不进入网络上传', { skip: !existsSync(paths.dist + '/img/hd') }, () => {
  const result = spawnSync(process.execPath, ['pipeline/upload-r2.js', '--dry-run'], {
    encoding: 'utf8', env: { ...process.env, R2_ACCOUNT_ID: '' }, timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /未连接 R2/);
});

test('两档图片包使用专用路径和内联响应，避免下载器接管', () => {
  for (const size of ['hd', 'thumb']) {
    assert.equal(imagePackPath(33945211, size), `/img/packs/${size}/5755.ygop`);
  }
  const headers = readFileSync(new URL('../web/_headers', import.meta.url), 'utf8');
  const rule = headers.split('/img/packs/*')[1]?.split(/\n\S/)[0];
  assert.match(rule, /Content-Type: application\/x-ygo-image-pack/i);
  assert.match(rule, /Content-Disposition: inline/i);
});

test('二进制卡图包按密码提取原图，缺图和坏包不显示相邻卡', async () => {
  const { packWebPs } = await import('../pipeline/pack-pages.js');
  const { extractWebP } = await import('../web/js/images.js');
  const bytes = Buffer.from('RIFF0000WEBPsample2');
  const packed = packWebPs([{ id: 7, bytes: Buffer.from('RIFF0000WEBPfirst') }, { id: 8199, bytes }]);
  const buffer = packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.length);
  assert.equal(imagePackPath(7, 'hd'), imagePackPath(8199, 'hd'));
  const image = extractWebP(buffer, 8199);
  assert.equal(image.type, 'image/webp');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
  assert.throws(() => extractWebP(buffer, 8), /缺少/);
  assert.throws(() => extractWebP(buffer.slice(0, -1), 8199), /长度/);
});
