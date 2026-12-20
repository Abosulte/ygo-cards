import { workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { buildMatch, cleanKey } from '../../shared/normalize.js';
import { SHARDS, shard } from '../../web/js/static-search.js';

const { file, dir, terms, index, n } = workerData;
const db = new DatabaseSync(file, { readOnly: true });
db.exec('PRAGMA mmap_size=134217728; PRAGMA cache_size=-65536;');
const positions = new Map(db.prepare('SELECT id FROM cards ORDER BY id').all().map((r, i) => [r.id, i]));
const single = db.prepare('SELECT rowid FROM cards_fts WHERE cards_fts MATCH ? LIMIT 2');
// 多条命中时按在线查询的相关度排序，类型和异画筛选留给浏览器。
const ranked = db.prepare(`SELECT c.id FROM cards_fts f JOIN cards c ON c.id=f.rowid WHERE cards_fts MATCH ?
  ORDER BY (c.name_key = ?) DESC, bm25(cards_fts,8,1,16), c.is_alt, c.id`);
const parts = new Map();
for (let i = index; i < SHARDS; i += n) parts.set(i, Object.create(null));
for (const key of terms) {
  const { expr } = buildMatch(key);
  if (!expr) continue;
  const hits = single.all(expr);
  parts.get(shard(key))[key] = hits.length < 2
    ? hits.map(row => positions.get(row.rowid))
    : ranked.all(expr, cleanKey(key)).map(row => positions.get(row.id));
}
db.close();
for (const [i, data] of parts) writeFileSync(join(dir, `${i}.json`), JSON.stringify(data));
