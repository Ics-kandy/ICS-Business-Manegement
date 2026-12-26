-- INET Supplier Management. Apply ONCE to the same Cloudflare D1 database bound as DB.
-- This migration is not executed automatically by the application.
-- After applying, the /api/suppliers endpoints become available.
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_name TEXT NOT NULL,
  contact_person TEXT,
  phone TEXT NOT NULL,
  alt_phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers(supplier_name);
CREATE INDEX IF NOT EXISTS idx_suppliers_phone ON suppliers(phone);
CREATE INDEX IF NOT EXISTS idx_suppliers_active ON suppliers(active);
-- Race-safe duplicate prevention for active suppliers. The API pre-checks
-- duplicates and returns friendly 409 errors; these partial unique indexes
-- guarantee the same invariant under concurrent requests.
-- Note: phone uniqueness uses the digits found in the stored number, so
-- formats such as "0771234567" and "+94771234567" are treated as different.
CREATE UNIQUE INDEX IF NOT EXISTS idx_suppliers_name_active_unique
  ON suppliers(lower(supplier_name)) WHERE active = 1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_suppliers_phone_digits_unique
  ON suppliers(replace(replace(replace(replace(replace(phone, ' ', ''), '-', ''), '(', ''), ')', ''), '+', '')) WHERE active = 1;
