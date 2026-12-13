CREATE TABLE IF NOT EXISTS reports (
  at_uri TEXT PRIMARY KEY,
  did TEXT NOT NULL,
  cleared INTEGER NOT NULL CHECK (cleared IN (0, 1)),
  swept_nm2 REAL NOT NULL CHECK (swept_nm2 >= 0),
  elapsed_ms INTEGER NOT NULL CHECK (elapsed_ms >= 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS global_stats (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  total_plays INTEGER NOT NULL DEFAULT 0,
  total_clears INTEGER NOT NULL DEFAULT 0,
  total_mines_hit INTEGER NOT NULL DEFAULT 0,
  total_swept_nm2 REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT ''
);

INSERT OR IGNORE INTO global_stats (id, total_plays, total_clears, total_mines_hit, total_swept_nm2, updated_at)
VALUES (1, 0, 0, 0, 0, '');

CREATE TABLE IF NOT EXISTS daily_stats (
  day TEXT PRIMARY KEY,
  plays INTEGER NOT NULL DEFAULT 0,
  clears INTEGER NOT NULL DEFAULT 0,
  mines_hit INTEGER NOT NULL DEFAULT 0,
  swept_nm2 REAL NOT NULL DEFAULT 0
);
