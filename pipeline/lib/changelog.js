export function updateHistory(previous, { builtAt, counts, cardHash }, revision) {
  if (!cardHash || !counts.cards) throw new Error('缺少卡库摘要或卡片数量');
  const cdb = revision?.slice(0, 7);
  // 旧记录没有内容摘要，同一版本连续发布时只保留首次出现的时间。
  const entries = previous.filter((entry, i) => entry.cardHash || !entry.sources?.cdb ||
    entry.sources.cdb !== previous[i + 1]?.sources?.cdb).map(entry => ({
    date: entry.date, sources: { cdb: entry.sources?.cdb }, counts: entry.counts, cardHash: entry.cardHash,
  }));
  const last = entries[0];
  if (last && !last.cardHash && cdb && last.sources.cdb === cdb && last.counts.cards === counts.cards) {
    last.cardHash = cardHash;
  }
  if (last?.cardHash !== cardHash) {
    entries.unshift({ date: builtAt, sources: { cdb }, counts: { cards: counts.cards }, cardHash });
  }
  return entries.slice(0, 50);
}
