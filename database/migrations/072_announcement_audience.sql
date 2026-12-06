-- An OBHL-wide announcement has no league. The pre-multi-league site served C.
BEGIN;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS league_definition_id bigint REFERENCES league_definitions(id);
WITH first_application AS (
    INSERT INTO obhl_schema_changes(version) VALUES ('072') ON CONFLICT DO NOTHING RETURNING version
)
UPDATE announcements SET league_definition_id = (SELECT id FROM league_definitions WHERE code = 'C')
WHERE league_definition_id IS NULL AND EXISTS (SELECT 1 FROM first_application);
COMMIT;
