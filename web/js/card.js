// 卡片详情页：主体读静态 JSON，官方数据异步填入。

import {
  api, meta, getJson, bindSearchForm, el, fill, loading, errorBox, cardImage,
} from './common.js';
import { bucketPath } from './images.js';
import { zoomButton } from './viewer.js';
import { translateButtons, errataToText } from './translate.js';
import { officialLinks, wikiLink, mdmLink, yugipediaLinks } from './links.js';

bindSearchForm(document.getElementById('search-form'));

const root = document.getElementById('card-root');
const id = Number(new URLSearchParams(location.search).get('id'));

const LANG_LABEL = {
  sc: '简中（另一版）', ja: '日文', en: '英文', ko: '韩文',
  de: '德文', fr: '法文', es: '西文', it: '意文', pt: '葡文',
};

function namesBlock(card) {
  const rows = [];
  const more = [];
  for (const [key, label] of Object.entries(LANG_LABEL)) {
    const value = card.names?.[key];
    if (!value || (key === 'sc' && value === card.name)) continue;
    const list = ['sc', 'ja', 'en'].includes(key) ? rows : more;
    list.push(el('dt', {}, label), el('dd', {}, value));
  }
  return el('div', {}, [
    rows.length ? el('dl', { class: 'names' }, rows) : null,
    more.length ? el('details', { class: 'more-names' }, [
      el('summary', {}, `其他语言（${more.length / 2}）`),
      el('dl', { class: 'names' }, more),
    ]) : null,
  ]);
}

function statsBlock(card) {
  const bits = [];
  if (card.typeText) bits.push(el('span', {}, [el('span', { class: 'muted' }, '类型 '), el('b', {}, card.typeText)]));
  if (card.attribute) bits.push(el('span', {}, [el('span', { class: 'muted' }, '属性 '), el('b', {}, card.attribute)]));
  if (card.level) bits.push(el('span', {}, [el('span', { class: 'muted' }, '等级 '), el('b', {}, String(card.level))]));
  if (card.rank) bits.push(el('span', {}, [el('span', { class: 'muted' }, '阶级 '), el('b', {}, String(card.rank))]));
  if (card.linkRating) bits.push(el('span', {}, [el('span', { class: 'muted' }, '连接 '), el('b', {}, String(card.linkRating))]));
  if (card.atk !== null && card.atk !== undefined) {
    bits.push(el('span', {}, [el('span', { class: 'muted' }, 'ATK '), el('b', {}, String(card.atk))]));
  }
  if (card.def !== null && card.def !== undefined) {
    bits.push(el('span', {}, [el('span', { class: 'muted' }, 'DEF '), el('b', {}, String(card.def))]));
  }
  if (card.spellTrapIcon) bits.push(el('span', {}, [el('span', { class: 'muted' }, '类型 '), el('b', {}, card.spellTrapIcon)]));
  if (card.series) bits.push(el('span', {}, [el('span', { class: 'muted' }, '字段 '), el('b', {}, card.series.join('、') || '无')]));
  return el('div', { class: 'stat-row' }, bits);
}

function effectBlock(card) {
  const nodes = [];
  if (card.layout === 'pendulum') {
    nodes.push(el('div', { class: 'panel' }, [
      el('h2', {}, `灵摆刻度 ${card.pendulumScale}`),
      el('div', { class: 'effect', html: card.pendulumHtml || '（无灵摆效果）' }),
    ]));
    nodes.push(el('div', { class: 'panel' }, [
      el('h2', {}, '怪兽效果'),
      el('div', { class: 'effect', html: card.descHtml }),
    ]));
  } else {
    nodes.push(el('div', { class: 'panel' }, [
      el('h2', {}, '效果'),
      el('div', { class: 'effect', html: card.descHtml }),
    ]));
  }
  if (card.originalEffect) {
    nodes.push(el('div', { class: 'panel original-effect' }, [
      el('h2', {}, '原效果'),
      el('div', { class: 'effect' }, card.originalEffect),
    ]));
  }
  return nodes;
}

function errataBlock(card) {
  const nodes = [];
  const errata = card.errata ?? [];
  if (errata.length) {
    const sourceUrl = 'https://www.yugioh-card.com/japan/revision/';
    const allText = errata.map(errataToText).join('\n\n');
    const items = [];
    for (const e of errata) {
      items.push(
        el('div', { class: 'small muted' }, `源数 ${e.date}${e.note ? ` · ${e.note}` : ''}`),
        el('h3', {}, '旧文本'),
        el('div', { class: 'effect' }, e.oldText || '（无）'),
        el('h3', {}, '新文本'),
        el('div', { class: 'effect' }, e.newText || '（无）'),
      );
    }
    nodes.push(el('div', { class: 'panel' }, [
      el('div', { class: 'head-row' }, [
        el('h2', {}, '源数信息'),
        el('span', { class: 'small muted' }, el('a', {
          href: sourceUrl, target: '_blank', rel: 'noopener noreferrer',
        }, '官方源数页 ↗')),
      ]),
      translateButtons(allText, el),
      ...items,
    ]));
  }
  for (const r of card.rules ?? []) {
    nodes.push(el('div', { class: 'panel' }, [
      el('div', { class: 'small muted' }, `规则读替 ${r.date}`),
      el('div', { class: 'small' }, r.title),
      r.note && el('div', { class: 'small muted' }, r.note),
    ]));
  }
  return nodes;
}

