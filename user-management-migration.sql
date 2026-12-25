-- INET Version 1.51: User roles for User Management.
-- Run ONCE against the existing Cloudflare D1 database bound as DB
-- (requires auth_users from schema.sql / auth-migration.sql first).
-- Existing accounts default to role 'operator' and stay active, so the
-- current owner login keeps full control after this migration.
ALTER TABLE auth_users ADD COLUMN role TEXT NOT NULL DEFAULT 'operator';
ALTER TABLE auth_users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
