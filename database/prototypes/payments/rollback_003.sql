-- Removes only the extra uniqueness guard. Keep checkout stopped while it is absent.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_payments_demo' THEN RAISE EXCEPTION 'Requires isolated payment demo'; END IF;
    IF EXISTS (SELECT FROM payment_demo.provider WHERE identity <> 'mock') THEN
        RAISE EXCEPTION 'Preserve the Stripe test volume. Switch to a separate mock volume instead.';
    END IF;
END $$;
DROP INDEX payment_demo.one_active_registration;
COMMIT;
