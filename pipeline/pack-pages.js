import { copyFile, mkdir, readFile, stat, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { BUCKETS, bucketPath, imagePackDir, imagePackPath, thumbnailIndex, thumbnailPath } from '../web/js/images.js';
import { readSeries } from './lib/cdb.js';
import { planThumbnails } from './lib/thumbnail-packs.js';
import { paths } from './config.js';

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

export function packWebPs(records) {
  const parts = [];
  for (const { id, bytes } of records) {
    if (!bytes.length) throw new Error(`空卡图 ${id}`);
    const header = Buffer.alloc(8);
    header.writeUInt32LE(id, 0);
    header.writeUInt32LE(bytes.length, 4);
    parts.push(header, bytes);
  }
  return Buffer.concat(parts);
}

async function writeHDPacks(site, ids) {
  const packs = new Map();
  for (const id of ids) {
    const path = imagePackPath(id, 'hd');
    if (!packs.has(path)) packs.set(path, []);
    packs.get(path).push(id);
  }
  await Promise.all([...packs].map(async ([path, group]) => {
    const items = await Promise.all(group.map(async id => ({
      id, bytes: await readFile(join(paths.dist, 'img/hd', `${id}.webp`)),
    })));
    await writeFile(join(site, path), packWebPs(items));
  }));
}

export function splitThumbnails(records) {
  const packs = [];
  let size = 0;
  for (const record of records) {
    const length = 8 + record.bytes.length;
    if (!packs.length || packs.at(-1).length === 4 || size + length > 128 * 1024) {
      packs.push([]);
      size = 0;
    }
    packs.at(-1).push(record);
    size += length;
  }
  return packs;
}

async function writeThumbnails(site, meta) {
  const dir = `/search/${meta.searchVersion}`;
  const groups = planThumbnails(join(site, dir), readSeries(paths.cdb));
  const multi = [];
  async function readGroup(group) {
    const records = await Promise.all(group.map(async id => ({
      id, bytes: await readFile(join(paths.dist, 'img/thumb', `${id}.webp`)),
    })));
    return splitThumbnails(records);
  }
  for (let i = 0; i < groups.length; i += 32) {
    const batch = await Promise.all(groups.slice(i, i + 32).map(readGroup));
    const packs = batch.flat();
    for (const pack of packs) if (pack.length > 1) multi.push(pack.map(r => r.id));
    await Promise.all(packs.map(pack =>
      writeFile(join(site, thumbnailPath(pack[0].id)), packWebPs(pack))));
  }
  const json = JSON.stringify(multi);
  const hash = createHash('sha256').update(json).digest('hex').slice(0, 20);
  meta.thumbIndex = `${dir}/thumbs-${hash}.json`;
  await writeFile(join(site, meta.thumbIndex), json);
  return thumbnailIndex(multi);
}

export async function bundleCards(site, packed = false) {
  const cards = join(paths.dist, 'data/cards');
  const meta = await readJson(join(site, 'meta.json'));
  const buckets = Array.from({ length: BUCKETS }, () => []);
  for (const file of await readdir(cards)) {
    if (/^\d+\.json$/.test(file)) buckets[parseInt(file, 10) % BUCKETS].push(file);
  }
  const imageDir = join(site, packed ? imagePackDir('hd') : 'img/hd');
  await mkdir(imageDir, { recursive: true });
  if (packed) await mkdir(join(site, imagePackDir('thumb')), { recursive: true });
  const thumbs = packed && await writeThumbnails(site, meta);
  await mkdir(join(site, 'data/buckets'), { recursive: true });
  let count = 0;
  for (const files of buckets) {
    if (!files.length) continue;
    const group = {};
    await Promise.all(files.map(async file => {
      const card = await readJson(join(cards, file));
      if (packed) {
        card.img = { hasArt: card.img.hasArt, packs: {
          hd: imagePackPath(card.id, 'hd'), thumb: imagePackPath(card.id, 'thumb', thumbs),
        } };
      } else {
        const image = `${card.id}.webp`;
        await copyFile(join(paths.dist, 'img/hd', image), join(imageDir, image));
        card.img.hd = card.img.thumb = `/img/hd/${image}`;
      }
      group[card.id] = card;
      count++;
    }));
    if (packed) await writeHDPacks(site, Object.keys(group).map(Number));
    await writeFile(join(site, bucketPath(parseInt(files[0], 10))), JSON.stringify(group));
  }
  if (count !== meta.counts.cards) throw new Error('详情文件数与卡库不一致');
  Object.assign(meta, { bundled: true, imgBase: '/img', imgPattern: '{base}/hd/{id}.webp' });
  if (packed) {
    meta.imagePacks = true;
    delete meta.imgPattern;
  }
  await writeFile(join(site, 'meta.json'), JSON.stringify(meta, null, 2));
}

export async function checkLimits(site) {
  const entries = await readdir(site, { recursive: true, withFileTypes: true });
  const files = entries.filter(entry => entry.isFile());
  if (files.length > 20_000) throw new Error(`站点 ${files.length} 个文件，超过 Pages 免费版限制`);
  for (let i = 0; i < files.length; i += 100) {
    await Promise.all(files.slice(i, i + 100).map(async entry => {
      const path = join(entry.parentPath, entry.name);
      const { size } = await stat(path);
      if (size === 0 || size > 25 * 1024 ** 2) throw new Error(`文件为空或超过 25 MiB: ${path}`);
    }));
  }
  console.log(`Pages 文件数 ${files.length} / 20000`);
}
