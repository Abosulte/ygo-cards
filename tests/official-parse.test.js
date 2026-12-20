import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getOfficial } from '../functions/lib/official.js';

test('旧收录永久复用，单独补齐另一环境并只保存首发', async t => {
  const rows = new Map([['releases:4054', {
    fetched_at: 1, payload: JSON.stringify([{ date: '2020-02-01' }, { date: '1999-11-18', name: 'Vol.6', rarities: [] }]),
  }]]);
  const db = { prepare: sql => ({ bind: (key, payload, fetched_at) => ({
    first: () => sql.includes('api_budget') ? { used: 1 } : rows.get(key),
    run: async () => rows.set(key, { payload, fetched_at }),
  }) }) };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    return new Response('<div id="update_list"><div class="t_row"><div class="time">2002/6/26</div><div class="pack_name">A</div><input class="link_value" value="?x=1&amp;pid=123"><div class="t_row"><div class="time">2020/1/1</div><div class="pack_name">B</div>');
  });
  const result = await getOfficial(db, 4054);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { firstReleases: {
    ocg: { date: '1999-11-18', name: 'Vol.6' },
    tcg: { date: '2002-06-26', name: 'A', number: '', pid: '123' },
  } });
  const row = rows.get('releases:en:4054');
  assert.deepEqual(JSON.parse(row.payload), result.firstReleases.tcg);
  row.fetched_at = 1;
  assert.deepEqual(await getOfficial(db, 4054), result);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /request_locale=en$/);
});
