const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', middot: '·', copy: '©', reg: '®', trade: '™',
  laquo: '«', raquo: '»', deg: '°', plusmn: '±', times: '×', divide: '÷',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  bull: '•', dagger: '†', sect: '§', para: '¶', euro: '€', yen: '¥', pound: '£',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ',
  chi: 'χ', psi: 'ψ', omega: 'ω',
  Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Pi: 'Π',
  Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

export function decodeEntities(text) {
  return String(text).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return Object.hasOwn(ENTITIES, body) ? ENTITIES[body] : whole;
  });
}

function stripTags(html) {
  return decodeEntities(
    String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''),
  ).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

function pick(html, regex) {
  const m = String(html).match(regex);
  return m ? m[1].trim() : '';
}

function pickUrl(html, regex) {
  return decodeEntities(pick(html, regex));
}

function normDate(text) {
  const m = String(text).match(/(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

export function parseFirstRelease(html) {
  const start = html.indexOf('id="update_list"');
  if (start < 0) throw new Error('未找到收录区');
  let first = null;
  for (const block of html.slice(start).split(/<div class="t_row/).slice(1)) {
    const date = normDate(pick(block, /<div class="time">([\s\S]*?)<\/div>/));
    if (!date || (first && date > first.date)) continue;
    const name = stripTags(pick(block, /<div class="pack_name[^"]*"[^>]*>([\s\S]*?)<\/div>/));
    const link = pickUrl(block, /class="link_value"\s+value="([^"]*)"/);
    const pid = pick(link, /[?&]pid=(\d+)/);
    if (!pid && !name) continue;
    const number = stripTags(pick(block, /<div class="card_number">([\s\S]*?)<\/div>/));
    first = { date, name, number, pid };
  }
  return first;
}
