-- Offline synchronization idempotency keys (PWA offline mode).
-- Run this migration ONCE against the Cloudflare D1 database bound as DB.
-- When a device syncs queued offline changes it sends an
-- X-Idempotency-Key header; the middleware stores the first response
-- for each key here and replays it on retries, so an interrupted sync
-- can never create duplicate records.
CREATE TABLE IF NOT EXISTS offline_sync_keys (
  sync_key TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  status INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_offline_sync_keys_created
  ON offline_sync_keys(created_at);
