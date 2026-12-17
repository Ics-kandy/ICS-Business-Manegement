-- INET Version 52: Business Profile snapshot on saved documents.
-- Run ONCE against the existing Cloudflare D1 database bound as DB
-- (requires documents-migration.sql to have been applied already).
-- Existing rows are untouched: their snapshot columns stay NULL, so
-- previously saved documents keep their original business details.
-- The documents API falls back to the original insert until this runs.
ALTER TABLE business_documents ADD COLUMN business_name TEXT;
ALTER TABLE business_documents ADD COLUMN business_phone TEXT;
ALTER TABLE business_documents ADD COLUMN business_email TEXT;
ALTER TABLE business_documents ADD COLUMN business_logo TEXT;
