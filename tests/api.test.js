import { existsSync, readFileSync } from 'node:fs';
import { onRequestGet as getCard } from '../functions/api/card/[id].js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { paths } from '../pipeline/config.js';
import { onRequestGet as search } from '../functions/api/search.js';
import { buildMatch } from '../shared/normalize.js';

const dbFile = `${paths.dist}/db/cards.sqlite`;
const db = existsSync(dbFile) ? new DatabaseSync(dbFile, { readOnly: true }) : null;
const budget = new DatabaseSync(':memory:');
budget.exec(readFileSync('functions/budget.sql', 'utf8'));

/** 模拟 D1 binding：prepare().bind().first()/all()。 */
function d1(database) {
  class Stmt {
    constructor(sql) { this.sql = sql; this.args = []; }
    bind(...args) { this.args = args; return this; }
    first() { return (this.sql.includes('api_budget') ? budget : database).prepare(this.sql).get(...this.args) ?? null; }
    run() { return budget.prepare(this.sql).run(...this.args); }
    all() { return { results: database.prepare(this.sql).all(...this.args).map((r) => ({ ...r })) }; }
  }
  return { prepare: (sql) => new Stmt(sql) };
}

let client = 0;
function ctx(params = {}) {
  const url = new URL('http://localhost/api/search');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return {
    request: new Request(url, {headers: {'CF-Connecting-IP': `192.0.2.${++client}`}}),
    env: { DB: d1(db) },
    params: {},
  };
}

const json = async (res) => ({ status: res.status, body: await res.json() });

test('空关键词、过长输入和无效页码不访问数据库', async () => {
  for (const params of [{}, {kind:'spell'}, {q:'!'}, {q:'龙'.repeat(129)}, {q:'海',page:'Infinity'}, {q:'海',page:10001}]) {
    const { request } = ctx(params);
    assert.equal((await search({request,env:{}})).status, 400);
  }
});

test('每种排序都能跑（ORDER BY 的表别名要对）', { skip: !db }, async () => {
  for (const sort of ['relevance', 'name', 'id', 'atk', 'level', 'newest']) {
    const { status, body } = await json(await search(ctx({ sort, q: '青眼' })));
    assert.equal(status, 200, `sort=${sort}: ${body.error}`);
    assert.ok(body.items.length > 0, `sort=${sort} 没有结果`);
  }
});

test('异画默认折叠，alt=1 展开', { skip: !db }, async () => {
  const folded = (await json(await search(ctx({ q: '青眼白龙' })))).body;
  const full = (await json(await search(ctx({ q: '青眼白龙', alt: '1' })))).body;
  assert.equal(folded.showAlt, false);
  assert.ok(full.total > folded.total, `${full.total} 应大于 ${folded.total}`);
  assert.ok(folded.items.every((c) => c.is_alt === 0), '默认结果里不该有异画');
  assert.ok(folded.items.some((c) => c.alt_count > 0), '本体应带异画计数');
});

test('异画判定：与本体同名且完整类型相同才算异画', { skip: !db }, async () => {
  // 295517「传说之都 亚特兰蒂斯」规则上当作「海」，但它是独立卡，不是异画
  const rule = db.prepare('SELECT alias, is_alt, alt_count FROM cards WHERE id = 295517').get();
  assert.equal(rule.alias, 22702055);
  assert.equal(rule.is_alt, 0);
  assert.equal(db.prepare('SELECT alt_count FROM cards WHERE id = 22702055').get().alt_count, 0);

  const alt = db.prepare('SELECT alias, is_alt FROM cards WHERE id = 71599346').get();
  assert.equal(alt.alias, 71599345);
  assert.equal(alt.is_alt, 1);
  assert.ok(db.prepare('SELECT alt_count FROM cards WHERE id = 71599345').get().alt_count >= 1);

  const soldiers = db.prepare('SELECT id, cid, is_alt FROM cards WHERE id BETWEEN 5405694 AND 5405696 ORDER BY id').all();
  assert.deepEqual(soldiers.map(c => [c.id, c.cid, c.is_alt]), [
    [5405694, 4370, 0], [5405695, 19092, 0], [5405696, 4370, 1],
  ]);
  const folded = await (await search(ctx({ q: '混沌战士' }))).json();
  assert.deepEqual(folded.items.filter(c => c.name === '混沌战士').map(c => c.id).sort(), [5405694, 5405695]);

  const r = (await json(await search(ctx({ q: '传说之都' })))).body;
  assert.ok(r.items.some((c) => c.id === 295517), '规则别名卡不应被当作异画折叠');
});

