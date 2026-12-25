-- INET Version 1.51: WhatsApp PDF share links for collection receipts.
-- Stores generated receipt PDFs (BLOB) in D1 behind unguessable tokens.
-- Run ONCE against the existing Cloudflare D1 database bound as DB.
-- CREATE TABLE/INDEX use IF NOT EXISTS, so re-running this file is safe;
-- it never modifies or deletes existing records in any other table.
CREATE TABLE IF NOT EXISTS receipt_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  receipt_ref TEXT NOT NULL,
  pdf_data BLOB NOT NULL,
  pdf_hash TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_receipt_shares_ref_hash
  ON receipt_shares(receipt_ref, pdf_hash);
CREATE INDEX IF NOT EXISTS idx_receipt_shares_created
  ON receipt_shares(created_at);
