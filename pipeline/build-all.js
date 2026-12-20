import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { bundleCards, checkLimits } from './pack-pages.js';
import { paths } from './config.js';

const SITE_DIR = join(paths.root, 'out/site');

function run(script, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(paths.root, 'pipeline', script), ...args], {
      stdio: 'inherit',
      cwd: paths.root,
    });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${script} 退出码 ${code}`))));
  });
}

/** 并行跑若干个分片，等全部结束。 */
function runShards(script, shards, flags) {
  return Promise.all(Array.from({ length: shards }, (_, i) => run(script, [...flags, '--shard', `${i}/${shards}`])));
}

async function main() {
  const t0 = Date.now();
  const skipImages = process.argv.includes('--skip-images');

  const offline = process.argv.includes('--offline');
  const remote = process.argv.includes('--remote-images');
  const bundled = !remote && !process.argv.includes('--external-images');
  const packed = process.argv.includes('--image-packs') || (bundled && !process.argv.includes('--single-images'));
  if (packed && !bundled) throw new Error('--image-packs 需要搭配 --pages-only');
  if (process.argv.includes('--pages-only') && !bundled) throw new Error('单站打包需要本地全量卡图');
  if (!offline) {
    await run('fetch-original-effects.js');
    await run('fetch-fallback-art.js');
  }
  await run('build-cards.js');

  if (!skipImages) {
    const flags = process.argv.filter(arg => ['--remote-images', '--force'].includes(arg));
    await runShards('render-cards.js', 4, flags);
    if (!remote) await cp(join(paths.dist, 'render-hashes.json'), join(paths.root, 'out/render-hashes.local.json'));
  }

  await run('build-changelog.js');
  await rm(SITE_DIR, { recursive: true, force: true });
  await mkdir(SITE_DIR, { recursive: true });
  await cp(join(paths.root, 'web'), SITE_DIR, { recursive: true });
  await cp(join(paths.root, 'LICENSE'), join(SITE_DIR, 'LICENSE.txt'));
  await cp(join(paths.root, 'THIRD_PARTY.md'), join(SITE_DIR, 'THIRD_PARTY.txt'));
  if (existsSync(join(paths.scripts, 'LICENSE'))) {
    await cp(join(paths.scripts, 'LICENSE'), join(SITE_DIR, 'ygopro-scripts-LICENSE.txt'));
  }
  await cp(join(paths.dist, 'meta.json'), join(SITE_DIR, 'meta.json'));
  await cp(join(paths.dist, 'changelog.json'), join(SITE_DIR, 'changelog.json'));
  await cp(join(paths.dist, 'random-cards.json'), join(SITE_DIR, 'random-cards.json'));

  const { searchVersion } = JSON.parse(readFileSync(join(paths.dist, 'meta.json')));
  await cp(join(paths.dist, 'search', searchVersion), join(SITE_DIR, 'search', searchVersion), { recursive: true });
  if (bundled) await bundleCards(SITE_DIR, packed);
  else await cp(join(paths.dist, 'data'), join(SITE_DIR, 'data'), { recursive: true });
  await checkLimits(SITE_DIR);
  console.log(`完成，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s → ${SITE_DIR}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
