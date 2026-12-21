import { mkdir, writeFile, readFile, readdir, unlink } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { imageUrl } from '../web/js/images.js';
import { paths, site, SCRIPT_REPO } from './config.js';
import { FALLBACK_DIR } from './fetch-fallback-art.js';
import { readLocale, readTexts, readSetNames, cardSeries, LOCALES } from './lib/cdb.js';
import { buildNameIndex, linkifyDesc } from './lib/names.js';
import { loadSnapshot } from './lib/snapshot.js';
import { buildStaticSearch } from './lib/static-search.js';
import { searchSql } from './lib/search-sql.js';
import { normText, cleanKey } from '../shared/normalize.js';
import {
  T, monsterTypeLine, spellTrapIcon, raceText, attributeText,
  linkArrows, parseDesc, statText,
} from './lib/decode.js';

const LANG_KEY = {
  'zh-CN': 'cn', 'zh-SC': 'sc', 'ja-JP': 'ja', 'en-US': 'en', 'ko-KR': 'ko',
  'de-DE': 'de', 'fr-FR': 'fr', 'es-ES': 'es', 'it-IT': 'it', 'pt-PT': 'pt',
};

const log = (...args) => console.log(...args);

/** 大量小文件写入，控制并发避免句柄耗尽。 */
async function writeMany(entries, limit = 200) {
  let cursor = 0;
  const workers = Array.from({ length: limit }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= entries.length) return;
      const { file, data } = entries[i];
      await writeFile(file, typeof data === 'string' ? data : JSON.stringify(data));
    }
  });
  await Promise.all(workers);
}

