#!/bin/sh
set -eu
for file in /schema/migrations/*.sql /schema/prototypes/payments/001_payments.sql /schema/prototypes/payments/002_stripe_test.sql /schema/prototypes/payments/003_one_registration.sql /schema/prototypes/payments/fixtures.sql; do
    psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$file"
done
