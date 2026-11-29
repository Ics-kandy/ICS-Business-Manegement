-- Run this migration against the Cloudflare D1 database bound as DB.
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_code TEXT UNIQUE,
  customer_name TEXT NOT NULL,
  contact_number TEXT NOT NULL,
  second_phone TEXT,
  nic TEXT,
  business_type TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  product_type TEXT,
  brand TEXT,
  model TEXT,
  serial_number TEXT,
  service_location TEXT,
  service_date TEXT,
  service_description TEXT,
  service_notes TEXT,
  starlink_serial TEXT,
  router_serial TEXT,
  starlink_plan TEXT,
  starlink_date TEXT,
  starlink_address TEXT,
  starlink_description TEXT,
  accessories_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(customer_name);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(contact_number);
CREATE INDEX IF NOT EXISTS idx_customers_code ON customers(customer_code);
CREATE INDEX IF NOT EXISTS idx_customers_serial ON customers(serial_number);
