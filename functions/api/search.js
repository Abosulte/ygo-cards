import { buildMatch, cleanKey } from '../../shared/normalize.js';
import { json } from '../lib/response.js';
import { limited, limiter } from '../lib/limits.js';
import { budgetSearch } from '../lib/budget.js';
import { PAGE_SIZE } from '../../web/js/static-search.js';

const missLimit = limiter(12, 5000);
const cautious = limiter(6, 10000);
const reserveOnly = limiter(3, 20000);
let usage = 0, usageDay = -1, failures = 0, retryAt = 0;
// 每 1 万行折算一次高消耗查询，静态检索和缓存命中不扣减。
const expensive = limiter(12, 60000);
const pending = new Map();
let release;
async function metadata(env, request) {
  if (!env.ASSETS) return {};
  if (!release || release.until <= Date.now()) {
    const response = await env.ASSETS.fetch(new Request(new URL('/meta.json', request.url)));
    if (!response.ok) throw new Error('站点版本读取失败');
    const meta = await response.json();
    release = { version: meta.searchVersion, cards: meta.counts?.cards, until: Date.now() + 60000 };
  }
  return release;
}

const SORTS = {
  relevance: 'rank_score ASC, c.is_alt ASC, c.id ASC',
  name: 'c.name ASC, c.is_alt ASC, c.id ASC',
  id: 'c.id ASC',
  atk: 'c.atk DESC, c.is_alt ASC, c.id ASC',
  level: 'c.level DESC, c.is_alt ASC, c.id ASC',
  newest: 'c.id DESC',
};

// 基础分类：cdb 位域（1 怪兽 / 2 魔法 / 4 陷阱）
const KIND_FILTERS = {
  monster: '(type_bits & 1) != 0',
  spell: '(type_bits & 2) != 0',
  trap: '(type_bits & 4) != 0',
};

const CARD_COLS = `id, cid, alias, is_alt, alt_count, name, name_sc, name_ja, name_en, name_ko,
                   type_text, type_bits, atk, def, level, errata_count, has_script`;

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const raw = url.searchParams.get('q') ?? '';
  const { q, expr } = buildMatch(raw);
  if (!q || !expr || raw.length > 128) return json({ error: '请输入有效关键词，最长 128 个字符' }, { status: 400 });
  const page = Number(url.searchParams.get('page') ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > 10000) return json({ error: '页码无效' }, { status: 400 });
  const sortParam = url.searchParams.get('sort');
  const sort = Object.hasOwn(SORTS, sortParam) ? sortParam : 'relevance';
  const kindParam = url.searchParams.get('kind');
  const kind = Object.hasOwn(KIND_FILTERS, kindParam) ? kindParam : '';
  const showAlt = /^\d+$/.test(q) || url.searchParams.get('alt') === '1';
  const { version, cards } = await metadata(env, request).catch(() => ({}));
  if (cards && page > Math.ceil(cards / PAGE_SIZE)) return json({ error: '页码超出卡库范围' }, { status: 400 });
  const key = new URL('/api/search', url);
  key.search = new URLSearchParams({ v: version ?? 'local', q, page, kind, sort, alt: Number(showAlt) });
  const cache = env.SEARCH_CACHE ?? globalThis.caches?.default;
  const hit = await cache?.match(key.href).catch(() => null);
  if (hit) return hit;

  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const options = { q, expr, page, sort, kind, showAlt };
  const send = data => json(data, { cache: 'public, max-age=60' });
  try {
    if (pending.has(key.href)) return send((await pending.get(key.href)).data);
    const now = Date.now();
    if (now < retryAt) return unavailable();
    const today = usageDay === Math.floor(now / 86400000) ? usage : 0;
    const check = today >= 3200000 ? reserveOnly : today >= 2400000 ? cautious : missLimit;
    const wait = expensive(ip, now, 0) || check(ip);
    if (wait) return limited(wait);
    const query = budgetSearch(env.DB, () => search(env.DB, options)).finally(() => pending.delete(key.href));
    pending.set(key.href, query);
    const { data, reads, usage: current } = await query;
    failures = 0;
    usageDay = Math.floor(now / 86400000);
    usage = current;
    expensive(ip, Date.now(), reads / 10000);
    if (cache) {
      const ttl = data.items.length ? 300 : 60;
      const saving = cache.put(key.href, json(data, {cache: `public, max-age=60, s-maxage=${ttl}`}))
        .catch(() => console.warn('搜索缓存失败'));
      if (waitUntil) waitUntil(saving);
      else await saving;
    }
    return send(data);
  } catch {
    if (++failures >= 3) retryAt = Date.now() + 30000;
    console.error('search failed');
    return unavailable();
  }
}

function unavailable() {
  return Response.json({ error: '全文检索暂时不可用，请按卡名或密码查找' },
    { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '30' } });
}

async function search(db, { q, expr, page, sort, kind, showAlt }) {
  const altFilter = showAlt ? '' : ' AND c.is_alt = 0';
  const kindSql = kind ? ` AND ${KIND_FILTERS[kind]}` : '';
  const offset = (page - 1) * PAGE_SIZE;
  // bm25 权重对应 FTS5 的列顺序：names, effects, codes
  const base = `FROM cards_fts f JOIN cards c ON c.id = f.rowid WHERE cards_fts MATCH ?${altFilter}${kindSql}`;
  // 在分页前对精确命中排序，避免额外全表扫描和跨页重复。
  const ranked = sort === 'relevance';
  const order = ranked ? `(c.name_key = ?) DESC, ${SORTS.relevance}` : SORTS[sort];
  const args = ranked ? [expr, cleanKey(q), PAGE_SIZE, offset] : [expr, PAGE_SIZE, offset];

  const [count, rows] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS total ${base}`).bind(expr).all(),
    db.prepare(
      `SELECT ${CARD_COLS.split(',').map((c) => `c.${c.trim()}`).join(', ')},
                bm25(cards_fts, 8.0, 1.0, 16.0) AS rank_score
         ${base} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ).bind(...args).all(),
  ]);
  const total = count.results[0].total;
  const reads = (count.meta?.rows_read ?? total) + (rows.meta?.rows_read ?? total);
  return { data: { query: q, kind, total, page, pageSize: PAGE_SIZE, showAlt, items: rows.results }, reads };
}
