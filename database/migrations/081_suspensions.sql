-- How long a player sits out under League Rules 15(c) to 15(j), and what the league decided afterwards.
-- A reason with no number of games lasts until the league decides. A decision replaces what the rules say.
BEGIN;
ALTER TABLE penalty_tracking
    ADD COLUMN IF NOT EXISTS suspension_reason varchar(24),
    ADD COLUMN IF NOT EXISTS suspended_games integer CHECK (suspended_games > 0),
    ADD COLUMN IF NOT EXISTS ruled_games integer CHECK (ruled_games >= 0),
    ADD COLUMN IF NOT EXISTS ruled_by bigint REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS ruled_at timestamp;
-- Suspensions recorded before this were all for one game.
UPDATE penalty_tracking SET suspended_games=1,
    suspension_reason=CASE WHEN penalty_count>=3 THEN 'THREE_PENALTIES' ELSE 'FOUR_IN_TWO_GAMES' END
    WHERE is_suspended_next_game AND suspension_reason IS NULL;
INSERT INTO obhl_schema_changes(version) VALUES ('081') ON CONFLICT DO NOTHING;
COMMIT;
