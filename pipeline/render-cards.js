import { mkdir, writeFile, readdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSnapshot } from './lib/snapshot.js';
import { paths } from './config.js';
import { FALLBACK_DIR } from './fetch-fallback-art.js';
import { readLocale } from './lib/cdb.js';
import { fitCardEffects } from './lib/fit-effect.js';
import { T, attributeText, monsterTypeLine, parseDesc, linkArrows, spellTrapIcon } from './lib/decode.js';

const RESOURCE_PATH = paths.cardAssets;

// 卡面原始画布 1394×2031，HD 输出 600 宽
const HD_WIDTH = 600;
const HD_SCALE = HD_WIDTH / 1394;
const THUMB_WIDTH = 280;

const ATTR_KEY = { 地: 'earth', 水: 'water', 炎: 'fire', 风: 'wind', 光: 'light', 暗: 'dark', 神: 'divine' };
const ICON_KEY = { 仪式: 'ritual', 速攻: 'quick-play', 永续: 'continuous', 装备: 'equip', 场地: 'field', 反击: 'counter' };

const has = (type, bit) => (type & bit) !== 0;

function monsterFrame(type) {
  if (has(type, T.TOKEN)) return 'token';
  if (has(type, T.LINK)) return 'link';
  if (has(type, T.XYZ)) return 'xyz';
  if (has(type, T.SYNCHRO)) return 'synchro';
  if (has(type, T.FUSION)) return 'fusion';
  if (has(type, T.RITUAL)) return 'ritual';
  if (has(type, T.NORMAL)) return 'normal';
  return 'effect';
}

function pendulumFrame(type) {
  const base = monsterFrame(type);
  if (base === 'xyz') return 'xyz-pendulum';
  if (base === 'token' || base === 'link') return 'effect-pendulum'; // 数据里不存在，兜底
  return `${base}-pendulum`;
}

/** cdb 一行 → yugioh-card 的 data。 */
function toCardData(id, data, text, artwork) {
  const type = data.type;
  const isMonster = has(type, T.MONSTER);
  const isPendulum = isMonster && has(type, T.PENDULUM);
  const { pendulumScale, pendulumEffect, cardText } = parseDesc(text.desc, type);

  const base = {
    language: 'sc',
    name: text.name,
    nameTextAlign: 'left',
    artwork,
    cardText,
    // 官方卡效果文本来就是左对齐；justify 会在长文压缩时把末行拉开
    cardTextAlign: 'left',
    password: String(id),
    cardNumber: '',
    roundCorners: true,
    renderScale: HD_SCALE,
    showBattleStats: isMonster,
  };

  if (!isMonster) {
    return {
      ...base,
      cardLayout: has(type, T.SPELL) ? 'spell' : 'trap',
      spellTrapIcon: ICON_KEY[spellTrapIcon(type)] ?? '',
      attribute: '',
    };
  }

  const level = data.level & 0xff;
  const common = {
    ...base,
    attribute: ATTR_KEY[attributeText(data.attribute)] ?? '',
    monsterTypeLine: monsterTypeLine(type, data.race),
    atk: data.atk,
    def: has(type, T.LINK) ? 0 : data.def,
    linkArrows: has(type, T.LINK) ? linkArrows(data.def) : [],
  };

  if (isPendulum) {
    return {
      ...common,
      cardLayout: 'pendulum',
      pendulumFrame: pendulumFrame(type),
      pendulumScale,
      pendulumEffect,
      level: has(type, T.XYZ) ? 0 : level,
      rank: has(type, T.XYZ) ? level : 0,
    };
  }

  return {
    ...common,
    cardLayout: 'monster',
    monsterFrame: monsterFrame(type),
    level: has(type, T.XYZ) || has(type, T.LINK) ? 0 : level,
    rank: has(type, T.XYZ) ? level : 0,
  };
}

function parseArgs(argv) {
  const args = { force: false, ids: null, limit: Infinity, shard: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') args.force = true;
    else if (a === '--remote-images') args.remote = true;
    else if (a === '--ids') args.ids = new Set(argv[++i].split(',').map(Number));
    else if (a === '--limit') args.limit = Number(argv[++i]);
    else if (a === '--shard') {
      const [index, total] = argv[++i].split('/').map(Number);
      if (!Number.isInteger(total) || !Number.isInteger(index) || index < 0 || index >= total) throw new Error('分片编号无效');
      args.shard = { index, total };
    }
  }
  return args;
}

