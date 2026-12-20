import { staticSearch } from './static-search.js';

import { api, getJson, bindSearchForm, el, fill, loading, errorBox, cardImage, cardSummary, meta, loadThumbnails } from './common.js';

const form = document.getElementById('search-form');
const input = form.querySelector('input[name="q"]');
const home = document.getElementById('home');
const searchView = document.getElementById('search-view');
const sortSelect = document.getElementById('sort');
const kindSelect = document.getElementById('kind');
const altCheck = document.getElementById('alt');
const summary = document.getElementById('summary');
const results = document.getElementById('results');
const pager = document.getElementById('pager');
const KIND_LABEL = { monster: '怪兽', spell: '魔法', trap: '陷阱' };

bindSearchForm(form);

const params = new URLSearchParams(location.search);
const state = {
  q: (params.get('q') ?? '').trim().slice(0, 128),
  page: /^[1-9]\d{0,3}$/.test(params.get('page')) ? Number(params.get('page')) : 1,
  sort: params.get('sort') ?? 'relevance',
  kind: Object.hasOwn(KIND_LABEL, params.get('kind')) ? params.get('kind') : '',
  alt: params.get('alt') === '1',
};

// 慢网下用户可能在模块加载完成前就开始输入。
if (!input.value) input.value = state.q;
sortSelect.value = state.sort;
kindSelect.value = state.kind;
altCheck.checked = state.alt;

if (!state.q) {
  if (matchMedia('(pointer: fine)').matches && document.activeElement === document.body) input.focus();
  searchView.hidden = true;
  home.hidden = false;
  const c = meta.counts ?? {};
  const stat = document.getElementById('home-stat');
  if (stat) {
    stat.textContent = c.cards
      ? `当前卡库 ${c.cards.toLocaleString('zh-CN')} 张卡片 · 数据更新于 ${meta.builtAt ? new Date(meta.builtAt).toLocaleDateString('zh-CN') : '—'}`
      : '';
  }

  const cardHost = document.getElementById('home-card');
  const change = document.getElementById('change-card');
  Promise.all([import('./random-card.js'), getJson('/random-cards.json', 'low')]).then(([{ randomCard }, pool]) => {
    if (!Array.isArray(pool) || !pool.length) throw new Error('卡池为空');
    let previous;
    try { previous = Number(sessionStorage.getItem('ygo:last-card')); } catch {}
    function draw() {
      const card = randomCard(pool, previous);
      previous = card.id;
      try { sessionStorage.setItem('ygo:last-card', previous); } catch {}
      const status = el('span', { class: 'muted small' }, '卡图加载中…');
      const img = cardImage(card.id, 'hd', {
        alt: card.name, width: 420, height: 612, fetchpriority: 'low', decoding: 'async', hidden: true,
        onload: () => { status.remove(); img.hidden = false; },
        onerror: () => { status.textContent = '卡图加载失败，请换一张'; },
      });
      fill(cardHost, el('a', { class: 'home-card', href: `/card.html?id=${card.id}` }, [
        el('span', { class: 'home-art' }, [status, img]),
        el('span', { class: 'home-card-name' }, card.name),
      ]));
    }
    draw();
    change.hidden = pool.length < 2;
    change.addEventListener('click', draw);
    window.addEventListener('pageshow', event => { if (event.persisted) draw(); });
  }).catch(() => fill(cardHost, el('div', { class: 'muted' }, '随机卡片暂时无法加载，仍可正常搜索')));
} else {
  home.hidden = true;
  searchView.hidden = false;
}

function pushUrl() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.page > 1) p.set('page', String(state.page));
  if (state.sort !== 'relevance') p.set('sort', state.sort);
  if (state.kind) p.set('kind', state.kind);
  if (state.alt) p.set('alt', '1');
  const qs = p.toString();
  history.replaceState(null, '', qs ? `/?${qs}` : '/');
}

