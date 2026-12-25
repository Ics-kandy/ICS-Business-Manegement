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

-- Authentication tables. Existing customers data and table are untouched.
CREATE TABLE IF NOT EXISTS auth_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS auth_security_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  question_order INTEGER NOT NULL CHECK (question_order BETWEEN 1 AND 3),
  question_text TEXT NOT NULL,
  answer_salt TEXT NOT NULL,
  answer_hash TEXT NOT NULL,
  UNIQUE(user_id, question_order),
  UNIQUE(user_id, question_text)
);

CREATE TABLE IF NOT EXISTS auth_recovery_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  succeeded INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_auth_recovery_attempts_user_time
  ON auth_recovery_attempts(user_id, created_at);
