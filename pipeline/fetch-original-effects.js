import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { paths } from './config.js';
import { saveSnapshot } from './lib/snapshot.js';

const source = 'https://raw.githubusercontent.com/MasterYuten/ygo_TTT-MIX/main/TTT-MIX/5_Neweffect_TTT.cdb';

export function originalEffect(desc) {
  const text = desc.replace(/\r\n?/g, '\n').trim();
  // 上游 5 号库同时存在「原效果/新效果」和「原文本/新文本」两种标题写法。
  const start = /^原(?:效果|文本)[ \t]*(?:[（(][^）)\n]*[）)])?[ \t]*[：:]/.exec(text);
  const end = text.search(/^[ \t]*新(?:效果|文本)[ \t]*[：:]/m);
  if (!start || end < 0) return '';
  return text.slice(start[0].length, end).trim();
}

export function readOriginalEffects(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  const cards = {};
  try {
    db.exec('PRAGMA trusted_schema=OFF');
    for (const { id, desc } of db.prepare('SELECT id, desc FROM texts').iterate()) {
      const effect = originalEffect(desc ?? '');
      if (!Number.isSafeInteger(id) || id <= 0 || !effect) throw new Error('原效果记录格式异常，卡片密码 ' + id);
      cards[id] = effect;
    }
    if (!Object.keys(cards).length) throw new Error('原效果卡库为空');
    return cards;
  } finally {
    db.close();
  }
}

async function download() {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(source, { signal: AbortSignal.timeout(30000), redirect: 'error' });
      if (!res.ok) throw new Error('TTT-MIX HTTP ' + res.status);
      return new Uint8Array(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 2) throw err;
      await sleep(1000 * (attempt + 1));
    }
  }
}

async function main() {
  await mkdir(paths.raw, { recursive: true });
  const file = join(paths.raw, 'ttt-' + process.pid + '.cdb');
  await writeFile(file, await download());
  try {
    const cards = readOriginalEffects(file);
    await saveSnapshot(join(paths.raw, 'original-effects.json'), { fetchedAt: new Date().toISOString(), cards });
    console.log('TTT-MIX 原效果记录', Object.keys(cards).length);
  } finally {
    await unlink(file);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => { console.error(err); process.exitCode = 1; });
}
