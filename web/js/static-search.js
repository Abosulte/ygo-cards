export const SHARDS = 512;
export const PAGE_SIZE = 28;

export function queryKey(input) {
  return input.normalize('NFKC').trim().slice(0, 128).replace(/\s+/gu, ' ').replace(/[A-Z]/g, c => c.toLowerCase());
}

export function shard(key) {
  let hash = 0;
  for (const c of key) hash = Math.imul(hash ^ c.codePointAt(0), 16777619);
  return hash & (SHARDS - 1);
}

const kindBits = { monster: 1, spell: 2, trap: 4 };
const sorts = {
  name: (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  id: (a, b) => a.id - b.id,
  newest: (a, b) => b.id - a.id,
  atk: (a, b) => b.atk - a.atk,
  level: (a, b) => b.level - a.level,
};

export function filterPage(cards, ids, { q, kind, sort, page, alt }) {
  const showAlt = alt || /^\d+$/.test(queryKey(q));
  const mask = Object.hasOwn(kindBits, kind) ? kindBits[kind] : 0;
  const rows = ids.map(i => cards[i]).filter(c => (showAlt || !c.is_alt) && (!mask || c.type_bits & mask));
  if (Object.hasOwn(sorts, sort)) rows.sort((a,b) => sorts[sort](a,b) || a.is_alt - b.is_alt || a.id - b.id);
  const start = (page - 1) * PAGE_SIZE;
  return { query: q, kind, page, pageSize: PAGE_SIZE, total: rows.length, showAlt, items: rows.slice(start, start + PAGE_SIZE) };
}

export function staticSearch(version, getJson) {
  const files = new Map();
  function load(file) {
    if (!files.has(file)) {
      const pending = getJson(`/search/${version}/${file}.json`).catch(err => { files.delete(file); throw err; });
      files.set(file, pending);
    }
    return files.get(file);
  }
  return async (state, fallback = false) => {
    const key = queryKey(state.q);
    if (!version || !key) return null;
    if (fallback) {
      const cards = await load('cards');
      const ids = [];
      const numeric = /^\d+$/.test(key);
      cards.forEach((card, i) => {
        if (queryKey(card.name).includes(key) || (numeric && (String(card.id) === key ||
            String(card.id).padStart(8, '0').startsWith(key)))) ids.push(i);
      });
      return { ...filterPage(cards, ids, state), fallback: true };
    }
    const part = await load(shard(key));
    if (!Object.hasOwn(part, key)) return null;
    return filterPage(await load('cards'), part[key], state);
  };
}
