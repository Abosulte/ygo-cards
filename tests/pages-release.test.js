import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ygo-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    ...process.env, YGO_PAGES_URL: 'https://sample.pages.dev', YGO_IMG_BASE: '/img',
    GITHUB_EVENT_NAME: 'workflow_dispatch', YGO_AUTOMATIC: 'true', GITHUB_OUTPUT: join(dir, 'output'), INITIALIZE: 'false',
  };
  function run(script, ...args) {
    return execFileSync(process.execPath, ['--import', pathToFileURL(join(dir, 'stub.mjs')).href,
      join(process.cwd(), 'pipeline', script), ...args], { cwd: dir, env, stdio: 'pipe' });
  }
  const put = (path, data) => writeFileSync(join(dir, path), JSON.stringify(data));
  const read = path => JSON.parse(readFileSync(join(dir, path)));
  writeFileSync(join(dir, 'stub.mjs'), `globalThis.fetch = async url => {
    if (url.origin !== process.env.YGO_PAGES_URL || url.pathname !== '/changelog.json') throw Error('unexpected URL');
    return new Response(process.env.REPLY, {status: Number(process.env.STATUS ?? '200')});
  };`);
  return { dir, env, put, read, run };
}

test('只允许手动初始化，线上故障时保留历史并停止发布', t => {
  const { env, put, read, run } = fixture(t);
  env.STATUS = '503';
  env.INITIALIZE = 'true';
  assert.throws(() => run('restore-pages.js'), /HTTP 503/);
  env.YGO_AUTOMATIC = 'false';
  run('restore-pages.js');
  assert.deepEqual(read('out/previous.json'), {});
  env.INITIALIZE = 'false';
  put('out/changelog.prev.json', [1]);
  assert.throws(() => run('restore-pages.js'), /HTTP 503/);
  assert.deepEqual(read('out/changelog.prev.json'), [1]);
  env.YGO_IMG_BASE = 'https://images.example.org';
  assert.throws(() => run('restore-pages.js'), /YGO_IMG_BASE/);
});

test('单站包携带版本，默认合包且能恢复历史和 SQL 摘要', t => {
  const { dir, env, put, read, run } = fixture(t);
  for (const sub of ['out/site', 'out/dist/db']) mkdirSync(join(dir, sub), { recursive: true });
  const state = { target: 'test', project: 'sample' };
  const history = { site: '连锁兔', entries: [{ title: '更新' }] };
  put('out/site/changelog.json', history);
  put('out/dist/meta.json', { counts: { cards: 12 } });
  put('out/site/meta.json', { bundled: true, imagePacks: true });
  put('out/previous.json', {});
  put('out/build-state.json', state);
  put('out/dist/db/import.sql', 'test');
  env.YGO_IMAGE_PACKS = 'false';
  assert.throws(() => run('release-plan.js', '--built'), /打包参数/);
  delete env.YGO_IMAGE_PACKS;
  run('release-plan.js', '--built');
  env.REPLY = JSON.stringify(read('out/site/changelog.json'));
  run('restore-pages.js');
  assert.deepEqual(read('out/changelog.prev.json'), history.entries);
  assert.equal(read('out/previous.json').cards, 12);
  const previous = read('out/previous.json').sql;
  run('release-plan.js', '--built');
  assert.equal(read('out/build-state.json').sql, previous);
  put('out/dist/db/import.sql', 'changed');
  run('release-plan.js', '--built');
  assert.notEqual(read('out/build-state.json').sql, previous);
  put('out/build-state.json', { ...state, arts: 'ygoprodeck' });
  put('out/previous.json', { missingArt: 2 });
  put('out/dist/meta.json', { counts: { cards: 12, missingArt: 4 } });
  assert.throws(() => run('release-plan.js', '--built'), /备用源缺图/);
  put('out/dist/meta.json', { counts: { cards: 12, missingArt: 2 } });
  run('release-plan.js', '--built');
  assert.equal(read('out/site/changelog.json').release.missingArt, 2);
});

test('生产地址可恢复历史，拒绝已停用域名、伪装域名、非 HTTPS 和预览地址', t => {
  const { env, read, run } = fixture(t);
  env.YGO_PAGES_URL = 'https://ygo-cards-20k.pages.dev';
  env.REPLY = JSON.stringify({ site: '旧名称查卡站', entries: [1], release: { cards: 42, project: 'abc1234' } });
  run('restore-pages.js');
  assert.equal(read('out/previous.json').cards, 42);
  for (const url of ['https://ck.ygoh.cc.cd','https://ygo-cards-20k.pages.dev.example.net','http://ygo-cards-20k.pages.dev','https://abc.ygo-cards-20k.pages.dev','https://ygo-cards-20k.pages.dev/path']) {
    env.YGO_PAGES_URL = url;
    assert.throws(() => run('restore-pages.js'), /YGO_PAGES_URL/);
  }
  assert.deepEqual(read('out/changelog.prev.json'),[1]);
});

test('调度触发时跳过无变动发布，手动触发保留强制构建', t => {
  const { env, dir, read, put, run } = fixture(t);
  // 上游仓库提交固定，只验证发布决策。测试不写入任何 Git 仓库。
  writeFileSync(join(dir,'stub.mjs'), `import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    cp.execFileSync = (cmd, args) => {
      if (cmd !== 'git' || args.at(-1) !== 'HEAD') throw new Error('unexpected process');
      return 'abc1234';
    };
    syncBuiltinESMExports();`);
  for (const name of ['YGO_CDB_ROOT','YGO_ARTS_ROOT','YGO_CARD_ASSETS','YGO_SCRIPTS_ROOT']) env[name] = dir;
  env.YGO_PAGES_URL = 'https://ygo-cards-20k.pages.dev';
  env.GITHUB_SHA = 'test';
  delete env.YGO_IMAGE_PACKS;
  mkdirSync(join(dir,'out/raw'), {recursive:true});
  put('out/previous.json',{});
  put('out/raw/original-effects.json',{fetchedAt:'day1', cards:{7:'旧文'}});
  put('out/art-fallback-report.json',{fallback:[]});
  put('wrangler.toml','test');
  run('release-plan.js');
  put('out/previous.json',read('out/build-state.json'));
  put('out/raw/original-effects.json',{fetchedAt:'day2', cards:{7:'旧文'}});
  run('release-plan.js');
  put('out/raw/original-effects.json',{fetchedAt:'day2', cards:{7:'修订旧文'}});
  run('release-plan.js');
  put('out/previous.json',read('out/build-state.json'));
  env.YGO_AUTOMATIC = 'false';
  run('release-plan.js');
  assert.equal(readFileSync(env.GITHUB_OUTPUT,'utf8'),'deploy=true\ndeploy=false\ndeploy=true\ndeploy=true\n');
});
