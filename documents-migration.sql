-- Run this migration ONCE against the Cloudflare D1 database bound as DB.
-- Stores quotation and invoice records separately from customer registration records.
CREATE TABLE IF NOT EXISTS business_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_type TEXT NOT NULL CHECK (document_type IN ('QUOTATION', 'INVOICE')),
  document_number TEXT UNIQUE,
  document_date TEXT NOT NULL,
  customer_id INTEGER,
  customer_code TEXT,
  customer_name TEXT NOT NULL,
  contact_number TEXT NOT NULL,
  items_json TEXT NOT NULL,
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  advance REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'SAVED',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (customer_id) REFERENCES customers(id)
);
CREATE INDEX IF NOT EXISTS idx_business_documents_type_date
  ON business_documents(document_type, document_date);
CREATE INDEX IF NOT EXISTS idx_business_documents_customer
  ON business_documents(customer_id);