function cardTile(card) {
  const badges = [];
  if (card.alt_count > 0) badges.push(el('span', { class: 'badge' }, `异画 ×${card.alt_count}`));
  if (card.errata_count > 0) badges.push(el('span', { class: 'badge warn' }, '源数'));

  return el('a', { class: 'card-item', href: `/card.html?id=${card.id}` }, [
    cardImage(card.id, 'thumb', {
      alt: card.name,
      loading: 'lazy',
      width: 280,
      height: 408,
      onerror: (e) => { e.currentTarget.style.visibility = 'hidden'; },
    }),
    el('div', { class: 'meta' }, [
      el('div', { class: 'name' }, card.name),
      el('div', { class: 'sub' }, cardSummary(card)),
      badges.length ? el('div', { class: 'badges' }, badges) : null,
    ]),
  ]);
}

function renderPager(total, pageSize) {
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return fill(pager);

  const go = page => {
    if (page === state.page) return;
    state.page = page;
    window.scrollTo(0, 0);
    load();
  };
  const btn = (label, page, disabled = false) => el('button', {
    onclick: () => go(page),
    disabled,
  }, label);

  const nodes = [];
  const window_ = 2;
  const from = Math.max(1, state.page - window_);
  const to = Math.min(pages, state.page + window_);
  if (from > 1) nodes.push(btn('1', 1), el('span', { class: 'muted' }, '…'));
  for (let p = from; p <= to; p++) {
    nodes.push(el('button', {
      class: p === state.page ? 'primary' : '',
      onclick: () => go(p),
    }, String(p)));
  }
  if (to < pages) nodes.push(el('span', { class: 'muted' }, '…'), btn(String(pages), pages));
  const jump = el('select', {
    class: 'page-jump', 'aria-label': '跳转到页码',
    onchange: e => go(Number(e.target.value)),
  }, Array.from({ length: pages }, (_, i) =>
    el('option', { value: i + 1, selected: i + 1 === state.page }, `${i + 1} / ${pages}`)));
  fill(pager, btn('上一页', state.page - 1, state.page <= 1),
    el('div', { class: 'page-numbers' }, nodes), jump,
    btn('下一页', state.page + 1, state.page >= pages));
}

const lookup = staticSearch(meta.searchVersion, getJson);
let latest = 0;
async function load() {
  loadThumbnails()?.catch(() => {}); // 与检索并行预取，失败时由 unpack 重试。
  const request = ++latest;
  pushUrl();
  fill(results, loading('搜索中…'));
  fill(pager);
  summary.textContent = '';

  try {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    p.set('page', String(state.page));
    p.set('sort', state.sort);
    if (state.kind) p.set('kind', state.kind);
    if (state.alt) p.set('alt', '1');
    const local = await lookup({ ...state }).catch(() => null);
    if (request !== latest) return;
    const data = local ?? await getJson(`${api('/search')}?${p}`).catch(err => {
      if (!meta.searchVersion || request !== latest) throw err;
      return lookup({ ...state }, true);
    });
    if (request !== latest) return;
    state.page = data.page;
    if (!data.items.length && data.total && state.page > 1) {
      state.page = 1;
      return load();
    }
    const kindLabel = state.kind ? `（仅${KIND_LABEL[state.kind]}卡）` : '';
    const notice = data.fallback ? '全文检索暂不可用，当前仅匹配中文卡名和卡片密码。' : '';

    if (!data.items.length) {
      summary.textContent = notice + (state.q ? `「${state.q}」没有找到卡片${kindLabel}` : '没有卡片');
      fill(results, el('div', { class: 'panel muted' }, [
        state.q
          ? (data.fallback ? '可试试完整卡名或 8 位密码。' : '换个关键词试试：卡名、效果里的词、8 位密码，或官方 cid。')
          : '输入关键词开始搜索。',
      ]));
      return;
    }

    summary.textContent = notice + (state.q
      ? `「${data.query}」找到 ${data.total} 张${data.showAlt ? '' : '（同名异画已折叠）'}${kindLabel}`
      : `共 ${data.total} 张${kindLabel}`);

    fill(results, el('div', { class: 'grid' }, data.items.map(cardTile)));
    renderPager(data.total, data.pageSize);
  } catch (err) {
    if (request === latest) fill(results, errorBox(err));
  }
}

sortSelect.addEventListener('change', () => {
  state.sort = sortSelect.value;
  state.page = 1;
  load();
});
kindSelect.addEventListener('change', () => {
  state.kind = kindSelect.value;
  state.page = 1;
  load();
});
altCheck.addEventListener('change', () => {
  state.alt = altCheck.checked;
  state.page = 1;
  load();
});

if (state.q) load();
