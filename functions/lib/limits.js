// 仅使用当前实例内存。实例重启或切换节点时重新计数，不向 D1 写入访问记录。
export function limiter(capacity, refillMs, maxKeys = 4096) {
  const entries = new Map();
  return (key, now = Date.now(), cost = 1) => {
    const old = entries.get(key);
    const tokens = old ? Math.min(capacity, old.tokens + Math.max(0, now - old.time) / refillMs) : capacity;
    if (tokens < 1) return Math.ceil((1 - tokens) * refillMs / 1000);
    entries.delete(key);
    entries.set(key, { tokens: Math.max(0, tokens - cost), time: now });
    if (entries.size > maxKeys) entries.delete(entries.keys().next().value);
    return 0;
  };
}

export function limited(seconds) {
  return Response.json({ error: `访问频繁，请在 ${seconds} 秒后重试` }, {
    status: 429, headers: { 'Retry-After': String(seconds), 'Cache-Control': 'no-store' },
  });
}
