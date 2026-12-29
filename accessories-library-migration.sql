-- INET Permanent Accessories Library. Apply ONCE to the same Cloudflare D1 database bound as DB.
-- This migration is not executed automatically by the application.
-- After applying, the /api/accessories endpoints become available.
CREATE TABLE IF NOT EXISTS accessories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_accessories_name ON accessories(name);
CREATE INDEX IF NOT EXISTS idx_accessories_default ON accessories(is_default);
-- Default accessories (protected from deletion in the API/UI).
INSERT OR IGNORE INTO accessories (name, is_default) VALUES ('Battery', 1);
INSERT OR IGNORE INTO accessories (name, is_default) VALUES ('Charger', 1);
INSERT OR IGNORE INTO accessories (name, is_default) VALUES ('Power Cable', 1);
INSERT OR IGNORE INTO accessories (name, is_default) VALUES ('Bag', 1);
