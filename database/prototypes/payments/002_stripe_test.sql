BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_payments_demo' THEN RAISE EXCEPTION 'Requires isolated payment demo'; END IF;
END $$;
-- A checkout reservation is durable before the remote session exists. The legacy FK pointed
-- exclusively at the mock provider's private table and cannot describe a hosted session.
ALTER TABLE payment_demo.attempts DROP CONSTRAINT attempts_session_id_fkey,
    ALTER COLUMN session_id DROP NOT NULL,
    ADD COLUMN provider_token uuid NOT NULL DEFAULT gen_random_uuid();
CREATE TABLE payment_demo.provider (
    singleton boolean PRIMARY KEY CHECK (singleton),
    identity text NOT NULL
);
INSERT INTO payment_demo.provider SELECT true,'mock' WHERE EXISTS (SELECT FROM payment_demo.attempts);
COMMIT;
