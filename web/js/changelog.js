// 更新历史页：读 /changelog.json，渲染时间线（参考 get-deck changelog 的条目结构）。

import { getJson, bindSearchForm, el, fill, errorBox } from './common.js';

bindSearchForm(document.getElementById('search-form'));

const root = document.getElementById('changelog-root');

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function render(data) {
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  if (!entries.length) {
    fill(root, el('div', { class: 'panel muted' }, '还没有更新历史记录。'));
    return;
  }

  const head = el('div', { class: 'changelog-head' }, [
    el('h1', {}, '更新历史'),
    el('p', { class: 'muted' }, `卡库与卡图随上游数据源自动更新，共 ${entries.length} 条记录。`),
  ]);

  const items = entries.map((e) => {
    const src = e.sources ?? {};
    const srcBits = [src.cdb && `卡库 ${src.cdb}`, src.arts && `卡图 ${src.arts}`, src.scripts && `脚本 ${src.scripts}`].filter(Boolean);
    return el('article', { class: 'changelog-item' }, [
      el('div', { class: 'changelog-date' }, fmtDate(e.date)),
      el('div', { class: 'changelog-title' }, [
        e.title || '卡库数据更新',
        e.version ? el('span', { class: 'changelog-tag' }, e.version) : null,
      ]),
      el('ul', {}, (e.changes ?? []).map((c) => el('li', {}, c))),
      srcBits.length ? el('div', { class: 'muted small' }, `上游版本：${srcBits.join(' · ')}`) : null,
    ]);
  });

  fill(root, head, ...items);
}

try {
  render(await getJson('/changelog.json'));
} catch (err) {
  fill(root, errorBox(err));
}
