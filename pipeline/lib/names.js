// 卡名归一化匹配与效果文本「」链接化。

import { decodeEntities } from '../../shared/official-parse.js';

function nameKey(name) {
  return decodeEntities(String(name ?? ''))
    .normalize('NFKC')
    .replace(/[\s　]+/g, '')
    .replace(/[－—–‐‑‒―ー·・‧∙•]/g, '-')
    .toLowerCase();
}

// 异画与本体同名，因此一个名称可对应多个 ID。
export function buildNameIndex(entries) {
  const index = new Map();
  for (const { id, names } of entries) {
    for (const name of names) {
      if (!name) continue;
      const key = nameKey(name);
      if (!key) continue;
      const list = index.get(key);
      if (list) { if (!list.includes(id)) list.push(id); }
      else index.set(key, [id]);
    }
  }
  return index;
}

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 把效果文本里的「卡名」变成链接。
 * - 精确命中唯一卡 → 直达该卡；
 * - 命中多张（异画/同名）→ 取 ID 最小的那张；
 * - 不是卡名（如「青眼」这种系列词）→ 跳到搜索结果页，保留「搜词组」的能力。
 */
export function linkifyDesc(desc, nameIndex, selfId) {
  const escaped = escapeHtml(desc);
  return escaped.replace(/「([^「」]{1,60})」/g, (whole, inner) => {
    const hits = nameIndex.get(nameKey(inner));
    if (!hits?.length) {
      return `「<a class="kw" href="/?q=${encodeURIComponent(decodeEntities(inner))}">${inner}</a>」`;
    }
    const target = hits.length === 1 ? hits[0] : Math.min(...hits);
    if (target === selfId) return whole;
    return `「<a class="kw" href="/card.html?id=${target}">${inner}</a>」`;
  });
}