async function main() {
  const t0 = Date.now();
  const { raw, dist } = paths;
  await mkdir(join(dist, 'data/cards'), { recursive: true });
  await mkdir(join(dist, 'db'), { recursive: true });

  log('读取卡库…');
  const base = readLocale(paths.cdb, 'zh-CN');
  const setNames = readSetNames(paths.cdb);
  const other = {};
  for (const locale of LOCALES) {
    if (locale === 'zh-CN') continue;
    other[locale] = readTexts(paths.cdb, locale);
  }
  log(`  zh-CN ${base.datas.size} 张；其余 ${Object.keys(other).length} 个语言`);

  const cids = await loadSnapshot(`${paths.manual}/cids.json`);
  const revisions = await loadSnapshot(`${paths.manual}/revisions.seed.json`);
  const originals = await loadSnapshot(`${raw}/original-effects.json`);
  if (!originals?.cards) throw new Error('缺少原效果快照，请先运行 node pipeline/fetch-original-effects.js');
  log(`  本地资料：cid 索引 ${Object.keys(cids).length}、源数 ${revisions?.cards.length ?? 0} 条 + 规则读替 ${revisions?.rules.length ?? 0} 条`);

  // 异画必须与本体同名且完整类型位一致，避免合并同名的通常和仪式怪兽。
  const altIds = new Set();
  for (const [id, data] of base.datas) {
    const name = base.texts.get(id)?.name;
    if (data.alias && name && name === base.texts.get(data.alias)?.name &&
        data.type === base.datas.get(data.alias)?.type) altIds.add(id);
  }

  const errataByCid = new Map();
  for (const item of revisions?.cards ?? []) {
    if (!item.cid) continue;
    if (!errataByCid.has(item.cid)) errataByCid.set(item.cid, []);
    errataByCid.get(item.cid).push(item);
  }
  const ruleByCid = new Map();
  for (const rule of revisions?.rules ?? []) {
    for (const cid of rule.cids) {
      if (!ruleByCid.has(cid)) ruleByCid.set(cid, []);
      ruleByCid.get(cid).push(rule);
    }
  }

  const aliases = await loadSnapshot(`${paths.manual}/aliases.json`) ?? {};
  const nameEntries = [];
  for (const [id, text] of base.texts) {
    nameEntries.push({
      id: altIds.has(id) ? base.datas.get(id).alias : id,
      names: [text.name, other['zh-SC'].get(id)?.name, other['ja-JP'].get(id)?.name, other['en-US'].get(id)?.name],
    });
  }
  for (const [id, list] of Object.entries(aliases)) nameEntries.push({ id: Number(id), names: list });
  const nameIndex = buildNameIndex(nameEntries);

  const altCount = new Map();
  for (const id of altIds) {
    const alias = base.datas.get(id).alias;
    altCount.set(alias, (altCount.get(alias) ?? 0) + 1);
  }

  log('生成卡片数据…');
  const artFiles = new Set(await readdir(paths.arts));
  const fallbackFiles = new Set(await readdir(FALLBACK_DIR).catch(() => []));
  const renderer = createHash('sha256')
    .update(process.env.YGO_RENDER_VERSION || execFileSync('git', ['-C', paths.cardAssets, 'rev-parse', 'HEAD']).toString().trim())
    .update(readFileSync(new URL('render-cards.js', import.meta.url)))
    .update(readFileSync(new URL('lib/fit-effect.js', import.meta.url)))
    .update(readFileSync(new URL('lib/decode.js', import.meta.url)))
    .digest('hex');
  const cardFiles = [];
  const artManifest = {};
  const renderHashes = {};
  const cardHash = createHash('sha256');
  const rows = [];
  const missingArt = [];

  for (const [id, data] of base.datas) {
    const text = base.texts.get(id) ?? { name: '', desc: '' };
    const isAlt = altIds.has(id);
    const mainId = isAlt ? data.alias : id;
    const cid = cids[mainId] ?? 0;
    const type = data.type;
    const isMonster = (type & T.MONSTER) !== 0;
    const isPendulum = (type & T.PENDULUM) !== 0;
    const { pendulumScale, pendulumEffect, cardText } = parseDesc(text.desc, type);

    const file = `${id}.jpg`;
    const artDir = artFiles.has(file) ? paths.arts : fallbackFiles.has(file) ? FALLBACK_DIR : null;
    if (artDir) artManifest[id] = file;
    else missingArt.push(id);

    const names = {};
    const allNames = [text.name];
    for (const [locale, key] of Object.entries(LANG_KEY)) {
      if (locale === 'zh-CN') continue;
      const n = other[locale]?.get(mainId)?.name ?? other[locale]?.get(id)?.name;
      if (n) { names[key] = n; allNames.push(n); }
    }
    for (const n of aliases[id] ?? []) allNames.push(n);

    const errata = (errataByCid.get(cid) ?? []).map((e) => ({
      date: e.date, note: e.note, oldText: e.oldText, newText: e.newText,
    }));
    const originalEffect = errata.length && (originals.cards[id] ?? originals.cards[mainId]);
    const rules = (ruleByCid.get(cid) ?? []).map((r) => ({ date: r.date, title: r.title, note: r.note }));

    let scriptId = mainId;
    let scriptFile = join(paths.scripts, `c${scriptId}.lua`);
    if (!existsSync(scriptFile) && isAlt) {
      scriptId = id;
      scriptFile = join(paths.scripts, `c${scriptId}.lua`);
    }
    const script = existsSync(scriptFile) ? await readFile(scriptFile, 'utf8') : null;

    // 同尺寸替换插画也必须重渲。
    const hash = createHash('sha256').update(JSON.stringify([
      renderer, id, text.name, text.desc.replace(/\r\n?/g, '\n'), type, data.race,
      data.attribute, data.level, data.atk, data.def,
    ]));
    if (artDir) hash.update(readFileSync(join(artDir, file)));
    renderHashes[id] = hash.digest('hex');

    const card = {
      id,
      cid,
      alias: data.alias,
      isAlt,
      name: text.name,
      names,
      layout: isPendulum ? 'pendulum' : (type & T.SPELL) ? 'spell' : (type & T.TRAP) ? 'trap' : 'monster',
      type,
      typeText: isMonster ? monsterTypeLine(type, data.race) : '',
      attribute: isMonster ? attributeText(data.attribute) : '',
      race: isMonster ? raceText(data.race) : '',
      level: isMonster && !(type & (T.XYZ | T.LINK)) ? data.level & 0xff : 0,
      rank: type & T.XYZ ? data.level & 0xff : 0,
      linkRating: type & T.LINK ? data.level & 0xff : 0,
      atk: isMonster ? statText(data.atk) : null,
      def: isMonster && !(type & T.LINK) ? statText(data.def) : null,
      linkArrows: type & T.LINK ? linkArrows(data.def) : [],
      spellTrapIcon: isMonster ? '' : spellTrapIcon(type),
      series: cardSeries(data.setcode, setNames),
      pendulumScale,
      pendulumEffect,
      ...(isPendulum && { pendulumHtml: linkifyDesc(pendulumEffect, nameIndex, mainId) }),
      cardText,
      ...(originalEffect && { originalEffect }),
      desc: text.desc.replace(/\r\n?/g, '\n'),
      descHtml: linkifyDesc(cardText, nameIndex, mainId),
      img: { hd: imageUrl(site, id, 'hd'), thumb: imageUrl(site, id), hasArt: Boolean(artDir) },
      errata,
      rules,
      script: script ? { code: script, url: `${SCRIPT_REPO}/blob/master/c${scriptId}.lua` } : null,
    };
    cardFiles.push({ file: join(dist, 'data/cards', `${id}.json`), data: card });

    const effectText = [text.desc, ...Object.values(other).map((m) => m.get(mainId)?.desc ?? '')].join('\n');
    cardHash.update(JSON.stringify([data, text.name, names, effectText.replace(/\r\n?/g, '\n')]));
    const codes = [String(id).padStart(8, '0'), String(id), cid ? String(cid) : ''].filter(Boolean).join(' ');
    rows.push({
      id, cid, alias: data.alias, is_alt: isAlt ? 1 : 0, alt_count: altCount.get(id) ?? 0, name: text.name,
      name_sc: names.sc ?? '', name_ja: names.ja ?? '', name_en: names.en ?? '', name_ko: names.ko ?? '',
      names_all: allNames.filter(Boolean).join('\n'),
      type_text: card.typeText || (isMonster ? '' : (type & T.SPELL ? '魔法' : '陷阱')),
      type_bits: type,
      atk: isMonster ? data.atk : -1,
      def: isMonster ? data.def : -1,
      level: isMonster ? data.level & 0xff : 0,
      name_key: cleanKey(text.name),
      errata_count: errata.length + rules.length,
      has_script: script ? 1 : 0,
      fts_names: normText(allNames.filter(Boolean).join('\n')),
      fts_effects: normText(effectText),
      fts_codes: normText(codes),
    });
  }
  log(`  ${cardFiles.length} 张卡；缺插画 ${missingArt.length} 张；脚本 ${rows.filter((r) => r.has_script).length} 张`);

  await writeMany(cardFiles);

  const expected = new Set(cardFiles.map(({ data }) => `${data.id}.json`));
  let stale = 0;
  for (const name of await readdir(join(dist, 'data/cards'))) {
    if (expected.has(name)) continue;
    if (/^\d+\.json$/.test(name)) {
      await unlink(join(dist, 'data/cards', name));
      stale++;
    }
  }
  if (stale) log(`  清理过期卡片 JSON ${stale} 个`);

  log('生成 D1 导入脚本…');
  const schema = await readFile(join(paths.root, 'functions/schema.sql'), 'utf8');

  // 本地直接执行待发布的 SQL，避免两套写库逻辑不一致。
  for (const row of rows) row.row_hash = createHash('sha256').update(JSON.stringify(row)).digest('hex');
  const sql = searchSql(schema, rows);
  const digest = createHash('sha256').update(sql).digest('hex');
  await writeFile(join(dist, 'db/rows.json'), JSON.stringify(rows));
  let searchVersion;
  const db = new DatabaseSync(join(dist, 'db/cards.sqlite'));
  try {
    db.exec('BEGIN');
    db.exec(sql);
    db.exec('COMMIT');
    const links = new Set();
    for (const { data } of cardFiles) {
      const html = [data.pendulumHtml, data.descHtml].join(' ');
      for (const [, value] of html.matchAll(/href="\/\?q=([^"]+)"/g)) links.add(decodeURIComponent(value));
    }
    searchVersion = await buildStaticSearch(db, dist, digest, [...links].sort());
    const changes = db.prepare('SELECT total_changes() AS n').get().n;
    log(`本地 SQLite 变更 ${changes} 次，线上用量以 D1 rows_written 为准`);
  } finally {
    db.close();
  }
  await writeFile(join(dist, 'db/schema.sql'), schema);
  await writeFile(join(dist, 'db/import.sql'), sql);

  await writeFile(join(paths.root, 'out/art-manifest.json'), JSON.stringify({ arts: paths.arts, cards: artManifest, missing: missingArt }));
  await writeFile(join(dist, 'render-hashes.json'), JSON.stringify(renderHashes));
  const meta = {
    cardHash: cardHash.digest('hex'),
    searchVersion, builtAt: new Date().toISOString(),
    apiBase: site.apiBase, dataBase: site.dataBase, imgBase: site.imgBase, imgPattern: site.imgPattern,
    counts: {
      cards: cardFiles.length,
      withCid: Object.keys(cids).length,
      errata: revisions?.cards.length ?? 0,
      scripts: rows.filter((r) => r.has_script).length,
      missingArt: missingArt.length,
    },
  };
  await writeFile(join(dist, 'meta.json'), JSON.stringify(meta, null, 2));

  const randomPool = cardFiles
    .filter(({ data }) => !altIds.has(data.id) && data.img?.hasArt)
    .map(({ data }) => ({ id: data.id, name: data.name }));
  await writeFile(join(dist, 'random-cards.json'), JSON.stringify(randomPool));
  log(`随机卡池 ${randomPool.length} 张`);

  log(`完成，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  log(JSON.stringify(meta.counts));
}

main().catch((err) => { console.error(err); process.exit(1); });
