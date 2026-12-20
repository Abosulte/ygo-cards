// cards.cdb 的位域解码与文本规范化。
// datas 表把大量信息压在几个整数字段里，texts.desc 里灵摆卡是拼出来的，
// 这里统一还原成前端可直接用的结构。

export const T = {
  MONSTER: 0x1, SPELL: 0x2, TRAP: 0x4,
  NORMAL: 0x10, EFFECT: 0x20, FUSION: 0x40, RITUAL: 0x80,
  TRAPMONSTER: 0x100, SPIRIT: 0x200, UNION: 0x400, GEMINI: 0x800,
  TUNER: 0x1000, SYNCHRO: 0x2000, TOKEN: 0x4000,
  QUICK: 0x10000, CONTINUOUS: 0x20000, EQUIP: 0x40000, FIELD: 0x80000, COUNTER: 0x100000,
  FLIP: 0x200000, TOON: 0x400000, XYZ: 0x800000,
  PENDULUM: 0x1000000, SPSUMMON: 0x2000000, LINK: 0x4000000,
};

export const RACE = {
  0x1: '战士', 0x2: '魔法师', 0x4: '天使', 0x8: '恶魔', 0x10: '不死', 0x20: '机械',
  0x40: '水', 0x80: '炎', 0x100: '岩石', 0x200: '鸟兽', 0x400: '植物', 0x800: '昆虫',
  0x1000: '雷', 0x2000: '龙', 0x4000: '兽', 0x8000: '兽战士', 0x10000: '恐龙',
  0x20000: '鱼', 0x40000: '海龙', 0x80000: '爬虫类', 0x100000: '念动力', 0x200000: '幻神兽',
  0x400000: '创造神', 0x800000: '幻龙', 0x1000000: '电子界', 0x2000000: '幻想魔',
};

export const ATTRIBUTE = {
  0x1: '地', 0x2: '水', 0x4: '炎', 0x8: '风', 0x10: '光', 0x20: '暗', 0x40: '神',
};

// 连接标记存在 def 字段里。值 → yugioh-card 的 linkArrows 编号
// （1 上、2 右上、3 右、4 右下、5 下、6 左下、7 左、8 左上）
export const LINK_ARROW = {
  0x80: 1, 0x100: 2, 0x20: 3, 0x4: 4, 0x2: 5, 0x1: 6, 0x8: 7, 0x40: 8,
};

const MONSTER_KIND = [
  [T.LINK, '连接'], [T.XYZ, '超量'], [T.SYNCHRO, '同调'], [T.FUSION, '融合'],
  [T.RITUAL, '仪式'], [T.TOKEN, '衍生物'],
];
const MONSTER_TRAIT = [
  [T.SPIRIT, '灵魂'], [T.UNION, '同盟'], [T.GEMINI, '二重'], [T.TUNER, '调整'],
  [T.FLIP, '反转'], [T.TOON, '卡通'], [T.SPSUMMON, '特殊召唤'],
];
const SPELL_TRAP_ICON = [
  [T.RITUAL, '仪式'], [T.QUICK, '速攻'], [T.CONTINUOUS, '永续'],
  [T.EQUIP, '装备'], [T.FIELD, '场地'], [T.COUNTER, '反击'],
];

const has = (type, bit) => (type & bit) !== 0;

/** 怪兽的类型标签，按「主类型 / 特性 / 灵摆」的固定顺序拼接。 */
export function monsterTypeLabels(type) {
  const labels = [];
  for (const [bit, label] of MONSTER_KIND) if (has(type, bit)) { labels.push(label); break; }
  for (const [bit, label] of MONSTER_TRAIT) if (has(type, bit)) labels.push(label);
  if (has(type, T.PENDULUM)) labels.push('灵摆');
  if (has(type, T.EFFECT)) labels.push('效果');
  else if (has(type, T.NORMAL) && !has(type, T.TOKEN)) labels.push('通常');
  return labels;
}

export function spellTrapIcon(type) {
  for (const [bit, label] of SPELL_TRAP_ICON) if (has(type, bit)) return label;
  return '';
}

/** 「龙族/通常」「电子界族/连接/效果」这样的类型行。 */
export function monsterTypeLine(type, race) {
  const raceText = RACE[race];
  if (!raceText) return monsterTypeLabels(type).join('/');
  return `${raceText}族/${monsterTypeLabels(type).join('/')}`;
}

export function raceText(race) {
  return RACE[race] ?? '';
}

export function attributeText(attribute) {
  return ATTRIBUTE[attribute] ?? '';
}

export function linkArrows(def) {
  const arrows = [];
  for (const [bit, index] of Object.entries(LINK_ARROW)) {
    if (def & Number(bit)) arrows.push(index);
  }
  return arrows.sort((a, b) => a - b);
}

/**
 * 拆解效果文本。
 *
 * cdb 里的换行是 \r\n，渲染器只认 \n，\r 会破坏它的段落末行对齐判断，
 * 所以这里先统一成 \n。
 *
 * 灵摆卡的原始格式：
 *   ←4 【灵摆】 4→\n<灵摆效果>\n【怪兽效果】<怪兽效果>
 *   （通常灵摆是【怪兽描述】）
 * 非灵摆卡整段就是效果/描述。
 */
export function parseDesc(rawDesc, type) {
  const text = String(rawDesc ?? '').replace(/\r\n?/g, '\n');
  if (!has(type, T.PENDULUM)) {
    return { pendulumScale: 0, pendulumEffect: '', cardText: text };
  }

  // 个别卡的刻度前有使用说明，保留说明并按刻度所在行拆分两栏。
  const scaleMatch = text.match(/^←(\d+)\s*【灵摆】\s*(\d+)→\n?/m);
  if (!scaleMatch) {
    return { pendulumScale: 0, pendulumEffect: '', cardText: text };
  }
  const rest = text.slice(0, scaleMatch.index) + text.slice(scaleMatch.index + scaleMatch[0].length);
  const split = rest.match(/\n?【(怪兽效果|怪兽描述)】/);
  if (!split) {
    return { pendulumScale: Number(scaleMatch[1]), pendulumEffect: rest.trim(), cardText: '' };
  }
  return {
    pendulumScale: Number(scaleMatch[1]),
    pendulumEffect: rest.slice(0, split.index).trim(),
    cardText: rest.slice(split.index + split[0].length).trim(),
  };
}

/** 攻守的展示值：-1 是 ?，-2 是 ∞。 */
export function statText(value) {
  if (value === -1) return '?';
  if (value === -2) return '∞';
  return String(value);
}
