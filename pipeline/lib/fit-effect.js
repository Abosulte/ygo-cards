// 简中效果框使用 1394 × 2031 的原始画布坐标，给分隔线和外框留出空隙。
export function fitCardEffects(card) {
  const bottom = card.data.showBattleStats ? 1841 : 1904;
  fitEffect(card.cardTextNode, bottom - card.cardTextNode.y);
  if (card.data.cardLayout === 'pendulum') fitEffect(card.pendulumEffectNode);
}

export function fitEffect(node, available = node.height) {
  const { width, lineHeight, bounds } = node;
  const height = Math.min(available, node.height);
  if (!node.text || (bounds.height <= height && bounds.width <= width && node.lastSegmentScaleX >= 0.8)) return;

  // 用原字体的实际换行结果试排所有段落。字形宽高比至少 80%，行距至少为原来的 91%。
  let best;
  for (let percent = 100; percent >= 40; percent--) {
    const x = percent / 100;
    node.width = width / x;
    const natural = node.measureLayoutHeight(1);
    const y = Math.min(1, x / 0.8, height / (natural * 0.91));
    if (y >= x && (!best || y > best.y)) {
      best = { x, y, spacing: Math.min(1, height / (natural * y)) };
    }
    if (best && x / 0.8 <= best.y) break;
  }
  if (!best) throw new Error('效果文本过长，无法在可读字号内排版');

  // 禁用渲染器的末段单独压缩，统一应用试排结果。
  node.set({
    width: width / best.x, height: 0, scaleX: best.x, scaleY: best.y,
    lineHeight: lineHeight * best.spacing,
  });
  if (node.bounds.height > height + 0.01 || node.bounds.width > width + 0.01) {
    throw new Error('效果文本超出卡框');
  }
}
