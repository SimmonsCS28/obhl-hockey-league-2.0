BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_payments_demo' THEN RAISE EXCEPTION 'Requires isolated payment demo'; END IF;
    IF EXISTS (SELECT FROM payment_demo.provider WHERE identity <> 'mock') THEN
        RAISE EXCEPTION 'Preserve the Stripe test volume. Switch to a separate mock volume instead.';
    END IF;
END $$;
ALTER TABLE payment_demo.attempts ALTER COLUMN session_id SET NOT NULL, DROP COLUMN provider_token,
    ADD CONSTRAINT attempts_session_id_fkey FOREIGN KEY (session_id) REFERENCES payment_demo.sessions(id);
DROP TABLE payment_demo.provider;
COMMIT;
