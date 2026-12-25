-- Server-enforced fresh-launch app sessions (strict login).
-- Run this migration ONCE against the Cloudflare D1 database bound as DB,
-- together with session-revocation-migration.sql and
-- session-valid-after-migration.sql.
--
-- At login the server issues a random per-launch app-session id (kept by
-- the app in sessionStorage only) and stores only SHA-256 hashes here.
-- Protected APIs require the x-inet-app-session header to match the row
-- for the caller's token, so a copied/leftover login cookie alone cannot
-- access APIs after a fresh launch. Logout deletes the row and revokes
-- the token. No tokens or app-session ids are ever stored in plaintext.
CREATE TABLE IF NOT EXISTS app_sessions (
  token_hash TEXT PRIMARY KEY,
  app_session_id_hash TEXT NOT NULL,
  username TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
