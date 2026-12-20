// 索引构建与查询共用的文本归一化。
// 必须保证「写入索引的文本」与「查询时的文本」经过完全相同的处理，
// 否则搜不到。pipeline 与 functions 都 import 这一份，不要各自实现。

// 汉字、假名、韩文音节：保持预组合字符，按单字切分。
// 注意不能对韩文做整体 NFKD，否则音节会被拆成字母，丢掉按音节检索的能力。
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/u;

// 拉丁语系里 NFKD 分解不了的特殊字母，先手工展开。
const SPECIAL = {
  'ß': 'ss', 'ẞ': 'ss', 'œ': 'oe', 'æ': 'ae', 'ø': 'o',
  'ł': 'l', 'đ': 'd', 'ı': 'i', 'þ': 'th',
};

/**
 * 归一化一段文本，供 FTS5 索引与查询使用。
 * CJK 字符两侧加空格（让 unicode61 天然支持单字 token），
 * 拉丁字符折叠重音（é→e、ö→o），标点一律变空格。
 */
export function normText(input) {
  let out = '';
  for (const ch0 of String(input ?? '').normalize('NFKC')) {
    if (CJK.test(ch0)) {
      out += ` ${ch0} `;
      continue;
    }
    for (const ch of (SPECIAL[ch0] ?? ch0).normalize('NFKD')) {
      if (/\p{M}/u.test(ch)) continue; // 丢掉组合音标
      out += /[\p{L}\p{N}]/u.test(ch) ? ch.toLowerCase() : ' ';
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** 归一化后去掉所有空格，用于「卡名是否相等 / 前缀 / 包含」的重排比较。 */
export function cleanKey(input) {
  return normText(input).replace(/ /g, '');
}

/**
 * 把用户输入转成 FTS5 的 MATCH 表达式。
 *
 * 规则：
 * - 按空白切成关键词（NFKC 后全角空格与半角空格等价），关键词之间是 AND；
 * - 含 CJK 的关键词 → 逐字短语（保证连续）；
 * - 纯字母且长度 ≥2 → 前缀匹配；
 * - 纯数字 → 长度 ≥4 时前缀匹配（密码/ cid 常常只记得前几位），否则精确；
 * - 其余（带连字符/符号）→ 归一化后按短语匹配。
 *
 * 返回的 expr 只由归一化后的字母数字、空格与代码加的引号/星号/AND 组成，
 * 用户输入无法注入 FTS5 运算符。
 */
export function buildMatch(rawInput, { maxTerms = 10, maxLength = 128 } = {}) {
  const q = String(rawInput ?? '').normalize('NFKC').trim().slice(0, maxLength);
  const terms = q.split(/\s+/u).filter(Boolean).slice(0, maxTerms);

  const exprs = terms.map((t) => {
    const toks = normText(t).split(' ').filter(Boolean);
    if (!toks.length) return '';
    const hasCjk = [...t].some((c) => CJK.test(c));
    if (!hasCjk && toks.length === 1 && /^[\p{L}\p{N}]+$/u.test(t.normalize('NFKC'))) {
      const tok = toks[0];
      if (/^\d/.test(tok)) return tok.length >= 4 ? `${tok}*` : `"${tok}"`;
      return tok.length >= 2 ? `${tok}*` : tok;
    }
    return `"${toks.join(' ')}"`;
  }).filter(Boolean);

  return { q, terms, expr: exprs.join(' AND ') };
}

export { CJK };
