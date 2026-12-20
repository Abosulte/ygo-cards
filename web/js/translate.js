export const AI_PROMPT = [
  '请将这段OCG的卡文修订记录由日文翻译成简体中文。',
  '',
  '翻译时请严格遵循原文，不要加入你自己的理解；保留换行与条目编号，卡名与术语可在首次出现时保留日文并在括号内附中文。',
].join('\n');

export function forBaidu(text) {
  return String(text ?? '').replace(/^できます。/gm, 'できます.');
}

export function baiduUrl(text) {
  return `https://fanyi.baidu.com/#jp/zh/${encodeURIComponent(forBaidu(text))}`;
}

export function errataToText(item) {
  return [
    item.note ? `■${item.note}` : '',
    '旧文本：',
    item.oldText ?? '',
    '新文本：',
    item.newText ?? '',
  ].filter(Boolean).join('\n');
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 退回旧办法 */ }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function translateButtons(text, el) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;

  const copyBtn = el('button', {
    class: 'tiny',
    type: 'button',
    'aria-live': 'polite',
    onclick: async () => {
      const ok = await copyText(`${AI_PROMPT}\n\n-----\n\n${raw}`);
      copyBtn.textContent = ok ? '已复制，粘贴到任意 AI 对话中' : '复制失败，请手动选择文本';
      copyBtn.classList.toggle('copied', ok);
      clearTimeout(copyBtn._timer);
      copyBtn._timer = setTimeout(() => {
        copyBtn.textContent = '复制 AI 提示词';
        copyBtn.classList.remove('copied');
      }, 2500);
    },
  }, '复制 AI 提示词');

  return el('div', { class: 'translate-bar' }, [
    el('a', {
      class: 'tiny',
      href: baiduUrl(raw),
      target: '_blank',
      rel: 'noopener noreferrer',
    }, '百度翻译 ↗'),
    copyBtn,
  ]);
}
