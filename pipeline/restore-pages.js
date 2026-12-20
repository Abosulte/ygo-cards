import { mkdir, writeFile } from 'node:fs/promises';

const url = new URL(process.env.YGO_PAGES_URL);
const production = url.hostname === 'ck.ygoh.cc.cd' || /^[a-z0-9-]+\.pages\.dev$/.test(url.hostname);
if (url.protocol !== 'https:' || !production ||
    url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
  throw new Error('YGO_PAGES_URL 请填写 https://ck.ygoh.cc.cd 或原始生产地址 https://项目名.pages.dev');
}
if (process.env.YGO_IMG_BASE && process.env.YGO_IMG_BASE !== '/img') throw new Error('单站模式请移除 YGO_IMG_BASE');
let previous = {};
let history = [];
if (process.env.INITIALIZE === 'true' && process.env.YGO_AUTOMATIC !== 'true' && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
  console.log('初始化空站，不读取旧版历史');
} else {
  const response = await fetch(new URL(`/changelog.json?run=${Date.now()}`, url), {
    redirect: 'error', signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`站点历史读取失败 HTTP ${response.status}，仅空站首次运行请勾选 initialize`);
  const data = await response.json();
  const legacy = /^.{3}查卡站$/u.test(data.site) && data.release?.project;
  if (!Array.isArray(data.entries) || (data.site !== '连锁兔' && !legacy)) throw new Error('站点更新历史格式错误');
  previous = data.release ?? {};
  history = data.entries;
}
await mkdir('out', { recursive: true });
await writeFile('out/previous.json', JSON.stringify(previous));
await writeFile('out/changelog.prev.json', JSON.stringify(history));
