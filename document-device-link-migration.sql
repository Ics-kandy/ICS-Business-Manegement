-- Link quotations/invoices to a customer device (job) for the
-- Customer Details action panel.
-- Run this migration ONCE against the Cloudflare D1 database bound as DB.
-- Existing business_documents rows are untouched: their device_id stays
-- NULL (unlinked), and unlinked documents are simply not shown in any
-- per-device action column.
ALTER TABLE business_documents ADD COLUMN device_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_business_documents_device_type_date
  ON business_documents(device_id, document_type, document_date);
