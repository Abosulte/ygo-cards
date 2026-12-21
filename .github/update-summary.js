import { loadSnapshot } from '../pipeline/lib/snapshot.js';

const status = { success: '成功', failure: '失败', skipped: '跳过', cancelled: '已取消' };
const sources = {
  cdb: '卡库', arts: '插画', scripts: '卡片脚本', renderer: '渲染器',
  project: '项目代码', images: '卡图配置', target: '部署配置', snapshot: '原效果或备用插画',
};

export function summary(env, state, previous, counts) {
  const pages = Boolean(env.YGO_PAGES_URL);
  const automatic = env.YGO_AUTOMATIC === 'true';
  const result = env.PUBLISH === 'success' ? '已部署生产站'
    : env.DEPLOY === 'false' ? '无变化，跳过发布' : '未完成部署';
  const lines = [
    `## 每日更新${status[env.STATUS]} · ${result}`,
    '',
    `${automatic ? '自动调度' : '手动触发'} · ${pages ? 'Pages 单站' : 'Pages + R2'}`,
    '',
  ];
  if (state) {
    const changes = state.changed.split(',').map(key => sources[key]).filter(Boolean);
    lines.push(`**版本变动**　${changes.join('、') || '无'}`, '');
  }
  const number = value => Number.isSafeInteger(value) ? value : '—';
  if (counts || previous?.cards != null) {
    lines.push('| 卡库 | 卡片总数 | 缺图数 |', '| --- | ---: | ---: |');
    if (previous?.cards != null) lines.push(`| 上次发布 | ${number(previous.cards)} | ${number(previous.missingArt)} |`);
    if (counts) lines.push(`| 本次构建 | ${number(counts.cards)} | ${number(counts.missingArt)} |`);
    lines.push('');
  }
  const stages = [
    ['检查版本', env.PLAN], ['构建并验证', env.BUILD],
    [pages ? null : '上传卡图', env.UPLOAD], ['导入搜索库并部署', env.PUBLISH],
    [pages ? '保存渲染缓存' : '保存 R2 状态', env.SAVE],
  ];
  lines.push('| 步骤 | 结果 |', '| --- | --- |');
  for (const [name, outcome] of stages) {
    if (!name) continue;
    lines.push(`| ${name} | ${status[outcome] ?? '未执行'} |`);
  }
  return lines.join('\n');
}

if (import.meta.main) {
  const read = file => loadSnapshot('out/' + file + '.json').catch(() => {
    console.error(`无法读取 ${file}.json，略过对应统计`);
    return null;
  });
  const meta = process.env.DEPLOY === 'true' && await read('dist/meta');
  console.log(summary(process.env, await read('build-state'), await read('previous'), meta?.counts));
}
