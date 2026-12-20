// 若 D1 已导入而 Pages 发布失败，下一次运行复用已完成的导入。
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { deltaSql, searchSql } from './lib/search-sql.js';
import { createHash } from 'node:crypto';

const local = process.argv.includes('--local');
if (!local && process.env.GITHUB_ACTIONS !== 'true' && !process.argv.includes('--remote')) throw new Error('请明确使用 --local 或 --remote');
const cli = process.env.WRANGLER_CLI && local
  ? [process.execPath, process.env.WRANGLER_CLI]
  : process.platform === 'win32' && process.env.npm_execpath
    ? [process.execPath, process.env.npm_execpath, 'exec', '--yes', '--package=wrangler@4.176.0', '--', 'wrangler']
    : ['npx', '--yes', 'wrangler@4.176.0'];
const [bin, ...args] = [...cli, 'd1', 'execute', 'ygo-cards',
  ...(local ? ['--local', '--persist-to=_work/release-d1'] : ['--remote'])];

function queryAll(sql) {
  const result = execFileSync(bin, [...args, '--json', '--command', sql], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const [statement] = JSON.parse(result);
  if (!statement?.success) throw new Error('D1 校验查询失败');
  return statement.results;
}

const query = sql => queryAll(sql)[0];
// 预算独立建表，不能改变搜索库指纹或触发全量重建。
queryAll(readFileSync('functions/budget.sql', 'utf8'));
const sha = value => createHash('sha256').update(value).digest('hex');
const source = readFileSync('out/dist/db/import.sql', 'utf8');
const digest = sha(source);
const schema = readFileSync('out/dist/db/schema.sql', 'utf8');
const format = sha(schema);
const { counts } = JSON.parse(readFileSync('out/site/meta.json', 'utf8'));
const exists = query("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='ygo_release'");
const versions = exists.n ? queryAll('SELECT id,digest FROM ygo_release') : [];
const base = versions.find(r => r.id === 1)?.digest;
const compatible = versions.find(r => r.id === 2)?.digest === format;
if (base !== digest || !compatible) {
  const rows = JSON.parse(readFileSync('out/dist/db/rows.json'));
  if (rows.length !== counts.cards || sha(searchSql(schema, rows)) !== digest) throw new Error('构建产物版本不一致');
  let sql = source;
  if (base && compatible) {
    const previous = [];
    let last = -1;
    for (;;) {
      const batch = queryAll(`SELECT id,row_hash FROM cards WHERE id > ${last} ORDER BY id LIMIT 4000`);
      if (!batch.length) break;
      const next = batch.at(-1).id;
      if (!Number.isSafeInteger(next) || next <= last) throw new Error('D1 指纹分页异常');
      previous.push(...batch);
      last = next;
    }
    const delta = deltaSql(previous, rows, base);
    sql = delta.sql;
    console.log(`D1 增量写入 ${delta.changed} 张，移除 ${delta.removed} 张`);
  } else {
    console.log('首次导入或搜索表结构变化，全量重建');
  }
  const file = 'out/dist/db/release.sql';
  writeFileSync(file, `${sql}
CREATE TABLE IF NOT EXISTS ygo_release(id INTEGER PRIMARY KEY, digest TEXT NOT NULL);
INSERT OR REPLACE INTO ygo_release(id,digest) VALUES(1,'${digest}'),(2,'${format}');
`);
  execFileSync(bin, [...args, '--file', file, '--yes'], { stdio: ['ignore', 'ignore', 'inherit'] });
} else {
  console.log('D1 已有本版 SQL，跳过导入');
}
const row = query('SELECT (SELECT count(*) FROM cards) AS cards,(SELECT count(*) FROM cards_fts) AS fts,(SELECT digest FROM ygo_release WHERE id=1) AS digest');
if (row.digest !== digest || row.cards !== counts.cards || row.fts !== counts.cards) throw new Error(`D1 行数校验失败 ${JSON.stringify(row)}`);
console.log('D1 行数校验通过', row);