test('基础分类筛选：怪兽 / 魔法 / 陷阱', { skip: !db }, async () => {
  const monster = (await json(await search(ctx({ q: '海', kind: 'monster' })))).body;
  assert.ok(monster.total > 0 && monster.items.every((c) => (c.type_bits & 1) !== 0));
  const spell = (await json(await search(ctx({ q: '海', kind: 'spell' })))).body;
  assert.ok(spell.total > 0 && spell.items.every((c) => (c.type_bits & 2) !== 0));
  const trap = (await json(await search(ctx({ q: '海', kind: 'trap' })))).body;
  assert.ok(trap.items.every((c) => (c.type_bits & 4) !== 0));
  const all = (await json(await search(ctx({ q: '海' })))).body;
  assert.ok(all.total >= monster.total + spell.total + trap.total);
  const unknown = (await json(await search(ctx({ q: '海', kind: 'xyz' })))).body;
  assert.equal(unknown.total, all.total, '未知分类参数应被忽略');
});

test('纯数字查询保留异画（按密码查特定卡）', { skip: !db }, async () => {
  const r = (await json(await search(ctx({ q: '89631140' })))).body;
  assert.equal(r.showAlt, true);
  assert.equal(r.items[0].id, 89631140);
});

test('搜索表达式与 D1 的 FTS5 同构', { skip: !db }, async () => {
  for (const q of ['青眼白龙', '蓝眼白龙', '8963', 'blue eyes']) {
    const { status, body } = await json(await search(ctx({ q })));
    assert.equal(status, 200, q);
    assert.ok(body.items.length > 0, `${q} 没有结果`);
  }
});

test('未知攻守在搜索和制卡时用 -1，详情显示问号，连接标记不变', { skip: !db }, () => {
  for (const [id, atk, def] of [[34471458, -1, -1], [4068622, -1, 0], [45871897, 100, -1], [4280258, -1, 135]]) {
    const row = db.prepare('SELECT atk, def FROM cards WHERE id = ?').get(id);
    assert.deepEqual([row.atk, row.def], [atk, def]);
    const card = JSON.parse(readFileSync(`${paths.dist}/data/cards/${id}.json`));
    assert.equal(card.atk, atk === -1 ? '?' : String(atk));
    assert.equal(card.def, card.linkRating ? null : def === -1 ? '?' : String(def));
  }
});

test('非怪兽的攻守在详情接口里是 null 而不是 -1', { skip: !db }, async () => {
  // 静态 JSON 里魔法陷阱是 null，D1 里是 -1；
  // /api/card/:id 合并两者时不能让 -1 盖过去
  const row = db.prepare('SELECT id FROM cards WHERE type_bits & 4 LIMIT 1').get();
  assert.ok(row);
  const env = {
    DB: d1(db),
    ASSETS: { fetch: req => new Response(readFileSync(paths.dist + new URL(req.url).pathname)) },
  };
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('');
  let detail;
  try {
    const res = await getCard({ env, request: new Request('http://localhost'), params: { id: row.id } });
    assert.equal(res.status, 200);
    detail = await res.json();
  } finally {
    globalThis.fetch = fetch;
  }
  assert.equal(detail.atk, null);
  assert.equal(detail.def, null);
});

test('buildMatch 对中文/数字/英文生成的表达式可被执行', { skip: !db }, () => {
  for (const q of ['青眼白龙', '89631139', 'blue eyes', 'a" OR "b']) {
    const { expr } = buildMatch(q);
    if (!expr) continue;
    assert.doesNotThrow(() => db.prepare(
      'SELECT count(*) n FROM cards_fts WHERE cards_fts MATCH ?1',
    ).get(expr));
  }
});

test('异常排序和类型回退，仍可展开异画', { skip: !db }, async () => {
  const data = await (await search(ctx({ kind: 'constructor', sort: 'toString', q: '青眼', alt: 1 }))).json();
  assert.equal(data.page, 1);
  assert.equal(data.kind, '');
  assert.equal(data.total, (await (await search(ctx({q:'青眼',alt:1}))).json()).total);
});

test('精确命中置顶，第二页不重复', { skip: !db }, async () => {
  const first = await (await search(ctx({ q: '海' }))).json();
  const second = await (await search(ctx({ q: '海', page: 2 }))).json();
  assert.equal(first.items[0].name, '海');
  assert.equal(new Set([...first.items, ...second.items].map(c => c.id)).size, 56);
});

test('重新导入实际发布 SQL，保留缓存并清理旧卡', { skip: !db }, () => {
  const sql = readFileSync(`${paths.dist}/db/import.sql`, 'utf8');
  const copy = new DatabaseSync(':memory:');
  try {
    copy.exec(sql);
    copy.exec("INSERT INTO official_cache VALUES ('keep','{}',1); INSERT INTO cards (id,name) VALUES (-1,'old');");
    copy.exec(sql);
    const expected = db.prepare('SELECT COUNT(*) n FROM cards').get().n;
    for (const table of ['cards', 'cards_fts']) {
      assert.equal(copy.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, expected);
    }
    // 行数一致时也可能有损坏的倒排索引页。
    assert.doesNotThrow(() => copy.exec("INSERT INTO cards_fts(cards_fts) VALUES ('integrity-check')"));
    assert.equal(copy.prepare('SELECT key FROM official_cache').get().key, 'keep');
    assert.ok(copy.prepare('SELECT rowid FROM cards_fts WHERE cards_fts MATCH ? AND rowid = 89631139').get(buildMatch('青眼白龙').expr));
  } finally {
    copy.close();
  }
});

