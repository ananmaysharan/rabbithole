CREATE TABLE thoughts (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('web', 'shortcut')),
  request_id TEXT UNIQUE
);
CREATE INDEX thoughts_created ON thoughts(created_at DESC);
CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