async function exists(file) {
  try { await access(file); return true; } catch { return false; }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const hdDir = join(paths.dist, 'img/hd');
  const thumbDir = join(paths.dist, 'img/thumb');
  await mkdir(hdDir, { recursive: true });
  await mkdir(thumbDir, { recursive: true });

  const [{ YugiohCard }, skia, { default: sharp }] = await Promise.all([
    import('yugioh-card'),
    import('skia-canvas'),
    import('sharp'),
  ]);

  const { datas, texts } = readLocale(paths.cdb, 'zh-CN');
  // 插画来源：hd-arts 优先，临时补充目录兜底。
  // fetch-fallback-art.js 会在 hd-arts 补图后删掉临时文件，所以这里只需按存在性取。
  const artFiles = new Set(await readdir(paths.arts));
  const fallbackFiles = new Set(await readdir(FALLBACK_DIR).catch(() => []));
  const artPath = (file) => (artFiles.has(file)
    ? join(paths.arts, file)
    : fallbackFiles.has(file) ? join(FALLBACK_DIR, file) : '');

  let ids = [...datas.keys()];
  if (args.ids) ids = ids.filter((id) => args.ids.has(id));
  if (args.shard) ids = ids.filter((_, i) => i % args.shard.total === args.shard.index);
  ids = ids.slice(0, args.limit);

  if (!args.force) {
    // 只有全新 CI 工作区可以用已核对过的远端文件代替本地文件。
    const prev = await loadSnapshot(join(paths.root, args.remote ? 'out/render-hashes.prev.json' : 'out/render-hashes.local.json')) ?? {};
    const current = await loadSnapshot(join(paths.dist, 'render-hashes.json'));
    if (!current) throw new Error('请先运行 node pipeline/build-cards.js');
    const keep = [];
    for (const id of ids) {
      const changed = !current[id] || current[id] !== prev[id];
      if (changed || (!args.remote && (
        !await exists(join(hdDir, `${id}.webp`)) || !await exists(join(thumbDir, `${id}.webp`))
      ))) keep.push(id);
    }
    console.log(`需要渲染 ${keep.length} / ${ids.length} 张`);
    ids = keep;
  } else {
    console.log(`强制重渲 ${ids.length} 张`);
  }
  if (!ids.length) return;

  const t0 = Date.now();
  let done = 0;
  let failed = 0;
  const failures = [];

  for (const id of ids) {
    const data = datas.get(id);
    const text = texts.get(id) ?? { name: '', desc: '' };
    const artwork = artPath(`${id}.jpg`);

    let card = null;
    try {
      card = new YugiohCard({
        skia,
        resourcePath: RESOURCE_PATH,
        data: toCardData(id, data, text, artwork),
      });
      await card.ready;
      fitCardEffects(card);
      const result = await card.leafer.export('png', { screenshot: true, blob: true });
      const png = result.data; // skia-canvas 下已是 Buffer

      await sharp(png).webp({ quality: 86, effort: 5 }).toFile(join(hdDir, `${id}.webp`));
      await sharp(png).resize(THUMB_WIDTH).webp({ quality: 80, effort: 5 }).toFile(join(thumbDir, `${id}.webp`));
    } catch (err) {
      failed++;
      failures.push(`${id}: ${err.message}`);
    } finally {
      card?.leafer?.destroy(true);
    }

    if (++done % 200 === 0) {
      const rate = done / ((Date.now() - t0) / 1000);
      console.log(`  ${done}/${ids.length}  ${rate.toFixed(1)} 张/秒  失败 ${failed}`);
    }
  }

  const secs = (Date.now() - t0) / 1000;
  console.log(`完成：${done - failed} 张成功，${failed} 张失败，用时 ${secs.toFixed(1)}s（${((done - failed) / secs).toFixed(1)} 张/秒）`);
  if (failures.length) {
    console.log('失败样例：');
    for (const f of failures.slice(0, 10)) console.log('  ' + f);
    await writeFile(join(paths.root, `out/render-failures-${args.shard?.index ?? 'all'}.txt`), failures.join('\n'));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
