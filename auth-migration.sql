-- INET COMPUTER SYSTEMS - OWNER LOGIN ACCOUNT
-- Run this entire script in Cloudflare D1 > inet-business-db > Console.
-- Do not include the terminal prompt character (>) when pasting.

CREATE TABLE IF NOT EXISTS auth_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Owner account: username Bishara
-- Password hash: PBKDF2-HMAC-SHA256, 210000 iterations.
-- The plain password is not stored in the database.
INSERT INTO auth_users (username, password_salt, password_hash)
SELECT 'Bishara',
       '0c71fd9ad5301d7b8f024b1435de7129',
       '179d4df5634d5924d3e306341889e13e368d0962edb986966667a83e6bec6295'
WHERE NOT EXISTS (SELECT 1 FROM auth_users WHERE username = 'Bishara');

SELECT id, username, created_at FROM auth_users WHERE username = 'Bishara';
