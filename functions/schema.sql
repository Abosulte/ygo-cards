CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY,
  cid INTEGER,
  alias INTEGER NOT NULL DEFAULT 0,
  is_alt INTEGER NOT NULL DEFAULT 0,
  alt_count INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  name_sc TEXT, name_ja TEXT, name_en TEXT, name_ko TEXT,
  names_all TEXT,
  type_text TEXT,
  type_bits INTEGER,
  atk INTEGER, def INTEGER, level INTEGER,
  name_key TEXT,
  errata_count INTEGER DEFAULT 0,
  has_script INTEGER DEFAULT 0,
  row_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_cards_cid ON cards(cid);

-- FTS 只存索引，rowid 对应 cards.id。
CREATE VIRTUAL TABLE IF NOT EXISTS cards_fts USING fts5(
  names, effects, codes,
  tokenize='unicode61 remove_diacritics 2',
  content='', contentless_delete=1, detail=full
);

CREATE TABLE IF NOT EXISTS official_cache (
  key TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
