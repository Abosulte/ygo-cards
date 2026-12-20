import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { onRequest as protect } from '../functions/api/_middleware.js';
import { paths } from './config.js';

const preview = process.argv.includes('--site');
const PORT = Number(process.argv.slice(2).find(arg => arg !== '--site') ?? process.env.PORT ?? 8788);
const WEB_DIR = normalize(join(paths.root, preview ? 'out/site' : 'web'));
const DIST_DIR = normalize(paths.dist);

function createD1(file) {
  const db = new DatabaseSync(file);
  db.exec(budgetSchema);
  class Statement {
    constructor(sql) { this.sql = sql; this.args = []; }
    bind(...args) { this.args = args; return this; }
    #run() { return db.prepare(this.sql); }
    async first(colName) {
      const row = this.#run().get(...this.args);
      if (row === undefined) return null;
      return colName ? row[colName] ?? null : { ...row };
    }
    async all() {
      return { results: this.#run().all(...this.args).map((r) => ({ ...r })), success: true };
    }
    async run() {
      const info = this.#run().run(...this.args);
      return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
    }
  }
  return {
    prepare: (sql) => new Statement(sql),
    exec: (sql) => db.exec(sql),
    close: () => db.close(),
  };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.ygop': 'application/x-ygo-image-pack',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};
function resolveStatic(pathname) {
  if (pathname === '/' || pathname === '/index.html') return join(WEB_DIR, 'index.html');
  if (preview) return join(WEB_DIR, pathname);
  if (pathname.startsWith('/search/') || pathname.startsWith('/data/') || pathname.startsWith('/img/') || pathname === '/meta.json' || pathname === '/changelog.json' || pathname === '/random-cards.json') {
    return join(DIST_DIR, pathname);
  }
  return join(WEB_DIR, pathname);
}

async function serveStatic(pathname, res) {
  // 归一化后必须仍在允许的目录里，挡掉 ../ 穿越
  const file = normalize(resolveStatic(pathname));
  const allowed = (preview ? [WEB_DIR] : [WEB_DIR, DIST_DIR]).some((dir) => file === dir || file.startsWith(dir + sep));
  if (!allowed) { res.writeHead(403).end('forbidden'); return; }

  try {
    const info = await stat(file);
    if (info.isDirectory()) { res.writeHead(404).end('not found'); return; }
    const body = await readFile(file);
    if (extname(file) === '.ygop') {
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
    }
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
  }
}

const ROUTES = [
  { pattern: /^\/api\/search$/, load: () => import('../functions/api/search.js') },
  { pattern: /^\/api\/card\/(\d+)$/, load: () => import('../functions/api/card/[id].js'), keys: ['id'] },
  { pattern: /^\/api\/official\/(\d+)$/, load: () => import('../functions/api/official/[cid].js'), keys: ['cid'] },
];

const handlers = new Map();

async function serveApi(url, req, res, env) {
  const route = ROUTES.find((r) => r.pattern.test(url.pathname));
  if (!route) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
      .end(JSON.stringify({ error: '接口不存在' }));
    return;
  }

  const match = url.pathname.match(route.pattern);
  const params = {};
  (route.keys ?? []).forEach((key, i) => { params[key] = match[i + 1]; });

  let mod = handlers.get(route.pattern);
  if (!mod) { mod = await route.load(); handlers.set(route.pattern, mod); }

  const handler = mod.onRequestGet ?? mod.onRequest;
  if (!handler) {
    res.writeHead(405).end('method not allowed');
    return;
  }

  const request = new Request(url, { method: req.method, headers: req.headers });
  request.headers.set('CF-Connecting-IP', req.socket.remoteAddress);
  const context = { request, env, params };
  const response = await protect({ ...context, next: () => handler(context) });

  const headers = {};
  response.headers.forEach((value, key) => { headers[key] = value; });
  const body = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, { ...headers, 'Content-Length': body.length });
  res.end(body);
}

const dbFile = join(DIST_DIR, 'db/cards.sqlite');
if (preview && !existsSync(join(WEB_DIR, 'meta.json'))) throw new Error('先运行 node pipeline/build-all.js 构建单站版');
if (!existsSync(dbFile)) {
  console.error(`缺少 ${dbFile}\n先跑：node pipeline/build-cards.js`);
  process.exit(1);
}

const queries = new Map();
const budgetSchema = await readFile(join(paths.root, 'functions/budget.sql'), 'utf8');
const env = {
  SEARCH_CACHE: {
    async match(key) {
      const item = queries.get(key);
      if (item && item.expires > Date.now()) return new Response(item.text, { headers: item.headers });
      queries.delete(key);
    },
    async put(key, response) {
      const text = await response.text();
      if (queries.size >= 256) queries.delete(queries.keys().next().value);
      const ttl = Number(response.headers.get('Cache-Control')?.match(/s-maxage=(\d+)/)?.[1] ?? 60);
      queries.set(key, { text, headers: response.headers, expires: Date.now() + ttl * 1000 });
    },
  },
  DB: createD1(dbFile),
  ASSETS: {
    async fetch(request) {
      const url = new URL(request.url);
      const file = resolveStatic(url.pathname);
      try {
        const body = await readFile(file);
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' },
        });
      } catch {
        return new Response('not found', { status: 404 });
      }
    },
  },
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (url.pathname.startsWith('/api/')) await serveApi(url, req, res, env);
    else await serveStatic(decodeURIComponent(url.pathname), res);
  } catch (err) {
    console.error(`${req.method} ${req.url} 失败:`, err);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: err.message }));
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`连锁兔本地服务：http://127.0.0.1:${PORT}`);
  console.log(`  静态 ${WEB_DIR}`);
  console.log(`  数据 ${DIST_DIR}`);
  console.log('按 Ctrl+C 停止');
});
