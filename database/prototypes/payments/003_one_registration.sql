-- A new offer code must not bypass an existing season registration.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_payments_demo' THEN RAISE EXCEPTION 'Requires isolated payment demo'; END IF;
END $$;
LOCK TABLE payment_demo.attempts IN SHARE MODE;
DO $$ BEGIN
    IF EXISTS (
        SELECT 1 FROM payment_demo.attempts
        WHERE registration IS NOT NULL AND state IN ('pending','paid')
        GROUP BY user_id,season_id HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Conflicting season registrations. Preserve the ledger and review before retrying migration 003.';
    END IF;
END $$;
CREATE UNIQUE INDEX one_active_registration ON payment_demo.attempts(user_id,season_id)
    WHERE registration IS NOT NULL AND state IN ('pending','paid');
COMMIT;
