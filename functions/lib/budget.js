// UTC 每日两个计数器。偶数为动态搜索读行预算，奇数为官方缓存刷新次数。
const DAY = 86400000;
const RESERVE = 40000;
const blocked = new Map();
const reserveSql = `INSERT INTO api_budget(slot,used) VALUES(?,?)
  ON CONFLICT(slot) DO UPDATE SET used=used+excluded.used
  WHERE used+excluded.used<=? RETURNING used`;

async function reserve(db, slot, amount, limit) {
  const now = Date.now();
  if (now < (blocked.get(slot) ?? 0)) return null;
  const row = await db.prepare(reserveSql).bind(slot, amount, limit).first();
  if (!row) blocked.set(slot, now + 30000);
  return row;
}

export async function allowRefresh(db) {
  return Boolean(await reserve(db, Math.floor(Date.now() / DAY) * 2 + 1, 1, 10000));
}

export async function budgetSearch(db, query) {
  const slot = Math.floor(Date.now() / DAY) * 2;
  const row = await reserve(db, slot, RESERVE, 3600000);
  if (!row) throw new Error('动态检索预算暂不可用');
  // 先预留再按 D1 实际读行结算。失败保留预留额，每次至少计 300，限制计数写入。
  const result = await query();
  const cost = Math.max(300, result.reads);
  await db.prepare('UPDATE api_budget SET used=used+? WHERE slot=?')
    .bind(cost - RESERVE, slot).run();
  return { ...result, usage: row.used - RESERVE + cost };
}
