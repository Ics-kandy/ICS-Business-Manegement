-- Apply this migration once to the existing Cloudflare D1 database.
CREATE TABLE IF NOT EXISTS customer_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  brand TEXT,
  device_type TEXT,
  model TEXT,
  serial_number TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customer_devices_customer_id ON customer_devices(customer_id);
