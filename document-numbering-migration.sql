-- Automatic document numbering (INETQ - YY.MM.DD/<seq>, INETI - YY.MM.DD/<seq>)
-- Run this migration ONCE against the Cloudflare D1 database bound as DB.
--
-- business_documents.document_number should already be UNIQUE when the
-- table was created from documents-migration.sql. This file only covers
-- databases created earlier without that constraint: it adds the unique
-- index the numbering code relies on (a concurrent save that loses the
-- race gets a UNIQUE error and retries with the next sequence).
-- If duplicate document_number values already exist, this will fail;
-- resolve those duplicates first. Existing records are never modified
-- by this migration.
CREATE UNIQUE INDEX IF NOT EXISTS idx_business_documents_number_unique
  ON business_documents(document_number);
CREATE INDEX IF NOT EXISTS idx_business_documents_type_date_number
  ON business_documents(document_type, document_date, document_number);
