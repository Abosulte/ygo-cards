// 外链按卡片已有名字拼接，不额外请求。

export function officialLinks(cid) {
  if (!cid) return [];
  const base = 'https://www.db.yugioh-card.com/yugiohdb/card_search.action';
  return [
    { label: '官方收录（日）', url: `${base}?ope=2&cid=${cid}&request_locale=ja` },
    { label: '官方收录（英）', url: `${base}?ope=2&cid=${cid}&request_locale=en` },
    { label: '官方收录（简中）', url: `${base}?ope=2&cid=${cid}&request_locale=cn` },
    { label: '官方收录（韩）', url: `${base}?ope=2&cid=${cid}&request_locale=ko` },
    { label: '官方 FAQ', url: `https://www.db.yugioh-card.com/yugiohdb/faq_search.action?ope=4&cid=${cid}&request_locale=ja` },
  ];
}

export function wikiLink(nameJa) {
  if (!nameJa) return null;
  return {
    label: 'Wiki',
    url: `https://yugioh-wiki.net/index.php?cmd=search&word=${encodeURIComponent(nameJa)}`,
  };
}

export function mdmLink(nameEn) {
  if (!nameEn) return null;
  return {
    label: 'MDM',
    url: `https://www.masterduelmeta.com/cards/${encodeURIComponent(nameEn)}`,
  };
}

export function yugipediaLinks(nameEn, nameJa) {
  const links = [];
  if (nameEn) {
    const enc = encodeURIComponent(nameEn.replace(/ /g, '_'));
    links.push(
      { label: 'Yugipedia（英）', url: `https://yugipedia.com/wiki/${enc}` },
      { label: 'Yugipedia 规则裁定', url: `https://yugipedia.com/wiki/${enc}/Rulings` },
    );
  }
  if (nameJa) {
    links.push({
      label: 'Yugipedia（日）',
      url: `https://yugipedia.com/wiki/${encodeURIComponent(nameJa)}`,
    });
  }
  links.push(
    { label: 'Yugipedia 搜索', url: 'https://yugipedia.com/wiki/Special:Search?search=' + encodeURIComponent(nameEn || nameJa || '') },
    { label: 'OCG 规则书（中文搜索）', url: `https://www.yugioh-card.com/cn/rule/?s=${encodeURIComponent(nameEn || '')}` },
  );

  const wiki = nameEn ? nameEn.replace(/ /g, '_') : nameJa;
  if (wiki) {
    const w = encodeURIComponent(wiki);
    links.push(
      { label: 'YGOProDeck', url: `https://ygoprodeck.com/card-database/?search=${encodeURIComponent(nameEn || nameJa)}` },
      { label: 'Yugipedia 卡图', url: `https://yugipedia.com/wiki/${w}/Gallery` },
      { label: 'Yugipedia 收录', url: `https://yugipedia.com/wiki/${w}/Sets` },
      { label: 'Yugipedia 日文规则', url: `https://yugipedia.com/wiki/${w}/Rulings?lang=ja` },
      { label: 'Yugipedia 讨论', url: `https://yugipedia.com/wiki/Talk:${w}` },
      { label: 'Yugipedia 历史', url: `https://yugipedia.com/index.php?title=${w}&action=history` },
    );
  }
  return links.filter((l) => l.url);
}
