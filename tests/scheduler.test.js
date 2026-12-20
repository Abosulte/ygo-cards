import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { schedule } from '../scheduler/index.js';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  TARGET_REPO: 'sample/ygo-cards', APP_INSTALLATION_ID: '42', APP_CLIENT_ID: 'Iv123',
  APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }),
};
const morning = Date.parse('2026-05-10T02:17:00+08:00');
const backup = Date.parse('2026-05-10T05:17:00+08:00');
const done = conclusion => ({ display_title: 'auto-update', status:'completed', conclusion });

function mockGitHub(t, runs, status=200) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const u = new URL(url);
    assert.equal(u.origin,'https://api.github.com');
    assert.equal(opts.redirect,'manual');
    calls.push(u.pathname);
    if (u.pathname === '/app/installations/42/access_tokens') {
      const [head, body, signature] = opts.headers.Authorization.slice(7).split('.');
      assert.ok(verify('RSA-SHA256',Buffer.from(head+'.'+body), publicKey, Buffer.from(signature,'base64url')));
      const claims = JSON.parse(Buffer.from(body,'base64url'));
      assert.equal(claims.iss,env.APP_CLIENT_ID);
      assert.ok(claims.exp > Date.now()/1000 && claims.exp <= Date.now()/1000 + 600);
      assert.deepEqual(JSON.parse(opts.body),{repositories:['ygo-cards'], permissions:{actions:'write'}});
      return Response.json({token:'temporary'});
    }
    assert.equal(opts.headers.Authorization,'Bearer temporary');
    assert.ok(u.pathname.startsWith('/repos/sample/ygo-cards/actions/workflows/daily-update.yml/'));
    if (u.pathname.endsWith('/runs')) {
      assert.equal(u.searchParams.get('created'),'2026-05-09T16:00:00Z..2026-05-10T15:59:59Z');
      assert.equal(u.searchParams.get('branch'),'main');
      return Response.json({workflow_runs:runs},{status});
    }
    assert.ok(u.pathname.endsWith('/dispatches'));
    assert.equal(opts.method,'POST');
    assert.deepEqual(JSON.parse(opts.body), {ref:'main',inputs:{automatic:'true'}});
    return new Response(null,{status:204});
  });
  return calls;
}

test('定时器限制到单库 Actions，正常派发、首轮漏跑和失败补跑均可用', async t => {
  const runs = [];
  const calls = mockGitHub(t,runs);
  await schedule(env,morning);
  await schedule(env,backup);
  runs.push(done('failure'));
  await schedule(env,backup);
  assert.equal(calls.filter(path=>path.endsWith('/dispatches')).length,3);
});

test('今日已成功、排队、取消、重复或已人工补跑时不再派发', async t => {
  const runs = [];
  const calls = mockGitHub(t,runs);
  for(const data of [[done('success')],[done('cancelled')],[{status:'queued'}],[{status:'in_progress'}],
    [done('failure'),done('failure')],[{...done('success'),display_title:'manual-update',created_at:'2026-05-10T03:00:00+08:00'}]]) {
    runs.splice(0,runs.length,...data);
    await schedule(env,backup);
  }
  runs.splice(0,runs.length,done('failure'));
  await schedule(env,morning);
  assert.equal(calls.some(path=>path.endsWith('/dispatches')),false);
});

test('北京时间凌晨首轮前的手动任务不阻止漏跑补偿', async t => {
  const calls = mockGitHub(t, [{...done('success'),display_title:'manual-update',created_at:'2026-05-10T02:16:59+08:00'}]);
  await schedule(env,backup);
  assert.equal(calls.filter(path=>path.endsWith('/dispatches')).length,1);
});

test('调度配置不全或 GitHub 查询失败时停止，错误不包含凭据', async t => {
  const calls = mockGitHub(t,[],403);
  await assert.rejects(schedule({...env, APP_PRIVATE_KEY:''},morning),/请配置/);
  assert.equal(calls.length,0);
  await assert.rejects(schedule(env,morning),err=>err.message.endsWith('HTTP 403') && !err.message.includes('temporary'));
  assert.equal(calls.length,2);
});
