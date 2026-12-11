-- Only the opt-in local store uses these tables. No real payment or customer details.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_merch_demo' THEN
        RAISE EXCEPTION 'Use a disposable obhl_merch_demo database';
    END IF;
END $$;
-- Schema starts here
CREATE TABLE merch_orders (
    id UUID PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    attempt UUID NOT NULL,
    simulate_decline BOOLEAN NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    total_cents INTEGER NOT NULL CHECK (total_cents > 0),
    order_status VARCHAR(16) NOT NULL,
    payment VARCHAR(16) NOT NULL,
    fulfillment VARCHAR(16) NOT NULL,
    UNIQUE (user_id, attempt),
    CHECK (
        (order_status = 'OPEN' AND payment = 'MOCK_PAID' AND fulfillment IN ('QUEUED','READY'))
        OR (order_status = 'COMPLETE' AND payment = 'MOCK_PAID' AND fulfillment = 'COLLECTED')
        OR (order_status = 'CANCELLED' AND payment IN ('MOCK_DECLINED','MOCK_VOID') AND fulfillment = 'STOPPED')
    )
);
CREATE INDEX merch_history ON merch_orders(user_id, created_at DESC);
CREATE TABLE merch_lines (
    order_id UUID NOT NULL REFERENCES merch_orders(id) ON DELETE CASCADE,
    sku VARCHAR(48) NOT NULL,
    product VARCHAR(80) NOT NULL,
    variant VARCHAR(32) NOT NULL,
    unit_cents INTEGER NOT NULL CHECK (unit_cents > 0),
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 5),
    PRIMARY KEY (order_id, sku)
);
COMMIT;
