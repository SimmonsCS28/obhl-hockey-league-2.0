-- Draft skate: players a GM adds at the rink. Some new players sign up as returning, or not at all,
-- and still come to the skate. A GM adds them from their own page, and every GM can rate them.
-- Apply before starting the new application. Safe to run more than once.
--
-- added_by is the name of the GM who added them, and empty for everybody from the registration
-- file. It is the name and not the page, so it stays when that GM's page is removed.
--
-- age is worked out from a birth date (or an age) in the registration file, when it has one. Only
-- the age is kept, never the birth date, because GMs open their pages without signing in.
BEGIN;
ALTER TABLE draft_skate_rookies ADD COLUMN IF NOT EXISTS added_by text;
ALTER TABLE draft_skate_rookies ADD COLUMN IF NOT EXISTS age integer;
INSERT INTO obhl_schema_changes(version) VALUES ('085') ON CONFLICT DO NOTHING;
COMMIT;
