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
    el('p', { class: 'muted' }, `仅记录卡片数据变动，共 ${entries.length} 条记录。`),
  ]);

  const items = entries.map((e, i) => {
    const cards = e.counts.cards;
    const previous = entries[i + 1];
    const delta = previous ? cards - previous.counts.cards : 0;
    const change = delta ? ` · ${delta > 0 ? '净增' : '净减'} ${Math.abs(delta)} 张` : previous ? ' · 卡片资料修订' : '';
    return el('article', { class: 'changelog-item' }, [
      el('div', { class: 'changelog-date' }, fmtDate(e.date)),
      el('div', { class: 'changelog-title' }, [
        `卡库共 ${cards.toLocaleString('zh-CN')} 张${change}`,
        e.sources.cdb && el('span', { class: 'changelog-tag' }, e.sources.cdb),
      ]),
    ]);
  });

  fill(root, head, ...items);
}

try {
  render(await getJson('/changelog.json'));
} catch (err) {
  fill(root, errorBox(err));
}
