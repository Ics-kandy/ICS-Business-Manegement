-- Server-side session revocation for strict-login sessions.
-- Run this migration ONCE against the Cloudflare D1 database bound as DB.
-- Logout stores a SHA-256 hash of the session token here; the middleware,
-- session endpoint and user loader reject revoked tokens even though the
-- cookie itself is stateless. Only token hashes are stored, never tokens.
-- Without this table, logout still clears the browser cookie but the
-- server-side revocation step reports unavailable (see logout response).
CREATE TABLE IF NOT EXISTS revoked_sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT,
  expires_at INTEGER,
  revoked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_revoked_sessions_expires
  ON revoked_sessions(expires_at);