function packLink(r, lang) {
  if (!r.pid) return r.name || '—';
  const href = `https://www.db.yugioh-card.com/yugiohdb/card_search.action?ope=1&pid=${r.pid}&request_locale=${lang}`;
  return el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, r.name || `卡包 ${r.pid}`);
}

function firstReleasesBlock(first) {
  return ['ocg', 'tcg'].map(key => {
    const r = first?.[key];
    return el('div', {}, [
      el('b', {}, key.toUpperCase() + ' 首发'),
      !r ? '暂无收录记录' : r.error ? '暂时无法读取' : [
        el('time', { datetime: r.date }, r.date),
        r.number && el('span', {}, r.number),
        packLink(r, key === 'ocg' ? 'ja' : 'en'),
      ],
    ]);
  });
}

function scriptBlock(card) {
  if (!card.script) return null;
  const copy = el('button', {
    class: 'tiny',
    type: 'button',
    'aria-live': 'polite',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(card.script.code);
        copy.textContent = '已复制';
      } catch {
        copy.textContent = '复制失败，请手动选择';
      }
      clearTimeout(copy._timer);
      copy._timer = setTimeout(() => { copy.textContent = '复制脚本'; }, 1500);
    },
  }, '复制脚本');
  return el('div', { class: 'panel' }, [
    el('div', { class: 'head-row' }, [el('h2', {}, '脚本'), copy]),
    el('pre', { class: 'script' }, card.script.code),
    el('div', { class: 'small muted', style: 'margin-top:8px' }, [
      '来源：',
      el('a', { href: card.script.url, target: '_blank', rel: 'noopener' }, 'ygopro-scripts（GitHub）'),
    ]),
  ]);
}

function linksBlock(card) {
  const links = [
    wikiLink(card.names?.ja),
    mdmLink(card.names?.en),
    ...yugipediaLinks(card.names?.en, card.names?.ja),
  ].filter(Boolean);
  if (id) links.push({ label: '百鸽', url: `https://ygocdb.com/card/${id}` });

  return el('div', { class: 'panel' }, [
    el('h2', {}, '外部链接'),
    el('div', { class: 'link-grid' }, links.map((l) =>
      el('a', { class: 'tiny', href: l.url, target: '_blank', rel: 'noopener' }, `${l.label} ↗`))),
  ]);
}

function render(card) {
  document.title = `${card.name} · 连锁兔`;

  const caption = [`密码 ${card.id}`];
  if (card.cid) caption.push(` · cid ${card.cid}`);
  if (card.isAlt) {
    caption.push(' · 异画（本体 ', el('a', { href: `/card.html?id=${card.alias}` }, String(card.alias)), '）');
  }

  const img = cardImage(card.id, 'hd', {
    alt: card.name, width: 600, height: 874,
    onload: () => { zoom.disabled = false; },
    onerror: () => zoom.replaceWith(el('div', { class: 'notice' }, '卡图暂时不可用。')),
  });
  const zoom = zoomButton(img);
  const art = el('div', { class: 'art' }, [
    zoom,
    el('div', { class: 'small muted art-caption' }, caption),
  ]);

  const firstSlot = el('div', { class: 'first-releases' }, '正在读取首发卡包…');

  const right = el('div', { class: 'col-right' }, [
    el('h1', {}, card.name),
    namesBlock(card),
    statsBlock(card),
    ...effectBlock(card),
    Boolean(card.cid) && el('section', { class: 'panel', 'aria-label': '首发卡包与官方链接' }, [
      firstSlot,
      el('div', { class: 'link-grid official-links' }, officialLinks(card.cid).map(({ label, url }) =>
        el('a', { class: 'tiny', href: url, target: '_blank', rel: 'noopener noreferrer' }, label + ' ↗'))),
    ]),
    ...errataBlock(card),
    scriptBlock(card),
  ]);

  fill(root, el('div', { class: 'detail' }, [art, right, linksBlock(card)]));
  if (card.cid) {
    getJson(api(`/official/${card.cid}`))
      .then(({ firstReleases }) => fill(firstSlot, firstReleasesBlock(firstReleases)))
      .catch(() => fill(firstSlot, '首发卡包暂时无法读取'));
  }
}

async function main() {
  if (!Number.isInteger(id) || id <= 0) {
    fill(root, el('div', { class: 'panel' }, '地址里缺少有效的卡片密码。'));
    return;
  }
  fill(root, loading('加载卡片…'));
  try {
    const card = meta.bundled
      ? (await getJson(bucketPath(id)))[id]
      : await getJson(`${meta.dataBase}/cards/${id}.json`);
    if (!card) throw new Error('没有这张卡');
    render(card);
  } catch (err) {
    fill(root, errorBox(err));
  }
}

main();
