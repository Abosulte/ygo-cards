import { sign } from 'node:crypto';
import { Buffer } from 'node:buffer';

const workflow = 'daily-update.yml';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

function jwt(env) {
  const now = Math.floor(Date.now() / 1000);
  const message = encode({ alg: 'RS256', typ: 'JWT' }) + '.' +
    encode({ iat: now - 60, exp: now + 300, iss: env.APP_CLIENT_ID });
  const signature = sign('RSA-SHA256', Buffer.from(message), env.APP_PRIVATE_KEY.trim());
  return message + '.' + signature.toString('base64url');
}

async function github(path, token, body) {
  const res = await fetch('https://api.github.com' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'User-Agent': 'ygoh-update-clock',
      'X-GitHub-Api-Version': '2026-03-10',
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`GitHub ${path.split('?')[0]} HTTP ${res.status}`);
  if (res.status !== 204 && !path.endsWith('/dispatches')) return res.json();
}

export async function schedule(env, scheduledTime) {
  const repo = env.TARGET_REPO;
  if (!/^[\w-]+\/[\w-][\w.-]*$/.test(repo) || repo.startsWith('YOUR_OWNER/') ||
      !/^\d+$/.test(env.APP_INSTALLATION_ID) || !env.APP_CLIENT_ID ||
      env.APP_CLIENT_ID === 'YOUR_CLIENT_ID' || !env.APP_PRIVATE_KEY) {
    throw new Error('请配置 GitHub 仓库、App Client ID、安装 ID 和私钥');
  }

  const { token } = await github(`/app/installations/${env.APP_INSTALLATION_ID}/access_tokens`, jwt(env), {
    repositories: [repo.split('/')[1]], permissions: { actions: 'write' },
  });
  if (!token) throw new Error('GitHub App 授权失败');
  const endpoint = `/repos/${repo}/actions/workflows/${workflow}`;
  // 按北京时间划分自然日，避免前一天白天的任务阻止凌晨派发。
  const local = new Date(scheduledTime + 8 * 3600000);
  const backup = local.getUTCHours() >= 5;
  const midnight = local.setUTCHours(-8, 0, 0, 0);
  const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';
  const range = `${iso(midnight)}..${iso(midnight + 86400000 - 1000)}`;
  const { workflow_runs: runs } = await github(`${endpoint}/runs?branch=main&event=workflow_dispatch&created=${range}&per_page=100`, token);
  if (runs.some(run => run.status !== 'completed')) return '已有任务排队或运行中';

  const automatic = runs.filter(run => run.display_title === 'auto-update');
  if (automatic.some(run => run.conclusion === 'success')) return '今日自动检查已成功';
  if (automatic.some(run => run.conclusion === 'cancelled')) return '尊重手动取消';
  if (automatic.length >= (backup ? 2 : 1)) return '本次时段已经触发';
  const firstCheck = midnight + (2 * 60 + 17) * 60000;
  if (backup && runs.some(run => run.conclusion === 'success' &&
      Date.parse(run.created_at) >= firstCheck)) return '已手动补跑成功';

  await github(endpoint + '/dispatches', token, {
    ref: 'main', inputs: { automatic: 'true' },
  });
  return '已提交每日检查';
}

export default {
  async scheduled(event, env) {
    console.log(await schedule(env, event.scheduledTime));
  },
};
