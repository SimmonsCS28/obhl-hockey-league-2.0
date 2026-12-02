-- Make D2 selectable before a session or roster is published.
BEGIN;
INSERT INTO league_definitions (code, name)
VALUES ('D2', 'D2 League')
ON CONFLICT (code) DO NOTHING;
INSERT INTO obhl_schema_changes (version) VALUES ('074') ON CONFLICT DO NOTHING;
COMMIT;
