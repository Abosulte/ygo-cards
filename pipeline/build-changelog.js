import { writeFile, mkdir } from 'node:fs/promises';
import { loadSnapshot } from './lib/snapshot.js';
import { join } from 'node:path';
import { paths } from './config.js';

const DIST = paths.dist;
const PREV = join(paths.root, 'out/changelog.prev.json');
const NEXT = join(paths.root, 'out/changelog.next.json');
const OUT = join(DIST, 'changelog.json');

function shortSha(sha) {
  return typeof sha === 'string' && /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7) : '';
}

async function main() {
  const meta = await loadSnapshot(join(DIST, 'meta.json'));
  const state = await loadSnapshot(join(paths.root, 'out/build-state.json')) ?? {};
  const prev = await loadSnapshot(PREV) ?? [];
  const list = Array.isArray(prev) ? prev : [];

  const builtAt = meta.builtAt ?? new Date().toISOString();
  const counts = meta.counts ?? {};
  const changes = [];
  if (state.changed && state.changed !== 'none') {
    const label = { cdb: '卡库', arts: '卡图', scripts: '脚本', renderer: '渲染器', project: '站点', images: '卡图模式', target: '部署配置', snapshot: '原效果或补图' };
    changes.push(`上游更新：${state.changed.split(',').map((k) => label[k] ?? k).join(' / ')}`);
  }
  if (counts.cards) changes.push(`卡库共 ${counts.cards.toLocaleString('zh-CN')} 张卡片`);
  if (counts.missingArt) changes.push(`缺原插画 ${counts.missingArt} 张（卡面插画留空）`);

  const entry = {
    date: builtAt,
    version: state.version ?? (builtAt ? new Date(builtAt).toISOString().slice(0, 16).replace(/[-:T]/g, '') : ''),
    title: state.title ?? '卡库数据更新',
    changes,
    sources: {
      cdb: shortSha(state.cdb),
      arts: shortSha(state.arts),
      scripts: shortSha(state.scripts),
    },
    counts: { cards: counts.cards ?? null },
  };

  // 同一版本 + 日期已存在则替换，否则追加到最前
  const idx = list.findIndex((e) => e.date === entry.date && e.version === entry.version);
  if (idx >= 0) list[idx] = entry; else list.unshift(entry);

  // 最多留 50 条，避免文件无限增长
  const trimmed = list.slice(0, 50);

  await mkdir(DIST, { recursive: true });
  await writeFile(OUT, JSON.stringify({
    site: '连锁兔',
    updatedAt: builtAt,
    entries: trimmed,
  }, null, 2));
  await writeFile(NEXT, JSON.stringify(trimmed, null, 2));

  console.log(`[changelog] 共 ${trimmed.length} 条，最新 ${entry.date} → ${OUT}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
