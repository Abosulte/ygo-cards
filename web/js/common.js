import { imageUrl, imagePackPath, extractWebP, thumbnailIndex } from './images.js';

export const meta = await (async () => {
  try {
    const res = await fetch('/meta.json');
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    // 本地开发时 out/dist 还没构建好也要能开页面
    return { apiBase: '/api', dataBase: '/data', imgBase: '/img', counts: {} };
  }
})();

export const api = (path) => `${meta.apiBase}${path}`;

const pendingPacks = new Map();
const recentThumbs = new Map();
const packedImages = new Set();
let thumbs;

export function loadThumbnails() {
  if (!meta.thumbIndex) return;
  return thumbs ??= getJson(meta.thumbIndex).then(thumbnailIndex).catch(error => {
    thumbs = undefined;
    throw error;
  });
}

async function unpack(img) {
  const id = Number(img.dataset.card);
  try {
    const size = img.dataset.size;
    const path = imagePackPath(id, size, size === 'thumb' ? await loadThumbnails() : undefined);
    if (!recentThumbs.has(path) && !pendingPacks.has(path)) {
      const data = fetch(path, { priority: img.fetchPriority || 'auto' }).then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      }).then(buffer => {
        // 滚动时同包卡片可能分批进入视口，只保留约一页缩略图包。
        if (size === 'thumb' && meta.thumbIndex) {
          if (recentThumbs.size >= 28) recentThumbs.delete(recentThumbs.keys().next().value);
          recentThumbs.set(path, buffer);
        }
        return buffer;
      }).finally(() => pendingPacks.delete(path));
      pendingPacks.set(path, data);
    }
    const buffer = recentThumbs.get(path) ?? await pendingPacks.get(path);
    if (img.isConnected) img.src = URL.createObjectURL(extractWebP(buffer, id));
  } catch (error) {
    console.warn('卡图读取失败', id, error.message);
    img.dispatchEvent(new Event('error'));
  }
}

const lazy = meta.imagePacks && 'IntersectionObserver' in window && new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    lazy.unobserve(entry.target);
    unpack(entry.target);
  }
}, { rootMargin: '350px' });

if (meta.imagePacks) {
  // 保留在屏幕上的 Blob URL 供右键另存，换页、换卡后才释放。
  new MutationObserver(() => {
    for (const img of packedImages) {
      if (img.isConnected) continue;
      if (lazy) lazy.unobserve(img);
      if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
      packedImages.delete(img);
    }
  }).observe(document.body, { childList: true, subtree: true });
}

export function cardImage(id, size, attrs) {
  if (!meta.imagePacks) return el('img', { ...attrs, src: imageUrl(meta, id, size) });
  const img = el('img', { ...attrs, dataset: { card: id, size } });
  packedImages.add(img);
  if (lazy && attrs.loading === 'lazy') lazy.observe(img);
  else unpack(img);
  return img;
}

/** 调接口并解析 JSON；网络层失败自动重试一次，HTTP 错误直接抛出可读信息。 */
export async function getJson(url, priority = 'auto') {
  const options = { headers: { Accept: 'application/json' }, priority };
  let res;
  try {
    res = await fetch(url, options);
  } catch (err) {
    if (err.name === 'TypeError') {
      res = await fetch(url, options);
    } else {
      throw err;
    }
  }
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON 响应 */ }
  if (!res.ok) throw new Error(data?.error ?? `请求失败（${res.status}）`);
  if (data === null) throw new Error('返回的数据不是有效 JSON');
  return data;
}

export function bindSearchForm(form) {
  const input = form.querySelector('input[name="q"]');
  input.setAttribute('aria-label', '搜索卡片，支持多语言');
  const narrow = matchMedia('(max-width: 389px)');
  const fullHint = input.placeholder;
  const setHint = () => { input.placeholder = narrow.matches ? '卡名 / 效果 / 密码 / CID' : fullHint; };
  setHint();
  narrow.addEventListener('change', setHint);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    location.href = q ? `/?q=${encodeURIComponent(q)}` : '/';
  });
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [children].flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function fill(node, ...children) {
  node.replaceChildren(...children.flat(Infinity).filter(Boolean));
  return node;
}

export const loading = (text = '加载中…') => el('div', { class: 'skeleton' }, [el('span', { class: 'spin' }, '◐ '), text]);
export const errorBox = (err) => {
  const msg = err?.message ?? String(err);
  const text = /NetworkError|Failed to fetch|网络/i.test(msg)
    ? '连接失败，请检查网络后重试'
    : `出错了：${msg}`;
  return el('div', { class: 'notice' }, text);
};

/** 攻守展示：-1 是 ?，-2 是 ∞。 */
function statText(value) {
  if (value === -1) return '?';
  if (value === -2) return '∞';
  return String(value);
}

export function cardSummary(card) {
  const parts = [card.type_text];
  if (card.type_bits & 1) {
    // 连接怪兽的 def 是连接箭头位图。
    const defense = card.type_bits & 0x4000000 ? `LINK-${card.level}` : `DEF ${statText(card.def)}`;
    parts.push(`ATK ${statText(card.atk)} / ${defense}`);
  }
  return parts.filter(Boolean).join(' · ');
}
