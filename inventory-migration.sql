-- INET Inventory module. Apply ONCE to the same Cloudflare D1 database bound as DB.
CREATE TABLE IF NOT EXISTS inventory_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_code TEXT UNIQUE,
  product_name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  unit TEXT NOT NULL DEFAULT 'Unit',
  cost_price REAL NOT NULL DEFAULT 0 CHECK(cost_price >= 0),
  selling_price REAL NOT NULL DEFAULT 0 CHECK(selling_price >= 0),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
  reorder_level INTEGER NOT NULL DEFAULT 0 CHECK(reorder_level >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_inventory_products_name ON inventory_products(product_name);
CREATE INDEX IF NOT EXISTS idx_inventory_products_code ON inventory_products(product_code);
CREATE INDEX IF NOT EXISTS idx_inventory_products_category ON inventory_products(category);
CREATE TABLE IF NOT EXISTS inventory_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES inventory_products(id),
  movement_type TEXT NOT NULL CHECK(movement_type IN ('OPENING','RECEIVE','ADJUSTMENT','ISSUE')),
  quantity_change INTEGER NOT NULL,
  unit_cost REAL NOT NULL DEFAULT 0,
  reference TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_product ON inventory_movements(product_id, created_at);
