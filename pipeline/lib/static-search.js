import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { SHARDS, queryKey, shard } from '../../web/js/static-search.js';

export async function buildStaticSearch(db, dist, digest, links) {
  const hash = createHash('sha256').update(digest).update(JSON.stringify(links));
  for (const path of ['./static-search.js', './search-worker.js', '../../web/js/static-search.js', '../../shared/normalize.js']) {
    hash.update(readFileSync(new URL(path, import.meta.url)));
  }
  const version = hash.digest('hex').slice(0, 20);
  const dir = join(dist, 'search', version);
  const summary = join(dir, 'cards.json');
  if (existsSync(summary) && readdirSync(dir).length === SHARDS + 1) return version;

  const rows = db.prepare('SELECT * FROM cards ORDER BY id').all();
  const keys = new Set(['青眼', '白龙', '黑魔', '黑魔导', '龙', '海', '魔法', '陷阱', '怪兽', '特殊召唤',
    '召唤', '攻击', '破坏', '除外', '墓地', '抽卡', '融合', '同调', '超量', '灵摆', '连接', '英雄',
    'blue eyes', 'blue-eyes', 'dark magician', 'dragon', 'ブラック', 'ブルーアイズ']);
  for (const text of links) keys.add(queryKey(text));
  const prefixes = new Map();
  const cards = rows.map(row => {
    if (!row.is_alt) {
      const name = queryKey(row.name);
      for (let len = 2; len <= 4 && len < name.length; len++) {
        const prefix = Array.from(name).slice(0, len).join('').trim();
        prefixes.set(prefix, (prefixes.get(prefix) || 0) + 1);
      }
    }
    const code = String(row.id);
    for (const text of [...row.names_all.split('\n'), code, code.padStart(8, '0'), String(row.cid || '')]) {
      if (text) keys.add(queryKey(text));
    }
    keys.add(code.padStart(8, '0').slice(0, 4));
    const { id, name, type_text, type_bits, atk, def, level, is_alt, alt_count, errata_count } = row;
    return { id, name, type_text, type_bits, atk, def, level, is_alt, alt_count, errata_count };
  });

  for (const [key, count] of prefixes) if (count >= 3) keys.add(key);
  mkdirSync(dir, { recursive: true });
  const n = Math.min(8, availableParallelism());
  const groups = Array.from({length: n}, () => []);
  for (const key of keys) groups[shard(key) % n].push(key);
  console.log(`预计算 ${keys.size} 个多语言卡名、编号与常用查询，${n} 个分片…`);
  await Promise.all(groups.map((terms, index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./search-worker.js', import.meta.url), {
      workerData: { file: join(dist, 'db/cards.sqlite'), dir, terms, n, index },
    });
    worker.on('error', reject);
    worker.on('exit', code => code === 0 ? resolve() : reject(new Error(`搜索分片 ${index} 退出码 ${code}`)));
  })));
  writeFileSync(summary, JSON.stringify(cards));
  return version;
}
