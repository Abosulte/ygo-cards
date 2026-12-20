import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { deltaSql, searchSql } from '../pipeline/lib/search-sql.js';
import { onRequestGet as search } from '../functions/api/search.js';
import { onRequest as protect, cachedOfficial } from '../functions/api/_middleware.js';
import { budgetSearch, allowRefresh } from '../functions/lib/budget.js';
import { staticSearch } from '../web/js/static-search.js';
import { onRequestGet as official } from '../functions/api/official/[cid].js';
import { limiter } from '../functions/lib/limits.js';
import { cached } from '../functions/lib/official.js';

test('增量 SQL 同步新增、退库、改名和效果变动，保留原有缓存并拒绝过期版本', () => {
  const db = new DatabaseSync(':memory:');
  const schema = readFileSync('functions/schema.sql', 'utf8');
  const base = 'a'.repeat(64);
  const row = (id, name, text = name) => ({
    id, name, cid: id, alias: 0, is_alt: 0, alt_count: 0,
    fts_names: name, fts_effects: text, fts_codes: String(id), row_hash: name + text,
  });
  const previous = [row(1,'stay'),row(2,'old'),row(3,'removed'),row(4,'same','oldtext')];
  const next = [row(1,'stay'),row(2,'renamed'),row(4,'same','newtext'),row(5,'extra')];
  db.exec(searchSql(schema,previous));
  db.exec(`CREATE TABLE ygo_release(id INTEGER PRIMARY KEY,digest TEXT NOT NULL);
    INSERT INTO ygo_release VALUES (1,'${base}');
    INSERT INTO official_cache VALUES ('cached','{}',1);`);
  const result = deltaSql(previous,next,base);
  assert.equal(result.changed,3);
  assert.equal(result.removed,1);
  assert.doesNotMatch(result.sql,/stay|DROP TABLE/);
  assert.throws(() => db.exec(deltaSql(previous,next,'b'.repeat(64)).sql), /NOT NULL/);
  db.exec(result.sql);
  const ids = term => db.prepare('SELECT rowid FROM cards_fts WHERE cards_fts MATCH ?').all(term).map(r => r.rowid);
  assert.deepEqual(ids('removed OR old OR oldtext'),[]);
  assert.deepEqual(ids('stay OR renamed OR extra OR newtext'),[1,2,4,5]);
  assert.equal(db.prepare('SELECT name FROM cards WHERE id=2').get().name,'renamed');
  assert.equal(db.prepare('SELECT key FROM official_cache').get().key,'cached');
  assert.throws(() => db.exec(result.sql), /NOT NULL/);
  assert.throws(() => deltaSql(next,[],base),/无效/);
  db.close();
});

test('实例内按来源限流，能恢复，429 不缓存', async () => {
  const check = limiter(2, 1000);
  assert.deepEqual([check('a',0),check('a',0),check('a',5),check('b',5),check('a',1000)], [0,0,1,0,0]);
  const request = new Request('https://example.org/api/official/1', { headers: {'CF-Connecting-IP':'192.0.2.1'} });
  const next = () => new Response('ok');
  for (let i=0; i<24; i++) assert.equal(protect({request,next}).status,200);
  const blocked = protect({request,next});
  assert.equal(blocked.status,429);
  assert.equal(blocked.headers.get('Cache-Control'),'no-store');
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
});

test('搜索合并并发、忽略无关参数，区分筛选、排序、异画、页码，不缓存失败', async () => {
  const store = new Map();
  let calls = 0, fail = false;
  const env = {
    SEARCH_CACHE: { match: async k => store.get(k)?.clone(), put: async (k,v) => store.set(k,v) },
    DB: { prepare: sql => ({ bind: () => ({
      first: () => ({used:40000}), run: () => ({}),
      all: async () => {
        if (!sql.includes('COUNT(*)')) return {results:[{id:1}]};
        calls++;
        if (fail) throw new Error('test');
        return {results:[{total:2}]};
      },
    }) }) },
  };
  const run = (extra='') => search({env,request:new Request('https://sample.pages.dev/api/search?q=青眼'+extra)});
  await Promise.all([run(), run('&junk=1')]);
  assert.equal(calls,1);
  assert.equal((await run('&junk=2&sort=bad')).status,200);
  assert.equal(calls,1);
  for (const params of ['&sort=id','&kind=monster','&alt=1','&page=2']) await run(params);
  assert.equal(calls,5);
  fail = true;
  assert.equal((await run('&page=3')).status,503);
  fail = false;
  assert.equal((await run('&page=3')).status,200);
  assert.equal(calls,7);
});

