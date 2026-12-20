import { test } from 'node:test';
import assert from 'node:assert/strict';
import { officialLinks, wikiLink, mdmLink, yugipediaLinks } from '../web/js/links.js';

test('官方 DB 四语言外链', () => {
  const links = officialLinks(4007);
  assert.equal(links.length, 5);
  assert.ok(links[0].url.includes('cid=4007'));
  assert.ok(links[0].url.includes('request_locale=ja'));
  assert.ok(links[2].url.includes('request_locale=cn'));
  assert.match(links[4].url, /faq_search.*cid=4007/);
  assert.equal(officialLinks(0).length, 0);
});

test('Wiki / MDM 按名字拼链接', () => {
  assert.match(wikiLink('青眼の白龍').url, /yugioh-wiki\.net/);
  assert.match(wikiLink('青眼の白龍').url, /word=/);
  assert.match(mdmLink('Blue-Eyes White Dragon').url, /masterduelmeta\.com\/cards\//);
  assert.equal(wikiLink(''), null);
  assert.equal(mdmLink(''), null);
});

test('Yugipedia 下拉条目足够多且都带名字', () => {
  const links = yugipediaLinks('Blue-Eyes White Dragon', '青眼の白龍');
  assert.ok(links.length >= 10, `只有 ${links.length} 项`);
  for (const l of links) assert.ok(l.url && l.label);
  assert.ok(links.some((l) => l.url.includes('/Rulings')));
});
