import { json } from '../lib/response.js';
import { limited, limiter } from '../lib/limits.js';

const allow = limiter(30, 1000);
const upstream = limiter(24, 2000);

export function onRequest({ request, next }) {
  if (!['GET', 'HEAD'].includes(request.method)) return json({ error: '请求方法不支持' }, {status: 405});
  if (request.url.length > 4096) return json({ error: '请求地址过长' }, {status: 414});
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const path = new URL(request.url).pathname;
  const wait = allow(ip) || (/^\/api\/(official|card)\//.test(path) && upstream(ip));
  if (wait) return limited(wait);
  if (request.method !== 'GET' || !globalThis.caches?.default ||
      !/^\/api\/official\/\d+$/.test(path)) return next();
  return cachedOfficial(request, next, caches.default);
}

export async function cachedOfficial(request, next, cache) {
  const url = new URL(request.url);
  url.search = '?first=1';
  const hit = await cache.match(url.href).catch(() => null);
  if (hit) return hit;
  const response = await next();
  if (response.status === 200 && response.headers.get('Cache-Control')?.startsWith('public')) {
    await cache.put(url.href, response.clone()).catch(() => {});
  }
  return response;
}
