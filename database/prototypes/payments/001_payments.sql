-- Opt-in only. Keep the rehearsal out of database/migrations and the production deploy path.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_payments_demo' THEN RAISE EXCEPTION 'Requires isolated payment demo'; END IF;
END $$;
CREATE SCHEMA payment_demo;
-- Eligibility precedes registration. It grants no league roles or roster access.
CREATE TABLE payment_demo.eligibility (
    user_id bigint NOT NULL REFERENCES users(id),
    season_id bigint NOT NULL REFERENCES seasons(id),
    PRIMARY KEY (user_id,season_id)
);
CREATE TABLE payment_demo.offers (
    code text PRIMARY KEY,
    season_id bigint NOT NULL REFERENCES seasons(id),
    label text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('registration','fee')),
    cents integer NOT NULL CHECK (cents > 0),
    available boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX one_registration_offer ON payment_demo.offers(season_id) WHERE kind='registration';

-- Separate provider-side snapshot so a lost delivery can be reconciled after a restart.
CREATE TABLE payment_demo.sessions (
    id text PRIMARY KEY,
    reference uuid NOT NULL UNIQUE,
    cents integer NOT NULL,
    currency text NOT NULL CHECK (currency='usd'),
    state text NOT NULL CHECK (state IN ('pending','paid','failed','expired'))
);
CREATE TABLE payment_demo.attempts (
    id uuid PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id),
    offer text NOT NULL REFERENCES payment_demo.offers(code),
    season_id bigint NOT NULL REFERENCES seasons(id),
    label text NOT NULL,
    cents integer NOT NULL CHECK (cents > 0),
    currency text NOT NULL CHECK (currency='usd'),
    request_key uuid NOT NULL,
    session_id text NOT NULL UNIQUE REFERENCES payment_demo.sessions(id),
    state text NOT NULL CHECK (state IN ('pending','paid','failed','expired')),
    registration text CHECK (registration IN ('awaiting_payment','confirmed','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id,request_key),
    CHECK (registration IS NULL OR registration=CASE state WHEN 'pending' THEN 'awaiting_payment'
        WHEN 'paid' THEN 'confirmed' ELSE 'cancelled' END)
);
CREATE UNIQUE INDEX one_active_purchase ON payment_demo.attempts(user_id,offer)
    WHERE state IN ('pending','paid');
CREATE INDEX account_history ON payment_demo.attempts(user_id,created_at DESC);
CREATE TABLE payment_demo.receipts (
    event_id text PRIMARY KEY,
    fingerprint text NOT NULL,
    attempt_id uuid NOT NULL REFERENCES payment_demo.attempts(id),
    state text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
