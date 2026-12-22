-- The database container receives a unique login secret for this disposable volume.
-- Suppress expanded statements even if initialization fails. Never echo the psql variable.
\set ECHO none
\getenv demo_password PAYMENTS_DEMO_PASSWORD
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'obhl_payments_demo' THEN RAISE EXCEPTION 'Requires isolated payment demo'; END IF;
END $$;
SET LOCAL log_statement = 'none';
SET LOCAL log_min_error_statement = 'panic';
CREATE EXTENSION IF NOT EXISTS pgcrypto;
SELECT :'demo_password' ~ '^[a-f0-9]{64}$' AS valid_password \gset
\if :valid_password
\else
    DO $$ BEGIN RAISE EXCEPTION 'Generate a new local demo environment'; END $$;
\endif
INSERT INTO users(username,email,first_name,last_name,password_hash)
SELECT name,name||'@example.invalid','Demo',name,crypt(:'demo_password',gen_salt('bf',12))
FROM (VALUES ('skater'),('teammate')) AS accounts(name)
ON CONFLICT (username) DO UPDATE SET password_hash=EXCLUDED.password_hash;
\unset demo_password
INSERT INTO calendar_sessions(code,name,start_date,end_date)
VALUES ('payment-demo','Winter practice season','2030-01-01','2030-03-31') ON CONFLICT DO NOTHING;
INSERT INTO seasons(name,start_date,end_date,session_id,league_definition_id)
SELECT 'Winter practice season',c.start_date,c.end_date,c.id,l.id
FROM calendar_sessions c CROSS JOIN league_definitions l
WHERE c.code='payment-demo' AND l.code IN ('C','D') ON CONFLICT DO NOTHING;
INSERT INTO payment_demo.offers(code,season_id,label,kind,cents)
SELECT code_key,s.id,label,kind,cents FROM seasons s
JOIN calendar_sessions c ON c.id=s.session_id JOIN league_definitions l ON l.id=s.league_definition_id
CROSS JOIN (VALUES ('winter','Winter registration','registration',22500),
                   ('ice','Extra ice session','fee',1800)) AS items(code_key,label,kind,cents)
WHERE c.code='payment-demo' AND l.code='C';
-- This real catalog row must stay hidden even if a caller guesses its code.
INSERT INTO payment_demo.offers(code,season_id,label,kind,cents)
SELECT 'winter-d',s.id,'Winter registration','registration',22500 FROM seasons s
JOIN calendar_sessions c ON c.id=s.session_id JOIN league_definitions l ON l.id=s.league_definition_id
WHERE c.code='payment-demo' AND l.code='D';
INSERT INTO payment_demo.eligibility(user_id,season_id)
SELECT u.id,o.season_id FROM users u CROSS JOIN payment_demo.offers o
WHERE u.username IN ('skater','teammate') AND o.code='winter';
COMMIT;
