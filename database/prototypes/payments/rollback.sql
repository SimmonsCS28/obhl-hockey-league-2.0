BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_payments_demo' THEN RAISE EXCEPTION 'Requires isolated payment demo'; END IF;
END $$;
DROP TABLE payment_demo.receipts, payment_demo.attempts, payment_demo.sessions, payment_demo.offers, payment_demo.eligibility;
DROP SCHEMA payment_demo;
COMMIT;
