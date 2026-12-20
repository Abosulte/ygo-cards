import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAGE_SIZE, queryKey, shard } from '../../web/js/static-search.js';

// 长字段优先（如闪刀姬、闪刀），同长度优先大系列。每张卡只分配一次。
export function thumbnailGroups(cards, series, lookup) {
  const remaining = new Set(cards.filter(c => !c.is_alt).map(c => c.id));
  const members = new Set(series.flatMap(s => [...s.ids]));
  const groups = [];
  const search = key => lookup(key).map(i => cards[i]).filter(c => !c.is_alt);
  for (const { name = '', ids } of [...series].sort((a, b) =>
    (b.name?.length ?? 0) - (a.name?.length ?? 0) || b.ids.size - a.ids.size)) {
    let hits = name.length >= 2 ? search(name) : [];
    // 例如“黑魔术”的首条是“黑魔术师”，多张衍生卡沿用完整卡名。
    const first = hits[0]?.name;
    if (first?.startsWith(name) && first !== name && hits.slice(0, PAGE_SIZE).filter(c => c.name.includes(first)).length >= 4) {
      hits = [...search(first), ...hits];
    }
    const ranked = hits.filter((c, i) => ids.has(c.id) ||
      (i < PAGE_SIZE && (!members.has(c.id) || c.name.includes(name)))).map(c => c.id);
    const group = [...new Set([...ranked, ...ids])].filter(id => remaining.has(id));
    if (group.length < 2) continue;
    groups.push(group);
    for (const id of group) remaining.delete(id);
  }
  // 无关联卡及异画按卡号单独存放，精确查询不额外下载其他卡。
  for (const card of cards) if (card.is_alt || remaining.has(card.id)) groups.push([card.id]);
  return groups;
}

export function planThumbnails(dir, series) {
  const read = file => JSON.parse(readFileSync(join(dir, file + '.json')));
  const shards = new Map();
  return thumbnailGroups(read('cards'), series, name => {
    const key = queryKey(name);
    const part = shard(key);
    if (!shards.has(part)) shards.set(part, read(part));
    return shards.get(part)[key] ?? [];
  });
}
