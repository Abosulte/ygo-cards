// 读取 ygopro-database 的 cards.cdb。
//
// 每个语言一个 cdb，只有两张表：datas（数值位域）与 texts（卡名、效果、str1~str16）。
// 展示基准是 zh-CN；其余语言只取卡名与效果正文用于检索。
//
// 注意：datas.setcode 是 64 位整数，超出 JS 安全范围，node:sqlite 直接读会抛
// ERR_OUT_OF_RANGE。按文本读取。

import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { T } from './decode.js';

export function readSetNames(root) {
  const dir = `${root}/locales/zh-CN`;
  const names = new Map();
  for (const [, code, name] of readFileSync(`${dir}/strings.conf`, 'utf8').matchAll(/^!setname\s+(0x[\da-f]+)\s+([^\t\r\n]+)/gmi)) {
    names.set(Number(code), name.trim());
  }
  return names;
}

function* setCodes(codes) {
  for (let bits = BigInt.asUintN(64, BigInt(codes)); bits; bits >>= 16n) {
    const code = Number(bits & 0xffffn);
    if (code) yield code;
  }
}

export function cardSeries(codes, names) {
  const result = new Set();
  for (const code of setCodes(codes)) {
    // 同一低 12 位下，高 4 位包含的子字段也成立，先列最具体的名称。
    for (let subtype = code & 0xf000; subtype >= 0; subtype -= 0x1000) {
      if ((code & subtype) !== subtype) continue;
      const name = names.get((code & 0x0fff) | subtype);
      if (name) result.add(name.split('|')[0]);
    }
  }
  return [...result];
}

export function readSeries(root) {
  const names = readSetNames(root);
  const db = new DatabaseSync(`${root}/locales/zh-CN/cards.cdb`, { readOnly: true });
  const series = new Map();
  try {
    for (const { id, codes } of db.prepare('SELECT id, CAST(setcode AS TEXT) codes FROM datas WHERE setcode != 0 ORDER BY id').iterate()) {
      for (const code of setCodes(codes)) {
        if (!series.has(code)) series.set(code, { name: names.get(code), ids: new Set() });
        series.get(code).ids.add(id);
      }
    }
  } finally {
    db.close();
  }
  return [...series.values()];
}

export const LOCALES = ['zh-CN', 'zh-SC', 'ja-JP', 'en-US', 'ko-KR', 'de-DE', 'fr-FR', 'es-ES', 'it-IT', 'pt-PT'];

/** 读一个语言的全部卡片。返回 { datas: Map, texts: Map }。 */
export function readLocale(root, locale) {
  const db = new DatabaseSync(`${root}/locales/${locale}/cards.cdb`, { readOnly: true });
  const datas = new Map();
  for (const row of db.prepare('SELECT id, alias, type, atk, def, level, race, attribute, CAST(setcode AS TEXT) AS setcode FROM datas ORDER BY id').iterate()) {
    // CDB 的未知攻守为 -2，制卡器用 -1 表示问号，-2 会画成无穷大。
    if (row.type & T.MONSTER) {
      if (row.atk === -2) row.atk = -1;
      if (!(row.type & T.LINK) && row.def === -2) row.def = -1;
    }
    datas.set(row.id, row);
  }
  const texts = getTexts(db);
  db.close();
  return { datas, texts };
}

/** 只读卡名与效果，用于不需要 datas 的语言。 */
export function readTexts(root, locale) {
  const db = new DatabaseSync(`${root}/locales/${locale}/cards.cdb`, { readOnly: true });
  const texts = getTexts(db);
  db.close();
  return texts;
}

function getTexts(db) {
  const texts = new Map();
  for (const row of db.prepare('SELECT id, name, desc FROM texts').iterate()) {
    texts.set(row.id, { name: row.name ?? '', desc: row.desc ?? '' });
  }
  return texts;
}
