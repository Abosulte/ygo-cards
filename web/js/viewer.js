import { el } from './common.js';

export function zoomButton(img) {
  return el('button', {
    class: 'art-card', disabled: true, 'aria-label': '放大查看' + img.alt, 'aria-haspopup': 'dialog',
    onclick: () => openViewer(img),
  }, img);
}

function openViewer(img) {
  const image = el('img', { src: img.src, alt: img.alt, draggable: 'false' });
  const stage = el('div', { class: 'viewer-stage' }, image);
  const reset = el('button', { title: '适应屏幕', 'aria-label': '重置缩放', onclick: fit });
  const dialog = el('dialog', { class: 'viewer', 'aria-label': img.alt + '高清卡图' }, [
    stage,
    el('div', { class: 'viewer-tools' }, [
      el('button', { 'aria-label': '缩小', onclick: () => zoom(1 / 1.25) }, '−'),
      reset,
      el('button', { 'aria-label': '放大', onclick: () => zoom(1.25) }, '+'),
      el('button', { 'aria-label': '关闭', onclick: () => dialog.close() }, '×'),
    ]),
  ]);
  let scale, x, y;
  const clamp = (n, limit) => Math.max(-limit, Math.min(limit, n));
  function draw() {
    x = clamp(x, Math.max(0, (image.offsetWidth * scale - stage.clientWidth) / 2));
    y = clamp(y, Math.max(0, (image.offsetHeight * scale - stage.clientHeight) / 2));
    image.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    reset.textContent = Math.round(scale * 100) + '%';
  }
  function fit() {
    scale = 1;
    x = y = 0;
    draw();
  }
  // 保持光标或双指中心下的图像位置，单指移动时只平移。
  function zoom(factor, from = { x: 0, y: 0 }, to = from) {
    const next = Math.min(6, Math.max(0.5, scale * factor));
    x = to.x + (x - from.x) * next / scale;
    y = to.y + (y - from.y) * next / scale;
    scale = next;
    draw();
  }
  function point(e) {
    const box = stage.getBoundingClientRect();
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
  }
  dialog.addEventListener('wheel', e => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)), point(e));
  }, { passive: false });

  const pointers = new Map();
  let dismiss = false;
  function gesture() {
    const [a, b = a] = pointers.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  stage.onpointerdown = e => {
    if (e.button !== 0 || pointers.size >= 2) return;
    dismiss = !pointers.size && e.target === stage;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, point(e));
  };
  stage.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return;
    const before = gesture();
    pointers.set(e.pointerId, point(e));
    const after = gesture();
    if (before.x !== after.x || before.y !== after.y) dismiss = false;
    zoom(before.distance ? after.distance / before.distance : 1, before, after);
  };
  stage.onpointerup = e => {
    if (pointers.delete(e.pointerId) && dismiss) dialog.close();
  };
  stage.onlostpointercapture = e => pointers.delete(e.pointerId);

  document.body.append(dialog);
  dialog.showModal();
  fit();
  window.addEventListener('resize', fit);
  dialog.onclose = () => {
    window.removeEventListener('resize', fit);
    dialog.remove();
  };
}
