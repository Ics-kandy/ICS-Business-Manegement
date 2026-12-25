-- Apply this migration ONCE to the Cloudflare D1 database bound as DB.
-- Adds a per-device job status. Existing devices start as Pending.
ALTER TABLE customer_devices
ADD COLUMN job_status TEXT NOT NULL DEFAULT 'Pending'
CHECK (job_status IN ('Pending', 'Customer not received', 'Completed / Done'));
