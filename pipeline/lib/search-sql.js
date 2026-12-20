// D1 限制单条 SQL 100,000 字节，按 UTF-8 长度分批。
const MAX_BYTES = 99_000;

function literal(value) {
  if (value == null) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${value.replaceAll("'", "''")}'`;
}

function* inserts(table, rows, columns) {
  const prefix = `INSERT INTO ${table} VALUES `;
  const overhead = Buffer.byteLength(prefix);
  let sql = prefix;
  let bytes = overhead;
  for (const row of rows) {
    const tuple = `(${columns.map(key => literal(row[key])).join(',')})`;
    const size = Buffer.byteLength(tuple) + 1;
    if (size + overhead > MAX_BYTES) throw new Error(`卡片 ${row.id} 超过 D1 单条 SQL 限制`);
    if (bytes + size > MAX_BYTES) {
      yield sql + ';';
      sql = prefix;
      bytes = overhead;
    }
    sql += (sql === prefix ? '' : ',') + tuple;
    bytes += size;
  }
  if (sql !== prefix) yield sql + ';';
}

const COLUMNS = [
  'id', 'cid', 'alias', 'is_alt', 'alt_count', 'name', 'name_sc', 'name_ja', 'name_en',
  'name_ko', 'names_all', 'type_text', 'type_bits', 'atk', 'def', 'level',
  'name_key', 'errata_count', 'has_script', 'row_hash',
];
const TERMS = ['id', 'fts_names', 'fts_effects', 'fts_codes'];
const FTS = 'cards_fts(rowid, names, effects, codes)';
const CHECK = "INSERT INTO cards_fts(cards_fts) VALUES ('integrity-check');";

export function searchSql(schema, rows) {
  if (!rows.length) throw new Error('拒绝生成空卡库');
  // 重建搜索表以清除退库卡和无内容 FTS 索引，保留 official_cache。
  return [
    'DROP TABLE IF EXISTS ygo_release;',
    'DROP TABLE IF EXISTS cards_fts;',
    'DROP TABLE IF EXISTS cards;',
    schema,
    ...inserts('cards', rows, COLUMNS),
    // 64 KiB 页在本卡库上无法通过 FTS5 完整性检查。
    "INSERT INTO cards_fts(cards_fts, rank) VALUES ('pgsz', 32768);",
    ...inserts(FTS, rows, TERMS),
    CHECK,
  ].join('\n');
}

export function deltaSql(previous, rows, base) {
  if (!rows.length || !/^[a-f0-9]{64}$/.test(base)) throw new Error('无效的增量版本');
  const old = new Map(previous.map(r => [r.id, r.row_hash]));
  const changed = rows.filter(r => old.get(r.id) !== r.row_hash);
  const retained = new Set(rows.map(r => r.id));
  const removed = previous.filter(r => !retained.has(r.id));
  const targets = [...removed, ...changed.filter(r => old.has(r.id))].map(r => r.id);
  if (!targets.every(Number.isSafeInteger)) throw new Error('无效的卡片密码');

  // 版本已变时用非空约束中止。先撤销旧摘要，全部成功后再写入新版本。
  const statements = [
    `INSERT INTO ygo_release(id,digest) SELECT NULL,NULL WHERE NOT EXISTS (SELECT 1 FROM ygo_release WHERE id=1 AND digest=${literal(base)});`,
    'DELETE FROM ygo_release WHERE id=1;',
  ];
  for (let i = 0; i < targets.length; i += 500) {
    const ids = targets.slice(i, i + 500).join(',');
    statements.push(`DELETE FROM cards_fts WHERE rowid IN (${ids});`, `DELETE FROM cards WHERE id IN (${ids});`);
  }
  statements.push(...inserts('cards', changed, COLUMNS), ...inserts(FTS, changed, TERMS), CHECK);
  return { sql: statements.join('\n'), changed: changed.length, removed: removed.length };
}
