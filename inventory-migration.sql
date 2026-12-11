-- INET Inventory module migration. Run once against the existing D1 database (binding DB).
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS product_categories (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
 is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
 product_name TEXT NOT NULL, category TEXT, brand TEXT, model TEXT, unit TEXT NOT NULL DEFAULT 'Unit',
 barcode TEXT, description TEXT, track_serials INTEGER NOT NULL DEFAULT 0,
 quantity_on_hand REAL NOT NULL DEFAULT 0, reorder_level REAL NOT NULL DEFAULT 0,
 average_cost REAL NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(product_name);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE TABLE IF NOT EXISTS stock_movements (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
 movement_type TEXT NOT NULL CHECK (movement_type IN ('OPENING','PURCHASE_IN','SALE_OUT','REPAIR_OUT','ADJUSTMENT_IN','ADJUSTMENT_OUT','RETURN_IN','REVERSAL')),
 quantity REAL NOT NULL, unit_cost REAL NOT NULL DEFAULT 0, reference TEXT, note TEXT,
 balance_after REAL NOT NULL, created_by TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id,id DESC);
CREATE TABLE IF NOT EXISTS product_serial_numbers (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
 serial_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
 status TEXT NOT NULL DEFAULT 'IN_STOCK' CHECK (status IN ('IN_STOCK','SOLD','USED_IN_REPAIR','RETURNED','DAMAGED')),
 reference TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_product_serials_product ON product_serial_numbers(product_id);
CREATE TABLE IF NOT EXISTS stock_adjustments (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
 change_quantity REAL NOT NULL, previous_quantity REAL NOT NULL, new_quantity REAL NOT NULL,
 reason TEXT NOT NULL, allow_negative INTEGER NOT NULL DEFAULT 0, recorded_by TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS stock_returns (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
 customer_name TEXT, quantity REAL NOT NULL, unit_cost REAL NOT NULL DEFAULT 0, reference TEXT,
 reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
 inspection_note TEXT, inspected_by TEXT, inspected_at TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
