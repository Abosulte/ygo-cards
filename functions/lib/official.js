import { allowRefresh } from './budget.js';
import { parseFirstRelease } from '../../shared/official-parse.js';

const DB = 'https://www.db.yugioh-card.com/yugiohdb';

async function fetchFirst(cid, lang) {
  const res = await fetch(`${DB}/card_search.action?ope=2&cid=${cid}&request_locale=${lang}`, {
    headers: { 'User-Agent': 'ygo-cards/1.0 (+card search site; cached proxy)', 'Accept-Language': lang },
    redirect: 'manual',
    signal: AbortSignal.timeout(12000),
    cf: { cacheTtl: 3600, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseFirstRelease(await res.text());
}

const pending = new Map();
export async function cached(db, key, fetcher) {
  if (pending.has(key)) return pending.get(key);
  const result = load(db, key, fetcher).finally(() => pending.delete(key));
  pending.set(key, result);
  return result;
}

async function load(db, key, fetcher) {
  const row = await db.prepare('SELECT payload, fetched_at FROM official_cache WHERE key = ?')
    .bind(key).first();

  const now = Math.floor(Date.now() / 1000);
  let previous = row && JSON.parse(row.payload);
  // 兼容旧版按日期倒序保存的收录，过期记录也可直接用。
  if (Array.isArray(previous)) {
    const first = previous.findLast(item => item.date);
    previous = first ? { date: first.date, name: first.name, number: first.number, pid: first.pid } : null;
  }
  if (previous?.date || (row && now - row.fetched_at < 7 * 86400)) return previous;

  try {
    if (!await allowRefresh(db)) throw new Error('官方资料刷新暂停，请稍后再试');
    const data = await fetcher();
    // 写入额度耗尽时仍返回刚取得的结果。
    await db.prepare(
      `INSERT INTO official_cache (key, payload, fetched_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`,
    ).bind(key, JSON.stringify(data), now).run().catch(err => console.warn('缓存写入失败', err.message));
    return data;
  } catch (err) {
    if (row) return previous;
    throw err;
  }
}

async function firstRelease(db, cid, lang) {
  const key = lang === 'ja' ? `releases:${cid}` : `releases:en:${cid}`;
  try {
    return await cached(db, key, () => fetchFirst(cid, lang));
  } catch {
    return { error: true };
  }
}

export async function getOfficial(db, cid) {
  const [ocg, tcg] = await Promise.all([firstRelease(db, cid, 'ja'), firstRelease(db, cid, 'en')]);
  return { firstReleases: { ocg, tcg } };
}
