-- Optional inventory serial-number storage.
-- Apply once to the same D1 database bound as DB before saving serial numbers.
-- This file is intentionally not executed automatically.
CREATE TABLE IF NOT EXISTS inventory_serial_numbers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES inventory_products(id),
  serial_number TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_inventory_serials_product
  ON inventory_serial_numbers(product_id);
