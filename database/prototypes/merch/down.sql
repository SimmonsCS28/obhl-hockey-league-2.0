-- Destructive. Only run against the disposable prototype database after disabling the store.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_merch_demo' THEN
        RAISE EXCEPTION 'Use a disposable obhl_merch_demo database';
    END IF;
END $$;
-- Schema starts here
DROP TABLE merch_lines;
DROP TABLE merch_orders;
COMMIT;
