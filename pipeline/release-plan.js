// CI 在抓完快照后比较内容，忽略抓取时间。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { loadSnapshot } from './lib/snapshot.js';
import { paths, site } from './config.js';

const head = dir => execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const pages = Boolean(process.env.YGO_PAGES_URL);
const packed = pages && process.env.YGO_IMAGE_PACKS !== 'false';
const prev = await loadSnapshot('out/previous.json');
if (process.argv.includes('--built')) {
  const state = await loadSnapshot('out/build-state.json');
  const { counts } = await loadSnapshot('out/dist/meta.json');
  state.cards = counts.cards;
  state.missingArt = counts.missingArt;
  if (state.arts === 'ygoprodeck' && counts.missingArt > prev.missingArt) {
    throw new Error(`备用源缺图从 ${prev.missingArt} 增至 ${counts.missingArt}，停止发布`);
  }
  state.sql = createHash('sha256').update(readFileSync('out/dist/db/import.sql')).digest('hex');
  writeFileSync('out/build-state.json', JSON.stringify(state));
  if (pages) {
    const file = 'out/site/changelog.json';
    const history = await loadSnapshot(file);
    const meta = await loadSnapshot('out/site/meta.json');
    if (!meta.bundled || Boolean(meta.imagePacks) !== packed) throw new Error('打包参数与发布模式不一致');
    writeFileSync(file, JSON.stringify({ ...history, release: state }));
  }
  process.exit(0);
}

const hash = createHash('sha256');
const { cards } = await loadSnapshot('out/raw/original-effects.json');
hash.update(JSON.stringify(cards));
const { fallback } = await loadSnapshot('out/art-fallback-report.json');
for (const file of fallback) hash.update(file).update(readFileSync(`out/art-fallback/${file}`));

if (!pages && new URL(site.imgBase).protocol !== 'https:') throw new Error('YGO_IMG_BASE 必须使用 HTTPS');
const state = {
  cdb: head(paths.cdb),
  arts: process.env.YGO_ARTS_REVISION || head(paths.arts),
  scripts: head(paths.scripts),
  renderer: head(paths.cardAssets), project: process.env.GITHUB_SHA || head(paths.root),
  images: pages ? (packed ? 'packs' : 'pages') : site.imgBase,
  target: createHash('sha256').update(readFileSync('wrangler.toml')).digest('hex'),
  snapshot: hash.digest('hex'),
};
const changed = Object.keys(state).filter(key => state[key] !== prev[key]);
const repair = !pages && Object.keys(await loadSnapshot('out/render-hashes.prev.json')).length !== prev.cards;
const manual = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.YGO_AUTOMATIC !== 'true';
const deploy = Boolean(changed.length || repair || manual);
console.log('变动项', changed, '需检查缺图', repair, '发布', deploy);
writeFileSync('out/build-state.json', JSON.stringify({ ...state, changed: changed.join(',') }));
appendFileSync(process.env.GITHUB_OUTPUT, `deploy=${deploy}\n`);
