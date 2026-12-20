// R2 存放两档卡图及增量发布状态。--dry-run 仅统计本地文件。
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { paths } from './config.js';

const {
  R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
} = process.env;
const DRY_RUN = process.argv.includes('--dry-run');
const CONCURRENCY = 16;
const HASH_KEY = '_meta/render-hashes.json';
const HASH_LOCAL = join(paths.dist, 'render-hashes.json');
const HASH_PREV = join(paths.root, 'out/render-hashes.prev.json');
const STATE_KEY = '_meta/upstream-state.json';
const CHANGELOG_KEY = '_meta/changelog.json';
const CHANGELOG_LOCAL = join(paths.root, 'out/changelog.next.json');
const CHANGELOG_PREV = join(paths.root, 'out/changelog.prev.json');

const mode = process.argv[2];
const IMG_DIR = join(paths.dist, 'img');

async function localKeys() {
  const keys = [];
  for (const size of ['hd', 'thumb']) {
    const files = await readdir(join(IMG_DIR, size));
    for (const file of files) if (/^\d+\.webp$/.test(file)) keys.push(`${size}/${file}`);
  }
  return keys;
}

if (DRY_RUN) {
  console.log(`本地卡图 ${(await localKeys()).length} 个，未连接 R2`);
  process.exit(0);
}
if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) {
  throw new Error('缺少 R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET');
}

const { S3Client, PutObjectCommand, ListObjectsV2Command, GetObjectCommand } = await import('@aws-sdk/client-s3');

const client = new S3Client({
  region: 'auto',
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
});

await mkdir(join(paths.root, 'out'), { recursive: true });

async function getJson(key, fallback) {
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    return JSON.parse(await res.Body.transformToString());
  } catch (err) {
    if (err.name === 'NoSuchKey') return fallback;
    throw err;
  }
}

async function putJson(key, file) {
  const body = await readFile(file);
  JSON.parse(body.toString());
  await client.send(new PutObjectCommand({
    Bucket: R2_BUCKET, Key: key, Body: body,
    ContentType: 'application/json', CacheControl: 'no-store',
  }));
}

async function listRemote() {
  const remote = new Map();
  for (const prefix of ['hd/', 'thumb/']) {
    let token;
    do {
      const res = await client.send(new ListObjectsV2Command({
        Bucket: R2_BUCKET, Prefix: prefix, ContinuationToken: token,
      }));
      for (const obj of res.Contents ?? []) remote.set(obj.Key, obj.ETag?.replaceAll('"', ''));
      token = res.NextContinuationToken;
    } while (token);
  }
  return remote;
}

async function getHashes() {
  const hashes = await getJson(HASH_KEY, {});
  if (Object.keys(hashes).length) {
    const remote = await listRemote();
    for (const id of Object.keys(hashes)) {
      if (!remote.has(`hd/${id}.webp`) || !remote.has(`thumb/${id}.webp`)) delete hashes[id];
    }
  }
  await writeFile(HASH_PREV, JSON.stringify(hashes));
}

async function upload() {
  const keys = await localKeys();
  if (!keys.length) return;
  const remote = await listRemote();
  let uploaded = 0;
  async function worker() {
    while (keys.length) {
      const key = keys.pop();
      const body = await readFile(join(IMG_DIR, key));
      // 单次 PUT 的 ETag 可用于比较内容，文件大小相同也可能换过图。
      if (remote.get(key) === createHash('md5').update(body).digest('hex')) continue;
      await client.send(new PutObjectCommand({
        Bucket: R2_BUCKET, Key: key, Body: body,
        ContentType: 'image/webp', CacheControl: 'public, max-age=3600',
      }));
      if (++uploaded % 500 === 0) console.log(`已传 ${uploaded} 个`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(`已上传 ${uploaded} 个文件`);
}

switch (mode) {
  case undefined: await upload(); break;
  case '--get-hashes': await getHashes(); break;
  case '--put-hashes': await putJson(HASH_KEY, HASH_LOCAL); break;
  case '--get-state': process.stdout.write(JSON.stringify(await getJson(STATE_KEY, {}))); break;
  case '--put-state': await putJson(STATE_KEY, process.argv[3]); break;
  case '--get-changelog': {
    const entries = await getJson(CHANGELOG_KEY, []);
    if (!Array.isArray(entries)) throw new Error('R2 更新历史格式不正确');
    await writeFile(CHANGELOG_PREV, JSON.stringify(entries));
    break;
  }
  case '--put-changelog': await putJson(CHANGELOG_KEY, CHANGELOG_LOCAL); break;
  default: throw new Error(`未知参数 ${mode}`);
}
