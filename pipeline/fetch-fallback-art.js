import { appendFile, mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { paths } from './config.js';
import { readLocale } from './lib/cdb.js';

export const FALLBACK_DIR = join(paths.root, 'out/art-fallback');
export const CROPPED_BASE = 'https://images.ygoprodeck.com/images/cards_cropped';
const TIMEOUT_MS = 20000;
const DRY_RUN = process.argv.includes('--dry-run');

export function croppedUrl(id) {
  return `${CROPPED_BASE}/${id}.jpg`;
}

/** JPEG 文件头 FF D8；顺带排除错误页/极小占位图。 */
export function isJpeg(buf) {
  return buf.length > 2000 && buf[0] === 0xff && buf[1] === 0xd8;
}

export function reclaimable(fallbackFiles, hdFiles) {
  const hd = new Set(hdFiles);
  return fallbackFiles.filter((f) => hd.has(f));
}

/** 以「本地有没有卡自己的图」筛选缺图密码，不按卡片类型预判。 */
export function pickNeeded(entries, have) {
  const wanted = new Set();
  for (const [id] of entries) {
    if (have.has(`${id}.jpg`)) continue;
    wanted.add(id);
  }
  return { wanted: [...wanted] };
}

async function downloadOnce(id) {
  await delay(200);
  const res = await fetch(croppedUrl(id), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) return { ok: false, status: res.status, reason: `HTTP ${res.status}` };
  const buf = Buffer.from(await res.arrayBuffer());
  if (!isJpeg(buf)) return { ok: false, reason: `不是有效 JPEG（${buf.length} 字节）` };
  if (!DRY_RUN) {
    const file = join(FALLBACK_DIR, `${id}.jpg`);
    await writeFile(file + '.part', buf);
    await rename(file + '.part', file);
  }
  return { ok: true, size: buf.length };
}

/** 网络偶发失败重试 2 次；404 之类立即放弃。 */
async function download(id) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try { last = await downloadOnce(id); }
    catch (err) { last = { ok: false, reason: err.message }; }
    if (last.ok) return last;
    if (last.status >= 400 && last.status < 500) return last;
    if (attempt < 3) await delay(500 * attempt);
  }
  return last;
}

export async function main() {
  await mkdir(FALLBACK_DIR, { recursive: true });
  const { datas } = readLocale(paths.cdb, 'zh-CN');
  const hdArts = new Set((await readdir(paths.arts)).filter((f) => f.endsWith('.jpg')));
  const fallbackArts = new Set((await readdir(FALLBACK_DIR)).filter((f) => f.endsWith('.jpg')));

  // 1) 收敛：hd-arts 已补上的临时图，删掉
  const toReclaim = reclaimable([...fallbackArts], [...hdArts]);
  const reclaimed = toReclaim.length;
  for (const file of toReclaim) {
    if (!DRY_RUN) await unlink(join(FALLBACK_DIR, file));
    fallbackArts.delete(file);
  }
  if (reclaimed) console.log(`收敛：hd-arts 已补上 ${reclaimed} 张，删除对应临时图${DRY_RUN ? '（dry-run 未删）' : ''}`);

  // 2) 找缺图的卡
  const allArts = new Set([...hdArts, ...fallbackArts]);
  const sample = process.env.YGO_ART_FALLBACK_IDS?.split(',').map(Number);
  const entries = sample ? sample.filter(id => datas.has(id)).map(id => [id]) : datas;
  const { wanted } = pickNeeded(entries, allArts);
  console.log(`hd-arts ${hdArts.size} 张，缺图 ${wanted.length} 张（含 Token，不按类型排除）`);

  // 3) 串行拉取。备用源整体不可用时保留线上版本。
  let fetched = 0;
  const unavailable = [];
  for (const id of wanted) {
    const result = await download(id);
    if (result.ok) {
      fetched++;
      if (fetched === 1 && process.env.GITHUB_OUTPUT && !DRY_RUN) {
        await appendFile(process.env.GITHUB_OUTPUT, 'art_fetched=true\n');
      }
      console.log(`  ✓ ${id}  ${(result.size / 1024).toFixed(0)}KB`);
      continue;
    }
    if (![404, 410].includes(result.status)) {
      throw new Error(`YGOPRODeck 暂不可用，停止构建：${id} ${result.reason}`);
    }
    unavailable.push({ id, reason: result.reason });
    console.log(`  ✗ ${id}  ${result.reason}`);
  }

  const finalFiles = (await readdir(FALLBACK_DIR)).filter((f) => f.endsWith('.jpg')).sort();
  const report = {
    updatedAt: new Date().toISOString(),
    source: CROPPED_BASE,
    hdArtsCount: hdArts.size,
    fallback: finalFiles,
    reclaimed,
    unavailable,
  };
  await writeFile(join(paths.root, 'out/art-fallback-report.json'), JSON.stringify(report, null, 2) + '\n');
  if (unavailable.length && (sample || unavailable.length === datas.size)) {
    throw new Error('插画抽样失败或全库无图，请检查 out/art-fallback-report.json');
  }
  console.log(`完成：临时插画 ${finalFiles.length} 张（本轮新增 ${fetched}，收敛 ${reclaimed}，无源 ${unavailable.length}）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