test('未知 cid 不会触发官方抓取，重复回源只写一次', async () => {
  let writes=0, loads=0;
  const db = {prepare:sql=>({bind:()=>({first:async()=>sql.includes('api_budget') ? {used:1} : null,run:async()=>{writes++}})})};
  const response = await official({params:{cid:'999999'},env:{DB:db}});
  assert.equal(response.status,404);
  const load = () => cached(db, 'sample', async()=>++loads);
  await Promise.all([load(),load()]);
  assert.deepEqual([loads,writes],[1,1]);
});

test('昂贵查询提前限流，不影响另一个来源', async () => {
  const env = { DB: { prepare: () => ({ bind: () => ({
    first: () => ({used:40000}), run: () => ({}),
    all: async () => ({ results: [{ total: 1 }], meta: { rows_read: 60000 } }),
  }) }) } };
  const run = ip => search({ env, request: new Request('https://example.org/api/search?q=龙', {headers:{'CF-Connecting-IP':ip}}) });
  assert.equal((await run('192.0.2.11')).status,200);
  assert.equal((await run('192.0.2.11')).status,429);
  assert.equal((await run('192.0.2.12')).status,200);
});

test('共享预算先预留再结算，预算不足时拒绝并发，官方资料独立计费，UTC 换日恢复', async t => {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(readFileSync('functions/budget.sql', 'utf8'));
  const db = { prepare: q => ({ bind: (...params) => ({
    first: () => sql.prepare(q).get(...params),
    run: () => sql.prepare(q).run(...params),
  }) }) };
  let now = Date.parse('2030-01-01T23:59:59Z');
  t.mock.method(Date,'now',()=>now);
  const run = reads => budgetSearch(db,async () => ({reads}));
  assert.equal((await run(1)).usage,300);
  assert.equal((await run(3549700)).usage,3550000);
  const results = await Promise.allSettled([run(40000),run(40000)]);
  assert.deepEqual(results.map(x=>x.status),['fulfilled','rejected']);
  assert.equal(await allowRefresh(db),true);
  sql.exec('UPDATE api_budget SET used=10000 WHERE slot%2=1');
  assert.equal(await allowRefresh(db),false);
  now += 1000;
  assert.equal((await run(1234)).usage,1234);
  assert.equal(await allowRefresh(db),true);
});

test('降级检索在分片不可用时仍按中文卡名、密码、类型和异画筛选', async () => {
  const lookup = staticSearch('v', async path => {
    assert.ok(path.endsWith('/cards.json'));
    return [{name:'星龙',id:123,type_bits:1,is_alt:0},{name:'星龙',id:124,type_bits:1,is_alt:1}];
  });
  assert.equal((await lookup({q:'星',page:1},true)).total,1);
  assert.equal((await lookup({q:'星',page:1,kind:'spell'},true)).total,0);
  assert.equal((await lookup({q:'00000124',page:1},true)).items[0].id,124);
});

test('官方边缘缓存忽略无关参数，不缓存错误', async () => {
  const map = new Map();
  const cache = { match: async key => map.get(key), put: async (key,res) => map.set(key,res) };
  let calls = 0;
  const get = query => cachedOfficial(new Request('https://example.org/api/official/123'+query), async () => {
    calls++;
    return new Response('ok',{status:calls===1?502:200,headers:{'Cache-Control':'public, max-age=60'}});
  },cache);
  for (const query of ['', '?junk=1','?lang=ja','?lang=en']) await get(query);
  assert.equal(calls,2);
});

test('官方刷新预算不足时直接复用旧资料，不发起回源', async () => {
  const db = {prepare: q => ({ bind: () => ({
    first: () => q.includes('api_budget') ? null : {payload:'null',fetched_at:1},
  }) })};
  let calls = 0;
  const result = await cached(db, 'expired',  async () => {calls++;});
  assert.equal(calls,0);
  assert.equal(result, null);
});

test('搜索故障熔断后放行缓存，30 秒后自动重试', async t => {
  let now = Date.parse('2032-01-01T00:00:00Z');
  t.mock.method(Date,'now',()=>now);
  let calls = 0;
  const env = {DB:{prepare: () => ({bind: () => ({
    first: () => {calls++; throw new Error('offline');},
  })})}};
  const run = () => search({env, request:new Request('https://example.org/api/search?q=test')});
  for (let i=0;i<4;i++) assert.equal((await run()).status,503);
  assert.equal(calls,3);
  env.SEARCH_CACHE = {match:async () => new Response('hit')};
  assert.equal(await (await run()).text(),'hit');
  delete env.SEARCH_CACHE;
  now += 31000;
  await run();
  assert.equal(calls,4);
});
