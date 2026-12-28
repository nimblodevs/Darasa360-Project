-- Rename the audit request identifier for databases created before this change.
-- This is a no-op on fresh databases where 0001 already creates request_id.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'audit_logs'
      AND column_name = 'correlation_id'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'audit_logs'
      AND column_name = 'request_id'
  ) THEN
    ALTER TABLE audit_logs RENAME COLUMN correlation_id TO request_id;
  END IF;
END;
$migration$;
