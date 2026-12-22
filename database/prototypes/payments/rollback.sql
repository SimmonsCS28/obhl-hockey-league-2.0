BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_payments_demo' THEN RAISE EXCEPTION 'Requires isolated payment demo'; END IF;
    IF to_regclass('payment_demo.provider') IS NOT NULL THEN
        IF EXISTS (SELECT FROM payment_demo.provider WHERE identity <> 'mock') THEN
            RAISE EXCEPTION 'Preserve the Stripe test ledger. Switch projects to return to the mock.';
        END IF;
    END IF;
END $$;
DROP TABLE IF EXISTS payment_demo.provider;
DROP TABLE payment_demo.receipts, payment_demo.attempts, payment_demo.sessions, payment_demo.offers, payment_demo.eligibility;
DROP SCHEMA payment_demo;
COMMIT;