test('单站模式的分组详情与卡图一致', {
  skip: !existsSync('out/site/meta.json') || !JSON.parse(readFileSync('out/site/meta.json')).bundled,
}, async () => {
  const seen = new Set();
  const { BUCKETS, bucketPath, imagePackPath, extractWebP, thumbnailIndex } = await import('../web/js/images.js');
  const meta = JSON.parse(readFileSync('out/site/meta.json'));
  const thumbs = meta.thumbIndex && thumbnailIndex(JSON.parse(readFileSync('out/site' + meta.thumbIndex)));
  for (let i = 0; i < BUCKETS; i++) {
    const path = 'out/site' + bucketPath(i);
    if (!existsSync(path)) continue;
    for (const card of Object.values(JSON.parse(readFileSync(path)))) {
      assert.equal(card.id % BUCKETS, i);
      if (card.img.packs) {
        for (const size of ['thumb', 'hd']) {
          const pack = imagePackPath(card.id, size, thumbs);
          assert.equal(card.img.packs[size], pack);
          assert.ok(existsSync('out/site' + pack));
          if (size === 'thumb' || i < 5) {
            const bytes = readFileSync('out/site' + pack);
            const blob = extractWebP(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), card.id);
            assert.deepEqual(Buffer.from(await blob.arrayBuffer()), readFileSync(`out/dist/img/${size}/${card.id}.webp`));
          }
        }
      } else {
        assert.equal(card.img.thumb, card.img.hd);
        assert.ok(existsSync('out/site' + card.img.hd));
      }
      seen.add(card.id);
    }
  }
  assert.equal(seen.size, meta.counts.cards);
});

test('静态检索与真实全文索引的顺序、分页、筛选和异画一致', { skip: !db }, async () => {
  const { staticSearch } = await import('../web/js/static-search.js');
  const { searchVersion } = JSON.parse(readFileSync('out/dist/meta.json'));
  const lookup = staticSearch(searchVersion, async path => JSON.parse(readFileSync('out/dist'+path)));
  const cases = ['青眼白龙','蓝眼白龙','Blue-Eyes White Dragon','青眼の白龍','89631139','８９６３１１４０','4007','8963','海','龙','魔法','雾动机龙','混沌战士'];
  for (const q of cases) {
    for (const sort of ['relevance','id','name','newest','atk','level']) {
      const state = { q, sort, page: q==='龙'?2:1, alt: sort==='id', kind: sort==='level'?'monster':'' };
      const local = await lookup(state);
      assert.ok(local,q);
      const api = await (await search(ctx({...state,alt: Number(state.alt)}))).json();
      assert.equal(local.total,api.total,q);
      assert.deepEqual(local.items.map(c=>c.id),api.items.map(c=>c.id),q+' '+sort);
    }
  }
  assert.equal(await lookup({ q:'青眼白龙 墓地 除外 查询测试' }),null);
});

test('所有静态搜索分片都能定位结果，分片失效后可重试', { skip: !db }, async () => {
  const { staticSearch, SHARDS, shard } = await import('../web/js/static-search.js');
  const { searchVersion, counts } = JSON.parse(readFileSync('out/dist/meta.json'));
  const path = `out/dist/search/${searchVersion}`;
  const cards = JSON.parse(readFileSync(`${path}/cards.json`));
  assert.equal(cards.length, counts.cards);
  const codes = new Set();
  for (let n = 0; n < SHARDS; n++) {
    const part = JSON.parse(readFileSync(`${path}/${n}.json`));
    for (const [key, ids] of Object.entries(part)) {
      assert.equal(shard(key), n);
      assert.ok(ids.every(i => Number.isInteger(i) && cards[i]), key);
      if (/^\d+$/.test(key) && ids.some(i => String(cards[i].id) === key)) codes.add(Number(key));
    }
  }
  assert.equal(codes.size, counts.cards);
  let reads = 0;
  const lookup = staticSearch(searchVersion, async url => {
    if (++reads === 1) throw new Error('offline');
    return JSON.parse(readFileSync('out/dist'+url));
  });
  const state = { q: '89631139', page: 1 };
  await assert.rejects(lookup(state), /offline/);
  assert.equal((await lookup(state)).items[0].id, 89631139);
  await lookup(state);
  assert.equal(reads, 3);
});
